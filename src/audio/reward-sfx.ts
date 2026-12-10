import type { RewardEvaluation, RewardVoiceClip } from '../core/rewards';
import { logIgnoredError } from '../core/log';

interface ChimeNote {
  hz: number;
  offsetSec: number;
  durSec: number;
  gain: number;
}

interface ActiveVoiceGroup {
  masterGain: GainNode;
  sources: AudioScheduledSourceNode[];
  cleanupTimer: ReturnType<typeof setTimeout> | null;
}

const NOTE_C5 = 523.25;
const NOTE_E5 = 659.25;
const NOTE_G5 = 783.99;
const NOTE_B5 = 987.77;
const NOTE_C6 = 1046.5;
const NOTE_E6 = 1318.51;

const CHIME_HEADROOM = 0.5;
const VOICE_HEADROOM = 0.92;
const STOP_FADE_SEC = 0.025;

const ALL_VOICE_CLIPS: RewardVoiceClip[] = [
  'good',
  'great',
  'awesome',
  'perfect',
  'unbelievable',
];

const VOICE_FALLBACK_TEXT: Record<RewardVoiceClip, string> = {
  good: 'Good!',
  great: 'Great!',
  awesome: 'Awesome!',
  perfect: 'Perfect!',
  unbelievable: 'Unbelievable!',
};

export function shiftFrequencyBySemitones(baseHz: number, semitones: number): number {
  if (!semitones) return baseHz;
  return baseHz * Math.pow(2, semitones / 12);
}

function resolveSfxUrl(clip: RewardVoiceClip): string {
  const rel = `/sfx/${clip}.mp3`;
  if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    return chrome.runtime.getURL(rel);
  }
  return rel;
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
    if (this.ctx && this.ctx.state !== 'closed') {
      return this.ctx;
    }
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

      // Fundamental sine body
      const fundOsc = ctx.createOscillator();
      const fundGain = ctx.createGain();
      fundOsc.type = 'sine';
      fundOsc.frequency.setValueAtTime(freq, start);
      fundGain.gain.setValueAtTime(0.0001, start);
      fundGain.gain.linearRampToValueAtTime(note.gain * chimeGainScale, start + 0.008);
      fundGain.gain.exponentialRampToValueAtTime(0.0001, end);
      fundOsc.connect(fundGain);
      fundGain.connect(filter);
      fundOsc.start(start);
      fundOsc.stop(end + 0.02);
      sources.push(fundOsc);

      // Crisp bell overtone
      const overOsc = ctx.createOscillator();
      const overGain = ctx.createGain();
      overOsc.type = 'triangle';
      overOsc.frequency.setValueAtTime(freq * 2, start);
      const overEnd = start + note.durSec * 0.55;
      overGain.gain.setValueAtTime(0.0001, start);
      overGain.gain.linearRampToValueAtTime(note.gain * chimeGainScale * 0.2, start + 0.006);
      overGain.gain.exponentialRampToValueAtTime(0.0001, overEnd);
      overOsc.connect(overGain);
      overGain.connect(filter);
      overOsc.start(start);
      overOsc.stop(overEnd + 0.02);
      sources.push(overOsc);
    }

    // Layer decoded neural voice callout cleanly right after initial bell attack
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
      if (voiceEndOffset > maxEndOffset) {
        maxEndOffset = voiceEndOffset;
      }
    }

    const group: ActiveVoiceGroup = {
      masterGain,
      sources,
      cleanupTimer: null,
    };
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
          const cleanup = () => {
            this.activeHtmlAudio.delete(audio);
          };
          audio.addEventListener('ended', cleanup, { once: true });
          audio.addEventListener('error', () => {
            cleanup();
            this.speakFallbackUtterance(clip, volume, seq);
          }, { once: true });
          void audio.play().catch(() => {
            cleanup();
            this.speakFallbackUtterance(clip, volume, seq);
          });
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
      const timer = setTimeout(startVoice, delayMs);
      this.voiceDelayTimers.push(timer);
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

    if (voiceClip && !cachedVoice) {
      // Trigger preload for next attempt and play via HTMLAudioElement right away so zero delay!
      void this.loadVoiceBuffer(voiceClip);
    }

    if (!ctx) {
      if (voiceClip) {
        this.playHtmlVoiceFallback(voiceClip, clampedVol, Math.round(voiceOffsetSec * 1000), seq);
      }
      return true;
    }

    const triggerWebAudio = () => {
      if (seq !== this.playSeq) return;
      if (ctx.state === 'running') {
        this.scheduleChimeAndVoice(
          ctx,
          notes,
          clampedVol,
          semitoneShift,
          cachedVoice,
          voiceOffsetSec,
        );
        if (voiceClip && !cachedVoice) {
          this.playHtmlVoiceFallback(voiceClip, clampedVol, Math.round(voiceOffsetSec * 1000), seq);
        }
      } else if (voiceClip) {
        // If Chrome kept AudioContext suspended (e.g. non-gesture callback), still play voice!
        this.playHtmlVoiceFallback(voiceClip, clampedVol, 0, seq);
      }
    };

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(triggerWebAudio)
        .catch(() => {
          if (voiceClip) {
            this.playHtmlVoiceFallback(voiceClip, clampedVol, 0, seq);
          }
        });
    } else {
      triggerWebAudio();
    }

    return true;
  }

  /**
   * Play tiered reward chime + spoken neural voice callout ("Good!" / "Great!" / "Awesome!" / "Perfect!" / "Unbelievable!").
   * Returns true if positive reward audio was triggered (false for retry / muted).
   */
  playTier(evaluation: RewardEvaluation, volume: number): boolean {
    if (evaluation.tier === 'retry') return false;
    this.stop();

    const shift = evaluation.semitoneShift;
    const voice = evaluation.voiceClip;

    switch (evaluation.tier) {
      case 'good':
        return this.playNotesWithOptionalVoice(
          [{ hz: NOTE_C5, offsetSec: 0, durSec: 0.19, gain: 0.9 }],
          volume,
          shift,
          voice,
          0.07,
        );
      case 'great':
        return this.playNotesWithOptionalVoice(
          [
            { hz: NOTE_C5, offsetSec: 0, durSec: 0.16, gain: 0.85 },
            { hz: NOTE_E5, offsetSec: 0.068, durSec: 0.22, gain: 1.0 },
          ],
          volume,
          shift,
          voice,
          0.08,
        );
      case 'awesome':
        return this.playNotesWithOptionalVoice(
          [
            { hz: NOTE_C5, offsetSec: 0, durSec: 0.16, gain: 0.8 },
            { hz: NOTE_E5, offsetSec: 0.056, durSec: 0.18, gain: 0.9 },
            { hz: NOTE_G5, offsetSec: 0.112, durSec: 0.25, gain: 1.0 },
          ],
          volume,
          shift,
          voice,
          0.09,
        );
      case 'perfect': {
        const notes: ChimeNote[] = [
          { hz: NOTE_C5, offsetSec: 0, durSec: 0.17, gain: 0.78 },
          { hz: NOTE_E5, offsetSec: 0.052, durSec: 0.19, gain: 0.86 },
          { hz: NOTE_G5, offsetSec: 0.104, durSec: 0.23, gain: 0.94 },
          { hz: NOTE_C6, offsetSec: 0.156, durSec: 0.3, gain: 1.0 },
        ];
        if (evaluation.isFlawless || voice === 'unbelievable') {
          notes.push({ hz: NOTE_E6, offsetSec: 0.205, durSec: 0.26, gain: 0.56 });
        }
        return this.playNotesWithOptionalVoice(notes, volume, shift, voice, 0.1);
      }
    }
  }

  /**
   * Subtle two-note unlock chime when a mistake word graduates after 2x consecutive matches.
   */
  playGraduated(volume: number): boolean {
    return this.playNotesWithOptionalVoice(
      [
        { hz: NOTE_G5, offsetSec: 0, durSec: 0.15, gain: 0.68 },
        { hz: NOTE_C6, offsetSec: 0.072, durSec: 0.22, gain: 0.85 },
      ],
      volume,
      0,
      null,
    );
  }

  /**
   * Warm studio resolution chord when completing the final sentence in a session.
   */
  playSessionComplete(volume: number): boolean {
    this.stop();
    return this.playNotesWithOptionalVoice(
      [
        { hz: NOTE_C5, offsetSec: 0, durSec: 0.22, gain: 0.75 },
        { hz: NOTE_E5, offsetSec: 0.065, durSec: 0.24, gain: 0.84 },
        { hz: NOTE_G5, offsetSec: 0.13, durSec: 0.28, gain: 0.92 },
        { hz: NOTE_B5, offsetSec: 0.195, durSec: 0.28, gain: 0.82 },
        { hz: NOTE_C6, offsetSec: 0.26, durSec: 0.36, gain: 1.0 },
      ],
      volume,
      0,
      null,
    );
  }

  /**
   * Audition all 5 tiers in Settings (Good! -> Great! -> Awesome! -> Perfect! -> Unbelievable!).
   */
  previewLadder(volume: number): void {
    this.unlock();
    this.stop();
    const steps: Array<{ delayMs: number; evalData: RewardEvaluation }> = [
      {
        delayMs: 0,
        evalData: {
          tier: 'good',
          voiceClip: 'good',
          score: 65,
          isFlawless: false,
          comboStreak: 1,
          semitoneShift: 0,
          isMilestone: false,
          particleCount: 0,
        },
      },
      {
        delayMs: 820,
        evalData: {
          tier: 'great',
          voiceClip: 'great',
          score: 76,
          isFlawless: false,
          comboStreak: 2,
          semitoneShift: 1,
          isMilestone: false,
          particleCount: 6,
        },
      },
      {
        delayMs: 1680,
        evalData: {
          tier: 'awesome',
          voiceClip: 'awesome',
          score: 86,
          isFlawless: false,
          comboStreak: 3,
          semitoneShift: 2,
          isMilestone: true,
          particleCount: 10,
        },
      },
      {
        delayMs: 2620,
        evalData: {
          tier: 'perfect',
          voiceClip: 'perfect',
          score: 95,
          isFlawless: false,
          comboStreak: 4,
          semitoneShift: 3,
          isMilestone: false,
          particleCount: 16,
        },
      },
      {
        delayMs: 3600,
        evalData: {
          tier: 'perfect',
          voiceClip: 'unbelievable',
          score: 100,
          isFlawless: true,
          comboStreak: 5,
          semitoneShift: 4,
          isMilestone: true,
          particleCount: 16,
        },
      },
    ];

    for (const step of steps) {
      const timer = setTimeout(() => {
        this.playTier(step.evalData, volume);
      }, step.delayMs);
      this.previewTimers.push(timer);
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

  /**
   * Immediately duck and stop all active chimes & voice clips (25ms click-free fade)
   * so reference speech or user recording playback is never obstructed.
   */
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
