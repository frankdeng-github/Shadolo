import { useCallback, useEffect } from 'react';
import { toast } from 'sonner';
import type { UserSettings } from '../../../core/types';
import { t } from '../../../core/i18n';
import { summarizeSessionScores } from '../../../core/rewards';
import type { SessionAction, SessionState } from '../../../core/session-machine';
import { uiSoundEngine, type UiSfxPreset } from '../../../audio/ui-sfx';
import type { AudioControl } from './audio-control-types';
import type { MainTab } from './navigation';

interface UseKeyboardShortcutsOptions {
  stateRef: React.RefObject<SessionState>;
  settingsRef: React.RefObject<UserSettings>;
  dispatch: React.Dispatch<SessionAction>;
  audioControl: AudioControl;
  settingsOpen: boolean;
  tab: MainTab;
  beginRecording: (
    token: number,
    options?: { ptt?: boolean; silenceAutoFinalize?: boolean },
  ) => Promise<void>;
  finalizeRecording: (expectedToken: number) => Promise<{ playedRewardChime: boolean }>;
  handleToggleRecord: () => void;
  playUnitAtIndex: (index: number) => Promise<void>;
  playCompareAB: () => Promise<void>;
  schedulePttAutoCompare: (expectedToken: number, playedRewardChime: boolean) => void;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}

function announceSessionCompletion(
  state: SessionState,
  cfg: UserSettings,
  audioControl: AudioControl,
): void {
  const summary = summarizeSessionScores(state.scoresByIndex, state.bestComboStreak);
  if (cfg.rewardFeedbackMode === 'full') {
    audioControl.rewardSfxRef.current.playSessionComplete(cfg.rewardSoundVolume);
  }
  const parts: string[] = [t(cfg.uiLocale, 'sessionCompleteTitle')];
  if (summary.averageScore !== null) {
    parts.push(
      cfg.uiLocale === 'en' ? `Avg ${summary.averageScore}%` : `均分 ${summary.averageScore}%`,
    );
  }
  if (summary.bestComboStreak >= 2) {
    parts.push(`${t(cfg.uiLocale, 'rewardBestComboLabel')} ${summary.bestComboStreak}x`);
  }
  toast.success(parts.join(' · '));
}

export function useKeyboardShortcuts({
  stateRef,
  settingsRef,
  dispatch,
  audioControl,
  settingsOpen,
  tab,
  beginRecording,
  finalizeRecording,
  handleToggleRecord,
  playUnitAtIndex,
  playCompareAB,
  schedulePttAutoCompare,
}: UseKeyboardShortcutsOptions) {
  const handleNext = useCallback(() => {
    const s = stateRef.current;
    if (s.units.length === 0) return;
    const willRepeat =
      s.phase === 'comparing' &&
      (s.loopTarget === 'infinite' || s.loopIteration < s.loopTarget);
    const nextIdx = willRepeat ? s.currentIndex : s.currentIndex + 1;
    dispatch({ type: 'NEXT_UNIT' });

    if (nextIdx < s.units.length) {
      void playUnitAtIndex(nextIdx);
      return;
    }
    audioControl.stopAllAudio();
    announceSessionCompletion(s, settingsRef.current, audioControl);
  }, [audioControl, dispatch, playUnitAtIndex, settingsRef, stateRef]);

  useEffect(() => {
    let localPttHeld = false;

    const playKeySfx = (preset: UiSfxPreset) => {
      const cfg = settingsRef.current;
      if (cfg.uiSoundEffects) {
        uiSoundEngine.play(preset, cfg.rewardSoundVolume);
      }
    };

    const handleSimpleShortcut = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        playKeySfx(stateRef.current.phase === 'recording' ? 'record-stop' : 'record-start');
        handleToggleRecord();
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'r') {
        e.preventDefault();
        playKeySfx('play');
        void playUnitAtIndex(stateRef.current.currentIndex);
      } else if (key === 'a') {
        e.preventDefault();
        playKeySfx('play');
        void playCompareAB();
      } else if (key === 'b') {
        e.preventDefault();
        playKeySfx(stateRef.current.blindMasked ? 'toggle-off' : 'toggle-on');
        dispatch({ type: 'TOGGLE_BLIND' });
      } else if (key === 'n') {
        e.preventDefault();
        playKeySfx('next');
        handleNext();
      } else if (key === 'p') {
        e.preventDefault();
        playKeySfx('back');
        void playUnitAtIndex(Math.max(0, stateRef.current.currentIndex - 1));
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (settingsOpen || tab !== 'practice' || isTypingTarget(e.target)) return;
      if (stateRef.current.units.length === 0) return;

      if (e.shiftKey && e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        localPttHeld = true;
        playKeySfx('record-start');
        audioControl.stopAllAudio();
        const tok = stateRef.current.attemptToken + 1;
        dispatch({ type: 'START_RECORDING', ptt: true });
        void beginRecording(tok, { ptt: true, silenceAutoFinalize: false });
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      handleSimpleShortcut(e);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!localPttHeld || (e.code !== 'Space' && e.key !== 'Shift')) return;
      localPttHeld = false;
      playKeySfx('record-stop');
      const tok = stateRef.current.attemptToken;
      dispatch({ type: 'PTT_RELEASE', token: tok });
      void finalizeRecording(tok).then((res) => {
        schedulePttAutoCompare(tok, res.playedRewardChime);
      });
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    audioControl,
    beginRecording,
    dispatch,
    finalizeRecording,
    handleNext,
    handleToggleRecord,
    playCompareAB,
    playUnitAtIndex,
    schedulePttAutoCompare,
    settingsOpen,
    stateRef,
    tab,
  ]);

  return { handleNext };
}
