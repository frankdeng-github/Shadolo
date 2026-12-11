import type {
  LoopSetting,
  PracticePhase,
  ScoreResult,
  ShadowMode,
  ShadowUnit,
} from './types';
import { computeNextComboState } from './rewards';

export interface SessionState {
  sessionId: string | null;
  units: ShadowUnit[];
  currentIndex: number;
  phase: PracticePhase;
  mode: ShadowMode;
  loopTarget: LoopSetting;
  loopIteration: number;
  blindMasked: boolean;
  autoAdvance: boolean;
  attemptToken: number;
  pttActive: boolean;
  isAdPaused: boolean;
  liveTranscript: string;
  latestScore: ScoreResult | null;
  scoresByIndex: Record<number, number>;
  comboStreak: number;
  bestComboStreak: number;
  lastComboUnitIndex: number | null;
  errorMessage: string | null;
}

export type SessionAction =
  | {
      type: 'LOAD_SESSION';
      sessionId: string;
      units: ShadowUnit[];
      startIndex?: number;
      blindDefault?: boolean;
      initialScoresByIndex?: Record<number, number>;
    }
  | { type: 'START_SYNTHESIZE' }
  | { type: 'SYNTHESIZE_READY'; unitIndex: number; audio: ShadowUnit['audio'] }
  | { type: 'PLAY_SOURCE'; index?: number }
  | { type: 'SOURCE_ENDED' }
  | { type: 'START_RECORDING'; ptt?: boolean }
  | { type: 'UPDATE_LIVE_TRANSCRIPT'; token: number; text: string }
  | { type: 'FINISH_RECORDING'; token: number; score: ScoreResult | null }
  | { type: 'PTT_RELEASE'; token: number }
  | { type: 'SET_MODE'; mode: ShadowMode }
  | { type: 'SET_LOOP'; loopTarget: LoopSetting }
  | { type: 'TOGGLE_BLIND' }
  | { type: 'SET_AUTO_ADVANCE'; enabled: boolean }
  | { type: 'NEXT_UNIT' }
  | { type: 'PREV_UNIT' }
  | { type: 'JUMP_TO_UNIT'; index: number }
  | { type: 'SET_AD_PAUSED'; isAdPaused: boolean }
  | { type: 'SET_ERROR'; message: string }
  | { type: 'STOP' }
  | { type: 'CLEAR_SESSION' };

export function createInitialSessionState(overrides?: Partial<SessionState>): SessionState {
  return {
    sessionId: null,
    units: [],
    currentIndex: 0,
    phase: 'idle',
    mode: 'listen-repeat',
    loopTarget: 1,
    loopIteration: 1,
    blindMasked: false,
    autoAdvance: true,
    attemptToken: 0,
    pttActive: false,
    isAdPaused: false,
    liveTranscript: '',
    latestScore: null,
    scoresByIndex: {},
    comboStreak: 0,
    bestComboStreak: 0,
    lastComboUnitIndex: null,
    errorMessage: null,
    ...overrides,
  };
}

/**
 * Score-scaled auto-advance delay:
 * High score advances briskly; lower score gives time to inspect the diff.
 */
export function getAutoAdvanceDelayMs(score: number | null): number {
  if (score === null) return 2600;
  if (score >= 85) return 2000;
  if (score >= 60) return 3200;
  return 4500;
}

function shouldRepeatCurrentUnit(state: SessionState): boolean {
  if (state.loopTarget === 'infinite') return true;
  return state.loopIteration < state.loopTarget;
}

function transitionToUnit(state: SessionState, targetIndex: number): SessionState {
  return {
    ...state,
    currentIndex: targetIndex,
    phase: 'playing_source',
    loopIteration: 1,
    attemptToken: state.attemptToken + 1,
    pttActive: false,
    liveTranscript: '',
    latestScore: null,
    errorMessage: null,
  };
}

function reduceLoadSession(
  state: SessionState,
  action: Extract<SessionAction, { type: 'LOAD_SESSION' }>,
): SessionState {
  const safeIndex = Math.max(0, Math.min(action.startIndex ?? 0, Math.max(0, action.units.length - 1)));
  return {
    ...state,
    sessionId: action.sessionId,
    units: action.units,
    currentIndex: safeIndex,
    phase: 'idle',
    loopIteration: 1,
    blindMasked: action.blindDefault ?? state.blindMasked,
    attemptToken: state.attemptToken + 1,
    pttActive: false,
    liveTranscript: '',
    latestScore: null,
    scoresByIndex: action.initialScoresByIndex ? { ...action.initialScoresByIndex } : {},
    comboStreak: 0,
    bestComboStreak: 0,
    lastComboUnitIndex: null,
    errorMessage: null,
  };
}

function reducePlaySource(
  state: SessionState,
  action: Extract<SessionAction, { type: 'PLAY_SOURCE' }>,
): SessionState {
  const targetIndex =
    action.index !== undefined
      ? Math.max(0, Math.min(action.index, Math.max(0, state.units.length - 1)))
      : state.currentIndex;
  const changedIndex = targetIndex !== state.currentIndex;
  return {
    ...state,
    currentIndex: targetIndex,
    phase: 'playing_source',
    loopIteration: changedIndex ? 1 : state.loopIteration,
    attemptToken: state.attemptToken + 1,
    pttActive: false,
    liveTranscript: '',
    latestScore: changedIndex ? null : state.latestScore,
    errorMessage: null,
  };
}

function reduceSourceEnded(state: SessionState): SessionState {
  if (state.phase !== 'playing_source') return state;
  if (state.mode === 'sync-shadow') {
    return { ...state, phase: 'recording' };
  }
  return {
    ...state,
    phase: 'recording',
    attemptToken: state.attemptToken + 1,
    liveTranscript: '',
  };
}

function reduceFinishRecording(
  state: SessionState,
  action: Extract<SessionAction, { type: 'FINISH_RECORDING' }>,
): SessionState {
  if (action.token !== state.attemptToken) return state;
  const nextScores =
    action.score !== null
      ? { ...state.scoresByIndex, [state.currentIndex]: action.score.score }
      : state.scoresByIndex;
  const nextCombo = computeNextComboState(
    {
      comboStreak: state.comboStreak,
      bestComboStreak: state.bestComboStreak,
      lastComboUnitIndex: state.lastComboUnitIndex,
    },
    action.score?.score ?? null,
    state.currentIndex,
  );
  return {
    ...state,
    phase: 'comparing',
    pttActive: false,
    latestScore: action.score,
    scoresByIndex: nextScores,
    comboStreak: nextCombo.comboStreak,
    bestComboStreak: nextCombo.bestComboStreak,
    lastComboUnitIndex: nextCombo.lastComboUnitIndex,
  };
}

function reduceNextUnit(state: SessionState): SessionState {
  if (state.units.length === 0) return state;
  if (shouldRepeatCurrentUnit(state) && state.phase === 'comparing') {
    return {
      ...state,
      phase: 'playing_source',
      loopIteration: state.loopIteration + 1,
      attemptToken: state.attemptToken + 1,
      liveTranscript: '',
    };
  }
  const nextIdx = state.currentIndex + 1;
  if (nextIdx >= state.units.length) {
    return { ...state, phase: 'idle', attemptToken: state.attemptToken + 1, pttActive: false };
  }
  return transitionToUnit(state, nextIdx);
}

function reduceNavigationOrSetting(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case 'NEXT_UNIT':
      return reduceNextUnit(state);
    case 'PREV_UNIT':
      return state.units.length === 0 ? state : transitionToUnit(state, Math.max(0, state.currentIndex - 1));
    case 'JUMP_TO_UNIT': {
      if (state.units.length === 0) return state;
      const clamped = Math.max(0, Math.min(action.index, state.units.length - 1));
      return transitionToUnit(state, clamped);
    }
    case 'SET_MODE':
      return { ...state, mode: action.mode };
    case 'SET_LOOP':
      return { ...state, loopTarget: action.loopTarget, loopIteration: 1 };
    case 'TOGGLE_BLIND':
      return { ...state, blindMasked: !state.blindMasked };
    case 'SET_AUTO_ADVANCE':
      return { ...state, autoAdvance: action.enabled };
    case 'SET_AD_PAUSED':
      return { ...state, isAdPaused: action.isAdPaused };
    case 'SET_ERROR':
      return {
        ...state,
        phase: 'error',
        pttActive: false,
        attemptToken: state.attemptToken + 1,
        errorMessage: action.message,
      };
    case 'STOP':
      return { ...state, phase: 'idle', pttActive: false, attemptToken: state.attemptToken + 1, liveTranscript: '' };
    case 'CLEAR_SESSION':
      return {
        ...state,
        sessionId: null,
        units: [],
        currentIndex: 0,
        phase: 'idle',
        loopIteration: 1,
        attemptToken: state.attemptToken + 1,
        pttActive: false,
        isAdPaused: false,
        liveTranscript: '',
        latestScore: null,
        scoresByIndex: {},
        comboStreak: 0,
        bestComboStreak: 0,
        lastComboUnitIndex: null,
        errorMessage: null,
      };
    default:
      return state;
  }
}

export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case 'LOAD_SESSION':
      return reduceLoadSession(state, action);
    case 'START_SYNTHESIZE':
      return { ...state, phase: 'synthesizing', errorMessage: null };
    case 'SYNTHESIZE_READY':
      return {
        ...state,
        units: state.units.map((u, idx) => (idx === action.unitIndex ? { ...u, audio: action.audio } : u)),
        phase: 'playing_source',
        errorMessage: null,
      };
    case 'PLAY_SOURCE':
      return reducePlaySource(state, action);
    case 'SOURCE_ENDED':
      return reduceSourceEnded(state);
    case 'START_RECORDING':
      return {
        ...state,
        phase: 'recording',
        attemptToken: state.attemptToken + 1,
        pttActive: Boolean(action.ptt),
        liveTranscript: '',
        errorMessage: null,
      };
    case 'UPDATE_LIVE_TRANSCRIPT':
      if (action.token !== state.attemptToken || state.phase !== 'recording') return state;
      return { ...state, liveTranscript: action.text };
    case 'PTT_RELEASE':
      return action.token === state.attemptToken ? { ...state, pttActive: false } : state;
    case 'FINISH_RECORDING':
      return reduceFinishRecording(state, action);
    default:
      return reduceNavigationOrSetting(state, action);
  }
}
