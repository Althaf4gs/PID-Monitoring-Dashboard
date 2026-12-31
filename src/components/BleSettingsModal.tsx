import { useEffect, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { getEsp32ArduinoSnippet } from '../lib/bleClient';
import type { BleConfig } from '../types/telemetry';

interface BleSettingsModalProps {
  isOpen: boolean;
  config: BleConfig;
  bleSupported: boolean;
  onSave: (config: BleConfig) => void;
  onClose: () => void;
}

export function BleSettingsModal({
  isOpen,
  config,
  bleSupported,
  onSave,
  onClose,
}: BleSettingsModalProps) {
  const [draft, setDraft] = useState<BleConfig>(config);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraft(config);
      setCopied(false);
    }
  }, [isOpen, config]);

  if (!isOpen) return null;

  const snippet = getEsp32ArduinoSnippet(draft);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ble-settings-title"
    >
      <div className="bg-[#1c1c1c] border border-white/[0.12] rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto dark-scroll">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
          <div>
            <h2 id="ble-settings-title" className="text-base font-semibold text-[#f5f5f7]">
              ESP32 BLE Configuration
            </h2>
            <p className="text-xs text-[#76767f] mt-0.5">
              Defaults use Nordic UART Service (NUS) UUIDs
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-lg hover:bg-white/[0.06] text-[#a1a1aa] hover:text-[#f5f5f7] inline-flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Close BLE settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {!bleSupported && (
            <div className="bg-[#111111] border border-white/[0.12] rounded-lg p-3 text-xs text-[#a1a1aa]">
              Web Bluetooth is unavailable in this browser. Open this page in Chrome or Edge on
              desktop or Android to pair directly with your ESP32.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="ble-prefix" className="block text-xs font-medium text-[#a1a1aa]">
                Device Name Prefix (optional)
              </label>
              <input
                id="ble-prefix"
                type="text"
                placeholder="e.g. ESP32"
                value={draft.namePrefix}
                onChange={(e) => setDraft({ ...draft, namePrefix: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-[#111111] border border-white/[0.12] text-xs font-mono-tabular text-[#f5f5f7] focus:outline-none focus:border-[#4c54ff]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ble-format" className="block text-xs font-medium text-[#a1a1aa]">
                Outgoing Command Format
              </label>
              <select
                id="ble-format"
                value={draft.payloadFormat}
                onChange={(e) =>
                  setDraft({ ...draft, payloadFormat: e.target.value as 'csv' | 'json' })
                }
                className="w-full h-9 px-3 rounded-lg bg-[#111111] border border-white/[0.12] text-xs text-[#f5f5f7] focus:outline-none focus:border-[#4c54ff]"
              >
                <option value="csv">CSV (PID:kp,ki,kd,sp,spd)</option>
                <option value="json">JSON ({'{"kp":...,"spd":...}'})</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ble-service" className="block text-xs font-medium text-[#a1a1aa]">
              Service UUID
            </label>
            <input
              id="ble-service"
              type="text"
              value={draft.serviceUuid}
              onChange={(e) => setDraft({ ...draft, serviceUuid: e.target.value })}
              className="w-full h-9 px-3 rounded-lg bg-[#111111] border border-white/[0.12] text-xs font-mono-tabular text-[#f5f5f7] focus:outline-none focus:border-[#4c54ff]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ble-rx" className="block text-xs font-medium text-[#a1a1aa]">
              RX Characteristic UUID (Write to ESP32)
            </label>
            <input
              id="ble-rx"
              type="text"
              value={draft.rxCharacteristicUuid}
              onChange={(e) => setDraft({ ...draft, rxCharacteristicUuid: e.target.value })}
              className="w-full h-9 px-3 rounded-lg bg-[#111111] border border-white/[0.12] text-xs font-mono-tabular text-[#f5f5f7] focus:outline-none focus:border-[#4c54ff]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ble-tx" className="block text-xs font-medium text-[#a1a1aa]">
              TX Characteristic UUID (Notify from ESP32)
            </label>
            <input
              id="ble-tx"
              type="text"
              value={draft.txCharacteristicUuid}
              onChange={(e) => setDraft({ ...draft, txCharacteristicUuid: e.target.value })}
              className="w-full h-9 px-3 rounded-lg bg-[#111111] border border-white/[0.12] text-xs font-mono-tabular text-[#f5f5f7] focus:outline-none focus:border-[#4c54ff]"
            />
          </div>

          <div className="pt-2 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-xs font-medium text-[#f5f5f7] block">
                  ESP32 Arduino Example
                </span>
                <span className="text-[11px] text-[#76767f]">
                  Includes setup(), loop(), and where to put your error variable
                </span>
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="text-xs font-medium text-[#a1a1aa] hover:text-[#f5f5f7] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy sketch'}
              </button>
            </div>
            <pre className="bg-[#111111] border border-white/[0.08] rounded-lg p-3.5 text-[11px] font-mono-tabular text-[#c4c4cc] overflow-x-auto max-h-72 dark-scroll leading-relaxed">
              {snippet}
            </pre>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg border border-white/[0.12] text-xs font-medium text-[#a1a1aa] hover:text-[#f5f5f7] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-9 px-4 rounded-lg bg-[#0003f0] hover:bg-[#1417ff] text-xs font-semibold text-white cursor-pointer"
            >
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
