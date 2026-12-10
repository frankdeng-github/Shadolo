import { describe, expect, it } from 'vitest';
import {
  canonicalizeNetflixWatchUrl,
  extractManifestFromParsedJson,
  extractNetflixMovieId,
  parseNetflixSubtitlePayload,
  parseNetflixTtml,
  parseNetflixWebVtt,
  parseTtmlTimeMs,
  pickBestNetflixTrack,
  toPublicCaptionTracks,
} from '../src/core/netflix-subtitles';
import { mergeSegmentsIntoSentences } from '../src/core/segmentation';
import {
  getAudioVideoPlatform,
  getVideoPlatformLabel,
  isVideoSegmentAudio,
  isVideoSourceKind,
} from '../src/core/types';

describe('Netflix URL & Platform Helpers', () => {
  it('extracts movieId and strips volatile tracking params from Netflix watch URLs', () => {
    const raw =
      'https://www.netflix.com/watch/80057281?trackId=14170286&tctx=0%2C0%2Cabc';
    expect(extractNetflixMovieId(raw)).toBe('80057281');
    expect(canonicalizeNetflixWatchUrl(raw)).toBe('https://www.netflix.com/watch/80057281');
    expect(extractNetflixMovieId('https://www.netflix.com/browse')).toBe('');
  });

  it('recognizes both youtube and netflix through unified video platform helpers', () => {
    expect(isVideoSourceKind('netflix')).toBe(true);
    expect(isVideoSourceKind('youtube')).toBe(true);
    expect(isVideoSourceKind('article')).toBe(false);
    expect(getVideoPlatformLabel('netflix')).toBe('Netflix');
    expect(getVideoPlatformLabel('youtube')).toBe('YouTube');

    const nfAudio = {
      kind: 'netflix-segment' as const,
      videoId: '80057281',
      tabId: 12,
      startMs: 1000,
      endMs: 3200,
      trackLang: 'en-US',
    };
    expect(isVideoSegmentAudio(nfAudio)).toBe(true);
    expect(getAudioVideoPlatform(nfAudio)).toBe('netflix');
    expect(isVideoSegmentAudio({ kind: 'speech-synthesis', lang: 'en-US' })).toBe(false);
  });
});

describe('Netflix Manifest Parsing (Legacy & 2025-2026 Cadmium Formats)', () => {
  it('parses legacy timedtexttracks/ttDownloadables with downloadUrls map, filtering none/forced/image tracks', () => {
    const manifest = {
      result: {
        movieId: 80057281,
        timedtexttracks: [
          {
            isNoneTrack: true,
            language: 'none',
            new_track_id: 'T:none',
          },
          {
            language: 'en',
            languageDescription: 'English',
            rawTrackType: 'subtitles',
            isForcedNarrative: true,
            new_track_id: 'T:en:forced',
            ttDownloadables: {
              'dfxp-ls-sdh': {
                downloadUrls: { '1': 'https://cdn.nflxvideo.net/en-forced.xml' },
              },
            },
          },
          {
            language: 'ja',
            languageDescription: 'Japanese (Image)',
            rawTrackType: 'subtitles',
            isImageBased: false,
            new_track_id: 'T:ja:img',
            ttDownloadables: {
              'nflx-cmisc': {
                isImageBased: true,
                downloadUrls: { '1': 'https://cdn.nflxvideo.net/ja-img.bin' },
              },
            },
          },
          {
            language: 'en',
            languageDescription: 'English',
            rawTrackType: 'subtitles',
            isForcedNarrative: false,
            new_track_id: 'T:en:sub',
            ttDownloadables: {
              'dfxp-ls-sdh': {
                downloadUrls: {
                  '1': 'https://cdn1.nflxvideo.net/en-sub.xml',
                  '2': 'https://cdn2.nflxvideo.net/en-sub.xml',
                },
              },
              'webvtt-lssdh-ios8': {
                downloadUrls: { '1': 'https://cdn1.nflxvideo.net/en-sub.vtt' },
              },
            },
          },
          {
            language: 'en',
            languageDescription: 'English',
            rawTrackType: 'closedcaptions',
            trackType: 'CLOSEDCAPTIONS',
            isForcedNarrative: false,
            new_track_id: 'T:en:cc',
            ttDownloadables: {
              'imsc1.1': {
                downloadUrls: { '1': 'https://cdn1.nflxvideo.net/en-cc.xml' },
              },
            },
          },
        ],
      },
    };

    const captured = extractManifestFromParsedJson(manifest);
    expect(captured).not.toBeNull();
    expect(captured!.movieId).toBe('80057281');
    expect(captured!.tracks).toHaveLength(2);

    const [enSub, enCc] = captured!.tracks;
    expect(enSub).toMatchObject({
      trackId: 'T:en:sub',
      languageCode: 'en',
      name: 'English',
      isClosedCaption: false,
      profile: 'dfxp-ls-sdh',
      urls: [
        'https://cdn1.nflxvideo.net/en-sub.xml',
        'https://cdn2.nflxvideo.net/en-sub.xml',
      ],
    });
    expect(enCc).toMatchObject({
      trackId: 'T:en:cc',
      languageCode: 'en',
      name: 'English [CC]',
      isClosedCaption: true,
      profile: 'imsc1.1',
    });

    // Distinct trackIds prevent Radix Select collisions for duplicate languageCode "en"
    const publicTracks = toPublicCaptionTracks(captured!.tracks);
    expect(publicTracks.map((t) => t.trackId)).toEqual(['T:en:sub', 'T:en:cc']);

    // Follows active player track (CC) when user turned CC on in Netflix
    expect(
      pickBestNetflixTrack(captured!.tracks, { activeTrackId: 'T:en:cc' })?.trackId,
    ).toBe('T:en:cc');
    // Defaults to regular non-CC subtitles when player has no active track
    expect(pickBestNetflixTrack(captured!.tracks)?.trackId).toBe('T:en:sub');
    // Respects explicit user track switch
    expect(
      pickBestNetflixTrack(captured!.tracks, {
        preferredTrackId: 'T:en:cc',
        activeTrackId: 'T:en:sub',
      })?.trackId,
    ).toBe('T:en:cc');
  });

  it('parses newer Cadmium textTracks/downloadables with urls array of objects', () => {
    const manifest = {
      movieId: '81234567',
      textTracks: [
        {
          id: 'track-ja-imsc',
          bcp47: 'ja',
          displayName: '日本語',
          trackType: 'SUBTITLES',
          isForcedNarrative: false,
          downloadables: {
            'imsc1.1': {
              urls: [
                { url: 'https://cdn-a.nflxvideo.net/ja.xml' },
                { url: 'https://cdn-b.nflxvideo.net/ja.xml' },
              ],
            },
          },
        },
      ],
    };

    const captured = extractManifestFromParsedJson(manifest);
    expect(captured).not.toBeNull();
    expect(captured!.movieId).toBe('81234567');
    expect(captured!.tracks).toHaveLength(1);
    expect(captured!.tracks[0]).toMatchObject({
      trackId: 'track-ja-imsc',
      languageCode: 'ja',
      name: '日本語',
      profile: 'imsc1.1',
      urls: [
        'https://cdn-a.nflxvideo.net/ja.xml',
        'https://cdn-b.nflxvideo.net/ja.xml',
      ],
    });
  });
});

describe('Netflix TTML / DFXP / IMSC1.1 & WebVTT Parsing', () => {
  it('converts ticks, offsets, clock times, and frame-rate times accurately', () => {
    expect(parseTtmlTimeMs('1281697500t', 10_000_000)).toBe(128_170);
    expect(parseTtmlTimeMs('12.5s')).toBe(12_500);
    expect(parseTtmlTimeMs('750ms')).toBe(750);
    expect(parseTtmlTimeMs('00:01:23.45')).toBe(83_450);
    expect(parseTtmlTimeMs('00:00:10:12', 1, 24)).toBe(10_500);
  });

  it('parses Netflix tickRate TTML with multi-line speaker dashes and integrates with sentence merging', () => {
    const ttml = `<?xml version="1.0" encoding="utf-8"?>
<tt xmlns="http://www.w3.org/ns/ttml"
    xmlns:ttp="http://www.w3.org/ns/ttml#parameter"
    ttp:tickRate="10000000">
  <body>
    <div>
      <p begin="10000000t" end="25000000t">[door creaks open]</p>
      <p begin="30000000t" end="52000000t">- Are you ready?<br/>- Almost there.</p>
      <p begin="55000000t" end="85000000t">It is a well-known<br/>secret around here.</p>
    </div>
  </body>
</tt>`;

    const segments = parseNetflixTtml(ttml);
    expect(segments).toEqual([
      { text: '[door creaks open]', startMs: 1000, durationMs: 1500 },
      { text: 'Are you ready? Almost there.', startMs: 3000, durationMs: 2200 },
      { text: 'It is a well-known secret around here.', startMs: 5500, durationMs: 3000 },
    ]);

    const compact = mergeSegmentsIntoSentences(segments, 'en-US', 'compact');
    expect(compact.map((s) => s.text)).toEqual([
      'Are you ready?',
      'Almost there.',
      'It is a well-known secret around here.',
    ]);
  });

  it('strips Japanese IMSC1.1 ruby furigana without duplicating kanji readings', () => {
    const jaTtml = `<?xml version="1.0" encoding="utf-8"?>
<tt xmlns="http://www.w3.org/ns/ttml"
    xmlns:ttp="http://www.w3.org/ns/ttml#parameter"
    xmlns:tts="http://www.w3.org/ns/ttml#styling"
    ttp:frameRate="24"
    ttp:frameRateMultiplier="1000 1001">
  <body>
    <div>
      <p begin="00:00:02.000" dur="00:00:03.200">
        <span tts:ruby="container"><span tts:ruby="base">彼女</span><span tts:ruby="text">かのじょ</span></span>は<br/>
        <span tts:ruby="container"><span tts:ruby="base">東京</span><span tts:ruby="text">とうきょう</span></span>にいます。
      </p>
    </div>
  </body>
</tt>`;

    const segments = parseNetflixSubtitlePayload(jaTtml);
    expect(segments).toHaveLength(1);
    expect(segments[0]).toEqual({
      text: '彼女は東京にいます。',
      startMs: 2000,
      durationMs: 3200,
    });
  });

  it('parses Netflix WebVTT cues with cue settings, tags, and ruby annotations', () => {
    const vtt = `WEBVTT

1
00:00:01.200 --> 00:00:03.800 align:center position:50%
<i>- Wait a second.</i>
- I'm coming!

2
00:05.000 --> 00:08.500
<c.white><ruby>明日<rt>あした</rt></ruby>またね。</c>
`;

    const segments = parseNetflixWebVtt(vtt);
    expect(segments).toEqual([
      { text: "Wait a second. I'm coming!", startMs: 1200, durationMs: 2600 },
      { text: '明日またね。', startMs: 5000, durationMs: 3500 },
    ]);

    // Auto-detector routes WebVTT properly
    expect(parseNetflixSubtitlePayload(vtt)).toEqual(segments);
  });
});
