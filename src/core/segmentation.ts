import type { ChunkingPreset, TimedSegment } from './types';

export interface TimedSentence {
  text: string;
  startMs: number;
  endMs: number;
  /** True when startMs was linearly interpolated inside a coarse caption block */
  interpolatedStart?: boolean;
  /** True when endMs was linearly interpolated inside a coarse caption block */
  interpolatedEnd?: boolean;
}

export interface ChunkingBudget {
  minWords: number;
  maxWords: number;
  minCjkChars: number;
  maxCjkChars: number;
  minDurationMs: number;
  maxDurationMs: number;
  maxGapMs: number;
}

const CHUNKING_PRESETS: Record<ChunkingPreset, ChunkingBudget> = {
  compact: {
    minWords: 1,
    maxWords: 20,
    minCjkChars: 1,
    maxCjkChars: 35,
    minDurationMs: 0,
    maxDurationMs: 6000,
    maxGapMs: 0,
  },
  balanced: {
    minWords: 8,
    maxWords: 20,
    minCjkChars: 14,
    maxCjkChars: 40,
    minDurationMs: 2600,
    maxDurationMs: 7500,
    maxGapMs: 1200,
  },
  flow: {
    minWords: 16,
    maxWords: 34,
    minCjkChars: 28,
    maxCjkChars: 65,
    minDurationMs: 4500,
    maxDurationMs: 11000,
    maxGapMs: 1400,
  },
};

function countUnitSize(text: string, cjk: boolean): number {
  if (cjk) {
    return text.replace(/\s+/g, '').length;
  }
  return text.split(/\s+/).filter(Boolean).length;
}

/**
 * Coalesce overly short adjacent complete sentences into natural shadowing chunks
 * within the target phonological-loop budget (without merging across huge pauses
 * or overflowing long sentences).
 */
export function coalesceTimedSentences(
  sentences: TimedSentence[],
  lang: string,
  preset: ChunkingPreset = 'balanced',
): TimedSentence[] {
  if (preset === 'compact' || sentences.length <= 1) {
    return sentences;
  }

  const budget = CHUNKING_PRESETS[preset];
  const cjk = isCjkLanguage(lang);
  const minSize = cjk ? budget.minCjkChars : budget.minWords;
  const maxSize = cjk ? budget.maxCjkChars : budget.maxWords;

  const merged: TimedSentence[] = [];
  let cur: TimedSentence = { ...sentences[0]! };

  for (let i = 1; i < sentences.length; i++) {
    const next = sentences[i]!;
    const curSize = countUnitSize(cur.text, cjk);
    const nextSize = countUnitSize(next.text, cjk);
    const curDur = Math.max(0, cur.endMs - cur.startMs);
    const combinedDur = Math.max(0, next.endMs - cur.startMs);
    const gap = Math.max(0, next.startMs - cur.endMs);

    const needsMore = curSize < minSize || curDur < budget.minDurationMs;
    const fitsBudget =
      curSize + nextSize <= maxSize &&
      combinedDur <= budget.maxDurationMs &&
      gap < budget.maxGapMs;

    if (needsMore && fitsBudget) {
      const joiner = cjk ? '' : ' ';
      cur = {
        text: `${cur.text}${joiner}${next.text}`.trim(),
        startMs: cur.startMs,
        endMs: Math.max(cur.endMs, next.endMs),
        interpolatedStart: cur.interpolatedStart,
        interpolatedEnd: next.interpolatedEnd,
      };
    } else {
      merged.push(cur);
      cur = { ...next };
    }
  }
  merged.push(cur);

  return merged;
}

/**
 * Coalesce overly short adjacent complete sentences within a single paragraph of plain text.
 */
export function coalescePlainSentences(
  sentences: string[],
  lang: string,
  preset: ChunkingPreset = 'balanced',
): string[] {
  if (preset === 'compact' || sentences.length <= 1) {
    return sentences;
  }

  const budget = CHUNKING_PRESETS[preset];
  const cjk = isCjkLanguage(lang);
  const minSize = cjk ? budget.minCjkChars : budget.minWords;
  const maxSize = cjk ? budget.maxCjkChars : budget.maxWords;

  const merged: string[] = [];
  let cur = sentences[0]!;

  for (let i = 1; i < sentences.length; i++) {
    const next = sentences[i]!;
    const curSize = countUnitSize(cur, cjk);
    const nextSize = countUnitSize(next, cjk);

    if (curSize < minSize && curSize + nextSize <= maxSize) {
      cur = `${cur}${cjk ? '' : ' '}${next}`.trim();
    } else {
      merged.push(cur);
      cur = next;
    }
  }
  merged.push(cur);

  return merged;
}

/**
 * Single authoritative calculation of padded video playback boundaries (YouTube / Netflix).
 * Allows controlled overlap between adjacent shadowing cards so final syllables
 * are never clipped, with extra automatic padding on coarse interpolated boundaries.
 */
export function resolveVideoPlaybackWindow(
  audio: {
    startMs: number;
    endMs: number;
    interpolatedStart?: boolean;
    interpolatedEnd?: boolean;
  },
  tailBufferMs = 500,
): { startMs: number; endMs: number } {
  const safeTail = Math.max(0, Math.min(1500, Math.round(tailBufferMs)));
  const leadPadMs = audio.interpolatedStart ? 300 : 180;
  const extraInterpolatedTailMs = audio.interpolatedEnd ? 250 : 0;
  const startMs = Math.max(0, Math.round(audio.startMs - leadPadMs));
  const endMs = Math.max(
    startMs + 450,
    Math.round(audio.endMs + safeTail + extraInterpolatedTailMs),
  );
  return { startMs, endMs };
}

/** Backward-compatible alias for resolveVideoPlaybackWindow. */
export const resolveYoutubePlaybackWindow = resolveVideoPlaybackWindow;

const CJK_LANG_PREFIXES = ['zh', 'ja', 'yue', 'wuu'];

const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc',
  'eg', 'ie', 'fig', 'no', 'vol', 'inc', 'ltd', 'corp', 'dept',
  'est', 'approx', 'min', 'max', 'jan', 'feb', 'mar', 'apr', 'jun',
  'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
]);

/**
 * Extract clean paragraph-separated text from Readability HTML so adjacent
 * block elements (`<div>01</div><h2>Fix Your Life</h2><p>Self-help...</p>`)
 * never glue words together.
 */
export function extractTextFromHtmlBlocks(html: string): string {
  const withBreaks = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|section|article|header|footer|h[1-6]|li|blockquote|tr|dd|dt)\b[^>]*>/gi, '\n\n')
    .replace(/<\/(?:td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, '');

  const decoded = withBreaks
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));

  return decoded
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) =>
      line
        // Add space after comma between Latin letters when source HTML omitted it (e.g. "habits,attention")
        .replace(/([A-Za-z]),([A-Za-z])/g, '$1, $2')
        .replace(/[ \t]+/g, ' ')
        .trim(),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Strip non-speech caption artifacts like [Music], (Applause), ♪ lyrics ♪,
 * leading speaker dashes ("- Hello.\n- Hi."), and transcript speaker markers like ">> Speaker:" or "HOST:".
 */
export function cleanCaptionText(raw: string): string {
  return raw
    .replace(/\u200B|\uFEFF/g, '')
    .replace(/\r\n/g, '\n')
    // Remove leading speaker dialogue dashes on each caption line ("- Hello." / "– Wait.") without touching hyphenated words
    .replace(/(?:^|\n)\s*[-–—]\s+/g, ' ')
    // Remove bracketed/parenthesized sound cues: [Music], [Laughter], (applause), （音乐）
    .replace(/\[[^\]]{1,40}\]/g, ' ')
    .replace(/\((?:music|applause|laughter|cheering|sighs?|groans?|inaudible|silence|crosstalk|sfx)[^)]*\)/gi, ' ')
    .replace(/（(?:音乐|掌声|笑声|欢呼|配乐|背景音)[^）]*）/g, ' ')
    // Remove music note markers
    .replace(/[♪♫♬]+/g, ' ')
    // Remove transcript chevron speaker markers: ">> John: " or ">> "
    .replace(/^\s*>{1,3}\s*(?:[\p{L}\p{N}._-]{1,20}\s*:\s*)?/gu, '')
    // Remove ALL-CAPS speaker prefix at segment start: "SPEAKER 1: "
    .replace(/^\s*[A-Z][A-Z0-9\s]{1,18}:\s+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isCjkLanguage(lang?: string): boolean {
  if (!lang) return false;
  const lower = lang.toLowerCase();
  return CJK_LANG_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function detectLanguageFromText(text: string, fallback = 'en-US'): string {
  const sample = text.slice(0, 1200);
  const latin = (sample.match(/[A-Za-z]/g) || []).length;
  const hiraganaKatakana = (sample.match(/[\u3040-\u30FF]/g) || []).length;
  const hangul = (sample.match(/[\uAC00-\uD7AF]/g) || []).length;
  const han = (sample.match(/[\u4E00-\u9FFF]/g) || []).length;
  const cyrillic = (sample.match(/[\u0400-\u04FF]/g) || []).length;
  const arabic = (sample.match(/[\u0600-\u06FF]/g) || []).length;

  // Weight CJK characters ~2.5x vs single Latin letters since one ideograph ~ half a word
  const latinScore = latin;
  if (hiraganaKatakana >= 2 && (hiraganaKatakana + han) * 2.5 >= latinScore) return 'ja-JP';
  if (hangul >= 2 && hangul * 2.5 >= latinScore) return 'ko-KR';
  if (han >= 2 && han * 2.5 >= latinScore) return 'zh-CN';
  if (cyrillic >= 4 && cyrillic >= latinScore) return 'ru-RU';
  if (arabic >= 4 && arabic >= latinScore) return 'ar-SA';
  if (latin >= 2) return fallback.toLowerCase().startsWith('en') ? fallback : 'en-US';

  return fallback;
}

/**
 * Determine whether a token ending in '.' / '!' / '?' / '。' / '！' / '？'
 * represents a real sentence boundary rather than an abbreviation or decimal.
 */
export function isSentenceBoundaryToken(token: string, nextToken?: string): boolean {
  const trimmed = token.trim();
  if (!trimmed) return false;

  // CJK sentence enders
  if (/[。！？…]["'”’」』）\])]*$/.test(trimmed)) {
    return true;
  }

  // Exclamation or question mark always ends a sentence (unless followed by lowercase continuation? rare)
  if (/[!?]["'”’)\]]*$/.test(trimmed)) {
    return true;
  }

  if (!/\.["'”’)\]]*$/.test(trimmed)) {
    return false;
  }

  // Strip trailing quotes/brackets/period to inspect core
  const core = trimmed.replace(/["'”’)\]]+$/g, '').replace(/\.+$/, '');
  if (!core) return false;

  // Ellipsis "..." ends a sentence
  if (/\.{3,}$/.test(trimmed.replace(/["'”’)\]]+$/g, ''))) {
    return true;
  }

  // Decimal or numbered list prefix like "3.14" (already doesn't end in '.') or "1." before lowercase/word
  if (/^\d+$/.test(core)) {
    return false;
  }

  // Dotted initialisms like "U.S.", "e.g.", "i.e.", "Ph.D."
  const compact = core.replace(/\./g, '').toLowerCase();
  if (/^(?:[a-z]\.)+[a-z]?$/i.test(core + '.') && compact.length <= 4) {
    // Allow break only if next token clearly starts a new capitalized sentence and isn't a proper noun continuation
    return false;
  }

  if (ABBREVIATIONS.has(compact)) {
    return false;
  }

  // Single capital letter initial like "J." in "J. K. Rowling"
  if (/^[A-Z]$/.test(core)) {
    return false;
  }

  // If next token starts with lowercase Latin letter, likely not a sentence break (e.g. "approx. 10" or "v1.2")
  if (nextToken && /^[a-z]/.test(nextToken.trim())) {
    return false;
  }

  return true;
}

/**
 * Split plain web article or selected text into shadowing-sized sentences.
 * Handles English, European languages, and CJK seamlessly.
 */
export function splitTextIntoSentences(
  rawText: string,
  lang?: string,
  preset: ChunkingPreset = 'balanced',
): string[] {
  const paragraphs = rawText
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const results: string[] = [];

  for (const para of paragraphs) {
    // Decide CJK vs spaced per paragraph so English articles on Chinese websites never mis-split
    const paraLang = detectLanguageFromText(para, lang || 'en-US');
    const split = isCjkLanguage(paraLang) ? splitCjkParagraph(para) : splitSpacedParagraph(para);
    results.push(...coalescePlainSentences(split, paraLang, preset));
  }

  // Filter out pure numbers / list indices / symbol-only fragments (e.g. "01", "2.", "—")
  return results.filter((s) => /\p{L}/u.test(s));
}

function splitCjkParagraph(paragraph: string): string[] {
  const MAX_CHARS = 75;
  const sentences: string[] = [];
  // Split while keeping sentence-ending punctuation attached
  const rawParts = paragraph.split(/(?<=[。！？!?…][”’」』）\])]*)/g).map((s) => s.trim()).filter(Boolean);

  for (const part of rawParts) {
    if (part.length <= MAX_CHARS) {
      sentences.push(part);
      continue;
    }
    // Further split overly long CJK sentences on commas/semicolons
    const clauses = part.split(/(?<=[，、；,;：:])/g).map((s) => s.trim()).filter(Boolean);
    let buf = '';
    for (const clause of clauses) {
      if (buf && buf.length + clause.length > MAX_CHARS) {
        sentences.push(buf.trim());
        buf = clause;
      } else {
        buf += clause;
      }
    }
    if (buf.trim()) {
      // Final safety slice if a single clause has zero punctuation
      if (buf.length > MAX_CHARS * 1.4) {
        for (let i = 0; i < buf.length; i += MAX_CHARS) {
          sentences.push(buf.slice(i, i + MAX_CHARS).trim());
        }
      } else {
        sentences.push(buf.trim());
      }
    }
  }
  return sentences;
}

function splitSpacedParagraph(paragraph: string): string[] {
  const HARD_CAP_WORDS = 36;
  const tokens = paragraph.split(/\s+/).filter(Boolean);
  const sentences: string[] = [];
  let buf: string[] = [];

  const flush = () => {
    if (buf.length === 0) return;
    sentences.push(buf.join(' ').trim());
    buf = [];
  };

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    const next = tokens[i + 1];
    buf.push(token);

    const isEnd = isSentenceBoundaryToken(token, next);
    const hitCap =
      buf.length >= HARD_CAP_WORDS ||
      (buf.length >= 24 && /[,;:—–]$/.test(token));

    if (isEnd || hitCap || i === tokens.length - 1) {
      flush();
    }
  }
  return sentences;
}

/**
 * Merge raw YouTube/video caption segments (millisecond precision) into natural
 * shadowing sentences with accurate startMs/endMs bounds.
 */
export function mergeSegmentsIntoSentences(
  segments: TimedSegment[],
  lang?: string,
  preset: ChunkingPreset = 'balanced',
): TimedSentence[] {
  const cleaned = segments
    .map((seg) => ({
      ...seg,
      text: cleanCaptionText(seg.text),
    }))
    .filter((seg) => seg.text.length > 0);

  if (cleaned.length === 0) return [];

  const sampleText = cleaned.slice(0, 15).map((s) => s.text).join(' ');
  const detectedLang = detectLanguageFromText(sampleText, lang || 'en-US');
  const cjk = isCjkLanguage(detectedLang);

  const rawSentences = cjk ? mergeCjkSegments(cleaned) : mergeSpacedSegments(cleaned);
  return coalesceTimedSentences(rawSentences, detectedLang, preset);
}

function mergeCjkSegments(segments: TimedSegment[]): TimedSentence[] {
  const GAP_THRESHOLD_MS = 850;
  const MAX_CHARS = 55;
  const sentences: TimedSentence[] = [];
  let bufText = '';
  let bufStartMs = segments[0]!.startMs;
  let bufEndMs = segments[0]!.startMs + Math.max(segments[0]!.durationMs, 1500);

  const flush = () => {
    const trimmed = bufText.trim();
    if (trimmed) {
      sentences.push({
        text: trimmed,
        startMs: Math.max(0, Math.round(bufStartMs)),
        endMs: Math.max(Math.round(bufStartMs) + 400, Math.round(bufEndMs)),
      });
    }
    bufText = '';
  };

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    const next = segments[i + 1];
    const segEnd =
      seg.durationMs > 0
        ? seg.startMs + seg.durationMs
        : next
          ? next.startMs
          : seg.startMs + 3000;

    if (!bufText) {
      bufStartMs = seg.startMs;
    }
    bufText += seg.text;
    bufEndMs = segEnd;

    const gapToNext = next ? next.startMs - segEnd : 0;
    const endsPunct = /[。！？!?…]["'”’」』）\])]*$/.test(seg.text);

    if (
      endsPunct ||
      gapToNext >= GAP_THRESHOLD_MS ||
      bufText.length >= MAX_CHARS ||
      i === segments.length - 1
    ) {
      flush();
    }
  }

  return sentences;
}

interface TimedWordToken {
  word: string;
  startMs: number;
  endMs: number;
  interpolatedStart: boolean;
  interpolatedEnd: boolean;
}

function appendSegmentWordOffsets(
  seg: TimedSegment,
  segDuration: number,
  out: TimedWordToken[],
): void {
  const validWords = (seg.words ?? [])
    .map((w) => ({ word: cleanCaptionText(w.word), offsetMs: w.offsetMs }))
    .filter((w) => w.word.length > 0);
  for (let j = 0; j < validWords.length; j++) {
    const w = validWords[j]!;
    const wStart = seg.startMs + w.offsetMs;
    const wNext = validWords[j + 1];
    const wEnd = wNext ? seg.startMs + wNext.offsetMs : seg.startMs + segDuration;
    out.push({
      word: w.word,
      startMs: wStart,
      endMs: Math.max(wStart + 80, wEnd),
      interpolatedStart: false,
      interpolatedEnd: false,
    });
  }
}

function appendInterpolatedSegmentWords(
  seg: TimedSegment,
  segDuration: number,
  out: TimedWordToken[],
): void {
  const tokens = seg.text.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return;

  const weights = tokens.map((t) => Math.max(2, t.length) + 1.5);
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let acc = 0;

  for (let j = 0; j < tokens.length; j++) {
    const wStart = seg.startMs + (segDuration * acc) / totalWeight;
    acc += weights[j]!;
    const wEnd = seg.startMs + (segDuration * acc) / totalWeight;
    out.push({
      word: tokens[j]!,
      startMs: wStart,
      endMs: Math.max(wStart + 60, wEnd),
      interpolatedStart: j > 0,
      interpolatedEnd: j < tokens.length - 1,
    });
  }
}

function extractTimedWordsFromSegments(segments: TimedSegment[]): TimedWordToken[] {
  const words: TimedWordToken[] = [];
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const seg = segments[sIdx]!;
    const nextSeg = segments[sIdx + 1];
    const segDuration =
      seg.durationMs > 0
        ? seg.durationMs
        : nextSeg
          ? Math.max(300, nextSeg.startMs - seg.startMs)
          : 3000;

    if (seg.words && seg.words.length > 0) {
      appendSegmentWordOffsets(seg, segDuration, words);
    } else {
      appendInterpolatedSegmentWords(seg, segDuration, words);
    }
  }
  return words;
}

function shouldBreakTimedWordBuffer(
  bufLen: number,
  current: TimedWordToken,
  next: TimedWordToken | undefined,
  hasPunctuation: boolean,
): boolean {
  if (!next) return true;
  if (hasPunctuation) {
    return (
      isSentenceBoundaryToken(current.word, next.word) ||
      bufLen >= 45 ||
      (bufLen >= 30 && /[,;:—–]$/.test(current.word))
    );
  }
  const gap = next.startMs - current.endMs;
  return gap >= 800 || bufLen >= 16;
}

function buildTimedSentenceFromBuffer(buf: TimedWordToken[]): TimedSentence | null {
  if (buf.length === 0) return null;
  const text = buf.map((w) => w.word).join(' ').trim();
  if (!text) return null;
  const first = buf[0]!;
  const last = buf[buf.length - 1]!;
  const startMs = Math.max(0, Math.round(first.startMs));
  return {
    text,
    startMs,
    endMs: Math.max(startMs + 350, Math.round(last.endMs)),
    interpolatedStart: first.interpolatedStart,
    interpolatedEnd: last.interpolatedEnd,
  };
}

function mergeSpacedSegments(segments: TimedSegment[]): TimedSentence[] {
  const words = extractTimedWordsFromSegments(segments);
  if (words.length === 0) return [];

  let enderCount = 0;
  for (let i = 0; i < words.length; i++) {
    if (isSentenceBoundaryToken(words[i]!.word, words[i + 1]?.word)) enderCount++;
  }
  const hasPunctuation = enderCount >= Math.max(1, words.length / 60);

  const sentences: TimedSentence[] = [];
  let buf: TimedWordToken[] = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    const next = words[i + 1];
    buf.push(w);
    if (shouldBreakTimedWordBuffer(buf.length, w, next, hasPunctuation)) {
      const built = buildTimedSentenceFromBuffer(buf);
      if (built) sentences.push(built);
      buf = [];
    }
  }

  return sentences;
}
