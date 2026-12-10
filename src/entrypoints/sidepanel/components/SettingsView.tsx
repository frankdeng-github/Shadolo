import React, { useState } from 'react';
import * as RadioGroup from '@radix-ui/react-radio-group';
import * as Select from '@radix-ui/react-select';
import * as Switch from '@radix-ui/react-switch';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Loader2,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { ThemePreference, TtsProviderId, UserSettings } from '../../../core/types';
import type { StorageStats } from '../../../storage/db';
import { testTtsProvider } from '../../../tts/providers';
import { AudioClipPlayer } from '../../../audio/waveform';
import { toast } from 'sonner';

interface SettingsViewProps {
  settings: UserSettings;
  storageStats: StorageStats;
  asrLocalReady: boolean;
  onUpdateSettings: (next: UserSettings) => void;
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

const SHORTCUTS = [
  { key: 'Space', desc: 'Record / Stop / Retry' },
  { key: 'Shift+Space', desc: 'Push-to-Talk (hold)' },
  { key: 'R', desc: 'Replay original' },
  { key: 'A', desc: 'Compare A → B' },
  { key: 'B', desc: 'Blind listen mask' },
  { key: 'N', desc: 'Next sentence' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  storageStats,
  asrLocalReady,
  onUpdateSettings,
  onClearTtsCache,
  onBack,
}) => {
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testLatencyMs, setTestLatencyMs] = useState<number | null>(null);
  const [previewPlayer] = useState(() => new AudioClipPlayer());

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
            aria-label="Back to practice"
            className="tactile-btn hover-surface inline-flex h-8 w-8 items-center justify-center rounded-lg"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <h1 className="text-[14.5px] font-semibold tracking-tight">Settings</h1>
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
        {/* Section 1: Speech Synthesis */}
        <section className="space-y-2">
          <h2
            className="font-mono-tabular px-1 text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            Speech Synthesis (Articles)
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
                  { id: 'web-speech', title: 'Browser Built-in', sub: 'Free · No Waveform' },
                  { id: 'openai-compat', title: 'OpenAI / Compatible', sub: 'Audio Blob + Cache' },
                  { id: 'azure', title: 'Azure Speech', sub: 'Neural SSML' },
                  { id: 'elevenlabs', title: 'ElevenLabs', sub: 'Multilingual v2' },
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

            {/* OpenAI / Compatible Form */}
            {settings.ttsProvider === 'openai-compat' && (
              <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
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
                    placeholder="https://api.openai.com/v1"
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
                      placeholder="sk-…"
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
                      placeholder="gpt-4o-mini-tts"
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
                      placeholder="alloy"
                      className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    />
                  </div>
                </div>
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
                  Test Voice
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
                    Connected · {testLatencyMs}ms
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
            Speech Recognition &amp; Display
          </h2>

          <div
            className="divide-y divide-[var(--border-subtle)] rounded-xl border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center justify-between gap-3 p-3.5">
              <div>
                <div className="text-[13px] font-medium">Prefer On-Device Recognition</div>
                <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  Chrome Local · Voice stays on this device when available
                </div>
              </div>
              <Switch.Root
                checked={settings.preferOnDeviceAsr}
                onCheckedChange={(checked) =>
                  onUpdateSettings({ ...settings, preferOnDeviceAsr: checked })
                }
                className="relative h-5 w-9 shrink-0 rounded-full transition-colors"
                style={{
                  backgroundColor: settings.preferOnDeviceAsr ? 'var(--accent-source)' : 'var(--border-strong)',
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

            {/* Default Language Radix Select (clean vertical alignment) */}
            <div className="flex items-center justify-between gap-3 p-3.5">
              <span className="text-[13px] font-medium">Default Language</span>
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

            {/* Theme Selector */}
            <div className="flex items-center justify-between gap-3 p-3.5">
              <span className="text-[13px] font-medium">Studio Theme</span>
              <div
                className="inline-flex rounded-lg border p-0.5 text-[11.5px] font-medium"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
              >
                {(['system', 'light', 'dark'] as ThemePreference[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, theme: mode })}
                    className="rounded-md px-2.5 py-1 capitalize"
                    style={{
                      backgroundColor: settings.theme === mode ? 'var(--bg-surface)' : 'transparent',
                      color: settings.theme === mode ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    {mode}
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
            Local Storage &amp; Cache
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
                Clear TTS Cache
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
            Keyboard Shortcuts
          </h2>
          <div
            className="grid grid-cols-2 gap-2 rounded-xl border p-3"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {SHORTCUTS.map((sc) => (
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
