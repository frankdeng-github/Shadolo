import type { CaptionTrackInfo, TimedSegment } from '../core/types';
import { detectLanguageFromText } from '../core/segmentation';
import {
  scrapeYoutubeTranscriptDocumentWithDiag,
  type YoutubeScrapeDiagnostic,
} from '../core/youtube-dom';
import { logIgnoredError } from '../core/log';

interface BridgeRequestDetail {
  requestId: string;
  action: 'getYouTubeCaptions';
  preferredLang?: string;
}

interface RawCaptionTrack {
  languageCode?: string;
  name?: { simpleText?: string; runs?: Array<{ text?: string }> };
  baseUrl?: string;
  kind?: string;
}

interface Json3Event {
  tStartMs?: number;
  dDurationMs?: number;
  segs?: Array<{ utf8?: string; tOffsetMs?: number }>;
}

const LOCALIZED_TRANSCRIPT_KEYWORDS = [
  'show transcript',
  'transcript',
  '转写文稿',
  '内容转写',
  '显示转写',
  '文字起こし',
  '스크립트',
  'transcripción',
  'transcription',
  'transkript',
  'расшифровка',
];

export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  world: 'MAIN',
  runAt: 'document_idle',
  main() {
    const win = window as unknown as {
      __SHADOLO_YT_BRIDGE_HANDLER__?: (event: Event) => void;
      __SHADOLO_YT_PING_HANDLER__?: (event: Event) => void;
    };
    if (win.__SHADOLO_YT_BRIDGE_HANDLER__) {
      window.removeEventListener('shadolo-yt-request', win.__SHADOLO_YT_BRIDGE_HANDLER__);
    }
    if (win.__SHADOLO_YT_PING_HANDLER__) {
      window.removeEventListener('shadolo-yt-ping', win.__SHADOLO_YT_PING_HANDLER__);
    }

    const pingHandler = (event: Event) => {
      const pingId = (event as CustomEvent<{ pingId?: string }>).detail?.pingId;
      if (pingId) {
        window.dispatchEvent(new CustomEvent('shadolo-yt-pong', { detail: { pingId } }));
      }
    };

    const handler = async (event: Event) => {
      const customEvent = event as CustomEvent<BridgeRequestDetail>;
      const { requestId, action, preferredLang } = customEvent.detail || {};
      if (!requestId) return;

      try {
        if (action !== 'getYouTubeCaptions') {
          throw new Error(`Unsupported action: ${action}`);
        }
        const result = await extractYouTubeCaptions(preferredLang);
        window.dispatchEvent(
          new CustomEvent('shadolo-yt-response', {
            detail: { requestId, result },
          }),
        );
      } catch (err) {
        window.dispatchEvent(
          new CustomEvent('shadolo-yt-response', {
            detail: {
              requestId,
              error: err instanceof Error ? err.message : String(err),
            },
          }),
        );
      }
    };

    win.__SHADOLO_YT_PING_HANDLER__ = pingHandler;
    win.__SHADOLO_YT_BRIDGE_HANDLER__ = handler;
    window.addEventListener('shadolo-yt-ping', pingHandler);
    window.addEventListener('shadolo-yt-request', handler);
  },
});

function getCurrentVideoId(): string {
  const url = new URL(location.href);
  return url.searchParams.get('v') || '';
}

function getTrackLabel(raw: RawCaptionTrack): string {
  if (raw.name?.simpleText) return raw.name.simpleText;
  if (raw.name?.runs) return raw.name.runs.map((r) => r.text ?? '').join('').trim();
  return raw.languageCode || 'Unknown';
}

function getPlayerApi() {
  return document.getElementById('movie_player') as
    | (HTMLElement & {
        getPlayerResponse?: () => {
          videoDetails?: { videoId?: string };
          captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: RawCaptionTrack[] } };
        };
        getOption?: (module: string, option: string) => unknown;
      })
    | null;
}

function readPlayerResponseFromDom(videoId: string): {
  captionTracks: RawCaptionTrack[];
} | null {
  const w = window as unknown as {
    ytInitialPlayerResponse?: {
      videoDetails?: { videoId?: string };
      captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: RawCaptionTrack[] } };
    };
  };

  const liveResp = getPlayerApi()?.getPlayerResponse?.();
  if (liveResp?.videoDetails?.videoId === videoId) {
    const tracks = liveResp.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (tracks && tracks.length > 0) return { captionTracks: tracks };
  }

  if (w.ytInitialPlayerResponse?.videoDetails?.videoId === videoId) {
    const tracks =
      w.ytInitialPlayerResponse.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (tracks && tracks.length > 0) return { captionTracks: tracks };
  }

  return null;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 3500,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPlayerResponseViaWatchHtml(
  videoId: string,
): Promise<{ captionTracks: RawCaptionTrack[] } | null> {
  try {
    const resp = await fetchWithTimeout(
      `/watch?v=${encodeURIComponent(videoId)}`,
      { credentials: 'same-origin' },
      3500,
    );
    if (!resp.ok) return null;
    const html = await resp.text();
    const match = html.match(/"captionTracks"\s*:\s*(\[[\s\S]*?\])\s*,\s*"audioTracks"/);
    if (!match?.[1]) return null;
    const tracks = JSON.parse(match[1]) as RawCaptionTrack[];
    return tracks.length > 0 ? { captionTracks: tracks } : null;
  } catch {
    return null;
  }
}

function pickBestTrack(
  tracks: CaptionTrackInfo[],
  preferredLang?: string,
): CaptionTrackInfo | undefined {
  if (tracks.length === 0) return undefined;
  if (preferredLang) {
    const exact = tracks.find(
      (t) => t.languageCode.toLowerCase() === preferredLang.toLowerCase(),
    );
    if (exact) return exact;
    const base = preferredLang.toLowerCase().split('-')[0] ?? '';
    const prefix = tracks.find((t) => t.languageCode.toLowerCase().startsWith(base));
    if (prefix) return prefix;
  }
  return tracks.find((t) => !t.isAutoGenerated) ?? tracks[0];
}

function parseJson3(raw: string): TimedSegment[] {
  const parsed = JSON.parse(raw) as { events?: Json3Event[] };
  const events = parsed.events ?? [];
  const segments: TimedSegment[] = [];

  for (const ev of events) {
    if (!ev.segs || ev.segs.length === 0) continue;
    const startMs = ev.tStartMs ?? 0;
    const durationMs = ev.dDurationMs ?? 0;
    const fullText = ev.segs.map((s) => s.utf8 ?? '').join('').replace(/\n/g, ' ').trim();
    if (!fullText) continue;

    const words: Array<{ word: string; offsetMs: number }> = [];
    for (const seg of ev.segs) {
      const piece = (seg.utf8 ?? '').replace(/\n/g, ' ').trim();
      if (!piece) continue;
      words.push({
        word: piece,
        offsetMs: seg.tOffsetMs ?? 0,
      });
    }

    segments.push({
      text: fullText,
      startMs,
      durationMs,
      words: words.length > 1 ? words : undefined,
    });
  }

  return segments;
}

async function tryFetchJson3Segments(rawUrl: string, context: string): Promise<TimedSegment[]> {
  try {
    const json3Url = rawUrl.includes('fmt=')
      ? rawUrl.replace(/fmt=[^&]+/, 'fmt=json3')
      : `${rawUrl}&fmt=json3`;
    const resp = await fetchWithTimeout(json3Url, { credentials: 'same-origin' }, 3500);
    if (!resp.ok) return [];
    const text = await resp.text();
    return text.trim().startsWith('{') ? parseJson3(text) : [];
  } catch (err) {
    logIgnoredError(context, err);
    return [];
  }
}

async function extractYouTubeCaptions(preferredLang?: string): Promise<{
  videoId: string;
  tracks: CaptionTrackInfo[];
  activeTrackLang: string;
  segments: TimedSegment[];
}> {
  const videoId = getCurrentVideoId();
  if (!videoId) throw new Error('Open a YouTube video watch page first.');

  const playerData =
    readPlayerResponseFromDom(videoId) ?? (await fetchPlayerResponseViaWatchHtml(videoId));

  const tracksWithUrl: CaptionTrackInfo[] = (playerData?.captionTracks ?? [])
    .filter((t) => Boolean(t.baseUrl && t.languageCode))
    .map((t) => ({
      languageCode: t.languageCode!,
      name: getTrackLabel(t),
      baseUrl: t.baseUrl,
      isAutoGenerated: t.kind === 'asr',
    }));
  const publicTracks = tracksWithUrl.map(({ baseUrl: _omit, ...rest }) => rest);

  // Path 0: Reuse YouTube player's live signed timedtext URL
  const perfTimedText = findLiveTimedTextUrlFromPerformance(videoId, preferredLang);
  if (perfTimedText) {
    const segments = await tryFetchJson3Segments(perfTimedText, 'youtube-bridge:perf-json3');
    if (segments.length > 0) {
      const sample = segments.slice(0, 20).map((s) => s.text).join(' ');
      const detectedLang = detectLanguageFromText(sample, preferredLang || 'en-US');
      return {
        videoId,
        tracks:
          publicTracks.length > 0
            ? publicTracks
            : [{ languageCode: detectedLang, name: 'Captions', isAutoGenerated: false }],
        activeTrackLang: detectedLang,
        segments,
      };
    }
  }

  // Path 1: Millisecond-accurate json3 API
  const selected = pickBestTrack(tracksWithUrl, preferredLang);
  if (selected?.baseUrl) {
    const segments = await tryFetchJson3Segments(selected.baseUrl, 'youtube-bridge:track-json3');
    if (segments.length > 0) {
      return { videoId, tracks: publicTracks, activeTrackLang: selected.languageCode, segments };
    }
  }

  // Path 2: Linear O(N) DOM transcript scraper
  const { segments: domSegments, diag } = await scrapeTranscriptDomWithAutoOpen();
  if (domSegments.length > 0) {
    const sample = domSegments.slice(0, 20).map((s) => s.text).join(' ');
    const activePlayerTrack = getPlayerApi()?.getOption?.('captions', 'track') as
      | { languageCode?: string }
      | undefined;
    const detectedLang = detectLanguageFromText(
      sample,
      activePlayerTrack?.languageCode || selected?.languageCode || 'en-US',
    );
    return {
      videoId,
      tracks:
        publicTracks.length > 0
          ? publicTracks
          : [{ languageCode: detectedLang, name: 'Transcript', isAutoGenerated: false }],
      activeTrackLang: detectedLang,
      segments: domSegments,
    };
  }

  const diagSummary = diag
    ? ` [panels=${diag.panelCount}, tsHits=${diag.bodyTimestampHits}, tracks=${publicTracks.length}, ids=${diag.targetIds.join('|')}]`
    : '';
  throw new Error(
    `No captions or transcript found for this YouTube video.${diagSummary} Try turning on CC or opening "Show transcript / 转写文稿" and refreshing the tab once.`,
  );
}

function findLiveTimedTextUrlFromPerformance(
  videoId: string,
  preferredLang?: string,
): string | null {
  try {
    const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const matches = entries
      .map((e) => e.name)
      .filter((u) => u.includes('/api/timedtext') && u.includes(`v=${videoId}`))
      .reverse();
    if (matches.length === 0) return null;
    if (preferredLang) {
      const base = preferredLang.toLowerCase().split('-')[0] ?? '';
      const langMatch = matches.find(
        (u) =>
          u.toLowerCase().includes(`lang=${preferredLang.toLowerCase()}`) ||
          u.toLowerCase().includes(`lang=${base}`),
      );
      if (langMatch) return langMatch;
    }
    return matches[0] ?? null;
  } catch {
    return null;
  }
}

async function openTranscriptPanelIfNeeded(): Promise<boolean> {
  // Method 1: Direct description transcript button (language-independent)
  const directDescBtn = document.querySelector<HTMLButtonElement>(
    'ytd-video-description-transcript-section-renderer button',
  );
  if (directDescBtn) {
    directDescBtn.click();
    return true;
  }

  // Method 2: Expand collapsed description to reveal the transcript button
  const expandBtn = document.querySelector<HTMLElement>(
    'tp-yt-paper-button#expand, #description-inline-expander #expand',
  );
  if (expandBtn) {
    expandBtn.click();
    await new Promise((r) => setTimeout(r, 350));
    const revealedBtn = document.querySelector<HTMLButtonElement>(
      'ytd-video-description-transcript-section-renderer button',
    );
    if (revealedBtn) {
      revealedBtn.click();
      return true;
    }
  }

  // Method 3: Expand known transcript engagement panel directly
  const panels = document.querySelectorAll<HTMLElement>('ytd-engagement-panel-section-list-renderer');
  for (const panel of panels) {
    const targetId = (panel.getAttribute('target-id') ?? '').toLowerCase();
    const title = (panel.querySelector('#title')?.textContent ?? '').toLowerCase();
    if (
      targetId.includes('transcript') ||
      targetId.includes('timeline') ||
      LOCALIZED_TRANSCRIPT_KEYWORDS.some((kw) => title.includes(kw))
    ) {
      panel.setAttribute('visibility', 'ENGAGEMENT_PANEL_VISIBILITY_EXPANDED');
      panel.style.display = '';
      return true;
    }
  }

  // Method 4: Scan buttons for localized transcript labels (EN / ZH 转写文稿 / JA / KO / EU)
  const buttons = document.querySelectorAll<HTMLButtonElement>('button, yt-button-shape button');
  for (const btn of buttons) {
    const label = `${btn.textContent ?? ''} ${btn.getAttribute('aria-label') ?? ''}`.toLowerCase();
    if (LOCALIZED_TRANSCRIPT_KEYWORDS.some((kw) => label.includes(kw))) {
      btn.click();
      return true;
    }
  }

  return false;
}

async function scrapeTranscriptDomWithAutoOpen(): Promise<{
  segments: TimedSegment[];
  openedByUs: boolean;
  diag: YoutubeScrapeDiagnostic;
}> {
  // If user already has the transcript panel (`转写文稿`) open, scrape instantaneously with zero clicks!
  let diag = scrapeYoutubeTranscriptDocumentWithDiag(document);
  if (diag.segments.length > 0) {
    return { segments: diag.segments, openedByUs: false, diag };
  }

  const opened = await openTranscriptPanelIfNeeded();
  if (!opened) return { segments: [], openedByUs: false, diag };

  const deadline = Date.now() + 7000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    diag = scrapeYoutubeTranscriptDocumentWithDiag(document);
    if (diag.segments.length > 0) {
      return { segments: diag.segments, openedByUs: true, diag };
    }
  }
  return { segments: [], openedByUs: true, diag };
}
