# BLESerialUI Wire Protocol (v1)

## 1. Framing & Transport
- **Encoding:** UTF-8 text, `\n`-delimited lines (`\r` is stripped on both ends).
- **Supported BLE UART Profiles:**
  - **ESP32 Nordic UART Service (NUS):** Service `6E400001-B5A3-F393-E0A9-E50E24DCCA9E`, RX `6E400002-...` (Write / WriteWithoutResponse), TX `6E400003-...` (Notify).
  - **JDY-23 / HM-10 Transparent UART:** Service `0xFFE0`, Characteristic `0xFFE1` (Notify + Write / WriteWithoutResponse).
- **Packet Chunking:** Outgoing writes/notifications are chunked safely to `MTU - 3` (20-byte fallback for JDY-23 with ~15 ms inter-chunk delay). Receivers buffer chunks until `\n`.

---

## 2. Protocol Handshake (1000 ms Rich vs. Plain-Text Fallback)
1. **MCU detects client connection / subscribe:** sends a single ASCII `ENQ` byte (`0x05`) and starts a **1000 ms** negotiation window.
2. **Rich PWA connects:** immediately sends `@UI 1\n` as soon as notifications are enabled (and also responds `@UI 1\n` if it sees `0x05`).
3. **Timeout:** If no `@UI` line arrives within 1000 ms, MCU sets `richMode = false` and outputs clean plain-text menus compatible with *Serial Bluetooth Terminal*.
4. **Late Upgrade:** If `@UI <ver>\n` arrives at any point later, MCU switches `richMode = true` and redraws the current screen in rich markup.
5. **Disconnect:** MCU resets `richMode = false`.

---

## 3. Markup Syntax (Device → Client)
Lines begin with `@<tag>`. Fields are separated by ` | ` (pipe with optional surrounding spaces). Literal pipes inside text may be escaped as `\|`. Trailing `key:value` pairs act as optional modifiers.

### Screen Containers
Screens are buffered by the client and replace the active view cleanly upon receiving `@end`.

| Tag | Syntax | Description |
| :--- | :--- | :--- |
| `@screen` | `@screen <Title> [\| back:<token>] [\| sub:<subtitle>]` | General menu, status view, or list picker. |
| `@prompt` | `@prompt <Title> [\| back:<token>]` | Single-value input screen (text, number, password). |
| `@form` | `@form <Title> [\| back:<token>] [\| sub:<subtitle>] [\| submit:<SaveLabel>]` | Multi-field form screen with a single Save button. |
| `@wifi` | `@wifi <Title> [\| back:<token>] [\| current:<ssid>]` | Dedicated Wi-Fi scan & AP selection screen. |
| `@end` | `@end` | Commits and renders the buffered screen. |

### Screen Elements (Inside Containers)

| Tag | Syntax | Description |
| :--- | :--- | :--- |
| `@section` | `@section <Heading>` | Subtle section heading / visual group divider inside a menu. |
| `@info` | `@info <Label> \| <Value> [\| id:<id>]` | Read-only status key/value card (optional `id:` enables in-place `@val` live updates). |
| `@chart` | `@chart <Title> [\| unit:<str>] [\| min:<n>] [\| max:<n>] [\| points:<n>]` | Live SVG line chart card (auto-scales if `min`/`max` omitted; default 60 points). |
| `@hint` | `@hint <Text>` | Muted descriptive/helper text. |
| `@link` | `@link <Label> \| <URL>` | Tappable external URL card (opens in new tab). |
| `@item` | `@item <token> \| <Label> [\| <Subtext>] [\| badge:<text>] [\| style:accent\|danger] [\| confirm:<Msg>]` | Action or submenu card. Sends `<token>\n`. |
| `@toggle` | `@toggle <token> \| <Label> \| <0\|1> [\| <Subtext>]` | On/off switch card. Sends `<token>\n`. |
| `@pick` | `@pick <token> \| <Label> [\| selected]` | Single-choice radio row. Sends `<token>\n`. |
| `@input` | `@input text\|number\|password\|pin\|date\|time\|days\|ip [\| value:<cur>] [\| len:<n>] [\| min:<n>] [\| max:<n>] [\| step:<n>] [\| unit:<str>] [\| minlen:<n>] [\| maxlen:<n>] [\| placeholder:<str>]` | Validated input field. Submitting sends `<rawValue>\n`. |
| `@field` | `@field <id> \| <Label> \| text\|password\|number\|toggle\|pin\|date\|time\|days\|ip\|pick [\| value:<cur>] [\| options:<a,b,...>] [\| len:<n>] [\| min:<n>] [\| max:<n>] [\| step:<n>] [\| unit:<str>] [\| minlen:<n>] [\| maxlen:<n>] [\| placeholder:<str>]` | Named field inside a `@form` container. All fields submit together via `@set` + `@save`. |
| `@ap` | `@ap <token> \| <SSID> \| rssi:<dBm> \| sec:open\|wpa` | Wi-Fi access point row with signal bars & lock icon. Sends `<token>\n`. |

#### Specialized `@input` Types
- **`pin`:** Numeric PIN boxes (`len:4` or `len:6` auto-submits once filled; or `minlen`/`maxlen` for variable length). Sends digits e.g. `4829\n`.
- **`date`:** Native date picker (`value:YYYY-MM-DD`, optional `min`/`max`). Sends `YYYY-MM-DD\n`.
- **`time`:** Native time picker (`value:HH:MM`). Sends `HH:MM\n`.
- **`days`:** 7-pill Mon–Sun multi-select bar + presets (`value:1111100`, 7 bits Mon→Sun). Sends 7-bit string e.g. `1111100\n`.
- **`ip`:** 4-octet IPv4 address input (`0–255` per box, auto-advance on `.` or 3 digits, full IP paste). Sends dotted IPv4 string e.g. `192.168.1.50\n`.
- **`pick` (`@field` only):** Single-choice option selector (`value:<0-based index>`, `options:<opt0,opt1,...>` with `\,` escaping). Renders segmented pills for ≤3 options or a dropdown for 4+ options. Sends selected 0-based index via `@set`.

### Transient Feedback & Live Streaming (Sent Anytime Outside `@screen`…`@end`)
- `@busy <Message>` — Loading spinner overlay (cleared automatically by the next screen or banner).
- `@toast <Message>` — Success/info toast banner.
- `@error <Message>` — Error banner.
- `@disconnect [<Reason>]` — Instructs the client to close the BLE connection immediately and return to the Connect screen with an optional reason banner (automatically emitted on inactivity timeout or exhausted PIN attempts).
- `@console [<Title>]` — Switches the client into a full-page live serial monitor view (with Pause/Copy/Clear/Disconnect controls) so the device can exit the menu loop and stream plain debug logs unblocked.
- `@val <id> | <Value>` — Updates the `@info` tile matching `id:<id>` in-place without redrawing the screen.
- `@pt <number>` — Appends a numeric data point to the active `@chart` (e.g. `@pt 2.45`).

---

## 4. Client → Device (Key-less Input)
- **Menu item / Toggle / Pick / AP:** `<token>\n`
- **Back on `@screen` / `@wifi`:** `<backToken>\n` (default `b\n`)
- **Prompt submit:** `<rawValue>\n` (single line; `\r`/`\n` stripped)
- **Prompt cancel/back:** empty line `\n` (or `<backToken>\n` if explicitly specified)
- **Form submit:** one `@set <id> | <value>\n` line per field (escaped `\|` for literal pipes), followed by `@save\n`
- **Form cancel/back:** `<backToken>\n` (default `b\n`)
