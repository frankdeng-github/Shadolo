import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  canonicalizeBilibiliWatchUrl,
  extractBilibiliPlayerSubtitleInfo,
  extractWbiKeyFromUrl,
  getWbiMixinKey,
  isBilibiliWatchUrl,
  md5Hex,
  normalizeBilibiliLangCode,
  normalizeBilibiliSubtitleUrl,
  parseBilibiliSubtitlePayload,
  parseBilibiliVideoUrl,
  pickBestBilibiliTrack,
  signWbiParams,
  toPublicBilibiliTracks,
} from '../src/core/bilibili-subtitles';
import {
  getAudioVideoPlatform,
  getVideoPlatformLabel,
  isVideoSegmentAudio,
  isVideoSourceKind,
} from '../src/core/types';
import { mergeSegmentsIntoSentences } from '../src/core/segmentation';
import { mapCaptionLangToBcp47 } from '../src/audio/asr';

describe('Bilibili URL & Platform Helpers', () => {
  it('parses BV, multi-P, av, bangumi, watchlater, cheese, and festival URLs accurately', () => {
    const bv = parseBilibiliVideoUrl(
      'https://www.bilibili.com/video/BV1xx411c7m9/?spm_id_from=333.1007&vd_source=abc&t=32',
    );
    expect(bv).toEqual({
      kind: 'video',
      bvid: 'BV1xx411c7m9',
      page: 1,
      videoKey: 'BV1xx411c7m9',
    });
    expect(
      canonicalizeBilibiliWatchUrl(
        'https://www.bilibili.com/video/BV1xx411c7m9/?spm_id_from=333&t=45',
      ),
    ).toBe('https://www.bilibili.com/video/BV1xx411c7m9');

    const multiP = parseBilibiliVideoUrl(
      'https://www.bilibili.com/video/BV1xx411c7m9?p=3&spm_id_from=333.999',
    );
    expect(multiP).toEqual({
      kind: 'video',
      bvid: 'BV1xx411c7m9',
      page: 3,
      videoKey: 'BV1xx411c7m9:p3',
    });
    expect(
      canonicalizeBilibiliWatchUrl(
        'https://www.bilibili.com/video/BV1xx411c7m9?p=3&spm_id_from=333&t=90',
      ),
    ).toBe('https://www.bilibili.com/video/BV1xx411c7m9?p=3');

    const av = parseBilibiliVideoUrl('https://www.bilibili.com/video/av170001?p=2');
    expect(av).toMatchObject({ kind: 'video', aid: '170001', page: 2, videoKey: 'av170001:p2' });

    const ep = parseBilibiliVideoUrl('https://www.bilibili.com/bangumi/play/ep748215?from_spmid=666');
    expect(ep).toEqual({ kind: 'bangumi', epId: '748215', page: 1, videoKey: 'ep748215' });
    expect(canonicalizeBilibiliWatchUrl('https://www.bilibili.com/bangumi/play/ep748215?t=20')).toBe(
      'https://www.bilibili.com/bangumi/play/ep748215',
    );

    const wl = parseBilibiliVideoUrl('https://www.bilibili.com/list/watchlater?bvid=BV1ab411c7xy&p=2');
    expect(wl).toMatchObject({ kind: 'list', bvid: 'BV1ab411c7xy', page: 2 });
    expect(canonicalizeBilibiliWatchUrl('https://www.bilibili.com/list/watchlater?bvid=BV1ab411c7xy&p=2')).toBe(
      'https://www.bilibili.com/video/BV1ab411c7xy?p=2',
    );

    expect(isBilibiliWatchUrl('https://www.bilibili.com/cheese/play/ep12345')).toBe(true);
    expect(isBilibiliWatchUrl('https://www.bilibili.com/festival/2026spring?bvid=BV1aa411b7cc')).toBe(true);
    expect(isBilibiliWatchUrl('https://www.bilibili.com/')).toBe(false);
    expect(isBilibiliWatchUrl('https://search.bilibili.com/all?keyword=english')).toBe(false);
  });

  it('registers bilibili in unified video platform helpers and ai- language mapping', () => {
    expect(isVideoSourceKind('bilibili')).toBe(true);
    expect(getVideoPlatformLabel('bilibili')).toBe('Bilibili');

    const audio = {
      kind: 'bilibili-segment' as const,
      videoId: 'BV1xx411c7m9:123456',
      tabId: 7,
      startMs: 1200,
      endMs: 4200,
      trackLang: 'en-US',
    };
    expect(isVideoSegmentAudio(audio)).toBe(true);
    expect(getAudioVideoPlatform(audio)).toBe('bilibili');

    expect(normalizeBilibiliLangCode('ai-en')).toBe('en-US');
    expect(normalizeBilibiliLangCode('ai-zh')).toBe('zh-CN');
    expect(normalizeBilibiliLangCode('ai-ja')).toBe('ja-JP');
    expect(normalizeBilibiliLangCode('zh-Hans')).toBe('zh-CN');
    expect(normalizeBilibiliLangCode('zh-Hant')).toBe('zh-TW');
    expect(mapCaptionLangToBcp47('ai-en')).toBe('en-US');
    expect(mapCaptionLangToBcp47('ai-zh')).toBe('zh-CN');
    expect(mapCaptionLangToBcp47('ai-ja')).toBe('ja-JP');
  });
});

describe('Bilibili Player Subtitle Extraction & Track Selection', () => {
  it('parses /x/player/wbi/v2 tracks, upgrades protocol-relative URLs, and prefers human CC over AI', () => {
    const payload = {
      code: 0,
      data: {
        aid: 170001,
        bvid: 'BV1xx411c7m9',
        cid: 279786,
        login_mid: 12345,
        need_login_subtitle: false,
        subtitle: {
          subtitles: [
            {
              id: 1001,
              id_str: '1001',
              lan: 'ai-en',
              lan_doc: '英语（自动生成）',
              ai_type: 1,
              ai_status: 2,
              subtitle_url: '//aisubtitle.hdslb.com/bfs/ai_subtitle/prod/170001279786?auth_key=abc',
            },
            {
              id: 2002,
              id_str: '2002',
              lan: 'en-US',
              lan_doc: '英语（美国）',
              ai_type: 0,
              ai_status: 0,
              subtitle_url: 'http://i0.hdslb.com/bfs/subtitle/cc_en.json?auth_key=xyz',
            },
            {
              id: 3003,
              id_str: '3003',
              lan: 'ai-zh',
              lan_doc: '中文（自动翻译）',
              ai_type: 1,
              ai_status: 2,
              subtitle_url: '//aisubtitle.hdslb.com/bfs/ai_subtitle/prod/zh?auth_key=def',
            },
          ],
        },
      },
    };

    const info = extractBilibiliPlayerSubtitleInfo(payload);
    expect(info).not.toBeNull();
    expect(info!.needLogin).toBe(false);
    expect(info!.tracks).toHaveLength(3);
    expect(info!.tracks[0]?.url).toBe(
      'https://aisubtitle.hdslb.com/bfs/ai_subtitle/prod/170001279786?auth_key=abc',
    );
    expect(info!.tracks[0]?.isAutoGenerated).toBe(true);
    expect(info!.tracks[1]?.url).toBe('https://i0.hdslb.com/bfs/subtitle/cc_en.json?auth_key=xyz');
    expect(info!.tracks[1]?.isAutoGenerated).toBe(false);

    // Default chooses human CC over AI
    expect(pickBestBilibiliTrack(info!.tracks)?.trackId).toBe('en-US:2002');
    // Preferred language still prefers human CC over AI for English
    expect(pickBestBilibiliTrack(info!.tracks, { preferredLang: 'en' })?.trackId).toBe('en-US:2002');
    // Explicit trackId selects AI track when user chooses it
    expect(pickBestBilibiliTrack(info!.tracks, { preferredTrackId: 'ai-en:1001' })?.trackId).toBe(
      'ai-en:1001',
    );
    // Preferred Chinese selects ai-zh
    expect(pickBestBilibiliTrack(info!.tracks, { preferredLang: 'zh-CN' })?.trackId).toBe(
      'ai-zh:3003',
    );

    const publicTracks = toPublicBilibiliTracks(info!.tracks);
    expect(publicTracks[0]).toEqual({
      languageCode: 'en-US',
      name: '英语（自动生成）',
      trackId: 'ai-en:1001',
      isAutoGenerated: true,
    });
  });

  it('flags needLogin when Bilibili returns empty subtitle_url or login_mid=0 without tracks', () => {
    const loggedOut = extractBilibiliPlayerSubtitleInfo({
      code: 0,
      data: {
        cid: 999,
        login_mid: 0,
        need_login_subtitle: true,
        subtitle: {
          subtitles: [
            { id_str: '1', lan: 'ai-en', lan_doc: '英语（自动生成）', subtitle_url: '' },
          ],
        },
      },
    });
    expect(loggedOut?.tracks).toHaveLength(0);
    expect(loggedOut?.needLogin).toBe(true);
    expect(normalizeBilibiliSubtitleUrl('')).toBe('');
    expect(normalizeBilibiliSubtitleUrl('//aisubtitle.hdslb.com/a.json')).toBe(
      'https://aisubtitle.hdslb.com/a.json',
    );
  });
});

describe('Bilibili Subtitle JSON Parsing & Bilingual Track Cleaning', () => {
  it('parses standard Bilibili JSON body cues and integrates cleanly with sentence merging', () => {
    const raw = JSON.stringify({
      font_size: 0.4,
      body: [
        { from: 1.25, to: 3.1, content: 'Hello everyone,' },
        { from: 3.15, to: 5.4, content: 'welcome back to the channel.' },
        { from: 5.6, to: 7.9, content: 'Today we are practicing English shadowing.' },
      ],
    });

    const segments = parseBilibiliSubtitlePayload(raw);
    expect(segments).toEqual([
      { text: 'Hello everyone,', startMs: 1250, durationMs: 1850 },
      { text: 'welcome back to the channel.', startMs: 3150, durationMs: 2250 },
      { text: 'Today we are practicing English shadowing.', startMs: 5600, durationMs: 2300 },
    ]);

    const sentences = mergeSegmentsIntoSentences(segments, 'en-US', 'compact');
    expect(sentences).toHaveLength(2);
    expect(sentences[0]?.text).toBe('Hello everyone, welcome back to the channel.');
    expect(sentences[1]?.text).toBe('Today we are practicing English shadowing.');
  });

  it('strips paired Chinese translation lines from bilingual combined tracks while keeping pure Chinese tracks intact', () => {
    const bilingual = JSON.stringify({
      body: [
        { from: 0.5, to: 2.5, content: 'Good morning everyone.\n大家早上好。' },
        { from: 2.6, to: 5.0, content: 'Let us look at this example.\n我们来看这个例子。' },
        { from: 5.1, to: 7.5, content: 'Practice makes progress.\n练习带来进步。' },
      ],
    });
    const bilingualSegs = parseBilibiliSubtitlePayload(bilingual);
    expect(bilingualSegs.map((s) => s.text)).toEqual([
      'Good morning everyone.',
      'Let us look at this example.',
      'Practice makes progress.',
    ]);

    const pureChinese = JSON.stringify({
      body: [
        { from: 0.5, to: 2.5, content: '大家好，欢迎来到今天的节目。\n我们聊聊英语跟读。' },
        { from: 2.6, to: 5.0, content: '每天坚持十分钟就会有明显进步。' },
      ],
    });
    const zhSegs = parseBilibiliSubtitlePayload(pureChinese);
    expect(zhSegs[0]?.text).toBe('大家好，欢迎来到今天的节目。 我们聊聊英语跟读。');
    expect(zhSegs[1]?.text).toBe('每天坚持十分钟就会有明显进步。');
  });
});

describe('Bilibili WBI MD5 & Request Signing', () => {
  it('matches RFC 1321 MD5 test vectors', () => {
    expect(md5Hex('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(md5Hex('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(md5Hex('message digest')).toBe('f96b697d7cb7938d525a2f31aaf161d0');
  });

  it('extracts WBI keys, derives 32-char mixin key, and produces deterministic w_rid signatures', () => {
    const imgKey = extractWbiKeyFromUrl(
      'https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png',
    );
    const subKey = extractWbiKeyFromUrl(
      'https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png',
    );
    expect(imgKey).toBe('7cd084941338484aae1ad9425b84077c');
    expect(subKey).toBe('4932caff0ff746eab6f01bf08b70ac45');

    // Known mixin key vector from SocialSisterYi/bilibili-API-collect WBI docs
    const mixin = getWbiMixinKey(imgKey, subKey);
    expect(mixin).toBe('ea1db124af3c7062474693fa704f4ff8');

    const signed = signWbiParams({ foo: '114', bar: "514!'()*", baz: 1919810 }, imgKey, subKey, 1702204169);
    const expectedQuery = 'bar=514&baz=1919810&foo=114&wts=1702204169';
    const expectedRid = createHash('md5').update(`${expectedQuery}${mixin}`).digest('hex');
    expect(signed).toBe(`${expectedQuery}&w_rid=${expectedRid}`);

    // Verify UTF-8 multi-block MD5 parity with Node crypto
    const utf8Sample = '哔哩哔哩_Bilibili_WBI_签名验证_1234567890_abcdefghijklmnopqrstuvwxyz';
    expect(md5Hex(utf8Sample)).toBe(createHash('md5').update(utf8Sample).digest('hex'));
  });
});
