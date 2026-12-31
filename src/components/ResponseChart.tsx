import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Radio, Trash2 } from 'lucide-react';
import type { TelemetrySample } from '../types/telemetry';

type ChartMode = 'response' | 'error';

const WINDOW_SIZE = 100;

interface ResponseChartProps {
  samples: TelemetrySample[];
  sessionStartTime: number;
  isPaused: boolean;
  onTogglePause: () => void;
  onClear: () => void;
}

export function ResponseChart({
  samples,
  sessionStartTime,
  isPaused,
  onTogglePause,
  onClear,
}: ResponseChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mode, setMode] = useState<ChartMode>('response');
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [dimensions, setDimensions] = useState({ width: 640, height: 290 });

  // null = pinned to live right edge; number = start index of the preview window
  const [manualStartIndex, setManualStartIndex] = useState<number | null>(null);

  const maxStartIndex = Math.max(0, samples.length - WINDOW_SIZE);
  const isFollowingLive = manualStartIndex === null || manualStartIndex >= maxStartIndex;
  const startIndex = isFollowingLive ? maxStartIndex : Math.max(0, manualStartIndex);

  const visibleSamples = useMemo(() => {
    if (samples.length === 0) return [];
    return samples.slice(startIndex, startIndex + WINDOW_SIZE);
  }, [samples, startIndex]);

  // Reset manual scrub when buffer clears
  useEffect(() => {
    if (samples.length === 0) {
      setManualStartIndex(null);
      setHoverIndex(null);
    }
  }, [samples.length]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setDimensions({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const toElapsedSec = (timestamp: number) =>
    Math.max(0, (timestamp - sessionStartTime) / 1000);

  const totalElapsedSec =
    samples.length > 0 ? toElapsedSec(samples[samples.length - 1].timestamp) : 0;
  const windowStartSec =
    visibleSamples.length > 0 ? toElapsedSec(visibleSamples[0].timestamp) : 0;
  const windowEndSec =
    visibleSamples.length > 0
      ? toElapsedSec(visibleSamples[visibleSamples.length - 1].timestamp)
      : 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = dimensions;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Clear with section box color
    ctx.fillStyle = '#1c1c1c';
    ctx.fillRect(0, 0, width, height);

    const padLeft = 48;
    const padRight = 16;
    const padTop = 18;
    const padBottom = 30;
    const plotW = Math.max(40, width - padLeft - padRight);
    const plotH = Math.max(40, height - padTop - padBottom);

    // Determine Y bounds smoothly
    let minVal = 0;
    let maxVal = 120;

    if (visibleSamples.length > 0) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const s of visibleSamples) {
        if (mode === 'response') {
          lo = Math.min(lo, s.measured, s.setpoint);
          hi = Math.max(hi, s.measured, s.setpoint);
        } else {
          lo = Math.min(lo, s.error, 0);
          hi = Math.max(hi, s.error, 0);
        }
      }
      const span = Math.max(mode === 'error' ? 10 : 20, hi - lo);
      const margin = span * 0.16;
      minVal = lo - margin;
      maxVal = hi + margin;
    } else if (mode === 'error') {
      minVal = -25;
      maxVal = 25;
    }

    const toY = (v: number) =>
      padTop + plotH - ((v - minVal) / (maxVal - minVal || 1)) * plotH;

    // Horizontal grid lines
    const ticks = 4;
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let i = 0; i <= ticks; i++) {
      const ratio = i / ticks;
      const val = maxVal - ratio * (maxVal - minVal);
      const y = padTop + ratio * plotH;

      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(width - padRight, y);
      ctx.stroke();

      ctx.fillStyle = '#76767f';
      ctx.fillText(val.toFixed(0), padLeft - 10, y);
    }

    // Zero baseline for error mode
    if (mode === 'error' && minVal < 0 && maxVal > 0) {
      const zeroY = toY(0);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padLeft, zeroY);
      ctx.lineTo(width - padRight, zeroY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (visibleSamples.length < 2) {
      ctx.fillStyle = '#76767f';
      ctx.font = '13px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Waiting for streaming data...', padLeft + plotW / 2, padTop + plotH / 2);
      return;
    }

    const toX = (idx: number) => padLeft + (idx / (visibleSamples.length - 1)) * plotW;

    // X-axis elapsed seconds starting from 0.0s
    const labelCount = Math.min(5, visibleSamples.length);
    ctx.fillStyle = '#76767f';
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = 0; i < labelCount; i++) {
      const idx = Math.round((i / Math.max(1, labelCount - 1)) * (visibleSamples.length - 1));
      const sec = Math.max(0, (visibleSamples[idx].timestamp - sessionStartTime) / 1000);
      ctx.fillText(`${sec.toFixed(1)}s`, toX(idx), height - padBottom + 10);
    }

    if (mode === 'response') {
      const gradient = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
      gradient.addColorStop(0, 'rgba(0, 3, 240, 0.36)');
      gradient.addColorStop(1, 'rgba(0, 3, 240, 0.01)');

      ctx.beginPath();
      visibleSamples.forEach((s, i) => {
        const x = toX(i);
        const y = toY(s.measured);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.lineTo(toX(visibleSamples.length - 1), padTop + plotH);
      ctx.lineTo(toX(0), padTop + plotH);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();

      // Setpoint dashed reference line
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(245, 245, 247, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 5]);
      visibleSamples.forEach((s, i) => {
        const x = toX(i);
        const y = toY(s.setpoint);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      // Measured response main crisp line
      ctx.beginPath();
      ctx.strokeStyle = '#4c54ff';
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      visibleSamples.forEach((s, i) => {
        const x = toX(i);
        const y = toY(s.measured);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    } else {
      const zeroY = toY(Math.max(minVal, Math.min(maxVal, 0)));
      ctx.beginPath();
      visibleSamples.forEach((s, i) => {
        const x = toX(i);
        const y = toY(s.error);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.lineTo(toX(visibleSamples.length - 1), zeroY);
      ctx.lineTo(toX(0), zeroY);
      ctx.closePath();
      ctx.fillStyle = 'rgba(0, 3, 240, 0.25)';
      ctx.fill();

      ctx.beginPath();
      ctx.strokeStyle = '#4c54ff';
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      visibleSamples.forEach((s, i) => {
        const x = toX(i);
        const y = toY(s.error);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    // Hover crosshair marker
    if (hoverIndex !== null && visibleSamples[hoverIndex]) {
      const s = visibleSamples[hoverIndex];
      const hx = toX(hoverIndex);
      const hy = toY(mode === 'response' ? s.measured : s.error);

      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + plotH);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(hx, hy, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#f5f5f7';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#0003f0';
      ctx.stroke();
    }
  }, [visibleSamples, sessionStartTime, dimensions, mode, hoverIndex]);

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (visibleSamples.length < 2) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const padLeft = 48;
    const padRight = 16;
    const plotW = Math.max(40, rect.width - padLeft - padRight);
    const relX = Math.max(0, Math.min(plotW, e.clientX - rect.left - padLeft));
    const idx = Math.round((relX / plotW) * (visibleSamples.length - 1));
    setHoverIndex(idx);
  };

  const hovered = hoverIndex !== null ? visibleSamples[hoverIndex] : null;
  const sliderPct = maxStartIndex > 0 ? (startIndex / maxStartIndex) * 100 : 100;

  return (
    <section
      aria-label="Real-time system response chart"
      className="bg-[#1c1c1c] border border-white/[0.08] rounded-xl p-5 flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#f5f5f7]">
            {mode === 'response' ? 'System Response' : 'Error Waveform'}
          </h2>
          <p className="text-xs text-[#76767f] mt-0.5">
            {isPaused
              ? 'Stream paused'
              : isFollowingLive
                ? 'Real-time streaming telemetry'
                : `Previewing ${windowStartSec.toFixed(1)}s – ${windowEndSec.toFixed(1)}s`}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center bg-[#111111] border border-white/[0.08] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setMode('response')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'response'
                  ? 'bg-[#0003f0] text-white'
                  : 'text-[#a1a1aa] hover:text-[#f5f5f7]'
              }`}
            >
              Response
            </button>
            <button
              type="button"
              onClick={() => setMode('error')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'error'
                  ? 'bg-[#0003f0] text-white'
                  : 'text-[#a1a1aa] hover:text-[#f5f5f7]'
              }`}
            >
              Error
            </button>
          </div>

          <button
            type="button"
            onClick={onTogglePause}
            className="h-8 px-3 rounded-lg bg-[#111111] hover:bg-[#26262b] border border-white/[0.08] text-xs font-medium text-[#f5f5f7] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {isPaused ? 'Resume' : 'Pause'}
          </button>

          <button
            type="button"
            onClick={onClear}
            className="h-8 w-8 rounded-lg bg-[#111111] hover:bg-[#26262b] border border-white/[0.08] text-[#a1a1aa] hover:text-[#f5f5f7] inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            title="Clear recording and reset timer to 0s"
            aria-label="Clear recording"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Inline Legend & Live Hover Probe */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4 text-[#a1a1aa]">
          <span className="inline-flex items-center gap-2">
            <span className="w-3 h-0.5 bg-[#4c54ff] inline-block rounded-full" />
            {mode === 'response' ? 'Measured' : 'Error'}
          </span>
          {mode === 'response' && (
            <span className="inline-flex items-center gap-2">
              <span className="w-3 h-0 border-t border-dashed border-[#f5f5f7]/60 inline-block" />
              Setpoint
            </span>
          )}
        </div>

        {hovered ? (
          <div className="font-mono-tabular flex items-center gap-3 text-[#f5f5f7]">
            <span className="text-[#a1a1aa]">t {toElapsedSec(hovered.timestamp).toFixed(1)}s</span>
            <span className="text-[#76767f]">·</span>
            <span>SP {hovered.setpoint.toFixed(1)}</span>
            <span className="text-[#76767f]">·</span>
            <span>PV {hovered.measured.toFixed(2)}</span>
            <span className="text-[#76767f]">·</span>
            <span>
              Err {hovered.error >= 0 ? '+' : ''}
              {hovered.error.toFixed(2)}
            </span>
          </div>
        ) : (
          <span className="text-[#76767f]">Hover graph to inspect values</span>
        )}
      </div>

      {/* High-DPI Canvas Container */}
      <div
        ref={containerRef}
        className="w-full h-[260px] sm:h-[285px] relative select-none"
      >
        <canvas
          ref={canvasRef}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoverIndex(null)}
          className="w-full h-full block cursor-crosshair rounded-md"
        />
      </div>

      {/* Horizontal Timeline Scrubber (0.0s to latest) */}
      <div className="pt-3 border-t border-white/[0.08] flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-mono-tabular text-[#76767f]">
            Timeline · {windowStartSec.toFixed(1)}s – {windowEndSec.toFixed(1)}s
          </span>
          {!isFollowingLive && (
            <button
              type="button"
              onClick={() => setManualStartIndex(null)}
              className="inline-flex items-center gap-1 font-medium text-[#8e94ff] hover:text-[#f5f5f7] transition-colors cursor-pointer"
            >
              <Radio className="w-3 h-3" />
              Jump to Live
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono-tabular text-[11px] text-[#76767f] w-10 shrink-0">
            0.0s
          </span>
          <input
            aria-label="Preview chart from 0 seconds"
            type="range"
            min={0}
            max={maxStartIndex}
            step={1}
            disabled={maxStartIndex === 0}
            value={maxStartIndex === 0 ? 0 : startIndex}
            onChange={(e) => {
              const next = parseInt(e.target.value, 10);
              setManualStartIndex(next >= maxStartIndex ? null : next);
              setHoverIndex(null);
            }}
            className="pid-slider disabled:opacity-40"
            style={{
              background: `linear-gradient(to right, #0003f0 0%, #0003f0 ${sliderPct}%, #2e2e33 ${sliderPct}%, #2e2e33 100%)`,
            }}
          />
          <span className="font-mono-tabular text-[11px] text-[#76767f] w-12 text-right shrink-0">
            {totalElapsedSec.toFixed(1)}s
          </span>
        </div>
      </div>
    </section>
  );
}
