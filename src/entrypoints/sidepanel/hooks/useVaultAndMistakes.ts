import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';
import type {
  MistakeStatus,
  MistakeWordEntry,
  SavedCard,
  SessionProgressRecord,
  ShadowUnit,
  UserSettings,
} from '../../../core/types';
import { logIgnoredError } from '../../../core/log';
import {
  buildManualMistakeEntry,
  buildMistakeId,
  formatMistakesAsTsv,
  normalizeMistakeWord,
} from '../../../core/mistakes';
import { buildTranslationCacheKey, preloadTranslationCache } from '../../../core/translation';
import { dedupeRecentSessions } from '../../../core/session-resume';
import type { SessionState } from '../../../core/session-machine';
import {
  clearTtsCache,
  deleteMistakeWord,
  deleteSavedCard,
  deleteSessionProgress,
  getRecording,
  getStorageStats,
  listMistakeWords,
  listSavedCards,
  listSessionProgress,
  saveRecording,
  setMistakeWordStatus,
  upsertMistakeWord,
  upsertSavedCard,
  type StorageStats,
} from '../../../storage/db';
import { synthesizeSentenceAudio } from '../../../tts/providers';
import { speakWithBrowserSynthesis } from '../../../audio/waveform';
import type { RecordingResult } from '../../../audio/recorder';
import type { AudioControl } from './audio-control-types';

interface UseVaultAndMistakesOptions {
  stateRef: React.RefObject<SessionState>;
  settingsRef: React.RefObject<UserSettings>;
  audioControl: AudioControl;
  scheduleCloudSyncRef: React.RefObject<() => void>;
}

const EMPTY_STORAGE_STATS: StorageStats = {
  ttsBytes: 0,
  ttsCount: 0,
  recordingBytes: 0,
  recordingCount: 0,
  savedCardCount: 0,
  mistakeWordCount: 0,
};

async function persistBookmarkCard(params: {
  currentUnit: ShadowUnit;
  latestRecording: RecordingResult | null;
  state: SessionState;
}): Promise<void> {
  const { currentUnit, latestRecording, state } = params;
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
}

async function speakWordWithFallback(params: {
  rawWord: string;
  lang: string;
  cfg: UserSettings;
  audioControl: AudioControl;
  refreshVaultAndStats: () => Promise<void>;
}): Promise<void> {
  const { rawWord, lang, cfg, audioControl, refreshVaultAndStats } = params;
  const word = normalizeMistakeWord(rawWord) || rawWord.trim();
  if (!word) return;
  audioControl.wordPreviewPlayerRef.current.stop();

  if (cfg.ttsProvider !== 'web-speech') {
    try {
      const res = await synthesizeSentenceAudio(word, lang, cfg);
      if (res.blob) {
        await audioControl.wordPreviewPlayerRef.current.playBlob(res.blob, { rate: 0.92 });
        void refreshVaultAndStats();
        return;
      }
    } catch (err) {
      logIgnoredError('vault:word-tts-fallback', err);
    }
  }
  const { promise } = speakWithBrowserSynthesis(word, lang, 0.9);
  await promise.catch((err) => logIgnoredError('vault:word-speech-synthesis', err));
}

async function toggleMistakeWordInDb(params: {
  rawWord: string;
  lang: string;
  matchedSpoken: string | undefined;
  mistakeWordsMap: Map<string, MistakeWordEntry>;
  unit: ShadowUnit | undefined;
  locale: UserSettings['uiLocale'];
}): Promise<boolean> {
  const { rawWord, lang, matchedSpoken, mistakeWordsMap, unit, locale } = params;
  const id = buildMistakeId(rawWord, lang);
  if (id.endsWith(':')) return false;
  const existing = mistakeWordsMap.get(id);
  if (existing?.status === 'active') {
    await deleteMistakeWord(id);
    toast(locale === 'en' ? `Removed "${existing.word}"` : `已移出错词本：${existing.word}`);
    return true;
  }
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
  toast.success(locale === 'en' ? `Added "${entry.word}" to Mistakes` : `已加入错词本：${entry.word}`);
  return true;
}

async function ignoreMistakeWordInDb(
  rawWord: string,
  lang: string,
  mistakeWordsMap: Map<string, MistakeWordEntry>,
  locale: UserSettings['uiLocale'],
): Promise<boolean> {
  const id = buildMistakeId(rawWord, lang);
  if (id.endsWith(':')) return false;
  if (mistakeWordsMap.has(id)) {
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
  const clean = normalizeMistakeWord(rawWord);
  toast(locale === 'en' ? `Ignored "${clean}"` : `已永久忽略：${clean}`);
  return true;
}

function getClearedCacheToast(locale: UserSettings['uiLocale']): string {
  if (locale === 'en') return 'TTS audio cache cleared';
  if (locale === 'zh') return '已清空 TTS 音频缓存';
  return '已清空 TTS 缓存 · Cache cleared';
}

async function copyMistakesAsTsv(
  entries: MistakeWordEntry[],
  locale: UserSettings['uiLocale'],
): Promise<void> {
  if (entries.length === 0) return;
  try {
    const cacheKeyByEntryId = new Map<string, string>();
    for (const entry of entries) {
      cacheKeyByEntryId.set(entry.id, buildTranslationCacheKey('word', entry.word, entry.lang));
    }
    const cachedByKey = await preloadTranslationCache(Array.from(cacheKeyByEntryId.values()));
    const translationsByEntryId = new Map();
    for (const [entryId, cacheKey] of cacheKeyByEntryId) {
      const hit = cachedByKey.get(cacheKey);
      if (hit) translationsByEntryId.set(entryId, hit);
    }

    await navigator.clipboard.writeText(formatMistakesAsTsv(entries, translationsByEntryId));
    toast.success(
      locale === 'en'
        ? `Copied ${entries.length} mistake words (Anki TSV)`
        : `已复制 ${entries.length} 条错词（支持直接粘贴导入 Anki）`,
    );
  } catch (err) {
    logIgnoredError('vault:export-tsv', err);
    toast.error('Clipboard permission denied.');
  }
}

async function playSavedCardRecording(card: SavedCard, audioControl: AudioControl): Promise<void> {
  if (!card.recordingId) return;
  const entry = await getRecording(card.recordingId);
  if (!entry) {
    toast.error('Recording not found in local storage.');
    return;
  }
  void audioControl.userPlayerRef.current.playBlob(entry.blob);
}

export function useVaultAndMistakes({
  stateRef,
  settingsRef,
  audioControl,
  scheduleCloudSyncRef,
}: UseVaultAndMistakesOptions) {
  const [savedCards, setSavedCards] = useState<SavedCard[]>([]);
  const [mistakeWords, setMistakeWords] = useState<MistakeWordEntry[]>([]);
  const [recentSessions, setRecentSessions] = useState<SessionProgressRecord[]>([]);
  const [storageStats, setStorageStats] = useState<StorageStats>(EMPTY_STORAGE_STATS);

  const mistakeWordsMap = useMemo(
    () => new Map(mistakeWords.map((entry) => [entry.id, entry])),
    [mistakeWords],
  );

  const refreshVaultAndStats = useCallback(async () => {
    const [cards, mistakes, sessions, stats] = await Promise.all([
      listSavedCards(),
      listMistakeWords(),
      listSessionProgress(),
      getStorageStats(),
    ]);
    setSavedCards(cards);
    setMistakeWords(mistakes);
    setRecentSessions(dedupeRecentSessions(sessions, 4));
    setStorageStats(stats);
  }, []);

  const refreshRecentSessionsOnly = useCallback(async () => {
    setRecentSessions(dedupeRecentSessions(await listSessionProgress(), 4));
  }, []);

  const refreshAndSync = useCallback(async () => {
    await refreshVaultAndStats();
    scheduleCloudSyncRef.current();
  }, [refreshVaultAndStats, scheduleCloudSyncRef]);

  const handleToggleBookmark = useCallback(
    async (unit: ShadowUnit | undefined, bookmarked: boolean, rec: RecordingResult | null) => {
      if (!unit) return;
      if (bookmarked) {
        await deleteSavedCard(unit.id);
        await refreshVaultAndStats();
        toast('Removed from Vault');
        return;
      }
      await persistBookmarkCard({ currentUnit: unit, latestRecording: rec, state: stateRef.current });
      await refreshAndSync();
      toast.success('Saved sentence to Vault');
    },
    [refreshAndSync, refreshVaultAndStats, stateRef],
  );

  const handleSpeakWord = useCallback(
    (rawWord: string, lang: string) =>
      speakWordWithFallback({ rawWord, lang, cfg: settingsRef.current, audioControl, refreshVaultAndStats }),
    [audioControl, refreshVaultAndStats, settingsRef],
  );

  const handleToggleMistakeWord = useCallback(
    async (rawWord: string, lang: string, matchedSpoken?: string) => {
      const unit = stateRef.current.units[stateRef.current.currentIndex];
      const changed = await toggleMistakeWordInDb({
        rawWord,
        lang,
        matchedSpoken,
        mistakeWordsMap,
        unit,
        locale: settingsRef.current.uiLocale,
      });
      if (changed) await refreshAndSync();
    },
    [mistakeWordsMap, refreshAndSync, settingsRef, stateRef],
  );

  const handleIgnoreMistakeWord = useCallback(
    async (rawWord: string, lang: string) => {
      if (await ignoreMistakeWordInDb(rawWord, lang, mistakeWordsMap, settingsRef.current.uiLocale)) {
        await refreshAndSync();
      }
    },
    [mistakeWordsMap, refreshAndSync, settingsRef],
  );

  const handleExportMistakesTsv = useCallback(
    (entries: MistakeWordEntry[]) => copyMistakesAsTsv(entries, settingsRef.current.uiLocale),
    [settingsRef],
  );
  const handlePlaySavedCard = useCallback((card: SavedCard) => playSavedCardRecording(card, audioControl), [audioControl]);
  const handleDeleteSavedCard = useCallback(async (id: string) => { await deleteSavedCard(id); await refreshAndSync(); toast('Removed from Vault'); }, [refreshAndSync]);
  const handleSetMistakeStatus = useCallback(async (id: string, status: MistakeStatus) => { await setMistakeWordStatus(id, status); await refreshAndSync(); }, [refreshAndSync]);
  const handleDeleteMistake = useCallback(async (id: string) => { await deleteMistakeWord(id); await refreshAndSync(); }, [refreshAndSync]);
  const handleDeleteRecentSession = useCallback(async (id: string) => { await deleteSessionProgress(id); await refreshRecentSessionsOnly(); scheduleCloudSyncRef.current(); }, [refreshRecentSessionsOnly, scheduleCloudSyncRef]);
  const handleClearTtsCache = useCallback(async () => { await clearTtsCache(); await refreshVaultAndStats(); toast.success(getClearedCacheToast(settingsRef.current.uiLocale)); }, [refreshVaultAndStats, settingsRef]);

  return {
    savedCards, mistakeWords, mistakeWordsMap, recentSessions, storageStats,
    refreshVaultAndStats, refreshRecentSessionsOnly, handleToggleBookmark, handleSpeakWord,
    handleToggleMistakeWord, handleIgnoreMistakeWord, handleExportMistakesTsv, handlePlaySavedCard,
    handleDeleteSavedCard, handleSetMistakeStatus, handleDeleteMistake, handleDeleteRecentSession, handleClearTtsCache,
  };
}
