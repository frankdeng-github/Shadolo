import type { CaptionTrackInfo, TimedSegment } from '../core/types';
import { detectLanguageFromText } from '../core/segmentation';
import {
  canonicalizeBilibiliWatchUrl,
  parseBilibiliSubtitlePayload,
  parseBilibiliVideoUrl,
  pickBestBilibiliTrack,
  toPublicBilibiliTracks,
  type BilibiliPlayerSubtitleInfo,
} from '../core/bilibili-subtitles';
import {
  applyBilibiliPlaybackRate,
  emitBilibiliBridgeEvent,
  fetchBilibiliPlayerSubtitleInfoViaApi,
  fetchBilibiliSubtitleJson,
  findLiveSubtitleUrlsFromPerformance,
  getBilibiliPlayer,
  getBilibiliTitle,
  getBilibiliVideoElement,
  getSharedBilibiliState,
  installReadOnlyBilibiliHooks,
  pauseBilibiliPlayer,
  readCurrentTimeMs,
  readIsPaused,
  resolveBilibiliMediaContext,
  seekAndPlayBilibili,
  type BilibiliLiveMediaContext,
  type BilibiliMediaLikeElement,
  type BilibiliPlayerApi,
  type ShadoloBilibiliSharedState,
} from '../content/bilibili-bridge-helpers';

interface BilibiliBridgeRequest {
  requestId: string;
  action: 'getBilibiliCaptions' | 'playSegment' | 'pause' | 'setRate';
  preferredLang?: string;
  preferredTrackId?: string;
  startMs?: number;
  endMs?: number;
  rate?: number;
}

interface BilibiliCaptionsPayload {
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
}

function stopWatchingSegment(pb: SegmentPlaybackState): void {
  if (pb.watchStopFn) {
    pb.watchStopFn();
    pb.watchStopFn = null;
  }
  pb.internalSeeking = false;
}

function ensureManualSeekListener(pb: SegmentPlaybackState): void {
  const video = getBilibiliVideoElement();
  if (!video) return;
  const flagged = video as BilibiliMediaLikeElement & { __shadoloBiliSeekBound?: boolean };
  if (flagged.__shadoloBiliSeekBound) return;
  flagged.__shadoloBiliSeekBound = true;

  video.addEventListener('seeked', () => {
    if (pb.internalSeeking) return;
    const player = getBilibiliPlayer();
    emitBilibiliBridgeEvent({
      kind: 'userSeeked',
      currentTimeMs: readCurrentTimeMs(player, video),
      paused: readIsPaused(player, video),
    });
  });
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

function playBilibiliSegment(
  pb: SegmentPlaybackState,
  startMs: number,
  endMs: number,
  rate: number,
): void {
  stopWatchingSegment(pb);
  ensureManualSeekListener(pb);

  const initialKey = parseBilibiliVideoUrl(location.href)?.videoKey ?? location.pathname;
  const player = getBilibiliPlayer();
  const video = getBilibiliVideoElement();
  if (!player && !video) return;

  const safeStartMs = Math.max(0, Math.round(startMs));
  const safeEndMs = Math.max(safeStartMs + 250, Math.round(endMs));
  pb.internalSeeking = true;

  applyBilibiliPlaybackRate(player, video, rate);
  seekAndPlayBilibili(player, video, safeStartMs);

  let seekSettled = false;
  let cancelled = false;
  let rafId = 0;
  let rvfcId = 0;
  const seekStartedAt = performance.now();

  const scheduleNext = () => {
    if (cancelled) return;
    if (video && typeof video.requestVideoFrameCallback === 'function') {
      rvfcId = video.requestVideoFrameCallback(checkFrame);
    } else {
      rafId = requestAnimationFrame(checkFrame);
    }
  };

  const evaluateFrame = (): 'stop' | 'continue' => {
    const currentKey = parseBilibiliVideoUrl(location.href)?.videoKey ?? location.pathname;
    if (currentKey !== initialKey) {
      stopWatchingSegment(pb);
      return 'stop';
    }

    const livePlayer: BilibiliPlayerApi | null = getBilibiliPlayer() ?? player;
    const liveVideo: BilibiliMediaLikeElement | null = getBilibiliVideoElement() ?? video;
    if (liveVideo?.seeking) return 'continue';

    const nowMs = readCurrentTimeMs(livePlayer, liveVideo);
    if (!seekSettled) {
      if (!isSeekWindowSettled(nowMs, safeStartMs, safeEndMs, seekStartedAt)) return 'continue';
      seekSettled = true;
      pb.internalSeeking = false;
      applyBilibiliPlaybackRate(livePlayer, liveVideo, rate);
    }

    if (!readIsPaused(livePlayer, liveVideo) && nowMs >= safeEndMs) {
      pauseBilibiliPlayer(livePlayer, liveVideo);
      stopWatchingSegment(pb);
      emitBilibiliBridgeEvent({ kind: 'segmentEnded', startMs: safeStartMs, endMs: safeEndMs });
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
    if (rvfcId && video && typeof video.cancelVideoFrameCallback === 'function') {
      video.cancelVideoFrameCallback(rvfcId);
    }
  };
}

function lookupSniffedPlayerInfo(
  shared: ShadoloBilibiliSharedState,
  ctx: BilibiliLiveMediaContext,
): BilibiliPlayerSubtitleInfo | null {
  if (ctx.cid) {
    const byCid = shared.playerInfosByCid.get(ctx.cid);
    if (byCid) return byCid;
  }
  if (ctx.bvid && ctx.page === 1) {
    const byBvid = shared.playerInfosByBvid.get(ctx.bvid);
    if (byBvid) return byBvid;
  }
  return null;
}

async function tryBuildFromPlayerInfo(
  shared: ShadoloBilibiliSharedState,
  info: BilibiliPlayerSubtitleInfo,
  meta: { videoId: string; sourceUrl: string; sourceTitle: string; currentTimeMs: number },
  preferredLang?: string,
  preferredTrackId?: string,
): Promise<BilibiliCaptionsPayload | null> {
  if (info.tracks.length === 0) return null;
  const chosen = pickBestBilibiliTrack(info.tracks, { preferredLang, preferredTrackId });
  if (!chosen) return null;

  const rawJson = await fetchBilibiliSubtitleJson(chosen.url, shared);
  if (!rawJson) return null;

  const segments = parseBilibiliSubtitlePayload(rawJson);
  if (segments.length === 0) return null;

  return {
    ...meta,
    tracks: toPublicBilibiliTracks(info.tracks),
    activeTrackLang: chosen.languageCode,
    activeTrackId: chosen.trackId,
    segments,
  };
}

async function tryFallbackFromPerformance(
  shared: ShadoloBilibiliSharedState,
  meta: { videoId: string; sourceUrl: string; sourceTitle: string; currentTimeMs: number },
  preferredLang?: string,
): Promise<BilibiliCaptionsPayload | null> {
  const perfUrls = findLiveSubtitleUrlsFromPerformance();
  for (const url of perfUrls) {
    const raw = await fetchBilibiliSubtitleJson(url, shared);
    if (!raw) continue;
    const segments = parseBilibiliSubtitlePayload(raw);
    if (segments.length === 0) continue;
    const sample = segments.slice(0, 20).map((s) => s.text).join(' ');
    const detectedLang = detectLanguageFromText(sample, preferredLang || 'en-US');
    const trackId = `${detectedLang}:perf`;
    return {
      ...meta,
      tracks: [{ languageCode: detectedLang, name: 'Subtitles', trackId, isAutoGenerated: true }],
      activeTrackLang: detectedLang,
      activeTrackId: trackId,
      segments,
    };
  }
  return null;
}

async function extractBilibiliCaptions(
  shared: ShadoloBilibiliSharedState,
  pb: SegmentPlaybackState,
  preferredLang?: string,
  preferredTrackId?: string,
): Promise<BilibiliCaptionsPayload> {
  ensureManualSeekListener(pb);

  const parsed = parseBilibiliVideoUrl(location.href);
  if (!parsed) {
    throw new Error('请先打开具体的 B 站视频或番剧播放页（bilibili.com/video/... 或 /bangumi/play/...）。');
  }

  const ctx = await resolveBilibiliMediaContext(parsed);
  const player = getBilibiliPlayer();
  const video = getBilibiliVideoElement();
  const meta = {
    videoId: ctx.cid ? `${ctx.bvid || parsed.videoKey}:${ctx.cid}` : parsed.videoKey,
    sourceUrl: canonicalizeBilibiliWatchUrl(location.href, {
      bvid: ctx.bvid,
      aid: ctx.aid,
      epId: ctx.epId,
      page: ctx.page,
    }),
    sourceTitle: getBilibiliTitle(parsed, ctx),
    currentTimeMs: readCurrentTimeMs(player, video),
  };

  // Path 0: Sniffed /x/player/wbi/v2 response (zero extra API call, zero WBI risk)
  const sniffedInfo = lookupSniffedPlayerInfo(shared, ctx);
  if (sniffedInfo && sniffedInfo.tracks.length > 0) {
    const built = await tryBuildFromPlayerInfo(shared, sniffedInfo, meta, preferredLang, preferredTrackId);
    if (built) return built;
  }

  // Path 1: Active WBI-signed /x/player/wbi/v2 API fallback (covers tabs opened before extension load)
  const apiInfo = await fetchBilibiliPlayerSubtitleInfoViaApi(shared, ctx);
  if (apiInfo && apiInfo.tracks.length > 0) {
    const built = await tryBuildFromPlayerInfo(shared, apiInfo, meta, preferredLang, preferredTrackId);
    if (built) return built;
  }

  // Path 2: Already-loaded hdslb.com subtitle JSON from Performance Resource Timing
  const perfBuilt = await tryFallbackFromPerformance(shared, meta, preferredLang);
  if (perfBuilt) return perfBuilt;

  const effectiveInfo = apiInfo ?? sniffedInfo;
  const diag = `[key=${parsed.videoKey}, cid=${ctx.cid ?? 0}, tracks=${effectiveInfo?.tracks.length ?? 0}, loginMid=${effectiveInfo?.loginMid ?? -1}]`;

  if (effectiveInfo?.needLogin) {
    throw new Error(
      `B站接口要求登录账号才能获取 CC / AI 字幕，请先在当前标签页登录 B 站账号并刷新后重试。${diag}`,
    );
  }

  throw new Error(
    `未检测到该 B 站视频的 CC 或 AI 软字幕轨（视频可能仅有画面硬字幕）。请确认播放器右下角「字幕」图标有可用轨道，或登录后重试。${diag}`,
  );
}

function sendBridgeResponse(requestId: string, payload: { result?: unknown; error?: string }): void {
  window.dispatchEvent(new CustomEvent('shadolo-bili-response', { detail: { requestId, ...payload } }));
}

export default defineContentScript({
  matches: ['*://*.bilibili.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    const shared = getSharedBilibiliState();
    installReadOnlyBilibiliHooks(shared);

    if (shared.requestHandler) {
      window.removeEventListener('shadolo-bili-request', shared.requestHandler);
    }
    if (shared.pingHandler) {
      window.removeEventListener('shadolo-bili-ping', shared.pingHandler);
    }
    if (shared.popstateHandler) {
      window.removeEventListener('popstate', shared.popstateHandler);
    }

    const pb: SegmentPlaybackState = { watchStopFn: null, internalSeeking: false };

    const pingHandler = (event: Event) => {
      const pingId = (event as CustomEvent<{ pingId?: string }>).detail?.pingId;
      if (pingId) {
        window.dispatchEvent(new CustomEvent('shadolo-bili-pong', { detail: { pingId } }));
      }
    };

    const requestHandler = async (event: Event) => {
      const detail = (event as CustomEvent<BilibiliBridgeRequest>).detail;
      if (!detail?.requestId) return;

      try {
        switch (detail.action) {
          case 'getBilibiliCaptions':
            sendBridgeResponse(detail.requestId, {
              result: await extractBilibiliCaptions(
                shared,
                pb,
                detail.preferredLang,
                detail.preferredTrackId,
              ),
            });
            return;
          case 'playSegment':
            playBilibiliSegment(pb, detail.startMs ?? 0, detail.endMs ?? 1000, detail.rate ?? 1);
            sendBridgeResponse(detail.requestId, { result: { ok: true } });
            return;
          case 'pause':
            stopWatchingSegment(pb);
            pauseBilibiliPlayer(getBilibiliPlayer(), getBilibiliVideoElement());
            sendBridgeResponse(detail.requestId, { result: { ok: true } });
            return;
          case 'setRate':
            applyBilibiliPlaybackRate(getBilibiliPlayer(), getBilibiliVideoElement(), detail.rate ?? 1);
            sendBridgeResponse(detail.requestId, { result: { ok: true } });
            return;
          default:
            throw new Error(`Unsupported Bilibili bridge action: ${String(detail.action)}`);
        }
      } catch (err) {
        sendBridgeResponse(detail.requestId, { error: err instanceof Error ? err.message : String(err) });
      }
    };

    const popstateHandler = () => stopWatchingSegment(pb);
    shared.pingHandler = pingHandler;
    shared.requestHandler = requestHandler;
    shared.popstateHandler = popstateHandler;
    window.addEventListener('shadolo-bili-ping', pingHandler);
    window.addEventListener('shadolo-bili-request', requestHandler);
    window.addEventListener('popstate', popstateHandler);
  },
});
