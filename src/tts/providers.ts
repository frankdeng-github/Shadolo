import {
  computeTtsCacheKey,
  db,
  getCachedTts,
  putCachedTts,
  type ShadoloDatabase,
} from '../storage/db';
import { decodeBlobToWaveform } from '../audio/waveform';
import { CloudApiError, defaultCloudClient, type ShadoloCloudClient } from '../cloud/client';
import type { AudioSource, TtsProviderId, UserSettings } from '../core/types';

export interface SynthesizeResult {
  audio: AudioSource;
  blob?: Blob;
  fromCache: boolean;
  fallbackReason?: string;
  fallbackCode?: string;
}

export interface SynthesizeDeps {
  fetchImpl?: typeof fetch;
  database?: ShadoloDatabase;
  decodeWaveform?: typeof decodeBlobToWaveform;
  cloudClient?: ShadoloCloudClient;
}

function isByokTtsConfigured(settings: UserSettings): boolean {
  switch (settings.ttsProvider) {
    case 'shadolo-cloud':
      return true;
    case 'google-cloud':
      return Boolean(settings.googleCloud.apiKey.trim());
    case 'gemini':
      return Boolean(settings.gemini.apiKey.trim());
    case 'openai-compat':
      return Boolean(settings.openaiCompat.baseUrl.trim() && settings.openaiCompat.apiKey.trim());
    case 'azure':
      return Boolean(settings.azure.region.trim() && settings.azure.apiKey.trim());
    case 'elevenlabs':
      return Boolean(settings.elevenlabs.apiKey.trim() && settings.elevenlabs.voiceId.trim());
    case 'web-speech':
    default:
      return false;
  }
}

function getProviderMeta(settings: UserSettings): {
  provider: TtsProviderId;
  voice: string;
  model: string;
} {
  switch (settings.ttsProvider) {
    case 'shadolo-cloud':
      return {
        provider: 'shadolo-cloud',
        voice: `${settings.cloudVoiceAccent || 'us'}-${settings.cloudVoiceTier || 'standard'}`,
        model: 'shadolo-cloud-v1',
      };
    case 'google-cloud':
      return {
        provider: 'google-cloud',
        voice: settings.googleCloud.voice || 'en-US-Chirp3-HD-Aoede',
        model: 'google-cloud-tts',
      };
    case 'gemini':
      return {
        provider: 'gemini',
        voice: settings.gemini.voice || 'Kore',
        model: settings.gemini.model || 'gemini-2.5-flash-tts',
      };
    case 'openai-compat':
      return {
        provider: 'openai-compat',
        voice: settings.openaiCompat.voice || 'alloy',
        model: settings.openaiCompat.model || 'gpt-4o-mini-tts',
      };
    case 'azure':
      return {
        provider: 'azure',
        voice: settings.azure.voice || 'en-US-JennyNeural',
        model: settings.azure.region || 'eastus',
      };
    case 'elevenlabs':
      return {
        provider: 'elevenlabs',
        voice: settings.elevenlabs.voiceId,
        model: settings.elevenlabs.modelId || 'eleven_multilingual_v2',
      };
    case 'web-speech':
    default:
      return { provider: 'web-speech', voice: 'browser', model: 'native' };
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function ensureTerminalPunctuation(text: string, lang: string): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  if (/[.!?。！？…]["'”’」』)\]]*$/.test(trimmed)) return trimmed;
  const isCjk = /^(zh|ja)/i.test(lang) || /[\u4E00-\u9FFF\u3040-\u30FF]/.test(trimmed);
  return `${trimmed}${isCjk ? '。' : '.'}`;
}

export function resolveGoogleCloudVoiceForLang(
  selectedVoice: string,
  lang: string,
): { languageCode: string; name: string } {
  const voice = selectedVoice.trim() || 'en-US-Chirp3-HD-Aoede';
  const match = voice.match(/^([a-z]{2,3}-[A-Z]{2})-(.+)$/);
  const voiceLocale = match?.[1] || 'en-US';
  const voiceSuffix = match?.[2] || 'Chirp3-HD-Aoede';
  const persona = voiceSuffix.includes('Chirp3-HD-')
    ? voiceSuffix.split('Chirp3-HD-').pop() || 'Aoede'
    : 'Aoede';

  const normalizedLang = (lang || 'en-US').toLowerCase();
  if (normalizedLang.startsWith('en')) {
    if (voiceLocale.toLowerCase().startsWith('en')) {
      return { languageCode: voiceLocale, name: voice };
    }
    return { languageCode: 'en-US', name: `en-US-Chirp3-HD-${persona}` };
  }
  if (normalizedLang.startsWith('zh')) {
    const targetLoc = normalizedLang.includes('tw') || normalizedLang.includes('hk') ? 'cmn-TW' : 'cmn-CN';
    return { languageCode: targetLoc, name: `${targetLoc}-Chirp3-HD-${persona}` };
  }
  if (normalizedLang.startsWith('ja')) return { languageCode: 'ja-JP', name: `ja-JP-Chirp3-HD-${persona}` };
  if (normalizedLang.startsWith('ko')) return { languageCode: 'ko-KR', name: `ko-KR-Chirp3-HD-${persona}` };
  return { languageCode: voiceLocale, name: voice };
}

export function resolveGeminiTtsEndpoint(apiKey: string, model: string): string {
  const cleanKey = apiKey.trim();
  const cleanModel = encodeURIComponent(model.trim() || 'gemini-2.5-flash-tts');
  if (cleanKey.startsWith('AQ.')) {
    return `https://aiplatform.googleapis.com/v1beta1/publishers/google/models/${cleanModel}:generateContent?key=${encodeURIComponent(cleanKey)}`;
  }
  return `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent?key=${encodeURIComponent(cleanKey)}`;
}

export function wrapPcm16ToWavBlob(
  pcmBytes: Uint8Array,
  sampleRate = 24000,
  channels = 1,
): Blob {
  const buffer = new ArrayBuffer(44 + pcmBytes.byteLength);
  const view = new DataView(buffer);
  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + pcmBytes.byteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, pcmBytes.byteLength, true);
  new Uint8Array(buffer, 44).set(pcmBytes);
  return new Blob([buffer], { type: 'audio/wav' });
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function assertOkResponse(resp: Response, label: string, maxLen = 140): Promise<void> {
  if (resp.ok) return;
  const detail = await resp.text().catch(() => resp.statusText);
  throw new Error(`${label} failed (${resp.status}): ${detail.slice(0, maxLen)}`);
}

async function fetchGoogleCloudBlob(
  speakableText: string,
  lang: string,
  settings: UserSettings,
  fetchImpl: typeof fetch,
): Promise<Blob> {
  const resolvedVoice = resolveGoogleCloudVoiceForLang(settings.googleCloud.voice, lang);
  const resp = await fetchImpl('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Goog-Api-Key': settings.googleCloud.apiKey.trim(),
    },
    body: JSON.stringify({
      input: { text: speakableText },
      voice: resolvedVoice,
      audioConfig: { audioEncoding: 'MP3' },
    }),
  });
  await assertOkResponse(resp, 'Google Cloud TTS', 160);
  const payload = (await resp.json()) as { audioContent?: string };
  if (!payload.audioContent) throw new Error('Google Cloud TTS returned empty audioContent.');
  return new Blob([base64ToUint8Array(payload.audioContent) as BlobPart], { type: 'audio/mpeg' });
}

async function fetchGeminiBlob(
  speakableText: string,
  settings: UserSettings,
  fetchImpl: typeof fetch,
): Promise<Blob> {
  const model = settings.gemini.model.trim() || 'gemini-2.5-flash-tts';
  const voiceName = settings.gemini.voice.trim() || 'Kore';
  const endpoint = resolveGeminiTtsEndpoint(settings.gemini.apiKey, model);
  const resp = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: speakableText }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
      },
    }),
  });
  await assertOkResponse(resp, 'Gemini TTS', 160);
  const payload = (await resp.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> };
    }>;
  };
  const inline = payload.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
  if (!inline?.data) throw new Error('Gemini TTS returned no audio payload.');

  const rawBytes = base64ToUint8Array(inline.data);
  const mime = (inline.mimeType || 'audio/L16;codec=pcm;rate=24000').toLowerCase();
  if (mime.includes('wav') || mime.includes('mpeg') || mime.includes('mp3') || mime.includes('ogg')) {
    return new Blob([rawBytes as BlobPart], { type: mime.split(';')[0] || 'audio/wav' });
  }
  const rateMatch = mime.match(/rate=(\d+)/i);
  return wrapPcm16ToWavBlob(rawBytes, rateMatch?.[1] ? Number(rateMatch[1]) : 24000, 1);
}

async function fetchOpenAiCompatBlob(
  speakableText: string,
  settings: UserSettings,
  fetchImpl: typeof fetch,
): Promise<Blob> {
  const base = settings.openaiCompat.baseUrl.replace(/\/+$/, '');
  const endpoint = base.endsWith('/audio/speech') ? base : `${base}/audio/speech`;
  const resp = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.openaiCompat.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: settings.openaiCompat.model || 'gpt-4o-mini-tts',
      input: speakableText,
      voice: settings.openaiCompat.voice || 'alloy',
      response_format: 'mp3',
    }),
  });
  await assertOkResponse(resp, 'OpenAI-compatible TTS');
  return resp.blob();
}

async function fetchAzureBlob(
  text: string,
  lang: string,
  settings: UserSettings,
  fetchImpl: typeof fetch,
): Promise<Blob> {
  const region = settings.azure.region.trim();
  const voice = settings.azure.voice.trim() || 'en-US-JennyNeural';
  const ssml = `<speak version='1.0' xml:lang='${escapeXml(lang)}'><voice name='${escapeXml(voice)}'>${escapeXml(text)}</voice></speak>`;
  const resp = await fetchImpl(
    `https://${encodeURIComponent(region)}.tts.speech.microsoft.com/cognitiveservices/v1`,
    {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': settings.azure.apiKey.trim(),
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        'User-Agent': 'ShadoloExtension',
      },
      body: ssml,
    },
  );
  await assertOkResponse(resp, 'Azure Speech TTS');
  return resp.blob();
}

async function fetchElevenLabsBlob(
  text: string,
  settings: UserSettings,
  fetchImpl: typeof fetch,
): Promise<Blob> {
  const voiceId = settings.elevenlabs.voiceId.trim();
  const resp = await fetchImpl(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': settings.elevenlabs.apiKey.trim(),
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text,
        model_id: settings.elevenlabs.modelId || 'eleven_multilingual_v2',
      }),
    },
  );
  await assertOkResponse(resp, 'ElevenLabs TTS');
  return resp.blob();
}

async function fetchProviderBlob(
  text: string,
  lang: string,
  settings: UserSettings,
  fetchImpl: typeof fetch,
  cloudClient: ShadoloCloudClient = defaultCloudClient,
): Promise<Blob> {
  const speakableText = ensureTerminalPunctuation(text, lang);
  switch (settings.ttsProvider) {
    case 'shadolo-cloud': {
      const res = await cloudClient.synthesizeTts({
        text: speakableText,
        lang,
        accent: settings.cloudVoiceAccent || 'us',
        tier: settings.cloudVoiceTier || 'standard',
      });
      return res.blob;
    }
    case 'google-cloud':
      return fetchGoogleCloudBlob(speakableText, lang, settings, fetchImpl);
    case 'gemini':
      return fetchGeminiBlob(speakableText, settings, fetchImpl);
    case 'openai-compat':
      return fetchOpenAiCompatBlob(speakableText, settings, fetchImpl);
    case 'azure':
      return fetchAzureBlob(text, lang, settings, fetchImpl);
    case 'elevenlabs':
      return fetchElevenLabsBlob(text, settings, fetchImpl);
    default:
      throw new Error('Unsupported BYOK TTS provider.');
  }
}

export async function synthesizeSentenceAudio(
  text: string,
  lang: string,
  settings: UserSettings,
  options: { allowFallback?: boolean } = {},
  deps: SynthesizeDeps = {},
): Promise<SynthesizeResult> {
  const allowFallback = options.allowFallback ?? true;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const database = deps.database ?? db;
  const decodeFn = deps.decodeWaveform ?? decodeBlobToWaveform;

  if (!isByokTtsConfigured(settings)) {
    return { audio: { kind: 'speech-synthesis', lang }, fromCache: false };
  }

  const meta = getProviderMeta(settings);
  const cacheKey = await computeTtsCacheKey({
    provider: meta.provider,
    voice: meta.voice,
    model: meta.model,
    text,
  });

  const cached = await getCachedTts(cacheKey, database);
  if (cached) {
    return {
      audio: {
        kind: 'tts-blob',
        cacheKey: cached.cacheKey,
        provider: cached.provider,
        voice: cached.voice,
        durationMs: cached.durationMs,
        peaks: cached.peaks,
      },
      blob: cached.blob,
      fromCache: true,
    };
  }

  try {
    const blob = await fetchProviderBlob(
      text,
      lang,
      settings,
      fetchImpl,
      deps.cloudClient ?? defaultCloudClient,
    );
    const { durationMs, peaks } = await decodeFn(blob);
    const maxBytes = Math.max(10, settings.ttsCacheMaxMb) * 1024 * 1024;

    await putCachedTts(
      {
        cacheKey,
        provider: meta.provider,
        voice: meta.voice,
        textHash: cacheKey.slice(0, 16),
        blob,
        durationMs,
        peaks,
      },
      maxBytes,
      database,
    );

    return {
      audio: {
        kind: 'tts-blob',
        cacheKey,
        provider: meta.provider,
        voice: meta.voice,
        durationMs,
        peaks,
      },
      blob,
      fromCache: false,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const code = err instanceof CloudApiError ? err.code : undefined;
    if (!allowFallback) throw err instanceof Error ? err : new Error(reason);
    return {
      audio: { kind: 'speech-synthesis', lang },
      fromCache: false,
      fallbackReason: reason,
      fallbackCode: code,
    };
  }
}

export async function testTtsProvider(
  settings: UserSettings,
  deps: SynthesizeDeps = {},
): Promise<{ latencyMs: number; blob: Blob }> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  if (!isByokTtsConfigured(settings)) {
    throw new Error('Please fill in the API credentials for this provider first.');
  }
  const started = performance.now();
  const blob = await fetchProviderBlob(
    'Shadowing builds natural rhythm and confidence.',
    settings.defaultLang || 'en-US',
    settings,
    fetchImpl,
    deps.cloudClient ?? defaultCloudClient,
  );
  const latencyMs = Math.max(1, Math.round(performance.now() - started));
  return { latencyMs, blob };
}
