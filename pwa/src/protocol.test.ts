import { describe, expect, it } from 'vitest';
import { chunkBytes } from './ble';
import { ProtocolParser, splitFields, type ProtocolEvent } from './protocol';

describe('splitFields', () => {
  it('splits pipes and preserves escaped pipes', () => {
    expect(splitFields('Gate \\| North | back:b | sub:Main')).toEqual([
      'Gate | North',
      'back:b',
      'sub:Main',
    ]);
  });
});

describe('ProtocolParser', () => {
  it('handles fragmented 20-byte BLE chunks and all v1 widgets', () => {
    const events: ProtocolEvent[] = [];
    const parser = new ProtocolParser((ev) => events.push(ev));

    const payload = [
      '\x05',
      '@screen Gate Settings | back:b | sub:Layer 2',
      '@info Status | Closed',
      '@hint Adjust motor and timer',
      '@link Web UI | http://192.168.1.42/',
      '@item 1 | Auto-Close | Timer & night mode | badge:30s',
      '@item 2 | Factory Reset | style:danger | confirm:Reset all?',
      '@toggle 3 | Safety Beam | 1 | Active',
      '@pick 4 | Medium | selected',
      '@end',
      '@toast Saved!',
      '',
    ].join('\n');

    // Feed in 20-byte JDY-23 style slices
    for (let i = 0; i < payload.length; i += 20) {
      parser.feed(payload.slice(i, i + 20));
    }

    expect(events.some((e) => e.type === 'enq')).toBe(true);
    const screenEv = events.find((e) => e.type === 'screen');
    expect(screenEv && screenEv.type === 'screen').toBe(true);
    if (screenEv && screenEv.type === 'screen') {
      expect(screenEv.screen.title).toBe('Gate Settings');
      expect(screenEv.screen.backToken).toBe('b');
      expect(screenEv.screen.subtitle).toBe('Layer 2');
      expect(screenEv.screen.elements).toHaveLength(7);
      expect(screenEv.screen.elements[4]).toMatchObject({
        kind: 'item',
        token: '2',
        style: 'danger',
        confirm: 'Reset all?',
      });
      expect(screenEv.screen.elements[5]).toMatchObject({
        kind: 'toggle',
        token: '3',
        checked: true,
      });
      expect(screenEv.screen.elements[6]).toMatchObject({
        kind: 'pick',
        token: '4',
        selected: true,
      });
    }

    expect(events.some((e) => e.type === 'toast' && e.message === 'Saved!')).toBe(true);
  });

  it('parses Wi-Fi screen and prompt screen accurately', () => {
    const events: ProtocolEvent[] = [];
    const parser = new ProtocolParser((ev) => events.push(ev));

    parser.feed(
      '@wifi Wi-Fi Setup | back:b | current:HomeNet\n' +
        '@ap 1 | HomeNet | rssi:-54 | sec:wpa\n' +
        '@ap 2 | Guest | rssi:-80 | sec:open\n' +
        '@end\n' +
        '@prompt Close Delay | back:\n' +
        '@input number | value:30 | min:0 | max:300 | step:5 | unit:sec\n' +
        '@end\n'
    );

    const screens = events.filter((e) => e.type === 'screen');
    expect(screens).toHaveLength(2);

    if (screens[0].type === 'screen') {
      expect(screens[0].screen.kind).toBe('wifi');
      expect(screens[0].screen.currentSsid).toBe('HomeNet');
      expect(screens[0].screen.elements[0]).toMatchObject({
        kind: 'ap',
        ssid: 'HomeNet',
        rssi: -54,
        secured: true,
      });
      expect(screens[0].screen.elements[1]).toMatchObject({
        kind: 'ap',
        ssid: 'Guest',
        secured: false,
      });
    }

    if (screens[1].type === 'screen') {
      expect(screens[1].screen.kind).toBe('prompt');
      expect(screens[1].screen.backToken).toBe('');
      expect(screens[1].screen.elements[0]).toMatchObject({
        kind: 'input',
        inputType: 'number',
        value: '30',
        min: 0,
        max: 300,
        step: 5,
        unit: 'sec',
      });
    }
  });

  it('parses section headings and pin, date, time, days inputs', () => {
    const events: ProtocolEvent[] = [];
    const parser = new ProtocolParser((ev) => events.push(ev));

    parser.feed(
      '@screen Schedule | back:b\n' +
        '@section Weekly\n' +
        '@item 1 | Active Days | badge:Weekdays\n' +
        '@end\n' +
        '@prompt PIN | back:\n' +
        '@input pin | len:4\n' +
        '@end\n' +
        '@prompt Holiday | back:\n' +
        '@input date | value:2026-12-25 | min:2026-01-01 | max:2027-12-31\n' +
        '@end\n' +
        '@prompt Open Time | back:\n' +
        '@input time | value:07:30\n' +
        '@end\n' +
        '@prompt Active Days | back:\n' +
        '@input days | value:1111100\n' +
        '@end\n'
    );

    const screens = events.filter((e) => e.type === 'screen');
    expect(screens).toHaveLength(5);

    if (screens[0].type === 'screen') {
      expect(screens[0].screen.elements[0]).toEqual({ kind: 'section', heading: 'Weekly' });
    }
    if (screens[1].type === 'screen') {
      expect(screens[1].screen.elements[0]).toMatchObject({ kind: 'input', inputType: 'pin', len: 4 });
    }
    if (screens[2].type === 'screen') {
      expect(screens[2].screen.elements[0]).toMatchObject({
        kind: 'input',
        inputType: 'date',
        value: '2026-12-25',
        minDate: '2026-01-01',
        maxDate: '2027-12-31',
      });
    }
    if (screens[3].type === 'screen') {
      expect(screens[3].screen.elements[0]).toMatchObject({ kind: 'input', inputType: 'time', value: '07:30' });
    }
    if (screens[4].type === 'screen') {
      expect(screens[4].screen.elements[0]).toMatchObject({ kind: 'input', inputType: 'days', value: '1111100' });
    }
  });

  it('parses live info ids, chart declarations, @val, and @pt updates', () => {
    const events: ProtocolEvent[] = [];
    const parser = new ProtocolParser((ev) => events.push(ev));

    parser.feed(
      '@screen Live Diagnostics | back:b\n' +
        '@info Battery | 12.8V | id:bat\n' +
        '@chart Motor Current | unit:A | min:0 | max:10 | points:50\n' +
        '@end\n' +
        '@val bat | 12.6V\n' +
        '@pt 3.45\n' +
        '@pt 7.20\n'
    );

    const screenEv = events.find((e) => e.type === 'screen');
    expect(screenEv && screenEv.type === 'screen').toBe(true);
    if (screenEv && screenEv.type === 'screen') {
      expect(screenEv.screen.elements[0]).toEqual({
        kind: 'info',
        label: 'Battery',
        value: '12.8V',
        id: 'bat',
      });
      expect(screenEv.screen.elements[1]).toEqual({
        kind: 'chart',
        title: 'Motor Current',
        unit: 'A',
        min: 0,
        max: 10,
        points: 50,
      });
    }

    expect(events.some((e) => e.type === 'val' && e.id === 'bat' && e.value === '12.6V')).toBe(true);
    const pts = events.filter((e) => e.type === 'pt').map((e) => (e.type === 'pt' ? e.value : 0));
    expect(pts).toEqual([3.45, 7.2]);
  });

  it('parses @form containers with all 8 field types', () => {
    const events: ProtocolEvent[] = [];
    const parser = new ProtocolParser((ev) => events.push(ev));

    parser.feed(
      '@form MQTT Credentials | back:b | sub:Broker login | submit:Save Login\n' +
        '@field 1 | Username | text | value:admin | maxlen:30\n' +
        '@field 2 | Password | password | maxlen:30 | placeholder:Leave blank to keep\n' +
        '@field 3 | Port | number | value:1883 | min:1 | max:65535 | step:1\n' +
        '@field 4 | Enabled | toggle | value:1\n' +
        '@field 5 | PIN | pin | value:4829 | len:4\n' +
        '@field 6 | Start Date | date | value:2026-12-25 | min:2026-01-01\n' +
        '@field 7 | Start Time | time | value:07:30\n' +
        '@field 8 | Active Days | days | value:1111100\n' +
        '@field 9 | Broker IP | ip | value:192.168.68.54\n' +
        '@field 10 | Gate Action | pick | value:1 | options:Close Gate,Open Gate\n' +
        '@end\n'
    );

    const screenEv = events.find((e) => e.type === 'screen');
    expect(screenEv && screenEv.type === 'screen').toBe(true);
    if (screenEv && screenEv.type === 'screen') {
      expect(screenEv.screen.kind).toBe('form');
      expect(screenEv.screen.title).toBe('MQTT Credentials');
      expect(screenEv.screen.subtitle).toBe('Broker login');
      expect(screenEv.screen.submitLabel).toBe('Save Login');
      expect(screenEv.screen.backToken).toBe('b');
      expect(screenEv.screen.elements).toHaveLength(10);
      expect(screenEv.screen.elements[0]).toMatchObject({ kind: 'field', id: '1', fieldType: 'text', value: 'admin', maxlen: 30 });
      expect(screenEv.screen.elements[1]).toMatchObject({ kind: 'field', id: '2', fieldType: 'password', placeholder: 'Leave blank to keep' });
      expect(screenEv.screen.elements[2]).toMatchObject({ kind: 'field', id: '3', fieldType: 'number', value: '1883', min: 1, max: 65535 });
      expect(screenEv.screen.elements[3]).toMatchObject({ kind: 'field', id: '4', fieldType: 'toggle', value: '1' });
      expect(screenEv.screen.elements[4]).toMatchObject({ kind: 'field', id: '5', fieldType: 'pin', value: '4829', len: 4 });
      expect(screenEv.screen.elements[5]).toMatchObject({ kind: 'field', id: '6', fieldType: 'date', value: '2026-12-25', minDate: '2026-01-01' });
      expect(screenEv.screen.elements[6]).toMatchObject({ kind: 'field', id: '7', fieldType: 'time', value: '07:30' });
      expect(screenEv.screen.elements[7]).toMatchObject({ kind: 'field', id: '8', fieldType: 'days', value: '1111100' });
      expect(screenEv.screen.elements[8]).toMatchObject({ kind: 'field', id: '9', fieldType: 'ip', value: '192.168.68.54' });
      expect(screenEv.screen.elements[9]).toMatchObject({ kind: 'field', id: '10', fieldType: 'pick', value: '1', options: ['Close Gate', 'Open Gate'] });
    }
  });

  it('recovers cleanly when stray partial bytes precede ENQ and @prompt', () => {
    const events: ProtocolEvent[] = [];
    const parser = new ProtocolParser((ev) => events.push(ev));

    parser.feed('...\x05@prompt Gate Access PIN | back:\n@input pin | len:4\n@end\n');

    expect(events.some((e) => e.type === 'enq')).toBe(true);
    const screenEv = events.find((e) => e.type === 'screen');
    expect(screenEv && screenEv.type === 'screen').toBe(true);
    if (screenEv && screenEv.type === 'screen') {
      expect(screenEv.screen.kind).toBe('prompt');
      expect(screenEv.screen.title).toBe('Gate Access PIN');
      expect(screenEv.screen.elements).toHaveLength(1);
    }
  });

  it('parses @disconnect with and without reason', () => {
    const events: ProtocolEvent[] = [];
    const parser = new ProtocolParser((ev) => events.push(ev));

    parser.feed('@disconnect Session timed out\n@disconnect\n');

    const discEvents = events.filter((e) => e.type === 'disconnect');
    expect(discEvents).toHaveLength(2);
    expect(discEvents[0]).toEqual({ type: 'disconnect', reason: 'Session timed out' });
    expect(discEvents[1]).toEqual({ type: 'disconnect', reason: '' });
  });

  it('parses @console with and without title', () => {
    const events: ProtocolEvent[] = [];
    const parser = new ProtocolParser((ev) => events.push(ev));

    parser.feed('@console Serial Debug\n@console\n');

    const consoleEvents = events.filter((e) => e.type === 'console');
    expect(consoleEvents).toHaveLength(2);
    expect(consoleEvents[0]).toEqual({ type: 'console', title: 'Serial Debug' });
    expect(consoleEvents[1]).toEqual({ type: 'console', title: 'Serial Console' });
  });
});

describe('chunkBytes', () => {
  it('splits payloads into safe 20-byte BLE chunks', () => {
    const data = new TextEncoder().encode('1234567890123456789012345');
    const chunks = chunkBytes(data, 20);
    expect(chunks).toHaveLength(2);
    expect(chunks[0].length).toBe(20);
    expect(chunks[1].length).toBe(5);
  });
});
