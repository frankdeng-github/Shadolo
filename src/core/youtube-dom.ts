import type { TimedSegment } from './types';

export const YT_TIMESTAMP_RE = /^\d{1,2}:\d{2}(?::\d{2})?$/;

/**
 * Strips leading screen-reader duration labels across English, Chinese, Japanese, and Korean
 * YouTube UI locales (e.g. "11 seconds", "1 minute, 5 seconds", "11 秒", "17 秒钟", "1 分钟 5 秒钟", "11秒").
 */
const MULTILINGUAL_DURATION_RE =
  /^\s*(?:\d+\s*(?:hours?|minutes?|seconds?|小时|小時|分钟|分鐘|分|秒钟|秒鐘|秒|時間|시간|분|초)[\s,，、]*)+/i;

const EXCLUDED_ANCESTOR_SELECTOR = [
  '#movie_player',
  '.html5-video-player',
  '.ytp-time-display',
  '#related',
  'ytd-watch-next-secondary-results-renderer',
  'ytd-compact-video-renderer',
  'yt-lockup-view-model',
  'ytd-thumbnail-overlay-time-status-renderer',
  'ytd-reel-shelf-renderer',
  'ytd-merch-shelf-renderer',
  'ytd-comments',
].join(',');

export function parseYoutubeTimestampMs(ts: string): number {
  const parts = ts.replace(/\s+/g, '').split(':').map(Number);
  if (parts.length === 3) {
    return ((parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0)) * 1000;
  }
  if (parts.length === 2) {
    return ((parts[0] ?? 0) * 60 + (parts[1] ?? 0)) * 1000;
  }
  return (parts[0] ?? 0) * 1000;
}

function cleanRowText(raw: string): string {
  return raw
    .replace(/^\s*\d{1,2}:\d{2}(?::\d{2})?/, '')
    .replace(MULTILINGUAL_DURATION_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getParentElementAcrossShadow(node: Node): Element | null {
  if (node.parentElement) return node.parentElement;
  const parent = node.parentNode;
  if (parent && parent.nodeType === 11 && 'host' in parent) {
    return (parent as ShadowRoot).host;
  }
  return null;
}

function isHiddenElement(el: Element): boolean {
  const htmlEl = el as HTMLElement;
  if (htmlEl.hidden) return true;
  // NOTE: Do NOT treat aria-hidden="true" as hidden! YouTube 2026 places aria-hidden="true"
  // on visible timestamp badges ("0:11") so screen readers only read the parent aria-label.
  const visAttr = htmlEl.getAttribute('visibility');
  if (visAttr === 'ENGAGEMENT_PANEL_VISIBILITY_HIDDEN') return true;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(htmlEl);
    if (style.display === 'none' || style.visibility === 'hidden') return true;
  }
  return false;
}

function hasHiddenAncestor(el: Element, stopAt: Element): boolean {
  let cur: Element | null = el;
  while (cur) {
    if (isHiddenElement(cur)) return true;
    if (cur === stopAt) break;
    cur = getParentElementAcrossShadow(cur);
  }
  return false;
}

function isInsideExcludedArea(el: Element): boolean {
  let cur: Element | null = el;
  while (cur) {
    if (typeof cur.matches === 'function' && cur.matches(EXCLUDED_ANCESTOR_SELECTOR)) {
      return true;
    }
    cur = getParentElementAcrossShadow(cur);
  }
  return false;
}

interface TimestampHit {
  el: Element;
  tsText: string;
}

/**
 * Walk a subtree (piercing open Shadow DOMs) and find all visible timestamp leaf elements.
 * Uses Text nodes so elements like `<div>0:11<span class="sr-only"> 11 秒</span></div>`
 * are matched even when `el.textContent` includes screen-reader duration text.
 */
function collectTimestampHits(
  container: Element,
  excludeNonTranscriptAreas: boolean,
): TimestampHit[] {
  const hits: TimestampHit[] = [];
  const seenElements = new Set<Element>();

  const walk = (node: Node) => {
    if (node.nodeType === 1) {
      const el = node as Element;
      const tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'SVG') return;
      if (isHiddenElement(el)) return;
      if (excludeNonTranscriptAreas && typeof el.matches === 'function' && el.matches(EXCLUDED_ANCESTOR_SELECTOR)) {
        return;
      }

      // Pierce open Shadow DOM (used by newer YouTube Lit/Polymer transcript components)
      const sr = (el as HTMLElement).shadowRoot;
      if (sr) {
        for (let child = sr.firstChild; child; child = child.nextSibling) {
          walk(child);
        }
      }
      for (let child = el.firstChild; child; child = child.nextSibling) {
        walk(child);
      }
      return;
    }

    if (node.nodeType === 3) {
      const trimmed = node.nodeValue?.trim() ?? '';
      if (!trimmed || trimmed.length > 10 || !YT_TIMESTAMP_RE.test(trimmed)) return;
      const parentEl = getParentElementAcrossShadow(node);
      if (!parentEl || seenElements.has(parentEl)) return;
      if (excludeNonTranscriptAreas && isInsideExcludedArea(parentEl)) return;
      if (hasHiddenAncestor(parentEl, container)) return;
      seenElements.add(parentEl);
      hits.push({ el: parentEl, tsText: trimmed });
    }
  };

  walk(container);
  return hits;
}

function getCombinedText(node: Node): string {
  if (node.nodeType === 3) return node.nodeValue ?? '';
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  const tag = el.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return '';
  if (isHiddenElement(el)) return '';
  let out = '';
  const sr = (el as HTMLElement).shadowRoot;
  if (sr) {
    for (let c = sr.firstChild; c; c = c.nextSibling) {
      out += getCombinedText(c);
    }
  }
  for (let c = el.firstChild; c; c = c.nextSibling) {
    out += getCombinedText(c);
  }
  return out;
}

function isMonotonicTranscript(segments: TimedSegment[]): boolean {
  if (segments.length < 2) return segments.length === 1;
  let nonDecreasing = 0;
  for (let i = 1; i < segments.length; i++) {
    if (segments[i]!.startMs >= segments[i - 1]!.startMs) {
      nonDecreasing++;
    }
  }
  return nonDecreasing / (segments.length - 1) >= 0.75;
}

/**
 * Parse rendered transcript text (`innerText` or newline-separated `textContent`) as a
 * layout-engine-backed fallback that ignores CSS/custom-element/Shadow-DOM quirks.
 */
export function parseTranscriptPlainText(rawText: string): TimedSegment[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const segments: TimedSegment[] = [];
  let currentStartMs: number | null = null;
  let currentLines: string[] = [];

  const flush = () => {
    if (currentStartMs === null) return;
    const text = cleanRowText(currentLines.join(' '));
    if (text) {
      segments.push({ text, startMs: currentStartMs, durationMs: 0 });
    }
    currentStartMs = null;
    currentLines = [];
  };

  for (const line of lines) {
    // Match either standalone timestamp ("0:11") or inline ("0:11 What's up, sunshine?")
    const m = line.match(/^(\d{1,2}:\d{2}(?::\d{2})?)(?:\s+(.*))?$/);
    if (m?.[1]) {
      flush();
      currentStartMs = parseYoutubeTimestampMs(m[1]);
      if (m[2]?.trim()) {
        currentLines.push(m[2].trim());
      }
      continue;
    }

    if (currentStartMs === null) continue;

    // Skip standalone screen-reader duration lines like "11 秒" or "11 seconds"
    if (cleanRowText(line) === '') continue;

    // Skip chapter headings inserted between transcript blocks (e.g. "第 2 章：...", "Chapter 2: ...")
    if (/^(?:第\s*\d+\s*章|chapter\s*\d+)/i.test(line)) {
      flush();
      continue;
    }

    currentLines.push(line);
  }

  flush();

  if (segments.length < 2 || !isMonotonicTranscript(segments)) {
    return [];
  }
  return fillSegmentDurations(segments);
}

/**
 * Extract transcript segments from any YouTube transcript container in strict O(N) time,
 * independent of YouTube's custom element names, CSS classes, or Shadow DOM encapsulation
 * (works on legacy `ytd-transcript-segment-renderer` and 2026 `PAmodern_transcript_view` / `转写文稿`).
 */
export function scrapeTranscriptFromContainer(
  container: Element,
  options?: { excludeNonTranscriptAreas?: boolean; requireMonotonic?: boolean },
): TimedSegment[] {
  const excludeAreas = options?.excludeNonTranscriptAreas ?? false;

  // Fast path: legacy renderer when present
  const legacyRows = container.querySelectorAll('ytd-transcript-segment-renderer');
  if (legacyRows.length > 0) {
    const segs: TimedSegment[] = [];
    for (const row of legacyRows) {
      const tsEl = row.querySelector('.segment-timestamp, .segment-start-offset, [class*="timestamp"]');
      const tsTok = tsEl?.textContent?.trim().split(/\s+/)[0] ?? '';
      if (!YT_TIMESTAMP_RE.test(tsTok)) continue;
      const textEl = row.querySelector('.segment-text');
      const rawText = textEl?.textContent ?? row.textContent?.replace(tsEl?.textContent ?? '', ' ') ?? '';
      const text = cleanRowText(rawText);
      if (text) {
        segs.push({ text, startMs: parseYoutubeTimestampMs(tsTok), durationMs: 0 });
      }
    }
    if (segs.length > 0) return fillSegmentDurations(segs);
  }

  // General 2026 class-name-independent O(N) pass (pierces open Shadow DOM + handles Text nodes)
  const hits = collectTimestampHits(container, excludeAreas);
  if (hits.length === 0) return [];

  // Count timestamp hits per ancestor in ONE bottom-up pass -> O(N * depth), never O(N^2)
  const hitCount = new Map<Element, number>();
  for (const hit of hits) {
    let cur: Element | null = hit.el;
    while (cur && cur !== container) {
      hitCount.set(cur, (hitCount.get(cur) ?? 0) + 1);
      cur = getParentElementAcrossShadow(cur);
    }
  }

  // Climb from each timestamp leaf to the highest ancestor holding exactly 1 timestamp -> that's the row
  const seenRows = new Set<Element>();
  const rawOrderSegments: TimedSegment[] = [];

  for (const hit of hits) {
    let row: Element = hit.el;
    let parent = getParentElementAcrossShadow(row);
    while (parent && parent !== container && hitCount.get(parent) === 1) {
      row = parent;
      parent = getParentElementAcrossShadow(row);
    }
    if (seenRows.has(row)) continue;
    seenRows.add(row);

    // Strip the short timestamp+a11y wrapper (e.g., "0:11 11 秒" / "0:11 11 seconds") without swallowing the caption
    let tsWrap: Element = hit.el;
    let p = getParentElementAcrossShadow(hit.el);
    while (p && p !== row && (getCombinedText(p).trim().length <= 32)) {
      tsWrap = p;
      p = getParentElementAcrossShadow(p);
    }

    const rowFull = getCombinedText(row);
    const wrapText = getCombinedText(tsWrap) || hit.tsText;
    const stripped = rowFull.replace(wrapText, ' ');
    const text = cleanRowText(stripped);
    if (text) {
      rawOrderSegments.push({
        text,
        startMs: parseYoutubeTimestampMs(hit.tsText),
        durationMs: 0,
      });
    }
  }

  if (options?.requireMonotonic && !isMonotonicTranscript(rawOrderSegments)) {
    return [];
  }

  rawOrderSegments.sort((a, b) => a.startMs - b.startMs);
  return fillSegmentDurations(rawOrderSegments);
}

export interface YoutubeScrapeDiagnostic {
  segments: TimedSegment[];
  source: string;
  panelCount: number;
  targetIds: string[];
  bodyTimestampHits: number;
}

/**
 * Scan YouTube engagement panels / modern transcript views (`PAmodern_transcript_view`,
 * `engagement-panel-timeline-view-consolidated`, legacy panels, and guarded document fallback).
 */
export function scrapeYoutubeTranscriptDocumentWithDiag(doc: Document): YoutubeScrapeDiagnostic {
  const targetedSelectors = [
    '[target-id="PAmodern_transcript_view"]',
    '[target-id="engagement-panel-timeline-view-consolidated"]',
    '[target-id*="transcript"]',
    'ytd-engagement-panel-section-list-renderer[visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED"]',
    'ytd-transcript-renderer',
    'ytd-transcript-search-panel-renderer',
    'ytd-engagement-panel-section-list-renderer',
    'ytd-watch-flexy #panels',
    '#panels',
    '#secondary-inner',
  ];

  const allPanels = Array.from(doc.querySelectorAll('ytd-engagement-panel-section-list-renderer'));
  const targetIds = allPanels
    .map((p) => `${p.getAttribute('target-id') || '?'}:${p.getAttribute('visibility') || '?'}`)
    .slice(0, 8);

  const visited = new Set<Element>();
  for (const sel of targetedSelectors) {
    const nodes = doc.querySelectorAll(sel);
    for (const container of nodes) {
      if (visited.has(container)) continue;
      visited.add(container);
      if (isHiddenElement(container)) continue;
      const isBroad = sel === '#secondary-inner' || sel === '#panels' || sel === 'ytd-watch-flexy #panels';
      const segs = scrapeTranscriptFromContainer(container, {
        excludeNonTranscriptAreas: isBroad,
        requireMonotonic: isBroad,
      });
      if (segs.length >= 2) {
        return {
          segments: segs,
          source: sel,
          panelCount: allPanels.length,
          targetIds,
          bodyTimestampHits: segs.length,
        };
      }

      // Layout-engine innerText fallback on targeted engagement panels (immune to closed/complex markup)
      if (!isBroad) {
        const htmlContainer = container as HTMLElement;
        const rendered = htmlContainer.innerText || htmlContainer.textContent || '';
        if (rendered.length > 20) {
          const textSegs = parseTranscriptPlainText(rendered);
          if (textSegs.length >= 2) {
            return {
              segments: textSegs,
              source: `${sel}:innerText`,
              panelCount: allPanels.length,
              targetIds,
              bodyTimestampHits: textSegs.length,
            };
          }
        }
      }
    }
  }

  // Final guarded fallback: scan document.body excluding video player, related videos, and comments
  if (doc.body) {
    const bodySegs = scrapeTranscriptFromContainer(doc.body, {
      excludeNonTranscriptAreas: true,
      requireMonotonic: true,
    });
    if (bodySegs.length >= 3) {
      return {
        segments: bodySegs,
        source: 'document.body',
        panelCount: allPanels.length,
        targetIds,
        bodyTimestampHits: bodySegs.length,
      };
    }
    const rawHits = collectTimestampHits(doc.body, true).length;
    return {
      segments: [],
      source: 'none',
      panelCount: allPanels.length,
      targetIds,
      bodyTimestampHits: rawHits,
    };
  }

  return {
    segments: [],
    source: 'none',
    panelCount: allPanels.length,
    targetIds,
    bodyTimestampHits: 0,
  };
}

export function scrapeYoutubeTranscriptDocument(doc: Document): TimedSegment[] {
  return scrapeYoutubeTranscriptDocumentWithDiag(doc).segments;
}

function fillSegmentDurations(segments: TimedSegment[]): TimedSegment[] {
  for (let i = 0; i < segments.length; i++) {
    const next = segments[i + 1];
    segments[i]!.durationMs = next
      ? Math.max(400, next.startMs - segments[i]!.startMs)
      : 4500;
  }
  return segments;
}
