export interface InteractiveSentenceToken {
  raw: string;
  isWord: boolean;
  cleanWord: string;
}

const LATIN_WORD_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;
const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/**
 * Splits a sentence into interactive word tokens and non-word separators while
 * guaranteeing `tokens.map((t) => t.raw).join('') === text`.
 *
 * Uses `Intl.Segmenter` when available for CJK languages so Chinese/Japanese words
 * become tappable units rather than one giant unbreakable string.
 */
export function tokenizeInteractiveSentence(
  text: string,
  lang = 'en-US',
): InteractiveSentenceToken[] {
  if (!text) return [];

  if (CJK_CHAR_RE.test(text) && typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    try {
      const SegmenterCtor = (Intl as unknown as {
        Segmenter: new (
          locale?: string,
          opts?: { granularity: 'word' | 'grapheme' | 'sentence' },
        ) => { segment: (input: string) => Iterable<{ segment: string; isWordLike?: boolean }> };
      }).Segmenter;
      const segmenter = new SegmenterCtor(lang || 'zh-CN', { granularity: 'word' });
      const tokens: InteractiveSentenceToken[] = [];
      for (const seg of segmenter.segment(text)) {
        const cleanWord = seg.segment.trim();
        tokens.push({
          raw: seg.segment,
          isWord: Boolean(seg.isWordLike && cleanWord.length > 0),
          cleanWord,
        });
      }
      if (tokens.length > 0) return tokens;
    } catch {
      // Fall through to regex tokenizer
    }
  }

  const tokens: InteractiveSentenceToken[] = [];
  let cursor = 0;
  LATIN_WORD_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = LATIN_WORD_RE.exec(text)) !== null) {
    if (match.index > cursor) {
      tokens.push({
        raw: text.slice(cursor, match.index),
        isWord: false,
        cleanWord: '',
      });
    }
    const word = match[0];
    tokens.push({
      raw: word,
      isWord: true,
      cleanWord: word,
    });
    cursor = match.index + word.length;
  }

  if (cursor < text.length) {
    tokens.push({
      raw: text.slice(cursor),
      isWord: false,
      cleanWord: '',
    });
  }

  return tokens;
}
