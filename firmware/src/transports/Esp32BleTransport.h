#ifndef BLESERIALUI_ESP32_BLE_TRANSPORT_H
#define BLESERIALUI_ESP32_BLE_TRANSPORT_H

#if defined(ESP32)

#include "IBLESerialTransport.h"
#include <BLEDevice.h>
#include <BLEUtils.h>
#include <BLEServer.h>
#include <BLE2902.h>
#include <esp_task_wdt.h>

#define BLESERIALUI_NUS_SERVICE_UUID "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
#define BLESERIALUI_NUS_RX_UUID      "6E400002-B5A3-F393-E0A9-E50E24DCCA9E"
#define BLESERIALUI_NUS_TX_UUID      "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"

#ifndef BLESERIALUI_ESP32_RX_RING_SIZE
#define BLESERIALUI_ESP32_RX_RING_SIZE 256
#endif

// ESP32 built-in BLE Nordic UART Service (NUS) transport.
// Features:
//  - Safe TX chunking to negotiated MTU - 3 (20-byte safe fallback)
//  - Spinlock-guarded RX ring buffer (handles multi-packet writes > 20 bytes)
//  - Supports both Write and WriteWithoutResponse for Windows/Android compatibility
//  - Tracks notification subscription (CCCD) before starting handshake
class Esp32BleTransport : public IBLESerialTransport {
public:
  explicit Esp32BleTransport(const char* deviceName = "BLESerialUI",
                             uint16_t chunkDelayMs = 12);

  void setDeviceName(const char* deviceName);
  void begin();
  void end();
  bool isActive() const { return _active; }

  // True when BLE client is connected.
  bool isConnected() override;

  // True when BLE client is connected AND has enabled TX notifications (CCCD).
  bool isSubscribed() const;

  bool supportsConnectionState() override { return true; }
  size_t writeBytes(const uint8_t* data, size_t len) override;
  int available() override;
  int readByte() override;
  void flushInput() override;
  void poll() override;
  void disconnect() override;

private:
  class ServerCallbacks;
  class RxCallbacks;

  void pushRxBytes(const uint8_t* data, size_t len);
  size_t effectiveChunkSize() const;

  char _deviceName[32];
  uint16_t _chunkDelayMs;
  volatile bool _active = false;
  volatile bool _connected = false;
  uint16_t _connId = 0;

  BLEServer* _server = nullptr;
  BLEService* _service = nullptr;
  BLECharacteristic* _txChar = nullptr;
  BLECharacteristic* _rxChar = nullptr;
  BLE2902* _txCccd = nullptr;

  uint8_t _rxRing[BLESERIALUI_ESP32_RX_RING_SIZE];
  volatile uint16_t _rxHead = 0;
  volatile uint16_t _rxTail = 0;
  mutable portMUX_TYPE _rxMux = portMUX_INITIALIZER_UNLOCKED;
};

#endif // defined(ESP32)
#endif // BLESERIALUI_ESP32_BLE_TRANSPORT_H
