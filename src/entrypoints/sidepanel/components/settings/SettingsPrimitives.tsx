import React from 'react';
import * as RadioGroup from '@radix-ui/react-radio-group';
import * as Switch from '@radix-ui/react-switch';
import { Eye, EyeOff } from 'lucide-react';

export const SectionHeading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2
    className="font-mono-tabular px-1 text-[11px] font-semibold uppercase tracking-wider"
    style={{ color: 'var(--text-secondary)' }}
  >
    {children}
  </h2>
);

export const RadioOptionRow: React.FC<{
  value: string;
  selected: boolean;
  title: string;
  sub: string;
}> = ({ value, selected, title, sub }) => (
  <label
    className="flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-[13px]"
    style={{
      borderColor: selected ? 'var(--accent-source)' : 'var(--border-subtle)',
      backgroundColor: selected ? 'var(--accent-source-soft)' : 'transparent',
    }}
  >
    <div className="flex items-center gap-2.5">
      <RadioGroup.Item
        value={value}
        className="flex h-4 w-4 items-center justify-center rounded-full border"
        style={{
          borderColor: selected ? 'var(--accent-source)' : 'var(--border-strong)',
          backgroundColor: selected ? 'var(--accent-source)' : 'transparent',
        }}
      >
        <RadioGroup.Indicator className="h-1.5 w-1.5 rounded-full bg-white" />
      </RadioGroup.Item>
      <div>
        <span className="font-medium">{title}</span>
        <span className="ml-1.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
          ({sub})
        </span>
      </div>
    </div>
    {selected && (
      <span
        className="font-mono-tabular rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
        style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--accent-source)' }}
      >
        Active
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
    <label className="mb-1 block text-[12px] font-medium">{label}</label>
    <div className="relative">
      <input
        type={showKey ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="font-mono-tabular h-9 w-full rounded-lg border pl-2.5 pr-9 text-[12px]"
        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
      />
      <button
        type="button"
        onClick={onToggleShow}
        aria-label={showKey ? 'Hide API key' : 'Show API key'}
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1"
        style={{ color: 'var(--text-secondary)' }}
      >
        {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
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
  buttonClass = 'rounded-md px-2.5 py-1',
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
    ? `grid grid-cols-3 rounded-lg border p-0.5 ${textClass} font-medium`
    : `inline-flex shrink-0 rounded-lg border p-0.5 ${textClass} font-medium`;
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
            className={buttonClass}
            style={{
              backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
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
    className="relative h-5 w-9 shrink-0 rounded-full transition-colors"
    style={{ backgroundColor: checked ? 'var(--accent-source)' : 'var(--border-strong)' }}
  >
    <Switch.Thumb
      className="block h-4 w-4 rounded-full bg-white shadow transition-transform"
      style={{ transform: checked ? 'translateX(18px)' : 'translateX(2px)' }}
    />
  </Switch.Root>
);
