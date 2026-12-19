// ESP32_WiFiAndMenu — 3-Layer Menu + Built-in BLE NUS + Wi-Fi Setup for ESP32
// Works with the BLESerialUI PWA AND falls back cleanly to plain text in Serial Bluetooth Terminal.

#include <Arduino.h>
#include <WiFi.h>
#include <BLESerialUI.h>
#include <transports/Esp32BleTransport.h>
#include <helpers/Esp32WifiUI.h>

Esp32BleTransport bleTransport("Gate-ESP32");
BLESerialUI ui(bleTransport);

// --- Device Settings ---
char wifiSsid[33] = "";
char wifiPass[65] = "";
bool autoCloseOn  = true;
int  closeDelay   = 30;
int  nightMode    = 1;
int  forceLimit   = 1;
int  softStopCm   = 25;
bool safetyBeam   = true;
char adminPin[9]  = "4829";

const char* const NIGHT_MODES[]  = { "Off", "Dusk to Dawn", "Scheduled (22:00-06:00)" };
const char* const FORCE_LEVELS[] = { "Low (Light gate)", "Medium (Standard)", "High (Heavy gate)" };

void saveSettings() {
  Serial.println("[ESP32] Settings saved.");
}

void openWifiSetup(BLESerialUI& uiRef) {
  runEsp32WifiSetup(uiRef, wifiSsid, sizeof(wifiSsid), wifiPass, sizeof(wifiPass));
}

void triggerGate(BLESerialUI& uiRef) {
  uiRef.busy("Activating gate relay...");
  delay(600);
  uiRef.toast("Gate triggered");
}

void factoryReset(BLESerialUI& uiRef) {
  autoCloseOn = true;
  closeDelay  = 30;
  nightMode   = 1;
  forceLimit  = 1;
  softStopCm  = 25;
  safetyBeam  = true;
  strcpy(adminPin, "1234");
  saveSettings();
  uiRef.toast("Factory defaults restored");
}

// --- Layer 3 Menus ---
void menuAutoClose(BLESerialUI& uiRef) {
  uiRef.menu("Auto-Close", [](BLESerialMenu& m) {
    m.toggle("Auto-Close Enabled", autoCloseOn, "Close automatically after delay");
    m.number("Close Delay",        closeDelay, 0, 300, "sec", 5, "Seconds before closing");
    m.pick  ("Night Mode",         nightMode,  NIGHT_MODES, 3, "Automatic night lock");
  });
}

void menuMotor(BLESerialUI& uiRef) {
  uiRef.menu("Motor Settings", [](BLESerialMenu& m) {
    m.pick  ("Force Limit",        forceLimit, FORCE_LEVELS, 3, "Obstacle sensitivity");
    m.number("Soft-Stop Distance", softStopCm, 5, 60, "cm", 5, "Slowdown zone before latch");
  });
}

// --- Layer 2 Menu ---
void menuGateSettings(BLESerialUI& uiRef) {
  uiRef.menu("Gate Settings", [](BLESerialMenu& m) {
    m.sub     ("Auto-Close",     menuAutoClose, autoCloseOn ? "On" : "Off", "Timer & night mode");
    m.sub     ("Motor Settings", menuMotor,     FORCE_LEVELS[forceLimit],   "Force & soft-stop");
    m.password("Admin PIN",      adminPin, sizeof(adminPin), 4, 8,          "4-8 digit keypad PIN");
    m.toggle  ("Safety Beam",    safetyBeam,    "Stop gate if obstructed");
  });
}

// --- Layer 1 (Root Menu) ---
void menuMain(BLESerialUI& uiRef) {
  uiRef.menu("Gate Controller", [](BLESerialMenu& m) {
    m.info  ("Status",        "Closed");
    m.info  ("Wi-Fi",         WiFi.isConnected() ? wifiSsid : "Not connected");
    if (WiFi.isConnected()) {
      static char url[48];
      snprintf(url, sizeof(url), "http://%s/", WiFi.localIP().toString().c_str());
      m.link("Open Web Interface", url);
    }
    m.sub   ("Gate Settings", menuGateSettings, nullptr, "Auto-close, motor & PIN");
    m.action("Wi-Fi Setup",   openWifiSetup,    nullptr, nullptr, "Scan & connect to Wi-Fi");
    m.action("Trigger Gate",  triggerGate,      "accent", nullptr, "Open / close cycle");
    m.action("Factory Reset", factoryReset,     "danger", "Reset all saved settings?", "Restore defaults");
  });
}

void setup() {
  Serial.begin(115200);
  WiFi.setSleep(true); // BLE + Wi-Fi radio coexistence
  bleTransport.begin();
  ui.onSettingChanged(saveSettings);
  Serial.println("ESP32 BLE advertising as Gate-ESP32");
}

void loop() {
  // Wait for a BLE client to subscribe to TX notifications before starting 1000ms handshake
  if (bleTransport.isSubscribed()) {
    Serial.println("[BLE] Client subscribed -> starting BLESerialUI session...");
    ui.run(menuMain, 1000);
    Serial.println("[BLE] Session ended.");
  }
  delay(50);
}
