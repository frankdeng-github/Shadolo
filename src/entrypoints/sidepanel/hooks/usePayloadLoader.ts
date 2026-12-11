import { useCallback, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  getVideoPlatformLabel,
  isVideoSegmentAudio,
  isVideoSourceKind,
  type CaptionTrackInfo,
  type IncomingContentPayload,
  type MistakeWordEntry,
  type RuntimeMessage,
  type SavedCard,
  type SessionProgressRecord,
  type ShadowUnit,
  type UserSettings,
  type VideoPlatform,
} from '../../../core/types';
import { logIgnoredError } from '../../../core/log';
import {
  detectLanguageFromText,
  mergeSegmentsIntoSentences,
  splitTextIntoSentences,
} from '../../../core/segmentation';
import type { SessionAction, SessionState } from '../../../core/session-machine';
import { getSessionProgressByUrl } from '../../../storage/db';
import { mapCaptionLangToBcp47 } from '../../../audio/asr';
import type { AudioControl } from './audio-control-types';
import type { MainTab } from './navigation';

export interface LoadPayloadOptions {
  keepSettingsOpen?: boolean;
  autoPlay?: boolean;
  resumeAtMs?: number;
  chunkingPreset?: UserSettings['chunkingPreset'];
}

interface UsePayloadLoaderOptions {
  stateRef: React.RefObject<SessionState>;
  settingsRef: React.RefObject<UserSettings>;
  dispatch: React.Dispatch<SessionAction>;
  audioControl: AudioControl;
  playUnitAtIndex: (index: number, unitsOverride?: ShadowUnit[]) => Promise<void>;
  setTab: React.Dispatch<React.SetStateAction<MainTab>>;
  setSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

function buildUnitsFromVideoPayload(
  payload: IncomingContentPayload,
  sessionId: string,
  defaultLang: string,
  chunkPreset: UserSettings['chunkingPreset'],
): { units: ShadowUnit[]; tracks: CaptionTrackInfo[]; activeTrackCode: string } {
  const videoPlatform = payload.sourceKind as VideoPlatform;
  const lang = mapCaptionLangToBcp47(payload.activeTrackLang || defaultLang);
  const trackList = payload.tracks ?? [];
  const firstTrack = trackList[0];
  const activeTrackCode =
    payload.activeTrackId ||
    payload.activeTrackLang ||
    firstTrack?.trackId ||
    firstTrack?.languageCode ||
    '';

  const sentences = mergeSegmentsIntoSentences(payload.segments ?? [], lang, chunkPreset);
  const audioKind =
    videoPlatform === 'netflix'
      ? 'netflix-segment'
      : videoPlatform === 'bilibili'
        ? 'bilibili-segment'
        : 'youtube-segment';
  const units: ShadowUnit[] = sentences.map((s, idx) => ({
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

  return { units, tracks: trackList, activeTrackCode };
}

function buildUnitsFromTextPayload(
  payload: IncomingContentPayload,
  sessionId: string,
  defaultLang: string,
  chunkPreset: UserSettings['chunkingPreset'],
): ShadowUnit[] {
  const pageFallbackLang = mapCaptionLangToBcp47(
    detectLanguageFromText(payload.rawText ?? '', payload.lang || defaultLang),
  );
  const sentences = splitTextIntoSentences(payload.rawText ?? '', pageFallbackLang, chunkPreset);
  return sentences.map((text, idx) => {
    const sentenceLang = mapCaptionLangToBcp47(detectLanguageFromText(text, pageFallbackLang));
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

function resolvePayloadUnits(
  payload: IncomingContentPayload,
  sessionId: string,
  defaultLang: string,
  chunkPreset: UserSettings['chunkingPreset'],
): { units: ShadowUnit[]; tracks: CaptionTrackInfo[]; activeTrackCode: string } {
  if (isVideoSourceKind(payload.sourceKind) && payload.segments?.length) {
    return buildUnitsFromVideoPayload(payload, sessionId, defaultLang, chunkPreset);
  }
  if (payload.rawText) {
    return {
      units: buildUnitsFromTextPayload(payload, sessionId, defaultLang, chunkPreset),
      tracks: [],
      activeTrackCode: '',
    };
  }
  return { units: [], tracks: [], activeTrackCode: '' };
}

function resolveStartIndex(
  units: ShadowUnit[],
  payload: IncomingContentPayload,
  savedProgress: SessionProgressRecord | undefined,
  explicitResumeAtMs: number | undefined,
): number {
  const isVideo = isVideoSourceKind(payload.sourceKind);
  if (explicitResumeAtMs !== undefined && isVideo) {
    const found = units.findIndex(
      (u) => isVideoSegmentAudio(u.audio) && u.audio.endMs > explicitResumeAtMs,
    );
    if (found >= 0) return found;
  }
  if (savedProgress && savedProgress.currentIndex < units.length) {
    return savedProgress.currentIndex;
  }
  const resumeMs = explicitResumeAtMs ?? payload.startTimeMs;
  if (isVideo && resumeMs && resumeMs > 1000) {
    const found = units.findIndex((u) => isVideoSegmentAudio(u.audio) && u.audio.endMs > resumeMs);
    if (found >= 0) return found;
  }
  return 0;
}

function buildVaultDrillUnits(cards: SavedCard[]): ShadowUnit[] {
  return cards.map((card, idx) => ({
    id: card.id,
    sessionId: 'vault:drill',
    index: idx,
    text: card.text,
    lang: card.lang,
    sourceKind: 'vault',
    sourceUrl: card.sourceUrl,
    sourceTitle: card.sourceTitle,
    audio: isVideoSegmentAudio(card.audio)
      ? { kind: 'speech-synthesis', lang: card.lang }
      : card.audio,
  }));
}

function buildMistakeDrillUnits(
  entries: MistakeWordEntry[],
  mode: 'context' | 'word',
  fallbackLang: string,
): ShadowUnit[] {
  return entries.map((entry, idx) => ({
    id: `mistake:${mode}:${entry.id}:${idx}`,
    sessionId: `mistake:drill:${mode}`,
    index: idx,
    text: mode === 'word' ? entry.word : entry.contextSentence || entry.word,
    lang: entry.lang || fallbackLang,
    sourceKind: 'vault',
    sourceUrl: entry.sourceUrl || 'shadolo://mistakes',
    sourceTitle:
      mode === 'word'
        ? `Mistake Word · ${entry.word}`
        : entry.sourceTitle || `Mistake Context · ${entry.word}`,
    audio: { kind: 'speech-synthesis', lang: entry.lang || fallbackLang },
    focusWord: entry.word,
  }));
}

function formatLoadedToastMessage(count: number, sourceKind: IncomingContentPayload['sourceKind']): string {
  const sourceLabel = isVideoSourceKind(sourceKind) ? getVideoPlatformLabel(sourceKind) : sourceKind;
  return `Loaded ${count} sentence${count > 1 ? 's' : ''} (${sourceLabel})`;
}

async function resolveSavedProgressForPayload(
  payload: IncomingContentPayload,
  units: ShadowUnit[],
  sessionId: string,
  explicitResumeAtMs: number | undefined,
): Promise<{
  sessionId: string;
  startIndex: number;
  initialScoresByIndex: Record<number, number> | undefined;
}> {
  const savedProgress =
    payload.sourceKind !== 'selection'
      ? await getSessionProgressByUrl(payload.sourceUrl)
      : undefined;
  return {
    sessionId: savedProgress?.sessionId ?? sessionId,
    startIndex: resolveStartIndex(units, payload, savedProgress, explicitResumeAtMs),
    initialScoresByIndex:
      savedProgress && savedProgress.totalUnits === units.length
        ? savedProgress.scoresByIndex
        : undefined,
  };
}

async function resolveCurrentWindowActiveTabId(): Promise<number | undefined> {
  if (typeof chrome === 'undefined' || !chrome.tabs?.query) return undefined;
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return activeTab?.id;
  } catch (err) {
    logIgnoredError('payload-loader:query-current-tab', err);
    return undefined;
  }
}

async function captureActiveTabPayload(): Promise<{
  payload: IncomingContentPayload | null;
  error: string | null;
}> {
  try {
    const tabId = await resolveCurrentWindowActiveTabId();
    const resp = (await chrome.runtime.sendMessage({
      type: 'SHADOLO_REQUEST_ACTIVE_TAB_CONTEXT',
      ...(tabId !== undefined ? { tabId } : {}),
    } satisfies RuntimeMessage)) as {
      ok?: boolean;
      payload?: IncomingContentPayload;
      error?: string;
    };
    if (resp?.ok && resp.payload) return { payload: resp.payload, error: null };
    const message = resp?.error || 'Could not load active tab.';
    toast.error(message);
    return { payload: null, error: message };
  } catch (err) {
    logIgnoredError('payload-loader:capture-tab', err);
    const message = 'Unable to reach the active browser tab.';
    toast.error(message);
    return { payload: null, error: message };
  }
}

async function fetchTrackPayloadForTab(
  tabId: number,
  chosenTrack: CaptionTrackInfo | undefined,
  trackKey: string,
): Promise<IncomingContentPayload | null> {
  try {
    const resp = (await chrome.tabs.sendMessage(tabId, {
      type: 'SHADOLO_EXTRACT_VIDEO',
      preferredLang: chosenTrack?.languageCode ?? trackKey,
      preferredTrackId: chosenTrack?.trackId,
    } satisfies RuntimeMessage)) as {
      ok?: boolean;
      payload?: Omit<IncomingContentPayload, 'tabId'>;
      error?: string;
    };
    if (resp?.ok && resp.payload) return { ...resp.payload, tabId };
    toast.error(resp?.error || 'Failed to switch caption track.');
  } catch (err) {
    logIgnoredError('payload-loader:select-track', err);
    toast.error('Failed to switch caption track.');
  }
  return null;
}

export function usePayloadLoader({
  stateRef,
  settingsRef,
  dispatch,
  audioControl,
  playUnitAtIndex,
  setTab,
  setSettingsOpen,
}: UsePayloadLoaderOptions) {
  const [tracks, setTracks] = useState<CaptionTrackInfo[]>([]);
  const [activeTrackCode, setActiveTrackCode] = useState<string>('');
  const [isCapturing, setIsCapturing] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const capturingRef = useRef(false);
  const activeTabIdRef = useRef<number>(-1);
  const lastPayloadRef = useRef<IncomingContentPayload | null>(null);

  const loadIncomingPayload = useCallback(
    async (payload: IncomingContentPayload, options?: LoadPayloadOptions) => {
      setCaptureError(null);
      audioControl.stopAllAudio();
      audioControl.recorderRef.current.abort();
      audioControl.asrRef.current.abort();
      if (!options?.keepSettingsOpen) {
        setSettingsOpen(false);
        setTab('practice');
      }
      activeTabIdRef.current = payload.tabId;
      lastPayloadRef.current = payload;

      const chunkPreset = options?.chunkingPreset ?? settingsRef.current.chunkingPreset;
      const sessionId = `${payload.sourceKind}:${payload.sourceUrl}`;
      const built = resolvePayloadUnits(payload, sessionId, settingsRef.current.defaultLang, chunkPreset);
      setTracks(built.tracks);
      setActiveTrackCode(built.activeTrackCode);
      if (built.units.length === 0) {
        const message = 'No practiceable sentences found in this content.';
        setCaptureError(message);
        toast.error(message);
        return;
      }

      const restored = await resolveSavedProgressForPayload(payload, built.units, sessionId, options?.resumeAtMs);
      dispatch({
        type: 'LOAD_SESSION',
        sessionId: restored.sessionId,
        units: built.units,
        startIndex: restored.startIndex,
        blindDefault: settingsRef.current.blindMaskDefault,
        initialScoresByIndex: restored.initialScoresByIndex,
      });
      toast.success(formatLoadedToastMessage(built.units.length, payload.sourceKind));
      if (options?.autoPlay !== false) void playUnitAtIndex(restored.startIndex, built.units);
    },
    [audioControl, dispatch, playUnitAtIndex, setSettingsOpen, setTab, settingsRef],
  );

  const handleCaptureActiveTab = useCallback(async () => {
    if (capturingRef.current) return;
    capturingRef.current = true;
    setIsCapturing(true);
    setCaptureError(null);
    try {
      const { payload, error } = await captureActiveTabPayload();
      if (payload) {
        await loadIncomingPayload(payload);
      } else if (error) {
        setCaptureError(error);
      }
    } finally {
      capturingRef.current = false;
      setIsCapturing(false);
    }
  }, [loadIncomingPayload]);

  const handleSelectVideoTrack = useCallback(
    async (trackKey: string) => {
      if (activeTabIdRef.current <= 0) return;
      const chosen = tracks.find((tr) => (tr.trackId ?? tr.languageCode) === trackKey);
      const cur = stateRef.current.units[stateRef.current.currentIndex];
      const resumeAtMs = cur && isVideoSegmentAudio(cur.audio) ? cur.audio.startMs : undefined;
      const nextPayload = await fetchTrackPayloadForTab(activeTabIdRef.current, chosen, trackKey);
      if (nextPayload) void loadIncomingPayload(nextPayload, { resumeAtMs });
    },
    [loadIncomingPayload, stateRef, tracks],
  );

  const startDrillSession = useCallback(
    (sessionId: string, units: ShadowUnit[]) => {
      setTracks([]);
      dispatch({ type: 'LOAD_SESSION', sessionId, units, startIndex: 0, blindDefault: settingsRef.current.blindMaskDefault });
      setTab('practice');
      void playUnitAtIndex(0, units);
    },
    [dispatch, playUnitAtIndex, setTab, settingsRef],
  );

  const handleDrillVaultCards = useCallback(
    (cards: SavedCard[]) => {
      if (cards.length > 0) startDrillSession('vault:drill', buildVaultDrillUnits(cards));
    },
    [startDrillSession],
  );

  const handleDrillMistakes = useCallback(
    (entries: MistakeWordEntry[], mode: 'context' | 'word') => {
      if (entries.length === 0) return;
      audioControl.stopAllAudio();
      lastPayloadRef.current = null;
      startDrillSession(`mistake:drill:${mode}`, buildMistakeDrillUnits(entries, mode, settingsRef.current.defaultLang));
    },
    [audioControl, settingsRef, startDrillSession],
  );

  const handleExitSession = useCallback(() => {
    audioControl.stopAllAudio();
    audioControl.recorderRef.current.abort();
    audioControl.asrRef.current.abort();
    setTracks([]);
    setActiveTrackCode('');
    setCaptureError(null);
    activeTabIdRef.current = -1;
    lastPayloadRef.current = null;
    dispatch({ type: 'CLEAR_SESSION' });
    setSettingsOpen(false);
    setTab('practice');
  }, [audioControl, dispatch, setSettingsOpen, setTab]);

  return {
    tracks,
    activeTrackCode,
    isCapturing,
    captureError,
    lastPayloadRef,
    loadIncomingPayload,
    handleCaptureActiveTab,
    handleExitSession,
    handleSelectVideoTrack,
    handleDrillVaultCards,
    handleDrillMistakes,
  };
}
