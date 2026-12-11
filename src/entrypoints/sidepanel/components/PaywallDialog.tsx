import React, { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  CheckCircle,
  CircleNotch,
  Key,
  Sparkle,
  Waveform,
  X,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import type { CloudAuthState, EntitlementSnapshot, UiLocale } from '../../../core/types';
import { computeAnnualSavingsPct, shouldShowTrialTimeline } from '../../../cloud/auth';
import { defaultCloudClient, type ShadoloCloudClient } from '../../../cloud/client';

export interface PaywallDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: UiLocale;
  auth: CloudAuthState;
  savedCardCount: number;
  mistakeWordCount: number;
  cloudClient?: ShadoloCloudClient;
  onRequestSignIn: () => void;
  onEntitlementUpdated: (entitlement: EntitlementSnapshot) => void;
}

type PlanChoice = 'annual' | 'monthly';

const PLAN_PRICING = {
  annual: { cny: 288, usd: 39.99 },
  monthly: { cny: 49, usd: 6.99 },
};

const TrialOrVaultCard: React.FC<{
  showTimeline: boolean;
  isEn: boolean;
  savedCardCount: number;
  mistakeWordCount: number;
}> = ({ showTimeline, isEn, savedCardCount, mistakeWordCount }) => {
  if (!showTimeline) {
    return (
      <section className="q-card flex items-center justify-between p-3.5">
        <div className="space-y-0.5">
          <div className="text-[12.5px] font-bold">
            {isEn ? 'Your local Vault stays yours forever' : '你的本地错词本与难句永久保留'}
          </div>
          <div className="font-mono-tabular text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            {isEn
              ? `${savedCardCount} saved cards · ${mistakeWordCount} active mistakes`
              : `已积累 ${savedCardCount} 张难句卡 · ${mistakeWordCount} 个活跃错词`}
          </div>
        </div>
        <Sparkle className="h-5 w-5 shrink-0" weight="duotone" style={{ color: 'var(--accent-highlight)' }} />
      </section>
    );
  }

  const steps = [
    {
      dot: 'var(--accent-primary)',
      day: isEn ? 'Today' : '今天',
      desc: isEn
        ? 'Unlock HD US/UK TTS, cloud ASR scoring & cross-device sync'
        : '解锁高清美/英音 TTS、精准云端评分与跨设备同步',
    },
    {
      dot: 'var(--accent-highlight)',
      day: isEn ? 'Day 5' : '第 5 天',
      desc: isEn ? 'Email reminder before trial ends' : '邮件提醒试用即将结束',
    },
    {
      dot: 'var(--semantic-correct)',
      day: isEn ? 'Day 7' : '第 7 天',
      desc: isEn
        ? 'Returns to Free automatically — zero automatic charge'
        : '未升级自动回落免费版，零意外扣费',
    },
  ];

  return (
    <section className="q-card space-y-2.5 p-3.5">
      <div className="flex items-center justify-between text-[12px]">
        <span className="font-bold">{isEn ? 'How your 7-day free trial works' : '7 天透明试用路径'}</span>
        <span
          className="font-mono-tabular rounded-full px-2 py-0.5 text-[10.5px] font-bold"
          style={{ backgroundColor: 'var(--semantic-correct-soft)', color: 'var(--semantic-correct)' }}
        >
          {isEn ? '$0 surprise' : '0 隐形扣费'}
        </span>
      </div>
      <div className="space-y-2.5 text-[12px]">
        {steps.map((s) => (
          <div key={s.day} className="flex items-start gap-2.5">
            <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.dot }} />
            <span>
              <strong>{s.day}</strong> · {s.desc}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
};

interface PlanCardConfig {
  id: PlanChoice;
  badge?: string;
  title: string;
  price: string;
  unit: string;
  footer: string;
}

const PlanOptionCard: React.FC<{
  config: PlanCardConfig;
  selected: boolean;
  onSelect: (plan: PlanChoice) => void;
}> = ({ config, selected, onSelect }) => (
  <button
    type="button"
    onClick={() => onSelect(config.id)}
    className={`tactile-btn relative flex flex-col justify-between p-3.5 text-left ${
      selected ? 'q-card-focus' : 'q-card'
    }`}
  >
    {config.badge && (
      <span
        className="font-mono-tabular absolute -top-2.5 left-3 rounded-full px-2.5 py-0.5 text-[10px] font-bold text-white"
        style={{ backgroundColor: 'var(--accent-primary)' }}
      >
        {config.badge}
      </span>
    )}
    <div className="pt-1 text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
      {config.title}
    </div>
    <div className="font-mono-tabular my-2 text-[22px] font-extrabold tracking-tight">
      {config.price}
      <span className="ml-1 text-[12px] font-normal" style={{ color: 'var(--text-secondary)' }}>
        {config.unit}
      </span>
    </div>
    <div
      className="font-mono-tabular border-t pt-2 text-[11px]"
      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
    >
      {config.footer}
    </div>
  </button>
);

const PlanComparisonCards: React.FC<{
  selectedPlan: PlanChoice;
  isEn: boolean;
  savingsPct: number;
  onSelect: (plan: PlanChoice) => void;
}> = ({ selectedPlan, isEn, savingsPct, onSelect }) => {
  const plans: PlanCardConfig[] = [
    {
      id: 'annual',
      badge: isEn ? `Save ${savingsPct}% · Best` : `省 ${savingsPct}% · 最推荐`,
      title: isEn ? 'Annual Pro' : '年度 Pro',
      price: isEn ? `$${PLAN_PRICING.annual.usd}` : `¥${PLAN_PRICING.annual.cny}`,
      unit: isEn ? '/ yr' : '/ 年',
      footer: isEn ? '¥288/yr · $0.11/day' : `$${PLAN_PRICING.annual.usd}/yr · 折合 ¥0.79/天`,
    },
    {
      id: 'monthly',
      title: isEn ? 'Monthly Pro' : '月度 Pro',
      price: isEn ? `$${PLAN_PRICING.monthly.usd}` : `¥${PLAN_PRICING.monthly.cny}`,
      unit: isEn ? '/ mo' : '/ 月',
      footer: isEn ? '¥49/mo · Cancel anytime' : `$${PLAN_PRICING.monthly.usd}/mo · 随时取消`,
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-2.5 pt-1">
      {plans.map((config) => (
        <PlanOptionCard
          key={config.id}
          config={config}
          selected={selectedPlan === config.id}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
};

const RedeemCodeDrawer: React.FC<{
  isEn: boolean;
  redeemCode: string;
  redeeming: boolean;
  onChangeCode: (v: string) => void;
  onSubmit: () => void;
}> = ({ isEn, redeemCode, redeeming, onChangeCode, onSubmit }) => (
  <section className="q-card-focus space-y-2.5 p-3.5" style={{ borderWidth: '1.5px' }}>
    <div className="flex items-center gap-1.5 text-[12px] font-bold">
      <Key className="h-4 w-4" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />
      <span>{isEn ? 'Activate with Redeem Code' : '输入兑换码立即激活 Pro'}</span>
    </div>
    <div className="flex gap-2">
      <input
        type="text"
        value={redeemCode}
        onChange={(e) => onChangeCode(e.target.value.toUpperCase())}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !redeeming) onSubmit();
        }}
        placeholder="SHADOLO-PRO-XXXX"
        className="font-code h-10 min-w-0 flex-1 rounded-xl border px-3 text-[12.5px] uppercase outline-none focus:border-[var(--accent-primary)]"
        style={{
          borderColor: 'var(--border-strong)',
          backgroundColor: 'var(--bg-canvas)',
          color: 'var(--text-primary)',
        }}
      />
      <button
        type="button"
        disabled={redeeming || redeemCode.trim().length < 4}
        onClick={onSubmit}
        className="q-button inline-flex h-10 shrink-0 items-center justify-center px-3.5 text-[12px] disabled:opacity-50"
      >
        {redeeming ? <CircleNotch className="h-4 w-4 animate-spin" weight="bold" /> : isEn ? 'Redeem' : '激活'}
      </button>
    </div>
  </section>
);

function formatCheckoutCta(selectedPlan: PlanChoice, isEn: boolean): string {
  if (selectedPlan === 'annual') {
    return isEn
      ? `Upgrade Annual Pro · $${PLAN_PRICING.annual.usd}/yr`
      : `升级年度 Pro · ¥${PLAN_PRICING.annual.cny}/年`;
  }
  return isEn
    ? `Upgrade Monthly Pro · $${PLAN_PRICING.monthly.usd}/mo`
    : `升级月度 Pro · ¥${PLAN_PRICING.monthly.cny}/月`;
}

const PaywallHeader: React.FC<{ isEn: boolean }> = ({ isEn }) => (
  <div
    className="flex h-[52px] shrink-0 items-center justify-between border-b px-4"
    style={{ borderColor: 'var(--border-subtle)' }}
  >
    <div className="flex items-center gap-2">
      <span
        className="inline-flex h-7 w-7 items-center justify-center rounded-xl text-white"
        style={{
          backgroundColor: 'var(--accent-primary)',
          boxShadow: '0 2px 0 var(--accent-primary-shade)',
        }}
      >
        <Waveform className="h-4 w-4" weight="bold" />
      </span>
      <Dialog.Title className="flex items-center gap-1.5 text-[14.5px] font-extrabold tracking-tight">
        <span>Shadolo</span>
        <span
          className="rounded-full px-2 py-0.5 text-[10px] font-bold"
          style={{ backgroundColor: 'var(--accent-highlight-soft)', color: 'var(--accent-highlight-ink)' }}
        >
          PRO
        </span>
      </Dialog.Title>
    </div>
    <Dialog.Close asChild>
      <button
        type="button"
        aria-label={isEn ? 'Close paywall' : '关闭付费墙'}
        className="tactile-btn hover-surface inline-flex h-8 w-8 items-center justify-center rounded-full"
        style={{ color: 'var(--text-secondary)' }}
      >
        <X className="h-4 w-4" weight="bold" />
      </button>
    </Dialog.Close>
  </div>
);

const PaywallPerksList: React.FC<{ isEn: boolean }> = ({ isEn }) => {
  const perks = [
    isEn ? '200,000 chars/mo Azure & Chirp 3 studio TTS' : '每月 200,000 字符 Azure / Chirp 3 影院级发音',
    isEn ? '10 hours/mo ultra-fast cloud ASR word scoring' : '每月 10 小时毫秒级云端 ASR 逐词打分',
    isEn ? 'Cross-device sync for Vault cards, mistakes & progress' : '收藏卡、错词本与练习进度全设备云同步',
  ];
  return (
    <section className="q-card space-y-2.5 p-3.5 text-[12.5px]">
      {perks.map((line) => (
        <div key={line} className="flex items-start gap-2">
          <CheckCircle
            className="mt-0.5 h-4 w-4 shrink-0"
            weight="duotone"
            style={{ color: 'var(--semantic-correct)' }}
          />
          <span>{line}</span>
        </div>
      ))}
    </section>
  );
};

const PaywallFooter: React.FC<{
  selectedPlan: PlanChoice;
  isEn: boolean;
  onCheckout: () => void;
  onToggleRedeem: () => void;
  onRestore: () => void;
}> = ({ selectedPlan, isEn, onCheckout, onToggleRedeem, onRestore }) => (
  <div
    className="shrink-0 space-y-2.5 border-t px-4 py-3.5"
    style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
  >
    <button
      type="button"
      onClick={onCheckout}
      className="q-button font-mono-tabular inline-flex h-12 w-full items-center justify-center text-[14px]"
    >
      {formatCheckoutCta(selectedPlan, isEn)}
    </button>
    <div className="flex items-center justify-center gap-3 text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
      <button type="button" onClick={onToggleRedeem} className="tactile-btn hover:underline">
        {isEn ? 'Redeem Code' : '使用兑换码激活'}
      </button>
      <span aria-hidden="true">·</span>
      <button type="button" onClick={onRestore} className="tactile-btn hover:underline">
        {isEn ? 'Restore' : '恢复购买'}
      </button>
    </div>
    <p className="text-center text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
      {isEn
        ? 'Cancel anytime in Account · Core YouTube/Bilibili/Netflix shadowing stays free forever'
        : '随时可在账号页取消 · YouTube/B站/Netflix 基础跟读永久免费'}
    </p>
  </div>
);

function usePaywallActions(params: {
  isEn: boolean;
  auth: CloudAuthState;
  cloudClient: ShadoloCloudClient;
  onOpenChange: (open: boolean) => void;
  onRequestSignIn: () => void;
  onEntitlementUpdated: (entitlement: EntitlementSnapshot) => void;
}) {
  const { isEn, auth, cloudClient, onOpenChange, onRequestSignIn, onEntitlementUpdated } = params;
  const [selectedPlan, setSelectedPlan] = useState<PlanChoice>('annual');
  const [redeemMode, setRedeemMode] = useState(false);
  const [redeemCode, setRedeemCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);

  const requireSignedIn = (): boolean => {
    if (auth.profile) return true;
    onOpenChange(false);
    onRequestSignIn();
    return false;
  };

  const handleCheckout = () => {
    if (!requireSignedIn()) return;
    toast.info(
      isEn
        ? 'Online subscription checkout launches in Stage 2. You can activate Pro immediately with a Redeem Code below.'
        : '在线自动订阅收银台正在接入中，当前可直接点击下方「使用兑换码激活」立即解锁 Pro',
    );
    setRedeemMode(true);
  };

  const handleRedeem = async () => {
    if (!requireSignedIn()) return;
    const clean = redeemCode.trim();
    if (clean.length < 4) {
      toast.error(isEn ? 'Please enter a valid redeem code.' : '请输入有效的兑换码');
      return;
    }
    setRedeeming(true);
    try {
      onEntitlementUpdated(await cloudClient.redeemCode(clean));
      toast.success(isEn ? 'Shadolo Pro activated!' : '兑换成功！Shadolo Pro 已激活');
      setRedeemCode('');
      setRedeemMode(false);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '兑换失败，请核对兑换码');
    } finally {
      setRedeeming(false);
    }
  };

  const handleRestore = async () => {
    if (!requireSignedIn()) return;
    try {
      const me = await cloudClient.fetchMe();
      onEntitlementUpdated(me.entitlement);
      toast.success(isEn ? 'Account entitlements synced.' : '已同步最新账号权益');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '同步失败，请稍后重试');
    }
  };

  return {
    selectedPlan, setSelectedPlan, redeemMode, setRedeemMode, redeemCode, setRedeemCode,
    redeeming, handleCheckout, handleRedeem, handleRestore,
  };
}

export const PaywallDialog: React.FC<PaywallDialogProps> = ({
  open,
  onOpenChange,
  locale,
  auth,
  savedCardCount,
  mistakeWordCount,
  cloudClient = defaultCloudClient,
  onRequestSignIn,
  onEntitlementUpdated,
}) => {
  const isEn = locale === 'en';
  const showTimeline = shouldShowTrialTimeline(auth);
  const savingsPct = useMemo(
    () =>
      isEn
        ? computeAnnualSavingsPct(PLAN_PRICING.monthly.usd, PLAN_PRICING.annual.usd)
        : computeAnnualSavingsPct(PLAN_PRICING.monthly.cny, PLAN_PRICING.annual.cny),
    [isEn],
  );
  const actions = usePaywallActions({
    isEn,
    auth,
    cloudClient,
    onOpenChange,
    onRequestSignIn,
    onEntitlementUpdated,
  });

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 backdrop-blur-[2px]" style={{ backgroundColor: 'rgba(15, 23, 23, 0.45)' }} />
        <Dialog.Content
          aria-describedby={undefined}
          className="radix-pop-content fixed inset-x-2.5 inset-y-2.5 z-50 mx-auto flex max-w-[410px] flex-col overflow-hidden rounded-3xl border outline-none"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        >
          <PaywallHeader isEn={isEn} />
          <div className="studio-scroll flex-1 space-y-3.5 overflow-y-auto px-4 py-4">
            <div className="space-y-1">
              <h2 className="text-[19px] font-extrabold leading-snug tracking-tight">
                {isEn ? 'Upgrade to Shadolo Pro for effortless shadowing' : '升级 Shadolo Pro，轻松开口练地道跟读'}
              </h2>
              <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                {isEn
                  ? 'Transparent billing · Cards, Alipay, WeChat Pay & Redeem Codes'
                  : '透明计费，支持信用卡、支付宝、微信支付及兑换码'}
              </p>
            </div>
            <TrialOrVaultCard
              showTimeline={showTimeline}
              isEn={isEn}
              savedCardCount={savedCardCount}
              mistakeWordCount={mistakeWordCount}
            />
            <PlanComparisonCards
              selectedPlan={actions.selectedPlan}
              isEn={isEn}
              savingsPct={savingsPct}
              onSelect={actions.setSelectedPlan}
            />
            <PaywallPerksList isEn={isEn} />
            {actions.redeemMode && (
              <RedeemCodeDrawer
                isEn={isEn}
                redeemCode={actions.redeemCode}
                redeeming={actions.redeeming}
                onChangeCode={actions.setRedeemCode}
                onSubmit={() => void actions.handleRedeem()}
              />
            )}
          </div>
          <PaywallFooter
            selectedPlan={actions.selectedPlan}
            isEn={isEn}
            onCheckout={actions.handleCheckout}
            onToggleRedeem={() => actions.setRedeemMode((prev) => !prev)}
            onRestore={() => void actions.handleRestore()}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
