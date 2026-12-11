import React, { useEffect, useRef, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { ArrowLeft, Fire, GearSix, Microphone } from '@phosphor-icons/react';
import type { UiLocale } from '../../../core/types';
import { t } from '../../../core/i18n';
import { ShadoloBrandMark } from '../../shared/ShadoloBrandMark';
import type { MainTab } from '../hooks/navigation';
import type { MicPermissionState } from '../hooks/useMicPermission';

interface StudioHeaderProps {
  locale: UiLocale;
  tab: MainTab;
  micPermission: MicPermissionState;
  currentIndex: number;
  totalUnits: number;
  dailyCount: number;
  streakDays: number;
  pointsBalance: number;
  checkedInToday: boolean;
  hasClaimableReward: boolean;
  comboStreak: number;
  onSelectTab: (tab: MainTab) => void;
  onExitSession: () => void;
  onOpenCheckin: () => void;
  onOpenSettings: () => void;
}

const ProgressCapsule: React.FC<{
  locale: UiLocale;
  currentIndex: number;
  totalUnits: number;
  onOpenQueue: () => void;
}> = ({ locale, currentIndex, totalUnits, onOpenQueue }) => {
  const ratio = Math.max(0.06, Math.min(1, (currentIndex + 1) / Math.max(1, totalUnits)));
  const unitSuffix = t(locale, 'sentenceCountUnit');
  const labelText = `${currentIndex + 1} / ${totalUnits}${unitSuffix ? ` ${unitSuffix}` : ''}`;

  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button
          type="button"
          data-sfx="tab"
          onClick={onOpenQueue}
          aria-label={`Progress ${labelText}`}
          className="tactile-btn group flex h-8 min-w-[68px] max-w-[104px] shrink-0 flex-col justify-center gap-1 rounded-full border px-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            boxShadow: 'var(--shadow-card)',
          }}
        >
          <div className="flex w-full items-center justify-between gap-1.5 leading-none">
            <span
              className="font-mono-tabular truncate text-[11px] font-bold"
              style={{ color: 'var(--text-primary)' }}
            >
              {labelText}
            </span>
          </div>
          <div
            className="h-1.5 w-full overflow-hidden rounded-full"
            style={{ backgroundColor: 'var(--bg-subtle)' }}
          >
            <div
              className="countdown-bar-fill h-full w-full rounded-full"
              style={{
                backgroundColor: 'var(--accent-primary)',
                transform: `scaleX(${ratio})`,
                transition: 'transform 220ms var(--ease-out)',
              }}
            />
          </div>
        </button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          sideOffset={6}
          className="radix-pop-content z-50 rounded-xl px-2.5 py-1.5 text-[11.5px] font-medium"
          style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
        >
          {locale === 'en' ? `Sentence ${currentIndex + 1} of ${totalUnits} · View Queue` : `当前进度 ${labelText} · 点击查看全部句子`}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
};

const DailyFlamePill: React.FC<{
  locale: UiLocale;
  dailyCount: number;
  streakDays: number;
  pointsBalance: number;
  checkedInToday: boolean;
  hasClaimableReward: boolean;
  comboStreak: number;
  onOpenCheckin: () => void;
}> = ({
  locale,
  dailyCount,
  streakDays,
  pointsBalance,
  checkedInToday,
  hasClaimableReward,
  comboStreak,
  onOpenCheckin,
}) => {
  const displayNum = streakDays > 0 ? streakDays : dailyCount;
  const prevNumRef = useRef(displayNum);
  const [popKey, setPopKey] = useState(0);

  useEffect(() => {
    if (displayNum > prevNumRef.current) {
      setPopKey((k) => k + 1);
    }
    prevNumRef.current = displayNum;
  }, [displayNum]);

  const isWarm = checkedInToday || dailyCount > 0 || comboStreak >= 2;
  const showDot = !checkedInToday || hasClaimableReward;
  const tooltipParts = [
    locale === 'en' ? `Check-in · ${pointsBalance} pts` : `打卡与积分 · ${pointsBalance} 分`,
    `${t(locale, 'dailyFlameLabel')}: ${dailyCount}${locale === 'en' ? '' : ' 句'}`,
    streakDays > 0 ? `${streakDays}${t(locale, 'dailyStreakUnit')}` : null,
  ].filter(Boolean);

  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button
          key={popKey}
          type="button"
          data-sfx="reward"
          onClick={onOpenCheckin}
          className={`tactile-btn hover-border relative inline-flex h-8 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-bold ${
            popKey > 0 ? 'q-flame-pop' : ''
          }`}
          style={{
            backgroundColor: isWarm ? 'var(--accent-highlight-soft)' : 'var(--bg-surface)',
            borderColor: isWarm ? 'var(--accent-highlight)' : 'var(--border-subtle)',
            color: isWarm ? 'var(--accent-highlight-ink)' : 'var(--text-muted)',
            boxShadow: 'var(--shadow-card)',
          }}
          aria-label={tooltipParts.join(' · ')}
        >
          <Fire
            className="h-4 w-4 shrink-0"
            weight={isWarm ? 'fill' : 'duotone'}
            style={{ color: isWarm ? 'var(--accent-highlight)' : 'var(--text-muted)' }}
          />
          <span className="font-mono-tabular leading-none">{displayNum}</span>
          {showDot && (
            <span
              aria-hidden="true"
              className="absolute right-1 top-1 h-2 w-2 rounded-full ring-2 ring-[var(--bg-surface)]"
              style={{ backgroundColor: hasClaimableReward ? 'var(--semantic-correct)' : 'var(--accent-record)' }}
            />
          )}
        </button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          sideOffset={6}
          className="radix-pop-content z-50 rounded-xl px-2.5 py-1.5 text-[11.5px] font-medium"
          style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
        >
          {tooltipParts.join(' · ')}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
};

export const StudioHeader: React.FC<StudioHeaderProps> = ({
  locale,
  tab,
  micPermission,
  currentIndex,
  totalUnits,
  dailyCount,
  streakDays,
  pointsBalance,
  checkedInToday,
  hasClaimableReward,
  comboStreak,
  onSelectTab,
  onExitSession,
  onOpenCheckin,
  onOpenSettings,
}) => {
  const navTabs: ReadonlyArray<{ id: MainTab; label: string }> = [
    { id: 'practice', label: t(locale, 'tabPractice') },
    { id: 'queue', label: t(locale, 'tabQueue') },
    { id: 'vault', label: t(locale, 'tabVault') },
  ];
  const showProgressCapsule = tab === 'practice' && totalUnits > 0;
  const micNeedsAttention = micPermission === 'prompt' || micPermission === 'denied';

  return (
    <header
      className="flex h-[52px] shrink-0 items-center justify-between gap-1.5 px-3"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      {showProgressCapsule ? (
        <div className="flex shrink-0 items-center gap-1.5">
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button
                type="button"
                data-sfx="back"
                onClick={onExitSession}
                aria-label={t(locale, 'backToHome')}
                className="tactile-btn hover-surface inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                  boxShadow: 'var(--shadow-card)',
                }}
              >
                <ArrowLeft className="h-4 w-4" weight="bold" />
              </button>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                sideOffset={6}
                className="radix-pop-content z-50 rounded-xl px-2.5 py-1.5 text-[11.5px] font-medium"
                style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
              >
                {t(locale, 'backToHome')}
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
          <ProgressCapsule
            locale={locale}
            currentIndex={currentIndex}
            totalUnits={totalUnits}
            onOpenQueue={() => onSelectTab('queue')}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onSelectTab('practice')}
          className="tactile-btn flex shrink-0 items-center gap-2 rounded-full pr-1"
          aria-label="Shadolo"
        >
          <ShadoloBrandMark size="sm" />
          <span className="text-[14.5px] font-extrabold tracking-tight">Shadolo</span>
        </button>
      )}

      <nav
        aria-label="Workspace sections"
        className="inline-flex rounded-full p-0.5 text-[11.5px] font-semibold"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        {navTabs.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className="tactile-btn rounded-full px-2.5 py-1 whitespace-nowrap"
              style={{
                backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                boxShadow: active ? 'var(--shadow-card)' : 'none',
              }}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="flex shrink-0 items-center gap-1.5">
        <DailyFlamePill
          locale={locale}
          dailyCount={dailyCount}
          streakDays={streakDays}
          pointsBalance={pointsBalance}
          checkedInToday={checkedInToday}
          hasClaimableReward={hasClaimableReward}
          comboStreak={comboStreak}
          onOpenCheckin={onOpenCheckin}
        />

        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              data-sfx="soft"
              onClick={onOpenSettings}
              aria-label={t(locale, 'openSettings')}
              className="tactile-btn hover-surface relative inline-flex h-8 w-8 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
                boxShadow: 'var(--shadow-card)',
              }}
            >
              <GearSix className="h-[18px] w-[18px]" weight="duotone" />
              {micNeedsAttention && (
                <span
                  aria-hidden="true"
                  className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-[var(--bg-surface)]"
                  style={{ backgroundColor: 'var(--accent-highlight)' }}
                />
              )}
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              sideOffset={6}
              className="radix-pop-content z-50 rounded-xl px-2.5 py-1.5 text-[11.5px] font-medium"
              style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
            >
              {t(locale, 'openSettings')}
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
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
      className="mx-3 mb-2 flex shrink-0 items-center justify-between gap-2.5 rounded-2xl border px-3 py-2.5"
      style={{
        backgroundColor: 'var(--accent-highlight-soft)',
        borderColor: 'var(--accent-highlight)',
      }}
    >
      <div className="flex min-w-0 items-start gap-2">
        <span
          className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl"
          style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--accent-highlight-ink)' }}
        >
          <Microphone className="h-4 w-4" weight="duotone" />
        </span>
        <div className="min-w-0">
          <div className="truncate text-[12px] font-bold">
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
        className="q-button-highlight shrink-0 px-3 py-1.5 text-[11.5px]"
      >
        {t(locale, 'micSetupBtn')}
      </button>
    </div>
  );
};
