// ESP32_WiFiAndMenu — 3-Layer Menu + Built-in BLE NUS + Wi-Fi Setup + Schedule & PIN for ESP32
// Works with the BLESerialUI PWA AND falls back cleanly to plain text in Serial Bluetooth Terminal.

#include <Arduino.h>
#include <WiFi.h>
#include <BLESerialUI.h>
#include <transports/Esp32BleTransport.h>
#include <helpers/Esp32WifiUI.h>

Esp32BleTransport bleTransport("Gate-ESP32");
BLESerialUI ui(bleTransport);

// --- Device Settings ---
char wifiSsid[33]     = "";
char wifiPass[65]     = "";
bool autoCloseOn      = true;
int  closeDelay       = 30;
int  nightMode        = 1;
int  forceLimit       = 1;
int  softStopCm       = 25;
bool safetyBeam       = true;
char adminPin[5]      = "4829";
uint8_t schedDays     = BLESERIALUI_WEEKDAYS;
char schedOpenTime[6] = "07:00";
char schedCloseTime[6]= "22:00";
char holidayDate[11]  = "2026-12-25";
uint8_t motorPulseTicks = 0;
bool gateOpenState = false;

const char* const NIGHT_MODES[]  = { "Off", "Dusk to Dawn", "Scheduled" };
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
  if (!uiRef.requirePin("Confirm Admin PIN", adminPin, 3, "Enter 4-digit PIN (default 4829) to reset")) {
    return;
  }
  autoCloseOn = true;
  closeDelay  = 30;
  nightMode   = 1;
  forceLimit  = 1;
  softStopCm  = 25;
  safetyBeam  = true;
  schedDays   = BLESERIALUI_WEEKDAYS;
  strcpy(adminPin, "4829");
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

void menuSchedule(BLESerialUI& uiRef) {
  uiRef.menu("Schedule", [](BLESerialMenu& m) {
    m.section("Weekly Schedule");
    m.days("Active Days",  schedDays,      "Days the schedule runs");
    m.time("Open Time",    schedOpenTime,  sizeof(schedOpenTime),  "Gate stays open from");
    m.time("Close Time",   schedCloseTime, sizeof(schedCloseTime), "Gate locks closed at");
    m.section("Exceptions");
    m.date("Holiday Date", holidayDate,    sizeof(holidayDate),    "Next holiday override");
  });
}

// --- Layer 2 Menu ---
void menuGateSettings(BLESerialUI& uiRef) {
  uiRef.menu("Gate Settings", [](BLESerialMenu& m) {
    static char daysBadge[28];
    BLESerialUI::formatDaysBadge(schedDays, daysBadge, sizeof(daysBadge));

    m.section("Operation");
    m.sub   ("Auto-Close",     menuAutoClose, autoCloseOn ? "On" : "Off", "Timer & night mode");
    m.sub   ("Schedule",       menuSchedule,  daysBadge,                  "Days, open/close time & holiday");
    m.sub   ("Motor Settings", menuMotor,     FORCE_LEVELS[forceLimit],   "Force & soft-stop");
    m.section("Security & Safety");
    m.pin   ("Admin PIN",      adminPin, sizeof(adminPin), 4,             "4-digit keypad & reset PIN");
    m.toggle("Safety Beam",    safetyBeam,    "Stop gate if obstructed");
  });
}

void drawDiagnosticsScreen(BLESerialUI& uiRef) {
  uiRef.beginScreen("Live Diagnostics", "b", "Streaming live telemetry");
  uiRef.info ("Gate State", gateOpenState ? "Open" : "Closed", "state");
  uiRef.info ("Battery",    "12.82 V", "bat");
  uiRef.info ("Wi-Fi RSSI", WiFi.isConnected() ? "-54 dBm" : "Offline", "rssi");
  uiRef.chart("Motor Current", "A", 0.0f, 10.0f, 50);
  uiRef.item ("1", "Pulse Gate Motor", "Watch inrush & travel current live", nullptr, "accent");
  uiRef.endScreen();
}

void screenDiagnostics(BLESerialUI& uiRef) {
  drawDiagnosticsScreen(uiRef);
  uiRef.liveLoop(
    400,
    [](BLESerialUI& u) {
      static uint16_t step = 0;
      step++;
      float amps = 0.18f + 0.05f * sinf(step * 0.4f);
      if (motorPulseTicks > 0) {
        if (motorPulseTicks >= 9) {
          amps = 7.2f; // Inrush spike
        } else if (motorPulseTicks >= 3) {
          amps = 3.4f + 0.35f * sinf(step * 0.9f); // Steady gate travel
        } else {
          amps = 1.3f; // Soft-stop ramp down
        }
        motorPulseTicks--;
        if (motorPulseTicks == 0) {
          gateOpenState = !gateOpenState;
          u.updateValue("state", gateOpenState ? "Open" : "Closed");
        }
      }

      char batBuf[16];
      float volts = 12.84f - (amps * 0.09f);
      dtostrf(volts, 0, 2, batBuf);
      strcat(batBuf, " V");
      u.updateValue("bat", batBuf);

      if (WiFi.isConnected()) {
        char rssiBuf[16];
        snprintf(rssiBuf, sizeof(rssiBuf), "%d dBm", WiFi.RSSI());
        u.updateValue("rssi", rssiBuf);
      }

      u.chartPoint(amps, 2);
    },
    [](BLESerialUI& u, const char* cmd) -> bool {
      if (strcmp(cmd, "1") == 0) {
        motorPulseTicks = 10;
        u.updateValue("state", gateOpenState ? "Closing..." : "Opening...");
        u.toast("Motor cycle started");
        return true;
      }
      return !(strcmp(cmd, "b") == 0 || strcmp(cmd, "B") == 0);
    },
    drawDiagnosticsScreen
  );
}

// --- Layer 1 (Root Menu) ---
void menuMain(BLESerialUI& uiRef) {
  uiRef.menu("Gate Controller", [](BLESerialMenu& m) {
    m.info("Status", gateOpenState ? "Open" : "Closed");
    m.info("Wi-Fi",  WiFi.isConnected() ? wifiSsid : "Not connected");
    if (WiFi.isConnected()) {
      static char url[48];
      snprintf(url, sizeof(url), "http://%s/", WiFi.localIP().toString().c_str());
      m.link("Open Web Interface", url);
    }
    m.section("Configuration");
    m.sub   ("Gate Settings",    menuGateSettings,  nullptr, "Auto-close, schedule, motor & PIN");
    m.action("Wi-Fi Setup",      openWifiSetup,     nullptr, nullptr, "Scan & connect to Wi-Fi");
    m.action("Live Diagnostics", screenDiagnostics, nullptr, nullptr, "Live telemetry & motor current chart");
    m.section("Quick Actions");
    m.action("Trigger Gate",  triggerGate,      "accent", nullptr, "Open / close cycle");
    m.action("Factory Reset", factoryReset,     "danger", "Reset all saved settings?", "Requires Admin PIN (4829)");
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
