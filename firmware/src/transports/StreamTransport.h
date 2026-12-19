#ifndef BLESERIALUI_STREAM_TRANSPORT_H
#define BLESERIALUI_STREAM_TRANSPORT_H

#include "IBLESerialTransport.h"

// Transport for JDY-23 / HM-10 BLE UART modules or USB Serial via any Arduino Stream.
// Automatically chunks writes (default 20 bytes + 15 ms pacing) so JDY-23 never drops bytes.
class StreamTransport : public IBLESerialTransport {
public:
  explicit StreamTransport(Stream& stream,
                           uint8_t chunkSize = 20,
                           uint16_t chunkDelayMs = 15,
                           int8_t statePin = -1,
                           bool stateActiveHigh = true)
    : _stream(stream),
      _chunkSize(chunkSize),
      _chunkDelayMs(chunkDelayMs),
      _statePin(statePin),
      _stateActiveHigh(stateActiveHigh) {
    if (_statePin >= 0) {
      pinMode(_statePin, INPUT);
    }
  }

  bool isConnected() override {
    if (_statePin < 0) return true;
    bool level = digitalRead(_statePin) == HIGH;
    return _stateActiveHigh ? level : !level;
  }

  bool supportsConnectionState() override {
    return _statePin >= 0;
  }

  size_t writeBytes(const uint8_t* data, size_t len) override {
    if (!data || len == 0) return 0;
    if (_chunkSize == 0 || len <= _chunkSize) {
      size_t written = _stream.write(data, len);
      if (_chunkDelayMs > 0) delay(_chunkDelayMs);
      return written;
    }

    size_t total = 0;
    while (total < len) {
      size_t n = len - total;
      if (n > _chunkSize) n = _chunkSize;
      total += _stream.write(data + total, n);
      if (_chunkDelayMs > 0) delay(_chunkDelayMs);
    }
    return total;
  }

  int available() override {
    return _stream.available();
  }

  int readByte() override {
    return _stream.read();
  }

  void poll() override {
#if defined(ESP32)
    yield();
#endif
  }

private:
  Stream& _stream;
  uint8_t _chunkSize;
  uint16_t _chunkDelayMs;
  int8_t _statePin;
  bool _stateActiveHigh;
};

#endif // BLESERIALUI_STREAM_TRANSPORT_H
