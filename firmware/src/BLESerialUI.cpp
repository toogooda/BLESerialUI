#include "BLESerialUI.h"
#include <stdlib.h>
#include <string.h>
#include <stdio.h>

// ============================================================================
// BLESerialMenu
// ============================================================================

BLESerialMenu::BLESerialMenu(BLESerialUI& ui) : _ui(ui) {}

void BLESerialMenu::info(const char* label, const char* value) {
  _ui.info(label, value);
}

void BLESerialMenu::hint(const char* text) {
  _ui.hint(text);
}

void BLESerialMenu::link(const char* label, const char* url) {
  _ui.link(label, url);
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

void BLESerialUI::sendEscaped(const char* s) {
  if (!s) return;
  const char* p = s;
  while (*p) {
    if (*p == '|') {
      _transport.writeStr("\\|");
    } else if (*p == '\r' || *p == '\n') {
      _transport.writeChar(' ');
    } else {
      _transport.writeChar(*p);
    }
    ++p;
  }
}

void BLESerialUI::sendLine(const char* s) {
  if (s && *s) _transport.writeStr(s);
  _transport.writeChar('\n');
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
  negotiate(handshakeTimeoutMs);
  rootMenu(*this);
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
      error("Invalid selection");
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
    _transport.writeStr("@screen ");
    sendEscaped(title ? title : "Menu");
    if (backToken && *backToken) {
      _transport.writeStr(" | back:");
      sendEscaped(backToken);
    }
    if (subtitle && *subtitle) {
      _transport.writeStr(" | sub:");
      sendEscaped(subtitle);
    }
    _transport.writeChar('\n');
  } else {
    _transport.writeStr("\n=== ");
    _transport.writeStr(title ? title : "Menu");
    _transport.writeStr(" ===\n");
    if (subtitle && *subtitle) {
      sendLine(subtitle);
    }
  }
}

void BLESerialUI::beginPrompt(const char* title, const char* backToken) {
  _pendingBackToken = backToken;
  if (_richMode) {
    _transport.writeStr("@prompt ");
    sendEscaped(title ? title : "Input");
    if (backToken) {
      _transport.writeStr(" | back:");
      sendEscaped(backToken);
    }
    _transport.writeChar('\n');
  } else {
    _transport.writeStr("\n--- ");
    _transport.writeStr(title ? title : "Input");
    _transport.writeStr(" ---\n");
  }
}

void BLESerialUI::beginWifi(const char* title, const char* backToken, const char* currentSsid) {
  _pendingBackToken = backToken;
  if (_richMode) {
    _transport.writeStr("@wifi ");
    sendEscaped(title ? title : "Wi-Fi Setup");
    if (backToken && *backToken) {
      _transport.writeStr(" | back:");
      sendEscaped(backToken);
    }
    if (currentSsid && *currentSsid) {
      _transport.writeStr(" | current:");
      sendEscaped(currentSsid);
    }
    _transport.writeChar('\n');
  } else {
    _transport.writeStr("\n=== ");
    _transport.writeStr(title ? title : "Wi-Fi Setup");
    if (currentSsid && *currentSsid) {
      _transport.writeStr(" (");
      _transport.writeStr(currentSsid);
      _transport.writeChar(')');
    }
    _transport.writeStr(" ===\n");
  }
}

void BLESerialUI::info(const char* label, const char* value) {
  if (_richMode) {
    _transport.writeStr("@info ");
    sendEscaped(label ? label : "");
    _transport.writeStr(" | ");
    sendEscaped(value ? value : "");
    _transport.writeChar('\n');
  } else {
    if (label && *label) {
      _transport.writeStr(label);
      _transport.writeStr(": ");
    }
    sendLine(value ? value : "");
  }
}

void BLESerialUI::hint(const char* text) {
  if (!text || !*text) return;
  if (_richMode) {
    _transport.writeStr("@hint ");
    sendEscaped(text);
    _transport.writeChar('\n');
  } else {
    sendLine(text);
  }
}

void BLESerialUI::link(const char* label, const char* url) {
  if (!url || !*url) return;
  if (_richMode) {
    _transport.writeStr("@link ");
    sendEscaped(label ? label : url);
    _transport.writeStr(" | ");
    sendEscaped(url);
    _transport.writeChar('\n');
  } else {
    if (label && *label) {
      _transport.writeStr(label);
      _transport.writeStr(": ");
    }
    sendLine(url);
  }
}

void BLESerialUI::item(const char* token, const char* label,
                       const char* subtext, const char* badge,
                       const char* style, const char* confirmMsg) {
  if (_richMode) {
    _transport.writeStr("@item ");
    sendEscaped(token ? token : "");
    _transport.writeStr(" | ");
    sendEscaped(label ? label : "");
    if (subtext && *subtext) {
      _transport.writeStr(" | ");
      sendEscaped(subtext);
    }
    if (badge && *badge) {
      _transport.writeStr(" | badge:");
      sendEscaped(badge);
    }
    if (style && *style) {
      _transport.writeStr(" | style:");
      sendEscaped(style);
    }
    if (confirmMsg && *confirmMsg) {
      _transport.writeStr(" | confirm:");
      sendEscaped(confirmMsg);
    }
    _transport.writeChar('\n');
  } else {
    _transport.writeChar('[');
    _transport.writeStr(token ? token : "");
    _transport.writeStr("] ");
    _transport.writeStr(label ? label : "");
    if (badge && *badge) {
      _transport.writeStr(" (");
      _transport.writeStr(badge);
      _transport.writeChar(')');
    } else if (subtext && *subtext) {
      _transport.writeStr(" - ");
      _transport.writeStr(subtext);
    }
    _transport.writeChar('\n');
  }
}

void BLESerialUI::toggleItem(const char* token, const char* label, bool value, const char* subtext) {
  if (_richMode) {
    _transport.writeStr("@toggle ");
    sendEscaped(token ? token : "");
    _transport.writeStr(" | ");
    sendEscaped(label ? label : "");
    _transport.writeStr(value ? " | 1" : " | 0");
    if (subtext && *subtext) {
      _transport.writeStr(" | ");
      sendEscaped(subtext);
    }
    _transport.writeChar('\n');
  } else {
    _transport.writeChar('[');
    _transport.writeStr(token ? token : "");
    _transport.writeStr("] ");
    _transport.writeStr(label ? label : "");
    _transport.writeStr(value ? " [ON]\n" : " [OFF]\n");
  }
}

void BLESerialUI::pickItem(const char* token, const char* label, bool selected) {
  if (_richMode) {
    _transport.writeStr("@pick ");
    sendEscaped(token ? token : "");
    _transport.writeStr(" | ");
    sendEscaped(label ? label : "");
    if (selected) _transport.writeStr(" | selected");
    _transport.writeChar('\n');
  } else {
    _transport.writeChar('[');
    _transport.writeStr(token ? token : "");
    _transport.writeStr("] ");
    _transport.writeStr(label ? label : "");
    _transport.writeStr(selected ? " *\n" : "\n");
  }
}

void BLESerialUI::inputText(const char* currentVal, uint8_t minLen, uint8_t maxLen, const char* placeholder) {
  if (_richMode) {
    _transport.writeStr("@input text");
    if (currentVal && *currentVal) {
      _transport.writeStr(" | value:");
      sendEscaped(currentVal);
    }
    if (minLen > 0) {
      char buf[16];
      snprintf(buf, sizeof(buf), " | minlen:%u", minLen);
      _transport.writeStr(buf);
    }
    if (maxLen > 0) {
      char buf[16];
      snprintf(buf, sizeof(buf), " | maxlen:%u", maxLen);
      _transport.writeStr(buf);
    }
    if (placeholder && *placeholder) {
      _transport.writeStr(" | placeholder:");
      sendEscaped(placeholder);
    }
    _transport.writeChar('\n');
  } else {
    _transport.writeStr("Enter text");
    if (currentVal && *currentVal) {
      _transport.writeStr(" [");
      _transport.writeStr(currentVal);
      _transport.writeChar(']');
    }
    _transport.writeStr(" (blank=cancel):\n> ");
  }
}

void BLESerialUI::inputPassword(uint8_t minLen, uint8_t maxLen, const char* placeholder) {
  if (_richMode) {
    _transport.writeStr("@input password");
    if (minLen > 0) {
      char buf[16];
      snprintf(buf, sizeof(buf), " | minlen:%u", minLen);
      _transport.writeStr(buf);
    }
    if (maxLen > 0) {
      char buf[16];
      snprintf(buf, sizeof(buf), " | maxlen:%u", maxLen);
      _transport.writeStr(buf);
    }
    if (placeholder && *placeholder) {
      _transport.writeStr(" | placeholder:");
      sendEscaped(placeholder);
    }
    _transport.writeChar('\n');
  } else {
    _transport.writeStr("Enter password (blank=cancel):\n> ");
  }
}

void BLESerialUI::inputNumber(int currentVal, int minVal, int maxVal, int step, const char* unit) {
  char buf[48];
  if (_richMode) {
    snprintf(buf, sizeof(buf), "@input number | value:%d | min:%d | max:%d | step:%d",
             currentVal, minVal, maxVal, step > 0 ? step : 1);
    _transport.writeStr(buf);
    if (unit && *unit) {
      _transport.writeStr(" | unit:");
      sendEscaped(unit);
    }
    _transport.writeChar('\n');
  } else {
    snprintf(buf, sizeof(buf), "Enter number (%d..%d) [%d]", minVal, maxVal, currentVal);
    _transport.writeStr(buf);
    if (unit && *unit) {
      _transport.writeChar(' ');
      _transport.writeStr(unit);
    }
    _transport.writeStr(" (blank=cancel):\n> ");
  }
}

void BLESerialUI::inputFloat(float currentVal, float minVal, float maxVal, float step, uint8_t decimals, const char* unit) {
  char curS[16], minS[16], maxS[16], stepS[16];
  dtostrf(currentVal, 0, decimals, curS);
  dtostrf(minVal, 0, decimals, minS);
  dtostrf(maxVal, 0, decimals, maxS);
  dtostrf(step > 0.0f ? step : 0.1f, 0, decimals, stepS);

  if (_richMode) {
    _transport.writeStr("@input number | value:");
    _transport.writeStr(curS);
    _transport.writeStr(" | min:");
    _transport.writeStr(minS);
    _transport.writeStr(" | max:");
    _transport.writeStr(maxS);
    _transport.writeStr(" | step:");
    _transport.writeStr(stepS);
    if (unit && *unit) {
      _transport.writeStr(" | unit:");
      sendEscaped(unit);
    }
    _transport.writeChar('\n');
  } else {
    _transport.writeStr("Enter value (");
    _transport.writeStr(minS);
    _transport.writeStr("..");
    _transport.writeStr(maxS);
    _transport.writeStr(") [");
    _transport.writeStr(curS);
    _transport.writeStr("]");
    if (unit && *unit) {
      _transport.writeChar(' ');
      _transport.writeStr(unit);
    }
    _transport.writeStr(" (blank=cancel):\n> ");
  }
}

void BLESerialUI::wifiAp(int index, const char* ssid, int rssi, bool secured) {
  char buf[32];
  if (_richMode) {
    snprintf(buf, sizeof(buf), "@ap %d | ", index);
    _transport.writeStr(buf);
    sendEscaped(ssid ? ssid : "");
    snprintf(buf, sizeof(buf), " | rssi:%d | sec:%s\n", rssi, secured ? "wpa" : "open");
    _transport.writeStr(buf);
  } else {
    snprintf(buf, sizeof(buf), "[%d] ", index);
    _transport.writeStr(buf);
    _transport.writeStr(ssid ? ssid : "");
    snprintf(buf, sizeof(buf), " (%d dBm%s)\n", rssi, secured ? ", WPA" : ", Open");
    _transport.writeStr(buf);
  }
}

void BLESerialUI::endScreen() {
  if (_richMode) {
    sendLine("@end");
  } else {
    if (_pendingBackToken && *_pendingBackToken) {
      _transport.writeChar('[');
      _transport.writeStr(_pendingBackToken);
      _transport.writeStr("] Back\n");
    }
    _transport.writeStr("> ");
  }
  _pendingBackToken = nullptr;
}

void BLESerialUI::busy(const char* message) {
  if (_richMode) {
    _transport.writeStr("@busy ");
    sendEscaped(message ? message : "Please wait...");
    _transport.writeChar('\n');
  } else {
    sendLine(message ? message : "Please wait...");
  }
}

void BLESerialUI::toast(const char* message) {
  if (!message || !*message) return;
  if (_richMode) {
    _transport.writeStr("@toast ");
    sendEscaped(message);
    _transport.writeChar('\n');
  } else {
    _transport.writeStr("* ");
    sendLine(message);
  }
}

void BLESerialUI::error(const char* message) {
  if (!message || !*message) return;
  if (_richMode) {
    _transport.writeStr("@error ");
    sendEscaped(message);
    _transport.writeChar('\n');
  } else {
    _transport.writeStr("! ");
    sendLine(message);
  }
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
      error("Input is too short");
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
      error("Password is too short");
      continue;
    }
    if (len > effMax) {
      error("Password is too long");
      continue;
    }
    strncpy(buf, line, bufSize - 1);
    buf[bufSize - 1] = '\0';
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
      error("Value out of range");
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
      error("Value out of range");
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
    error("Invalid selection");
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
