import type { ChunkingPreset, TimedSegment } from './types';
import {
  cleanCaptionText,
  countUnitSize,
  detectLanguageFromText,
  isCjkLanguage,
  isSentenceBoundaryToken,
  resolveChunkBounds,
} from './segmentation-text';

interface TimedSentence {
  text: string;
  startMs: number;
  endMs: number;
  /** True when startMs was linearly interpolated inside a coarse caption block */
  interpolatedStart?: boolean;
  /** True when endMs was linearly interpolated inside a coarse caption block */
  interpolatedEnd?: boolean;
}

interface TimedWordToken {
  word: string;
  startMs: number;
  endMs: number;
  interpolatedStart: boolean;
  interpolatedEnd: boolean;
}

function coalesceTimedSentences(
  sentences: TimedSentence[],
  lang: string,
  preset: ChunkingPreset = 'balanced',
): TimedSentence[] {
  if (preset === 'compact' || sentences.length <= 1) return sentences;

  const { budget, cjk, minSize, maxSize, joiner } = resolveChunkBounds(lang, preset);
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

    if (!bufText) bufStartMs = seg.startMs;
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
    .map((seg) => ({ ...seg, text: cleanCaptionText(seg.text) }))
    .filter((seg) => seg.text.length > 0);

  if (cleaned.length === 0) return [];

  const sampleText = cleaned.slice(0, 15).map((s) => s.text).join(' ');
  const detectedLang = detectLanguageFromText(sampleText, lang || 'en-US');
  const rawSentences = isCjkLanguage(detectedLang)
    ? mergeCjkSegments(cleaned)
    : mergeSpacedSegments(cleaned);
  return coalesceTimedSentences(rawSentences, detectedLang, preset);
}
