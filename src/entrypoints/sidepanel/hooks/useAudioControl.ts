import { useCallback, useMemo, useRef, useState } from 'react';
import {
  isVideoSegmentAudio,
  type AsrPrivacyMode,
  type RuntimeMessage,
} from '../../../core/types';
import { logIgnoredError } from '../../../core/log';
import type { SessionState } from '../../../core/session-machine';
import { AudioClipPlayer } from '../../../audio/waveform';
import { RewardSoundEngine } from '../../../audio/reward-sfx';
import { VoiceRecorder } from '../../../audio/recorder';
import { ShadowAsrEngine } from '../../../audio/asr';
import type { AudioControl, AudioControlHookResult } from './audio-control-types';

function clearTimerRef(ref: React.MutableRefObject<ReturnType<typeof setTimeout> | null>): void {
  if (ref.current !== null) {
    clearTimeout(ref.current);
    ref.current = null;
  }
}

function useLazyRef<T>(factory: () => T): React.MutableRefObject<T> {
  const ref = useRef<T | null>(null);
  if (ref.current === null) {
    ref.current = factory();
  }
  return ref as React.MutableRefObject<T>;
}

export function useAudioControl(stateRef: React.RefObject<SessionState>): AudioControlHookResult {
  const [sourceProgress, setSourceProgress] = useState(0);
  const [userProgress, setUserProgress] = useState(0);
  const [comparingTrack, setComparingTrack] = useState<'idle' | 'original' | 'user'>('idle');
  const [asrMode, setAsrMode] = useState<AsrPrivacyMode>('off');

  const sourcePlayerRef = useLazyRef(() => new AudioClipPlayer());
  const userPlayerRef = useLazyRef(() => new AudioClipPlayer());
  const wordPreviewPlayerRef = useLazyRef(() => new AudioClipPlayer());
  const rewardSfxRef = useLazyRef(() => new RewardSoundEngine());
  const speechCancelRef = useRef<(() => void) | null>(null);
  const recorderRef = useLazyRef(() => new VoiceRecorder());
  const asrRef = useLazyRef(() => new ShadowAsrEngine());
  const ytProgressRafRef = useRef<number | null>(null);
  const syncDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pttCompareDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const graduatedChimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const comparingAbortedRef = useRef(false);

  const stopAllAudio = useCallback(() => {
    comparingAbortedRef.current = true;
    setComparingTrack('idle');
    sourcePlayerRef.current.stop();
    userPlayerRef.current.stop();
    rewardSfxRef.current.stop();
    speechCancelRef.current?.();
    speechCancelRef.current = null;

    if (ytProgressRafRef.current !== null) {
      cancelAnimationFrame(ytProgressRafRef.current);
      ytProgressRafRef.current = null;
    }
    clearTimerRef(syncDelayTimerRef);
    clearTimerRef(pttCompareDelayTimerRef);
    clearTimerRef(graduatedChimeTimerRef);

    const unit = stateRef.current.units[stateRef.current.currentIndex];
    if (unit && isVideoSegmentAudio(unit.audio) && unit.audio.tabId > 0) {
      void chrome.runtime
        .sendMessage({ type: 'SHADOLO_VIDEO_PAUSE', tabId: unit.audio.tabId } satisfies RuntimeMessage)
        .catch((err) => logIgnoredError('audio-control:video-pause', err));
    }
  }, [asrRef, comparingAbortedRef, graduatedChimeTimerRef, pttCompareDelayTimerRef, rewardSfxRef, sourcePlayerRef, speechCancelRef, stateRef, syncDelayTimerRef, userPlayerRef, ytProgressRafRef]);

  const disposeAll = useCallback(() => {
    stopAllAudio();
    rewardSfxRef.current.dispose();
    recorderRef.current.releaseMic();
    asrRef.current.abort();
  }, [asrRef, recorderRef, rewardSfxRef, stopAllAudio]);

  const control = useMemo<AudioControl>(
    () => ({
      setSourceProgress,
      setUserProgress,
      setComparingTrack,
      setAsrMode,
      sourcePlayerRef,
      userPlayerRef,
      wordPreviewPlayerRef,
      rewardSfxRef,
      speechCancelRef,
      recorderRef,
      asrRef,
      ytProgressRafRef,
      syncDelayTimerRef,
      pttCompareDelayTimerRef,
      graduatedChimeTimerRef,
      comparingAbortedRef,
      stopAllAudio,
      disposeAll,
    }),
    [
      asrRef,
      disposeAll,
      recorderRef,
      rewardSfxRef,
      sourcePlayerRef,
      stopAllAudio,
      userPlayerRef,
      wordPreviewPlayerRef,
    ],
  );

  return {
    sourceProgress,
    userProgress,
    comparingTrack,
    asrMode,
    control,
    ...control,
  };
}
