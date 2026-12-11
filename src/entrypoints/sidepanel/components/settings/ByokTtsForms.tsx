import React from 'react';
import type { UiLocale, UserSettings } from '../../../../core/types';
import { t } from '../../../../core/i18n';
import {
  GEMINI_TTS_MODELS,
  GEMINI_VOICES,
  GOOGLE_CLOUD_VOICES,
  isSiliconFlowEndpoint,
  SILICONFLOW_TTS_MODELS,
  SILICONFLOW_VOICES,
} from '../../../../tts/voice-presets';
import { ApiKeyInput } from './SettingsPrimitives';

interface ByokFormProps {
  locale: UiLocale;
  settings: UserSettings;
  showKey: boolean;
  onToggleShowKey: () => void;
  onUpdateSettings: (next: UserSettings) => void;
}

const GoogleCloudTtsForm: React.FC<ByokFormProps> = ({
  locale,
  settings,
  showKey,
  onToggleShowKey,
  onUpdateSettings,
}) => (
  <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
    <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
      Google Cloud TTS (Chirp 3: HD / Neural2) · 1M free chars/mo · Auto EN/ZH/JA
    </div>
    <ApiKeyInput
      label="Google Cloud API Key"
      value={settings.googleCloud.apiKey}
      showKey={showKey}
      placeholder="AIzaSy…"
      onChange={(apiKey) =>
        onUpdateSettings({ ...settings, googleCloud: { ...settings.googleCloud, apiKey } })
      }
      onToggleShow={onToggleShowKey}
    />
    <div>
      <div className="mb-1.5 text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
        {t(locale, 'voicePickerLabel')} (Chirp 3: HD US / UK &amp; Neural2)
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {GOOGLE_CLOUD_VOICES.map((v) => {
          const active = settings.googleCloud.voice === v.voiceId;
          return (
            <button
              key={v.voiceId}
              type="button"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  googleCloud: { ...settings.googleCloud, voice: v.voiceId },
                })
              }
              className="tactile-btn flex flex-col items-start rounded-xl border px-2.5 py-1.5 text-left"
              style={{
                backgroundColor: active ? 'var(--accent-primary-soft)' : 'var(--bg-canvas)',
                color: active ? 'var(--accent-primary-ink)' : 'var(--text-primary)',
                borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
              }}
            >
              <span className="text-[11.5px] font-semibold">{v.name}</span>
              <span className="text-[10px] opacity-75">{locale === 'en' ? v.roleEn : v.roleZh}</span>
            </button>
          );
        })}
      </div>
    </div>
  </div>
);

const GeminiTtsForm: React.FC<ByokFormProps> = ({
  locale,
  settings,
  showKey,
  onToggleShowKey,
  onUpdateSettings,
}) => (
  <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
    <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
      Google Gemini 2.5 Native TTS · Auto-supports Vertex Express (AQ.) &amp; AI Studio (AIza)
    </div>
    <ApiKeyInput
      label="Gemini API Key"
      value={settings.gemini.apiKey}
      showKey={showKey}
      placeholder="AQ.… or AIza…"
      onChange={(apiKey) => onUpdateSettings({ ...settings, gemini: { ...settings.gemini, apiKey } })}
      onToggleShow={onToggleShowKey}
    />
    <div className="grid grid-cols-2 gap-1.5">
      {GEMINI_TTS_MODELS.map((m) => {
        const active = settings.gemini.model === m.id;
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => onUpdateSettings({ ...settings, gemini: { ...settings.gemini, model: m.id } })}
            className="tactile-btn rounded-lg border p-2 text-left"
            style={{
              backgroundColor: active ? 'var(--accent-source-soft)' : 'var(--bg-canvas)',
              borderColor: active ? 'var(--accent-source)' : 'var(--border-subtle)',
            }}
          >
            <div className="font-mono-tabular text-[11.5px] font-semibold">{m.shortName}</div>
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
          const active = settings.gemini.voice === v.voiceId;
          return (
            <button
              key={v.voiceId}
              type="button"
              onClick={() => onUpdateSettings({ ...settings, gemini: { ...settings.gemini, voice: v.voiceId } })}
              className="tactile-btn flex items-center justify-between rounded-xl border px-2.5 py-1.5 text-left text-[11.5px]"
              style={{
                backgroundColor: active ? 'var(--accent-primary-soft)' : 'var(--bg-canvas)',
                color: active ? 'var(--accent-primary-ink)' : 'var(--text-primary)',
                borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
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
);

const SiliconFlowPresetPanel: React.FC<{
  locale: UiLocale;
  settings: UserSettings;
  onUpdateSettings: (next: UserSettings) => void;
}> = ({ locale, settings, onUpdateSettings }) => (
  <div className="space-y-2 pt-0.5">
    <div className="grid grid-cols-2 gap-1.5">
      {SILICONFLOW_TTS_MODELS.map((m) => {
        const active = settings.openaiCompat.model === m.id;
        const currentRole = settings.openaiCompat.voice.split(':').pop() || 'charles';
        return (
          <button
            key={m.id}
            type="button"
            onClick={() =>
              onUpdateSettings({
                ...settings,
                openaiCompat: { ...settings.openaiCompat, model: m.id, voice: `${m.id}:${currentRole}` },
              })
            }
            className="tactile-btn rounded-lg border p-2 text-left"
            style={{
              backgroundColor: active ? 'var(--accent-source-soft)' : 'var(--bg-canvas)',
              borderColor: active ? 'var(--accent-source)' : 'var(--border-subtle)',
            }}
          >
            <div className="font-mono-tabular text-[11.5px] font-semibold">{m.shortName}</div>
            <div className="text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
              {locale === 'en' ? m.descEn : m.descZh}
            </div>
          </button>
        );
      })}
    </div>

    <div className="flex flex-wrap gap-1.5">
      {SILICONFLOW_VOICES.map((v) => {
        const fullVoice = `${settings.openaiCompat.model}:${v.voiceId}`;
        const active = settings.openaiCompat.voice === fullVoice;
        return (
          <button
            key={v.voiceId}
            type="button"
            onClick={() =>
              onUpdateSettings({
                ...settings,
                openaiCompat: { ...settings.openaiCompat, voice: fullVoice },
              })
            }
            className="tactile-btn rounded-full border px-2.5 py-1 text-[11px]"
            style={{
              backgroundColor: active ? 'var(--accent-primary-soft)' : 'var(--bg-canvas)',
              color: active ? 'var(--accent-primary-ink)' : 'var(--text-secondary)',
              borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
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
);

const OpenAiCompatTtsForm: React.FC<ByokFormProps> = ({
  locale,
  settings,
  showKey,
  onToggleShowKey,
  onUpdateSettings,
}) => {
  const showSiliconFlowPresets =
    isSiliconFlowEndpoint(settings.openaiCompat.baseUrl) ||
    settings.openaiCompat.model.includes('CosyVoice2') ||
    settings.openaiCompat.model.includes('MOSS-TTSD');

  return (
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
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        />
      </div>

      <ApiKeyInput
        label="API Key"
        value={settings.openaiCompat.apiKey}
        showKey={showKey}
        placeholder="sk-… / pk-…"
        onChange={(apiKey) =>
          onUpdateSettings({ ...settings, openaiCompat: { ...settings.openaiCompat, apiKey } })
        }
        onToggleShow={onToggleShowKey}
      />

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
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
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
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
          />
        </div>
      </div>

      {showSiliconFlowPresets && (
        <SiliconFlowPresetPanel locale={locale} settings={settings} onUpdateSettings={onUpdateSettings} />
      )}
    </div>
  );
};

const AzureTtsForm: React.FC<ByokFormProps> = ({ settings, showKey, onToggleShowKey, onUpdateSettings }) => (
  <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
    <div className="grid grid-cols-2 gap-2">
      <div>
        <label className="mb-1 block text-[12px] font-medium">Region</label>
        <input
          type="text"
          value={settings.azure.region}
          onChange={(e) => onUpdateSettings({ ...settings, azure: { ...settings.azure, region: e.target.value } })}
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
          onChange={(e) => onUpdateSettings({ ...settings, azure: { ...settings.azure, voice: e.target.value } })}
          placeholder="en-US-JennyNeural"
          className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        />
      </div>
    </div>
    <ApiKeyInput
      label="Subscription Key"
      value={settings.azure.apiKey}
      showKey={showKey}
      onChange={(apiKey) => onUpdateSettings({ ...settings, azure: { ...settings.azure, apiKey } })}
      onToggleShow={onToggleShowKey}
    />
  </div>
);

const ElevenLabsTtsForm: React.FC<ByokFormProps> = ({
  settings,
  showKey,
  onToggleShowKey,
  onUpdateSettings,
}) => (
  <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
    <ApiKeyInput
      label="API Key"
      value={settings.elevenlabs.apiKey}
      showKey={showKey}
      onChange={(apiKey) => onUpdateSettings({ ...settings, elevenlabs: { ...settings.elevenlabs, apiKey } })}
      onToggleShow={onToggleShowKey}
    />
    <div className="grid grid-cols-2 gap-2">
      <div>
        <label className="mb-1 block text-[12px] font-medium">Voice ID</label>
        <input
          type="text"
          value={settings.elevenlabs.voiceId}
          onChange={(e) =>
            onUpdateSettings({ ...settings, elevenlabs: { ...settings.elevenlabs, voiceId: e.target.value } })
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
            onUpdateSettings({ ...settings, elevenlabs: { ...settings.elevenlabs, modelId: e.target.value } })
          }
          className="font-mono-tabular h-9 w-full rounded-lg border px-2.5 text-[12px]"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        />
      </div>
    </div>
  </div>
);

export const ActiveByokTtsForm: React.FC<ByokFormProps> = (props) => {
  switch (props.settings.ttsProvider) {
    case 'google-cloud':
      return <GoogleCloudTtsForm {...props} />;
    case 'gemini':
      return <GeminiTtsForm {...props} />;
    case 'openai-compat':
      return <OpenAiCompatTtsForm {...props} />;
    case 'azure':
      return <AzureTtsForm {...props} />;
    case 'elevenlabs':
      return <ElevenLabsTtsForm {...props} />;
    default:
      return null;
  }
};
