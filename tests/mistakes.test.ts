import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { scoreShadowAttempt } from '../src/core/scoring';
import {
  buildManualMistakeEntry,
  buildMistakeId,
  computeScoreMistakeUpdates,
  formatMistakesAsTsv,
  isStopwordForAutoCapture,
  sortMistakeWordsForReview,
} from '../src/core/mistakes';
import {
  bulkUpsertMistakeWords,
  createShadoloDb,
  deleteMistakeWord,
  getMistakeWordsByIds,
  getStorageStats,
  listMistakeWords,
  setMistakeWordStatus,
} from '../src/storage/db';
import type { MistakeWordEntry } from '../src/core/types';

describe('Pronunciation Mistake Notebook Engine & Persistence', () => {
  it('filters English and Chinese stopwords and digits during auto-capture, but allows manual pinning', () => {
    expect(isStopwordForAutoCapture('the', 'en-US')).toBe(true);
    expect(isStopwordForAutoCapture('of', 'en-US')).toBe(true);
    expect(isStopwordForAutoCapture('2026', 'en-US')).toBe(true);
    expect(isStopwordForAutoCapture('creativity', 'en-US')).toBe(false);
    expect(isStopwordForAutoCapture('的', 'zh-CN')).toBe(true);
    expect(isStopwordForAutoCapture('节奏', 'zh-CN')).toBe(false);

    const manual = buildManualMistakeEntry({
      word: 'the',
      lang: 'en-US',
      contextSentence: 'The rhythm matters.',
      sourceTitle: 'Test',
      sourceUrl: 'https://example.com',
    });
    expect(manual.status).toBe('active');
    expect(manual.source).toBe('manual');
    expect(manual.word).toBe('the');
  });

  it('skips auto-capture on failed/low-score takes (<25%) so muted mics never pollute the notebook', () => {
    const lowScore = scoreShadowAttempt(
      'She sent us the sensational crocheted pumpkin with remarkable creativity.',
      'she',
      'en-US',
    );
    expect(lowScore.score).toBeLessThan(25);

    const res = computeScoreMistakeUpdates({
      score: lowScore,
      existingMap: new Map(),
      contextSentence: 'She sent us the sensational crocheted pumpkin with remarkable creativity.',
      sourceTitle: 'CNN 10',
      sourceUrl: 'https://youtube.com/watch?v=test',
      lang: 'en-US',
      mode: 'auto-1',
    });
    expect(res.upserts).toEqual([]);
    expect(res.autoCapturedWords).toEqual([]);
  });

  it('captures missed content words cleanly in auto-1, stages pending in auto-2, and skips in manual', () => {
    const score = scoreShadowAttempt(
      'You really hook us with the creativity and pumpkin.',
      'you really hook us with creative',
      'en-US',
    );
    expect(score.score).toBeGreaterThanOrEqual(25);

    // auto-1: captures "creativity" (missed) & "pumpkin" (missed), ignores stopword "the" & "and"
    const r1 = computeScoreMistakeUpdates({
      score,
      existingMap: new Map(),
      contextSentence: 'You really hook us with the creativity and pumpkin.',
      sourceTitle: 'CNN 10',
      sourceUrl: 'https://youtube.com/watch?v=test',
      lang: 'en-US',
      mode: 'auto-1',
    });
    expect(r1.autoCapturedWords).toContain('creativity');
    expect(r1.autoCapturedWords).toContain('pumpkin');
    expect(r1.autoCapturedWords).not.toContain('the');
    expect(r1.autoCapturedWords).not.toContain('and');

    // auto-2: first miss is stored as 'pending' (not shown as active until 2nd miss)
    const r2First = computeScoreMistakeUpdates({
      score,
      existingMap: new Map(),
      contextSentence: 'You really hook us with the creativity and pumpkin.',
      sourceTitle: 'CNN 10',
      sourceUrl: 'https://youtube.com/watch?v=test',
      lang: 'en-US',
      mode: 'auto-2',
    });
    expect(r2First.autoCapturedWords).toEqual([]);
    const pendingMap = new Map(r2First.upserts.map((e) => [e.id, e]));
    expect(pendingMap.get(buildMistakeId('pumpkin', 'en-US'))?.status).toBe('pending');

    // Second miss promotes to 'active'
    const r2Second = computeScoreMistakeUpdates({
      score,
      existingMap: pendingMap,
      contextSentence: 'You really hook us with the creativity and pumpkin.',
      sourceTitle: 'CNN 10',
      sourceUrl: 'https://youtube.com/watch?v=test',
      lang: 'en-US',
      mode: 'auto-2',
    });
    expect(r2Second.autoCapturedWords).toContain('pumpkin');

    // manual: zero auto-capture
    const rManual = computeScoreMistakeUpdates({
      score,
      existingMap: new Map(),
      contextSentence: 'You really hook us with the creativity and pumpkin.',
      sourceTitle: 'CNN 10',
      sourceUrl: 'https://youtube.com/watch?v=test',
      lang: 'en-US',
      mode: 'manual',
    });
    expect(rManual.upserts).toEqual([]);
  });

  it('respects ignored words permanently and auto-graduates after 2 consecutive correct reads', () => {
    const now = 1_700_000_000_000;
    const activeEntry: MistakeWordEntry = {
      id: buildMistakeId('creativity', 'en-US'),
      word: 'creativity',
      lang: 'en-US',
      status: 'active',
      source: 'auto',
      missCount: 2,
      correctStreak: 0,
      contextSentence: 'Your creativity shines.',
      sourceTitle: 'CNN 10',
      sourceUrl: 'https://youtube.com/watch?v=test',
      nextReviewAt: now,
      reviewStage: 0,
      createdAt: now - 10000,
      updatedAt: now - 10000,
    };
    const ignoredEntry: MistakeWordEntry = {
      ...activeEntry,
      id: buildMistakeId('sageno', 'en-US'),
      word: 'sageno',
      status: 'ignored',
    };

    const existing = new Map<string, MistakeWordEntry>([
      [activeEntry.id, activeEntry],
      [ignoredEntry.id, ignoredEntry],
    ]);

    // 1st correct read -> streak becomes 1, still active; ignored "sageno" missed -> still untouched
    const pass1 = computeScoreMistakeUpdates({
      score: scoreShadowAttempt('Your creativity shines in Sageno.', 'your creativity shines in', 'en-US'),
      existingMap: existing,
      contextSentence: 'Your creativity shines in Sageno.',
      sourceTitle: 'CNN 10',
      sourceUrl: 'https://youtube.com/watch?v=test',
      lang: 'en-US',
      mode: 'auto-1',
      now,
    });
    expect(pass1.graduatedWords).toEqual([]);
    expect(pass1.autoCapturedWords).not.toContain('sageno');
    const after1 = pass1.upserts.find((e) => e.id === activeEntry.id)!;
    expect(after1.status).toBe('active');
    expect(after1.correctStreak).toBe(1);

    // 2nd consecutive correct read -> graduates to mastered with nextReviewAt in the future
    existing.set(after1.id, after1);
    const pass2 = computeScoreMistakeUpdates({
      score: scoreShadowAttempt('Your creativity shines.', 'your creativity shines', 'en-US'),
      existingMap: existing,
      contextSentence: 'Your creativity shines.',
      sourceTitle: 'CNN 10',
      sourceUrl: 'https://youtube.com/watch?v=test',
      lang: 'en-US',
      mode: 'auto-1',
      now: now + 5000,
    });
    expect(pass2.graduatedWords).toEqual(['creativity']);
    const after2 = pass2.upserts.find((e) => e.id === activeEntry.id)!;
    expect(after2.status).toBe('mastered');
    expect(after2.nextReviewAt).toBeGreaterThan(now + 5000);
  });

  it('persists mistakeWords in Dexie v2, prioritizes recurring words, and exports clean Anki TSV', async () => {
    const testDb = createShadoloDb(`shadolo_mistakes_test_${Date.now()}`);
    const e1 = buildManualMistakeEntry({
      word: 'pumpkin',
      lang: 'en-US',
      contextSentence: 'She sent us the crocheted pumpkin.',
      sourceTitle: 'CNN 10',
      sourceUrl: 'https://youtube.com/watch?v=1',
      now: 1000,
    });
    const e2: MistakeWordEntry = {
      ...buildManualMistakeEntry({
        word: 'creativity',
        lang: 'en-US',
        contextSentence: 'You hook us with your creativity.',
        sourceTitle: 'CNN 10',
        sourceUrl: 'https://youtube.com/watch?v=1',
        lastSpoken: 'creative',
        now: 900,
      }),
      missCount: 4,
    };

    await bulkUpsertMistakeWords([e1, e2], testDb);
    const loaded = await listMistakeWords(testDb);
    expect(loaded).toHaveLength(2);

    const sorted = sortMistakeWordsForReview(loaded, 2000);
    expect(sorted[0]?.word).toBe('creativity');

    const byIds = await getMistakeWordsByIds([e1.id, e2.id], testDb);
    expect(byIds.size).toBe(2);

    const stats = await getStorageStats(testDb);
    expect(stats.mistakeWordCount).toBe(2);

    await setMistakeWordStatus(e1.id, 'mastered', testDb);
    const statsAfter = await getStorageStats(testDb);
    expect(statsAfter.mistakeWordCount).toBe(1);

    const tsv = formatMistakesAsTsv(sorted);
    expect(tsv).toContain('Word\tContext Sentence\tCommon Misread\tMiss Count\tSource');
    expect(tsv).toContain('creativity\tYou hook us with your creativity.\tcreative\t4\tCNN 10');

    await deleteMistakeWord(e1.id, testDb);
    expect(await listMistakeWords(testDb)).toHaveLength(1);
    await testDb.delete();
  });
});
