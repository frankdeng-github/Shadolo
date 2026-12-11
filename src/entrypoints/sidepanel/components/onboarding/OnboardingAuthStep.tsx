import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  CircleNotch,
  Microphone,
  SpeakerHigh,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import type {
  CloudAuthState,
  CloudRuntimeConfig,
  ScoreResult,
  UserSettings,
} from '../../../../core/types';
import { CloudApiError, type ShadoloCloudClient } from '../../../../cloud/client';
import { loadAuthState, saveAuthState } from '../../../../cloud/auth';
import { ShadoloMascot } from '../../../shared/ShadoloMascot';

interface OnboardingAuthStepProps {
  settings: UserSettings;
  sampleScore: ScoreResult | null;
  cloudClient: ShadoloCloudClient;
  runtimeConfig?: CloudRuntimeConfig;
  onUpdateSettings: (next: UserSettings) => void;
  onBack: () => void;
  onSignedIn: (auth: CloudAuthState) => void;
  onContinueOffline: () => void;
}

function applyOtpDigitsChange(
  prev: string[],
  index: number,
  raw: string,
): { next: string[]; focusIndex: number | null } {
  const digits = raw.replace(/\D/g, '');
  if (!digits) {
    return { next: prev.map((v, i) => (i === index ? '' : v)), focusIndex: null };
  }
  if (digits.length > 1) {
    const next = [...prev];
    for (let i = 0; i < digits.length && index + i < 6; i++) {
      next[index + i] = digits[i]!;
    }
    return { next, focusIndex: Math.min(5, index + digits.length) };
  }
  return {
    next: prev.map((v, i) => (i === index ? digits : v)),
    focusIndex: index < 5 ? index + 1 : null,
  };
}

function formatSignInWelcomeToast(
  isTrial: boolean,
  billingEnabled: boolean,
  isEn: boolean,
): string {
  if (!billingEnabled) {
    return isEn ? 'Signed in! Free cloud voice & sync ready.' : '登录成功！免费云端发音与同步已开启';
  }
  if (isTrial) {
    return isEn ? 'Welcome! Your 7-day Pro trial is active.' : '登录成功！7 天免费 Pro 试用已开启';
  }
  return isEn ? 'Signed in to Shadolo.' : '已登录 Shadolo 账号';
}

function formatStepBadgeCopy(
  sampleScore: ScoreResult | null,
  billingEnabled: boolean,
  isEn: boolean,
): string {
  if (sampleScore) {
    return isEn ? `First take · ${sampleScore.score}%` : `首句试读完成 · ${sampleScore.score}%`;
  }
  if (!billingEnabled) {
    return isEn ? 'Free Cloud Beta Open' : '公测免费开放中';
  }
  return isEn ? '7-Day Pro Trial Ready' : '7 天免费 Pro 试用就绪';
}

const TrialAllowanceCard: React.FC<{
  isEn: boolean;
  sampleScore: ScoreResult | null;
  runtimeConfig?: CloudRuntimeConfig;
}> = ({
  isEn,
  sampleScore,
  runtimeConfig,
}) => {
  const billingEnabled = runtimeConfig?.billingEnabled ?? false;
  const ttsLimit = billingEnabled ? 20_000 : (runtimeConfig?.freeTtsCharsLimit ?? 50_000);
  const asrMin = Math.round((billingEnabled ? 3_600 : (runtimeConfig?.freeAsrSecondsLimit ?? 7_200)) / 60);
  return (
    <section className="q-card space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1.5">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-bold"
            style={{ backgroundColor: 'var(--semantic-correct-soft)', color: 'var(--semantic-correct)' }}
          >
            <CheckCircle className="h-4 w-4" weight="duotone" />
            <span className="font-mono-tabular">{formatStepBadgeCopy(sampleScore, billingEnabled, isEn)}</span>
          </span>

          <h2 className="text-[17px] font-extrabold leading-snug tracking-tight">
            {billingEnabled
              ? isEn
                ? 'Sign in to save your Vault & start 7-day trial'
                : '登录保存错词本，领取 7 天 Pro 试用'
              : isEn
                ? 'Sign in for free Cloud TTS, ASR & Vault sync'
                : '登录免费使用云端发音、跟读评分与跨设备同步'}
          </h2>
        </div>
        <ShadoloMascot mood="listen" size="md" animate="float" className="shrink-0" />
      </div>

      <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
        {billingEnabled
          ? isEn
            ? 'Sync cards and progress across devices. No credit card required.'
            : '跨设备同步收藏卡与学习进度，无需绑定信用卡'
          : isEn
            ? 'Free beta access with generous monthly cloud allowance. Zero payment required.'
            : '当前为免费开放期，零付费即可体验云端高清语音与错词本同步'}
      </p>

      <div
        className="grid grid-cols-2 divide-x rounded-2xl p-3"
        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2 pr-2">
          <SpeakerHigh className="h-5 w-5 shrink-0" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />
          <div className="min-w-0">
            <div className="font-mono-tabular text-[12px] font-bold">
              {isEn ? `${ttsLimit.toLocaleString()} chars` : `${ttsLimit.toLocaleString()} 字符`}
            </div>
            <div className="truncate text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
              {isEn ? 'Cloud TTS' : '云端语音 TTS'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 pl-2.5">
          <Microphone className="h-5 w-5 shrink-0" weight="duotone" style={{ color: 'var(--accent-record-ink)' }} />
          <div className="min-w-0">
            <div className="font-mono-tabular text-[12px] font-bold">
              {isEn ? `${asrMin} minutes` : `${asrMin} 分钟`}
            </div>
            <div className="truncate text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
              {isEn ? 'Cloud ASR Scoring' : '云端跟读评分 ASR'}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

const SendOtpButtonLabel: React.FC<{
  sendingOtp: boolean;
  cooldownSec: number;
  isEn: boolean;
}> = ({ sendingOtp, cooldownSec, isEn }) => {
  if (sendingOtp) {
    return (
      <span className="inline-flex items-center gap-1">
        <CircleNotch className="h-3.5 w-3.5 animate-spin" weight="bold" />
        <span>{isEn ? 'Sending…' : '发送中…'}</span>
      </span>
    );
  }
  if (cooldownSec > 0) return <>{cooldownSec}s</>;
  return <>{isEn ? 'Send Code' : '发送验证码'}</>;
};

const OtpDigitsGrid: React.FC<{
  isEn: boolean;
  otpDigits: string[];
  otpCode: string;
  otpSent: boolean;
  otpInputRefs: React.MutableRefObject<Array<HTMLInputElement | null>>;
  onOtpChange: (index: number, raw: string) => void;
  onVerifyOtp: () => void;
}> = ({ isEn, otpDigits, otpCode, otpSent, otpInputRefs, onOtpChange, onVerifyOtp }) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between text-[12px]">
      <span className="font-semibold">{isEn ? '6-digit verification code' : '6 位数字验证码'}</span>
      {otpSent && (
        <span className="text-[11px] font-semibold" style={{ color: 'var(--semantic-correct)' }}>
          {isEn ? 'Sent to inbox' : '已发送至邮箱'}
        </span>
      )}
    </div>
    <div className="grid grid-cols-6 gap-1.5">
      {otpDigits.map((digit, idx) => (
        <input
          key={idx}
          ref={(el) => {
            otpInputRefs.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          maxLength={6}
          aria-label={`OTP digit ${idx + 1}`}
          value={digit}
          onChange={(e) => onOtpChange(idx, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) {
              otpInputRefs.current[idx - 1]?.focus();
            }
            if (e.key === 'Enter' && otpCode.length === 6) onVerifyOtp();
          }}
          className="font-mono-tabular h-11 w-full rounded-2xl border-2 text-center text-[16px] font-bold outline-none focus:border-[var(--accent-primary)]"
          style={{
            borderColor: digit ? 'var(--accent-primary)' : 'var(--border-subtle)',
            backgroundColor: 'var(--bg-canvas)',
            color: 'var(--text-primary)',
          }}
        />
      ))}
    </div>
  </div>
);

const EmailOtpFormCard: React.FC<{
  isEn: boolean;
  email: string;
  otpDigits: string[];
  otpCode: string;
  otpSent: boolean;
  sendingOtp: boolean;
  verifyingOtp: boolean;
  cooldownSec: number;
  otpInputRefs: React.MutableRefObject<Array<HTMLInputElement | null>>;
  onChangeEmail: (val: string) => void;
  onSendOtp: () => void;
  onOtpChange: (index: number, raw: string) => void;
  onVerifyOtp: () => void;
}> = ({
  isEn, email, otpDigits, otpCode, otpSent, sendingOtp, verifyingOtp, cooldownSec,
  otpInputRefs, onChangeEmail, onSendOtp, onOtpChange, onVerifyOtp,
}) => (
  <section className="q-card space-y-3.5 p-4">
    <button
      type="button"
      onClick={() =>
        toast.info(
          isEn
            ? 'Google Sign-In arrives in Stage 2. Please use Email 6-digit code below.'
            : 'Google 一键登录将在上架商店后开放，请先使用下方邮箱 6 位验证码登录',
        )
      }
      className="q-button-soft flex h-10 w-full items-center justify-center gap-2 px-3 text-[13px]"
    >
      <span className="font-mono-tabular text-[14px] font-extrabold" style={{ color: 'var(--accent-primary-ink)' }}>
        G
      </span>
      <span className="truncate">{isEn ? 'Continue with Google' : '使用 Google 账号继续'}</span>
    </button>

    <div className="flex items-center gap-2.5">
      <div className="h-px flex-1" style={{ backgroundColor: 'var(--border-subtle)' }} />
      <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
        {isEn ? 'Or Email 6-Digit Code' : '或使用邮箱验证码'}
      </span>
      <div className="h-px flex-1" style={{ backgroundColor: 'var(--border-subtle)' }} />
    </div>

    <div className="space-y-1.5">
      <label htmlFor="shadolo-otp-email" className="block text-[12px] font-semibold">
        {isEn ? 'Email address' : '邮箱地址'}
      </label>
      <div
        className="flex h-11 items-center rounded-2xl border px-3"
        style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-canvas)' }}
      >
        <input
          id="shadolo-otp-email"
          type="email"
          value={email}
          onChange={(e) => onChangeEmail(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !sendingOtp && cooldownSec === 0) onSendOtp();
          }}
          placeholder="name@example.com"
          className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
          style={{ color: 'var(--text-primary)' }}
        />
        <button
          type="button"
          disabled={sendingOtp || cooldownSec > 0}
          onClick={onSendOtp}
          className="tactile-btn font-mono-tabular ml-2 shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-bold disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent-primary-soft)', color: 'var(--accent-primary-ink)' }}
        >
          <SendOtpButtonLabel sendingOtp={sendingOtp} cooldownSec={cooldownSec} isEn={isEn} />
        </button>
      </div>
    </div>

    <OtpDigitsGrid
      isEn={isEn}
      otpDigits={otpDigits}
      otpCode={otpCode}
      otpSent={otpSent}
      otpInputRefs={otpInputRefs}
      onOtpChange={onOtpChange}
      onVerifyOtp={onVerifyOtp}
    />

    <button
      type="button"
      disabled={verifyingOtp || otpCode.length !== 6}
      onClick={onVerifyOtp}
      className="q-button inline-flex h-12 w-full items-center justify-center gap-2 text-[14px] disabled:opacity-50"
    >
      {verifyingOtp ? (
        <>
          <CircleNotch className="h-4 w-4 animate-spin" weight="bold" />
          <span>{isEn ? 'Verifying…' : '正在验证…'}</span>
        </>
      ) : (
        <>
          <span>{isEn ? 'Verify & Start 7-Day Free Trial' : '验证并开启 7 天免费试用'}</span>
          <ArrowRight className="h-4 w-4" weight="bold" />
        </>
      )}
    </button>
  </section>
);

function useEmailOtpAuth(params: {
  settings: UserSettings;
  isEn: boolean;
  billingEnabled: boolean;
  cloudClient: ShadoloCloudClient;
  onUpdateSettings: (next: UserSettings) => void;
  onSignedIn: (auth: CloudAuthState) => void;
  onContinueOffline: () => void;
}) {
  const { settings, isEn, billingEnabled, cloudClient, onUpdateSettings, onSignedIn, onContinueOffline } = params;
  const [email, setEmail] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [otpSent, setOtpSent] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);
  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const verifyingRef = useRef(false);
  const lastAutoSubmittedRef = useRef('');
  const otpCode = useMemo(() => otpDigits.join(''), [otpDigits]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const handleSendOtp = async () => {
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      toast.error(isEn ? 'Please enter a valid email address.' : '请输入有效的邮箱地址');
      return;
    }
    setSendingOtp(true);
    try {
      await cloudClient.sendEmailOtp(trimmed);
      setOtpSent(true);
      setCooldownSec(60);
      lastAutoSubmittedRef.current = '';
      toast.success(isEn ? '6-digit code sent to your email.' : '6 位验证码已发送至你的邮箱');
      window.setTimeout(() => otpInputRefs.current[0]?.focus(), 60);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '发送验证码失败，请稍后重试');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async (codeOverride?: string) => {
    const targetCode = codeOverride ?? otpCode;
    if (verifyingRef.current) return;
    if (targetCode.length !== 6) {
      toast.error(isEn ? 'Please enter all 6 digits.' : '请输入完整的 6 位验证码');
      return;
    }
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      toast.error(isEn ? 'Please enter a valid email address.' : '请输入有效的邮箱地址');
      return;
    }
    verifyingRef.current = true;
    setVerifyingOtp(true);
    try {
      const auth = await cloudClient.verifyEmailOtp(trimmedEmail, targetCode);
      onUpdateSettings({ ...settings, ttsProvider: 'shadolo-cloud', asrProvider: 'shadolo-cloud' });
      void cloudClient.updateProfile({ onboardingCompleted: true, preferredSource: settings.preferredSource }).catch(() => {});
      toast.success(formatSignInWelcomeToast(auth.entitlement?.plan === 'trial', billingEnabled, isEn));
      onSignedIn(auth);
    } catch (err) {
      toast.error(err instanceof CloudApiError || err instanceof Error ? err.message : '验证失败，请核对验证码');
    } finally {
      verifyingRef.current = false;
      setVerifyingOtp(false);
    }
  };

  const handleOtpChange = (index: number, raw: string) => {
    const { next, focusIndex } = applyOtpDigitsChange(otpDigits, index, raw);
    const nextCode = next.join('');
    setOtpDigits(next);
    if (nextCode.length < 6) {
      lastAutoSubmittedRef.current = '';
    }
    if (focusIndex !== null) otpInputRefs.current[focusIndex]?.focus();
    if (
      nextCode.length === 6 &&
      email.trim().includes('@') &&
      !verifyingRef.current &&
      lastAutoSubmittedRef.current !== nextCode
    ) {
      lastAutoSubmittedRef.current = nextCode;
      void handleVerifyOtp(nextCode);
    }
  };

  const handleSkipLogin = async () => {
    const current = await loadAuthState();
    await saveAuthState({ ...current, onboardingDismissed: true });
    onContinueOffline();
  };

  return {
    email, setEmail, otpDigits, otpCode, otpSent, sendingOtp, verifyingOtp, cooldownSec,
    otpInputRefs, handleSendOtp, handleOtpChange, handleVerifyOtp, handleSkipLogin,
  };
}

export const OnboardingAuthStep: React.FC<OnboardingAuthStepProps> = ({
  settings,
  sampleScore,
  cloudClient,
  runtimeConfig,
  onUpdateSettings,
  onBack,
  onSignedIn,
  onContinueOffline,
}) => {
  const isEn = settings.uiLocale === 'en';
  const billingEnabled = runtimeConfig?.billingEnabled ?? false;
  const auth = useEmailOtpAuth({
    settings,
    isEn,
    billingEnabled,
    cloudClient,
    onUpdateSettings,
    onSignedIn,
    onContinueOffline,
  });

  return (
    <div className="flex h-[100dvh] flex-col" style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}>
      <header className="flex h-[52px] shrink-0 items-center justify-between px-4">
        <button
          type="button"
          onClick={onBack}
          aria-label={isEn ? 'Back' : '返回上一步'}
          className="tactile-btn hover-surface inline-flex h-8 w-8 items-center justify-center rounded-xl border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            boxShadow: 'var(--shadow-card)',
          }}
        >
          <ArrowLeft className="h-4 w-4" weight="bold" />
        </button>
        <span
          className="font-mono-tabular rounded-full px-2.5 py-1 text-[11px] font-bold"
          style={{ backgroundColor: 'var(--accent-primary-soft)', color: 'var(--accent-primary-ink)' }}
        >
          2 / 2
        </span>
      </header>

      <div className="studio-scroll flex-1 space-y-3.5 overflow-y-auto px-4 pb-4 pt-1">
        <TrialAllowanceCard isEn={isEn} sampleScore={sampleScore} runtimeConfig={runtimeConfig} />
        <EmailOtpFormCard
          isEn={isEn}
          email={auth.email}
          otpDigits={auth.otpDigits}
          otpCode={auth.otpCode}
          otpSent={auth.otpSent}
          sendingOtp={auth.sendingOtp}
          verifyingOtp={auth.verifyingOtp}
          cooldownSec={auth.cooldownSec}
          otpInputRefs={auth.otpInputRefs}
          onChangeEmail={auth.setEmail}
          onSendOtp={() => void auth.handleSendOtp()}
          onOtpChange={auth.handleOtpChange}
          onVerifyOtp={() => void auth.handleVerifyOtp()}
        />
      </div>

      <footer className="shrink-0 space-y-1.5 px-4 pb-4 pt-2 text-center">
        <button
          type="button"
          onClick={() => void auth.handleSkipLogin()}
          className="tactile-btn text-[12px] font-medium underline underline-offset-4"
          style={{ color: 'var(--text-secondary)' }}
        >
          {isEn ? 'Skip for now — continue with Free Offline Mode' : '暂不登录，继续使用免费离线版（浏览器语音）'}
        </button>
        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {billingEnabled
            ? isEn
              ? 'Automatically returns to Free after 7 days. Zero surprise charges.'
              : '7 天到期自动回到免费版，不会产生任何隐藏扣费'
            : isEn
              ? 'Free to use during open beta · Local browser voice works offline anytime.'
              : '免费开放期间不收取任何费用 · 本地浏览器语音随时离线可用'}
        </p>
      </footer>
    </div>
  );
};
