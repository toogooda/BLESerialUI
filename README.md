# BLESerialUI

**Modern, firmware-driven graphical setup UI over BLE UART for ESP32 & Arduino (JDY-23) — powered by a zero-install Web Bluetooth PWA.**

<img width="342" height="343" alt="image" src="https://github.com/user-attachments/assets/096ce886-0510-4a0f-973d-cdb485b6bc9e" />

> **Live App (no install or setup required):** **[https://toogooda.github.io/BLESerialUI/](https://toogooda.github.io/BLESerialUI/)**  
> Open in **Chrome** (Android) or **Edge / Chrome** (Windows) — includes an offline install option and a built-in Interactive Demo.

Replace cryptic serial terminals with modern touch/mouse cards, toggles, pickers, PIN boxes, date/time/day schedules, live telemetry charts, and Wi-Fi setup screens—while keeping **automatic plain-text fallback** for *Serial Bluetooth Terminal* and USB serial monitors.

## Highlights
- **Zero-Install Client (Windows & Android):** Static Web Bluetooth PWA hosted free on **GitHub Pages**. Share one QR code—runs in Chrome (Android) and Edge/Chrome (Windows), installs to Home Screen/Desktop with no app-store review or sideload warnings, and works **100% offline** once cached.
- **Smart Bluetooth Filtering:** Automatically hides unrelated home Bluetooth devices by filtering to **ESP32 Nordic UART Service (NUS)** and **JDY-23 (`0xFFE0`)**. Supports product-specific QR codes via `?prefix=Gate&title=Gate%20Setup`.
- **Automatic Text Fallback (1000 ms Handshake):** On connect, the MCU sends silent ASCII `ENQ` (`0x05`). If the PWA replies `@UI 1`, Rich GUI mode activates immediately; otherwise after 1000 ms it falls back cleanly to plain-text menus.
- **Key-less Input:** Every tap or form submission sends plain values (`1\n`, `b\n`, `30\n`, `MyPass\n`)—Rich GUI and plain terminals send identical bytes to your firmware.
- **Ultra-Clean Arduino & ESP32 C++ Library:** Zero STL / zero dynamic heap in the core engine—compiles on AVR Arduino (Uno/Nano/Mega + JDY-23) and ESP32 in both **Arduino IDE** and **PlatformIO**.
- **Automatic NimBLE-Arduino Support (ESP32):** Simply add `h2zero/NimBLE-Arduino` (`^1.4.3` on Arduino-ESP32 Core 2.x, or `^2.x` on Core 3.x) to your project — `Esp32BleTransport` detects it automatically with zero build flags, cutting Flash usage by ~40–50% and freeing ~80 KB of RAM for rock-solid Wi-Fi + BLE coexistence (with automatic fallback to built-in ESP32 BLE if NimBLE is not installed).

## Repository Layout
```text
BLESerialUI/
├── pwa/                  # Web Bluetooth PWA (TypeScript + Vite + Tailwind)
├── firmware/             # Reusable Arduino & ESP32 C++ library (BLESerialUI)
│   ├── src/              # Core engine, StreamTransport, Esp32BleTransport, Esp32WifiUI
│   └── examples/         # 3-layer Gate Controller (JDY-23) & ESP32 Wi-Fi + Menu
├── docs/protocol.md      # Micro-markdown wire protocol specification (v1)
└── .github/workflows/    # Automatic GitHub Pages deployment for /pwa
```

## Quick Start — Firmware (3-Layer Menu)
```cpp
#include <BLESerialUI.h>
#include <transports/StreamTransport.h> // or <transports/Esp32BleTransport.h>

bool autoCloseOn = true;
int  closeDelay  = 30;
int  forceLimit  = 1;
const char* FORCES[] = { "Low", "Medium", "High" };

void menuAutoClose(BLESerialUI& ui) {
  ui.menu("Auto-Close", [](BLESerialMenu& m) {
    m.toggle("Enabled",     autoCloseOn);
    m.number("Close Delay", closeDelay, 0, 300, "sec");
  });
}

void menuGate(BLESerialUI& ui) {
  ui.menu("Gate Settings", [](BLESerialMenu& m) {
    m.sub ("Auto-Close",  menuAutoClose, autoCloseOn ? "On" : "Off");
    m.pick("Force Limit", forceLimit,    FORCES, 3);
  });
}

void menuMain(BLESerialUI& ui) {
  ui.menu("Gate Controller", [](BLESerialMenu& m) {
    m.info("Status", "Closed");
    m.sub ("Gate Settings", menuGate);
  });
}
```

## Local PWA Development (Contributors Only)
Customers and firmware users do **not** need Node.js or `npm` — just use the hosted app at **https://toogooda.github.io/BLESerialUI/**.

If you want to edit and preview the PWA source code locally:
```powershell
cd pwa
npm install
npm run dev
```
Open `http://localhost:5173/` in **Edge** or **Chrome** (includes a built-in **Interactive Demo** mode so you can test the full UI without hardware connected).

## License
Licensed under the **GNU General Public License v3.0** — see [LICENSE](LICENSE).
