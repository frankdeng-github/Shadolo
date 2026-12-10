import React from 'react';
import {
  ArrowRight,
  Check,
  Film,
  Globe,
  Mic,
  Play,
  RotateCcw,
  Square,
  Volume2,
  Youtube,
} from 'lucide-react';
import type {
  CloudVoiceAccent,
  PreferredLearningSource,
  ScoreResult,
  UiLocale,
  UserSettings,
} from '../../../../core/types';
import { ONBOARDING_SAMPLE_SENTENCE, useOnboardingSample } from './useOnboardingSample';

const SAMPLE_SENTENCE = ONBOARDING_SAMPLE_SENTENCE;
const SAMPLE_WAVE_BARS = [
  0.24, 0.38, 0.56, 0.42, 0.72, 0.88, 0.64, 0.48, 0.76, 0.92, 0.68, 0.52,
  0.84, 0.74, 0.58, 0.44, 0.78, 0.95, 0.82, 0.62, 0.46, 0.70, 0.86, 0.66,
  0.50, 0.36, 0.60, 0.80, 0.72, 0.54, 0.40, 0.68, 0.84, 0.62, 0.46, 0.32,
  0.52, 0.74, 0.64, 0.48, 0.38, 0.56, 0.66, 0.44, 0.34, 0.28, 0.22, 0.18,
];

function getWordColor(status: 'correct' | 'close' | 'missed'): string {
  if (status === 'correct') return 'var(--semantic-correct)';
  if (status === 'close') return 'var(--semantic-close)';
  return 'var(--semantic-missed)';
}

interface OnboardingSampleStepProps {
  settings: UserSettings;
  micPermission: 'checking' | 'granted' | 'prompt' | 'denied';
  sampleScore: ScoreResult | null;
  onSampleScoreChange: (score: ScoreResult | null) => void;
  onUpdateSettings: (next: UserSettings) => void;
  onOpenMicSetup: () => void;
  onContinue: () => void;
}

const SampleStatusPill: React.FC<{
  isEn: boolean;
  sampleScore: ScoreResult | null;
  sampleRecordedNoAsr: boolean;
}> = ({ isEn, sampleScore, sampleRecordedNoAsr }) => {
  const done = Boolean(sampleScore || sampleRecordedNoAsr);
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
      style={{
        backgroundColor: done ? 'var(--semantic-correct-soft)' : 'var(--accent-source-soft)',
        color: done ? 'var(--semantic-correct)' : 'var(--accent-source)',
      }}
    >
      {sampleScore ? (
        <>
          <Check className="h-3 w-3" strokeWidth={2.5} />
          <span className="font-mono-tabular">
            {isEn ? `Scored · ${sampleScore.score}%` : `首句试读完成 · ${sampleScore.score}%`}
          </span>
        </>
      ) : sampleRecordedNoAsr ? (
        <>
          <Check className="h-3 w-3" strokeWidth={2.5} />
          <span>
            {isEn ? 'Take recorded · Sign in for Groq scoring' : '录音已采集 · 登录启用云端高精度打分'}
          </span>
        </>
      ) : (
        <span>{isEn ? '30s Try-Out · 1 Sentence' : '30秒试练 · TRY ONE SENTENCE'}</span>
      )}
    </span>
  );
};

const PersonalizationCard: React.FC<{
  isEn: boolean;
  settings: UserSettings;
  onSelectSource: (source: PreferredLearningSource) => void;
  onSelectAccent: (accent: CloudVoiceAccent) => void;
  onSelectRate: (rate: number) => void;
}> = ({ isEn, settings, onSelectSource, onSelectAccent, onSelectRate }) => {
  const sourceOptions: Array<{ id: PreferredLearningSource; label: string; icon: React.ReactNode }> = [
    { id: 'youtube', label: 'YouTube', icon: <Youtube className="h-4 w-4" strokeWidth={1.8} /> },
    { id: 'netflix', label: 'Netflix', icon: <Film className="h-4 w-4" strokeWidth={1.8} /> },
    { id: 'article', label: isEn ? 'Articles' : '英文网页', icon: <Globe className="h-4 w-4" strokeWidth={1.8} /> },
  ];

  return (
    <section
      className="space-y-3.5 rounded-xl border p-3.5"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="space-y-2">
        <div className="text-[11px] font-medium uppercase tracking-[0.04em]" style={{ color: 'var(--text-secondary)' }}>
          {isEn ? 'Primary Source' : '常用素材 · PRIMARY SOURCE'}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {sourceOptions.map((item) => {
            const selected = settings.preferredSource === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSource(item.id)}
                className="tactile-btn flex flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-[12px] font-medium"
                style={{
                  borderColor: selected ? 'var(--accent-source)' : 'var(--border-subtle)',
                  borderWidth: selected ? '1.5px' : '1px',
                  backgroundColor: selected ? 'var(--accent-source-soft)' : 'var(--bg-surface)',
                  color: selected ? 'var(--accent-source)' : 'var(--text-primary)',
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

      <div className="space-y-2">
        <div className="text-[11px] font-medium uppercase tracking-[0.04em]" style={{ color: 'var(--text-secondary)' }}>
          {isEn ? 'Voice Accent & Pace' : '示范口音与语速 · VOICE & PACE'}
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {(['us', 'uk'] as CloudVoiceAccent[]).map((acc) => {
              const selected = settings.cloudVoiceAccent === acc;
              return (
                <button
                  key={acc}
                  type="button"
                  onClick={() => onSelectAccent(acc)}
                  className="tactile-btn rounded-full border px-3 py-1 text-[12px] font-medium"
                  style={{
                    borderColor: selected ? 'var(--accent-source)' : 'transparent',
                    backgroundColor: selected ? 'var(--accent-source-soft)' : 'var(--bg-subtle)',
                    color: selected ? 'var(--accent-source)' : 'var(--text-secondary)',
                  }}
                >
                  {acc === 'us' ? (isEn ? 'US English' : 'US 美音') : isEn ? 'UK English' : 'UK 英音'}
                </button>
              );
            })}
          </div>
          <div className="h-4 w-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
          <div className="flex items-center gap-1.5">
            {[0.85, 1.0].map((rate) => {
              const selected = Math.abs(settings.playbackRate - rate) < 0.03;
              return (
                <button
                  key={rate}
                  type="button"
                  onClick={() => onSelectRate(rate)}
                  className="tactile-btn font-mono-tabular rounded-full border px-2.5 py-1 text-[12px] font-medium"
                  style={{
                    borderColor: selected ? 'var(--accent-source)' : 'transparent',
                    backgroundColor: selected ? 'var(--accent-source-soft)' : 'var(--bg-subtle)',
                    color: selected ? 'var(--accent-source)' : 'var(--text-secondary)',
                  }}
                >
                  {rate.toFixed(rate === 1 ? 1 : 2)}x
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};

export const OnboardingSampleStep: React.FC<OnboardingSampleStepProps> = ({
  settings,
  micPermission,
  sampleScore,
  onSampleScoreChange,
  onUpdateSettings,
  onOpenMicSetup,
  onContinue,
}) => {
  const isEn = settings.uiLocale === 'en';
  const {
    isPlayingSample,
    hasPlayedSample,
    playProgress,
    isRecordingSample,
    liveMicLevel,
    sampleRecordedNoAsr,
    returnedFromMicSetup,
    playSampleAudio,
    handleToggleSampleRecord,
  } = useOnboardingSample({
    settings,
    micPermission,
    isEn,
    onSampleScoreChange,
    onOpenMicSetup,
  });

  const toggleLocale = () => {
    const nextLocale: UiLocale = isEn ? 'zh' : 'en';
    onUpdateSettings({ ...settings, uiLocale: nextLocale });
  };

  return (
    <div
      className="flex h-[100dvh] flex-col"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      <header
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
          <span className="text-[14px] font-semibold tracking-tight">Shadolo</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLocale}
            className="tactile-btn hover-surface rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-secondary)',
            }}
          >
            {isEn ? '中文' : '中/EN'}
          </button>
          <span
            className="font-mono-tabular rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-secondary)',
            }}
          >
            01 / 02
          </span>
        </div>
      </header>

      <div className="studio-scroll flex-1 space-y-3.5 overflow-y-auto px-4 py-4">
        <div className="space-y-1">
          <h1 className="text-[20px] font-semibold leading-snug tracking-tight">
            {isEn ? 'Turn videos & articles into your shadowing studio' : '把任意视频与网页，变成你的跟读室'}
          </h1>
          <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {isEn
              ? 'One keyboard-first loop for YouTube, Netflix, and web articles.'
              : 'Turn YouTube, Netflix & web articles into a focused shadowing loop.'}
          </p>
        </div>

        <PersonalizationCard
          isEn={isEn}
          settings={settings}
          onSelectSource={(preferredSource) => onUpdateSettings({ ...settings, preferredSource })}
          onSelectAccent={(cloudVoiceAccent) => {
            onUpdateSettings({
              ...settings,
              cloudVoiceAccent,
              defaultLang: cloudVoiceAccent === 'uk' ? 'en-GB' : 'en-US',
            });
            void playSampleAudio(cloudVoiceAccent, settings.playbackRate);
          }}
          onSelectRate={(playbackRate) => {
            onUpdateSettings({ ...settings, playbackRate });
            void playSampleAudio(settings.cloudVoiceAccent, playbackRate);
          }}
        />

        <section
          className="space-y-3 rounded-xl border p-3.5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between">
            <SampleStatusPill
              isEn={isEn}
              sampleScore={sampleScore}
              sampleRecordedNoAsr={sampleRecordedNoAsr}
            />
            <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
              00:02.8
            </span>
          </div>

          {sampleScore ? (
            <div className="flex flex-wrap gap-x-1.5 gap-y-1 text-[16px] font-medium leading-relaxed">
              {sampleScore.words.map((item, idx) => (
                <span
                  key={`${item.word}-${idx}`}
                  style={{
                    color: getWordColor(item.status),
                    textDecoration: item.status === 'missed' ? 'line-through' : 'none',
                  }}
                >
                  {item.word}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[17px] font-medium leading-snug tracking-[-0.01em]">{SAMPLE_SENTENCE}</p>
          )}

          <button
            type="button"
            onClick={() => void playSampleAudio()}
            aria-label={isEn ? 'Play sample sentence' : '点击播放示范音'}
            className="flex h-9 w-full items-center gap-[2px] text-left"
          >
            {SAMPLE_WAVE_BARS.map((bar, idx) => {
              const ratio = idx / SAMPLE_WAVE_BARS.length;
              const active = isRecordingSample ? ratio <= Math.max(0.12, liveMicLevel) : ratio <= playProgress;
              const heightPct = isRecordingSample
                ? Math.max(18, Math.min(100, Math.round(bar * 40 + liveMicLevel * 75)))
                : Math.round(bar * 100);
              return (
                <span
                  key={idx}
                  className="flex-1 rounded-full"
                  style={{
                    height: `${heightPct}%`,
                    backgroundColor: active
                      ? isRecordingSample
                        ? 'var(--accent-record)'
                        : 'var(--accent-source)'
                      : 'var(--bg-subtle)',
                  }}
                />
              );
            })}
          </button>

          {!hasPlayedSample && !isPlayingSample && !sampleScore && (
            <p className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
              {returnedFromMicSetup
                ? isEn
                  ? 'Mic ready! Click "Listen First" to hear the reference, then press Space to shadow.'
                  : '麦克风已就绪！先点「先听示范」听一遍原声，再点右侧跟读。'
                : isEn
                  ? 'Step 1: Listen to the studio voice, then press Space to shadow.'
                  : '第 1 步：点左侧「先听示范」听一遍原声，再按 Space 开口跟读。'}
            </p>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void playSampleAudio()}
              aria-label={isEn ? 'Play reference voice' : '播放示范音'}
              className="tactile-btn inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-semibold"
              style={{
                borderColor: !hasPlayedSample ? 'var(--accent-source)' : 'var(--border-strong)',
                backgroundColor: !hasPlayedSample
                  ? 'var(--accent-source)'
                  : isPlayingSample
                    ? 'var(--accent-source-soft)'
                    : 'var(--bg-surface)',
                color: !hasPlayedSample
                  ? '#FFFFFF'
                  : isPlayingSample
                    ? 'var(--accent-source)'
                    : 'var(--text-primary)',
              }}
            >
              {!hasPlayedSample ? (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>{isEn ? 'Listen First · R' : '先听示范 · R'}</span>
                </>
              ) : (
                <>
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>{isEn ? 'Replay · R' : '重听 · R'}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleToggleSampleRecord()}
              className="tactile-btn inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full px-4 text-[13px] font-semibold text-white"
              style={{
                backgroundColor: 'var(--accent-record)',
                opacity: !hasPlayedSample && !isRecordingSample ? 0.88 : 1,
              }}
            >
              {isRecordingSample ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>{isEn ? 'Stop & Score' : '停止并打分'}</span>
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4" strokeWidth={2} />
                  <span>{isEn ? 'Shadow · Space' : '试读这一句 · Space'}</span>
                </>
              )}
            </button>
          </div>
        </section>
      </div>

      <footer
        className="shrink-0 space-y-2 border-t px-4 py-3.5"
        style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
      >
        <button
          type="button"
          onClick={onContinue}
          className="tactile-btn inline-flex h-11 w-full items-center justify-center gap-2 rounded-full text-[13.5px] font-semibold text-white"
          style={{ backgroundColor: 'var(--accent-source)' }}
        >
          <span>{isEn ? 'Continue & Start 7-Day Free Trial' : '继续并开启 7 天免费试用'}</span>
          <ArrowRight className="h-4 w-4" strokeWidth={2} />
        </button>
        <p className="text-center text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
          {isEn ? 'No credit card required · Core features free forever' : '无需绑卡 · 基础功能永久免费'}
        </p>
      </footer>
    </div>
  );
};
