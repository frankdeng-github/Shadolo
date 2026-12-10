import { Readability } from '@mozilla/readability';
import type { CaptionTrackInfo, RuntimeMessage, TimedSegment } from '../core/types';
import { detectLanguageFromText, extractTextFromHtmlBlocks } from '../core/segmentation';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_idle',
  main(ctx) {
    const win = window as unknown as { __SHADOLO_CONTENT_ACTIVE__?: boolean };
    if (win.__SHADOLO_CONTENT_ACTIVE__) return;
    win.__SHADOLO_CONTENT_ACTIVE__ = true;

    const isYouTube = location.hostname.includes('youtube.com');
    const isNetflix = /(^|\.)netflix\.com$/i.test(location.hostname);

    // --- 1. Precision YouTube Video Segment Controller (rVFC / rAF, <35ms jitter) ---
    let watchStopFn: (() => void) | null = null;
    let internalSeeking = false;
    let lastAdPlaying = false;

    function getVideo(): HTMLVideoElement | null {
      return (
        document.querySelector<HTMLVideoElement>('video.html5-main-video') ??
        document.querySelector<HTMLVideoElement>('video')
      );
    }

    function isYouTubeAdPlaying(): boolean {
      const player = document.querySelector('.html5-video-player');
      return Boolean(player?.classList.contains('ad-showing'));
    }

    function stopWatchingSegment(): void {
      if (watchStopFn) {
        watchStopFn();
        watchStopFn = null;
      }
    }

    function playYouTubeSegment(startMs: number, endMs: number, rate: number): void {
      stopWatchingSegment();
      const video = getVideo();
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

      const checkFrame = () => {
        if (cancelled) return;
        const adNow = isYouTubeAdPlaying();
        if (adNow !== lastAdPlaying) {
          lastAdPlaying = adNow;
          void chrome.runtime.sendMessage({
            type: 'SHADOLO_VIDEO_AD_STATE',
            tabId: -1,
            isAdPlaying: adNow,
          } satisfies RuntimeMessage).catch(() => {});
        }

        if (video.seeking) {
          scheduleNext();
          return;
        }

        if (!adNow && !video.paused && video.currentTime >= endSec) {
          video.pause();
          stopWatchingSegment();
          void chrome.runtime.sendMessage({
            type: 'SHADOLO_VIDEO_SEGMENT_ENDED',
            tabId: -1,
            startMs,
            endMs,
          } satisfies RuntimeMessage).catch(() => {});
          return;
        }

        scheduleNext();
      };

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

      scheduleNext();
      watchStopFn = () => {
        cancelled = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (rvfcId && typeof vWithRvfc.cancelVideoFrameCallback === 'function') {
          vWithRvfc.cancelVideoFrameCallback(rvfcId);
        }
      };
    }

    if (isYouTube) {
      const bindSeekListener = () => {
        const video = getVideo();
        if (!video || (video as unknown as { __shadoloBound?: boolean }).__shadoloBound) return;
        (video as unknown as { __shadoloBound?: boolean }).__shadoloBound = true;
        video.addEventListener('seeked', () => {
          if (internalSeeking || isYouTubeAdPlaying()) return;
          void chrome.runtime.sendMessage({
            type: 'SHADOLO_VIDEO_USER_SEEKED',
            tabId: -1,
            currentTimeMs: Math.round(video.currentTime * 1000),
            paused: video.paused,
          } satisfies RuntimeMessage).catch(() => {});
        });
      };

      // Native YouTube SPA navigation event (zero document.body MutationObserver!)
      window.addEventListener('yt-navigate-finish', () => {
        stopWatchingSegment();
        setTimeout(bindSeekListener, 600);
      });
      bindSeekListener();
    }

    // --- 2. Bridge Request to MAIN World for YouTube Captions ---
    function requestYouTubeCaptions(preferredLang?: string): Promise<{
      videoId: string;
      tracks: CaptionTrackInfo[];
      activeTrackLang: string;
      segments: TimedSegment[];
    }> {
      return new Promise((resolve, reject) => {
        const requestId = `yt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const timer = setTimeout(() => {
          window.removeEventListener('shadolo-yt-response', onResponse);
          reject(new Error('YouTube caption request timed out.'));
        }, 12000);

        const onResponse = (event: Event) => {
          const detail = (event as CustomEvent<{
            requestId: string;
            result?: {
              videoId: string;
              tracks: CaptionTrackInfo[];
              activeTrackLang: string;
              segments: TimedSegment[];
            };
            error?: string;
          }>).detail;
          if (detail?.requestId !== requestId) return;
          clearTimeout(timer);
          window.removeEventListener('shadolo-yt-response', onResponse);
          if (detail.error || !detail.result) {
            reject(new Error(detail.error || 'No caption data returned.'));
          } else {
            resolve(detail.result);
          }
        };

        window.addEventListener('shadolo-yt-response', onResponse);
        window.dispatchEvent(
          new CustomEvent('shadolo-yt-request', {
            detail: { requestId, action: 'getYouTubeCaptions', preferredLang },
          }),
        );
      });
    }

    // --- 2b. Bridge Request & Event Forwarding to MAIN World for Netflix ---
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

    function requestNetflixBridge<T>(
      action: 'getNetflixCaptions' | 'playSegment' | 'pause' | 'setRate',
      params?: Record<string, unknown>,
      timeoutMs = 12000,
    ): Promise<T> {
      return new Promise((resolve, reject) => {
        const requestId = `nf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const timer = setTimeout(() => {
          window.removeEventListener('shadolo-nf-response', onResponse);
          reject(new Error('Netflix bridge request timed out. Try refreshing the Netflix tab once.'));
        }, timeoutMs);

        const onResponse = (event: Event) => {
          const detail = (event as CustomEvent<{
            requestId: string;
            result?: T;
            error?: string;
          }>).detail;
          if (detail?.requestId !== requestId) return;
          clearTimeout(timer);
          window.removeEventListener('shadolo-nf-response', onResponse);
          if (detail.error || detail.result === undefined) {
            reject(new Error(detail.error || 'No Netflix bridge response returned.'));
          } else {
            resolve(detail.result);
          }
        };

        window.addEventListener('shadolo-nf-response', onResponse);
        window.dispatchEvent(
          new CustomEvent('shadolo-nf-request', {
            detail: { requestId, action, ...(params ?? {}) },
          }),
        );
      });
    }

    const onNetflixBridgeEvent = (event: Event) => {
      const detail = (event as CustomEvent<{
        kind: 'segmentEnded' | 'userSeeked' | 'adState';
        startMs?: number;
        endMs?: number;
        currentTimeMs?: number;
        paused?: boolean;
        isAdPlaying?: boolean;
      }>).detail;
      if (!detail) return;

      if (detail.kind === 'segmentEnded') {
        void chrome.runtime.sendMessage({
          type: 'SHADOLO_VIDEO_SEGMENT_ENDED',
          tabId: -1,
          startMs: detail.startMs ?? 0,
          endMs: detail.endMs ?? 0,
        } satisfies RuntimeMessage).catch(() => {});
      } else if (detail.kind === 'userSeeked') {
        void chrome.runtime.sendMessage({
          type: 'SHADOLO_VIDEO_USER_SEEKED',
          tabId: -1,
          currentTimeMs: detail.currentTimeMs ?? 0,
          paused: Boolean(detail.paused),
        } satisfies RuntimeMessage).catch(() => {});
      } else if (detail.kind === 'adState') {
        void chrome.runtime.sendMessage({
          type: 'SHADOLO_VIDEO_AD_STATE',
          tabId: -1,
          isAdPlaying: Boolean(detail.isAdPlaying),
        } satisfies RuntimeMessage).catch(() => {});
      }
    };

    if (isNetflix) {
      window.addEventListener('shadolo-nf-event', onNetflixBridgeEvent);
    }

    // --- 3. Readability Full Article Extractor ---
    function extractArticleText(): { title: string; text: string; lang: string } {
      const cloned = document.cloneNode(true) as Document;
      const article = new Readability(cloned).parse();
      const rawText = (
        article?.content
          ? extractTextFromHtmlBlocks(article.content)
          : (article?.textContent || document.body.innerText || '')
      )
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      const docLang = document.documentElement.lang?.trim() || '';
      const lang = detectLanguageFromText(rawText, docLang || 'en-US');
      return {
        title: (article?.title || document.title || 'Web Article').trim(),
        text: rawText.slice(0, 28000),
        lang,
      };
    }

    // --- 4. Lightweight Shadow DOM Selection Trigger Pill ---
    let pillHost: HTMLDivElement | null = null;
    let pillBtn: HTMLButtonElement | null = null;
    let selectedTextCache = '';

    function ensurePill(): HTMLButtonElement {
      if (pillHost && pillBtn && document.contains(pillHost)) return pillBtn;

      const host = document.createElement('div');
      host.id = 'shadolo-selection-host';
      host.style.cssText =
        'position:fixed;z-index:2147483647;top:0;left:0;pointer-events:none;display:none;';
      const shadow = host.attachShadow({ mode: 'open' });

      const style = document.createElement('style');
      style.textContent = `
        :host { all: initial; }
        .pill {
          pointer-events: auto;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 32px;
          padding: 0 12px 0 10px;
          border-radius: 999px;
          border: 1px solid rgba(243, 242, 238, 0.16);
          background: #191918;
          color: #F6F5F1;
          font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif;
          font-size: 12.5px;
          font-weight: 500;
          letter-spacing: -0.01em;
          box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
          cursor: pointer;
          user-select: none;
          transform-origin: center bottom;
          opacity: 1;
          transform: scale(1);
          transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), opacity 140ms cubic-bezier(0.23, 1, 0.32, 1);
        }
        .pill[data-entering="true"] {
          opacity: 0;
          transform: scale(0.95);
        }
        .pill:active {
          transform: scale(0.97);
        }
        @media (hover: hover) and (pointer: fine) {
          .pill:hover {
            background: #282825;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .pill { transition: opacity 120ms ease; }
          .pill[data-entering="true"] { transform: none; }
        }
        .glyph {
          width: 14px;
          height: 14px;
          color: #5C88FF;
          flex-shrink: 0;
        }
      `;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pill';
      btn.innerHTML = `
        <svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
          <path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4"/>
        </svg>
        <span>Shadow</span>
      `;
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const text = selectedTextCache;
        hidePill();
        if (!text) return;
        const lang = detectLanguageFromText(text, document.documentElement.lang?.trim() || 'en-US');
        void chrome.runtime.sendMessage({
          type: 'SHADOLO_TRIGGER_SHADOW',
          payload: {
            sourceKind: 'selection',
            sourceUrl: location.href,
            sourceTitle: document.title || location.hostname,
            lang,
            rawText: text,
          },
        } satisfies RuntimeMessage);
      });

      shadow.appendChild(style);
      shadow.appendChild(btn);
      document.documentElement.appendChild(host);
      pillHost = host;
      pillBtn = btn;
      return btn;
    }

    function hidePill(): void {
      if (pillHost) {
        pillHost.style.display = 'none';
      }
      selectedTextCache = '';
    }

    function isEditableTarget(target: EventTarget | null): boolean {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    }

    const onMouseUp = (ev: MouseEvent) => {
      if (ev.button !== 0 || isEditableTarget(ev.target)) return;
      if (pillHost && ev.composedPath().includes(pillHost)) return;

      requestAnimationFrame(() => {
        const sel = window.getSelection();
        const text = sel?.toString().trim() ?? '';
        if (text.length < 3 || text.length > 1400 || !sel || sel.rangeCount === 0) {
          hidePill();
          return;
        }
        const rect = sel.getRangeAt(0).getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
          hidePill();
          return;
        }

        selectedTextCache = text;
        const btn = ensurePill();
        if (!pillHost) return;

        const left = Math.max(12, Math.min(window.innerWidth - 110, rect.left + rect.width / 2 - 44));
        const top = rect.top > 48 ? rect.top - 40 : rect.bottom + 8;

        pillHost.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
        btn.dataset.entering = 'true';
        pillHost.style.display = 'block';
        requestAnimationFrame(() => {
          btn.dataset.entering = 'false';
        });
      });
    };

    const onMouseDown = (ev: MouseEvent) => {
      if (pillHost && !ev.composedPath().includes(pillHost)) {
        hidePill();
      }
    };

    // Global Shift+Space Push-to-Talk forwarding when browsing page (capture phase prevents Netflix/YouTube Space pause conflict)
    let pttHeld = false;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.shiftKey && ev.code === 'Space' && !ev.repeat && !isEditableTarget(ev.target)) {
        pttHeld = true;
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        void chrome.runtime.sendMessage({
          type: 'SHADOLO_PTT_GLOBAL',
          pressed: true,
        } satisfies RuntimeMessage).catch(() => {});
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
        void chrome.runtime.sendMessage({
          type: 'SHADOLO_PTT_GLOBAL',
          pressed: false,
        } satisfies RuntimeMessage).catch(() => {});
      }
    };

    document.addEventListener('mouseup', onMouseUp, { passive: true });
    document.addEventListener('mousedown', onMouseDown, { passive: true });
    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('keyup', onKeyUp, { capture: true });
    window.addEventListener('scroll', hidePill, { passive: true });

    // --- 5. Runtime Message Handler ---
    const onMessage = (
      msg: RuntimeMessage,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (res: unknown) => void,
    ) => {
      if (msg.type === 'SHADOLO_EXTRACT_AUTO') {
        // 1. YouTube watch page -> native captions
        if (/youtube\.com\/watch/i.test(location.href)) {
          void requestYouTubeCaptions()
            .then((data) => {
              const video = getVideo();
              sendResponse({
                ok: true,
                payload: {
                  sourceKind: 'youtube',
                  sourceUrl: location.href,
                  sourceTitle: document.title.replace(/\s*-\s*YouTube$/, '').trim() || 'YouTube Video',
                  videoId: data.videoId,
                  tracks: data.tracks,
                  activeTrackLang: data.activeTrackLang,
                  segments: data.segments,
                  startTimeMs: video ? Math.round(video.currentTime * 1000) : 0,
                },
              });
            })
            .catch((err) => {
              sendResponse({
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              });
            });
          return true;
        }

        // 1b. Netflix watch page -> native subtitles
        if (/netflix\.com\/watch\/\d+/i.test(location.href)) {
          void requestNetflixBridge<NetflixCaptionBridgeResult>('getNetflixCaptions')
            .then((data) => {
              sendResponse({
                ok: true,
                payload: {
                  sourceKind: 'netflix',
                  sourceUrl: data.sourceUrl,
                  sourceTitle: data.sourceTitle,
                  videoId: data.videoId,
                  tracks: data.tracks,
                  activeTrackLang: data.activeTrackLang,
                  activeTrackId: data.activeTrackId,
                  segments: data.segments,
                  startTimeMs: data.currentTimeMs,
                },
              });
            })
            .catch((err) => {
              sendResponse({
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              });
            });
          return true;
        }

        // 2. Active text selection on page -> shadow highlighted text directly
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

        // 3. Full article / webpage text extraction
        try {
          const extracted = extractArticleText();
          if (!extracted.text) {
            sendResponse({ ok: false, error: 'No readable text found on this page.' });
            return false;
          }
          sendResponse({
            ok: true,
            payload: {
              sourceKind: 'article',
              sourceUrl: location.href,
              sourceTitle: extracted.title,
              lang: extracted.lang,
              rawText: extracted.text,
            },
          });
        } catch (err) {
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : 'Article extraction failed.',
          });
        }
        return false;
      }

      if (msg.type === 'SHADOLO_EXTRACT_ARTICLE') {
        try {
          const extracted = extractArticleText();
          if (!extracted.text) {
            sendResponse({ ok: false, error: 'No readable text found on this page.' });
            return false;
          }
          sendResponse({
            ok: true,
            payload: {
              sourceKind: 'article',
              sourceUrl: location.href,
              sourceTitle: extracted.title,
              lang: extracted.lang,
              rawText: extracted.text,
            },
          });
        } catch (err) {
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : 'Article extraction failed.',
          });
        }
        return false;
      }

      if (msg.type === 'SHADOLO_EXTRACT_VIDEO') {
        if (isNetflix) {
          void requestNetflixBridge<NetflixCaptionBridgeResult>('getNetflixCaptions', {
            preferredLang: msg.preferredLang,
            preferredTrackId: msg.preferredTrackId,
          })
            .then((data) => {
              sendResponse({
                ok: true,
                payload: {
                  sourceKind: 'netflix',
                  sourceUrl: data.sourceUrl,
                  sourceTitle: data.sourceTitle,
                  videoId: data.videoId,
                  tracks: data.tracks,
                  activeTrackLang: data.activeTrackLang,
                  activeTrackId: data.activeTrackId,
                  segments: data.segments,
                  startTimeMs: data.currentTimeMs,
                },
              });
            })
            .catch((err) => {
              sendResponse({
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              });
            });
          return true;
        }

        void requestYouTubeCaptions(msg.preferredLang)
          .then((data) => {
            const video = getVideo();
            sendResponse({
              ok: true,
              payload: {
                sourceKind: 'youtube',
                sourceUrl: location.href,
                sourceTitle: document.title.replace(/\s*-\s*YouTube$/, '').trim() || 'YouTube Video',
                videoId: data.videoId,
                tracks: data.tracks,
                activeTrackLang: data.activeTrackLang,
                segments: data.segments,
                startTimeMs: video ? Math.round(video.currentTime * 1000) : 0,
              },
            });
          })
          .catch((err) => {
            sendResponse({
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          });
        return true;
      }

      if (msg.type === 'SHADOLO_VIDEO_PLAY_SEGMENT') {
        if (isNetflix) {
          void requestNetflixBridge('playSegment', {
            startMs: msg.startMs,
            endMs: msg.endMs,
            rate: msg.rate,
          }, 4000)
            .then(() => sendResponse({ ok: true }))
            .catch((err) =>
              sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
            );
          return true;
        }
        playYouTubeSegment(msg.startMs, msg.endMs, msg.rate);
        sendResponse({ ok: true });
        return false;
      }

      if (msg.type === 'SHADOLO_VIDEO_PAUSE') {
        if (isNetflix) {
          void requestNetflixBridge('pause', undefined, 3000)
            .then(() => sendResponse({ ok: true }))
            .catch(() => sendResponse({ ok: true }));
          return true;
        }
        stopWatchingSegment();
        getVideo()?.pause();
        sendResponse({ ok: true });
        return false;
      }

      if (msg.type === 'SHADOLO_VIDEO_SET_RATE') {
        if (isNetflix) {
          void requestNetflixBridge('setRate', { rate: msg.rate }, 3000)
            .then(() => sendResponse({ ok: true }))
            .catch(() => sendResponse({ ok: true }));
          return true;
        }
        const video = getVideo();
        if (video) video.playbackRate = msg.rate;
        sendResponse({ ok: true });
        return false;
      }

      return false;
    };

    chrome.runtime.onMessage.addListener(onMessage);

    ctx.onInvalidated(() => {
      win.__SHADOLO_CONTENT_ACTIVE__ = false;
      stopWatchingSegment();
      if (isNetflix) {
        window.removeEventListener('shadolo-nf-event', onNetflixBridgeEvent);
      }
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('keyup', onKeyUp, { capture: true });
      window.removeEventListener('scroll', hidePill);
      chrome.runtime.onMessage.removeListener(onMessage);
      pillHost?.remove();
    });
  },
});
