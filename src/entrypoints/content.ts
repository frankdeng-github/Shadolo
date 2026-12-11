import type { RuntimeMessage } from '../core/types';
import { isBilibiliWatchUrl } from '../core/bilibili-subtitles';
import { detectLanguageFromText } from '../core/segmentation';
import { createSelectionPillController, isEditableTarget } from '../content/selection-pill';
import { buildArticleExtractResponse, getNonWatchVideoPageError } from '../content/article-extract';
import {
  createYouTubeSegmentController,
  forwardNetflixBridgeEvent,
  getVideoElement,
  requestBilibiliBridge,
  requestNetflixBridge,
  respondWithBilibiliCaptions,
  respondWithNetflixCaptions,
  respondWithYouTubeCaptions,
  type YouTubeSegmentController,
} from '../content/video-bridge-client';

function handleExtractAuto(sendResponse: (res: unknown) => void): boolean {
  if (/youtube\.com\/watch/i.test(location.href)) {
    return respondWithYouTubeCaptions(sendResponse);
  }
  if (/netflix\.com\/watch\/\d+/i.test(location.href)) {
    return respondWithNetflixCaptions(sendResponse);
  }
  if (isBilibiliWatchUrl(location.href)) {
    return respondWithBilibiliCaptions(sendResponse);
  }

  const selected = window.getSelection()?.toString().trim() ?? '';
  if (selected.length >= 3) {
    const docLang = document.documentElement.lang?.trim() || '';
    sendResponse({
      ok: true,
      payload: {
        sourceKind: 'selection',
        sourceUrl: location.href,
        sourceTitle: document.title || location.hostname,
        lang: detectLanguageFromText(selected, docLang || 'en-US'),
        rawText: selected,
      },
    });
    return false;
  }

  const nonWatchError = getNonWatchVideoPageError(location.href);
  if (nonWatchError) {
    sendResponse({ ok: false, error: nonWatchError });
    return false;
  }

  sendResponse(buildArticleExtractResponse());
  return false;
}

function handleVideoControlMessage(
  msg: RuntimeMessage,
  platform: { isNetflix: boolean; isBilibili: boolean },
  ytController: YouTubeSegmentController,
  sendResponse: (res: unknown) => void,
): boolean {
  if (msg.type === 'SHADOLO_VIDEO_PLAY_SEGMENT') {
    if (platform.isNetflix) {
      void requestNetflixBridge('playSegment', { startMs: msg.startMs, endMs: msg.endMs, rate: msg.rate }, 4000)
        .then(() => sendResponse({ ok: true }))
        .catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
      return true;
    }
    if (platform.isBilibili) {
      void requestBilibiliBridge('playSegment', { startMs: msg.startMs, endMs: msg.endMs, rate: msg.rate }, 4000)
        .then(() => sendResponse({ ok: true }))
        .catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
      return true;
    }
    ytController.playSegment(msg.startMs, msg.endMs, msg.rate);
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'SHADOLO_VIDEO_PAUSE') {
    if (platform.isNetflix) {
      void requestNetflixBridge('pause', undefined, 3000)
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: true }));
      return true;
    }
    if (platform.isBilibili) {
      void requestBilibiliBridge('pause', undefined, 3000)
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: true }));
      return true;
    }
    ytController.stopWatching();
    getVideoElement()?.pause();
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'SHADOLO_VIDEO_SET_RATE') {
    if (platform.isNetflix) {
      void requestNetflixBridge('setRate', { rate: msg.rate }, 3000)
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: true }));
      return true;
    }
    if (platform.isBilibili) {
      void requestBilibiliBridge('setRate', { rate: msg.rate }, 3000)
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: true }));
      return true;
    }
    const video = getVideoElement();
    if (video) video.playbackRate = msg.rate;
    sendResponse({ ok: true });
    return false;
  }

  return false;
}

function createGlobalPttListeners() {
  let pttHeld = false;

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.shiftKey && ev.code === 'Space' && !ev.repeat && !isEditableTarget(ev.target)) {
      pttHeld = true;
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      void chrome.runtime.sendMessage({ type: 'SHADOLO_PTT_GLOBAL', pressed: true } satisfies RuntimeMessage).catch(() => {});
    }
  };

  const onKeyUp = (ev: KeyboardEvent) => {
    if (pttHeld && (ev.code === 'Space' || ev.key === 'Shift')) {
      pttHeld = false;
      if (ev.code === 'Space') {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
      }
      void chrome.runtime.sendMessage({ type: 'SHADOLO_PTT_GLOBAL', pressed: false } satisfies RuntimeMessage).catch(() => {});
    }
  };

  return { onKeyDown, onKeyUp };
}

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_idle',
  main(ctx) {
    const win = window as unknown as { __SHADOLO_CONTENT_ACTIVE__?: boolean };
    if (win.__SHADOLO_CONTENT_ACTIVE__) return;
    win.__SHADOLO_CONTENT_ACTIVE__ = true;

    const isYouTube = location.hostname.includes('youtube.com');
    const isNetflix = /(^|\.)netflix\.com$/i.test(location.hostname);
    const isBilibili = /(^|\.)bilibili\.com$/i.test(location.hostname);

    const ytController = createYouTubeSegmentController();
    if (isYouTube) ytController.mountYouTubeListeners();
    if (isNetflix) window.addEventListener('shadolo-nf-event', forwardNetflixBridgeEvent);
    if (isBilibili) window.addEventListener('shadolo-bili-event', forwardNetflixBridgeEvent);

    const pill = createSelectionPillController();
    pill.mount();

    const { onKeyDown, onKeyUp } = createGlobalPttListeners();
    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('keyup', onKeyUp, { capture: true });

    const onMessage = (
      msg: RuntimeMessage,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (res: unknown) => void,
    ): boolean => {
      if (msg.type === 'SHADOLO_EXTRACT_AUTO') return handleExtractAuto(sendResponse);
      if (msg.type === 'SHADOLO_EXTRACT_ARTICLE') {
        sendResponse(buildArticleExtractResponse());
        return false;
      }
      if (msg.type === 'SHADOLO_EXTRACT_VIDEO') {
        if (isNetflix) {
          return respondWithNetflixCaptions(sendResponse, {
            preferredLang: msg.preferredLang,
            preferredTrackId: msg.preferredTrackId,
          });
        }
        if (isBilibili) {
          return respondWithBilibiliCaptions(sendResponse, {
            preferredLang: msg.preferredLang,
            preferredTrackId: msg.preferredTrackId,
          });
        }
        return respondWithYouTubeCaptions(sendResponse, msg.preferredLang);
      }
      return handleVideoControlMessage(msg, { isNetflix, isBilibili }, ytController, sendResponse);
    };

    chrome.runtime.onMessage.addListener(onMessage);

    ctx.onInvalidated(() => {
      win.__SHADOLO_CONTENT_ACTIVE__ = false;
      ytController.stopWatching();
      if (isNetflix) window.removeEventListener('shadolo-nf-event', forwardNetflixBridgeEvent);
      if (isBilibili) window.removeEventListener('shadolo-bili-event', forwardNetflixBridgeEvent);
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('keyup', onKeyUp, { capture: true });
      chrome.runtime.onMessage.removeListener(onMessage);
      pill.destroy();
    });
  },
});
