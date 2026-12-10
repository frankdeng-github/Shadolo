import {
  computeTtsCacheKey,
  db,
  getCachedTts,
  putCachedTts,
  type ShadoloDatabase,
} from '../storage/db';
import { decodeBlobToWaveform } from '../audio/waveform';
import type { AudioSource, TtsProviderId, UserSettings } from '../core/types';

export interface SynthesizeResult {
  audio: AudioSource;
  blob?: Blob;
  fromCache: boolean;
  fallbackReason?: string;
}

export interface SynthesizeDeps {
  fetchImpl?: typeof fetch;
  database?: ShadoloDatabase;
  decodeWaveform?: typeof decodeBlobToWaveform;
}

export function isByokTtsConfigured(settings: UserSettings): boolean {
  switch (settings.ttsProvider) {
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

async function fetchProviderBlob(
  text: string,
  lang: string,
  settings: UserSettings,
  fetchImpl: typeof fetch,
): Promise<Blob> {
  if (settings.ttsProvider === 'openai-compat') {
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
        input: text,
        voice: settings.openaiCompat.voice || 'alloy',
        response_format: 'mp3',
      }),
    });
    if (!resp.ok) {
      const detail = await resp.text().catch(() => resp.statusText);
      throw new Error(`OpenAI-compatible TTS failed (${resp.status}): ${detail.slice(0, 140)}`);
    }
    return resp.blob();
  }

  if (settings.ttsProvider === 'azure') {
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
    if (!resp.ok) {
      const detail = await resp.text().catch(() => resp.statusText);
      throw new Error(`Azure Speech TTS failed (${resp.status}): ${detail.slice(0, 140)}`);
    }
    return resp.blob();
  }

  if (settings.ttsProvider === 'elevenlabs') {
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
    if (!resp.ok) {
      const detail = await resp.text().catch(() => resp.statusText);
      throw new Error(`ElevenLabs TTS failed (${resp.status}): ${detail.slice(0, 140)}`);
    }
    return resp.blob();
  }

  throw new Error('Unsupported BYOK TTS provider.');
}

/**
 * Synthesize text into a cached Audio Blob (when BYOK is configured) or cleanly
 * return the zero-config browser SpeechSynthesis audio source.
 */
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
    return {
      audio: { kind: 'speech-synthesis', lang },
      fromCache: false,
    };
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
    const blob = await fetchProviderBlob(text, lang, settings, fetchImpl);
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
    if (!allowFallback) {
      throw new Error(reason);
    }
    return {
      audio: { kind: 'speech-synthesis', lang },
      fromCache: false,
      fallbackReason: reason,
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
  );
  const latencyMs = Math.max(1, Math.round(performance.now() - started));
  return { latencyMs, blob };
}
