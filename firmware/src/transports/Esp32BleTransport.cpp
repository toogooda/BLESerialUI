#include "Esp32BleTransport.h"

#if defined(ESP32)

#if defined(BLESERIALUI_USE_NIMBLE)

// ============================================================================
// NimBLE-Arduino Backend (supports both v1.4.x on Core 2.x and v2.x on Core 3.x)
// ============================================================================

class Esp32BleTransport::ServerCallbacks : public NimBLEServerCallbacks {
public:
  explicit ServerCallbacks(Esp32BleTransport* parent) : _parent(parent) {}

#if defined(BLESERIALUI_NIMBLE_V2)
  void onConnect(NimBLEServer* /*server*/, NimBLEConnInfo& connInfo) override {
    _parent->_connId = connInfo.getConnHandle();
    _parent->_connected = true;
    _parent->_subscribed = false;
  }

  void onDisconnect(NimBLEServer* /*server*/, NimBLEConnInfo& /*connInfo*/, int /*reason*/) override {
    _parent->_connected = false;
    _parent->_subscribed = false;
    _parent->flushInput();
    if (_parent->_active) {
      NimBLEDevice::startAdvertising();
    }
  }
#else
  void onConnect(NimBLEServer* /*server*/, ble_gap_conn_desc* desc) override {
    _parent->_connId = desc ? desc->conn_handle : 0;
    _parent->_connected = true;
    _parent->_subscribed = false;
  }

  void onDisconnect(NimBLEServer* /*server*/) override {
    _parent->_connected = false;
    _parent->_subscribed = false;
    _parent->flushInput();
    if (_parent->_active) {
      NimBLEDevice::startAdvertising();
    }
  }
#endif

private:
  Esp32BleTransport* _parent;
};

class Esp32BleTransport::RxCallbacks : public NimBLECharacteristicCallbacks {
public:
  explicit RxCallbacks(Esp32BleTransport* parent) : _parent(parent) {}

#if defined(BLESERIALUI_NIMBLE_V2)
  void onWrite(NimBLECharacteristic* characteristic, NimBLEConnInfo& /*connInfo*/) override {
#else
  void onWrite(NimBLECharacteristic* characteristic) override {
#endif
    auto value = characteristic->getValue();
    size_t len = value.length();
    if (len > 0) {
      _parent->pushRxBytes(reinterpret_cast<const uint8_t*>(value.data()), len);
    }
  }

private:
  Esp32BleTransport* _parent;
};

class Esp32BleTransport::TxCallbacks : public NimBLECharacteristicCallbacks {
public:
  explicit TxCallbacks(Esp32BleTransport* parent) : _parent(parent) {}

#if defined(BLESERIALUI_NIMBLE_V2)
  void onSubscribe(NimBLECharacteristic* /*characteristic*/, NimBLEConnInfo& /*connInfo*/, uint16_t subValue) override {
#else
  void onSubscribe(NimBLECharacteristic* /*characteristic*/, ble_gap_conn_desc* /*desc*/, uint16_t subValue) override {
#endif
    _parent->_subscribed = (subValue != 0);
  }

private:
  Esp32BleTransport* _parent;
};

#else

// ============================================================================
// Built-in ESP32 Bluedroid Fallback Backend
// ============================================================================

class Esp32BleTransport::ServerCallbacks : public BLEServerCallbacks {
public:
  explicit ServerCallbacks(Esp32BleTransport* parent) : _parent(parent) {}

  void onConnect(BLEServer* server) override {
    _parent->_connId = server ? server->getConnId() : 0;
    _parent->_connected = true;
  }

  void onDisconnect(BLEServer* server) override {
    _parent->_connected = false;
    _parent->flushInput();
    if (_parent->_active && server) {
      server->startAdvertising();
    }
  }

private:
  Esp32BleTransport* _parent;
};

class Esp32BleTransport::RxCallbacks : public BLECharacteristicCallbacks {
public:
  explicit RxCallbacks(Esp32BleTransport* parent) : _parent(parent) {}

  void onWrite(BLECharacteristic* characteristic) override {
    auto value = characteristic->getValue();
    size_t len = value.length();
    if (len > 0) {
      _parent->pushRxBytes(reinterpret_cast<const uint8_t*>(value.c_str()), len);
    }
  }

private:
  Esp32BleTransport* _parent;
};

#endif

// ============================================================================
// Esp32BleTransport Lifecycle & I/O
// ============================================================================

Esp32BleTransport::Esp32BleTransport(const char* deviceName, uint16_t chunkDelayMs)
  : _chunkDelayMs(chunkDelayMs) {
  setDeviceName(deviceName);
}

Esp32BleTransport::~Esp32BleTransport() {
  end();
  delete _serverCb;
  delete _rxCb;
#if defined(BLESERIALUI_USE_NIMBLE)
  delete _txCb;
#endif
}

void Esp32BleTransport::setDeviceName(const char* deviceName) {
  strncpy(_deviceName, deviceName ? deviceName : "BLESerialUI", sizeof(_deviceName) - 1);
  _deviceName[sizeof(_deviceName) - 1] = '\0';
}

void Esp32BleTransport::begin() {
  if (_active) return;

  if (!_serverCb) _serverCb = new ServerCallbacks(this);
  if (!_rxCb) _rxCb = new RxCallbacks(this);

#if defined(BLESERIALUI_USE_NIMBLE)
  if (!_txCb) _txCb = new TxCallbacks(this);

  if (!_initialized) {
    NimBLEDevice::init(_deviceName);
    NimBLEDevice::setMTU(185);

    _server = NimBLEDevice::createServer();
#if defined(BLESERIALUI_NIMBLE_V2)
    _server->setCallbacks(_serverCb);
#else
    // Pass deleteCallbacks=false so Esp32BleTransport owns _serverCb, and
    // disable built-in auto-advertise so end() stays quiet after disconnect.
    _server->setCallbacks(_serverCb, false);
    _server->advertiseOnDisconnect(false);
#endif

    _service = _server->createService(BLESERIALUI_NUS_SERVICE_UUID);

    _rxChar = _service->createCharacteristic(
      BLESERIALUI_NUS_RX_UUID,
      NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR
    );
    _rxChar->setCallbacks(_rxCb);

    _txChar = _service->createCharacteristic(
      BLESERIALUI_NUS_TX_UUID,
      NIMBLE_PROPERTY::NOTIFY
    );
    _txChar->setCallbacks(_txCb);

    _service->start();

    NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
    adv->addServiceUUID(BLESERIALUI_NUS_SERVICE_UUID);
#if defined(BLESERIALUI_NIMBLE_V2)
    adv->enableScanResponse(true);
    adv->setName(_deviceName);
#else
    adv->setScanResponse(true);
    adv->setMinPreferred(0x06);
    adv->setMaxPreferred(0x12);
#endif
    _initialized = true;
  } else {
    NimBLEDevice::setDeviceName(_deviceName);
#if defined(BLESERIALUI_NIMBLE_V2)
    NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
    if (adv) adv->setName(_deviceName);
#endif
  }

  _connected = false;
  _subscribed = false;
  _active = true;
  NimBLEDevice::startAdvertising();
#else
  BLEDevice::init(_deviceName);
  BLEDevice::setMTU(185);

  _server = BLEDevice::createServer();
  _server->setCallbacks(_serverCb);

  _service = _server->createService(BLESERIALUI_NUS_SERVICE_UUID);

  _rxChar = _service->createCharacteristic(
    BLESERIALUI_NUS_RX_UUID,
    BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR
  );
  _rxChar->setCallbacks(_rxCb);

  _txChar = _service->createCharacteristic(
    BLESERIALUI_NUS_TX_UUID,
    BLECharacteristic::PROPERTY_NOTIFY
  );
  _txCccd = new BLE2902();
  _txChar->addDescriptor(_txCccd);

  _service->start();

  BLEAdvertising* adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(BLESERIALUI_NUS_SERVICE_UUID);
  adv->setScanResponse(true);
  adv->setMinPreferred(0x06);
  adv->setMinPreferred(0x12);
  _connected = false;
  _subscribed = false;
  _active = true;
  BLEDevice::startAdvertising();
#endif
}

void Esp32BleTransport::end() {
  if (!_active) return;
  _active = false;
#if defined(BLESERIALUI_USE_NIMBLE)
  // Disconnect any active peer and stop advertising without calling
  // NimBLEDevice::deinit(), avoiding the FreeRTOS timer-callout panic race
  // and keeping repeated wake/sleep cycles instant and fragmentation-free.
  if (_server && _connected) {
    _server->disconnect(_connId);
  }
  _connected = false;
  _subscribed = false;
  flushInput();
  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  if (adv && adv->isAdvertising()) {
    adv->stop();
  }
#else
  _connected = false;
  _subscribed = false;
  flushInput();
  if (_server) {
    BLEAdvertising* adv = _server->getAdvertising();
    if (adv) adv->stop();
  }
  BLEDevice::deinit(false);
  _txCccd = nullptr;
  _server = nullptr;
  _service = nullptr;
  _txChar = nullptr;
  _rxChar = nullptr;
#endif
}

bool Esp32BleTransport::isConnected() {
  return _active && _connected;
}

bool Esp32BleTransport::isSubscribed() const {
#if defined(BLESERIALUI_USE_NIMBLE)
  return _active && _connected && _subscribed;
#else
  return _active && _connected && _txCccd != nullptr && _txCccd->getNotifications();
#endif
}

size_t Esp32BleTransport::effectiveChunkSize() const {
  uint16_t mtu = 23;
  if (_server && _connected) {
    uint16_t peerMtu = _server->getPeerMTU(_connId);
    if (peerMtu > 23) mtu = peerMtu;
  }
  size_t payload = (mtu > 3) ? static_cast<size_t>(mtu - 3) : 20;
  if (payload > 180) payload = 180;
  if (payload < 20) payload = 20;
  return payload;
}

size_t Esp32BleTransport::writeBytes(const uint8_t* data, size_t len) {
  if (!isConnected() || !_txChar || !data || len == 0) return 0;

  size_t maxChunk = effectiveChunkSize();
  size_t offset = 0;
  while (offset < len && isConnected()) {
    size_t n = len - offset;
    if (n > maxChunk) n = maxChunk;
    _txChar->setValue(const_cast<uint8_t*>(data + offset), n);
    _txChar->notify();
    offset += n;
    if (_chunkDelayMs > 0) {
      delay(_chunkDelayMs);
    }
  }
  return offset;
}

void Esp32BleTransport::pushRxBytes(const uint8_t* data, size_t len) {
  portENTER_CRITICAL(&_rxMux);
  for (size_t i = 0; i < len; ++i) {
    uint16_t nextHead = static_cast<uint16_t>((_rxHead + 1) % BLESERIALUI_ESP32_RX_RING_SIZE);
    if (nextHead == _rxTail) {
      break; // Ring full; drop excess bytes safely
    }
    _rxRing[_rxHead] = data[i];
    _rxHead = nextHead;
  }
  portEXIT_CRITICAL(&_rxMux);
}

int Esp32BleTransport::available() {
  portENTER_CRITICAL(&_rxMux);
  int count = static_cast<int>((_rxHead + BLESERIALUI_ESP32_RX_RING_SIZE - _rxTail) % BLESERIALUI_ESP32_RX_RING_SIZE);
  portEXIT_CRITICAL(&_rxMux);
  return count;
}

int Esp32BleTransport::readByte() {
  int result = -1;
  portENTER_CRITICAL(&_rxMux);
  if (_rxTail != _rxHead) {
    result = _rxRing[_rxTail];
    _rxTail = static_cast<uint16_t>((_rxTail + 1) % BLESERIALUI_ESP32_RX_RING_SIZE);
  }
  portEXIT_CRITICAL(&_rxMux);
  return result;
}

void Esp32BleTransport::flushInput() {
  portENTER_CRITICAL(&_rxMux);
  _rxHead = 0;
  _rxTail = 0;
  portEXIT_CRITICAL(&_rxMux);
}

void Esp32BleTransport::poll() {
  esp_task_wdt_reset();
  yield();
}

void Esp32BleTransport::disconnect() {
  if (_server && _connected) {
    _server->disconnect(_connId);
  }
  _connected = false;
  _subscribed = false;
  flushInput();
  if (_active) {
#if defined(BLESERIALUI_USE_NIMBLE)
    NimBLEDevice::startAdvertising();
#else
    BLEDevice::startAdvertising();
#endif
  }
}

#endif // defined(ESP32)
