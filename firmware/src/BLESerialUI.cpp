#include "BLESerialUI.h"
#include <stdlib.h>
#include <string.h>
#include <stdio.h>

// ============================================================================
// BLESerialMenu
// ============================================================================

BLESerialMenu::BLESerialMenu(BLESerialUI& ui) : _ui(ui) {}

void BLESerialMenu::section(const char* heading) {
  _ui.section(heading);
}

void BLESerialMenu::info(const char* label, const char* value, const char* id) {
  _ui.info(label, value, id);
}

void BLESerialMenu::hint(const char* text) {
  _ui.hint(text);
}

void BLESerialMenu::link(const char* label, const char* url) {
  _ui.link(label, url);
}

void BLESerialMenu::chart(const char* title, const char* unit, float minVal, float maxVal, uint16_t maxPoints) {
  _ui.chart(title, unit, minVal, maxVal, maxPoints);
}

bool BLESerialMenu::addEntry(const Entry& e, uint8_t& outTokenIndex) {
  if (_count >= BLESERIALUI_MAX_ITEMS) return false;
  _entries[_count] = e;
  outTokenIndex = _count + 1;
  _count++;
  return true;
}

void BLESerialMenu::sub(const char* label, BLESerialMenuFn childMenu,
                        const char* badge, const char* subtext) {
  Entry e;
  memset(&e, 0, sizeof(e));
  e.kind = EntryKind::Sub;
  e.label = label;
  e.target.subFn = childMenu;
  uint8_t tok = 0;
  if (addEntry(e, tok)) {
    char tokStr[6];
    snprintf(tokStr, sizeof(tokStr), "%u", tok);
    _ui.item(tokStr, label, subtext, badge);
  }
}

void BLESerialMenu::action(const char* label, BLESerialActionFn fn,
                           const char* style, const char* confirmMsg,
                           const char* subtext) {
  Entry e;
  memset(&e, 0, sizeof(e));
  e.kind = EntryKind::ActionWithUI;
  e.label = label;
  e.target.actionUiFn = fn;
  uint8_t tok = 0;
  if (addEntry(e, tok)) {
    char tokStr[6];
    snprintf(tokStr, sizeof(tokStr), "%u", tok);
    _ui.item(tokStr, label, subtext, nullptr, style, confirmMsg);
  }
}

void BLESerialMenu::action(const char* label, BLESerialSimpleActionFn fn,
                           const char* style, const char* confirmMsg,
                           const char* subtext) {
  Entry e;
  memset(&e, 0, sizeof(e));
  e.kind = EntryKind::ActionSimple;
  e.label = label;
  e.target.actionSimpleFn = fn;
  uint8_t tok = 0;
  if (addEntry(e, tok)) {
    char tokStr[6];
    snprintf(tokStr, sizeof(tokStr), "%u", tok);
    _ui.item(tokStr, label, subtext, nullptr, style, confirmMsg);
  }
}

void BLESerialMenu::toggle(const char* label, bool& value, const char* subtext) {
  Entry e;
  memset(&e, 0, sizeof(e));
  e.kind = EntryKind::Toggle;
  e.label = label;
  e.target.boolPtr = &value;
  uint8_t tok = 0;
  if (addEntry(e, tok)) {
    char tokStr[6];
    snprintf(tokStr, sizeof(tokStr), "%u", tok);
    _ui.toggleItem(tokStr, label, value, subtext);
  }
}

void BLESerialMenu::number(const char* label, int& value, int minVal, int maxVal,
                           const char* unit, int step, const char* hintText) {
  Entry e;
  memset(&e, 0, sizeof(e));
  e.kind = EntryKind::IntNumber;
  e.label = label;
  e.hintText = hintText;
  e.unit = unit;
  e.target.intPtr = &value;
  e.intMin = minVal;
  e.intMax = maxVal;
  e.intStep = (step > 0) ? step : 1;
  uint8_t tok = 0;
  if (addEntry(e, tok)) {
    char tokStr[6];
    char badge[24];
    snprintf(tokStr, sizeof(tokStr), "%u", tok);
    if (unit && *unit) {
      snprintf(badge, sizeof(badge), "%d %s", value, unit);
    } else {
      snprintf(badge, sizeof(badge), "%d", value);
    }
    _ui.item(tokStr, label, hintText, badge);
  }
}

void BLESerialMenu::number(const char* label, float& value, float minVal, float maxVal,
                           const char* unit, float step, uint8_t decimals, const char* hintText) {
  Entry e;
  memset(&e, 0, sizeof(e));
  e.kind = EntryKind::FloatNumber;
  e.label = label;
  e.hintText = hintText;
  e.unit = unit;
  e.target.floatPtr = &value;
  e.floatMin = minVal;
  e.floatMax = maxVal;
  e.floatStep = (step > 0.0f) ? step : 0.1f;
  e.decimals = decimals;
  uint8_t tok = 0;
  if (addEntry(e, tok)) {
    char tokStr[6];
    char numBuf[16];
    char badge[28];
    snprintf(tokStr, sizeof(tokStr), "%u", tok);
    dtostrf(value, 0, decimals, numBuf);
    if (unit && *unit) {
      snprintf(badge, sizeof(badge), "%s %s", numBuf, unit);
    } else {
      snprintf(badge, sizeof(badge), "%s", numBuf);
    }
    _ui.item(tokStr, label, hintText, badge);
  }
}

void BLESerialMenu::text(const char* label, char* buf, size_t bufSize,
                         uint8_t minLen, const char* hintText) {
  Entry e;
  memset(&e, 0, sizeof(e));
  e.kind = EntryKind::Text;
  e.label = label;
  e.hintText = hintText;
  e.target.strPtr = buf;
  e.bufSize = bufSize;
  e.minLen = minLen;
  uint8_t tok = 0;
  if (addEntry(e, tok)) {
    char tokStr[6];
    snprintf(tokStr, sizeof(tokStr), "%u", tok);
    _ui.item(tokStr, label, hintText, (buf && *buf) ? buf : "(empty)");
  }
}

void BLESerialMenu::password(const char* label, char* buf, size_t bufSize,
                             uint8_t minLen, uint8_t maxLen, const char* hintText) {
  Entry e;
  memset(&e, 0, sizeof(e));
  e.kind = EntryKind::Password;
  e.label = label;
  e.hintText = hintText;
  e.target.strPtr = buf;
  e.bufSize = bufSize;
  e.minLen = minLen;
  e.maxLen = maxLen;
  uint8_t tok = 0;
  if (addEntry(e, tok)) {
    char tokStr[6];
    snprintf(tokStr, sizeof(tokStr), "%u", tok);
    const char* badge = (buf && *buf) ? "****" : "(unset)";
    _ui.item(tokStr, label, hintText, badge);
  }
}

void BLESerialMenu::pin(const char* label, char* buf, size_t bufSize,
                        uint8_t fixedLen, const char* hintText) {
  Entry e;
  memset(&e, 0, sizeof(e));
  e.kind = EntryKind::Pin;
  e.label = label;
  e.hintText = hintText;
  e.target.strPtr = buf;
  e.bufSize = bufSize;
  e.minLen = fixedLen;
  e.maxLen = fixedLen;
  uint8_t tok = 0;
  if (addEntry(e, tok)) {
    char tokStr[6];
    snprintf(tokStr, sizeof(tokStr), "%u", tok);
    const char* badge = (buf && *buf) ? "••••" : "(unset)";
    _ui.item(tokStr, label, hintText, badge);
  }
}

void BLESerialMenu::date(const char* label, char* buf, size_t bufSize,
                         const char* hintText) {
  Entry e;
  memset(&e, 0, sizeof(e));
  e.kind = EntryKind::Date;
  e.label = label;
  e.hintText = hintText;
  e.target.strPtr = buf;
  e.bufSize = bufSize;
  uint8_t tok = 0;
  if (addEntry(e, tok)) {
    char tokStr[6];
    snprintf(tokStr, sizeof(tokStr), "%u", tok);
    _ui.item(tokStr, label, hintText, (buf && *buf) ? buf : "(unset)");
  }
}

void BLESerialMenu::time(const char* label, char* buf, size_t bufSize,
                         const char* hintText) {
  Entry e;
  memset(&e, 0, sizeof(e));
  e.kind = EntryKind::Time;
  e.label = label;
  e.hintText = hintText;
  e.target.strPtr = buf;
  e.bufSize = bufSize;
  uint8_t tok = 0;
  if (addEntry(e, tok)) {
    char tokStr[6];
    snprintf(tokStr, sizeof(tokStr), "%u", tok);
    _ui.item(tokStr, label, hintText, (buf && *buf) ? buf : "(unset)");
  }
}

void BLESerialMenu::days(const char* label, uint8_t& dayMask,
                         const char* hintText) {
  Entry e;
  memset(&e, 0, sizeof(e));
  e.kind = EntryKind::Days;
  e.label = label;
  e.hintText = hintText;
  e.target.maskPtr = &dayMask;
  uint8_t tok = 0;
  if (addEntry(e, tok)) {
    char tokStr[6];
    char badge[28];
    snprintf(tokStr, sizeof(tokStr), "%u", tok);
    BLESerialUI::formatDaysBadge(dayMask, badge, sizeof(badge));
    _ui.item(tokStr, label, hintText, badge);
  }
}

void BLESerialMenu::pick(const char* label, int& index, const char* const* options, uint8_t count,
                         const char* hintText) {
  Entry e;
  memset(&e, 0, sizeof(e));
  e.kind = EntryKind::Pick;
  e.label = label;
  e.hintText = hintText;
  e.target.intPtr = &index;
  e.options = options;
  e.optCount = count;
  uint8_t tok = 0;
  if (addEntry(e, tok)) {
    char tokStr[6];
    snprintf(tokStr, sizeof(tokStr), "%u", tok);
    const char* cur = (options && index >= 0 && index < count) ? options[index] : "";
    _ui.item(tokStr, label, hintText, cur);
  }
}

void BLESerialMenu::executeEntry(uint8_t index) {
  if (index >= _count) return;
  Entry& e = _entries[index];

  switch (e.kind) {
    case EntryKind::Sub:
      if (e.target.subFn) e.target.subFn(_ui);
      break;

    case EntryKind::ActionWithUI:
      if (e.target.actionUiFn) e.target.actionUiFn(_ui);
      break;

    case EntryKind::ActionSimple:
      if (e.target.actionSimpleFn) e.target.actionSimpleFn();
      break;

    case EntryKind::Toggle:
      if (e.target.boolPtr) {
        *(e.target.boolPtr) = !(*(e.target.boolPtr));
        _ui.notifySettingChanged();
        char msg[48];
        snprintf(msg, sizeof(msg), "%s: %s", e.label ? e.label : "Setting", *(e.target.boolPtr) ? "ON" : "OFF");
        _ui.toast(msg);
      }
      break;

    case EntryKind::IntNumber:
      if (e.target.intPtr) {
        if (_ui.promptNumber(e.label, e.hintText, *(e.target.intPtr), e.intMin, e.intMax, e.unit, e.intStep)) {
          _ui.notifySettingChanged();
          _ui.toast("Setting saved");
        }
      }
      break;

    case EntryKind::FloatNumber:
      if (e.target.floatPtr) {
        if (_ui.promptFloat(e.label, e.hintText, *(e.target.floatPtr), e.floatMin, e.floatMax, e.unit, e.floatStep, e.decimals)) {
          _ui.notifySettingChanged();
          _ui.toast("Setting saved");
        }
      }
      break;

    case EntryKind::Text:
      if (e.target.strPtr) {
        if (_ui.promptText(e.label, e.hintText, e.target.strPtr, e.bufSize, e.minLen)) {
          _ui.notifySettingChanged();
          _ui.toast("Setting saved");
        }
      }
      break;

    case EntryKind::Password:
      if (e.target.strPtr) {
        if (_ui.promptPassword(e.label, e.hintText, e.target.strPtr, e.bufSize, e.minLen, e.maxLen)) {
          _ui.notifySettingChanged();
          _ui.toast("Password updated");
        }
      }
      break;

    case EntryKind::Pin:
      if (e.target.strPtr) {
        if (_ui.promptPin(e.label, e.hintText, e.target.strPtr, e.bufSize, e.minLen)) {
          _ui.notifySettingChanged();
          _ui.toast("PIN updated");
        }
      }
      break;

    case EntryKind::Date:
      if (e.target.strPtr) {
        if (_ui.promptDate(e.label, e.hintText, e.target.strPtr, e.bufSize)) {
          _ui.notifySettingChanged();
          _ui.toast("Date saved");
        }
      }
      break;

    case EntryKind::Time:
      if (e.target.strPtr) {
        if (_ui.promptTime(e.label, e.hintText, e.target.strPtr, e.bufSize)) {
          _ui.notifySettingChanged();
          _ui.toast("Time saved");
        }
      }
      break;

    case EntryKind::Days:
      if (e.target.maskPtr) {
        if (_ui.promptDays(e.label, e.hintText, *(e.target.maskPtr))) {
          _ui.notifySettingChanged();
          _ui.toast("Days saved");
        }
      }
      break;

    case EntryKind::Pick:
      if (e.target.intPtr && e.options && e.optCount > 0) {
        if (_ui.promptPick(e.label, e.hintText, *(e.target.intPtr), e.options, e.optCount)) {
          _ui.notifySettingChanged();
          _ui.toast("Selection saved");
        }
      }
      break;
  }
}

// ============================================================================
// BLESerialUI
// ============================================================================

BLESerialUI::BLESerialUI(IBLESerialTransport& transport, uint32_t inputTimeoutMs)
  : _transport(transport), _inputTimeoutMs(inputTimeoutMs) {}

void BLESerialUI::txFlush() {
  if (_txLen > 0) {
    _transport.writeBytes(_txBuf, _txLen);
    _txLen = 0;
  }
}

void BLESerialUI::txChar(char c) {
  if (_txLen >= BLESERIALUI_TX_BUF) {
    txFlush();
  }
  _txBuf[_txLen++] = static_cast<uint8_t>(c);
}

void BLESerialUI::txStr(const char* s) {
  if (!s) return;
  while (*s) {
    txChar(*s++);
  }
}

void BLESerialUI::txF(const __FlashStringHelper* s) {
  if (!s) return;
#if defined(__AVR__)
  PGM_P p = reinterpret_cast<PGM_P>(s);
  uint8_t c;
  while ((c = pgm_read_byte(p++)) != 0) {
    txChar(static_cast<char>(c));
  }
#else
  txStr(reinterpret_cast<const char*>(s));
#endif
}

void BLESerialUI::toastF(const __FlashStringHelper* msg) {
  if (!msg) return;
  txF(_richMode ? F("@toast ") : F("* "));
  txF(msg);
  txChar('\n');
  txFlush();
}

void BLESerialUI::errorF(const __FlashStringHelper* msg) {
  if (!msg) return;
  txF(_richMode ? F("@error ") : F("! "));
  txF(msg);
  txChar('\n');
  txFlush();
}

void BLESerialUI::txEscaped(const char* s) {
  if (!s) return;
  const char* p = s;
  while (*p) {
    if (*p == '|') {
      txChar('\\');
      txChar('|');
    } else if (*p == '\r' || *p == '\n') {
      txChar(' ');
    } else {
      txChar(*p);
    }
    ++p;
  }
}

void BLESerialUI::txLine(const char* s) {
  if (s && *s) txStr(s);
  txChar('\n');
}

void BLESerialUI::trimLine(char* s) {
  if (!s) return;
  char* start = s;
  while (*start == ' ' || *start == '\t' || *start == '\r' || *start == '\n') start++;
  if (start != s) {
    memmove(s, start, strlen(start) + 1);
  }
  size_t len = strlen(s);
  while (len > 0 && (s[len - 1] == ' ' || s[len - 1] == '\t' || s[len - 1] == '\r' || s[len - 1] == '\n')) {
    s[--len] = '\0';
  }
}

bool BLESerialUI::isHandshakeCommand(const char* line) {
  if (!line) return false;
  if (strncmp(line, "@UI", 3) == 0 && (line[3] == '\0' || line[3] == ' ')) {
    const char* ver = line + 3;
    while (*ver == ' ') ver++;
    _richMode = (*ver != '0');
    return true;
  }
  return false;
}

bool BLESerialUI::negotiate(uint16_t timeoutMs) {
  _richMode = false;
  _txLen = 0;
  if (!_transport.isConnected()) return false;

  // Send silent ASCII ENQ (0x05) — ignored by plain terminals, triggers instant "@UI 1\n" from PWA.
  const uint8_t enq = 0x05;
  _transport.writeBytes(&enq, 1);

  char buf[24];
  size_t pos = 0;
  unsigned long start = millis();

  while (millis() - start < timeoutMs) {
    if (!_transport.isConnected()) {
      _richMode = false;
      return false;
    }
    while (_transport.available() > 0) {
      int ch = _transport.readByte();
      if (ch < 0) break;
      if (ch == '\r') continue;
      if (ch == '\n') {
        buf[pos] = '\0';
        trimLine(buf);
        if (isHandshakeCommand(buf)) {
          return _richMode;
        }
        pos = 0;
      } else if (pos + 1 < sizeof(buf)) {
        buf[pos++] = static_cast<char>(ch);
      }
    }
    _transport.poll();
    delay(10);
  }

  // Handle buffered "@UI 1" sent without trailing newline
  if (pos > 0) {
    buf[pos] = '\0';
    trimLine(buf);
    if (isHandshakeCommand(buf)) {
      return _richMode;
    }
  }

  _richMode = false;
  return false;
}

void BLESerialUI::run(BLESerialMenuFn rootMenu, uint16_t handshakeTimeoutMs) {
  if (!rootMenu || !_transport.isConnected()) return;
  _depth = 0;
  _txLen = 0;
  negotiate(handshakeTimeoutMs);
  rootMenu(*this);
  txFlush();
  if (!_transport.isConnected()) {
    _richMode = false;
  }
}

void BLESerialUI::menu(const char* title, BLESerialMenuBuilder builder, const char* subtitle) {
  if (!builder) return;

  const bool hasBack = (_depth > 0);
  _depth++;

  char line[BLESERIALUI_LINE_BUF];
  while (_transport.isConnected()) {
    BLESerialMenu m(*this);
    beginScreen(title, hasBack ? "b" : nullptr, subtitle);
    builder(m);
    endScreen();

    BLESerialReadResult res = waitLine(line, sizeof(line));
    if (res == BLESerialReadResult::UpgradedToRich) {
      continue; // Redraw immediately in Rich UI mode
    }
    if (res == BLESerialReadResult::Disconnected || res == BLESerialReadResult::Timeout) {
      break;
    }
    if (res == BLESerialReadResult::Cancelled) {
      if (hasBack) break;
      continue;
    }

    if (hasBack && (strcmp(line, "b") == 0 || strcmp(line, "B") == 0)) {
      break;
    }

    int idx = atoi(line);
    if (idx >= 1 && idx <= m._count) {
      m.executeEntry(static_cast<uint8_t>(idx - 1));
    } else if (!_richMode) {
      errorF(F("Invalid selection"));
    }
  }

  if (_depth > 0) _depth--;
}

// ============================================================================
// Low-level Screen Primitives
// ============================================================================

void BLESerialUI::beginScreen(const char* title, const char* backToken, const char* subtitle) {
  _pendingBackToken = backToken;
  if (_richMode) {
    txF(F("@screen "));
    txEscaped(title ? title : "Menu");
    if (backToken && *backToken) {
      txF(F(" | back:"));
      txEscaped(backToken);
    }
    if (subtitle && *subtitle) {
      txF(F(" | sub:"));
      txEscaped(subtitle);
    }
    txChar('\n');
  } else {
    txF(F("\n=== "));
    txStr(title ? title : "Menu");
    txF(F(" ===\n"));
    if (subtitle && *subtitle) {
      txLine(subtitle);
    }
  }
}

void BLESerialUI::beginPrompt(const char* title, const char* backToken) {
  _pendingBackToken = backToken;
  if (_richMode) {
    txF(F("@prompt "));
    txEscaped(title ? title : "Input");
    if (backToken) {
      txF(F(" | back:"));
      txEscaped(backToken);
    }
    txChar('\n');
  } else {
    txF(F("\n--- "));
    txStr(title ? title : "Input");
    txF(F(" ---\n"));
  }
}

void BLESerialUI::beginWifi(const char* title, const char* backToken, const char* currentSsid) {
  _pendingBackToken = backToken;
  if (_richMode) {
    txF(F("@wifi "));
    txEscaped(title ? title : "Wi-Fi");
    if (backToken && *backToken) {
      txF(F(" | back:"));
      txEscaped(backToken);
    }
    if (currentSsid && *currentSsid) {
      txF(F(" | current:"));
      txEscaped(currentSsid);
    }
    txChar('\n');
  } else {
    txF(F("\n=== "));
    txStr(title ? title : "Wi-Fi");
    if (currentSsid && *currentSsid) {
      txF(F(" ("));
      txStr(currentSsid);
      txChar(')');
    }
    txF(F(" ===\n"));
  }
}

void BLESerialUI::section(const char* heading) {
  if (!heading || !*heading) return;
  if (_richMode) {
    txF(F("@section "));
    txEscaped(heading);
    txChar('\n');
  } else {
    txF(F("\n-- "));
    txStr(heading);
    txF(F(" --\n"));
  }
}

void BLESerialUI::info(const char* label, const char* value, const char* id) {
  if (_richMode) {
    txF(F("@info "));
    txEscaped(label ? label : "");
    txF(F(" | "));
    txEscaped(value ? value : "");
    if (id && *id) {
      txF(F(" | id:"));
      txEscaped(id);
    }
    txChar('\n');
  } else {
    if (label && *label) {
      txStr(label);
      txF(F(": "));
    }
    txLine(value ? value : "");
  }
}

void BLESerialUI::hint(const char* text) {
  if (!text || !*text) return;
  if (_richMode) {
    txF(F("@hint "));
    txEscaped(text);
    txChar('\n');
  } else {
    txLine(text);
  }
}

void BLESerialUI::link(const char* label, const char* url) {
  if (!url || !*url) return;
  if (_richMode) {
    txF(F("@link "));
    txEscaped(label ? label : url);
    txF(F(" | "));
    txEscaped(url);
    txChar('\n');
  } else {
    if (label && *label) {
      txStr(label);
      txF(F(": "));
    }
    txLine(url);
  }
}

void BLESerialUI::chart(const char* title, const char* unit, float minVal, float maxVal, uint16_t maxPoints) {
  if (_richMode) {
    txF(F("@chart "));
    txEscaped(title ? title : "Live Chart");
    if (unit && *unit) {
      txF(F(" | unit:"));
      txEscaped(unit);
    }
    char numBuf[16];
    if (!isnan(minVal)) {
      dtostrf(minVal, 0, 2, numBuf);
      txF(F(" | min:"));
      txStr(numBuf);
    }
    if (!isnan(maxVal)) {
      dtostrf(maxVal, 0, 2, numBuf);
      txF(F(" | max:"));
      txStr(numBuf);
    }
    if (maxPoints > 0) {
      snprintf(numBuf, sizeof(numBuf), "%u", static_cast<unsigned>(maxPoints));
      txF(F(" | points:"));
      txStr(numBuf);
    }
    txChar('\n');
  } else {
    txF(F("[Chart] "));
    txStr(title ? title : "Live Chart");
    if (unit && *unit) {
      txF(F(" ("));
      txStr(unit);
      txChar(')');
    }
    txChar('\n');
  }
}

void BLESerialUI::item(const char* token, const char* label,
                       const char* subtext, const char* badge,
                       const char* style, const char* confirmMsg) {
  if (_richMode) {
    txF(F("@item "));
    txEscaped(token ? token : "");
    txF(F(" | "));
    txEscaped(label ? label : "");
    if (subtext && *subtext) {
      txF(F(" | "));
      txEscaped(subtext);
    }
    if (badge && *badge) {
      txF(F(" | badge:"));
      txEscaped(badge);
    }
    if (style && *style) {
      txF(F(" | style:"));
      txEscaped(style);
    }
    if (confirmMsg && *confirmMsg) {
      txF(F(" | confirm:"));
      txEscaped(confirmMsg);
    }
    txChar('\n');
  } else {
    txChar('[');
    txStr(token ? token : "");
    txF(F("] "));
    txStr(label ? label : "");
    if (badge && *badge) {
      txF(F(" ("));
      txStr(badge);
      txChar(')');
    } else if (subtext && *subtext) {
      txF(F(" - "));
      txStr(subtext);
    }
    txChar('\n');
  }
}

void BLESerialUI::toggleItem(const char* token, const char* label, bool value, const char* subtext) {
  if (_richMode) {
    txF(F("@toggle "));
    txEscaped(token ? token : "");
    txF(F(" | "));
    txEscaped(label ? label : "");
    txF(value ? F(" | 1") : F(" | 0"));
    if (subtext && *subtext) {
      txF(F(" | "));
      txEscaped(subtext);
    }
    txChar('\n');
  } else {
    txChar('[');
    txStr(token ? token : "");
    txF(F("] "));
    txStr(label ? label : "");
    txF(value ? F(" [ON]\n") : F(" [OFF]\n"));
  }
}

void BLESerialUI::pickItem(const char* token, const char* label, bool selected) {
  if (_richMode) {
    txF(F("@pick "));
    txEscaped(token ? token : "");
    txF(F(" | "));
    txEscaped(label ? label : "");
    if (selected) txF(F(" | selected"));
    txChar('\n');
  } else {
    txChar('[');
    txStr(token ? token : "");
    txF(F("] "));
    txStr(label ? label : "");
    txF(selected ? F(" *\n") : F("\n"));
  }
}

void BLESerialUI::inputText(const char* currentVal, uint8_t minLen, uint8_t maxLen, const char* placeholder) {
  if (_richMode) {
    txF(F("@input text"));
    if (currentVal && *currentVal) {
      txF(F(" | value:"));
      txEscaped(currentVal);
    }
    if (minLen > 0) {
      char buf[16];
      snprintf(buf, sizeof(buf), " | minlen:%u", minLen);
      txStr(buf);
    }
    if (maxLen > 0) {
      char buf[16];
      snprintf(buf, sizeof(buf), " | maxlen:%u", maxLen);
      txStr(buf);
    }
    if (placeholder && *placeholder) {
      txF(F(" | placeholder:"));
      txEscaped(placeholder);
    }
    txChar('\n');
  } else {
    txF(F("Enter text"));
    if (currentVal && *currentVal) {
      txF(F(" ["));
      txStr(currentVal);
      txChar(']');
    }
    txF(F(" (blank=cancel):\n> "));
  }
}

void BLESerialUI::inputPassword(uint8_t minLen, uint8_t maxLen, const char* placeholder) {
  if (_richMode) {
    txF(F("@input password"));
    if (minLen > 0) {
      char buf[16];
      snprintf(buf, sizeof(buf), " | minlen:%u", minLen);
      txStr(buf);
    }
    if (maxLen > 0) {
      char buf[16];
      snprintf(buf, sizeof(buf), " | maxlen:%u", maxLen);
      txStr(buf);
    }
    if (placeholder && *placeholder) {
      txF(F(" | placeholder:"));
      txEscaped(placeholder);
    }
    txChar('\n');
  } else {
    txF(F("Enter password (blank=cancel):\n> "));
  }
}

void BLESerialUI::inputPin(uint8_t fixedLen, uint8_t minLen, uint8_t maxLen) {
  char buf[20];
  if (_richMode) {
    txF(F("@input pin"));
    if (fixedLen > 0) {
      snprintf(buf, sizeof(buf), " | len:%u", fixedLen);
      txStr(buf);
    } else {
      if (minLen > 0) {
        snprintf(buf, sizeof(buf), " | minlen:%u", minLen);
        txStr(buf);
      }
      if (maxLen > 0) {
        snprintf(buf, sizeof(buf), " | maxlen:%u", maxLen);
        txStr(buf);
      }
    }
    txChar('\n');
  } else {
    if (fixedLen > 0) {
      snprintf(buf, sizeof(buf), "Enter %u-digit PIN", fixedLen);
      txStr(buf);
    } else {
      txF(F("Enter PIN"));
    }
    txF(F(" (blank=cancel):\n> "));
  }
}

void BLESerialUI::inputDate(const char* currentVal, const char* minDate, const char* maxDate) {
  if (_richMode) {
    txF(F("@input date"));
    if (currentVal && *currentVal) {
      txF(F(" | value:"));
      txEscaped(currentVal);
    }
    if (minDate && *minDate) {
      txF(F(" | min:"));
      txEscaped(minDate);
    }
    if (maxDate && *maxDate) {
      txF(F(" | max:"));
      txEscaped(maxDate);
    }
    txChar('\n');
  } else {
    txF(F("Date YYYY-MM-DD"));
    if (currentVal && *currentVal) {
      txF(F(" ["));
      txStr(currentVal);
      txChar(']');
    }
    txF(F(" (blank=cancel):\n> "));
  }
}

void BLESerialUI::inputTime(const char* currentVal) {
  if (_richMode) {
    txF(F("@input time"));
    if (currentVal && *currentVal) {
      txF(F(" | value:"));
      txEscaped(currentVal);
    }
    txChar('\n');
  } else {
    txF(F("Time HH:MM"));
    if (currentVal && *currentVal) {
      txF(F(" ["));
      txStr(currentVal);
      txChar(']');
    }
    txF(F(" (blank=cancel):\n> "));
  }
}

void BLESerialUI::inputDays(uint8_t dayMask) {
  char bits[8];
  for (uint8_t i = 0; i < 7; ++i) {
    bits[i] = (dayMask & (1u << i)) ? '1' : '0';
  }
  bits[7] = '\0';

  if (_richMode) {
    txF(F("@input days | value:"));
    txStr(bits);
    txChar('\n');
  } else {
    char badge[28];
    formatDaysBadge(dayMask, badge, sizeof(badge));
    txF(F("Days ["));
    txStr(badge);
    txF(F("] 7 bits Mon..Sun (blank=cancel):\n> "));
  }
}

void BLESerialUI::inputNumber(int currentVal, int minVal, int maxVal, int step, const char* unit) {
  char buf[48];
  if (_richMode) {
    txF(F("@input number"));
    snprintf(buf, sizeof(buf), " | value:%d | min:%d | max:%d | step:%d",
             currentVal, minVal, maxVal, step > 0 ? step : 1);
    txStr(buf);
    if (unit && *unit) {
      txF(F(" | unit:"));
      txEscaped(unit);
    }
    txChar('\n');
  } else {
    snprintf(buf, sizeof(buf), "Number (%d..%d) [%d]", minVal, maxVal, currentVal);
    txStr(buf);
    if (unit && *unit) {
      txChar(' ');
      txStr(unit);
    }
    txF(F(" (blank=cancel):\n> "));
  }
}

void BLESerialUI::inputFloat(float currentVal, float minVal, float maxVal, float step, uint8_t decimals, const char* unit) {
  char curS[16], minS[16], maxS[16], stepS[16];
  dtostrf(currentVal, 0, decimals, curS);
  dtostrf(minVal, 0, decimals, minS);
  dtostrf(maxVal, 0, decimals, maxS);
  dtostrf(step > 0.0f ? step : 0.1f, 0, decimals, stepS);

  if (_richMode) {
    txF(F("@input number | value:"));
    txStr(curS);
    txF(F(" | min:"));
    txStr(minS);
    txF(F(" | max:"));
    txStr(maxS);
    txF(F(" | step:"));
    txStr(stepS);
    if (unit && *unit) {
      txF(F(" | unit:"));
      txEscaped(unit);
    }
    txChar('\n');
  } else {
    txF(F("Value ("));
    txStr(minS);
    txF(F(".."));
    txStr(maxS);
    txF(F(") ["));
    txStr(curS);
    txChar(']');
    if (unit && *unit) {
      txChar(' ');
      txStr(unit);
    }
    txF(F(" (blank=cancel):\n> "));
  }
}

void BLESerialUI::wifiAp(int index, const char* ssid, int rssi, bool secured) {
  char buf[32];
  if (_richMode) {
    snprintf(buf, sizeof(buf), "@ap %d | ", index);
    txStr(buf);
    txEscaped(ssid ? ssid : "");
    snprintf(buf, sizeof(buf), " | rssi:%d | sec:%s\n", rssi, secured ? "wpa" : "open");
    txStr(buf);
  } else {
    snprintf(buf, sizeof(buf), "[%d] ", index);
    txStr(buf);
    txStr(ssid ? ssid : "");
    snprintf(buf, sizeof(buf), " (%d dBm%s)\n", rssi, secured ? ", WPA" : ", Open");
    txStr(buf);
  }
}

void BLESerialUI::endScreen() {
  if (_richMode) {
    txF(F("@end\n"));
  } else {
    if (_pendingBackToken && *_pendingBackToken) {
      txChar('[');
      txStr(_pendingBackToken);
      txF(F("] Back\n"));
    }
    txF(F("> "));
  }
  _pendingBackToken = nullptr;
  txFlush();
}

void BLESerialUI::busy(const char* message) {
  if (_richMode) {
    txF(F("@busy "));
    txEscaped(message ? message : "Please wait...");
    txChar('\n');
  } else {
    txLine(message ? message : "Please wait...");
  }
  txFlush();
}

void BLESerialUI::toast(const char* message) {
  if (!message || !*message) return;
  txF(_richMode ? F("@toast ") : F("* "));
  if (_richMode) txEscaped(message);
  else txStr(message);
  txChar('\n');
  txFlush();
}

void BLESerialUI::error(const char* message) {
  if (!message || !*message) return;
  txF(_richMode ? F("@error ") : F("! "));
  if (_richMode) txEscaped(message);
  else txStr(message);
  txChar('\n');
  txFlush();
}

void BLESerialUI::updateValue(const char* id, const char* value) {
  if (!id || !*id) return;
  if (_richMode) {
    txF(F("@val "));
    txEscaped(id);
    txF(F(" | "));
    txEscaped(value ? value : "");
    txChar('\n');
  } else {
    txStr(id);
    txF(F(": "));
    txLine(value ? value : "");
  }
  txFlush();
}

void BLESerialUI::chartPoint(float value, uint8_t decimals) {
  char numBuf[16];
  dtostrf(value, 0, decimals, numBuf);
  if (_richMode) {
    txF(F("@pt "));
    txStr(numBuf);
    txChar('\n');
  } else {
    txF(F("> "));
    txLine(numBuf);
  }
  txFlush();
}

void BLESerialUI::liveLoop(uint32_t intervalMs,
                           BLESerialLiveTickFn onTick,
                           BLESerialLiveCmdFn onCommand,
                           BLESerialMenuFn onRedraw) {
  if (intervalMs < 50) intervalMs = 50;

  char line[BLESERIALUI_LINE_BUF];
  size_t pos = 0;
  bool sawByte = false;
  unsigned long lastRxMs = 0;
  unsigned long lastTickMs = 0;

  while (_transport.isConnected()) {
    unsigned long now = millis();

    if (onTick && (lastTickMs == 0 || (now - lastTickMs >= intervalMs))) {
      lastTickMs = now;
      onTick(*this);
    }

    bool lineReady = false;
    while (_transport.available() > 0) {
      int ch = _transport.readByte();
      if (ch < 0) break;
      lastRxMs = millis();
      sawByte = true;
      if (ch == '\r') continue;
      if (ch == 0x1B) {
        return;
      }
      if (ch == '\n') {
        line[pos] = '\0';
        pos = 0;
        sawByte = false;
        lineReady = true;
        break;
      }
      if (pos + 1 < sizeof(line)) {
        line[pos++] = static_cast<char>(ch);
      }
    }

    if (!lineReady && sawByte && !_richMode && (millis() - lastRxMs >= 250)) {
      line[pos] = '\0';
      pos = 0;
      sawByte = false;
      lineReady = true;
    }

    if (lineReady) {
      trimLine(line);
      if (isHandshakeCommand(line)) {
        if (onRedraw) onRedraw(*this);
        continue;
      }
      if (line[0] == '\0' || strcmp(line, "@back") == 0) {
        return;
      }
      if (onCommand) {
        if (!onCommand(*this, line)) return;
      } else if (strcmp(line, "b") == 0 || strcmp(line, "B") == 0) {
        return;
      }
    }

    _transport.poll();
    delay(15);
  }
  _richMode = false;
}

// ============================================================================
// Standalone Prompt Helpers
// ============================================================================

bool BLESerialUI::promptText(const char* title, const char* hintText, char* buf, size_t bufSize, uint8_t minLen) {
  if (!buf || bufSize < 2) return false;
  char line[BLESERIALUI_LINE_BUF];
  const uint8_t maxLen = (bufSize - 1 > 255) ? 255 : static_cast<uint8_t>(bufSize - 1);

  while (_transport.isConnected()) {
    beginPrompt(title, "");
    if (hintText && *hintText) hint(hintText);
    inputText(buf, minLen, maxLen);
    endScreen();

    BLESerialReadResult res = waitLine(line, sizeof(line));
    if (res == BLESerialReadResult::UpgradedToRich) continue;
    if (res != BLESerialReadResult::Ok) return false;

    if (strlen(line) < minLen) {
      errorF(F("Too short"));
      continue;
    }
    strncpy(buf, line, bufSize - 1);
    buf[bufSize - 1] = '\0';
    return true;
  }
  return false;
}

bool BLESerialUI::promptPassword(const char* title, const char* hintText, char* buf, size_t bufSize, uint8_t minLen, uint8_t maxLen) {
  if (!buf || bufSize < 2) return false;
  char line[BLESERIALUI_LINE_BUF];
  uint8_t effMax = (maxLen > 0 && maxLen < bufSize) ? maxLen : static_cast<uint8_t>(bufSize - 1);

  while (_transport.isConnected()) {
    beginPrompt(title, "");
    if (hintText && *hintText) hint(hintText);
    inputPassword(minLen, effMax);
    endScreen();

    BLESerialReadResult res = waitLine(line, sizeof(line));
    if (res == BLESerialReadResult::UpgradedToRich) continue;
    if (res != BLESerialReadResult::Ok) return false;

    size_t len = strlen(line);
    if (len < minLen) {
      errorF(F("Too short"));
      continue;
    }
    if (len > effMax) {
      errorF(F("Too long"));
      continue;
    }
    strncpy(buf, line, bufSize - 1);
    buf[bufSize - 1] = '\0';
    return true;
  }
  return false;
}

static bool isAllDigits(const char* s) {
  if (!s || !*s) return false;
  while (*s) {
    if (*s < '0' || *s > '9') return false;
    ++s;
  }
  return true;
}

bool BLESerialUI::promptPin(const char* title, const char* hintText, char* buf, size_t bufSize,
                            uint8_t fixedLen, uint8_t minLen, uint8_t maxLen) {
  if (!buf || bufSize < 2) return false;
  char line[BLESERIALUI_LINE_BUF];
  uint8_t effMin = (fixedLen > 0) ? fixedLen : minLen;
  uint8_t effMax = (fixedLen > 0) ? fixedLen : ((maxLen > 0 && maxLen < bufSize) ? maxLen : static_cast<uint8_t>(bufSize - 1));
  if (effMax >= bufSize) effMax = static_cast<uint8_t>(bufSize - 1);

  while (_transport.isConnected()) {
    beginPrompt(title, "");
    if (hintText && *hintText) hint(hintText);
    inputPin(fixedLen, effMin, effMax);
    endScreen();

    BLESerialReadResult res = waitLine(line, sizeof(line));
    if (res == BLESerialReadResult::UpgradedToRich) continue;
    if (res != BLESerialReadResult::Ok) return false;

    size_t len = strlen(line);
    if (!isAllDigits(line)) {
      errorF(F("Digits only"));
      continue;
    }
    if (len < effMin || len > effMax) {
      errorF(F("Invalid PIN length"));
      continue;
    }
    strncpy(buf, line, bufSize - 1);
    buf[bufSize - 1] = '\0';
    return true;
  }
  return false;
}

bool BLESerialUI::requirePin(const char* title, const char* expectedPin, uint8_t maxAttempts, const char* hintText) {
  if (!expectedPin || !*expectedPin) return true;
  uint8_t pinLen = static_cast<uint8_t>(strlen(expectedPin));
  if (maxAttempts == 0) maxAttempts = 1;

  char attempt[17];
  for (uint8_t tries = 0; tries < maxAttempts && _transport.isConnected(); ++tries) {
    if (!promptPin(title ? title : "Enter PIN", hintText, attempt, sizeof(attempt), pinLen)) {
      return false;
    }
    if (strcmp(attempt, expectedPin) == 0) {
      return true;
    }
    uint8_t left = static_cast<uint8_t>(maxAttempts - tries - 1);
    if (left > 0) {
      char msg[40];
      snprintf(msg, sizeof(msg), "Incorrect PIN (%u %s left)", left, left == 1 ? "try" : "tries");
      error(msg);
    } else {
      errorF(F("Too many attempts"));
    }
  }
  return false;
}

bool BLESerialUI::promptDate(const char* title, const char* hintText, char* buf, size_t bufSize,
                             const char* minDate, const char* maxDate) {
  if (!buf || bufSize < 11) return false;
  char line[BLESERIALUI_LINE_BUF];

  while (_transport.isConnected()) {
    beginPrompt(title, "");
    if (hintText && *hintText) hint(hintText);
    inputDate(buf, minDate, maxDate);
    endScreen();

    BLESerialReadResult res = waitLine(line, sizeof(line));
    if (res == BLESerialReadResult::UpgradedToRich) continue;
    if (res != BLESerialReadResult::Ok) return false;

    if (strlen(line) != 10 || line[4] != '-' || line[7] != '-') {
      errorF(F("Use YYYY-MM-DD"));
      continue;
    }
    strncpy(buf, line, bufSize - 1);
    buf[bufSize - 1] = '\0';
    return true;
  }
  return false;
}

bool BLESerialUI::promptTime(const char* title, const char* hintText, char* buf, size_t bufSize) {
  if (!buf || bufSize < 6) return false;
  char line[BLESERIALUI_LINE_BUF];

  while (_transport.isConnected()) {
    beginPrompt(title, "");
    if (hintText && *hintText) hint(hintText);
    inputTime(buf);
    endScreen();

    BLESerialReadResult res = waitLine(line, sizeof(line));
    if (res == BLESerialReadResult::UpgradedToRich) continue;
    if (res != BLESerialReadResult::Ok) return false;

    if (strlen(line) != 5 || line[2] != ':') {
      errorF(F("Use HH:MM"));
      continue;
    }
    int hh = (line[0] - '0') * 10 + (line[1] - '0');
    int mm = (line[3] - '0') * 10 + (line[4] - '0');
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
      errorF(F("Invalid time"));
      continue;
    }
    strncpy(buf, line, bufSize - 1);
    buf[bufSize - 1] = '\0';
    return true;
  }
  return false;
}

void BLESerialUI::formatDaysBadge(uint8_t dayMask, char* outBuf, size_t outSize) {
  if (!outBuf || outSize == 0) return;
  dayMask &= 0x7F;
  if (dayMask == 0) {
    strncpy(outBuf, "None", outSize - 1);
    outBuf[outSize - 1] = '\0';
    return;
  }
  if (dayMask == BLESERIALUI_EVERYDAY) {
    strncpy(outBuf, "Every day", outSize - 1);
    outBuf[outSize - 1] = '\0';
    return;
  }
  if (dayMask == BLESERIALUI_WEEKDAYS) {
    strncpy(outBuf, "Weekdays", outSize - 1);
    outBuf[outSize - 1] = '\0';
    return;
  }
  if (dayMask == BLESERIALUI_WEEKENDS) {
    strncpy(outBuf, "Weekends", outSize - 1);
    outBuf[outSize - 1] = '\0';
    return;
  }

  static const char* const NAMES[7] = { "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun" };
  outBuf[0] = '\0';
  size_t used = 0;
  for (uint8_t i = 0; i < 7; ++i) {
    if (dayMask & (1u << i)) {
      if (used > 0 && used + 2 < outSize) {
        outBuf[used++] = ',';
        outBuf[used++] = ' ';
      }
      const char* n = NAMES[i];
      while (*n && used + 1 < outSize) {
        outBuf[used++] = *n++;
      }
      outBuf[used] = '\0';
    }
  }
}

bool BLESerialUI::promptDays(const char* title, const char* hintText, uint8_t& dayMask) {
  char line[BLESERIALUI_LINE_BUF];
  while (_transport.isConnected()) {
    beginPrompt(title, "");
    if (hintText && *hintText) hint(hintText);
    inputDays(dayMask);
    endScreen();

    BLESerialReadResult res = waitLine(line, sizeof(line));
    if (res == BLESerialReadResult::UpgradedToRich) continue;
    if (res != BLESerialReadResult::Ok) return false;

    if (strlen(line) != 7) {
      errorF(F("Enter 7 bits (Mon..Sun)"));
      continue;
    }
    uint8_t nextMask = 0;
    bool valid = true;
    for (uint8_t i = 0; i < 7; ++i) {
      if (line[i] == '1') {
        nextMask |= static_cast<uint8_t>(1u << i);
      } else if (line[i] != '0') {
        valid = false;
        break;
      }
    }
    if (!valid) {
      errorF(F("Use only 0 and 1"));
      continue;
    }
    dayMask = nextMask;
    return true;
  }
  return false;
}

bool BLESerialUI::promptNumber(const char* title, const char* hintText, int& value, int minVal, int maxVal, const char* unit, int step) {
  char line[BLESERIALUI_LINE_BUF];
  while (_transport.isConnected()) {
    beginPrompt(title, "");
    if (hintText && *hintText) hint(hintText);
    inputNumber(value, minVal, maxVal, step, unit);
    endScreen();

    BLESerialReadResult res = waitLine(line, sizeof(line));
    if (res == BLESerialReadResult::UpgradedToRich) continue;
    if (res != BLESerialReadResult::Ok) return false;

    char* endPtr = nullptr;
    long parsed = strtol(line, &endPtr, 10);
    if (endPtr == line || *endPtr != '\0' || parsed < minVal || parsed > maxVal) {
      errorF(F("Out of range"));
      continue;
    }
    value = static_cast<int>(parsed);
    return true;
  }
  return false;
}

bool BLESerialUI::promptFloat(const char* title, const char* hintText, float& value, float minVal, float maxVal, const char* unit, float step, uint8_t decimals) {
  char line[BLESERIALUI_LINE_BUF];
  while (_transport.isConnected()) {
    beginPrompt(title, "");
    if (hintText && *hintText) hint(hintText);
    inputFloat(value, minVal, maxVal, step, decimals, unit);
    endScreen();

    BLESerialReadResult res = waitLine(line, sizeof(line));
    if (res == BLESerialReadResult::UpgradedToRich) continue;
    if (res != BLESerialReadResult::Ok) return false;

    char* endPtr = nullptr;
    double parsed = strtod(line, &endPtr);
    if (endPtr == line || *endPtr != '\0' || parsed < minVal || parsed > maxVal) {
      errorF(F("Out of range"));
      continue;
    }
    value = static_cast<float>(parsed);
    return true;
  }
  return false;
}

bool BLESerialUI::promptPick(const char* title, const char* hintText, int& index, const char* const* options, uint8_t count) {
  if (!options || count == 0) return false;
  char line[BLESERIALUI_LINE_BUF];
  while (_transport.isConnected()) {
    beginScreen(title, "b");
    if (hintText && *hintText) hint(hintText);
    for (uint8_t i = 0; i < count; ++i) {
      char tok[6];
      snprintf(tok, sizeof(tok), "%u", static_cast<unsigned>(i + 1));
      pickItem(tok, options[i], i == index);
    }
    endScreen();

    BLESerialReadResult res = waitLine(line, sizeof(line));
    if (res == BLESerialReadResult::UpgradedToRich) continue;
    if (res != BLESerialReadResult::Ok) return false;

    if (strcmp(line, "b") == 0 || strcmp(line, "B") == 0) {
      return false;
    }
    int picked = atoi(line);
    if (picked >= 1 && picked <= count) {
      index = picked - 1;
      return true;
    }
    errorF(F("Invalid selection"));
  }
  return false;
}

// ============================================================================
// Key-less Line Reader
// ============================================================================

BLESerialReadResult BLESerialUI::waitLine(char* buf, size_t bufSize, uint32_t timeoutMs) {
  if (!buf || bufSize < 2) return BLESerialReadResult::Cancelled;
  buf[0] = '\0';

  const uint32_t limit = (timeoutMs > 0) ? timeoutMs : _inputTimeoutMs;
  unsigned long start = millis();
  unsigned long lastRxMs = 0;
  size_t pos = 0;
  bool sawByte = false;

  while (true) {
    if (!_transport.isConnected()) {
      _richMode = false;
      return BLESerialReadResult::Disconnected;
    }

    while (_transport.available() > 0) {
      int ch = _transport.readByte();
      if (ch < 0) break;
      lastRxMs = millis();
      sawByte = true;

      if (ch == '\r') continue;
      if (ch == 0x1B) { // ESC cancels immediately
        return BLESerialReadResult::Cancelled;
      }
      if (ch == '\n') {
        buf[pos] = '\0';
        trimLine(buf);
        if (isHandshakeCommand(buf)) {
          return BLESerialReadResult::UpgradedToRich;
        }
        if (buf[0] == '\0' || strcmp(buf, "@back") == 0) {
          return BLESerialReadResult::Cancelled;
        }
        return BLESerialReadResult::Ok;
      }

      if (pos + 1 < bufSize) {
        buf[pos++] = static_cast<char>(ch);
      }
    }

    // Compatibility with plain terminal apps configured without trailing newline:
    // if data arrived and then stayed idle for 250 ms, treat it as a complete line.
    if (sawByte && !_richMode && (millis() - lastRxMs >= 250)) {
      buf[pos] = '\0';
      trimLine(buf);
      if (isHandshakeCommand(buf)) {
        return BLESerialReadResult::UpgradedToRich;
      }
      if (buf[0] == '\0' || strcmp(buf, "@back") == 0) {
        return BLESerialReadResult::Cancelled;
      }
      return BLESerialReadResult::Ok;
    }

    if (limit > 0 && (millis() - start >= limit)) {
      return BLESerialReadResult::Timeout;
    }

    _transport.poll();
    delay(15);
  }
}
