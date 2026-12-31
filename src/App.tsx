import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bluetooth, BluetoothConnected, Settings2, X } from 'lucide-react';
import { BleSettingsModal } from './components/BleSettingsModal';
import { ErrorMonitor } from './components/ErrorMonitor';
import { KpiStrip } from './components/KpiStrip';
import { PidControlPanel } from './components/PidControlPanel';
import { ResponseChart } from './components/ResponseChart';
import { Esp32BleClient, isWebBluetoothSupported } from './lib/bleClient';
import { PidPlantSimulator } from './lib/pidSimulator';
import {
  DEFAULT_BLE_CONFIG,
  DEFAULT_PID_GAINS,
  type BleConfig,
  type BleConnectionStatus,
  type DataSource,
  type PidGains,
  type TelemetrySample,
} from './types/telemetry';

const STORAGE_KEYS = {
  gains: 'pid-monitor-gains-v1',
  bleConfig: 'pid-monitor-ble-config-v1',
};

const MAX_RECORD_SAMPLES = 3600; // Full scrubbable buffer (~3.5+ min at ~16.7 Hz)
const MAX_HISTORY_ROWS = 200;
const SIM_INTERVAL_MS = 60; // ~16.7 Hz smooth real-time stream
const HISTORY_LOG_EVERY = 6; // Log a history row roughly every ~360ms

function loadStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    return fallback;
  }
}

export default function App() {
  const [bleConfig, setBleConfig] = useState<BleConfig>(() =>
    loadStoredJson<BleConfig>(STORAGE_KEYS.bleConfig, DEFAULT_BLE_CONFIG)
  );
  const [appliedGains, setAppliedGains] = useState<PidGains>(() =>
    loadStoredJson<PidGains>(STORAGE_KEYS.gains, DEFAULT_PID_GAINS)
  );
  const [draftGains, setDraftGains] = useState<PidGains>(() =>
    loadStoredJson<PidGains>(STORAGE_KEYS.gains, DEFAULT_PID_GAINS)
  );

  const [robotEnabled, setRobotEnabled] = useState(true);
  const [bleStatus, setBleStatus] = useState<BleConnectionStatus>('disconnected');
  const [deviceName, setDeviceName] = useState('ESP32 Robot');
  const [dataSource, setDataSource] = useState<DataSource>('simulated');
  const [bleError, setBleError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [isPaused, setIsPaused] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadConfirmed, setUploadConfirmed] = useState(false);

  const [samples, setSamples] = useState<TelemetrySample[]>([]);
  const [errorHistory, setErrorHistory] = useState<TelemetrySample[]>([]);
  const [sessionStartTime, setSessionStartTime] = useState<number>(() => Date.now());

  const sampleIdRef = useRef(1);
  const tickCountRef = useRef(0);
  const simRef = useRef<PidPlantSimulator | null>(null);
  if (!simRef.current) {
    simRef.current = new PidPlantSimulator();
  }

  const bleClientRef = useRef<Esp32BleClient | null>(null);
  if (!bleClientRef.current) {
    bleClientRef.current = new Esp32BleClient(bleConfig);
  }

  const appliedGainsRef = useRef(appliedGains);
  appliedGainsRef.current = appliedGains;

  const robotEnabledRef = useRef(robotEnabled);
  robotEnabledRef.current = robotEnabled;

  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;

  const bleSupported = useMemo(() => isWebBluetoothSupported(), []);

  const pushSample = useCallback(
    (incoming: { setpoint: number; measured: number; error: number; output: number }) => {
      if (isPausedRef.current) return;

      const sample: TelemetrySample = {
        id: sampleIdRef.current++,
        timestamp: Date.now(),
        setpoint: incoming.setpoint,
        measured: incoming.measured,
        error: incoming.error,
        output: incoming.output,
      };

      setSamples((prev) => {
        const next =
          prev.length >= MAX_RECORD_SAMPLES
            ? prev.slice(prev.length - MAX_RECORD_SAMPLES + 1)
            : prev;
        return [...next, sample];
      });

      tickCountRef.current += 1;
      if (tickCountRef.current % HISTORY_LOG_EVERY === 0) {
        setErrorHistory((prev) => {
          const next = [sample, ...prev];
          return next.length > MAX_HISTORY_ROWS ? next.slice(0, MAX_HISTORY_ROWS) : next;
        });
      }
    },
    []
  );

  // Sync BLE config & callbacks
  useEffect(() => {
    const client = bleClientRef.current;
    if (!client) return;
    client.updateConfig(bleConfig);

    client.onTelemetry = (parsed) => {
      const sp = parsed.setpoint ?? appliedGainsRef.current.setpoint;
      const pv = parsed.measured ?? sp - parsed.error;
      const err = parsed.error;
      const out = parsed.output ?? 0;
      pushSample({ setpoint: sp, measured: pv, error: err, output: out });
    };

    client.onDisconnect = () => {
      setBleStatus('disconnected');
      setDataSource('simulated');
      setBleError('BLE device disconnected. Returned to local simulation.');
    };
  }, [bleConfig, pushSample]);

  // Pre-seed a short curve starting cleanly at 0.0s so the dashboard renders alive immediately
  useEffect(() => {
    const sim = simRef.current;
    if (!sim) return;
    const initial: TelemetrySample[] = [];
    const now = Date.now();
    const count = 48;
    const start = now - (count - 1) * SIM_INTERVAL_MS;
    for (let i = 0; i < count; i++) {
      const step = sim.step(appliedGainsRef.current, true, SIM_INTERVAL_MS / 1000);
      initial.push({
        id: sampleIdRef.current++,
        timestamp: start + i * SIM_INTERVAL_MS,
        ...step,
      });
    }
    setSessionStartTime(start);
    setSamples(initial);
    setErrorHistory(
      initial
        .filter((_, idx) => idx % 5 === 0)
        .reverse()
        .slice(0, 12)
    );
  }, []);

  // Run real-time physics simulator when not receiving live BLE telemetry
  useEffect(() => {
    if (dataSource !== 'simulated') return;

    const timer = window.setInterval(() => {
      if (isPausedRef.current || !simRef.current) return;
      const step = simRef.current.step(
        appliedGainsRef.current,
        robotEnabledRef.current,
        SIM_INTERVAL_MS / 1000
      );
      pushSample(step);
    }, SIM_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [dataSource, pushSample]);

  // Cleanup BLE connection on unmount
  useEffect(() => {
    return () => {
      bleClientRef.current?.disconnect();
    };
  }, []);

  const handleSaveBleConfig = (next: BleConfig) => {
    setBleConfig(next);
    try {
      localStorage.setItem(STORAGE_KEYS.bleConfig, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleConnectBle = async () => {
    const client = bleClientRef.current;
    if (!client) return;

    if (bleStatus === 'connected') {
      client.disconnect();
      setBleStatus('disconnected');
      setDataSource('simulated');
      setBleError(null);
      return;
    }

    setBleError(null);
    setBleStatus('connecting');
    try {
      const name = await client.connect();
      setDeviceName(name);
      setBleStatus('connected');
      setDataSource('ble');
      setSessionStartTime(Date.now());
      setSamples([]);
      setErrorHistory([]);
      tickCountRef.current = 0;
    } catch (err) {
      setBleStatus('disconnected');
      setBleError(err instanceof Error ? err.message : 'Unable to connect to ESP32 via BLE.');
    }
  };

  const handleChangeGain = (key: keyof PidGains, value: number) => {
    setUploadConfirmed(false);
    setDraftGains((prev) => ({ ...prev, [key]: value }));
  };

  const handleUploadPid = async () => {
    setIsUploading(true);
    setBleError(null);

    const nextGains = { ...draftGains };
    try {
      if (dataSource === 'ble' && bleClientRef.current?.isConnected) {
        await bleClientRef.current.sendPid(nextGains);
      }

      setAppliedGains(nextGains);
      try {
        localStorage.setItem(STORAGE_KEYS.gains, JSON.stringify(nextGains));
      } catch {
        // Ignore storage errors
      }
      setUploadConfirmed(true);
      window.setTimeout(() => setUploadConfirmed(false), 1600);
    } catch (err) {
      setBleError(err instanceof Error ? err.message : 'Failed to send PID values over BLE.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleToggleEnable = async () => {
    const nextEnabled = !robotEnabled;
    setBleError(null);

    try {
      if (dataSource === 'ble' && bleClientRef.current?.isConnected) {
        await bleClientRef.current.sendEnable(nextEnabled);
      }
      setRobotEnabled(nextEnabled);
    } catch (err) {
      setBleError(err instanceof Error ? err.message : 'Failed to toggle robot state over BLE.');
    }
  };

  const handleResetDefaults = () => {
    setDraftGains(DEFAULT_PID_GAINS);
    setUploadConfirmed(false);
  };

  const handlePulseDisturbance = () => {
    simRef.current?.applyDisturbance(-48);
  };

  const handleClearChart = () => {
    setSessionStartTime(Date.now());
    setSamples([]);
  };

  const handleClearHistory = () => {
    setErrorHistory([]);
  };

  const latest = samples.length > 0 ? samples[samples.length - 1] : null;

  // Calculate recent tracking stability percentage (0-100%)
  const accuracyPercent = useMemo(() => {
    if (samples.length === 0) return 0;
    const windowSlice = samples.slice(-24);
    const meanAbsErr =
      windowSlice.reduce((sum, s) => sum + Math.abs(s.error), 0) / windowSlice.length;
    const scale = Math.max(20, Math.abs(appliedGains.setpoint));
    const score = Math.max(0, 100 - (meanAbsErr / scale) * 100);
    return score;
  }, [samples, appliedGains.setpoint]);

  return (
    <div className="min-h-screen bg-[#111111] text-[#f5f5f7]">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col gap-5">
        {/* Clean Top Header */}
        <header className="flex items-center justify-between gap-4 pb-1 bg-[#111111]">
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src="/assets/aistudio/Maswa_Logo1_d5f6860a.png"
              alt="Maswa Logo"
              className="w-7 h-7 sm:w-8 sm:h-8 object-contain select-none shrink-0 pointer-events-none"
              style={{
                filter: 'grayscale(1) invert(1) contrast(1.2) brightness(0.96)',
                mixBlendMode: 'lighten',
              }}
            />
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#f5f5f7] whitespace-nowrap shrink-0">
              PID Monitor
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="h-9 px-3 rounded-lg bg-[#1c1c1c] hover:bg-[#26262b] border border-white/[0.08] text-xs font-medium text-[#a1a1aa] hover:text-[#f5f5f7] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-label="BLE UUID settings"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">BLE Config</span>
            </button>

            <button
              type="button"
              onClick={handleConnectBle}
              disabled={bleStatus === 'connecting'}
              className={`h-9 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                bleStatus === 'connected'
                  ? 'bg-[#1c1c1c] hover:bg-[#26262b] border border-white/[0.16] text-[#f5f5f7]'
                  : 'bg-[#0003f0] hover:bg-[#1417ff] text-white'
              }`}
            >
              {bleStatus === 'connected' ? (
                <>
                  <BluetoothConnected className="w-3.5 h-3.5 text-[#6c73ff]" />
                  {deviceName}
                </>
              ) : (
                <>
                  <Bluetooth className="w-3.5 h-3.5" />
                  {bleStatus === 'connecting' ? 'Pairing...' : 'Connect ESP32'}
                </>
              )}
            </button>
          </div>
        </header>

        {/* Inline BLE Notice Banner (shown only on error/notice) */}
        {bleError && (
          <div
            role="alert"
            className="bg-[#1c1c1c] border border-white/[0.14] rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-[#f5f5f7]"
          >
            <span>{bleError}</span>
            <button
              type="button"
              onClick={() => setBleError(null)}
              className="text-[#a1a1aa] hover:text-[#f5f5f7] p-1 cursor-pointer"
              aria-label="Dismiss message"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Top 4 KPI Summary Strip */}
        <KpiStrip
          latest={latest}
          setpoint={appliedGains.setpoint}
          accuracyPercent={accuracyPercent}
          robotEnabled={robotEnabled}
          dataSource={dataSource}
          deviceName={deviceName}
        />

        {/* Main Split Workspace: PID Controls Left, Real-Time Chart + Error Monitor Right */}
        <main className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <div className="lg:col-span-4">
            <PidControlPanel
              draftGains={draftGains}
              appliedGains={appliedGains}
              robotEnabled={robotEnabled}
              isUploading={isUploading}
              uploadConfirmed={uploadConfirmed}
              canSimulateDisturbance={dataSource === 'simulated'}
              onChangeGain={handleChangeGain}
              onUpload={handleUploadPid}
              onToggleEnable={handleToggleEnable}
              onResetDefaults={handleResetDefaults}
              onPulseDisturbance={handlePulseDisturbance}
            />
          </div>

          <div className="lg:col-span-8 flex flex-col gap-4">
            <ResponseChart
              samples={samples}
              sessionStartTime={sessionStartTime}
              isPaused={isPaused}
              onTogglePause={() => setIsPaused((p) => !p)}
              onClear={handleClearChart}
            />

            <ErrorMonitor
              history={errorHistory}
              samples={samples}
              onClearHistory={handleClearHistory}
            />
          </div>
        </main>
      </div>

      <BleSettingsModal
        isOpen={settingsOpen}
        config={bleConfig}
        bleSupported={bleSupported}
        onSave={handleSaveBleConfig}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
