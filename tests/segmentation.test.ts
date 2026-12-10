import { describe, expect, it } from 'vitest';
import {
  cleanCaptionText,
  detectLanguageFromText,
  extractTextFromHtmlBlocks,
  mergeSegmentsIntoSentences,
  resolveYoutubePlaybackWindow,
  splitTextIntoSentences,
} from '../src/core/segmentation';

describe('Caption Cleaning & Multilingual Segmentation', () => {
  it('strips [Music], (applause), music notes, speaker prefixes, and dialogue dashes without breaking hyphenated words', () => {
    expect(cleanCaptionText('[Music] >> HOST: Welcome back! ♪')).toBe('Welcome back!');
    expect(cleanCaptionText('（音乐）你好世界 [Laughter]')).toBe('你好世界');
    expect(cleanCaptionText('SPEAKER 1: Let us begin.')).toBe('Let us begin.');
    expect(cleanCaptionText('- Are you sure?\n- It is well-known.')).toBe(
      'Are you sure? It is well-known.',
    );
  });

  it('does not split sentences on common English abbreviations or decimals', () => {
    const text = 'Dr. Smith moved to the U.S. in 2026 and scored 3.14 points. Next sentence starts here!';
    const sentences = splitTextIntoSentences(text, 'en-US');
    expect(sentences).toEqual([
      'Dr. Smith moved to the U.S. in 2026 and scored 3.14 points.',
      'Next sentence starts here!',
    ]);
  });

  it('splits CJK articles cleanly on full-width punctuation and coalesces short lines in balanced mode', () => {
    const zhText = '语言跟读需要关注节奏。不要害怕放慢语速！你准备好了吗？';
    expect(detectLanguageFromText(zhText)).toBe('zh-CN');
    expect(splitTextIntoSentences(zhText, 'zh-CN', 'compact')).toEqual([
      '语言跟读需要关注节奏。',
      '不要害怕放慢语速！',
      '你准备好了吗？',
    ]);
    expect(splitTextIntoSentences(zhText, 'zh-CN', 'balanced')).toEqual([
      '语言跟读需要关注节奏。不要害怕放慢语速！',
      '你准备好了吗？',
    ]);

    const jaText = '建築の空間における静けさは余白である。耳を澄ませてみよう。';
    expect(detectLanguageFromText(jaText)).toBe('ja-JP');
    expect(splitTextIntoSentences(jaText, 'ja-JP', 'compact')).toHaveLength(2);
  });

  it('merges millisecond YouTube json3 segments with exact word offsets across segment boundaries', () => {
    const raw = [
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
    ];

    const compact = mergeSegmentsIntoSentences(raw, 'en-US', 'compact');
    expect(compact).toHaveLength(2);
    expect(compact[0]?.text).toBe('Hello world.');
    expect(compact[0]?.startMs).toBe(1200);
    expect(compact[0]?.endMs).toBeLessThanOrEqual(2600);
    expect(compact[0]?.interpolatedEnd).toBe(false);
    expect(compact[1]?.text).toBe('Next sentence ends here!');
    expect(compact[1]?.startMs).toBe(2600);

    // In default balanced mode, two tiny 2-4 word sentences coalesce into one smooth shadowing turn
    const balanced = mergeSegmentsIntoSentences(raw, 'en-US', 'balanced');
    expect(balanced).toHaveLength(1);
    expect(balanced[0]?.text).toBe('Hello world. Next sentence ends here!');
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

  it('separates adjacent HTML blocks and drops pure-number index fragments like "01"', () => {
    const html = '<div><span>01</span><h3>Fix Your Life</h3><p>Self-help syllabi for habits,attention,meaning.</p></div>';
    const clean = extractTextFromHtmlBlocks(html);
    const sentences = splitTextIntoSentences(clean, 'en-US');
    expect(sentences).toEqual([
      'Fix Your Life',
      'Self-help syllabi for habits, attention, meaning.',
    ]);
  });

  it('detects English accurately on bilingual pages with a few Chinese UI badges', () => {
    const mixed =
      'You Can Learn Everything. Learn from sharp writers and build discipline the slow way by repeating it. 听本章';
    expect(detectLanguageFromText(mixed, 'zh-CN')).toBe('en-US');
  });

  it('applies adaptive lead-in and tail audio padding with extra margin for interpolated coarse boundaries', () => {
    const anchored = resolveYoutubePlaybackWindow(
      { startMs: 11000, endMs: 13000, interpolatedStart: false, interpolatedEnd: false },
      500,
    );
    expect(anchored).toEqual({ startMs: 10820, endMs: 13500 });

    const interpolated = resolveYoutubePlaybackWindow(
      { startMs: 12000, endMs: 12900, interpolatedStart: true, interpolatedEnd: true },
      500,
    );
    expect(interpolated).toEqual({ startMs: 11700, endMs: 13650 });

    // Clamps startMs safely at 0 for opening lines
    const opening = resolveYoutubePlaybackWindow({ startMs: 100, endMs: 1200 }, 250);
    expect(opening).toEqual({ startMs: 0, endMs: 1450 });
  });
});
