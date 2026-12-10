import { useCallback, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { ScoreResult, ShadowUnit, UserSettings } from '../../../core/types';
import { logIgnoredError } from '../../../core/log';
import { buildMistakeId, computeScoreMistakeUpdates } from '../../../core/mistakes';
import { scoreShadowAttempt } from '../../../core/scoring';
import { computeNextComboState, evaluateReward } from '../../../core/rewards';
import type { SessionAction, SessionState } from '../../../core/session-machine';
import { bulkUpsertMistakeWords, getMistakeWordsByIds } from '../../../storage/db';
import type { RecordingResult } from '../../../audio/recorder';
import { isApiAsrConfigured, transcribeAudioViaApi } from '../../../audio/asr';
import type { AudioControl } from './useAudioControl';
import type { MicPermissionState } from './useMicPermission';
import { openMicSetupPage } from './navigation';

interface UseRecordingPipelineOptions {
  stateRef: React.RefObject<SessionState>;
  settingsRef: React.RefObject<UserSettings>;
  dispatch: React.Dispatch<SessionAction>;
  audioControl: AudioControl;
  setMicPermission: React.Dispatch<React.SetStateAction<MicPermissionState>>;
  refreshVaultAndStats: () => Promise<void>;
  scheduleCloudSyncRef: React.RefObject<() => void>;
}

function warnIfSilentRecording(rec: RecordingResult, locale: UserSettings['uiLocale']): void {
  const peakMax = rec.peaks.reduce((m, v) => (v > m ? v : m), 0);
  if (rec.durationMs < 600 || peakMax > 0.05) return;
  toast.warning(
    locale === 'en'
      ? 'No microphone input detected. Check hardware mute / USB or run Mic Test.'
      : '未检测到麦克风声音（全静音），请检查机身静音键/USB 或点击测试麦克风',
    {
      action: {
        label: locale === 'en' ? 'Mic Test' : '测试麦克风',
        onClick: openMicSetupPage,
      },
    },
  );
}

function getApiAsrProgressText(cfg: UserSettings): string {
  const isEn = cfg.uiLocale === 'en';
  if (cfg.asrProvider === 'shadolo-cloud') {
    return isEn ? 'Scoring with Shadolo Cloud…' : '正在云端极速识别…';
  }
  return isEn ? 'Transcribing with SenseVoice…' : '正在通过 SenseVoice 识别…';
}

async function resolveSpokenTranscript(
  rec: RecordingResult | null,
  browserTranscript: string,
  unit: ShadowUnit | undefined,
  cfg: UserSettings,
  useApiAsr: boolean,
  expectedToken: number,
  dispatch: React.Dispatch<SessionAction>,
): Promise<string> {
  if (!useApiAsr || !rec) return browserTranscript;
  dispatch({
    type: 'UPDATE_LIVE_TRANSCRIPT',
    token: expectedToken,
    text: getApiAsrProgressText(cfg),
  });
  try {
    return await transcribeAudioViaApi(rec.blob, cfg, {
      durationSec: Math.max(1, rec.durationMs / 1000),
      lang: unit?.lang || cfg.defaultLang,
    });
  } catch (err) {
    toast.warning(
      err instanceof Error ? err.message : 'ASR API failed; keeping audio comparison.',
    );
    return '';
  }
}

async function syncScoreMistakes(params: {
  score: ScoreResult;
  unit: ShadowUnit;
  cfg: UserSettings;
  expectedToken: number;
  playedRewardChime: boolean;
  stateRef: React.RefObject<SessionState>;
  settingsRef: React.RefObject<UserSettings>;
  audioControl: AudioControl;
  setLastAutoCapturedWords: React.Dispatch<React.SetStateAction<string[]>>;
  refreshVaultAndStats: () => Promise<void>;
  scheduleCloudSyncRef: React.RefObject<() => void>;
}): Promise<void> {
  const { score, unit, cfg, expectedToken, playedRewardChime } = params;
  try {
    const ids = Array.from(
      new Set(
        score.words
          .map((w) => buildMistakeId(w.word, unit.lang))
          .filter((id) => !id.endsWith(':')),
      ),
    );
    const existingMap = await getMistakeWordsByIds(ids);
    const update = computeScoreMistakeUpdates({
      score,
      existingMap,
      contextSentence: unit.text,
      sourceTitle: unit.sourceTitle,
      sourceUrl: unit.sourceUrl,
      lang: unit.lang,
      mode: cfg.mistakeCaptureMode,
    });
    params.setLastAutoCapturedWords(update.autoCapturedWords);

    if (update.upserts.length > 0) {
      await bulkUpsertMistakeWords(update.upserts);
      await params.refreshVaultAndStats();
      params.scheduleCloudSyncRef.current();
    }
    if (update.graduatedWords.length === 0) return;

    const label = update.graduatedWords.slice(0, 3).join(', ');
    toast.success(
      cfg.uiLocale === 'en'
        ? `Mastered & cleared from Mistakes: ${label}`
        : `✓ 已攻克毕业：${label}`,
    );
    if (cfg.rewardFeedbackMode !== 'full') return;

    params.audioControl.graduatedChimeTimerRef.current = setTimeout(() => {
      params.audioControl.graduatedChimeTimerRef.current = null;
      if (
        params.stateRef.current.phase === 'comparing' &&
        params.stateRef.current.attemptToken === expectedToken
      ) {
        params.audioControl.rewardSfxRef.current.playGraduated(
          params.settingsRef.current.rewardSoundVolume,
        );
      }
    }, playedRewardChime ? 280 : 0);
  } catch (err) {
    logIgnoredError('recording:mistake-sync', err);
  }
}

export function useRecordingPipeline({
  stateRef,
  settingsRef,
  dispatch,
  audioControl,
  setMicPermission,
  refreshVaultAndStats,
  scheduleCloudSyncRef,
}: UseRecordingPipelineOptions) {
  const [micLevel, setMicLevel] = useState(0);
  const [recordingElapsedMs, setRecordingElapsedMs] = useState(0);
  const [latestRecording, setLatestRecording] = useState<RecordingResult | null>(null);
  const [lastAutoCapturedWords, setLastAutoCapturedWords] = useState<string[]>([]);
  const latestRecordingRef = useRef<RecordingResult | null>(null);
  latestRecordingRef.current = latestRecording;

  const finalizeRecording = useCallback(
    async (expectedToken: number): Promise<{ playedRewardChime: boolean }> => {
      const unit = stateRef.current.units[stateRef.current.currentIndex];
      const cfg = settingsRef.current;
      const useApiAsr = cfg.enableAsrScoring && isApiAsrConfigured(cfg);

      const [rec, browserTranscript] = await Promise.all([
        audioControl.recorderRef.current.stop(),
        useApiAsr ? Promise.resolve('') : audioControl.asrRef.current.stopAndReadTranscript(),
      ]);
      setMicLevel(0);

      if (expectedToken !== stateRef.current.attemptToken) {
        return { playedRewardChime: false };
      }
      if (rec) {
        setLatestRecording(rec);
        warnIfSilentRecording(rec, cfg.uiLocale);
      }

      const spokenText = await resolveSpokenTranscript(
        rec,
        browserTranscript,
        unit,
        cfg,
        useApiAsr,
        expectedToken,
        dispatch,
      );
      if (expectedToken !== stateRef.current.attemptToken) {
        return { playedRewardChime: false };
      }

      const canScore = Boolean(
        unit && cfg.enableAsrScoring && (useApiAsr || audioControl.asrRef.current.isSupported()),
      );
      const score = canScore && unit ? scoreShadowAttempt(unit.text, spokenText, unit.lang) : null;
      const nextCombo = computeNextComboState(
        {
          comboStreak: stateRef.current.comboStreak,
          bestComboStreak: stateRef.current.bestComboStreak,
          lastComboUnitIndex: stateRef.current.lastComboUnitIndex,
        },
        score?.score ?? null,
        stateRef.current.currentIndex,
      );

      dispatch({ type: 'FINISH_RECORDING', token: expectedToken, score });

      let playedRewardChime = false;
      if (score && cfg.rewardFeedbackMode === 'full') {
        const evaluation = evaluateReward(score.score, nextCombo.comboStreak);
        playedRewardChime = audioControl.rewardSfxRef.current.playTier(
          evaluation,
          cfg.rewardSoundVolume,
        );
      }

      if (score && unit) {
        await syncScoreMistakes({
          score,
          unit,
          cfg,
          expectedToken,
          playedRewardChime,
          stateRef,
          settingsRef,
          audioControl,
          setLastAutoCapturedWords,
          refreshVaultAndStats,
          scheduleCloudSyncRef,
        });
      } else {
        setLastAutoCapturedWords([]);
      }

      return { playedRewardChime };
    },
    [audioControl, dispatch, refreshVaultAndStats, scheduleCloudSyncRef, settingsRef, stateRef],
  );

  const beginRecording = useCallback(
    async (token: number, options: { ptt?: boolean; silenceAutoFinalize?: boolean } = {}) => {
      const unit = stateRef.current.units[stateRef.current.currentIndex];
      if (!unit) return;

      const cfg = settingsRef.current;
      const useApiAsr = cfg.enableAsrScoring && isApiAsrConfigured(cfg);
      setRecordingElapsedMs(0);
      setLatestRecording(null);
      setLastAutoCapturedWords([]);

      try {
        await audioControl.recorderRef.current.start({
          deviceId: cfg.selectedMicDeviceId || undefined,
          maxDurationMs: 22000,
          silenceTimeoutMs: useApiAsr && options.silenceAutoFinalize ? 1600 : undefined,
          onLevel: (level, elapsedMs) => {
            setMicLevel(level);
            setRecordingElapsedMs(elapsedMs);
          },
          onSilenceFinalize: () => {
            if (useApiAsr && options.silenceAutoFinalize && !stateRef.current.pttActive) {
              void finalizeRecording(token);
            }
          },
          onMaxDuration: () => void finalizeRecording(token),
        });
        setMicPermission('granted');
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : 'Microphone permission was denied.';
        if (/permission|dismissed|denied|notallowed/i.test(rawMsg)) {
          setMicPermission(rawMsg.toLowerCase().includes('denied') ? 'denied' : 'prompt');
        }
        dispatch({ type: 'SET_ERROR', message: `Microphone unavailable: ${rawMsg}` });
        return;
      }

      if (useApiAsr) {
        audioControl.setAsrMode('api');
        return;
      }
      if (cfg.enableAsrScoring && audioControl.asrRef.current.isSupported()) {
        audioControl.asrRef.current.start({
          lang: unit.lang,
          silenceTimeoutMs: options.silenceAutoFinalize ? 2000 : undefined,
          maxTimeoutMs: 21000,
          onInterim: (text) => dispatch({ type: 'UPDATE_LIVE_TRANSCRIPT', token, text }),
          onSilenceFinalize: () => {
            if (options.silenceAutoFinalize && !stateRef.current.pttActive) {
              void finalizeRecording(token);
            }
          },
        });
        audioControl.setAsrMode(audioControl.asrRef.current.getPrivacyMode());
        return;
      }
      audioControl.setAsrMode('off');
    },
    [audioControl, dispatch, finalizeRecording, setMicPermission, settingsRef, stateRef],
  );

  const handleToggleRecord = useCallback(() => {
    if (stateRef.current.phase === 'recording') {
      void finalizeRecording(stateRef.current.attemptToken);
      return;
    }
    audioControl.stopAllAudio();
    const tok = stateRef.current.attemptToken + 1;
    dispatch({ type: 'START_RECORDING', ptt: false });
    void beginRecording(tok, { silenceAutoFinalize: true });
  }, [audioControl, beginRecording, dispatch, finalizeRecording, stateRef]);

  return {
    micLevel,
    setMicLevel,
    recordingElapsedMs,
    latestRecording,
    latestRecordingRef,
    lastAutoCapturedWords,
    setLastAutoCapturedWords,
    finalizeRecording,
    beginRecording,
    handleToggleRecord,
  };
}
