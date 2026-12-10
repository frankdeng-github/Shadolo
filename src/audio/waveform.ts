export const DEFAULT_WAVEFORM_BARS = 64;

/**
 * Extract normalized [0.08..1.0] bar peaks from a decoded AudioBuffer.
 */
export function extractPeaksFromBuffer(
  buffer: AudioBuffer,
  barCount = DEFAULT_WAVEFORM_BARS,
): number[] {
  const channel = buffer.getChannelData(0);
  if (channel.length === 0) {
    return new Array<number>(barCount).fill(0.15);
  }

  const blockSize = Math.max(1, Math.floor(channel.length / barCount));
  const rawPeaks: number[] = [];
  let maxPeak = 0.001;

  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize;
    const end = Math.min(channel.length, start + blockSize);
    let sumSq = 0;
    for (let j = start; j < end; j++) {
      const sample = channel[j] ?? 0;
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    rawPeaks.push(rms);
    if (rms > maxPeak) maxPeak = rms;
  }

  return rawPeaks.map((v) => {
    const norm = v / maxPeak;
    return Math.round(Math.max(0.08, Math.min(1, Math.pow(norm, 0.72))) * 100) / 100;
  });
}

/**
 * Decode an audio Blob (MP3/WAV/WebM/Ogg) into durationMs + waveform peaks.
 * Falls back gracefully in headless/test environments without Web Audio decoding.
 */
export async function decodeBlobToWaveform(
  blob: Blob,
  barCount = DEFAULT_WAVEFORM_BARS,
): Promise<{ durationMs: number; peaks: number[] }> {
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (!AudioCtx) {
    return {
      durationMs: Math.max(1200, Math.round((blob.size / 16000) * 1000)),
      peaks: synthesizeDeterministicPeaks(blob.size, barCount),
    };
  }

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    return {
      durationMs: Math.max(200, Math.round(audioBuffer.duration * 1000)),
      peaks: extractPeaksFromBuffer(audioBuffer, barCount),
    };
  } catch {
    return {
      durationMs: Math.max(1200, Math.round((blob.size / 16000) * 1000)),
      peaks: synthesizeDeterministicPeaks(blob.size, barCount),
    };
  } finally {
    void ctx.close().catch(() => {});
  }
}

export function synthesizeDeterministicPeaks(seed: number, barCount = DEFAULT_WAVEFORM_BARS): number[] {
  const peaks: number[] = [];
  let x = (seed || 1337) >>> 0;
  for (let i = 0; i < barCount; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    const envelope = Math.sin((i / Math.max(1, barCount - 1)) * Math.PI);
    const jitter = 0.25 + ((x % 75) / 100);
    peaks.push(Math.round(Math.max(0.1, Math.min(1, jitter * (0.35 + 0.65 * envelope))) * 100) / 100);
  }
  return peaks;
}

/**
 * Clean single-clip audio player with rAF progress reporting and safe object URL lifecycle.
 */
export class AudioClipPlayer {
  private audio: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private rafId: number | null = null;
  private activeReject: (() => void) | null = null;

  playBlob(
    blob: Blob,
    options: {
      rate?: number;
      onProgress?: (ratio: number) => void;
    } = {},
  ): Promise<void> {
    this.stop();

    return new Promise<void>((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.playbackRate = options.rate ?? 1.0;

      this.audio = audio;
      this.objectUrl = url;

      let settled = false;
      const cleanup = () => {
        if (this.rafId !== null) {
          cancelAnimationFrame(this.rafId);
          this.rafId = null;
        }
        if (this.audio === audio) {
          this.audio = null;
        }
        if (this.objectUrl === url) {
          URL.revokeObjectURL(url);
          this.objectUrl = null;
        }
        this.activeReject = null;
      };

      const finish = (ok: boolean, err?: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (ok) {
          options.onProgress?.(1);
          resolve();
        } else {
          reject(err ?? new Error('Audio playback aborted'));
        }
      };

      this.activeReject = () => {
        audio.pause();
        finish(true);
      };

      const tick = () => {
        if (settled) return;
        if (audio.duration > 0 && Number.isFinite(audio.duration)) {
          options.onProgress?.(Math.min(1, audio.currentTime / audio.duration));
        }
        this.rafId = requestAnimationFrame(tick);
      };

      audio.addEventListener('ended', () => finish(true), { once: true });
      audio.addEventListener(
        'error',
        () => finish(false, new Error('Failed to decode or play audio clip')),
        { once: true },
      );

      audio
        .play()
        .then(() => {
          this.rafId = requestAnimationFrame(tick);
        })
        .catch((err) => finish(false, err instanceof Error ? err : new Error(String(err))));
    });
  }

  stop(): void {
    if (this.activeReject) {
      this.activeReject();
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.audio) {
      this.audio.pause();
      this.audio = null;
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }
}

/**
 * Zero-config browser SpeechSynthesis playback fallback.
 */
export function speakWithBrowserSynthesis(
  text: string,
  lang: string,
  rate = 1.0,
  onProgress?: (ratio: number) => void,
): { promise: Promise<void>; cancel: () => void } {
  let cancelled = false;
  let timerId: ReturnType<typeof setInterval> | null = null;

  const cancel = () => {
    cancelled = true;
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  const promise = new Promise<void>((resolve, reject) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      reject(new Error('Browser speech synthesis is unavailable.'));
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = Math.max(0.5, Math.min(2, rate));

    const voices = window.speechSynthesis.getVoices();
    const prefix = lang.toLowerCase().split('-')[0] ?? 'en';
    const preferred =
      voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase() && v.localService) ||
      voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
    if (preferred) utterance.voice = preferred;

    const estimatedMs = Math.max(1200, (text.length / 13) * 1000 / Math.max(0.5, rate));
    const startedAt = Date.now();

    utterance.onstart = () => {
      timerId = setInterval(() => {
        if (cancelled) return;
        const ratio = Math.min(0.95, (Date.now() - startedAt) / estimatedMs);
        onProgress?.(ratio);
      }, 60);
    };

    utterance.onend = () => {
      if (timerId) clearInterval(timerId);
      if (!cancelled) onProgress?.(1);
      resolve();
    };

    utterance.onerror = (ev) => {
      if (timerId) clearInterval(timerId);
      if (cancelled || ev.error === 'interrupted' || ev.error === 'canceled') {
        resolve();
        return;
      }
      reject(new Error(`Browser TTS error: ${ev.error}`));
    };

    window.speechSynthesis.speak(utterance);
  });

  return { promise, cancel };
}
