// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildTranslationCacheKey,
  clearMemoryTranslationCache,
  lookupWordTranslation,
  parseGoogleGtxResponse,
  parseMyMemoryResponse,
  parseYoudaoDictResponse,
  preloadTranslationCache,
  shouldSkipTranslation,
  translateSentence,
  type ChromeTranslatorGlobal,
} from '../src/core/translation';
import { buildManualMistakeEntry, formatMistakesAsTsv } from '../src/core/mistakes';
import { createShadoloDb, db, getCachedTranslation } from '../src/storage/db';
import { VaultView } from '../src/entrypoints/sidepanel/components/QueueAndVault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function flushUi(ticks = 5): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Dictionary & Translation Engine', () => {
  beforeEach(() => {
    clearMemoryTranslationCache();
  });

  it('skips Chinese source languages, Chinese-dominant text, and punctuation/numbers', () => {
    expect(shouldSkipTranslation('你好世界', 'zh-CN')).toBe(true);
    expect(shouldSkipTranslation('你好世界', 'en-US')).toBe(true);
    expect(shouldSkipTranslation('2026!', 'en-US')).toBe(true);
    expect(shouldSkipTranslation('', 'en-US')).toBe(true);

    expect(shouldSkipTranslation('demolishing', 'en-US')).toBe(false);
    expect(shouldSkipTranslation('食べる', 'ja-JP')).toBe(false);
    expect(shouldSkipTranslation('ありがとう', 'ja-JP')).toBe(false);
  });

  it('parses Youdao ec dictionary response cleanly and rejects mismatched headwords', () => {
    const validPayload = {
      ec: {
        word: [
          {
            'return-phrase': { l: { i: 'store' } },
            usphone: 'stɔːr',
            ukphone: 'stɔː(r)',
            trs: [
              { tr: [{ l: { i: ['n. 商店；仓库，储存处；储备；大量'] } }] },
              { tr: [{ l: { i: ['v. 贮存，储藏；储存（事实或信息）'] } }] },
              { tr: [{ l: { i: ['【名】 （Store）（德）施托雷（人名）'] } }] },
            ],
          },
        ],
      },
    };

    const us = parseYoudaoDictResponse(validPayload, 'store', 'en-US');
    expect(us).not.toBeNull();
    expect(us?.phonetic).toBe('/stɔːr/');
    expect(us?.translation).toContain('n. 商店');
    expect(us?.translation).toContain('v. 贮存');
    expect(us?.translation).not.toContain('施托雷');

    const uk = parseYoudaoDictResponse(validPayload, 'store', 'en-GB');
    expect(uk?.phonetic).toBe('/stɔː(r)/');

    // Guard against unrelated headword suggestions (e.g. roost -> timid)
    const mismatched = {
      ec: {
        word: [
          {
            'return-phrase': { l: { i: 'timid' } },
            usphone: 'ˈtɪmɪd',
            trs: [{ tr: [{ l: { i: ['adj. 胆小的'] } }] }],
          },
        ],
      },
    };
    expect(parseYoudaoDictResponse(mismatched, 'roost', 'en-US')).toBeNull();
  });

  it('parses Google GTX dictionary senses and concatenates multi-segment sentence translations', () => {
    const wordPayload = [
      [['拆除', 'demolishing']],
      [['verb', ['拆除', '爆破', '拆毁', '拆']]],
    ];
    const wordParsed = parseGoogleGtxResponse(wordPayload, 'demolishing', 'word');
    expect(wordParsed?.translation).toBe('v. 拆除，爆破，拆毁');

    const sentencePayload = [
      [
        ['所以如果你仔细观察那里，', 'So if you take a closer look there, '],
        ['你会发现他们正在拆除那栋建筑。', 'you can see they are demolishing that building.'],
      ],
      null,
      'en',
    ];
    const sentParsed = parseGoogleGtxResponse(
      sentencePayload,
      'So if you take a closer look there, you can see they are demolishing that building.',
      'sentence',
    );
    expect(sentParsed?.translation).toBe('所以如果你仔细观察那里，你会发现他们正在拆除那栋建筑。');

    // Reject untranslated echo
    expect(parseGoogleGtxResponse([[['roost', 'roost']]], 'roost', 'word')).toBeNull();
    expect(
      parseMyMemoryResponse({ responseStatus: 200, responseData: { translatedText: '栖息' } }, 'roost'),
    ).toEqual({ translation: '栖息' });
  });

  it('falls back across Youdao -> Google GTX -> MyMemory, deduplicates in-flight calls, and persists to Dexie', async () => {
    const testDb = createShadoloDb(`shadolo_trans_test_${Date.now()}`);
    let fetchCalls = 0;
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      fetchCalls++;
      const url = String(input);
      if (url.includes('dict.youdao.com')) {
        return jsonResponse({
          ec: {
            word: [
              {
                'return-phrase': { l: { i: 'demolishing' } },
                ukphone: 'dɪˈmɒlɪʃɪŋ',
                trs: [
                  { tr: [{ l: { i: ['v. 拆除，拆毁；毁坏，彻底摧毁'] } }] },
                  { tr: [{ l: { i: ['n. 拆除；毁坏'] } }] },
                ],
              },
            ],
          },
        });
      }
      return jsonResponse({}, 500);
    }) as unknown as typeof fetch;

    // Concurrent calls for the same word deduplicate to a single network fetch
    const [r1, r2] = await Promise.all([
      lookupWordTranslation('demolishing', 'en-US', {
        fetchImpl: mockFetch,
        database: testDb,
        translatorGlobal: null,
      }),
      lookupWordTranslation('Demolishing', 'en-US', {
        fetchImpl: mockFetch,
        database: testDb,
        translatorGlobal: null,
      }),
    ]);

    expect(fetchCalls).toBe(1);
    expect(r1?.provider).toBe('youdao-dict');
    expect(r1?.phonetic).toBe('/dɪˈmɒlɪʃɪŋ/');
    expect(r1?.translation).toContain('拆除');
    expect(r2?.translation).toBe(r1?.translation);

    // Clear memory cache -> must hit IndexedDB cache without issuing another network fetch
    clearMemoryTranslationCache();
    const key = buildTranslationCacheKey('word', 'demolishing', 'en-US');
    const stored = await getCachedTranslation(key, testDb);
    expect(stored?.translation).toBe(r1?.translation);

    const preloaded = await preloadTranslationCache([key], testDb);
    expect(preloaded.get(key)?.phonetic).toBe('/dɪˈmɒlɪʃɪŋ/');

    const fromDb = await lookupWordTranslation('demolishing', 'en-US', {
      fetchImpl: mockFetch,
      database: testDb,
      translatorGlobal: null,
      bypassMemoryCache: true,
    });
    expect(fromDb?.translation).toBe(r1?.translation);
    expect(fetchCalls).toBe(1);

    // Fallback when Youdao fails -> Google GTX succeeds
    const fallbackFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('dict.youdao.com')) return jsonResponse({}, 503);
      if (url.includes('translate.googleapis.com')) {
        return jsonResponse([[['栖息', 'roost']], [['verb', ['栖息', '过夜']]]]);
      }
      return jsonResponse({}, 500);
    }) as unknown as typeof fetch;

    const roost = await lookupWordTranslation('roost', 'en-US', {
      fetchImpl: fallbackFetch,
      database: testDb,
      translatorGlobal: null,
    });
    expect(roost?.provider).toBe('google-gtx');
    expect(roost?.translation).toBe('v. 栖息，过夜');

    // Fallback when both Youdao & Google fail -> MyMemory succeeds
    const myMemoryFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('api.mymemory.translated.net')) {
        return jsonResponse({ responseStatus: 200, responseData: { translatedText: '志愿者' } });
      }
      return jsonResponse({}, 503);
    }) as unknown as typeof fetch;

    const volunteer = await lookupWordTranslation('volunteer', 'en-US', {
      fetchImpl: myMemoryFetch,
      database: testDb,
      translatorGlobal: null,
    });
    expect(volunteer?.provider).toBe('mymemory');
    expect(volunteer?.translation).toBe('志愿者');

    await testDb.delete();
  });

  it('prefers ready Chrome built-in Translator API for sentences with zero network requests', async () => {
    const testDb = createShadoloDb(`shadolo_chrome_trans_${Date.now()}`);
    const mockFetch = vi.fn(async () => jsonResponse({}, 500)) as unknown as typeof fetch;
    const mockChromeTranslator: ChromeTranslatorGlobal = {
      availability: vi.fn(async () => 'available'),
      create: vi.fn(async () => ({
        translate: vi.fn(async () => '坏消息，坏消息，还有好消息。我们去动物收容所做志愿者吧。'),
      })),
    };

    const res = await translateSentence(
      "Bad news, bad news and good news. Let's go volunteer at an animal shelter.",
      'en-US',
      {
        fetchImpl: mockFetch,
        database: testDb,
        translatorGlobal: mockChromeTranslator,
      },
    );

    expect(res?.provider).toBe('chrome-translator');
    expect(res?.translation).toBe('坏消息，坏消息，还有好消息。我们去动物收容所做志愿者吧。');
    expect(mockFetch).not.toHaveBeenCalled();

    await testDb.delete();
  });

  it('includes Translation column in TSV export when cached meanings are provided while preserving 5-col fallback', () => {
    const entry = buildManualMistakeEntry({
      word: 'demolishing',
      lang: 'en-US',
      contextSentence: 'They are demolishing that building.',
      sourceTitle: 'Home English',
      sourceUrl: 'https://example.com',
      now: 1000,
    });

    const plainTsv = formatMistakesAsTsv([entry]);
    expect(plainTsv.split('\n')[0]).toBe('Word\tContext Sentence\tCommon Misread\tMiss Count\tSource');

    const withTrans = formatMistakesAsTsv(
      [entry],
      new Map([
        [
          entry.id,
          {
            cacheKey: 'word|en|zh-CN|demolishing',
            kind: 'word',
            sourceLang: 'en-US',
            targetLang: 'zh-CN',
            sourceText: 'demolishing',
            phonetic: '/dɪˈmɒlɪʃɪŋ/',
            translation: 'v. 拆除，拆毁',
            provider: 'youdao-dict',
            updatedAt: 1000,
          },
        ],
      ]),
    );
    expect(withTrans.split('\n')[0]).toBe(
      'Word\tTranslation\tContext Sentence\tCommon Misread\tMiss Count\tSource',
    );
    expect(withTrans).toContain('demolishing\t/dɪˈmɒlɪʃɪŋ/ v. 拆除，拆毁\tThey are demolishing that building.');
  });
});

describe('VaultView Mistake Notebook Chinese Translation UI', () => {
  beforeEach(async () => {
    clearMemoryTranslationCache();
    localStorage.clear();
    await db.translationCache.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('renders Chinese word meaning automatically and toggles sentence translation on click', async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('dict.youdao.com')) {
        return jsonResponse({
          ec: {
            word: [
              {
                'return-phrase': { l: { i: 'volunteer' } },
                usphone: 'ˌvɑːlənˈtɪr',
                trs: [
                  { tr: [{ l: { i: ['n. 志愿者，义务工作者'] } }] },
                  { tr: [{ l: { i: ['v. 自愿做，义务做'] } }] },
                ],
              },
            ],
          },
        });
      }
      if (url.includes('translate.googleapis.com')) {
        return jsonResponse([[['我们去动物收容所做志愿者吧。', "Let's go volunteer at an animal shelter."]]]);
      }
      return jsonResponse({}, 404);
    }) as unknown as typeof fetch;
    vi.stubGlobal('fetch', mockFetch);

    const entry = buildManualMistakeEntry({
      word: 'volunteer',
      lang: 'en-US',
      contextSentence: "Let's go volunteer at an animal shelter.",
      sourceTitle: 'Practice Your English',
      sourceUrl: 'https://youtube.com/watch?v=1',
      now: 1000,
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(VaultView, {
          locale: 'bilingual',
          initialSubTab: 'words',
          cards: [],
          mistakes: [entry],
          recordingBytes: 0,
          onPlayCard: () => {},
          onPracticeCard: () => {},
          onDeleteCard: () => {},
          onDrillAll: () => {},
          onSpeakWord: () => {},
          onDrillMistakes: () => {},
          onSetMistakeStatus: () => {},
          onDeleteMistake: () => {},
          onExportMistakesTsv: () => {},
        }),
      );
    });
    await flushUi();

    expect(container.textContent).toContain('/ˌvɑːlənˈtɪr/');
    expect(container.textContent).toContain('n. 志愿者，义务工作者');
    expect(container.textContent).not.toContain('我们去动物收容所做志愿者吧。');

    const translateBtn = container.querySelector('button[aria-label="译句 · Translate"]') as HTMLButtonElement | null;
    expect(translateBtn).not.toBeNull();

    await act(async () => {
      translateBtn!.click();
    });
    await flushUi();

    expect(container.textContent).toContain('我们去动物收容所做志愿者吧。');

    // Toggle hide sentence translation
    const hideBtn = container.querySelector('button[aria-label="收起译文"]') as HTMLButtonElement | null;
    expect(hideBtn).not.toBeNull();
    await act(async () => {
      hideBtn!.click();
    });
    expect(container.textContent).not.toContain('我们去动物收容所做志愿者吧。');

    // Toggle global Chinese meaning switch off -> hides word meaning immediately
    const globalToggle = container.querySelector('button[title="中译"]') as HTMLButtonElement | null;
    expect(globalToggle).not.toBeNull();
    await act(async () => {
      globalToggle!.click();
    });
    expect(container.textContent).not.toContain('n. 志愿者，义务工作者');

    await act(async () => {
      root.unmount();
    });
  });
});
