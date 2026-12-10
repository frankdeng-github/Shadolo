import type { IncomingContentPayload, RuntimeMessage } from '../core/types';

const PENDING_PAYLOAD_KEY = 'shadolo_pending_payload';

export default defineBackground(() => {
  // Clicking the toolbar icon opens the Side Panel immediately.
  if (chrome.sidePanel?.setPanelBehavior) {
    void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }

  chrome.runtime.onInstalled.addListener(({ reason }) => {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: 'shadolo-shadow-selection',
        title: 'Shadow with Shadolo',
        contexts: ['selection'],
      });
      chrome.contextMenus.create({
        id: 'shadolo-extract-article',
        title: 'Extract Article to Shadolo',
        contexts: ['page'],
      });
    });

    if (reason === chrome.runtime.OnInstalledReason.INSTALL) {
      void chrome.tabs.create({ url: chrome.runtime.getURL('/guide.html') }).catch(() => {});
    }
  });

  async function deliverPayloadToSidePanel(payload: IncomingContentPayload): Promise<void> {
    if (chrome.storage.session) {
      await chrome.storage.session.set({ [PENDING_PAYLOAD_KEY]: payload });
    }
    try {
      await chrome.runtime.sendMessage({
        type: 'SHADOLO_LOAD_PAYLOAD',
        payload,
      } satisfies RuntimeMessage);
    } catch {
      // Side Panel may still be mounting; it will consume PENDING_PAYLOAD_KEY on boot.
    }
  }

  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (!tab?.id) return;
    const tabId = tab.id;

    // Must call sidePanel.open synchronously inside user gesture before any await when possible
    if (chrome.sidePanel?.open) {
      void chrome.sidePanel.open({ tabId }).catch(() => {});
    }

    if (info.menuItemId === 'shadolo-shadow-selection' && info.selectionText?.trim()) {
      await deliverPayloadToSidePanel({
        sourceKind: 'selection',
        sourceUrl: tab.url || info.pageUrl || '',
        sourceTitle: tab.title || 'Selected Text',
        tabId,
        rawText: info.selectionText.trim(),
      });
      return;
    }

    if (info.menuItemId === 'shadolo-extract-article') {
      try {
        const res = await chrome.tabs.sendMessage(tabId, {
          type: 'SHADOLO_EXTRACT_ARTICLE',
        } satisfies RuntimeMessage);
        if (res?.ok && res.payload) {
          await deliverPayloadToSidePanel({ ...res.payload, tabId });
        }
      } catch {
        // Ignore non-scriptable pages (chrome://, Web Store)
      }
    }
  });

  chrome.commands?.onCommand.addListener(async (command) => {
    if (command !== 'open-shadolo') return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    if (chrome.sidePanel?.open) {
      void chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
    }
  });

  chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
    if (!message || typeof message !== 'object') return false;

    if (message.type === 'SHADOLO_TRIGGER_SHADOW') {
      const tabId = sender.tab?.id;
      if (tabId !== undefined && chrome.sidePanel?.open) {
        void chrome.sidePanel.open({ tabId }).catch(() => {});
      }
      const fullPayload: IncomingContentPayload = {
        ...message.payload,
        tabId: tabId ?? -1,
      };
      void deliverPayloadToSidePanel(fullPayload).then(() => sendResponse({ ok: true }));
      return true;
    }

    if (
      message.type === 'SHADOLO_VIDEO_PLAY_SEGMENT' ||
      message.type === 'SHADOLO_VIDEO_PAUSE' ||
      message.type === 'SHADOLO_VIDEO_SET_RATE'
    ) {
      chrome.tabs
        .sendMessage(message.tabId, message)
        .then((res) => sendResponse(res ?? { ok: true }))
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
      return true;
    }

    if (message.type === 'SHADOLO_REQUEST_ACTIVE_TAB_CONTEXT') {
      void (async () => {
        let [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (!tab?.id) {
          [tab] = await chrome.tabs.query({ active: true });
        }
        if (!tab?.id) {
          sendResponse({ ok: false, error: 'No active tab found.' });
          return;
        }
        const tabId = tab.id;
        const tabUrl = tab.url || '';
        if (
          tabUrl &&
          !tabUrl.startsWith('http://') &&
          !tabUrl.startsWith('https://')
        ) {
          sendResponse({
            ok: false,
            error: `Cannot read "${tabUrl.split('/')[0]}//" page. Switch to a webpage, YouTube, or Netflix video.`,
          });
          return;
        }

        const askTab = () =>
          chrome.tabs.sendMessage(tabId, {
            type: 'SHADOLO_EXTRACT_AUTO',
          } satisfies RuntimeMessage);

        try {
          let response: { ok?: boolean; payload?: Omit<IncomingContentPayload, 'tabId'>; error?: string };
          try {
            response = await askTab();
          } catch {
            // Tab was already open before install/reload — inject content script on demand and retry once
            if (/youtube\.com\//i.test(tabUrl)) {
              await chrome.scripting.executeScript({
                target: { tabId },
                world: 'MAIN',
                files: ['content-scripts/youtube-bridge.js'],
              });
            } else if (/netflix\.com\//i.test(tabUrl)) {
              await chrome.scripting.executeScript({
                target: { tabId },
                world: 'MAIN',
                files: ['content-scripts/netflix-bridge.js'],
              });
            }
            await chrome.scripting.executeScript({
              target: { tabId },
              files: ['content-scripts/content.js'],
            });
            response = await askTab();
          }

          if (response?.ok && response.payload) {
            sendResponse({ ok: true, payload: { ...response.payload, tabId } });
          } else {
            sendResponse({
              ok: false,
              error: response?.error || 'Could not extract content from this page.',
            });
          }
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err);
          sendResponse({
            ok: false,
            error: `Could not read this tab (${detail}). Try refreshing the page once.`,
          });
        }
      })();
      return true;
    }

    return false;
  });
});
