import React from 'react';

interface SoftSoundWaveProps {
  /** Real-time microphone RMS amplitude (0..1) from Web Audio AnalyserNode */
  micLevel: number;
  /** Elapsed recording ms used for smooth organic phase modulation across bars */
  elapsedMs?: number;
  active: boolean;
  variant?: 'button' | 'card';
  label?: string;
}

const BAR_WEIGHTS = [0.62, 0.94, 1.0, 0.88, 0.58] as const;
const BAR_PHASES = [0.0, 1.15, 2.35, 3.55, 4.7] as const;

/**
 * Soft rounded 5-bar bouncing soundwave driven by real microphone amplitude
 * with subtle organic phase modulation so recording feels warm and alive.
 */
export const SoftSoundWave: React.FC<SoftSoundWaveProps> = ({
  micLevel,
  elapsedMs = 0,
  active,
  variant = 'card',
  label = 'Live recording soundwave',
}) => {
  const isButton = variant === 'button';
  const maxHeight = isButton ? 18 : 26;
  const barWidth = isButton ? 3.5 : 5;
  const clampedLevel = active ? Math.max(0, Math.min(1, micLevel)) : 0;
  const phaseTime = (elapsedMs / 160) * 1.15;

  return (
    <div
      className="inline-flex items-center justify-center"
      style={{ height: `${maxHeight}px`, gap: isButton ? '3px' : '4.5px' }}
      role="img"
      aria-label={label}
    >
      {BAR_WEIGHTS.map((weight, idx) => {
        const waveOsc = active ? 0.5 + 0.5 * Math.sin(phaseTime + BAR_PHASES[idx]!) : 0;
        // Blend subtle idle breathing (when silent) with responsive live mic amplitude
        const idleFloor = active ? 0.24 + waveOsc * 0.22 * weight : 0.2;
        const voiceBoost = clampedLevel * (0.62 + 0.38 * waveOsc) * weight;
        const scaleY = Math.max(0.22, Math.min(1, idleFloor + voiceBoost));

        return (
          <span
            key={idx}
            className="q-wave-bar rounded-full"
            style={{
              width: `${barWidth}px`,
              height: `${maxHeight}px`,
              backgroundColor: isButton ? '#FFFFFF' : 'var(--accent-record)',
              transform: `scaleY(${scaleY.toFixed(3)})`,
              opacity: isButton ? 0.96 : active ? 0.95 : 0.45,
            }}
          />
        );
      })}
    </div>
  );
};
