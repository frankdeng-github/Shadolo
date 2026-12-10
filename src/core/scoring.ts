import type { ScoreResult, UserWordItem, WordDiffItem } from './types';
import { detectLanguageFromText, isCjkLanguage } from './segmentation';

/**
 * Common English contractions & colloquial spoken reductions.
 * Expanded iteratively so nested contractions (e.g. "dunno" -> "don't know" -> "do not know")
 * always converge to the same canonical tokens.
 */
const ENGLISH_CONTRACTIONS: Record<string, string> = {
  gonna: 'going to',
  wanna: 'want to',
  gotta: 'got to',
  kinda: 'kind of',
  sorta: 'sort of',
  outta: 'out of',
  dunno: "don't know",
  lemme: 'let me',
  gimme: 'give me',
  coulda: 'could have',
  shoulda: 'should have',
  woulda: 'would have',
  "could've": 'could have',
  "should've": 'should have',
  "would've": 'would have',
  "might've": 'might have',
  "must've": 'must have',
  "let's": 'let us',
  "y'all": 'you all',
  "it's": 'it is',
  "that's": 'that is',
  "what's": 'what is',
  "who's": 'who is',
  "where's": 'where is',
  "when's": 'when is',
  "why's": 'why is',
  "how's": 'how is',
  "there's": 'there is',
  "here's": 'here is',
  "he's": 'he is',
  "she's": 'she is',
  "i'm": 'i am',
  "you're": 'you are',
  "we're": 'we are',
  "they're": 'they are',
  "i've": 'i have',
  "you've": 'you have',
  "we've": 'we have',
  "they've": 'they have',
  "i'll": 'i will',
  "you'll": 'you will',
  "he'll": 'he will',
  "she'll": 'she will',
  "it'll": 'it will',
  "we'll": 'we will',
  "they'll": 'they will',
  "that'll": 'that will',
  "i'd": 'i would',
  "you'd": 'you would',
  "he'd": 'he would',
  "she'd": 'she would',
  "we'd": 'we would',
  "they'd": 'they would',
  "isn't": 'is not',
  "aren't": 'are not',
  "wasn't": 'was not',
  "weren't": 'were not',
  "don't": 'do not',
  "doesn't": 'does not',
  "didn't": 'did not',
  "can't": 'cannot',
  "couldn't": 'could not',
  "won't": 'will not',
  "wouldn't": 'would not',
  "shouldn't": 'should not',
  "haven't": 'have not',
  "hasn't": 'has not',
  "hadn't": 'had not',
  "ain't": 'is not',
};

/**
 * Unicode-safe normalization:
 * - NFKC normalization (unifies full-width letters/digits & compatibility chars)
 * - Normalizes curly apostrophes to straight "'"
 * - Preserves ALL Unicode letters (\p{L}) and numbers (\p{N}) across EN, ZH, JA, KO, FR, DE, ES, RU, AR...
 */
export function normalizeText(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .replace(/(^|\s)'+|'+(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Tokenize text in a multilingual-safe way using Intl.Segmenter for CJK/non-space scripts
 * and Unicode-safe whitespace splitting + iterative contraction expansion for English.
 */
export function tokenizeText(text: string, lang = 'en-US'): string[] {
  const normalized = normalizeText(text);
  if (!normalized) return [];

  const effectiveLang = detectLanguageFromText(normalized, lang);
  const usesCjkSegmenter =
    isCjkLanguage(effectiveLang) || /[\u0E00-\u0E7F]/.test(normalized);

  if (usesCjkSegmenter) {
    return segmentNonSpaced(normalized, effectiveLang);
  }

  const rawTokens = normalized.split(' ').filter(Boolean);
  if (effectiveLang.toLowerCase().startsWith('en')) {
    return expandEnglishNumbersAndOrdinals(expandEnglishContractions(rawTokens));
  }
  return rawTokens;
}

function segmentNonSpaced(normalized: string, lang: string): string[] {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(lang || 'zh-CN', { granularity: 'word' });
    const tokens: string[] = [];
    for (const seg of segmenter.segment(normalized)) {
      const piece = seg.segment.trim();
      if (!piece) continue;
      if (seg.isWordLike) {
        tokens.push(piece);
      }
    }
    if (tokens.length > 0) return tokens;
  }

  // Fallback: keep Latin/digit runs intact, split CJK characters individually
  return normalized.match(/[a-z0-9']+|[\p{L}\p{N}]/gu) || [];
}

function expandEnglishContractions(tokens: string[]): string[] {
  let current = tokens;
  // Up to 2 passes guarantees nested expansions like "dunno" -> "don't know" -> "do not know"
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    const next: string[] = [];
    for (const token of current) {
      const replacement = ENGLISH_CONTRACTIONS[token];
      if (replacement) {
        next.push(...replacement.split(' '));
        changed = true;
      } else {
        next.push(token);
      }
    }
    current = next;
    if (!changed) break;
  }
  return current;
}

const EN_ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const EN_ORDINAL_ONES = [
  'zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth',
  'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth',
];
const EN_ORDINAL_TENS = ['', '', 'twentieth', 'thirtieth', 'fortieth', 'fiftieth', 'sixtieth', 'seventieth', 'eightieth', 'ninetieth'];

function numberToEnglishWords(n: number): string[] | null {
  if (!Number.isInteger(n) || n < 0) return null;
  if (n < 20) return [EN_ONES[n]!];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const r = n % 10;
    return r === 0 ? [EN_TENS[t]!] : [EN_TENS[t]!, EN_ONES[r]!];
  }
  // Spoken years: 1900-2099 ("2026" -> "twenty twenty six", "2000" -> "two thousand")
  if (n >= 1900 && n <= 2099) {
    if (n === 2000) return ['two', 'thousand'];
    if (n > 2000 && n < 2010) return ['two', 'thousand', EN_ONES[n - 2000]!];
    const hi = Math.floor(n / 100);
    const lo = n % 100;
    const hiWords = numberToEnglishWords(hi)!;
    if (lo === 0) return [...hiWords, 'hundred'];
    if (lo < 10) return [...hiWords, 'oh', EN_ONES[lo]!];
    return [...hiWords, ...(numberToEnglishWords(lo) ?? [])];
  }
  return null;
}

function ordinalToEnglishWords(n: number): string[] | null {
  if (!Number.isInteger(n) || n < 0 || n >= 100) return null;
  if (n < 20) return [EN_ORDINAL_ONES[n]!];
  const t = Math.floor(n / 10);
  const r = n % 10;
  return r === 0 ? [EN_ORDINAL_TENS[t]!] : [EN_TENS[t]!, EN_ORDINAL_ONES[r]!];
}

function expandEnglishNumbersAndOrdinals(tokens: string[]): string[] {
  const out: string[] = [];
  for (const tok of tokens) {
    const ordMatch = tok.match(/^(\d{1,2})(?:st|nd|rd|th)$/);
    if (ordMatch?.[1]) {
      const expanded = ordinalToEnglishWords(Number(ordMatch[1]));
      if (expanded) {
        out.push(...expanded);
        continue;
      }
    }
    if (/^\d{1,4}$/.test(tok)) {
      const expanded = numberToEnglishWords(Number(tok));
      if (expanded) {
        out.push(...expanded);
        continue;
      }
    }
    out.push(tok);
  }
  return out;
}

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j]! + 1,
        curr[j - 1]! + 1,
        prev[j - 1]! + cost,
      );
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j]!;
  }
  return prev[n]!;
}

/**
 * Strict fuzzy matching that prevents Shadow Talk's short-word false positives
 * (e.g., "in" matching "on", "is" matching "it", "not" matching "hot").
 */
export function isCloseMatch(word1: string, word2: string): boolean {
  if (word1 === word2) return true;

  // Strip combining accents for European phonetic tolerance (e.g. café vs cafe)
  const fold1 = word1.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const fold2 = word2.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (fold1 === fold2) return true;

  // For CJK tokens (usually 1-2 ideographs), require exact match to avoid unrelated character swaps
  if (/[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/.test(word1 + word2)) {
    return false;
  }

  const maxLen = Math.max(fold1.length, fold2.length);
  // Short words (<=3 chars) MUST match exactly — prevents in/on, is/it, he/we false positives
  if (maxLen <= 3) return false;

  const dist = levenshtein(fold1, fold2);
  if (maxLen <= 6) return dist <= 1;
  return dist <= Math.floor(maxLen * 0.25);
}

interface AlignmentResult {
  origToSpoken: Map<number, number>;
  spokenToOrig: Map<number, number>;
  exactCount: number;
  closeCount: number;
}

/**
 * Weighted LCS alignment that prefers exact matches over close matches
 * and preserves exact 1-to-1 index pairs during backtracking.
 */
function alignWords(original: string[], spoken: string[]): AlignmentResult {
  const m = original.length;
  const n = spoken.length;

  // Exact match = weight 10, close match = weight 7 (ensures exact alignment beats fuzzy)
  const EXACT_WEIGHT = 10;
  const CLOSE_WEIGHT = 7;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const o = original[i - 1]!;
      const s = spoken[j - 1]!;
      let best = Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!);
      if (o === s) {
        best = Math.max(best, dp[i - 1]![j - 1]! + EXACT_WEIGHT);
      } else if (isCloseMatch(o, s)) {
        best = Math.max(best, dp[i - 1]![j - 1]! + CLOSE_WEIGHT);
      }
      dp[i]![j] = best;
    }
  }

  const origToSpoken = new Map<number, number>();
  const spokenToOrig = new Map<number, number>();
  let exactCount = 0;
  let closeCount = 0;

  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    const o = original[i - 1]!;
    const s = spoken[j - 1]!;
    const cur = dp[i]![j]!;

    if (o === s && cur === dp[i - 1]![j - 1]! + EXACT_WEIGHT) {
      origToSpoken.set(i - 1, j - 1);
      spokenToOrig.set(j - 1, i - 1);
      exactCount++;
      i--;
      j--;
    } else if (o !== s && isCloseMatch(o, s) && cur === dp[i - 1]![j - 1]! + CLOSE_WEIGHT) {
      origToSpoken.set(i - 1, j - 1);
      spokenToOrig.set(j - 1, i - 1);
      closeCount++;
      i--;
      j--;
    } else if (dp[i - 1]![j]! >= dp[i]![j - 1]!) {
      i--;
    } else {
      j--;
    }
  }

  return { origToSpoken, spokenToOrig, exactCount, closeCount };
}

/**
 * Score spoken text against the target sentence.
 * Fixes Shadow Talk's duplicate-word bug, non-Latin wipeout, and spam-extra loophole.
 */
export function scoreShadowAttempt(
  originalText: string,
  spokenText: string,
  lang = 'en-US',
): ScoreResult {
  const origTokens = tokenizeText(originalText, lang);
  const spokenTokens = tokenizeText(spokenText, lang);

  if (origTokens.length === 0) {
    return {
      score: 0,
      rawRecall: 0,
      words: [],
      userWords: spokenTokens.map((w) => ({ word: w, status: 'extra' })),
      matchedCount: 0,
      exactCount: 0,
      closeCount: 0,
      extraCount: spokenTokens.length,
      totalCount: 0,
      spokenText,
    };
  }

  if (spokenTokens.length === 0) {
    return {
      score: 0,
      rawRecall: 0,
      words: origTokens.map((w) => ({ word: w, status: 'missed' })),
      userWords: [],
      matchedCount: 0,
      exactCount: 0,
      closeCount: 0,
      extraCount: 0,
      totalCount: origTokens.length,
      spokenText: '',
    };
  }

  const { origToSpoken, spokenToOrig, exactCount, closeCount } = alignWords(
    origTokens,
    spokenTokens,
  );

  const words: WordDiffItem[] = origTokens.map((word, idx) => {
    const matchedSpokenIdx = origToSpoken.get(idx);
    if (matchedSpokenIdx === undefined) {
      return { word, status: 'missed' };
    }
    const spokenWord = spokenTokens[matchedSpokenIdx]!;
    return {
      word,
      status: word === spokenWord ? 'correct' : 'close',
      matchedSpoken: spokenWord,
    };
  });

  const userWords: UserWordItem[] = spokenTokens.map((word, idx) => {
    const matchedOrigIdx = spokenToOrig.get(idx);
    if (matchedOrigIdx === undefined) {
      return { word, status: 'extra' };
    }
    const origWord = origTokens[matchedOrigIdx]!;
    return {
      word,
      status: word === origWord ? 'correct' : 'close',
    };
  });

  const matchedCount = exactCount + closeCount;
  const extraCount = spokenTokens.length - matchedCount;
  const totalCount = origTokens.length;

  // Close matches receive 0.85 credit, exact matches 1.0
  const weightedMatch = exactCount + closeCount * 0.85;
  const rawRecall = weightedMatch / totalCount;

  // Mild penalty only when extra filler/spam words exceed 25% of target sentence length
  const allowedExtras = Math.max(1, Math.floor(totalCount * 0.25));
  const excessExtras = Math.max(0, extraCount - allowedExtras);
  const precisionFactor = excessExtras > 0 ? totalCount / (totalCount + excessExtras * 0.6) : 1;

  const finalScore = Math.max(0, Math.min(100, Math.round(rawRecall * precisionFactor * 100)));

  return {
    score: finalScore,
    rawRecall: Math.round((matchedCount / totalCount) * 100),
    words,
    userWords,
    matchedCount,
    exactCount,
    closeCount,
    extraCount,
    totalCount,
    spokenText,
  };
}
