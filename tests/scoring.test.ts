import { describe, expect, it } from 'vitest';
import { isCloseMatch, scoreShadowAttempt, tokenizeText } from '../src/core/scoring';

describe('Multilingual Scoring Engine', () => {
  it('expands nested English contractions (dunno -> do not know)', () => {
    const res = scoreShadowAttempt('I dunno what it is gonna be.', "I do not know what it's going to be.", 'en-US');
    expect(res.score).toBe(100);
    expect(res.exactCount).toBe(res.totalCount);
  });

  it('prevents false positive fuzzy matches on short <=3-char words', () => {
    expect(isCloseMatch('in', 'on')).toBe(false);
    expect(isCloseMatch('is', 'it')).toBe(false);
    expect(isCloseMatch('he', 'we')).toBe(false);
    expect(isCloseMatch('not', 'hot')).toBe(false);
    // Longer words with 1-char typo still qualify as close
    expect(isCloseMatch('rhythm', 'rhythn')).toBe(true);
    expect(isCloseMatch('cadence', 'cadense')).toBe(true);
  });

  it('tracks exact vs close pairs accurately even when duplicate words exist', () => {
    const res = scoreShadowAttempt('cadence and cadence', 'cadence and cadense', 'en-US');
    expect(res.words[0]?.status).toBe('correct');
    expect(res.words[1]?.status).toBe('correct');
    // Shadow Talk falsely marked index 2 as 'correct' because 'cadence' appeared at index 0
    expect(res.words[2]?.status).toBe('close');
    expect(res.exactCount).toBe(2);
    expect(res.closeCount).toBe(1);
  });

  it('preserves European diacritics and matches accent-folded variants cleanly', () => {
    const exact = scoreShadowAttempt('Un café über español', 'Un café über español', 'fr-FR');
    expect(exact.score).toBe(100);

    const folded = scoreShadowAttempt('Un café', 'Un cafe', 'fr-FR');
    expect(folded.matchedCount).toBe(2);
    expect(folded.words[1]?.status).toBe('close');
  });

  it('scores Chinese, Japanese, and Korean accurately instead of wiping non-Latin chars', () => {
    const zh = scoreShadowAttempt('在日常对话中，轻声和儿化音非常重要。', '在日常对话中轻声和儿化音非常重要', 'zh-CN');
    expect(zh.totalCount).toBeGreaterThan(3);
    expect(zh.score).toBe(100);

    const ja = scoreShadowAttempt('建築の空間における静けさは意図された余白である。', '建築の空間における静けさは意図された余白である', 'ja-JP');
    expect(ja.totalCount).toBeGreaterThan(3);
    expect(ja.score).toBe(100);

    const ko = scoreShadowAttempt('자연스러운 리듬으로 따라 말해 보세요.', '자연스러운 리듬으로 따라 말해 보세요', 'ko-KR');
    expect(ko.totalCount).toBe(5);
    expect(ko.score).toBe(100);
  });

  it('dampens score when user spams many extra unrelated words', () => {
    const clean = scoreShadowAttempt('hello world', 'hello world', 'en-US');
    const spammed = scoreShadowAttempt(
      'hello world',
      'alpha beta gamma delta epsilon zeta hello eta theta iota world kappa lambda',
      'en-US',
    );
    expect(clean.score).toBe(100);
    expect(spammed.extraCount).toBe(11);
    expect(spammed.score).toBeLessThan(65);
  });

  it('handles empty spoken input gracefully', () => {
    const res = scoreShadowAttempt('Practice makes natural phrasing.', '', 'en-US');
    expect(res.score).toBe(0);
    expect(res.words.every((w) => w.status === 'missed')).toBe(true);
    expect(tokenizeText('', 'en-US')).toEqual([]);
  });

  it('matches spoken English numbers, ordinals, years, and contractions against numeric captions', () => {
    const res = scoreShadowAttempt(
      "Today is the 10th of the month, which means it's time for CNN 10 on the 10th, our final of 2026.",
      'today is the tenth of the month which means it is time for cnn ten on the tenth our final of twenty twenty six',
      'en-US',
    );
    expect(res.score).toBe(100);
    expect(res.words.every((w) => w.status === 'correct')).toBe(true);
  });
});
