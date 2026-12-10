import type { AsrPrivacyMode } from '../core/types';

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
      } catch {
        // ignore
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
  const normalized = code.trim();
  const map: Record<string, string> = {
    en: 'en-US',
    'en-US': 'en-US',
    'en-GB': 'en-GB',
    'en-AU': 'en-AU',
    zh: 'zh-CN',
    'zh-Hans': 'zh-CN',
    'zh-CN': 'zh-CN',
    'zh-Hant': 'zh-TW',
    'zh-TW': 'zh-TW',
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
