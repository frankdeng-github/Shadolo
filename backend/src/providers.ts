import type { WorkerEnv } from './types';

export interface TtsSynthesisOutput {
  audio: ArrayBuffer;
  contentType: string;
  provider: string;
  voice: string;
}

export interface AsrTranscriptionOutput {
  text: string;
  provider: string;
}

export interface EmailSender {
  sendOtp(to: string, code: string): Promise<void>;
  sendTrialReminder(to: string, trialEndsAtIso: string): Promise<void>;
}

export interface SpeechProviders {
  synthesizeTts(params: {
    text: string;
    lang: string;
    accent?: 'us' | 'uk' | 'zh';
    tier?: 'standard' | 'hd';
    freeApiFirst?: boolean;
  }): Promise<TtsSynthesisOutput>;
  transcribeAsr(params: {
    audio: ArrayBuffer;
    filename: string;
    mimeType: string;
    lang?: string;
  }): Promise<AsrTranscriptionOutput>;
}

const XML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => XML_ESCAPE_MAP[ch] ?? ch);
}

type VoiceRegion = 'zh-tw' | 'zh-cn' | 'en-gb' | 'en-us';

function resolveVoiceRegion(lang: string, accent?: 'us' | 'uk' | 'zh'): VoiceRegion {
  const lower = lang.toLowerCase();
  if (lower.startsWith('zh') || accent === 'zh') {
    return lower.includes('tw') || lower.includes('hk') ? 'zh-tw' : 'zh-cn';
  }
  if (accent === 'uk' || lower === 'en-gb') return 'en-gb';
  return 'en-us';
}

const AZURE_VOICE_BY_REGION: Record<VoiceRegion, { locale: string; voice: string }> = {
  'zh-tw': { locale: 'zh-TW', voice: 'zh-TW-HsiaoChenNeural' },
  'zh-cn': { locale: 'zh-CN', voice: 'zh-CN-XiaoxiaoNeural' },
  'en-gb': { locale: 'en-GB', voice: 'en-GB-SoniaNeural' },
  'en-us': { locale: 'en-US', voice: 'en-US-AvaMultilingualNeural' },
};

const CHIRP_LOCALE_BY_REGION: Record<VoiceRegion, string> = {
  'zh-tw': 'cmn-TW',
  'zh-cn': 'cmn-CN',
  'en-gb': 'en-GB',
  'en-us': 'en-US',
};

function resolveAzureVoice(lang: string, accent?: 'us' | 'uk' | 'zh'): { locale: string; voice: string } {
  return AZURE_VOICE_BY_REGION[resolveVoiceRegion(lang, accent)];
}

function resolveGoogleChirpVoice(lang: string, accent?: 'us' | 'uk' | 'zh'): { languageCode: string; name: string } {
  const languageCode = CHIRP_LOCALE_BY_REGION[resolveVoiceRegion(lang, accent)];
  return { languageCode, name: `${languageCode}-Chirp3-HD-Aoede` };
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function cleanTranscriptText(raw: string): string {
  return raw
    .replace(/<\|[^|]+\|>/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function tryGoogleCloudTts(
  apiKey: string,
  text: string,
  lang: string,
  accent: 'us' | 'uk' | 'zh' | undefined,
  fetchImpl: typeof fetch,
): Promise<TtsSynthesisOutput | null> {
  const resolved = resolveGoogleChirpVoice(lang, accent);
  const resp = await fetchImpl('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Goog-Api-Key': apiKey,
    },
    body: JSON.stringify({
      input: { text },
      voice: resolved,
      audioConfig: { audioEncoding: 'MP3' },
    }),
  });
  if (!resp.ok) return null;
  const payload = (await resp.json()) as { audioContent?: string };
  if (!payload.audioContent) return null;
  return {
    audio: base64ToArrayBuffer(payload.audioContent),
    contentType: 'audio/mpeg',
    provider: 'google-cloud',
    voice: resolved.name,
  };
}

async function tryAzureNeuralTts(
  apiKey: string,
  region: string,
  text: string,
  lang: string,
  accent: 'us' | 'uk' | 'zh' | undefined,
  fetchImpl: typeof fetch,
): Promise<TtsSynthesisOutput | null> {
  const resolved = resolveAzureVoice(lang, accent);
  const ssml = `<speak version='1.0' xml:lang='${escapeXml(resolved.locale)}'><voice name='${escapeXml(resolved.voice)}'>${escapeXml(text)}</voice></speak>`;
  const resp = await fetchImpl(
    `https://${encodeURIComponent(region)}.tts.speech.microsoft.com/cognitiveservices/v1`,
    {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': apiKey,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        'User-Agent': 'ShadoloGateway',
      },
      body: ssml,
    },
  );
  if (!resp.ok) return null;
  return {
    audio: await resp.arrayBuffer(),
    contentType: 'audio/mpeg',
    provider: 'azure',
    voice: resolved.voice,
  };
}

async function trySiliconFlowTts(
  apiKey: string,
  text: string,
  fetchImpl: typeof fetch,
): Promise<TtsSynthesisOutput | null> {
  const voice = 'FunAudioLLM/CosyVoice2-0.5B:alex';
  const resp = await fetchImpl('https://api.siliconflow.cn/v1/audio/speech', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'FunAudioLLM/CosyVoice2-0.5B',
      input: text,
      voice,
      response_format: 'mp3',
    }),
  });
  if (!resp.ok) return null;
  return {
    audio: await resp.arrayBuffer(),
    contentType: 'audio/mpeg',
    provider: 'siliconflow',
    voice,
  };
}

async function tryOpenAiCompatAsr(params: {
  url: string;
  apiKey: string;
  model: string;
  provider: string;
  audio: ArrayBuffer;
  filename: string;
  mimeType: string;
  lang?: string;
  includeLang: boolean;
  fetchImpl: typeof fetch;
}): Promise<AsrTranscriptionOutput | null> {
  const form = new FormData();
  form.append('model', params.model);
  form.append(
    'file',
    new Blob([params.audio], { type: params.mimeType || 'audio/wav' }),
    params.filename || 'clip.wav',
  );
  if (params.includeLang && params.lang) {
    form.append('language', params.lang.split('-')[0].toLowerCase());
  }
  const resp = await params.fetchImpl(params.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${params.apiKey}` },
    body: form,
  });
  if (!resp.ok) return null;
  const data = (await resp.json()) as { text?: string };
  return { text: cleanTranscriptText(data.text ?? ''), provider: params.provider };
}

async function runFirstSuccessful<T>(
  attempts: Array<() => Promise<T | null>>,
  fallbackError: string,
): Promise<T> {
  for (const attempt of attempts) {
    const res = await attempt();
    if (res) return res;
  }
  throw new Error(fallbackError);
}

function buildTtsAttempts(
  env: WorkerEnv,
  params: {
    text: string;
    lang: string;
    accent?: 'us' | 'uk' | 'zh';
    tier?: 'standard' | 'hd';
    freeApiFirst?: boolean;
  },
  fetchImpl: typeof fetch,
): Array<() => Promise<TtsSynthesisOutput | null>> {
  const googleKey = env.GOOGLE_CLOUD_TTS_KEY?.trim();
  const azureKey = env.AZURE_SPEECH_KEY?.trim();
  const azureRegion = env.AZURE_SPEECH_REGION?.trim();
  const sfKey = env.SILICONFLOW_API_KEY?.trim();

  const attempts: Array<() => Promise<TtsSynthesisOutput | null>> = [];
  if (params.freeApiFirst) {
    // Free/low-cost tier first: Azure F0 (500k chars/mo free) -> SiliconFlow -> Google Cloud fallback
    if (azureKey && azureRegion) {
      attempts.push(() =>
        tryAzureNeuralTts(azureKey, azureRegion, params.text, params.lang, params.accent, fetchImpl),
      );
    }
    if (sfKey) {
      attempts.push(() => trySiliconFlowTts(sfKey, params.text, fetchImpl));
    }
    if (googleKey) {
      attempts.push(() => tryGoogleCloudTts(googleKey, params.text, params.lang, params.accent, fetchImpl));
    }
    return attempts;
  }

  if (params.tier === 'hd' && googleKey) {
    attempts.push(() => tryGoogleCloudTts(googleKey, params.text, params.lang, params.accent, fetchImpl));
  }
  if (azureKey && azureRegion) {
    attempts.push(() =>
      tryAzureNeuralTts(azureKey, azureRegion, params.text, params.lang, params.accent, fetchImpl),
    );
  }
  if (googleKey && params.tier !== 'hd') {
    attempts.push(() => tryGoogleCloudTts(googleKey, params.text, params.lang, params.accent, fetchImpl));
  }
  if (sfKey) {
    attempts.push(() => trySiliconFlowTts(sfKey, params.text, fetchImpl));
  }
  return attempts;
}

export function createProductionSpeechProviders(
  env: WorkerEnv,
  fetchImpl: typeof fetch = fetch,
): SpeechProviders {
  return {
    synthesizeTts(params) {
      return runFirstSuccessful(
        buildTtsAttempts(env, params, fetchImpl),
        'No upstream TTS provider configured on gateway.',
      );
    },

    transcribeAsr({ audio, filename, mimeType, lang }) {
      const attempts: Array<() => Promise<AsrTranscriptionOutput | null>> = [];
      const groqKey = env.GROQ_API_KEY?.trim();
      if (groqKey) {
        attempts.push(() =>
          tryOpenAiCompatAsr({
            url: 'https://api.groq.com/openai/v1/audio/transcriptions',
            apiKey: groqKey,
            model: 'whisper-large-v3-turbo',
            provider: 'groq',
            audio,
            filename,
            mimeType,
            lang,
            includeLang: true,
            fetchImpl,
          }),
        );
      }
      const sfKey = env.SILICONFLOW_API_KEY?.trim();
      if (sfKey) {
        attempts.push(() =>
          tryOpenAiCompatAsr({
            url: 'https://api.siliconflow.cn/v1/audio/transcriptions',
            apiKey: sfKey,
            model: 'FunAudioLLM/SenseVoiceSmall',
            provider: 'siliconflow',
            audio,
            filename,
            mimeType,
            lang,
            includeLang: false,
            fetchImpl,
          }),
        );
      }
      return runFirstSuccessful(attempts, 'No upstream ASR provider configured on gateway.');
    },
  };
}

async function postResendEmail(
  apiKey: string,
  from: string,
  payload: { to: string; subject: string; html: string },
  fetchImpl: typeof fetch,
): Promise<Response> {
  return fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [payload.to],
      subject: payload.subject,
      html: payload.html,
    }),
  });
}

export function createResendEmailSender(env: WorkerEnv, fetchImpl: typeof fetch = fetch): EmailSender {
  const from = env.EMAIL_FROM || 'Shadolo <noreply@mail.shadolo.com>';
  return {
    async sendOtp(to: string, code: string) {
      const apiKey = env.RESEND_API_KEY?.trim();
      if (!apiKey) {
        throw new Error('RESEND_API_KEY is not configured.');
      }
      const resp = await postResendEmail(
        apiKey,
        from,
        {
          to,
          subject: `Shadolo 登录验证码：${code}`,
          html: `<div style="font-family:Inter,-apple-system,sans-serif;max-width:440px;margin:0 auto;padding:24px;background:#F6F5F1;border-radius:12px;color:#191918;">
            <h2 style="margin:0 0 8px;font-size:18px;">Shadolo 登录验证码</h2>
            <p style="margin:0 0 16px;color:#63625D;font-size:14px;">请在 Chrome 侧边栏输入以下 6 位数字验证码（10 分钟内有效）：</p>
            <div style="font-family:monospace;font-size:30px;font-weight:700;letter-spacing:8px;padding:14px 18px;background:#FFFFFF;border:1px solid rgba(25,25,24,0.09);border-radius:10px;text-align:center;">${code}</div>
            <p style="margin:16px 0 0;color:#8C8A83;font-size:12px;">无需绑定信用卡 · 7 天试用结束后自动回到免费版，不会产生任何隐形扣费。</p>
          </div>`,
        },
        fetchImpl,
      );
      if (!resp.ok) {
        const detail = await resp.text().catch(() => resp.statusText);
        throw new Error(`Resend OTP email failed (${resp.status}): ${detail.slice(0, 140)}`);
      }
    },

    async sendTrialReminder(to: string, trialEndsAtIso: string) {
      const apiKey = env.RESEND_API_KEY?.trim();
      if (!apiKey) return;
      const endDate = trialEndsAtIso.slice(0, 10);
      await postResendEmail(
        apiKey,
        from,
        {
          to,
          subject: 'Shadolo 7 天免费试用还剩 2 天（到期不会自动扣费）',
          html: `<div style="font-family:Inter,-apple-system,sans-serif;max-width:440px;margin:0 auto;padding:24px;background:#F6F5F1;border-radius:12px;color:#191918;">
            <h2 style="margin:0 0 8px;font-size:18px;">你的 7 天 Pro 试用将于 ${endDate} 结束</h2>
            <p style="margin:0 0 12px;color:#63625D;font-size:14px;">如约在第 5 天提醒你：试用结束不会产生任何自动扣费。如果你未升级，Shadolo 会自动回落到免费版，你已收藏的难句卡和错词本都会完整保留。</p>
            <p style="margin:0;color:#63625D;font-size:13px;">如需继续使用高清云端发音、云端跟读打分与跨设备同步，可在 Shadolo 侧边栏「设置 → 升级 Pro」中随时升级或输入兑换码。</p>
          </div>`,
        },
        fetchImpl,
      );
    },
  };
}
