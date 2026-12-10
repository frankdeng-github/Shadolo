import type { CaptionTrackInfo, TimedSegment } from '../core/types';
import { detectLanguageFromText } from '../core/segmentation';
import {
  canonicalizeNetflixWatchUrl,
  extractManifestFromParsedJson,
  extractNetflixMovieId,
  parseNetflixSubtitlePayload,
  pickBestNetflixTrack,
  toPublicCaptionTracks,
  type NetflixCapturedManifest,
} from '../core/netflix-subtitles';

interface NetflixBridgeRequest {
  requestId: string;
  action: 'getNetflixCaptions' | 'playSegment' | 'pause' | 'setRate';
  preferredLang?: string;
  preferredTrackId?: string;
  startMs?: number;
  endMs?: number;
  rate?: number;
}

interface NetflixActiveTrack {
  bcp47?: string;
  language?: string;
  trackId?: string;
  new_track_id?: string;
  rawTrackType?: string;
  trackType?: string;
  isNoneTrack?: boolean;
}

interface NetflixPlayerApi {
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

interface ShadoloNetflixSharedState {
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

function getSharedState(): ShadoloNetflixSharedState {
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

function installReadOnlyHooks(shared: ShadoloNetflixSharedState): void {
  // 1. Read-only JSON.parse interceptor (zero mutation of Netflix's outgoing requests)
  if (!shared.jsonHooked) {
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
        } catch {
          // Never interfere with Netflix's JSON parsing
        }
      }
      return parsed;
    };
  }

  // 2. Passive read-only XMLHttpRequest subtitle response sniffer (fallback if manifest shape shifts)
  if (!shared.xhrHooked && typeof XMLHttpRequest !== 'undefined') {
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
      } catch {
        // Ignore
      }
      return origOpen.apply(this, [method, url, ...rest] as Parameters<typeof origOpen>);
    };

    XMLHttpRequest.prototype.send = function shadoloXhrSend(body?: Document | XMLHttpRequestBodyInit | null) {
      try {
        const xhr = this as XMLHttpRequest & { __shadoloUrl?: string; __shadoloBound?: boolean };
        const reqUrl = xhr.__shadoloUrl ?? '';
        const isCandidate = /nflxvideo\.net|[?&]o=/i.test(reqUrl);
        if (isCandidate && !xhr.__shadoloBound) {
          xhr.__shadoloBound = true;
          xhr.addEventListener('load', () => {
            try {
              if (xhr.responseType !== '' && xhr.responseType !== 'text') return;
              const text = xhr.responseText;
              if (!text || text.length < 40 || text.length > MAX_SNIFF_BYTES) return;
              const head = text.slice(0, 200).trimStart();
              if (
                head.startsWith('<?xml') ||
                head.startsWith('<tt') ||
                head.startsWith('WEBVTT')
              ) {
                const movieId = extractNetflixMovieId(location.href);
                if (movieId) {
                  setBoundedMap(
                    shared.sniffedPayloads,
                    movieId,
                    { raw: text, url: reqUrl, capturedAt: Date.now() },
                    MAX_SNIFF_CACHE,
                  );
                }
              }
            } catch {
              // Never interfere with XHR consumers
            }
          });
        }
      } catch {
        // Ignore
      }
      return origSend.call(this, body);
    };
  }
}

function getVideoElement(): HTMLVideoElement | null {
  return document.querySelector<HTMLVideoElement>('video');
}

function getNetflixPlayer(movieIdHint?: string): NetflixPlayerApi | null {
  try {
    const nf = (window as unknown as {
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
    }).netflix;

    const vp = nf?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer;
    if (!vp) return null;

    const ids = vp.getAllPlayerSessionIds?.() ?? [];
    if (ids.length === 0) return null;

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
    return watchId ? vp.getVideoPlayerBySessionId?.(watchId) ?? null : null;
  } catch {
    return null;
  }
}

function isNetflixAdPlaying(player: NetflixPlayerApi | null): boolean {
  try {
    if (typeof player?.isAdBreak === 'function' && player.isAdBreak()) {
      return true;
    }
    const adState = player?.getAdState?.();
    if (typeof adState === 'string' && /playing|break|ad/i.test(adState) && !/none|idle|end/i.test(adState)) {
      return true;
    }
  } catch {
    // Fallback to DOM indicators
  }
  return Boolean(
    document.querySelector(
      '[data-uia="ads-info-container"], [data-uia="ad-badge"], .watch-video--ads-playing',
    ),
  );
}

function getNetflixTitle(movieId: string): string {
  // 1. Live player title overlay (e.g. "Stranger Things · S1:E1 The Vanishing of Will Byers")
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

  // 2. Netflix internal metadata store
  try {
    const metaMap = (window as unknown as {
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
    }).netflix?.appContext?.state?.playerApp?.getState?.()?.videoPlayer?.videoMetadata;
    const metaTitle = metaMap?.[movieId]?._video?.title?.trim();
    if (metaTitle) return metaTitle;
  } catch {
    // Ignore
  }

  const docTitle = document.title.replace(/\s*[-|]\s*Netflix$/i, '').trim();
  if (docTitle && !/^netflix$/i.test(docTitle)) return docTitle;
  return `Netflix #${movieId}`;
}

function applyPlaybackRate(
  player: NetflixPlayerApi | null,
  video: HTMLVideoElement | null,
  rate: number,
): void {
  if (player?.setPlaybackRate) {
    try {
      player.setPlaybackRate(rate);
    } catch {
      // Fall back to HTMLVideoElement
    }
  }
  if (video && Math.abs(video.playbackRate - rate) > 0.01) {
    video.playbackRate = rate;
  }
}

function emitBridgeEvent(detail: Record<string, unknown>): void {
  window.dispatchEvent(new CustomEvent('shadolo-nf-event', { detail }));
}

async function fetchSubtitleFromMirrors(urls: string[]): Promise<string | null> {
  for (const url of urls) {
    try {
      const resp = await fetch(url);
      if (!resp.ok) continue;
      const text = await resp.text();
      if (text.trim().length > 20) return text;
    } catch {
      // Try next CDN mirror
    }
  }
  return null;
}

export default defineContentScript({
  matches: ['*://*.netflix.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    const shared = getSharedState();
    installReadOnlyHooks(shared);

    if (shared.requestHandler) {
      window.removeEventListener('shadolo-nf-request', shared.requestHandler);
    }
    if (shared.popstateHandler) {
      window.removeEventListener('popstate', shared.popstateHandler);
    }

    let watchStopFn: (() => void) | null = null;
    let internalSeeking = false;
    let lastAdPlaying = false;

    function stopWatchingSegment(): void {
      if (watchStopFn) {
        watchStopFn();
        watchStopFn = null;
      }
      internalSeeking = false;
    }

    function ensureManualSeekListener(): void {
      const video = getVideoElement();
      if (!video) return;
      const flagged = video as HTMLVideoElement & { __shadoloNfSeekBound?: boolean };
      if (flagged.__shadoloNfSeekBound) return;
      flagged.__shadoloNfSeekBound = true;
      video.addEventListener('seeked', () => {
        if (internalSeeking) return;
        const player = getNetflixPlayer();
        if (isNetflixAdPlaying(player)) return;
        const currentTimeMs =
          typeof player?.getCurrentTime === 'function'
            ? Math.round(player.getCurrentTime())
            : Math.round(video.currentTime * 1000);
        const paused =
          typeof player?.isPaused === 'function' ? player.isPaused() : video.paused;
        emitBridgeEvent({
          kind: 'userSeeked',
          currentTimeMs,
          paused,
        });
      });
    }

    function playNetflixSegment(startMs: number, endMs: number, rate: number): void {
      stopWatchingSegment();
      ensureManualSeekListener();

      const activeMovieId = extractNetflixMovieId(location.href);
      const player = getNetflixPlayer(activeMovieId);
      const video = getVideoElement();
      if (!player && !video) return;

      const safeStartMs = Math.max(0, Math.round(startMs));
      const safeEndMs = Math.max(safeStartMs + 250, Math.round(endMs));

      internalSeeking = true;
      let seekSettled = false;
      const seekStartedAt = performance.now();

      applyPlaybackRate(player, video, rate);

      if (typeof player?.seek === 'function') {
        player.seek(safeStartMs);
        if (typeof player.play === 'function') {
          player.play();
        } else if (video) {
          void video.play().catch(() => {});
        }
      } else if (video) {
        video.currentTime = safeStartMs / 1000;
        void video.play().catch(() => {});
      }

      let cancelled = false;
      let rafId = 0;
      let rvfcId = 0;

      const checkFrame = () => {
        if (cancelled) return;

        // Abort cleanly if user navigated to another episode or left /watch
        if (activeMovieId && extractNetflixMovieId(location.href) !== activeMovieId) {
          stopWatchingSegment();
          return;
        }

        const livePlayer = getNetflixPlayer(activeMovieId) ?? player;
        const liveVideo = getVideoElement() ?? video;

        const adNow = isNetflixAdPlaying(livePlayer);
        if (adNow !== lastAdPlaying) {
          lastAdPlaying = adNow;
          emitBridgeEvent({ kind: 'adState', isAdPlaying: adNow });
        }

        if (liveVideo?.seeking) {
          scheduleNext();
          return;
        }

        const nowMs =
          typeof livePlayer?.getCurrentTime === 'function'
            ? livePlayer.getCurrentTime()
            : liveVideo
              ? liveVideo.currentTime * 1000
              : 0;

        if (!seekSettled) {
          const elapsedSinceSeek = performance.now() - seekStartedAt;
          const withinTargetWindow =
            nowMs >= Math.max(0, safeStartMs - 650) && nowMs < safeEndMs - 60;
          if (withinTargetWindow || elapsedSinceSeek >= 1500) {
            seekSettled = true;
            internalSeeking = false;
            applyPlaybackRate(livePlayer, liveVideo, rate);
          } else {
            scheduleNext();
            return;
          }
        }

        const isPaused =
          typeof livePlayer?.isPaused === 'function'
            ? livePlayer.isPaused()
            : Boolean(liveVideo?.paused);

        if (!adNow && !isPaused && nowMs >= safeEndMs) {
          if (typeof livePlayer?.pause === 'function') {
            livePlayer.pause();
          } else {
            liveVideo?.pause();
          }
          stopWatchingSegment();
          emitBridgeEvent({
            kind: 'segmentEnded',
            startMs: safeStartMs,
            endMs: safeEndMs,
          });
          return;
        }

        scheduleNext();
      };

      const vWithRvfc = video as
        | (HTMLVideoElement & {
            requestVideoFrameCallback?: (cb: () => void) => number;
            cancelVideoFrameCallback?: (id: number) => void;
          })
        | null;

      const scheduleNext = () => {
        if (cancelled) return;
        if (vWithRvfc && typeof vWithRvfc.requestVideoFrameCallback === 'function') {
          rvfcId = vWithRvfc.requestVideoFrameCallback(checkFrame);
        } else {
          rafId = requestAnimationFrame(checkFrame);
        }
      };

      scheduleNext();
      watchStopFn = () => {
        cancelled = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (rvfcId && vWithRvfc && typeof vWithRvfc.cancelVideoFrameCallback === 'function') {
          vWithRvfc.cancelVideoFrameCallback(rvfcId);
        }
      };
    }

    async function extractNetflixCaptions(
      preferredLang?: string,
      preferredTrackId?: string,
    ): Promise<{
      videoId: string;
      sourceUrl: string;
      sourceTitle: string;
      tracks: CaptionTrackInfo[];
      activeTrackLang: string;
      activeTrackId: string;
      segments: TimedSegment[];
      currentTimeMs: number;
    }> {
      ensureManualSeekListener();

      const movieId = extractNetflixMovieId(location.href);
      if (!movieId) {
        throw new Error('Open a Netflix video watch page (/watch/...) first.');
      }

      const player = getNetflixPlayer(movieId);
      const video = getVideoElement();
      const currentTimeMs =
        typeof player?.getCurrentTime === 'function'
          ? Math.round(player.getCurrentTime())
          : video
            ? Math.round(video.currentTime * 1000)
            : 0;
      const sourceUrl = canonicalizeNetflixWatchUrl(location.href, movieId);
      const sourceTitle = getNetflixTitle(movieId);

      let activeTrackId = '';
      let activeTrackLang = '';
      let activeTrackIsCc: boolean | undefined;
      try {
        const currentTrack = player?.getTimedTextTrack?.();
        if (currentTrack && !currentTrack.isNoneTrack) {
          activeTrackId = currentTrack.new_track_id || currentTrack.trackId || '';
          activeTrackLang = currentTrack.bcp47 || currentTrack.language || '';
          const rawType = String(currentTrack.rawTrackType ?? currentTrack.trackType ?? '').toLowerCase();
          if (rawType) {
            activeTrackIsCc = rawType.includes('closedcaption') || rawType.includes('cc');
          }
        }
      } catch {
        // Ignore player track introspection errors
      }

      // Path 1: Captured manifest tracks + direct CDN fetch (TTML/DFXP/IMSC1.1 or WebVTT)
      const manifest = shared.manifests.get(movieId);
      if (manifest && manifest.tracks.length > 0) {
        const chosen = pickBestNetflixTrack(manifest.tracks, {
          preferredTrackId,
          preferredLang,
          activeTrackId,
          activeTrackLang,
          activeTrackIsCc,
        });
        if (chosen) {
          const rawSub = await fetchSubtitleFromMirrors(chosen.urls);
          if (rawSub) {
            const segments = parseNetflixSubtitlePayload(rawSub);
            if (segments.length > 0) {
              return {
                videoId: movieId,
                sourceUrl,
                sourceTitle,
                tracks: toPublicCaptionTracks(manifest.tracks),
                activeTrackLang: chosen.languageCode,
                activeTrackId: chosen.trackId,
                segments,
                currentTimeMs,
              };
            }
          }
        }
      }

      // Path 2: Passive XHR subtitle sniffer cache fallback
      const sniffed = shared.sniffedPayloads.get(movieId);
      if (sniffed) {
        const segments = parseNetflixSubtitlePayload(sniffed.raw);
        if (segments.length > 0) {
          const sample = segments.slice(0, 20).map((s) => s.text).join(' ');
          const detectedLang = detectLanguageFromText(
            sample,
            activeTrackLang || preferredLang || 'en-US',
          );
          const fallbackTrackId = activeTrackId || `${detectedLang}:sniffed`;
          return {
            videoId: movieId,
            sourceUrl,
            sourceTitle,
            tracks:
              manifest && manifest.tracks.length > 0
                ? toPublicCaptionTracks(manifest.tracks)
                : [
                    {
                      languageCode: detectedLang,
                      name: 'Subtitles',
                      trackId: fallbackTrackId,
                      isAutoGenerated: false,
                    },
                  ],
            activeTrackLang: detectedLang,
            activeTrackId: fallbackTrackId,
            segments,
            currentTimeMs,
          };
        }
      }

      const diag = `[movieId=${movieId}, manifest=${Boolean(manifest)}, tracks=${manifest?.tracks.length ?? 0}, player=${Boolean(player)}, sniffed=${Boolean(sniffed)}]`;
      if (manifest && manifest.tracks.length === 0) {
        throw new Error(
          `No text subtitle tracks available for this Netflix title (it may only provide image-based subtitles). ${diag}`,
        );
      }
      throw new Error(
        `Netflix subtitle manifest was not captured yet (tab may have opened before Shadolo loaded). Refresh this Netflix page once (F5) and click Load again. ${diag}`,
      );
    }

    const requestHandler = async (event: Event) => {
      const detail = (event as CustomEvent<NetflixBridgeRequest>).detail;
      if (!detail?.requestId) return;

      try {
        if (detail.action === 'getNetflixCaptions') {
          const result = await extractNetflixCaptions(detail.preferredLang, detail.preferredTrackId);
          window.dispatchEvent(
            new CustomEvent('shadolo-nf-response', {
              detail: { requestId: detail.requestId, result },
            }),
          );
          return;
        }

        if (detail.action === 'playSegment') {
          playNetflixSegment(detail.startMs ?? 0, detail.endMs ?? 1000, detail.rate ?? 1);
          window.dispatchEvent(
            new CustomEvent('shadolo-nf-response', {
              detail: { requestId: detail.requestId, result: { ok: true } },
            }),
          );
          return;
        }

        if (detail.action === 'pause') {
          stopWatchingSegment();
          const player = getNetflixPlayer();
          if (typeof player?.pause === 'function') {
            player.pause();
          } else {
            getVideoElement()?.pause();
          }
          window.dispatchEvent(
            new CustomEvent('shadolo-nf-response', {
              detail: { requestId: detail.requestId, result: { ok: true } },
            }),
          );
          return;
        }

        if (detail.action === 'setRate') {
          applyPlaybackRate(getNetflixPlayer(), getVideoElement(), detail.rate ?? 1);
          window.dispatchEvent(
            new CustomEvent('shadolo-nf-response', {
              detail: { requestId: detail.requestId, result: { ok: true } },
            }),
          );
          return;
        }

        throw new Error(`Unsupported Netflix bridge action: ${String(detail.action)}`);
      } catch (err) {
        window.dispatchEvent(
          new CustomEvent('shadolo-nf-response', {
            detail: {
              requestId: detail.requestId,
              error: err instanceof Error ? err.message : String(err),
            },
          }),
        );
      }
    };

    const popstateHandler = () => {
      stopWatchingSegment();
    };

    shared.requestHandler = requestHandler;
    shared.popstateHandler = popstateHandler;
    window.addEventListener('shadolo-nf-request', requestHandler);
    window.addEventListener('popstate', popstateHandler);
  },
});
