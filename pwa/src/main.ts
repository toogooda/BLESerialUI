import './styles.css';
import {
  isWebBluetoothSupported,
  WebBluetoothTransport,
  type SerialTransport,
} from './ble';
import {
  ProtocolParser,
  type ChartElement,
  type FieldElement,
  type InputElement,
  type ItemElement,
  type ProtocolEvent,
  type UiScreen,
} from './protocol';
import { DemoTransport } from './simulator';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface LogEntry {
  dir: 'rx' | 'tx' | 'sys';
  text: string;
  time: string;
}

const APP_VERSION = 'v1.7.2';
const urlParams = new URLSearchParams(window.location.search);
const qrPrefix = urlParams.get('prefix')?.trim() || '';
const qrTitle = urlParams.get('title')?.trim() || 'BLESerialUI';
const autoDemo = urlParams.get('demo') === '1';

const appState = {
  transport: null as SerialTransport | null,
  connecting: false,
  showAllDevices: false,
  screen: null as UiScreen | null,
  busyMessage: null as string | null,
  banner: null as { type: 'toast' | 'error'; message: string } | null,
  bannerTimer: 0 as number,
  confirmModal: null as { title: string; message: string; token: string } | null,
  pendingAction: null as { kind: 'item' | 'toggle' | 'pick' | 'ap' | 'back' | 'submit'; token: string } | null,
  pendingTimer: 0 as number,
  pinVisible: false,
  daysDraft: '1111100',
  formDraft: {} as Record<string, string>,
  chartPoints: [] as number[],
  chartPaused: false,
  historyDepth: 0,
  unconfirmedPush: false,
  ignorePopCount: 0,
  showLog: false,
  logs: [] as LogEntry[],
  consoleMode: false,
  consoleTitle: 'Serial Console',
  consolePaused: false,
  consoleLines: [] as { time: string; text: string }[],
  deferredInstall: null as BeforeInstallPromptEvent | null,
  darkMode: false,
};

function initTheme(): void {
  const saved = localStorage.getItem('bleserialui_theme');
  if (saved === 'dark' || saved === 'light') {
    appState.darkMode = saved === 'dark';
  } else {
    appState.darkMode = window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  applyTheme();
}

function applyTheme(): void {
  document.documentElement.classList.toggle('dark', appState.darkMode);
}

function toggleTheme(): void {
  appState.darkMode = !appState.darkMode;
  localStorage.setItem('bleserialui_theme', appState.darkMode ? 'dark' : 'light');
  applyTheme();
  render();
}

function addLog(dir: 'rx' | 'tx' | 'sys', text: string): void {
  const now = new Date();
  const time = now.toTimeString().slice(0, 8);
  appState.logs.unshift({ dir, text, time });
  if (appState.logs.length > 80) appState.logs.pop();
  if (appState.showLog) renderLogEntriesOnly();
}

function showBanner(type: 'toast' | 'error', message: string): void {
  appState.banner = { type, message };
  window.clearTimeout(appState.bannerTimer);
  appState.bannerTimer = window.setTimeout(() => {
    appState.banner = null;
    renderToastHostOnly();
  }, type === 'error' ? 5000 : 3000);
  renderToastHostOnly();
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHref(url: string): string {
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '#';
}

function pushNavHistory(): void {
  try {
    appState.historyDepth++;
    appState.unconfirmedPush = true;
    window.history.pushState({ bleDepth: appState.historyDepth }, '');
  } catch {
    appState.historyDepth = Math.max(0, appState.historyDepth - 1);
    appState.unconfirmedPush = false;
  }
}

function popNavHistory(count = 1): void {
  const n = Math.min(count, appState.historyDepth);
  if (n <= 0) return;
  appState.historyDepth -= n;
  appState.unconfirmedPush = false;
  appState.ignorePopCount += 1;
  try {
    if (n === 1) {
      window.history.back();
    } else {
      window.history.go(-n);
    }
  } catch {
    appState.ignorePopCount = Math.max(0, appState.ignorePopCount - 1);
  }
}

window.addEventListener('popstate', () => {
  if (appState.ignorePopCount > 0) {
    appState.ignorePopCount--;
    return;
  }
  if (appState.historyDepth <= 0) return;
  appState.historyDepth--;
  appState.unconfirmedPush = false;

  if (appState.transport && appState.screen?.backToken !== undefined && !appState.busyMessage) {
    handleBack(false);
  }
});

function clearPending(): void {
  window.clearTimeout(appState.pendingTimer);
  appState.pendingAction = null;
}

function setPending(kind: 'item' | 'toggle' | 'pick' | 'ap' | 'back' | 'submit', token: string): void {
  window.clearTimeout(appState.pendingTimer);
  appState.pendingAction = { kind, token };
  // Safety timeout so UI never stays locked if a BLE reply is missed
  appState.pendingTimer = window.setTimeout(() => {
    if (appState.pendingAction) {
      appState.pendingAction = null;
      render();
    }
  }, 6000);
}

const parser = new ProtocolParser((ev: ProtocolEvent) => {
  switch (ev.type) {
    case 'enq':
      addLog('sys', 'ENQ (0x05) probe received → sending @UI 1');
      appState.transport?.sendLine('@UI 1').catch(() => {});
      break;
    case 'raw':
      addLog('rx', ev.line);
      if (appState.consoleMode && !appState.consolePaused && !ev.line.startsWith('@console')) {
        const now = new Date();
        appState.consoleLines.push({ time: now.toTimeString().slice(0, 8), text: ev.line });
        if (appState.consoleLines.length > 300) {
          appState.consoleLines.splice(0, appState.consoleLines.length - 300);
        }
        renderConsoleLinesOnly();
      }
      break;
    case 'busy':
      clearPending();
      appState.busyMessage = ev.message;
      render();
      break;
    case 'toast':
      clearPending();
      if (appState.unconfirmedPush) {
        popNavHistory(1);
      }
      if (appState.busyMessage) {
        appState.busyMessage = null;
        render();
      } else {
        // Clear any pending button spinner state without jumping layout
        render();
      }
      showBanner('toast', ev.message);
      break;
    case 'error':
      clearPending();
      if (appState.unconfirmedPush) {
        popNavHistory(1);
      }
      if (appState.busyMessage) {
        appState.busyMessage = null;
      }
      render();
      showBanner('error', ev.message);
      break;
    case 'screen': {
      clearPending();
      appState.consoleMode = false;
      appState.busyMessage = null;
      appState.pinVisible = false;
      appState.chartPoints = [];
      appState.chartPaused = false;
      const daysEl = ev.screen.elements.find((e) => e.kind === 'input' && e.inputType === 'days');
      if (daysEl && daysEl.kind === 'input') {
        appState.daysDraft = /^[01]{7}$/.test(daysEl.value || '') ? daysEl.value! : '0000000';
      }
      if (ev.screen.kind === 'form') {
        const draft: Record<string, string> = {};
        for (const el of ev.screen.elements) {
          if (el.kind === 'field') {
            if (el.fieldType === 'toggle') {
              draft[el.id] = el.value === '1' || el.value === 'true' ? '1' : '0';
            } else if (el.fieldType === 'days') {
              draft[el.id] = /^[01]{7}$/.test(el.value || '') ? el.value! : '0000000';
            } else if (el.fieldType === 'pick') {
              draft[el.id] = el.value && /^\d+$/.test(el.value) ? el.value : '0';
            } else {
              draft[el.id] = el.value ?? '';
            }
          }
        }
        appState.formDraft = draft;
      } else {
        appState.formDraft = {};
      }
      const prevTitle = appState.screen?.title;
      const prevKind = appState.screen?.kind;
      appState.screen = ev.screen;
      if (ev.screen.backToken === undefined) {
        if (appState.historyDepth > 0) {
          popNavHistory(appState.historyDepth);
        }
        appState.unconfirmedPush = false;
      } else if (appState.unconfirmedPush && ev.screen.title === prevTitle && ev.screen.kind === prevKind) {
        // Stayed on the exact same screen (e.g. validation error re-render)
        popNavHistory(1);
      } else {
        appState.unconfirmedPush = false;
      }
      render();
      break;
    }
    case 'val': {
      if (!appState.screen) break;
      const infoEl = appState.screen.elements.find((e) => e.kind === 'info' && e.id === ev.id);
      if (infoEl && infoEl.kind === 'info') {
        infoEl.value = ev.value;
      }
      const domVal = document.querySelector<HTMLElement>(`[data-info-id="${CSS.escape(ev.id)}"]`);
      if (domVal) {
        domVal.textContent = ev.value;
      }
      break;
    }
    case 'pt': {
      if (!appState.screen || appState.chartPaused) break;
      const chartEl = appState.screen.elements.find((e) => e.kind === 'chart');
      if (!chartEl || chartEl.kind !== 'chart') break;
      appState.chartPoints.push(ev.value);
      if (appState.chartPoints.length > chartEl.points) {
        appState.chartPoints.splice(0, appState.chartPoints.length - chartEl.points);
      }
      updateLiveChartDom(chartEl);
      break;
    }
    case 'disconnect': {
      const msg = ev.reason ? `Disconnected: ${ev.reason}` : 'Disconnected by device';
      addLog('sys', msg);
      clearPending();
      const activeTransport = appState.transport;
      appState.transport = null;
      appState.screen = null;
      appState.consoleMode = false;
      appState.consoleLines = [];
      appState.busyMessage = null;
      appState.confirmModal = null;
      popNavHistory(appState.historyDepth);
      if (activeTransport) {
        activeTransport.disconnect();
      }
      showBanner('toast', msg);
      render();
      break;
    }
    case 'console': {
      clearPending();
      appState.busyMessage = null;
      appState.confirmModal = null;
      appState.screen = null;
      appState.consoleMode = true;
      appState.consoleTitle = ev.title || 'Serial Console';
      appState.consolePaused = false;
      appState.consoleLines = [];
      appState.showLog = false;
      popNavHistory(appState.historyDepth);
      render();
      break;
    }
  }
});

async function connectBle(): Promise<void> {
  if (appState.connecting) return;
  appState.connecting = true;
  appState.banner = null;
  appState.screen = null;
  appState.consoleMode = false;
  appState.consoleLines = [];
  render();

  try {
    parser.reset();
    const transport = await WebBluetoothTransport.connect(
      {
        namePrefix: qrPrefix || undefined,
        showAllDevices: appState.showAllDevices,
      },
      {
        onData: (text) => parser.feed(text),
        onTxLog: (line) => addLog('tx', line === '' ? '(empty line / cancel)' : line),
        onDisconnect: () => {
          if (!appState.transport) return;
          addLog('sys', 'Device disconnected');
          clearPending();
          popNavHistory(appState.historyDepth);
          appState.transport = null;
          appState.screen = null;
          appState.consoleMode = false;
          appState.consoleLines = [];
          appState.busyMessage = null;
          appState.confirmModal = null;
          showBanner('toast', 'Disconnected from device');
          render();
        },
      }
    );

    appState.transport = transport;
    if (!appState.screen && !appState.consoleMode) {
      appState.busyMessage = 'Waiting for device menu...';
    }
    addLog('sys', `Connected to ${transport.deviceName} (${transport.profile})`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.toLowerCase().includes('cancelled') && !msg.toLowerCase().includes('canceled')) {
      showBanner('error', msg);
      addLog('sys', `Connect error: ${msg}`);
    }
  } finally {
    appState.connecting = false;
    render();
  }
}

function startDemo(): void {
  parser.reset();
  appState.banner = null;
  appState.screen = null;
  appState.consoleMode = false;
  appState.consoleLines = [];
  appState.busyMessage = 'Starting interactive demo...';
  appState.transport = new DemoTransport({
    onData: (text) => parser.feed(text),
    onTxLog: (line) => addLog('tx', line === '' ? '(empty line / cancel)' : line),
    onDisconnect: () => {
      popNavHistory(appState.historyDepth);
      appState.transport = null;
      appState.screen = null;
      appState.consoleMode = false;
      appState.consoleLines = [];
      appState.busyMessage = null;
      appState.confirmModal = null;
      render();
    },
  });
  addLog('sys', 'Started Demo Simulator (v1 protocol)');
  render();
}

async function disconnect(): Promise<void> {
  const t = appState.transport;
  clearPending();
  popNavHistory(appState.historyDepth);
  appState.transport = null;
  appState.screen = null;
  appState.consoleMode = false;
  appState.consoleLines = [];
  appState.busyMessage = null;
  appState.confirmModal = null;
  if (t) {
    await t.disconnect().catch(() => {});
  }
  render();
}

async function sendToken(token: string): Promise<void> {
  if (!appState.transport) return;
  try {
    await appState.transport.sendLine(token);
  } catch (err) {
    clearPending();
    const msg = err instanceof Error ? err.message : String(err);
    showBanner('error', `Send failed: ${msg}`);
    render();
  }
}

function handleBack(popHistory = true): void {
  const screen = appState.screen;
  if (!screen || screen.backToken === undefined || appState.pendingAction) return;
  if (popHistory && appState.historyDepth > 0) {
    popNavHistory(1);
  }
  setPending('back', screen.backToken);
  render();
  void sendToken(screen.backToken);
}

function handleItemClick(item: ItemElement): void {
  if (appState.pendingAction) return;
  if (item.confirm) {
    appState.confirmModal = {
      title: item.label,
      message: item.confirm,
      token: item.token,
    };
    render();
    return;
  }
  if (!item.style) {
    pushNavHistory();
  }
  setPending('item', item.token);
  render();
  void sendToken(item.token);
}

function handleDirectTokenClick(kind: 'toggle' | 'pick' | 'ap', token: string): void {
  if (appState.pendingAction || !appState.screen) return;

  // Optimistic instant visual update for toggles and pick lists
  if (kind === 'toggle') {
    const el = appState.screen.elements.find((e) => e.kind === 'toggle' && e.token === token);
    if (el && el.kind === 'toggle') {
      el.checked = !el.checked;
    }
  } else if (kind === 'pick') {
    for (const el of appState.screen.elements) {
      if (el.kind === 'pick') {
        el.selected = el.token === token;
      }
    }
    if (appState.historyDepth > 0) {
      popNavHistory(1);
    }
  } else if (kind === 'ap') {
    pushNavHistory();
  }

  setPending(kind, token);
  render();
  void sendToken(token);
}

function signalBarsSvg(rssi: number): string {
  const level = rssi > -60 ? 3 : rssi > -75 ? 2 : 1;
  return `
    <div class="flex items-end gap-0.5 h-3.5" title="${rssi} dBm">
      <span class="w-1 h-1.5 rounded-sm ${level >= 1 ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'}"></span>
      <span class="w-1 h-2.5 rounded-sm ${level >= 2 ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'}"></span>
      <span class="w-1 h-3.5 rounded-sm ${level >= 3 ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'}"></span>
    </div>`;
}

function renderFloatingToast(): string {
  if (!appState.banner) return '';
  const isErr = appState.banner.type === 'error';
  const pillCls = isErr
    ? 'bg-rose-600/95 text-white border-rose-500/40'
    : 'bg-slate-900/95 text-white dark:bg-slate-100/95 dark:text-slate-900 border-slate-700/40 dark:border-slate-300/60';
  const icon = isErr
    ? '<svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path stroke-linecap="round" d="M12 8v4m0 4h.01"/></svg>'
    : '<svg class="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>';
  return `
    <div class="fixed inset-x-0 bottom-3.5 z-40 flex justify-center px-4 pointer-events-none">
      <div role="status" aria-live="polite" class="toast-enter pointer-events-auto max-w-md rounded-full border shadow-2xl shadow-slate-950/25 backdrop-blur-md px-4 py-2 text-xs sm:text-sm font-medium flex items-center gap-2.5 ${pillCls}">
        ${icon}
        <span class="truncate">${escapeHtml(appState.banner.message)}</span>
        <button data-action="dismiss-banner" class="opacity-70 hover:opacity-100 text-xs pl-1 shrink-0" aria-label="Dismiss">✕</button>
      </div>
    </div>`;
}

function renderToastHostOnly(): void {
  const host = document.getElementById('toastHost');
  if (!host) return;
  host.innerHTML = renderFloatingToast();
  host.querySelector('[data-action="dismiss-banner"]')?.addEventListener('click', () => {
    appState.banner = null;
    window.clearTimeout(appState.bannerTimer);
    renderToastHostOnly();
  });
}

function renderConnectView(): string {
  const supported = isWebBluetoothSupported();
  return `
    <div id="layoutFrame" class="h-dvh overflow-hidden flex flex-col items-center p-3 sm:p-6 pb-16 sm:pb-16">
      <div id="layoutColumn" class="w-full max-w-lg max-h-full flex flex-col gap-4 min-h-0">
        <div class="flex items-center justify-between px-1 shrink-0">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 flex items-center justify-center shadow-md shadow-sky-500/20">
              <svg class="w-5 h-5 text-white" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M7 7l10 10-5 4V3l5 4L7 17"/>
              </svg>
            </div>
            <div>
              <h1 class="text-base font-bold tracking-tight">${escapeHtml(qrTitle)}</h1>
              <p class="text-xs text-slate-500 dark:text-slate-400">Bluetooth LE Device Setup</p>
            </div>
          </div>
          <div class="flex items-center gap-1.5">
            ${appState.deferredInstall ? `<button data-action="install-pwa" class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-sky-500/15 text-sky-600 dark:text-sky-400 hover:bg-sky-500/25 transition">Install App</button>` : ''}
            <button data-action="toggle-theme" class="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-center hover:border-sky-500 transition" title="Toggle theme">
              ${appState.darkMode ? '☀️' : '🌙'}
            </button>
          </div>
        </div>

        <div id="mainCardScroll" class="screen-enter rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl shadow-slate-900/5 dark:shadow-black/30 p-6 space-y-5 overflow-y-auto min-h-0 thin-scroll">
          <div class="space-y-1.5">
            <h2 class="text-lg font-semibold tracking-tight">Connect to Your Device</h2>
            <p class="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              Power on your device, then tap Connect to configure Wi-Fi and device settings directly over Bluetooth.
            </p>
          </div>

          ${qrPrefix ? `
            <div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20">
              <span>Device filter active:</span>
              <code class="font-mono font-semibold">${escapeHtml(qrPrefix)}*</code>
            </div>` : ''}

          ${!supported ? `
            <div class="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-200 space-y-1">
              <div class="font-semibold">Web Bluetooth Not Available</div>
              <p>Please open this link in <strong>Chrome</strong> (Android) or <strong>Microsoft Edge / Chrome</strong> (Windows). On iPhone, use the <strong>Bluefy</strong> browser app.</p>
            </div>` : ''}

          <button data-action="connect-ble" ${!supported || appState.connecting ? 'disabled' : ''}
            class="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-semibold text-sm shadow-lg shadow-sky-500/25 hover:brightness-105 active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2">
            ${appState.connecting ? '<span class="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin"></span><span>Connecting…</span>' : '<span>Connect Bluetooth Device</span>'}
          </button>

          <label class="flex items-center justify-between gap-3 pt-1 cursor-pointer select-none">
            <span class="text-xs text-slate-500 dark:text-slate-400">Show all nearby BLE devices (unfiltered)</span>
            <input type="checkbox" data-action="toggle-show-all" ${appState.showAllDevices ? 'checked' : ''}
              class="w-4 h-4 rounded accent-sky-500" />
          </label>
        </div>

        <p class="text-center text-xs text-slate-400 dark:text-slate-500">
          Works offline · ESP32 (NUS) &amp; JDY-23 BLE 5.0 · ${APP_VERSION}
        </p>
      </div>
    </div>`;
}

function formatDaysSummary(bits: string): string {
  if (bits === '1111111') return 'Every day';
  if (bits === '1111100') return 'Weekdays (Mon – Fri)';
  if (bits === '0000011') return 'Weekends (Sat – Sun)';
  if (bits === '0000000') return 'No days selected';
  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return names.filter((_, i) => bits[i] === '1').join(', ');
}

function splitIpOctets(val: string | undefined): [string, string, string, string] {
  const parts = (val || '').trim().split('.');
  return [parts[0] || '', parts[1] || '', parts[2] || '', parts[3] || ''];
}

function isValidIpv4(val: string): boolean {
  const parts = val.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

function renderInputForm(input: InputElement): string {
  const val = escapeHtml(input.value ?? '');
  const unit = input.unit ? `<span class="text-sm font-medium text-slate-500 dark:text-slate-400">${escapeHtml(input.unit)}</span>` : '';

  if (input.inputType === 'pin') {
    const fixedLen = input.len && input.len > 0 && input.len <= 8 ? input.len : 0;
    const isBusy = appState.pendingAction?.kind === 'submit';

    if (fixedLen > 0) {
      const boxes = Array.from({ length: fixedLen }, (_, i) => `
        <div data-pin-box="${i}" class="w-12 h-14 sm:w-14 sm:h-16 rounded-2xl border-2 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-center text-2xl font-bold tabular-nums transition"></div>
      `).join('');
      return `
        <form data-form="pin-fixed" data-pin-len="${fixedLen}" class="space-y-4">
          <div class="relative flex flex-col items-center gap-3 py-2">
            <div id="pinBoxes" class="flex items-center justify-center gap-2.5 sm:gap-3 cursor-text">
              ${boxes}
            </div>
            <input id="pinField" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="${fixedLen}" autocomplete="one-time-code"
              ${isBusy ? 'disabled' : ''}
              class="absolute inset-0 opacity-0 w-full h-full cursor-text" aria-label="Enter ${fixedLen}-digit PIN" />
          </div>
          <div class="flex items-center justify-between px-1">
            <button type="button" data-action="toggle-pin-vis" class="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
              ${appState.pinVisible ? 'Hide digits' : 'Show digits'}
            </button>
            <span id="pinStatusText" class="text-xs text-slate-400">${isBusy ? 'Verifying…' : `Enter ${fixedLen} digits`}</span>
          </div>
          <button type="submit" ${isBusy ? 'disabled' : ''} class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-semibold text-sm shadow-lg shadow-sky-500/20 hover:brightness-105 active:scale-[0.99] transition disabled:opacity-60 flex items-center justify-center gap-2">
            ${isBusy ? '<span class="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin"></span><span>Checking PIN…</span>' : '<span>Confirm PIN</span>'}
          </button>
        </form>`;
    }

    return `
      <form data-form="prompt-input" class="space-y-4">
        <div class="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 focus-within:border-sky-500 px-4 py-3 flex items-center gap-2 transition">
          <input id="promptField" type="${appState.pinVisible ? 'text' : 'password'}" inputmode="numeric" pattern="[0-9]*"
            ${input.minlen !== undefined ? `minlength="${input.minlen}"` : ''}
            ${input.maxlen !== undefined ? `maxlength="${input.maxlen}"` : ''}
            placeholder="Enter numeric PIN"
            autocomplete="one-time-code"
            class="flex-1 bg-transparent text-center text-xl font-bold tracking-[0.35em] outline-none min-w-0 tabular-nums" />
          <button type="button" data-action="toggle-pass-vis" class="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 rounded-lg">Show</button>
        </div>
        <button type="submit" ${isBusy ? 'disabled' : ''} class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-semibold text-sm shadow-lg shadow-sky-500/20 hover:brightness-105 active:scale-[0.99] transition disabled:opacity-60 flex items-center justify-center gap-2">
          ${isBusy ? '<span class="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin"></span><span>Sending…</span>' : '<span>Confirm PIN</span>'}
        </button>
      </form>`;
  }

  if (input.inputType === 'date') {
    const isBusy = appState.pendingAction?.kind === 'submit';
    return `
      <form data-form="prompt-input" class="space-y-4">
        <div class="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 focus-within:border-sky-500 px-4 py-3.5 transition">
          <input id="promptField" type="date" value="${val}"
            ${input.minDate ? `min="${escapeHtml(input.minDate)}"` : ''}
            ${input.maxDate ? `max="${escapeHtml(input.maxDate)}"` : ''}
            required
            class="w-full bg-transparent text-lg font-semibold outline-none tabular-nums" />
        </div>
        <button type="submit" ${isBusy ? 'disabled' : ''} class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-semibold text-sm shadow-lg shadow-sky-500/20 hover:brightness-105 active:scale-[0.99] transition disabled:opacity-60 flex items-center justify-center gap-2">
          ${isBusy ? '<span class="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin"></span><span>Saving…</span>' : '<span>Save Date</span>'}
        </button>
      </form>`;
  }

  if (input.inputType === 'time') {
    const isBusy = appState.pendingAction?.kind === 'submit';
    return `
      <form data-form="prompt-input" class="space-y-4">
        <div class="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 focus-within:border-sky-500 px-4 py-3.5 transition">
          <input id="promptField" type="time" value="${val}" required
            class="w-full bg-transparent text-2xl font-bold text-center outline-none tabular-nums" />
        </div>
        <button type="submit" ${isBusy ? 'disabled' : ''} class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-semibold text-sm shadow-lg shadow-sky-500/20 hover:brightness-105 active:scale-[0.99] transition disabled:opacity-60 flex items-center justify-center gap-2">
          ${isBusy ? '<span class="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin"></span><span>Saving…</span>' : '<span>Save Time</span>'}
        </button>
      </form>`;
  }

  if (input.inputType === 'ip') {
    const isBusy = appState.pendingAction?.kind === 'submit';
    const octets = splitIpOctets(input.value);
    return `
      <form data-form="ip-input" class="space-y-4">
        <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4">
          <div class="flex items-center justify-between gap-1.5" data-ip-group="prompt">
            ${octets
              .map(
                (o, i) => `
                <input type="text" inputmode="numeric" maxlength="3" value="${escapeHtml(o)}"
                  data-ip-octet="prompt" data-ip-idx="${i}" placeholder="0" aria-label="IP octet ${i + 1}"
                  class="w-full min-w-0 text-center text-lg font-bold tabular-nums py-2.5 px-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-sky-500 outline-none transition" />
                ${i < 3 ? '<span class="text-lg font-bold text-slate-400 select-none">.</span>' : ''}`
              )
              .join('')}
          </div>
        </div>
        <button type="submit" ${isBusy ? 'disabled' : ''} class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-semibold text-sm shadow-lg shadow-sky-500/20 hover:brightness-105 active:scale-[0.99] transition disabled:opacity-60 flex items-center justify-center gap-2">
          ${isBusy ? '<span class="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin"></span><span>Saving…</span>' : '<span>Save IP Address</span>'}
        </button>
      </form>`;
  }

  if (input.inputType === 'days') {
    const isBusy = appState.pendingAction?.kind === 'submit';
    const letters = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    const fullNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const bits = appState.daysDraft;
    return `
      <form data-form="days-input" class="space-y-4">
        <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-4">
          <div class="grid grid-cols-7 gap-1.5 sm:gap-2">
            ${letters
              .map((ch, i) => {
                const active = bits[i] === '1';
                return `
                  <button type="button" data-day-idx="${i}" title="${fullNames[i]}"
                    class="aspect-square rounded-full text-sm font-bold flex items-center justify-center border transition active:scale-90 ${
                      active
                        ? 'bg-sky-500 border-sky-500 text-white shadow-md shadow-sky-500/25'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-sky-500'
                    }">
                    ${ch}
                  </button>`;
              })
              .join('')}
          </div>
          <div class="text-center text-xs font-medium text-slate-600 dark:text-slate-300">${escapeHtml(formatDaysSummary(bits))}</div>
          <div class="flex flex-wrap items-center justify-center gap-1.5">
            <button type="button" data-days-preset="1111100" class="px-2.5 py-1 rounded-full text-xs font-medium border ${bits === '1111100' ? 'border-sky-500 bg-sky-500/10 text-sky-600 dark:text-sky-400' : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:border-sky-500'} transition">Weekdays</button>
            <button type="button" data-days-preset="0000011" class="px-2.5 py-1 rounded-full text-xs font-medium border ${bits === '0000011' ? 'border-sky-500 bg-sky-500/10 text-sky-600 dark:text-sky-400' : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:border-sky-500'} transition">Weekends</button>
            <button type="button" data-days-preset="1111111" class="px-2.5 py-1 rounded-full text-xs font-medium border ${bits === '1111111' ? 'border-sky-500 bg-sky-500/10 text-sky-600 dark:text-sky-400' : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:border-sky-500'} transition">Every day</button>
            <button type="button" data-days-preset="0000000" class="px-2.5 py-1 rounded-full text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-400 hover:border-slate-400 transition">Clear</button>
          </div>
        </div>
        <button type="submit" ${isBusy ? 'disabled' : ''} class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-semibold text-sm shadow-lg shadow-sky-500/20 hover:brightness-105 active:scale-[0.99] transition disabled:opacity-60 flex items-center justify-center gap-2">
          ${isBusy ? '<span class="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin"></span><span>Saving…</span>' : '<span>Save Days</span>'}
        </button>
      </form>`;
  }

  if (input.inputType === 'number') {
    const hasBounds = input.min !== undefined && input.max !== undefined;
    const step = input.step ?? 1;
    const initialNum = input.value !== undefined && input.value !== '' ? input.value : String(input.min ?? 0);
    return `
      <form data-form="prompt-input" class="space-y-4">
        <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-5 space-y-4">
          <div class="flex items-center justify-between gap-3">
            <button type="button" data-step="${-step}" class="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-lg font-semibold hover:border-sky-500 active:scale-95 transition">−</button>
            <div class="flex items-baseline justify-center gap-1.5 min-w-0">
              <input id="promptField" type="number" step="any"
                ${input.min !== undefined ? `min="${input.min}"` : ''}
                ${input.max !== undefined ? `max="${input.max}"` : ''}
                value="${escapeHtml(initialNum)}"
                required
                class="w-28 text-center text-3xl font-bold bg-transparent outline-none tabular-nums" />
              ${unit}
            </div>
            <button type="button" data-step="${step}" class="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-lg font-semibold hover:border-sky-500 active:scale-95 transition">+</button>
          </div>
          ${hasBounds ? `
            <div class="space-y-1">
              <input id="promptSlider" type="range" min="${input.min}" max="${input.max}" step="${step}" value="${escapeHtml(initialNum)}"
                class="w-full accent-sky-500 cursor-pointer" />
              <div class="flex justify-between text-xs text-slate-400 tabular-nums">
                <span>${input.min}${input.unit ? ' ' + escapeHtml(input.unit) : ''}</span>
                <span>${input.max}${input.unit ? ' ' + escapeHtml(input.unit) : ''}</span>
              </div>
            </div>` : ''}
        </div>
        <button type="submit" ${appState.pendingAction ? 'disabled' : ''} class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-semibold text-sm shadow-lg shadow-sky-500/20 hover:brightness-105 active:scale-[0.99] transition disabled:opacity-60 flex items-center justify-center gap-2">
          ${appState.pendingAction?.kind === 'submit' ? '<span class="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin"></span><span>Saving…</span>' : '<span>Save Value</span>'}
        </button>
      </form>`;
  }

  const isPass = input.inputType === 'password';
  return `
    <form data-form="prompt-input" class="space-y-4">
      <div class="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 focus-within:border-sky-500 px-4 py-3 flex items-center gap-2 transition">
        <input id="promptField" type="${isPass ? 'password' : 'text'}"
          value="${val}"
          ${input.minlen !== undefined ? `minlength="${input.minlen}"` : ''}
          ${input.maxlen !== undefined ? `maxlength="${input.maxlen}"` : ''}
          placeholder="${escapeHtml(input.placeholder || (isPass ? 'Enter password' : 'Enter value'))}"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          class="flex-1 bg-transparent text-base outline-none min-w-0" />
        ${isPass ? `<button type="button" data-action="toggle-pass-vis" class="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 rounded-lg">Show</button>` : ''}
      </div>
      <button type="submit" ${appState.pendingAction ? 'disabled' : ''} class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-semibold text-sm shadow-lg shadow-sky-500/20 hover:brightness-105 active:scale-[0.99] transition disabled:opacity-60 flex items-center justify-center gap-2">
        ${appState.pendingAction?.kind === 'submit' ? '<span class="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin"></span><span>Sending…</span>' : '<span>Submit</span>'}
      </button>
    </form>`;
}

function formatChartNum(v: number): string {
  if (Math.abs(v) >= 100) return v.toFixed(0);
  if (Math.abs(v) >= 10) return v.toFixed(1);
  return v.toFixed(2);
}

function buildChartSvgInner(chart: ChartElement, pts: number[]): {
  svgInner: string;
  curText: string;
  minText: string;
  avgText: string;
  maxText: string;
  countText: string;
} {
  const unitSuffix = chart.unit ? ` ${chart.unit}` : '';
  if (pts.length === 0) {
    return {
      svgInner: `<text x="180" y="78" text-anchor="middle" fill="currentColor" opacity="0.45" font-size="12">Waiting for live data…</text>`,
      curText: `--${unitSuffix}`,
      minText: '--',
      avgText: '--',
      maxText: '--',
      countText: `0 / ${chart.points}`,
    };
  }

  let dataMin = pts[0];
  let dataMax = pts[0];
  let sum = 0;
  for (const p of pts) {
    if (p < dataMin) dataMin = p;
    if (p > dataMax) dataMax = p;
    sum += p;
  }
  const avg = sum / pts.length;
  const latest = pts[pts.length - 1];

  let yMin = chart.min !== undefined ? chart.min : dataMin;
  let yMax = chart.max !== undefined ? chart.max : dataMax;
  if (chart.min === undefined && chart.max === undefined) {
    const span = yMax - yMin;
    const pad = span > 0.0001 ? span * 0.15 : Math.max(1, Math.abs(yMax) * 0.2);
    yMin -= pad;
    yMax += pad;
  } else if (yMax <= yMin) {
    yMax = yMin + 1;
  }

  const W = 360;
  const H = 148;
  const padL = 38;
  const padR = 10;
  const padT = 12;
  const padB = 14;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const ySpan = yMax - yMin;

  const mapY = (v: number): number => {
    const clamped = Math.max(yMin, Math.min(yMax, v));
    return padT + plotH - ((clamped - yMin) / ySpan) * plotH;
  };
  const denom = Math.max(1, chart.points - 1);
  const startIdx = Math.max(0, chart.points - pts.length);
  const coords = pts.map((v, i) => {
    const x = padL + ((startIdx + i) / denom) * plotW;
    const y = mapY(v);
    return { x, y };
  });

  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const first = coords[0];
  const last = coords[coords.length - 1];
  const baselineY = (padT + plotH).toFixed(1);
  const areaPoints = `${first.x.toFixed(1)},${baselineY} ${linePoints} ${last.x.toFixed(1)},${baselineY}`;

  const yMid = (yMin + yMax) / 2;
  const ticks = [
    { val: yMax, y: padT },
    { val: yMid, y: padT + plotH / 2 },
    { val: yMin, y: padT + plotH },
  ];

  const gridSvg = ticks
    .map(
      (t) => `
      <line x1="${padL}" y1="${t.y.toFixed(1)}" x2="${W - padR}" y2="${t.y.toFixed(1)}" stroke="currentColor" opacity="0.12" stroke-dasharray="3 3" />
      <text x="${padL - 5}" y="${(t.y + 3.5).toFixed(1)}" text-anchor="end" fill="currentColor" opacity="0.5" font-size="10" font-family="ui-monospace, monospace">${escapeHtml(formatChartNum(t.val))}</text>`
    )
    .join('');

  const svgInner = `
    <defs>
      <linearGradient id="liveChartGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.32" />
        <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0.02" />
      </linearGradient>
    </defs>
    ${gridSvg}
    ${pts.length > 1 ? `<polygon points="${areaPoints}" fill="url(#liveChartGrad)" />` : ''}
    ${pts.length > 1 ? `<polyline points="${linePoints}" fill="none" stroke="#0ea5e9" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />` : ''}
    <circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="4" fill="#0ea5e9" stroke="#ffffff" stroke-width="1.8" />`;

  return {
    svgInner,
    curText: `${formatChartNum(latest)}${unitSuffix}`,
    minText: `${formatChartNum(dataMin)}${unitSuffix}`,
    avgText: `${formatChartNum(avg)}${unitSuffix}`,
    maxText: `${formatChartNum(dataMax)}${unitSuffix}`,
    countText: `${pts.length} / ${chart.points}`,
  };
}

function updateLiveChartDom(chart: ChartElement): void {
  const data = buildChartSvgInner(chart, appState.chartPoints);
  const svg = document.getElementById('liveChartSvg');
  if (svg) svg.innerHTML = data.svgInner;
  const cur = document.getElementById('chartCur');
  if (cur) cur.textContent = data.curText;
  const min = document.getElementById('chartMin');
  if (min) min.textContent = data.minText;
  const avg = document.getElementById('chartAvg');
  if (avg) avg.textContent = data.avgText;
  const max = document.getElementById('chartMax');
  if (max) max.textContent = data.maxText;
  const cnt = document.getElementById('chartCount');
  if (cnt) cnt.textContent = data.countText;
}

function renderChartCard(chart: ChartElement): string {
  const data = buildChartSvgInner(chart, appState.chartPoints);
  return `
    <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <span class="w-2 h-2 rounded-full ${appState.chartPaused ? 'bg-amber-400' : 'bg-emerald-500 pulse-dot'} shrink-0"></span>
            <span class="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">${escapeHtml(chart.title)}</span>
          </div>
          <div id="chartCur" class="text-2xl font-bold tabular-nums mt-0.5">${escapeHtml(data.curText)}</div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button type="button" data-action="toggle-chart-pause" class="px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-sky-500 transition">
            ${appState.chartPaused ? 'Resume' : 'Pause'}
          </button>
          <button type="button" data-action="clear-chart" class="px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-500 hover:border-sky-500 transition">
            Clear
          </button>
        </div>
      </div>

      <svg id="liveChartSvg" viewBox="0 0 360 148" class="w-full h-36 text-slate-700 dark:text-slate-200 overflow-visible" role="img" aria-label="${escapeHtml(chart.title)} live chart">
        ${data.svgInner}
      </svg>

      <div class="grid grid-cols-4 gap-1.5 pt-1 border-t border-slate-200/70 dark:border-slate-800 text-center">
        <div>
          <div class="text-[10px] uppercase tracking-wider text-slate-400">Min</div>
          <div id="chartMin" class="text-xs font-semibold tabular-nums">${escapeHtml(data.minText)}</div>
        </div>
        <div>
          <div class="text-[10px] uppercase tracking-wider text-slate-400">Avg</div>
          <div id="chartAvg" class="text-xs font-semibold tabular-nums">${escapeHtml(data.avgText)}</div>
        </div>
        <div>
          <div class="text-[10px] uppercase tracking-wider text-slate-400">Max</div>
          <div id="chartMax" class="text-xs font-semibold tabular-nums">${escapeHtml(data.maxText)}</div>
        </div>
        <div>
          <div class="text-[10px] uppercase tracking-wider text-slate-400">Samples</div>
          <div id="chartCount" class="text-xs font-semibold tabular-nums text-slate-500 dark:text-slate-400">${escapeHtml(data.countText)}</div>
        </div>
      </div>
    </div>`;
}

function escapeWireValue(v: string): string {
  return v.replace(/[\r\n]/g, '').replace(/\|/g, '\\|');
}

function renderFormField(field: FieldElement): string {
  const fid = escapeHtml(field.id);
  const label = escapeHtml(field.label);
  const draftVal = appState.formDraft[field.id] ?? field.value ?? '';
  const val = escapeHtml(draftVal);

  if (field.fieldType === 'pick') {
    const opts = field.options && field.options.length > 0 ? field.options : [];
    const parsedIdx = Number(draftVal);
    const selectedIdx = Number.isInteger(parsedIdx) && parsedIdx >= 0 && parsedIdx < opts.length ? parsedIdx : 0;
    if (opts.length <= 3) {
      return `
        <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-2">
          <div class="text-xs font-semibold text-slate-600 dark:text-slate-300">${label}</div>
          <div class="grid gap-2" style="grid-template-columns: repeat(${Math.max(1, opts.length)}, minmax(0, 1fr));">
            ${opts.map((opt, idx) => {
              const active = idx === selectedIdx;
              return `<button type="button" data-form-pick-field="${fid}" data-form-pick-idx="${idx}" aria-pressed="${active ? 'true' : 'false'}"
                class="py-2.5 px-3 rounded-xl border text-xs font-semibold transition active:scale-[0.98] ${
                  active
                    ? 'bg-sky-500 border-sky-500 text-white shadow-sm'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-sky-400'
                }">${escapeHtml(opt)}</button>`;
            }).join('')}
          </div>
        </div>`;
    }
    return `
      <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 focus-within:border-sky-500 px-3.5 py-2.5 space-y-1 transition">
        <label for="fld_${fid}" class="block text-xs font-semibold text-slate-600 dark:text-slate-300">${label}</label>
        <select id="fld_${fid}" data-form-field="${fid}"
          class="w-full bg-transparent text-sm font-semibold outline-none">
          ${opts.map((opt, idx) => `<option value="${idx}" ${idx === selectedIdx ? 'selected' : ''} class="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">${escapeHtml(opt)}</option>`).join('')}
        </select>
      </div>`;
  }

  if (field.fieldType === 'toggle') {
    const checked = draftVal === '1' || draftVal === 'true';
    return `
      <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-4 py-3 flex items-center justify-between gap-3">
        <span class="text-sm font-semibold truncate">${label}</span>
        <button type="button" data-form-toggle="${fid}" aria-pressed="${checked ? 'true' : 'false'}"
          class="w-12 h-6.5 rounded-full p-0.5 transition-all duration-150 shrink-0 flex items-center ${checked ? 'justify-end bg-sky-500' : 'justify-start bg-slate-300 dark:bg-slate-700'}">
          <div class="w-5.5 h-5.5 rounded-full bg-white shadow"></div>
        </button>
      </div>`;
  }

  if (field.fieldType === 'days') {
    const letters = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    const fullNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const bits = /^[01]{7}$/.test(draftVal) ? draftVal : '0000000';
    return `
      <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-2.5" data-form-days-box="${fid}">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-semibold text-slate-600 dark:text-slate-300">${label}</span>
          <span data-form-days-summary="${fid}" class="text-[11px] text-slate-400">${escapeHtml(formatDaysSummary(bits))}</span>
        </div>
        <div class="grid grid-cols-7 gap-1.5">
          ${letters
            .map((ch, i) => {
              const active = bits[i] === '1';
              return `
                <button type="button" data-form-day-field="${fid}" data-form-day-idx="${i}" title="${fullNames[i]}"
                  class="aspect-square rounded-full text-xs font-bold flex items-center justify-center border transition active:scale-90 ${
                    active
                      ? 'bg-sky-500 border-sky-500 text-white shadow-sm shadow-sky-500/25'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-sky-500'
                  }">
                  ${ch}
                </button>`;
            })
            .join('')}
        </div>
      </div>`;
  }

  if (field.fieldType === 'number') {
    const step = field.step ?? 1;
    const initialNum = draftVal !== '' ? draftVal : String(field.min ?? 0);
    return `
      <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3.5 py-2.5 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <label for="fld_${fid}" class="text-xs font-semibold text-slate-600 dark:text-slate-300">${label}</label>
          ${field.unit ? `<span class="text-[11px] font-medium text-slate-400">${escapeHtml(field.unit)}</span>` : ''}
        </div>
        <div class="flex items-center justify-between gap-2">
          <button type="button" data-form-step-field="${fid}" data-form-step="${-step}" class="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base font-semibold hover:border-sky-500 active:scale-95 transition shrink-0">−</button>
          <input id="fld_${fid}" data-form-field="${fid}" type="number" step="any"
            ${field.min !== undefined ? `min="${field.min}"` : ''}
            ${field.max !== undefined ? `max="${field.max}"` : ''}
            value="${escapeHtml(initialNum)}"
            class="flex-1 min-w-0 text-center text-lg font-bold bg-transparent outline-none tabular-nums" />
          <button type="button" data-form-step-field="${fid}" data-form-step="${step}" class="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base font-semibold hover:border-sky-500 active:scale-95 transition shrink-0">+</button>
        </div>
      </div>`;
  }

  if (field.fieldType === 'ip') {
    const octets = splitIpOctets(draftVal);
    return `
      <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3.5 py-2.5 space-y-2">
        <span class="block text-xs font-semibold text-slate-600 dark:text-slate-300">${label}</span>
        <div class="flex items-center justify-between gap-1.5" data-ip-group="fld_${fid}">
          ${octets
            .map(
              (o, i) => `
              <input type="text" inputmode="numeric" maxlength="3" value="${escapeHtml(o)}"
                data-ip-octet="fld_${fid}" data-ip-field="${fid}" data-ip-idx="${i}" placeholder="0" aria-label="${label} octet ${i + 1}"
                class="w-full min-w-0 text-center text-sm font-bold tabular-nums py-2 px-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:border-sky-500 outline-none transition" />
              ${i < 3 ? '<span class="text-base font-bold text-slate-400 select-none">.</span>' : ''}`
            )
            .join('')}
        </div>
      </div>`;
  }

  if (field.fieldType === 'date') {
    return `
      <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 focus-within:border-sky-500 px-3.5 py-2.5 space-y-1 transition">
        <label for="fld_${fid}" class="block text-xs font-semibold text-slate-600 dark:text-slate-300">${label}</label>
        <input id="fld_${fid}" data-form-field="${fid}" type="date" value="${val}"
          ${field.minDate ? `min="${escapeHtml(field.minDate)}"` : ''}
          ${field.maxDate ? `max="${escapeHtml(field.maxDate)}"` : ''}
          class="w-full bg-transparent text-sm font-semibold outline-none tabular-nums" />
      </div>`;
  }

  if (field.fieldType === 'time') {
    return `
      <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 focus-within:border-sky-500 px-3.5 py-2.5 space-y-1 transition">
        <label for="fld_${fid}" class="block text-xs font-semibold text-slate-600 dark:text-slate-300">${label}</label>
        <input id="fld_${fid}" data-form-field="${fid}" type="time" value="${val}"
          class="w-full bg-transparent text-sm font-semibold outline-none tabular-nums" />
      </div>`;
  }

  const isPass = field.fieldType === 'password';
  const isPin = field.fieldType === 'pin';
  const maxLen = isPin && field.len ? field.len : field.maxlen;
  return `
    <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 focus-within:border-sky-500 px-3.5 py-2.5 space-y-1 transition">
      <label for="fld_${fid}" class="block text-xs font-semibold text-slate-600 dark:text-slate-300">${label}</label>
      <div class="flex items-center gap-2">
        <input id="fld_${fid}" data-form-field="${fid}"
          type="${isPass || isPin ? 'password' : 'text'}"
          ${isPin ? 'inputmode="numeric" pattern="[0-9]*"' : ''}
          value="${val}"
          ${field.minlen !== undefined ? `minlength="${field.minlen}"` : ''}
          ${maxLen !== undefined ? `maxlength="${maxLen}"` : ''}
          placeholder="${escapeHtml(field.placeholder || (isPass ? 'Enter password' : isPin ? 'Enter numeric PIN' : `Enter ${field.label.toLowerCase()}`))}"
          autocomplete="off" autocapitalize="off" spellcheck="false"
          class="flex-1 bg-transparent text-sm font-medium outline-none min-w-0 ${isPin ? 'tracking-[0.25em] tabular-nums' : ''}" />
        ${isPass || isPin ? `<button type="button" data-form-vis="${fid}" class="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-0.5 rounded-lg shrink-0">Show</button>` : ''}
      </div>
    </div>`;
}

function renderMultiFieldForm(screen: UiScreen): string {
  const isBusy = appState.pendingAction?.kind === 'submit';
  const saveText = screen.submitLabel || 'Save';

  const itemsHtml = screen.elements
    .map((el) => {
      switch (el.kind) {
        case 'section':
          return `
            <div class="flex items-center gap-2.5 pt-2 pb-0.5 px-1">
              <span class="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 shrink-0">${escapeHtml(el.heading)}</span>
              <span class="h-px flex-1 bg-slate-200/80 dark:bg-slate-800"></span>
            </div>`;
        case 'hint':
          return `<p class="text-xs text-slate-500 dark:text-slate-400 leading-relaxed px-0.5">${escapeHtml(el.text)}</p>`;
        case 'field':
          return renderFormField(el);
        default:
          return '';
      }
    })
    .join('');

  return `
    <form data-form="multi-field" class="screen-enter space-y-3">
      <div class="space-y-2.5">${itemsHtml}</div>
      <button type="submit" ${isBusy ? 'disabled' : ''} class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-semibold text-sm shadow-lg shadow-sky-500/20 hover:brightness-105 active:scale-[0.99] transition disabled:opacity-60 flex items-center justify-center gap-2">
        ${isBusy ? '<span class="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin"></span><span>Saving…</span>' : `<span>${escapeHtml(saveText)}</span>`}
      </button>
    </form>`;
}

function renderScreenContent(): string {
  if (appState.busyMessage) {
    return `
      <div class="screen-enter flex flex-col items-center justify-center py-20 text-center space-y-3">
        <div class="w-10 h-10 rounded-full border-3 border-slate-200 dark:border-slate-800 border-t-sky-500 animate-spin"></div>
        <div class="text-sm font-semibold">${escapeHtml(appState.busyMessage)}</div>
        <div class="text-xs text-slate-400">Communicating with device…</div>
      </div>`;
  }

  const screen = appState.screen;
  if (!screen) {
    return `
      <div class="py-16 text-center space-y-3">
        <div class="text-sm text-slate-500 dark:text-slate-400">Connected. Waiting for menu screen…</div>
        <button data-action="resend-handshake" class="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold hover:border-sky-500 transition">
          Request Menu (@UI 1)
        </button>
      </div>`;
  }

  if (screen.kind === 'form') {
    return renderMultiFieldForm(screen);
  }

  const infoEls = screen.elements.filter((e) => e.kind === 'info');
  const otherEls = screen.elements.filter((e) => e.kind !== 'info');

  const infoGrid = infoEls.length
    ? `<div class="flex flex-wrap gap-2.5">
        ${infoEls
          .map(
            (el) => `
          <div class="flex-auto min-w-[5.5rem] max-w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3.5 py-2.5">
            ${el.label ? `<div class="text-xs text-slate-500 dark:text-slate-400">${escapeHtml(el.label)}</div>` : ''}
            <div ${el.id ? `data-info-id="${escapeHtml(el.id)}"` : ''} class="text-sm font-semibold mt-0.5 break-words tabular-nums">${escapeHtml(el.value)}</div>
          </div>`
          )
          .join('')}
      </div>`
    : '';

  const bodyHtml = otherEls
    .map((el, idx) => {
      switch (el.kind) {
        case 'section':
          return `
            <div class="flex items-center gap-2.5 pt-2 pb-0.5 px-1">
              <span class="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 shrink-0">${escapeHtml(el.heading)}</span>
              <span class="h-px flex-1 bg-slate-200/80 dark:bg-slate-800"></span>
            </div>`;

        case 'chart':
          return renderChartCard(el);

        case 'hint':
          return `<p class="text-xs text-slate-500 dark:text-slate-400 leading-relaxed px-0.5">${escapeHtml(el.text)}</p>`;

        case 'link':
          return `
            <a href="${escapeHtml(safeHref(el.url))}" target="_blank" rel="noopener noreferrer"
              class="w-full px-4 py-3.5 rounded-2xl border border-sky-500/40 bg-sky-500/5 hover:bg-sky-500/10 flex items-center justify-between gap-3 transition">
              <div class="min-w-0">
                <div class="text-sm font-semibold text-sky-600 dark:text-sky-400 truncate">${escapeHtml(el.label)}</div>
                <div class="text-xs text-slate-500 dark:text-slate-400 font-mono truncate mt-0.5">${escapeHtml(el.url)}</div>
              </div>
              <svg class="w-4 h-4 text-sky-500 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M14 3h7v7m0-7L10 14M5 7v11a2 2 0 002 2h11"/>
              </svg>
            </a>`;

        case 'item': {
          const isPending = appState.pendingAction?.kind === 'item' && appState.pendingAction.token === el.token;
          const isLocked = Boolean(appState.pendingAction);
          const styleCls =
            el.style === 'accent'
              ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white border-transparent shadow-md shadow-sky-500/20 hover:brightness-105'
              : el.style === 'danger'
              ? 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-rose-500 text-rose-600 dark:text-rose-400'
              : isPending
              ? 'bg-sky-500/5 border-sky-500'
              : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-sky-500';
          const subCls = el.style === 'accent' ? 'text-white/80' : 'text-slate-500 dark:text-slate-400';
          const spinnerCls = el.style === 'accent' ? 'border-white/40 border-t-white' : 'border-slate-300 dark:border-slate-700 border-t-sky-500';
          return `
            <button data-item-idx="${idx}" ${isLocked ? 'disabled' : ''} class="w-full text-left px-4 py-3.5 rounded-2xl border ${styleCls} flex items-center justify-between gap-3 transition active:scale-[0.99] ${isLocked && !isPending ? 'opacity-65' : ''}">
              <div class="min-w-0">
                <div class="text-sm font-semibold truncate">${escapeHtml(el.label)}</div>
                ${el.subtext ? `<div class="text-xs ${subCls} truncate mt-0.5">${escapeHtml(el.subtext)}</div>` : ''}
              </div>
              <div class="flex items-center gap-2 shrink-0">
                ${el.badge && !isPending ? `<span class="text-xs px-2.5 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-medium">${escapeHtml(el.badge)}</span>` : ''}
                ${isPending ? `<span class="w-4 h-4 rounded-full border-2 ${spinnerCls} animate-spin"></span>` : !el.style ? `<svg class="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg>` : ''}
              </div>
            </button>`;
        }

        case 'toggle': {
          const isPending = appState.pendingAction?.kind === 'toggle' && appState.pendingAction.token === el.token;
          const isLocked = Boolean(appState.pendingAction);
          return `
            <button data-send-token="${escapeHtml(el.token)}" data-token-kind="toggle" ${isLocked ? 'disabled' : ''} class="w-full text-left px-4 py-3.5 rounded-2xl border ${isPending ? 'border-sky-500 bg-sky-500/5' : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:border-sky-500'} flex items-center justify-between gap-3 transition active:scale-[0.99] ${isLocked && !isPending ? 'opacity-65' : ''}">
              <div class="min-w-0">
                <div class="text-sm font-semibold truncate flex items-center gap-2">
                  <span class="truncate">${escapeHtml(el.label)}</span>
                  ${isPending ? '<span class="w-3.5 h-3.5 rounded-full border-2 border-slate-300 dark:border-slate-700 border-t-sky-500 animate-spin shrink-0"></span>' : ''}
                </div>
                ${el.subtext ? `<div class="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">${escapeHtml(el.subtext)}</div>` : ''}
              </div>
              <div class="w-12 h-6.5 rounded-full p-0.5 transition-all duration-150 shrink-0 flex items-center ${el.checked ? 'justify-end bg-sky-500' : 'justify-start bg-slate-300 dark:bg-slate-700'} ${isPending ? 'opacity-80' : ''}">
                <div class="w-5.5 h-5.5 rounded-full bg-white shadow"></div>
              </div>
            </button>`;
        }

        case 'pick': {
          const isPending = appState.pendingAction?.kind === 'pick' && appState.pendingAction.token === el.token;
          const isLocked = Boolean(appState.pendingAction);
          return `
            <button data-send-token="${escapeHtml(el.token)}" data-token-kind="pick" ${isLocked ? 'disabled' : ''} class="w-full text-left px-4 py-3.5 rounded-2xl border ${el.selected ? 'border-sky-500 bg-sky-500/5' : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:border-sky-500'} flex items-center justify-between gap-3 transition active:scale-[0.99] ${isLocked && !isPending ? 'opacity-65' : ''}">
              <span class="text-sm font-medium">${escapeHtml(el.label)}</span>
              ${isPending ? '<span class="w-4 h-4 rounded-full border-2 border-slate-300 dark:border-slate-700 border-t-sky-500 animate-spin shrink-0"></span>' : `<span class="w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${el.selected ? 'border-sky-500 bg-sky-500 text-white' : 'border-slate-300 dark:border-slate-700'}">
                ${el.selected ? '<svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="3" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>' : ''}
              </span>`}
            </button>`;
        }

        case 'ap': {
          const isPending = appState.pendingAction?.kind === 'ap' && appState.pendingAction.token === el.token;
          const isLocked = Boolean(appState.pendingAction);
          const isCurrent = Boolean(screen.currentSsid && screen.currentSsid === el.ssid);
          return `
            <button data-send-token="${escapeHtml(el.token)}" data-token-kind="ap" ${isLocked ? 'disabled' : ''} class="w-full text-left px-4 py-3.5 rounded-2xl border ${isPending ? 'border-sky-500 bg-sky-500/5' : isCurrent ? 'border-emerald-500/50 bg-emerald-500/5' : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:border-sky-500'} flex items-center justify-between gap-3 transition active:scale-[0.99] ${isLocked && !isPending ? 'opacity-65' : ''}">
              <div class="min-w-0">
                <div class="text-sm font-semibold flex items-center gap-2">
                  <span class="truncate">${escapeHtml(el.ssid)}</span>
                  ${isCurrent ? '<span class="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold shrink-0">Connected</span>' : ''}
                </div>
                <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">${el.rssi} dBm · ${el.secured ? 'Secured (WPA)' : 'Open network'}</div>
              </div>
              <div class="flex items-center gap-2.5 shrink-0">
                ${isPending ? '<span class="w-4 h-4 rounded-full border-2 border-slate-300 dark:border-slate-700 border-t-sky-500 animate-spin"></span>' : `${el.secured ? '<svg class="w-3.5 h-3.5 text-slate-400" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>' : ''}${signalBarsSvg(el.rssi)}`}
              </div>
            </button>`;
        }

        case 'input':
          return renderInputForm(el);
        case 'field':
          return renderFormField(el);
      }
    })
    .join('');

  return `<div class="screen-enter space-y-3">${infoGrid}<div class="space-y-2.5">${bodyHtml}</div></div>`;
}

function renderLogDrawer(): string {
  if (!appState.showLog) return '';
  return `
    <div id="logDrawer" class="shrink-0 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 shadow-sm">
      <div class="flex items-center justify-between">
        <span class="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Developer Wire Log</span>
        <button data-action="clear-log" class="text-xs text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">Clear</button>
      </div>
      <div id="logEntries" class="font-mono text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 h-32 overflow-y-auto space-y-1 thin-scroll">
        ${formatLogEntries()}
      </div>
      <form data-form="raw-send" class="flex gap-2">
        <input id="rawSendInput" type="text" placeholder="Send raw command (e.g. @UI 1)" class="flex-1 text-xs font-mono px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 outline-none focus:border-sky-500" />
        <button type="submit" class="px-3.5 py-2 rounded-xl bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 text-xs font-semibold">Send</button>
      </form>
    </div>`;
}

function formatLogEntries(): string {
  if (appState.logs.length === 0) {
    return '<div class="text-slate-400">No serial traffic yet.</div>';
  }
  return appState.logs
    .map((entry) => {
      const badge =
        entry.dir === 'tx'
          ? '<span class="text-sky-500 font-bold">TX</span>'
          : entry.dir === 'rx'
          ? '<span class="text-emerald-500 font-bold">RX</span>'
          : '<span class="text-amber-500 font-bold">SYS</span>';
      return `<div class="break-all"><span class="text-slate-400">${entry.time}</span> ${badge} <span>${escapeHtml(entry.text)}</span></div>`;
    })
    .join('');
}

function renderLogEntriesOnly(): void {
  const el = document.getElementById('logEntries');
  if (el) el.innerHTML = formatLogEntries();
}

function formatConsoleLines(): string {
  if (appState.consoleLines.length === 0) {
    return '<div class="text-slate-400">Waiting for serial output…</div>';
  }
  return appState.consoleLines
    .map(
      (entry) =>
        `<div class="break-all leading-relaxed"><span class="text-slate-400 dark:text-slate-500 select-none mr-2">${entry.time}</span><span>${escapeHtml(entry.text)}</span></div>`
    )
    .join('');
}

function renderConsoleLinesOnly(): void {
  const el = document.getElementById('consoleOutput');
  if (!el) return;
  el.innerHTML = formatConsoleLines();
  el.scrollTop = el.scrollHeight;
  const countEl = document.getElementById('consoleCount');
  if (countEl) countEl.textContent = `${appState.consoleLines.length} lines`;
}

function renderConsoleView(): string {
  const transport = appState.transport!;
  return `
    <div id="layoutFrame" class="h-dvh overflow-hidden flex flex-col items-center p-3 sm:p-6">
      <div id="layoutColumn" class="w-full max-w-2xl h-full flex flex-col min-h-0">
        <div class="flex-1 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl shadow-slate-900/5 dark:shadow-black/30 overflow-hidden flex flex-col min-h-0">
          <header class="shrink-0 px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full ${appState.consolePaused ? 'bg-amber-500' : 'bg-emerald-500 pulse-dot'} shrink-0"></span>
                <h1 class="text-sm sm:text-base font-bold tracking-tight truncate">${escapeHtml(appState.consoleTitle)}</h1>
              </div>
              <p class="text-xs text-slate-500 dark:text-slate-400 truncate">${escapeHtml(transport.deviceName)} · Live Serial Monitor</p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button data-action="toggle-theme" class="w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-center text-xs hover:border-sky-500 transition" title="Toggle theme">${appState.darkMode ? '☀️' : '🌙'}</button>
              <button data-action="disconnect" class="px-3 h-8 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 transition">Disconnect</button>
            </div>
          </header>

          <div class="shrink-0 px-4 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between gap-2">
            <span id="consoleCount" class="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">${appState.consoleLines.length} lines</span>
            <div class="flex items-center gap-1.5">
              <button data-action="toggle-console-pause" class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:border-sky-500 transition">${appState.consolePaused ? 'Resume' : 'Pause'}</button>
              <button data-action="copy-console" class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:border-sky-500 transition">Copy</button>
              <button data-action="clear-console" class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:border-sky-500 transition">Clear</button>
            </div>
          </div>

          <div id="consoleOutput" class="flex-1 min-h-0 overflow-y-auto p-4 font-mono text-xs bg-slate-950 text-slate-100 thin-scroll space-y-0.5">
            ${formatConsoleLines()}
          </div>
        </div>
      </div>
    </div>`;
}

function renderConfirmModal(): string {
  if (!appState.confirmModal) return '';
  return `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
      <div class="screen-enter w-full max-w-xs rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-2xl">
        <div class="space-y-1">
          <h3 class="text-base font-semibold">${escapeHtml(appState.confirmModal.title)}</h3>
          <p class="text-sm text-slate-500 dark:text-slate-400">${escapeHtml(appState.confirmModal.message)}</p>
        </div>
        <div class="flex gap-2 justify-end">
          <button data-action="confirm-cancel" class="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:border-sky-500 transition">Cancel</button>
          <button data-action="confirm-ok" class="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 transition">Confirm</button>
        </div>
      </div>
    </div>`;
}

function renderConnectedView(): string {
  if (appState.consoleMode) {
    return renderConsoleView();
  }
  const transport = appState.transport!;
  const screen = appState.screen;
  const hasBack = screen?.backToken !== undefined && !appState.busyMessage;
  const isBackPending = appState.pendingAction?.kind === 'back';
  const title = screen?.title || transport.deviceName;
  const sub = screen?.subtitle || (screen?.currentSsid ? `Current Wi-Fi: ${screen.currentSsid}` : `${transport.deviceName} · Connected`);

  return `
    <div id="layoutFrame" class="h-dvh overflow-hidden flex flex-col items-center p-3 sm:p-6 pb-16 sm:pb-16">
      <div id="layoutColumn" class="w-full max-w-lg max-h-full flex flex-col gap-3 min-h-0">
        <div class="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl shadow-slate-900/5 dark:shadow-black/30 overflow-hidden flex flex-col min-h-0">
          <!-- Pinned Header -->
          <header class="shrink-0 px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              ${hasBack ? `
                <button data-action="back" ${appState.pendingAction ? 'disabled' : ''} class="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-center hover:border-sky-500 active:scale-95 transition shrink-0" aria-label="Back">
                  ${isBackPending ? '<span class="w-4 h-4 rounded-full border-2 border-slate-300 dark:border-slate-700 border-t-sky-500 animate-spin"></span>' : '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7"/></svg>'}
                </button>` : ''}
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <span class="w-2 h-2 rounded-full bg-emerald-500 pulse-dot shrink-0"></span>
                  <h1 class="text-sm sm:text-base font-bold tracking-tight truncate">${escapeHtml(title)}</h1>
                </div>
                <p class="text-xs text-slate-500 dark:text-slate-400 truncate">${escapeHtml(sub)}</p>
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span class="hidden sm:inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">${transport.profile}</span>
              <button data-action="toggle-log" class="w-8 h-8 rounded-xl border ${appState.showLog ? 'border-sky-500 text-sky-500' : 'border-slate-200 dark:border-slate-800 text-slate-500'} flex items-center justify-center text-xs font-mono hover:border-sky-500 transition" title="Developer Wire Log">&gt;_</button>
              <button data-action="toggle-theme" class="w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-center text-xs hover:border-sky-500 transition" title="Toggle theme">${appState.darkMode ? '☀️' : '🌙'}</button>
              <button data-action="disconnect" class="px-2.5 h-8 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-rose-500 hover:text-rose-500 transition">Disconnect</button>
            </div>
          </header>

          <!-- Scrollable Screen Body -->
          <main id="mainCardScroll" class="p-4 sm:p-5 overflow-y-auto min-h-0 thin-scroll">
            ${renderScreenContent()}
          </main>
        </div>

        ${renderLogDrawer()}
      </div>
    </div>
    ${renderConfirmModal()}`;
}

function bindEvents(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('[data-action]').forEach((el) => {
    const action = el.dataset.action;
    if (action === 'toggle-show-all') {
      el.addEventListener('change', (ev) => {
        appState.showAllDevices = (ev.target as HTMLInputElement).checked;
      });
      return;
    }

    el.addEventListener('click', () => {
      switch (action) {
        case 'connect-ble':
          void connectBle();
          break;
        case 'start-demo':
          startDemo();
          break;
        case 'disconnect':
          void disconnect();
          break;
        case 'back':
          handleBack();
          break;
        case 'toggle-theme':
          toggleTheme();
          break;
        case 'toggle-log':
          appState.showLog = !appState.showLog;
          render();
          break;
        case 'clear-log':
          appState.logs = [];
          renderLogEntriesOnly();
          break;
        case 'toggle-console-pause':
          appState.consolePaused = !appState.consolePaused;
          render();
          break;
        case 'clear-console':
          appState.consoleLines = [];
          renderConsoleLinesOnly();
          break;
        case 'copy-console': {
          const text = appState.consoleLines.map((l) => `${l.time} ${l.text}`).join('\n');
          if (navigator.clipboard && text) {
            navigator.clipboard.writeText(text).then(
              () => showBanner('toast', 'Copied console log'),
              () => showBanner('error', 'Could not copy log')
            );
          }
          break;
        }
        case 'toggle-chart-pause':
          appState.chartPaused = !appState.chartPaused;
          render();
          break;
        case 'clear-chart': {
          appState.chartPoints = [];
          const chartEl = appState.screen?.elements.find((e) => e.kind === 'chart');
          if (chartEl && chartEl.kind === 'chart') {
            updateLiveChartDom(chartEl);
          }
          break;
        }
        case 'dismiss-banner':
          appState.banner = null;
          window.clearTimeout(appState.bannerTimer);
          renderToastHostOnly();
          break;
        case 'resend-handshake':
          void sendToken('@UI 1');
          break;
        case 'confirm-cancel':
          appState.confirmModal = null;
          render();
          break;
        case 'confirm-ok':
          if (appState.confirmModal) {
            const tok = appState.confirmModal.token;
            appState.confirmModal = null;
            pushNavHistory();
            setPending('item', tok);
            render();
            void sendToken(tok);
          }
          break;
        case 'install-pwa':
          if (appState.deferredInstall) {
            void appState.deferredInstall.prompt();
            appState.deferredInstall = null;
            render();
          }
          break;
        case 'toggle-pass-vis': {
          const inp = document.getElementById('promptField') as HTMLInputElement | null;
          if (inp) {
            const show = inp.type === 'password';
            inp.type = show ? 'text' : 'password';
            el.textContent = show ? 'Hide' : 'Show';
          }
          break;
        }
        case 'toggle-pin-vis': {
          appState.pinVisible = !appState.pinVisible;
          const pinInput = document.getElementById('pinField') as HTMLInputElement | null;
          const curVal = pinInput?.value || '';
          render();
          const nextInput = document.getElementById('pinField') as HTMLInputElement | null;
          if (nextInput) {
            nextInput.value = curVal;
            nextInput.dispatchEvent(new Event('input'));
            nextInput.focus();
          }
          break;
        }
      }
    });
  });

  // Direct token buttons (toggle, pick, ap)
  root.querySelectorAll<HTMLElement>('[data-send-token]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tok = btn.dataset.sendToken;
      const kind = (btn.dataset.tokenKind as 'toggle' | 'pick' | 'ap') || 'ap';
      if (tok !== undefined) handleDirectTokenClick(kind, tok);
    });
  });

  // Menu items (support confirm dialogs)
  const nonInfoEls = appState.screen?.elements.filter((e) => e.kind !== 'info') || [];
  root.querySelectorAll<HTMLElement>('[data-item-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.itemIdx);
      const item = nonInfoEls[idx];
      if (item && item.kind === 'item') {
        handleItemClick(item);
      }
    });
  });

  // Number stepper + slider sync
  const promptField = document.getElementById('promptField') as HTMLInputElement | null;
  const promptSlider = document.getElementById('promptSlider') as HTMLInputElement | null;
  if (promptField && promptSlider) {
    promptSlider.addEventListener('input', () => {
      promptField.value = promptSlider.value;
    });
    promptField.addEventListener('input', () => {
      promptSlider.value = promptField.value;
    });
  }

  root.querySelectorAll<HTMLElement>('[data-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!promptField) return;
      const delta = Number(btn.dataset.step);
      const cur = Number(promptField.value || 0);
      let next = Number((cur + delta).toFixed(4));
      if (promptField.min !== '') next = Math.max(Number(promptField.min), next);
      if (promptField.max !== '') next = Math.min(Number(promptField.max), next);
      promptField.value = String(next);
      if (promptSlider) promptSlider.value = String(next);
    });
  });

  // Fixed-length PIN boxes (auto-submits on final digit)
  const pinForm = root.querySelector<HTMLFormElement>('[data-form="pin-fixed"]');
  const pinField = document.getElementById('pinField') as HTMLInputElement | null;
  if (pinForm && pinField) {
    const targetLen = Number(pinForm.dataset.pinLen || 4);
    const updateBoxes = (): void => {
      const digits = pinField.value.replace(/\D/g, '').slice(0, targetLen);
      if (pinField.value !== digits) pinField.value = digits;
      root.querySelectorAll<HTMLElement>('[data-pin-box]').forEach((box) => {
        const idx = Number(box.dataset.pinBox);
        const ch = digits[idx];
        box.textContent = ch ? (appState.pinVisible ? ch : '•') : '';
        const isActive = idx === digits.length && !appState.pendingAction;
        box.classList.toggle('border-sky-500', Boolean(ch) || isActive);
        box.classList.toggle('ring-2', isActive);
        box.classList.toggle('ring-sky-500/25', isActive);
      });
    };

    const submitPin = (): void => {
      if (appState.pendingAction) return;
      const digits = pinField.value.replace(/\D/g, '').slice(0, targetLen);
      if (digits.length < targetLen) {
        showBanner('error', `Enter all ${targetLen} digits (or tap Back to cancel).`);
        render();
        return;
      }
      setPending('submit', digits);
      render();
      void sendToken(digits);
    };

    pinField.addEventListener('input', () => {
      updateBoxes();
      if (pinField.value.length === targetLen) {
        window.setTimeout(submitPin, 120);
      }
    });

    pinForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      submitPin();
    });

    updateBoxes();
    pinField.focus();
  }

  // Days-of-week pill toggles & presets
  const daysForm = root.querySelector<HTMLFormElement>('[data-form="days-input"]');
  if (daysForm) {
    daysForm.querySelectorAll<HTMLElement>('[data-day-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.dayIdx);
        const arr = appState.daysDraft.split('');
        arr[i] = arr[i] === '1' ? '0' : '1';
        appState.daysDraft = arr.join('');
        render();
      });
    });
    daysForm.querySelectorAll<HTMLElement>('[data-days-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.daysPreset;
        if (preset && /^[01]{7}$/.test(preset)) {
          appState.daysDraft = preset;
          render();
        }
      });
    });
    daysForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (appState.pendingAction) return;
      setPending('submit', appState.daysDraft);
      render();
      void sendToken(appState.daysDraft);
    });
  }

  // Wire 4-octet IPv4 box groups (works for both standalone @input ip and @form @field ip)
  const wireIpGroup = (groupKey: string, onValueChange?: (ipStr: string) => void): (() => string) => {
    const boxes = Array.from(
      root.querySelectorAll<HTMLInputElement>(`[data-ip-octet="${CSS.escape(groupKey)}"]`)
    );
    const readIp = (): string => boxes.map((b) => b.value.replace(/\D/g, '')).join('.');
    boxes.forEach((box, idx) => {
      box.addEventListener('keydown', (ev) => {
        if (ev.key === '.' && idx < 3) {
          ev.preventDefault();
          boxes[idx + 1]?.focus();
          boxes[idx + 1]?.select();
        } else if (ev.key === 'Backspace' && box.value === '' && idx > 0) {
          ev.preventDefault();
          boxes[idx - 1]?.focus();
        }
      });
      box.addEventListener('paste', (ev) => {
        const text = ev.clipboardData?.getData('text')?.trim() || '';
        const parts = text.split('.');
        if (parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p))) {
          ev.preventDefault();
          parts.forEach((p, j) => {
            if (boxes[j]) boxes[j].value = String(Math.min(255, Number(p)));
          });
          onValueChange?.(readIp());
          boxes[3]?.focus();
        }
      });
      box.addEventListener('input', () => {
        let digits = box.value.replace(/\D/g, '').slice(0, 3);
        if (digits !== '' && Number(digits) > 255) digits = '255';
        if (box.value !== digits) box.value = digits;
        onValueChange?.(readIp());
        if (digits.length === 3 && idx < 3) {
          boxes[idx + 1]?.focus();
          boxes[idx + 1]?.select();
        }
      });
    });
    return readIp;
  };

  // Standalone @input ip form
  const ipPromptForm = root.querySelector<HTMLFormElement>('[data-form="ip-input"]');
  if (ipPromptForm) {
    const readPromptIp = wireIpGroup('prompt');
    const firstBox = root.querySelector<HTMLInputElement>('[data-ip-octet="prompt"][data-ip-idx="0"]');
    firstBox?.focus();
    ipPromptForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (appState.pendingAction) return;
      const ipVal = readPromptIp();
      if (!isValidIpv4(ipVal)) {
        showBanner('error', 'Enter a valid IPv4 address (0–255 in all 4 boxes).');
        return;
      }
      setPending('submit', ipVal);
      render();
      void sendToken(ipVal);
    });
  }

  // Multi-field @form handlers (in-place updates so typing in other fields is never lost)
  const multiForm = root.querySelector<HTMLFormElement>('[data-form="multi-field"]');
  if (multiForm && appState.screen?.kind === 'form') {
    const formFields = appState.screen.elements.filter((e): e is FieldElement => e.kind === 'field');

    for (const f of formFields) {
      if (f.fieldType === 'ip') {
        wireIpGroup(`fld_${f.id}`, (ipStr) => {
          appState.formDraft[f.id] = ipStr;
        });
      }
    }

    multiForm.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-form-field]').forEach((inp) => {
      const fid = inp.dataset.formField;
      if (!fid) return;
      const syncVal = () => {
        const meta = formFields.find((f) => f.id === fid);
        if (meta?.fieldType === 'pin' && inp instanceof HTMLInputElement) {
          const digits = inp.value.replace(/\D/g, '');
          if (inp.value !== digits) inp.value = digits;
        }
        appState.formDraft[fid] = inp.value;
      };
      inp.addEventListener('input', syncVal);
      inp.addEventListener('change', syncVal);
    });

    multiForm.querySelectorAll<HTMLButtonElement>('[data-form-pick-field]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.formPickField;
        const idx = btn.dataset.formPickIdx;
        if (!fid || idx === undefined) return;
        appState.formDraft[fid] = idx;
        multiForm.querySelectorAll<HTMLButtonElement>(`[data-form-pick-field="${CSS.escape(fid)}"]`).forEach((b) => {
          const active = b.dataset.formPickIdx === idx;
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
          b.classList.toggle('bg-sky-500', active);
          b.classList.toggle('border-sky-500', active);
          b.classList.toggle('text-white', active);
          b.classList.toggle('shadow-sm', active);
          b.classList.toggle('bg-white', !active);
          b.classList.toggle('dark:bg-slate-900', !active);
          b.classList.toggle('border-slate-200', !active);
          b.classList.toggle('dark:border-slate-700', !active);
          b.classList.toggle('text-slate-700', !active);
          b.classList.toggle('dark:text-slate-200', !active);
        });
      });
    });

    multiForm.querySelectorAll<HTMLButtonElement>('[data-form-vis]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.formVis;
        if (!fid) return;
        const inp = document.getElementById(`fld_${fid}`) as HTMLInputElement | null;
        if (!inp) return;
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        btn.textContent = show ? 'Hide' : 'Show';
      });
    });

    multiForm.querySelectorAll<HTMLButtonElement>('[data-form-step-field]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.formStepField;
        const delta = Number(btn.dataset.formStep || 0);
        if (!fid) return;
        const inp = document.getElementById(`fld_${fid}`) as HTMLInputElement | null;
        if (!inp) return;
        const cur = Number(inp.value || 0);
        let next = Number((cur + delta).toFixed(4));
        if (inp.min !== '') next = Math.max(Number(inp.min), next);
        if (inp.max !== '') next = Math.min(Number(inp.max), next);
        inp.value = String(next);
        appState.formDraft[fid] = inp.value;
      });
    });

    multiForm.querySelectorAll<HTMLButtonElement>('[data-form-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.formToggle;
        if (!fid) return;
        const nextOn = appState.formDraft[fid] !== '1';
        appState.formDraft[fid] = nextOn ? '1' : '0';
        btn.setAttribute('aria-pressed', nextOn ? 'true' : 'false');
        btn.classList.toggle('justify-end', nextOn);
        btn.classList.toggle('bg-sky-500', nextOn);
        btn.classList.toggle('justify-start', !nextOn);
        btn.classList.toggle('bg-slate-300', !nextOn);
        btn.classList.toggle('dark:bg-slate-700', !nextOn);
      });
    });

    multiForm.querySelectorAll<HTMLButtonElement>('[data-form-day-field]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.formDayField;
        const idx = Number(btn.dataset.formDayIdx);
        if (!fid || Number.isNaN(idx)) return;
        const cur = /^[01]{7}$/.test(appState.formDraft[fid] || '') ? appState.formDraft[fid] : '0000000';
        const arr = cur.split('');
        const nextOn = arr[idx] !== '1';
        arr[idx] = nextOn ? '1' : '0';
        const nextBits = arr.join('');
        appState.formDraft[fid] = nextBits;
        btn.classList.toggle('bg-sky-500', nextOn);
        btn.classList.toggle('border-sky-500', nextOn);
        btn.classList.toggle('text-white', nextOn);
        btn.classList.toggle('shadow-sm', nextOn);
        btn.classList.toggle('bg-white', !nextOn);
        btn.classList.toggle('dark:bg-slate-900', !nextOn);
        btn.classList.toggle('border-slate-200', !nextOn);
        btn.classList.toggle('dark:border-slate-700', !nextOn);
        btn.classList.toggle('text-slate-600', !nextOn);
        btn.classList.toggle('dark:text-slate-300', !nextOn);
        const sumEl = multiForm.querySelector<HTMLElement>(`[data-form-days-summary="${CSS.escape(fid)}"]`);
        if (sumEl) sumEl.textContent = formatDaysSummary(nextBits);
      });
    });

    multiForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (appState.pendingAction || !appState.transport) return;

      const pairs: Array<{ id: string; value: string }> = [];
      for (const f of formFields) {
        let rawVal = appState.formDraft[f.id] ?? '';
        const inp = document.getElementById(`fld_${f.id}`) as HTMLInputElement | null;
        if (inp) {
          rawVal = inp.value;
          appState.formDraft[f.id] = rawVal;
        }
        const trimmed = f.fieldType === 'password' ? rawVal.replace(/[\r\n]/g, '') : rawVal.replace(/[\r\n]/g, '').trim();

        if (f.fieldType === 'text' && f.minlen && trimmed.length < f.minlen) {
          showBanner('error', `${f.label} must be at least ${f.minlen} characters.`);
          inp?.focus();
          return;
        }
        if (f.fieldType === 'password' && f.minlen && trimmed.length < f.minlen) {
          showBanner('error', `${f.label} must be at least ${f.minlen} characters.`);
          inp?.focus();
          return;
        }
        if (f.fieldType === 'pin') {
          if (f.len && trimmed.length !== f.len) {
            showBanner('error', `${f.label} must be ${f.len} digits.`);
            inp?.focus();
            return;
          }
          if (!f.len && f.minlen && trimmed.length < f.minlen) {
            showBanner('error', `${f.label} must be at least ${f.minlen} digits.`);
            inp?.focus();
            return;
          }
        }
        if (f.fieldType === 'number') {
          const n = Number(trimmed);
          if (trimmed === '' || !Number.isFinite(n) || (f.min !== undefined && n < f.min) || (f.max !== undefined && n > f.max)) {
            showBanner('error', `${f.label} is out of range.`);
            inp?.focus();
            return;
          }
        }
        if (f.fieldType === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
          showBanner('error', `Choose a valid date for ${f.label}.`);
          inp?.focus();
          return;
        }
        if (f.fieldType === 'time' && !/^\d{2}:\d{2}$/.test(trimmed)) {
          showBanner('error', `Choose a valid time for ${f.label}.`);
          inp?.focus();
          return;
        }
        if (f.fieldType === 'ip') {
          const ipBoxes = Array.from(
            multiForm.querySelectorAll<HTMLInputElement>(`[data-ip-octet="fld_${CSS.escape(f.id)}"]`)
          );
          const ipJoined = ipBoxes.map((b) => b.value.replace(/\D/g, '')).join('.');
          appState.formDraft[f.id] = ipJoined;
          if (!isValidIpv4(ipJoined)) {
            showBanner('error', `Enter a valid IPv4 address for ${f.label}.`);
            ipBoxes[0]?.focus();
            return;
          }
          pairs.push({ id: f.id, value: ipJoined });
          continue;
        }

        pairs.push({ id: f.id, value: trimmed });
      }

      setPending('submit', '@save');
      render();
      void (async () => {
        try {
          for (const p of pairs) {
            await appState.transport?.sendLine(`@set ${p.id} | ${escapeWireValue(p.value)}`);
          }
          await appState.transport?.sendLine('@save');
        } catch (err) {
          clearPending();
          const msg = err instanceof Error ? err.message : String(err);
          showBanner('error', `Save failed: ${msg}`);
          render();
        }
      })();
    });
  }

  // Prompt submission
  const promptForm = root.querySelector<HTMLFormElement>('[data-form="prompt-input"]');
  if (promptForm && promptField) {
    promptField.focus();
    promptForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (appState.pendingAction) return;
      const val = promptField.value.replace(/[\r\n]/g, '').trim();
      if (!val) {
        showBanner('error', 'Please enter a value (or tap Back to cancel).');
        render();
        return;
      }
      setPending('submit', val);
      render();
      void sendToken(val);
    });
  }

  // Developer raw send
  const rawForm = root.querySelector<HTMLFormElement>('[data-form="raw-send"]');
  if (rawForm) {
    rawForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const inp = document.getElementById('rawSendInput') as HTMLInputElement | null;
      if (!inp) return;
      const val = inp.value;
      inp.value = '';
      void sendToken(val);
    });
  }
}

let didInitialWindowFit = false;
const standaloneMq = window.matchMedia('(display-mode: standalone)');

function fitStandaloneWindow(): void {
  if (!standaloneMq.matches) return;
  if (window.innerWidth < 420 || window.screen.availHeight < 600) return;

  // Only skip when truly maximized (both width AND height fill the screen)
  const isMaximized =
    window.outerWidth >= window.screen.availWidth - 8 &&
    window.outerHeight >= window.screen.availHeight - 8;
  if (isMaximized) return;

  const frame = document.getElementById('layoutFrame');
  const col = document.getElementById('layoutColumn');
  const scrollArea = document.getElementById('mainCardScroll');
  if (!frame || !col) return;

  const frameStyle = window.getComputedStyle(frame);
  const padY = parseFloat(frameStyle.paddingTop) + parseFloat(frameStyle.paddingBottom);
  const hiddenOverflow = scrollArea ? Math.max(0, scrollArea.scrollHeight - scrollArea.clientHeight) : 0;
  const neededViewportH = Math.ceil(col.getBoundingClientRect().height + hiddenOverflow + padY);
  const chromeH = Math.max(0, window.outerHeight - window.innerHeight);

  const minOuterH = 440;
  const maxOuterH = Math.floor(window.screen.availHeight * 0.88);
  const targetOuterH = Math.max(minOuterH, Math.min(maxOuterH, neededViewportH + chromeH));

  let targetOuterW = window.outerWidth;
  if (!didInitialWindowFit && window.outerWidth > 660) {
    targetOuterW = 580;
  }
  didInitialWindowFit = true;

  if (Math.abs(targetOuterW - window.outerWidth) > 8 || Math.abs(targetOuterH - window.outerHeight) > 8) {
    try {
      window.resizeTo(targetOuterW, targetOuterH);
    } catch {
      // Ignored if browser disallows resize
    }
  }
}

function scheduleInitialWindowFit(): void {
  for (const delayMs of [150, 450]) {
    window.setTimeout(() => {
      didInitialWindowFit = false;
      fitStandaloneWindow();
    }, delayMs);
  }
}

standaloneMq.addEventListener('change', (ev) => {
  if (ev.matches) {
    scheduleInitialWindowFit();
  }
});

window.addEventListener('appinstalled', () => {
  appState.deferredInstall = null;
  render();
  scheduleInitialWindowFit();
});

function render(): void {
  const root = document.getElementById('app');
  if (!root) return;
  root.innerHTML = `${appState.transport ? renderConnectedView() : renderConnectView()}<div id="toastHost">${renderFloatingToast()}</div>`;
  bindEvents(root);
  requestAnimationFrame(fitStandaloneWindow);
}

// PWA install & offline service worker
window.addEventListener('beforeinstallprompt', (ev) => {
  ev.preventDefault();
  appState.deferredInstall = ev as BeforeInstallPromptEvent;
  render();
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  let reloadingForSwUpdate = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloadingForSwUpdate || appState.transport) return;
    reloadingForSwUpdate = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {});
  });
}

document.title = qrTitle;
initTheme();
if (autoDemo) {
  startDemo();
} else {
  render();
}
window.addEventListener('load', scheduleInitialWindowFit);
