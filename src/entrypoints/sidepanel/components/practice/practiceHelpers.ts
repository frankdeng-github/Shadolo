import {
  getAudioVideoPlatform,
  getVideoPlatformLabel,
  isVideoSegmentAudio,
  type AsrPrivacyMode,
  type ShadowUnit,
  type UiLocale,
  type UserSettings,
} from '../../../../core/types';
import { t } from '../../../../core/i18n';
import type { RewardTier } from '../../../../core/rewards';
import {
  formatShortVoiceLabel,
  getGeminiQuickVoiceOptions,
  getGoogleCloudQuickVoiceOptions,
  getQuickVoiceOptions,
  type VoicePresetItem,
} from '../../../../tts/voice-presets';

export function formatMs(ms: number): string {
  const sec = Math.max(0, ms / 1000);
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatDurationSec(ms: number): string {
  return `${(Math.max(100, ms) / 1000).toFixed(1)}s`;
}

function getActiveTtsModelAndVoice(settings: UserSettings): { model: string; voice: string } {
  if (settings.ttsProvider === 'google-cloud') {
    return { model: 'google-cloud', voice: settings.googleCloud.voice };
  }
  if (settings.ttsProvider === 'gemini') {
    return { model: settings.gemini.model, voice: settings.gemini.voice };
  }
  return { model: settings.openaiCompat.model, voice: settings.openaiCompat.voice };
}

export function getQuickVoiceSelectConfig(settings: UserSettings): {
  value: string;
  shortLabel: string;
  options: VoicePresetItem[];
} | null {
  const { ttsProvider } = settings;
  if (ttsProvider !== 'google-cloud' && ttsProvider !== 'gemini' && ttsProvider !== 'openai-compat') {
    return null;
  }
  const { model, voice } = getActiveTtsModelAndVoice(settings);
  const options =
    ttsProvider === 'google-cloud'
      ? getGoogleCloudQuickVoiceOptions()
      : ttsProvider === 'gemini'
        ? getGeminiQuickVoiceOptions(settings.gemini.model)
        : getQuickVoiceOptions(settings.openaiCompat.baseUrl, settings.openaiCompat.model);
  return {
    value: `${model}::${voice}`,
    shortLabel: formatShortVoiceLabel(model, voice),
    options,
  };
}

export function formatSourceBadgeLabel(unit: ShadowUnit, settings: UserSettings): string {
  if (isVideoSegmentAudio(unit.audio)) {
    const platform = getVideoPlatformLabel(getAudioVideoPlatform(unit.audio)!);
    return `${platform} · ${unit.lang} · ${formatMs(unit.audio.startMs)}`;
  }
  if (unit.audio.kind === 'tts-blob') {
    const { model, voice } = getActiveTtsModelAndVoice(settings);
    return `TTS · ${formatShortVoiceLabel(model, voice)}`;
  }
  return `Quick Voice · ${unit.lang}`;
}

const TIER_PILL_STYLE: Record<RewardTier, { color: string; backgroundColor: string }> = {
  perfect: { color: 'var(--reward-gold)', backgroundColor: 'var(--reward-gold-soft)' },
  awesome: { color: 'var(--semantic-correct)', backgroundColor: 'var(--semantic-correct-soft)' },
  great: { color: 'var(--accent-source)', backgroundColor: 'var(--accent-source-soft)' },
  good: { color: 'var(--semantic-close)', backgroundColor: 'var(--semantic-close-soft)' },
  retry: { color: 'var(--semantic-missed)', backgroundColor: 'var(--semantic-missed-soft)' },
};

export function getTierPillStyle(tier: RewardTier): { color: string; backgroundColor: string } {
  return TIER_PILL_STYLE[tier];
}

export function getAvgScorePillStyle(avg: number): { color: string; backgroundColor: string } {
  if (avg >= 80) return { color: 'var(--semantic-correct)', backgroundColor: 'var(--semantic-correct-soft)' };
  if (avg >= 60) return { color: 'var(--semantic-close)', backgroundColor: 'var(--semantic-close-soft)' };
  return { color: 'var(--semantic-missed)', backgroundColor: 'var(--semantic-missed-soft)' };
}

export function getAsrBadgeLabel(locale: UiLocale, asrMode: AsrPrivacyMode): string {
  switch (asrMode) {
    case 'local':
      return t(locale, 'asrLocal');
    case 'api':
      return t(locale, 'asrApi');
    case 'cloud':
      return t(locale, 'asrCloud');
    default:
      return t(locale, 'asrOff');
  }
}

export function getAsrCardTag(asrMode: AsrPrivacyMode): string {
  switch (asrMode) {
    case 'local':
      return 'ASR · Local';
    case 'api':
      return 'ASR · SenseVoice';
    case 'cloud':
      return 'ASR · Cloud';
    default:
      return 'Audio';
  }
}
