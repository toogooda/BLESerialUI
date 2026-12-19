#ifndef BLESERIALUI_H
#define BLESERIALUI_H

#include <Arduino.h>
#include <stdint.h>
#include <stddef.h>
#include "transports/IBLESerialTransport.h"

#ifndef BLESERIALUI_MAX_ITEMS
  #if defined(ESP32)
    #define BLESERIALUI_MAX_ITEMS 20
  #else
    #define BLESERIALUI_MAX_ITEMS 12
  #endif
#endif

#ifndef BLESERIALUI_LINE_BUF
  #if defined(ESP32)
    #define BLESERIALUI_LINE_BUF 128
  #else
    #define BLESERIALUI_LINE_BUF 64
  #endif
#endif

#ifndef BLESERIALUI_TX_BUF
  #if defined(ESP32)
    #define BLESERIALUI_TX_BUF 180
  #else
    #define BLESERIALUI_TX_BUF 40
  #endif
#endif

class BLESerialUI;
class BLESerialMenu;

typedef void (*BLESerialMenuFn)(BLESerialUI& ui);
typedef void (*BLESerialMenuBuilder)(BLESerialMenu& menu);
typedef void (*BLESerialActionFn)(BLESerialUI& ui);
typedef void (*BLESerialSimpleActionFn)();
typedef void (*BLESerialSettingChangedFn)();

enum class BLESerialReadResult : uint8_t {
  Ok = 0,
  Cancelled,
  UpgradedToRich,
  Disconnected,
  Timeout
};

// Declarative menu builder passed into ui.menu("Title", [](BLESerialMenu& m) { ... });
// AVR-safe: zero STL, zero heap allocations.
class BLESerialMenu {
public:
  explicit BLESerialMenu(BLESerialUI& ui);

  // Read-only elements
  void info(const char* label, const char* value);
  void hint(const char* text);
  void link(const char* label, const char* url);

  // Interactive items (auto-numbered 1, 2, 3...)
  void sub(const char* label, BLESerialMenuFn childMenu,
           const char* badge = nullptr, const char* subtext = nullptr);

  void action(const char* label, BLESerialActionFn fn,
              const char* style = nullptr, const char* confirmMsg = nullptr,
              const char* subtext = nullptr);

  void action(const char* label, BLESerialSimpleActionFn fn,
              const char* style = nullptr, const char* confirmMsg = nullptr,
              const char* subtext = nullptr);

  void toggle(const char* label, bool& value, const char* subtext = nullptr);

  void number(const char* label, int& value, int minVal, int maxVal,
              const char* unit = nullptr, int step = 1, const char* hintText = nullptr);

  void number(const char* label, float& value, float minVal, float maxVal,
              const char* unit = nullptr, float step = 0.1f, uint8_t decimals = 1,
              const char* hintText = nullptr);

  void text(const char* label, char* buf, size_t bufSize,
            uint8_t minLen = 0, const char* hintText = nullptr);

  void password(const char* label, char* buf, size_t bufSize,
                uint8_t minLen = 0, uint8_t maxLen = 0, const char* hintText = nullptr);

  void pick(const char* label, int& index, const char* const* options, uint8_t count,
            const char* hintText = nullptr);

private:
  friend class BLESerialUI;

  enum class EntryKind : uint8_t {
    Sub = 0,
    ActionWithUI,
    ActionSimple,
    Toggle,
    IntNumber,
    FloatNumber,
    Text,
    Password,
    Pick
  };

  struct Entry {
    EntryKind kind;
    const char* label;
    const char* hintText;
    const char* unit;
    union {
      BLESerialMenuFn subFn;
      BLESerialActionFn actionUiFn;
      BLESerialSimpleActionFn actionSimpleFn;
      bool* boolPtr;
      int* intPtr;
      float* floatPtr;
      char* strPtr;
    } target;
    const char* const* options;
    size_t bufSize;
    int intMin;
    int intMax;
    int intStep;
    float floatMin;
    float floatMax;
    float floatStep;
    uint8_t optCount;
    uint8_t minLen;
    uint8_t maxLen;
    uint8_t decimals;
  };

  bool addEntry(const Entry& e, uint8_t& outTokenIndex);
  void executeEntry(uint8_t index);

  BLESerialUI& _ui;
  Entry _entries[BLESERIALUI_MAX_ITEMS];
  uint8_t _count = 0;
};

class BLESerialUI {
public:
  explicit BLESerialUI(IBLESerialTransport& transport,
                       uint32_t inputTimeoutMs = 60000UL);

  // Protocol handshake: sends silent 0x05 ENQ and waits up to timeoutMs for "@UI <ver>\n".
  // Returns true if Rich GUI mode is active, false if fell back to plain-text mode.
  bool negotiate(uint16_t timeoutMs = 1000);

  // Full session entry point: negotiates Rich vs Text mode, then runs rootMenu until exit/disconnect.
  void run(BLESerialMenuFn rootMenu, uint16_t handshakeTimeoutMs = 1000);

  // Declarative menu loop (auto-tracks depth so Layer 1 has no Back button and Layers 2+ have back:b).
  void menu(const char* title, BLESerialMenuBuilder builder, const char* subtitle = nullptr);

  // Optional callback fired automatically whenever a menu setting is modified.
  void onSettingChanged(BLESerialSettingChangedFn cb) { _onSettingChanged = cb; }
  void notifySettingChanged() {
    if (_onSettingChanged) _onSettingChanged();
  }

  bool isRichMode() const { return _richMode; }
  void setRichMode(bool enabled) { _richMode = enabled; }
  bool isConnected() { return _transport.isConnected(); }
  IBLESerialTransport& transport() { return _transport; }

  // --- Low-level dual-mode screen primitives ---
  void beginScreen(const char* title, const char* backToken = nullptr, const char* subtitle = nullptr);
  void beginPrompt(const char* title, const char* backToken = "");
  void beginWifi(const char* title, const char* backToken = "b", const char* currentSsid = nullptr);

  void info(const char* label, const char* value);
  void hint(const char* text);
  void link(const char* label, const char* url);

  void item(const char* token, const char* label,
            const char* subtext = nullptr, const char* badge = nullptr,
            const char* style = nullptr, const char* confirmMsg = nullptr);

  void toggleItem(const char* token, const char* label, bool value, const char* subtext = nullptr);
  void pickItem(const char* token, const char* label, bool selected);

  void inputText(const char* currentVal = nullptr, uint8_t minLen = 0, uint8_t maxLen = 0, const char* placeholder = nullptr);
  void inputPassword(uint8_t minLen = 0, uint8_t maxLen = 0, const char* placeholder = nullptr);
  void inputNumber(int currentVal, int minVal, int maxVal, int step = 1, const char* unit = nullptr);
  void inputFloat(float currentVal, float minVal, float maxVal, float step = 0.1f, uint8_t decimals = 1, const char* unit = nullptr);

  void wifiAp(int index, const char* ssid, int rssi, bool secured);
  void endScreen();

  // Transient feedback (outside @screen...@end)
  void busy(const char* message);
  void toast(const char* message);
  void error(const char* message);

  // --- Standalone prompt helpers (work identically in Rich & Text modes) ---
  bool promptText(const char* title, const char* hintText, char* buf, size_t bufSize, uint8_t minLen = 0);
  bool promptPassword(const char* title, const char* hintText, char* buf, size_t bufSize, uint8_t minLen = 0, uint8_t maxLen = 0);
  bool promptNumber(const char* title, const char* hintText, int& value, int minVal, int maxVal, const char* unit = nullptr, int step = 1);
  bool promptFloat(const char* title, const char* hintText, float& value, float minVal, float maxVal, const char* unit = nullptr, float step = 0.1f, uint8_t decimals = 1);
  bool promptPick(const char* title, const char* hintText, int& index, const char* const* options, uint8_t count);

  // --- Key-less line reader (automatically handles late "@UI 1" upgrade) ---
  BLESerialReadResult waitLine(char* buf, size_t bufSize, uint32_t timeoutMs = 0);

private:
  void txChar(char c);
  void txStr(const char* s);
  void txEscaped(const char* s);
  void txLine(const char* s);
  void txFlush();
  bool isHandshakeCommand(const char* line);
  void trimLine(char* s);

  IBLESerialTransport& _transport;
  uint32_t _inputTimeoutMs;
  bool _richMode = false;
  uint8_t _depth = 0;
  const char* _pendingBackToken = nullptr;
  BLESerialSettingChangedFn _onSettingChanged = nullptr;
  uint8_t _txBuf[BLESERIALUI_TX_BUF];
  uint16_t _txLen = 0;
};

#endif // BLESERIALUI_H
