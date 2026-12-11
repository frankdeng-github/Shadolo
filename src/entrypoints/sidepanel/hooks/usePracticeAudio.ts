import { useCallback, useRef } from 'react';
import { toast } from 'sonner';
import {
  isVideoSegmentAudio,
  type RuntimeMessage,
  type ShadowUnit,
  type UserSettings,
} from '../../../core/types';
import { logIgnoredError } from '../../../core/log';
import { resolveVideoPlaybackWindow } from '../../../core/segmentation';
import type { SessionAction, SessionState } from '../../../core/session-machine';
import { getCachedTts } from '../../../storage/db';
import { synthesizeSentenceAudio } from '../../../tts/providers';
import { speakWithBrowserSynthesis } from '../../../audio/waveform';
import { isApiAsrConfigured } from '../../../audio/asr';
import type { RecordingResult } from '../../../audio/recorder';
import type { AudioControl } from './audio-control-types';

interface UsePracticeAudioOptions {
  stateRef: React.RefObject<SessionState>;
  settingsRef: React.RefObject<UserSettings>;
  dispatch: React.Dispatch<SessionAction>;
  audioControl: AudioControl;
  latestRecordingRef: React.RefObject<RecordingResult | null>;
  setMicLevel: React.Dispatch<React.SetStateAction<number>>;
  setLastAutoCapturedWords: React.Dispatch<React.SetStateAction<string[]>>;
  beginRecording: (
    token: number,
    options?: { ptt?: boolean; silenceAutoFinalize?: boolean },
  ) => Promise<void>;
  finalizeRecording: (expectedToken: number) => Promise<{ playedRewardChime: boolean }>;
  refreshVaultAndStats: () => Promise<void>;
}

function getExpectedTtsVoice(cfg: UserSettings): string {
  switch (cfg.ttsProvider) {
    case 'shadolo-cloud':
      return `${cfg.cloudVoiceAccent || 'us'}-${cfg.cloudVoiceTier || 'standard'}`;
    case 'google-cloud':
      return cfg.googleCloud.voice;
    case 'gemini':
      return cfg.gemini.voice;
    case 'openai-compat':
      return cfg.openaiCompat.voice;
    case 'azure':
      return cfg.azure.voice;
    case 'elevenlabs':
      return cfg.elevenlabs.voiceId;
    default:
      return '';
  }
}

function prepareAsrModeForUnit(
  cfg: UserSettings,
  unitLang: string,
  audioControl: AudioControl,
): void {
  if (cfg.enableAsrScoring && isApiAsrConfigured(cfg)) {
    audioControl.setAsrMode('api');
    return;
  }
  if (cfg.enableAsrScoring && audioControl.asrRef.current.isSupported()) {
    void audioControl.asrRef.current
      .prepare(unitLang, cfg.preferOnDeviceAsr)
      .then((m) => audioControl.setAsrMode(m));
    return;
  }
  audioControl.setAsrMode('off');
}

async function resolveNonVideoUnitAudio(
  unit: ShadowUnit,
  index: number,
  cfg: UserSettings,
  dispatch: React.Dispatch<SessionAction>,
  refreshVaultAndStats: () => Promise<void>,
): Promise<{ audio: ShadowUnit['audio']; blob?: Blob }> {
  const expectedVoice = getExpectedTtsVoice(cfg);
  if (
    unit.audio.kind === 'tts-blob' &&
    unit.audio.provider === cfg.ttsProvider &&
    unit.audio.voice === expectedVoice
  ) {
    const cached = await getCachedTts(unit.audio.cacheKey);
    if (cached) return { audio: unit.audio, blob: cached.blob };
  }

  dispatch({ type: 'START_SYNTHESIZE' });
  const synth = await synthesizeSentenceAudio(unit.text, unit.lang, cfg, { allowFallback: true });
  if (synth.fallbackReason) {
    toast.warning(`BYOK TTS fallback to Browser Voice: ${synth.fallbackReason}`);
  }
  dispatch({ type: 'SYNTHESIZE_READY', unitIndex: index, audio: synth.audio });
  void refreshVaultAndStats();
  return { audio: synth.audio, blob: synth.blob };
}

function preSynthesizeLookahead(
  nextUnit: ShadowUnit | undefined,
  cfg: UserSettings,
  refreshVaultAndStats: () => Promise<void>,
): void {
  if (!nextUnit || nextUnit.audio.kind !== 'speech-synthesis') return;
  void synthesizeSentenceAudio(nextUnit.text, nextUnit.lang, cfg, { allowFallback: true })
    .then(() => refreshVaultAndStats())
    .catch((err) => logIgnoredError('practice-audio:lookahead-tts', err));
}

async function startVideoSegmentPlayback(
  audio: Extract<ShadowUnit['audio'], { kind: 'youtube-segment' | 'netflix-segment' }>,
  cfg: UserSettings,
  stateRef: React.RefObject<SessionState>,
  audioControl: AudioControl,
): Promise<void> {
  const padded = resolveVideoPlaybackWindow(audio, cfg.segmentTailBufferMs);
  const durMs = Math.max(400, padded.endMs - padded.startMs);
  const started = performance.now();
  const tick = () => {
    if (stateRef.current.phase !== 'playing_source') return;
    const elapsed = (performance.now() - started) * cfg.playbackRate;
    audioControl.setSourceProgress(Math.min(0.98, elapsed / durMs));
    audioControl.ytProgressRafRef.current = requestAnimationFrame(tick);
  };
  audioControl.ytProgressRafRef.current = requestAnimationFrame(tick);
  await chrome.runtime.sendMessage({
    type: 'SHADOLO_VIDEO_PLAY_SEGMENT',
    tabId: audio.tabId,
    startMs: padded.startMs,
    endMs: padded.endMs,
    rate: cfg.playbackRate,
  } satisfies RuntimeMessage);
}

async function playLocalAudioUnit(params: {
  unit: ShadowUnit;
  resolvedAudio: ShadowUnit['audio'];
  ttsBlob: Blob | undefined;
  cfg: UserSettings;
  audioControl: AudioControl;
  dispatch: React.Dispatch<SessionAction>;
}): Promise<boolean> {
  const { unit, resolvedAudio, ttsBlob, cfg, audioControl, dispatch } = params;
  if (resolvedAudio.kind === 'tts-blob' && ttsBlob) {
    try {
      await audioControl.sourcePlayerRef.current.playBlob(ttsBlob, {
        rate: cfg.playbackRate,
        onProgress: (r) => audioControl.setSourceProgress(r),
      });
      return true;
    } catch (err) {
      dispatch({
        type: 'SET_ERROR',
        message: err instanceof Error ? err.message : 'TTS playback failed',
      });
      return false;
    }
  }

  const { promise, cancel } = speakWithBrowserSynthesis(
    unit.text,
    unit.lang,
    cfg.playbackRate,
    (r) => audioControl.setSourceProgress(r),
  );
  audioControl.speechCancelRef.current = cancel;
  try {
    await promise;
    return true;
  } catch (err) {
    dispatch({
      type: 'SET_ERROR',
      message: err instanceof Error ? err.message : 'Browser speech playback failed',
    });
    return false;
  }
}

async function playOriginalUnitAudio(
  unit: ShadowUnit,
  cfg: UserSettings,
  audioControl: AudioControl,
): Promise<void> {
  if (isVideoSegmentAudio(unit.audio)) {
    const padded = resolveVideoPlaybackWindow(unit.audio, cfg.segmentTailBufferMs);
    const durMs = Math.max(400, padded.endMs - padded.startMs);
    await chrome.runtime.sendMessage({
      type: 'SHADOLO_VIDEO_PLAY_SEGMENT',
      tabId: unit.audio.tabId,
      startMs: padded.startMs,
      endMs: padded.endMs,
      rate: cfg.playbackRate,
    } satisfies RuntimeMessage);
    await new Promise<void>((r) => setTimeout(r, Math.round(durMs / cfg.playbackRate) + 120));
    return;
  }
  if (unit.audio.kind === 'tts-blob') {
    const cached = await getCachedTts(unit.audio.cacheKey);
    if (!cached) return;
    await audioControl.sourcePlayerRef.current.playBlob(cached.blob, {
      rate: cfg.playbackRate,
      onProgress: (r) => audioControl.setSourceProgress(r),
    });
    return;
  }
  const { promise, cancel } = speakWithBrowserSynthesis(
    unit.text,
    unit.lang,
    cfg.playbackRate,
    (r) => audioControl.setSourceProgress(r),
  );
  audioControl.speechCancelRef.current = cancel;
  await promise;
}

async function executePlayUnitAtIndex(params: {
  index: number;
  unitsOverride?: ShadowUnit[];
  opts: UsePracticeAudioOptions;
  onSourceCompleted: (playToken?: number) => void;
}): Promise<void> {
  const { index, unitsOverride, opts, onSourceCompleted } = params;
  const {
    stateRef,
    settingsRef,
    dispatch,
    audioControl,
    setMicLevel,
    setLastAutoCapturedWords,
    beginRecording,
    refreshVaultAndStats,
  } = opts;

  audioControl.stopAllAudio();
  audioControl.recorderRef.current.abort();
  audioControl.asrRef.current.abort();
  setMicLevel(0);
  audioControl.setSourceProgress(0);
  audioControl.setUserProgress(0);
  setLastAutoCapturedWords([]);

  const list = unitsOverride ?? stateRef.current.units;
  const unit = list[index];
  if (!unit) return;

  const cfg = settingsRef.current;
  prepareAsrModeForUnit(cfg, unit.lang, audioControl);
  const resolved = isVideoSegmentAudio(unit.audio)
    ? { audio: unit.audio, blob: undefined }
    : await resolveNonVideoUnitAudio(unit, index, cfg, dispatch, refreshVaultAndStats);

  dispatch({ type: 'PLAY_SOURCE', index });
  const playToken = stateRef.current.attemptToken + 1;
  preSynthesizeLookahead(list[index + 1], cfg, refreshVaultAndStats);

  if (stateRef.current.mode === 'sync-shadow') {
    audioControl.syncDelayTimerRef.current = setTimeout(() => {
      if (stateRef.current.phase === 'playing_source') {
        void beginRecording(stateRef.current.attemptToken, { silenceAutoFinalize: false });
      }
    }, 380);
  }

  if (isVideoSegmentAudio(resolved.audio)) {
    await startVideoSegmentPlayback(resolved.audio, cfg, stateRef, audioControl);
    return;
  }

  const completed = await playLocalAudioUnit({
    unit,
    resolvedAudio: resolved.audio,
    ttsBlob: resolved.blob,
    cfg,
    audioControl,
    dispatch,
  });
  if (completed && stateRef.current.phase === 'playing_source') {
    onSourceCompleted(playToken);
  }
}

export function usePracticeAudio(opts: UsePracticeAudioOptions) {
  const { stateRef, settingsRef, dispatch, audioControl, latestRecordingRef, beginRecording, finalizeRecording } = opts;
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const handleSourcePlaybackCompleted = useCallback(
    (_playToken?: number) => {
      if (audioControl.ytProgressRafRef.current !== null) {
        cancelAnimationFrame(audioControl.ytProgressRafRef.current);
        audioControl.ytProgressRafRef.current = null;
      }
      audioControl.setSourceProgress(1);
      if (stateRef.current.phase !== 'playing_source') return;

      if (stateRef.current.mode === 'sync-shadow') {
        const activeTok = stateRef.current.attemptToken;
        dispatch({ type: 'SOURCE_ENDED' });
        setTimeout(() => {
          if (stateRef.current.phase === 'recording' && stateRef.current.attemptToken === activeTok) {
            void finalizeRecording(activeTok);
          }
        }, 650);
        return;
      }

      const nextToken = stateRef.current.attemptToken + 1;
      dispatch({ type: 'SOURCE_ENDED' });
      void beginRecording(nextToken, { silenceAutoFinalize: true });
    },
    [audioControl, beginRecording, dispatch, finalizeRecording, stateRef],
  );

  const playUnitAtIndex = useCallback(
    (index: number, unitsOverride?: ShadowUnit[]) =>
      executePlayUnitAtIndex({
        index,
        unitsOverride,
        opts: optsRef.current,
        onSourceCompleted: handleSourcePlaybackCompleted,
      }),
    [handleSourcePlaybackCompleted],
  );

  const playOriginalOnly = useCallback(async () => {
    const unit = stateRef.current.units[stateRef.current.currentIndex];
    if (!unit) return;
    audioControl.stopAllAudio();
    audioControl.comparingAbortedRef.current = false;
    audioControl.setComparingTrack('original');
    audioControl.setSourceProgress(0);
    await playOriginalUnitAudio(unit, settingsRef.current, audioControl);
    if (!audioControl.comparingAbortedRef.current) audioControl.setComparingTrack('idle');
  }, [audioControl, settingsRef, stateRef]);

  const playUserOnly = useCallback(async () => {
    const rec = latestRecordingRef.current;
    if (!rec) return;
    audioControl.stopAllAudio();
    audioControl.comparingAbortedRef.current = false;
    audioControl.setComparingTrack('user');
    audioControl.setUserProgress(0);
    await audioControl.userPlayerRef.current.playBlob(rec.blob, {
      rate: 1.0,
      onProgress: (r) => audioControl.setUserProgress(r),
    });
    if (!audioControl.comparingAbortedRef.current) audioControl.setComparingTrack('idle');
  }, [audioControl, latestRecordingRef]);

  const playCompareAB = useCallback(async () => {
    if (!latestRecordingRef.current) return;
    await playOriginalOnly();
    if (audioControl.comparingAbortedRef.current) return;
    await new Promise((r) => setTimeout(r, 240));
    if (!audioControl.comparingAbortedRef.current) await playUserOnly();
  }, [audioControl.comparingAbortedRef, latestRecordingRef, playOriginalOnly, playUserOnly]);

  const schedulePttAutoCompare = useCallback(
    (expectedToken: number, playedRewardChime: boolean) => {
      if (!settingsRef.current.pttAutoCompare) return;
      if (!playedRewardChime) {
        void playCompareAB();
        return;
      }
      if (audioControl.pttCompareDelayTimerRef.current !== null) {
        clearTimeout(audioControl.pttCompareDelayTimerRef.current);
      }
      audioControl.pttCompareDelayTimerRef.current = setTimeout(() => {
        audioControl.pttCompareDelayTimerRef.current = null;
        if (stateRef.current.phase === 'comparing' && stateRef.current.attemptToken === expectedToken) {
          void playCompareAB();
        }
      }, 620);
    },
    [audioControl.pttCompareDelayTimerRef, playCompareAB, settingsRef, stateRef],
  );

  return { playUnitAtIndex, handleSourcePlaybackCompleted, playOriginalOnly, playUserOnly, playCompareAB, schedulePttAutoCompare };
}
