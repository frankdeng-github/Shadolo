import type { IncomingContentPayload, RuntimeMessage } from '../core/types';

const PENDING_PAYLOAD_KEY = 'shadolo_pending_payload';

export default defineBackground(() => {
  // Clicking the toolbar icon opens the Side Panel immediately.
  if (chrome.sidePanel?.setPanelBehavior) {
    void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }

  chrome.runtime.onInstalled.addListener(() => {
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
      message.type === 'SHADOLO_YT_PLAY_SEGMENT' ||
      message.type === 'SHADOLO_YT_PAUSE' ||
      message.type === 'SHADOLO_YT_SET_RATE'
    ) {
      chrome.tabs
        .sendMessage(message.tabId, message)
        .then((res) => sendResponse(res ?? { ok: true }))
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
      return true;
    }

    if (message.type === 'SHADOLO_REQUEST_ACTIVE_TAB_CONTEXT') {
      void (async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id || !tab.url) {
          sendResponse({ ok: false, error: 'No active tab found.' });
          return;
        }
        const isYouTube = /youtube\.com\/watch/i.test(tab.url);
        try {
          const response = await chrome.tabs.sendMessage(tab.id, {
            type: isYouTube ? 'SHADOLO_EXTRACT_YOUTUBE' : 'SHADOLO_EXTRACT_ARTICLE',
          } satisfies RuntimeMessage);
          if (response?.ok && response.payload) {
            sendResponse({ ok: true, payload: { ...response.payload, tabId: tab.id } });
          } else {
            sendResponse({
              ok: false,
              error: response?.error || 'Could not extract content from this page.',
            });
          }
        } catch {
          sendResponse({
            ok: false,
            error: 'Refresh this tab once so Shadolo can attach to the page.',
          });
        }
      })();
      return true;
    }

    return false;
  });
});
