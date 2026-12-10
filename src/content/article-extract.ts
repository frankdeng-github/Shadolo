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
