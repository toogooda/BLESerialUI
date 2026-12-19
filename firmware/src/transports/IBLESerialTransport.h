#ifndef BLESERIALUI_TRANSPORT_H
#define BLESERIALUI_TRANSPORT_H

#include <Arduino.h>
#include <stdint.h>
#include <stddef.h>

class IBLESerialTransport {
public:
  virtual ~IBLESerialTransport() {}

  // Returns true if a client is currently connected (for plain UART without STATE pin, returns true).
  virtual bool isConnected() = 0;

  // Returns true if the transport can actively detect disconnects/reconnects (e.g. ESP32 BLE or JDY STATE pin).
  virtual bool supportsConnectionState() { return false; }

  // Write raw bytes to the peer (implementations handle BLE MTU chunking/pacing).
  virtual size_t writeBytes(const uint8_t* data, size_t len) = 0;

  // Non-blocking byte availability and read.
  virtual int available() = 0;
  virtual int readByte() = 0;

  // Flush any pending RX bytes.
  virtual void flushInput() {
    while (available() > 0) {
      readByte();
    }
  }

  // Called periodically during blocking waits (feed watchdog / pump events).
  virtual void poll() {}

  // Optional active disconnect (supported by ESP32 BLE).
  virtual void disconnect() {}

  // Convenience helpers for sending strings.
  void writeStr(const char* s) {
    if (s && *s) {
      writeBytes(reinterpret_cast<const uint8_t*>(s), strlen(s));
    }
  }

  void writeChar(char c) {
    uint8_t b = static_cast<uint8_t>(c);
    writeBytes(&b, 1);
  }
};

#endif // BLESERIALUI_TRANSPORT_H
