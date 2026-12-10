import { decodeBlobToWaveform } from './waveform';

export interface RecordingResult {
  blob: Blob;
  durationMs: number;
  peaks: number[];
}

export interface StartRecordingOptions {
  maxDurationMs?: number;
  onLevel?: (level: number, elapsedMs: number) => void;
  onMaxDuration?: () => void;
}

/**
 * Side Panel microphone recorder with warm MediaStream reuse (single extension-origin
 * permission grant) and real AnalyserNode amplitude telemetry.
 */
export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private rafId: number | null = null;
  private maxTimerId: ReturnType<typeof setTimeout> | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private stopResolver: ((res: RecordingResult | null) => void) | null = null;

  private async ensureStream(): Promise<MediaStream> {
    if (this.stream && this.stream.getAudioTracks().some((t) => t.readyState === 'live')) {
      return this.stream;
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    return this.stream;
  }

  private pickMimeType(): string {
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
      'audio/mp4',
    ];
    for (const mime of candidates) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    }
    return '';
  }

  async start(options: StartRecordingOptions = {}): Promise<void> {
    this.abort();
    const stream = await this.ensureStream();

    const mimeType = this.pickMimeType();
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);

    this.chunks = [];
    this.recorder = recorder;
    this.startedAt = performance.now();

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    // Real-time AnalyserNode level metering (no fake CSS pulse)
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      this.audioCtx = ctx;
      this.analyser = analyser;

      const data = new Uint8Array(analyser.frequencyBinCount);
      const poll = () => {
        if (!this.analyser || !this.recorder || this.recorder.state !== 'recording') return;
        this.analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i++) {
          const norm = ((data[i] ?? 128) - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / data.length);
        const level = Math.min(1, rms * 3.8);
        options.onLevel?.(level, Math.round(performance.now() - this.startedAt));
        this.rafId = requestAnimationFrame(poll);
      };
      this.rafId = requestAnimationFrame(poll);
    }

    const maxDurationMs = options.maxDurationMs ?? 20000;
    this.maxTimerId = setTimeout(() => {
      options.onMaxDuration?.();
    }, maxDurationMs);

    recorder.start(120);
  }

  stop(): Promise<RecordingResult | null> {
    const recorder = this.recorder;
    if (!recorder || recorder.state === 'inactive') {
      this.cleanupMeters();
      return Promise.resolve(null);
    }

    return new Promise<RecordingResult | null>((resolve) => {
      this.stopResolver = resolve;
      const elapsed = Math.max(200, Math.round(performance.now() - this.startedAt));

      recorder.onstop = async () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(this.chunks, { type: mime });
        this.chunks = [];
        this.recorder = null;
        this.cleanupMeters();

        if (blob.size < 256) {
          resolve(null);
          return;
        }
        const decoded = await decodeBlobToWaveform(blob);
        resolve({
          blob,
          durationMs: Math.max(elapsed, decoded.durationMs),
          peaks: decoded.peaks,
        });
      };

      try {
        recorder.stop();
      } catch {
        this.cleanupMeters();
        resolve(null);
      }
    });
  }

  abort(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.onstop = null;
      try {
        this.recorder.stop();
      } catch {
        // ignore
      }
    }
    this.recorder = null;
    this.chunks = [];
    this.cleanupMeters();
    if (this.stopResolver) {
      this.stopResolver(null);
      this.stopResolver = null;
    }
  }

  releaseMic(): void {
    this.abort();
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
  }

  private cleanupMeters(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.maxTimerId !== null) {
      clearTimeout(this.maxTimerId);
      this.maxTimerId = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
      this.analyser = null;
    }
  }
}
