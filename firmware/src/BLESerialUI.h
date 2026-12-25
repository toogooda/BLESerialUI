#ifndef BLESERIALUI_H
#define BLESERIALUI_H

#include <Arduino.h>
#include <math.h>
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

#ifndef BLESERIALUI_MAX_FORM_FIELDS
  #if defined(ESP32)
    #define BLESERIALUI_MAX_FORM_FIELDS 12
  #else
    #define BLESERIALUI_MAX_FORM_FIELDS 8
  #endif
#endif

#if defined(__GNUC__) || defined(__clang__)
  #define BLESERIALUI_NOINLINE __attribute__((noinline))
#else
  #define BLESERIALUI_NOINLINE
#endif

// Day-of-week bitmask flags (Mon = bit 0 .. Sun = bit 6)
#define BLESERIALUI_MON      0x01
#define BLESERIALUI_TUE      0x02
#define BLESERIALUI_WED      0x04
#define BLESERIALUI_THU      0x08
#define BLESERIALUI_FRI      0x10
#define BLESERIALUI_SAT      0x20
#define BLESERIALUI_SUN      0x40
#define BLESERIALUI_WEEKDAYS 0x1F
#define BLESERIALUI_WEEKENDS 0x60
#define BLESERIALUI_EVERYDAY 0x7F

class BLESerialUI;
class BLESerialMenu;
class BLESerialForm;

typedef void (*BLESerialMenuFn)(BLESerialUI& ui);
typedef void (*BLESerialMenuBuilder)(BLESerialMenu& menu);
typedef void (*BLESerialFormBuilder)(BLESerialForm& form);
typedef bool (*BLESerialFormValidateFn)(BLESerialUI& ui);
typedef void (*BLESerialActionFn)(BLESerialUI& ui);
typedef void (*BLESerialSimpleActionFn)();
typedef void (*BLESerialSettingChangedFn)();
typedef void (*BLESerialLiveTickFn)(BLESerialUI& ui);
typedef bool (*BLESerialLiveCmdFn)(BLESerialUI& ui, const char* cmd);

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
  void section(const char* heading);
  void info(const char* label, const char* value, const char* id = nullptr);
  void hint(const char* text);
  void link(const char* label, const char* url);
  void chart(const char* title, const char* unit = nullptr,
             float minVal = NAN, float maxVal = NAN, uint16_t maxPoints = 60);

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

  void pin(const char* label, char* buf, size_t bufSize,
           uint8_t fixedLen = 4, const char* hintText = nullptr);

  void date(const char* label, char* buf, size_t bufSize,
            const char* hintText = nullptr);

  void time(const char* label, char* buf, size_t bufSize,
            const char* hintText = nullptr);

  void days(const char* label, uint8_t& dayMask,
            const char* hintText = nullptr);

  void ip(const char* label, char* buf, size_t bufSize,
          const char* hintText = nullptr);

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
    Pin,
    Date,
    Time,
    Days,
    Ip,
    Pick
  };

  struct Entry {
    EntryKind kind;
    const char* label;
    const char* hintText;
    union {
      BLESerialMenuFn subFn;
      BLESerialActionFn actionUiFn;
      BLESerialSimpleActionFn actionSimpleFn;
      bool* boolPtr;
      int* intPtr;
      float* floatPtr;
      char* strPtr;
      uint8_t* maskPtr;
    } target;
    union {
      struct {
        size_t bufSize;
        uint8_t minLen;
        uint8_t maxLen;
      } str;
      struct {
        const char* unit;
        int minVal;
        int maxVal;
        int step;
      } intNum;
      struct {
        const char* unit;
        float minVal;
        float maxVal;
        float step;
        uint8_t decimals;
      } floatNum;
      struct {
        const char* const* options;
        uint8_t count;
      } pick;
    } cfg;
  };

  bool addEntry(const Entry& e, uint8_t& outTokenIndex);
  BLESERIALUI_NOINLINE void executeEntry(uint8_t index);

  BLESerialUI& _ui;
  Entry _entries[BLESERIALUI_MAX_ITEMS];
  uint8_t _count = 0;
};

// Declarative multi-field form builder passed into ui.form("Title", [](BLESerialForm& f) { ... });
class BLESerialForm {
public:
  explicit BLESerialForm(BLESerialUI& ui);

  void section(const char* heading);
  void hint(const char* text);

  void text(const char* label, char* buf, size_t bufSize, uint8_t minLen = 0, const char* placeholder = nullptr);
  void password(const char* label, char* buf, size_t bufSize, uint8_t minLen = 0, uint8_t maxLen = 0, const char* placeholder = nullptr);
  void number(const char* label, int& value, int minVal, int maxVal, const char* unit = nullptr, int step = 1);
  void number(const char* label, float& value, float minVal, float maxVal, const char* unit = nullptr, float step = 0.1f, uint8_t decimals = 1);
  void toggle(const char* label, bool& value);
  void pin(const char* label, char* buf, size_t bufSize, uint8_t fixedLen = 4, uint8_t minLen = 0, uint8_t maxLen = 0);
  void date(const char* label, char* buf, size_t bufSize, const char* minDate = nullptr, const char* maxDate = nullptr);
  void time(const char* label, char* buf, size_t bufSize);
  void days(const char* label, uint8_t& dayMask);
  void ip(const char* label, char* buf, size_t bufSize);
  void pick(const char* label, int& index, const char* const* options, uint8_t count);

private:
  friend class BLESerialUI;

  enum class FieldKind : uint8_t {
    Text,
    Password,
    IntNumber,
    FloatNumber,
    Toggle,
    Pin,
    Date,
    Time,
    Days,
    Ip,
    Pick
  };

  struct Field {
    FieldKind kind;
    const char* label;
    union {
      bool* boolPtr;
      int* intPtr;
      float* floatPtr;
      char* strPtr;
      uint8_t* maskPtr;
    } target;
    union {
      struct {
        const char* placeholder;
        size_t bufSize;
        uint8_t minLen;
        uint8_t maxLen;
        uint8_t fixedLen;
      } str;
      struct {
        const char* minDate;
        const char* maxDate;
        size_t bufSize;
      } date;
      struct {
        const char* unit;
        int minVal;
        int maxVal;
        int step;
      } intNum;
      struct {
        const char* unit;
        float minVal;
        float maxVal;
        float step;
        uint8_t decimals;
      } floatNum;
      struct {
        const char* const* options;
        uint8_t count;
      } pick;
    } cfg;
  };

  bool addField(const Field& f, uint8_t& outId);
  BLESERIALUI_NOINLINE bool applyFieldValue(uint8_t index, const char* val);
  BLESERIALUI_NOINLINE bool editFieldTextMode(uint8_t index);

  BLESerialUI& _ui;
  Field _fields[BLESERIALUI_MAX_FORM_FIELDS];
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

  // Declarative multi-field form with a single Save button (atomic commit, plain-text fallback).
  // Returns true if user saved (and optional onValidate returned true), false if cancelled/disconnected.
  bool form(const char* title, BLESerialFormBuilder builder,
            const char* subtitle = nullptr, const char* saveLabel = "Save",
            BLESerialFormValidateFn onValidate = nullptr);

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
  void beginForm(const char* title, const char* backToken = "b", const char* subtitle = nullptr, const char* saveLabel = "Save");
  void beginWifi(const char* title, const char* backToken = "b", const char* currentSsid = nullptr);

  void section(const char* heading);
  void info(const char* label, const char* value, const char* id = nullptr);
  void hint(const char* text);
  void link(const char* label, const char* url);
  void chart(const char* title, const char* unit = nullptr,
             float minVal = NAN, float maxVal = NAN, uint16_t maxPoints = 60);

  void item(const char* token, const char* label,
            const char* subtext = nullptr, const char* badge = nullptr,
            const char* style = nullptr, const char* confirmMsg = nullptr);

  void toggleItem(const char* token, const char* label, bool value, const char* subtext = nullptr);
  void pickItem(const char* token, const char* label, bool selected);

  void inputText(const char* currentVal = nullptr, uint8_t minLen = 0, uint8_t maxLen = 0, const char* placeholder = nullptr);
  void inputPassword(uint8_t minLen = 0, uint8_t maxLen = 0, const char* placeholder = nullptr);
  void inputPin(uint8_t fixedLen = 4, uint8_t minLen = 0, uint8_t maxLen = 0);
  void inputDate(const char* currentVal = nullptr, const char* minDate = nullptr, const char* maxDate = nullptr);
  void inputTime(const char* currentVal = nullptr);
  void inputDays(uint8_t dayMask);
  void inputIp(const char* currentVal = nullptr);
  void inputNumber(int currentVal, int minVal, int maxVal, int step = 1, const char* unit = nullptr);
  void inputFloat(float currentVal, float minVal, float maxVal, float step = 0.1f, uint8_t decimals = 1, const char* unit = nullptr);

  // Form field primitives (inside beginForm() ... endScreen())
  void fieldText(const char* id, const char* label, const char* currentVal = nullptr, uint8_t minLen = 0, uint8_t maxLen = 0, const char* placeholder = nullptr);
  void fieldPassword(const char* id, const char* label, bool hasExisting = false, uint8_t minLen = 0, uint8_t maxLen = 0, const char* placeholder = nullptr);
  void fieldNumber(const char* id, const char* label, int currentVal, int minVal, int maxVal, int step = 1, const char* unit = nullptr);
  void fieldFloat(const char* id, const char* label, float currentVal, float minVal, float maxVal, float step = 0.1f, uint8_t decimals = 1, const char* unit = nullptr);
  void fieldToggle(const char* id, const char* label, bool currentVal);
  void fieldPin(const char* id, const char* label, const char* currentVal = nullptr, uint8_t fixedLen = 4, uint8_t minLen = 0, uint8_t maxLen = 0);
  void fieldDate(const char* id, const char* label, const char* currentVal = nullptr, const char* minDate = nullptr, const char* maxDate = nullptr);
  void fieldTime(const char* id, const char* label, const char* currentVal = nullptr);
  void fieldDays(const char* id, const char* label, uint8_t dayMask);
  void fieldIp(const char* id, const char* label, const char* currentVal = nullptr);
  void fieldPick(const char* id, const char* label, int selectedIndex,
                 const char* const* options, uint8_t count);

  // Parses "@set <id> | <value>" (unescaping \| -> |). Returns true if matched.
  static bool parseSetLine(const char* line, char* outId, size_t idSize, char* outVal, size_t valSize);

  void wifiAp(int index, const char* ssid, int rssi, bool secured);
  void endScreen();

  // Transient feedback & live streaming (outside @screen...@end)
  void busy(const char* message);
  void toast(const char* message);
  void error(const char* message);
  void disconnect(const char* reason = nullptr);
  void enterConsole(const char* title = nullptr);
  void updateValue(const char* id, const char* value);
  void chartPoint(float value, uint8_t decimals = 2);

  // Non-blocking live screen loop: calls onTick every intervalMs while handling taps & Back ('b').
  // onCommand returns true to stay on the live screen or false to exit.
  // Optional onRedraw is invoked if a late "@UI 1" upgrade arrives during the live loop.
  void liveLoop(uint32_t intervalMs,
                BLESerialLiveTickFn onTick,
                BLESerialLiveCmdFn onCommand = nullptr,
                BLESerialMenuFn onRedraw = nullptr);

  // --- Standalone prompt helpers (work identically in Rich & Text modes) ---
  bool promptText(const char* title, const char* hintText, char* buf, size_t bufSize, uint8_t minLen = 0);
  bool promptPassword(const char* title, const char* hintText, char* buf, size_t bufSize, uint8_t minLen = 0, uint8_t maxLen = 0);
  bool promptPin(const char* title, const char* hintText, char* buf, size_t bufSize, uint8_t fixedLen = 4, uint8_t minLen = 0, uint8_t maxLen = 0);
  bool requirePin(const char* title, const char* expectedPin, uint8_t maxAttempts = 3, const char* hintText = nullptr);
  bool promptDate(const char* title, const char* hintText, char* buf, size_t bufSize, const char* minDate = nullptr, const char* maxDate = nullptr);
  bool promptTime(const char* title, const char* hintText, char* buf, size_t bufSize);
  bool promptDays(const char* title, const char* hintText, uint8_t& dayMask);
  bool promptIp(const char* title, const char* hintText, char* buf, size_t bufSize);
  bool promptNumber(const char* title, const char* hintText, int& value, int minVal, int maxVal, const char* unit = nullptr, int step = 1);
  bool promptFloat(const char* title, const char* hintText, float& value, float minVal, float maxVal, const char* unit = nullptr, float step = 0.1f, uint8_t decimals = 1);
  bool promptPick(const char* title, const char* hintText, int& index, const char* const* options, uint8_t count);

  static void formatDaysBadge(uint8_t dayMask, char* outBuf, size_t outSize);
  static bool isValidIpv4(const char* ipStr);

  // --- Key-less line reader (automatically handles late "@UI 1" upgrade) ---
  BLESerialReadResult waitLine(char* buf, size_t bufSize, uint32_t timeoutMs = 0);

private:
  void txChar(char c);
  void txStr(const char* s);
  void txF(const __FlashStringHelper* s);
  void txEscaped(const char* s);
  void txLine(const char* s);
  void txFlush();
  void errorF(const __FlashStringHelper* msg);
  void toastF(const __FlashStringHelper* msg);
  void disconnectF(const __FlashStringHelper* reason);
  bool isHandshakeCommand(const char* line);
  void trimLine(char* s);

  IBLESerialTransport& _transport;
  uint32_t _inputTimeoutMs;
  bool _richMode = false;
  bool _inForm = false;
  uint8_t _depth = 0;
  const char* _pendingBackToken = nullptr;
  BLESerialSettingChangedFn _onSettingChanged = nullptr;
  uint8_t _txBuf[BLESERIALUI_TX_BUF];
  uint16_t _txLen = 0;
};

#endif // BLESERIALUI_H
