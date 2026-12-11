import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  attachUiSoundDelegate,
  getUiSfxRecipe,
  resolveElementSfx,
  UiSoundEngine,
  type UiSfxPreset,
} from '../src/audio/ui-sfx';

const ALL_PRESETS: UiSfxPreset[] = [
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
];

function createMockAudioContext() {
  const scheduledFreqs: Array<{ type: OscillatorType; startHz: number; endHz?: number }> = [];
  const createGain = () => ({
    gain: {
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
    disconnect: vi.fn(),
  });
  const createBiquadFilter = () => ({
    type: 'lowpass',
    frequency: { setValueAtTime: vi.fn() },
    Q: { setValueAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  });
  const createOscillator = () => {
    const record: { type: OscillatorType; startHz: number; endHz?: number } = {
      type: 'sine',
      startHz: 0,
    };
    const osc = {
      get type() {
        return record.type;
      },
      set type(v: OscillatorType) {
        record.type = v;
      },
      frequency: {
        setValueAtTime: vi.fn((hz: number) => {
          record.startHz = hz;
        }),
        exponentialRampToValueAtTime: vi.fn((hz: number) => {
          record.endHz = hz;
        }),
      },
      connect: vi.fn(),
      start: vi.fn(() => {
        scheduledFreqs.push({ ...record });
      }),
      stop: vi.fn(),
    };
    return osc;
  };
  const createBufferSource = () => ({
    buffer: null as AudioBuffer | null,
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  });
  const createBuffer = (_ch: number, len: number, sr: number) => ({
    sampleRate: sr,
    length: len,
    getChannelData: () => new Float32Array(len),
  });

  const ctx = {
    state: 'running' as AudioContextState,
    currentTime: 0,
    sampleRate: 48000,
    destination: {},
    resume: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
    createGain,
    createBiquadFilter,
    createOscillator,
    createBufferSource,
    createBuffer,
  };

  return { ctx, scheduledFreqs };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('UI button sound recipes', () => {
  it('defines distinct acoustic signatures across button categories', () => {
    const signatures = new Set<string>();
    for (const preset of ALL_PRESETS) {
      const recipe = getUiSfxRecipe(preset);
      expect(recipe.tones.length).toBeGreaterThan(0);
      expect(recipe.filterHz).toBeGreaterThanOrEqual(1000);
      const sig = JSON.stringify({
        filterHz: recipe.filterHz,
        tones: recipe.tones.map((t) => [t.type, t.startHz, t.endHz ?? null, t.offsetSec]),
        noise: Boolean(recipe.noiseBurst),
      });
      signatures.add(sig);
    }
    expect(signatures.size).toBe(ALL_PRESETS.length);
  });

  it('steps cycle pitch upward along the pentatonic scale by stepIndex', () => {
    const step0 = getUiSfxRecipe('cycle', 0).tones[0]!.endHz!;
    const step1 = getUiSfxRecipe('cycle', 1).tones[0]!.endHz!;
    const step2 = getUiSfxRecipe('cycle', 2).tones[0]!.endHz!;
    const step3 = getUiSfxRecipe('cycle', 3).tones[0]!.endHz!;
    expect(step0).toBeLessThan(step1);
    expect(step1).toBeLessThan(step2);
    expect(step2).toBeLessThan(step3);
  });
});

describe('resolveElementSfx', () => {
  it('honors explicit data-sfx presets, step indices, and opt-out none', () => {
    const mascotBtn = document.createElement('button');
    mascotBtn.setAttribute('data-sfx', 'mascot');
    const icon = document.createElement('span');
    mascotBtn.appendChild(icon);

    const cycleBtn = document.createElement('button');
    cycleBtn.setAttribute('data-sfx', 'cycle');
    cycleBtn.setAttribute('data-sfx-step', '3');

    const mutedBtn = document.createElement('button');
    mutedBtn.setAttribute('data-sfx', 'none');

    expect(resolveElementSfx(icon)).toEqual({ preset: 'mascot' });
    expect(resolveElementSfx(cycleBtn)).toEqual({ preset: 'cycle', stepIndex: 3 });
    expect(resolveElementSfx(mutedBtn)).toBeNull();
  });

  it('classifies buttons by role, state, design class, and label hints', () => {
    const primary = document.createElement('button');
    primary.className = 'q-button';
    expect(resolveElementSfx(primary)).toEqual({ preset: 'primary' });

    const highlight = document.createElement('button');
    highlight.className = 'q-button-highlight';
    expect(resolveElementSfx(highlight)).toEqual({ preset: 'reward' });

    const recStop = document.createElement('button');
    recStop.className = 'q-button-record';
    expect(resolveElementSfx(recStop)).toEqual({ preset: 'record-stop' });

    const swOff = document.createElement('button');
    swOff.setAttribute('role', 'switch');
    swOff.setAttribute('aria-checked', 'false');
    expect(resolveElementSfx(swOff)).toEqual({ preset: 'toggle-on' });

    const swOn = document.createElement('button');
    swOn.setAttribute('role', 'switch');
    swOn.setAttribute('aria-checked', 'true');
    expect(resolveElementSfx(swOn)).toEqual({ preset: 'toggle-off' });

    const pressedPill = document.createElement('button');
    pressedPill.setAttribute('aria-pressed', 'true');
    expect(resolveElementSfx(pressedPill)).toEqual({ preset: 'toggle-off' });

    const nav = document.createElement('nav');
    const tabBtn = document.createElement('button');
    nav.appendChild(tabBtn);
    document.body.appendChild(nav);
    expect(resolveElementSfx(tabBtn)).toEqual({ preset: 'tab' });

    const delBtn = document.createElement('button');
    delBtn.setAttribute('aria-label', 'Delete mistake word');
    expect(resolveElementSfx(delBtn)).toEqual({ preset: 'danger' });

    const backBtn = document.createElement('button');
    backBtn.setAttribute('aria-label', '返回练习');
    expect(resolveElementSfx(backBtn)).toEqual({ preset: 'back' });

    const disabledBtn = document.createElement('button');
    disabledBtn.className = 'q-button';
    disabledBtn.disabled = true;
    expect(resolveElementSfx(disabledBtn)).toBeNull();
  });
});

describe('UiSoundEngine & attachUiSoundDelegate', () => {
  it('synthesizes distinct oscillator frequencies for different presets and ignores muted volume', () => {
    const { ctx, scheduledFreqs } = createMockAudioContext();
    vi.stubGlobal('AudioContext', vi.fn(() => ctx));

    const engine = new UiSoundEngine();
    expect(engine.play('primary', 0)).toBe(false);
    expect(scheduledFreqs).toHaveLength(0);

    expect(engine.play('record-start', 0.65)).toBe(true);
    const recStartCount = scheduledFreqs.length;
    expect(recStartCount).toBe(2);
    expect(scheduledFreqs[0]!.startHz).toBeCloseTo(523.25, 1);
    expect(scheduledFreqs[1]!.startHz).toBeCloseTo(783.99, 1);

    expect(engine.play('mascot', 0.65)).toBe(true);
    expect(scheduledFreqs.length).toBeGreaterThan(recStartCount);
    expect(scheduledFreqs[recStartCount]!.startHz).toBe(680);

    engine.dispose();
    vi.unstubAllGlobals();
  });

  it('delegates capture-phase button clicks, deduplicates rapid label forwarding, and respects enabled flag', () => {
    let enabled = true;
    const play = vi.fn(() => true);
    const detach = attachUiSoundDelegate(() => ({ enabled, volume: 0.7 }), { play }, document);

    const btnA = document.createElement('button');
    btnA.setAttribute('data-sfx', 'reward');
    const btnB = document.createElement('button');
    btnB.setAttribute('data-sfx', 'back');
    document.body.append(btnA, btnB);

    let nowMs = 100;
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);

    btnA.click();
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenLastCalledWith('reward', 0.7, 0);

    // Simulated immediate synthetic click (< 35ms) is deduplicated
    nowMs = 105;
    btnB.click();
    expect(play).toHaveBeenCalledTimes(1);

    // After dedupe window passes, next click plays its own preset
    nowMs = 200;
    btnB.click();
    expect(play).toHaveBeenCalledTimes(2);
    expect(play).toHaveBeenLastCalledWith('back', 0.7, 0);

    // Disabled config silences all button sounds
    enabled = false;
    nowMs = 400;
    btnA.click();
    expect(play).toHaveBeenCalledTimes(2);

    detach();
  });
});
