import type { TimedSegment } from './types';

const YT_TIMESTAMP_RE = /^\d{1,2}:\d{2}(?::\d{2})?$/;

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

const SKIPPED_WALK_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG']);

const TARGETED_TRANSCRIPT_SELECTORS = [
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
] as const;

const BROAD_SELECTORS = new Set<string>([
  '#secondary-inner',
  '#panels',
  'ytd-watch-flexy #panels',
]);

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
  if (htmlEl.getAttribute('visibility') === 'ENGAGEMENT_PANEL_VISIBILITY_HIDDEN') return true;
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
    if (typeof cur.matches === 'function' && cur.matches(EXCLUDED_ANCESTOR_SELECTOR)) return true;
    cur = getParentElementAcrossShadow(cur);
  }
  return false;
}

interface TimestampHit {
  el: Element;
  tsText: string;
}

function recordTimestampTextNode(
  node: Node,
  container: Element,
  excludeNonTranscriptAreas: boolean,
  seenElements: Set<Element>,
  hits: TimestampHit[],
): void {
  const trimmed = node.nodeValue?.trim() ?? '';
  if (!trimmed || trimmed.length > 10 || !YT_TIMESTAMP_RE.test(trimmed)) return;
  const parentEl = getParentElementAcrossShadow(node);
  if (!parentEl || seenElements.has(parentEl)) return;
  if (excludeNonTranscriptAreas && isInsideExcludedArea(parentEl)) return;
  if (hasHiddenAncestor(parentEl, container)) return;
  seenElements.add(parentEl);
  hits.push({ el: parentEl, tsText: trimmed });
}

function collectTimestampHits(
  container: Element,
  excludeNonTranscriptAreas: boolean,
): TimestampHit[] {
  const hits: TimestampHit[] = [];
  const seenElements = new Set<Element>();

  const walkChildren = (parent: Node) => {
    for (let child = parent.firstChild; child; child = child.nextSibling) {
      walk(child);
    }
  };

  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      recordTimestampTextNode(node, container, excludeNonTranscriptAreas, seenElements, hits);
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (SKIPPED_WALK_TAGS.has(el.tagName) || isHiddenElement(el)) return;
    if (excludeNonTranscriptAreas && typeof el.matches === 'function' && el.matches(EXCLUDED_ANCESTOR_SELECTOR)) {
      return;
    }
    const sr = (el as HTMLElement).shadowRoot;
    if (sr) walkChildren(sr);
    walkChildren(el);
  };

  walk(container);
  return hits;
}

function getCombinedText(node: Node): string {
  if (node.nodeType === 3) return node.nodeValue ?? '';
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'NOSCRIPT') return '';
  if (isHiddenElement(el)) return '';
  let out = '';
  const sr = (el as HTMLElement).shadowRoot;
  if (sr) {
    for (let c = sr.firstChild; c; c = c.nextSibling) out += getCombinedText(c);
  }
  for (let c = el.firstChild; c; c = c.nextSibling) out += getCombinedText(c);
  return out;
}

function isMonotonicTranscript(segments: TimedSegment[]): boolean {
  if (segments.length < 2) return segments.length === 1;
  let nonDecreasing = 0;
  for (let i = 1; i < segments.length; i++) {
    if (segments[i]!.startMs >= segments[i - 1]!.startMs) nonDecreasing++;
  }
  return nonDecreasing / (segments.length - 1) >= 0.75;
}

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
    if (text) segments.push({ text, startMs: currentStartMs, durationMs: 0 });
    currentStartMs = null;
    currentLines = [];
  };

  for (const line of lines) {
    const m = line.match(/^(\d{1,2}:\d{2}(?::\d{2})?)(?:\s+(.*))?$/);
    if (m?.[1]) {
      flush();
      currentStartMs = parseYoutubeTimestampMs(m[1]);
      if (m[2]?.trim()) currentLines.push(m[2].trim());
      continue;
    }
    if (currentStartMs === null || cleanRowText(line) === '') continue;
    if (/^(?:第\s*\d+\s*章|chapter\s*\d+)/i.test(line)) {
      flush();
      continue;
    }
    currentLines.push(line);
  }

  flush();
  if (segments.length < 2 || !isMonotonicTranscript(segments)) return [];
  return fillSegmentDurations(segments);
}

function scrapeLegacyTranscriptRows(container: Element): TimedSegment[] {
  const legacyRows = container.querySelectorAll('ytd-transcript-segment-renderer');
  if (legacyRows.length === 0) return [];
  const segs: TimedSegment[] = [];
  for (const row of legacyRows) {
    const tsEl = row.querySelector('.segment-timestamp, .segment-start-offset, [class*="timestamp"]');
    const tsTok = tsEl?.textContent?.trim().split(/\s+/)[0] ?? '';
    if (!YT_TIMESTAMP_RE.test(tsTok)) continue;
    const textEl = row.querySelector('.segment-text');
    const rawText = textEl?.textContent ?? row.textContent?.replace(tsEl?.textContent ?? '', ' ') ?? '';
    const text = cleanRowText(rawText);
    if (text) segs.push({ text, startMs: parseYoutubeTimestampMs(tsTok), durationMs: 0 });
  }
  return segs.length > 0 ? fillSegmentDurations(segs) : [];
}

function countTimestampHitsPerAncestor(hits: TimestampHit[], container: Element): Map<Element, number> {
  const hitCount = new Map<Element, number>();
  for (const hit of hits) {
    let cur: Element | null = hit.el;
    while (cur && cur !== container) {
      hitCount.set(cur, (hitCount.get(cur) ?? 0) + 1);
      cur = getParentElementAcrossShadow(cur);
    }
  }
  return hitCount;
}

function resolveSegmentFromHit(
  hit: TimestampHit,
  container: Element,
  hitCount: Map<Element, number>,
  seenRows: Set<Element>,
): TimedSegment | null {
  let row: Element = hit.el;
  let parent = getParentElementAcrossShadow(row);
  while (parent && parent !== container && hitCount.get(parent) === 1) {
    row = parent;
    parent = getParentElementAcrossShadow(row);
  }
  if (seenRows.has(row)) return null;
  seenRows.add(row);

  let tsWrap: Element = hit.el;
  let p = getParentElementAcrossShadow(hit.el);
  while (p && p !== row && getCombinedText(p).trim().length <= 32) {
    tsWrap = p;
    p = getParentElementAcrossShadow(p);
  }

  const wrapText = getCombinedText(tsWrap) || hit.tsText;
  const text = cleanRowText(getCombinedText(row).replace(wrapText, ' '));
  if (!text) return null;
  return { text, startMs: parseYoutubeTimestampMs(hit.tsText), durationMs: 0 };
}

export function scrapeTranscriptFromContainer(
  container: Element,
  options?: { excludeNonTranscriptAreas?: boolean; requireMonotonic?: boolean },
): TimedSegment[] {
  const legacySegs = scrapeLegacyTranscriptRows(container);
  if (legacySegs.length > 0) return legacySegs;

  const hits = collectTimestampHits(container, options?.excludeNonTranscriptAreas ?? false);
  if (hits.length === 0) return [];

  const hitCount = countTimestampHitsPerAncestor(hits, container);
  const seenRows = new Set<Element>();
  const rawOrderSegments: TimedSegment[] = [];

  for (const hit of hits) {
    const seg = resolveSegmentFromHit(hit, container, hitCount, seenRows);
    if (seg) rawOrderSegments.push(seg);
  }

  if (options?.requireMonotonic && !isMonotonicTranscript(rawOrderSegments)) return [];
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

function tryScrapeCandidateContainer(
  container: Element,
  selector: string,
): { segments: TimedSegment[]; source: string } | null {
  const isBroad = BROAD_SELECTORS.has(selector);
  const segs = scrapeTranscriptFromContainer(container, {
    excludeNonTranscriptAreas: isBroad,
    requireMonotonic: isBroad,
  });
  if (segs.length >= 2) return { segments: segs, source: selector };

  if (isBroad) return null;
  const htmlContainer = container as HTMLElement;
  const rendered = htmlContainer.innerText || htmlContainer.textContent || '';
  if (rendered.length <= 20) return null;
  const textSegs = parseTranscriptPlainText(rendered);
  return textSegs.length >= 2 ? { segments: textSegs, source: `${selector}:innerText` } : null;
}

export function scrapeYoutubeTranscriptDocumentWithDiag(doc: Document): YoutubeScrapeDiagnostic {
  const allPanels = Array.from(doc.querySelectorAll('ytd-engagement-panel-section-list-renderer'));
  const targetIds = allPanels
    .map((p) => `${p.getAttribute('target-id') || '?'}:${p.getAttribute('visibility') || '?'}`)
    .slice(0, 8);

  const visited = new Set<Element>();
  for (const sel of TARGETED_TRANSCRIPT_SELECTORS) {
    for (const container of doc.querySelectorAll(sel)) {
      if (visited.has(container) || isHiddenElement(container)) continue;
      visited.add(container);
      const hit = tryScrapeCandidateContainer(container, sel);
      if (hit) {
        return {
          segments: hit.segments,
          source: hit.source,
          panelCount: allPanels.length,
          targetIds,
          bodyTimestampHits: hit.segments.length,
        };
      }
    }
  }

  if (!doc.body) {
    return { segments: [], source: 'none', panelCount: allPanels.length, targetIds, bodyTimestampHits: 0 };
  }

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
  return {
    segments: [],
    source: 'none',
    panelCount: allPanels.length,
    targetIds,
    bodyTimestampHits: collectTimestampHits(doc.body, true).length,
  };
}

export function scrapeYoutubeTranscriptDocument(doc: Document): TimedSegment[] {
  return scrapeYoutubeTranscriptDocumentWithDiag(doc).segments;
}

function fillSegmentDurations(segments: TimedSegment[]): TimedSegment[] {
  for (let i = 0; i < segments.length; i++) {
    const next = segments[i + 1];
    segments[i]!.durationMs = next ? Math.max(400, next.startMs - segments[i]!.startMs) : 4500;
  }
  return segments;
}
