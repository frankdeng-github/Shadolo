import type { ChunkingPreset } from './types';

interface ChunkingBudget {
  minWords: number;
  maxWords: number;
  minCjkChars: number;
  maxCjkChars: number;
  minDurationMs: number;
  maxDurationMs: number;
  maxGapMs: number;
}

interface ResolvedChunkBounds {
  budget: ChunkingBudget;
  cjk: boolean;
  minSize: number;
  maxSize: number;
  joiner: string;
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

const CJK_LANG_PREFIXES = ['zh', 'ja', 'yue', 'wuu'];

const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc',
  'eg', 'ie', 'fig', 'no', 'vol', 'inc', 'ltd', 'corp', 'dept',
  'est', 'approx', 'min', 'max', 'jan', 'feb', 'mar', 'apr', 'jun',
  'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
]);

export function countUnitSize(text: string, cjk: boolean): number {
  if (cjk) {
    return text.replace(/\s+/g, '').length;
  }
  return text.split(/\s+/).filter(Boolean).length;
}

export function resolveChunkBounds(lang: string, preset: ChunkingPreset): ResolvedChunkBounds {
  const budget = CHUNKING_PRESETS[preset];
  const cjk = isCjkLanguage(lang);
  return {
    budget,
    cjk,
    minSize: cjk ? budget.minCjkChars : budget.minWords,
    maxSize: cjk ? budget.maxCjkChars : budget.maxWords,
    joiner: cjk ? '' : ' ',
  };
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
    .replace(/(?:^|\n)\s*[-–—]\s+/g, ' ')
    .replace(/\[[^\]]{1,40}\]/g, ' ')
    .replace(/\((?:music|applause|laughter|cheering|sighs?|groans?|inaudible|silence|crosstalk|sfx)[^)]*\)/gi, ' ')
    .replace(/（(?:音乐|掌声|笑声|欢呼|配乐|背景音)[^）]*）/g, ' ')
    .replace(/[♪♫♬]+/g, ' ')
    .replace(/^\s*>{1,3}\s*(?:[\p{L}\p{N}._-]{1,20}\s*:\s*)?/gu, '')
    .replace(/^\s*[A-Z][A-Z0-9\s]{1,18}:\s+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Determine whether a token ending in '.' / '!' / '?' / '。' / '！' / '？'
 * represents a real sentence boundary rather than an abbreviation or decimal.
 */
export function isSentenceBoundaryToken(token: string, nextToken?: string): boolean {
  const trimmed = token.trim();
  if (!trimmed) return false;
  if (/[。！？…]["'”’」』）\])]*$/.test(trimmed)) return true;
  if (/[!?]["'”’)\]]*$/.test(trimmed)) return true;
  if (!/\.["'”’)\]]*$/.test(trimmed)) return false;

  const core = trimmed.replace(/["'”’)\]]+$/g, '').replace(/\.+$/, '');
  if (!core) return false;
  if (/\.{3,}$/.test(trimmed.replace(/["'”’)\]]+$/g, ''))) return true;
  if (/^\d+$/.test(core)) return false;

  const compact = core.replace(/\./g, '').toLowerCase();
  if (/^(?:[a-z]\.)+[a-z]?$/i.test(core + '.') && compact.length <= 4) return false;
  if (ABBREVIATIONS.has(compact)) return false;
  if (/^[A-Z]$/.test(core)) return false;
  if (nextToken && /^[a-z]/.test(nextToken.trim())) return false;

  return true;
}

function coalescePlainSentences(
  sentences: string[],
  lang: string,
  preset: ChunkingPreset = 'balanced',
): string[] {
  if (preset === 'compact' || sentences.length <= 1) return sentences;

  const { cjk, minSize, maxSize, joiner } = resolveChunkBounds(lang, preset);
  const merged: string[] = [];
  let cur = sentences[0]!;

  for (let i = 1; i < sentences.length; i++) {
    const next = sentences[i]!;
    const curSize = countUnitSize(cur, cjk);
    const nextSize = countUnitSize(next, cjk);
    if (curSize < minSize && curSize + nextSize <= maxSize) {
      cur = `${cur}${joiner}${next}`.trim();
    } else {
      merged.push(cur);
      cur = next;
    }
  }
  merged.push(cur);
  return merged;
}

function splitCjkParagraph(paragraph: string): string[] {
  const MAX_CHARS = 75;
  const sentences: string[] = [];
  const rawParts = paragraph
    .split(/(?<=[。！？!?…][”’」』）\])]*)/g)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const part of rawParts) {
    if (part.length <= MAX_CHARS) {
      sentences.push(part);
      continue;
    }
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
      buf.length >= HARD_CAP_WORDS || (buf.length >= 24 && /[,;:—–]$/.test(token));

    if (isEnd || hitCap || i === tokens.length - 1) {
      flush();
    }
  }
  return sentences;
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
    const paraLang = detectLanguageFromText(para, lang || 'en-US');
    const split = isCjkLanguage(paraLang) ? splitCjkParagraph(para) : splitSpacedParagraph(para);
    results.push(...coalescePlainSentences(split, paraLang, preset));
  }

  return results.filter((s) => /\p{L}/u.test(s));
}
