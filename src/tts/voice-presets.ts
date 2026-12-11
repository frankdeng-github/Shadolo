export interface VoicePresetItem {
  id: string;
  label: string;
  labelZh: string;
  model: string;
  voice: string;
  accentNote: string;
}

const CHIRP3_HD_SERIES = 'Chirp3-HD';

function createChirp3Voice(
  locale: 'en-US' | 'en-GB',
  speaker: string,
  regionTag: 'US' | 'UK',
  roleZh: string,
  roleEn: string,
) {
  return {
    voiceId: `${locale}-${CHIRP3_HD_SERIES}-${speaker}`,
    name: `${speaker} (${regionTag})`,
    roleZh,
    roleEn,
  };
}

export const GOOGLE_CLOUD_VOICES = [
  createChirp3Voice('en-US', 'Aoede', 'US', '美音女声 · 自然口语', 'US Female · Natural'),
  createChirp3Voice('en-US', 'Puck', 'US', '美音男声 · 活力清晰', 'US Male · Upbeat'),
  createChirp3Voice('en-US', 'Charon', 'US', '美音男声 · 播客沉稳', 'US Male · Broadcast'),
  createChirp3Voice('en-US', 'Kore', 'US', '美音女声 · 干练标准', 'US Female · Crisp'),
  createChirp3Voice('en-US', 'Zephyr', 'US', '美音女声 · 明亮轻快', 'US Female · Bright'),
  createChirp3Voice('en-US', 'Fenrir', 'US', '美音男声 · 表现力强', 'US Male · Expressive'),
  createChirp3Voice('en-GB', 'Aoede', 'UK', '英音女声 · 纯正伦敦', 'UK Female · British'),
  { voiceId: 'en-US-Neural2-F', name: 'Neural2-F (US)', roleZh: '美音女声 · 经典新闻', roleEn: 'US Female · Neural2' },
] as const;

export const GEMINI_TTS_MODELS = [
  {
    id: 'gemini-2.5-flash-tts',
    shortName: 'Gemini 2.5 Flash',
    descZh: '推荐 · 极速纯正母语美音',
    descEn: 'Recommended · Fast native 24kHz TTS',
  },
  {
    id: 'gemini-2.5-pro-preview-tts',
    shortName: 'Gemini 2.5 Pro',
    descZh: '高表现力 · 播客级韵律',
    descEn: 'Expressive studio prosody',
  },
] as const;

export const GEMINI_VOICES = [
  { voiceId: 'Kore', name: 'Kore', roleZh: '清晰美音女声', roleEn: 'Firm US Female (F)' },
  { voiceId: 'Puck', name: 'Puck', roleZh: '活力美音男声', roleEn: 'Upbeat US Male (M)' },
  { voiceId: 'Aoede', name: 'Aoede', roleZh: '自然口语女声', roleEn: 'Breezy US Female (F)' },
  { voiceId: 'Charon', name: 'Charon', roleZh: '沉稳播音男声', roleEn: 'Informative Male (M)' },
  { voiceId: 'Zephyr', name: 'Zephyr', roleZh: '清亮美音女声', roleEn: 'Bright US Female (F)' },
  { voiceId: 'Fenrir', name: 'Fenrir', roleZh: '表现力男声', roleEn: 'Expressive Male (M)' },
  { voiceId: 'Leda', name: 'Leda', roleZh: '温暖青年女声', roleEn: 'Warm Youthful (F)' },
  { voiceId: 'Orus', name: 'Orus', roleZh: '干练低沉男声', roleEn: 'Steady Baritone (M)' },
] as const;

export const SILICONFLOW_TTS_MODELS = [
  {
    id: 'FunAudioLLM/CosyVoice2-0.5B',
    shortName: 'CosyVoice2',
    descZh: '推荐 · 逐句精准零幻觉',
    descEn: 'Recommended · faithful sentence TTS',
  },
  {
    id: 'fnlp/MOSS-TTSD-v0.5',
    shortName: 'MOSS-TTSD',
    descZh: '仅长对话 · 短句易幻觉',
    descEn: 'Long dialogue only (short lines hallucinate)',
  },
] as const;

export const SILICONFLOW_VOICES = [
  { voiceId: 'alex', name: 'Alex', roleZh: '沉稳男声', roleEn: 'Calm Male (M)' },
  { voiceId: 'claire', name: 'Claire', roleZh: '温柔女声', roleEn: 'Gentle Female (F)' },
  { voiceId: 'diana', name: 'Diana', roleZh: '轻快女声', roleEn: 'Lively Female (F)' },
  { voiceId: 'david', name: 'David', roleZh: '明快男声', roleEn: 'Bright Male (M)' },
  { voiceId: 'anna', name: 'Anna', roleZh: '沉稳女声', roleEn: 'Calm Female (F)' },
  { voiceId: 'bella', name: 'Bella', roleZh: '活力女声', roleEn: 'Expressive Female (F)' },
  { voiceId: 'benjamin', name: 'Benjamin', roleZh: '低沉男声', roleEn: 'Deep Male (M)' },
  { voiceId: 'charles', name: 'Charles', roleZh: '磁性男声', roleEn: 'Warm Baritone (M)' },
] as const;

const OPENAI_VOICES = [
  { voiceId: 'alloy', name: 'Alloy', roleZh: '中性平衡', roleEn: 'Neutral' },
  { voiceId: 'ash', name: 'Ash', roleZh: '沉稳男声', roleEn: 'Warm Male' },
  { voiceId: 'coral', name: 'Coral', roleZh: '清晰女声', roleEn: 'Clear Female' },
  { voiceId: 'echo', name: 'Echo', roleZh: '清朗男声', roleEn: 'Crisp Male' },
  { voiceId: 'nova', name: 'Nova', roleZh: '自然女声', roleEn: 'Natural Female' },
  { voiceId: 'onyx', name: 'Onyx', roleZh: '低沉男声', roleEn: 'Deep Male' },
  { voiceId: 'sage', name: 'Sage', roleZh: '知性沉静', roleEn: 'Calm' },
  { voiceId: 'shimmer', name: 'Shimmer', roleZh: '明亮女声', roleEn: 'Bright Female' },
] as const;

export function isSiliconFlowEndpoint(baseUrl: string): boolean {
  return /siliconflow\.(cn|com)/i.test(baseUrl);
}

/**
 * Build quick-switch voice presets for the active OpenAI-compatible provider.
 */
export function getQuickVoiceOptions(baseUrl: string, currentModel: string): VoicePresetItem[] {
  if (isSiliconFlowEndpoint(baseUrl) || currentModel.includes('CosyVoice2') || currentModel.includes('MOSS-TTSD')) {
    const options: VoicePresetItem[] = [];
    for (const model of SILICONFLOW_TTS_MODELS) {
      for (const v of SILICONFLOW_VOICES) {
        options.push({
          id: `${model.id}::${model.id}:${v.voiceId}`,
          label: `${model.shortName} · ${v.name}`,
          labelZh: `${model.shortName} · ${v.name} (${v.roleZh})`,
          model: model.id,
          voice: `${model.id}:${v.voiceId}`,
          accentNote: model.descEn,
        });
      }
    }
    return options;
  }

  return OPENAI_VOICES.map((v) => ({
    id: `${currentModel}::${v.voiceId}`,
    label: `${v.name} (${v.roleEn})`,
    labelZh: `${v.name} (${v.roleZh})`,
    model: currentModel || 'gpt-4o-mini-tts',
    voice: v.voiceId,
    accentNote: v.roleEn,
  }));
}

export function getGoogleCloudQuickVoiceOptions(): VoicePresetItem[] {
  return GOOGLE_CLOUD_VOICES.map((v) => ({
    id: `google-cloud::${v.voiceId}`,
    label: `Chirp3 · ${v.name} (${v.roleEn})`,
    labelZh: `${v.name} · ${v.roleZh}`,
    model: 'google-cloud',
    voice: v.voiceId,
    accentNote: v.roleEn,
  }));
}

export function getGeminiQuickVoiceOptions(currentModel: string): VoicePresetItem[] {
  const model = currentModel || 'gemini-2.5-flash-tts';
  const shortModel = model.includes('pro') ? 'Gemini Pro' : 'Gemini';
  return GEMINI_VOICES.map((v) => ({
    id: `${model}::${v.voiceId}`,
    label: `${shortModel} · ${v.name} (${v.roleEn})`,
    labelZh: `${shortModel} · ${v.name} (${v.roleZh})`,
    model,
    voice: v.voiceId,
    accentNote: v.roleEn,
  }));
}

export function formatShortVoiceLabel(model: string, voice: string): string {
  if (model === 'google-cloud' || /Chirp3-HD|Neural2/i.test(voice)) {
    const isUk = voice.startsWith('en-GB');
    const parts = voice.split('-');
    const tail = parts[parts.length - 1] || 'Voice';
    if (voice.includes('Chirp3-HD')) {
      return `Chirp3${isUk ? ' UK' : ''} · ${tail}`;
    }
    return `Google · ${tail}`;
  }
  const shortVoice = voice.includes(':') ? voice.split(':').pop() ?? voice : voice;
  const titled = shortVoice ? shortVoice.charAt(0).toUpperCase() + shortVoice.slice(1) : 'Voice';
  if (model.includes('gemini')) return `Gemini · ${titled}`;
  if (model.includes('MOSS')) return `MOSS · ${titled}`;
  if (model.includes('CosyVoice')) return `Cosy · ${titled}`;
  return titled;
}
