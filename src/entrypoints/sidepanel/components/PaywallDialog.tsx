import React, { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Check, KeyRound, Loader2, Sparkles, Volume2, X } from 'lucide-react';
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
      <section
        className="flex items-center justify-between rounded-xl border p-3.5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="space-y-0.5">
          <div className="text-[12.5px] font-semibold">
            {isEn ? 'Your local Vault stays yours forever' : '你的本地错词本与难句永久保留'}
          </div>
          <div className="font-mono-tabular text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            {isEn
              ? `${savedCardCount} saved cards · ${mistakeWordCount} active mistakes`
              : `已积累 ${savedCardCount} 张难句卡 · ${mistakeWordCount} 个活跃错词`}
          </div>
        </div>
        <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-source)' }} />
      </section>
    );
  }

  const steps = [
    {
      dot: 'var(--accent-source)',
      day: isEn ? 'Today' : '今天',
      desc: isEn
        ? 'Unlock HD US/UK TTS, cloud ASR scoring & cross-device sync'
        : '解锁高清美/英音 TTS、精准云端评分与跨设备同步',
    },
    {
      dot: 'var(--semantic-close)',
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
    <section
      className="space-y-2.5 rounded-xl border p-3.5"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex items-center justify-between text-[11.5px]">
        <span className="font-semibold">{isEn ? 'How your 7-day free trial works' : '7 天透明试用路径'}</span>
        <span className="font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
          {isEn ? '$0 surprise charge' : '0 隐形扣费'}
        </span>
      </div>
      <div className="space-y-2.5 text-[12px]">
        {steps.map((s) => (
          <div key={s.day} className="flex items-start gap-2.5">
            <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.dot }} />
            <span>
              <strong>{s.day}</strong> · {s.desc}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
};

const PlanComparisonCards: React.FC<{
  selectedPlan: PlanChoice;
  isEn: boolean;
  savingsPct: number;
  onSelect: (plan: PlanChoice) => void;
}> = ({ selectedPlan, isEn, savingsPct, onSelect }) => (
  <div className="grid grid-cols-2 gap-2.5 pt-1">
    <button
      type="button"
      onClick={() => onSelect('annual')}
      className="tactile-btn relative flex flex-col justify-between rounded-xl border p-3 text-left"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: selectedPlan === 'annual' ? 'var(--accent-source)' : 'var(--border-subtle)',
        borderWidth: selectedPlan === 'annual' ? '2px' : '1px',
      }}
    >
      <span
        className="font-mono-tabular absolute -top-2.5 left-2.5 rounded-full px-2 py-0.5 text-[10px] font-semibold text-white"
        style={{ backgroundColor: 'var(--accent-source)' }}
      >
        {isEn ? `Save ${savingsPct}% · Best` : `省 ${savingsPct}% · 最推荐`}
      </span>
      <div className="pt-1 text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
        {isEn ? 'Annual Pro' : '年度 Pro · Annual'}
      </div>
      <div className="font-mono-tabular my-2 text-[22px] font-bold tracking-tight">
        {isEn ? `$${PLAN_PRICING.annual.usd}` : `¥${PLAN_PRICING.annual.cny}`}
        <span className="ml-1 text-[12px] font-normal" style={{ color: 'var(--text-secondary)' }}>
          {isEn ? '/ yr' : '/ 年'}
        </span>
      </div>
      <div
        className="font-mono-tabular border-t pt-2 text-[11px]"
        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
      >
        {isEn ? '¥288/yr · $0.11/day' : `$${PLAN_PRICING.annual.usd}/yr · 折合 ¥0.79/天`}
      </div>
    </button>

    <button
      type="button"
      onClick={() => onSelect('monthly')}
      className="tactile-btn flex flex-col justify-between rounded-xl border p-3 text-left"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: selectedPlan === 'monthly' ? 'var(--accent-source)' : 'var(--border-subtle)',
        borderWidth: selectedPlan === 'monthly' ? '2px' : '1px',
      }}
    >
      <div className="pt-1 text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
        {isEn ? 'Monthly Pro' : '月度 Pro · Monthly'}
      </div>
      <div className="font-mono-tabular my-2 text-[22px] font-bold tracking-tight">
        {isEn ? `$${PLAN_PRICING.monthly.usd}` : `¥${PLAN_PRICING.monthly.cny}`}
        <span className="ml-1 text-[12px] font-normal" style={{ color: 'var(--text-secondary)' }}>
          {isEn ? '/ mo' : '/ 月'}
        </span>
      </div>
      <div
        className="font-mono-tabular border-t pt-2 text-[11px]"
        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
      >
        {isEn ? '¥49/mo · Cancel anytime' : `$${PLAN_PRICING.monthly.usd}/mo · 随时取消`}
      </div>
    </button>
  </div>
);

const RedeemCodeDrawer: React.FC<{
  isEn: boolean;
  redeemCode: string;
  redeeming: boolean;
  onChangeCode: (v: string) => void;
  onSubmit: () => void;
}> = ({ isEn, redeemCode, redeeming, onChangeCode, onSubmit }) => (
  <section
    className="space-y-2 rounded-xl border p-3.5"
    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--accent-source)' }}
  >
    <div className="flex items-center gap-1.5 text-[12px] font-semibold">
      <KeyRound className="h-3.5 w-3.5" style={{ color: 'var(--accent-source)' }} />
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
        className="font-mono-tabular h-9 min-w-0 flex-1 rounded-lg border px-2.5 text-[12.5px] uppercase outline-none focus:border-[var(--accent-source)]"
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
        className="tactile-btn inline-flex h-9 shrink-0 items-center justify-center rounded-lg px-3 text-[12px] font-semibold text-white disabled:opacity-50"
        style={{ backgroundColor: 'var(--accent-source)' }}
      >
        {redeeming ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : isEn ? 'Redeem' : '激活'}
      </button>
    </div>
  </section>
);

function formatCheckoutCta(selectedPlan: PlanChoice, isEn: boolean): string {
  if (selectedPlan === 'annual') {
    return isEn
      ? `Upgrade Annual Pro · $${PLAN_PRICING.annual.usd}/yr`
      : `升级年度 Pro · ¥${PLAN_PRICING.annual.cny}/年 ($${PLAN_PRICING.annual.usd})`;
  }
  return isEn
    ? `Upgrade Monthly Pro · $${PLAN_PRICING.monthly.usd}/mo`
    : `升级月度 Pro · ¥${PLAN_PRICING.monthly.cny}/月 ($${PLAN_PRICING.monthly.usd})`;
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
  const [selectedPlan, setSelectedPlan] = useState<PlanChoice>('annual');
  const [redeemMode, setRedeemMode] = useState(false);
  const [redeemCode, setRedeemCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);

  const showTimeline = shouldShowTrialTimeline(auth);
  const savingsPct = useMemo(
    () =>
      isEn
        ? computeAnnualSavingsPct(PLAN_PRICING.monthly.usd, PLAN_PRICING.annual.usd)
        : computeAnnualSavingsPct(PLAN_PRICING.monthly.cny, PLAN_PRICING.annual.cny),
    [isEn],
  );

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
      const updated = await cloudClient.redeemCode(clean);
      onEntitlementUpdated(updated);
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

  const perks = [
    isEn ? '200,000 chars/mo Azure & Chirp 3 studio TTS' : '每月 200,000 字符 Azure / Chirp 3 影院级发音',
    isEn ? '10 hours/mo ultra-fast cloud ASR word scoring' : '每月 10 小时毫秒级云端 ASR 逐词打分',
    isEn ? 'Cross-device sync for Vault cards, mistakes & progress' : '收藏卡、错词本与练习进度全设备云同步',
  ];

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50" style={{ backgroundColor: 'rgba(25, 25, 24, 0.45)' }} />
        <Dialog.Content
          aria-describedby={undefined}
          className="radix-pop-content fixed inset-x-2 inset-y-2 z-50 mx-auto flex max-w-[410px] flex-col overflow-hidden rounded-2xl border shadow-xl outline-none"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <div
            className="flex h-12 shrink-0 items-center justify-between border-b px-4"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2">
              <span
                className="inline-flex h-6 w-6 items-center justify-center rounded-md"
                style={{ backgroundColor: 'var(--accent-source-soft)', color: 'var(--accent-source)' }}
              >
                <Volume2 className="h-3.5 w-3.5" strokeWidth={2} />
              </span>
              <Dialog.Title className="flex items-center gap-1.5 text-[14px] font-semibold tracking-tight">
                <span>Shadolo</span>
                <span
                  className="font-mono-tabular rounded px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{ backgroundColor: 'var(--accent-source-soft)', color: 'var(--accent-source)' }}
                >
                  PRO
                </span>
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label={isEn ? 'Close paywall' : '关闭付费墙'}
                className="tactile-btn hover-surface inline-flex h-8 w-8 items-center justify-center rounded-lg"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="studio-scroll flex-1 space-y-3.5 overflow-y-auto px-4 py-4">
            <div className="space-y-1">
              <h2 className="text-[19px] font-semibold leading-snug tracking-tight">
                {isEn ? 'Upgrade to Shadolo Pro for studio-grade shadowing' : '升级 Shadolo Pro，随时开口练地道跟读'}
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
              selectedPlan={selectedPlan}
              isEn={isEn}
              savingsPct={savingsPct}
              onSelect={setSelectedPlan}
            />

            <section
              className="space-y-2 rounded-xl border p-3.5 text-[12.5px]"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              {perks.map((line) => (
                <div key={line} className="flex items-start gap-2">
                  <Check
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    strokeWidth={2.4}
                    style={{ color: 'var(--semantic-correct)' }}
                  />
                  <span>{line}</span>
                </div>
              ))}
            </section>

            {redeemMode && (
              <RedeemCodeDrawer
                isEn={isEn}
                redeemCode={redeemCode}
                redeeming={redeeming}
                onChangeCode={setRedeemCode}
                onSubmit={() => void handleRedeem()}
              />
            )}
          </div>

          <div
            className="shrink-0 space-y-2 border-t px-4 py-3.5"
            style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
          >
            <button
              type="button"
              onClick={handleCheckout}
              className="tactile-btn font-mono-tabular inline-flex h-11 w-full items-center justify-center rounded-full text-[13.5px] font-semibold text-white"
              style={{ backgroundColor: 'var(--accent-source)' }}
            >
              {formatCheckoutCta(selectedPlan, isEn)}
            </button>

            <div className="flex items-center justify-center gap-3 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
              <button type="button" onClick={() => setRedeemMode((prev) => !prev)} className="tactile-btn hover:underline">
                {isEn ? 'Redeem Code' : '使用兑换码激活 (Redeem)'}
              </button>
              <span aria-hidden="true">|</span>
              <button type="button" onClick={() => void handleRestore()} className="tactile-btn hover:underline">
                {isEn ? 'Restore' : '恢复购买'}
              </button>
            </div>

            <p className="text-center text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
              {isEn
                ? 'Cancel anytime in Account · Core YouTube/Netflix shadowing stays free forever'
                : '随时可在账号页取消 · YouTube/Netflix 基础跟读永久免费'}
            </p>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
