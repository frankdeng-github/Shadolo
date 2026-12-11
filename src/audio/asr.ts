import type { AsrPrivacyMode, UserSettings } from '../core/types';
import { defaultCloudClient, type ShadoloCloudClient } from '../cloud/client';
import { logIgnoredError } from '../core/log';

interface ChromeSpeechRecognitionConstructor {
  new (): ChromeSpeechRecognition;
  available?: (opts: { langs: string[]; processLocally: boolean }) => Promise<string>;
  install?: (opts: { langs: string[]; processLocally: boolean }) => Promise<boolean>;
}

interface ChromeSpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string; confidence: number };
    };
  };
}

export interface AsrListenOptions {
  lang: string;
  silenceTimeoutMs?: number;
  maxTimeoutMs?: number;
  onInterim?: (text: string) => void;
  onSilenceFinalize?: () => void;
}

/**
 * Privacy-first Web Speech ASR engine:
 * Prefers Chrome on-device recognition (`processLocally: true`) when installed or
 * downloadable with user activation; honestly reports 'local' | 'cloud' | 'off'.
 */
export class ShadowAsrEngine {
  private recognition: ChromeSpeechRecognition | null = null;
  private mode: AsrPrivacyMode = 'off';
  private active = false;
  private latestTranscript = '';
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private maxTimer: ReturnType<typeof setTimeout> | null = null;

  private getCtor(): ChromeSpeechRecognitionConstructor | null {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as {
      SpeechRecognition?: ChromeSpeechRecognitionConstructor;
      webkitSpeechRecognition?: ChromeSpeechRecognitionConstructor;
    };
    return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
  }

  isSupported(): boolean {
    return this.getCtor() !== null;
  }

  getPrivacyMode(): AsrPrivacyMode {
    return this.mode;
  }

  async prepare(lang: string, preferLocal = true): Promise<AsrPrivacyMode> {
    const SR = this.getCtor();
    if (!SR) {
      this.mode = 'off';
      return this.mode;
    }

    if (!preferLocal || typeof SR.available !== 'function') {
      this.mode = 'cloud';
      return this.mode;
    }

    const opts = { langs: [lang], processLocally: true };
    try {
      const availability = await SR.available(opts);
      if (availability === 'available') {
        this.mode = 'local';
      } else if (
        (availability === 'downloadable' || availability === 'downloading') &&
        typeof SR.install === 'function'
      ) {
        const timeout = new Promise<boolean>((r) => setTimeout(() => r(false), 45000));
        const installed = await Promise.race([SR.install(opts), timeout]);
        this.mode = installed ? 'local' : 'cloud';
      } else {
        this.mode = 'cloud';
      }
    } catch {
      this.mode = 'cloud';
    }
    return this.mode;
  }

  start(options: AsrListenOptions): void {
    this.abort();
    const SR = this.getCtor();
    if (!SR) return;

    const rec = new SR();
    rec.lang = options.lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    if (this.mode === 'local' && 'processLocally' in rec) {
      rec.processLocally = true;
    } else if (this.mode === 'local') {
      this.mode = 'cloud';
    }

    this.recognition = rec;
    this.active = true;
    this.latestTranscript = '';

    const resetSilence = () => {
      if (this.silenceTimer) clearTimeout(this.silenceTimer);
      if (!options.silenceTimeoutMs) return;
      this.silenceTimer = setTimeout(() => {
        if (this.active && this.latestTranscript.trim().length > 0) {
          options.onSilenceFinalize?.();
        }
      }, options.silenceTimeoutMs);
    };

    rec.onresult = (event) => {
      let finalText = '';
      let interimText = '';
      for (let i = 0; i < event.results.length; i++) {
        const item = event.results[i];
        if (!item) continue;
        if (item.isFinal) {
          finalText += item[0].transcript;
        } else {
          interimText += item[0].transcript;
        }
      }
      this.latestTranscript = `${finalText}${interimText}`.trim();
      if (this.latestTranscript) {
        options.onInterim?.(this.latestTranscript);
      }
      resetSilence();
    };

    rec.onerror = (event) => {
      if (
        this.mode === 'local' &&
        (event.error === 'language-not-supported' || event.error === 'service-not-allowed')
      ) {
        this.mode = 'cloud';
      }
    };

    rec.onend = () => {
      this.active = false;
    };

    if (options.maxTimeoutMs) {
      this.maxTimer = setTimeout(() => {
        if (this.active) options.onSilenceFinalize?.();
      }, options.maxTimeoutMs);
    }

    try {
      rec.start();
    } catch {
      this.active = false;
    }
  }

  stopAndReadTranscript(): Promise<string> {
    this.clearTimers();
    const rec = this.recognition;
    if (!rec || !this.active) {
      const text = this.latestTranscript;
      this.recognition = null;
      return Promise.resolve(text);
    }

    return new Promise<string>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        this.active = false;
        this.recognition = null;
        resolve(this.latestTranscript.trim());
      };

      const prevOnEnd = rec.onend;
      rec.onend = () => {
        prevOnEnd?.();
        done();
      };
      setTimeout(done, 350);
      try {
        rec.stop();
      } catch {
        done();
      }
    });
  }

  abort(): void {
    this.clearTimers();
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch (err) {
        logIgnoredError('asr:abort', err);
      }
      this.recognition = null;
    }
    this.active = false;
  }

  private clearTimers(): void {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.maxTimer) {
      clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }
  }
}

export function mapCaptionLangToBcp47(code?: string): string {
  if (!code) return 'en-US';
  const normalized = code.trim().replace(/^ai-/i, '');
  const map: Record<string, string> = {
    en: 'en-US',
    'en-US': 'en-US',
    'en-GB': 'en-GB',
    'en-AU': 'en-AU',
    zh: 'zh-CN',
    'zh-Hans': 'zh-CN',
    'zh-CN': 'zh-CN',
    'zh-SG': 'zh-CN',
    'zh-Hant': 'zh-TW',
    'zh-TW': 'zh-TW',
    'zh-HK': 'zh-HK',
    ja: 'ja-JP',
    ko: 'ko-KR',
    es: 'es-ES',
    fr: 'fr-FR',
    de: 'de-DE',
    it: 'it-IT',
    pt: 'pt-BR',
    'pt-BR': 'pt-BR',
    'pt-PT': 'pt-PT',
    ru: 'ru-RU',
    ar: 'ar-SA',
    nl: 'nl-NL',
    sv: 'sv-SE',
    pl: 'pl-PL',
    tr: 'tr-TR',
    hi: 'hi-IN',
  };
  return map[normalized] ?? map[normalized.split('-')[0] ?? ''] ?? normalized;
}

/**
 * Encode mono Float32 PCM samples into a compact 16-bit RIFF WAVE Blob.
 */
export function encodePcmToWav(samples: Float32Array, sampleRate = 16000): Blob {
  const byteLength = 44 + samples.length * 2;
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, byteLength - 8, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Decode recorded WebM/Ogg audio Blob and downsample to 16kHz mono PCM WAV
 * for universal compatibility with SiliconFlow SenseVoiceSmall & Whisper endpoints.
 */
async function convertBlobToWav16k(blob: Blob): Promise<{ blob: Blob; filename: string }> {
  if (blob.type === 'audio/wav' || blob.type === 'audio/wave') {
    return { blob, filename: 'clip.wav' };
  }

  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (!AudioCtx) {
    return { blob, filename: blob.type.includes('wav') ? 'clip.wav' : 'clip.webm' };
  }

  const ctx = new AudioCtx();
  try {
    const ab = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(ab.slice(0));
    const targetRate = 16000;
    const targetLen = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, targetLen, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    const wavBlob = encodePcmToWav(rendered.getChannelData(0), targetRate);
    return { blob: wavBlob, filename: 'clip.wav' };
  } catch {
    return { blob, filename: blob.type.includes('mp3') ? 'clip.mp3' : 'clip.webm' };
  } finally {
    void ctx.close().catch(() => {});
  }
}

export function resolveApiAsrCredentials(settings: UserSettings): {
  baseUrl: string;
  apiKey: string;
  model: string;
} {
  const useTts = settings.asrCompat.reuseTtsAuth;
  return {
    baseUrl: (useTts ? settings.openaiCompat.baseUrl : settings.asrCompat.baseUrl).trim(),
    apiKey: (useTts ? settings.openaiCompat.apiKey : settings.asrCompat.apiKey).trim(),
    model: settings.asrCompat.model.trim() || 'FunAudioLLM/SenseVoiceSmall',
  };
}

export function isApiAsrConfigured(settings: UserSettings): boolean {
  if (settings.asrProvider === 'shadolo-cloud') return true;
  if (settings.asrProvider !== 'openai-compat') return false;
  const creds = resolveApiAsrCredentials(settings);
  return Boolean(creds.baseUrl && creds.apiKey && creds.model);
}

function resolveCompactCloudFilename(mimeType: string): string | null {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('webm')) return 'clip.webm';
  if (lower.includes('ogg')) return 'clip.ogg';
  if (lower.includes('mp4') || lower.includes('m4a')) return 'clip.m4a';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'clip.mp3';
  if (lower.includes('wav')) return 'clip.wav';
  return null;
}

async function transcribeViaShadoloCloud(
  rawBlob: Blob,
  settings: UserSettings,
  deps: {
    convertWav?: typeof convertBlobToWav16k;
    cloudClient?: ShadoloCloudClient;
    durationSec?: number;
    lang?: string;
  },
): Promise<string> {
  const client = deps.cloudClient ?? defaultCloudClient;
  const convertFn = deps.convertWav ?? convertBlobToWav16k;
  const compactFilename = resolveCompactCloudFilename(rawBlob.type);
  const payload =
    compactFilename && !deps.convertWav
      ? { blob: rawBlob, filename: compactFilename }
      : await convertFn(rawBlob);

  const res = await client.transcribeAsr({
    blob: payload.blob,
    filename: payload.filename,
    durationSec: deps.durationSec ?? 6,
    lang: deps.lang || settings.defaultLang || 'en-US',
  });
  return res.text;
}

/**
 * Transcribe a recorded audio Blob via Shadolo Cloud Gateway (Groq Whisper Turbo / SenseVoice)
 * or OpenAI-compatible `/audio/transcriptions`.
 */
export async function transcribeAudioViaApi(
  rawBlob: Blob,
  settings: UserSettings,
  deps: {
    fetchImpl?: typeof fetch;
    convertWav?: typeof convertBlobToWav16k;
    cloudClient?: ShadoloCloudClient;
    durationSec?: number;
    lang?: string;
  } = {},
): Promise<string> {
  if (settings.asrProvider === 'shadolo-cloud') {
    return transcribeViaShadoloCloud(rawBlob, settings, deps);
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  const convertFn = deps.convertWav ?? convertBlobToWav16k;
  const { baseUrl, apiKey, model } = resolveApiAsrCredentials(settings);

  if (!baseUrl || !apiKey) {
    throw new Error('ASR API credentials are not configured.');
  }

  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const endpoint = normalizedBase.endsWith('/audio/transcriptions')
    ? normalizedBase
    : `${normalizedBase}/audio/transcriptions`;

  const { blob, filename } = await convertFn(rawBlob);
  const form = new FormData();
  form.append('model', model);
  form.append('file', blob, filename);

  const resp = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });

  if (!resp.ok) {
    const detail = await resp.text().catch(() => resp.statusText);
    throw new Error(`ASR API failed (${resp.status}): ${detail.slice(0, 140)}`);
  }

  const data = (await resp.json()) as { text?: string };
  return (data.text ?? '')
    .replace(/<\|[^|]+\|>/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}
