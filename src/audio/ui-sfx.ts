import { logIgnoredError } from '../core/log';

export type UiSfxPreset =
  | 'primary'
  | 'soft'
  | 'tab'
  | 'toggle-on'
  | 'toggle-off'
  | 'cycle'
  | 'record-start'
  | 'record-stop'
  | 'play'
  | 'next'
  | 'back'
  | 'reward'
  | 'mascot'
  | 'star'
  | 'danger'
  | 'select';

export interface ResolvedElementSfx {
  preset: UiSfxPreset;
  stepIndex?: number;
}

export interface UiSfxToneStep {
  type: OscillatorType;
  startHz: number;
  endHz?: number;
  offsetSec: number;
  durSec: number;
  gain: number;
  attackSec?: number;
}

export interface UiSfxRecipe {
  filterHz: number;
  tones: UiSfxToneStep[];
  noiseBurst?: {
    offsetSec: number;
    durSec: number;
    gain: number;
    bandpassHz: number;
  };
}

const VALID_PRESETS = new Set<string>([
  'primary',
  'soft',
  'tab',
  'toggle-on',
  'toggle-off',
  'cycle',
  'record-start',
  'record-stop',
  'play',
  'next',
  'back',
  'reward',
  'mascot',
  'star',
  'danger',
  'select',
]);

/** C Major pentatonic scale steps (Hz) for musical cycling controls (speed / loop / theme). */
const PENTATONIC_CYCLE_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5] as const;

/** Keep tactile UI clicks crisp yet politely tucked below TTS & reward voice callouts. */
const UI_SFX_HEADROOM = 0.28;
const DEDUPE_WINDOW_MS = 35;

export function isUiSfxPreset(value: string): value is UiSfxPreset {
  return VALID_PRESETS.has(value);
}

/**
 * Pure recipe builder for every distinct tactile button sound.
 * All pitches harmonize with the C Major pentatonic palette used in reward-chimes.ts.
 */
export function getUiSfxRecipe(preset: UiSfxPreset, stepIndex = 0): UiSfxRecipe {
  switch (preset) {
    case 'primary':
      // Q-Bounce jelly confirm: buoyant G4 -> C5 marimba pop + soft octave shimmer
      return {
        filterHz: 3400,
        tones: [
          { type: 'sine', startHz: 392.0, endHz: 523.25, offsetSec: 0, durSec: 0.075, gain: 0.85, attackSec: 0.004 },
          { type: 'triangle', startHz: 784.0, endHz: 1046.5, offsetSec: 0.012, durSec: 0.06, gain: 0.24, attackSec: 0.004 },
        ],
      };

    case 'soft':
      // Cream wooden keycap: rounded marimba tap + delicate physical transient
      return {
        filterHz: 2600,
        tones: [
          { type: 'sine', startHz: 460, endHz: 390, offsetSec: 0, durSec: 0.048, gain: 0.65, attackSec: 0.003 },
          { type: 'triangle', startHz: 920, endHz: 760, offsetSec: 0, durSec: 0.026, gain: 0.16, attackSec: 0.002 },
        ],
        noiseBurst: { offsetSec: 0, durSec: 0.008, gain: 0.14, bandpassHz: 2100 },
      };

    case 'tab':
      // Crisp airy glass tock for top navigation & segmented switches
      return {
        filterHz: 3600,
        tones: [
          { type: 'triangle', startHz: 660, endHz: 587.33, offsetSec: 0, durSec: 0.044, gain: 0.56, attackSec: 0.002 },
          { type: 'sine', startHz: 1174.66, endHz: 1046.5, offsetSec: 0.004, durSec: 0.03, gain: 0.15, attackSec: 0.002 },
        ],
      };

    case 'toggle-on':
      // Bright elastic water-drop bubble rising C5 -> G5
      return {
        filterHz: 3800,
        tones: [
          { type: 'sine', startHz: 523.25, endHz: 783.99, offsetSec: 0, durSec: 0.062, gain: 0.72, attackSec: 0.004 },
          { type: 'triangle', startHz: 1046.5, endHz: 1318.51, offsetSec: 0.018, durSec: 0.045, gain: 0.2, attackSec: 0.003 },
        ],
      };

    case 'toggle-off':
      // Cozy soft bubble dropping E5 -> A4
      return {
        filterHz: 2500,
        tones: [
          { type: 'sine', startHz: 659.25, endHz: 440.0, offsetSec: 0, durSec: 0.058, gain: 0.58, attackSec: 0.003 },
        ],
      };

    case 'cycle': {
      // Musical pentatonic stepping marimba (rises subtly as user cycles 0.7x -> 1.3x or 1x -> ∞)
      const safeIdx = Math.abs(Math.floor(stepIndex)) % PENTATONIC_CYCLE_HZ.length;
      const baseHz = PENTATONIC_CYCLE_HZ[safeIdx] ?? 523.25;
      return {
        filterHz: 3500,
        tones: [
          { type: 'sine', startHz: baseHz * 0.96, endHz: baseHz, offsetSec: 0, durSec: 0.055, gain: 0.72, attackSec: 0.003 },
          { type: 'triangle', startHz: baseHz * 2, offsetSec: 0.004, durSec: 0.032, gain: 0.18, attackSec: 0.002 },
        ],
      };
    }

    case 'record-start':
      // Clean studio mic-live cue: crisp rising fifth C5 -> G5 (tight 68ms so it never bleeds into speech)
      return {
        filterHz: 3600,
        tones: [
          { type: 'sine', startHz: 523.25, offsetSec: 0, durSec: 0.032, gain: 0.62, attackSec: 0.003 },
          { type: 'sine', startHz: 783.99, offsetSec: 0.026, durSec: 0.046, gain: 0.74, attackSec: 0.003 },
        ],
      };

    case 'record-stop':
      // Gentle resolving mic-off cue: E5 -> A4
      return {
        filterHz: 2800,
        tones: [
          { type: 'sine', startHz: 659.25, offsetSec: 0, durSec: 0.03, gain: 0.56, attackSec: 0.003 },
          { type: 'sine', startHz: 440.0, offsetSec: 0.026, durSec: 0.048, gain: 0.62, attackSec: 0.003 },
        ],
      };

    case 'play':
      // Ultra-short crystalline transport pluck so target audio stays clean
      return {
        filterHz: 3400,
        tones: [
          { type: 'triangle', startHz: 659.25, endHz: 783.99, offsetSec: 0, durSec: 0.038, gain: 0.48, attackSec: 0.002 },
        ],
      };

    case 'next':
      // Forward optimistic skip chime: D5 -> A5
      return {
        filterHz: 3800,
        tones: [
          { type: 'sine', startHz: 587.33, offsetSec: 0, durSec: 0.038, gain: 0.62, attackSec: 0.003 },
          { type: 'sine', startHz: 880.0, offsetSec: 0.03, durSec: 0.056, gain: 0.74, attackSec: 0.003 },
          { type: 'triangle', startHz: 1760.0, offsetSec: 0.034, durSec: 0.032, gain: 0.14, attackSec: 0.002 },
        ],
      };

    case 'back':
      // Calm, mellow step-back brush: B4 -> F#4
      return {
        filterHz: 2200,
        tones: [
          { type: 'sine', startHz: 493.88, endHz: 369.99, offsetSec: 0, durSec: 0.054, gain: 0.52, attackSec: 0.004 },
        ],
      };

    case 'reward':
      // Joyful golden triad sparkle: E5 -> G5 -> C6 (Duolingo coin / check-in feel)
      return {
        filterHz: 4400,
        tones: [
          { type: 'sine', startHz: 659.25, offsetSec: 0, durSec: 0.055, gain: 0.68, attackSec: 0.003 },
          { type: 'sine', startHz: 783.99, offsetSec: 0.036, durSec: 0.062, gain: 0.76, attackSec: 0.003 },
          { type: 'sine', startHz: 1046.5, offsetSec: 0.072, durSec: 0.11, gain: 0.88, attackSec: 0.004 },
          { type: 'triangle', startHz: 2093.0, offsetSec: 0.076, durSec: 0.075, gain: 0.22, attackSec: 0.003 },
        ],
      };

    case 'mascot':
      // Adorable anime chibi chirp / boing when poking Lolo!
      return {
        filterHz: 4200,
        tones: [
          { type: 'sine', startHz: 680, endHz: 980, offsetSec: 0, durSec: 0.048, gain: 0.74, attackSec: 0.004 },
          { type: 'sine', startHz: 840, endHz: 1240, offsetSec: 0.046, durSec: 0.068, gain: 0.78, attackSec: 0.004 },
          { type: 'triangle', startHz: 1360, endHz: 1860, offsetSec: 0.05, durSec: 0.045, gain: 0.2, attackSec: 0.003 },
        ],
      };

    case 'star':
      // Bright crystal bookmark bell ping: C6 + G6 overtone
      return {
        filterHz: 4600,
        tones: [
          { type: 'sine', startHz: 1046.5, offsetSec: 0, durSec: 0.105, gain: 0.72, attackSec: 0.003 },
          { type: 'triangle', startHz: 1567.98, offsetSec: 0.008, durSec: 0.085, gain: 0.28, attackSec: 0.003 },
        ],
      };

    case 'danger':
      // Soft muted wooden thud for delete / clear / ignore / sign-out
      return {
        filterHz: 1400,
        tones: [
          { type: 'sine', startHz: 235, endHz: 148, offsetSec: 0, durSec: 0.068, gain: 0.72, attackSec: 0.003 },
          { type: 'triangle', startHz: 310, endHz: 195, offsetSec: 0, durSec: 0.036, gain: 0.22, attackSec: 0.002 },
        ],
      };

    case 'select':
      // Tiny papery tick for dropdown triggers & word bubbles
      return {
        filterHz: 3000,
        tones: [
          { type: 'triangle', startHz: 760, endHz: 620, offsetSec: 0, durSec: 0.03, gain: 0.44, attackSec: 0.002 },
        ],
      };
  }
}

const INTERACTIVE_SELECTOR =
  'button, [role="button"], [role="switch"], [role="radio"], [role="tab"], [role="menuitem"], [role="option"], [role="combobox"], [data-sfx]';

function isElementDisabled(el: HTMLElement): boolean {
  if ('disabled' in el && Boolean((el as HTMLButtonElement).disabled)) return true;
  if (el.getAttribute('aria-disabled') === 'true') return true;
  if (el.hasAttribute('data-disabled')) return true;
  return false;
}

function classifyByLabelHint(el: HTMLElement): UiSfxPreset | null {
  const hint = `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''}`.toLowerCase();
  if (!hint.trim()) return null;

  if (/(delete|remove|trash|clear|ignore|sign out|删除|移除|清除|忽略|退出)/.test(hint)) {
    return 'danger';
  }
  if (/(back|close|cancel|dismiss|返回|关闭|取消|退回)/.test(hint)) {
    return 'back';
  }
  if (/(bookmark|star|favorite|master|收藏|掌握)/.test(hint)) {
    return 'star';
  }
  if (/(check-?in|streak|flame|pro|redeem|reward|打卡|积分|兑换|宝箱|升级)/.test(hint)) {
    return 'reward';
  }
  if (/(play|speak|replay|compare|pronounce|听|播放|发音|重听|对比)/.test(hint)) {
    return 'play';
  }
  if (/(next|skip|下一句|下句|继续)/.test(hint)) {
    return 'next';
  }
  if (/(lolo|mascot|洛洛)/.test(hint)) {
    return 'mascot';
  }
  return null;
}

/**
 * Resolves the appropriate tactile sound preset for any clicked element.
 * Explicit `data-sfx` always takes precedence; otherwise deterministic role/class/label rules apply.
 */
export function resolveElementSfx(target: EventTarget | null): ResolvedElementSfx | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest<HTMLElement>(INTERACTIVE_SELECTOR);
  if (!el || isElementDisabled(el)) return null;

  const explicit = el.getAttribute('data-sfx');
  if (explicit === 'none') return null;
  if (explicit && isUiSfxPreset(explicit)) {
    const rawStep = el.getAttribute('data-sfx-step');
    const stepIndex = rawStep !== null && !Number.isNaN(Number(rawStep)) ? Number(rawStep) : undefined;
    return stepIndex !== undefined ? { preset: explicit, stepIndex } : { preset: explicit };
  }

  const role = el.getAttribute('role');
  if (role === 'switch') {
    const isChecked = el.getAttribute('aria-checked') === 'true' || el.getAttribute('data-state') === 'checked';
    return { preset: isChecked ? 'toggle-off' : 'toggle-on' };
  }
  if (role === 'combobox' || role === 'option' || role === 'menuitem') {
    return { preset: 'select' };
  }
  if (role === 'tab' || role === 'radio') {
    return { preset: 'tab' };
  }

  const ariaPressed = el.getAttribute('aria-pressed');
  if (ariaPressed === 'true' || ariaPressed === 'false') {
    return { preset: ariaPressed === 'true' ? 'toggle-off' : 'toggle-on' };
  }

  const cls = el.classList;
  if (cls.contains('q-button-record')) return { preset: 'record-stop' };
  if (cls.contains('q-button-highlight')) return { preset: 'reward' };
  if (cls.contains('q-button')) return { preset: 'primary' };
  if (cls.contains('q-pill')) {
    return { preset: el.getAttribute('data-active') === 'true' ? 'toggle-off' : 'toggle-on' };
  }
  if (el.closest('nav') || el.closest('[role="group"]')) {
    return { preset: 'tab' };
  }

  const labelPreset = classifyByLabelHint(el);
  if (labelPreset) return { preset: labelPreset };

  if (el.getAttribute('aria-haspopup') === 'dialog' || el.getAttribute('aria-haspopup') === 'menu') {
    return { preset: 'select' };
  }
  if (cls.contains('q-button-soft')) return { preset: 'soft' };

  return { preset: 'soft' };
}

/**
 * Ultra-lightweight procedural Web Audio engine for tactile button feedback.
 * Shares a single lazy AudioContext and produces click-free, lowpass-smoothed micro-sounds.
 */
export class UiSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;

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

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    try {
      const length = Math.max(64, Math.floor(ctx.sampleRate * 0.02));
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        const decay = 1 - i / length;
        data[i] = (Math.random() * 2 - 1) * decay;
      }
      this.noiseBuffer = buffer;
      return buffer;
    } catch {
      return null;
    }
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch((err) => logIgnoredError('ui-sfx:resume', err));
    }
  }

  private scheduleRecipe(ctx: AudioContext, recipe: UiSfxRecipe, volume: number): void {
    const now = ctx.currentTime + 0.002;
    const masterGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(recipe.filterHz, now);
    filter.Q.setValueAtTime(0.7, now);

    const scale = volume * UI_SFX_HEADROOM;
    masterGain.gain.setValueAtTime(1.0, now);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    let maxEnd = 0.08;

    for (const tone of recipe.tones) {
      const start = now + tone.offsetSec;
      const end = start + tone.durSec;
      const attack = Math.min(tone.attackSec ?? 0.003, tone.durSec * 0.35);
      if (tone.offsetSec + tone.durSec > maxEnd) {
        maxEnd = tone.offsetSec + tone.durSec;
      }

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = tone.type;
      osc.frequency.setValueAtTime(Math.max(40, tone.startHz), start);
      if (tone.endHz && Math.abs(tone.endHz - tone.startHz) > 0.5) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, tone.endHz), end);
      }

      const peak = Math.max(0.0005, tone.gain * scale);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(gain);
      gain.connect(filter);
      osc.start(start);
      osc.stop(end + 0.015);
    }

    if (recipe.noiseBurst && typeof ctx.createBufferSource === 'function') {
      const noiseBuf = this.getNoiseBuffer(ctx);
      if (noiseBuf) {
        const nb = recipe.noiseBurst;
        const src = ctx.createBufferSource();
        src.buffer = noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(nb.bandpassHz, now + nb.offsetSec);
        bp.Q.setValueAtTime(1.4, now + nb.offsetSec);
        const ng = ctx.createGain();
        const peak = Math.max(0.0004, nb.gain * scale);
        ng.gain.setValueAtTime(peak, now + nb.offsetSec);
        ng.gain.exponentialRampToValueAtTime(0.0001, now + nb.offsetSec + nb.durSec);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(masterGain);
        src.start(now + nb.offsetSec);
        src.stop(now + nb.offsetSec + nb.durSec + 0.01);
      }
    }

    setTimeout(() => {
      try {
        filter.disconnect();
        masterGain.disconnect();
      } catch {
        // Ignore already-disconnected nodes
      }
    }, Math.ceil((maxEnd + 0.08) * 1000));
  }

  play(preset: UiSfxPreset, volume = 0.65, stepIndex = 0): boolean {
    const clampedVol = Math.max(0, Math.min(1, volume));
    if (clampedVol <= 0.001) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    const recipe = getUiSfxRecipe(preset, stepIndex);
    const trigger = () => {
      if (ctx.state === 'running') {
        this.scheduleRecipe(ctx, recipe, clampedVol);
      }
    };

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(trigger)
        .catch((err) => logIgnoredError('ui-sfx:play-resume', err));
    } else {
      trigger();
    }
    return true;
  }

  dispose(): void {
    this.noiseBuffer = null;
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }
}

export const uiSoundEngine = new UiSoundEngine();

export interface UiSoundDelegateConfig {
  enabled: boolean;
  volume: number;
}

/**
 * Attaches a capture-phase document click delegate so every button across an extension page
 * triggers its distinct tactile sound — even if React unmounts the button or flips its state on click.
 */
export function attachUiSoundDelegate(
  getConfig: () => UiSoundDelegateConfig,
  engine: Pick<UiSoundEngine, 'play'> = uiSoundEngine,
  root: Document | HTMLElement = document,
): () => void {
  let lastTriggerMs = -Infinity;

  const handleClickCapture = (event: Event) => {
    const cfg = getConfig();
    if (!cfg.enabled || cfg.volume <= 0.001) return;

    const resolved = resolveElementSfx(event.target);
    if (!resolved) return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - lastTriggerMs < DEDUPE_WINDOW_MS) return;
    lastTriggerMs = now;

    engine.play(resolved.preset, cfg.volume, resolved.stepIndex ?? 0);
  };

  root.addEventListener('click', handleClickCapture, true);
  return () => root.removeEventListener('click', handleClickCapture, true);
}
