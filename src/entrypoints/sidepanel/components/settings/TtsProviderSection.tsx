import React, { useState } from 'react';
import * as RadioGroup from '@radix-ui/react-radio-group';
import { ChevronDown, Loader2, Volume2 } from 'lucide-react';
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

const BYOK_TTS_OPTIONS = [
  { id: 'google-cloud', title: 'Google Cloud TTS', sub: 'Chirp 3 HD · BYOK' },
  { id: 'gemini', title: 'Google Gemini TTS', sub: 'Native 24kHz · BYOK' },
  { id: 'openai-compat', title: 'OpenAI / Compatible', sub: 'SiliconFlow · Local Proxy' },
  { id: 'azure', title: 'Azure Speech', sub: 'Neural SSML · BYOK' },
  { id: 'elevenlabs', title: 'ElevenLabs', sub: 'Multilingual v2 · BYOK' },
] as const;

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

  const primaryOptions = [
    {
      id: 'shadolo-cloud',
      title: 'Shadolo Cloud TTS',
      sub: locale === 'en' ? 'Zero-config · Azure / Chirp 3' : '免配 Key · 高清云端发音',
    },
    { id: 'web-speech', title: 'Browser Built-in', sub: 'Free · No Waveform' },
  ] as const;

  return (
    <section className="space-y-2">
      <SectionHeading>{t(locale, 'secTts')}</SectionHeading>

      <div
        className="space-y-3.5 rounded-xl border p-3.5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <RadioGroup.Root
          value={settings.ttsProvider}
          onValueChange={(val) => onUpdateSettings({ ...settings, ttsProvider: val as TtsProviderId })}
          className="space-y-2"
        >
          {primaryOptions.map((item) => (
            <RadioOptionRow
              key={item.id}
              value={item.id}
              selected={settings.ttsProvider === item.id}
              title={item.title}
              sub={item.sub}
            />
          ))}

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowByokTts((prev) => !prev)}
              className="tactile-btn flex w-full items-center justify-between rounded-lg px-1.5 py-1 text-[11.5px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span>
                {locale === 'en'
                  ? 'Advanced · Bring Your Own API Key (BYOK)'
                  : '高级 · 自带 API Key（BYOK 极客模式）'}
              </span>
              <ChevronDown
                className="h-3.5 w-3.5"
                style={{
                  transform: showByokTts ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 160ms var(--ease-out)',
                }}
              />
            </button>
          </div>

          {showByokTts &&
            BYOK_TTS_OPTIONS.map((item) => (
              <RadioOptionRow
                key={item.id}
                value={item.id}
                selected={settings.ttsProvider === item.id}
                title={item.title}
                sub={item.sub}
              />
            ))}
        </RadioGroup.Root>

        {settings.ttsProvider === 'shadolo-cloud' && (
          <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium">
                {locale === 'en' ? 'Voice Accent' : '云端示范口音'}
              </span>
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
              <span className="text-[12px] font-medium">
                {locale === 'en' ? 'Voice Quality Tier' : '音色档位'}
              </span>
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
        )}

        <ActiveByokTtsForm
          locale={locale}
          settings={settings}
          showKey={showKey}
          onToggleShowKey={onToggleShowKey}
          onUpdateSettings={onUpdateSettings}
        />

        {settings.ttsProvider !== 'web-speech' && (
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={testing}
              onClick={onTestVoice}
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
  );
};
