import type { DataSource, TelemetrySample } from '../types/telemetry';

interface KpiStripProps {
  latest: TelemetrySample | null;
  setpoint: number;
  accuracyPercent: number;
  robotEnabled: boolean;
  dataSource: DataSource;
  deviceName: string;
}

export function KpiStrip({
  latest,
  setpoint,
  accuracyPercent,
  robotEnabled,
  dataSource,
  deviceName,
}: KpiStripProps) {
  const err = latest ? latest.error : 0;
  const measured = latest ? latest.measured : 0;
  const output = latest ? latest.output : 0;

  // Semi-circular arc geometry inspired by the clean minimal reference gauge
  const radius = 38;
  const startAngle = Math.PI * 0.85;
  const sweepAngle = Math.PI * 1.3;
  const totalLength = radius * sweepAngle;
  const clamped = Math.max(0, Math.min(100, accuracyPercent));
  const activeLength = (clamped / 100) * totalLength;

  const describeArc = (cx: number, cy: number, r: number, start: number, end: number) => {
    const sx = cx + r * Math.cos(start);
    const sy = cy + r * Math.sin(start);
    const ex = cx + r * Math.cos(end);
    const ey = cy + r * Math.sin(end);
    const largeArc = end - start > Math.PI ? 1 : 0;
    return `M ${sx} ${sy} A ${r} ${r} 0 ${largeArc} 1 ${ex} ${ey}`;
  };

  const arcPath = describeArc(54, 52, radius, startAngle, startAngle + sweepAngle);

  return (
    <section
      aria-label="Key telemetry metrics"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
    >
      {/* Card 1: Current Error */}
      <div className="bg-[#1c1c1c] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between min-h-[144px]">
        <div>
          <h2 className="text-sm font-medium text-[#f5f5f7]">Current Error</h2>
          <p className="text-xs text-[#76767f] mt-0.5">Setpoint minus measured</p>
        </div>
        <div className="mt-4">
          <div className="font-mono-tabular text-4xl font-semibold tracking-tight text-[#f5f5f7] leading-none">
            {err >= 0 ? '+' : ''}
            {err.toFixed(2)}
          </div>
          <div className="font-mono-tabular text-lg font-medium text-[#76767f] mt-1.5 leading-none">
            Target {setpoint.toFixed(1)}
          </div>
        </div>
      </div>

      {/* Card 2: Measured Value */}
      <div className="bg-[#1c1c1c] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between min-h-[144px]">
        <div>
          <h2 className="text-sm font-medium text-[#f5f5f7]">Measured Value</h2>
          <p className="text-xs text-[#76767f] mt-0.5">Latest robot feedback</p>
        </div>
        <div className="mt-4">
          <div className="font-mono-tabular text-4xl font-semibold tracking-tight text-[#f5f5f7] leading-none">
            {measured.toFixed(2)}
          </div>
          <div className="font-mono-tabular text-lg font-medium text-[#76767f] mt-1.5 leading-none">
            Output {output.toFixed(1)}%
          </div>
        </div>
      </div>

      {/* Card 3: Tracking Accuracy Gauge */}
      <div className="bg-[#1c1c1c] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between min-h-[144px]">
        <div>
          <h2 className="text-sm font-medium text-[#f5f5f7]">Stability</h2>
          <p className="text-xs text-[#76767f] mt-0.5">Recent tracking accuracy</p>
        </div>
        <div className="flex items-center justify-center -mb-2 mt-1">
          <div className="relative w-[108px] h-[82px]">
            <svg viewBox="0 0 108 88" className="w-full h-full overflow-visible">
              <path
                d={arcPath}
                fill="none"
                stroke="#2e2e33"
                strokeWidth="8"
                strokeLinecap="round"
              />
              <path
                d={arcPath}
                fill="none"
                stroke="#0003f0"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={`${activeLength} ${totalLength}`}
                style={{ transition: 'stroke-dasharray 220ms cubic-bezier(0.16, 1, 0.3, 1)' }}
              />
              <path
                d={arcPath}
                fill="none"
                stroke="#4c54ff"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={`${activeLength} ${totalLength}`}
                style={{ transition: 'stroke-dasharray 220ms cubic-bezier(0.16, 1, 0.3, 1)' }}
              />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center pt-3">
              <span className="font-mono-tabular text-2xl font-semibold text-[#f5f5f7]">
                {Math.round(clamped)}%
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Card 4: Robot State */}
      <div className="bg-[#1c1c1c] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between min-h-[144px]">
        <div>
          <h2 className="text-sm font-medium text-[#f5f5f7]">Robot State</h2>
          <p className="text-xs text-[#76767f] mt-0.5">
            {dataSource === 'ble' ? deviceName : 'Local simulation'}
          </p>
        </div>
        <div className="mt-4">
          <div className="text-4xl font-semibold tracking-tight text-[#f5f5f7] leading-none">
            {robotEnabled ? 'Active' : 'Stopped'}
          </div>
          <div className="text-sm font-medium text-[#76767f] mt-2 leading-none">
            {dataSource === 'ble' ? 'BLE link' : 'Simulated'} · {robotEnabled ? 'Closed loop' : 'Output zero'}
          </div>
        </div>
      </div>
    </section>
  );
}
