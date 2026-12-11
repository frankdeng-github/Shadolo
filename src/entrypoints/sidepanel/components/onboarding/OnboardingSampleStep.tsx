import React from 'react';
import {
  ArrowCounterClockwise,
  ArrowRight,
  CheckCircle,
  FilmSlate,
  Globe,
  Microphone,
  Play,
  Stop,
  TelevisionSimple,
  YoutubeLogo,
} from '@phosphor-icons/react';
import { ShadoloBrandMark } from '../../../shared/ShadoloBrandMark';
import { ShadoloMascot } from '../../../shared/ShadoloMascot';
import type {
  CloudVoiceAccent,
  PreferredLearningSource,
  ScoreResult,
  UiLocale,
  UserSettings,
} from '../../../../core/types';
import { SoftSoundWave } from '../practice/SoftSoundWave';
import { ONBOARDING_SAMPLE_SENTENCE, useOnboardingSample } from './useOnboardingSample';

const SAMPLE_SENTENCE = ONBOARDING_SAMPLE_SENTENCE;
const SAMPLE_WAVE_BARS = [
  0.24, 0.38, 0.56, 0.42, 0.72, 0.88, 0.64, 0.48, 0.76, 0.92, 0.68, 0.52,
  0.84, 0.74, 0.58, 0.44, 0.78, 0.95, 0.82, 0.62, 0.46, 0.70, 0.86, 0.66,
  0.50, 0.36, 0.60, 0.80, 0.72, 0.54, 0.40, 0.68, 0.84, 0.62, 0.46, 0.32,
  0.52, 0.74, 0.64, 0.48,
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
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
      style={{
        backgroundColor: done ? 'var(--semantic-correct-soft)' : 'var(--accent-primary-soft)',
        color: done ? 'var(--semantic-correct)' : 'var(--accent-primary-ink)',
      }}
    >
      {sampleScore ? (
        <>
          <CheckCircle className="h-3.5 w-3.5" weight="duotone" />
          <span className="font-mono-tabular">
            {isEn ? `Scored · ${sampleScore.score}%` : `首句试读完成 · ${sampleScore.score}%`}
          </span>
        </>
      ) : sampleRecordedNoAsr ? (
        <>
          <CheckCircle className="h-3.5 w-3.5" weight="duotone" />
          <span>
            {isEn ? 'Take recorded · Sign in for cloud scoring' : '录音已采集 · 登录启用云端高精度打分'}
          </span>
        </>
      ) : (
        <span>{isEn ? '30s Try-Out · 1 Sentence' : '30 秒轻松试练'}</span>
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
    { id: 'youtube', label: 'YouTube', icon: <YoutubeLogo className="h-5 w-5" weight="duotone" /> },
    { id: 'bilibili', label: 'Bilibili', icon: <TelevisionSimple className="h-5 w-5" weight="duotone" /> },
    { id: 'netflix', label: 'Netflix', icon: <FilmSlate className="h-5 w-5" weight="duotone" /> },
    { id: 'article', label: isEn ? 'Articles' : '英文网页', icon: <Globe className="h-5 w-5" weight="duotone" /> },
  ];

  return (
    <section className="q-card space-y-3.5 p-3.5">
      <div className="space-y-2">
        <div className="text-[12px] font-bold" style={{ color: 'var(--text-secondary)' }}>
          {isEn ? 'Primary Source' : '常用跟读素材'}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {sourceOptions.map((item) => {
            const selected = settings.preferredSource === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSource(item.id)}
                className="tactile-btn flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 px-2 py-2.5 text-[12px] font-bold"
                style={{
                  borderColor: selected ? 'var(--accent-primary)' : 'var(--border-subtle)',
                  backgroundColor: selected ? 'var(--accent-primary-soft)' : 'var(--bg-canvas)',
                  color: selected ? 'var(--accent-primary-ink)' : 'var(--text-primary)',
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
        <div className="text-[12px] font-bold" style={{ color: 'var(--text-secondary)' }}>
          {isEn ? 'Voice Accent & Pace' : '示范口音与语速'}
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
                  data-active={selected}
                  className="q-pill px-3 py-1 text-[12px]"
                >
                  {acc === 'us' ? (isEn ? 'US English' : '美音 US') : isEn ? 'UK English' : '英音 UK'}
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
                  data-active={selected}
                  className="q-pill font-mono-tabular px-2.5 py-1 text-[12px]"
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

const SampleStepHeader: React.FC<{ isEn: boolean; onToggleLocale: () => void }> = ({
  isEn,
  onToggleLocale,
}) => (
  <header className="flex h-[52px] shrink-0 items-center justify-between px-4">
    <div className="flex items-center gap-2">
      <ShadoloBrandMark size="sm" />
      <span className="text-[15px] font-extrabold tracking-tight">Shadolo</span>
    </div>
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onToggleLocale}
        className="tactile-btn hover-surface rounded-full border px-2.5 py-1 text-[11px] font-semibold"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--text-secondary)',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        {isEn ? '中文' : '中/EN'}
      </button>
      <span
        className="font-mono-tabular rounded-full px-2.5 py-1 text-[11px] font-bold"
        style={{
          backgroundColor: 'var(--accent-primary-soft)',
          color: 'var(--accent-primary-ink)',
        }}
      >
        1 / 2
      </span>
    </div>
  </header>
);

const SampleWaveformButton: React.FC<{
  isEn: boolean;
  isRecordingSample: boolean;
  liveMicLevel: number;
  playProgress: number;
  onPlay: () => void;
}> = ({ isEn, isRecordingSample, liveMicLevel, playProgress, onPlay }) => (
  <button
    type="button"
    onClick={onPlay}
    aria-label={isEn ? 'Play sample sentence' : '点击播放示范音'}
    className="flex h-10 w-full items-center gap-[3px] rounded-2xl px-3 text-left"
    style={{ backgroundColor: 'var(--bg-subtle)' }}
  >
    {SAMPLE_WAVE_BARS.map((bar, idx) => {
      const ratio = idx / SAMPLE_WAVE_BARS.length;
      const active = isRecordingSample ? ratio <= Math.max(0.15, liveMicLevel) : ratio <= playProgress;
      const heightPct = isRecordingSample
        ? Math.max(20, Math.min(92, Math.round(bar * 42 + liveMicLevel * 72)))
        : Math.round(bar * 85);
      const barColor = !active
        ? 'var(--border-strong)'
        : isRecordingSample
          ? 'var(--accent-record)'
          : 'var(--accent-primary)';
      return (
        <span
          key={idx}
          className="flex-1 rounded-full"
          style={{ height: `${heightPct}%`, backgroundColor: barColor, opacity: active ? 1 : 0.45 }}
        />
      );
    })}
  </button>
);

function getPrePlayHintText(returnedFromMicSetup: boolean, isEn: boolean): string {
  if (returnedFromMicSetup) {
    return isEn
      ? 'Mic ready! Tap "Listen First" to hear the voice, then press Space to shadow.'
      : '麦克风已就绪！先点「先听示范」听一遍原声，再点右侧开口跟读。';
  }
  return isEn
    ? 'Step 1: Listen to the voice, then press Space to shadow.'
    : '第 1 步：点左侧「先听示范」听一遍原声，再按 Space 开口跟读。';
}

const SamplePracticeCard: React.FC<{
  isEn: boolean;
  sampleScore: ScoreResult | null;
  sampleRecordedNoAsr: boolean;
  isPlayingSample: boolean;
  hasPlayedSample: boolean;
  playProgress: number;
  isRecordingSample: boolean;
  liveMicLevel: number;
  returnedFromMicSetup: boolean;
  onPlaySample: () => void;
  onToggleRecord: () => void;
}> = ({
  isEn,
  sampleScore,
  sampleRecordedNoAsr,
  isPlayingSample,
  hasPlayedSample,
  playProgress,
  isRecordingSample,
  liveMicLevel,
  returnedFromMicSetup,
  onPlaySample,
  onToggleRecord,
}) => (
  <section className="q-card-focus space-y-3 p-4" style={{ borderWidth: '1.5px' }}>
    <div className="flex items-center justify-between">
      <SampleStatusPill isEn={isEn} sampleScore={sampleScore} sampleRecordedNoAsr={sampleRecordedNoAsr} />
      <span className="font-mono-tabular text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
        00:02.8
      </span>
    </div>

    {sampleScore ? (
      <div className="flex flex-wrap gap-x-1.5 gap-y-1 text-[16.5px] font-semibold leading-relaxed">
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
      <p className="text-[17.5px] font-semibold leading-snug tracking-[-0.01em]">{SAMPLE_SENTENCE}</p>
    )}

    <SampleWaveformButton
      isEn={isEn}
      isRecordingSample={isRecordingSample}
      liveMicLevel={liveMicLevel}
      playProgress={playProgress}
      onPlay={onPlaySample}
    />

    {!hasPlayedSample && !isPlayingSample && !sampleScore && (
      <p className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
        {getPrePlayHintText(returnedFromMicSetup, isEn)}
      </p>
    )}

    <div className="flex items-center gap-2 pt-0.5">
      <button
        type="button"
        onClick={onPlaySample}
        aria-label={isEn ? 'Play reference voice' : '播放示范音'}
        className={`inline-flex h-11 shrink-0 items-center justify-center gap-1.5 px-3.5 text-[12.5px] ${
          !hasPlayedSample ? 'q-button' : 'q-button-soft'
        }`}
      >
        {!hasPlayedSample ? (
          <>
            <Play className="h-4 w-4" weight="fill" />
            <span>{isEn ? 'Listen · R' : '先听示范'}</span>
          </>
        ) : (
          <>
            <ArrowCounterClockwise className="h-4 w-4" weight="duotone" />
            <span>{isEn ? 'Replay · R' : '重听'}</span>
          </>
        )}
      </button>

      <div className="relative flex-1">
        {isRecordingSample && <span aria-hidden="true" className="q-record-halo" />}
        <button
          type="button"
          onClick={onToggleRecord}
          className={`relative inline-flex h-11 w-full items-center justify-center gap-2 px-4 text-[13px] ${
            isRecordingSample ? 'q-button-record' : hasPlayedSample ? 'q-button' : 'q-button-record'
          }`}
          style={{ opacity: !hasPlayedSample && !isRecordingSample ? 0.9 : 1 }}
        >
          {isRecordingSample ? (
            <>
              <SoftSoundWave micLevel={liveMicLevel} active variant="button" />
              <Stop className="h-3.5 w-3.5" weight="fill" />
              <span>{isEn ? 'Stop & Score' : '停止并打分'}</span>
            </>
          ) : (
            <>
              <Microphone className="h-4 w-4" weight="duotone" />
              <span>{isEn ? 'Shadow · Space' : '试读这一句'}</span>
            </>
          )}
        </button>
      </div>
    </div>
  </section>
);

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
  const sample = useOnboardingSample({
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
      <SampleStepHeader isEn={isEn} onToggleLocale={toggleLocale} />

      <div className="studio-scroll flex-1 space-y-3.5 overflow-y-auto px-4 pb-4 pt-1">
        <div className="flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-1">
            <h1 className="text-[19px] font-extrabold leading-snug tracking-tight">
              {isEn ? 'Make daily shadowing light & fun' : '把任意视频与网页，变成轻松的跟读角'}
            </h1>
            <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {isEn
                ? 'One tactile loop for YouTube, Bilibili, Netflix, and web articles.'
                : 'YouTube、B站、Netflix 与网页文章，打开侧边栏就能随时开口练两句。'}
            </p>
          </div>
          <ShadoloMascot
            mood={
              sample.isRecordingSample
                ? 'encourage'
                : sample.isPlayingSample
                  ? 'listen'
                  : sampleScore
                    ? 'cheer'
                    : 'wave'
            }
            size="md"
            animate={
              sample.isRecordingSample
                ? 'encourage'
                : sample.isPlayingSample
                  ? 'groove'
                  : sampleScore
                    ? 'celebrate'
                    : 'breathe'
            }
            showEmotes
            className="shrink-0"
          />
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
            void sample.playSampleAudio(cloudVoiceAccent, settings.playbackRate);
          }}
          onSelectRate={(playbackRate) => {
            onUpdateSettings({ ...settings, playbackRate });
            void sample.playSampleAudio(settings.cloudVoiceAccent, playbackRate);
          }}
        />

        <SamplePracticeCard
          isEn={isEn}
          sampleScore={sampleScore}
          sampleRecordedNoAsr={sample.sampleRecordedNoAsr}
          isPlayingSample={sample.isPlayingSample}
          hasPlayedSample={sample.hasPlayedSample}
          playProgress={sample.playProgress}
          isRecordingSample={sample.isRecordingSample}
          liveMicLevel={sample.liveMicLevel}
          returnedFromMicSetup={sample.returnedFromMicSetup}
          onPlaySample={() => void sample.playSampleAudio()}
          onToggleRecord={() => void sample.handleToggleSampleRecord()}
        />
      </div>

      <footer className="shrink-0 space-y-2 px-4 pb-4 pt-2">
        <button
          type="button"
          onClick={onContinue}
          className="q-button inline-flex h-12 w-full items-center justify-center gap-2 text-[14px]"
        >
          <span>{isEn ? 'Continue & Start 7-Day Free Trial' : '继续并开启 7 天免费试用'}</span>
          <ArrowRight className="h-4 w-4" weight="bold" />
        </button>
        <p className="text-center text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
          {isEn ? 'No credit card required · Core features free forever' : '无需绑卡 · 基础功能永久免费'}
        </p>
      </footer>
    </div>
  );
};
