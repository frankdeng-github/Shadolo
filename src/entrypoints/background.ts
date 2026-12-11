import type { IncomingContentPayload, RuntimeMessage } from '../core/types';
import { logIgnoredError } from '../core/log';

const PENDING_PAYLOAD_KEY = 'shadolo_pending_payload';

async function deliverPayloadToSidePanel(payload: IncomingContentPayload): Promise<void> {
  if (chrome.storage.session) {
    await chrome.storage.session.set({ [PENDING_PAYLOAD_KEY]: payload });
  }
  try {
    await chrome.runtime.sendMessage({
      type: 'SHADOLO_LOAD_PAYLOAD',
      payload,
    } satisfies RuntimeMessage);
  } catch (err) {
    // Side Panel may still be mounting; it will consume PENDING_PAYLOAD_KEY on boot.
    logIgnoredError('background:deliver-payload', err);
  }
}

function registerContextMenus(): void {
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
}

async function handleContextMenuClick(
  info: chrome.contextMenus.OnClickData,
  tab?: chrome.tabs.Tab,
): Promise<void> {
  if (!tab?.id) return;
  const tabId = tab.id;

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
    } catch (err) {
      logIgnoredError('background:extract-article', err);
    }
  }
}

async function injectMainWorldBridgeForTab(tabId: number, tabUrl: string): Promise<boolean> {
  if (/youtube\.com\//i.test(tabUrl)) {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      files: ['content-scripts/youtube-bridge.js'],
    });
    return true;
  }
  if (/netflix\.com\//i.test(tabUrl)) {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      files: ['content-scripts/netflix-bridge.js'],
    });
    return true;
  }
  if (/bilibili\.com\//i.test(tabUrl)) {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      files: ['content-scripts/bilibili-bridge.js'],
    });
    return true;
  }
  return false;
}

async function injectContentScriptsForTab(tabId: number, tabUrl: string): Promise<void> {
  await injectMainWorldBridgeForTab(tabId, tabUrl);
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content-scripts/content.js'],
  });
}

async function resolveActiveTab(requestedTabId?: number): Promise<chrome.tabs.Tab | undefined> {
  if (typeof requestedTabId === 'number' && requestedTabId > 0) {
    try {
      const explicitTab = await chrome.tabs.get(requestedTabId);
      if (explicitTab?.id) return explicitTab;
    } catch (err) {
      logIgnoredError('background:resolve-explicit-tab', err);
    }
  }
  let [tab] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true,
    windowType: 'normal',
  });
  if (!tab?.id) {
    [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  }
  if (!tab?.id) {
    [tab] = await chrome.tabs.query({ active: true });
  }
  return tab;
}

async function handleActiveTabContextRequest(
  sendResponse: (res: unknown) => void,
  requestedTabId?: number,
): Promise<void> {
  const tab = await resolveActiveTab(requestedTabId);
  if (!tab?.id) {
    sendResponse({ ok: false, error: 'No active tab found.' });
    return;
  }

  const tabId = tab.id;
  const tabUrl = tab.url || '';
  if (tabUrl && !tabUrl.startsWith('http://') && !tabUrl.startsWith('https://')) {
    sendResponse({
      ok: false,
      error: `Cannot read "${tabUrl.split('/')[0]}//" page. Switch to a webpage, YouTube, Netflix, or Bilibili video.`,
    });
    return;
  }

  const askTab = () =>
    chrome.tabs.sendMessage(tabId, { type: 'SHADOLO_EXTRACT_AUTO' } satisfies RuntimeMessage) as Promise<{
      ok?: boolean;
      payload?: Omit<IncomingContentPayload, 'tabId'>;
      error?: string;
    }>;

  try {
    let response: { ok?: boolean; payload?: Omit<IncomingContentPayload, 'tabId'>; error?: string };
    try {
      response = await askTab();
    } catch (err) {
      logIgnoredError('background:inject-on-demand', err);
      await injectContentScriptsForTab(tabId, tabUrl);
      response = await askTab();
    }

    if (
      !response?.ok &&
      /SHADOLO_(YT|BILI)_BRIDGE_MISSING|timed out/i.test(response?.error ?? '') &&
      (await injectMainWorldBridgeForTab(tabId, tabUrl))
    ) {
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
}

function handleRuntimeMessage(
  message: RuntimeMessage,
  sender: chrome.runtime.MessageSender,
  sendResponse: (res: unknown) => void,
): boolean {
  if (!message || typeof message !== 'object') return false;

  if (message.type === 'SHADOLO_TRIGGER_SHADOW') {
    const tabId = sender.tab?.id;
    if (tabId !== undefined && chrome.sidePanel?.open) {
      void chrome.sidePanel.open({ tabId }).catch(() => {});
    }
    const fullPayload: IncomingContentPayload = { ...message.payload, tabId: tabId ?? -1 };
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
    void handleActiveTabContextRequest(sendResponse, message.tabId);
    return true;
  }

  return false;
}

export default defineBackground(() => {
  if (chrome.sidePanel?.setPanelBehavior) {
    void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }

  chrome.runtime.onInstalled.addListener(({ reason }) => {
    registerContextMenus();
    if (reason === chrome.runtime.OnInstalledReason.INSTALL) {
      void chrome.tabs.create({ url: chrome.runtime.getURL('/guide.html') }).catch(() => {});
    }
  });

  chrome.contextMenus.onClicked.addListener((info, tab) => {
    void handleContextMenuClick(info, tab);
  });

  chrome.commands?.onCommand.addListener(async (command) => {
    if (command !== 'open-shadolo') return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id && chrome.sidePanel?.open) {
      void chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
    }
  });

  chrome.runtime.onMessage.addListener(handleRuntimeMessage);
});
