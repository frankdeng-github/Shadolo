import {
  extractManifestFromParsedJson,
  extractNetflixMovieId,
  type NetflixCapturedManifest,
} from '../core/netflix-subtitles';
import { logIgnoredError } from '../core/log';

interface NetflixActiveTrack {
  bcp47?: string;
  language?: string;
  trackId?: string;
  new_track_id?: string;
  rawTrackType?: string;
  trackType?: string;
  isNoneTrack?: boolean;
}

export interface NetflixPlayerApi {
  seek?: (positionMs: number) => void;
  play?: () => void;
  pause?: () => void;
  getCurrentTime?: () => number;
  getDuration?: () => number;
  isPaused?: () => boolean;
  getMovieId?: () => number | string;
  setPlaybackRate?: (rate: number) => void;
  getPlaybackRate?: () => number;
  getTimedTextTrack?: () => NetflixActiveTrack | null;
  isAdBreak?: () => boolean;
  getAdState?: () => unknown;
}

interface SniffedSubtitleEntry {
  raw: string;
  url: string;
  capturedAt: number;
}

export interface ShadoloNetflixSharedState {
  manifests: Map<string, NetflixCapturedManifest>;
  sniffedPayloads: Map<string, SniffedSubtitleEntry>;
  jsonHooked: boolean;
  xhrHooked: boolean;
  requestHandler?: (event: Event) => void;
  popstateHandler?: () => void;
}

const MAX_MANIFEST_CACHE = 20;
const MAX_SNIFF_CACHE = 10;
const MAX_SNIFF_BYTES = 4 * 1024 * 1024;

export function getSharedState(): ShadoloNetflixSharedState {
  const win = window as unknown as { __SHADOLO_NF_STATE__?: ShadoloNetflixSharedState };
  if (!win.__SHADOLO_NF_STATE__) {
    win.__SHADOLO_NF_STATE__ = {
      manifests: new Map(),
      sniffedPayloads: new Map(),
      jsonHooked: false,
      xhrHooked: false,
    };
  }
  return win.__SHADOLO_NF_STATE__;
}

function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V, limit: number): void {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function inspectXhrSubtitlePayload(
  xhr: XMLHttpRequest,
  reqUrl: string,
  shared: ShadoloNetflixSharedState,
): void {
  try {
    if (xhr.responseType !== '' && xhr.responseType !== 'text') return;
    const text = xhr.responseText;
    if (!text || text.length < 40 || text.length > MAX_SNIFF_BYTES) return;
    const head = text.slice(0, 200).trimStart();
    const isSub = head.startsWith('<?xml') || head.startsWith('<tt') || head.startsWith('WEBVTT');
    if (!isSub) return;

    const movieId = extractNetflixMovieId(location.href);
    if (movieId) {
      setBoundedMap(
        shared.sniffedPayloads,
        movieId,
        { raw: text, url: reqUrl, capturedAt: Date.now() },
        MAX_SNIFF_CACHE,
      );
    }
  } catch (err) {
    logIgnoredError('netflix-bridge:xhr-sniff', err);
  }
}

function installJsonParseHook(shared: ShadoloNetflixSharedState): void {
  if (shared.jsonHooked) return;
  shared.jsonHooked = true;
  const origParse = JSON.parse;
  JSON.parse = function shadoloJsonParse(
    text: string,
    reviver?: (this: unknown, key: string, value: unknown) => unknown,
  ) {
    const parsed = origParse.call(this, text, reviver);
    if (parsed && typeof parsed === 'object') {
      try {
        const manifest = extractManifestFromParsedJson(parsed);
        if (manifest) {
          setBoundedMap(shared.manifests, manifest.movieId, manifest, MAX_MANIFEST_CACHE);
        }
      } catch (err) {
        logIgnoredError('netflix-bridge:json-parse', err);
      }
    }
    return parsed;
  };
}

function installXhrSniffHook(shared: ShadoloNetflixSharedState): void {
  if (shared.xhrHooked || typeof XMLHttpRequest === 'undefined') return;
  shared.xhrHooked = true;
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function shadoloXhrOpen(
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    try {
      (this as XMLHttpRequest & { __shadoloUrl?: string }).__shadoloUrl =
        typeof url === 'string' ? url : url.toString();
    } catch (err) {
      logIgnoredError('netflix-bridge:xhr-open', err);
    }
    return origOpen.apply(this, [method, url, ...rest] as Parameters<typeof origOpen>);
  };

  XMLHttpRequest.prototype.send = function shadoloXhrSend(body?: Document | XMLHttpRequestBodyInit | null) {
    try {
      const xhr = this as XMLHttpRequest & { __shadoloUrl?: string; __shadoloBound?: boolean };
      const reqUrl = xhr.__shadoloUrl ?? '';
      if (/nflxvideo\.net|[?&]o=/i.test(reqUrl) && !xhr.__shadoloBound) {
        xhr.__shadoloBound = true;
        xhr.addEventListener('load', () => inspectXhrSubtitlePayload(xhr, reqUrl, shared));
      }
    } catch (err) {
      logIgnoredError('netflix-bridge:xhr-send', err);
    }
    return origSend.call(this, body);
  };
}

export function installReadOnlyHooks(shared: ShadoloNetflixSharedState): void {
  installJsonParseHook(shared);
  installXhrSniffHook(shared);
}

export function getVideoElement(): HTMLVideoElement | null {
  return document.querySelector<HTMLVideoElement>('video');
}

export function getNetflixPlayer(movieIdHint?: string): NetflixPlayerApi | null {
  try {
    const nf = (
      window as unknown as {
        netflix?: {
          appContext?: {
            state?: {
              playerApp?: {
                getAPI?: () => {
                  videoPlayer?: {
                    getAllPlayerSessionIds?: () => string[];
                    getVideoPlayerBySessionId?: (id: string) => NetflixPlayerApi | null;
                  };
                };
              };
            };
          };
        };
      }
    ).netflix;

    const vp = nf?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer;
    const ids = vp?.getAllPlayerSessionIds?.() ?? [];
    if (!vp || ids.length === 0) return null;

    const targetMovieId = movieIdHint || extractNetflixMovieId(location.href);
    if (targetMovieId) {
      for (const id of ids) {
        const candidate = vp.getVideoPlayerBySessionId?.(id);
        if (candidate && String(candidate.getMovieId?.() ?? '') === targetMovieId) {
          return candidate;
        }
      }
    }

    const watchId = ids.find((id) => id.startsWith('watch-')) ?? ids[0];
    return watchId ? (vp.getVideoPlayerBySessionId?.(watchId) ?? null) : null;
  } catch (err) {
    logIgnoredError('netflix-bridge:get-player', err);
    return null;
  }
}

export function isNetflixAdPlaying(player: NetflixPlayerApi | null): boolean {
  try {
    if (typeof player?.isAdBreak === 'function' && player.isAdBreak()) return true;
    const adState = player?.getAdState?.();
    if (typeof adState === 'string' && /playing|break|ad/i.test(adState) && !/none|idle|end/i.test(adState)) {
      return true;
    }
  } catch (err) {
    logIgnoredError('netflix-bridge:ad-state', err);
  }
  return Boolean(
    document.querySelector(
      '[data-uia="ads-info-container"], [data-uia="ad-badge"], .watch-video--ads-playing',
    ),
  );
}

export function getNetflixTitle(movieId: string): string {
  const titleContainer = document.querySelector('[data-uia="video-title"]');
  if (titleContainer) {
    const parts: string[] = [];
    const heading = titleContainer.querySelector('h4')?.textContent?.trim();
    if (heading) parts.push(heading);
    const spans = Array.from(titleContainer.querySelectorAll('span'))
      .map((s) => s.textContent?.trim() ?? '')
      .filter((t) => Boolean(t) && t !== heading);
    if (spans.length > 0) parts.push(spans.join(' '));
    if (parts.length > 0) return parts.join(' · ');
    const raw = titleContainer.textContent?.replace(/\s+/g, ' ').trim();
    if (raw) return raw;
  }

  try {
    const metaMap = (
      window as unknown as {
        netflix?: {
          appContext?: {
            state?: {
              playerApp?: {
                getState?: () => {
                  videoPlayer?: {
                    videoMetadata?: Record<string, { _video?: { title?: string } }>;
                  };
                };
              };
            };
          };
        };
      }
    ).netflix?.appContext?.state?.playerApp?.getState?.()?.videoPlayer?.videoMetadata;
    const metaTitle = metaMap?.[movieId]?._video?.title?.trim();
    if (metaTitle) return metaTitle;
  } catch (err) {
    logIgnoredError('netflix-bridge:meta-title', err);
  }

  const docTitle = document.title.replace(/\s*[-|]\s*Netflix$/i, '').trim();
  if (docTitle && !/^netflix$/i.test(docTitle)) return docTitle;
  return `Netflix #${movieId}`;
}

export function applyPlaybackRate(
  player: NetflixPlayerApi | null,
  video: HTMLVideoElement | null,
  rate: number,
): void {
  if (player?.setPlaybackRate) {
    try {
      player.setPlaybackRate(rate);
    } catch (err) {
      logIgnoredError('netflix-bridge:set-rate', err);
    }
  }
  if (video && Math.abs(video.playbackRate - rate) > 0.01) {
    video.playbackRate = rate;
  }
}

export function emitBridgeEvent(detail: Record<string, unknown>): void {
  window.dispatchEvent(new CustomEvent('shadolo-nf-event', { detail }));
}

export async function fetchSubtitleFromMirrors(urls: string[]): Promise<string | null> {
  for (const url of urls) {
    try {
      const resp = await fetch(url);
      if (!resp.ok) continue;
      const text = await resp.text();
      if (text.trim().length > 20) return text;
    } catch (err) {
      logIgnoredError('netflix-bridge:fetch-mirror', err);
    }
  }
  return null;
}

export function readActiveNetflixTrackInfo(player: NetflixPlayerApi | null): {
  activeTrackId: string;
  activeTrackLang: string;
  activeTrackIsCc?: boolean;
} {
  try {
    const currentTrack = player?.getTimedTextTrack?.();
    if (!currentTrack || currentTrack.isNoneTrack) {
      return { activeTrackId: '', activeTrackLang: '' };
    }
    const rawType = String(currentTrack.rawTrackType ?? currentTrack.trackType ?? '').toLowerCase();
    return {
      activeTrackId: currentTrack.new_track_id || currentTrack.trackId || '',
      activeTrackLang: currentTrack.bcp47 || currentTrack.language || '',
      activeTrackIsCc: rawType ? rawType.includes('closedcaption') || rawType.includes('cc') : undefined,
    };
  } catch (err) {
    logIgnoredError('netflix-bridge:active-track', err);
    return { activeTrackId: '', activeTrackLang: '' };
  }
}
