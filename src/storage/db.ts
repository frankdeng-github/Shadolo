import Dexie, { type Table } from 'dexie';
import type {
  MistakeStatus,
  MistakeWordEntry,
  SavedCard,
  SessionProgressRecord,
  SyncEntityType,
  SyncTombstoneEntry,
  TranslationEntry,
  TtsProviderId,
} from '../core/types';
import { normalizeSessionUrl } from '../core/session-resume';

export interface TtsCacheEntry {
  cacheKey: string;
  provider: TtsProviderId;
  voice: string;
  textHash: string;
  blob: Blob;
  durationMs: number;
  peaks: number[];
  byteSize: number;
  createdAt: number;
  lastAccessedAt: number;
}

export interface RecordingEntry {
  id: string;
  blob: Blob;
  durationMs: number;
  peaks: number[];
  byteSize: number;
  createdAt: number;
}

export interface StorageStats {
  ttsBytes: number;
  ttsCount: number;
  recordingBytes: number;
  recordingCount: number;
  savedCardCount: number;
  mistakeWordCount: number;
}

export class ShadoloDatabase extends Dexie {
  ttsCache!: Table<TtsCacheEntry, string>;
  sessions!: Table<SessionProgressRecord, string>;
  savedCards!: Table<SavedCard, string>;
  recordings!: Table<RecordingEntry, string>;
  mistakeWords!: Table<MistakeWordEntry, string>;
  syncTombstones!: Table<SyncTombstoneEntry, string>;
  translationCache!: Table<TranslationEntry, string>;

  constructor(name = 'shadolo_studio_db') {
    super(name);
    this.version(1).stores({
      ttsCache: 'cacheKey, provider, lastAccessedAt, createdAt',
      sessions: 'sessionId, sourceUrl, updatedAt',
      savedCards: 'id, lang, sourceKind, updatedAt',
      recordings: 'id, createdAt',
    });
    this.version(2).stores({
      ttsCache: 'cacheKey, provider, lastAccessedAt, createdAt',
      sessions: 'sessionId, sourceUrl, updatedAt',
      savedCards: 'id, lang, sourceKind, updatedAt',
      recordings: 'id, createdAt',
      mistakeWords: 'id, status, lang, nextReviewAt, missCount, updatedAt',
    });
    this.version(3).stores({
      ttsCache: 'cacheKey, provider, lastAccessedAt, createdAt',
      sessions: 'sessionId, sourceUrl, updatedAt',
      savedCards: 'id, lang, sourceKind, updatedAt',
      recordings: 'id, createdAt',
      mistakeWords: 'id, status, lang, nextReviewAt, missCount, updatedAt',
      syncTombstones: 'key, entityType, deletedAtMs',
    });
    this.version(4).stores({
      ttsCache: 'cacheKey, provider, lastAccessedAt, createdAt',
      sessions: 'sessionId, sourceUrl, updatedAt',
      savedCards: 'id, lang, sourceKind, updatedAt',
      recordings: 'id, createdAt',
      mistakeWords: 'id, status, lang, nextReviewAt, missCount, updatedAt',
      syncTombstones: 'key, entityType, deletedAtMs',
      translationCache: 'cacheKey, kind, updatedAt',
    });
  }
}

export const db = new ShadoloDatabase();

export function createShadoloDb(name: string): ShadoloDatabase {
  return new ShadoloDatabase(name);
}

/**
 * Compute a deterministic cache key for TTS clips.
 * Uses Web Crypto SHA-256 when available, with a deterministic FNV-1a fallback for test environments.
 */
export async function computeTtsCacheKey(params: {
  provider: TtsProviderId;
  voice: string;
  model?: string;
  text: string;
}): Promise<string> {
  const canonical = `${params.provider}|${params.model ?? ''}|${params.voice}|${params.text.trim()}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(canonical);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic 64-bit-ish hex fallback
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < canonical.length; i++) {
    const c = canonical.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function getCachedTts(
  cacheKey: string,
  database: ShadoloDatabase = db,
): Promise<TtsCacheEntry | undefined> {
  const entry = await database.ttsCache.get(cacheKey);
  if (entry) {
    await database.ttsCache.update(cacheKey, { lastAccessedAt: Date.now() });
  }
  return entry;
}

export async function putCachedTts(
  entry: Omit<TtsCacheEntry, 'byteSize' | 'createdAt' | 'lastAccessedAt'>,
  maxBytes: number,
  database: ShadoloDatabase = db,
): Promise<TtsCacheEntry> {
  const now = Date.now();
  const fullEntry: TtsCacheEntry = {
    ...entry,
    byteSize: entry.blob.size,
    createdAt: now,
    lastAccessedAt: now,
  };
  await database.ttsCache.put(fullEntry);
  await evictTtsCacheLru(maxBytes, database);
  return fullEntry;
}

export async function evictTtsCacheLru(
  maxBytes: number,
  database: ShadoloDatabase = db,
): Promise<number> {
  const entries = await database.ttsCache.orderBy('lastAccessedAt').toArray();
  let totalBytes = entries.reduce((sum, item) => sum + item.byteSize, 0);
  if (totalBytes <= maxBytes) return 0;

  let evicted = 0;
  for (const item of entries) {
    if (totalBytes <= maxBytes) break;
    await database.ttsCache.delete(item.cacheKey);
    totalBytes -= item.byteSize;
    evicted++;
  }
  return evicted;
}

export async function clearTtsCache(database: ShadoloDatabase = db): Promise<void> {
  await database.ttsCache.clear();
}

export async function saveRecording(
  record: Omit<RecordingEntry, 'byteSize' | 'createdAt'>,
  database: ShadoloDatabase = db,
): Promise<RecordingEntry> {
  const entry: RecordingEntry = {
    ...record,
    byteSize: record.blob.size,
    createdAt: Date.now(),
  };
  await database.recordings.put(entry);
  return entry;
}

export async function getRecording(
  id: string,
  database: ShadoloDatabase = db,
): Promise<RecordingEntry | undefined> {
  return database.recordings.get(id);
}

export async function upsertSessionProgress(
  progress: SessionProgressRecord,
  database: ShadoloDatabase = db,
): Promise<void> {
  await database.sessions.put(progress);
  await clearSyncTombstone('session', progress.sessionId, database);
}

export async function getSessionProgressByUrl(
  sourceUrl: string,
  database: ShadoloDatabase = db,
): Promise<SessionProgressRecord | undefined> {
  const canonical = normalizeSessionUrl(sourceUrl);
  const direct = await database.sessions.where('sourceUrl').equals(sourceUrl).toArray();
  const candidates =
    direct.length > 0
      ? direct
      : (await database.sessions.toArray()).filter(
          (row) => canonical && normalizeSessionUrl(row.sourceUrl) === canonical,
        );
  if (candidates.length === 0) return undefined;
  candidates.sort((a, b) => a.updatedAt - b.updatedAt);
  return candidates[candidates.length - 1];
}

export async function deleteSessionProgress(
  sessionId: string,
  database: ShadoloDatabase = db,
  options: {
    recordTombstone?: boolean;
    deletedAtMs?: number;
    deleteMatchingCanonicalUrl?: boolean;
  } = {},
): Promise<void> {
  const deletedAtMs = options.deletedAtMs ?? Date.now();
  const existing = await database.sessions.get(sessionId);
  const idsToDelete = new Set<string>([sessionId]);

  if (
    options.deleteMatchingCanonicalUrl !== false &&
    existing?.sourceUrl &&
    existing.sourceUrl !== 'shadolo://scratchpad'
  ) {
    const canonical = normalizeSessionUrl(existing.sourceUrl);
    if (canonical) {
      const allSessions = await database.sessions.toArray();
      for (const row of allSessions) {
        if (row.sourceUrl && normalizeSessionUrl(row.sourceUrl) === canonical) {
          idsToDelete.add(row.sessionId);
        }
      }
    }
  }

  const targetIds = Array.from(idsToDelete);
  await database.sessions.bulkDelete(targetIds);
  if (options.recordTombstone !== false) {
    await database.syncTombstones.bulkPut(
      targetIds.map((id) => ({
        key: `session:${id}`,
        entityType: 'session' as const,
        entityId: id,
        deletedAtMs,
      })),
    );
  }
}

async function recordSyncTombstone(
  entityType: SyncEntityType,
  entityId: string,
  deletedAtMs = Date.now(),
  database: ShadoloDatabase = db,
): Promise<void> {
  await database.syncTombstones.put({
    key: `${entityType}:${entityId}`,
    entityType,
    entityId,
    deletedAtMs,
  });
}

async function clearSyncTombstone(
  entityType: SyncEntityType,
  entityId: string,
  database: ShadoloDatabase = db,
): Promise<void> {
  await database.syncTombstones.delete(`${entityType}:${entityId}`);
}

export async function listSyncTombstones(
  database: ShadoloDatabase = db,
): Promise<SyncTombstoneEntry[]> {
  return database.syncTombstones.toArray();
}

export async function listSessionProgress(
  database: ShadoloDatabase = db,
): Promise<SessionProgressRecord[]> {
  return database.sessions.orderBy('updatedAt').reverse().toArray();
}

export async function upsertSavedCard(
  card: SavedCard,
  database: ShadoloDatabase = db,
): Promise<void> {
  await database.savedCards.put(card);
  await clearSyncTombstone('saved_card', card.id, database);
}

export async function listSavedCards(
  database: ShadoloDatabase = db,
): Promise<SavedCard[]> {
  return database.savedCards.orderBy('updatedAt').reverse().toArray();
}

export async function deleteSavedCard(
  id: string,
  database: ShadoloDatabase = db,
  options: { recordTombstone?: boolean; deletedAtMs?: number } = {},
): Promise<void> {
  const existing = await database.savedCards.get(id);
  if (existing?.recordingId) {
    await database.recordings.delete(existing.recordingId);
  }
  await database.savedCards.delete(id);
  if (options.recordTombstone !== false) {
    await recordSyncTombstone('saved_card', id, options.deletedAtMs ?? Date.now(), database);
  }
}

export async function listMistakeWords(
  database: ShadoloDatabase = db,
): Promise<MistakeWordEntry[]> {
  return database.mistakeWords.orderBy('updatedAt').reverse().toArray();
}

export async function getMistakeWordsByIds(
  ids: string[],
  database: ShadoloDatabase = db,
): Promise<Map<string, MistakeWordEntry>> {
  if (ids.length === 0) return new Map();
  const rows = await database.mistakeWords.bulkGet(ids);
  const map = new Map<string, MistakeWordEntry>();
  for (const row of rows) {
    if (row) map.set(row.id, row);
  }
  return map;
}

export async function bulkUpsertMistakeWords(
  entries: MistakeWordEntry[],
  database: ShadoloDatabase = db,
): Promise<void> {
  if (entries.length === 0) return;
  await database.mistakeWords.bulkPut(entries);
  await database.syncTombstones.bulkDelete(entries.map((e) => `mistake_word:${e.id}`));
}

export async function upsertMistakeWord(
  entry: MistakeWordEntry,
  database: ShadoloDatabase = db,
): Promise<void> {
  await database.mistakeWords.put(entry);
  await clearSyncTombstone('mistake_word', entry.id, database);
}

export async function setMistakeWordStatus(
  id: string,
  status: MistakeStatus,
  database: ShadoloDatabase = db,
): Promise<void> {
  const existing = await database.mistakeWords.get(id);
  if (!existing) return;
  await database.mistakeWords.put({
    ...existing,
    status,
    correctStreak: status === 'mastered' ? Math.max(2, existing.correctStreak) : 0,
    updatedAt: Date.now(),
  });
}

export async function deleteMistakeWord(
  id: string,
  database: ShadoloDatabase = db,
  options: { recordTombstone?: boolean; deletedAtMs?: number } = {},
): Promise<void> {
  await database.mistakeWords.delete(id);
  if (options.recordTombstone !== false) {
    await recordSyncTombstone('mistake_word', id, options.deletedAtMs ?? Date.now(), database);
  }
}

export async function getCachedTranslation(
  cacheKey: string,
  database: ShadoloDatabase = db,
): Promise<TranslationEntry | undefined> {
  return database.translationCache.get(cacheKey);
}

export async function getCachedTranslationsByKeys(
  cacheKeys: string[],
  database: ShadoloDatabase = db,
): Promise<Map<string, TranslationEntry>> {
  const uniqueKeys = Array.from(new Set(cacheKeys.filter(Boolean)));
  if (uniqueKeys.length === 0) return new Map();
  const rows = await database.translationCache.bulkGet(uniqueKeys);
  const map = new Map<string, TranslationEntry>();
  for (const row of rows) {
    if (row) map.set(row.cacheKey, row);
  }
  return map;
}

export async function putCachedTranslation(
  entry: TranslationEntry,
  database: ShadoloDatabase = db,
): Promise<void> {
  await database.translationCache.put(entry);
}

export async function getStorageStats(
  database: ShadoloDatabase = db,
): Promise<StorageStats> {
  const [ttsItems, recItems, savedCardCount, mistakeWordCount] = await Promise.all([
    database.ttsCache.toArray(),
    database.recordings.toArray(),
    database.savedCards.count(),
    database.mistakeWords.where('status').equals('active').count(),
  ]);
  return {
    ttsBytes: ttsItems.reduce((sum, item) => sum + item.byteSize, 0),
    ttsCount: ttsItems.length,
    recordingBytes: recItems.reduce((sum, item) => sum + item.byteSize, 0),
    recordingCount: recItems.length,
    savedCardCount,
    mistakeWordCount,
  };
}
