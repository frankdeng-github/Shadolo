import React from 'react';
import {
  ArrowsClockwise,
  Cloud,
  CloudSlash,
  Crown,
  SignOut,
  Sparkle,
  X,
} from '@phosphor-icons/react';
import type {
  CloudAuthState,
  CloudRuntimeConfig,
  EntitlementSnapshot,
  UiLocale,
} from '../../../core/types';
import {
  computeQuotaRatios,
  computeTrialDaysLeft,
  hasActiveCloudPlan,
  isSignedIn,
} from '../../../cloud/auth';

export interface AccountBannerProps {
  locale: UiLocale;
  auth: CloudAuthState;
  runtimeConfig?: CloudRuntimeConfig;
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
  runtimeConfig,
  dismissed,
  onDismiss,
  onOpenPaywall,
}) => {
  if (dismissed) return null;
  const billingEnabled = runtimeConfig?.billingEnabled ?? false;
  const noticeBanner = runtimeConfig?.noticeBanner?.trim() || '';

  if (noticeBanner && (!billingEnabled || !isSignedIn(auth))) {
    return (
      <div
        className="mx-3 mb-2 flex shrink-0 items-center justify-between gap-2 rounded-2xl border px-3 py-2"
        style={{
          backgroundColor: 'var(--accent-primary-soft)',
          borderColor: 'var(--accent-primary)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] font-semibold">
          <Sparkle
            className="h-4 w-4 shrink-0"
            weight="duotone"
            style={{ color: 'var(--accent-primary-ink)' }}
          />
          <span className="truncate" title={noticeBanner}>{noticeBanner}</span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={locale === 'en' ? 'Dismiss notice' : '暂时关闭提示'}
          className="tactile-btn hover-surface inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
          style={{ color: 'var(--text-secondary)' }}
        >
          <X className="h-3.5 w-3.5" weight="bold" />
        </button>
      </div>
    );
  }

  if (!isSignedIn(auth) || !auth.entitlement) return null;

  const isEn = locale === 'en';
  const ent = auth.entitlement;

  if (!billingEnabled) {
    const ttsLimit = Math.max(ent.ttsCharsLimit, runtimeConfig?.freeTtsCharsLimit ?? 0);
    const asrLimit = Math.max(ent.asrSecondsLimit, runtimeConfig?.freeAsrSecondsLimit ?? 0);
    const ttsFull = ttsLimit > 0 && ent.ttsCharsUsed >= ttsLimit;
    const asrFull = asrLimit > 0 && ent.asrSecondsUsed >= asrLimit;
    if (!ttsFull && !asrFull) return null;
    return (
      <div
        className="mx-3 mb-2 flex shrink-0 items-center justify-between gap-2 rounded-2xl border px-3 py-2"
        style={{
          backgroundColor: 'var(--accent-highlight-soft)',
          borderColor: 'var(--accent-highlight)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] font-semibold">
          <Sparkle
            className="h-4 w-4 shrink-0"
            weight="duotone"
            style={{ color: 'var(--accent-highlight-ink)' }}
          />
          <span className="truncate">
            {isEn
              ? 'Free cloud quota reached · Switched to browser voice'
              : '本期免费云端配额已用尽 · 已自动切回浏览器免费语音'}
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={isEn ? 'Dismiss notice' : '暂时关闭提示'}
          className="tactile-btn hover-surface inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
          style={{ color: 'var(--text-secondary)' }}
        >
          <X className="h-3.5 w-3.5" weight="bold" />
        </button>
      </div>
    );
  }

  const daysLeft = computeTrialDaysLeft(ent);
  const { ttsPct, asrPct, isLow, isExhausted } = computeQuotaRatios(ent);
  const active = hasActiveCloudPlan(ent);

  const shouldShow = !active || isExhausted || isLow || (ent.plan === 'trial' && daysLeft <= 2);
  if (!shouldShow) return null;

  const urgent = !active || isExhausted;
  const headline = resolveBannerHeadline(isEn, ent, active, isExhausted, daysLeft, Math.max(ttsPct, asrPct));

  return (
    <div
      className="mx-3 mb-2 flex shrink-0 items-center justify-between gap-2 rounded-2xl border px-3 py-2"
      style={{
        backgroundColor: urgent ? 'var(--accent-highlight-soft)' : 'var(--accent-primary-soft)',
        borderColor: urgent ? 'var(--accent-highlight)' : 'var(--accent-primary)',
      }}
    >
      <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] font-semibold">
        <Crown
          className="h-4 w-4 shrink-0"
          weight="duotone"
          style={{ color: urgent ? 'var(--accent-highlight-ink)' : 'var(--accent-primary-ink)' }}
        />
        <span className="truncate">{headline}</span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onOpenPaywall}
          className="q-button px-2.5 py-1 text-[11px]"
          style={{ borderRadius: '10px', boxShadow: '0 2px 0 var(--accent-primary-shade)' }}
        >
          {isEn ? 'Upgrade' : '升级'}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={isEn ? 'Dismiss notice' : '暂时关闭提示'}
          className="tactile-btn hover-surface inline-flex h-6 w-6 items-center justify-center rounded-full"
          style={{ color: 'var(--text-secondary)' }}
        >
          <X className="h-3.5 w-3.5" weight="bold" />
        </button>
      </div>
    </div>
  );
};

export interface AccountSettingsCardProps {
  locale: UiLocale;
  auth: CloudAuthState;
  runtimeConfig?: CloudRuntimeConfig;
  syncing: boolean;
  onOpenSignIn: () => void;
  onOpenPaywall: () => void;
  onSyncNow: () => void;
  onSignOut: () => void;
}

function resolvePlanBadge(
  ent: EntitlementSnapshot | null,
  isEn: boolean,
  daysLeft: number,
  billingEnabled: boolean,
): string {
  if (!billingEnabled && !ent?.plan?.startsWith('pro')) {
    return isEn ? 'Free Beta' : '公测免费';
  }
  switch (ent?.plan) {
    case 'pro_annual':
      return isEn ? 'Pro Annual' : '年度 Pro';
    case 'pro_monthly':
      return isEn ? 'Pro Monthly' : '月度 Pro';
    case 'trial':
      return isEn ? `Trial · ${daysLeft}d left` : `7天试用 · 剩 ${daysLeft} 天`;
    default:
      return isEn ? 'Free' : '免费版';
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
      <span className="font-mono-tabular font-semibold">{valueLabel}</span>
    </div>
    <div className="h-2 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-surface)' }}>
      <div
        className="countdown-bar-fill h-full w-full rounded-full"
        style={{
          transform: `scaleX(${Math.max(0.03, pct / 100)})`,
          backgroundColor: pct >= 90 ? 'var(--accent-highlight)' : normalColor,
        }}
      />
    </div>
  </div>
);

const OfflineAccountCard: React.FC<{
  isEn: boolean;
  billingEnabled: boolean;
  onOpenSignIn: () => void;
  onOpenPaywall: () => void;
}> = ({ isEn, billingEnabled, onOpenSignIn, onOpenPaywall }) => (
  <section className="q-card space-y-3 p-3.5">
    <div className="space-y-1">
      <div className="flex items-center gap-1.5 text-[13px] font-bold">
        <CloudSlash className="h-4 w-4" weight="duotone" style={{ color: 'var(--text-secondary)' }} />
        <span>{isEn ? 'Offline Free Mode' : '未登录 · 本地离线模式'}</span>
      </div>
      <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        {billingEnabled
          ? isEn
            ? 'Sign in to claim your 7-day Pro trial (no card) and sync Vault & mistakes across devices.'
            : '登录即领 7 天免绑卡 Pro 试用（高清语音 + 云端评分 + 跨设备同步）'
          : isEn
            ? 'Sign in to use free cloud TTS, cloud ASR scoring, and cross-device Vault sync.'
            : '免费公测开放中 · 登录即可免费使用云端高清发音、跟读评分与跨设备同步'}
      </p>
    </div>
    <div className="flex gap-2">
      <button
        type="button"
        onClick={onOpenSignIn}
        className="q-button inline-flex h-10 flex-1 items-center justify-center gap-1.5 px-3 text-[12px]"
      >
        <Sparkle className="h-4 w-4" weight="duotone" />
        <span>
          {billingEnabled
            ? isEn
              ? 'Sign In & Start 7-Day Trial'
              : '登录并开启 7 天试用'
            : isEn
              ? 'Sign In (Free Cloud)'
              : '登录开启免费云端服务'}
        </span>
      </button>
      {billingEnabled && (
        <button
          type="button"
          onClick={onOpenPaywall}
          className="q-button-soft inline-flex h-10 items-center justify-center px-3 text-[12px]"
        >
          {isEn ? 'Plans' : '查看方案'}
        </button>
      )}
    </div>
  </section>
);

const SignedInAccountHeader: React.FC<{
  email: string;
  plan: string | undefined;
  planBadge: string;
  lastSyncAtMs: number;
  isEn: boolean;
  onSignOut: () => void;
}> = ({ email, plan, planBadge, lastSyncAtMs, isEn, onSignOut }) => (
  <div className="flex items-start justify-between gap-2">
    <div className="min-w-0">
      <div className="flex items-center gap-1.5">
        <Cloud className="h-4 w-4 shrink-0" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />
        <span className="truncate text-[13px] font-bold">{email}</span>
      </div>
      <div className="mt-1 flex items-center gap-1.5">
        <span
          className="font-mono-tabular rounded-full px-2 py-0.5 text-[10px] font-bold"
          style={{
            backgroundColor: plan === 'free' ? 'var(--bg-subtle)' : 'var(--accent-primary-soft)',
            color: plan === 'free' ? 'var(--text-secondary)' : 'var(--accent-primary-ink)',
          }}
        >
          {planBadge}
        </span>
        {lastSyncAtMs > 0 && (
          <span className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            {isEn ? 'Synced' : '已同步'}{' '}
            {new Date(lastSyncAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        )}
      </div>
    </div>
    <button
      type="button"
      onClick={onSignOut}
      aria-label={isEn ? 'Sign out' : '退出登录'}
      className="tactile-btn hover-surface inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
      style={{ color: 'var(--text-secondary)' }}
    >
      <SignOut className="h-4 w-4" weight="duotone" />
    </button>
  </div>
);

const AccountQuotaBox: React.FC<{
  ttsCharsUsed: number;
  ttsCharsLimit: number;
  asrSecondsUsed: number;
  asrSecondsLimit: number;
  ttsPct: number;
  asrPct: number;
  isEn: boolean;
}> = ({ ttsCharsUsed, ttsCharsLimit, asrSecondsUsed, asrSecondsLimit, ttsPct, asrPct, isEn }) => {
  const asrUsedMin = Math.round((asrSecondsUsed / 60) * 10) / 10;
  const asrLimitMin = Math.round(asrSecondsLimit / 60);
  return (
    <div className="space-y-2.5 rounded-2xl p-3" style={{ backgroundColor: 'var(--bg-subtle)' }}>
      <QuotaProgressRow
        label={isEn ? 'Cloud TTS' : '云端发音 TTS'}
        valueLabel={`${ttsCharsUsed.toLocaleString()} / ${ttsCharsLimit.toLocaleString()} ${isEn ? 'chars' : '字'}`}
        pct={ttsPct}
        normalColor="var(--accent-primary)"
      />
      <QuotaProgressRow
        label={isEn ? 'Cloud ASR' : '云端跟读评分 ASR'}
        valueLabel={`${asrUsedMin} / ${asrLimitMin} ${isEn ? 'min' : '分钟'}`}
        pct={asrPct}
        normalColor="var(--semantic-correct)"
      />
    </div>
  );
};

export const AccountSettingsCard: React.FC<AccountSettingsCardProps> = ({
  locale,
  auth,
  runtimeConfig,
  syncing,
  onOpenSignIn,
  onOpenPaywall,
  onSyncNow,
  onSignOut,
}) => {
  const isEn = locale === 'en';
  const billingEnabled = runtimeConfig?.billingEnabled ?? false;
  if (!isSignedIn(auth) || !auth.profile) {
    return (
      <OfflineAccountCard
        isEn={isEn}
        billingEnabled={billingEnabled}
        onOpenSignIn={onOpenSignIn}
        onOpenPaywall={onOpenPaywall}
      />
    );
  }

  const rawEnt = auth.entitlement;
  const ent =
    rawEnt && !billingEnabled
      ? {
          ...rawEnt,
          ttsCharsLimit: Math.max(rawEnt.ttsCharsLimit, runtimeConfig?.freeTtsCharsLimit ?? 0),
          asrSecondsLimit: Math.max(rawEnt.asrSecondsLimit, runtimeConfig?.freeAsrSecondsLimit ?? 0),
        }
      : rawEnt;
  const { ttsPct, asrPct } = computeQuotaRatios(ent);
  const planBadge = resolvePlanBadge(ent, isEn, computeTrialDaysLeft(ent), billingEnabled);
  const isPro = Boolean(ent?.plan?.startsWith('pro'));
  const paywallLabel = isPro
    ? isEn ? 'Manage / Redeem' : '续费 / 兑换码'
    : isEn ? 'Upgrade Pro' : '升级 Pro / 兑换码';
  const showQuotaBox = Boolean(ent && (ent.plan !== 'free' || !billingEnabled));

  return (
    <section className="q-card space-y-3 p-3.5">
      <SignedInAccountHeader
        email={auth.profile.email}
        plan={billingEnabled ? ent?.plan : 'beta'}
        planBadge={planBadge}
        lastSyncAtMs={auth.lastSyncAtMs}
        isEn={isEn}
        onSignOut={onSignOut}
      />

      {showQuotaBox && ent && (
        <AccountQuotaBox
          ttsCharsUsed={ent.ttsCharsUsed}
          ttsCharsLimit={ent.ttsCharsLimit}
          asrSecondsUsed={ent.asrSecondsUsed}
          asrSecondsLimit={ent.asrSecondsLimit}
          ttsPct={ttsPct}
          asrPct={asrPct}
          isEn={isEn}
        />
      )}

      <div className="flex gap-2">
        {billingEnabled && (
          <button
            type="button"
            onClick={onOpenPaywall}
            className="q-button inline-flex h-9 flex-1 items-center justify-center gap-1.5 text-[12px]"
          >
            <Crown className="h-4 w-4" weight="duotone" />
            <span>{paywallLabel}</span>
          </button>
        )}
        <button
          type="button"
          disabled={syncing}
          onClick={onSyncNow}
          className={`q-button-soft inline-flex h-9 items-center justify-center gap-1 px-3 text-[11.5px] disabled:opacity-50 ${billingEnabled ? '' : 'flex-1'}`}
        >
          <ArrowsClockwise className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} weight="bold" />
          <span>{isEn ? (billingEnabled ? 'Sync' : 'Sync Cloud Vault') : billingEnabled ? '同步' : '立即云同步'}</span>
        </button>
      </div>
    </section>
  );
};
