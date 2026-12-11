import type { CaptionTrackInfo, TimedSegment } from '../core/types';
import { detectLanguageFromText } from '../core/segmentation';
import {
  canonicalizeNetflixWatchUrl,
  extractNetflixMovieId,
  parseNetflixSubtitlePayload,
  pickBestNetflixTrack,
  toPublicCaptionTracks,
} from '../core/netflix-subtitles';
import {
  applyPlaybackRate,
  emitBridgeEvent,
  fetchSubtitleFromMirrors,
  getNetflixPlayer,
  getNetflixTitle,
  getSharedState,
  getVideoElement,
  installReadOnlyHooks,
  isNetflixAdPlaying,
  readActiveNetflixTrackInfo,
  type NetflixPlayerApi,
  type ShadoloNetflixSharedState,
} from '../content/netflix-bridge-helpers';

interface NetflixBridgeRequest {
  requestId: string;
  action: 'getNetflixCaptions' | 'playSegment' | 'pause' | 'setRate';
  preferredLang?: string;
  preferredTrackId?: string;
  startMs?: number;
  endMs?: number;
  rate?: number;
}

interface NetflixCaptionsPayload {
  videoId: string;
  sourceUrl: string;
  sourceTitle: string;
  tracks: CaptionTrackInfo[];
  activeTrackLang: string;
  activeTrackId: string;
  segments: TimedSegment[];
  currentTimeMs: number;
}

interface SegmentPlaybackState {
  watchStopFn: (() => void) | null;
  internalSeeking: boolean;
  lastAdPlaying: boolean;
}

function readCurrentTimeMs(player: NetflixPlayerApi | null, video: HTMLVideoElement | null): number {
  if (typeof player?.getCurrentTime === 'function') return Math.round(player.getCurrentTime());
  return video ? Math.round(video.currentTime * 1000) : 0;
}

function readIsPaused(player: NetflixPlayerApi | null, video: HTMLVideoElement | null): boolean {
  if (typeof player?.isPaused === 'function') return player.isPaused();
  return Boolean(video?.paused);
}

function pausePlayerOrVideo(player: NetflixPlayerApi | null, video: HTMLVideoElement | null): void {
  if (typeof player?.pause === 'function') {
    player.pause();
  } else {
    video?.pause();
  }
}

function seekAndPlay(
  player: NetflixPlayerApi | null,
  video: HTMLVideoElement | null,
  safeStartMs: number,
): void {
  if (typeof player?.seek === 'function') {
    player.seek(safeStartMs);
    if (typeof player.play === 'function') {
      player.play();
    } else if (video) {
      void video.play().catch(() => {});
    }
    return;
  }
  if (video) {
    video.currentTime = safeStartMs / 1000;
    void video.play().catch(() => {});
  }
}

function stopWatchingSegment(pb: SegmentPlaybackState): void {
  if (pb.watchStopFn) {
    pb.watchStopFn();
    pb.watchStopFn = null;
  }
  pb.internalSeeking = false;
}

function ensureManualSeekListener(pb: SegmentPlaybackState): void {
  const video = getVideoElement();
  if (!video) return;
  const flagged = video as HTMLVideoElement & { __shadoloNfSeekBound?: boolean };
  if (flagged.__shadoloNfSeekBound) return;
  flagged.__shadoloNfSeekBound = true;

  video.addEventListener('seeked', () => {
    if (pb.internalSeeking) return;
    const player = getNetflixPlayer();
    if (isNetflixAdPlaying(player)) return;
    emitBridgeEvent({
      kind: 'userSeeked',
      currentTimeMs: readCurrentTimeMs(player, video),
      paused: readIsPaused(player, video),
    });
  });
}

function syncNetflixAdState(pb: SegmentPlaybackState, livePlayer: NetflixPlayerApi | null): boolean {
  const adNow = isNetflixAdPlaying(livePlayer);
  if (adNow !== pb.lastAdPlaying) {
    pb.lastAdPlaying = adNow;
    emitBridgeEvent({ kind: 'adState', isAdPlaying: adNow });
  }
  return adNow;
}

function isSeekWindowSettled(
  nowMs: number,
  safeStartMs: number,
  safeEndMs: number,
  seekStartedAt: number,
): boolean {
  const withinWindow = nowMs >= Math.max(0, safeStartMs - 650) && nowMs < safeEndMs - 60;
  return withinWindow || performance.now() - seekStartedAt >= 1500;
}

function shouldFinishSegmentPlayback(
  adNow: boolean,
  livePlayer: NetflixPlayerApi | null,
  liveVideo: HTMLVideoElement | null,
  nowMs: number,
  safeEndMs: number,
): boolean {
  return !adNow && !readIsPaused(livePlayer, liveVideo) && nowMs >= safeEndMs;
}

function playNetflixSegment(
  pb: SegmentPlaybackState,
  startMs: number,
  endMs: number,
  rate: number,
): void {
  stopWatchingSegment(pb);
  ensureManualSeekListener(pb);

  const activeMovieId = extractNetflixMovieId(location.href);
  const player = getNetflixPlayer(activeMovieId);
  const video = getVideoElement();
  if (!player && !video) return;

  const safeStartMs = Math.max(0, Math.round(startMs));
  const safeEndMs = Math.max(safeStartMs + 250, Math.round(endMs));
  pb.internalSeeking = true;

  applyPlaybackRate(player, video, rate);
  seekAndPlay(player, video, safeStartMs);

  let seekSettled = false;
  let cancelled = false;
  let rafId = 0;
  let rvfcId = 0;
  const seekStartedAt = performance.now();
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

  const evaluateFrame = (): 'stop' | 'continue' => {
    if (activeMovieId && extractNetflixMovieId(location.href) !== activeMovieId) {
      stopWatchingSegment(pb);
      return 'stop';
    }
    const livePlayer = getNetflixPlayer(activeMovieId) ?? player;
    const liveVideo = getVideoElement() ?? video;
    const adNow = syncNetflixAdState(pb, livePlayer);
    if (liveVideo?.seeking) return 'continue';

    const nowMs = readCurrentTimeMs(livePlayer, liveVideo);
    if (!seekSettled) {
      if (!isSeekWindowSettled(nowMs, safeStartMs, safeEndMs, seekStartedAt)) return 'continue';
      seekSettled = true;
      pb.internalSeeking = false;
      applyPlaybackRate(livePlayer, liveVideo, rate);
    }

    if (shouldFinishSegmentPlayback(adNow, livePlayer, liveVideo, nowMs, safeEndMs)) {
      pausePlayerOrVideo(livePlayer, liveVideo);
      stopWatchingSegment(pb);
      emitBridgeEvent({ kind: 'segmentEnded', startMs: safeStartMs, endMs: safeEndMs });
      return 'stop';
    }
    return 'continue';
  };

  const checkFrame = () => {
    if (cancelled) return;
    if (evaluateFrame() === 'continue') scheduleNext();
  };

  scheduleNext();
  pb.watchStopFn = () => {
    cancelled = true;
    if (rafId) cancelAnimationFrame(rafId);
    if (rvfcId && vWithRvfc && typeof vWithRvfc.cancelVideoFrameCallback === 'function') {
      vWithRvfc.cancelVideoFrameCallback(rvfcId);
    }
  };
}

async function tryExtractFromManifest(
  shared: ShadoloNetflixSharedState,
  movieId: string,
  meta: { sourceUrl: string; sourceTitle: string; currentTimeMs: number },
  hint: {
    preferredLang?: string;
    preferredTrackId?: string;
    activeTrackId: string;
    activeTrackLang: string;
    activeTrackIsCc?: boolean;
  },
): Promise<NetflixCaptionsPayload | null> {
  const manifest = shared.manifests.get(movieId);
  if (!manifest || manifest.tracks.length === 0) return null;

  const chosen = pickBestNetflixTrack(manifest.tracks, hint);
  if (!chosen) return null;

  const rawSub = await fetchSubtitleFromMirrors(chosen.urls);
  if (!rawSub) return null;

  const segments = parseNetflixSubtitlePayload(rawSub);
  if (segments.length === 0) return null;

  return {
    videoId: movieId,
    ...meta,
    tracks: toPublicCaptionTracks(manifest.tracks),
    activeTrackLang: chosen.languageCode,
    activeTrackId: chosen.trackId,
    segments,
  };
}

function tryExtractFromSniffed(
  shared: ShadoloNetflixSharedState,
  movieId: string,
  meta: { sourceUrl: string; sourceTitle: string; currentTimeMs: number },
  activeTrackId: string,
  activeTrackLang: string,
  preferredLang?: string,
): NetflixCaptionsPayload | null {
  const sniffed = shared.sniffedPayloads.get(movieId);
  if (!sniffed) return null;

  const segments = parseNetflixSubtitlePayload(sniffed.raw);
  if (segments.length === 0) return null;

  const sample = segments.slice(0, 20).map((s) => s.text).join(' ');
  const detectedLang = detectLanguageFromText(sample, activeTrackLang || preferredLang || 'en-US');
  const fallbackTrackId = activeTrackId || `${detectedLang}:sniffed`;
  const manifest = shared.manifests.get(movieId);

  return {
    videoId: movieId,
    ...meta,
    tracks:
      manifest && manifest.tracks.length > 0
        ? toPublicCaptionTracks(manifest.tracks)
        : [{ languageCode: detectedLang, name: 'Subtitles', trackId: fallbackTrackId, isAutoGenerated: false }],
    activeTrackLang: detectedLang,
    activeTrackId: fallbackTrackId,
    segments,
  };
}

async function extractNetflixCaptions(
  shared: ShadoloNetflixSharedState,
  pb: SegmentPlaybackState,
  preferredLang?: string,
  preferredTrackId?: string,
): Promise<NetflixCaptionsPayload> {
  ensureManualSeekListener(pb);

  const movieId = extractNetflixMovieId(location.href);
  if (!movieId) throw new Error('Open a Netflix video watch page (/watch/...) first.');

  const player = getNetflixPlayer(movieId);
  const meta = {
    sourceUrl: canonicalizeNetflixWatchUrl(location.href, movieId),
    sourceTitle: getNetflixTitle(movieId),
    currentTimeMs: readCurrentTimeMs(player, getVideoElement()),
  };
  const active = readActiveNetflixTrackInfo(player);

  const fromManifest = await tryExtractFromManifest(shared, movieId, meta, {
    preferredLang,
    preferredTrackId,
    ...active,
  });
  if (fromManifest) return fromManifest;

  const fromSniffed = tryExtractFromSniffed(
    shared,
    movieId,
    meta,
    active.activeTrackId,
    active.activeTrackLang,
    preferredLang,
  );
  if (fromSniffed) return fromSniffed;

  const manifest = shared.manifests.get(movieId);
  const sniffed = shared.sniffedPayloads.get(movieId);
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

function sendBridgeResponse(requestId: string, payload: { result?: unknown; error?: string }): void {
  window.dispatchEvent(new CustomEvent('shadolo-nf-response', { detail: { requestId, ...payload } }));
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

    const pb: SegmentPlaybackState = { watchStopFn: null, internalSeeking: false, lastAdPlaying: false };

    const requestHandler = async (event: Event) => {
      const detail = (event as CustomEvent<NetflixBridgeRequest>).detail;
      if (!detail?.requestId) return;

      try {
        switch (detail.action) {
          case 'getNetflixCaptions':
            sendBridgeResponse(detail.requestId, {
              result: await extractNetflixCaptions(shared, pb, detail.preferredLang, detail.preferredTrackId),
            });
            return;
          case 'playSegment':
            playNetflixSegment(pb, detail.startMs ?? 0, detail.endMs ?? 1000, detail.rate ?? 1);
            sendBridgeResponse(detail.requestId, { result: { ok: true } });
            return;
          case 'pause':
            stopWatchingSegment(pb);
            pausePlayerOrVideo(getNetflixPlayer(), getVideoElement());
            sendBridgeResponse(detail.requestId, { result: { ok: true } });
            return;
          case 'setRate':
            applyPlaybackRate(getNetflixPlayer(), getVideoElement(), detail.rate ?? 1);
            sendBridgeResponse(detail.requestId, { result: { ok: true } });
            return;
          default:
            throw new Error(`Unsupported Netflix bridge action: ${String(detail.action)}`);
        }
      } catch (err) {
        sendBridgeResponse(detail.requestId, { error: err instanceof Error ? err.message : String(err) });
      }
    };

    const popstateHandler = () => stopWatchingSegment(pb);
    shared.requestHandler = requestHandler;
    shared.popstateHandler = popstateHandler;
    window.addEventListener('shadolo-nf-request', requestHandler);
    window.addEventListener('popstate', popstateHandler);
  },
});
