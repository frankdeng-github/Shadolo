import { describe, expect, it } from 'vitest';
import { tokenizeInteractiveSentence } from '../src/entrypoints/sidepanel/components/practice/wordTokenizer';

describe('interactive sentence word tokenizer', () => {
  it('preserves exact text including spaces, contractions, hyphens, and punctuation', () => {
    const sentence = "Don't rush — well-known phrases click naturally, right?";
    const tokens = tokenizeInteractiveSentence(sentence, 'en-US');

    expect(tokens.map((t) => t.raw).join('')).toBe(sentence);
    const words = tokens.filter((t) => t.isWord).map((t) => t.cleanWord);
    expect(words).toEqual(["Don't", 'rush', 'well-known', 'phrases', 'click', 'naturally', 'right']);
  });

  it('preserves exact text and extracts tappable tokens for CJK sentences', () => {
    const sentence = '每天开口跟读三句，语感会自然提升。';
    const tokens = tokenizeInteractiveSentence(sentence, 'zh-CN');

    expect(tokens.map((t) => t.raw).join('')).toBe(sentence);
    const words = tokens.filter((t) => t.isWord);
    expect(words.length).toBeGreaterThanOrEqual(4);
    expect(words.every((w) => !/[，。]/.test(w.cleanWord))).toBe(true);
  });

  it('returns an empty list for empty input', () => {
    expect(tokenizeInteractiveSentence('', 'en-US')).toEqual([]);
  });
});
