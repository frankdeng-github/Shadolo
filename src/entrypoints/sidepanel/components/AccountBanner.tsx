import React from 'react';
import { Cloud, CloudOff, Crown, LogOut, RefreshCw, Sparkles, X } from 'lucide-react';
import type { CloudAuthState, EntitlementSnapshot, UiLocale } from '../../../core/types';
import {
  computeQuotaRatios,
  computeTrialDaysLeft,
  hasActiveCloudPlan,
  isSignedIn,
} from '../../../cloud/auth';

export interface AccountBannerProps {
  locale: UiLocale;
  auth: CloudAuthState;
  dismissed: boolean;
  onDismiss: () => void;
  onOpenPaywall: () => void;
}

function resolveBannerHeadline(
  isEn: boolean,
  ent: EntitlementSnapshot,
  active: boolean,
  isExhausted: boolean,
  daysLeft: number,
  maxPct: number,
): string {
  if (!active) {
    return isEn
      ? 'Free Mode active · Upgrade for HD Cloud TTS & ASR'
      : '试用已结束 · 当前为免费模式，升级恢复高清云端语音';
  }
  if (isExhausted) {
    return isEn
      ? 'Cloud quota reached · Fallback to browser voice'
      : '本期云端额度已用尽 · 已自动切回浏览器免费语音';
  }
  if (ent.plan === 'trial' && daysLeft <= 2) {
    return isEn
      ? `${daysLeft}d left in 7-day Pro trial (no auto-charge)`
      : `7 天免费试用还剩 ${daysLeft} 天（到期不自动扣费）`;
  }
  return isEn ? `Cloud quota ${maxPct}% used` : `云端配额已用 ${maxPct}%`;
}

export const AccountBanner: React.FC<AccountBannerProps> = ({
  locale,
  auth,
  dismissed,
  onDismiss,
  onOpenPaywall,
}) => {
  if (dismissed || !isSignedIn(auth) || !auth.entitlement) return null;

  const isEn = locale === 'en';
  const ent = auth.entitlement;
  const daysLeft = computeTrialDaysLeft(ent);
  const { ttsPct, asrPct, isLow, isExhausted } = computeQuotaRatios(ent);
  const active = hasActiveCloudPlan(ent);

  const shouldShow = !active || isExhausted || isLow || (ent.plan === 'trial' && daysLeft <= 2);
  if (!shouldShow) return null;

  const urgent = !active || isExhausted;
  const headline = resolveBannerHeadline(isEn, ent, active, isExhausted, daysLeft, Math.max(ttsPct, asrPct));

  return (
    <div
      className="flex shrink-0 items-center justify-between gap-2 border-b px-3.5 py-2"
      style={{
        backgroundColor: urgent ? 'var(--semantic-close-soft)' : 'var(--accent-source-soft)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] font-medium">
        <Crown
          className="h-3.5 w-3.5 shrink-0"
          style={{ color: urgent ? 'var(--semantic-close)' : 'var(--accent-source)' }}
        />
        <span className="truncate">{headline}</span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onOpenPaywall}
          className="tactile-btn rounded-md px-2 py-1 text-[11px] font-semibold text-white"
          style={{ backgroundColor: 'var(--accent-source)' }}
        >
          {isEn ? 'Upgrade' : '升级 / 兑换'}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={isEn ? 'Dismiss notice' : '暂时关闭提示'}
          className="tactile-btn hover-surface inline-flex h-6 w-6 items-center justify-center rounded-md"
          style={{ color: 'var(--text-secondary)' }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

export interface AccountSettingsCardProps {
  locale: UiLocale;
  auth: CloudAuthState;
  syncing: boolean;
  onOpenSignIn: () => void;
  onOpenPaywall: () => void;
  onSyncNow: () => void;
  onSignOut: () => void;
}

function resolvePlanBadge(ent: EntitlementSnapshot | null, isEn: boolean, daysLeft: number): string {
  switch (ent?.plan) {
    case 'pro_annual':
      return isEn ? 'PRO ANNUAL' : '年度 PRO';
    case 'pro_monthly':
      return isEn ? 'PRO MONTHLY' : '月度 PRO';
    case 'trial':
      return isEn ? `TRIAL · ${daysLeft}D LEFT` : `7天试用 · 剩 ${daysLeft} 天`;
    default:
      return isEn ? 'FREE' : '免费版';
  }
}

const QuotaProgressRow: React.FC<{
  label: string;
  valueLabel: string;
  pct: number;
  normalColor: string;
}> = ({ label, valueLabel, pct, normalColor }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <span className="font-mono-tabular font-medium">{valueLabel}</span>
    </div>
    <div className="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--border-subtle)' }}>
      <div
        className="countdown-bar-fill h-full w-full rounded-full"
        style={{
          transform: `scaleX(${Math.max(0.02, pct / 100)})`,
          backgroundColor: pct >= 90 ? 'var(--semantic-close)' : normalColor,
        }}
      />
    </div>
  </div>
);

const OfflineAccountCard: React.FC<{
  isEn: boolean;
  onOpenSignIn: () => void;
  onOpenPaywall: () => void;
}> = ({ isEn, onOpenSignIn, onOpenPaywall }) => (
  <section
    className="space-y-2.5 rounded-xl border p-3.5"
    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
  >
    <div className="space-y-0.5">
      <div className="flex items-center gap-1.5 text-[13px] font-semibold">
        <CloudOff className="h-4 w-4" style={{ color: 'var(--text-secondary)' }} />
        <span>{isEn ? 'Offline Free Mode' : '未登录 · 本地离线模式'}</span>
      </div>
      <p className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
        {isEn
          ? 'Sign in to claim your 7-day Pro trial (no card) and sync Vault & mistakes across devices.'
          : '登录即领 7 天免绑卡 Pro 试用（高清语音 + 云端评分 + 跨设备同步）'}
      </p>
    </div>
    <div className="flex gap-2">
      <button
        type="button"
        onClick={onOpenSignIn}
        className="tactile-btn inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg text-[12px] font-semibold text-white"
        style={{ backgroundColor: 'var(--accent-source)' }}
      >
        <Sparkles className="h-3.5 w-3.5" />
        <span>{isEn ? 'Sign In & Start 7-Day Trial' : '登录并开启 7 天试用'}</span>
      </button>
      <button
        type="button"
        onClick={onOpenPaywall}
        className="tactile-btn hover-surface inline-flex h-9 items-center justify-center rounded-lg border px-3 text-[12px] font-medium"
        style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
      >
        {isEn ? 'Plans' : '查看方案'}
      </button>
    </div>
  </section>
);

export const AccountSettingsCard: React.FC<AccountSettingsCardProps> = ({
  locale,
  auth,
  syncing,
  onOpenSignIn,
  onOpenPaywall,
  onSyncNow,
  onSignOut,
}) => {
  const isEn = locale === 'en';
  if (!isSignedIn(auth) || !auth.profile) {
    return (
      <OfflineAccountCard isEn={isEn} onOpenSignIn={onOpenSignIn} onOpenPaywall={onOpenPaywall} />
    );
  }

  const ent = auth.entitlement;
  const { ttsPct, asrPct } = computeQuotaRatios(ent);
  const daysLeft = computeTrialDaysLeft(ent);
  const planBadge = resolvePlanBadge(ent, isEn, daysLeft);
  const isPro = Boolean(ent?.plan?.startsWith('pro'));
  const asrUsedMin = Math.round(((ent?.asrSecondsUsed ?? 0) / 60) * 10) / 10;
  const asrLimitMin = Math.round((ent?.asrSecondsLimit ?? 0) / 60);

  return (
    <section
      className="space-y-3 rounded-xl border p-3.5"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Cloud className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-source)' }} />
            <span className="truncate text-[13px] font-semibold">{auth.profile.email}</span>
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <span
              className="font-mono-tabular rounded px-1.5 py-0.5 text-[10px] font-semibold"
              style={{
                backgroundColor: ent?.plan === 'free' ? 'var(--bg-subtle)' : 'var(--accent-source-soft)',
                color: ent?.plan === 'free' ? 'var(--text-secondary)' : 'var(--accent-source)',
              }}
            >
              {planBadge}
            </span>
            {auth.lastSyncAtMs > 0 && (
              <span className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                {isEn ? 'Synced' : '已同步'}{' '}
                {new Date(auth.lastSyncAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          aria-label={isEn ? 'Sign out' : '退出登录'}
          className="tactile-btn hover-surface inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
          style={{ color: 'var(--text-secondary)' }}
        >
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </div>

      {ent && ent.plan !== 'free' && (
        <div className="space-y-2 rounded-lg p-2.5" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <QuotaProgressRow
            label={isEn ? 'Cloud TTS' : '云端发音 TTS'}
            valueLabel={`${ent.ttsCharsUsed.toLocaleString()} / ${ent.ttsCharsLimit.toLocaleString()} ${isEn ? 'chars' : '字'}`}
            pct={ttsPct}
            normalColor="var(--accent-source)"
          />
          <QuotaProgressRow
            label={isEn ? 'Cloud ASR' : '云端跟读评分 ASR'}
            valueLabel={`${asrUsedMin} / ${asrLimitMin} ${isEn ? 'min' : '分钟'}`}
            pct={asrPct}
            normalColor="var(--semantic-correct)"
          />
        </div>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onOpenPaywall}
          className="tactile-btn inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-[12px] font-semibold text-white"
          style={{ backgroundColor: 'var(--accent-source)' }}
        >
          <Crown className="h-3.5 w-3.5" />
          <span>{isPro ? (isEn ? 'Manage / Redeem' : '续费 / 兑换码') : isEn ? 'Upgrade Pro' : '升级 Pro / 兑换码'}</span>
        </button>
        <button
          type="button"
          disabled={syncing}
          onClick={onSyncNow}
          className="tactile-btn hover-surface inline-flex h-8 items-center justify-center gap-1 rounded-lg border px-2.5 text-[11.5px] font-medium disabled:opacity-50"
          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          <span>{isEn ? 'Sync' : '同步'}</span>
        </button>
      </div>
    </section>
  );
};
