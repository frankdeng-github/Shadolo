import type { CaptionTrackInfo, TimedSegment } from './types';

export interface NetflixTrackCandidate {
  trackId: string;
  languageCode: string;
  name: string;
  isClosedCaption: boolean;
  isForcedNarrative: boolean;
  profile: string;
  urls: string[];
}

export interface NetflixCapturedManifest {
  movieId: string;
  tracks: NetflixTrackCandidate[];
  capturedAt: number;
}

const PREFERRED_TEXT_PROFILES = [
  'dfxp-ls-sdh',
  'imsc1.1',
  'simplesdh',
  'webvtt-lssdh-ios8',
] as const;

const IMAGE_PROFILE_RE = /(?:^|[-_])(?:cmisc|bif|image|png|jpeg|jpg)(?:$|[-_])/i;
const CJK_CHAR_RE = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const CJK_PUNCT_END_RE = /[。！？、，；：「」『』（）【】…—]$/;

/**
 * Extract the numeric Netflix movie/episode ID from a `/watch/<id>` URL.
 */
export function extractNetflixMovieId(url: string): string {
  const match = url.match(/\/watch\/(\d+)/i);
  return match?.[1] ?? '';
}

/**
 * Strip volatile tracking parameters (`trackId`, `tctx`, etc.) from a Netflix watch URL
 * so IndexedDB session progress resumes reliably when reopening the same episode.
 */
export function canonicalizeNetflixWatchUrl(url: string, movieId?: string): string {
  const id = movieId || extractNetflixMovieId(url);
  if (!id) return url;
  try {
    const parsed = new URL(url);
    if (/(^|\.)netflix\.com$/i.test(parsed.hostname)) {
      return `${parsed.origin}/watch/${id}`;
    }
  } catch {
    // Fallback to canonical origin
  }
  return `https://www.netflix.com/watch/${id}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractUrlsFromDownloadable(dl: unknown): string[] {
  if (!isRecord(dl)) return [];
  if (dl.isImageBased === true) return [];

  const urls: string[] = [];
  const pushValid = (candidate: unknown) => {
    if (typeof candidate === 'string' && /^https?:\/\//i.test(candidate)) {
      if (!urls.includes(candidate)) urls.push(candidate);
    }
  };

  if (isRecord(dl.downloadUrls)) {
    for (const val of Object.values(dl.downloadUrls)) {
      pushValid(val);
    }
  }

  if (Array.isArray(dl.urls)) {
    for (const item of dl.urls) {
      if (typeof item === 'string') {
        pushValid(item);
      } else if (isRecord(item)) {
        pushValid(item.url);
      }
    }
  } else if (isRecord(dl.urls)) {
    for (const val of Object.values(dl.urls)) {
      if (typeof val === 'string') {
        pushValid(val);
      } else if (isRecord(val)) {
        pushValid(val.url);
      }
    }
  }

  return urls;
}

function pickDownloadableProfile(
  downloadables: Record<string, unknown>,
): { profile: string; urls: string[] } | null {
  for (const profile of PREFERRED_TEXT_PROFILES) {
    if (profile in downloadables) {
      const urls = extractUrlsFromDownloadable(downloadables[profile]);
      if (urls.length > 0) {
        return { profile, urls };
      }
    }
  }

  for (const [profile, dl] of Object.entries(downloadables)) {
    if (IMAGE_PROFILE_RE.test(profile)) continue;
    const urls = extractUrlsFromDownloadable(dl);
    if (urls.length > 0) {
      return { profile, urls };
    }
  }

  return null;
}

/**
 * Parse raw Netflix manifest track arrays (supporting both legacy `timedtexttracks`/`ttDownloadables`
 * and 2025–2026 Cadmium `textTracks`/`downloadables` shapes).
 */
export function extractTracksFromNetflixManifest(rawTracks: unknown[]): NetflixTrackCandidate[] {
  const regularTracks: NetflixTrackCandidate[] = [];
  const forcedTracks: NetflixTrackCandidate[] = [];
  const seenIds = new Set<string>();

  for (let idx = 0; idx < rawTracks.length; idx++) {
    const raw = rawTracks[idx];
    if (!isRecord(raw)) continue;
    if (raw.isNoneTrack === true || raw.isImageBased === true) continue;

    const downloadables = isRecord(raw.ttDownloadables)
      ? raw.ttDownloadables
      : isRecord(raw.downloadables)
        ? raw.downloadables
        : null;
    if (!downloadables) continue;

    const picked = pickDownloadableProfile(downloadables);
    if (!picked) continue;

    const langRaw =
      (typeof raw.language === 'string' && raw.language) ||
      (typeof raw.bcp47 === 'string' && raw.bcp47) ||
      (typeof raw.languageCode === 'string' && raw.languageCode) ||
      '';
    const languageCode = langRaw.trim();
    if (!languageCode) continue;

    const rawType = String(raw.rawTrackType ?? raw.trackType ?? '').toLowerCase();
    const isClosedCaption =
      rawType.includes('closedcaption') ||
      rawType.includes('cc') ||
      rawType.includes('sdh') ||
      raw.trackType === 'CLOSEDCAPTIONS';
    const isForcedNarrative =
      raw.isForcedNarrative === true || rawType.includes('forced');

    const rawName =
      (typeof raw.languageDescription === 'string' && raw.languageDescription.trim()) ||
      (typeof raw.displayName === 'string' && raw.displayName.trim()) ||
      languageCode;

    const hasCcBadge = /\[cc\]|\(cc\)|\bcc\b|sdh|closed caption|听障|字幕\(cc\)/i.test(rawName);
    const name = isClosedCaption && !hasCcBadge ? `${rawName} [CC]` : rawName;

    const rawId =
      (typeof raw.new_track_id === 'string' && raw.new_track_id.trim()) ||
      (typeof raw.id === 'string' && raw.id.trim()) ||
      `${languageCode}:${isClosedCaption ? 'cc' : 'sub'}:${idx}`;
    const trackId = seenIds.has(rawId) ? `${rawId}#${idx}` : rawId;
    seenIds.add(trackId);

    const candidate: NetflixTrackCandidate = {
      trackId,
      languageCode,
      name,
      isClosedCaption,
      isForcedNarrative,
      profile: picked.profile,
      urls: picked.urls,
    };

    if (isForcedNarrative) {
      forcedTracks.push(candidate);
    } else {
      regularTracks.push(candidate);
    }
  }

  return regularTracks.length > 0 ? regularTracks : forcedTracks;
}

/**
 * Inspect an arbitrary parsed JSON object from Netflix's `JSON.parse` pipeline
 * and extract manifest subtitle metadata when present.
 */
export function extractManifestFromParsedJson(data: unknown): NetflixCapturedManifest | null {
  if (!isRecord(data)) return null;

  const containers: Record<string, unknown>[] = [];
  if (isRecord(data.result)) containers.push(data.result);
  containers.push(data);

  for (const container of containers) {
    const movieIdRaw = container.movieId ?? container.videoId;
    const movieId =
      typeof movieIdRaw === 'number' && Number.isFinite(movieIdRaw)
        ? String(Math.trunc(movieIdRaw))
        : typeof movieIdRaw === 'string' && /^\d+$/.test(movieIdRaw.trim())
          ? movieIdRaw.trim()
          : '';
    if (!movieId) continue;

    const rawTracks = Array.isArray(container.timedtexttracks)
      ? container.timedtexttracks
      : Array.isArray(container.textTracks)
        ? container.textTracks
        : null;
    if (!rawTracks || rawTracks.length === 0) continue;

    const tracks = extractTracksFromNetflixManifest(rawTracks);
    if (tracks.length > 0) {
      return {
        movieId,
        tracks,
        capturedAt: Date.now(),
      };
    }
  }

  return null;
}

export function toPublicCaptionTracks(tracks: NetflixTrackCandidate[]): CaptionTrackInfo[] {
  return tracks.map((t) => ({
    languageCode: t.languageCode,
    name: t.name,
    trackId: t.trackId,
    isAutoGenerated: false,
  }));
}

export interface TrackSelectionHint {
  preferredTrackId?: string;
  preferredLang?: string;
  activeTrackId?: string;
  activeTrackLang?: string;
  activeTrackIsCc?: boolean;
}

function matchByLanguage(
  tracks: NetflixTrackCandidate[],
  lang: string,
  preferCc?: boolean,
): NetflixTrackCandidate | undefined {
  const norm = lang.trim().toLowerCase();
  if (!norm) return undefined;
  const base = norm.split('-')[0] ?? norm;

  const exactMatches = tracks.filter((t) => t.languageCode.toLowerCase() === norm);
  const pool =
    exactMatches.length > 0
      ? exactMatches
      : tracks.filter((t) => t.languageCode.toLowerCase().split('-')[0] === base);
  if (pool.length === 0) return undefined;

  if (preferCc !== undefined) {
    const ccMatch = pool.find((t) => t.isClosedCaption === preferCc);
    if (ccMatch) return ccMatch;
  }
  return pool.find((t) => !t.isClosedCaption) ?? pool[0];
}

/**
 * Select the best Netflix subtitle track:
 * 1. Explicit user selection (`preferredTrackId` / `preferredLang`)
 * 2. Track currently active in the Netflix player (`activeTrackId` / `activeTrackLang`)
 * 3. First non-forced, non-CC track, else first available track.
 */
export function pickBestNetflixTrack(
  tracks: NetflixTrackCandidate[],
  hint?: TrackSelectionHint,
): NetflixTrackCandidate | undefined {
  if (tracks.length === 0) return undefined;

  if (hint?.preferredTrackId) {
    const byId = tracks.find((t) => t.trackId === hint.preferredTrackId);
    if (byId) return byId;
  }

  if (hint?.preferredLang) {
    const byPrefLang = matchByLanguage(tracks, hint.preferredLang);
    if (byPrefLang) return byPrefLang;
  }

  if (hint?.activeTrackId) {
    const byActiveId = tracks.find((t) => t.trackId === hint.activeTrackId);
    if (byActiveId) return byActiveId;
  }

  if (hint?.activeTrackLang) {
    const byActiveLang = matchByLanguage(tracks, hint.activeTrackLang, hint.activeTrackIsCc);
    if (byActiveLang) return byActiveLang;
  }

  return tracks.find((t) => !t.isForcedNarrative && !t.isClosedCaption) ?? tracks[0];
}

function stripNsPrefix(name: string): string {
  const lower = name.toLowerCase();
  const idx = lower.lastIndexOf(':');
  return idx >= 0 ? lower.slice(idx + 1) : lower;
}

function getAttrByLocalName(el: Element, localName: string): string | null {
  const target = localName.toLowerCase();
  const attrs = el.attributes;
  if (!attrs) return null;
  for (let i = 0; i < attrs.length; i++) {
    const attr = attrs[i];
    if (!attr) continue;
    const rawName = attr.name || attr.localName || '';
    if (stripNsPrefix(rawName) === target) return attr.value;
  }
  return null;
}

/**
 * Convert any W3C TTML/DFXP time expression to integer milliseconds.
 * Supports ticks (`1281697500t`), offset (`12.5s`, `500ms`, `2m`, `1h`),
 * clock time (`HH:MM:SS.mmm`, `HH:MM:SS,mmm`), and frame time (`HH:MM:SS:FF`).
 */
export function parseTtmlTimeMs(
  raw: string | null | undefined,
  tickRate = 1,
  effectiveFrameRate = 24,
): number | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;

  // 1. Ticks (e.g. "1281697500t" with ttp:tickRate="10000000")
  if (/^\d+(?:\.\d+)?t$/i.test(s)) {
    const ticks = Number.parseFloat(s.slice(0, -1));
    const safeRate = tickRate > 0 ? tickRate : 1;
    return Number.isFinite(ticks) ? Math.round((ticks / safeRate) * 1000) : null;
  }

  // 2. Offset time with metric unit
  const metricMatch = s.match(/^(\d+(?:\.\d+)?)(ms|s|m|h)$/i);
  if (metricMatch?.[1] && metricMatch[2]) {
    const val = Number.parseFloat(metricMatch[1]);
    if (!Number.isFinite(val)) return null;
    const unit = metricMatch[2].toLowerCase();
    if (unit === 'ms') return Math.round(val);
    if (unit === 's') return Math.round(val * 1000);
    if (unit === 'm') return Math.round(val * 60_000);
    if (unit === 'h') return Math.round(val * 3_600_000);
  }

  // 3. Clock or frame time: HH:MM:SS(.mmm|,mmm|:FF) or MM:SS.mmm
  const clockMatch = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:([.,])(\d+)|:(\d+))?$/);
  if (clockMatch) {
    const hours = clockMatch[1] ? Number.parseInt(clockMatch[1], 10) : 0;
    const minutes = Number.parseInt(clockMatch[2]!, 10);
    const seconds = Number.parseInt(clockMatch[3]!, 10);
    let ms = 0;

    if (clockMatch[5]) {
      const frac = clockMatch[5].padEnd(3, '0').slice(0, 3);
      ms = Number.parseInt(frac, 10);
    } else if (clockMatch[6]) {
      const frames = Number.parseInt(clockMatch[6], 10);
      const fps = effectiveFrameRate > 0 ? effectiveFrameRate : 24;
      ms = Math.round((frames / fps) * 1000);
    }

    return hours * 3_600_000 + minutes * 60_000 + seconds * 1000 + ms;
  }

  return null;
}

function normalizeSubtitleLines(raw: string): string {
  const lines = raw
    .replace(/\u200B|\uFEFF/g, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/^\s*[-–—]\s+/, '').replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);

  if (lines.length === 0) return '';
  if (lines.length === 1) return lines[0]!;

  let joined = lines[0]!;
  for (let i = 1; i < lines.length; i++) {
    const next = lines[i]!;
    const prevLast = joined.slice(-1);
    const nextFirst = next.slice(0, 1);
    const bothCjk =
      (CJK_CHAR_RE.test(prevLast) || CJK_PUNCT_END_RE.test(joined)) &&
      CJK_CHAR_RE.test(nextFirst);
    joined += (bothCjk ? '' : ' ') + next;
  }
  return joined.replace(/\s+/g, ' ').trim();
}

function extractTtmlNodeText(node: Node): string {
  if (node.nodeType === 3) {
    return node.nodeValue ?? '';
  }
  if (node.nodeType !== 1) return '';

  const el = node as Element;
  const tag = stripNsPrefix(el.tagName || el.localName || '');

  if (tag === 'br') return '\n';
  if (tag === 'rt' || tag === 'rp') return '';

  const rubyRole = (getAttrByLocalName(el, 'ruby') ?? '').toLowerCase();
  if (rubyRole === 'text' || rubyRole === 'textcontainer' || rubyRole === 'delimiter') {
    return '';
  }

  let out = '';
  for (let child = el.firstChild; child; child = child.nextSibling) {
    out += extractTtmlNodeText(child);
  }
  return out;
}

function finalizeSegments(raw: TimedSegment[]): TimedSegment[] {
  raw.sort((a, b) => a.startMs - b.startMs || a.durationMs - b.durationMs);

  const deduped: TimedSegment[] = [];
  for (const seg of raw) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.startMs === seg.startMs && prev.text === seg.text) {
      if (seg.durationMs > prev.durationMs) {
        prev.durationMs = seg.durationMs;
      }
      continue;
    }
    deduped.push(seg);
  }
  return deduped;
}

/**
 * Parse Netflix TTML / DFXP / IMSC1.1 XML subtitles into millisecond-accurate `TimedSegment[]`.
 */
export function parseNetflixTtml(xml: string): TimedSegment[] {
  const trimmed = xml.replace(/^\uFEFF/, '').trim();
  if (!trimmed || !trimmed.includes('<')) return [];

  const parser = new DOMParser();
  const doc = parser.parseFromString(trimmed, 'text/xml');
  if (doc.querySelector('parsererror')) {
    return [];
  }

  const root = doc.documentElement;
  const tickRateRaw = root ? getAttrByLocalName(root, 'tickRate') : null;
  const frameRateRaw = root ? getAttrByLocalName(root, 'frameRate') : null;
  const frameMultRaw = root ? getAttrByLocalName(root, 'frameRateMultiplier') : null;

  const tickRate = tickRateRaw ? Number.parseFloat(tickRateRaw) : 1;
  let effectiveFrameRate = frameRateRaw ? Number.parseFloat(frameRateRaw) : 24;
  if (!Number.isFinite(effectiveFrameRate) || effectiveFrameRate <= 0) {
    effectiveFrameRate = 24;
  }
  if (frameMultRaw) {
    const parts = frameMultRaw.trim().split(/\s+/).map(Number);
    if (parts.length === 2 && parts[0]! > 0 && parts[1]! > 0) {
      effectiveFrameRate = effectiveFrameRate * (parts[0]! / parts[1]!);
    }
  }

  const paragraphs = Array.from(doc.getElementsByTagName('*')).filter(
    (el) => stripNsPrefix(el.tagName || el.localName || '') === 'p',
  );
  const segments: TimedSegment[] = [];

  for (const p of paragraphs) {
    const beginMs = parseTtmlTimeMs(p.getAttribute('begin'), tickRate, effectiveFrameRate);
    if (beginMs === null) continue;

    let endMs = parseTtmlTimeMs(p.getAttribute('end'), tickRate, effectiveFrameRate);
    if (endMs === null) {
      const durMs = parseTtmlTimeMs(p.getAttribute('dur'), tickRate, effectiveFrameRate);
      endMs = durMs !== null ? beginMs + durMs : beginMs + 2500;
    }

    const text = normalizeSubtitleLines(extractTtmlNodeText(p));
    if (!text) continue;

    segments.push({
      text,
      startMs: Math.max(0, beginMs),
      durationMs: Math.max(200, endMs - beginMs),
    });
  }

  return finalizeSegments(segments);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));
}

/**
 * Parse Netflix WebVTT subtitles (`webvtt-lssdh-ios8`) into `TimedSegment[]`.
 */
export function parseNetflixWebVtt(vtt: string): TimedSegment[] {
  const cleaned = vtt.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const blocks = cleaned.split(/\n{2,}/);
  const segments: TimedSegment[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    const tsIdx = lines.findIndex((l) => l.includes('-->'));
    if (tsIdx < 0) continue;

    const tsLine = lines[tsIdx]!;
    const match = tsLine.match(
      /(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})/,
    );
    if (!match?.[1] || !match[2]) continue;

    const startMs = parseTtmlTimeMs(match[1]);
    const endMs = parseTtmlTimeMs(match[2]);
    if (startMs === null || endMs === null) continue;

    const rawBody = lines.slice(tsIdx + 1).join('\n');
    // Strip ruby furigana (<rt>/<rp>) BEFORE stripping remaining VTT styling tags
    const withoutRuby = rawBody
      .replace(/<rt\b[^>]*>[\s\S]*?<\/rt>/gi, '')
      .replace(/<rp\b[^>]*>[\s\S]*?<\/rp>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '');

    const text = normalizeSubtitleLines(decodeHtmlEntities(withoutRuby));
    if (!text) continue;

    segments.push({
      text,
      startMs: Math.max(0, startMs),
      durationMs: Math.max(200, endMs - startMs),
    });
  }

  return finalizeSegments(segments);
}

/**
 * Auto-detect Netflix subtitle format (WebVTT vs TTML/DFXP/IMSC1.1 XML) and parse into segments.
 */
export function parseNetflixSubtitlePayload(raw: string): TimedSegment[] {
  const trimmed = raw.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  if (
    /^WEBVTT\b/i.test(trimmed) ||
    (!trimmed.startsWith('<') && /\d{1,2}:\d{2}[.,]\d{1,3}\s*-->/.test(trimmed))
  ) {
    return parseNetflixWebVtt(trimmed);
  }
  return parseNetflixTtml(trimmed);
}
