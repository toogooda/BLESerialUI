import type { SerialTransport, TransportCallbacks } from './ble';

const NIGHT_MODES = ['Off', 'Dusk to Dawn', 'Scheduled (22:00-06:00)'];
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
  | 'motor'
  | 'edit_delay'
  | 'edit_night'
  | 'edit_force'
  | 'edit_softstop'
  | 'edit_pin'
  | 'wifi'
  | 'wifi_manual'
  | 'wifi_pass'
  | 'wifi_done';

/**
 * In-browser hardware simulator that speaks the exact BLESerialUI v1 wire protocol,
 * letting users test the real parser and renderer with zero hardware attached.
 */
export class DemoTransport implements SerialTransport {
  readonly deviceName = 'Gate-ESP32 (Demo)';
  readonly profile = 'DEMO' as const;
  private connected = true;
  private readonly callbacks: TransportCallbacks;
  private stack: DemoScreenId[] = ['main'];

  private state = {
    gateStatus: 'Closed',
    batteryV: '12.8V',
    wifiSsid: 'HomeNet',
    wifiIp: '192.168.1.42',
    autoCloseEnabled: true,
    closeDelaySec: 30,
    nightModeIdx: 1,
    forceIdx: 1,
    softStopCm: 25,
    adminPin: '4829',
    safetyBeam: true,
    pendingWifiSsid: '',
  };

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
          this.emit('@busy Activating gate relay...\n');
          setTimeout(() => {
            this.state.gateStatus = this.state.gateStatus === 'Closed' ? 'Open' : 'Closed';
            this.emit(`@toast Gate is now ${this.state.gateStatus}\n`);
            this.renderCurrent();
          }, 650);
        } else if (trimmed === '4') {
          this.state.autoCloseEnabled = true;
          this.state.closeDelaySec = 30;
          this.state.nightModeIdx = 1;
          this.state.forceIdx = 1;
          this.state.softStopCm = 25;
          this.state.safetyBeam = true;
          this.state.adminPin = '1234';
          this.emit('@toast Factory defaults restored\n');
          this.renderCurrent();
        }
        break;

      case 'gate':
        if (trimmed === 'b' || trimmed === '') {
          this.stack.pop();
        } else if (trimmed === '1') {
          this.stack.push('autoclose');
        } else if (trimmed === '2') {
          this.stack.push('motor');
        } else if (trimmed === '3') {
          this.stack.push('edit_pin');
        } else if (trimmed === '4') {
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
            this.emit(`@toast Force Limit updated\n`);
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
        } else if (trimmed.length >= 4 && trimmed.length <= 8) {
          this.state.adminPin = trimmed;
          this.stack.pop();
          this.emit('@toast Admin PIN updated\n');
        } else {
          this.emit('@error PIN must be 4 to 8 characters\n');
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
          '@item 1 | Gate Settings | Auto-close, motor & PIN',
          `@item 2 | Wi-Fi Setup | Connected (${this.state.wifiSsid})`,
          '@item 3 | Trigger Gate Now | Open / close cycle | style:accent',
          '@item 4 | Factory Reset | Restore default settings | style:danger | confirm:Reset all saved gate settings?',
          '@end',
        ]);
        break;

      case 'gate':
        this.emitScreen([
          '@screen Gate Settings | back:b | sub:Layer 2 · Categories',
          `@item 1 | Auto-Close | Timer & night mode | badge:${this.state.autoCloseEnabled ? `${this.state.closeDelaySec}s` : 'Off'}`,
          `@item 2 | Motor Settings | Force & soft-stop | badge:${FORCE_LEVELS[this.state.forceIdx].split(' ')[0]}`,
          '@item 3 | Admin PIN | 4-8 digit keypad PIN | badge:••••',
          `@toggle 4 | Safety Photo Beam | ${this.state.safetyBeam ? '1' : '0'} | Stop gate if beam obstructed`,
          '@end',
        ]);
        break;

      case 'autoclose':
        this.emitScreen([
          '@screen Auto-Close | back:b | sub:Layer 3 · Settings',
          `@toggle 1 | Auto-Close Enabled | ${this.state.autoCloseEnabled ? '1' : '0'} | Close automatically after delay`,
          `@item 2 | Close Delay | Seconds before closing | badge:${this.state.closeDelaySec} sec`,
          `@item 3 | Night Mode | Automatic night lock | badge:${NIGHT_MODES[this.state.nightModeIdx].split(' ')[0]}`,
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
          '@hint Enter a new 4-8 digit keypad PIN (tap Back to keep current)',
          '@input password | minlen:4 | maxlen:8 | placeholder:Enter new PIN',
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

  async disconnect(): Promise<void> {
    if (!this.connected) return;
    this.connected = false;
    this.callbacks.onDisconnect();
  }
}
