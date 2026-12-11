import { describe, expect, it } from 'vitest';
import {
  parseTranscriptPlainText,
  scrapeYoutubeTranscriptDocument,
} from '../src/core/youtube-dom';
import { detectLanguageFromText, mergeSegmentsIntoSentences } from '../src/core/segmentation';

describe('YouTube 2026 Class-Name-Independent DOM Transcript Scraper', () => {
  it('scrapes redesigned 2026 Chinese-UI "转写文稿" panel without ytd-transcript-segment-renderer', () => {
    document.documentElement.lang = 'zh-CN';
    document.body.innerHTML = `
      <ytd-engagement-panel-section-list-renderer
        target-id="engagement-panel-searchable-transcript"
        visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED">
        <div id="title">转写文稿</div>
        <div class="chapter-header">第 1 章：CNN 10 student highlights</div>
        <div class="new-2026-list">
          <div class="new-2026-row" role="button">
            <div class="ts-box"><span>0:01</span><span class="sr-only">1 秒</span></div>
            <div class="body-box">[music]</div>
          </div>
          <div class="new-2026-row" role="button">
            <div class="ts-box"><span>0:11</span><span class="sr-only">11 秒</span></div>
            <div class="body-box">What's up, sunshine? I'm Coy Wire.</div>
          </div>
          <div class="new-2026-row" role="button">
            <div class="ts-box"><span>0:17</span><span class="sr-only">17 秒</span></div>
            <div class="body-box">Today is the 10th of the month.</div>
          </div>
        </div>
      </ytd-engagement-panel-section-list-renderer>
    `;

    const segs = scrapeYoutubeTranscriptDocument(document);
    expect(segs).toHaveLength(3);
    expect(segs[0]).toMatchObject({ text: '[music]', startMs: 1000 });
    expect(segs[1]).toMatchObject({ text: "What's up, sunshine? I'm Coy Wire.", startMs: 11000, durationMs: 6000 });
    expect(segs[2]).toMatchObject({ text: 'Today is the 10th of the month.', startMs: 17000 });

    const sample = segs.map((s) => s.text).join(' ');
    expect(detectLanguageFromText(sample, 'zh-CN')).toBe('en-US');

    // Default balanced mode coalesces two ultra-short 3-word sentences into one natural turn
    const balanced = mergeSegmentsIntoSentences(segs, 'en-US', 'balanced');
    expect(balanced.map((s) => s.text)).toEqual([
      "What's up, sunshine? I'm Coy Wire.",
      'Today is the 10th of the month.',
    ]);

    // Compact mode preserves strict single-sentence splits
    const compact = mergeSegmentsIntoSentences(segs, 'en-US', 'compact');
    expect(compact.map((s) => s.text)).toEqual([
      "What's up, sunshine?",
      "I'm Coy Wire.",
      'Today is the 10th of the month.',
    ]);
  });

  it('still supports legacy ytd-transcript-segment-renderer elements', () => {
    document.body.innerHTML = `
      <ytd-engagement-panel-section-list-renderer visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED">
        <ytd-transcript-segment-renderer>
          <div class="segment-timestamp">0:05</div>
          <yt-formatted-string class="segment-text">Welcome back everyone.</yt-formatted-string>
        </ytd-transcript-segment-renderer>
        <ytd-transcript-segment-renderer>
          <div class="segment-timestamp">0:12</div>
          <yt-formatted-string class="segment-text">Let us start practicing.</yt-formatted-string>
        </ytd-transcript-segment-renderer>
      </ytd-engagement-panel-section-list-renderer>
    `;

    const segs = scrapeYoutubeTranscriptDocument(document);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ text: 'Welcome back everyone.', startMs: 5000, durationMs: 7000 });
    expect(segs[1]).toMatchObject({ text: 'Let us start practicing.', startMs: 12000 });
  });

  it('handles PAmodern_transcript_view with text-node timestamps next to sr-only labels and display:contents', () => {
    document.body.innerHTML = `
      <ytd-engagement-panel-section-list-renderer
        target-id="PAmodern_transcript_view"
        style="display: contents"
        visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED">
        <div class="modern-list">
          <div class="row">
            <div class="ts">0:11<span class="sr-only"> 11 秒</span></div>
            <div class="txt">First modern line.</div>
          </div>
          <div class="row">
            <div class="ts">0:17<span class="sr-only"> 17 秒</span></div>
            <div class="txt">Second modern line.</div>
          </div>
        </div>
      </ytd-engagement-panel-section-list-renderer>
    `;

    const segs = scrapeYoutubeTranscriptDocument(document);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ text: 'First modern line.', startMs: 11000, durationMs: 6000 });
    expect(segs[1]).toMatchObject({ text: 'Second modern line.', startMs: 17000 });
  });

  it('pierces open Shadow DOM transcript rows and ignores related-video duration badges', () => {
    document.body.innerHTML = `
      <div id="related">
        <yt-lockup-view-model>
          <span>9:59</span><span>Random unrelated video title</span>
        </yt-lockup-view-model>
        <yt-lockup-view-model>
          <span>4:12</span><span>Another recommended clip</span>
        </yt-lockup-view-model>
      </div>
      <div id="shadow-host-wrap"></div>
    `;

    const wrap = document.getElementById('shadow-host-wrap')!;
    const host = document.createElement('div');
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = `
      <div class="seg-list">
        <div class="seg"><span>0:03</span><span>Shadow caption one.</span></div>
        <div class="seg"><span>0:09</span><span>Shadow caption two.</span></div>
        <div class="seg"><span>0:15</span><span>Shadow caption three.</span></div>
      </div>
    `;
    wrap.appendChild(host);

    const segs = scrapeYoutubeTranscriptDocument(document);
    expect(segs).toHaveLength(3);
    expect(segs.map((s) => s.text)).toEqual([
      'Shadow caption one.',
      'Shadow caption two.',
      'Shadow caption three.',
    ]);
    expect(segs.map((s) => s.startMs)).toEqual([3000, 9000, 15000]);
  });

  it('extracts YouTube 2026 visible timestamps marked aria-hidden="true"', () => {
    document.body.innerHTML = `
      <ytd-engagement-panel-section-list-renderer
        target-id="engagement-panel-timeline-view-consolidated"
        visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED">
        <div class="list">
          <div role="button" aria-label="11 秒 What's up, sunshine?">
            <div class="ts" aria-hidden="true">0:11</div>
            <div class="text" aria-hidden="true">What's up, sunshine?</div>
          </div>
          <div role="button" aria-label="17 秒 Today is the 10th of the month.">
            <div class="ts" aria-hidden="true">0:17</div>
            <div class="text" aria-hidden="true">Today is the 10th of the month.</div>
          </div>
        </div>
      </ytd-engagement-panel-section-list-renderer>
    `;

    const segs = scrapeYoutubeTranscriptDocument(document);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ text: "What's up, sunshine?", startMs: 11000, durationMs: 6000 });
    expect(segs[1]).toMatchObject({ text: 'Today is the 10th of the month.', startMs: 17000 });
  });

  it('parses rendered innerText transcript fallback with chapter headers', () => {
    const raw = `
      转写文稿
      搜索转写内容
      第 1 章：CNN 10 student highlights
      0:01
      [music]
      0:11
      What's up, sunshine? I'm Coy Wire.
      0:17
      Today is the 10th of the month.
      第 2 章：World news
      0:25
      Next headline begins here.
    `;
    const segs = parseTranscriptPlainText(raw);
    expect(segs).toHaveLength(4);
    expect(segs[1]).toMatchObject({ text: "What's up, sunshine? I'm Coy Wire.", startMs: 11000, durationMs: 6000 });
    expect(segs[3]).toMatchObject({ text: 'Next headline begins here.', startMs: 25000 });
  });

  it('strips Chinese "秒钟" screen-reader labels cleanly and splits multi-row CNN 10 transcript into full sentences', () => {
    document.body.innerHTML = `
      <ytd-engagement-panel-section-list-renderer
        target-id="PAmodern_transcript_view"
        visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED">
        <div class="list">
          <div class="row">
            <div class="ts" aria-hidden="true">0:17</div>
            <div class="sr">17 秒钟</div>
            <div class="txt">Today is the 10th of the month, which means it's time for CNN 10 on the 10th, our final of 2026, where you become the</div>
          </div>
          <div class="row">
            <div class="ts" aria-hidden="true">0:25</div>
            <div class="sr">25 秒钟</div>
            <div class="txt">headlines with some of your best moments of the year so far. Let's get this ball or shall I say yarn rolling. Claire from</div>
          </div>
          <div class="row">
            <div class="ts" aria-hidden="true">0:33</div>
            <div class="sr">33 秒钟</div>
            <div class="txt">Miss Klein's class at RB Haven School in Sageno, Michigan. She sent us the skational crocheted pumpkin. Claire</div>
          </div>
          <div class="row">
            <div class="ts" aria-hidden="true">0:41</div>
            <div class="sr">41 秒钟</div>
            <div class="txt">Bear, we are so impressed. You really hook us with your creativity, my friend.</div>
          </div>
        </div>
      </ytd-engagement-panel-section-list-renderer>
    `;

    const segs = scrapeYoutubeTranscriptDocument(document);
    expect(segs).toHaveLength(4);
    expect(segs.every((s) => !s.text.startsWith('钟'))).toBe(true);

    // Balanced (default): coalesces short pair ("She sent us..." + "Claire Bear..."), keeps 35-word sentence intact
    const balanced = mergeSegmentsIntoSentences(segs, 'en-US', 'balanced');
    expect(balanced.map((s) => s.text)).toEqual([
      "Today is the 10th of the month, which means it's time for CNN 10 on the 10th, our final of 2026, where you become the headlines with some of your best moments of the year so far.",
      "Let's get this ball or shall I say yarn rolling.",
      "Claire from Miss Klein's class at RB Haven School in Sageno, Michigan.",
      'She sent us the skational crocheted pumpkin. Claire Bear, we are so impressed.',
      'You really hook us with your creativity, my friend.',
    ]);

    // Compact: strict 1-sentence-per-card split
    const compact = mergeSegmentsIntoSentences(segs, 'en-US', 'compact');
    expect(compact.map((s) => s.text)).toEqual([
      "Today is the 10th of the month, which means it's time for CNN 10 on the 10th, our final of 2026, where you become the headlines with some of your best moments of the year so far.",
      "Let's get this ball or shall I say yarn rolling.",
      "Claire from Miss Klein's class at RB Haven School in Sageno, Michigan.",
      'She sent us the skational crocheted pumpkin.',
      'Claire Bear, we are so impressed.',
      'You really hook us with your creativity, my friend.',
    ]);

    // Flow: merges medium adjacent sentences into longer 2-3 sentence discourse chunks without overflowing
    const flow = mergeSegmentsIntoSentences(segs, 'en-US', 'flow');
    expect(flow.length).toBeLessThan(balanced.length);
    expect(flow[0]?.text).toBe(compact[0]?.text);
    expect(flow[1]?.text).toBe(
      "Let's get this ball or shall I say yarn rolling. Claire from Miss Klein's class at RB Haven School in Sageno, Michigan.",
    );
  });

  it('preserves short transcript lines inside nested row wrappers without swallowing text into timestamp wrap', () => {
    document.body.innerHTML = `
      <ytd-engagement-panel-section-list-renderer
        target-id="engagement-panel-timeline-view-consolidated"
        visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED">
        <div class="transcript-body">
          <div class="row-outer">
            <div class="row-inner">
              <span class="ts">0:00</span>
              <span class="txt">Welcome back to a new video guys.</span>
            </div>
          </div>
          <div class="row-outer">
            <div class="row-inner">
              <span class="ts">0:41</span>
              <span class="txt">Let's get started.</span>
            </div>
          </div>
        </div>
      </ytd-engagement-panel-section-list-renderer>
    `;

    const segs = scrapeYoutubeTranscriptDocument(document);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ text: 'Welcome back to a new video guys.', startMs: 0 });
    expect(segs[1]).toMatchObject({ text: "Let's get started.", startMs: 41000 });
  });
});
