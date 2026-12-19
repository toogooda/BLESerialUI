import './styles.css';
import {
  isWebBluetoothSupported,
  WebBluetoothTransport,
  type SerialTransport,
} from './ble';
import {
  ProtocolParser,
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

const urlParams = new URLSearchParams(window.location.search);
const qrPrefix = urlParams.get('prefix')?.trim() || '';
const qrTitle = urlParams.get('title')?.trim() || 'BLESerialUI';

const appState = {
  transport: null as SerialTransport | null,
  connecting: false,
  showAllDevices: false,
  screen: null as UiScreen | null,
  busyMessage: null as string | null,
  banner: null as { type: 'toast' | 'error'; message: string } | null,
  bannerTimer: 0 as number,
  confirmModal: null as { title: string; message: string; token: string } | null,
  showLog: false,
  logs: [] as LogEntry[],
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
    render();
  }, type === 'error' ? 5000 : 3200);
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

const parser = new ProtocolParser((ev: ProtocolEvent) => {
  switch (ev.type) {
    case 'enq':
      addLog('sys', 'ENQ (0x05) probe received → sending @UI 1');
      appState.transport?.sendLine('@UI 1').catch(() => {});
      break;
    case 'raw':
      addLog('rx', ev.line);
      break;
    case 'busy':
      appState.busyMessage = ev.message;
      render();
      break;
    case 'toast':
      appState.busyMessage = null;
      showBanner('toast', ev.message);
      render();
      break;
    case 'error':
      appState.busyMessage = null;
      showBanner('error', ev.message);
      render();
      break;
    case 'screen':
      appState.busyMessage = null;
      appState.screen = ev.screen;
      render();
      break;
  }
});

async function connectBle(): Promise<void> {
  if (appState.connecting) return;
  appState.connecting = true;
  appState.banner = null;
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
          addLog('sys', 'Device disconnected');
          appState.transport = null;
          appState.screen = null;
          appState.busyMessage = null;
          appState.confirmModal = null;
          showBanner('toast', 'Disconnected from device');
          render();
        },
      }
    );

    appState.transport = transport;
    appState.busyMessage = 'Waiting for device menu...';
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
  appState.busyMessage = 'Starting interactive demo...';
  appState.transport = new DemoTransport({
    onData: (text) => parser.feed(text),
    onTxLog: (line) => addLog('tx', line === '' ? '(empty line / cancel)' : line),
    onDisconnect: () => {
      appState.transport = null;
      appState.screen = null;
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
  appState.transport = null;
  appState.screen = null;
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
    const msg = err instanceof Error ? err.message : String(err);
    showBanner('error', `Send failed: ${msg}`);
    render();
  }
}

function handleBack(): void {
  const screen = appState.screen;
  if (!screen || screen.backToken === undefined) return;
  void sendToken(screen.backToken);
}

function handleItemClick(item: ItemElement): void {
  if (item.confirm) {
    appState.confirmModal = {
      title: item.label,
      message: item.confirm,
      token: item.token,
    };
    render();
    return;
  }
  void sendToken(item.token);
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

function renderBanner(): string {
  if (!appState.banner) return '';
  const isErr = appState.banner.type === 'error';
  const cls = isErr
    ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
  return `
    <div class="screen-enter rounded-2xl border px-4 py-3 text-sm font-medium flex items-center justify-between gap-3 ${cls}">
      <span>${escapeHtml(appState.banner.message)}</span>
      <button data-action="dismiss-banner" class="opacity-70 hover:opacity-100 text-xs px-1.5 py-0.5 rounded-lg" aria-label="Dismiss">✕</button>
    </div>`;
}

function renderConnectView(): string {
  const supported = isWebBluetoothSupported();
  return `
    <div class="min-h-dvh flex flex-col items-center justify-center p-4 sm:p-6">
      <div class="w-full max-w-md space-y-4">
        <div class="flex items-center justify-between px-1">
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

        ${renderBanner()}

        <div class="screen-enter rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl shadow-slate-900/5 dark:shadow-black/30 p-6 space-y-5">
          <div class="space-y-1.5">
            <h2 class="text-lg font-semibold tracking-tight">Connect to Your Device</h2>
            <p class="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              Power on your ESP32 or JDY-23 controller, then tap Connect to configure Wi-Fi and device settings directly over Bluetooth.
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

          <div class="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
            <span class="text-slate-400">No hardware handy?</span>
            <button data-action="start-demo" class="font-semibold text-sky-600 dark:text-sky-400 hover:underline">
              Try Interactive Demo →
            </button>
          </div>
        </div>

        <p class="text-center text-xs text-slate-400 dark:text-slate-500">
          Works offline · Supports ESP32 (NUS) &amp; JDY-23 BLE 5.0
        </p>
      </div>
    </div>`;
}

function renderInputForm(input: InputElement): string {
  const val = escapeHtml(input.value ?? '');
  const unit = input.unit ? `<span class="text-sm font-medium text-slate-500 dark:text-slate-400">${escapeHtml(input.unit)}</span>` : '';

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
              <input id="promptField" type="number" step="${step}"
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
        <button type="submit" class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-semibold text-sm shadow-lg shadow-sky-500/20 hover:brightness-105 active:scale-[0.99] transition">
          Save Value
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
      <button type="submit" class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-semibold text-sm shadow-lg shadow-sky-500/20 hover:brightness-105 active:scale-[0.99] transition">
        Submit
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

  const infoEls = screen.elements.filter((e) => e.kind === 'info');
  const otherEls = screen.elements.filter((e) => e.kind !== 'info');

  const infoGrid = infoEls.length
    ? `<div class="grid ${infoEls.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} gap-2.5">
        ${infoEls
          .map(
            (el) => `
          <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3.5 py-2.5">
            ${el.label ? `<div class="text-xs text-slate-500 dark:text-slate-400">${escapeHtml(el.label)}</div>` : ''}
            <div class="text-sm font-semibold mt-0.5 truncate">${escapeHtml(el.value)}</div>
          </div>`
          )
          .join('')}
      </div>`
    : '';

  const bodyHtml = otherEls
    .map((el, idx) => {
      switch (el.kind) {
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
          const styleCls =
            el.style === 'accent'
              ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white border-transparent shadow-md shadow-sky-500/20 hover:brightness-105'
              : el.style === 'danger'
              ? 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-rose-500 text-rose-600 dark:text-rose-400'
              : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-sky-500';
          const subCls = el.style === 'accent' ? 'text-white/80' : 'text-slate-500 dark:text-slate-400';
          return `
            <button data-item-idx="${idx}" class="w-full text-left px-4 py-3.5 rounded-2xl border ${styleCls} flex items-center justify-between gap-3 transition active:scale-[0.99]">
              <div class="min-w-0">
                <div class="text-sm font-semibold truncate">${escapeHtml(el.label)}</div>
                ${el.subtext ? `<div class="text-xs ${subCls} truncate mt-0.5">${escapeHtml(el.subtext)}</div>` : ''}
              </div>
              <div class="flex items-center gap-2 shrink-0">
                ${el.badge ? `<span class="text-xs px-2.5 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-medium">${escapeHtml(el.badge)}</span>` : ''}
                ${!el.style ? `<svg class="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg>` : ''}
              </div>
            </button>`;
        }

        case 'toggle':
          return `
            <button data-send-token="${escapeHtml(el.token)}" class="w-full text-left px-4 py-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:border-sky-500 flex items-center justify-between gap-3 transition active:scale-[0.99]">
              <div class="min-w-0">
                <div class="text-sm font-semibold truncate">${escapeHtml(el.label)}</div>
                ${el.subtext ? `<div class="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">${escapeHtml(el.subtext)}</div>` : ''}
              </div>
              <div class="w-12 h-6.5 rounded-full p-0.5 transition shrink-0 flex items-center ${el.checked ? 'justify-end bg-sky-500' : 'justify-start bg-slate-300 dark:bg-slate-700'}">
                <div class="w-5.5 h-5.5 rounded-full bg-white shadow"></div>
              </div>
            </button>`;

        case 'pick':
          return `
            <button data-send-token="${escapeHtml(el.token)}" class="w-full text-left px-4 py-3.5 rounded-2xl border ${el.selected ? 'border-sky-500 bg-sky-500/5' : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:border-sky-500'} flex items-center justify-between gap-3 transition active:scale-[0.99]">
              <span class="text-sm font-medium">${escapeHtml(el.label)}</span>
              <span class="w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${el.selected ? 'border-sky-500 bg-sky-500 text-white' : 'border-slate-300 dark:border-slate-700'}">
                ${el.selected ? '<svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="3" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>' : ''}
              </span>
            </button>`;

        case 'ap': {
          const isCurrent = Boolean(screen.currentSsid && screen.currentSsid === el.ssid);
          return `
            <button data-send-token="${escapeHtml(el.token)}" class="w-full text-left px-4 py-3.5 rounded-2xl border ${isCurrent ? 'border-emerald-500/50 bg-emerald-500/5' : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:border-sky-500'} flex items-center justify-between gap-3 transition active:scale-[0.99]">
              <div class="min-w-0">
                <div class="text-sm font-semibold flex items-center gap-2">
                  <span class="truncate">${escapeHtml(el.ssid)}</span>
                  ${isCurrent ? '<span class="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold shrink-0">Connected</span>' : ''}
                </div>
                <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">${el.rssi} dBm · ${el.secured ? 'Secured (WPA)' : 'Open network'}</div>
              </div>
              <div class="flex items-center gap-2.5 shrink-0">
                ${el.secured ? '<svg class="w-3.5 h-3.5 text-slate-400" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>' : ''}
                ${signalBarsSvg(el.rssi)}
              </div>
            </button>`;
        }

        case 'input':
          return renderInputForm(el);
      }
    })
    .join('');

  return `<div class="screen-enter space-y-3">${infoGrid}<div class="space-y-2.5">${bodyHtml}</div></div>`;
}

function renderLogDrawer(): string {
  if (!appState.showLog) return '';
  return `
    <div class="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-sm">
      <div class="flex items-center justify-between">
        <span class="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Developer Wire Log</span>
        <button data-action="clear-log" class="text-xs text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">Clear</button>
      </div>
      <div id="logEntries" class="font-mono text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 max-h-48 overflow-y-auto space-y-1">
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
  const transport = appState.transport!;
  const screen = appState.screen;
  const hasBack = screen?.backToken !== undefined && !appState.busyMessage;
  const title = screen?.title || transport.deviceName;
  const sub = screen?.subtitle || (screen?.currentSsid ? `Current Wi-Fi: ${screen.currentSsid}` : `${transport.deviceName} · Connected`);

  return `
    <div class="min-h-dvh flex flex-col items-center p-3 sm:p-6">
      <div class="w-full max-w-lg space-y-3 my-auto">
        <div class="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl shadow-slate-900/5 dark:shadow-black/30 overflow-hidden flex flex-col">
          <!-- Header -->
          <header class="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              ${hasBack ? `
                <button data-action="back" class="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-center hover:border-sky-500 active:scale-95 transition shrink-0" aria-label="Back">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7"/></svg>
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
              <button data-action="disconnect" class="px-2.5 h-8 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-rose-500 hover:text-rose-500 transition">Exit</button>
            </div>
          </header>

          ${appState.banner ? `<div class="px-4 pt-3">${renderBanner()}</div>` : ''}

          <!-- Screen Body -->
          <main class="p-4 sm:p-5 min-h-[340px]">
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
        case 'dismiss-banner':
          appState.banner = null;
          render();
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
      }
    });
  });

  // Direct token buttons (toggle, pick, ap)
  root.querySelectorAll<HTMLElement>('[data-send-token]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tok = btn.dataset.sendToken;
      if (tok !== undefined) void sendToken(tok);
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

  // Prompt submission
  const promptForm = root.querySelector<HTMLFormElement>('[data-form="prompt-input"]');
  if (promptForm && promptField) {
    promptField.focus();
    promptForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const val = promptField.value.replace(/[\r\n]/g, '').trim();
      if (!val) {
        showBanner('error', 'Please enter a value (or tap Back to cancel).');
        render();
        return;
      }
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

function render(): void {
  const root = document.getElementById('app');
  if (!root) return;
  root.innerHTML = appState.transport ? renderConnectedView() : renderConnectView();
  bindEvents(root);
}

// PWA install & offline service worker
window.addEventListener('beforeinstallprompt', (ev) => {
  ev.preventDefault();
  appState.deferredInstall = ev as BeforeInstallPromptEvent;
  render();
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

document.title = qrTitle;
initTheme();
render();
