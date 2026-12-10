import React from 'react';

interface WaveformBarsProps {
  peaks: number[];
  progress?: number; // 0..1
  accent: 'source' | 'record';
  height?: number;
  compact?: boolean;
  label?: string;
}

/**
 * Precision acoustic bar visualizer.
 * Renders discrete rounded vertical bars matching the Acoustic Studio contract.
 */
export const WaveformBars: React.FC<WaveformBarsProps> = ({
  peaks,
  progress = 0,
  accent,
  height = 40,
  compact = false,
  label,
}) => {
  const safePeaks = peaks.length > 0 ? peaks : Array.from({ length: compact ? 24 : 48 }, () => 0.22);
  const activeColor = accent === 'source' ? 'var(--accent-source)' : 'var(--accent-record)';
  const clamped = Math.max(0, Math.min(1, progress));
  const activeBars = Math.round(clamped * safePeaks.length);

  return (
    <div
      className="flex w-full items-center justify-between"
      style={{ height, gap: compact ? '2px' : '2.5px' }}
      role="img"
      aria-label={label ?? 'Audio waveform'}
    >
      {safePeaks.map((peak, i) => {
        const isActive = i < activeBars;
        const barH = Math.max(4, Math.round(Math.max(0.08, Math.min(1, peak)) * height));
        return (
          <span
            key={i}
            className="flex-1 rounded-full"
            style={{
              height: `${barH}px`,
              maxWidth: compact ? '3px' : '3.5px',
              backgroundColor: isActive ? activeColor : 'var(--border-strong)',
              opacity: isActive ? 1 : 0.72,
            }}
          />
        );
      })}
    </div>
  );
};

interface LiveMicMeterProps {
  level: number; // 0..1 from real AnalyserNode RMS
  active: boolean;
}

/**
 * Live horizontal microphone input meter driven strictly by AnalyserNode RMS (no CSS pulse).
 */
export const LiveMicMeter: React.FC<LiveMicMeterProps> = ({ level, active }) => {
  const clamped = active ? Math.max(0.04, Math.min(1, level)) : 0;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-surface)' }}>
      <div
        className="h-full w-full rounded-full"
        style={{
          backgroundColor: 'var(--accent-record)',
          transformOrigin: 'left center',
          transform: `scaleX(${clamped})`,
          transition: 'transform 60ms linear',
        }}
      />
    </div>
  );
};
