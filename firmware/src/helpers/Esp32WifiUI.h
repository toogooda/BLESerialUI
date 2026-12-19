#ifndef BLESERIALUI_ESP32_WIFI_UI_H
#define BLESERIALUI_ESP32_WIFI_UI_H

#if defined(ESP32)

#include <WiFi.h>
#include "../BLESerialUI.h"

// Drop-in ESP32 Wi-Fi scan, selection, password prompt, and connection helper.
// Deduplicates mesh SSIDs (keeping strongest RSSI per SSID) and sorts strongest-first.
// Returns true if connected to a new network (and updates ssidBuf / passBuf).
inline bool runEsp32WifiSetup(BLESerialUI& ui,
                              char* ssidBuf, size_t ssidBufSize,
                              char* passBuf, size_t passBufSize,
                              uint32_t connectTimeoutMs = 15000UL) {
  if (!ssidBuf || !passBuf || ssidBufSize < 2 || passBufSize < 2) return false;

  struct UniqueAp {
    char ssid[33];
    int rssi;
    bool secured;
  };

  char line[BLESERIALUI_LINE_BUF];
  while (ui.isConnected()) {
    ui.busy("Searching for Wi-Fi networks...");
    WiFi.mode(WIFI_STA);
    int rawCount = WiFi.scanNetworks();

    UniqueAp aps[15];
    int n = 0;

    if (rawCount > 0) {
      for (int i = 0; i < rawCount; ++i) {
        String s = WiFi.SSID(i);
        if (s.length() == 0) continue; // Skip hidden/empty SSIDs from scan list
        int rssi = WiFi.RSSI(i);
        bool secured = (WiFi.encryptionType(i) != WIFI_AUTH_OPEN);

        int existing = -1;
        for (int j = 0; j < n; ++j) {
          if (strcmp(aps[j].ssid, s.c_str()) == 0) {
            existing = j;
            break;
          }
        }

        if (existing >= 0) {
          if (rssi > aps[existing].rssi) {
            aps[existing].rssi = rssi;
            aps[existing].secured = secured;
          }
        } else if (n < 15) {
          strncpy(aps[n].ssid, s.c_str(), sizeof(aps[n].ssid) - 1);
          aps[n].ssid[sizeof(aps[n].ssid) - 1] = '\0';
          aps[n].rssi = rssi;
          aps[n].secured = secured;
          n++;
        }
      }
      WiFi.scanDelete();

      // Sort strongest RSSI first
      for (int i = 0; i < n - 1; ++i) {
        for (int j = i + 1; j < n; ++j) {
          if (aps[j].rssi > aps[i].rssi) {
            UniqueAp tmp = aps[i];
            aps[i] = aps[j];
            aps[j] = tmp;
          }
        }
      }
    }

    bool rescan = false;
    while (ui.isConnected()) {
      ui.beginWifi("Wi-Fi Setup", "b", WiFi.isConnected() ? ssidBuf : nullptr);
      if (n == 0) {
        ui.hint("No Wi-Fi networks found nearby.");
      } else {
        for (int i = 0; i < n; ++i) {
          ui.wifiAp(i + 1, aps[i].ssid, aps[i].rssi, aps[i].secured);
        }
      }
      ui.item("r", "Rescan Networks", "Search again for nearby access points");
      ui.item("m", "Enter SSID Manually", "Connect to a hidden network");
      ui.endScreen();

      BLESerialReadResult res = ui.waitLine(line, sizeof(line));
      if (res == BLESerialReadResult::UpgradedToRich) continue;
      if (res != BLESerialReadResult::Ok) {
        return false;
      }

      if (strcmp(line, "b") == 0 || strcmp(line, "B") == 0) {
        return false;
      }
      if (strcmp(line, "r") == 0 || strcmp(line, "R") == 0) {
        rescan = true;
        break;
      }

      char targetSsid[33] = {0};
      bool needsPass = true;

      if (strcmp(line, "m") == 0 || strcmp(line, "M") == 0) {
        if (!ui.promptText("Wi-Fi Network Name", "Enter the hidden network SSID", targetSsid, sizeof(targetSsid), 1)) {
          rescan = true;
          break;
        }
      } else {
        int picked = atoi(line);
        if (picked < 1 || picked > n) {
          ui.error("Invalid network selection");
          continue;
        }
        strncpy(targetSsid, aps[picked - 1].ssid, sizeof(targetSsid) - 1);
        needsPass = aps[picked - 1].secured;
      }

      char targetPass[65] = {0};
      if (needsPass) {
        char hintMsg[64];
        snprintf(hintMsg, sizeof(hintMsg), "Enter password for %s", targetSsid);
        if (!ui.promptPassword("Wi-Fi Password", hintMsg, targetPass, sizeof(targetPass), 0, 63)) {
          rescan = true;
          break;
        }
      }

      char busyMsg[64];
      snprintf(busyMsg, sizeof(busyMsg), "Connecting to %s...", targetSsid);
      ui.busy(busyMsg);

      WiFi.disconnect(false, false);
      delay(150);
      WiFi.begin(targetSsid, targetPass);

      unsigned long start = millis();
      while (WiFi.status() != WL_CONNECTED && (millis() - start < connectTimeoutMs)) {
        ui.transport().poll();
        delay(200);
      }

      if (WiFi.status() == WL_CONNECTED) {
        strncpy(ssidBuf, targetSsid, ssidBufSize - 1);
        ssidBuf[ssidBufSize - 1] = '\0';
        strncpy(passBuf, targetPass, passBufSize - 1);
        passBuf[passBufSize - 1] = '\0';
        ui.notifySettingChanged();

        String ipStr = WiFi.localIP().toString();
        String urlStr = String("http://") + ipStr + "/";

        ui.beginScreen("Wi-Fi Connected");
        ui.info("SSID", ssidBuf);
        ui.info("IP Address", ipStr.c_str());
        ui.link("Open Web Interface", urlStr.c_str());
        ui.item("1", "Done", "Return to menu", nullptr, "accent");
        ui.endScreen();

        ui.waitLine(line, sizeof(line));
        return true;
      } else {
        ui.error("Wi-Fi connection failed. Check password and try again.");
        rescan = true;
        break;
      }
    }

    if (!rescan) break;
  }

  return false;
}

#endif // defined(ESP32)
#endif // BLESERIALUI_ESP32_WIFI_UI_H
