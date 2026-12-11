import type {
  CloudSyncRecord,
  MistakeWordEntry,
  SavedCard,
  SessionProgressRecord,
  UserSettings,
} from '../core/types';
import {
  db,
  deleteMistakeWord,
  deleteSavedCard,
  deleteSessionProgress,
  listMistakeWords,
  listSavedCards,
  listSessionProgress,
  listSyncTombstones,
  type ShadoloDatabase,
} from '../storage/db';
import { loadSettings, saveSettings } from '../storage/settings';
import { isSignedIn, loadAuthState, updateAuthState } from './auth';
import { defaultCloudClient, type ShadoloCloudClient } from './client';

/** Non-sensitive preferences safe to sync across devices (NEVER sync BYOK API keys) */
const SYNCABLE_PREF_KEYS: Array<keyof UserSettings> = [
  'theme',
  'uiLocale',
  'defaultLang',
  'mode',
  'chunkingPreset',
  'segmentTailBufferMs',
  'mistakeCaptureMode',
  'rewardFeedbackMode',
  'rewardSoundVolume',
  'playbackRate',
  'loopCount',
  'autoAdvance',
  'blindMaskDefault',
  'pttAutoCompare',
  'cloudVoiceAccent',
  'cloudVoiceTier',
  'preferredSource',
];

export function extractSafeSettingsPref(settings: UserSettings): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const key of SYNCABLE_PREF_KEYS) {
    safe[key] = settings[key];
  }
  return safe;
}

export interface SyncRunSummary {
  pulled: number;
  pushed: number;
  skipped: number;
  serverTimeMs: number;
}

async function applyRemoteSavedCard(rec: CloudSyncRecord, database: ShadoloDatabase): Promise<boolean> {
  const [local, localTomb] = await Promise.all([
    database.savedCards.get(rec.entityId),
    database.syncTombstones.get(`saved_card:${rec.entityId}`),
  ]);
  const localTs = local?.updatedAt ?? 0;
  if (rec.deletedAtMs !== null) {
    if (rec.deletedAtMs < localTs) return false;
    await deleteSavedCard(rec.entityId, database, { recordTombstone: true, deletedAtMs: rec.deletedAtMs });
    return true;
  }
  if (localTomb && localTomb.deletedAtMs >= rec.updatedAtMs) return false;
  if (rec.updatedAtMs <= localTs) return false;
  const card = rec.payload as unknown as SavedCard;
  await database.savedCards.put({
    ...card,
    id: rec.entityId,
    recordingId: local?.recordingId,
    updatedAt: rec.updatedAtMs,
  });
  await database.syncTombstones.delete(`saved_card:${rec.entityId}`);
  return true;
}

async function applyRemoteMistakeWord(rec: CloudSyncRecord, database: ShadoloDatabase): Promise<boolean> {
  const [local, localTomb] = await Promise.all([
    database.mistakeWords.get(rec.entityId),
    database.syncTombstones.get(`mistake_word:${rec.entityId}`),
  ]);
  const localTs = local?.updatedAt ?? 0;
  if (rec.deletedAtMs !== null) {
    if (rec.deletedAtMs < localTs) return false;
    await deleteMistakeWord(rec.entityId, database, { recordTombstone: true, deletedAtMs: rec.deletedAtMs });
    return true;
  }
  if (localTomb && localTomb.deletedAtMs >= rec.updatedAtMs) return false;
  if (rec.updatedAtMs <= localTs) return false;
  const entry = rec.payload as unknown as MistakeWordEntry;
  await database.mistakeWords.put({ ...entry, id: rec.entityId, updatedAt: rec.updatedAtMs });
  await database.syncTombstones.delete(`mistake_word:${rec.entityId}`);
  return true;
}

async function applyRemoteSession(rec: CloudSyncRecord, database: ShadoloDatabase): Promise<boolean> {
  const [local, localTomb] = await Promise.all([
    database.sessions.get(rec.entityId),
    database.syncTombstones.get(`session:${rec.entityId}`),
  ]);
  const localTs = local?.updatedAt ?? 0;
  if (rec.deletedAtMs !== null) {
    if (rec.deletedAtMs < localTs) return false;
    await deleteSessionProgress(rec.entityId, database, {
      recordTombstone: true,
      deletedAtMs: rec.deletedAtMs,
      deleteMatchingCanonicalUrl: false,
    });
    return true;
  }
  if (localTomb && localTomb.deletedAtMs >= rec.updatedAtMs) return false;
  if (rec.updatedAtMs <= localTs) return false;
  const session = rec.payload as unknown as SessionProgressRecord;
  await database.sessions.put({ ...session, sessionId: rec.entityId, updatedAt: rec.updatedAtMs });
  await database.syncTombstones.delete(`session:${rec.entityId}`);
  return true;
}

async function applyRemoteSettingsPref(rec: CloudSyncRecord): Promise<boolean> {
  const currentSettings = await loadSettings();
  const merged: UserSettings = { ...currentSettings };
  for (const key of SYNCABLE_PREF_KEYS) {
    if (rec.payload[key] !== undefined) {
      (merged as unknown as Record<string, unknown>)[key] = rec.payload[key];
    }
  }
  await saveSettings(merged);
  return true;
}

async function applyRemoteRecord(
  rec: CloudSyncRecord,
  database: ShadoloDatabase,
  includeSettingsPref: boolean,
): Promise<boolean> {
  switch (rec.entityType) {
    case 'saved_card':
      return applyRemoteSavedCard(rec, database);
    case 'mistake_word':
      return applyRemoteMistakeWord(rec, database);
    case 'session':
      return applyRemoteSession(rec, database);
    case 'settings_pref':
      return includeSettingsPref ? applyRemoteSettingsPref(rec) : false;
    default:
      return false;
  }
}

async function collectLocalChangesSince(
  database: ShadoloDatabase,
  sinceMs: number,
): Promise<CloudSyncRecord[]> {
  const [cards, mistakes, sessions, tombstones] = await Promise.all([
    listSavedCards(database),
    listMistakeWords(database),
    listSessionProgress(database),
    listSyncTombstones(database),
  ]);

  const toPush: CloudSyncRecord[] = [];
  for (const card of cards) {
    if (card.updatedAt <= sinceMs) continue;
    const { recordingId: _omitLocalRec, ...portableCard } = card;
    toPush.push({
      entityType: 'saved_card',
      entityId: card.id,
      payload: portableCard as unknown as Record<string, unknown>,
      updatedAtMs: card.updatedAt,
      deletedAtMs: null,
    });
  }
  for (const word of mistakes) {
    if (word.updatedAt <= sinceMs) continue;
    toPush.push({
      entityType: 'mistake_word',
      entityId: word.id,
      payload: word as unknown as Record<string, unknown>,
      updatedAtMs: word.updatedAt,
      deletedAtMs: null,
    });
  }
  for (const session of sessions) {
    if (session.updatedAt <= sinceMs) continue;
    toPush.push({
      entityType: 'session',
      entityId: session.sessionId,
      payload: session as unknown as Record<string, unknown>,
      updatedAtMs: session.updatedAt,
      deletedAtMs: null,
    });
  }
  for (const tomb of tombstones) {
    if (tomb.deletedAtMs <= sinceMs) continue;
    toPush.push({
      entityType: tomb.entityType,
      entityId: tomb.entityId,
      payload: {},
      updatedAtMs: tomb.deletedAtMs,
      deletedAtMs: tomb.deletedAtMs,
    });
  }
  return toPush;
}

/**
 * Local-First bidirectional incremental sync:
 * - Syncs lightweight JSON entities (`saved_card`, `mistake_word`, `session`, `settings_pref`)
 * - Preserves deletion tombstones across devices
 * - Strictly excludes binary `recordings`, `ttsCache`, and all BYOK API keys
 */
export async function syncWithCloud(
  options: {
    database?: ShadoloDatabase;
    client?: ShadoloCloudClient;
    includeSettingsPref?: boolean;
  } = {},
): Promise<SyncRunSummary | null> {
  const database = options.database ?? db;
  const client = options.client ?? defaultCloudClient;
  const auth = await loadAuthState();
  if (!isSignedIn(auth)) return null;

  const sinceMs = auth.lastSyncAtMs || 0;
  const { records: remoteRecords, serverTimeMs: pullTimeMs } = await client.pullSync(sinceMs);
  const includeSettingsPref = options.includeSettingsPref !== false;

  let pulled = 0;
  for (const rec of remoteRecords) {
    if (await applyRemoteRecord(rec, database, includeSettingsPref)) pulled += 1;
  }

  const toPush = await collectLocalChangesSince(database, sinceMs);
  let pushed = 0;
  let skipped = 0;
  let finalServerTimeMs = pullTimeMs;

  for (let i = 0; i < toPush.length; i += 200) {
    const res = await client.pushSync(toPush.slice(i, i + 200));
    pushed += res.accepted;
    skipped += res.skipped;
    finalServerTimeMs = Math.max(finalServerTimeMs, res.serverTimeMs);
  }

  await updateAuthState((latestAuth) => ({
    ...latestAuth,
    lastSyncAtMs: Math.max(latestAuth.lastSyncAtMs, finalServerTimeMs),
  }));

  return { pulled, pushed, skipped, serverTimeMs: finalServerTimeMs };
}
