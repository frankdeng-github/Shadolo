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
import type { AudioControl } from './useAudioControl';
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
  const videoPlatform = payload.sourceKind as 'youtube' | 'netflix';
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
  const audioKind = videoPlatform === 'netflix' ? 'netflix-segment' : 'youtube-segment';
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
  const activeTabIdRef = useRef<number>(-1);
  const lastPayloadRef = useRef<IncomingContentPayload | null>(null);

  const loadIncomingPayload = useCallback(
    async (payload: IncomingContentPayload, options?: LoadPayloadOptions) => {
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
      let units: ShadowUnit[] = [];

      if (isVideoSourceKind(payload.sourceKind) && payload.segments && payload.segments.length > 0) {
        const built = buildUnitsFromVideoPayload(
          payload,
          sessionId,
          settingsRef.current.defaultLang,
          chunkPreset,
        );
        units = built.units;
        setTracks(built.tracks);
        setActiveTrackCode(built.activeTrackCode);
      } else if (payload.rawText) {
        setTracks([]);
        setActiveTrackCode('');
        units = buildUnitsFromTextPayload(
          payload,
          sessionId,
          settingsRef.current.defaultLang,
          chunkPreset,
        );
      }

      if (units.length === 0) {
        toast.error('No practiceable sentences found in this content.');
        return;
      }

      const savedProgress =
        payload.sourceKind !== 'selection'
          ? await getSessionProgressByUrl(payload.sourceUrl)
          : undefined;
      const restoredSessionId = savedProgress?.sessionId ?? sessionId;
      const restoredScoresByIndex =
        savedProgress && savedProgress.totalUnits === units.length
          ? savedProgress.scoresByIndex
          : undefined;
      const startIndex = resolveStartIndex(units, payload, savedProgress, options?.resumeAtMs);

      dispatch({
        type: 'LOAD_SESSION',
        sessionId: restoredSessionId,
        units,
        startIndex,
        blindDefault: settingsRef.current.blindMaskDefault,
        initialScoresByIndex: restoredScoresByIndex,
      });

      const sourceLabel = isVideoSourceKind(payload.sourceKind)
        ? getVideoPlatformLabel(payload.sourceKind)
        : payload.sourceKind;
      toast.success(`Loaded ${units.length} sentence${units.length > 1 ? 's' : ''} (${sourceLabel})`);
      if (options?.autoPlay !== false) {
        void playUnitAtIndex(startIndex, units);
      }
    },
    [audioControl, dispatch, playUnitAtIndex, setSettingsOpen, setTab, settingsRef],
  );

  const handleCaptureActiveTab = useCallback(async () => {
    try {
      const resp = (await chrome.runtime.sendMessage({
        type: 'SHADOLO_REQUEST_ACTIVE_TAB_CONTEXT',
      } satisfies RuntimeMessage)) as {
        ok?: boolean;
        payload?: IncomingContentPayload;
        error?: string;
      };
      if (resp?.ok && resp.payload) {
        void loadIncomingPayload(resp.payload);
      } else {
        toast.error(resp?.error || 'Could not load active tab.');
      }
    } catch (err) {
      logIgnoredError('payload-loader:capture-tab', err);
      toast.error('Unable to reach the active browser tab.');
    }
  }, [loadIncomingPayload]);

  const handleSelectVideoTrack = useCallback(
    async (trackKey: string) => {
      if (activeTabIdRef.current <= 0) return;
      const chosenTrack = tracks.find((tr) => (tr.trackId ?? tr.languageCode) === trackKey);
      const cur = stateRef.current.units[stateRef.current.currentIndex];
      const resumeAtMs = cur && isVideoSegmentAudio(cur.audio) ? cur.audio.startMs : undefined;
      try {
        const resp = (await chrome.tabs.sendMessage(activeTabIdRef.current, {
          type: 'SHADOLO_EXTRACT_VIDEO',
          preferredLang: chosenTrack?.languageCode ?? trackKey,
          preferredTrackId: chosenTrack?.trackId,
        } satisfies RuntimeMessage)) as {
          ok?: boolean;
          payload?: Omit<IncomingContentPayload, 'tabId'>;
          error?: string;
        };
        if (resp?.ok && resp.payload) {
          void loadIncomingPayload(
            { ...resp.payload, tabId: activeTabIdRef.current },
            { resumeAtMs },
          );
        } else {
          toast.error(resp?.error || 'Failed to switch caption track.');
        }
      } catch (err) {
        logIgnoredError('payload-loader:select-track', err);
        toast.error('Failed to switch caption track.');
      }
    },
    [loadIncomingPayload, stateRef, tracks],
  );

  const handleDrillVaultCards = useCallback(
    (cards: SavedCard[]) => {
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
        audio: isVideoSegmentAudio(card.audio)
          ? { kind: 'speech-synthesis', lang: card.lang }
          : card.audio,
      }));
      setTracks([]);
      dispatch({
        type: 'LOAD_SESSION',
        sessionId: 'vault:drill',
        units,
        startIndex: 0,
        blindDefault: settingsRef.current.blindMaskDefault,
      });
      setTab('practice');
      void playUnitAtIndex(0, units);
    },
    [dispatch, playUnitAtIndex, setTab, settingsRef],
  );

  const handleDrillMistakes = useCallback(
    (entries: MistakeWordEntry[], mode: 'context' | 'word') => {
      if (entries.length === 0) return;
      audioControl.stopAllAudio();
      const fallbackLang = settingsRef.current.defaultLang;
      const units: ShadowUnit[] = entries.map((entry, idx) => ({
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
    [audioControl, dispatch, playUnitAtIndex, setTab, settingsRef],
  );

  return {
    tracks,
    activeTrackCode,
    lastPayloadRef,
    loadIncomingPayload,
    handleCaptureActiveTab,
    handleSelectVideoTrack,
    handleDrillVaultCards,
    handleDrillMistakes,
  };
}
