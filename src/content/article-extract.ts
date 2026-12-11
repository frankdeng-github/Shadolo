import { Readability } from '@mozilla/readability';
import { detectLanguageFromText, extractTextFromHtmlBlocks } from '../core/segmentation';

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

/**
 * Prevents auto-capture from scraping Netflix profile/browse chrome or YouTube homepage UI
 * as a fake text article when the user hasn't opened a video watch page yet.
 */
export function getNonWatchVideoPageError(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname;
    if ((host === 'netflix.com' || host === 'www.netflix.com') && !/^\/watch\/\d+/i.test(path)) {
      return '当前是 Netflix 浏览或账号选择页，请先点开一部影片播放页（netflix.com/watch/...）再载入字幕。';
    }
    if (
      (host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com') &&
      !/^\/(watch|shorts\/)/i.test(path)
    ) {
      return '当前是 YouTube 浏览页，请先打开具体视频播放页（youtube.com/watch...）再载入字幕。';
    }
    return null;
  } catch {
    return null;
  }
}

export function buildArticleExtractResponse(): {
  ok: boolean;
  payload?: {
    sourceKind: 'article';
    sourceUrl: string;
    sourceTitle: string;
    lang: string;
    rawText: string;
  };
  error?: string;
} {
  try {
    const extracted = extractArticleText();
    if (!extracted.text) {
      return { ok: false, error: 'No readable text found on this page.' };
    }
    return {
      ok: true,
      payload: {
        sourceKind: 'article',
        sourceUrl: location.href,
        sourceTitle: extracted.title,
        lang: extracted.lang,
        rawText: extracted.text,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Article extraction failed.',
    };
  }
}
