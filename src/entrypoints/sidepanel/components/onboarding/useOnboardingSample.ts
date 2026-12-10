import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { CloudVoiceAccent, ScoreResult, UserSettings } from '../../../../core/types';
import { scoreShadowAttempt } from '../../../../core/scoring';
import { logIgnoredError } from '../../../../core/log';
import { AudioClipPlayer, speakWithBrowserSynthesis } from '../../../../audio/waveform';
import { VoiceRecorder } from '../../../../audio/recorder';
import { isApiAsrConfigured, ShadowAsrEngine, transcribeAudioViaApi } from '../../../../audio/asr';

export const ONBOARDING_SAMPLE_SENTENCE = 'Shadowing builds natural rhythm and confidence.';

function resolveBundledSampleUrl(accent: CloudVoiceAccent): string {
  const path = accent === 'uk' ? '/audio/onboarding-uk.mp3' : '/audio/onboarding-us.mp3';
  return typeof chrome !== 'undefined' && chrome.runtime?.getURL
    ? chrome.runtime.getURL(path)
    : path;
}

interface UseOnboardingSampleOptions {
  settings: UserSettings;
  micPermission: 'checking' | 'granted' | 'prompt' | 'denied';
  isEn: boolean;
  onSampleScoreChange: (score: ScoreResult | null) => void;
  onOpenMicSetup: () => void;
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

  useEffect(() => {
    return () => {
      samplePlayerRef.current.stop();
      cancelSpeechRef.current?.();
      asrRef.current.abort();
      recorderRef.current.abort();
    };
  }, []);

  const playSampleAudio = useCallback(
    async (
      accentOverride?: CloudVoiceAccent,
      rateOverride?: number,
      options: { silentOnAutoplayBlock?: boolean } = {},
    ) => {
      const accent = accentOverride ?? settings.cloudVoiceAccent ?? 'us';
      const rate = rateOverride ?? settings.playbackRate ?? 1.0;

      cancelSpeechRef.current?.();
      cancelSpeechRef.current = null;
      samplePlayerRef.current.stop();
      setIsPlayingSample(true);
      setPlayProgress(0.03);

      try {
        let blob = sampleBlobCacheRef.current[accent];
        if (!blob) {
          const resp = await fetch(resolveBundledSampleUrl(accent));
          if (!resp.ok) throw new Error(`Sample audio unavailable (${resp.status})`);
          blob = await resp.blob();
          sampleBlobCacheRef.current[accent] = blob;
        }
        await samplePlayerRef.current.playBlob(blob, { rate, onProgress: setPlayProgress });
        setHasPlayedSample(true);
      } catch (err) {
        logIgnoredError('onboarding:sample-audio', err);
        if (options.silentOnAutoplayBlock) {
          setPlayProgress(0);
          return;
        }
        const handle = speakWithBrowserSynthesis(
          ONBOARDING_SAMPLE_SENTENCE,
          accent === 'uk' ? 'en-GB' : 'en-US',
          rate,
        );
        cancelSpeechRef.current = handle.cancel;
        await handle.promise.catch((synthErr) =>
          logIgnoredError('onboarding:sample-speech-fallback', synthErr),
        );
        setHasPlayedSample(true);
      } finally {
        setIsPlayingSample(false);
      }
    },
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
    let spoken = transcript.trim();
    if (!spoken && rec && settings.asrProvider === 'openai-compat' && isApiAsrConfigured(settings)) {
      try {
        spoken = await transcribeAudioViaApi(rec.blob, settings, {
          durationSec: Math.max(1, rec.durationMs / 1000),
          lang: 'en-US',
        });
      } catch (err) {
        logIgnoredError('onboarding:asr-fallback', err);
      }
    }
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
      isEn
        ? 'No microphone audio detected. Check your mic or open Mic Setup.'
        : '未检测到麦克风声音，请检查麦克风或打开麦克风测试页',
      { action: { label: isEn ? 'Mic Setup' : '测试麦克风', onClick: onOpenMicSetup } },
    );
  }, [isEn, onOpenMicSetup, onSampleScoreChange, settings]);

  const handleToggleSampleRecord = useCallback(async () => {
    if (isRecordingSample) {
      await stopAndScoreSample();
      return;
    }
    if (micPermission === 'denied' || micPermission === 'prompt') {
      toast.info(
        isEn
          ? 'Grant microphone access once to practice speaking.'
          : '先在打开的页面点一次「允许麦克风」，即可马上开口试读',
      );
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

    try {
      await asrRef.current.prepare('en-US', true);
      asrRef.current.start({
        lang: 'en-US',
        silenceTimeoutMs: 1800,
        maxTimeoutMs: 12000,
        onSilenceFinalize: () => void stopAndScoreSample(),
      });
      await recorderRef.current.start({
        deviceId: settings.selectedMicDeviceId || undefined,
        onLevel: setLiveMicLevel,
      });
    } catch (err) {
      logIgnoredError('onboarding:start-rec', err);
      setIsRecordingSample(false);
      asrRef.current.abort();
      toast.warning(
        isEn ? 'Microphone unavailable. Open Mic Setup to allow.' : '无法启动麦克风，请先完成麦克风授权',
      );
      onOpenMicSetup();
    }
  }, [
    isEn,
    isRecordingSample,
    micPermission,
    onOpenMicSetup,
    onSampleScoreChange,
    settings.selectedMicDeviceId,
    stopAndScoreSample,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        void handleToggleSampleRecord();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        void playSampleAudio();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleToggleSampleRecord, playSampleAudio]);

  return {
    isPlayingSample,
    hasPlayedSample,
    playProgress,
    isRecordingSample,
    liveMicLevel,
    sampleRecordedNoAsr,
    returnedFromMicSetup,
    playSampleAudio,
    handleToggleSampleRecord,
  };
}
