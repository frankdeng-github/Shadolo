import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  isVideoSegmentAudio,
  isVideoSourceKind,
  type IncomingContentPayload,
  type RuntimeMessage,
  type SessionProgressRecord,
  type ShadowUnit,
  type UserSettings,
} from '../../../core/types';
import { logIgnoredError } from '../../../core/log';
import type { SessionAction, SessionState } from '../../../core/session-machine';
import { buildResumeTargetUrl, normalizeSessionUrl } from '../../../core/session-resume';
import { getSessionProgressByUrl, upsertSessionProgress } from '../../../storage/db';
import { loadSettings, onSettingsChanged } from '../../../storage/settings';
import type { AudioControl } from './useAudioControl';
import type { LoadPayloadOptions } from './usePayloadLoader';
import { PENDING_PAYLOAD_KEY } from './navigation';

interface UseSessionPersistenceOptions {
  state: SessionState;
  stateRef: React.RefObject<SessionState>;
  settingsRef: React.RefObject<UserSettings>;
  setSettings: React.Dispatch<React.SetStateAction<UserSettings>>;
  dispatch: React.Dispatch<SessionAction>;
  audioControl: AudioControl;
  loadIncomingPayload: (
    payload: IncomingContentPayload,
    options?: LoadPayloadOptions,
  ) => Promise<void>;
  handleSourcePlaybackCompleted: () => void;
  beginRecording: (
    token: number,
    options?: { ptt?: boolean; silenceAutoFinalize?: boolean },
  ) => Promise<void>;
  finalizeRecording: (expectedToken: number) => Promise<{ playedRewardChime: boolean }>;
  schedulePttAutoCompare: (expectedToken: number, playedRewardChime: boolean) => void;
  refreshVaultAndStats: () => Promise<void>;
  refreshRecentSessionsOnly: () => Promise<void>;
  scheduleCloudSyncRef: React.RefObject<() => void>;
}

function buildUnitsFromCachedRecord(
  record: SessionProgressRecord,
  fallbackLang: string,
): ShadowUnit[] {
  const lang = record.lang || fallbackLang || 'en-US';
  return (record.cachedTexts ?? []).map((text, index) => ({
    id: `${record.sessionId}_${index}`,
    sessionId: record.sessionId,
    index,
    text,
    lang,
    sourceKind: record.sourceKind,
    sourceUrl: record.sourceUrl,
    sourceTitle: record.sourceTitle,
    audio: { kind: 'speech-synthesis', lang },
  }));
}

function waitForTabComplete(tabId: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timeout = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    }, 10_000);
    const onUpdated = (updatedId: number, info: { status?: string }) => {
      if (updatedId === tabId && info.status === 'complete') {
        clearTimeout(timeout);
        chrome.tabs.onUpdated.removeListener(onUpdated);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

async function requestActiveTabContext(): Promise<{
  ok?: boolean;
  payload?: IncomingContentPayload;
  error?: string;
}> {
  return (await chrome.runtime.sendMessage({
    type: 'SHADOLO_REQUEST_ACTIVE_TAB_CONTEXT',
  } satisfies RuntimeMessage)) as {
    ok?: boolean;
    payload?: IncomingContentPayload;
    error?: string;
  };
}

async function tryAutoRestoreActiveTab(
  loadedSettings: UserSettings,
  stateRef: React.RefObject<SessionState>,
  dispatch: React.Dispatch<SessionAction>,
  loadIncomingPayload: (
    payload: IncomingContentPayload,
    options?: LoadPayloadOptions,
  ) => Promise<void>,
): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.tabs?.query) return;
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!activeTab?.url) return;
    const matched = await getSessionProgressByUrl(activeTab.url);
    if (!matched || matched.sourceKind === 'vault' || stateRef.current.units.length > 0) return;

    const resp = await requestActiveTabContext();
    if (resp?.ok && resp.payload && stateRef.current.units.length === 0) {
      void loadIncomingPayload(resp.payload, { autoPlay: false });
      return;
    }

    if (
      !isVideoSourceKind(matched.sourceKind) &&
      matched.cachedTexts &&
      matched.cachedTexts.length > 0 &&
      stateRef.current.units.length === 0
    ) {
      const units = buildUnitsFromCachedRecord(matched, 'en-US');
      dispatch({
        type: 'LOAD_SESSION',
        sessionId: matched.sessionId,
        units,
        startIndex: matched.currentIndex,
        blindDefault: loadedSettings.blindMaskDefault,
        initialScoresByIndex: matched.scoresByIndex,
      });
    }
  } catch (err) {
    logIgnoredError('session-persistence:auto-restore', err);
  }
}

export function useSessionPersistence({
  state,
  stateRef,
  settingsRef,
  setSettings,
  dispatch,
  audioControl,
  loadIncomingPayload,
  handleSourcePlaybackCompleted,
  beginRecording,
  finalizeRecording,
  schedulePttAutoCompare,
  refreshVaultAndStats,
  refreshRecentSessionsOnly,
  scheduleCloudSyncRef,
}: UseSessionPersistenceOptions) {
  const [resumingSessionId, setResumingSessionId] = useState<string | null>(null);

  // Autosave session progress whenever index or scores change
  useEffect(() => {
    if (!state.sessionId || state.units.length === 0) return;
    const first = state.units[0]!;
    if (first.sourceKind === 'vault') return;

    const active = state.units[state.currentIndex] ?? first;
    const currentTimeMs = isVideoSegmentAudio(active.audio) ? active.audio.startMs : undefined;
    const cachedTexts =
      !isVideoSourceKind(first.sourceKind) && state.units.length <= 250
        ? state.units.map((u) => u.text)
        : undefined;

    void upsertSessionProgress({
      sessionId: state.sessionId,
      sourceKind: first.sourceKind,
      sourceUrl: first.sourceUrl,
      sourceTitle: first.sourceTitle,
      lang: first.lang,
      currentIndex: state.currentIndex,
      totalUnits: state.units.length,
      scoresByIndex: state.scoresByIndex,
      currentTimeMs,
      currentSentencePreview: active.text.slice(0, 140),
      cachedTexts,
      updatedAt: Date.now(),
    }).then(async () => {
      await refreshRecentSessionsOnly();
      scheduleCloudSyncRef.current();
    });
  }, [
    refreshRecentSessionsOnly,
    scheduleCloudSyncRef,
    state.currentIndex,
    state.scoresByIndex,
    state.sessionId,
    state.units,
  ]);

  // Boot: load settings, vault, pending payload, same-page auto-resume, and audio unlock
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
          return;
        }
      }

      await tryAutoRestoreActiveTab(loaded, stateRef, dispatch, loadIncomingPayload);
    })();

    const unsubscribeSettings = onSettingsChanged((next) => setSettings(next));
    const unlockAudio = () => audioControl.rewardSfxRef.current.unlock();
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      unsubscribeSettings();
      audioControl.disposeAll();
    };
  }, [audioControl, dispatch, loadIncomingPayload, refreshVaultAndStats, setSettings, stateRef]);

  // Subscribe to Chrome runtime messages from background & video content scripts
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return;

    const listener = (message: RuntimeMessage) => {
      if (message.type === 'SHADOLO_LOAD_PAYLOAD') {
        void chrome.storage?.session?.remove(PENDING_PAYLOAD_KEY);
        void loadIncomingPayload(message.payload);
        return;
      }
      if (message.type === 'SHADOLO_VIDEO_SEGMENT_ENDED') {
        handleSourcePlaybackCompleted();
        return;
      }
      if (message.type === 'SHADOLO_VIDEO_AD_STATE') {
        dispatch({ type: 'SET_AD_PAUSED', isAdPaused: message.isAdPlaying });
        return;
      }
      if (message.type === 'SHADOLO_VIDEO_USER_SEEKED') {
        const found = stateRef.current.units.findIndex(
          (u) => isVideoSegmentAudio(u.audio) && u.audio.endMs > message.currentTimeMs,
        );
        if (found >= 0 && found !== stateRef.current.currentIndex) {
          audioControl.stopAllAudio();
          audioControl.recorderRef.current.abort();
          audioControl.asrRef.current.abort();
          dispatch({ type: 'JUMP_TO_UNIT', index: found });
        }
        return;
      }
      if (message.type !== 'SHADOLO_PTT_GLOBAL') return;

      if (message.pressed && stateRef.current.units.length > 0 && !stateRef.current.pttActive) {
        audioControl.stopAllAudio();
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
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [
    audioControl,
    beginRecording,
    dispatch,
    finalizeRecording,
    handleSourcePlaybackCompleted,
    loadIncomingPayload,
    schedulePttAutoCompare,
    stateRef,
  ]);

  const handleResumeSession = useCallback(
    async (record: SessionProgressRecord) => {
      if (!isVideoSourceKind(record.sourceKind) && record.cachedTexts?.length) {
        audioControl.stopAllAudio();
        const units = buildUnitsFromCachedRecord(record, settingsRef.current.defaultLang);
        dispatch({
          type: 'LOAD_SESSION',
          sessionId: record.sessionId,
          units,
          startIndex: record.currentIndex,
          blindDefault: settingsRef.current.blindMaskDefault,
          initialScoresByIndex: record.scoresByIndex,
        });
        toast.success(
          settingsRef.current.uiLocale === 'en'
            ? `Resumed at sentence ${record.currentIndex + 1} / ${units.length}`
            : `已恢复至第 ${record.currentIndex + 1} / ${units.length} 句`,
        );
        return;
      }

      if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
        window.open(buildResumeTargetUrl(record), '_blank', 'noopener');
        return;
      }

      setResumingSessionId(record.sessionId);
      try {
        const targetCanonical = normalizeSessionUrl(record.sourceUrl);
        const openTabs = await chrome.tabs.query({ currentWindow: true });
        const existingTab = openTabs.find(
          (tabItem) => tabItem.id && tabItem.url && normalizeSessionUrl(tabItem.url) === targetCanonical,
        );

        let waitedNewTab = false;
        if (existingTab?.id) {
          await chrome.tabs.update(existingTab.id, { active: true });
          await new Promise((r) => setTimeout(r, 250));
        } else {
          const created = await chrome.tabs.create({
            url: buildResumeTargetUrl(record),
            active: true,
          });
          waitedNewTab = true;
          if (created.id) {
            await waitForTabComplete(created.id);
            await new Promise((r) => setTimeout(r, 1100));
          }
        }

        let resp = await requestActiveTabContext();
        if (!resp?.ok && waitedNewTab) {
          await new Promise((r) => setTimeout(r, 1600));
          resp = await requestActiveTabContext();
        }

        if (resp?.ok && resp.payload) {
          await loadIncomingPayload(resp.payload, { autoPlay: false });
        } else {
          toast.info(
            settingsRef.current.uiLocale === 'en'
              ? 'Opened page — click Load once the video starts playing.'
              : '已打开原页面，等视频就绪后点一下「载入当前视频」即可接续',
          );
        }
      } catch (err) {
        logIgnoredError('session-persistence:resume', err);
        toast.error(
          settingsRef.current.uiLocale === 'en'
            ? 'Could not reopen previous session.'
            : '无法打开上次练习页面，请手动打开后载入',
        );
      } finally {
        setResumingSessionId(null);
      }
    },
    [audioControl, dispatch, loadIncomingPayload, settingsRef],
  );

  return { resumingSessionId, handleResumeSession };
}
