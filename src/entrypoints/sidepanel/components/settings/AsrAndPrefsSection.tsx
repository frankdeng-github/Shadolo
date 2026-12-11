import React from 'react';
import * as Select from '@radix-ui/react-select';
import { CaretDown, CheckCircle, SpeakerHigh } from '@phosphor-icons/react';
import type {
  AsrProviderId,
  ChunkingPreset,
  MistakeCaptureMode,
  RewardFeedbackMode,
  UiLocale,
  UserSettings,
} from '../../../../core/types';
import { t } from '../../../../core/i18n';
import type { RewardSoundEngine } from '../../../../audio/reward-sfx';
import { uiSoundEngine, type UiSfxPreset } from '../../../../audio/ui-sfx';
import { SegmentedControl, StudioSwitch } from './SettingsPrimitives';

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

const ASR_PRESET_MODELS = [
  { id: 'FunAudioLLM/SenseVoiceSmall', label: 'SenseVoiceSmall (Free)' },
  { id: 'Qwen/Qwen3-ASR-1.7B', label: 'Qwen3-ASR-1.7B (EN/ZH 精)' },
  { id: 'TeleAI/TeleSpeechASR', label: 'TeleSpeechASR (Free)' },
] as const;

interface AsrAndPrefsSectionProps {
  locale: UiLocale;
  settings: UserSettings;
  asrLocalReady: boolean;
  showKey: boolean;
  rewardPreviewEngine: RewardSoundEngine;
  onUpdateSettings: (next: UserSettings) => void;
}

const OpenAiCompatAsrFields: React.FC<{
  locale: UiLocale;
  settings: UserSettings;
  showKey: boolean;
  onUpdateSettings: (next: UserSettings) => void;
}> = ({ locale, settings, showKey, onUpdateSettings }) => (
  <div className="space-y-2.5 pt-1">
    <div>
      <label className="mb-1 block text-[12px] font-semibold">ASR Model</label>
      <input
        type="text"
        value={settings.asrCompat.model}
        onChange={(e) =>
          onUpdateSettings({ ...settings, asrCompat: { ...settings.asrCompat, model: e.target.value } })
        }
        placeholder="FunAudioLLM/SenseVoiceSmall"
        className="font-code h-9 w-full rounded-xl border px-3 text-[12px]"
        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
      />
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {ASR_PRESET_MODELS.map((m) => {
          const active = settings.asrCompat.model === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() =>
                onUpdateSettings({ ...settings, asrCompat: { ...settings.asrCompat, model: m.id } })
              }
              data-active={active}
              className="q-pill font-mono-tabular px-2.5 py-1 text-[10.5px]"
            >
              {m.label}
            </button>
          );
        })}
      </div>
    </div>

    <label className="flex cursor-pointer items-center justify-between gap-2 text-[12px]">
      <span style={{ color: 'var(--text-secondary)' }}>{t(locale, 'reuseTtsAuth')}</span>
      <StudioSwitch
        checked={settings.asrCompat.reuseTtsAuth}
        onCheckedChange={(reuseTtsAuth) =>
          onUpdateSettings({ ...settings, asrCompat: { ...settings.asrCompat, reuseTtsAuth } })
        }
      />
    </label>

    {!settings.asrCompat.reuseTtsAuth && (
      <div className="space-y-2">
        <input
          type="url"
          value={settings.asrCompat.baseUrl}
          onChange={(e) =>
            onUpdateSettings({ ...settings, asrCompat: { ...settings.asrCompat, baseUrl: e.target.value } })
          }
          placeholder="https://api.siliconflow.cn/v1"
          className="font-code h-9 w-full rounded-xl border px-3 text-[12px]"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        />
        <input
          type={showKey ? 'text' : 'password'}
          value={settings.asrCompat.apiKey}
          onChange={(e) =>
            onUpdateSettings({ ...settings, asrCompat: { ...settings.asrCompat, apiKey: e.target.value } })
          }
          placeholder="ASR API Key"
          className="font-code h-9 w-full rounded-xl border px-3 text-[12px]"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        />
      </div>
    )}
  </div>
);

const RewardSoundRow: React.FC<{
  locale: UiLocale;
  settings: UserSettings;
  rewardPreviewEngine: RewardSoundEngine;
  onUpdateSettings: (next: UserSettings) => void;
}> = ({ locale, settings, rewardPreviewEngine, onUpdateSettings }) => {
  const volumes = [
    { value: 0.4, label: t(locale, 'rewardVolumeSoft') },
    { value: 0.65, label: t(locale, 'rewardVolumeBalanced') },
    { value: 0.9, label: t(locale, 'rewardVolumeCrisp') },
  ] as const;

  return (
    <div className="space-y-2.5 p-3.5">
      <div className="min-w-0">
        <div className="text-[13px] font-semibold">{t(locale, 'rewardSectionLabel')}</div>
        <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
          {t(locale, 'rewardSectionDesc')}
        </div>
      </div>

      <SegmentedControl<RewardFeedbackMode>
        gridCols={3}
        ariaLabel="Practice reward feedback mode"
        buttonClass="rounded-xl px-2 py-1.5 text-center"
        value={settings.rewardFeedbackMode}
        onChange={(rewardFeedbackMode) => {
          if (rewardFeedbackMode !== 'full') rewardPreviewEngine.stop();
          onUpdateSettings({ ...settings, rewardFeedbackMode });
        }}
        options={[
          { id: 'full', label: t(locale, 'rewardModeFull') },
          { id: 'visual', label: t(locale, 'rewardModeVisual') },
          { id: 'off', label: t(locale, 'rewardModeOff') },
        ]}
      />

      {settings.rewardFeedbackMode === 'full' && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div
            className="inline-flex rounded-full border p-0.5 text-[11px] font-semibold"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
            role="group"
            aria-label={t(locale, 'rewardVolumeLabel')}
          >
            {volumes.map((opt) => {
              const active = Math.abs(settings.rewardSoundVolume - opt.value) < 0.08;
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-sfx="none"
                  onClick={() => {
                    onUpdateSettings({ ...settings, rewardSoundVolume: opt.value });
                    rewardPreviewEngine.unlock();
                    rewardPreviewEngine.playTier(
                      {
                        tier: 'awesome',
                        voiceClip: 'awesome',
                        score: 85,
                        isFlawless: false,
                        comboStreak: 1,
                        semitoneShift: 0,
                        isMilestone: false,
                        particleCount: 10,
                      },
                      opt.value,
                    );
                  }}
                  className="tactile-btn rounded-full px-2.5 py-1"
                  style={{
                    backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    boxShadow: active ? 'var(--shadow-card)' : 'none',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-sfx="none"
            onClick={() => rewardPreviewEngine.previewLadder(settings.rewardSoundVolume)}
            className="q-button-soft inline-flex h-8 items-center gap-1.5 px-3 text-[11.5px]"
          >
            <SpeakerHigh className="h-3.5 w-3.5" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />
            <span>{t(locale, 'rewardPreviewBtn')}</span>
          </button>
        </div>
      )}
    </div>
  );
};

const UI_SFX_PREVIEW_KEYS: ReadonlyArray<{
  preset: UiSfxPreset;
  zh: string;
  en: string;
}> = [
  { preset: 'primary', zh: '确认', en: 'Confirm' },
  { preset: 'toggle-on', zh: '开关', en: 'Toggle' },
  { preset: 'record-start', zh: '录音', en: 'Rec' },
  { preset: 'reward', zh: '打卡', en: 'Reward' },
  { preset: 'mascot', zh: '洛洛', en: 'Lolo' },
];

const UiButtonSoundRow: React.FC<{
  locale: UiLocale;
  settings: UserSettings;
  onUpdateSettings: (next: UserSettings) => void;
}> = ({ locale, settings, onUpdateSettings }) => {
  const isEn = locale === 'en';
  const volumes = [
    { value: 0.4, label: t(locale, 'rewardVolumeSoft') },
    { value: 0.65, label: t(locale, 'rewardVolumeBalanced') },
    { value: 0.9, label: t(locale, 'rewardVolumeCrisp') },
  ] as const;

  return (
    <div className="space-y-2.5 p-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold">{t(locale, 'uiSfxSectionLabel')}</div>
          <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            {t(locale, 'uiSfxSectionDesc')}
          </div>
        </div>
        <StudioSwitch
          checked={settings.uiSoundEffects}
          onCheckedChange={(uiSoundEffects) => {
            onUpdateSettings({ ...settings, uiSoundEffects });
            if (uiSoundEffects) {
              uiSoundEngine.play('toggle-on', settings.rewardSoundVolume);
            }
          }}
        />
      </div>

      {settings.uiSoundEffects && (
        <div className="space-y-2 pt-0.5">
          {settings.rewardFeedbackMode !== 'full' && (
            <div
              className="inline-flex rounded-full border p-0.5 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
              role="group"
              aria-label={t(locale, 'rewardVolumeLabel')}
            >
              {volumes.map((opt) => {
                const active = Math.abs(settings.rewardSoundVolume - opt.value) < 0.08;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    data-sfx="none"
                    onClick={() => {
                      onUpdateSettings({ ...settings, rewardSoundVolume: opt.value });
                      uiSoundEngine.play('primary', opt.value);
                    }}
                    className="tactile-btn rounded-full px-2.5 py-1"
                    style={{
                      backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      boxShadow: active ? 'var(--shadow-card)' : 'none',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
              {t(locale, 'uiSfxPreviewHint')}
            </span>
            {UI_SFX_PREVIEW_KEYS.map((item) => (
              <button
                key={item.preset}
                type="button"
                data-sfx={item.preset}
                className="q-pill px-2.5 py-1 text-[11px]"
              >
                {isEn ? item.en : item.zh}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

const BrowserAsrRows: React.FC<{
  locale: UiLocale;
  settings: UserSettings;
  asrLocalReady: boolean;
  onUpdateSettings: (next: UserSettings) => void;
}> = ({ locale, settings, asrLocalReady, onUpdateSettings }) => (
  <>
    <div className="flex items-center justify-between gap-3 p-3.5">
      <div>
        <div className="text-[13px] font-semibold">{t(locale, 'preferLocalAsrTitle')}</div>
        <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
          {t(locale, 'preferLocalAsrDesc')}
        </div>
      </div>
      <StudioSwitch
        checked={settings.preferOnDeviceAsr}
        onCheckedChange={(preferOnDeviceAsr) => onUpdateSettings({ ...settings, preferOnDeviceAsr })}
      />
    </div>
    <div className="flex items-center justify-between px-3.5 py-2.5 text-[12px]">
      <div className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
        <CheckCircle
          className="h-4 w-4"
          weight="duotone"
          style={{ color: asrLocalReady ? 'var(--semantic-correct)' : 'var(--text-muted)' }}
        />
        <span>
          {asrLocalReady
            ? `${settings.defaultLang} on-device pack ready`
            : 'Will check Chrome local pack on next session'}
        </span>
      </div>
      <span
        className="font-mono-tabular rounded-full px-2 py-0.5 text-[10.5px] font-bold"
        style={{
          backgroundColor: asrLocalReady ? 'var(--semantic-correct-soft)' : 'var(--bg-subtle)',
          color: asrLocalReady ? 'var(--semantic-correct)' : 'var(--text-muted)',
        }}
      >
        {asrLocalReady ? 'Ready' : 'Auto'}
      </span>
    </div>
  </>
);

const PracticeBehaviorRows: React.FC<{
  locale: UiLocale;
  settings: UserSettings;
  onUpdateSettings: (next: UserSettings) => void;
}> = ({ locale, settings, onUpdateSettings }) => (
  <>
    <div className="space-y-2 p-3.5">
      <div className="min-w-0">
        <div className="text-[13px] font-semibold">{t(locale, 'chunkingPresetLabel')}</div>
        <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
          {t(locale, 'chunkingPresetDesc')}
        </div>
      </div>
      <SegmentedControl<ChunkingPreset>
        gridCols={3}
        ariaLabel="Sentence chunking pace"
        buttonClass="rounded-xl px-2 py-1.5 text-center"
        value={settings.chunkingPreset}
        onChange={(chunkingPreset) => onUpdateSettings({ ...settings, chunkingPreset })}
        options={[
          { id: 'compact', label: t(locale, 'chunkCompact'), sub: '1句' },
          { id: 'balanced', label: t(locale, 'chunkBalanced'), sub: '8-20词' },
          { id: 'flow', label: t(locale, 'chunkFlow'), sub: '16-34词' },
        ]}
      />
    </div>

    <div className="space-y-2 p-3.5">
      <div className="min-w-0">
        <div className="text-[13px] font-semibold">{t(locale, 'mistakeCaptureModeLabel')}</div>
        <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
          {t(locale, 'mistakeCaptureModeDesc')}
        </div>
      </div>
      <SegmentedControl<MistakeCaptureMode>
        gridCols={3}
        ariaLabel="Mistake capture mode"
        buttonClass="rounded-xl px-2 py-1.5 text-center"
        value={settings.mistakeCaptureMode}
        onChange={(mistakeCaptureMode) => onUpdateSettings({ ...settings, mistakeCaptureMode })}
        options={[
          { id: 'auto-1', label: t(locale, 'mistakeModeAuto1') },
          { id: 'auto-2', label: t(locale, 'mistakeModeAuto2') },
          { id: 'manual', label: t(locale, 'mistakeModeManual') },
        ]}
      />
    </div>

    <div className="flex items-center justify-between gap-3 p-3.5">
      <div className="min-w-0">
        <div className="text-[13px] font-semibold">{t(locale, 'tailBufferLabel')}</div>
        <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
          {t(locale, 'tailBufferDesc')}
        </div>
      </div>
      <SegmentedControl<250 | 500 | 800>
        ariaLabel="Video tail buffer"
        textClass="text-[11px]"
        buttonClass="font-mono-tabular rounded-full px-2 py-1"
        value={settings.segmentTailBufferMs as 250 | 500 | 800}
        onChange={(segmentTailBufferMs) => onUpdateSettings({ ...settings, segmentTailBufferMs })}
        options={[
          { id: 250, label: '+250ms' },
          { id: 500, label: '+500ms' },
          { id: 800, label: '+800ms' },
        ]}
      />
    </div>
  </>
);

const DefaultLanguageRow: React.FC<{
  locale: UiLocale;
  defaultLang: string;
  onChange: (lang: string) => void;
}> = ({ locale, defaultLang, onChange }) => (
  <div className="flex items-center justify-between gap-3 p-3.5">
    <span className="text-[13px] font-semibold">{t(locale, 'defaultLangLabel')}</span>
    <Select.Root value={defaultLang} onValueChange={onChange}>
      <Select.Trigger
        aria-label="Default language"
        className="tactile-btn inline-flex h-8 min-w-[168px] items-center justify-between gap-2 rounded-full border px-3 text-[12px] font-medium"
        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
      >
        <Select.Value />
        <CaretDown className="h-3.5 w-3.5 shrink-0" weight="bold" style={{ color: 'var(--text-secondary)' }} />
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={6}
          className="radix-pop-content z-50 max-h-60 overflow-y-auto rounded-2xl border p-1.5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <Select.Viewport>
            {LANGUAGES.map((lang) => (
              <Select.Item
                key={lang.value}
                value={lang.value}
                className="cursor-pointer rounded-xl px-2.5 py-1.5 text-[12px] font-medium outline-none data-[highlighted]:bg-[var(--accent-primary-soft)] data-[highlighted]:text-[var(--accent-primary-ink)]"
              >
                <Select.ItemText>{lang.label}</Select.ItemText>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  </div>
);

export const AsrAndPrefsSection: React.FC<AsrAndPrefsSectionProps> = ({
  locale,
  settings,
  asrLocalReady,
  showKey,
  rewardPreviewEngine,
  onUpdateSettings,
}) => (
  <div className="q-card divide-y divide-[var(--border-subtle)] overflow-hidden">
    <div className="space-y-3 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold">{t(locale, 'asrEngineLabel')}</span>
        <SegmentedControl<AsrProviderId>
          value={settings.asrProvider}
          onChange={(asrProvider) => onUpdateSettings({ ...settings, asrProvider })}
          options={[
            { id: 'shadolo-cloud', label: locale === 'en' ? 'Cloud' : '云端' },
            { id: 'browser', label: t(locale, 'asrEngineBrowser') },
            { id: 'openai-compat', label: t(locale, 'asrEngineApi') },
          ]}
        />
      </div>
      {settings.asrProvider === 'openai-compat' && (
        <OpenAiCompatAsrFields
          locale={locale}
          settings={settings}
          showKey={showKey}
          onUpdateSettings={onUpdateSettings}
        />
      )}
    </div>

    {settings.asrProvider === 'browser' && (
      <BrowserAsrRows
        locale={locale}
        settings={settings}
        asrLocalReady={asrLocalReady}
        onUpdateSettings={onUpdateSettings}
      />
    )}

    <PracticeBehaviorRows locale={locale} settings={settings} onUpdateSettings={onUpdateSettings} />

    <DefaultLanguageRow
      locale={locale}
      defaultLang={settings.defaultLang}
      onChange={(defaultLang) => onUpdateSettings({ ...settings, defaultLang })}
    />

    <RewardSoundRow
      locale={locale}
      settings={settings}
      rewardPreviewEngine={rewardPreviewEngine}
      onUpdateSettings={onUpdateSettings}
    />

    <UiButtonSoundRow
      locale={locale}
      settings={settings}
      onUpdateSettings={onUpdateSettings}
    />
  </div>
);
