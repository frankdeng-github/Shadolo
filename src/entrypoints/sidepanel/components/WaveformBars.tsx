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
 * Soft pill-capped waveform visualizer matching the Q-bounce healing palette.
 */
export const WaveformBars: React.FC<WaveformBarsProps> = ({
  peaks,
  progress = 0,
  accent,
  height = 36,
  compact = false,
  label,
}) => {
  const safePeaks =
    peaks.length > 0 ? peaks : Array.from({ length: compact ? 22 : 40 }, () => 0.26);
  const activeColor = accent === 'source' ? 'var(--accent-primary)' : 'var(--accent-record)';
  const clamped = Math.max(0, Math.min(1, progress));
  const activeBars = Math.round(clamped * safePeaks.length);

  return (
    <div
      className="flex w-full items-center justify-between"
      style={{ height, gap: compact ? '2.5px' : '3px' }}
      role="img"
      aria-label={label ?? 'Audio waveform'}
    >
      {safePeaks.map((peak, i) => {
        const isActive = i < activeBars;
        const barH = Math.max(5, Math.round(Math.max(0.12, Math.min(1, peak)) * height));
        return (
          <span
            key={i}
            className="flex-1 rounded-full transition-colors duration-100"
            style={{
              height: `${barH}px`,
              maxWidth: compact ? '3.5px' : '4px',
              backgroundColor: isActive ? activeColor : 'var(--border-strong)',
              opacity: isActive ? 0.96 : 0.48,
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
 * Live horizontal microphone input meter driven strictly by AnalyserNode RMS.
 */
export const LiveMicMeter: React.FC<LiveMicMeterProps> = ({ level, active }) => {
  const clamped = active ? Math.max(0.05, Math.min(1, level)) : 0;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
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
