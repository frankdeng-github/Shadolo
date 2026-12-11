import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { CloudVoiceAccent, ScoreResult, UserSettings } from '../../../../core/types';
import { scoreShadowAttempt } from '../../../../core/scoring';
import { logIgnoredError } from '../../../../core/log';
import { AudioClipPlayer, speakWithBrowserSynthesis } from '../../../../audio/waveform';
import { VoiceRecorder, type RecordingResult } from '../../../../audio/recorder';
import { isApiAsrConfigured, ShadowAsrEngine, transcribeAudioViaApi } from '../../../../audio/asr';

export const ONBOARDING_SAMPLE_SENTENCE = 'Shadowing builds natural rhythm and confidence.';

function resolveBundledSampleUrl(accent: CloudVoiceAccent): string {
  const path = accent === 'uk' ? '/audio/onboarding-uk.mp3' : '/audio/onboarding-us.mp3';
  return typeof chrome !== 'undefined' && chrome.runtime?.getURL
    ? chrome.runtime.getURL(path)
    : path;
}

async function fetchOrReuseSampleBlob(
  accent: CloudVoiceAccent,
  cache: Partial<Record<CloudVoiceAccent, Blob>>,
): Promise<Blob> {
  const cached = cache[accent];
  if (cached) return cached;
  const resp = await fetch(resolveBundledSampleUrl(accent));
  if (!resp.ok) throw new Error(`Sample audio unavailable (${resp.status})`);
  const blob = await resp.blob();
  cache[accent] = blob;
  return blob;
}

async function resolveSampleSpokenTranscript(
  rec: RecordingResult | null,
  browserTranscript: string,
  settings: UserSettings,
): Promise<string> {
  const trimmed = browserTranscript.trim();
  if (trimmed || !rec) return trimmed;
  if (settings.asrProvider !== 'openai-compat' || !isApiAsrConfigured(settings)) return '';
  try {
    return await transcribeAudioViaApi(rec.blob, settings, {
      durationSec: Math.max(1, rec.durationMs / 1000),
      lang: 'en-US',
    });
  } catch (err) {
    logIgnoredError('onboarding:asr-fallback', err);
    return '';
  }
}

function useSampleKeyboardShortcuts(
  onToggleRecord: () => void,
  onReplay: () => void,
): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        onToggleRecord();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        onReplay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onReplay, onToggleRecord]);
}

interface UseOnboardingSampleOptions {
  settings: UserSettings;
  micPermission: 'checking' | 'granted' | 'prompt' | 'denied';
  isEn: boolean;
  onSampleScoreChange: (score: ScoreResult | null) => void;
  onOpenMicSetup: () => void;
}

async function playSampleWithFallback(params: {
  accent: CloudVoiceAccent;
  rate: number;
  silentOnAutoplayBlock: boolean;
  player: AudioClipPlayer;
  cache: Partial<Record<CloudVoiceAccent, Blob>>;
  cancelSpeechRef: React.MutableRefObject<(() => void) | null>;
  setIsPlayingSample: React.Dispatch<React.SetStateAction<boolean>>;
  setPlayProgress: React.Dispatch<React.SetStateAction<number>>;
  setHasPlayedSample: React.Dispatch<React.SetStateAction<boolean>>;
}): Promise<void> {
  const {
    accent, rate, silentOnAutoplayBlock, player, cache,
    cancelSpeechRef, setIsPlayingSample, setPlayProgress, setHasPlayedSample,
  } = params;
  cancelSpeechRef.current?.();
  cancelSpeechRef.current = null;
  player.stop();
  setIsPlayingSample(true);
  setPlayProgress(0.03);
  try {
    const blob = await fetchOrReuseSampleBlob(accent, cache);
    await player.playBlob(blob, { rate, onProgress: setPlayProgress });
    setHasPlayedSample(true);
  } catch (err) {
    logIgnoredError('onboarding:sample-audio', err);
    if (silentOnAutoplayBlock) {
      setPlayProgress(0);
      return;
    }
    const handle = speakWithBrowserSynthesis(
      ONBOARDING_SAMPLE_SENTENCE,
      accent === 'uk' ? 'en-GB' : 'en-US',
      rate,
    );
    cancelSpeechRef.current = handle.cancel;
    await handle.promise.catch((synthErr) => logIgnoredError('onboarding:sample-speech-fallback', synthErr));
    setHasPlayedSample(true);
  } finally {
    setIsPlayingSample(false);
  }
}

async function beginSampleRecordingCapture(params: {
  selectedMicDeviceId: string;
  isEn: boolean;
  asr: ShadowAsrEngine;
  recorder: VoiceRecorder;
  onSilenceFinalize: () => void;
  setLiveMicLevel: React.Dispatch<React.SetStateAction<number>>;
  setIsRecordingSample: React.Dispatch<React.SetStateAction<boolean>>;
  onOpenMicSetup: () => void;
}): Promise<void> {
  const { selectedMicDeviceId, isEn, asr, recorder, onSilenceFinalize, setLiveMicLevel, setIsRecordingSample, onOpenMicSetup } = params;
  try {
    await asr.prepare('en-US', true);
    asr.start({ lang: 'en-US', silenceTimeoutMs: 1800, maxTimeoutMs: 12000, onSilenceFinalize });
    await recorder.start({ deviceId: selectedMicDeviceId || undefined, onLevel: setLiveMicLevel });
  } catch (err) {
    logIgnoredError('onboarding:start-rec', err);
    setIsRecordingSample(false);
    asr.abort();
    toast.warning(isEn ? 'Microphone unavailable. Open Mic Setup to allow.' : '无法启动麦克风，请先完成麦克风授权');
    onOpenMicSetup();
  }
}

export function useOnboardingSample({
  settings,
  micPermission,
  isEn,
  onSampleScoreChange,
  onOpenMicSetup,
}: UseOnboardingSampleOptions) {
  const [isPlayingSample, setIsPlayingSample] = useState(false);
  const [hasPlayedSample, setHasPlayedSample] = useState(false);
  const [playProgress, setPlayProgress] = useState(0);
  const [isRecordingSample, setIsRecordingSample] = useState(false);
  const [liveMicLevel, setLiveMicLevel] = useState(0);
  const [sampleRecordedNoAsr, setSampleRecordedNoAsr] = useState(false);
  const [returnedFromMicSetup, setReturnedFromMicSetup] = useState(false);

  const prevMicPermissionRef = useRef(micPermission);
  const samplePlayerRef = useRef(new AudioClipPlayer());
  const sampleBlobCacheRef = useRef<Partial<Record<CloudVoiceAccent, Blob>>>({});
  const recorderRef = useRef(new VoiceRecorder());
  const asrRef = useRef(new ShadowAsrEngine());
  const cancelSpeechRef = useRef<(() => void) | null>(null);

  useEffect(() => () => {
    samplePlayerRef.current.stop();
    cancelSpeechRef.current?.();
    asrRef.current.abort();
    recorderRef.current.abort();
  }, []);

  const playSampleAudio = useCallback(
    (accentOverride?: CloudVoiceAccent, rateOverride?: number, options: { silentOnAutoplayBlock?: boolean } = {}) =>
      playSampleWithFallback({
        accent: accentOverride ?? settings.cloudVoiceAccent ?? 'us',
        rate: rateOverride ?? settings.playbackRate ?? 1.0,
        silentOnAutoplayBlock: Boolean(options.silentOnAutoplayBlock),
        player: samplePlayerRef.current,
        cache: sampleBlobCacheRef.current,
        cancelSpeechRef,
        setIsPlayingSample,
        setPlayProgress,
        setHasPlayedSample,
      }),
    [settings.cloudVoiceAccent, settings.playbackRate],
  );

  useEffect(() => {
    const prev = prevMicPermissionRef.current;
    prevMicPermissionRef.current = micPermission;
    if (micPermission === 'granted' && (prev === 'prompt' || prev === 'denied')) {
      setReturnedFromMicSetup(true);
      void playSampleAudio(undefined, undefined, { silentOnAutoplayBlock: true });
    }
  }, [micPermission, playSampleAudio]);

  const stopAndScoreSample = useCallback(async () => {
    setIsRecordingSample(false);
    setLiveMicLevel(0);
    const [rec, transcript] = await Promise.all([
      recorderRef.current.stop(),
      asrRef.current.stopAndReadTranscript(),
    ]);
    const spoken = await resolveSampleSpokenTranscript(rec, transcript, settings);
    if (spoken) {
      setSampleRecordedNoAsr(false);
      onSampleScoreChange(scoreShadowAttempt(ONBOARDING_SAMPLE_SENTENCE, spoken, 'en-US'));
      return;
    }
    const peakMax = rec?.peaks.reduce((m, v) => (v > m ? v : m), 0) ?? 0;
    if (rec && peakMax > 0.05) {
      onSampleScoreChange(null);
      setSampleRecordedNoAsr(true);
      return;
    }
    toast.warning(
      isEn ? 'No microphone audio detected. Check your mic or open Mic Setup.' : '未检测到麦克风声音，请检查麦克风或打开麦克风测试页',
      { action: { label: isEn ? 'Mic Setup' : '测试麦克风', onClick: onOpenMicSetup } },
    );
  }, [isEn, onOpenMicSetup, onSampleScoreChange, settings]);

  const handleToggleSampleRecord = useCallback(async () => {
    if (isRecordingSample) return stopAndScoreSample();
    if (micPermission === 'denied' || micPermission === 'prompt') {
      toast.info(isEn ? 'Grant microphone access once to practice speaking.' : '先在打开的页面点一次「允许麦克风」，即可马上开口试读');
      onOpenMicSetup();
      return;
    }
    samplePlayerRef.current.stop();
    cancelSpeechRef.current?.();
    cancelSpeechRef.current = null;
    setIsPlayingSample(false);
    onSampleScoreChange(null);
    setSampleRecordedNoAsr(false);
    setIsRecordingSample(true);
    await beginSampleRecordingCapture({
      selectedMicDeviceId: settings.selectedMicDeviceId,
      isEn,
      asr: asrRef.current,
      recorder: recorderRef.current,
      onSilenceFinalize: () => void stopAndScoreSample(),
      setLiveMicLevel,
      setIsRecordingSample,
      onOpenMicSetup,
    });
  }, [isEn, isRecordingSample, micPermission, onOpenMicSetup, onSampleScoreChange, settings.selectedMicDeviceId, stopAndScoreSample]);

  useSampleKeyboardShortcuts(() => void handleToggleSampleRecord(), () => void playSampleAudio());

  return {
    isPlayingSample, hasPlayedSample, playProgress, isRecordingSample,
    liveMicLevel, sampleRecordedNoAsr, returnedFromMicSetup,
    playSampleAudio, handleToggleSampleRecord,
  };
}
