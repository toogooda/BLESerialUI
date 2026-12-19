// GateController_JDY23 — 3-Layer Menu Example for Arduino (AVR/Uno/Nano) + JDY-23 BLE 5.0
// Wire JDY-23 TX -> Pin 10, JDY-23 RX -> Pin 11 (via 3.3V divider on 5V Arduino).
// Works with the BLESerialUI PWA AND falls back to plain text in Serial Bluetooth Terminal.

#include <Arduino.h>
#include <SoftwareSerial.h>
#include <BLESerialUI.h>
#include <transports/StreamTransport.h>

SoftwareSerial jdySerial(10, 11); // RX, TX
StreamTransport transport(jdySerial, 20, 15); // 20-byte chunks, 15 ms pacing for JDY-23
BLESerialUI ui(transport);

// --- Device Settings ---
bool autoCloseOn  = true;
int  closeDelay   = 30;
int  nightMode    = 1;
int  forceLimit   = 1;
int  softStopCm   = 25;
bool safetyBeam   = true;
char adminPin[9]  = "4829";

const char* const NIGHT_MODES[]  = { "Off", "Dusk to Dawn", "Scheduled" };
const char* const FORCE_LEVELS[] = { "Low", "Medium", "High" };

void saveSettings() {
  // Persist settings to EEPROM here
  Serial.println(F("[Gate] Settings saved."));
}

void triggerGate(BLESerialUI& uiRef) {
  uiRef.busy("Activating gate relay...");
  delay(500);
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
  uiRef.toast("Defaults restored");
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
    m.info  ("Battery",       "12.8V");
    m.sub   ("Gate Settings", menuGateSettings, nullptr, "Auto-close, motor & PIN");
    m.action("Trigger Gate",  triggerGate,  "accent", nullptr, "Open / close cycle");
    m.action("Factory Reset", factoryReset, "danger", "Erase all gate settings?", "Restore defaults");
  });
}

void setup() {
  Serial.begin(115200);
  jdySerial.begin(9600);
  ui.onSettingChanged(saveSettings);
  Serial.println(F("Gate Controller ready on JDY-23 BLE."));
}

void loop() {
  // Start session as soon as any client sends handshake ("@UI 1") or presses Enter
  if (transport.available() > 0) {
    ui.run(menuMain);
  }
}
