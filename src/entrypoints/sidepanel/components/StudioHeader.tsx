import React from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { BookOpen, Mic, Settings } from 'lucide-react';
import type { UiLocale } from '../../../core/types';
import { t } from '../../../core/i18n';
import type { MainTab } from '../hooks/navigation';
import type { MicPermissionState } from '../hooks/useMicPermission';

interface StudioHeaderProps {
  locale: UiLocale;
  tab: MainTab;
  micPermission: MicPermissionState;
  onSelectTab: (tab: MainTab) => void;
  onCycleLocale: () => void;
  onOpenMicSetup: () => void;
  onOpenGuide: () => void;
  onOpenSettings: () => void;
}

const HeaderTooltipButton: React.FC<{
  label: string;
  tooltip: string;
  onClick: () => void;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}> = ({ label, tooltip, onClick, className, style, children }) => (
  <Tooltip.Root>
    <Tooltip.Trigger asChild>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className={
          className ??
          'tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-lg'
        }
        style={style ?? { color: 'var(--text-secondary)' }}
      >
        {children}
      </button>
    </Tooltip.Trigger>
    <Tooltip.Portal>
      <Tooltip.Content
        sideOffset={6}
        className="radix-pop-content z-50 rounded-md px-2 py-1 text-[11px] shadow-md"
        style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
      >
        {tooltip}
      </Tooltip.Content>
    </Tooltip.Portal>
  </Tooltip.Root>
);

export const StudioHeader: React.FC<StudioHeaderProps> = ({
  locale,
  tab,
  micPermission,
  onSelectTab,
  onCycleLocale,
  onOpenMicSetup,
  onOpenGuide,
  onOpenSettings,
}) => {
  const navTabs: ReadonlyArray<{ id: MainTab; label: string }> = [
    { id: 'practice', label: t(locale, 'tabPractice') },
    { id: 'queue', label: t(locale, 'tabQueue') },
    { id: 'vault', label: t(locale, 'tabVault') },
  ];
  const localeBadge = locale === 'zh' ? '中' : locale === 'en' ? 'EN' : '中英';

  return (
    <header
      className="flex h-12 shrink-0 items-center justify-between gap-1.5 border-b px-3"
      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex shrink-0 items-center gap-1.5">
        <svg
          className="h-4 w-4 shrink-0"
          style={{ color: 'var(--accent-source)' }}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.3"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />
        </svg>
        <span className="text-[14px] font-semibold tracking-tight">Shadolo</span>
      </div>

      <nav
        aria-label="Workspace sections"
        className="inline-flex rounded-full border p-0.5 text-[11.5px] font-medium"
        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
      >
        {navTabs.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className="rounded-full px-2.5 py-1 whitespace-nowrap"
              style={{
                backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="flex shrink-0 items-center gap-1">
        <HeaderTooltipButton
          label="Switch interface language mode"
          tooltip={`${t(locale, 'uiLocaleLabel')}: 中 / EN / 中英`}
          onClick={onCycleLocale}
          className="tactile-btn hover-surface font-mono-tabular inline-flex h-7 items-center justify-center rounded-lg border px-1.5 text-[10.5px] font-medium"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          {localeBadge}
        </HeaderTooltipButton>

        <HeaderTooltipButton
          label={t(locale, 'micSettingsTitle')}
          tooltip={t(locale, 'micSettingsTitle')}
          onClick={onOpenMicSetup}
          className="tactile-btn hover-surface relative inline-flex h-7 w-7 items-center justify-center rounded-lg"
        >
          <Mic className="h-4 w-4" strokeWidth={1.8} />
          <span
            aria-hidden="true"
            className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full"
            style={{
              backgroundColor:
                micPermission === 'granted' ? 'var(--semantic-correct)' : 'var(--semantic-close)',
            }}
          />
        </HeaderTooltipButton>

        <HeaderTooltipButton
          label={t(locale, 'openGuide')}
          tooltip={t(locale, 'openGuide')}
          onClick={onOpenGuide}
        >
          <BookOpen className="h-4 w-4" strokeWidth={1.8} />
        </HeaderTooltipButton>

        <HeaderTooltipButton
          label={t(locale, 'openSettings')}
          tooltip={t(locale, 'openSettings')}
          onClick={onOpenSettings}
        >
          <Settings className="h-4 w-4" strokeWidth={1.8} />
        </HeaderTooltipButton>
      </div>
    </header>
  );
};

export const MicSetupBanner: React.FC<{
  locale: UiLocale;
  micPermission: MicPermissionState;
  onOpenMicSetup: () => void;
}> = ({ locale, micPermission, onOpenMicSetup }) => {
  if (micPermission !== 'prompt' && micPermission !== 'denied') return null;

  return (
    <div
      className="flex shrink-0 items-center justify-between gap-2.5 border-b px-3.5 py-2.5"
      style={{ backgroundColor: 'var(--semantic-close-soft)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex min-w-0 items-start gap-2">
        <Mic className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--semantic-close)' }} />
        <div className="min-w-0">
          <div className="truncate text-[12px] font-semibold">
            {t(locale, 'micSetupBannerTitle')}
          </div>
          <div className="text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
            {t(locale, 'micSetupBannerDesc')}
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={onOpenMicSetup}
        className="tactile-btn shrink-0 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold"
        style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
      >
        {t(locale, 'micSetupBtn')}
      </button>
    </div>
  );
};
