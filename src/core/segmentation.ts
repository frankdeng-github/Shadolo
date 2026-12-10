import type { TimedSegment } from './types';

export interface TimedSentence {
  text: string;
  startMs: number;
  endMs: number;
}

const CJK_LANG_PREFIXES = ['zh', 'ja', 'yue', 'wuu'];

const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc',
  'eg', 'ie', 'fig', 'no', 'vol', 'inc', 'ltd', 'corp', 'dept',
  'est', 'approx', 'min', 'max', 'jan', 'feb', 'mar', 'apr', 'jun',
  'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
]);

/**
 * Strip non-speech caption artifacts like [Music], (Applause), ♪ lyrics ♪,
 * and leading transcript speaker markers like ">> Speaker:" or "HOST:".
 */
export function cleanCaptionText(raw: string): string {
  return raw
    .replace(/\u200B|\uFEFF/g, '')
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
  const sample = text.slice(0, 600);
  const hiraganaKatakana = (sample.match(/[\u3040-\u30FF]/g) || []).length;
  if (hiraganaKatakana >= 2) return 'ja-JP';

  const hangul = (sample.match(/[\uAC00-\uD7AF]/g) || []).length;
  if (hangul >= 2) return 'ko-KR';

  const han = (sample.match(/[\u4E00-\u9FFF]/g) || []).length;
  if (han >= 2) return 'zh-CN';

  const cyrillic = (sample.match(/[\u0400-\u04FF]/g) || []).length;
  if (cyrillic >= 4) return 'ru-RU';

  const arabic = (sample.match(/[\u0600-\u06FF]/g) || []).length;
  if (arabic >= 4) return 'ar-SA';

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
export function splitTextIntoSentences(rawText: string, lang?: string): string[] {
  const effectiveLang = lang || detectLanguageFromText(rawText);
  const paragraphs = rawText
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const results: string[] = [];

  for (const para of paragraphs) {
    if (isCjkLanguage(effectiveLang) || /[\u4E00-\u9FFF\u3040-\u30FF]/.test(para)) {
      results.push(...splitCjkParagraph(para));
    } else {
      results.push(...splitSpacedParagraph(para));
    }
  }

  return results.filter((s) => s.length > 0);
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
): TimedSentence[] {
  const cleaned = segments
    .map((seg) => ({
      ...seg,
      text: cleanCaptionText(seg.text),
    }))
    .filter((seg) => seg.text.length > 0);

  if (cleaned.length === 0) return [];

  const sampleText = cleaned.slice(0, 15).map((s) => s.text).join(' ');
  const effectiveLang = lang || detectLanguageFromText(sampleText);
  const cjk = isCjkLanguage(effectiveLang) || /[\u4E00-\u9FFF\u3040-\u30FF]/.test(sampleText);

  if (cjk) {
    return mergeCjkSegments(cleaned);
  }
  return mergeSpacedSegments(cleaned);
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

function mergeSpacedSegments(segments: TimedSegment[]): TimedSentence[] {
  const words: Array<{ word: string; startMs: number; endMs: number }> = [];

  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const seg = segments[sIdx]!;
    const nextSeg = segments[sIdx + 1];
    const segDuration =
      seg.durationMs > 0
        ? seg.durationMs
        : nextSeg
          ? Math.max(300, nextSeg.startMs - seg.startMs)
          : 3000;

    // If word-level offsets exist (from YouTube json3 segs[].tOffsetMs), use them directly!
    if (seg.words && seg.words.length > 0) {
      const validWords = seg.words
        .map((w) => ({ word: cleanCaptionText(w.word), offsetMs: w.offsetMs }))
        .filter((w) => w.word.length > 0);
      for (let j = 0; j < validWords.length; j++) {
        const w = validWords[j]!;
        const wStart = seg.startMs + w.offsetMs;
        const wNext = validWords[j + 1];
        const wEnd = wNext
          ? seg.startMs + wNext.offsetMs
          : seg.startMs + segDuration;
        words.push({
          word: w.word,
          startMs: wStart,
          endMs: Math.max(wStart + 80, wEnd),
        });
      }
      continue;
    }

    const tokens = seg.text.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;

    // Weight interpolation by character length (+2 bias) instead of naive equal buckets
    const weights = tokens.map((t) => Math.max(2, t.length) + 1.5);
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    let acc = 0;

    for (let j = 0; j < tokens.length; j++) {
      const wStart = seg.startMs + (segDuration * acc) / totalWeight;
      acc += weights[j]!;
      const wEnd = seg.startMs + (segDuration * acc) / totalWeight;
      words.push({
        word: tokens[j]!,
        startMs: wStart,
        endMs: Math.max(wStart + 60, wEnd),
      });
    }
  }

  if (words.length === 0) return [];

  let enderCount = 0;
  for (let i = 0; i < words.length; i++) {
    if (isSentenceBoundaryToken(words[i]!.word, words[i + 1]?.word)) {
      enderCount++;
    }
  }
  const hasPunctuation = enderCount >= Math.max(1, words.length / 32);

  const GAP_THRESHOLD_MS = 800;
  const UNPUNCTUATED_MAX_WORDS = 16;
  const HARD_CAP_WORDS = 36;

  const sentences: TimedSentence[] = [];
  let buf: typeof words = [];

  const flush = (endMs: number) => {
    if (buf.length === 0) return;
    const text = buf.map((w) => w.word).join(' ').trim();
    if (text) {
      const startMs = Math.max(0, Math.round(buf[0]!.startMs));
      sentences.push({
        text,
        startMs,
        endMs: Math.max(startMs + 350, Math.round(endMs)),
      });
    }
    buf = [];
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    const next = words[i + 1];
    buf.push(w);

    // End at word end or slight cushion up to next word's start
    const endMs = next
      ? Math.min(w.endMs + 120, next.startMs)
      : w.endMs + 250;

    let shouldBreak = false;
    if (hasPunctuation) {
      shouldBreak =
        isSentenceBoundaryToken(w.word, next?.word) ||
        buf.length >= HARD_CAP_WORDS ||
        (buf.length >= 24 && /[,;:—–]$/.test(w.word));
    } else {
      const gap = next ? next.startMs - w.endMs : 0;
      if (gap >= GAP_THRESHOLD_MS) shouldBreak = true;
      if (buf.length >= UNPUNCTUATED_MAX_WORDS) shouldBreak = true;
    }

    if (i === words.length - 1) shouldBreak = true;
    if (shouldBreak) flush(endMs);
  }

  return sentences;
}
