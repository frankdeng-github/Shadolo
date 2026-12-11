import React from 'react';

interface ShadoloBrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ShadoloBrandMarkProps['size']>, { box: string; glyph: string }> = {
  sm: { box: 'h-7 w-7 rounded-[9px]', glyph: 'h-4 w-4' },
  md: { box: 'h-8 w-8 rounded-[10px]', glyph: 'h-[18px] w-[18px]' },
  lg: { box: 'h-9 w-9 rounded-xl', glyph: 'h-5 w-5' },
};

/**
 * Unified Shadolo brand mark — matches the Chrome extension icon (5-bar rounded acoustic
 * waveform inside a Q-Bounce 3D jelly squircle) while adapting to the active UI palette.
 */
export const ShadoloBrandMark: React.FC<ShadoloBrandMarkProps> = ({ size = 'sm', className = '' }) => {
  const dim = SIZE_CLASSES[size];
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center text-white ${dim.box} ${className}`.trim()}
      style={{
        backgroundColor: 'var(--accent-primary)',
        boxShadow: '0 2px 0 var(--accent-primary-shade)',
      }}
    >
      <svg viewBox="0 0 24 24" fill="currentColor" className={dim.glyph}>
        <rect x="2.5" y="9" width="2.4" height="6" rx="1.2" />
        <rect x="6.65" y="6" width="2.4" height="12" rx="1.2" />
        <rect x="10.8" y="3.5" width="2.4" height="17" rx="1.2" />
        <rect x="14.95" y="6" width="2.4" height="12" rx="1.2" />
        <rect x="19.1" y="9" width="2.4" height="6" rx="1.2" />
      </svg>
    </span>
  );
};
