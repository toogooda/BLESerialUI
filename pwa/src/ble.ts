export const NUS_SERVICE_UUID = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const NUS_RX_CHAR_UUID = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
export const NUS_TX_CHAR_UUID = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';

export const JDY_SERVICE_UUID = 0xffe0;
export const JDY_CHAR_UUID = 0xffe1;

export type BleProfileName = 'NUS' | 'JDY-23' | 'DEMO';

export interface TransportCallbacks {
  onData: (text: string) => void;
  onDisconnect: () => void;
  onTxLog?: (text: string) => void;
}

export interface SerialTransport {
  readonly deviceName: string;
  readonly profile: BleProfileName;
  readonly isConnected: boolean;
  sendLine(line: string): Promise<void>;
  disconnect(): Promise<void>;
}

export interface ConnectOptions {
  namePrefix?: string;
  showAllDevices?: boolean;
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

export function chunkBytes(bytes: Uint8Array, maxChunkSize: number): Uint8Array[] {
  const size = Math.max(1, maxChunkSize);
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.length; offset += size) {
    chunks.push(bytes.slice(offset, offset + size));
  }
  return chunks;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class WebBluetoothTransport implements SerialTransport {
  private device: BluetoothDevice;
  private rxChar: BluetoothRemoteGATTCharacteristic;
  private txChar: BluetoothRemoteGATTCharacteristic;
  private readonly callbacks: TransportCallbacks;
  private readonly decoder = new TextDecoder('utf-8');
  private readonly encoder = new TextEncoder();
  private readonly chunkSize: number;
  private readonly chunkDelayMs: number;
  private writeQueue: Promise<void> = Promise.resolve();
  private connected = true;

  readonly deviceName: string;
  readonly profile: BleProfileName;

  private constructor(
    device: BluetoothDevice,
    rxChar: BluetoothRemoteGATTCharacteristic,
    txChar: BluetoothRemoteGATTCharacteristic,
    profile: BleProfileName,
    callbacks: TransportCallbacks
  ) {
    this.device = device;
    this.rxChar = rxChar;
    this.txChar = txChar;
    this.profile = profile;
    this.deviceName = device.name || 'BLE Device';
    this.callbacks = callbacks;
    this.chunkSize = profile === 'JDY-23' ? 20 : 120;
    this.chunkDelayMs = profile === 'JDY-23' ? 18 : 8;

    this.device.addEventListener('gattserverdisconnected', this.handleDisconnect);
    this.txChar.addEventListener('characteristicvaluechanged', this.handleNotification);
  }

  get isConnected(): boolean {
    return this.connected && Boolean(this.device.gatt?.connected);
  }

  static async connect(options: ConnectOptions, callbacks: TransportCallbacks): Promise<WebBluetoothTransport> {
    const bt = typeof navigator !== 'undefined' ? navigator.bluetooth : undefined;
    if (!bt) {
      throw new Error('Web Bluetooth is not supported in this browser. Please use Chrome (Android) or Edge/Chrome (Windows).');
    }

    const requestOptions: RequestDeviceOptions = options.showAllDevices
      ? {
          acceptAllDevices: true,
          optionalServices: [NUS_SERVICE_UUID, JDY_SERVICE_UUID],
        }
      : options.namePrefix
      ? {
          filters: [{ namePrefix: options.namePrefix }],
          optionalServices: [NUS_SERVICE_UUID, JDY_SERVICE_UUID],
        }
      : {
          filters: [
            { services: [NUS_SERVICE_UUID] },
            { services: [JDY_SERVICE_UUID] },
          ],
          optionalServices: [NUS_SERVICE_UUID, JDY_SERVICE_UUID],
        };

    const device = await bt.requestDevice(requestOptions);
    if (!device.gatt) {
      throw new Error('Selected device does not expose a GATT server.');
    }

    const server = await device.gatt.connect();

    // Auto-detect ESP32 NUS or JDY-23 (0xFFE0)
    let rxChar: BluetoothRemoteGATTCharacteristic | null = null;
    let txChar: BluetoothRemoteGATTCharacteristic | null = null;
    let profile: BleProfileName = 'NUS';

    try {
      const nusService = await server.getPrimaryService(NUS_SERVICE_UUID);
      rxChar = await nusService.getCharacteristic(NUS_RX_CHAR_UUID);
      txChar = await nusService.getCharacteristic(NUS_TX_CHAR_UUID);
      profile = 'NUS';
    } catch {
      try {
        const jdyService = await server.getPrimaryService(JDY_SERVICE_UUID);
        const sharedChar = await jdyService.getCharacteristic(JDY_CHAR_UUID);
        rxChar = sharedChar;
        txChar = sharedChar;
        profile = 'JDY-23';
      } catch {
        server.disconnect();
        throw new Error('Unsupported BLE device: neither Nordic UART (ESP32) nor 0xFFE0 (JDY-23) service was found.');
      }
    }

    const transport = new WebBluetoothTransport(device, rxChar, txChar, profile, callbacks);
    await txChar.startNotifications();

    // Immediately announce Rich UI v1 capability so the MCU skips the 1000ms fallback timeout
    await transport.sendLine('@UI 1');
    return transport;
  }

  private handleNotification = (event: Event): void => {
    const target = event.target as BluetoothRemoteGATTCharacteristic | null;
    const value = target?.value;
    if (!value) return;
    const text = this.decoder.decode(value, { stream: true });
    if (text) {
      this.callbacks.onData(text);
    }
  };

  private handleDisconnect = (): void => {
    if (!this.connected) return;
    this.connected = false;
    this.txChar.removeEventListener('characteristicvaluechanged', this.handleNotification);
    this.device.removeEventListener('gattserverdisconnected', this.handleDisconnect);
    this.callbacks.onDisconnect();
  };

  sendLine(line: string): Promise<void> {
    const payload = line.endsWith('\n') ? line : `${line}\n`;
    this.callbacks.onTxLog?.(payload.replace(/\n$/, ''));

    const bytes = this.encoder.encode(payload);
    const chunks = chunkBytes(bytes, this.chunkSize);

    const op = this.writeQueue.then(async () => {
      if (!this.isConnected) return;
      for (let i = 0; i < chunks.length; i++) {
        await this.writeChunk(chunks[i]);
        if (i + 1 < chunks.length && this.chunkDelayMs > 0) {
          await sleep(this.chunkDelayMs);
        }
      }
    });

    this.writeQueue = op.catch(() => {});
    return op;
  }

  private async writeChunk(chunk: Uint8Array): Promise<void> {
    const props = this.rxChar.properties;
    const buf = new Uint8Array(chunk);
    if (props.writeWithoutResponse && typeof this.rxChar.writeValueWithoutResponse === 'function') {
      await this.rxChar.writeValueWithoutResponse(buf);
    } else if (typeof this.rxChar.writeValueWithResponse === 'function') {
      await this.rxChar.writeValueWithResponse(buf);
    } else {
      await this.rxChar.writeValue(buf);
    }
  }

  async disconnect(): Promise<void> {
    if (this.device.gatt?.connected) {
      this.device.gatt.disconnect();
    } else {
      this.handleDisconnect();
    }
  }
}
