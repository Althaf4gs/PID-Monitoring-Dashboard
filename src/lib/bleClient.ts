import type { BleConfig, PidGains } from '../types/telemetry';

export interface ParsedTelemetry {
  setpoint?: number;
  measured?: number;
  error: number;
  output?: number;
}

// Minimal local Web Bluetooth type declarations so TypeScript compiles cleanly
interface WebBluetoothCharacteristic {
  value?: DataView;
  startNotifications(): Promise<WebBluetoothCharacteristic>;
  writeValueWithResponse?(value: BufferSource): Promise<void>;
  writeValueWithoutResponse?(value: BufferSource): Promise<void>;
  writeValue(value: BufferSource): Promise<void>;
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}

interface WebBluetoothService {
  getCharacteristic(uuid: string): Promise<WebBluetoothCharacteristic>;
}

interface WebBluetoothGattServer {
  connected: boolean;
  connect(): Promise<WebBluetoothGattServer>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<WebBluetoothService>;
}

interface WebBluetoothDevice {
  name?: string;
  id: string;
  gatt?: WebBluetoothGattServer;
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}

interface WebBluetoothNavigator {
  bluetooth?: {
    requestDevice(options: {
      filters?: Array<{ namePrefix?: string; services?: string[] }>;
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }): Promise<WebBluetoothDevice>;
  };
}

export function isWebBluetoothSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as unknown as WebBluetoothNavigator).bluetooth);
}

/**
 * Parses incoming BLE UTF-8 telemetry line from ESP32.
 * Supports:
 * 1. JSON: {"sp":100,"pv":98.5,"err":1.5,"out":42}
 * 2. Key-value: SP:100,PV:98.5,E:1.5,OUT:42
 * 3. CSV (4 values): setpoint,measured,error,output
 * 4. CSV (2 values): setpoint,measured
 * 5. Single number: error value
 */
export function parseTelemetryLine(raw: string): ParsedTelemetry | null {
  const line = raw.trim();
  if (!line) return null;

  if (line.startsWith('{') && line.endsWith('}')) {
    try {
      const obj = JSON.parse(line) as Record<string, unknown>;
      const sp = Number(obj.sp ?? obj.setpoint ?? obj.target);
      const pv = Number(obj.pv ?? obj.measured ?? obj.value ?? obj.actual);
      const err = Number(obj.err ?? obj.error ?? obj.e);
      const out = Number(obj.out ?? obj.output ?? obj.u ?? obj.pwm);

      const hasSp = Number.isFinite(sp);
      const hasPv = Number.isFinite(pv);
      const hasErr = Number.isFinite(err);
      const hasOut = Number.isFinite(out);

      if (!hasErr && !(hasSp && hasPv)) return null;

      return {
        setpoint: hasSp ? sp : undefined,
        measured: hasPv ? pv : undefined,
        error: hasErr ? err : sp - pv,
        output: hasOut ? out : undefined,
      };
    } catch {
      return null;
    }
  }

  // Key-value pairs like SP:100,PV:98.2,E:1.8,OUT:35
  if (line.includes(':')) {
    const map: Record<string, number> = {};
    const parts = line.split(/[,\s;]+/);
    for (const part of parts) {
      const [k, v] = part.split(':');
      if (k && v !== undefined) {
        const num = Number(v);
        if (Number.isFinite(num)) {
          map[k.trim().toLowerCase()] = num;
        }
      }
    }
    const sp = map.sp ?? map.setpoint ?? map.t ?? map.target;
    const pv = map.pv ?? map.measured ?? map.val ?? map.actual;
    const err = map.e ?? map.err ?? map.error;
    const out = map.out ?? map.u ?? map.pwm ?? map.output;
    if (err !== undefined || (sp !== undefined && pv !== undefined)) {
      return {
        setpoint: sp,
        measured: pv,
        error: err !== undefined ? err : (sp ?? 0) - (pv ?? 0),
        output: out,
      };
    }
    return null;
  }

  // CSV format
  const cols = line.split(/[,\t;\s]+/).map((c) => Number(c));
  if (cols.some((n) => !Number.isFinite(n))) return null;

  if (cols.length >= 4) {
    return {
      setpoint: cols[0],
      measured: cols[1],
      error: cols[2],
      output: cols[3],
    };
  }
  if (cols.length === 3) {
    return {
      setpoint: cols[0],
      measured: cols[1],
      error: cols[2],
    };
  }
  if (cols.length === 2) {
    return {
      setpoint: cols[0],
      measured: cols[1],
      error: cols[0] - cols[1],
    };
  }
  if (cols.length === 1) {
    return {
      error: cols[0],
    };
  }

  return null;
}

export class Esp32BleClient {
  private device: WebBluetoothDevice | null = null;
  private rxChar: WebBluetoothCharacteristic | null = null;
  private txChar: WebBluetoothCharacteristic | null = null;
  private decoder = new TextDecoder('utf-8');
  private encoder = new TextEncoder();
  private rxBuffer = '';
  private writeQueue: Promise<void> = Promise.resolve();
  private boundNotifyHandler: EventListener | null = null;
  private boundDisconnectHandler: EventListener | null = null;
  private config: BleConfig;

  public onTelemetry: ((data: ParsedTelemetry) => void) | null = null;
  public onDisconnect: (() => void) | null = null;

  constructor(config: BleConfig) {
    this.config = config;
  }

  public updateConfig(config: BleConfig): void {
    this.config = config;
  }

  public get deviceName(): string {
    return this.device?.name || 'ESP32 Robot';
  }

  public get isConnected(): boolean {
    return Boolean(this.device?.gatt?.connected && this.rxChar);
  }

  public async connect(): Promise<string> {
    const bt = (navigator as unknown as WebBluetoothNavigator).bluetooth;
    if (!bt) {
      throw new Error(
        'Web Bluetooth is not supported in this browser. Use Chrome or Edge on desktop or Android.'
      );
    }

    const serviceUuid = this.config.serviceUuid.trim().toLowerCase();
    const rxUuid = this.config.rxCharacteristicUuid.trim().toLowerCase();
    const txUuid = this.config.txCharacteristicUuid.trim().toLowerCase();
    const prefix = this.config.namePrefix.trim();

    const options = prefix
      ? {
          filters: [{ namePrefix: prefix }],
          optionalServices: [serviceUuid],
        }
      : {
          filters: [{ services: [serviceUuid] }],
          optionalServices: [serviceUuid],
        };

    let device: WebBluetoothDevice;
    try {
      device = await bt.requestDevice(options);
    } catch (err) {
      // If filtering by service UUID finds no match and user didn't cancel, give clear error
      if (err instanceof Error) {
        if (err.name === 'NotFoundError') {
          throw new Error('Device selection cancelled or no matching ESP32 BLE device found.');
        }
        throw err;
      }
      throw new Error('Failed to open Bluetooth device picker.');
    }

    if (!device.gatt) {
      throw new Error('Selected device does not expose a GATT server.');
    }

    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(serviceUuid);

    const rxChar = await service.getCharacteristic(rxUuid);
    const txChar = await service.getCharacteristic(txUuid);

    this.device = device;
    this.rxChar = rxChar;
    this.txChar = txChar;
    this.rxBuffer = '';

    this.boundDisconnectHandler = () => {
      this.cleanup();
      this.onDisconnect?.();
    };
    device.addEventListener('gattserverdisconnected', this.boundDisconnectHandler);

    this.boundNotifyHandler = (event: Event) => {
      const target = event.target as unknown as WebBluetoothCharacteristic;
      const value = target?.value;
      if (!value) return;

      const chunk = this.decoder.decode(value, { stream: true });
      this.rxBuffer += chunk;

      const lines = this.rxBuffer.split(/\r?\n/);
      this.rxBuffer = lines.pop() ?? '';

      for (const line of lines) {
        const parsed = parseTelemetryLine(line);
        if (parsed) {
          this.onTelemetry?.(parsed);
        }
      }
    };

    await txChar.startNotifications();
    txChar.addEventListener('characteristicvaluechanged', this.boundNotifyHandler);

    return this.deviceName;
  }

  public disconnect(): void {
    try {
      if (this.device?.gatt?.connected) {
        this.device.gatt.disconnect();
      }
    } finally {
      this.cleanup();
    }
  }

  private cleanup(): void {
    if (this.txChar && this.boundNotifyHandler) {
      try {
        this.txChar.removeEventListener('characteristicvaluechanged', this.boundNotifyHandler);
      } catch {
        // Ignore teardown errors
      }
    }
    if (this.device && this.boundDisconnectHandler) {
      try {
        this.device.removeEventListener('gattserverdisconnected', this.boundDisconnectHandler);
      } catch {
        // Ignore teardown errors
      }
    }
    this.device = null;
    this.rxChar = null;
    this.txChar = null;
    this.boundNotifyHandler = null;
    this.boundDisconnectHandler = null;
    this.rxBuffer = '';
  }

  private sendRaw(text: string): Promise<void> {
    if (!this.rxChar || !this.device?.gatt?.connected) {
      return Promise.reject(new Error('ESP32 is not connected via BLE.'));
    }

    const payload = this.encoder.encode(text);
    const char = this.rxChar;

    this.writeQueue = this.writeQueue.then(async () => {
      if (char.writeValueWithResponse) {
        await char.writeValueWithResponse(payload);
      } else if (char.writeValueWithoutResponse) {
        await char.writeValueWithoutResponse(payload);
      } else {
        await char.writeValue(payload);
      }
    });

    return this.writeQueue;
  }

  public async sendPid(gains: PidGains): Promise<void> {
    const cmd =
      this.config.payloadFormat === 'json'
        ? JSON.stringify({
            kp: Number(gains.kp.toFixed(4)),
            ki: Number(gains.ki.toFixed(4)),
            kd: Number(gains.kd.toFixed(4)),
            sp: Number(gains.setpoint.toFixed(2)),
            spd: Math.round(gains.setspeed),
          }) + '\n'
        : `PID:${gains.kp.toFixed(4)},${gains.ki.toFixed(4)},${gains.kd.toFixed(4)},${gains.setpoint.toFixed(2)},${Math.round(gains.setspeed)}\n`;

    await this.sendRaw(cmd);
  }

  public async sendSetpoint(setpoint: number): Promise<void> {
    const cmd =
      this.config.payloadFormat === 'json'
        ? JSON.stringify({ sp: Number(setpoint.toFixed(2)) }) + '\n'
        : `SP:${setpoint.toFixed(2)}\n`;

    await this.sendRaw(cmd);
  }

  public async sendEnable(enabled: boolean): Promise<void> {
    const cmd =
      this.config.payloadFormat === 'json'
        ? JSON.stringify({ en: enabled ? 1 : 0 }) + '\n'
        : `EN:${enabled ? 1 : 0}\n`;

    await this.sendRaw(cmd);
  }
}

export function getEsp32ArduinoSnippet(config: BleConfig): string {
  const isJson = config.payloadFormat === 'json';
  const parseLine = isJson
    ? `    if (cmd.indexOf("kp") >= 0) {
      Kp = cmd.substring(cmd.indexOf("kp") + 4).toFloat();
      Ki = cmd.substring(cmd.indexOf("ki") + 4).toFloat();
      Kd = cmd.substring(cmd.indexOf("kd") + 4).toFloat();
      setpoint = cmd.substring(cmd.indexOf("sp") + 4).toFloat();
      setSpeed = cmd.substring(cmd.indexOf("spd") + 5).toInt();
    } else if (cmd.indexOf("en") >= 0) {
      enabled = cmd.substring(cmd.indexOf("en") + 4).toInt() == 1;
    }`
    : `    if (cmd.startsWith("PID:")) {
      sscanf(cmd.c_str() + 4, "%f,%f,%f,%f,%d", &Kp, &Ki, &Kd, &setpoint, &setSpeed);
    } else if (cmd.startsWith("EN:")) {
      enabled = (cmd.substring(3).toInt() == 1);
    }`;

  return `#include <BLEDevice.h>
#include <BLE2902.h>

#define SERVICE_UUID "${config.serviceUuid}"
#define RX_UUID      "${config.rxCharacteristicUuid}"
#define TX_UUID      "${config.txCharacteristicUuid}"

float Kp = 2.8, Ki = 0.45, Kd = 0.35;
float setpoint = 100, measured = 0, error = 0, output = 0;
float lastError = 0, integral = 0;
int   setSpeed = 150;
bool  enabled = false;

BLECharacteristic* txChar;

// Runs when the website sends PID or Enable/Disable
class RxCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* p) override {
    String cmd = p->getValue().c_str();
    cmd.trim();
${parseLine}
  }
};

// Arduino automatically has main(), which runs setup() then loop()
void setup() {
  Serial.begin(115200);
  BLEDevice::init("${config.namePrefix.trim() || 'ESP32_PID'}");
  BLEServer* server = BLEDevice::createServer();
  BLEService* service = server->createService(SERVICE_UUID);

  txChar = service->createCharacteristic(TX_UUID, BLECharacteristic::PROPERTY_NOTIFY);
  txChar->addDescriptor(new BLE2902());

  BLECharacteristic* rxChar = service->createCharacteristic(
    RX_UUID, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR
  );
  rxChar->setCallbacks(new RxCallbacks());

  service->start();
  BLEDevice::getAdvertising()->addServiceUUID(SERVICE_UUID);
  BLEDevice::startAdvertising();
}

void loop() {
  // >>> WRITE YOUR SENSOR & ERROR VARIABLE HERE <<<
  measured = 0;                   // Replace with your sensor reading
  error = setpoint - measured;    // Your PID error value

  if (enabled) {
    integral += error * 0.05;
    float derivative = (error - lastError) / 0.05;
    output = (Kp * error) + (Ki * integral) + (Kd * derivative);
    lastError = error;

    // Example motor control using setSpeed + output:
    // int left  = constrain(setSpeed + output, 0, 255);
    // int right = constrain(setSpeed - output, 0, 255);
  } else {
    output = 0;
    integral = 0;
  }

  // Send data to dashboard: setpoint,measured,error,output
  String data = String(setpoint) + "," + String(measured) + ","
              + String(error) + "," + String(output) + "\\n";
  txChar->setValue(data.c_str());
  txChar->notify();
  delay(50);
}`;
}
