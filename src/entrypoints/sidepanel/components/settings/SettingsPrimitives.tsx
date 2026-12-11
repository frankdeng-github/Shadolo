import React from 'react';
import * as RadioGroup from '@radix-ui/react-radio-group';
import * as Switch from '@radix-ui/react-switch';
import { Eye, EyeSlash } from '@phosphor-icons/react';

export const SectionHeading: React.FC<{
  icon?: React.ReactNode;
  children: React.ReactNode;
}> = ({ icon, children }) => (
  <h2
    className="flex items-center gap-1.5 px-1 text-[12.5px] font-bold tracking-tight"
    style={{ color: 'var(--text-secondary)' }}
  >
    {icon}
    <span>{children}</span>
  </h2>
);

export const RadioOptionRow: React.FC<{
  value: string;
  selected: boolean;
  title: string;
  sub: string;
}> = ({ value, selected, title, sub }) => (
  <label
    className="tactile-btn flex cursor-pointer items-center justify-between rounded-2xl border px-3 py-2.5 text-[13px]"
    style={{
      borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
      backgroundColor: selected ? 'var(--accent-primary-soft)' : 'var(--bg-canvas)',
    }}
  >
    <div className="flex items-center gap-2.5">
      <RadioGroup.Item
        value={value}
        className="flex h-4 w-4 items-center justify-center rounded-full border-2"
        style={{
          borderColor: selected ? 'var(--accent-primary)' : 'var(--border-strong)',
          backgroundColor: selected ? 'var(--accent-primary)' : 'transparent',
        }}
      >
        <RadioGroup.Indicator className="h-1.5 w-1.5 rounded-full bg-white" />
      </RadioGroup.Item>
      <div>
        <span className="font-semibold">{title}</span>
        <span className="ml-1.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
          ({sub})
        </span>
      </div>
    </div>
    {selected && (
      <span
        className="rounded-full px-2 py-0.5 text-[10px] font-bold"
        style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--accent-primary-ink)' }}
      >
        使用中
      </span>
    )}
  </label>
);

export const ApiKeyInput: React.FC<{
  label: string;
  value: string;
  showKey: boolean;
  placeholder?: string;
  onChange: (value: string) => void;
  onToggleShow: () => void;
}> = ({ label, value, showKey, placeholder, onChange, onToggleShow }) => (
  <div>
    <label className="mb-1 block text-[12px] font-semibold">{label}</label>
    <div className="relative">
      <input
        type={showKey ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="font-code h-9 w-full rounded-xl border pl-3 pr-9 text-[12px]"
        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
      />
      <button
        type="button"
        onClick={onToggleShow}
        aria-label={showKey ? 'Hide API key' : 'Show API key'}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1"
        style={{ color: 'var(--text-secondary)' }}
      >
        {showKey ? <EyeSlash className="h-4 w-4" weight="duotone" /> : <Eye className="h-4 w-4" weight="duotone" />}
      </button>
    </div>
  </div>
);

export function SegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  gridCols,
  ariaLabel,
  textClass = 'text-[11.5px]',
  buttonClass = 'rounded-full px-2.5 py-1',
}: {
  options: ReadonlyArray<{ id: T; label: string; sub?: string }>;
  value: T;
  onChange: (next: T) => void;
  gridCols?: 3;
  ariaLabel?: string;
  textClass?: string;
  buttonClass?: string;
}) {
  const containerClass = gridCols
    ? `grid grid-cols-3 rounded-2xl border p-0.5 ${textClass} font-semibold`
    : `inline-flex shrink-0 rounded-full border p-0.5 ${textClass} font-semibold`;
  return (
    <div
      className={containerClass}
      style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
      role={ariaLabel ? 'group' : undefined}
      aria-label={ariaLabel}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={String(opt.id)}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`tactile-btn ${buttonClass}`}
            style={{
              backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              boxShadow: active ? 'var(--shadow-card)' : 'none',
            }}
          >
            {opt.sub ? (
              <>
                <div>{opt.label}</div>
                <div className="font-mono-tabular text-[10px] opacity-75">{opt.sub}</div>
              </>
            ) : (
              opt.label
            )}
          </button>
        );
      })}
    </div>
  );
}

export const StudioSwitch: React.FC<{
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}> = ({ checked, onCheckedChange }) => (
  <Switch.Root
    checked={checked}
    onCheckedChange={onCheckedChange}
    className="relative h-6 w-10 shrink-0 rounded-full transition-colors"
    style={{ backgroundColor: checked ? 'var(--accent-primary)' : 'var(--border-strong)' }}
  >
    <Switch.Thumb
      className="block h-5 w-5 rounded-full bg-white shadow transition-transform"
      style={{ transform: checked ? 'translateX(18px)' : 'translateX(2px)' }}
    />
  </Switch.Root>
);
