import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { BookOpen, Mic, Settings } from 'lucide-react';
import { Toaster, toast } from 'sonner';
import {
  DEFAULT_SETTINGS,
  getVideoPlatformLabel,
  isVideoSegmentAudio,
  isVideoSourceKind,
  type AsrPrivacyMode,
  type CaptionTrackInfo,
  type IncomingContentPayload,
  type LoopSetting,
  type MistakeStatus,
  type MistakeWordEntry,
  type RuntimeMessage,
  type SavedCard,
  type ShadowMode,
  type ShadowUnit,
  type UiLocale,
  type UserSettings,
} from '../../core/types';
import { t } from '../../core/i18n';
import {
  buildManualMistakeEntry,
  buildMistakeId,
  computeScoreMistakeUpdates,
  formatMistakesAsTsv,
  normalizeMistakeWord,
} from '../../core/mistakes';
import {
  detectLanguageFromText,
  mergeSegmentsIntoSentences,
  resolveVideoPlaybackWindow,
  splitTextIntoSentences,
} from '../../core/segmentation';
import { scoreShadowAttempt } from '../../core/scoring';
import {
  computeNextComboState,
  evaluateReward,
  summarizeSessionScores,
} from '../../core/rewards';
import {
  createInitialSessionState,
  sessionReducer,
} from '../../core/session-machine';
import {
  bulkUpsertMistakeWords,
  clearTtsCache,
  deleteMistakeWord,
  deleteSavedCard,
  getCachedTts,
  getMistakeWordsByIds,
  getRecording,
  getSessionProgressByUrl,
  getStorageStats,
  listMistakeWords,
  listSavedCards,
  saveRecording,
  setMistakeWordStatus,
  upsertMistakeWord,
  upsertSavedCard,
  upsertSessionProgress,
  type StorageStats,
} from '../../storage/db';
import { loadSettings, onSettingsChanged, saveSettings } from '../../storage/settings';
import { synthesizeSentenceAudio } from '../../tts/providers';
import { AudioClipPlayer, speakWithBrowserSynthesis } from '../../audio/waveform';
import { RewardSoundEngine } from '../../audio/reward-sfx';
import { VoiceRecorder, type RecordingResult } from '../../audio/recorder';
import {
  isApiAsrConfigured,
  mapCaptionLangToBcp47,
  ShadowAsrEngine,
  transcribeAudioViaApi,
} from '../../audio/asr';
import { PracticeStage } from './components/PracticeStage';
import { QueueView, VaultView } from './components/QueueAndVault';
import { SettingsView } from './components/SettingsView';

type MainTab = 'practice' | 'queue' | 'vault';

const SPEED_STEPS = [0.7, 0.85, 1.0, 1.15, 1.3];
const LOOP_STEPS: LoopSetting[] = [1, 2, 3, 'infinite'];
const LOCALE_STEPS: UiLocale[] = ['zh', 'en', 'bilingual'];
const PENDING_PAYLOAD_KEY = 'shadolo_pending_payload';

function openBuiltInGuide(): void {
  if (typeof chrome !== 'undefined' && chrome.tabs?.create && chrome.runtime?.getURL) {
    void chrome.tabs.create({ url: chrome.runtime.getURL('/guide.html') });
    return;
  }
  window.open('/guide.html', '_blank', 'noopener');
}

function openMicSetupPage(): void {
  if (typeof chrome !== 'undefined' && chrome.tabs?.create && chrome.runtime?.getURL) {
    void chrome.tabs.create({ url: chrome.runtime.getURL('/mic-setup.html') });
    return;
  }
  window.open('/mic-setup.html', '_blank', 'noopener');
}

export const App: React.FC = () => {
  const [tab, setTab] = useState<MainTab>('practice');
  const [vaultSubTab, setVaultSubTab] = useState<'words' | 'sentences'>('words');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [state, dispatch] = useReducer(sessionReducer, undefined, () =>
    createInitialSessionState(),
  );
  const [tracks, setTracks] = useState<CaptionTrackInfo[]>([]);
  const [activeTrackCode, setActiveTrackCode] = useState<string>('');
  const [savedCards, setSavedCards] = useState<SavedCard[]>([]);
  const [mistakeWords, setMistakeWords] = useState<MistakeWordEntry[]>([]);
  const [lastAutoCapturedWords, setLastAutoCapturedWords] = useState<string[]>([]);
  const [storageStats, setStorageStats] = useState<StorageStats>({
    ttsBytes: 0,
    ttsCount: 0,
    recordingBytes: 0,
    recordingCount: 0,
    savedCardCount: 0,
    mistakeWordCount: 0,
  });

  const mistakeWordsMap = useMemo(() => {
    const map = new Map<string, MistakeWordEntry>();
    for (const entry of mistakeWords) {
      map.set(entry.id, entry);
    }
    return map;
  }, [mistakeWords]);

  // Live audio telemetry
  const [sourceProgress, setSourceProgress] = useState(0);
  const [userProgress, setUserProgress] = useState(0);
  const [comparingTrack, setComparingTrack] = useState<'idle' | 'original' | 'user'>('idle');
  const [micLevel, setMicLevel] = useState(0);
  const [recordingElapsedMs, setRecordingElapsedMs] = useState(0);
  const [latestRecording, setLatestRecording] = useState<RecordingResult | null>(null);
  const [asrMode, setAsrMode] = useState<AsrPrivacyMode>('off');
  const [micPermission, setMicPermission] = useState<'checking' | 'granted' | 'prompt' | 'denied'>('checking');

  // Refs for imperative audio engines & latest state inside listeners
  const stateRef = useRef(state);
  stateRef.current = state;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const latestRecordingRef = useRef<RecordingResult | null>(null);
  latestRecordingRef.current = latestRecording;

  const sourcePlayerRef = useRef(new AudioClipPlayer());
  const userPlayerRef = useRef(new AudioClipPlayer());
  const wordPreviewPlayerRef = useRef(new AudioClipPlayer());
  const rewardSfxRef = useRef(new RewardSoundEngine());
  const speechCancelRef = useRef<(() => void) | null>(null);
  const recorderRef = useRef(new VoiceRecorder());
  const asrRef = useRef(new ShadowAsrEngine());
  const activeTabIdRef = useRef<number>(-1);
  const lastPayloadRef = useRef<IncomingContentPayload | null>(null);
  const ytProgressRafRef = useRef<number | null>(null);
  const syncDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pttCompareDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const graduatedChimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const comparingAbortedRef = useRef(false);

  const currentUnit: ShadowUnit | undefined = state.units[state.currentIndex];

  const refreshVaultAndStats = useCallback(async () => {
    const [cards, mistakes, stats] = await Promise.all([
      listSavedCards(),
      listMistakeWords(),
      getStorageStats(),
    ]);
    setSavedCards(cards);
    setMistakeWords(mistakes);
    setStorageStats(stats);
  }, []);

  // Auto-check microphone permission on Side Panel open and stay live-synced when granted in mic-setup.html
  useEffect(() => {
    let statusRef: PermissionStatus | null = null;
    let active = true;
    const syncPerm = async () => {
      try {
        if (navigator.permissions?.query) {
          const status = await navigator.permissions.query({
            name: 'microphone' as PermissionName,
          });
          if (!active) return;
          statusRef = status;
          setMicPermission(status.state as 'granted' | 'prompt' | 'denied');
          status.onchange = () => {
            if (active) setMicPermission(status.state as 'granted' | 'prompt' | 'denied');
          };
          return;
        }
      } catch {
        // Fallback when Permissions API is unavailable
      }
      if (active) setMicPermission('prompt');
    };
    void syncPerm();
    const onFocus = () => {
      void syncPerm();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      window.removeEventListener('focus', onFocus);
      if (statusRef) statusRef.onchange = null;
    };
  }, []);
  // Apply Acoustic Studio light/dark theme to document root
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      if (settings.theme === 'dark') {
        root.dataset.theme = 'dark';
      } else if (settings.theme === 'light') {
        root.dataset.theme = 'light';
      } else {
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        root.dataset.theme = prefersDark ? 'dark' : 'light';
      }
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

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
    if (syncDelayTimerRef.current !== null) {
      clearTimeout(syncDelayTimerRef.current);
      syncDelayTimerRef.current = null;
    }
    if (pttCompareDelayTimerRef.current !== null) {
      clearTimeout(pttCompareDelayTimerRef.current);
      pttCompareDelayTimerRef.current = null;
    }
    if (graduatedChimeTimerRef.current !== null) {
      clearTimeout(graduatedChimeTimerRef.current);
      graduatedChimeTimerRef.current = null;
    }
    const unit = stateRef.current.units[stateRef.current.currentIndex];
    if (unit && isVideoSegmentAudio(unit.audio) && unit.audio.tabId > 0) {
      void chrome.runtime
        .sendMessage({ type: 'SHADOLO_VIDEO_PAUSE', tabId: unit.audio.tabId } satisfies RuntimeMessage)
        .catch(() => {});
    }
  }, []);

  const updateSettingsPersisted = useCallback((next: UserSettings) => {
    setSettings(next);
    void saveSettings(next);
  }, []);

  // --- Recording & Scoring Pipeline ---
  const finalizeRecording = useCallback(
    async (expectedToken: number): Promise<{ playedRewardChime: boolean }> => {
      const unit = stateRef.current.units[stateRef.current.currentIndex];
      const cfg = settingsRef.current;
      const useApiAsr = cfg.enableAsrScoring && isApiAsrConfigured(cfg);

      const [rec, browserTranscript] = await Promise.all([
        recorderRef.current.stop(),
        useApiAsr ? Promise.resolve('') : asrRef.current.stopAndReadTranscript(),
      ]);

      setMicLevel(0);

      if (expectedToken !== stateRef.current.attemptToken) {
        return { playedRewardChime: false };
      }
      if (rec) {
        setLatestRecording(rec);
        const peakMax = rec.peaks.reduce((m, v) => (v > m ? v : m), 0);
        if (rec.durationMs >= 600 && peakMax <= 0.05) {
          toast.warning(
            cfg.uiLocale === 'en'
              ? 'No microphone input detected. Check hardware mute / USB or run Mic Test.'
              : '未检测到麦克风声音（全静音），请检查机身静音键/USB 或点击测试麦克风',
            {
              action: {
                label: cfg.uiLocale === 'en' ? 'Mic Test' : '测试麦克风',
                onClick: openMicSetupPage,
              },
            },
          );
        }
      }

      let spokenText = browserTranscript;
      if (useApiAsr && rec) {
        dispatch({
          type: 'UPDATE_LIVE_TRANSCRIPT',
          token: expectedToken,
          text:
            cfg.uiLocale === 'en'
              ? 'Transcribing with SenseVoice…'
              : '正在通过 SenseVoice 识别…',
        });
        try {
          spokenText = await transcribeAudioViaApi(rec.blob, cfg);
        } catch (err) {
          toast.warning(
            err instanceof Error ? err.message : 'ASR API failed; keeping audio comparison.',
          );
          spokenText = '';
        }
      }

      if (expectedToken !== stateRef.current.attemptToken) {
        return { playedRewardChime: false };
      }

      const score =
        unit && cfg.enableAsrScoring && (useApiAsr || asrRef.current.isSupported())
          ? scoreShadowAttempt(unit.text, spokenText, unit.lang)
          : null;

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
        playedRewardChime = rewardSfxRef.current.playTier(evaluation, cfg.rewardSoundVolume);
      }

      // Update Mistake Notebook (noise-filtered auto-capture + 2x consecutive correct graduation)
      if (score && unit) {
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
          setLastAutoCapturedWords(update.autoCapturedWords);
          if (update.upserts.length > 0) {
            await bulkUpsertMistakeWords(update.upserts);
            await refreshVaultAndStats();
          }
          if (update.graduatedWords.length > 0) {
            const label = update.graduatedWords.slice(0, 3).join(', ');
            toast.success(
              cfg.uiLocale === 'en'
                ? `Mastered & cleared from Mistakes: ${label}`
                : `✓ 已攻克毕业：${label}`,
            );
            if (cfg.rewardFeedbackMode === 'full') {
              const delay = playedRewardChime ? 280 : 0;
              graduatedChimeTimerRef.current = setTimeout(() => {
                graduatedChimeTimerRef.current = null;
                if (
                  stateRef.current.phase === 'comparing' &&
                  stateRef.current.attemptToken === expectedToken
                ) {
                  rewardSfxRef.current.playGraduated(settingsRef.current.rewardSoundVolume);
                }
              }, delay);
            }
          }
        } catch {
          // Never block practice flow if IndexedDB update fails
        }
      } else {
        setLastAutoCapturedWords([]);
      }

      return { playedRewardChime };
    },
    [refreshVaultAndStats],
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
        await recorderRef.current.start({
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
          onMaxDuration: () => {
            void finalizeRecording(token);
          },
        });
        setMicPermission('granted');
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : 'Microphone permission was denied.';
        if (/permission|dismissed|denied|notallowed/i.test(rawMsg)) {
          setMicPermission(rawMsg.toLowerCase().includes('denied') ? 'denied' : 'prompt');
        }
        dispatch({
          type: 'SET_ERROR',
          message: `Microphone unavailable: ${rawMsg}`,
        });
        return;
      }

      if (useApiAsr) {
        setAsrMode('api');
      } else if (cfg.enableAsrScoring && asrRef.current.isSupported()) {
        asrRef.current.start({
          lang: unit.lang,
          silenceTimeoutMs: options.silenceAutoFinalize ? 2000 : undefined,
          maxTimeoutMs: 21000,
          onInterim: (text) => {
            dispatch({ type: 'UPDATE_LIVE_TRANSCRIPT', token, text });
          },
          onSilenceFinalize: () => {
            if (options.silenceAutoFinalize && !stateRef.current.pttActive) {
              void finalizeRecording(token);
            }
          },
        });
        setAsrMode(asrRef.current.getPrivacyMode());
      } else {
        setAsrMode('off');
      }
    },
    [finalizeRecording],
  );

  // --- Unified Source Playback (YouTube Segment OR Cached TTS Blob OR Browser SpeechSynthesis) ---
  const playUnitAtIndex = useCallback(
    async (index: number, unitsOverride?: ShadowUnit[]) => {
      stopAllAudio();
      recorderRef.current.abort();
      asrRef.current.abort();
      setMicLevel(0);
      setSourceProgress(0);
      setUserProgress(0);
      setLastAutoCapturedWords([]);

      const list = unitsOverride ?? stateRef.current.units;
      const unit = list[index];
      if (!unit) return;

      const cfg = settingsRef.current;

      // Prepare ASR mode cleanly inside user interaction turn
      if (cfg.enableAsrScoring && isApiAsrConfigured(cfg)) {
        setAsrMode('api');
      } else if (cfg.enableAsrScoring && asrRef.current.isSupported()) {
        void asrRef.current.prepare(unit.lang, cfg.preferOnDeviceAsr).then((m) => setAsrMode(m));
      } else {
        setAsrMode('off');
      }

      let resolvedAudio = unit.audio;
      let ttsBlob: Blob | undefined;

      // If non-video unit needs TTS synthesis (first play OR user switched model/voice/provider)
      if (!isVideoSegmentAudio(unit.audio)) {
        const expectedVoice =
          cfg.ttsProvider === 'google-cloud'
            ? cfg.googleCloud.voice
            : cfg.ttsProvider === 'gemini'
              ? cfg.gemini.voice
              : cfg.ttsProvider === 'openai-compat'
                ? cfg.openaiCompat.voice
                : cfg.ttsProvider === 'azure'
                  ? cfg.azure.voice
                  : cfg.ttsProvider === 'elevenlabs'
                    ? cfg.elevenlabs.voiceId
                    : '';

        if (
          unit.audio.kind === 'tts-blob' &&
          unit.audio.provider === cfg.ttsProvider &&
          unit.audio.voice === expectedVoice
        ) {
          const cached = await getCachedTts(unit.audio.cacheKey);
          if (cached) {
            ttsBlob = cached.blob;
          }
        }
        if (!ttsBlob) {
          dispatch({ type: 'START_SYNTHESIZE' });
          const synth = await synthesizeSentenceAudio(unit.text, unit.lang, cfg, {
            allowFallback: true,
          });
          resolvedAudio = synth.audio;
          ttsBlob = synth.blob;
          if (synth.fallbackReason) {
            toast.warning(`BYOK TTS fallback to Browser Voice: ${synth.fallbackReason}`);
          }
          dispatch({ type: 'SYNTHESIZE_READY', unitIndex: index, audio: resolvedAudio });
          void refreshVaultAndStats();
        }
      }

      dispatch({ type: 'PLAY_SOURCE', index });
      const playToken = stateRef.current.attemptToken + 1;

      // Silent Lookahead = 1: pre-synthesize the next article sentence in the background!
      const nextUnit = list[index + 1];
      if (nextUnit && nextUnit.audio.kind === 'speech-synthesis') {
        void synthesizeSentenceAudio(nextUnit.text, nextUnit.lang, cfg, { allowFallback: true })
          .then(() => refreshVaultAndStats())
          .catch(() => {});
      }

      // If Sync Shadow mode, arm mic 380ms after source starts
      if (stateRef.current.mode === 'sync-shadow') {
        syncDelayTimerRef.current = setTimeout(() => {
          if (stateRef.current.phase === 'playing_source') {
            void beginRecording(stateRef.current.attemptToken, { silenceAutoFinalize: false });
          }
        }, 380);
      }

      // Case A: Native video segment (YouTube / Netflix) via rVFC/rAF with adaptive lead-in + tail padding
      if (isVideoSegmentAudio(resolvedAudio)) {
        const padded = resolveVideoPlaybackWindow(resolvedAudio, cfg.segmentTailBufferMs);
        const durMs = Math.max(400, padded.endMs - padded.startMs);
        const started = performance.now();
        const tick = () => {
          if (stateRef.current.phase !== 'playing_source') return;
          const elapsed = (performance.now() - started) * cfg.playbackRate;
          setSourceProgress(Math.min(0.98, elapsed / durMs));
          ytProgressRafRef.current = requestAnimationFrame(tick);
        };
        ytProgressRafRef.current = requestAnimationFrame(tick);

        await chrome.runtime.sendMessage({
          type: 'SHADOLO_VIDEO_PLAY_SEGMENT',
          tabId: resolvedAudio.tabId,
          startMs: padded.startMs,
          endMs: padded.endMs,
          rate: cfg.playbackRate,
        } satisfies RuntimeMessage);
        return;
      }

      // Case B: Cached/Synthesized Audio Blob
      if (resolvedAudio.kind === 'tts-blob' && ttsBlob) {
        try {
          await sourcePlayerRef.current.playBlob(ttsBlob, {
            rate: cfg.playbackRate,
            onProgress: (r) => setSourceProgress(r),
          });
        } catch (err) {
          dispatch({
            type: 'SET_ERROR',
            message: err instanceof Error ? err.message : 'TTS playback failed',
          });
          return;
        }
        if (stateRef.current.phase !== 'playing_source') return;
        handleSourcePlaybackCompleted(playToken);
        return;
      }

      // Case C: Zero-config Browser SpeechSynthesis fallback
      const { promise, cancel } = speakWithBrowserSynthesis(
        unit.text,
        unit.lang,
        cfg.playbackRate,
        (r) => setSourceProgress(r),
      );
      speechCancelRef.current = cancel;
      try {
        await promise;
      } catch (err) {
        dispatch({
          type: 'SET_ERROR',
          message: err instanceof Error ? err.message : 'Browser speech playback failed',
        });
        return;
      }
      if (stateRef.current.phase !== 'playing_source') return;
      handleSourcePlaybackCompleted(playToken);
    },
    [beginRecording, refreshVaultAndStats, stopAllAudio],
  );

  const handleSourcePlaybackCompleted = useCallback(
    (_playToken?: number) => {
      if (ytProgressRafRef.current !== null) {
        cancelAnimationFrame(ytProgressRafRef.current);
        ytProgressRafRef.current = null;
      }
      setSourceProgress(1);

      if (stateRef.current.phase !== 'playing_source') return;

      if (stateRef.current.mode === 'sync-shadow') {
        // Give 650ms tail buffer for user to finish final syllable, then finalize
        const activeTok = stateRef.current.attemptToken;
        dispatch({ type: 'SOURCE_ENDED' });
        setTimeout(() => {
          if (stateRef.current.phase === 'recording' && stateRef.current.attemptToken === activeTok) {
            void finalizeRecording(activeTok);
          }
        }, 650);
        return;
      }

      // Listen & Repeat: transition to recording and start mic + ASR with 2s silence finalize
      const nextToken = stateRef.current.attemptToken + 1;
      dispatch({ type: 'SOURCE_ENDED' });
      void beginRecording(nextToken, { silenceAutoFinalize: true });
    },
    [beginRecording, finalizeRecording],
  );

  // --- Original / User / Sequential A→B Compare Players ---
  const playOriginalOnly = useCallback(async () => {
    const unit = stateRef.current.units[stateRef.current.currentIndex];
    if (!unit) return;
    stopAllAudio();
    comparingAbortedRef.current = false;
    setComparingTrack('original');
    setSourceProgress(0);

    if (isVideoSegmentAudio(unit.audio)) {
      const padded = resolveVideoPlaybackWindow(
        unit.audio,
        settingsRef.current.segmentTailBufferMs,
      );
      const durMs = Math.max(400, padded.endMs - padded.startMs);
      await chrome.runtime.sendMessage({
        type: 'SHADOLO_VIDEO_PLAY_SEGMENT',
        tabId: unit.audio.tabId,
        startMs: padded.startMs,
        endMs: padded.endMs,
        rate: settingsRef.current.playbackRate,
      } satisfies RuntimeMessage);
      await new Promise<void>((r) =>
        setTimeout(r, Math.round(durMs / settingsRef.current.playbackRate) + 120),
      );
    } else if (unit.audio.kind === 'tts-blob') {
      const cached = await getCachedTts(unit.audio.cacheKey);
      if (cached) {
        await sourcePlayerRef.current.playBlob(cached.blob, {
          rate: settingsRef.current.playbackRate,
          onProgress: (r) => setSourceProgress(r),
        });
      }
    } else {
      const { promise, cancel } = speakWithBrowserSynthesis(
        unit.text,
        unit.lang,
        settingsRef.current.playbackRate,
        (r) => setSourceProgress(r),
      );
      speechCancelRef.current = cancel;
      await promise;
    }
    if (!comparingAbortedRef.current) {
      setComparingTrack('idle');
    }
  }, [stopAllAudio]);

  const playUserOnly = useCallback(async () => {
    const rec = latestRecordingRef.current;
    if (!rec) return;
    stopAllAudio();
    comparingAbortedRef.current = false;
    setComparingTrack('user');
    setUserProgress(0);
    await userPlayerRef.current.playBlob(rec.blob, {
      rate: 1.0,
      onProgress: (r) => setUserProgress(r),
    });
    if (!comparingAbortedRef.current) {
      setComparingTrack('idle');
    }
  }, [stopAllAudio]);

  const playCompareAB = useCallback(async () => {
    const rec = latestRecordingRef.current;
    if (!rec) return;
    await playOriginalOnly();
    if (comparingAbortedRef.current) return;
    await new Promise((r) => setTimeout(r, 240));
    if (comparingAbortedRef.current) return;
    await playUserOnly();
  }, [playOriginalOnly, playUserOnly]);

  const schedulePttAutoCompare = useCallback(
    (expectedToken: number, playedRewardChime: boolean) => {
      if (!settingsRef.current.pttAutoCompare) return;
      if (!playedRewardChime) {
        void playCompareAB();
        return;
      }
      if (pttCompareDelayTimerRef.current !== null) {
        clearTimeout(pttCompareDelayTimerRef.current);
      }
      pttCompareDelayTimerRef.current = setTimeout(() => {
        pttCompareDelayTimerRef.current = null;
        if (
          stateRef.current.phase === 'comparing' &&
          stateRef.current.attemptToken === expectedToken
        ) {
          void playCompareAB();
        }
      }, 240);
    },
    [playCompareAB],
  );

  // --- Load Incoming Payload (YouTube / Netflix / Selection / Article) ---
  const loadIncomingPayload = useCallback(
    async (
      payload: IncomingContentPayload,
      options?: {
        keepSettingsOpen?: boolean;
        autoPlay?: boolean;
        resumeAtMs?: number;
        chunkingPreset?: UserSettings['chunkingPreset'];
      },
    ) => {
      stopAllAudio();
      recorderRef.current.abort();
      asrRef.current.abort();
      if (!options?.keepSettingsOpen) {
        setSettingsOpen(false);
        setTab('practice');
      }
      activeTabIdRef.current = payload.tabId;
      lastPayloadRef.current = payload;

      const chunkPreset = options?.chunkingPreset ?? settingsRef.current.chunkingPreset;
      const sessionId = `${payload.sourceKind}:${payload.sourceUrl}`;
      let units: ShadowUnit[] = [];

      if (isVideoSourceKind(payload.sourceKind) && payload.segments && payload.segments.length > 0) {
        const videoPlatform = payload.sourceKind;
        const lang = mapCaptionLangToBcp47(payload.activeTrackLang || settingsRef.current.defaultLang);
        const trackList = payload.tracks ?? [];
        setTracks(trackList);
        const firstTrack = trackList[0];
        setActiveTrackCode(
          payload.activeTrackId ||
            payload.activeTrackLang ||
            firstTrack?.trackId ||
            firstTrack?.languageCode ||
            '',
        );
        const sentences = mergeSegmentsIntoSentences(payload.segments, lang, chunkPreset);
        const audioKind = videoPlatform === 'netflix' ? 'netflix-segment' : 'youtube-segment';
        units = sentences.map((s, idx) => ({
          id: `${sessionId}#${idx}`,
          sessionId,
          index: idx,
          text: s.text,
          lang,
          sourceKind: videoPlatform,
          sourceUrl: payload.sourceUrl,
          sourceTitle: payload.sourceTitle,
          audio: {
            kind: audioKind,
            videoId: payload.videoId || '',
            tabId: payload.tabId,
            startMs: s.startMs,
            endMs: s.endMs,
            trackLang: lang,
            interpolatedStart: s.interpolatedStart,
            interpolatedEnd: s.interpolatedEnd,
          },
        }));
      } else if (payload.rawText) {
        setTracks([]);
        setActiveTrackCode('');
        const pageFallbackLang = mapCaptionLangToBcp47(
          detectLanguageFromText(payload.rawText, payload.lang || settingsRef.current.defaultLang),
        );
        const sentences = splitTextIntoSentences(payload.rawText, pageFallbackLang, chunkPreset);
        units = sentences.map((text, idx) => {
          const sentenceLang = mapCaptionLangToBcp47(
            detectLanguageFromText(text, pageFallbackLang),
          );
          return {
            id: `${sessionId}#${idx}`,
            sessionId,
            index: idx,
            text,
            lang: sentenceLang,
            sourceKind: payload.sourceKind,
            sourceUrl: payload.sourceUrl,
            sourceTitle: payload.sourceTitle,
            audio: { kind: 'speech-synthesis', lang: sentenceLang },
          };
        });
      }

      if (units.length === 0) {
        toast.error('No practiceable sentences found in this content.');
        return;
      }

      // Check IndexedDB for saved resume index (or explicit resume timestamp / video current time)
      let startIndex = 0;
      const resumeMs = options?.resumeAtMs ?? payload.startTimeMs;
      if (options?.resumeAtMs !== undefined && isVideoSourceKind(payload.sourceKind)) {
        const found = units.findIndex(
          (u) => isVideoSegmentAudio(u.audio) && u.audio.endMs > options.resumeAtMs!,
        );
        if (found >= 0) startIndex = found;
      } else {
        const savedProgress = await getSessionProgressByUrl(payload.sourceUrl);
        if (savedProgress && savedProgress.currentIndex < units.length && payload.sourceKind !== 'selection') {
          startIndex = savedProgress.currentIndex;
        } else if (isVideoSourceKind(payload.sourceKind) && resumeMs && resumeMs > 1000) {
          const found = units.findIndex(
            (u) => isVideoSegmentAudio(u.audio) && u.audio.endMs > resumeMs,
          );
          if (found >= 0) startIndex = found;
        }
      }

      dispatch({
        type: 'LOAD_SESSION',
        sessionId,
        units,
        startIndex,
        blindDefault: settingsRef.current.blindMaskDefault,
      });

      const sourceLabel = isVideoSourceKind(payload.sourceKind)
        ? getVideoPlatformLabel(payload.sourceKind)
        : payload.sourceKind;
      toast.success(
        `Loaded ${units.length} sentence${units.length > 1 ? 's' : ''} (${sourceLabel})`,
      );
      if (options?.autoPlay !== false) {
        void playUnitAtIndex(startIndex, units);
      }
    },
    [playUnitAtIndex, stopAllAudio],
  );

  // Persist session progress whenever index or scores change
  useEffect(() => {
    if (!state.sessionId || state.units.length === 0) return;
    const first = state.units[0]!;
    if (first.sourceKind === 'selection' || first.sourceKind === 'vault') return;
    void upsertSessionProgress({
      sessionId: state.sessionId,
      sourceKind: first.sourceKind,
      sourceUrl: first.sourceUrl,
      sourceTitle: first.sourceTitle,
      lang: first.lang,
      currentIndex: state.currentIndex,
      totalUnits: state.units.length,
      scoresByIndex: state.scoresByIndex,
      updatedAt: Date.now(),
    });
  }, [state.sessionId, state.currentIndex, state.scoresByIndex, state.units]);

  // --- Boot: load settings, vault, stats, and any pending trigger payload ---
  useEffect(() => {
    void (async () => {
      const loaded = await loadSettings();
      setSettings(loaded);
      dispatch({ type: 'SET_MODE', mode: loaded.mode });
      dispatch({ type: 'SET_LOOP', loopTarget: loaded.loopCount });
      dispatch({ type: 'SET_AUTO_ADVANCE', enabled: loaded.autoAdvance });
      await refreshVaultAndStats();

      if (typeof chrome !== 'undefined' && chrome.storage?.session) {
        const stored = await chrome.storage.session.get(PENDING_PAYLOAD_KEY);
        const pending = stored[PENDING_PAYLOAD_KEY] as IncomingContentPayload | undefined;
        if (pending) {
          await chrome.storage.session.remove(PENDING_PAYLOAD_KEY);
          void loadIncomingPayload(pending);
        }
      }
    })();

    const unsubscribeSettings = onSettingsChanged((next) => {
      setSettings(next);
    });

    return () => {
      unsubscribeSettings();
      stopAllAudio();
      rewardSfxRef.current.dispose();
      recorderRef.current.releaseMic();
      asrRef.current.abort();
    };
  }, [loadIncomingPayload, refreshVaultAndStats, stopAllAudio]);

  // --- Runtime Message Subscriptions (Background & Video Content Script) ---
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return;

    const listener = (message: RuntimeMessage) => {
      if (message.type === 'SHADOLO_LOAD_PAYLOAD') {
        void chrome.storage?.session?.remove(PENDING_PAYLOAD_KEY);
        void loadIncomingPayload(message.payload);
      } else if (message.type === 'SHADOLO_VIDEO_SEGMENT_ENDED') {
        handleSourcePlaybackCompleted();
      } else if (message.type === 'SHADOLO_VIDEO_AD_STATE') {
        dispatch({ type: 'SET_AD_PAUSED', isAdPaused: message.isAdPlaying });
      } else if (message.type === 'SHADOLO_VIDEO_USER_SEEKED') {
        const list = stateRef.current.units;
        const found = list.findIndex(
          (u) => isVideoSegmentAudio(u.audio) && u.audio.endMs > message.currentTimeMs,
        );
        if (found >= 0 && found !== stateRef.current.currentIndex) {
          stopAllAudio();
          recorderRef.current.abort();
          asrRef.current.abort();
          dispatch({ type: 'JUMP_TO_UNIT', index: found });
        }
      } else if (message.type === 'SHADOLO_PTT_GLOBAL') {
        if (message.pressed && stateRef.current.units.length > 0 && !stateRef.current.pttActive) {
          stopAllAudio();
          const tok = stateRef.current.attemptToken + 1;
          dispatch({ type: 'START_RECORDING', ptt: true });
          void beginRecording(tok, { ptt: true, silenceAutoFinalize: false });
        } else if (!message.pressed && stateRef.current.pttActive) {
          const tok = stateRef.current.attemptToken;
          dispatch({ type: 'PTT_RELEASE', token: tok });
          void finalizeRecording(tok).then((res) => {
            schedulePttAutoCompare(tok, res.playedRewardChime);
          });
        }
      }
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [
    beginRecording,
    finalizeRecording,
    handleSourcePlaybackCompleted,
    loadIncomingPayload,
    schedulePttAutoCompare,
    stopAllAudio,
  ]);

  // --- Zero-Latency Keyboard Shortcuts (Emil Frequency Gate: 0ms) ---
  const handleToggleRecord = useCallback(() => {
    if (stateRef.current.phase === 'recording') {
      void finalizeRecording(stateRef.current.attemptToken);
      return;
    }
    stopAllAudio();
    const tok = stateRef.current.attemptToken + 1;
    dispatch({ type: 'START_RECORDING', ptt: false });
    void beginRecording(tok, { silenceAutoFinalize: true });
  }, [beginRecording, finalizeRecording, stopAllAudio]);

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
    } else {
      stopAllAudio();
      const cfg = settingsRef.current;
      const summary = summarizeSessionScores(s.scoresByIndex, s.bestComboStreak);
      if (cfg.rewardFeedbackMode === 'full') {
        rewardSfxRef.current.playSessionComplete(cfg.rewardSoundVolume);
      }
      const parts: string[] = [t(cfg.uiLocale, 'sessionCompleteTitle')];
      if (summary.averageScore !== null) {
        parts.push(
          cfg.uiLocale === 'en'
            ? `Avg ${summary.averageScore}%`
            : `均分 ${summary.averageScore}%`,
        );
      }
      if (summary.bestComboStreak >= 2) {
        parts.push(`${t(cfg.uiLocale, 'rewardBestComboLabel')} ${summary.bestComboStreak}x`);
      }
      toast.success(parts.join(' · '));
    }
  }, [playUnitAtIndex, stopAllAudio]);

  useEffect(() => {
    let localPttHeld = false;
    const isTyping = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (settingsOpen || tab !== 'practice' || isTyping(e.target)) return;
      if (stateRef.current.units.length === 0) return;

      if (e.shiftKey && e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        localPttHeld = true;
        stopAllAudio();
        const tok = stateRef.current.attemptToken + 1;
        dispatch({ type: 'START_RECORDING', ptt: true });
        void beginRecording(tok, { ptt: true, silenceAutoFinalize: false });
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        handleToggleRecord();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        void playUnitAtIndex(stateRef.current.currentIndex);
      } else if (e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        void playCompareAB();
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        dispatch({ type: 'TOGGLE_BLIND' });
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        const prev = Math.max(0, stateRef.current.currentIndex - 1);
        void playUnitAtIndex(prev);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (localPttHeld && (e.code === 'Space' || e.key === 'Shift')) {
        localPttHeld = false;
        const tok = stateRef.current.attemptToken;
        dispatch({ type: 'PTT_RELEASE', token: tok });
        void finalizeRecording(tok).then((res) => {
          schedulePttAutoCompare(tok, res.playedRewardChime);
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    beginRecording,
    finalizeRecording,
    handleNext,
    handleToggleRecord,
    playCompareAB,
    playUnitAtIndex,
    schedulePttAutoCompare,
    settingsOpen,
    stopAllAudio,
    tab,
  ]);

  // --- UI Actions ---
  const handleCaptureActiveTab = async () => {
    try {
      const resp = (await chrome.runtime.sendMessage({
        type: 'SHADOLO_REQUEST_ACTIVE_TAB_CONTEXT',
      } satisfies RuntimeMessage)) as { ok?: boolean; payload?: IncomingContentPayload; error?: string };
      if (resp?.ok && resp.payload) {
        void loadIncomingPayload(resp.payload);
      } else {
        toast.error(resp?.error || 'Could not load active tab.');
      }
    } catch {
      toast.error('Unable to reach the active browser tab.');
    }
  };

  const handleSelectVideoTrack = async (trackKey: string) => {
    if (activeTabIdRef.current <= 0) return;
    const chosenTrack = tracks.find((tr) => (tr.trackId ?? tr.languageCode) === trackKey);
    const cur = stateRef.current.units[stateRef.current.currentIndex];
    const resumeAtMs = cur && isVideoSegmentAudio(cur.audio) ? cur.audio.startMs : undefined;
    try {
      const resp = (await chrome.tabs.sendMessage(activeTabIdRef.current, {
        type: 'SHADOLO_EXTRACT_VIDEO',
        preferredLang: chosenTrack?.languageCode ?? trackKey,
        preferredTrackId: chosenTrack?.trackId,
      } satisfies RuntimeMessage)) as { ok?: boolean; payload?: Omit<IncomingContentPayload, 'tabId'>; error?: string };
      if (resp?.ok && resp.payload) {
        void loadIncomingPayload(
          { ...resp.payload, tabId: activeTabIdRef.current },
          { resumeAtMs },
        );
      } else {
        toast.error(resp?.error || 'Failed to switch caption track.');
      }
    } catch {
      toast.error('Failed to switch caption track.');
    }
  };

  const isCurrentBookmarked = Boolean(
    currentUnit && savedCards.some((c) => c.id === currentUnit.id),
  );

  const handleToggleBookmark = async () => {
    if (!currentUnit) return;
    if (isCurrentBookmarked) {
      await deleteSavedCard(currentUnit.id);
      await refreshVaultAndStats();
      toast('Removed from Vault');
      return;
    }

    let recordingId: string | undefined;
    let recordingPeaks: number[] | undefined;
    let recordingDurationMs: number | undefined;

    if (latestRecording) {
      recordingId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await saveRecording({
        id: recordingId,
        blob: latestRecording.blob,
        durationMs: latestRecording.durationMs,
        peaks: latestRecording.peaks,
      });
      recordingPeaks = latestRecording.peaks;
      recordingDurationMs = latestRecording.durationMs;
    }

    const now = Date.now();
    await upsertSavedCard({
      id: currentUnit.id,
      text: currentUnit.text,
      lang: currentUnit.lang,
      sourceKind: currentUnit.sourceKind,
      sourceUrl: currentUnit.sourceUrl,
      sourceTitle: currentUnit.sourceTitle,
      audio: currentUnit.audio,
      latestScore: state.latestScore?.score ?? state.scoresByIndex[state.currentIndex] ?? null,
      recordingId,
      recordingPeaks,
      recordingDurationMs,
      createdAt: now,
      updatedAt: now,
    });
    await refreshVaultAndStats();
    toast.success('Saved sentence to Vault');
  };

  const handleDrillVaultCards = (cards: SavedCard[]) => {
    if (cards.length === 0) return;
    const units: ShadowUnit[] = cards.map((card, idx) => ({
      id: card.id,
      sessionId: 'vault:drill',
      index: idx,
      text: card.text,
      lang: card.lang,
      sourceKind: 'vault',
      sourceUrl: card.sourceUrl,
      sourceTitle: card.sourceTitle,
      audio:
        isVideoSegmentAudio(card.audio)
          ? { kind: 'speech-synthesis', lang: card.lang }
          : card.audio,
    }));
    setTracks([]);
    dispatch({
      type: 'LOAD_SESSION',
      sessionId: 'vault:drill',
      units,
      startIndex: 0,
      blindDefault: settings.blindMaskDefault,
    });
    setTab('practice');
    void playUnitAtIndex(0, units);
  };

  // --- Mistake Notebook Actions (Single-word TTS, Pin/Remove, Ignore, Contextual/Word Drill, TSV Export) ---
  const handleSpeakWord = useCallback(async (rawWord: string, lang: string) => {
    const word = normalizeMistakeWord(rawWord) || rawWord.trim();
    if (!word) return;
    wordPreviewPlayerRef.current.stop();
    const cfg = settingsRef.current;

    if (cfg.ttsProvider !== 'web-speech') {
      try {
        const res = await synthesizeSentenceAudio(word, lang, cfg);
        if (res.blob) {
          await wordPreviewPlayerRef.current.playBlob(res.blob, { rate: 0.92 });
          void refreshVaultAndStats();
          return;
        }
      } catch {
        // Fallback smoothly to browser speechSynthesis
      }
    }
    const { promise } = speakWithBrowserSynthesis(word, lang, 0.9);
    await promise.catch(() => {});
  }, [refreshVaultAndStats]);

  const handleToggleMistakeWord = useCallback(
    async (rawWord: string, lang: string, matchedSpoken?: string) => {
      const id = buildMistakeId(rawWord, lang);
      if (id.endsWith(':')) return;
      const existing = mistakeWordsMap.get(id);
      if (existing?.status === 'active') {
        await deleteMistakeWord(id);
        await refreshVaultAndStats();
        toast(settingsRef.current.uiLocale === 'en' ? `Removed "${existing.word}"` : `已移出错词本：${existing.word}`);
        return;
      }

      const unit = stateRef.current.units[stateRef.current.currentIndex];
      const entry = buildManualMistakeEntry({
        word: rawWord,
        lang,
        contextSentence: unit?.text || '',
        sourceTitle: unit?.sourceTitle || 'Manual',
        sourceUrl: unit?.sourceUrl || '',
        lastSpoken: matchedSpoken,
        existing,
      });
      await upsertMistakeWord(entry);
      await refreshVaultAndStats();
      toast.success(
        settingsRef.current.uiLocale === 'en'
          ? `Added "${entry.word}" to Mistakes`
          : `已加入错词本：${entry.word}`,
      );
    },
    [mistakeWordsMap, refreshVaultAndStats],
  );

  const handleIgnoreMistakeWord = useCallback(
    async (rawWord: string, lang: string) => {
      const id = buildMistakeId(rawWord, lang);
      if (id.endsWith(':')) return;
      const existing = mistakeWordsMap.get(id);
      if (existing) {
        await setMistakeWordStatus(id, 'ignored');
      } else {
        const entry = buildManualMistakeEntry({
          word: rawWord,
          lang,
          contextSentence: '',
          sourceTitle: '',
          sourceUrl: '',
        });
        await upsertMistakeWord({ ...entry, status: 'ignored' });
      }
      await refreshVaultAndStats();
      toast(
        settingsRef.current.uiLocale === 'en'
          ? `Ignored "${normalizeMistakeWord(rawWord)}"`
          : `已永久忽略：${normalizeMistakeWord(rawWord)}`,
      );
    },
    [mistakeWordsMap, refreshVaultAndStats],
  );

  const handleDrillMistakes = useCallback(
    (entries: MistakeWordEntry[], mode: 'context' | 'word') => {
      if (entries.length === 0) return;
      stopAllAudio();
      const units: ShadowUnit[] = entries.map((entry, idx) => ({
        id: `mistake:${mode}:${entry.id}:${idx}`,
        sessionId: `mistake:drill:${mode}`,
        index: idx,
        text: mode === 'word' ? entry.word : entry.contextSentence || entry.word,
        lang: entry.lang || settingsRef.current.defaultLang,
        sourceKind: 'vault',
        sourceUrl: entry.sourceUrl || 'shadolo://mistakes',
        sourceTitle:
          mode === 'word'
            ? `Mistake Word · ${entry.word}`
            : entry.sourceTitle || `Mistake Context · ${entry.word}`,
        audio: { kind: 'speech-synthesis', lang: entry.lang || settingsRef.current.defaultLang },
        focusWord: entry.word,
      }));
      setTracks([]);
      lastPayloadRef.current = null;
      dispatch({
        type: 'LOAD_SESSION',
        sessionId: `mistake:drill:${mode}`,
        units,
        startIndex: 0,
        blindDefault: settingsRef.current.blindMaskDefault,
      });
      setTab('practice');
      void playUnitAtIndex(0, units);
    },
    [playUnitAtIndex, stopAllAudio],
  );

  const handleExportMistakesTsv = useCallback(async (entries: MistakeWordEntry[]) => {
    if (entries.length === 0) return;
    const tsv = formatMistakesAsTsv(entries);
    try {
      await navigator.clipboard.writeText(tsv);
      toast.success(
        settingsRef.current.uiLocale === 'en'
          ? `Copied ${entries.length} mistake words (Anki TSV)`
          : `已复制 ${entries.length} 条错词（支持直接粘贴导入 Anki）`,
      );
    } catch {
      toast.error('Clipboard permission denied.');
    }
  }, []);

  return (
    <Tooltip.Provider delayDuration={400} skipDelayDuration={300}>
      <div className="flex h-[100dvh] w-full flex-col overflow-hidden">
        <Toaster
          position="top-center"
          offset={54}
          toastOptions={{
            style: {
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-strong)',
              fontSize: '12.5px',
            },
          }}
        />

        {settingsOpen ? (
          <SettingsView
            settings={settings}
            storageStats={storageStats}
            asrLocalReady={asrMode === 'local'}
            onUpdateSettings={(next) => {
              const prevPreset = settingsRef.current.chunkingPreset;
              settingsRef.current = next;
              updateSettingsPersisted(next);
              if (next.chunkingPreset !== prevPreset && lastPayloadRef.current) {
                const cur = stateRef.current.units[stateRef.current.currentIndex];
                const resumeAtMs =
                  cur && isVideoSegmentAudio(cur.audio) ? cur.audio.startMs : undefined;
                void loadIncomingPayload(lastPayloadRef.current, {
                  keepSettingsOpen: true,
                  autoPlay: false,
                  resumeAtMs,
                  chunkingPreset: next.chunkingPreset,
                });
              }
            }}
            onOpenGuide={openBuiltInGuide}
            onOpenMicSetup={openMicSetupPage}
            micPermission={micPermission}
            onClearTtsCache={async () => {
              await clearTtsCache();
              await refreshVaultAndStats();
              toast.success(
                settings.uiLocale === 'en'
                  ? 'TTS audio cache cleared'
                  : settings.uiLocale === 'zh'
                    ? '已清空 TTS 音频缓存'
                    : '已清空 TTS 缓存 · Cache cleared',
              );
            }}
            onBack={() => setSettingsOpen(false)}
          />
        ) : (
          <>
            {/* Unified Pinned 48px Header */}
            <header
              className="flex h-12 shrink-0 items-center justify-between gap-1.5 border-b px-3"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex shrink-0 items-center gap-1.5">
                <svg
                  className="h-4 w-4 shrink-0"
                  style={{ color: 'var(--accent-source)' }}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />
                </svg>
                <span className="text-[14px] font-semibold tracking-tight">Shadolo</span>
              </div>

              {/* Consistent Segmented Tabs across all views */}
              <nav
                aria-label="Workspace sections"
                className="inline-flex rounded-full border p-0.5 text-[11.5px] font-medium"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {(
                  [
                    { id: 'practice', label: t(settings.uiLocale, 'tabPractice') },
                    { id: 'queue', label: t(settings.uiLocale, 'tabQueue') },
                    { id: 'vault', label: t(settings.uiLocale, 'tabVault') },
                  ] as const
                ).map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className="rounded-full px-2.5 py-1 whitespace-nowrap"
                      style={{
                        backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </nav>

              <div className="flex shrink-0 items-center gap-1">
                {/* 1-click zh / en / bilingual mode cycle pill */}
                <Tooltip.Root>
                  <Tooltip.Trigger asChild>
                    <button
                      type="button"
                      onClick={() => {
                        const idx = LOCALE_STEPS.indexOf(settings.uiLocale);
                        const nextLocale = LOCALE_STEPS[(idx + 1) % LOCALE_STEPS.length] ?? 'bilingual';
                        updateSettingsPersisted({ ...settings, uiLocale: nextLocale });
                      }}
                      aria-label="Switch interface language mode"
                      className="tactile-btn hover-surface font-mono-tabular inline-flex h-7 items-center justify-center rounded-lg border px-1.5 text-[10.5px] font-medium"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {settings.uiLocale === 'zh' ? '中' : settings.uiLocale === 'en' ? 'EN' : '中英'}
                    </button>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      sideOffset={6}
                      className="radix-pop-content z-50 rounded-md px-2 py-1 text-[11px] shadow-md"
                      style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
                    >
                      {t(settings.uiLocale, 'uiLocaleLabel')}: 中 / EN / 中英
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>

                {/* Persistent 1-click Microphone Test & Device Picker trigger */}
                <Tooltip.Root>
                  <Tooltip.Trigger asChild>
                    <button
                      type="button"
                      onClick={openMicSetupPage}
                      aria-label={t(settings.uiLocale, 'micSettingsTitle')}
                      className="tactile-btn hover-surface relative inline-flex h-7 w-7 items-center justify-center rounded-lg"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Mic className="h-4 w-4" strokeWidth={1.8} />
                      <span
                        aria-hidden="true"
                        className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full"
                        style={{
                          backgroundColor:
                            micPermission === 'granted'
                              ? 'var(--semantic-correct)'
                              : 'var(--semantic-close)',
                        }}
                      />
                    </button>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      sideOffset={6}
                      className="radix-pop-content z-50 rounded-md px-2 py-1 text-[11px] shadow-md"
                      style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
                    >
                      {t(settings.uiLocale, 'micSettingsTitle')}
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>

                {/* Built-in Documentation Guide trigger */}
                <Tooltip.Root>
                  <Tooltip.Trigger asChild>
                    <button
                      type="button"
                      onClick={openBuiltInGuide}
                      aria-label={t(settings.uiLocale, 'openGuide')}
                      className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-lg"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <BookOpen className="h-4 w-4" strokeWidth={1.8} />
                    </button>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      sideOffset={6}
                      className="radix-pop-content z-50 rounded-md px-2 py-1 text-[11px] shadow-md"
                      style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
                    >
                      {t(settings.uiLocale, 'openGuide')}
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>

                <Tooltip.Root>
                  <Tooltip.Trigger asChild>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      aria-label={t(settings.uiLocale, 'openSettings')}
                      className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-lg"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Settings className="h-4 w-4" strokeWidth={1.8} />
                    </button>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      sideOffset={6}
                      className="radix-pop-content z-50 rounded-md px-2 py-1 text-[11px] shadow-md"
                      style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
                    >
                      {t(settings.uiLocale, 'openSettings')}
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              </div>
            </header>

            {/* Auto-detected Microphone Setup Banner (Chrome Side Panel cannot trigger native mic prompt) */}
            {(micPermission === 'prompt' || micPermission === 'denied') && (
              <div
                className="flex shrink-0 items-center justify-between gap-2.5 border-b px-3.5 py-2.5"
                style={{
                  backgroundColor: 'var(--semantic-close-soft)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex min-w-0 items-start gap-2">
                  <Mic
                    className="mt-0.5 h-4 w-4 shrink-0"
                    style={{ color: 'var(--semantic-close)' }}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-semibold">
                      {t(settings.uiLocale, 'micSetupBannerTitle')}
                    </div>
                    <div className="text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                      {t(settings.uiLocale, 'micSetupBannerDesc')}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={openMicSetupPage}
                  className="tactile-btn shrink-0 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold"
                  style={{
                    backgroundColor: 'var(--text-primary)',
                    color: 'var(--bg-canvas)',
                  }}
                >
                  {t(settings.uiLocale, 'micSetupBtn')}
                </button>
              </div>
            )}

            {/* Active Workspace View */}
            {tab === 'practice' && (
              <PracticeStage
                locale={settings.uiLocale}
                settings={settings}
                state={state}
                currentUnit={currentUnit}
                tracks={tracks}
                activeTrackCode={activeTrackCode}
                playbackRate={settings.playbackRate}
                sourceProgress={sourceProgress}
                userProgress={userProgress}
                isComparingPlayback={comparingTrack}
                micLevel={micLevel}
                recordingElapsedMs={recordingElapsedMs}
                userRecordingPeaks={latestRecording?.peaks ?? null}
                userRecordingDurationMs={latestRecording?.durationMs ?? 0}
                asrMode={asrMode}
                isBookmarked={isCurrentBookmarked}
                mistakeWordsMap={mistakeWordsMap}
                lastAutoCapturedWords={lastAutoCapturedWords}
                onCaptureActiveTab={handleCaptureActiveTab}
                onStartQuickText={(text) => {
                  void loadIncomingPayload({
                    sourceKind: 'selection',
                    sourceUrl: 'shadolo://scratchpad',
                    sourceTitle: 'Quick Scratchpad',
                    tabId: -1,
                    rawText: text,
                  });
                }}
                onSelectTrack={(trackKey) => void handleSelectVideoTrack(trackKey)}
                onSelectVoicePreset={(model, voice) => {
                  const provider = settingsRef.current.ttsProvider;
                  const next: UserSettings =
                    provider === 'google-cloud'
                      ? {
                          ...settingsRef.current,
                          ttsProvider: 'google-cloud',
                          googleCloud: {
                            ...settingsRef.current.googleCloud,
                            voice,
                          },
                        }
                      : provider === 'gemini'
                        ? {
                            ...settingsRef.current,
                            ttsProvider: 'gemini',
                            gemini: {
                              ...settingsRef.current.gemini,
                              model,
                              voice,
                            },
                          }
                        : {
                            ...settingsRef.current,
                            ttsProvider: 'openai-compat',
                            openaiCompat: {
                              ...settingsRef.current.openaiCompat,
                              model,
                              voice,
                            },
                          };
                  settingsRef.current = next;
                  updateSettingsPersisted(next);
                  if (stateRef.current.units.length > 0) {
                    void playUnitAtIndex(stateRef.current.currentIndex);
                  }
                }}
                onToggleBlind={() => dispatch({ type: 'TOGGLE_BLIND' })}
                onToggleBookmark={() => void handleToggleBookmark()}
                onSpeakWord={(word, lang) => void handleSpeakWord(word, lang)}
                onToggleMistakeWord={(word, lang, spoken) =>
                  void handleToggleMistakeWord(word, lang, spoken)
                }
                onIgnoreMistakeWord={(word, lang) => void handleIgnoreMistakeWord(word, lang)}
                onOpenMistakesTab={() => {
                  setVaultSubTab('words');
                  setTab('vault');
                }}
                onReplay={() => void playUnitAtIndex(state.currentIndex)}
                onToggleRecord={handleToggleRecord}
                onPlayOriginalOnly={() => void playOriginalOnly()}
                onPlayUserOnly={() => void playUserOnly()}
                onPlayCompareAB={() => void playCompareAB()}
                onNext={handleNext}
                onSetMode={(mode: ShadowMode) => {
                  dispatch({ type: 'SET_MODE', mode });
                  updateSettingsPersisted({ ...settings, mode });
                }}
                onCycleRate={() => {
                  const idx = SPEED_STEPS.indexOf(settings.playbackRate);
                  const nextRate = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length] ?? 1.0;
                  updateSettingsPersisted({ ...settings, playbackRate: nextRate });
                  if (currentUnit && isVideoSegmentAudio(currentUnit.audio) && currentUnit.audio.tabId > 0) {
                    void chrome.runtime
                      .sendMessage({
                        type: 'SHADOLO_VIDEO_SET_RATE',
                        tabId: currentUnit.audio.tabId,
                        rate: nextRate,
                      } satisfies RuntimeMessage)
                      .catch(() => {});
                  }
                }}
                onCycleLoop={() => {
                  const idx = LOOP_STEPS.indexOf(state.loopTarget);
                  const nextLoop = LOOP_STEPS[(idx + 1) % LOOP_STEPS.length] ?? 1;
                  dispatch({ type: 'SET_LOOP', loopTarget: nextLoop });
                  updateSettingsPersisted({ ...settings, loopCount: nextLoop });
                }}
                onToggleAutoAdvance={(enabled) => {
                  dispatch({ type: 'SET_AUTO_ADVANCE', enabled });
                  updateSettingsPersisted({ ...settings, autoAdvance: enabled });
                }}
                onToggleRewardSound={() => {
                  const nextMode: UserSettings['rewardFeedbackMode'] =
                    settingsRef.current.rewardFeedbackMode === 'full' ? 'visual' : 'full';
                  if (nextMode !== 'full') {
                    rewardSfxRef.current.stop();
                  }
                  const next: UserSettings = {
                    ...settingsRef.current,
                    rewardFeedbackMode: nextMode,
                  };
                  settingsRef.current = next;
                  updateSettingsPersisted(next);
                }}
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenGuide={openBuiltInGuide}
                onOpenMicSetup={openMicSetupPage}
              />
            )}

            {tab === 'queue' && (
              <QueueView
                locale={settings.uiLocale}
                units={state.units}
                currentIndex={state.currentIndex}
                scoresByIndex={state.scoresByIndex}
                onJumpTo={(idx) => {
                  setTab('practice');
                  void playUnitAtIndex(idx);
                }}
              />
            )}

            {tab === 'vault' && (
              <VaultView
                locale={settings.uiLocale}
                initialSubTab={vaultSubTab}
                cards={savedCards}
                mistakes={mistakeWords}
                recordingBytes={storageStats.recordingBytes}
                onPlayCard={async (card) => {
                  if (!card.recordingId) return;
                  const entry = await getRecording(card.recordingId);
                  if (!entry) {
                    toast.error('Recording not found in local storage.');
                    return;
                  }
                  void userPlayerRef.current.playBlob(entry.blob);
                }}
                onPracticeCard={(card) => handleDrillVaultCards([card])}
                onDeleteCard={async (id) => {
                  await deleteSavedCard(id);
                  await refreshVaultAndStats();
                  toast('Removed from Vault');
                }}
                onDrillAll={handleDrillVaultCards}
                onSpeakWord={(word, lang) => void handleSpeakWord(word, lang)}
                onDrillMistakes={handleDrillMistakes}
                onSetMistakeStatus={async (id: string, status: MistakeStatus) => {
                  await setMistakeWordStatus(id, status);
                  await refreshVaultAndStats();
                }}
                onDeleteMistake={async (id: string) => {
                  await deleteMistakeWord(id);
                  await refreshVaultAndStats();
                }}
                onExportMistakesTsv={(entries) => void handleExportMistakesTsv(entries)}
              />
            )}
          </>
        )}
      </div>
    </Tooltip.Provider>
  );
};
