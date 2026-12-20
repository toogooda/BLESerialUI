import type { SerialTransport, TransportCallbacks } from './ble';

const NIGHT_MODES = ['Off', 'Dusk to Dawn', 'Scheduled'];
const FORCE_LEVELS = ['Low (Light gate)', 'Medium (Standard)', 'High (Heavy gate)'];
const WIFI_APS = [
  { ssid: 'HomeNet', rssi: -52, sec: 'wpa' },
  { ssid: 'Workshop_2G', rssi: -71, sec: 'wpa' },
  { ssid: 'FarmGuest', rssi: -83, sec: 'open' },
];

type DemoScreenId =
  | 'main'
  | 'gate'
  | 'autoclose'
  | 'schedule'
  | 'motor'
  | 'edit_delay'
  | 'edit_night'
  | 'edit_days'
  | 'edit_open_time'
  | 'edit_close_time'
  | 'edit_holiday_date'
  | 'edit_force'
  | 'edit_softstop'
  | 'edit_pin'
  | 'reset_pin_guard'
  | 'wifi'
  | 'wifi_manual'
  | 'wifi_pass'
  | 'wifi_done'
  | 'diagnostics'
  | 'demo_form';

function formatDaysLabel(bits: string): string {
  if (bits === '1111111') return 'Every day';
  if (bits === '1111100') return 'Weekdays';
  if (bits === '0000011') return 'Weekends';
  if (bits === '0000000') return 'None';
  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return names.filter((_, i) => bits[i] === '1').join(', ');
}

/**
 * In-browser hardware simulator that speaks the exact BLESerialUI v1.1 wire protocol,
 * letting users test the real parser and renderer with zero hardware attached.
 */
export class DemoTransport implements SerialTransport {
  readonly deviceName = 'Gate-ESP32 (Demo)';
  readonly profile = 'DEMO' as const;
  private connected = true;
  private readonly callbacks: TransportCallbacks;
  private stack: DemoScreenId[] = ['main'];
  private pinAttemptsLeft = 3;
  private liveTimer = 0;
  private liveStep = 0;
  private motorPulseTicks = 0;

  private state = {
    gateStatus: 'Closed',
    batteryV: '12.8V',
    wifiSsid: 'HomeNet',
    wifiIp: '192.168.1.42',
    autoCloseEnabled: true,
    closeDelaySec: 30,
    nightModeIdx: 1,
    schedDays: '1111100',
    schedOpenTime: '07:00',
    schedCloseTime: '22:00',
    holidayDate: '2026-12-25',
    forceIdx: 1,
    softStopCm: 25,
    adminPin: '4829',
    safetyBeam: true,
    pendingWifiSsid: '',
    brokerIp: '192.168.1.50',
    brokerUser: 'admin',
    brokerPass: 'secret123',
    brokerPort: 1883,
  };
  private formPending: Record<string, string> = {};

  constructor(callbacks: TransportCallbacks) {
    this.callbacks = callbacks;
    setTimeout(() => {
      if (this.connected) this.emit('\x05');
    }, 60);
  }

  get isConnected(): boolean {
    return this.connected;
  }

  private emit(text: string): void {
    if (!this.connected) return;
    this.callbacks.onData(text);
  }

  private emitScreen(lines: string[]): void {
    this.emit(`${lines.join('\n')}\n`);
  }

  async sendLine(raw: string): Promise<void> {
    if (!this.connected) return;
    const line = raw.replace(/\r?\n$/, '');
    this.callbacks.onTxLog?.(line);

    if (line.startsWith('@UI')) {
      this.renderCurrent();
      return;
    }

    const cur = this.stack[this.stack.length - 1];
    const trimmed = line.trim();

    switch (cur) {
      case 'main':
        if (trimmed === '1') {
          this.stack.push('gate');
          this.renderCurrent();
        } else if (trimmed === '2') {
          this.emit('@busy Searching for Wi-Fi networks...\n');
          setTimeout(() => {
            this.stack.push('wifi');
            this.renderCurrent();
          }, 550);
        } else if (trimmed === '3') {
          this.stack.push('diagnostics');
          this.renderCurrent();
          this.startLiveDemo();
        } else if (trimmed === '4') {
          this.emit('@busy Activating gate relay...\n');
          setTimeout(() => {
            this.state.gateStatus = this.state.gateStatus === 'Closed' ? 'Open' : 'Closed';
            this.emit(`@toast Gate is now ${this.state.gateStatus}\n`);
            this.renderCurrent();
          }, 650);
        } else if (trimmed === '5') {
          this.pinAttemptsLeft = 3;
          this.stack.push('reset_pin_guard');
          this.renderCurrent();
        } else if (trimmed === '6') {
          this.formPending = {};
          this.stack.push('demo_form');
          this.renderCurrent();
        }
        break;

      case 'demo_form':
        if (trimmed === 'b' || trimmed === '' || trimmed === '@back') {
          this.formPending = {};
          this.stack.pop();
          this.renderCurrent();
        } else if (trimmed.startsWith('@set ')) {
          const rest = trimmed.slice(5);
          const pipe = rest.indexOf('|');
          if (pipe > 0) {
            const id = rest.slice(0, pipe).trim();
            const val = rest.slice(pipe + 1).trim().replace(/\\\|/g, '|');
            this.formPending[id] = val;
          }
        } else if (trimmed === '@save') {
          if (this.formPending['0']) this.state.brokerIp = this.formPending['0'];
          if (this.formPending['1']) this.state.brokerUser = this.formPending['1'];
          if (this.formPending['2']) this.state.brokerPass = this.formPending['2'];
          if (this.formPending['3']) this.state.brokerPort = Number(this.formPending['3']) || 1883;
          if (this.formPending['4']) this.state.autoCloseEnabled = this.formPending['4'] === '1';
          if (this.formPending['5']) this.state.schedOpenTime = this.formPending['5'];
          if (this.formPending['6']) this.state.schedDays = this.formPending['6'];
          this.formPending = {};
          this.stack.pop();
          this.emit('@toast Settings saved\n');
          this.renderCurrent();
        }
        break;

      case 'diagnostics':
        if (trimmed === 'b' || trimmed === '' || trimmed === '@back') {
          this.stopLiveDemo();
          this.stack.pop();
          this.renderCurrent();
        } else if (trimmed === '1') {
          this.motorPulseTicks = 10;
          this.emit(`@val state | ${this.state.gateStatus === 'Closed' ? 'Opening...' : 'Closing...'}\n`);
          this.emit('@toast Motor cycle started\n');
        }
        break;

      case 'reset_pin_guard':
        if (trimmed === '' || trimmed === '@back') {
          this.stack.pop();
        } else if (trimmed === this.state.adminPin) {
          this.state.autoCloseEnabled = true;
          this.state.closeDelaySec = 30;
          this.state.nightModeIdx = 1;
          this.state.schedDays = '1111100';
          this.state.forceIdx = 1;
          this.state.softStopCm = 25;
          this.state.safetyBeam = true;
          this.state.adminPin = '4829';
          this.stack.pop();
          this.emit('@toast Factory defaults restored\n');
        } else {
          this.pinAttemptsLeft--;
          if (this.pinAttemptsLeft <= 0) {
            this.stack.pop();
            this.emit('@error Access denied — too many attempts\n');
          } else {
            this.emit(`@error Incorrect PIN (${this.pinAttemptsLeft} ${this.pinAttemptsLeft === 1 ? 'try' : 'tries'} left)\n`);
          }
        }
        this.renderCurrent();
        break;

      case 'gate':
        if (trimmed === 'b' || trimmed === '') {
          this.stack.pop();
        } else if (trimmed === '1') {
          this.stack.push('autoclose');
        } else if (trimmed === '2') {
          this.stack.push('schedule');
        } else if (trimmed === '3') {
          this.stack.push('motor');
        } else if (trimmed === '4') {
          this.stack.push('edit_pin');
        } else if (trimmed === '5') {
          this.state.safetyBeam = !this.state.safetyBeam;
          this.emit(`@toast Safety Beam: ${this.state.safetyBeam ? 'ON' : 'OFF'}\n`);
        }
        this.renderCurrent();
        break;

      case 'autoclose':
        if (trimmed === 'b' || trimmed === '') {
          this.stack.pop();
        } else if (trimmed === '1') {
          this.state.autoCloseEnabled = !this.state.autoCloseEnabled;
          this.emit(`@toast Auto-Close: ${this.state.autoCloseEnabled ? 'ON' : 'OFF'}\n`);
        } else if (trimmed === '2') {
          this.stack.push('edit_delay');
        } else if (trimmed === '3') {
          this.stack.push('edit_night');
        }
        this.renderCurrent();
        break;

      case 'schedule':
        if (trimmed === 'b' || trimmed === '') {
          this.stack.pop();
        } else if (trimmed === '1') {
          this.stack.push('edit_days');
        } else if (trimmed === '2') {
          this.stack.push('edit_open_time');
        } else if (trimmed === '3') {
          this.stack.push('edit_close_time');
        } else if (trimmed === '4') {
          this.stack.push('edit_holiday_date');
        }
        this.renderCurrent();
        break;

      case 'edit_days':
        if (trimmed === '' || trimmed === '@back') {
          this.stack.pop();
        } else if (/^[01]{7}$/.test(trimmed)) {
          this.state.schedDays = trimmed;
          this.stack.pop();
          this.emit(`@toast Days saved (${formatDaysLabel(trimmed)})\n`);
        } else {
          this.emit('@error Invalid days mask\n');
        }
        this.renderCurrent();
        break;

      case 'edit_open_time':
        if (trimmed === '' || trimmed === '@back') {
          this.stack.pop();
        } else if (/^\d{2}:\d{2}$/.test(trimmed)) {
          this.state.schedOpenTime = trimmed;
          this.stack.pop();
          this.emit(`@toast Open time saved (${trimmed})\n`);
        } else {
          this.emit('@error Use HH:MM format\n');
        }
        this.renderCurrent();
        break;

      case 'edit_close_time':
        if (trimmed === '' || trimmed === '@back') {
          this.stack.pop();
        } else if (/^\d{2}:\d{2}$/.test(trimmed)) {
          this.state.schedCloseTime = trimmed;
          this.stack.pop();
          this.emit(`@toast Close time saved (${trimmed})\n`);
        } else {
          this.emit('@error Use HH:MM format\n');
        }
        this.renderCurrent();
        break;

      case 'edit_holiday_date':
        if (trimmed === '' || trimmed === '@back') {
          this.stack.pop();
        } else if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
          this.state.holidayDate = trimmed;
          this.stack.pop();
          this.emit(`@toast Holiday date saved (${trimmed})\n`);
        } else {
          this.emit('@error Use YYYY-MM-DD format\n');
        }
        this.renderCurrent();
        break;

      case 'motor':
        if (trimmed === 'b' || trimmed === '') {
          this.stack.pop();
        } else if (trimmed === '1') {
          this.stack.push('edit_force');
        } else if (trimmed === '2') {
          this.stack.push('edit_softstop');
        }
        this.renderCurrent();
        break;

      case 'edit_delay':
        if (trimmed === '' || trimmed === '@back') {
          this.stack.pop();
        } else {
          const val = parseInt(trimmed, 10);
          if (Number.isFinite(val) && val >= 0 && val <= 300) {
            this.state.closeDelaySec = val;
            this.stack.pop();
            this.emit(`@toast Close Delay saved (${val} sec)\n`);
          } else {
            this.emit('@error Enter a value between 0 and 300\n');
          }
        }
        this.renderCurrent();
        break;

      case 'edit_night':
        if (trimmed === 'b' || trimmed === '') {
          this.stack.pop();
        } else {
          const idx = parseInt(trimmed, 10) - 1;
          if (idx >= 0 && idx < NIGHT_MODES.length) {
            this.state.nightModeIdx = idx;
            this.stack.pop();
            this.emit(`@toast Night Mode: ${NIGHT_MODES[idx]}\n`);
          }
        }
        this.renderCurrent();
        break;

      case 'edit_force':
        if (trimmed === 'b' || trimmed === '') {
          this.stack.pop();
        } else {
          const idx = parseInt(trimmed, 10) - 1;
          if (idx >= 0 && idx < FORCE_LEVELS.length) {
            this.state.forceIdx = idx;
            this.stack.pop();
            this.emit('@toast Force Limit updated\n');
          }
        }
        this.renderCurrent();
        break;

      case 'edit_softstop':
        if (trimmed === '' || trimmed === '@back') {
          this.stack.pop();
        } else {
          const val = parseInt(trimmed, 10);
          if (Number.isFinite(val) && val >= 5 && val <= 60) {
            this.state.softStopCm = val;
            this.stack.pop();
            this.emit(`@toast Soft-Stop saved (${val} cm)\n`);
          } else {
            this.emit('@error Value must be 5 to 60 cm\n');
          }
        }
        this.renderCurrent();
        break;

      case 'edit_pin':
        if (trimmed === '' || trimmed === '@back') {
          this.stack.pop();
        } else if (/^\d{4}$/.test(trimmed)) {
          this.state.adminPin = trimmed;
          this.stack.pop();
          this.emit('@toast Admin PIN updated\n');
        } else {
          this.emit('@error PIN must be 4 digits\n');
        }
        this.renderCurrent();
        break;

      case 'wifi':
        if (trimmed === 'b' || trimmed === '') {
          this.stack.pop();
          this.renderCurrent();
        } else if (trimmed === 'r') {
          this.emit('@busy Rescanning Wi-Fi networks...\n');
          setTimeout(() => this.renderCurrent(), 550);
        } else if (trimmed === 'm') {
          this.stack.push('wifi_manual');
          this.renderCurrent();
        } else {
          const idx = parseInt(trimmed, 10) - 1;
          if (idx >= 0 && idx < WIFI_APS.length) {
            const ap = WIFI_APS[idx];
            this.state.pendingWifiSsid = ap.ssid;
            if (ap.sec === 'open') {
              this.connectDemoWifi();
            } else {
              this.stack.push('wifi_pass');
              this.renderCurrent();
            }
          }
        }
        break;

      case 'wifi_manual':
        if (trimmed === '' || trimmed === '@back') {
          this.stack.pop();
          this.renderCurrent();
        } else {
          this.state.pendingWifiSsid = trimmed;
          this.stack.pop();
          this.stack.push('wifi_pass');
          this.renderCurrent();
        }
        break;

      case 'wifi_pass':
        if (trimmed === '' || trimmed === '@back') {
          this.stack.pop();
          this.renderCurrent();
        } else if (trimmed.length < 4) {
          this.emit('@error Password too short\n');
          this.renderCurrent();
        } else {
          this.connectDemoWifi();
        }
        break;

      case 'wifi_done':
        this.stack = ['main'];
        this.renderCurrent();
        break;
    }
  }

  private connectDemoWifi(): void {
    this.emit(`@busy Connecting to ${this.state.pendingWifiSsid}...\n`);
    setTimeout(() => {
      this.state.wifiSsid = this.state.pendingWifiSsid;
      this.stack = ['main', 'wifi_done'];
      this.renderCurrent();
    }, 700);
  }

  private renderCurrent(): void {
    const cur = this.stack[this.stack.length - 1];
    switch (cur) {
      case 'main':
        this.emitScreen([
          '@screen Gate Controller | sub:Layer 1 · Root Menu',
          `@info Status | ${this.state.gateStatus}`,
          `@info Battery | ${this.state.batteryV}`,
          '@section Configuration',
          '@item 1 | Gate Settings | Auto-close, schedule, motor & PIN',
          `@item 2 | Wi-Fi Setup | Connected (${this.state.wifiSsid})`,
          '@item 3 | Live Diagnostics | Live telemetry & motor current chart',
          `@item 6 | Quick Setup Form | Multi-field form demo | badge:${this.state.brokerUser}`,
          '@section Quick Actions',
          '@item 4 | Trigger Gate Now | Open / close cycle | style:accent',
          '@item 5 | Factory Reset | Requires Admin PIN (4829) | style:danger | confirm:Reset all saved gate settings?',
          '@end',
        ]);
        break;

      case 'diagnostics':
        this.emitScreen([
          '@screen Live Diagnostics | back:b | sub:Streaming live telemetry',
          `@info Gate State | ${this.state.gateStatus} | id:state`,
          `@info Battery | ${this.state.batteryV} | id:bat`,
          '@info Wi-Fi RSSI | -53 dBm | id:rssi',
          '@chart Motor Current | unit:A | min:0 | max:10 | points:50',
          '@item 1 | Pulse Gate Motor | Watch inrush & travel current live | style:accent',
          '@end',
        ]);
        break;

      case 'demo_form':
        this.emitScreen([
          '@form Quick Setup | back:b | sub:Edit fields & tap Save | submit:Save All',
          '@section Account',
          `@field 0 | Server IP | ip | value:${this.state.brokerIp}`,
          `@field 1 | Username | text | value:${this.state.brokerUser} | minlen:1 | maxlen:30`,
          '@field 2 | Password | password | maxlen:30 | placeholder:Leave blank to keep current',
          `@field 3 | Port | number | value:${this.state.brokerPort} | min:1 | max:65535 | step:1`,
          '@section Schedule',
          `@field 4 | Auto-Close | toggle | value:${this.state.autoCloseEnabled ? '1' : '0'}`,
          `@field 5 | Open Time | time | value:${this.state.schedOpenTime}`,
          `@field 6 | Active Days | days | value:${this.state.schedDays}`,
          '@end',
        ]);
        break;

      case 'reset_pin_guard':
        this.emitScreen([
          '@prompt Confirm Admin PIN | back:',
          '@hint Enter 4-digit PIN (default 4829) to confirm factory reset',
          '@input pin | len:4',
          '@end',
        ]);
        break;

      case 'gate':
        this.emitScreen([
          '@screen Gate Settings | back:b | sub:Layer 2 · Categories',
          '@section Operation',
          `@item 1 | Auto-Close | Timer & night mode | badge:${this.state.autoCloseEnabled ? `${this.state.closeDelaySec}s` : 'Off'}`,
          `@item 2 | Schedule | Days, open/close time & holiday | badge:${formatDaysLabel(this.state.schedDays)}`,
          `@item 3 | Motor Settings | Force & soft-stop | badge:${FORCE_LEVELS[this.state.forceIdx].split(' ')[0]}`,
          '@section Security & Safety',
          '@item 4 | Admin PIN | 4-digit keypad & reset PIN | badge:••••',
          `@toggle 5 | Safety Photo Beam | ${this.state.safetyBeam ? '1' : '0'} | Stop gate if beam obstructed`,
          '@end',
        ]);
        break;

      case 'autoclose':
        this.emitScreen([
          '@screen Auto-Close | back:b | sub:Layer 3 · Settings',
          `@toggle 1 | Auto-Close Enabled | ${this.state.autoCloseEnabled ? '1' : '0'} | Close automatically after delay`,
          `@item 2 | Close Delay | Seconds before closing | badge:${this.state.closeDelaySec} sec`,
          `@item 3 | Night Mode | Automatic night lock | badge:${NIGHT_MODES[this.state.nightModeIdx]}`,
          '@end',
        ]);
        break;

      case 'schedule':
        this.emitScreen([
          '@screen Schedule | back:b | sub:Layer 3 · Weekly & Holiday',
          '@section Weekly Schedule',
          `@item 1 | Active Days | Days the schedule runs | badge:${formatDaysLabel(this.state.schedDays)}`,
          `@item 2 | Open Time | Gate stays open from | badge:${this.state.schedOpenTime}`,
          `@item 3 | Close Time | Gate locks closed at | badge:${this.state.schedCloseTime}`,
          '@section Exceptions',
          `@item 4 | Holiday Date | Next holiday override | badge:${this.state.holidayDate}`,
          '@end',
        ]);
        break;

      case 'edit_days':
        this.emitScreen([
          '@prompt Active Days | back:',
          '@hint Select which days of the week the gate schedule runs',
          `@input days | value:${this.state.schedDays}`,
          '@end',
        ]);
        break;

      case 'edit_open_time':
        this.emitScreen([
          '@prompt Open Time | back:',
          '@hint Choose when the gate automatically unlocks/opens',
          `@input time | value:${this.state.schedOpenTime}`,
          '@end',
        ]);
        break;

      case 'edit_close_time':
        this.emitScreen([
          '@prompt Close Time | back:',
          '@hint Choose when the gate locks closed for the night',
          `@input time | value:${this.state.schedCloseTime}`,
          '@end',
        ]);
        break;

      case 'edit_holiday_date':
        this.emitScreen([
          '@prompt Holiday Date | back:',
          '@hint Choose the next holiday override date',
          `@input date | value:${this.state.holidayDate}`,
          '@end',
        ]);
        break;

      case 'motor':
        this.emitScreen([
          '@screen Motor Settings | back:b | sub:Layer 3 · Settings',
          `@item 1 | Force Limit | Obstacle sensitivity | badge:${FORCE_LEVELS[this.state.forceIdx].split(' ')[0]}`,
          `@item 2 | Soft-Stop Distance | Slowdown zone before latch | badge:${this.state.softStopCm} cm`,
          '@end',
        ]);
        break;

      case 'edit_delay':
        this.emitScreen([
          '@prompt Close Delay | back:',
          '@hint Seconds before gate closes automatically (0 = disabled)',
          `@input number | value:${this.state.closeDelaySec} | min:0 | max:300 | step:5 | unit:sec`,
          '@end',
        ]);
        break;

      case 'edit_night':
        this.emitScreen([
          '@screen Night Mode | back:b',
          '@hint Choose when the gate stays locked closed at night',
          ...NIGHT_MODES.map((m, i) => `@pick ${i + 1} | ${m}${i === this.state.nightModeIdx ? ' | selected' : ''}`),
          '@end',
        ]);
        break;

      case 'edit_force':
        this.emitScreen([
          '@screen Force Limit | back:b',
          '@hint Select obstacle detection threshold for your gate weight',
          ...FORCE_LEVELS.map((m, i) => `@pick ${i + 1} | ${m}${i === this.state.forceIdx ? ' | selected' : ''}`),
          '@end',
        ]);
        break;

      case 'edit_softstop':
        this.emitScreen([
          '@prompt Soft-Stop Distance | back:',
          '@hint Distance before full latch where motor slows down',
          `@input number | value:${this.state.softStopCm} | min:5 | max:60 | step:5 | unit:cm`,
          '@end',
        ]);
        break;

      case 'edit_pin':
        this.emitScreen([
          '@prompt Admin PIN | back:',
          '@hint Enter a new 4-digit keypad PIN (tap Back to keep current)',
          '@input pin | len:4',
          '@end',
        ]);
        break;

      case 'wifi':
        this.emitScreen([
          `@wifi Wi-Fi Setup | back:b | current:${this.state.wifiSsid}`,
          ...WIFI_APS.map((ap, i) => `@ap ${i + 1} | ${ap.ssid} | rssi:${ap.rssi} | sec:${ap.sec}`),
          '@item r | Rescan Networks | Search again for nearby access points',
          '@item m | Enter SSID Manually | Connect to a hidden network',
          '@end',
        ]);
        break;

      case 'wifi_manual':
        this.emitScreen([
          '@prompt Wi-Fi Network Name | back:',
          '@hint Enter the hidden network SSID',
          '@input text | minlen:1 | maxlen:32 | placeholder:Network SSID',
          '@end',
        ]);
        break;

      case 'wifi_pass':
        this.emitScreen([
          '@prompt Wi-Fi Password | back:',
          `@hint Enter password for ${this.state.pendingWifiSsid}`,
          '@input password | minlen:4 | maxlen:63 | placeholder:Wi-Fi password',
          '@end',
        ]);
        break;

      case 'wifi_done':
        this.emitScreen([
          '@screen Wi-Fi Connected',
          `@info SSID | ${this.state.wifiSsid}`,
          `@info IP Address | ${this.state.wifiIp}`,
          `@link Open Web Interface | http://${this.state.wifiIp}/`,
          '@item 1 | Done | Return to main menu | style:accent',
          '@end',
        ]);
        break;
    }
  }

  private startLiveDemo(): void {
    this.stopLiveDemo();
    const tick = () => {
      if (!this.connected || this.stack[this.stack.length - 1] !== 'diagnostics') {
        this.stopLiveDemo();
        return;
      }
      this.liveStep++;
      let amps = 0.2 + 0.06 * Math.sin(this.liveStep * 0.45);
      if (this.motorPulseTicks > 0) {
        if (this.motorPulseTicks >= 9) {
          amps = 7.25;
        } else if (this.motorPulseTicks >= 3) {
          amps = 3.45 + 0.35 * Math.sin(this.liveStep * 0.9);
        } else {
          amps = 1.25;
        }
        this.motorPulseTicks--;
        if (this.motorPulseTicks === 0) {
          this.state.gateStatus = this.state.gateStatus === 'Closed' ? 'Open' : 'Closed';
          this.emit(`@val state | ${this.state.gateStatus}\n`);
        }
      }
      const volts = (12.84 - amps * 0.09).toFixed(2);
      const rssi = Math.round(-53 + Math.sin(this.liveStep * 0.3) * 3);
      this.emit(`@val bat | ${volts} V\n@val rssi | ${rssi} dBm\n@pt ${amps.toFixed(2)}\n`);
    };
    tick();
    this.liveTimer = window.setInterval(tick, 350);
  }

  private stopLiveDemo(): void {
    if (this.liveTimer) {
      window.clearInterval(this.liveTimer);
      this.liveTimer = 0;
    }
  }

  async disconnect(): Promise<void> {
    if (!this.connected) return;
    this.stopLiveDemo();
    this.connected = false;
    this.callbacks.onDisconnect();
  }
}
