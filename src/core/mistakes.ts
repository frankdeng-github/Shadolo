import type {
  MistakeCaptureMode,
  MistakeWordEntry,
  ScoreResult,
  TranslationEntry,
} from './types';

const DAY_MS = 24 * 60 * 60 * 1000;
const REVIEW_INTERVAL_DAYS = [1, 3, 7, 14] as const;

const EN_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'so', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'to', 'up',
  'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'has', 'have', 'had',
  'it', 'its', 'he', 'him', 'his', 'she', 'her', 'we', 'us', 'our', 'they', 'them', 'their', 'you', 'your', 'my', 'me', 'i',
  'this', 'that', 'these', 'those', 'here', 'there',
  'no', 'not', 'yes', 'all', 'one', 'two', 'can', 'will', 'just', 'from', 'with', 'into', 'out', 'off', 'too', 'very',
]);

const CJK_STOPWORDS = new Set([
  '的', '了', '吗', '呢', '吧', '啊', '呀', '哦', '嗯', '嘛',
  '是', '在', '和', '与', '就', '都', '也', '很', '把', '被',
  '我', '你', '他', '她', '它', '这', '那', '个', '一', '不',
  'の', 'に', 'は', 'を', 'た', 'が', 'で', 'て', 'と', 'も', 'な', 'だ',
]);

export function normalizeMistakeWord(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .trim();
}

function getMistakeLangGroup(lang: string): string {
  return (lang || 'en').toLowerCase().split('-')[0] || 'en';
}

export function buildMistakeId(rawWord: string, lang: string): string {
  const norm = normalizeMistakeWord(rawWord);
  return `${getMistakeLangGroup(lang)}:${norm}`;
}

export function isStopwordForAutoCapture(rawWord: string, lang: string): boolean {
  const word = normalizeMistakeWord(rawWord);
  if (!word || /^\d+$/.test(word)) return true;

  const group = getMistakeLangGroup(lang);
  if (group === 'en') {
    return word.length <= 1 || EN_STOPWORDS.has(word);
  }
  if (group === 'zh' || group === 'ja' || group === 'yue') {
    return CJK_STOPWORDS.has(word);
  }
  return word.length <= 1;
}

export interface ScoreMistakeInput {
  score: ScoreResult;
  existingMap: Map<string, MistakeWordEntry>;
  contextSentence: string;
  sourceTitle: string;
  sourceUrl: string;
  lang: string;
  mode: MistakeCaptureMode;
  now?: number;
}

export interface ScoreMistakeResult {
  upserts: MistakeWordEntry[];
  autoCapturedWords: string[];
  graduatedWords: string[];
}

interface WordAttemptOutcome {
  word: string;
  status: 'correct' | 'close' | 'missed';
  matchedSpoken?: string;
}

function collectWordOutcomes(score: ScoreResult, lang: string): Map<string, WordAttemptOutcome> {
  const perWordOutcome = new Map<string, WordAttemptOutcome>();
  for (const item of score.words) {
    const norm = normalizeMistakeWord(item.word);
    if (!norm) continue;
    const id = buildMistakeId(norm, lang);
    const prev = perWordOutcome.get(id);
    if (!prev || (item.status !== 'correct' && prev.status === 'correct')) {
      perWordOutcome.set(id, { word: norm, status: item.status, matchedSpoken: item.matchedSpoken });
    }
  }
  return perWordOutcome;
}

function applyCorrectOutcome(
  existing: MistakeWordEntry | undefined,
  now: number,
  upserts: MistakeWordEntry[],
  graduatedWords: string[],
): void {
  if (!existing || (existing.status !== 'active' && existing.status !== 'pending')) return;
  const nextStreak = existing.correctStreak + 1;
  if (existing.status === 'active' && nextStreak >= 2) {
    const nextStage = Math.min(REVIEW_INTERVAL_DAYS.length - 1, existing.reviewStage + 1);
    const intervalDays = REVIEW_INTERVAL_DAYS[nextStage] ?? 7;
    upserts.push({
      ...existing,
      status: 'mastered',
      correctStreak: nextStreak,
      reviewStage: nextStage,
      nextReviewAt: now + intervalDays * DAY_MS,
      updatedAt: now,
    });
    graduatedWords.push(existing.word);
    return;
  }
  upserts.push({ ...existing, correctStreak: nextStreak, updatedAt: now });
}

function buildMissedMistakeEntry(
  id: string,
  outcome: WordAttemptOutcome,
  existing: MistakeWordEntry | undefined,
  input: ScoreMistakeInput,
  now: number,
): MistakeWordEntry {
  const nextMissCount = (existing?.missCount ?? 0) + 1;
  const promoteActive =
    existing?.source === 'manual' ||
    existing?.status === 'active' ||
    existing?.status === 'mastered' ||
    input.mode === 'auto-1' ||
    nextMissCount >= 2;

  return {
    id,
    word: outcome.word,
    lang: existing?.lang || input.lang,
    status: promoteActive ? 'active' : 'pending',
    source: existing?.source ?? 'auto',
    missCount: nextMissCount,
    correctStreak: 0,
    lastSpoken: outcome.matchedSpoken || existing?.lastSpoken,
    contextSentence: input.contextSentence || existing?.contextSentence || '',
    sourceTitle: input.sourceTitle || existing?.sourceTitle || '',
    sourceUrl: input.sourceUrl || existing?.sourceUrl || '',
    nextReviewAt: now,
    reviewStage: Math.max(0, (existing?.reviewStage ?? 1) - 1),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

/**
 * Pure reducer that processes a finished shadowing score:
 * 1. Graduates active tracked words after 2 consecutive correct reads (even in manual mode).
 * 2. Auto-captures missed/close content words (when mode !== 'manual' and score >= 25%).
 * 3. Respects 'ignored' words permanently and applies Ebbinghaus 1d -> 3d -> 7d -> 14d review intervals.
 */
export function computeScoreMistakeUpdates(input: ScoreMistakeInput): ScoreMistakeResult {
  const now = input.now ?? Date.now();
  if (input.score.totalCount === 0 || !input.score.spokenText.trim()) {
    return { upserts: [], autoCapturedWords: [], graduatedWords: [] };
  }

  const perWordOutcome = collectWordOutcomes(input.score, input.lang);
  const allowAutoCapture = input.mode !== 'manual' && input.score.score >= 25;
  const upserts: MistakeWordEntry[] = [];
  const autoCapturedWords: string[] = [];
  const graduatedWords: string[] = [];

  for (const [id, outcome] of perWordOutcome) {
    const existing = input.existingMap.get(id);
    if (existing?.status === 'ignored') continue;

    if (outcome.status === 'correct') {
      applyCorrectOutcome(existing, now, upserts, graduatedWords);
      continue;
    }

    if (!allowAutoCapture) continue;
    if (!existing && isStopwordForAutoCapture(outcome.word, input.lang)) continue;

    const entry = buildMissedMistakeEntry(id, outcome, existing, input, now);
    upserts.push(entry);
    if (entry.status === 'active') autoCapturedWords.push(entry.word);
  }

  return { upserts, autoCapturedWords, graduatedWords };
}

export function buildManualMistakeEntry(params: {
  word: string;
  lang: string;
  contextSentence: string;
  sourceTitle: string;
  sourceUrl: string;
  lastSpoken?: string;
  existing?: MistakeWordEntry;
  now?: number;
}): MistakeWordEntry {
  const now = params.now ?? Date.now();
  const norm = normalizeMistakeWord(params.word);
  const id = buildMistakeId(norm, params.lang);
  const ex = params.existing;

  return {
    id,
    word: norm,
    lang: params.lang || ex?.lang || 'en-US',
    status: 'active',
    source: 'manual',
    missCount: Math.max(1, ex?.missCount ?? 1),
    correctStreak: 0,
    lastSpoken: params.lastSpoken ?? ex?.lastSpoken,
    contextSentence: params.contextSentence || ex?.contextSentence || '',
    sourceTitle: params.sourceTitle || ex?.sourceTitle || '',
    sourceUrl: params.sourceUrl || ex?.sourceUrl || '',
    nextReviewAt: now,
    reviewStage: ex?.reviewStage ?? 0,
    createdAt: ex?.createdAt ?? now,
    updatedAt: now,
  };
}

export function sortMistakeWordsForReview(
  entries: MistakeWordEntry[],
  now = Date.now(),
): MistakeWordEntry[] {
  return [...entries].sort((a, b) => {
    const aDue = a.status === 'active' || (a.status === 'mastered' && a.nextReviewAt <= now) ? 1 : 0;
    const bDue = b.status === 'active' || (b.status === 'mastered' && b.nextReviewAt <= now) ? 1 : 0;
    if (aDue !== bDue) return bDue - aDue;
    if (a.missCount !== b.missCount) return b.missCount - a.missCount;
    return b.updatedAt - a.updatedAt;
  });
}

export function formatMistakesAsTsv(
  entries: MistakeWordEntry[],
  translationsByKey?: Map<string, TranslationEntry>,
): string {
  const sanitize = (s: string) => s.replace(/[\t\r\n]+/g, ' ').trim();
  const includeTranslation = Boolean(translationsByKey && translationsByKey.size > 0);
  const header = includeTranslation
    ? 'Word\tTranslation\tContext Sentence\tCommon Misread\tMiss Count\tSource'
    : 'Word\tContext Sentence\tCommon Misread\tMiss Count\tSource';
  const lines = [header];
  for (const e of entries) {
    const trans = includeTranslation
      ? translationsByKey?.get(e.id)
      : undefined;
    const transText = trans
      ? [trans.phonetic, trans.translation].filter(Boolean).join(' ')
      : '';
    const cols = includeTranslation
      ? [
          sanitize(e.word),
          sanitize(transText),
          sanitize(e.contextSentence),
          sanitize(e.lastSpoken || ''),
          String(e.missCount),
          sanitize(e.sourceTitle),
        ]
      : [
          sanitize(e.word),
          sanitize(e.contextSentence),
          sanitize(e.lastSpoken || ''),
          String(e.missCount),
          sanitize(e.sourceTitle),
        ];
    lines.push(cols.join('\t'));
  }
  return lines.join('\n');
}
