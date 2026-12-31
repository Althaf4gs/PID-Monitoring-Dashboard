export interface PidGains {
  kp: number;
  ki: number;
  kd: number;
  setpoint: number;
  setspeed: number;
}

export interface TelemetrySample {
  id: number;
  timestamp: number;
  setpoint: number;
  measured: number;
  error: number;
  output: number;
}

export type BleConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error';

export type PayloadFormat = 'csv' | 'json';

export interface BleConfig {
  serviceUuid: string;
  rxCharacteristicUuid: string; // Write to ESP32
  txCharacteristicUuid: string; // Notify from ESP32
  payloadFormat: PayloadFormat;
  namePrefix: string;
}

export type DataSource = 'ble' | 'simulated';

export const DEFAULT_BLE_CONFIG: BleConfig = {
  serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  rxCharacteristicUuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
  txCharacteristicUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
  payloadFormat: 'csv',
  namePrefix: '',
};

export const DEFAULT_PID_GAINS: PidGains = {
  kp: 2.8,
  ki: 0.45,
  kd: 0.35,
  setpoint: 100,
  setspeed: 150,
};
