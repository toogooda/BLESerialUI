export type ScreenKind = 'screen' | 'prompt' | 'form' | 'wifi';

export interface SectionElement {
  kind: 'section';
  heading: string;
}

export interface InfoElement {
  kind: 'info';
  label: string;
  value: string;
  id?: string;
}

export interface ChartElement {
  kind: 'chart';
  title: string;
  unit?: string;
  min?: number;
  max?: number;
  points: number;
}

export interface HintElement {
  kind: 'hint';
  text: string;
}

export interface LinkElement {
  kind: 'link';
  label: string;
  url: string;
}

export interface ItemElement {
  kind: 'item';
  token: string;
  label: string;
  subtext?: string;
  badge?: string;
  style?: 'accent' | 'danger';
  confirm?: string;
}

export interface ToggleElement {
  kind: 'toggle';
  token: string;
  label: string;
  checked: boolean;
  subtext?: string;
}

export interface PickElement {
  kind: 'pick';
  token: string;
  label: string;
  selected: boolean;
}

export interface InputElement {
  kind: 'input';
  inputType: 'text' | 'number' | 'password' | 'pin' | 'date' | 'time' | 'days' | 'ip';
  value?: string;
  len?: number;
  min?: number;
  max?: number;
  minDate?: string;
  maxDate?: string;
  step?: number;
  unit?: string;
  minlen?: number;
  maxlen?: number;
  placeholder?: string;
}

export type FieldType = 'text' | 'number' | 'password' | 'toggle' | 'pin' | 'date' | 'time' | 'days' | 'ip' | 'pick';

export interface FieldElement {
  kind: 'field';
  id: string;
  label: string;
  fieldType: FieldType;
  value?: string;
  len?: number;
  min?: number;
  max?: number;
  minDate?: string;
  maxDate?: string;
  step?: number;
  unit?: string;
  minlen?: number;
  maxlen?: number;
  placeholder?: string;
  options?: string[];
}

export interface ApElement {
  kind: 'ap';
  token: string;
  ssid: string;
  rssi: number;
  secured: boolean;
}

export type ScreenElement =
  | SectionElement
  | InfoElement
  | ChartElement
  | HintElement
  | LinkElement
  | ItemElement
  | ToggleElement
  | PickElement
  | InputElement
  | FieldElement
  | ApElement;

export interface UiScreen {
  kind: ScreenKind;
  title: string;
  backToken?: string; // undefined = no back button; "" = prompt empty-line cancel; "b" = send "b\n"
  subtitle?: string;
  submitLabel?: string;
  currentSsid?: string;
  elements: ScreenElement[];
}

export type ProtocolEvent =
  | { type: 'enq' }
  | { type: 'screen'; screen: UiScreen }
  | { type: 'busy'; message: string }
  | { type: 'toast'; message: string }
  | { type: 'error'; message: string }
  | { type: 'disconnect'; reason: string }
  | { type: 'console'; title: string }
  | { type: 'val'; id: string; value: string }
  | { type: 'pt'; value: number }
  | { type: 'raw'; line: string };

/**
 * Splits a protocol payload on unescaped '|' characters and trims each segment,
 * then unescapes '\|' -> '|'.
 */
export function splitFields(raw: string): string[] {
  const parts: string[] = [];
  let cur = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length && raw[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (ch === '|') {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  parts.push(cur.trim());
  return parts;
}

function parseModifiers(parts: string[], startIndex: number): {
  positional: string[];
  mods: Record<string, string>;
  flags: Set<string>;
} {
  const positional: string[] = [];
  const mods: Record<string, string> = {};
  const flags = new Set<string>();

  for (let i = startIndex; i < parts.length; i++) {
    const part = parts[i];
    const colonIdx = part.indexOf(':');
    if (colonIdx > 0) {
      const key = part.slice(0, colonIdx).trim().toLowerCase();
      const val = part.slice(colonIdx + 1).trim();
      if (/^[a-z_]+$/.test(key)) {
        mods[key] = val;
        continue;
      }
    }
    if (part.toLowerCase() === 'selected') {
      flags.add('selected');
      continue;
    }
    positional.push(part);
  }

  return { positional, mods, flags };
}

function toOptionalNum(v: string | undefined): number | undefined {
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function splitEscapedComma(raw: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length && raw[i + 1] === ',') {
      cur += ',';
      i++;
    } else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export class ProtocolParser {
  private buffer = '';
  private draft: UiScreen | null = null;
  private readonly onEvent: (ev: ProtocolEvent) => void;

  constructor(onEvent: (ev: ProtocolEvent) => void) {
    this.onEvent = onEvent;
  }

  reset(): void {
    this.buffer = '';
    this.draft = null;
  }

  feed(chunk: string): void {
    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i];
      if (ch === '\x05') {
        if (this.buffer.length > 0) {
          this.processLine(this.buffer);
          this.buffer = '';
        }
        this.onEvent({ type: 'enq' });
        continue;
      }
      if (ch === '\r') continue;
      if (ch === '\n') {
        const line = this.buffer;
        this.buffer = '';
        this.processLine(line);
      } else {
        this.buffer += ch;
      }
    }
  }

  private processLine(rawLine: string): void {
    const line = rawLine.trim();
    if (!line) return;

    this.onEvent({ type: 'raw', line });

    if (!line.startsWith('@')) {
      return;
    }

    const spaceIdx = line.indexOf(' ');
    const tag = (spaceIdx === -1 ? line : line.slice(0, spaceIdx)).toLowerCase();
    const rest = spaceIdx === -1 ? '' : line.slice(spaceIdx + 1).trim();

    switch (tag) {
      case '@screen':
      case '@prompt':
      case '@form':
      case '@wifi': {
        const parts = splitFields(rest);
        const title = parts[0] || (tag === '@wifi' ? 'Wi-Fi Setup' : tag === '@form' ? 'Settings' : 'Menu');
        const { mods } = parseModifiers(parts, 1);
        const kind: ScreenKind =
          tag === '@prompt' ? 'prompt' : tag === '@form' ? 'form' : tag === '@wifi' ? 'wifi' : 'screen';
        this.draft = {
          kind,
          title,
          backToken: 'back' in mods ? mods.back : (kind === 'prompt' ? '' : kind === 'form' ? 'b' : undefined),
          subtitle: mods.sub,
          submitLabel: mods.submit || undefined,
          currentSsid: mods.current,
          elements: [],
        };
        break;
      }

      case '@end': {
        if (this.draft) {
          const completed = this.draft;
          this.draft = null;
          this.onEvent({ type: 'screen', screen: completed });
        }
        break;
      }

      case '@busy':
        this.onEvent({ type: 'busy', message: rest || 'Please wait...' });
        break;

      case '@toast':
        this.onEvent({ type: 'toast', message: rest });
        break;

      case '@error':
        this.onEvent({ type: 'error', message: rest });
        break;

      case '@disconnect':
        this.onEvent({ type: 'disconnect', reason: rest });
        break;

      case '@console':
        this.draft = null;
        this.onEvent({ type: 'console', title: rest || 'Serial Console' });
        break;

      case '@val': {
        const parts = splitFields(rest);
        if (parts.length >= 2 && parts[0]) {
          this.onEvent({ type: 'val', id: parts[0], value: parts[1] });
        }
        break;
      }

      case '@pt': {
        const n = Number(rest.trim());
        if (Number.isFinite(n)) {
          this.onEvent({ type: 'pt', value: n });
        }
        break;
      }

      case '@section': {
        if (!this.draft || !rest) break;
        this.draft.elements.push({ kind: 'section', heading: splitFields(rest).join(' | ') });
        break;
      }

      case '@info': {
        if (!this.draft) break;
        const parts = splitFields(rest);
        const { mods } = parseModifiers(parts, 2);
        if (parts.length >= 2) {
          this.draft.elements.push({
            kind: 'info',
            label: parts[0],
            value: parts[1],
            id: mods.id || undefined,
          });
        } else if (parts[0]) {
          this.draft.elements.push({ kind: 'info', label: '', value: parts[0] });
        }
        break;
      }

      case '@chart': {
        if (!this.draft) break;
        const parts = splitFields(rest);
        const { mods } = parseModifiers(parts, 1);
        const pts = toOptionalNum(mods.points);
        this.draft.elements.push({
          kind: 'chart',
          title: parts[0] || 'Live Chart',
          unit: mods.unit || undefined,
          min: toOptionalNum(mods.min),
          max: toOptionalNum(mods.max),
          points: pts && pts >= 5 ? Math.min(300, Math.round(pts)) : 60,
        });
        break;
      }

      case '@hint': {
        if (!this.draft || !rest) break;
        this.draft.elements.push({ kind: 'hint', text: splitFields(rest).join(' | ') });
        break;
      }

      case '@link': {
        if (!this.draft) break;
        const parts = splitFields(rest);
        if (parts.length >= 2) {
          this.draft.elements.push({ kind: 'link', label: parts[0], url: parts[1] });
        } else if (parts[0]) {
          this.draft.elements.push({ kind: 'link', label: parts[0], url: parts[0] });
        }
        break;
      }

      case '@item': {
        if (!this.draft) break;
        const parts = splitFields(rest);
        if (parts.length < 2) break;
        const { positional, mods } = parseModifiers(parts, 2);
        const styleVal = mods.style === 'accent' || mods.style === 'danger' ? mods.style : undefined;
        this.draft.elements.push({
          kind: 'item',
          token: parts[0],
          label: parts[1],
          subtext: positional[0] || undefined,
          badge: mods.badge || undefined,
          style: styleVal,
          confirm: mods.confirm || undefined,
        });
        break;
      }

      case '@toggle': {
        if (!this.draft) break;
        const parts = splitFields(rest);
        if (parts.length < 3) break;
        const checked = parts[2] === '1' || parts[2].toLowerCase() === 'true' || parts[2].toLowerCase() === 'on';
        this.draft.elements.push({
          kind: 'toggle',
          token: parts[0],
          label: parts[1],
          checked,
          subtext: parts[3] || undefined,
        });
        break;
      }

      case '@pick': {
        if (!this.draft) break;
        const parts = splitFields(rest);
        if (parts.length < 2) break;
        const { flags } = parseModifiers(parts, 2);
        this.draft.elements.push({
          kind: 'pick',
          token: parts[0],
          label: parts[1],
          selected: flags.has('selected'),
        });
        break;
      }

      case '@input': {
        if (!this.draft) break;
        const parts = splitFields(rest);
        const rawType = (parts[0] || 'text').toLowerCase();
        const validTypes = ['text', 'number', 'password', 'pin', 'date', 'time', 'days', 'ip'] as const;
        const inputType = (validTypes as readonly string[]).includes(rawType)
          ? (rawType as InputElement['inputType'])
          : 'text';
        const { mods } = parseModifiers(parts, 1);
        this.draft.elements.push({
          kind: 'input',
          inputType,
          value: mods.value,
          len: toOptionalNum(mods.len),
          min: inputType === 'date' ? undefined : toOptionalNum(mods.min),
          max: inputType === 'date' ? undefined : toOptionalNum(mods.max),
          minDate: inputType === 'date' ? mods.min : undefined,
          maxDate: inputType === 'date' ? mods.max : undefined,
          step: toOptionalNum(mods.step),
          unit: mods.unit,
          minlen: toOptionalNum(mods.minlen),
          maxlen: toOptionalNum(mods.maxlen),
          placeholder: mods.placeholder,
        });
        break;
      }

      case '@field': {
        if (!this.draft) break;
        const parts = splitFields(rest);
        if (parts.length < 3) break;
        const rawType = (parts[2] || 'text').toLowerCase();
        const validTypes: readonly FieldType[] = ['text', 'number', 'password', 'toggle', 'pin', 'date', 'time', 'days', 'ip', 'pick'];
        const fieldType: FieldType = (validTypes as readonly string[]).includes(rawType)
          ? (rawType as FieldType)
          : 'text';
        const { mods } = parseModifiers(parts, 3);
        this.draft.elements.push({
          kind: 'field',
          id: parts[0],
          label: parts[1],
          fieldType,
          value: mods.value,
          len: toOptionalNum(mods.len),
          min: fieldType === 'date' ? undefined : toOptionalNum(mods.min),
          max: fieldType === 'date' ? undefined : toOptionalNum(mods.max),
          minDate: fieldType === 'date' ? mods.min : undefined,
          maxDate: fieldType === 'date' ? mods.max : undefined,
          step: toOptionalNum(mods.step),
          unit: mods.unit,
          minlen: toOptionalNum(mods.minlen),
          maxlen: toOptionalNum(mods.maxlen),
          placeholder: mods.placeholder,
          options: fieldType === 'pick' && mods.options ? splitEscapedComma(mods.options) : undefined,
        });
        break;
      }

      case '@ap': {
        if (!this.draft) break;
        const parts = splitFields(rest);
        if (parts.length < 2) break;
        const { mods } = parseModifiers(parts, 2);
        const rssi = toOptionalNum(mods.rssi) ?? -70;
        const secured = (mods.sec || 'wpa').toLowerCase() !== 'open';
        this.draft.elements.push({
          kind: 'ap',
          token: parts[0],
          ssid: parts[1],
          rssi,
          secured,
        });
        break;
      }

      default:
        break;
    }
  }
}
