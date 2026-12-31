import { Download } from 'lucide-react';
import type { TelemetrySample } from '../types/telemetry';

interface ErrorMonitorProps {
  history: TelemetrySample[];
  samples: TelemetrySample[];
  onClearHistory: () => void;
}

export function ErrorMonitor({ history, samples, onClearHistory }: ErrorMonitorProps) {
  // Group recent samples into 10 clean vertical bars showing average |error|
  const barCount = 10;
  const recent = samples.slice(-100);
  const bars: number[] = [];

  if (recent.length > 0) {
    const chunk = Math.max(1, Math.floor(recent.length / barCount));
    for (let i = 0; i < barCount; i++) {
      const slice = recent.slice(i * chunk, (i + 1) * chunk);
      if (slice.length === 0) {
        bars.push(0);
      } else {
        const avgAbs = slice.reduce((sum, s) => sum + Math.abs(s.error), 0) / slice.length;
        bars.push(avgAbs);
      }
    }
  } else {
    for (let i = 0; i < barCount; i++) bars.push(0);
  }

  const maxBar = Math.max(5, ...bars);

  const exportCsv = () => {
    if (history.length === 0) return;
    const header = 'timestamp,setpoint,measured,error,output\n';
    const rows = history
      .map(
        (row) =>
          `${new Date(row.timestamp).toISOString()},${row.setpoint.toFixed(2)},${row.measured.toFixed(2)},${row.error.toFixed(2)},${row.output.toFixed(2)}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `pid-error-history-${Date.now()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const formatTime = (ts: number) => {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* Error Magnitude Bar Trend (echoing the clean middle lower bar card of the reference) */}
      <section
        aria-label="Error magnitude trend"
        className="xl:col-span-5 bg-[#1c1c1c] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between min-h-[248px]"
      >
        <div>
          <h2 className="text-base font-semibold text-[#f5f5f7]">Error Trend</h2>
          <p className="text-xs text-[#76767f] mt-0.5">Average absolute error by window</p>
        </div>

        <div className="mt-5 flex items-end justify-between gap-2 h-[140px]">
          {bars.map((val, idx) => {
            const pct = Math.max(4, Math.min(100, (val / maxBar) * 100));
            return (
              <div
                key={idx}
                className="flex-1 h-full flex flex-col items-center justify-end gap-1.5 group"
                title={`Window ${idx + 1}: ${val.toFixed(2)} avg |err|`}
              >
                <div
                  className="w-full max-w-[26px] rounded-t-sm bg-[#0003f0] group-hover:bg-[#3138ff] transition-all duration-200"
                  style={{ height: `${pct}%` }}
                />
                <span className="font-mono-tabular text-[10px] text-[#76767f]">
                  {idx === bars.length - 1 ? 'Now' : idx + 1}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Error Value History Log */}
      <section
        aria-label="Error value history"
        className="xl:col-span-7 bg-[#1c1c1c] border border-white/[0.08] rounded-xl p-5 flex flex-col min-h-[248px]"
      >
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <h2 className="text-base font-semibold text-[#f5f5f7]">Error History</h2>
            <p className="text-xs text-[#76767f] mt-0.5">
              Recent error values ({history.length} logged)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={exportCsv}
              disabled={history.length === 0}
              className="h-8 px-2.5 rounded-lg bg-[#111111] hover:bg-[#26262b] border border-white/[0.08] text-xs font-medium text-[#f5f5f7] inline-flex items-center gap-1.5 disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={onClearHistory}
              disabled={history.length === 0}
              className="h-8 px-2.5 rounded-lg border border-white/[0.08] hover:border-white/[0.18] text-xs font-medium text-[#a1a1aa] hover:text-[#f5f5f7] disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto max-h-[164px] dark-scroll -mx-1 px-1">
          {history.length === 0 ? (
            <div className="h-[140px] flex items-center justify-center text-xs text-[#76767f]">
              No error samples logged yet
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-[#1c1c1c]">
                <tr className="border-b border-white/[0.08] text-[11px] font-medium text-[#76767f]">
                  <th className="py-2 pr-3 font-medium">Time</th>
                  <th className="py-2 px-2 text-right font-medium">Setpoint</th>
                  <th className="py-2 px-2 text-right font-medium">Measured</th>
                  <th className="py-2 pl-2 text-right font-medium">Error</th>
                </tr>
              </thead>
              <tbody className="font-mono-tabular text-xs divide-y divide-white/[0.05]">
                {history.slice(0, 30).map((row) => (
                  <tr key={row.id} className="hover:bg-white/[0.03] transition-colors">
                    <td className="py-2 pr-3 text-[#76767f]">{formatTime(row.timestamp)}</td>
                    <td className="py-2 px-2 text-right text-[#a1a1aa]">
                      {row.setpoint.toFixed(1)}
                    </td>
                    <td className="py-2 px-2 text-right text-[#f5f5f7]">
                      {row.measured.toFixed(2)}
                    </td>
                    <td className="py-2 pl-2 text-right font-medium text-[#f5f5f7]">
                      {row.error >= 0 ? '+' : ''}
                      {row.error.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
