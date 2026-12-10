import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Settings } from 'lucide-react';
import { Toaster, toast } from 'sonner';
import {
  DEFAULT_SETTINGS,
  type AsrPrivacyMode,
  type CaptionTrackInfo,
  type IncomingContentPayload,
  type LoopSetting,
  type RuntimeMessage,
  type SavedCard,
  type ShadowMode,
  type ShadowUnit,
  type UserSettings,
} from '../../core/types';
import {
  detectLanguageFromText,
  mergeSegmentsIntoSentences,
  splitTextIntoSentences,
} from '../../core/segmentation';
import { scoreShadowAttempt } from '../../core/scoring';
import {
  createInitialSessionState,
  sessionReducer,
} from '../../core/session-machine';
import {
  clearTtsCache,
  deleteSavedCard,
  getCachedTts,
  getRecording,
  getSessionProgressByUrl,
  getStorageStats,
  listSavedCards,
  saveRecording,
  upsertSavedCard,
  upsertSessionProgress,
  type StorageStats,
} from '../../storage/db';
import { loadSettings, saveSettings } from '../../storage/settings';
import { synthesizeSentenceAudio } from '../../tts/providers';
import { AudioClipPlayer, speakWithBrowserSynthesis } from '../../audio/waveform';
import { VoiceRecorder, type RecordingResult } from '../../audio/recorder';
import { mapCaptionLangToBcp47, ShadowAsrEngine } from '../../audio/asr';
import { PracticeStage } from './components/PracticeStage';
import { QueueView, VaultView } from './components/QueueAndVault';
import { SettingsView } from './components/SettingsView';

type MainTab = 'practice' | 'queue' | 'vault';

const SPEED_STEPS = [0.7, 0.85, 1.0, 1.15, 1.3];
const LOOP_STEPS: LoopSetting[] = [1, 2, 3, 'infinite'];
const PENDING_PAYLOAD_KEY = 'shadolo_pending_payload';

export const App: React.FC = () => {
  const [tab, setTab] = useState<MainTab>('practice');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [state, dispatch] = useReducer(sessionReducer, undefined, () =>
    createInitialSessionState(),
  );
  const [tracks, setTracks] = useState<CaptionTrackInfo[]>([]);
  const [activeTrackCode, setActiveTrackCode] = useState<string>('');
  const [savedCards, setSavedCards] = useState<SavedCard[]>([]);
  const [storageStats, setStorageStats] = useState<StorageStats>({
    ttsBytes: 0,
    ttsCount: 0,
    recordingBytes: 0,
    recordingCount: 0,
    savedCardCount: 0,
  });

  // Live audio telemetry
  const [sourceProgress, setSourceProgress] = useState(0);
  const [userProgress, setUserProgress] = useState(0);
  const [comparingTrack, setComparingTrack] = useState<'idle' | 'original' | 'user'>('idle');
  const [micLevel, setMicLevel] = useState(0);
  const [recordingElapsedMs, setRecordingElapsedMs] = useState(0);
  const [latestRecording, setLatestRecording] = useState<RecordingResult | null>(null);
  const [asrMode, setAsrMode] = useState<AsrPrivacyMode>('off');

  // Refs for imperative audio engines & latest state inside listeners
  const stateRef = useRef(state);
  stateRef.current = state;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const latestRecordingRef = useRef<RecordingResult | null>(null);
  latestRecordingRef.current = latestRecording;

  const sourcePlayerRef = useRef(new AudioClipPlayer());
  const userPlayerRef = useRef(new AudioClipPlayer());
  const speechCancelRef = useRef<(() => void) | null>(null);
  const recorderRef = useRef(new VoiceRecorder());
  const asrRef = useRef(new ShadowAsrEngine());
  const activeTabIdRef = useRef<number>(-1);
  const ytProgressRafRef = useRef<number | null>(null);
  const syncDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const comparingAbortedRef = useRef(false);

  const currentUnit: ShadowUnit | undefined = state.units[state.currentIndex];

  const refreshVaultAndStats = useCallback(async () => {
    const [cards, stats] = await Promise.all([listSavedCards(), getStorageStats()]);
    setSavedCards(cards);
    setStorageStats(stats);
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
    const unit = stateRef.current.units[stateRef.current.currentIndex];
    if (unit?.audio.kind === 'youtube-segment' && unit.audio.tabId > 0) {
      void chrome.runtime
        .sendMessage({ type: 'SHADOLO_YT_PAUSE', tabId: unit.audio.tabId } satisfies RuntimeMessage)
        .catch(() => {});
    }
  }, []);

  const updateSettingsPersisted = useCallback((next: UserSettings) => {
    setSettings(next);
    void saveSettings(next);
  }, []);

  // --- Recording & Scoring Pipeline ---
  const finalizeRecording = useCallback(
    async (expectedToken: number) => {
      const unit = stateRef.current.units[stateRef.current.currentIndex];
      const [rec, spokenText] = await Promise.all([
        recorderRef.current.stop(),
        asrRef.current.stopAndReadTranscript(),
      ]);

      setMicLevel(0);

      if (expectedToken !== stateRef.current.attemptToken) return;
      if (rec) {
        setLatestRecording(rec);
      }

      const score =
        unit && settingsRef.current.enableAsrScoring && asrRef.current.isSupported()
          ? scoreShadowAttempt(unit.text, spokenText, unit.lang)
          : null;

      dispatch({ type: 'FINISH_RECORDING', token: expectedToken, score });
    },
    [],
  );

  const beginRecording = useCallback(
    async (token: number, options: { ptt?: boolean; silenceAutoFinalize?: boolean } = {}) => {
      const unit = stateRef.current.units[stateRef.current.currentIndex];
      if (!unit) return;

      setRecordingElapsedMs(0);
      setLatestRecording(null);

      try {
        await recorderRef.current.start({
          maxDurationMs: 22000,
          onLevel: (level, elapsedMs) => {
            setMicLevel(level);
            setRecordingElapsedMs(elapsedMs);
          },
          onMaxDuration: () => {
            void finalizeRecording(token);
          },
        });
      } catch (err) {
        dispatch({
          type: 'SET_ERROR',
          message:
            err instanceof Error
              ? `Microphone unavailable: ${err.message}`
              : 'Microphone permission was denied.',
        });
        return;
      }

      if (settingsRef.current.enableAsrScoring && asrRef.current.isSupported()) {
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

      const list = unitsOverride ?? stateRef.current.units;
      const unit = list[index];
      if (!unit) return;

      const cfg = settingsRef.current;

      // Prepare Chrome on-device ASR cleanly inside user interaction turn
      if (cfg.enableAsrScoring && asrRef.current.isSupported()) {
        void asrRef.current.prepare(unit.lang, cfg.preferOnDeviceAsr).then((m) => setAsrMode(m));
      } else {
        setAsrMode('off');
      }

      let resolvedAudio = unit.audio;
      let ttsBlob: Blob | undefined;

      // If non-YouTube unit needs TTS synthesis (first play or provider changed)
      if (unit.audio.kind !== 'youtube-segment') {
        if (unit.audio.kind === 'tts-blob') {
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

      // Case A: Native YouTube segment via rVFC/rAF
      if (resolvedAudio.kind === 'youtube-segment') {
        const durMs = Math.max(400, resolvedAudio.endMs - resolvedAudio.startMs);
        const started = performance.now();
        const tick = () => {
          if (stateRef.current.phase !== 'playing_source') return;
          const elapsed = (performance.now() - started) * cfg.playbackRate;
          setSourceProgress(Math.min(0.98, elapsed / durMs));
          ytProgressRafRef.current = requestAnimationFrame(tick);
        };
        ytProgressRafRef.current = requestAnimationFrame(tick);

        await chrome.runtime.sendMessage({
          type: 'SHADOLO_YT_PLAY_SEGMENT',
          tabId: resolvedAudio.tabId,
          startMs: resolvedAudio.startMs,
          endMs: resolvedAudio.endMs,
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

    if (unit.audio.kind === 'youtube-segment') {
      const durMs = Math.max(400, unit.audio.endMs - unit.audio.startMs);
      await chrome.runtime.sendMessage({
        type: 'SHADOLO_YT_PLAY_SEGMENT',
        tabId: unit.audio.tabId,
        startMs: unit.audio.startMs,
        endMs: unit.audio.endMs,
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

  // --- Load Incoming Payload (YouTube / Selection / Article) ---
  const loadIncomingPayload = useCallback(
    async (payload: IncomingContentPayload) => {
      stopAllAudio();
      recorderRef.current.abort();
      asrRef.current.abort();
      setSettingsOpen(false);
      setTab('practice');
      activeTabIdRef.current = payload.tabId;

      const sessionId = `${payload.sourceKind}:${payload.sourceUrl}`;
      let units: ShadowUnit[] = [];

      if (payload.sourceKind === 'youtube' && payload.segments && payload.segments.length > 0) {
        const lang = mapCaptionLangToBcp47(payload.activeTrackLang || settingsRef.current.defaultLang);
        setTracks(payload.tracks ?? []);
        setActiveTrackCode(payload.activeTrackLang || payload.tracks?.[0]?.languageCode || '');
        const sentences = mergeSegmentsIntoSentences(payload.segments, lang);
        units = sentences.map((s, idx) => ({
          id: `${sessionId}#${idx}`,
          sessionId,
          index: idx,
          text: s.text,
          lang,
          sourceKind: 'youtube',
          sourceUrl: payload.sourceUrl,
          sourceTitle: payload.sourceTitle,
          audio: {
            kind: 'youtube-segment',
            videoId: payload.videoId || '',
            tabId: payload.tabId,
            startMs: s.startMs,
            endMs: s.endMs,
            trackLang: lang,
          },
        }));
      } else if (payload.rawText) {
        setTracks([]);
        setActiveTrackCode('');
        const detectedLang = mapCaptionLangToBcp47(
          payload.lang || detectLanguageFromText(payload.rawText, settingsRef.current.defaultLang),
        );
        const sentences = splitTextIntoSentences(payload.rawText, detectedLang);
        units = sentences.map((text, idx) => ({
          id: `${sessionId}#${idx}`,
          sessionId,
          index: idx,
          text,
          lang: detectedLang,
          sourceKind: payload.sourceKind,
          sourceUrl: payload.sourceUrl,
          sourceTitle: payload.sourceTitle,
          audio: { kind: 'speech-synthesis', lang: detectedLang },
        }));
      }

      if (units.length === 0) {
        toast.error('No practiceable sentences found in this content.');
        return;
      }

      // Check IndexedDB for saved resume index (or YouTube current playback position)
      let startIndex = 0;
      const savedProgress = await getSessionProgressByUrl(payload.sourceUrl);
      if (savedProgress && savedProgress.currentIndex < units.length && payload.sourceKind !== 'selection') {
        startIndex = savedProgress.currentIndex;
      } else if (payload.sourceKind === 'youtube' && payload.startTimeMs && payload.startTimeMs > 1000) {
        const found = units.findIndex(
          (u) => u.audio.kind === 'youtube-segment' && u.audio.endMs > payload.startTimeMs!,
        );
        if (found >= 0) startIndex = found;
      }

      dispatch({
        type: 'LOAD_SESSION',
        sessionId,
        units,
        startIndex,
        blindDefault: settingsRef.current.blindMaskDefault,
      });

      toast.success(
        `Loaded ${units.length} sentence${units.length > 1 ? 's' : ''} (${payload.sourceKind === 'youtube' ? 'YouTube' : payload.sourceKind})`,
      );
      void playUnitAtIndex(startIndex, units);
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

    return () => {
      stopAllAudio();
      recorderRef.current.releaseMic();
      asrRef.current.abort();
    };
  }, [loadIncomingPayload, refreshVaultAndStats, stopAllAudio]);

  // --- Runtime Message Subscriptions (Background & YouTube Content Script) ---
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return;

    const listener = (message: RuntimeMessage) => {
      if (message.type === 'SHADOLO_LOAD_PAYLOAD') {
        void chrome.storage?.session?.remove(PENDING_PAYLOAD_KEY);
        void loadIncomingPayload(message.payload);
      } else if (message.type === 'SHADOLO_YT_SEGMENT_ENDED') {
        handleSourcePlaybackCompleted();
      } else if (message.type === 'SHADOLO_YT_AD_STATE') {
        dispatch({ type: 'SET_AD_PAUSED', isAdPaused: message.isAdPlaying });
      } else if (message.type === 'SHADOLO_YT_USER_SEEKED') {
        const list = stateRef.current.units;
        const found = list.findIndex(
          (u) => u.audio.kind === 'youtube-segment' && u.audio.endMs > message.currentTimeMs,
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
          void finalizeRecording(tok).then(() => {
            if (settingsRef.current.pttAutoCompare) {
              void playCompareAB();
            }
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
    playCompareAB,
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
      toast.success('Session complete! Great shadowing work.');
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
        void finalizeRecording(tok).then(() => {
          if (settingsRef.current.pttAutoCompare) {
            void playCompareAB();
          }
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

  const handleSelectYouTubeTrack = async (langCode: string) => {
    if (activeTabIdRef.current <= 0) return;
    try {
      const resp = (await chrome.tabs.sendMessage(activeTabIdRef.current, {
        type: 'SHADOLO_EXTRACT_YOUTUBE',
        preferredLang: langCode,
      } satisfies RuntimeMessage)) as { ok?: boolean; payload?: Omit<IncomingContentPayload, 'tabId'>; error?: string };
      if (resp?.ok && resp.payload) {
        void loadIncomingPayload({ ...resp.payload, tabId: activeTabIdRef.current });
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
        card.audio.kind === 'youtube-segment'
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

  return (
    <Tooltip.Provider delayDuration={400} skipDelayDuration={300}>
      <div className="flex h-[100dvh] w-full flex-col overflow-hidden">
        <Toaster
          position="top-center"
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
            onUpdateSettings={updateSettingsPersisted}
            onClearTtsCache={async () => {
              await clearTtsCache();
              await refreshVaultAndStats();
              toast.success('TTS audio cache cleared');
            }}
            onBack={() => setSettingsOpen(false)}
          />
        ) : (
          <>
            {/* Unified Pinned 48px Header */}
            <header
              className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3.5"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center gap-2">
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
                <span className="text-[14.5px] font-semibold tracking-tight">Shadolo</span>
              </div>

              {/* Consistent Segmented Tabs across all views */}
              <nav
                aria-label="Workspace sections"
                className="inline-flex rounded-full border p-0.5 text-[12px] font-medium"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {(
                  [
                    { id: 'practice', label: 'Practice' },
                    { id: 'queue', label: 'Queue' },
                    { id: 'vault', label: 'Vault' },
                  ] as const
                ).map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className="rounded-full px-3 py-1"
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

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                aria-label="Open settings"
                className="tactile-btn hover-surface inline-flex h-8 w-8 items-center justify-center rounded-lg"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Settings className="h-4 w-4" strokeWidth={1.8} />
              </button>
            </header>

            {/* Active Workspace View */}
            {tab === 'practice' && (
              <PracticeStage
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
                onSelectTrack={(langCode) => void handleSelectYouTubeTrack(langCode)}
                onToggleBlind={() => dispatch({ type: 'TOGGLE_BLIND' })}
                onToggleBookmark={() => void handleToggleBookmark()}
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
                  if (currentUnit?.audio.kind === 'youtube-segment' && currentUnit.audio.tabId > 0) {
                    void chrome.runtime
                      .sendMessage({
                        type: 'SHADOLO_YT_SET_RATE',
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
                onOpenSettings={() => setSettingsOpen(true)}
              />
            )}

            {tab === 'queue' && (
              <QueueView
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
                cards={savedCards}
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
              />
            )}
          </>
        )}
      </div>
    </Tooltip.Provider>
  );
};
