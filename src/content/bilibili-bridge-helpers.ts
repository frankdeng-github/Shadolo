import {
  extractBilibiliPlayerSubtitleInfo,
  extractWbiKeyFromUrl,
  normalizeBilibiliSubtitleUrl,
  signWbiParams,
  type BilibiliPlayerSubtitleInfo,
  type ParsedBilibiliUrl,
} from '../core/bilibili-subtitles';
import { logIgnoredError } from '../core/log';

export interface BilibiliPlayerApi {
  seek?: (positionSec: number) => void;
  play?: () => void;
  pause?: () => void;
  getCurrentTime?: () => number;
  getDuration?: () => number;
  isPaused?: () => boolean;
  setPlaybackRate?: (rate: number) => void;
  getPlaybackRate?: () => number;
  getManifest?: () => Record<string, unknown> | null;
  getVideoInfo?: () => Record<string, unknown> | null;
  getMediaInfo?: () => Record<string, unknown> | null;
}

export interface BilibiliMediaLikeElement extends HTMLElement {
  currentTime: number;
  playbackRate: number;
  paused: boolean;
  seeking?: boolean;
  play: () => Promise<void> | void;
  pause: () => void;
  requestVideoFrameCallback?: (cb: () => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
}

export interface BilibiliLiveMediaContext {
  bvid?: string;
  aid?: number;
  cid?: number;
  epId?: number;
  page: number;
  title?: string;
  partTitle?: string;
}

export interface SniffedBilibiliSubtitle {
  raw: string;
  url: string;
  capturedAt: number;
}

interface CachedWbiKeys {
  imgKey: string;
  subKey: string;
  fetchedAt: number;
}

export interface ShadoloBilibiliSharedState {
  playerInfosByCid: Map<number, BilibiliPlayerSubtitleInfo>;
  playerInfosByBvid: Map<string, BilibiliPlayerSubtitleInfo>;
  sniffedSubtitlesByUrl: Map<string, SniffedBilibiliSubtitle>;
  wbiKeys: CachedWbiKeys | null;
  fetchHooked: boolean;
  xhrHooked: boolean;
  requestHandler?: (event: Event) => void;
  pingHandler?: (event: Event) => void;
  popstateHandler?: () => void;
}

const MAX_PLAYER_CACHE = 24;
const MAX_SNIFF_CACHE = 20;
const MAX_SNIFF_BYTES = 4 * 1024 * 1024;
const WBI_KEY_TTL_MS = 30 * 60 * 1000;

export function getSharedBilibiliState(): ShadoloBilibiliSharedState {
  const win = window as unknown as { __SHADOLO_BILI_STATE__?: ShadoloBilibiliSharedState };
  if (!win.__SHADOLO_BILI_STATE__) {
    win.__SHADOLO_BILI_STATE__ = {
      playerInfosByCid: new Map(),
      playerInfosByBvid: new Map(),
      sniffedSubtitlesByUrl: new Map(),
      wbiKeys: null,
      fetchHooked: false,
      xhrHooked: false,
    };
  }
  return win.__SHADOLO_BILI_STATE__;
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

function isPlayerV2Url(rawUrl: string): boolean {
  return /api\.bilibili\.com\/x\/player\/(wbi\/)?v2(\?|$)/i.test(rawUrl);
}

function isSubtitleJsonUrl(rawUrl: string): boolean {
  return /hdslb\.com\/bfs\/(ai_)?subtitle\//i.test(rawUrl);
}

function parseQueryHint(rawUrl: string): { cid?: number; bvid?: string; aid?: number } {
  try {
    const u = new URL(rawUrl, location.href);
    const cid = Number.parseInt(u.searchParams.get('cid') || '', 10);
    const aid = Number.parseInt(u.searchParams.get('aid') || '', 10);
    const bvid = u.searchParams.get('bvid') || undefined;
    return {
      ...(Number.isFinite(cid) && cid > 0 ? { cid } : {}),
      ...(Number.isFinite(aid) && aid > 0 ? { aid } : {}),
      ...(bvid ? { bvid } : {}),
    };
  } catch {
    return {};
  }
}

function recordPlayerV2Payload(
  shared: ShadoloBilibiliSharedState,
  reqUrl: string,
  rawText: string,
): void {
  if (!rawText || rawText.length > MAX_SNIFF_BYTES) return;
  try {
    const parsed = JSON.parse(rawText) as unknown;
    const info = extractBilibiliPlayerSubtitleInfo(parsed);
    if (!info) return;

    const hint = parseQueryHint(reqUrl);
    const cid = info.cid ?? hint.cid;
    const bvid = info.bvid ?? hint.bvid;
    const aid = info.aid ?? hint.aid;
    const enriched: BilibiliPlayerSubtitleInfo = {
      ...info,
      ...(cid ? { cid } : {}),
      ...(bvid ? { bvid } : {}),
      ...(aid ? { aid } : {}),
    };

    if (cid) setBoundedMap(shared.playerInfosByCid, cid, enriched, MAX_PLAYER_CACHE);
    if (bvid) setBoundedMap(shared.playerInfosByBvid, bvid, enriched, MAX_PLAYER_CACHE);
  } catch (err) {
    logIgnoredError('bilibili-bridge:record-player-v2', err);
  }
}

function recordSubtitlePayload(
  shared: ShadoloBilibiliSharedState,
  reqUrl: string,
  rawText: string,
): void {
  if (!rawText || rawText.length < 16 || rawText.length > MAX_SNIFF_BYTES) return;
  if (!rawText.trimStart().startsWith('{')) return;
  const normalizedUrl = normalizeBilibiliSubtitleUrl(reqUrl) || reqUrl;
  setBoundedMap(
    shared.sniffedSubtitlesByUrl,
    normalizedUrl,
    { raw: rawText, url: normalizedUrl, capturedAt: Date.now() },
    MAX_SNIFF_CACHE,
  );
}

function installFetchSniffHook(shared: ShadoloBilibiliSharedState): void {
  if (shared.fetchHooked || typeof window.fetch !== 'function') return;
  shared.fetchHooked = true;
  const origFetch = window.fetch;

  window.fetch = function shadoloBiliFetch(input: RequestInfo | URL, init?: RequestInit) {
    const reqUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    const promise = origFetch.call(this, input, init);
    if (isPlayerV2Url(reqUrl) || isSubtitleJsonUrl(reqUrl)) {
      void promise
        .then((resp) => {
          if (!resp.ok) return;
          const cloned = resp.clone();
          return cloned.text().then((text) => {
            if (isPlayerV2Url(reqUrl)) {
              recordPlayerV2Payload(shared, reqUrl, text);
            } else {
              recordSubtitlePayload(shared, reqUrl, text);
            }
          });
        })
        .catch((err) => logIgnoredError('bilibili-bridge:fetch-sniff', err));
    }
    return promise;
  };
}

function installXhrSniffHook(shared: ShadoloBilibiliSharedState): void {
  if (shared.xhrHooked || typeof XMLHttpRequest === 'undefined') return;
  shared.xhrHooked = true;
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function shadoloBiliXhrOpen(
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    try {
      (this as XMLHttpRequest & { __shadoloBiliUrl?: string }).__shadoloBiliUrl =
        typeof url === 'string' ? url : url.toString();
    } catch (err) {
      logIgnoredError('bilibili-bridge:xhr-open', err);
    }
    return origOpen.apply(this, [method, url, ...rest] as Parameters<typeof origOpen>);
  };

  XMLHttpRequest.prototype.send = function shadoloBiliXhrSend(
    body?: Document | XMLHttpRequestBodyInit | null,
  ) {
    try {
      const xhr = this as XMLHttpRequest & {
        __shadoloBiliUrl?: string;
        __shadoloBiliBound?: boolean;
      };
      const reqUrl = xhr.__shadoloBiliUrl ?? '';
      if ((isPlayerV2Url(reqUrl) || isSubtitleJsonUrl(reqUrl)) && !xhr.__shadoloBiliBound) {
        xhr.__shadoloBiliBound = true;
        xhr.addEventListener('load', () => {
          try {
            if (xhr.responseType !== '' && xhr.responseType !== 'text') return;
            const text = xhr.responseText;
            if (isPlayerV2Url(reqUrl)) {
              recordPlayerV2Payload(shared, reqUrl, text);
            } else {
              recordSubtitlePayload(shared, reqUrl, text);
            }
          } catch (err) {
            logIgnoredError('bilibili-bridge:xhr-load', err);
          }
        });
      }
    } catch (err) {
      logIgnoredError('bilibili-bridge:xhr-send', err);
    }
    return origSend.call(this, body);
  };
}

export function installReadOnlyBilibiliHooks(shared: ShadoloBilibiliSharedState): void {
  installFetchSniffHook(shared);
  installXhrSniffHook(shared);
}

export function getBilibiliPlayer(): BilibiliPlayerApi | null {
  try {
    const p = (window as unknown as { player?: BilibiliPlayerApi }).player;
    if (p && typeof p === 'object') return p;
    return null;
  } catch {
    return null;
  }
}

function isMediaLike(el: Element | null): el is BilibiliMediaLikeElement {
  if (!el) return false;
  const m = el as Partial<BilibiliMediaLikeElement>;
  return typeof m.play === 'function' && typeof m.pause === 'function' && typeof m.currentTime === 'number';
}

export function getBilibiliVideoElement(): BilibiliMediaLikeElement | null {
  const wrap = document.querySelector('.bpx-player-video-wrap, #bilibili-player');
  if (wrap) {
    const innerVideo = wrap.querySelector('video');
    if (isMediaLike(innerVideo)) return innerVideo;
    const innerBwp = wrap.querySelector('bwp-video');
    if (innerBwp) {
      const shadowVideo = innerBwp.shadowRoot?.querySelector('video') ?? null;
      if (isMediaLike(shadowVideo)) return shadowVideo;
      if (isMediaLike(innerBwp)) return innerBwp;
    }
  }

  const anyVideo = document.querySelector('video');
  if (isMediaLike(anyVideo)) return anyVideo;
  const anyBwp = document.querySelector('bwp-video');
  if (anyBwp) {
    const shadowVideo = anyBwp.shadowRoot?.querySelector('video') ?? null;
    if (isMediaLike(shadowVideo)) return shadowVideo;
    if (isMediaLike(anyBwp)) return anyBwp;
  }
  return null;
}

export function readCurrentTimeMs(
  player: BilibiliPlayerApi | null,
  video: BilibiliMediaLikeElement | null,
): number {
  try {
    if (typeof player?.getCurrentTime === 'function') {
      const sec = player.getCurrentTime();
      if (Number.isFinite(sec) && sec >= 0) return Math.round(sec * 1000);
    }
  } catch (err) {
    logIgnoredError('bilibili-bridge:get-time', err);
  }
  return video && Number.isFinite(video.currentTime) ? Math.round(video.currentTime * 1000) : 0;
}

export function readIsPaused(
  player: BilibiliPlayerApi | null,
  video: BilibiliMediaLikeElement | null,
): boolean {
  try {
    if (typeof player?.isPaused === 'function') return Boolean(player.isPaused());
  } catch (err) {
    logIgnoredError('bilibili-bridge:is-paused', err);
  }
  return Boolean(video?.paused);
}

export function pauseBilibiliPlayer(
  player: BilibiliPlayerApi | null,
  video: BilibiliMediaLikeElement | null,
): void {
  try {
    if (typeof player?.pause === 'function') {
      player.pause();
      return;
    }
  } catch (err) {
    logIgnoredError('bilibili-bridge:pause', err);
  }
  video?.pause();
}

export function applyBilibiliPlaybackRate(
  player: BilibiliPlayerApi | null,
  video: BilibiliMediaLikeElement | null,
  rate: number,
): void {
  if (typeof player?.setPlaybackRate === 'function') {
    try {
      player.setPlaybackRate(rate);
    } catch (err) {
      logIgnoredError('bilibili-bridge:set-rate', err);
    }
  }
  if (video && Math.abs(video.playbackRate - rate) > 0.01) {
    video.playbackRate = rate;
  }
}

export function seekAndPlayBilibili(
  player: BilibiliPlayerApi | null,
  video: BilibiliMediaLikeElement | null,
  startMs: number,
): void {
  const startSec = Math.max(0, startMs / 1000);
  try {
    if (typeof player?.seek === 'function') {
      player.seek(startSec);
      if (typeof player.play === 'function') {
        player.play();
        return;
      }
      if (video) {
        void Promise.resolve(video.play()).catch(() => {});
        return;
      }
    }
  } catch (err) {
    logIgnoredError('bilibili-bridge:seek-play', err);
  }
  if (video) {
    video.currentTime = startSec;
    void Promise.resolve(video.play()).catch(() => {});
  }
}

export function emitBilibiliBridgeEvent(detail: Record<string, unknown>): void {
  window.dispatchEvent(new CustomEvent('shadolo-bili-event', { detail }));
}

function asObj(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function readNum(val: unknown): number | undefined {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : undefined;
}

function readStr(val: unknown): string | undefined {
  return typeof val === 'string' && val.trim() ? val.trim() : undefined;
}

function readContextFromLivePlayer(parsed: ParsedBilibiliUrl): Partial<BilibiliLiveMediaContext> {
  const player = getBilibiliPlayer();
  if (!player) return {};

  const candidates = [
    player.getManifest?.(),
    player.getVideoInfo?.(),
    player.getMediaInfo?.(),
  ];

  for (const raw of candidates) {
    const obj = asObj(raw);
    if (!obj) continue;
    const bvid = readStr(obj.bvid);
    const aid = readNum(obj.aid);
    const cid = readNum(obj.cid);
    const epId = readNum(obj.epId ?? obj.ep_id);
    const page = readNum(obj.p) ?? parsed.page;

    // Guard against stale player state when URL already navigated to another bvid
    if (parsed.bvid && bvid && bvid !== parsed.bvid) continue;
    if (parsed.epId && epId && String(epId) !== parsed.epId) continue;

    if (cid) {
      return { bvid, aid, cid, epId, page };
    }
  }
  return {};
}

function readContextFromInitialState(parsed: ParsedBilibiliUrl): Partial<BilibiliLiveMediaContext> {
  const state = asObj((window as unknown as { __INITIAL_STATE__?: unknown }).__INITIAL_STATE__);
  if (!state) return {};

  // Bangumi / PGC
  if (parsed.kind === 'bangumi') {
    const epInfo = asObj(state.epInfo);
    const epList = Array.isArray(state.epList) ? state.epList : [];
    const targetEp =
      (parsed.epId
        ? epList.map(asObj).find((e) => e && String(e.id) === parsed.epId)
        : undefined) ?? epInfo;

    if (targetEp) {
      const epId = readNum(targetEp.id);
      if (!parsed.epId || String(epId) === parsed.epId) {
        const mediaInfo = asObj(state.mediaInfo);
        const mediaTitle = readStr(mediaInfo?.title);
        const epTitle = readStr(targetEp.longTitle) || readStr(targetEp.titleFormat) || readStr(targetEp.share_copy);
        return {
          bvid: readStr(targetEp.bvid),
          aid: readNum(targetEp.aid),
          cid: readNum(targetEp.cid),
          epId,
          page: 1,
          title: mediaTitle && epTitle ? `${mediaTitle} · ${epTitle}` : epTitle || mediaTitle,
        };
      }
    }
    return {};
  }

  // Standard UGC video
  const videoData = asObj(state.videoData);
  const stateBvid = readStr(videoData?.bvid) || readStr(state.bvid);
  const stateAid = readNum(videoData?.aid) || readNum(state.aid);

  if (parsed.bvid && stateBvid && stateBvid !== parsed.bvid) return {};
  if (parsed.aid && stateAid && String(stateAid) !== parsed.aid) return {};

  const pages = Array.isArray(videoData?.pages) ? videoData.pages.map(asObj).filter(Boolean) : [];
  const targetPageObj =
    pages.find((p) => readNum(p?.page) === parsed.page) ?? pages[parsed.page - 1];
  const cid = readNum(targetPageObj?.cid) ?? (parsed.page === 1 ? readNum(videoData?.cid) : undefined);

  if (!cid) return {};
  return {
    bvid: stateBvid ?? parsed.bvid,
    aid: stateAid ?? readNum(parsed.aid),
    cid,
    page: parsed.page,
    title: readStr(videoData?.title),
    partTitle: pages.length > 1 ? readStr(targetPageObj?.part) : undefined,
  };
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 4500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLiveMediaContextViaApi(
  parsed: ParsedBilibiliUrl,
): Promise<Partial<BilibiliLiveMediaContext>> {
  try {
    if (parsed.kind === 'bangumi' && (parsed.epId || parsed.ssId)) {
      const qs = parsed.epId ? `ep_id=${encodeURIComponent(parsed.epId)}` : `season_id=${encodeURIComponent(parsed.ssId!)}`;
      const resp = await fetchWithTimeout(
        `https://api.bilibili.com/pgc/view/web/season?${qs}`,
        { credentials: 'include' },
      );
      if (!resp.ok) return {};
      const json = asObj(await resp.json());
      const result = asObj(json?.result);
      const episodes = Array.isArray(result?.episodes) ? result.episodes.map(asObj).filter(Boolean) : [];
      const ep =
        (parsed.epId ? episodes.find((e) => e && String(e.id) === parsed.epId) : undefined) ??
        episodes[0];
      if (!ep) return {};
      const seasonTitle = readStr(result?.season_title) || readStr(result?.title);
      const epTitle = readStr(ep.long_title) || readStr(ep.share_copy) || readStr(ep.title);
      return {
        bvid: readStr(ep.bvid),
        aid: readNum(ep.aid),
        cid: readNum(ep.cid),
        epId: readNum(ep.id),
        page: 1,
        title: seasonTitle && epTitle ? `${seasonTitle} · ${epTitle}` : epTitle || seasonTitle,
      };
    }

    if (parsed.bvid || parsed.aid) {
      const qs = parsed.bvid
        ? `bvid=${encodeURIComponent(parsed.bvid)}`
        : `aid=${encodeURIComponent(parsed.aid!)}`;
      const resp = await fetchWithTimeout(
        `https://api.bilibili.com/x/web-interface/view?${qs}`,
        { credentials: 'include' },
      );
      if (!resp.ok) return {};
      const json = asObj(await resp.json());
      const data = asObj(json?.data);
      if (!data) return {};
      const pages = Array.isArray(data.pages) ? data.pages.map(asObj).filter(Boolean) : [];
      const targetPageObj =
        pages.find((p) => readNum(p?.page) === parsed.page) ?? pages[parsed.page - 1];
      return {
        bvid: readStr(data.bvid) ?? parsed.bvid,
        aid: readNum(data.aid) ?? readNum(parsed.aid),
        cid: readNum(targetPageObj?.cid) ?? readNum(data.cid),
        page: parsed.page,
        title: readStr(data.title),
        partTitle: pages.length > 1 ? readStr(targetPageObj?.part) : undefined,
      };
    }
  } catch (err) {
    logIgnoredError('bilibili-bridge:fetch-media-ctx', err);
  }
  return {};
}

export async function resolveBilibiliMediaContext(
  parsed: ParsedBilibiliUrl,
): Promise<BilibiliLiveMediaContext> {
  const fromPlayer = readContextFromLivePlayer(parsed);
  const fromInitial = readContextFromInitialState(parsed);

  const merged: BilibiliLiveMediaContext = {
    page: parsed.page,
    bvid: fromPlayer.bvid ?? fromInitial.bvid ?? parsed.bvid,
    aid: fromPlayer.aid ?? fromInitial.aid ?? readNum(parsed.aid),
    cid: fromPlayer.cid ?? fromInitial.cid,
    epId: fromPlayer.epId ?? fromInitial.epId ?? readNum(parsed.epId),
    title: fromInitial.title,
    partTitle: fromInitial.partTitle,
  };

  if (merged.cid && (merged.bvid || merged.aid)) {
    return merged;
  }

  const fromApi = await fetchLiveMediaContextViaApi(parsed);
  return {
    page: parsed.page,
    bvid: merged.bvid ?? fromApi.bvid,
    aid: merged.aid ?? fromApi.aid,
    cid: merged.cid ?? fromApi.cid,
    epId: merged.epId ?? fromApi.epId,
    title: merged.title ?? fromApi.title,
    partTitle: merged.partTitle ?? fromApi.partTitle,
  };
}

async function getWbiKeys(shared: ShadoloBilibiliSharedState): Promise<CachedWbiKeys | null> {
  if (shared.wbiKeys && Date.now() - shared.wbiKeys.fetchedAt < WBI_KEY_TTL_MS) {
    return shared.wbiKeys;
  }
  try {
    const resp = await fetchWithTimeout('https://api.bilibili.com/x/web-interface/nav', {
      credentials: 'include',
    });
    if (!resp.ok) return null;
    const json = asObj(await resp.json());
    const data = asObj(json?.data);
    const wbiImg = asObj(data?.wbi_img);
    const imgKey = extractWbiKeyFromUrl(readStr(wbiImg?.img_url));
    const subKey = extractWbiKeyFromUrl(readStr(wbiImg?.sub_url));
    if (!imgKey || !subKey) return null;
    shared.wbiKeys = { imgKey, subKey, fetchedAt: Date.now() };
    return shared.wbiKeys;
  } catch (err) {
    logIgnoredError('bilibili-bridge:wbi-nav', err);
    return null;
  }
}

export async function fetchBilibiliPlayerSubtitleInfoViaApi(
  shared: ShadoloBilibiliSharedState,
  ctx: BilibiliLiveMediaContext,
): Promise<BilibiliPlayerSubtitleInfo | null> {
  if (!ctx.cid) return null;

  const baseParams: Record<string, string | number> = { cid: ctx.cid };
  if (ctx.aid) baseParams.aid = ctx.aid;
  else if (ctx.bvid) baseParams.bvid = ctx.bvid;

  // Try WBI-signed endpoint first
  const keys = await getWbiKeys(shared);
  if (keys) {
    try {
      const signed = signWbiParams(baseParams, keys.imgKey, keys.subKey);
      const resp = await fetchWithTimeout(
        `https://api.bilibili.com/x/player/wbi/v2?${signed}`,
        { credentials: 'include' },
      );
      if (resp.ok) {
        const info = extractBilibiliPlayerSubtitleInfo(await resp.json());
        if (info) {
          const enriched = { ...info, cid: ctx.cid, aid: ctx.aid ?? info.aid, bvid: ctx.bvid ?? info.bvid };
          setBoundedMap(shared.playerInfosByCid, ctx.cid, enriched, MAX_PLAYER_CACHE);
          if (enriched.bvid) setBoundedMap(shared.playerInfosByBvid, enriched.bvid, enriched, MAX_PLAYER_CACHE);
          return enriched;
        }
      }
    } catch (err) {
      logIgnoredError('bilibili-bridge:player-wbi-v2', err);
    }
  }

  // Fallback to non-WBI /x/player/v2
  try {
    const qs = new URLSearchParams(
      Object.entries(baseParams).map(([k, v]) => [k, String(v)]),
    ).toString();
    const resp = await fetchWithTimeout(
      `https://api.bilibili.com/x/player/v2?${qs}`,
      { credentials: 'include' },
    );
    if (!resp.ok) return null;
    const info = extractBilibiliPlayerSubtitleInfo(await resp.json());
    if (info) {
      const enriched = { ...info, cid: ctx.cid, aid: ctx.aid ?? info.aid, bvid: ctx.bvid ?? info.bvid };
      setBoundedMap(shared.playerInfosByCid, ctx.cid, enriched, MAX_PLAYER_CACHE);
      return enriched;
    }
  } catch (err) {
    logIgnoredError('bilibili-bridge:player-v2', err);
  }
  return null;
}

export async function fetchBilibiliSubtitleJson(
  url: string,
  shared: ShadoloBilibiliSharedState,
): Promise<string | null> {
  const normalized = normalizeBilibiliSubtitleUrl(url);
  if (!normalized) return null;

  const cached = shared.sniffedSubtitlesByUrl.get(normalized);
  if (cached?.raw) return cached.raw;

  try {
    // Use credentials: 'omit' so hdslb.com ACAO: * never fails browser CORS checks
    const resp = await fetchWithTimeout(normalized, { credentials: 'omit' }, 5000);
    if (!resp.ok) return null;
    const text = await resp.text();
    if (text.trim().startsWith('{')) {
      recordSubtitlePayload(shared, normalized, text);
      return text;
    }
  } catch (err) {
    logIgnoredError('bilibili-bridge:fetch-sub-json', err);
  }
  return null;
}

export function findLiveSubtitleUrlsFromPerformance(): string[] {
  try {
    const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const seen = new Set<string>();
    const urls: string[] = [];
    for (let i = entries.length - 1; i >= 0; i--) {
      const name = entries[i]?.name ?? '';
      if (!isSubtitleJsonUrl(name)) continue;
      const norm = normalizeBilibiliSubtitleUrl(name);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        urls.push(norm);
      }
    }
    return urls;
  } catch {
    return [];
  }
}

export function getBilibiliTitle(
  parsed: ParsedBilibiliUrl,
  ctx: BilibiliLiveMediaContext,
): string {
  const domTitle =
    document.querySelector<HTMLElement>('h1.video-title, .video-title, [class*="mediainfo_mediaTitle"]')?.textContent?.trim() ||
    '';
  const cleanedDocTitle = document.title
    .replace(/_哔哩哔哩_bilibili$/i, '')
    .replace(/\s*-\s*哔哩哔哩$/i, '')
    .trim();

  const baseTitle = domTitle || ctx.title || cleanedDocTitle || `Bilibili ${parsed.videoKey}`;
  if (ctx.page > 1 && ctx.partTitle && !baseTitle.includes(ctx.partTitle)) {
    return `${baseTitle} · P${ctx.page} ${ctx.partTitle}`;
  }
  return baseTitle;
}
