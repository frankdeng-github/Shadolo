import type { RewardEvaluation, RewardVoiceClip } from '../core/rewards';
import { logIgnoredError } from '../core/log';
import {
  ALL_VOICE_CLIPS,
  getTierChimeSpec,
  GRADUATED_CHIME_NOTES,
  REWARD_PREVIEW_LADDER,
  SESSION_COMPLETE_NOTES,
  shiftFrequencyBySemitones,
  VOICE_FALLBACK_TEXT,
  type ChimeNote,
} from './reward-chimes';

export { shiftFrequencyBySemitones };

interface ActiveVoiceGroup {
  masterGain: GainNode;
  sources: AudioScheduledSourceNode[];
  cleanupTimer: ReturnType<typeof setTimeout> | null;
}

const CHIME_HEADROOM = 0.5;
const VOICE_HEADROOM = 0.92;
const STOP_FADE_SEC = 0.025;

function resolveSfxUrl(clip: RewardVoiceClip): string {
  const rel = `/sfx/${clip}.mp3`;
  if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    return chrome.runtime.getURL(rel);
  }
  return rel;
}

function scheduleOscillatorVoice(
  ctx: AudioContext,
  destination: AudioNode,
  params: {
    type: OscillatorType;
    freq: number;
    start: number;
    end: number;
    attackSec: number;
    peakGain: number;
  },
): OscillatorNode {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = params.type;
  osc.frequency.setValueAtTime(params.freq, params.start);
  gain.gain.setValueAtTime(0.0001, params.start);
  gain.gain.linearRampToValueAtTime(params.peakGain, params.start + params.attackSec);
  gain.gain.exponentialRampToValueAtTime(0.0001, params.end);
  osc.connect(gain);
  gain.connect(destination);
  osc.start(params.start);
  osc.stop(params.end + 0.02);
  return osc;
}

/**
 * Acoustic Studio reward audio engine combining:
 * 1) Short lowpass-filtered Web Audio harmonic chimes with combo pitch escalation
 * 2) Zero-latency bundled neural voice callouts ("Good!", "Great!", "Awesome!", "Perfect!", "Unbelievable!")
 * Both channels share click-free 25ms ducking on stop() so reference audio is never obstructed.
 */
export class RewardSoundEngine {
  private ctx: AudioContext | null = null;
  private activeGroups = new Set<ActiveVoiceGroup>();
  private activeHtmlAudio = new Set<HTMLAudioElement>();
  private previewTimers: ReturnType<typeof setTimeout>[] = [];
  private voiceDelayTimers: ReturnType<typeof setTimeout>[] = [];
  private bufferCache = new Map<RewardVoiceClip, AudioBuffer>();
  private bufferPromises = new Map<RewardVoiceClip, Promise<AudioBuffer | null>>();
  private preloaded = false;
  private playSeq = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx && this.ctx.state !== 'closed') return this.ctx;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      this.ctx = new AudioCtx();
      return this.ctx;
    } catch {
      return null;
    }
  }

  /**
   * Call inside any user gesture (pointerdown / keydown / button click) so Chrome unlocks
   * the Side Panel AudioContext before async silence-finalize callbacks trigger rewards.
   */
  unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch((err) => logIgnoredError('reward-sfx:resume', err));
    }
    if (!this.preloaded && typeof fetch === 'function') {
      this.preloaded = true;
      for (const clip of ALL_VOICE_CLIPS) {
        void this.loadVoiceBuffer(clip);
      }
    }
  }

  private async loadVoiceBuffer(clip: RewardVoiceClip): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(clip);
    if (cached) return cached;

    const inflight = this.bufferPromises.get(clip);
    if (inflight) return inflight;

    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        const ctx = this.ensureContext();
        if (!ctx || typeof fetch !== 'function') return null;
        const resp = await fetch(resolveSfxUrl(clip));
        if (!resp.ok) return null;
        const arr = await resp.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr.slice(0));
        this.bufferCache.set(clip, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.bufferPromises.delete(clip);
      }
    })();

    this.bufferPromises.set(clip, promise);
    return promise;
  }

  private scheduleChimeAndVoice(
    ctx: AudioContext,
    notes: ChimeNote[],
    volume: number,
    semitoneShift: number,
    voiceBuffer: AudioBuffer | null,
    voiceOffsetSec: number,
  ): void {
    const now = ctx.currentTime + 0.008;
    const masterGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3200, now);
    filter.Q.setValueAtTime(0.65, now);

    masterGain.gain.setValueAtTime(1.0, now);
    masterGain.connect(ctx.destination);
    filter.connect(masterGain);

    const sources: AudioScheduledSourceNode[] = [];
    let maxEndOffset = 0;
    const chimeGainScale = volume * CHIME_HEADROOM;

    for (const note of notes) {
      const freq = shiftFrequencyBySemitones(note.hz, semitoneShift);
      const start = now + note.offsetSec;
      const end = start + note.durSec;
      if (note.offsetSec + note.durSec > maxEndOffset) {
        maxEndOffset = note.offsetSec + note.durSec;
      }

      sources.push(
        scheduleOscillatorVoice(ctx, filter, {
          type: 'sine',
          freq,
          start,
          end,
          attackSec: 0.008,
          peakGain: note.gain * chimeGainScale,
        }),
        scheduleOscillatorVoice(ctx, filter, {
          type: 'triangle',
          freq: freq * 2,
          start,
          end: start + note.durSec * 0.55,
          attackSec: 0.006,
          peakGain: note.gain * chimeGainScale * 0.2,
        }),
      );
    }

    if (voiceBuffer) {
      const voiceSrc = ctx.createBufferSource();
      const voiceGain = ctx.createGain();
      voiceSrc.buffer = voiceBuffer;
      voiceGain.gain.setValueAtTime(Math.min(1, volume * VOICE_HEADROOM), now + voiceOffsetSec);
      voiceSrc.connect(voiceGain);
      voiceGain.connect(masterGain);
      voiceSrc.start(now + voiceOffsetSec);
      sources.push(voiceSrc);
      const voiceEndOffset = voiceOffsetSec + voiceBuffer.duration;
      if (voiceEndOffset > maxEndOffset) maxEndOffset = voiceEndOffset;
    }

    const group: ActiveVoiceGroup = { masterGain, sources, cleanupTimer: null };
    this.activeGroups.add(group);
    group.cleanupTimer = setTimeout(() => {
      this.activeGroups.delete(group);
      try {
        filter.disconnect();
        masterGain.disconnect();
      } catch (err) {
        logIgnoredError('reward-sfx:disconnect', err);
      }
    }, Math.ceil((maxEndOffset + 0.12) * 1000));
  }

  private playHtmlVoiceFallback(
    clip: RewardVoiceClip,
    volume: number,
    delayMs: number,
    seq: number,
  ): void {
    const startVoice = () => {
      if (seq !== this.playSeq) return;
      if (typeof Audio !== 'undefined') {
        try {
          const audio = new Audio(resolveSfxUrl(clip));
          audio.volume = Math.max(0.05, Math.min(1, volume * VOICE_HEADROOM));
          this.activeHtmlAudio.add(audio);
          const cleanup = () => this.activeHtmlAudio.delete(audio);
          const fallback = () => {
            cleanup();
            this.speakFallbackUtterance(clip, volume, seq);
          };
          audio.addEventListener('ended', cleanup, { once: true });
          audio.addEventListener('error', fallback, { once: true });
          void audio.play().catch(fallback);
          return;
        } catch (err) {
          logIgnoredError('reward-sfx:html-audio', err);
        }
      }
      this.speakFallbackUtterance(clip, volume, seq);
    };

    if (delayMs <= 0) {
      startVoice();
    } else {
      this.voiceDelayTimers.push(setTimeout(startVoice, delayMs));
    }
  }

  private speakFallbackUtterance(clip: RewardVoiceClip, volume: number, seq: number): void {
    if (seq !== this.playSeq) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const utter = new SpeechSynthesisUtterance(VOICE_FALLBACK_TEXT[clip]);
      utter.lang = 'en-US';
      utter.rate = 1.1;
      utter.pitch = clip === 'unbelievable' ? 1.18 : clip === 'perfect' ? 1.14 : 1.06;
      utter.volume = Math.max(0.1, Math.min(1, volume));
      window.speechSynthesis.speak(utter);
    } catch (err) {
      logIgnoredError('reward-sfx:speech-synthesis', err);
    }
  }

  private playNotesWithOptionalVoice(
    notes: ChimeNote[],
    volume: number,
    semitoneShift = 0,
    voiceClip: RewardVoiceClip | null = null,
    voiceOffsetSec = 0.08,
  ): boolean {
    const clampedVol = Math.max(0, Math.min(1, volume));
    if (clampedVol <= 0.001 || (notes.length === 0 && !voiceClip)) return false;

    const seq = ++this.playSeq;
    const ctx = this.ensureContext();
    const cachedVoice = voiceClip ? (this.bufferCache.get(voiceClip) ?? null) : null;
    if (voiceClip && !cachedVoice) void this.loadVoiceBuffer(voiceClip);

    if (!ctx) {
      if (voiceClip) {
        this.playHtmlVoiceFallback(voiceClip, clampedVol, Math.round(voiceOffsetSec * 1000), seq);
      }
      return true;
    }

    const triggerWebAudio = () => {
      if (seq !== this.playSeq) return;
      if (ctx.state === 'running') {
        this.scheduleChimeAndVoice(ctx, notes, clampedVol, semitoneShift, cachedVoice, voiceOffsetSec);
        if (voiceClip && !cachedVoice) {
          this.playHtmlVoiceFallback(voiceClip, clampedVol, Math.round(voiceOffsetSec * 1000), seq);
        }
      } else if (voiceClip) {
        this.playHtmlVoiceFallback(voiceClip, clampedVol, 0, seq);
      }
    };

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(triggerWebAudio)
        .catch(() => {
          if (voiceClip) this.playHtmlVoiceFallback(voiceClip, clampedVol, 0, seq);
        });
    } else {
      triggerWebAudio();
    }

    return true;
  }

  playTier(evaluation: RewardEvaluation, volume: number): boolean {
    const spec = getTierChimeSpec(evaluation);
    if (!spec) return false;
    this.stop();
    return this.playNotesWithOptionalVoice(
      spec.notes,
      volume,
      evaluation.semitoneShift,
      evaluation.voiceClip,
      spec.voiceOffsetSec,
    );
  }

  playGraduated(volume: number): boolean {
    return this.playNotesWithOptionalVoice(GRADUATED_CHIME_NOTES, volume, 0, null);
  }

  playSessionComplete(volume: number): boolean {
    this.stop();
    return this.playNotesWithOptionalVoice(SESSION_COMPLETE_NOTES, volume, 0, null);
  }

  previewLadder(volume: number): void {
    this.unlock();
    this.stop();
    for (const step of REWARD_PREVIEW_LADDER) {
      this.previewTimers.push(setTimeout(() => this.playTier(step.evalData, volume), step.delayMs));
    }
  }

  private clearScheduledTimers(): void {
    for (const timer of this.previewTimers) clearTimeout(timer);
    this.previewTimers = [];
    for (const timer of this.voiceDelayTimers) clearTimeout(timer);
    this.voiceDelayTimers = [];
  }

  private stopHtmlAudioElements(): void {
    for (const audio of this.activeHtmlAudio) {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch (err) {
        logIgnoredError('reward-sfx:stop-html', err);
      }
    }
    this.activeHtmlAudio.clear();
  }

  private fadeOutWebAudioGroup(group: ActiveVoiceGroup, ctx: AudioContext | null, now: number): void {
    if (group.cleanupTimer) {
      clearTimeout(group.cleanupTimer);
      group.cleanupTimer = null;
    }
    if (!ctx || ctx.state === 'closed') return;
    try {
      group.masterGain.gain.cancelScheduledValues(now);
      group.masterGain.gain.setValueAtTime(Math.max(0.0001, group.masterGain.gain.value), now);
      group.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + STOP_FADE_SEC);
      for (const src of group.sources) {
        try {
          src.stop(now + STOP_FADE_SEC + 0.005);
        } catch (err) {
          logIgnoredError('reward-sfx:stop-source', err);
        }
      }
    } catch (err) {
      logIgnoredError('reward-sfx:fade-group', err);
    }
  }

  stop(): void {
    this.playSeq++;
    this.clearScheduledTimers();
    this.stopHtmlAudioElements();

    const ctx = this.ctx;
    const now = ctx && ctx.state !== 'closed' ? ctx.currentTime : 0;
    for (const group of this.activeGroups) {
      this.fadeOutWebAudioGroup(group, ctx, now);
    }
    this.activeGroups.clear();
  }

  dispose(): void {
    this.stop();
    this.bufferCache.clear();
    this.bufferPromises.clear();
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }
}
