import { describe, expect, it, vi } from 'vitest';
import {
  encodePcmToWav,
  isApiAsrConfigured,
  resolveApiAsrCredentials,
  transcribeAudioViaApi,
} from '../src/audio/asr';
import { downsampleFloat32 } from '../src/audio/recorder';
import { DEFAULT_SETTINGS, type UserSettings } from '../src/core/types';

describe('OpenAI-Compatible ASR & 16kHz WAV Encoder', () => {
  it('encodes Float32 PCM into a valid RIFF WAVE header', async () => {
    const pcm = new Float32Array([0, 0.5, -0.5, 0.25]);
    const wav = encodePcmToWav(pcm, 16000);
    expect(wav.type).toBe('audio/wav');
    expect(wav.size).toBe(44 + pcm.length * 2);

    const bytes = new Uint8Array(await wav.arrayBuffer());
    const riff = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!);
    const wave = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!);
    expect(riff).toBe('RIFF');
    expect(wave).toBe('WAVE');
  });

  it('reuses TTS API key & base URL when reuseTtsAuth is enabled', () => {
    const cfg: UserSettings = {
      ...DEFAULT_SETTINGS,
      asrProvider: 'openai-compat',
      openaiCompat: {
        baseUrl: 'https://api.siliconflow.cn/v1',
        apiKey: 'demo-key-placeholder',
        model: 'FunAudioLLM/CosyVoice2-0.5B',
        voice: 'FunAudioLLM/CosyVoice2-0.5B:anna',
      },
      asrCompat: {
        baseUrl: '',
        apiKey: '',
        model: 'FunAudioLLM/SenseVoiceSmall',
        reuseTtsAuth: true,
      },
    };

    expect(isApiAsrConfigured(cfg)).toBe(true);
    expect(resolveApiAsrCredentials(cfg)).toEqual({
      baseUrl: 'https://api.siliconflow.cn/v1',
      apiKey: 'demo-key-placeholder',
      model: 'FunAudioLLM/SenseVoiceSmall',
    });
  });

  it('posts multipart FormData to /audio/transcriptions and returns transcript text', async () => {
    let capturedUrl = '';
    let capturedAuth = '';
    let capturedModel = '';
    let hasFile = false;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      const headers = init?.headers as Record<string, string>;
      capturedAuth = headers.Authorization ?? '';
      const body = init?.body as FormData;
      capturedModel = String(body.get('model') ?? '');
      hasFile = body.get('file') instanceof Blob;
      return {
        ok: true,
        json: async () => ({ text: '  Shadowing builds rhythm.  ' }),
      } as unknown as Response;
    });

    const cfg: UserSettings = {
      ...DEFAULT_SETTINGS,
      asrProvider: 'openai-compat',
      openaiCompat: {
        ...DEFAULT_SETTINGS.openaiCompat,
        baseUrl: 'https://api.siliconflow.cn/v1',
        apiKey: 'demo-key-placeholder',
      },
      asrCompat: {
        baseUrl: 'https://api.siliconflow.cn/v1',
        apiKey: '',
        model: 'FunAudioLLM/SenseVoiceSmall',
        reuseTtsAuth: true,
      },
    };

    const dummyBlob = new Blob([new Uint8Array(64)], { type: 'audio/wav' });
    const text = await transcribeAudioViaApi(dummyBlob, cfg, {
      fetchImpl: fetchMock as unknown as typeof fetch,
      convertWav: async (b) => ({ blob: b, filename: 'clip.wav' }),
    });

    expect(capturedUrl).toBe('https://api.siliconflow.cn/v1/audio/transcriptions');
    expect(capturedAuth).toBe('Bearer demo-key-placeholder');
    expect(capturedModel).toBe('FunAudioLLM/SenseVoiceSmall');
    expect(hasFile).toBe(true);
    expect(text).toBe('Shadowing builds rhythm.');
  });

  it('downsamples 48kHz PCM to 16kHz and strips SenseVoice tags and event emojis', async () => {
    const pcm48k = new Float32Array(480);
    pcm48k.fill(0.5);
    const pcm16k = downsampleFloat32(pcm48k, 48000, 16000);
    expect(pcm16k.length).toBe(160);
    expect(pcm16k[0]).toBeCloseTo(0.5, 4);

    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ text: '<|en|><|NEUTRAL|>🎼Testing one two three.' }),
    }));
    const cfg: UserSettings = {
      ...DEFAULT_SETTINGS,
      asrProvider: 'openai-compat',
      openaiCompat: {
        ...DEFAULT_SETTINGS.openaiCompat,
        baseUrl: 'https://api.siliconflow.cn/v1',
        apiKey: 'demo-key-placeholder',
      },
      asrCompat: {
        baseUrl: '',
        apiKey: '',
        model: 'FunAudioLLM/SenseVoiceSmall',
        reuseTtsAuth: true,
      },
    };
    const cleaned = await transcribeAudioViaApi(new Blob([new Uint8Array(64)], { type: 'audio/wav' }), cfg, {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(cleaned).toBe('Testing one two three.');
  });
});
