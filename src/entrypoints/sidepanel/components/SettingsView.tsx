import React, { useEffect, useState } from 'react';
import * as RadioGroup from '@radix-ui/react-radio-group';
import * as Select from '@radix-ui/react-select';
import * as Switch from '@radix-ui/react-switch';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Mic,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  AsrProviderId,
  ChunkingPreset,
  MistakeCaptureMode,
  RewardFeedbackMode,
  ThemePreference,
  TtsProviderId,
  UiLocale,
  UserSettings,
} from '../../../core/types';
import { t } from '../../../core/i18n';
import {
  GEMINI_TTS_MODELS,
  GEMINI_VOICES,
  GOOGLE_CLOUD_VOICES,
  isSiliconFlowEndpoint,
  SILICONFLOW_TTS_MODELS,
  SILICONFLOW_VOICES,
} from '../../../tts/voice-presets';
import type { StorageStats } from '../../../storage/db';
import { testTtsProvider } from '../../../tts/providers';
import { AudioClipPlayer } from '../../../audio/waveform';
import { RewardSoundEngine } from '../../../audio/reward-sfx';
import { toast } from 'sonner';

interface SettingsViewProps {
  settings: UserSettings;
  storageStats: StorageStats;
  asrLocalReady: boolean;
  micPermission: 'checking' | 'granted' | 'prompt' | 'denied';
  onUpdateSettings: (next: UserSettings) => void;
  onOpenGuide: () => void;
  onOpenMicSetup: () => void;
  onClearTtsCache: () => Promise<void>;
  onBack: () => void;
}

const LANGUAGES = [
  { value: 'en-US', label: 'English (en-US)' },
  { value: 'en-GB', label: 'English (en-GB)' },
  { value: 'zh-CN', label: 'Chinese Simplified (zh-CN)' },
  { value: 'zh-TW', label: 'Chinese Traditional (zh-TW)' },
  { value: 'ja-JP', label: 'Japanese (ja-JP)' },
  { value: 'ko-KR', label: 'Korean (ko-KR)' },
  { value: 'es-ES', label: 'Spanish (es-ES)' },
  { value: 'fr-FR', label: 'French (fr-FR)' },
  { value: 'de-DE', label: 'German (de-DE)' },
  { value: 'it-IT', label: 'Italian (it-IT)' },
  { value: 'pt-BR', label: 'Portuguese (pt-BR)' },
  { value: 'ru-RU', label: 'Russian (ru-RU)' },
  { value: 'ar-SA', label: 'Arabic (ar-SA)' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  storageStats,
  asrLocalReady,
  micPermission,
  onUpdateSettings,
  onOpenGuide,
  onOpenMicSetup,
  onClearTtsCache,
  onBack,
}) => {
  const locale = settings.uiLocale;
  const localizedShortcuts = [
    { key: 'Space', desc: t(locale, 'scRecord') },
    { key: 'Shift+Space', desc: t(locale, 'scPtt') },
    { key: 'R', desc: t(locale, 'scReplay') },
    { key: 'A', desc: t(locale, 'scCompare') },
    { key: 'B', desc: t(locale, 'scBlind') },
    { key: 'N', desc: t(locale, 'scNext') },
  ];
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testLatencyMs, setTestLatencyMs] = useState<number | null>(null);
  const [previewPlayer] = useState(() => new AudioClipPlayer());
  const [rewardPreviewEngine] = useState(() => new RewardSoundEngine());

  useEffect(() => {
    return () => {
      previewPlayer.stop();
      rewardPreviewEngine.dispose();
    };
  }, [previewPlayer, rewardPreviewEngine]);

  const ttsMb = storageStats.ttsBytes / (1024 * 1024);
  const recMb = storageStats.recordingBytes / (1024 * 1024);
  const cachePct = Math.min(100, (ttsMb / Math.max(10, settings.ttsCacheMaxMb)) * 100);

  const handleTestVoice = async () => {
    setTesting(true);
    setTestLatencyMs(null);
    try {
      const { latencyMs, blob } = await testTtsProvider(settings);
      setTestLatencyMs(latencyMs);
      toast.success(`TTS connected (${latencyMs}ms)`);
      void previewPlayer.playBlob(blob).catch(() => {});
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'TTS connection failed');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Top Pinned Header */}
      <div
        className="flex h-12 shrink-0 items-center justify-between border-b px-3.5"
        style={{
          backgroundColor: 'var(--bg-canvas)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label={t(locale, 'backToPractice')}
            className="tactile-btn hover-surface inline-flex h-8 w-8 items-center justify-center rounded-lg"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <h1 className="text-[14.5px] font-semibold tracking-tight">{t(locale, 'settingsTitle')}</h1>
        </div>
        <span
          className="font-mono-tabular rounded-md px-2 py-0.5 text-[11px]"
          style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
        >
          v0.1.0
        </span>
      </div>

      {/* Scrollable Sections */}
      <div className="studio-scroll flex-1 space-y-5 overflow-y-auto px-3.5 py-4">
        {/* Section 0: Interface Language (中 / EN / 中英) & Built-in Illustrated Guide */}
        <section className="space-y-2">
          <h2
            className="font-mono-tabular px-1 text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t(locale, 'secInterfaceAndGuide')}
          </h2>

          <div
            className="divide-y divide-[var(--border-subtle)] rounded-xl border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center justify-between gap-3 p-3.5">
              <div className="min-w-0">
                <div className="text-[13px] font-medium">{t(locale, 'uiLocaleLabel')}</div>
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  {t(locale, 'uiLocaleDesc')}
                </div>
              </div>
              <div
                className="inline-flex shrink-0 rounded-lg border p-0.5 text-[11.5px] font-medium"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
                role="group"
                aria-label="Interface language mode"
              >
                {(
                  [
                    { id: 'zh', label: '中文' },
                    { id: 'en', label: 'EN' },
                    { id: 'bilingual', label: '中英' },
                  ] as Array<{ id: UiLocale; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, uiLocale: item.id })}
                    className="rounded-md px-2.5 py-1"
                    style={{
                      backgroundColor: settings.uiLocale === item.id ? 'var(--bg-surface)' : 'transparent',
                      color: settings.uiLocale === item.id ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 p-3.5">
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                  style={{ backgroundColor: 'var(--accent-source-soft)', color: 'var(--accent-source)' }}
                >
                  <BookOpen className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[13px] font-medium">{t(locale, 'guideCardTitle')}</div>
                  <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    {t(locale, 'guideCardDesc')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenGuide}
                className="tactile-btn inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[12px] font-medium"
                style={{
                  backgroundColor: 'var(--text-primary)',
                  color: 'var(--bg-canvas)',
                }}
              >
                <span>{t(locale, 'openBtn')}</span>
                <ExternalLink className="h-3 w-3" />
              </button>
            </div>

            {/* Microphone Device Setup & Hardware Test Row (pinned at top of Settings for instant discovery) */}
            <div className="flex items-center justify-between gap-3 p-3.5">
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                  style={{
                    backgroundColor:
                      micPermission === 'granted'
                        ? 'var(--semantic-correct-soft)'
                        : 'var(--semantic-close-soft)',
                    color:
                      micPermission === 'granted'
                        ? 'var(--semantic-correct)'
                        : 'var(--semantic-close)',
                  }}
                >
                  <Mic className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[13px] font-medium">{t(locale, 'micSettingsTitle')}</span>
                    <span
                      className="font-mono-tabular rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor:
                          micPermission === 'granted'
                            ? 'var(--semantic-correct-soft)'
                            : 'var(--semantic-close-soft)',
                        color:
                          micPermission === 'granted'
                            ? 'var(--semantic-correct)'
                            : 'var(--semantic-close)',
                      }}
                    >
                      {micPermission === 'granted'
                        ? locale === 'en'
                          ? 'Granted'
                          : '已授权'
                        : locale === 'en'
                          ? 'Needs Setup'
                          : '待检测'}
                    </span>
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    {t(locale, 'micSettingsDesc')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenMicSetup}
                className="tactile-btn hover-surface inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-medium"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                <span>{t(locale, 'micSetupBtn')}</span>
                <ExternalLink className="h-3 w-3" />
              </button>
            </div>
          </div>
        </section>

        {/* Section 1: Speech Synthesis */}
        <section className="space-y-2">
          <h2
            className="font-mono-tabular px-1 text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t(locale, 'secTts')}
          </h2>

          <div
            className="space-y-3.5 rounded-xl border p-3.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <RadioGroup.Root
              value={settings.ttsProvider}
              onValueChange={(val) =>
                onUpdateSettings({ ...settings, ttsProvider: val as TtsProviderId })
              }
              className="space-y-2"
            >
              {(
                [
                  { id: 'google-cloud', title: 'Google Cloud TTS', sub: 'Chirp 3 HD · 1M Free/mo' },
                  { id: 'gemini', title: 'Google Gemini TTS', sub: 'Native 24kHz · Express/AI Studio' },
                  { id: 'openai-compat', title: 'OpenAI / Compatible', sub: 'SiliconFlow · Local Proxy' },
                  { id: 'azure', title: 'Azure Speech', sub: 'Neural SSML' },
                  { id: 'elevenlabs', title: 'ElevenLabs', sub: 'Multilingual v2' },
                  { id: 'web-speech', title: 'Browser Built-in', sub: 'Free · No Waveform' },
                ] as const
              ).map((item) => {
                const selected = settings.ttsProvider === item.id;
                return (
                  <label
                    key={item.id}
                    className="flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-[13px]"
                    style={{
                      borderColor: selected ? 'var(--accent-source)' : 'var(--border-subtle)',
                      backgroundColor: selected ? 'var(--accent-source-soft)' : 'transparent',
                    }}
                  >
                    <div className="flex items-center gap-2.5">
                      <RadioGroup.Item
                        value={item.id}
                        className="flex h-4 w-4 items-center justify-center rounded-full border"
                        style={{
                          borderColor: selected ? 'var(--accent-source)' : 'var(--border-strong)',
                          backgroundColor: selected ? 'var(--accent-source)' : 'transparent',
                        }}
                      >
                        <RadioGroup.Indicator className="h-1.5 w-1.5 rounded-full bg-white" />
                      </RadioGroup.Item>
                      <div>
                        <span className="font-medium">{item.title}</span>
                        <span className="ml-1.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                          ({item.sub})
                        </span>
                      </div>
                    </div>
                    {selected && (
                      <span
                        className="font-mono-tabular rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--accent-source)',
                        }}
                      >
                        Active
                      </span>
                    )}
                  </label>
                );
              })}
            </RadioGroup.Root>

            {/* Google Cloud Text-to-Speech (Chirp 3: HD + Neural2, 1M free chars/mo) */}
            {settings.ttsProvider === 'google-cloud' && (
              <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  Google Cloud TTS (Chirp 3: HD / Neural2) · 1M free chars/mo · Auto EN/ZH/JA
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-medium">Google Cloud API Key</label>
                  <div className="relative">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={settings.googleCloud.apiKey}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          googleCloud: { ...settings.googleCloud, apiKey: e.target.value },
                        })
                      }
                      placeholder="AIzaSy…"
                      className="font-mono-tabular h-9 w-full rounded-lg border pl-2.5 pr-9 text-[12px]"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      aria-label={showKey ? 'Hide API key' : 'Show API key'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {t(locale, 'voicePickerLabel')} (Chirp 3: HD US / UK &amp; Neural2)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {GOOGLE_CLOUD_VOICES.map((v) => {
                      const active = settings.googleCloud.voice === v.key;
                      return (
                        <button
                          key={v.key}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              ...settings,
                              googleCloud: { ...settings.googleCloud, voice: v.key },
                            })
                          }
                          className="tactile-btn flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left"
                          style={{
                            backgroundColor: active ? 'var(--text-primary)' : 'var(--bg-canvas)',
                            color: active ? 'var(--bg-canvas)' : 'var(--text-primary)',
                            borderColor: active ? 'var(--text-primary)' : 'var(--border-subtle)',
                          }}
                        >
                          <span className="text-[11.5px] font-semibold">{v.name}</span>
                          <span className="text-[10px] opacity-75">
                            {locale === 'en' ? v.roleEn : v.roleZh}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Google Gemini TTS Form (Vertex AI Express AQ. & AI Studio AIza keys) */}
            {settings.ttsProvider === 'gemini' && (
              <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  Google Gemini 2.5 Native TTS · Auto-supports Vertex Express (AQ.) &amp; AI Studio (AIza)
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-medium">Gemini API Key</label>
                  <div className="relative">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={settings.gemini.apiKey}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          gemini: { ...settings.gemini, apiKey: e.target.value },
                        })
                      }
                      placeholder="AQ.… or AIza…"
                      className="font-mono-tabular h-9 w-full rounded-lg border pl-2.5 pr-9 text-[12px]"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      aria-label={showKey ? 'Hide API key' : 'Show API key'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {GEMINI_TTS_MODELS.map((m) => {
                    const active = settings.gemini.model === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            ...settings,
                            gemini: { ...settings.gemini, model: m.id },
                          })
                        }
                        className="tactile-btn rounded-lg border p-2 text-left"
                        style={{
                          backgroundColor: active ? 'var(--accent-source-soft)' : 'var(--bg-canvas)',
                          borderColor: active ? 'var(--accent-source)' : 'var(--border-subtle)',
                        }}
                      >
                        <div className="font-mono-tabular text-[11.5px] font-semibold">
                          {m.shortName}
                        </div>
                        <div className="text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                          {locale === 'en' ? m.descEn : m.descZh}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div>
                  <div className="mb-1.5 text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {t(locale, 'voicePickerLabel')} (Native US / Multilingual)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {GEMINI_VOICES.map((v) => {
                      const active = settings.gemini.voice === v.key;
                      return (
                        <button
                          key={v.key}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              ...settings,
                              gemini: { ...settings.gemini, voice: v.key },
                            })
                          }
                          className="tactile-btn flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-[11.5px]"
                          style={{
                            backgroundColor: active ? 'var(--text-primary)' : 'var(--bg-canvas)',
                            color: active ? 'var(--bg-canvas)' : 'var(--text-primary)',
                            borderColor: active ? 'var(--text-primary)' : 'var(--border-subtle)',
                          }}
                        >
                          <span className="font-medium">{v.name}</span>
                          <span className="text-[10.5px] opacity-75">
                            {locale === 'en' ? v.roleEn.split(' ')[0] : v.roleZh}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* OpenAI / Compatible Form */}
            {settings.ttsProvider === 'openai-compat' && (
              <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    OpenAI · SiliconFlow · Local Proxy
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        ttsProvider: 'openai-compat',
                        openaiCompat: {
                          ...settings.openaiCompat,
                          baseUrl: 'https://api.siliconflow.cn/v1',
                          model: 'FunAudioLLM/CosyVoice2-0.5B',
                          voice: 'FunAudioLLM/CosyVoice2-0.5B:alex',
                        },
                      })
                    }
                    className="tactile-btn rounded-md border px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: 'var(--accent-source-soft)',
                      borderColor: 'var(--accent-source)',
                      color: 'var(--accent-source)',
                    }}
                  >
                    {t(locale, 'sfPresetBtn')}
                  </button>
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-medium">Base URL</label>
                  <input
                    type="url"
                    value={settings.openaiCompat.baseUrl}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        openaiCompat: { ...settings.openaiCompat, baseUrl: e.target.value },
                      })
                    }
                    placeholder="https://api.siliconflow.cn/v1"
                    className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-medium">API Key</label>
                  <div className="relative">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={settings.openaiCompat.apiKey}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          openaiCompat: { ...settings.openaiCompat, apiKey: e.target.value },
                        })
                      }
                      placeholder="sk-… / pk-…"
                      className="font-mono-tabular h-9 w-full rounded-lg border pl-2.5 pr-9 text-[12px]"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      aria-label={showKey ? 'Hide API key' : 'Show API key'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[12px] font-medium">Model</label>
                    <input
                      type="text"
                      value={settings.openaiCompat.model}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          openaiCompat: { ...settings.openaiCompat, model: e.target.value },
                        })
                      }
                      placeholder="FunAudioLLM/CosyVoice2-0.5B"
                      className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium">Voice</label>
                    <input
                      type="text"
                      value={settings.openaiCompat.voice}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          openaiCompat: { ...settings.openaiCompat, voice: e.target.value },
                        })
                      }
                      placeholder="FunAudioLLM/CosyVoice2-0.5B:anna"
                      className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                </div>

                {(isSiliconFlowEndpoint(settings.openaiCompat.baseUrl) ||
                  settings.openaiCompat.model.includes('CosyVoice2') ||
                  settings.openaiCompat.model.includes('MOSS-TTSD')) && (
                  <div className="space-y-2 pt-0.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      {SILICONFLOW_TTS_MODELS.map((m) => {
                        const active = settings.openaiCompat.model === m.id;
                        const currentRole =
                          settings.openaiCompat.voice.split(':').pop() || 'charles';
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              onUpdateSettings({
                                ...settings,
                                openaiCompat: {
                                  ...settings.openaiCompat,
                                  model: m.id,
                                  voice: `${m.id}:${currentRole}`,
                                },
                              })
                            }
                            className="tactile-btn rounded-lg border p-2 text-left"
                            style={{
                              backgroundColor: active ? 'var(--accent-source-soft)' : 'var(--bg-canvas)',
                              borderColor: active ? 'var(--accent-source)' : 'var(--border-subtle)',
                            }}
                          >
                            <div className="font-mono-tabular text-[11.5px] font-semibold">
                              {m.shortName}
                            </div>
                            <div className="text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                              {locale === 'en' ? m.descEn : m.descZh}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {SILICONFLOW_VOICES.map((v) => {
                        const fullVoice = `${settings.openaiCompat.model}:${v.key}`;
                        const active = settings.openaiCompat.voice === fullVoice;
                        return (
                          <button
                            key={v.key}
                            type="button"
                            onClick={() =>
                              onUpdateSettings({
                                ...settings,
                                openaiCompat: { ...settings.openaiCompat, voice: fullVoice },
                              })
                            }
                            className="tactile-btn rounded-md border px-2 py-1 text-[11px]"
                            style={{
                              backgroundColor: active ? 'var(--text-primary)' : 'var(--bg-canvas)',
                              color: active ? 'var(--bg-canvas)' : 'var(--text-secondary)',
                              borderColor: active ? 'var(--text-primary)' : 'var(--border-subtle)',
                            }}
                          >
                            <span className="font-mono-tabular font-medium">{v.name}</span>
                            <span className="ml-1 opacity-75">
                              {locale === 'en' ? v.roleEn.split(' ')[0] : v.roleZh}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Azure Form */}
            {settings.ttsProvider === 'azure' && (
              <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[12px] font-medium">Region</label>
                    <input
                      type="text"
                      value={settings.azure.region}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          azure: { ...settings.azure, region: e.target.value },
                        })
                      }
                      placeholder="eastus"
                      className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
                      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium">Voice</label>
                    <input
                      type="text"
                      value={settings.azure.voice}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          azure: { ...settings.azure, voice: e.target.value },
                        })
                      }
                      placeholder="en-US-JennyNeural"
                      className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
                      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium">Subscription Key</label>
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={settings.azure.apiKey}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        azure: { ...settings.azure, apiKey: e.target.value },
                      })
                    }
                    className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
              </div>
            )}

            {/* ElevenLabs Form */}
            {settings.ttsProvider === 'elevenlabs' && (
              <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <div>
                  <label className="mb-1 block text-[12px] font-medium">API Key</label>
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={settings.elevenlabs.apiKey}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        elevenlabs: { ...settings.elevenlabs, apiKey: e.target.value },
                      })
                    }
                    className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[12px] font-medium">Voice ID</label>
                    <input
                      type="text"
                      value={settings.elevenlabs.voiceId}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          elevenlabs: { ...settings.elevenlabs, voiceId: e.target.value },
                        })
                      }
                      className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
                      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium">Model ID</label>
                    <input
                      type="text"
                      value={settings.elevenlabs.modelId}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          elevenlabs: { ...settings.elevenlabs, modelId: e.target.value },
                        })
                      }
                      className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
                      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                    />
                  </div>
                </div>
              </div>
            )}

            {settings.ttsProvider !== 'web-speech' && (
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={testing}
                  onClick={handleTestVoice}
                  className="tactile-btn hover-surface inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-medium"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Volume2 className="h-3.5 w-3.5" />}
                  {t(locale, 'testVoiceBtn')}
                </button>
                {testLatencyMs !== null && (
                  <span
                    className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: 'var(--semantic-correct-soft)',
                      color: 'var(--semantic-correct)',
                    }}
                  >
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--semantic-correct)' }} />
                    {t(locale, 'connectedLabel')} · {testLatencyMs}ms
                  </span>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Section 2: Speech Recognition & Appearance */}
        <section className="space-y-2">
          <h2
            className="font-mono-tabular px-1 text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t(locale, 'secAsrDisplay')}
          </h2>

          <div
            className="divide-y divide-[var(--border-subtle)] rounded-xl border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {/* ASR Engine Switcher: Browser Web Speech vs SiliconFlow/OpenAI API */}
            <div className="space-y-3 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium">{t(locale, 'asrEngineLabel')}</span>
                <div
                  className="inline-flex rounded-lg border p-0.5 text-[11.5px] font-medium"
                  style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
                >
                  {(
                    [
                      { id: 'browser', label: t(locale, 'asrEngineBrowser') },
                      { id: 'openai-compat', label: t(locale, 'asrEngineApi') },
                    ] as Array<{ id: AsrProviderId; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, asrProvider: opt.id })}
                      className="rounded-md px-2.5 py-1"
                      style={{
                        backgroundColor: settings.asrProvider === opt.id ? 'var(--bg-surface)' : 'transparent',
                        color: settings.asrProvider === opt.id ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {settings.asrProvider === 'openai-compat' && (
                <div className="space-y-2.5 pt-1">
                  <div>
                    <label className="mb-1 block text-[12px] font-medium">ASR Model</label>
                    <input
                      type="text"
                      value={settings.asrCompat.model}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          asrCompat: { ...settings.asrCompat, model: e.target.value },
                        })
                      }
                      placeholder="FunAudioLLM/SenseVoiceSmall"
                      className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
                      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'FunAudioLLM/SenseVoiceSmall', label: 'SenseVoiceSmall (Free)' },
                          { id: 'Qwen/Qwen3-ASR-1.7B', label: 'Qwen3-ASR-1.7B (EN/ZH 精)' },
                          { id: 'TeleAI/TeleSpeechASR', label: 'TeleSpeechASR (Free)' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({
                              ...settings,
                              asrCompat: { ...settings.asrCompat, model: m.id },
                            })
                          }
                          className="tactile-btn font-mono-tabular rounded-md border px-2 py-0.5 text-[10.5px]"
                          style={{
                            backgroundColor:
                              settings.asrCompat.model === m.id ? 'var(--text-primary)' : 'var(--bg-canvas)',
                            color:
                              settings.asrCompat.model === m.id ? 'var(--bg-canvas)' : 'var(--text-secondary)',
                            borderColor:
                              settings.asrCompat.model === m.id ? 'var(--text-primary)' : 'var(--border-subtle)',
                          }}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center justify-between gap-2 text-[12px]">
                    <span style={{ color: 'var(--text-secondary)' }}>{t(locale, 'reuseTtsAuth')}</span>
                    <Switch.Root
                      checked={settings.asrCompat.reuseTtsAuth}
                      onCheckedChange={(checked) =>
                        onUpdateSettings({
                          ...settings,
                          asrCompat: { ...settings.asrCompat, reuseTtsAuth: checked },
                        })
                      }
                      className="relative h-5 w-9 shrink-0 rounded-full transition-colors"
                      style={{
                        backgroundColor: settings.asrCompat.reuseTtsAuth
                          ? 'var(--accent-source)'
                          : 'var(--border-strong)',
                      }}
                    >
                      <Switch.Thumb
                        className="block h-4 w-4 rounded-full bg-white shadow transition-transform"
                        style={{
                          transform: settings.asrCompat.reuseTtsAuth ? 'translateX(18px)' : 'translateX(2px)',
                        }}
                      />
                    </Switch.Root>
                  </label>

                  {!settings.asrCompat.reuseTtsAuth && (
                    <div className="space-y-2">
                      <input
                        type="url"
                        value={settings.asrCompat.baseUrl}
                        onChange={(e) =>
                          onUpdateSettings({
                            ...settings,
                            asrCompat: { ...settings.asrCompat, baseUrl: e.target.value },
                          })
                        }
                        placeholder="https://api.siliconflow.cn/v1"
                        className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
                        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                      />
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={settings.asrCompat.apiKey}
                        onChange={(e) =>
                          onUpdateSettings({
                            ...settings,
                            asrCompat: { ...settings.asrCompat, apiKey: e.target.value },
                          })
                        }
                        placeholder="ASR API Key"
                        className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
                        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {settings.asrProvider === 'browser' && (
              <>
                <div className="flex items-center justify-between gap-3 p-3.5">
                  <div>
                    <div className="text-[13px] font-medium">{t(locale, 'preferLocalAsrTitle')}</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                      {t(locale, 'preferLocalAsrDesc')}
                    </div>
                  </div>
                  <Switch.Root
                    checked={settings.preferOnDeviceAsr}
                    onCheckedChange={(checked) =>
                      onUpdateSettings({ ...settings, preferOnDeviceAsr: checked })
                    }
                    className="relative h-5 w-9 shrink-0 rounded-full transition-colors"
                    style={{
                      backgroundColor: settings.preferOnDeviceAsr
                        ? 'var(--accent-source)'
                        : 'var(--border-strong)',
                    }}
                  >
                    <Switch.Thumb
                      className="block h-4 w-4 rounded-full bg-white shadow transition-transform"
                      style={{
                        transform: settings.preferOnDeviceAsr ? 'translateX(18px)' : 'translateX(2px)',
                      }}
                    />
                  </Switch.Root>
                </div>

                <div className="flex items-center justify-between px-3.5 py-2.5 text-[12px]">
                  <div className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                    <CheckCircle2
                      className="h-3.5 w-3.5"
                      style={{ color: asrLocalReady ? 'var(--semantic-correct)' : 'var(--text-muted)' }}
                    />
                    <span>
                      {asrLocalReady
                        ? `${settings.defaultLang} on-device pack ready`
                        : 'Will check Chrome local pack on next session'}
                    </span>
                  </div>
                  <span
                    className="font-mono-tabular text-[10.5px] font-semibold uppercase"
                    style={{ color: asrLocalReady ? 'var(--semantic-correct)' : 'var(--text-muted)' }}
                  >
                    {asrLocalReady ? 'Ready' : 'Auto'}
                  </span>
                </div>
              </>
            )}

            {/* Smart Sentence Chunking Pace (Short / Balanced / Flow) */}
            <div className="space-y-2 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium">{t(locale, 'chunkingPresetLabel')}</div>
                  <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    {t(locale, 'chunkingPresetDesc')}
                  </div>
                </div>
              </div>
              <div
                className="grid grid-cols-3 rounded-lg border p-0.5 text-[11.5px] font-medium"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
                role="group"
                aria-label="Sentence chunking pace"
              >
                {(
                  [
                    { id: 'compact', label: t(locale, 'chunkCompact'), sub: '1句' },
                    { id: 'balanced', label: t(locale, 'chunkBalanced'), sub: '8-20词' },
                    { id: 'flow', label: t(locale, 'chunkFlow'), sub: '16-34词' },
                  ] as Array<{ id: ChunkingPreset; label: string; sub: string }>
                ).map((item) => {
                  const active = settings.chunkingPreset === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, chunkingPreset: item.id })}
                      className="rounded-md px-2 py-1.5 text-center"
                      style={{
                        backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      <div>{item.label}</div>
                      <div className="font-mono-tabular text-[10px] opacity-75">{item.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mistake Notebook Auto-Capture Mode */}
            <div className="space-y-2 p-3.5">
              <div className="min-w-0">
                <div className="text-[13px] font-medium">{t(locale, 'mistakeCaptureModeLabel')}</div>
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  {t(locale, 'mistakeCaptureModeDesc')}
                </div>
              </div>
              <div
                className="grid grid-cols-3 rounded-lg border p-0.5 text-[11.5px] font-medium"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
                role="group"
                aria-label="Mistake capture mode"
              >
                {(
                  [
                    { id: 'auto-1', label: t(locale, 'mistakeModeAuto1') },
                    { id: 'auto-2', label: t(locale, 'mistakeModeAuto2') },
                    { id: 'manual', label: t(locale, 'mistakeModeManual') },
                  ] as Array<{ id: MistakeCaptureMode; label: string }>
                ).map((item) => {
                  const active = settings.mistakeCaptureMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, mistakeCaptureMode: item.id })}
                      className="rounded-md px-2 py-1.5 text-center"
                      style={{
                        backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Video Segment Tail Buffer (Anti-cutoff Audio Padding) */}
            <div className="flex items-center justify-between gap-3 p-3.5">
              <div className="min-w-0">
                <div className="text-[13px] font-medium">{t(locale, 'tailBufferLabel')}</div>
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  {t(locale, 'tailBufferDesc')}
                </div>
              </div>
              <div
                className="inline-flex shrink-0 rounded-lg border p-0.5 text-[11px] font-medium"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
                role="group"
                aria-label="Video tail buffer"
              >
                {([250, 500, 800] as const).map((ms) => {
                  const active = settings.segmentTailBufferMs === ms;
                  return (
                    <button
                      key={ms}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, segmentTailBufferMs: ms })}
                      className="font-mono-tabular rounded-md px-2 py-1"
                      style={{
                        backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      +{ms}ms
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Default Language Radix Select (clean vertical alignment) */}
            <div className="flex items-center justify-between gap-3 p-3.5">
              <span className="text-[13px] font-medium">{t(locale, 'defaultLangLabel')}</span>
              <Select.Root
                value={settings.defaultLang}
                onValueChange={(value) => onUpdateSettings({ ...settings, defaultLang: value })}
              >
                <Select.Trigger
                  aria-label="Default language"
                  className="tactile-btn inline-flex h-8 min-w-[168px] items-center justify-between gap-2 rounded-lg border px-2.5 text-[12.5px]"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <Select.Value />
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                </Select.Trigger>
                <Select.Portal>
                  <Select.Content
                    position="popper"
                    sideOffset={4}
                    className="radix-pop-content z-50 max-h-60 overflow-y-auto rounded-lg border p-1 shadow-lg"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                    }}
                  >
                    <Select.Viewport>
                      {LANGUAGES.map((lang) => (
                        <Select.Item
                          key={lang.value}
                          value={lang.value}
                          className="cursor-pointer rounded-md px-2.5 py-1.5 text-[12.5px] outline-none data-[highlighted]:bg-[var(--bg-subtle)]"
                        >
                          <Select.ItemText>{lang.label}</Select.ItemText>
                        </Select.Item>
                      ))}
                    </Select.Viewport>
                  </Select.Content>
                </Select.Portal>
              </Select.Root>
            </div>

            {/* Practice Rewards & Acoustic Chimes */}
            <div className="space-y-2.5 p-3.5">
              <div className="min-w-0">
                <div className="text-[13px] font-medium">{t(locale, 'rewardSectionLabel')}</div>
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  {t(locale, 'rewardSectionDesc')}
                </div>
              </div>
              <div
                className="grid grid-cols-3 rounded-lg border p-0.5 text-[11.5px] font-medium"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
                role="group"
                aria-label="Practice reward feedback mode"
              >
                {(
                  [
                    { id: 'full', label: t(locale, 'rewardModeFull') },
                    { id: 'visual', label: t(locale, 'rewardModeVisual') },
                    { id: 'off', label: t(locale, 'rewardModeOff') },
                  ] as Array<{ id: RewardFeedbackMode; label: string }>
                ).map((item) => {
                  const active = settings.rewardFeedbackMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.id !== 'full') rewardPreviewEngine.stop();
                        onUpdateSettings({ ...settings, rewardFeedbackMode: item.id });
                      }}
                      className="rounded-md px-2 py-1.5 text-center"
                      style={{
                        backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {settings.rewardFeedbackMode === 'full' && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div
                    className="inline-flex rounded-lg border p-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-subtle)',
                    }}
                    role="group"
                    aria-label={t(locale, 'rewardVolumeLabel')}
                  >
                    {(
                      [
                        { value: 0.4, label: t(locale, 'rewardVolumeSoft') },
                        { value: 0.65, label: t(locale, 'rewardVolumeBalanced') },
                        { value: 0.9, label: t(locale, 'rewardVolumeCrisp') },
                      ] as const
                    ).map((opt) => {
                      const active = Math.abs(settings.rewardSoundVolume - opt.value) < 0.08;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            onUpdateSettings({ ...settings, rewardSoundVolume: opt.value });
                            rewardPreviewEngine.playTier(
                              {
                                tier: 'awesome',
                                score: 85,
                                isFlawless: false,
                                comboStreak: 1,
                                semitoneShift: 0,
                                isMilestone: false,
                                particleCount: 8,
                              },
                              opt.value,
                            );
                          }}
                          className="rounded-md px-2 py-1"
                          style={{
                            backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                            color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => rewardPreviewEngine.previewLadder(settings.rewardSoundVolume)}
                    className="tactile-btn hover-surface inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <Volume2 className="h-3.5 w-3.5" style={{ color: 'var(--accent-source)' }} />
                    <span>{t(locale, 'rewardPreviewBtn')}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Theme Selector */}
            <div className="flex items-center justify-between gap-3 p-3.5">
              <span className="text-[13px] font-medium">{t(locale, 'studioThemeLabel')}</span>
              <div
                className="inline-flex rounded-lg border p-0.5 text-[11.5px] font-medium"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
              >
                {(
                  [
                    { mode: 'system', label: t(locale, 'themeSystem') },
                    { mode: 'light', label: t(locale, 'themeLight') },
                    { mode: 'dark', label: t(locale, 'themeDark') },
                  ] as Array<{ mode: ThemePreference; label: string }>
                ).map(({ mode, label }) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, theme: mode })}
                    className="rounded-md px-2.5 py-1"
                    style={{
                      backgroundColor: settings.theme === mode ? 'var(--bg-surface)' : 'transparent',
                      color: settings.theme === mode ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Local Storage & Cache */}
        <section className="space-y-2">
          <h2
            className="font-mono-tabular px-1 text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t(locale, 'secStorage')}
          </h2>
          <div
            className="space-y-2.5 rounded-xl border p-3.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="font-mono-tabular text-[12px]">
              TTS Audio Cache: {ttsMb.toFixed(1)} MB / {settings.ttsCacheMaxMb} MB ({storageStats.ttsCount} clips)
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.max(2, cachePct)}%`,
                  backgroundColor: 'var(--accent-source)',
                }}
              />
            </div>
            <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
              <span className="font-mono-tabular">
                Saved Recordings: {recMb.toFixed(1)} MB ({storageStats.recordingCount})
              </span>
              <button
                type="button"
                onClick={() => void onClearTtsCache()}
                className="tactile-btn hover-surface inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11.5px] font-medium"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                <Trash2 className="h-3 w-3" />
                {t(locale, 'clearTtsCache')}
              </button>
            </div>
          </div>
        </section>

        {/* Section 4: Keyboard Shortcuts */}
        <section className="space-y-2 pb-2">
          <h2
            className="font-mono-tabular px-1 text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t(locale, 'secShortcuts')}
          </h2>
          <div
            className="grid grid-cols-2 gap-2 rounded-xl border p-3"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {localizedShortcuts.map((sc) => (
              <div key={sc.key} className="flex items-center justify-between gap-2 text-[11.5px]">
                <span style={{ color: 'var(--text-secondary)' }}>{sc.desc}</span>
                <span className="keycap shrink-0">{sc.key}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
