import type React from 'react';
import type { AsrPrivacyMode } from '../../../core/types';
import type { RewardEvaluation } from '../../../core/rewards';
import type { RecordingResult } from '../../../audio/recorder';

interface AudioClipPlayerLike {
  playBlob(blob: Blob, options?: { rate?: number; onProgress?: (ratio: number) => void }): Promise<void>;
  stop(): void;
}

interface RewardSfxLike {
  unlock(): void;
  stop(): void;
  dispose(): void;
  playTier(evaluation: RewardEvaluation, volume: number): boolean;
  playGraduated(volume: number): boolean;
  playSessionComplete(volume: number): boolean;
}

interface VoiceRecorderLike {
  start(options: {
    deviceId?: string;
    maxDurationMs?: number;
    silenceTimeoutMs?: number;
    onLevel?: (level: number, elapsedMs: number) => void;
    onSilenceFinalize?: () => void;
    onMaxDuration?: () => void;
  }): Promise<void>;
  stop(): Promise<RecordingResult | null>;
  abort(): void;
  releaseMic(): void;
}

interface ShadowAsrLike {
  isSupported(): boolean;
  prepare(lang: string, preferOnDevice: boolean): Promise<AsrPrivacyMode>;
  getPrivacyMode(): AsrPrivacyMode;
  start(options: {
    lang: string;
    silenceTimeoutMs?: number;
    maxTimeoutMs?: number;
    onInterim?: (text: string) => void;
    onSilenceFinalize?: () => void;
  }): void;
  stopAndReadTranscript(): Promise<string>;
  abort(): void;
}

export interface AudioControl {
  setSourceProgress: React.Dispatch<React.SetStateAction<number>>;
  setUserProgress: React.Dispatch<React.SetStateAction<number>>;
  setComparingTrack: React.Dispatch<React.SetStateAction<'idle' | 'original' | 'user'>>;
  setAsrMode: React.Dispatch<React.SetStateAction<AsrPrivacyMode>>;
  sourcePlayerRef: React.MutableRefObject<AudioClipPlayerLike>;
  userPlayerRef: React.MutableRefObject<AudioClipPlayerLike>;
  wordPreviewPlayerRef: React.MutableRefObject<AudioClipPlayerLike>;
  rewardSfxRef: React.MutableRefObject<RewardSfxLike>;
  speechCancelRef: React.MutableRefObject<(() => void) | null>;
  recorderRef: React.MutableRefObject<VoiceRecorderLike>;
  asrRef: React.MutableRefObject<ShadowAsrLike>;
  ytProgressRafRef: React.MutableRefObject<number | null>;
  syncDelayTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  pttCompareDelayTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  graduatedChimeTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  comparingAbortedRef: React.MutableRefObject<boolean>;
  stopAllAudio: () => void;
  disposeAll: () => void;
}

export interface AudioControlHookResult extends AudioControl {
  sourceProgress: number;
  userProgress: number;
  comparingTrack: 'idle' | 'original' | 'user';
  asrMode: AsrPrivacyMode;
  control: AudioControl;
}
