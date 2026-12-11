import type { CaptionTrackInfo, RuntimeMessage, TimedSegment } from '../core/types';

interface YouTubeCaptionBridgeResult {
  videoId: string;
  tracks: CaptionTrackInfo[];
  activeTrackLang: string;
  segments: TimedSegment[];
}

interface NetflixCaptionBridgeResult {
  videoId: string;
  sourceUrl: string;
  sourceTitle: string;
  tracks: CaptionTrackInfo[];
  activeTrackLang: string;
  activeTrackId: string;
  segments: TimedSegment[];
  currentTimeMs: number;
}

type BilibiliCaptionBridgeResult = NetflixCaptionBridgeResult;

export function getVideoElement(): HTMLVideoElement | null {
  return (
    document.querySelector<HTMLVideoElement>('video.html5-main-video') ??
    document.querySelector<HTMLVideoElement>('video')
  );
}

function isYouTubeAdPlaying(): boolean {
  const player = document.querySelector('.html5-video-player');
  return Boolean(player?.classList.contains('ad-showing'));
}

export interface YouTubeSegmentController {
  playSegment: (startMs: number, endMs: number, rate: number) => void;
  stopWatching: () => void;
  mountYouTubeListeners: () => void;
}

export function createYouTubeSegmentController(): YouTubeSegmentController {
  let watchStopFn: (() => void) | null = null;
  let internalSeeking = false;
  let lastAdPlaying = false;

  const stopWatching = () => {
    if (watchStopFn) {
      watchStopFn();
      watchStopFn = null;
    }
  };

  const playSegment = (startMs: number, endMs: number, rate: number) => {
    stopWatching();
    const video = getVideoElement();
    if (!video) return;

    const startSec = Math.max(0, startMs / 1000);
    const endSec = Math.max(startSec + 0.25, endMs / 1000);

    internalSeeking = true;
    video.playbackRate = rate;
    video.currentTime = startSec;
    void video.play().catch(() => {});
    setTimeout(() => {
      internalSeeking = false;
    }, 280);

    let cancelled = false;
    let rafId = 0;
    let rvfcId = 0;
    const vWithRvfc = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };

    const scheduleNext = () => {
      if (cancelled) return;
      if (typeof vWithRvfc.requestVideoFrameCallback === 'function') {
        rvfcId = vWithRvfc.requestVideoFrameCallback(checkFrame);
      } else {
        rafId = requestAnimationFrame(checkFrame);
      }
    };

    const checkFrame = () => {
      if (cancelled) return;
      const adNow = isYouTubeAdPlaying();
      if (adNow !== lastAdPlaying) {
        lastAdPlaying = adNow;
        void chrome.runtime
          .sendMessage({
            type: 'SHADOLO_VIDEO_AD_STATE',
            tabId: -1,
            isAdPlaying: adNow,
          } satisfies RuntimeMessage)
          .catch(() => {});
      }

      if (video.seeking) {
        scheduleNext();
        return;
      }

      if (!adNow && !video.paused && video.currentTime >= endSec) {
        video.pause();
        stopWatching();
        void chrome.runtime
          .sendMessage({
            type: 'SHADOLO_VIDEO_SEGMENT_ENDED',
            tabId: -1,
            startMs,
            endMs,
          } satisfies RuntimeMessage)
          .catch(() => {});
        return;
      }

      scheduleNext();
    };

    scheduleNext();
    watchStopFn = () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (rvfcId && typeof vWithRvfc.cancelVideoFrameCallback === 'function') {
        vWithRvfc.cancelVideoFrameCallback(rvfcId);
      }
    };
  };

  const bindSeekListener = () => {
    const video = getVideoElement();
    if (!video || (video as unknown as { __shadoloBound?: boolean }).__shadoloBound) return;
    (video as unknown as { __shadoloBound?: boolean }).__shadoloBound = true;
    video.addEventListener('seeked', () => {
      if (internalSeeking || isYouTubeAdPlaying()) return;
      void chrome.runtime
        .sendMessage({
          type: 'SHADOLO_VIDEO_USER_SEEKED',
          tabId: -1,
          currentTimeMs: Math.round(video.currentTime * 1000),
          paused: video.paused,
        } satisfies RuntimeMessage)
        .catch(() => {});
    });
  };

  return {
    playSegment,
    stopWatching,
    mountYouTubeListeners() {
      window.addEventListener('yt-navigate-finish', () => {
        stopWatching();
        setTimeout(bindSeekListener, 600);
      });
      bindSeekListener();
    },
  };
}

function dispatchMainWorldBridge<T>(params: {
  prefix: string;
  requestEvent: string;
  responseEvent: string;
  detail: Record<string, unknown>;
  timeoutMs: number;
  timeoutMsg: string;
  emptyMsg: string;
}): Promise<T> {
  return new Promise((resolve, reject) => {
    const requestId = `${params.prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const timer = setTimeout(() => {
      window.removeEventListener(params.responseEvent, onResponse);
      reject(new Error(params.timeoutMsg));
    }, params.timeoutMs);

    const onResponse = (event: Event) => {
      const detail = (event as CustomEvent<{ requestId: string; result?: T; error?: string }>).detail;
      if (detail?.requestId !== requestId) return;
      clearTimeout(timer);
      window.removeEventListener(params.responseEvent, onResponse);
      if (detail.error || detail.result === undefined) {
        reject(new Error(detail.error || params.emptyMsg));
      } else {
        resolve(detail.result);
      }
    };

    window.addEventListener(params.responseEvent, onResponse);
    window.dispatchEvent(new CustomEvent(params.requestEvent, { detail: { requestId, ...params.detail } }));
  });
}

function isMainWorldBridgeAlive(pingEvent: string, pongEvent: string): boolean {
  const pingId = `ping_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  let alive = false;
  const onPong = (event: Event) => {
    if ((event as CustomEvent<{ pingId?: string }>).detail?.pingId === pingId) {
      alive = true;
    }
  };
  window.addEventListener(pongEvent, onPong);
  window.dispatchEvent(new CustomEvent(pingEvent, { detail: { pingId } }));
  window.removeEventListener(pongEvent, onPong);
  return alive;
}

function requestYouTubeCaptions(preferredLang?: string): Promise<YouTubeCaptionBridgeResult> {
  if (!isMainWorldBridgeAlive('shadolo-yt-ping', 'shadolo-yt-pong')) {
    return Promise.reject(new Error('SHADOLO_YT_BRIDGE_MISSING'));
  }
  return dispatchMainWorldBridge<YouTubeCaptionBridgeResult>({
    prefix: 'yt',
    requestEvent: 'shadolo-yt-request',
    responseEvent: 'shadolo-yt-response',
    detail: { action: 'getYouTubeCaptions', preferredLang },
    timeoutMs: 12000,
    timeoutMsg: 'YouTube caption request timed out.',
    emptyMsg: 'No caption data returned.',
  });
}

export function requestNetflixBridge<T>(
  action: 'getNetflixCaptions' | 'playSegment' | 'pause' | 'setRate',
  params?: Record<string, unknown>,
  timeoutMs = 12000,
): Promise<T> {
  return dispatchMainWorldBridge<T>({
    prefix: 'nf',
    requestEvent: 'shadolo-nf-request',
    responseEvent: 'shadolo-nf-response',
    detail: { action, ...(params ?? {}) },
    timeoutMs,
    timeoutMsg: 'Netflix bridge request timed out. Try refreshing the Netflix tab once.',
    emptyMsg: 'No Netflix bridge response returned.',
  });
}

export function requestBilibiliBridge<T>(
  action: 'getBilibiliCaptions' | 'playSegment' | 'pause' | 'setRate',
  params?: Record<string, unknown>,
  timeoutMs = 12000,
): Promise<T> {
  if (!isMainWorldBridgeAlive('shadolo-bili-ping', 'shadolo-bili-pong')) {
    return Promise.reject(new Error('SHADOLO_BILI_BRIDGE_MISSING'));
  }
  return dispatchMainWorldBridge<T>({
    prefix: 'bili',
    requestEvent: 'shadolo-bili-request',
    responseEvent: 'shadolo-bili-response',
    detail: { action, ...(params ?? {}) },
    timeoutMs,
    timeoutMsg: 'Bilibili bridge request timed out. Try refreshing the Bilibili tab once.',
    emptyMsg: 'No Bilibili bridge response returned.',
  });
}

function respondWithCaptionPromise<T>(
  promise: Promise<T>,
  mapPayload: (data: T) => Record<string, unknown>,
  sendResponse: (res: unknown) => void,
): true {
  void promise
    .then((data) => sendResponse({ ok: true, payload: mapPayload(data) }))
    .catch((err) => {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
    });
  return true;
}

export function respondWithYouTubeCaptions(
  sendResponse: (res: unknown) => void,
  preferredLang?: string,
): true {
  return respondWithCaptionPromise(
    requestYouTubeCaptions(preferredLang),
    (data) => {
      const video = getVideoElement();
      return {
        sourceKind: 'youtube',
        sourceUrl: location.href,
        sourceTitle: document.title.replace(/\s*-\s*YouTube$/, '').trim() || 'YouTube Video',
        videoId: data.videoId,
        tracks: data.tracks,
        activeTrackLang: data.activeTrackLang,
        segments: data.segments,
        startTimeMs: video ? Math.round(video.currentTime * 1000) : 0,
      };
    },
    sendResponse,
  );
}

export function respondWithNetflixCaptions(
  sendResponse: (res: unknown) => void,
  params?: { preferredLang?: string; preferredTrackId?: string },
): true {
  return respondWithCaptionPromise(
    requestNetflixBridge<NetflixCaptionBridgeResult>('getNetflixCaptions', params),
    (data) => ({
      sourceKind: 'netflix',
      sourceUrl: data.sourceUrl,
      sourceTitle: data.sourceTitle,
      videoId: data.videoId,
      tracks: data.tracks,
      activeTrackLang: data.activeTrackLang,
      activeTrackId: data.activeTrackId,
      segments: data.segments,
      startTimeMs: data.currentTimeMs,
    }),
    sendResponse,
  );
}

export function respondWithBilibiliCaptions(
  sendResponse: (res: unknown) => void,
  params?: { preferredLang?: string; preferredTrackId?: string },
): true {
  return respondWithCaptionPromise(
    requestBilibiliBridge<BilibiliCaptionBridgeResult>('getBilibiliCaptions', params),
    (data) => ({
      sourceKind: 'bilibili',
      sourceUrl: data.sourceUrl,
      sourceTitle: data.sourceTitle,
      videoId: data.videoId,
      tracks: data.tracks,
      activeTrackLang: data.activeTrackLang,
      activeTrackId: data.activeTrackId,
      segments: data.segments,
      startTimeMs: data.currentTimeMs,
    }),
    sendResponse,
  );
}

export function forwardNetflixBridgeEvent(event: Event): void {
  const detail = (
    event as CustomEvent<{
      kind: 'segmentEnded' | 'userSeeked' | 'adState';
      startMs?: number;
      endMs?: number;
      currentTimeMs?: number;
      paused?: boolean;
      isAdPlaying?: boolean;
    }>
  ).detail;
  if (!detail) return;

  if (detail.kind === 'segmentEnded') {
    void chrome.runtime
      .sendMessage({
        type: 'SHADOLO_VIDEO_SEGMENT_ENDED',
        tabId: -1,
        startMs: detail.startMs ?? 0,
        endMs: detail.endMs ?? 0,
      } satisfies RuntimeMessage)
      .catch(() => {});
  } else if (detail.kind === 'userSeeked') {
    void chrome.runtime
      .sendMessage({
        type: 'SHADOLO_VIDEO_USER_SEEKED',
        tabId: -1,
        currentTimeMs: detail.currentTimeMs ?? 0,
        paused: Boolean(detail.paused),
      } satisfies RuntimeMessage)
      .catch(() => {});
  } else if (detail.kind === 'adState') {
    void chrome.runtime
      .sendMessage({
        type: 'SHADOLO_VIDEO_AD_STATE',
        tabId: -1,
        isAdPlaying: Boolean(detail.isAdPlaying),
      } satisfies RuntimeMessage)
      .catch(() => {});
  }
}
