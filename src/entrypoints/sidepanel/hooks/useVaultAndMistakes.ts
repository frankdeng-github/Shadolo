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
import type { AudioControl } from './useAudioControl';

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

  const mistakeWordsMap = useMemo(() => {
    const map = new Map<string, MistakeWordEntry>();
    for (const entry of mistakeWords) {
      map.set(entry.id, entry);
    }
    return map;
  }, [mistakeWords]);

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
    const sessions = await listSessionProgress();
    setRecentSessions(dedupeRecentSessions(sessions, 4));
  }, []);

  const handleToggleBookmark = useCallback(
    async (
      currentUnit: ShadowUnit | undefined,
      isCurrentBookmarked: boolean,
      latestRecording: RecordingResult | null,
    ) => {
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
      const s = stateRef.current;
      await upsertSavedCard({
        id: currentUnit.id,
        text: currentUnit.text,
        lang: currentUnit.lang,
        sourceKind: currentUnit.sourceKind,
        sourceUrl: currentUnit.sourceUrl,
        sourceTitle: currentUnit.sourceTitle,
        audio: currentUnit.audio,
        latestScore: s.latestScore?.score ?? s.scoresByIndex[s.currentIndex] ?? null,
        recordingId,
        recordingPeaks,
        recordingDurationMs,
        createdAt: now,
        updatedAt: now,
      });
      await refreshVaultAndStats();
      scheduleCloudSyncRef.current();
      toast.success('Saved sentence to Vault');
    },
    [refreshVaultAndStats, scheduleCloudSyncRef, stateRef],
  );

  const handleSpeakWord = useCallback(
    async (rawWord: string, lang: string) => {
      const word = normalizeMistakeWord(rawWord) || rawWord.trim();
      if (!word) return;
      audioControl.wordPreviewPlayerRef.current.stop();
      const cfg = settingsRef.current;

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
    },
    [audioControl.wordPreviewPlayerRef, refreshVaultAndStats, settingsRef],
  );

  const handleToggleMistakeWord = useCallback(
    async (rawWord: string, lang: string, matchedSpoken?: string) => {
      const id = buildMistakeId(rawWord, lang);
      if (id.endsWith(':')) return;
      const existing = mistakeWordsMap.get(id);
      if (existing?.status === 'active') {
        await deleteMistakeWord(id);
        await refreshVaultAndStats();
        scheduleCloudSyncRef.current();
        toast(
          settingsRef.current.uiLocale === 'en'
            ? `Removed "${existing.word}"`
            : `已移出错词本：${existing.word}`,
        );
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
      scheduleCloudSyncRef.current();
      toast.success(
        settingsRef.current.uiLocale === 'en'
          ? `Added "${entry.word}" to Mistakes`
          : `已加入错词本：${entry.word}`,
      );
    },
    [mistakeWordsMap, refreshVaultAndStats, scheduleCloudSyncRef, settingsRef, stateRef],
  );

  const handleIgnoreMistakeWord = useCallback(
    async (rawWord: string, lang: string) => {
      const id = buildMistakeId(rawWord, lang);
      if (id.endsWith(':')) return;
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
      await refreshVaultAndStats();
      scheduleCloudSyncRef.current();
      toast(
        settingsRef.current.uiLocale === 'en'
          ? `Ignored "${normalizeMistakeWord(rawWord)}"`
          : `已永久忽略：${normalizeMistakeWord(rawWord)}`,
      );
    },
    [mistakeWordsMap, refreshVaultAndStats, scheduleCloudSyncRef, settingsRef],
  );

  const handleExportMistakesTsv = useCallback(
    async (entries: MistakeWordEntry[]) => {
      if (entries.length === 0) return;
      try {
        await navigator.clipboard.writeText(formatMistakesAsTsv(entries));
        toast.success(
          settingsRef.current.uiLocale === 'en'
            ? `Copied ${entries.length} mistake words (Anki TSV)`
            : `已复制 ${entries.length} 条错词（支持直接粘贴导入 Anki）`,
        );
      } catch (err) {
        logIgnoredError('vault:export-tsv', err);
        toast.error('Clipboard permission denied.');
      }
    },
    [settingsRef],
  );

  const handlePlaySavedCard = useCallback(
    async (card: SavedCard) => {
      if (!card.recordingId) return;
      const entry = await getRecording(card.recordingId);
      if (!entry) {
        toast.error('Recording not found in local storage.');
        return;
      }
      void audioControl.userPlayerRef.current.playBlob(entry.blob);
    },
    [audioControl.userPlayerRef],
  );

  const handleDeleteSavedCard = useCallback(
    async (id: string) => {
      await deleteSavedCard(id);
      await refreshVaultAndStats();
      scheduleCloudSyncRef.current();
      toast('Removed from Vault');
    },
    [refreshVaultAndStats, scheduleCloudSyncRef],
  );

  const handleSetMistakeStatus = useCallback(
    async (id: string, status: MistakeStatus) => {
      await setMistakeWordStatus(id, status);
      await refreshVaultAndStats();
      scheduleCloudSyncRef.current();
    },
    [refreshVaultAndStats, scheduleCloudSyncRef],
  );

  const handleDeleteMistake = useCallback(
    async (id: string) => {
      await deleteMistakeWord(id);
      await refreshVaultAndStats();
      scheduleCloudSyncRef.current();
    },
    [refreshVaultAndStats, scheduleCloudSyncRef],
  );

  const handleDeleteRecentSession = useCallback(
    async (sessionId: string) => {
      await deleteSessionProgress(sessionId);
      await refreshRecentSessionsOnly();
    },
    [refreshRecentSessionsOnly],
  );

  const handleClearTtsCache = useCallback(async () => {
    await clearTtsCache();
    await refreshVaultAndStats();
    const locale = settingsRef.current.uiLocale;
    const msg =
      locale === 'en'
        ? 'TTS audio cache cleared'
        : locale === 'zh'
          ? '已清空 TTS 音频缓存'
          : '已清空 TTS 缓存 · Cache cleared';
    toast.success(msg);
  }, [refreshVaultAndStats, settingsRef]);

  return {
    savedCards,
    mistakeWords,
    mistakeWordsMap,
    recentSessions,
    storageStats,
    refreshVaultAndStats,
    refreshRecentSessionsOnly,
    handleToggleBookmark,
    handleSpeakWord,
    handleToggleMistakeWord,
    handleIgnoreMistakeWord,
    handleExportMistakesTsv,
    handlePlaySavedCard,
    handleDeleteSavedCard,
    handleSetMistakeStatus,
    handleDeleteMistake,
    handleDeleteRecentSession,
    handleClearTtsCache,
  };
}
