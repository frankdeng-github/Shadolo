import { describe, expect, it } from 'vitest';
import {
  cleanCaptionText,
  detectLanguageFromText,
  mergeSegmentsIntoSentences,
  splitTextIntoSentences,
} from '../src/core/segmentation';

describe('Caption Cleaning & Multilingual Segmentation', () => {
  it('strips [Music], (applause), music notes, and speaker prefixes', () => {
    expect(cleanCaptionText('[Music] >> HOST: Welcome back! ♪')).toBe('Welcome back!');
    expect(cleanCaptionText('（音乐）你好世界 [Laughter]')).toBe('你好世界');
    expect(cleanCaptionText('SPEAKER 1: Let us begin.')).toBe('Let us begin.');
  });

  it('does not split sentences on common English abbreviations or decimals', () => {
    const text = 'Dr. Smith moved to the U.S. in 2026 and scored 3.14 points. Next sentence starts here!';
    const sentences = splitTextIntoSentences(text, 'en-US');
    expect(sentences).toEqual([
      'Dr. Smith moved to the U.S. in 2026 and scored 3.14 points.',
      'Next sentence starts here!',
    ]);
  });

  it('splits CJK articles cleanly on full-width punctuation and detects language', () => {
    const zhText = '语言跟读需要关注节奏。不要害怕放慢语速！你准备好了吗？';
    expect(detectLanguageFromText(zhText)).toBe('zh-CN');
    expect(splitTextIntoSentences(zhText, 'zh-CN')).toEqual([
      '语言跟读需要关注节奏。',
      '不要害怕放慢语速！',
      '你准备好了吗？',
    ]);

    const jaText = '建築の空間における静けさは余白である。耳を澄ませてみよう。';
    expect(detectLanguageFromText(jaText)).toBe('ja-JP');
    expect(splitTextIntoSentences(jaText, 'ja-JP')).toHaveLength(2);
  });

  it('merges millisecond YouTube json3 segments with word offsets across segment boundaries', () => {
    const merged = mergeSegmentsIntoSentences(
      [
        {
          text: '[Music] Hello world. Next',
          startMs: 1000,
          durationMs: 2400,
          words: [
            { word: '[Music]', offsetMs: 0 },
            { word: 'Hello', offsetMs: 200 },
            { word: 'world.', offsetMs: 700 },
            { word: 'Next', offsetMs: 1600 },
          ],
        },
        {
          text: 'sentence ends here!',
          startMs: 3400,
          durationMs: 1600,
          words: [
            { word: 'sentence', offsetMs: 0 },
            { word: 'ends', offsetMs: 500 },
            { word: 'here!', offsetMs: 1000 },
          ],
        },
      ],
      'en-US',
    );

    expect(merged).toHaveLength(2);
    expect(merged[0]?.text).toBe('Hello world.');
    expect(merged[0]?.startMs).toBe(1200);
    expect(merged[0]?.endMs).toBeLessThanOrEqual(2600);
    expect(merged[1]?.text).toBe('Next sentence ends here!');
    expect(merged[1]?.startMs).toBe(2600);
  });

  it('breaks unpunctuated auto-captions on natural time gaps', () => {
    const merged = mergeSegmentsIntoSentences(
      [
        { text: 'first phrase here', startMs: 0, durationMs: 1000 },
        { text: 'second phrase after pause', startMs: 2500, durationMs: 1200 },
      ],
      'en-US',
    );
    expect(merged).toHaveLength(2);
    expect(merged[0]?.text).toBe('first phrase here');
    expect(merged[1]?.text).toBe('second phrase after pause');
  });
});
