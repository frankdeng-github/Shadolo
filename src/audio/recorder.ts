import { DEFAULT_WAVEFORM_BARS } from './waveform';
import { encodePcmToWav } from './asr';
import { logIgnoredError } from '../core/log';

export interface RecordingResult {
  blob: Blob;
  durationMs: number;
  peaks: number[];
  /** Peak normalized amplitude [0..1] across the recording for mic health diagnostics */
  peakLevel: number;
}

export interface StartRecordingOptions {
  deviceId?: string;
  maxDurationMs?: number;
  /** Optional RMS-based silence finalize (used in Hands-free mode with API ASR). */
  silenceTimeoutMs?: number;
  onLevel?: (level: number, elapsedMs: number) => void;
  onSilenceFinalize?: () => void;
  onMaxDuration?: () => void;
}

/**
 * Downsample mono Float32 PCM from inputSampleRate (e.g. 48kHz) to 16kHz.
 */
export function downsampleFloat32(
  input: Float32Array,
  inputRate: number,
  targetRate = 16000,
): Float32Array {
  if (inputRate <= targetRate || input.length === 0) return input;
  const ratio = inputRate / targetRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const result = new Float32Array(outLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < outLength) {
    const nextOffsetBuffer = Math.min(input.length, Math.round((offsetResult + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
      accum += input[i] ?? 0;
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function extractPeaksFromPcm(samples: Float32Array, barCount = DEFAULT_WAVEFORM_BARS): {
  peaks: number[];
  peakLevel: number;
} {
  if (samples.length === 0) {
    return { peaks: new Array<number>(barCount).fill(0.1), peakLevel: 0 };
  }
  const blockSize = Math.max(1, Math.floor(samples.length / barCount));
  const rawPeaks: number[] = [];
  let maxRms = 0.001;
  let absPeak = 0;

  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize;
    const end = Math.min(samples.length, start + blockSize);
    let sumSq = 0;
    for (let j = start; j < end; j++) {
      const s = samples[j] ?? 0;
      const a = Math.abs(s);
      if (a > absPeak) absPeak = a;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    rawPeaks.push(rms);
    if (rms > maxRms) maxRms = rms;
  }

  const peaks = rawPeaks.map((v) => {
    const norm = v / maxRms;
    return Math.round(Math.max(0.08, Math.min(1, Math.pow(norm, 0.72))) * 100) / 100;
  });

  return { peaks, peakLevel: Math.min(1, absPeak) };
}

/**
 * Direct PCM -> 16kHz RIFF/WAVE microphone recorder.
 * Eliminates Chrome MediaRecorder WebM decode failures and guarantees 100% HTTP 200
 * compatibility with SiliconFlow SenseVoiceSmall / Qwen3-ASR / Whisper endpoints.
 */
export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private activeDeviceId = '';
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private maxTimerId: ReturnType<typeof setTimeout> | null = null;
  private pcmChunks: Float32Array[] = [];
  private sampleRate = 48000;
  private startedAt = 0;
  private recording = false;

  private async ensureStream(deviceId?: string): Promise<MediaStream> {
    const requestedId = deviceId?.trim() || '';
    if (
      this.stream &&
      this.activeDeviceId === requestedId &&
      this.stream.getAudioTracks().some((t) => t.readyState === 'live')
    ) {
      return this.stream;
    }

    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }

    const baseAudio: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: requestedId ? { ...baseAudio, deviceId: { exact: requestedId } } : baseAudio,
      });
      this.activeDeviceId = requestedId;
    } catch (err) {
      if (requestedId) {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: baseAudio });
        this.activeDeviceId = '';
      } else {
        throw err;
      }
    }
    return this.stream;
  }

  async start(options: StartRecordingOptions = {}): Promise<void> {
    this.abort();
    const stream = await this.ensureStream(options.deviceId);

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API is unavailable in this browser.');
    }

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;

    this.audioCtx = ctx;
    this.sourceNode = source;
    this.processorNode = processor;
    this.silentGain = silentGain;
    this.sampleRate = ctx.sampleRate || 48000;
    this.pcmChunks = [];
    this.startedAt = performance.now();
    this.recording = true;

    let heardSpeech = false;
    let lastVoiceAt = performance.now();
    let silenceFired = false;
    let noiseFloorSamples = 0;
    let noiseFloorSum = 0;
    let noiseFloor = 0.015;

    processor.onaudioprocess = (ev) => {
      if (!this.recording) return;
      const input = ev.inputBuffer.getChannelData(0);
      // Copy buffer because Web Audio reuses the backing array across callbacks
      const copy = new Float32Array(input.length);
      copy.set(input);
      this.pcmChunks.push(copy);

      let sumSq = 0;
      for (let i = 0; i < input.length; i++) {
        const s = input[i] ?? 0;
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, input.length));
      const level = Math.min(1, rms * 5.5);
      const now = performance.now();
      const elapsed = Math.round(now - this.startedAt);
      options.onLevel?.(level, elapsed);

      if (elapsed <= 300 && noiseFloorSamples < 6) {
        noiseFloorSum += level;
        noiseFloorSamples++;
        noiseFloor = Math.min(0.06, noiseFloorSum / noiseFloorSamples);
      }

      if (options.silenceTimeoutMs && !silenceFired) {
        const speechThreshold = Math.max(0.032, noiseFloor * 2.2);
        if (level >= speechThreshold) {
          heardSpeech = true;
          lastVoiceAt = now;
        } else if (heardSpeech && elapsed > 800 && now - lastVoiceAt >= options.silenceTimeoutMs) {
          silenceFired = true;
          options.onSilenceFinalize?.();
        }
      }
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);

    const maxDurationMs = options.maxDurationMs ?? 20000;
    this.maxTimerId = setTimeout(() => {
      if (this.recording) options.onMaxDuration?.();
    }, maxDurationMs);
  }

  stop(): Promise<RecordingResult | null> {
    if (!this.recording) {
      this.cleanupAudioGraph();
      return Promise.resolve(null);
    }

    this.recording = false;
    const chunks = this.pcmChunks;
    const rate = this.sampleRate;
    const elapsed = Math.max(200, Math.round(performance.now() - this.startedAt));
    this.pcmChunks = [];
    this.cleanupAudioGraph();

    const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
    if (totalLen < 256) {
      return Promise.resolve(null);
    }

    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    const pcm16k = downsampleFloat32(merged, rate, 16000);
    const wavBlob = encodePcmToWav(pcm16k, 16000);
    const { peaks, peakLevel } = extractPeaksFromPcm(pcm16k);
    const durationMs = Math.max(elapsed, Math.round((pcm16k.length / 16000) * 1000));

    return Promise.resolve({
      blob: wavBlob,
      durationMs,
      peaks,
      peakLevel,
    });
  }

  abort(): void {
    this.recording = false;
    this.pcmChunks = [];
    this.cleanupAudioGraph();
  }

  releaseMic(): void {
    this.abort();
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
      this.activeDeviceId = '';
    }
  }

  private cleanupAudioGraph(): void {
    if (this.maxTimerId !== null) {
      clearTimeout(this.maxTimerId);
      this.maxTimerId = null;
    }
    if (this.processorNode) {
      this.processorNode.onaudioprocess = null;
      this.safeDisconnect(this.processorNode, 'recorder:processor');
      this.processorNode = null;
    }
    if (this.sourceNode) {
      this.safeDisconnect(this.sourceNode, 'recorder:source');
      this.sourceNode = null;
    }
    if (this.silentGain) {
      this.safeDisconnect(this.silentGain, 'recorder:gain');
      this.silentGain = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch((err) => logIgnoredError('recorder:closeCtx', err));
      this.audioCtx = null;
    }
  }

  private safeDisconnect(node: AudioNode, context: string): void {
    try {
      node.disconnect();
    } catch (err) {
      logIgnoredError(context, err);
    }
  }
}
