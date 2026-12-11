import { useCallback, useEffect, useRef, useState } from 'react';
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
import type { AudioControl } from './audio-control-types';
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

async function requestActiveTabContext(tabId?: number): Promise<{
  ok?: boolean;
  payload?: IncomingContentPayload;
  error?: string;
}> {
  let targetTabId = tabId;
  if (targetTabId === undefined && typeof chrome !== 'undefined' && chrome.tabs?.query) {
    try {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      targetTabId = activeTab?.id;
    } catch {
      // Fallback to service worker tab resolution
    }
  }
  return (await chrome.runtime.sendMessage({
    type: 'SHADOLO_REQUEST_ACTIVE_TAB_CONTEXT',
    ...(targetTabId !== undefined ? { tabId: targetTabId } : {}),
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

    const resp = await requestActiveTabContext(activeTab.id);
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

function handleVideoUserSeeked(
  currentTimeMs: number,
  stateRef: React.RefObject<SessionState>,
  audioControl: AudioControl,
  dispatch: React.Dispatch<SessionAction>,
): void {
  const found = stateRef.current.units.findIndex(
    (u) => isVideoSegmentAudio(u.audio) && u.audio.endMs > currentTimeMs,
  );
  if (found < 0 || found === stateRef.current.currentIndex) return;
  audioControl.stopAllAudio();
  audioControl.recorderRef.current.abort();
  audioControl.asrRef.current.abort();
  dispatch({ type: 'JUMP_TO_UNIT', index: found });
}

function handleGlobalPttMessage(
  pressed: boolean,
  deps: Pick<
    UseSessionPersistenceOptions,
    'stateRef' | 'audioControl' | 'dispatch' | 'beginRecording' | 'finalizeRecording' | 'schedulePttAutoCompare'
  >,
): void {
  const { stateRef, audioControl, dispatch, beginRecording, finalizeRecording, schedulePttAutoCompare } = deps;
  if (pressed) {
    if (stateRef.current.units.length === 0 || stateRef.current.pttActive) return;
    audioControl.stopAllAudio();
    const tok = stateRef.current.attemptToken + 1;
    dispatch({ type: 'START_RECORDING', ptt: true });
    void beginRecording(tok, { ptt: true, silenceAutoFinalize: false });
    return;
  }
  if (!stateRef.current.pttActive) return;
  const tok = stateRef.current.attemptToken;
  dispatch({ type: 'PTT_RELEASE', token: tok });
  void finalizeRecording(tok).then((res) => {
    schedulePttAutoCompare(tok, res.playedRewardChime);
  });
}

function dispatchRuntimeMessage(
  message: RuntimeMessage,
  deps: Pick<
    UseSessionPersistenceOptions,
    | 'stateRef'
    | 'audioControl'
    | 'dispatch'
    | 'loadIncomingPayload'
    | 'handleSourcePlaybackCompleted'
    | 'beginRecording'
    | 'finalizeRecording'
    | 'schedulePttAutoCompare'
  >,
): void {
  switch (message.type) {
    case 'SHADOLO_LOAD_PAYLOAD':
      void chrome.storage?.session?.remove(PENDING_PAYLOAD_KEY);
      void deps.loadIncomingPayload(message.payload);
      return;
    case 'SHADOLO_VIDEO_SEGMENT_ENDED':
      deps.handleSourcePlaybackCompleted();
      return;
    case 'SHADOLO_VIDEO_AD_STATE':
      deps.dispatch({ type: 'SET_AD_PAUSED', isAdPaused: message.isAdPlaying });
      return;
    case 'SHADOLO_VIDEO_USER_SEEKED':
      handleVideoUserSeeked(message.currentTimeMs, deps.stateRef, deps.audioControl, deps.dispatch);
      return;
    case 'SHADOLO_PTT_GLOBAL':
      handleGlobalPttMessage(message.pressed, deps);
      return;
    default:
      return;
  }
}

function resumeCachedTextSession(
  record: SessionProgressRecord,
  cfg: UserSettings,
  audioControl: AudioControl,
  dispatch: React.Dispatch<SessionAction>,
): void {
  audioControl.stopAllAudio();
  const units = buildUnitsFromCachedRecord(record, cfg.defaultLang);
  dispatch({
    type: 'LOAD_SESSION',
    sessionId: record.sessionId,
    units,
    startIndex: record.currentIndex,
    blindDefault: cfg.blindMaskDefault,
    initialScoresByIndex: record.scoresByIndex,
  });
  toast.success(
    cfg.uiLocale === 'en'
      ? `Resumed at sentence ${record.currentIndex + 1} / ${units.length}`
      : `已恢复至第 ${record.currentIndex + 1} / ${units.length} 句`,
  );
}

async function focusOrCreateSessionTab(record: SessionProgressRecord): Promise<boolean> {
  const targetCanonical = normalizeSessionUrl(record.sourceUrl);
  const openTabs = await chrome.tabs.query({ currentWindow: true });
  const existingTab = openTabs.find(
    (tabItem) => tabItem.id && tabItem.url && normalizeSessionUrl(tabItem.url) === targetCanonical,
  );
  if (existingTab?.id) {
    await chrome.tabs.update(existingTab.id, { active: true });
    await new Promise((r) => setTimeout(r, 250));
    return false;
  }
  const created = await chrome.tabs.create({ url: buildResumeTargetUrl(record), active: true });
  if (created.id) {
    await waitForTabComplete(created.id);
    await new Promise((r) => setTimeout(r, 1100));
  }
  return true;
}

async function resumeTabSessionFromChrome(
  record: SessionProgressRecord,
  uiLocale: UserSettings['uiLocale'],
  loadIncomingPayload: UseSessionPersistenceOptions['loadIncomingPayload'],
): Promise<void> {
  const waitedNewTab = await focusOrCreateSessionTab(record);
  let resp = await requestActiveTabContext();
  if (!resp?.ok && waitedNewTab) {
    await new Promise((r) => setTimeout(r, 1600));
    resp = await requestActiveTabContext();
  }
  if (resp?.ok && resp.payload) {
    await loadIncomingPayload(resp.payload, { autoPlay: false });
    return;
  }
  toast.info(
    uiLocale === 'en'
      ? 'Opened page — click Load once the video starts playing.'
      : '已打开原页面，等视频就绪后点一下「载入当前视频」即可接续',
  );
}

async function bootSessionEnvironment(
  deps: Pick<
    UseSessionPersistenceOptions,
    'stateRef' | 'setSettings' | 'dispatch' | 'loadIncomingPayload' | 'refreshVaultAndStats'
  >,
): Promise<void> {
  const loaded = await loadSettings();
  deps.setSettings(loaded);
  deps.dispatch({ type: 'SET_MODE', mode: loaded.mode });
  deps.dispatch({ type: 'SET_LOOP', loopTarget: loaded.loopCount });
  deps.dispatch({ type: 'SET_AUTO_ADVANCE', enabled: loaded.autoAdvance });
  await deps.refreshVaultAndStats();

  if (typeof chrome !== 'undefined' && chrome.storage?.session) {
    const stored = await chrome.storage.session.get(PENDING_PAYLOAD_KEY);
    const pending = stored[PENDING_PAYLOAD_KEY] as IncomingContentPayload | undefined;
    if (pending) {
      await chrome.storage.session.remove(PENDING_PAYLOAD_KEY);
      void deps.loadIncomingPayload(pending);
      return;
    }
  }
  await tryAutoRestoreActiveTab(loaded, deps.stateRef, deps.dispatch, deps.loadIncomingPayload);
}

function persistActiveSessionProgress(
  params: Pick<SessionState, 'sessionId' | 'units' | 'currentIndex' | 'scoresByIndex'>,
  refreshRecentSessionsOnly: () => Promise<void>,
  scheduleCloudSyncRef: React.RefObject<() => void>,
): void {
  if (!params.sessionId || params.units.length === 0) return;
  const first = params.units[0]!;
  if (first.sourceKind === 'vault') return;

  const active = params.units[params.currentIndex] ?? first;
  const currentTimeMs = isVideoSegmentAudio(active.audio) ? active.audio.startMs : undefined;
  const cachedTexts =
    !isVideoSourceKind(first.sourceKind) && params.units.length <= 250
      ? params.units.map((u) => u.text)
      : undefined;

  void upsertSessionProgress({
    sessionId: params.sessionId,
    sourceKind: first.sourceKind,
    sourceUrl: first.sourceUrl,
    sourceTitle: first.sourceTitle,
    lang: first.lang,
    currentIndex: params.currentIndex,
    totalUnits: params.units.length,
    scoresByIndex: params.scoresByIndex,
    currentTimeMs,
    currentSentencePreview: active.text.slice(0, 140),
    cachedTexts,
    updatedAt: Date.now(),
  }).then(async () => {
    await refreshRecentSessionsOnly();
    scheduleCloudSyncRef.current();
  });
}

export function useSessionPersistence(opts: UseSessionPersistenceOptions) {
  const {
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
  } = opts;
  const [resumingSessionId, setResumingSessionId] = useState<string | null>(null);

  useEffect(() => {
    persistActiveSessionProgress(
      {
        sessionId: state.sessionId,
        units: state.units,
        currentIndex: state.currentIndex,
        scoresByIndex: state.scoresByIndex,
      },
      refreshRecentSessionsOnly,
      scheduleCloudSyncRef,
    );
  }, [
    refreshRecentSessionsOnly,
    scheduleCloudSyncRef,
    state.currentIndex,
    state.scoresByIndex,
    state.sessionId,
    state.units,
  ]);

  const bootDepsRef = useRef({
    stateRef,
    setSettings,
    dispatch,
    audioControl,
    loadIncomingPayload,
    refreshVaultAndStats,
  });
  bootDepsRef.current = {
    stateRef,
    setSettings,
    dispatch,
    audioControl,
    loadIncomingPayload,
    refreshVaultAndStats,
  };

  useEffect(() => {
    const boot = bootDepsRef.current;
    void bootSessionEnvironment({
      stateRef: boot.stateRef,
      setSettings: boot.setSettings,
      dispatch: boot.dispatch,
      loadIncomingPayload: boot.loadIncomingPayload,
      refreshVaultAndStats: boot.refreshVaultAndStats,
    });
    const unsubscribeSettings = onSettingsChanged((next) => bootDepsRef.current.setSettings(next));
    const unlockAudio = () => bootDepsRef.current.audioControl.rewardSfxRef.current.unlock();
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      unsubscribeSettings();
      bootDepsRef.current.audioControl.disposeAll();
    };
  }, []);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return;
    const listener = (message: RuntimeMessage) =>
      dispatchRuntimeMessage(message, {
        stateRef,
        audioControl,
        dispatch,
        loadIncomingPayload,
        handleSourcePlaybackCompleted,
        beginRecording,
        finalizeRecording,
        schedulePttAutoCompare,
      });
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
        resumeCachedTextSession(record, settingsRef.current, audioControl, dispatch);
        return;
      }
      if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
        window.open(buildResumeTargetUrl(record), '_blank', 'noopener');
        return;
      }
      setResumingSessionId(record.sessionId);
      try {
        await resumeTabSessionFromChrome(record, settingsRef.current.uiLocale, loadIncomingPayload);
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
