import { useCallback, useRef, useState } from 'react';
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

export interface AudioControl {
  sourceProgress: number;
  setSourceProgress: React.Dispatch<React.SetStateAction<number>>;
  userProgress: number;
  setUserProgress: React.Dispatch<React.SetStateAction<number>>;
  comparingTrack: 'idle' | 'original' | 'user';
  setComparingTrack: React.Dispatch<React.SetStateAction<'idle' | 'original' | 'user'>>;
  asrMode: AsrPrivacyMode;
  setAsrMode: React.Dispatch<React.SetStateAction<AsrPrivacyMode>>;
  sourcePlayerRef: React.MutableRefObject<AudioClipPlayer>;
  userPlayerRef: React.MutableRefObject<AudioClipPlayer>;
  wordPreviewPlayerRef: React.MutableRefObject<AudioClipPlayer>;
  rewardSfxRef: React.MutableRefObject<RewardSoundEngine>;
  speechCancelRef: React.MutableRefObject<(() => void) | null>;
  recorderRef: React.MutableRefObject<VoiceRecorder>;
  asrRef: React.MutableRefObject<ShadowAsrEngine>;
  ytProgressRafRef: React.MutableRefObject<number | null>;
  syncDelayTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  pttCompareDelayTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  graduatedChimeTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  comparingAbortedRef: React.MutableRefObject<boolean>;
  stopAllAudio: () => void;
  disposeAll: () => void;
}

function clearTimerRef(ref: React.MutableRefObject<ReturnType<typeof setTimeout> | null>): void {
  if (ref.current !== null) {
    clearTimeout(ref.current);
    ref.current = null;
  }
}

export function useAudioControl(stateRef: React.RefObject<SessionState>): AudioControl {
  const [sourceProgress, setSourceProgress] = useState(0);
  const [userProgress, setUserProgress] = useState(0);
  const [comparingTrack, setComparingTrack] = useState<'idle' | 'original' | 'user'>('idle');
  const [asrMode, setAsrMode] = useState<AsrPrivacyMode>('off');

  const sourcePlayerRef = useRef(new AudioClipPlayer());
  const userPlayerRef = useRef(new AudioClipPlayer());
  const wordPreviewPlayerRef = useRef(new AudioClipPlayer());
  const rewardSfxRef = useRef(new RewardSoundEngine());
  const speechCancelRef = useRef<(() => void) | null>(null);
  const recorderRef = useRef(new VoiceRecorder());
  const asrRef = useRef(new ShadowAsrEngine());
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
  }, [stateRef]);

  const disposeAll = useCallback(() => {
    stopAllAudio();
    rewardSfxRef.current.dispose();
    recorderRef.current.releaseMic();
    asrRef.current.abort();
  }, [stopAllAudio]);

  return {
    sourceProgress,
    setSourceProgress,
    userProgress,
    setUserProgress,
    comparingTrack,
    setComparingTrack,
    asrMode,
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
  };
}
