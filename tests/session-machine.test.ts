import { describe, expect, it } from 'vitest';
import {
  createInitialSessionState,
  getAutoAdvanceDelayMs,
  sessionReducer,
} from '../src/core/session-machine';
import type { ShadowUnit } from '../src/core/types';

function makeUnits(): ShadowUnit[] {
  return [
    {
      id: 'u1',
      sessionId: 's1',
      index: 0,
      text: 'First sentence.',
      lang: 'en-US',
      sourceKind: 'article',
      sourceUrl: 'https://example.com',
      sourceTitle: 'Example',
      audio: { kind: 'speech-synthesis', lang: 'en-US' },
    },
    {
      id: 'u2',
      sessionId: 's1',
      index: 1,
      text: 'Second sentence.',
      lang: 'en-US',
      sourceKind: 'article',
      sourceUrl: 'https://example.com',
      sourceTitle: 'Example',
      audio: { kind: 'speech-synthesis', lang: 'en-US' },
    },
  ];
}

describe('Unified Shadowing Session State Machine', () => {
  it('runs the full Listen & Repeat cycle and discards stale attempt tokens', () => {
    let state = createInitialSessionState();
    state = sessionReducer(state, {
      type: 'LOAD_SESSION',
      sessionId: 's1',
      units: makeUnits(),
    });
    state = sessionReducer(state, { type: 'START_SYNTHESIZE' });
    expect(state.phase).toBe('synthesizing');

    state = sessionReducer(state, { type: 'PLAY_SOURCE', index: 0 });
    expect(state.phase).toBe('playing_source');

    state = sessionReducer(state, { type: 'SOURCE_ENDED' });
    expect(state.phase).toBe('recording');
    const activeToken = state.attemptToken;

    // Late callback with outdated token must be ignored
    const afterStale = sessionReducer(state, {
      type: 'FINISH_RECORDING',
      token: activeToken - 1,
      score: null,
    });
    expect(afterStale.phase).toBe('recording');

    state = sessionReducer(state, {
      type: 'FINISH_RECORDING',
      token: activeToken,
      score: {
        score: 92,
        rawRecall: 92,
        words: [],
        userWords: [],
        matchedCount: 2,
        exactCount: 2,
        closeCount: 0,
        extraCount: 0,
        totalCount: 2,
        spokenText: 'First sentence',
      },
    });
    expect(state.phase).toBe('comparing');
    expect(state.scoresByIndex[0]).toBe(92);

    state = sessionReducer(state, { type: 'NEXT_UNIT' });
    expect(state.currentIndex).toBe(1);
    expect(state.phase).toBe('playing_source');
  });

  it('repeats the same sentence when loopCount > 1 before advancing', () => {
    let state = createInitialSessionState({ loopTarget: 2 });
    state = sessionReducer(state, {
      type: 'LOAD_SESSION',
      sessionId: 's1',
      units: makeUnits(),
    });
    state = sessionReducer(state, { type: 'PLAY_SOURCE', index: 0 });
    state = sessionReducer(state, { type: 'SOURCE_ENDED' });
    state = sessionReducer(state, {
      type: 'FINISH_RECORDING',
      token: state.attemptToken,
      score: null,
    });
    expect(state.loopIteration).toBe(1);

    // First NEXT_UNIT should loop sentence 0 again
    state = sessionReducer(state, { type: 'NEXT_UNIT' });
    expect(state.currentIndex).toBe(0);
    expect(state.loopIteration).toBe(2);

    // Second completion advances to sentence 1
    state = sessionReducer(state, { type: 'SOURCE_ENDED' });
    state = sessionReducer(state, {
      type: 'FINISH_RECORDING',
      token: state.attemptToken,
      score: null,
    });
    state = sessionReducer(state, { type: 'NEXT_UNIT' });
    expect(state.currentIndex).toBe(1);
    expect(state.loopIteration).toBe(1);
  });

  it('supports Push-to-Talk interrupt & release and score-scaled delays', () => {
    let state = createInitialSessionState();
    state = sessionReducer(state, {
      type: 'LOAD_SESSION',
      sessionId: 's1',
      units: makeUnits(),
    });
    state = sessionReducer(state, { type: 'START_RECORDING', ptt: true });
    expect(state.pttActive).toBe(true);
    expect(state.phase).toBe('recording');

    state = sessionReducer(state, { type: 'PTT_RELEASE', token: state.attemptToken });
    expect(state.pttActive).toBe(false);

    expect(getAutoAdvanceDelayMs(90)).toBe(2000);
    expect(getAutoAdvanceDelayMs(70)).toBe(3200);
    expect(getAutoAdvanceDelayMs(40)).toBe(4500);
  });

  it('tracks combo streak across distinct units and resets on low score or new session', () => {
    const makeScore = (score: number) => ({
      score,
      rawRecall: score,
      words: [],
      userWords: [],
      matchedCount: 2,
      exactCount: 2,
      closeCount: 0,
      extraCount: 0,
      totalCount: 2,
      spokenText: 'test',
    });

    let state = createInitialSessionState();
    state = sessionReducer(state, {
      type: 'LOAD_SESSION',
      sessionId: 's1',
      units: makeUnits(),
    });

    // Unit 0: 88% -> 1x streak
    state = sessionReducer(state, { type: 'PLAY_SOURCE', index: 0 });
    state = sessionReducer(state, { type: 'SOURCE_ENDED' });
    state = sessionReducer(state, {
      type: 'FINISH_RECORDING',
      token: state.attemptToken,
      score: makeScore(88),
    });
    expect(state.comboStreak).toBe(1);
    expect(state.bestComboStreak).toBe(1);

    // Retry unit 0 at 94%: stays 1x (no farming on same unit)
    state = sessionReducer(state, { type: 'START_RECORDING' });
    state = sessionReducer(state, {
      type: 'FINISH_RECORDING',
      token: state.attemptToken,
      score: makeScore(94),
    });
    expect(state.comboStreak).toBe(1);

    // Advance to unit 1: 75% -> 2x streak
    state = sessionReducer(state, { type: 'NEXT_UNIT' });
    state = sessionReducer(state, { type: 'SOURCE_ENDED' });
    state = sessionReducer(state, {
      type: 'FINISH_RECORDING',
      token: state.attemptToken,
      score: makeScore(75),
    });
    expect(state.comboStreak).toBe(2);
    expect(state.bestComboStreak).toBe(2);

    // Low score (<60%) resets active streak while preserving bestComboStreak
    state = sessionReducer(state, { type: 'START_RECORDING' });
    state = sessionReducer(state, {
      type: 'FINISH_RECORDING',
      token: state.attemptToken,
      score: makeScore(40),
    });
    expect(state.comboStreak).toBe(0);
    expect(state.bestComboStreak).toBe(2);

    // Loading a fresh session clears both counters
    state = sessionReducer(state, {
      type: 'LOAD_SESSION',
      sessionId: 's2',
      units: makeUnits(),
    });
    expect(state.comboStreak).toBe(0);
    expect(state.bestComboStreak).toBe(0);
    expect(state.lastComboUnitIndex).toBeNull();
  });

  it('exits an active session via CLEAR_SESSION while preserving practice preferences', () => {
    let state = createInitialSessionState({
      mode: 'sync-shadow',
      loopTarget: 2,
      blindMasked: true,
      autoAdvance: false,
    });
    state = sessionReducer(state, {
      type: 'LOAD_SESSION',
      sessionId: 's1',
      units: makeUnits(),
    });
    state = sessionReducer(state, { type: 'PLAY_SOURCE', index: 1 });
    const prevToken = state.attemptToken;

    state = sessionReducer(state, { type: 'CLEAR_SESSION' });
    expect(state.sessionId).toBeNull();
    expect(state.units).toEqual([]);
    expect(state.currentIndex).toBe(0);
    expect(state.phase).toBe('idle');
    expect(state.attemptToken).toBe(prevToken + 1);
    expect(state.mode).toBe('sync-shadow');
    expect(state.loopTarget).toBe(2);
    expect(state.blindMasked).toBe(true);
    expect(state.autoAdvance).toBe(false);
  });
});
