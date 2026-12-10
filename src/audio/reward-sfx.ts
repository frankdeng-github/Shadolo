import type { RewardEvaluation } from '../core/rewards';

interface ChimeNote {
  hz: number;
  offsetSec: number;
  durSec: number;
  gain: number;
}

interface ActiveVoiceGroup {
  masterGain: GainNode;
  oscillators: OscillatorNode[];
  cleanupTimer: ReturnType<typeof setTimeout> | null;
}

const NOTE_C5 = 523.25;
const NOTE_E5 = 659.25;
const NOTE_G5 = 783.99;
const NOTE_B5 = 987.77;
const NOTE_C6 = 1046.5;
const NOTE_E6 = 1318.51;

const MASTER_HEADROOM = 0.24;
const STOP_FADE_SEC = 0.025;

export function shiftFrequencyBySemitones(baseHz: number, semitones: number): number {
  if (!semitones) return baseHz;
  return baseHz * Math.pow(2, semitones / 12);
}

/**
 * Zero-asset Web Audio synthesizer for Shadolo's Acoustic Studio reward chimes.
 * Uses a sine fundamental + damped triangle octave overtone through a 2.6 kHz lowpass filter
 * for a warm marimba/electric-piano timbre that never competes with spoken speech.
 */
export class RewardSoundEngine {
  private ctx: AudioContext | null = null;
  private activeGroups = new Set<ActiveVoiceGroup>();
  private previewTimers: ReturnType<typeof setTimeout>[] = [];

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

  private playNotes(notes: ChimeNote[], volume: number, semitoneShift = 0): boolean {
    const clampedVol = Math.max(0, Math.min(1, volume));
    if (clampedVol <= 0.001 || notes.length === 0) return false;

    const ctx = this.ensureContext();
    if (!ctx) return false;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime + 0.006;
    const masterGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2600, now);
    filter.Q.setValueAtTime(0.7, now);

    const peakMaster = clampedVol * MASTER_HEADROOM;
    masterGain.gain.setValueAtTime(peakMaster, now);

    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    const oscillators: OscillatorNode[] = [];
    let maxEndOffset = 0;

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
      fundGain.gain.linearRampToValueAtTime(note.gain, start + 0.008);
      fundGain.gain.exponentialRampToValueAtTime(0.0001, end);
      fundOsc.connect(fundGain);
      fundGain.connect(filter);
      fundOsc.start(start);
      fundOsc.stop(end + 0.02);
      oscillators.push(fundOsc);

      // Soft wooden/bell octave overtone that decays faster than fundamental
      const overOsc = ctx.createOscillator();
      const overGain = ctx.createGain();
      overOsc.type = 'triangle';
      overOsc.frequency.setValueAtTime(freq * 2, start);
      const overEnd = start + note.durSec * 0.55;
      overGain.gain.setValueAtTime(0.0001, start);
      overGain.gain.linearRampToValueAtTime(note.gain * 0.16, start + 0.006);
      overGain.gain.exponentialRampToValueAtTime(0.0001, overEnd);
      overOsc.connect(overGain);
      overGain.connect(filter);
      overOsc.start(start);
      overOsc.stop(overEnd + 0.02);
      oscillators.push(overOsc);
    }

    const group: ActiveVoiceGroup = {
      masterGain,
      oscillators,
      cleanupTimer: null,
    };
    this.activeGroups.add(group);

    group.cleanupTimer = setTimeout(() => {
      this.activeGroups.delete(group);
      try {
        filter.disconnect();
        masterGain.disconnect();
      } catch {
        // Ignore already-disconnected nodes
      }
    }, Math.ceil((maxEndOffset + 0.08) * 1000));

    return true;
  }

  /**
   * Play tiered reward chime with optional combo pitch escalation.
   * Returns true if a positive chime was triggered (false for retry / muted).
   */
  playTier(evaluation: RewardEvaluation, volume: number): boolean {
    if (evaluation.tier === 'retry') return false;
    this.stop();

    const shift = evaluation.semitoneShift;
    switch (evaluation.tier) {
      case 'good':
        return this.playNotes(
          [{ hz: NOTE_C5, offsetSec: 0, durSec: 0.17, gain: 0.9 }],
          volume,
          shift,
        );
      case 'great':
        return this.playNotes(
          [
            { hz: NOTE_C5, offsetSec: 0, durSec: 0.15, gain: 0.84 },
            { hz: NOTE_E5, offsetSec: 0.068, durSec: 0.21, gain: 1.0 },
          ],
          volume,
          shift,
        );
      case 'awesome':
        return this.playNotes(
          [
            { hz: NOTE_C5, offsetSec: 0, durSec: 0.15, gain: 0.78 },
            { hz: NOTE_E5, offsetSec: 0.056, durSec: 0.17, gain: 0.9 },
            { hz: NOTE_G5, offsetSec: 0.112, durSec: 0.24, gain: 1.0 },
          ],
          volume,
          shift,
        );
      case 'perfect': {
        const notes: ChimeNote[] = [
          { hz: NOTE_C5, offsetSec: 0, durSec: 0.17, gain: 0.76 },
          { hz: NOTE_E5, offsetSec: 0.052, durSec: 0.19, gain: 0.85 },
          { hz: NOTE_G5, offsetSec: 0.104, durSec: 0.23, gain: 0.94 },
          { hz: NOTE_C6, offsetSec: 0.156, durSec: 0.29, gain: 1.0 },
        ];
        if (evaluation.isFlawless) {
          notes.push({ hz: NOTE_E6, offsetSec: 0.205, durSec: 0.25, gain: 0.52 });
        }
        return this.playNotes(notes, volume, shift);
      }
    }
  }

  /**
   * Subtle two-note unlock chime when a mistake word graduates after 2x consecutive matches.
   */
  playGraduated(volume: number): boolean {
    return this.playNotes(
      [
        { hz: NOTE_G5, offsetSec: 0, durSec: 0.14, gain: 0.65 },
        { hz: NOTE_C6, offsetSec: 0.072, durSec: 0.21, gain: 0.82 },
      ],
      volume,
      0,
    );
  }

  /**
   * Warm studio resolution chord when completing the final sentence in a session.
   */
  playSessionComplete(volume: number): boolean {
    this.stop();
    return this.playNotes(
      [
        { hz: NOTE_C5, offsetSec: 0, durSec: 0.22, gain: 0.74 },
        { hz: NOTE_E5, offsetSec: 0.065, durSec: 0.24, gain: 0.82 },
        { hz: NOTE_G5, offsetSec: 0.13, durSec: 0.27, gain: 0.9 },
        { hz: NOTE_B5, offsetSec: 0.195, durSec: 0.28, gain: 0.8 },
        { hz: NOTE_C6, offsetSec: 0.26, durSec: 0.36, gain: 1.0 },
      ],
      volume,
      0,
    );
  }

  /**
   * Audition all 4 positive tiers in Settings (Good -> Great -> Awesome -> Perfect).
   */
  previewLadder(volume: number): void {
    this.stop();
    const steps: Array<{ delayMs: number; evalData: RewardEvaluation }> = [
      {
        delayMs: 0,
        evalData: {
          tier: 'good',
          score: 65,
          isFlawless: false,
          comboStreak: 1,
          semitoneShift: 0,
          isMilestone: false,
          particleCount: 0,
        },
      },
      {
        delayMs: 360,
        evalData: {
          tier: 'great',
          score: 76,
          isFlawless: false,
          comboStreak: 2,
          semitoneShift: 1,
          isMilestone: false,
          particleCount: 0,
        },
      },
      {
        delayMs: 780,
        evalData: {
          tier: 'awesome',
          score: 86,
          isFlawless: false,
          comboStreak: 3,
          semitoneShift: 2,
          isMilestone: true,
          particleCount: 8,
        },
      },
      {
        delayMs: 1260,
        evalData: {
          tier: 'perfect',
          score: 100,
          isFlawless: true,
          comboStreak: 4,
          semitoneShift: 3,
          isMilestone: false,
          particleCount: 14,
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

  /**
   * Immediately duck and stop all active chimes (25ms click-free fade) so speech playback is never obstructed.
   */
  stop(): void {
    for (const timer of this.previewTimers) {
      clearTimeout(timer);
    }
    this.previewTimers = [];

    const ctx = this.ctx;
    const now = ctx && ctx.state !== 'closed' ? ctx.currentTime : 0;

    for (const group of this.activeGroups) {
      if (group.cleanupTimer) {
        clearTimeout(group.cleanupTimer);
        group.cleanupTimer = null;
      }
      try {
        if (ctx && ctx.state !== 'closed') {
          group.masterGain.gain.cancelScheduledValues(now);
          group.masterGain.gain.setValueAtTime(Math.max(0.0001, group.masterGain.gain.value), now);
          group.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + STOP_FADE_SEC);
          for (const osc of group.oscillators) {
            try {
              osc.stop(now + STOP_FADE_SEC + 0.005);
            } catch {
              // Oscillator may already have stopped
            }
          }
        }
      } catch {
        // Ignore teardown races
      }
    }
    this.activeGroups.clear();
  }

  dispose(): void {
    this.stop();
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }
}
