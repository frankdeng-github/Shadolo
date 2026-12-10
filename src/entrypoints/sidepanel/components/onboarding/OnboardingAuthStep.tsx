import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Loader2, Mic, Volume2 } from 'lucide-react';
import { toast } from 'sonner';
import type { CloudAuthState, ScoreResult, UserSettings } from '../../../../core/types';
import { CloudApiError, type ShadoloCloudClient } from '../../../../cloud/client';
import { loadAuthState, saveAuthState } from '../../../../cloud/auth';

interface OnboardingAuthStepProps {
  settings: UserSettings;
  sampleScore: ScoreResult | null;
  cloudClient: ShadoloCloudClient;
  onUpdateSettings: (next: UserSettings) => void;
  onBack: () => void;
  onSignedIn: (auth: CloudAuthState) => void;
  onContinueOffline: () => void;
}

export const OnboardingAuthStep: React.FC<OnboardingAuthStepProps> = ({
  settings,
  sampleScore,
  cloudClient,
  onUpdateSettings,
  onBack,
  onSignedIn,
  onContinueOffline,
}) => {
  const isEn = settings.uiLocale === 'en';
  const [email, setEmail] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [otpSent, setOtpSent] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);
  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const otpCode = useMemo(() => otpDigits.join(''), [otpDigits]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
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
      toast.success(isEn ? '6-digit code sent to your email.' : '6 位验证码已发送至你的邮箱');
      window.setTimeout(() => otpInputRefs.current[0]?.focus(), 60);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '发送验证码失败，请稍后重试');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleOtpChange = (index: number, raw: string) => {
    const digits = raw.replace(/\D/g, '');
    if (!digits) {
      setOtpDigits((prev) => prev.map((v, i) => (i === index ? '' : v)));
      return;
    }
    if (digits.length > 1) {
      const next = [...otpDigits];
      for (let i = 0; i < digits.length && index + i < 6; i++) {
        next[index + i] = digits[i]!;
      }
      setOtpDigits(next);
      otpInputRefs.current[Math.min(5, index + digits.length)]?.focus();
      return;
    }
    setOtpDigits((prev) => prev.map((v, i) => (i === index ? digits : v)));
    if (index < 5) otpInputRefs.current[index + 1]?.focus();
  };

  const handleVerifyOtp = async () => {
    if (otpCode.length !== 6) {
      toast.error(isEn ? 'Please enter all 6 digits.' : '请输入完整的 6 位验证码');
      return;
    }
    setVerifyingOtp(true);
    try {
      const auth = await cloudClient.verifyEmailOtp(email.trim(), otpCode);
      onUpdateSettings({ ...settings, ttsProvider: 'shadolo-cloud', asrProvider: 'shadolo-cloud' });
      void cloudClient
        .updateProfile({ onboardingCompleted: true, preferredSource: settings.preferredSource })
        .catch(() => {});
      const isTrial = auth.entitlement?.plan === 'trial';
      const welcome = isTrial
        ? isEn
          ? 'Welcome! Your 7-day Pro trial is active.'
          : '登录成功！7 天免费 Pro 试用已开启'
        : isEn
          ? 'Signed in to Shadolo.'
          : '已登录 Shadolo 账号';
      toast.success(welcome);
      onSignedIn(auth);
    } catch (err) {
      const msg =
        err instanceof CloudApiError || err instanceof Error ? err.message : '验证失败，请核对验证码';
      toast.error(msg);
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleSkipLogin = async () => {
    const current = await loadAuthState();
    await saveAuthState({ ...current, onboardingDismissed: true });
    onContinueOffline();
  };

  const badgeCopy = sampleScore
    ? isEn
      ? `First take · ${sampleScore.score}%`
      : `首句试读完成 · ${sampleScore.score}%`
    : isEn
      ? '7-Day Pro Trial Ready'
      : '7 天免费 Pro 试用就绪';

  return (
    <div
      className="flex h-[100dvh] flex-col"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      <header
        className="flex h-12 shrink-0 items-center justify-between border-b px-4"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <button
          type="button"
          onClick={onBack}
          aria-label={isEn ? 'Back' : '返回上一步'}
          className="tactile-btn hover-surface inline-flex h-8 w-8 items-center justify-center rounded-lg"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <span
          className="font-mono-tabular rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-secondary)',
          }}
        >
          02 / 02
        </span>
      </header>

      <div className="studio-scroll flex-1 space-y-3.5 overflow-y-auto px-4 py-4">
        <section
          className="space-y-3 rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium"
            style={{ backgroundColor: 'var(--semantic-correct-soft)', color: 'var(--semantic-correct)' }}
          >
            <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
            <span className="font-mono-tabular">{badgeCopy}</span>
          </span>

          <div className="space-y-1">
            <h2 className="text-[17px] font-semibold leading-snug tracking-tight">
              {isEn ? 'Sign in to save your Vault & start 7-day trial' : '登录保存错词本，领取 7 天 Pro 试用'}
            </h2>
            <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
              {isEn
                ? 'Sync cards and progress across devices. No credit card required.'
                : '跨设备同步收藏卡与学习进度，无需绑定信用卡'}
            </p>
          </div>

          <div
            className="grid grid-cols-2 divide-x rounded-xl p-2.5"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2 pr-2">
              <Volume2 className="h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
              <div className="min-w-0">
                <div className="font-mono-tabular text-[12px] font-semibold">
                  {isEn ? '20,000 chars' : '20,000 字符'}
                </div>
                <div className="truncate text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                  {isEn ? 'HD Cloud TTS' : '高清语音 TTS'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 pl-2.5">
              <Mic className="h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
              <div className="min-w-0">
                <div className="font-mono-tabular text-[12px] font-semibold">
                  {isEn ? '60 minutes' : '60 分钟'}
                </div>
                <div className="truncate text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                  {isEn ? 'Cloud ASR Scoring' : '云端跟读评分 ASR'}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section
          className="space-y-3.5 rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={() =>
              toast.info(
                isEn
                  ? 'Google Sign-In arrives in Stage 2. Please use Email 6-digit code below.'
                  : 'Google 一键登录将在上架商店后开放，请先使用下方邮箱 6 位验证码登录',
              )
            }
            className="tactile-btn hover-surface flex h-10 w-full items-center justify-center gap-2 rounded-full border px-3 text-[13px] font-medium"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
            }}
          >
            <span className="font-mono-tabular text-[13px] font-bold" style={{ color: 'var(--accent-source)' }}>
              G
            </span>
            <span className="truncate">{isEn ? 'Continue with Google' : '使用 Google 账号继续'}</span>
          </button>

          <div className="flex items-center gap-2.5">
            <div className="h-px flex-1" style={{ backgroundColor: 'var(--border-subtle)' }} />
            <span className="text-[10.5px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {isEn ? 'Or Email 6-Digit Code' : '或使用邮箱验证码 · EMAIL OTP'}
            </span>
            <div className="h-px flex-1" style={{ backgroundColor: 'var(--border-subtle)' }} />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="shadolo-otp-email" className="block text-[12px] font-medium">
              {isEn ? 'Email address' : '邮箱地址'}
            </label>
            <div
              className="flex h-10 items-center rounded-xl border px-3"
              style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
            >
              <input
                id="shadolo-otp-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !sendingOtp && cooldownSec === 0) void handleSendOtp();
                }}
                placeholder="name@example.com"
                className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              <button
                type="button"
                disabled={sendingOtp || cooldownSec > 0}
                onClick={() => void handleSendOtp()}
                className="tactile-btn font-mono-tabular ml-2 shrink-0 text-[12px] font-semibold disabled:opacity-50"
                style={{ color: 'var(--accent-source)' }}
              >
                {sendingOtp ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : cooldownSec > 0 ? (
                  `${cooldownSec}s`
                ) : isEn ? (
                  'Send Code'
                ) : (
                  '发送验证码'
                )}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium">{isEn ? '6-digit verification code' : '6 位数字验证码'}</span>
              {otpSent && (
                <span className="text-[11px]" style={{ color: 'var(--semantic-correct)' }}>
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
                  onChange={(e) => handleOtpChange(idx, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) {
                      otpInputRefs.current[idx - 1]?.focus();
                    }
                    if (e.key === 'Enter' && otpCode.length === 6) void handleVerifyOtp();
                  }}
                  className="font-mono-tabular h-11 w-full rounded-xl border text-center text-[16px] font-semibold outline-none focus:border-[var(--accent-source)]"
                  style={{
                    borderColor: digit ? 'var(--border-strong)' : 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                  }}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={verifyingOtp || otpCode.length !== 6}
            onClick={() => void handleVerifyOtp()}
            className="tactile-btn inline-flex h-11 w-full items-center justify-center gap-2 rounded-full text-[13.5px] font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent-source)' }}
          >
            {verifyingOtp ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <span>{isEn ? 'Verify & Start 7-Day Free Trial' : '验证并开启 7 天免费试用'}</span>
                <ArrowRight className="h-4 w-4" strokeWidth={2} />
              </>
            )}
          </button>
        </section>
      </div>

      <footer className="shrink-0 space-y-1.5 px-4 pb-4 pt-2 text-center">
        <button
          type="button"
          onClick={() => void handleSkipLogin()}
          className="tactile-btn text-[12px] underline underline-offset-4"
          style={{ color: 'var(--text-secondary)' }}
        >
          {isEn
            ? 'Skip for now — continue with Free Offline Mode'
            : '暂不登录，继续使用免费离线版（浏览器语音）'}
        </button>
        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {isEn
            ? 'Automatically returns to Free after 7 days. Zero surprise charges.'
            : '7 天到期自动回到免费版，不会产生任何隐藏扣费'}
        </p>
      </footer>
    </div>
  );
};
