import { useEffect, useState } from 'react';
import { Check, Power, RotateCcw, Upload, Zap } from 'lucide-react';
import type { PidGains } from '../types/telemetry';

interface PidControlPanelProps {
  draftGains: PidGains;
  appliedGains: PidGains;
  robotEnabled: boolean;
  isUploading: boolean;
  uploadConfirmed: boolean;
  canSimulateDisturbance: boolean;
  onChangeGain: (key: keyof PidGains, value: number) => void;
  onUpload: () => void;
  onToggleEnable: () => void;
  onResetDefaults: () => void;
  onPulseDisturbance: () => void;
}

interface GainFieldConfig {
  key: keyof PidGains;
  label: string;
  description: string;
  min: number;
  max: number;
  step: number;
  decimals: number;
}

const PID_FIELDS: GainFieldConfig[] = [
  {
    key: 'kp',
    label: 'P — Proportional',
    description: 'Reacts to current error',
    min: 0,
    max: 15,
    step: 0.05,
    decimals: 2,
  },
  {
    key: 'ki',
    label: 'I — Integral',
    description: 'Clears steady-state offset',
    min: 0,
    max: 5,
    step: 0.01,
    decimals: 2,
  },
  {
    key: 'kd',
    label: 'D — Derivative',
    description: 'Damps overshoot',
    min: 0,
    max: 5,
    step: 0.01,
    decimals: 2,
  },
];

const TARGET_FIELDS: GainFieldConfig[] = [
  {
    key: 'setpoint',
    label: 'Setpoint',
    description: 'Target robot value',
    min: -100,
    max: 200,
    step: 1,
    decimals: 1,
  },
  {
    key: 'setspeed',
    label: 'Set Speed',
    description: 'Base motor speed (PWM)',
    min: 0,
    max: 255,
    step: 1,
    decimals: 0,
  },
];

interface GainInputProps {
  field: GainFieldConfig;
  value: number;
  onChange: (value: number) => void;
}

function GainNumberInput({ field, value, onChange }: GainInputProps) {
  const [text, setText] = useState(() => value.toFixed(field.decimals));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(value.toFixed(field.decimals));
    }
  }, [value, field.decimals, focused]);

  const commit = (raw: string) => {
    const parsed = parseFloat(raw);
    if (!Number.isFinite(parsed)) {
      setText(value.toFixed(field.decimals));
      return;
    }
    const clamped = Math.max(field.min, Math.min(field.max, parsed));
    onChange(clamped);
    setText(clamped.toFixed(field.decimals));
  };

  return (
    <input
      id={`input-${field.key}`}
      type="number"
      min={field.min}
      max={field.max}
      step={field.step}
      value={text}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        commit(text);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const parsed = parseFloat(raw);
        if (Number.isFinite(parsed)) {
          const clamped = Math.max(field.min, Math.min(field.max, parsed));
          onChange(clamped);
        }
      }}
      className="no-spinner font-mono-tabular w-24 h-10 px-3 text-right text-sm font-medium text-[#f5f5f7] bg-[#111111] border border-white/[0.12] rounded-lg focus:outline-none focus:border-[#4c54ff] focus:ring-1 focus:ring-[#4c54ff] transition-colors shrink-0"
    />
  );
}

export function PidControlPanel({
  draftGains,
  appliedGains,
  robotEnabled,
  isUploading,
  uploadConfirmed,
  canSimulateDisturbance,
  onChangeGain,
  onUpload,
  onToggleEnable,
  onResetDefaults,
  onPulseDisturbance,
}: PidControlPanelProps) {
  const hasUnsavedChanges =
    Math.abs(draftGains.kp - appliedGains.kp) > 0.0001 ||
    Math.abs(draftGains.ki - appliedGains.ki) > 0.0001 ||
    Math.abs(draftGains.kd - appliedGains.kd) > 0.0001 ||
    Math.abs(draftGains.setpoint - appliedGains.setpoint) > 0.0001 ||
    Math.abs(draftGains.setspeed - appliedGains.setspeed) > 0.0001;

  const renderField = (field: GainFieldConfig) => {
    const value = draftGains[field.key];
    const applied = appliedGains[field.key];
    const isDirty = Math.abs(value - applied) > 0.0001;
    const percent = Math.max(
      0,
      Math.min(100, ((value - field.min) / (field.max - field.min)) * 100)
    );

    return (
      <div key={field.key} className="space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <label
              htmlFor={`input-${field.key}`}
              className="block text-sm font-medium text-[#f5f5f7] leading-tight"
            >
              {field.label}
            </label>
            <p className="text-xs text-[#76767f] mt-0.5">
              {field.description}
              {isDirty ? (
                <span className="text-[#8e94ff]"> · Sent {applied.toFixed(field.decimals)}</span>
              ) : null}
            </p>
          </div>

          <GainNumberInput
            field={field}
            value={value}
            onChange={(next) => onChangeGain(field.key, next)}
          />
        </div>

        <div className="flex items-center gap-3">
          <input
            aria-label={`${field.label} slider`}
            type="range"
            min={field.min}
            max={field.max}
            step={field.step}
            value={value}
            onChange={(e) => onChangeGain(field.key, parseFloat(e.target.value))}
            className="pid-slider"
            style={{
              background: `linear-gradient(to right, #0003f0 0%, #0003f0 ${percent}%, #2e2e33 ${percent}%, #2e2e33 100%)`,
            }}
          />
        </div>
        <div className="flex justify-between font-mono-tabular text-[11px] text-[#76767f]">
          <span>{field.min}</span>
          <span>{field.max}</span>
        </div>
      </div>
    );
  };

  return (
    <aside
      aria-label="PID tuning controls"
      className="bg-[#1c1c1c] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between gap-6 h-full"
    >
      <div className="space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#f5f5f7]">PID Controls</h2>
            <p className="text-xs text-[#76767f] mt-0.5">
              Adjust sliders or type values, then upload to robot
            </p>
          </div>
          <button
            type="button"
            onClick={onResetDefaults}
            className="text-xs font-medium text-[#a1a1aa] hover:text-[#f5f5f7] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4c54ff] rounded-md px-1.5 py-1 cursor-pointer"
            title="Reset default PID values"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>

        <div className="space-y-5">{PID_FIELDS.map(renderField)}</div>

        <hr className="border-white/[0.1]" />

        <div className="space-y-5">{TARGET_FIELDS.map(renderField)}</div>
      </div>

      {/* Primary Action Footer */}
      <div className="space-y-3 pt-4 border-t border-white/[0.08]">
        <button
          type="button"
          onClick={onUpload}
          disabled={isUploading}
          className="w-full h-11 px-4 rounded-lg bg-[#0003f0] hover:bg-[#1417ff] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4c54ff] focus-visible:ring-offset-2 focus-visible:ring-offset-[#1c1c1c] cursor-pointer"
        >
          {uploadConfirmed ? (
            <>
              <Check className="w-4 h-4" />
              Uploaded to Robot
            </>
          ) : (
            <>
              <Upload className="w-4 h-4" />
              {isUploading
                ? 'Uploading...'
                : hasUnsavedChanges
                  ? 'Upload PID Values'
                  : 'Re-send PID Values'}
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onToggleEnable}
          className={`w-full h-11 px-4 rounded-lg border text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4c54ff] cursor-pointer ${
            robotEnabled
              ? 'bg-[#2a2a30] hover:bg-[#34343c] border-white/[0.16] text-[#f5f5f7]'
              : 'bg-[#111111] hover:bg-[#232328] border-white/[0.12] text-[#f5f5f7]'
          }`}
        >
          <Power className={`w-4 h-4 ${robotEnabled ? 'text-[#6c73ff]' : 'text-[#a1a1aa]'}`} />
          {robotEnabled ? 'Disable Robot (Stop)' : 'Enable Robot (Start)'}
        </button>

        {canSimulateDisturbance && (
          <button
            type="button"
            onClick={onPulseDisturbance}
            className="w-full h-9 px-3 rounded-lg border border-white/[0.08] hover:border-white/[0.18] text-xs font-medium text-[#a1a1aa] hover:text-[#f5f5f7] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            Test Load Disturbance
          </button>
        )}
      </div>
    </aside>
  );
}
