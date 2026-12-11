import type {
  TranslationEntry,
  TranslationKind,
  TranslationProviderId,
} from './types';
import { normalizeMistakeWord } from './mistakes';
import {
  db,
  getCachedTranslation,
  getCachedTranslationsByKeys,
  putCachedTranslation,
  type ShadoloDatabase,
} from '../storage/db';

const DEFAULT_TARGET_LANG = 'zh-CN';
const DEFAULT_TIMEOUT_MS = 4500;
const MAX_CONCURRENT_REQUESTS = 3;

export interface ChromeTranslatorInstance {
  translate(input: string): Promise<string>;
}

export interface ChromeTranslatorGlobal {
  availability?: (opts: { sourceLanguage: string; targetLanguage: string }) => Promise<string>;
  create: (opts: { sourceLanguage: string; targetLanguage: string }) => Promise<ChromeTranslatorInstance>;
}

export interface TranslationRuntimeOptions {
  targetLang?: string;
  fetchImpl?: typeof fetch;
  database?: ShadoloDatabase;
  translatorGlobal?: ChromeTranslatorGlobal | null;
  timeoutMs?: number;
  allowTranslatorDownload?: boolean;
  bypassMemoryCache?: boolean;
}

const POS_ABBREV_MAP: Record<string, string> = {
  noun: 'n.',
  verb: 'v.',
  adjective: 'adj.',
  adverb: 'adv.',
  preposition: 'prep.',
  conjunction: 'conj.',
  pronoun: 'pron.',
  interjection: 'interj.',
  auxiliary: 'aux.',
  article: 'art.',
  abbreviation: 'abbr.',
};

const memoryCache = new Map<string, TranslationEntry>();
const inFlightRequests = new Map<string, Promise<TranslationEntry | null>>();
const chromeTranslatorPools = new WeakMap<
  ChromeTranslatorGlobal,
  Map<string, Promise<ChromeTranslatorInstance | null>>
>();

let activeNetworkRequests = 0;
const networkWaitQueue: Array<() => void> = [];

function runWithNetworkLimit<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activeNetworkRequests++;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeNetworkRequests--;
          const next = networkWaitQueue.shift();
          if (next) next();
        });
    };
    if (activeNetworkRequests < MAX_CONCURRENT_REQUESTS) {
      start();
    } else {
      networkWaitQueue.push(start);
    }
  });
}

function hashTextKey(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function normalizeSourceLang(lang: string): string {
  const lower = (lang || 'en').trim().toLowerCase();
  const base = lower.split('-')[0] || 'en';
  if (base === 'yue' || base === 'cmn') return 'zh';
  return base;
}

function isPredominantlyChinese(text: string): boolean {
  const compact = text.replace(/[\s\p{P}\p{N}]+/gu, '');
  if (!compact) return false;
  // Contains Hiragana/Katakana => Japanese, not Chinese
  if (/[\u3040-\u30ff]/.test(compact)) return false;
  const hanMatches = compact.match(/[\u4e00-\u9fff]/g);
  return Boolean(hanMatches && hanMatches.length / compact.length >= 0.6);
}

export function shouldSkipTranslation(
  text: string,
  sourceLang: string,
  targetLang = DEFAULT_TARGET_LANG,
): boolean {
  const trimmed = text.trim();
  if (!trimmed || /^[\d\s\p{P}]+$/u.test(trimmed)) return true;
  const srcGroup = normalizeSourceLang(sourceLang);
  const tgtGroup = normalizeSourceLang(targetLang);
  if (srcGroup === tgtGroup) return true;
  if (tgtGroup === 'zh' && isPredominantlyChinese(trimmed)) return true;
  return false;
}

export function buildTranslationCacheKey(
  kind: TranslationKind,
  text: string,
  sourceLang: string,
  targetLang = DEFAULT_TARGET_LANG,
): string {
  const srcGroup = normalizeSourceLang(sourceLang);
  const normalized =
    kind === 'word'
      ? normalizeMistakeWord(text) || text.trim().toLowerCase()
      : text.trim().replace(/\s+/g, ' ');
  const keyBody = normalized.length > 96 ? `h:${normalized.length}:${hashTextKey(normalized)}` : normalized;
  return `${kind}|${srcGroup}|${targetLang}|${keyBody}`;
}

export function getMemoryCachedTranslation(cacheKey: string): TranslationEntry | undefined {
  return memoryCache.get(cacheKey);
}

export function clearMemoryTranslationCache(): void {
  memoryCache.clear();
  inFlightRequests.clear();
}

export async function preloadTranslationCache(
  cacheKeys: string[],
  database: ShadoloDatabase = db,
): Promise<Map<string, TranslationEntry>> {
  const result = new Map<string, TranslationEntry>();
  const missingKeys: string[] = [];
  for (const key of cacheKeys) {
    if (!key) continue;
    const hit = memoryCache.get(key);
    if (hit) {
      result.set(key, hit);
    } else {
      missingKeys.push(key);
    }
  }
  if (missingKeys.length > 0) {
    try {
      const dbHits = await getCachedTranslationsByKeys(missingKeys, database);
      for (const [key, entry] of dbHits) {
        memoryCache.set(key, entry);
        result.set(key, entry);
      }
    } catch {
      // IndexedDB unavailable in restricted contexts; fall back to live requests
    }
  }
  return result;
}

async function fetchJsonWithTimeout(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<unknown | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const resp = await fetchImpl(url, {
      method: 'GET',
      signal: controller?.signal,
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function cleanYoudaoSense(raw: string): string {
  const compact = raw.replace(/\s+/g, ' ').trim();
  if (!compact) return '';
  const posMatch = compact.match(/^([a-z]{1,6}\.)\s*(.*)$/i);
  const pos = posMatch?.[1] ? `${posMatch[1].toLowerCase()} ` : '';
  const body = posMatch?.[2] ?? compact;

  // Keep concise first 2-3 semicolon-separated meanings, trimming long inflection notes if needed
  const parts = body
    .split(/[；;]/)
    .map((p) => p.trim())
    .filter((p) => p && !/^（[^）]+）（[^）]+）/.test(p));

  const kept: string[] = [];
  let charBudget = 28;
  for (const part of parts) {
    const cleaned = part.replace(/（[^）]{12,}）/g, '').trim();
    if (!cleaned) continue;
    if (kept.length > 0 && cleaned.length > charBudget) break;
    kept.push(cleaned);
    charBudget -= cleaned.length;
    if (kept.length >= 2 && charBudget <= 8) break;
    if (kept.length >= 3) break;
  }
  const joined = kept.join('；') || body.slice(0, 32);
  return `${pos}${joined}`.trim();
}

export function parseYoudaoDictResponse(
  payload: unknown,
  queryWord: string,
  lang: string,
): { phonetic?: string; translation: string; senses: string[] } | null {
  if (!payload || typeof payload !== 'object') return null;
  const ec = (payload as { ec?: { word?: unknown } }).ec;
  if (!ec || !ec.word) return null;
  const wordObj = (Array.isArray(ec.word) ? ec.word[0] : ec.word) as Record<string, unknown> | undefined;
  if (!wordObj || typeof wordObj !== 'object') return null;

  // Verify returned headword matches query word to avoid unrelated suggestions (e.g. roost -> timid)
  const returnPhraseRaw = wordObj['return-phrase'];
  const returnPhrase =
    typeof returnPhraseRaw === 'string'
      ? returnPhraseRaw
      : typeof (returnPhraseRaw as { l?: { i?: unknown } } | undefined)?.l?.i === 'string'
        ? ((returnPhraseRaw as { l: { i: string } }).l.i)
        : '';
  const normQuery = normalizeMistakeWord(queryWord);
  if (returnPhrase && normQuery && normalizeMistakeWord(returnPhrase) !== normQuery) {
    return null;
  }

  const preferUk = lang.toLowerCase().includes('gb');
  const usPhone = typeof wordObj.usphone === 'string' ? wordObj.usphone.trim() : '';
  const ukPhone = typeof wordObj.ukphone === 'string' ? wordObj.ukphone.trim() : '';
  const plainPhone = typeof wordObj.phone === 'string' ? wordObj.phone.trim() : '';
  const rawPhone = preferUk ? ukPhone || usPhone || plainPhone : usPhone || ukPhone || plainPhone;
  const phonetic = rawPhone ? `/${rawPhone.replace(/^\/+|\/+$/g, '')}/` : undefined;

  const trs = Array.isArray(wordObj.trs) ? wordObj.trs : [];
  const rawLines: string[] = [];
  for (const item of trs) {
    if (!item || typeof item !== 'object') continue;
    // Supports both jsonapi (`tr[0].l.i`) and jsonapi_s (`pos` + `tran`) shapes
    const rec = item as {
      pos?: unknown;
      tran?: unknown;
      tr?: Array<{ l?: { i?: unknown } }>;
    };
    if (typeof rec.tran === 'string' && rec.tran.trim()) {
      const prefix = typeof rec.pos === 'string' && rec.pos.trim() ? `${rec.pos.trim()} ` : '';
      rawLines.push(`${prefix}${rec.tran.trim()}`);
      continue;
    }
    const iField = rec.tr?.[0]?.l?.i;
    if (Array.isArray(iField)) {
      const joined = iField.filter((x): x is string => typeof x === 'string').join('').trim();
      if (joined) rawLines.push(joined);
    } else if (typeof iField === 'string' && iField.trim()) {
      rawLines.push(iField.trim());
    }
  }

  // Deprioritize proper-noun-only entries like "【名】 （Store）（德）施托雷（人名）"
  const regularLines = rawLines.filter((line) => !line.startsWith('【名】'));
  const sourceLines = regularLines.length > 0 ? regularLines : rawLines;

  const senses: string[] = [];
  for (const line of sourceLines) {
    const cleaned = cleanYoudaoSense(line);
    if (cleaned && !senses.includes(cleaned)) {
      senses.push(cleaned);
    }
    if (senses.length >= 3) break;
  }

  if (senses.length === 0) return null;
  return {
    phonetic,
    senses,
    translation: senses.slice(0, 2).join(' · '),
  };
}

export function parseGoogleGtxResponse(
  payload: unknown,
  originalText: string,
  kind: TranslationKind,
): { translation: string; senses?: string[] } | null {
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) return null;
  const segments = payload[0] as unknown[];
  const primary = segments
    .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
    .join('')
    .trim();

  const senses: string[] = [];
  if (kind === 'word' && Array.isArray(payload[1])) {
    for (const group of payload[1] as unknown[]) {
      if (!Array.isArray(group)) continue;
      const rawPos = typeof group[0] === 'string' ? group[0].toLowerCase().trim() : '';
      const terms = Array.isArray(group[1])
        ? group[1].filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : [];
      if (terms.length === 0) continue;
      const pos = POS_ABBREV_MAP[rawPos] ?? (rawPos ? `${rawPos}.` : '');
      const compactTerms = Array.from(new Set(terms.map((item) => item.trim()))).slice(0, 3);
      const line = `${pos ? `${pos} ` : ''}${compactTerms.join('，')}`.trim();
      if (line) senses.push(line);
      if (senses.length >= 3) break;
    }
  }

  const candidate = kind === 'word' && senses.length > 0 ? senses.slice(0, 2).join(' · ') : primary;
  if (!candidate) return null;
  if (candidate.toLowerCase().replace(/\s+/g, '') === originalText.trim().toLowerCase().replace(/\s+/g, '')) {
    return null;
  }
  return {
    translation: candidate,
    senses: senses.length > 0 ? senses : undefined,
  };
}

export function parseMyMemoryResponse(
  payload: unknown,
  originalText: string,
): { translation: string } | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as {
    responseStatus?: number | string;
    quotaFinished?: boolean;
    responseData?: { translatedText?: unknown };
  };
  if (obj.quotaFinished) return null;
  if (obj.responseStatus !== undefined && Number(obj.responseStatus) !== 200) return null;
  const text = typeof obj.responseData?.translatedText === 'string'
    ? obj.responseData.translatedText.trim()
    : '';
  if (!text) return null;
  if (text.toLowerCase().replace(/\s+/g, '') === originalText.trim().toLowerCase().replace(/\s+/g, '')) {
    return null;
  }
  return { translation: text };
}

async function fetchYoudaoWordDict(
  word: string,
  sourceLang: string,
  targetLang: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<Omit<TranslationEntry, 'cacheKey' | 'updatedAt'> | null> {
  if (normalizeSourceLang(sourceLang) !== 'en' || !targetLang.toLowerCase().startsWith('zh')) {
    return null;
  }
  const dicts = JSON.stringify({ count: 99, dicts: [['ec']] });
  const url = `https://dict.youdao.com/jsonapi?q=${encodeURIComponent(word)}&dicts=${encodeURIComponent(dicts)}`;
  const data = await runWithNetworkLimit(() => fetchJsonWithTimeout(url, fetchImpl, timeoutMs));
  const parsed = parseYoudaoDictResponse(data, word, sourceLang);
  if (!parsed) return null;
  return {
    kind: 'word',
    sourceLang,
    targetLang,
    sourceText: word,
    translation: parsed.translation,
    phonetic: parsed.phonetic,
    senses: parsed.senses,
    provider: 'youdao-dict',
  };
}

async function fetchGoogleGtxTranslation(
  text: string,
  kind: TranslationKind,
  sourceLang: string,
  targetLang: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<Omit<TranslationEntry, 'cacheKey' | 'updatedAt'> | null> {
  const sl = normalizeSourceLang(sourceLang) || 'auto';
  const dtParams = kind === 'word' ? 'dt=t&dt=bd' : 'dt=t';
  const url =
    `https://translate.googleapis.com/translate_a/single?client=gtx` +
    `&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(targetLang)}&${dtParams}&q=${encodeURIComponent(text)}`;
  const data = await runWithNetworkLimit(() => fetchJsonWithTimeout(url, fetchImpl, timeoutMs));
  const parsed = parseGoogleGtxResponse(data, text, kind);
  if (!parsed) return null;
  return {
    kind,
    sourceLang,
    targetLang,
    sourceText: text,
    translation: parsed.translation,
    senses: parsed.senses,
    provider: 'google-gtx',
  };
}

function getDefaultChromeTranslatorGlobal(): ChromeTranslatorGlobal | null {
  const g = globalThis as { Translator?: ChromeTranslatorGlobal };
  if (g.Translator && typeof g.Translator.create === 'function') {
    return g.Translator;
  }
  return null;
}

async function tryChromeBuiltInTranslator(
  text: string,
  kind: TranslationKind,
  sourceLang: string,
  targetLang: string,
  translatorGlobal: ChromeTranslatorGlobal | null,
  allowDownload: boolean,
): Promise<Omit<TranslationEntry, 'cacheKey' | 'updatedAt'> | null> {
  if (!translatorGlobal || typeof translatorGlobal.create !== 'function') return null;
  const sourceLanguage = normalizeSourceLang(sourceLang);
  const targetCandidates = targetLang.toLowerCase().startsWith('zh')
    ? ['zh', 'zh-Hans']
    : [normalizeSourceLang(targetLang)];

  for (const targetLanguage of targetCandidates) {
    try {
      const availability = translatorGlobal.availability
        ? await translatorGlobal.availability({ sourceLanguage, targetLanguage })
        : 'available';

      const canUse =
        availability === 'available' ||
        availability === 'readily' ||
        (allowDownload && (availability === 'downloadable' || availability === 'after-download'));
      if (!canUse) continue;

      const poolKey = `${sourceLanguage}->${targetLanguage}`;
      let pool = chromeTranslatorPools.get(translatorGlobal);
      if (!pool) {
        pool = new Map();
        chromeTranslatorPools.set(translatorGlobal, pool);
      }
      let instancePromise = pool.get(poolKey);
      if (!instancePromise) {
        instancePromise = translatorGlobal
          .create({ sourceLanguage, targetLanguage })
          .catch(() => null);
        pool.set(poolKey, instancePromise);
      }
      const instance = await instancePromise;
      if (!instance) {
        pool.delete(poolKey);
        continue;
      }

      const translated = (await instance.translate(text)).trim();
      if (
        !translated ||
        translated.toLowerCase().replace(/\s+/g, '') === text.trim().toLowerCase().replace(/\s+/g, '')
      ) {
        continue;
      }
      return {
        kind,
        sourceLang,
        targetLang,
        sourceText: text,
        translation: translated,
        provider: 'chrome-translator',
      };
    } catch {
      continue;
    }
  }
  return null;
}

async function fetchMyMemoryTranslation(
  text: string,
  kind: TranslationKind,
  sourceLang: string,
  targetLang: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<Omit<TranslationEntry, 'cacheKey' | 'updatedAt'> | null> {
  const sl = normalizeSourceLang(sourceLang);
  const url =
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}` +
    `&langpair=${encodeURIComponent(`${sl}|${targetLang}`)}`;
  const data = await runWithNetworkLimit(() => fetchJsonWithTimeout(url, fetchImpl, timeoutMs));
  const parsed = parseMyMemoryResponse(data, text);
  if (!parsed) return null;
  return {
    kind,
    sourceLang,
    targetLang,
    sourceText: text,
    translation: parsed.translation,
    provider: 'mymemory',
  };
}

async function resolveWithFallbackChain(
  kind: TranslationKind,
  text: string,
  sourceLang: string,
  options: TranslationRuntimeOptions,
): Promise<TranslationEntry | null> {
  const targetLang = options.targetLang ?? DEFAULT_TARGET_LANG;
  const cleanedText = kind === 'word' ? normalizeMistakeWord(text) || text.trim() : text.trim();
  if (shouldSkipTranslation(cleanedText, sourceLang, targetLang)) return null;

  const cacheKey = buildTranslationCacheKey(kind, cleanedText, sourceLang, targetLang);
  const database = options.database ?? db;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const translatorGlobal =
    options.translatorGlobal !== undefined ? options.translatorGlobal : getDefaultChromeTranslatorGlobal();

  if (!options.bypassMemoryCache) {
    const memHit = memoryCache.get(cacheKey);
    if (memHit) return memHit;
  }

  const pending = inFlightRequests.get(cacheKey);
  if (pending) return pending;

  const job = (async (): Promise<TranslationEntry | null> => {
    try {
      const dbHit = await getCachedTranslation(cacheKey, database);
      if (dbHit) {
        memoryCache.set(cacheKey, dbHit);
        return dbHit;
      }
    } catch {
      // Ignore DB read errors and proceed to live lookup
    }

    const attempts: Array<() => Promise<Omit<TranslationEntry, 'cacheKey' | 'updatedAt'> | null>> =
      kind === 'word'
        ? [
            // Words: dictionary first (gives IPA phonetic + concise POS meanings)
            () => fetchYoudaoWordDict(cleanedText, sourceLang, targetLang, fetchImpl, timeoutMs),
            () => fetchGoogleGtxTranslation(cleanedText, 'word', sourceLang, targetLang, fetchImpl, timeoutMs),
            () =>
              tryChromeBuiltInTranslator(
                cleanedText,
                'word',
                sourceLang,
                targetLang,
                translatorGlobal,
                Boolean(options.allowTranslatorDownload),
              ),
            () => fetchMyMemoryTranslation(cleanedText, 'word', sourceLang, targetLang, fetchImpl, timeoutMs),
          ]
        : [
            // Sentences: instant local Chrome Translator first when ready, then fast online fallbacks
            () =>
              tryChromeBuiltInTranslator(
                cleanedText,
                'sentence',
                sourceLang,
                targetLang,
                translatorGlobal,
                false,
              ),
            () => fetchGoogleGtxTranslation(cleanedText, 'sentence', sourceLang, targetLang, fetchImpl, timeoutMs),
            () => fetchMyMemoryTranslation(cleanedText, 'sentence', sourceLang, targetLang, fetchImpl, timeoutMs),
            // If online failed and user explicitly asked, allow Chrome Translator to download model
            ...(options.allowTranslatorDownload
              ? [
                  () =>
                    tryChromeBuiltInTranslator(
                      cleanedText,
                      'sentence',
                      sourceLang,
                      targetLang,
                      translatorGlobal,
                      true,
                    ),
                ]
              : []),
          ];

    for (const attempt of attempts) {
      const result = await attempt();
      if (result) {
        const entry: TranslationEntry = {
          ...result,
          cacheKey,
          updatedAt: Date.now(),
        };
        memoryCache.set(cacheKey, entry);
        await putCachedTranslation(entry, database).catch(() => {});
        return entry;
      }
    }
    return null;
  })();

  inFlightRequests.set(cacheKey, job);
  try {
    return await job;
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}

export function lookupWordTranslation(
  word: string,
  sourceLang: string,
  options: TranslationRuntimeOptions = {},
): Promise<TranslationEntry | null> {
  return resolveWithFallbackChain('word', word, sourceLang, options);
}

export function translateSentence(
  sentence: string,
  sourceLang: string,
  options: TranslationRuntimeOptions = {},
): Promise<TranslationEntry | null> {
  return resolveWithFallbackChain('sentence', sentence, sourceLang, options);
}

export function getTranslationProviderBadge(provider: TranslationProviderId): string {
  switch (provider) {
    case 'youdao-dict':
      return '词典';
    case 'chrome-translator':
      return '本地译';
    case 'google-gtx':
      return '译';
    case 'mymemory':
      return '译';
  }
}
