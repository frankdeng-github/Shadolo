import React, { useState } from 'react';
import * as RadioGroup from '@radix-ui/react-radio-group';
import { CaretDown, CircleNotch, SpeakerHigh } from '@phosphor-icons/react';
import type {
  CloudVoiceAccent,
  CloudVoiceTier,
  TtsProviderId,
  UiLocale,
  UserSettings,
} from '../../../../core/types';
import { t } from '../../../../core/i18n';
import { RadioOptionRow, SectionHeading, SegmentedControl } from './SettingsPrimitives';
import { ActiveByokTtsForm } from './ByokTtsForms';

interface TtsProviderSectionProps {
  locale: UiLocale;
  settings: UserSettings;
  showKey: boolean;
  testing: boolean;
  testLatencyMs: number | null;
  onToggleShowKey: () => void;
  onUpdateSettings: (next: UserSettings) => void;
  onTestVoice: () => void;
}

interface ProviderOptionItem {
  id: TtsProviderId;
  title: string;
  sub: string;
}

const BYOK_TTS_OPTIONS: readonly ProviderOptionItem[] = [
  { id: 'google-cloud', title: 'Google Cloud TTS', sub: 'Chirp 3 HD · BYOK' },
  { id: 'gemini', title: 'Google Gemini TTS', sub: 'Native 24kHz · BYOK' },
  { id: 'openai-compat', title: 'OpenAI / Compatible', sub: 'SiliconFlow · Local Proxy' },
  { id: 'azure', title: 'Azure Speech', sub: 'Neural SSML · BYOK' },
  { id: 'elevenlabs', title: 'ElevenLabs', sub: 'Multilingual v2 · BYOK' },
];

const ProviderOptionList: React.FC<{
  options: readonly ProviderOptionItem[];
  activeProvider: TtsProviderId;
}> = ({ options, activeProvider }) => (
  <>
    {options.map((item) => (
      <RadioOptionRow
        key={item.id}
        value={item.id}
        selected={activeProvider === item.id}
        title={item.title}
        sub={item.sub}
      />
    ))}
  </>
);

const CloudVoiceControls: React.FC<{
  locale: UiLocale;
  settings: UserSettings;
  onUpdateSettings: (next: UserSettings) => void;
}> = ({ locale, settings, onUpdateSettings }) => (
  <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
    <div className="flex items-center justify-between gap-2">
      <span className="text-[12px] font-semibold">{locale === 'en' ? 'Voice Accent' : '云端示范口音'}</span>
      <SegmentedControl<CloudVoiceAccent>
        value={settings.cloudVoiceAccent}
        onChange={(cloudVoiceAccent) => onUpdateSettings({ ...settings, cloudVoiceAccent })}
        options={[
          { id: 'us', label: locale === 'en' ? 'US' : '美音' },
          { id: 'uk', label: locale === 'en' ? 'UK' : '英音' },
          { id: 'zh', label: locale === 'en' ? 'ZH' : '中文' },
        ]}
      />
    </div>
    <div className="flex items-center justify-between gap-2">
      <span className="text-[12px] font-semibold">{locale === 'en' ? 'Voice Quality Tier' : '音色档位'}</span>
      <SegmentedControl<CloudVoiceTier>
        value={settings.cloudVoiceTier}
        onChange={(cloudVoiceTier) => onUpdateSettings({ ...settings, cloudVoiceTier })}
        options={[
          { id: 'standard', label: 'Azure Neural' },
          { id: 'hd', label: 'Chirp 3 HD' },
        ]}
      />
    </div>
  </div>
);

const VoiceTestRow: React.FC<{
  locale: UiLocale;
  testing: boolean;
  testLatencyMs: number | null;
  onTestVoice: () => void;
}> = ({ locale, testing, testLatencyMs, onTestVoice }) => (
  <div className="flex items-center justify-between gap-2 pt-1">
    <button
      type="button"
      disabled={testing}
      onClick={onTestVoice}
      className="q-button-soft inline-flex h-9 items-center gap-1.5 px-3 text-[12px]"
    >
      {testing ? (
        <CircleNotch className="h-3.5 w-3.5 animate-spin" weight="bold" />
      ) : (
        <SpeakerHigh className="h-4 w-4" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />
      )}
      {t(locale, 'testVoiceBtn')}
    </button>
    {testLatencyMs !== null && (
      <span
        className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold"
        style={{ backgroundColor: 'var(--semantic-correct-soft)', color: 'var(--semantic-correct)' }}
      >
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--semantic-correct)' }} />
        {t(locale, 'connectedLabel')} · {testLatencyMs}ms
      </span>
    )}
  </div>
);

export const TtsProviderSection: React.FC<TtsProviderSectionProps> = ({
  locale,
  settings,
  showKey,
  testing,
  testLatencyMs,
  onToggleShowKey,
  onUpdateSettings,
  onTestVoice,
}) => {
  const isByokActive =
    settings.ttsProvider !== 'shadolo-cloud' && settings.ttsProvider !== 'web-speech';
  const [showByokTts, setShowByokTts] = useState(isByokActive);

  const primaryOptions: readonly ProviderOptionItem[] = [
    {
      id: 'shadolo-cloud',
      title: 'Shadolo Cloud TTS',
      sub: locale === 'en' ? 'Zero-config · Azure / Chirp 3' : '免配 Key · 高清云端发音',
    },
    { id: 'web-speech', title: 'Browser Built-in', sub: 'Free · No Waveform' },
  ];

  return (
    <section className="space-y-2">
      <SectionHeading icon={<SpeakerHigh className="h-4 w-4" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />}>
        {t(locale, 'secTts')}
      </SectionHeading>
      <div className="q-card space-y-3.5 p-3.5">
        <RadioGroup.Root
          value={settings.ttsProvider}
          onValueChange={(val) => onUpdateSettings({ ...settings, ttsProvider: val as TtsProviderId })}
          className="space-y-2"
        >
          <ProviderOptionList options={primaryOptions} activeProvider={settings.ttsProvider} />

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowByokTts((prev) => !prev)}
              className="tactile-btn flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-[11.5px] font-semibold"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span>
                {locale === 'en'
                  ? 'Advanced · Bring Your Own API Key (BYOK)'
                  : '高级 · 自带 API Key（BYOK 模式）'}
              </span>
              <CaretDown
                className="h-3.5 w-3.5"
                weight="bold"
                style={{
                  transform: showByokTts ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 160ms var(--ease-out)',
                }}
              />
            </button>
          </div>

          {showByokTts && (
            <ProviderOptionList options={BYOK_TTS_OPTIONS} activeProvider={settings.ttsProvider} />
          )}
        </RadioGroup.Root>

        {settings.ttsProvider === 'shadolo-cloud' && (
          <CloudVoiceControls locale={locale} settings={settings} onUpdateSettings={onUpdateSettings} />
        )}

        <ActiveByokTtsForm
          locale={locale}
          settings={settings}
          showKey={showKey}
          onToggleShowKey={onToggleShowKey}
          onUpdateSettings={onUpdateSettings}
        />

        {settings.ttsProvider !== 'web-speech' && (
          <VoiceTestRow
            locale={locale}
            testing={testing}
            testLatencyMs={testLatencyMs}
            onTestVoice={onTestVoice}
          />
        )}
      </div>
    </section>
  );
};
