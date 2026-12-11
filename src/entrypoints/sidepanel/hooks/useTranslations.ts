import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TranslationEntry } from '../../../core/types';
import {
  buildTranslationCacheKey,
  getMemoryCachedTranslation,
  lookupWordTranslation,
  preloadTranslationCache,
  shouldSkipTranslation,
  translateSentence,
} from '../../../core/translation';

export interface WordLookupTarget {
  word: string;
  lang: string;
}

export interface WordTranslationState {
  entry?: TranslationEntry;
  loading: boolean;
  failed: boolean;
  skipped: boolean;
}

export interface SentenceTranslationState {
  expanded: boolean;
  entry?: TranslationEntry;
  loading: boolean;
  failed: boolean;
  skipped: boolean;
}

const SHOW_TRANSLATION_STORAGE_KEY = 'shadolo_show_mistake_zh_v1';

export function loadShowMistakeTranslationsPref(): boolean {
  try {
    const raw = localStorage.getItem(SHOW_TRANSLATION_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // Ignore restricted storage environments
  }
  return true;
}

export function saveShowMistakeTranslationsPref(enabled: boolean): void {
  try {
    localStorage.setItem(SHOW_TRANSLATION_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore restricted storage environments
  }
}

export function useWordTranslations(targets: WordLookupTarget[], enabled: boolean) {
  const [entriesByKey, setEntriesByKey] = useState<Record<string, TranslationEntry>>({});
  const [loadingKeys, setLoadingKeys] = useState<Set<string>>(() => new Set());
  const [failedKeys, setFailedKeys] = useState<Set<string>>(() => new Set());
  const failedKeysRef = useRef(failedKeys);
  failedKeysRef.current = failedKeys;
  const entriesByKeyRef = useRef(entriesByKey);
  entriesByKeyRef.current = entriesByKey;

  const uniqueTargets = useMemo(() => {
    const map = new Map<string, { key: string; word: string; lang: string }>();
    for (const item of targets) {
      if (shouldSkipTranslation(item.word, item.lang)) continue;
      const key = buildTranslationCacheKey('word', item.word, item.lang);
      if (!map.has(key)) {
        map.set(key, { key, word: item.word, lang: item.lang });
      }
    }
    return Array.from(map.values());
  }, [targets]);

  useEffect(() => {
    if (!enabled || uniqueTargets.length === 0) return;
    let cancelled = false;

    const run = async () => {
      const keys = uniqueTargets.map((t) => t.key);
      const preloaded = await preloadTranslationCache(keys);
      if (cancelled) return;

      if (preloaded.size > 0) {
        setEntriesByKey((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const [key, entry] of preloaded) {
            if (!next[key]) {
              next[key] = entry;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      }

      const toFetch = uniqueTargets.filter(
        (t) =>
          !preloaded.has(t.key) &&
          !entriesByKeyRef.current[t.key] &&
          !failedKeysRef.current.has(t.key),
      );
      if (toFetch.length === 0) return;

      setLoadingKeys((prev) => {
        const next = new Set(prev);
        for (const t of toFetch) next.add(t.key);
        return next;
      });

      await Promise.all(
        toFetch.map(async (target) => {
          const entry = await lookupWordTranslation(target.word, target.lang);
          if (cancelled) return;
          setLoadingKeys((prev) => {
            if (!prev.has(target.key)) return prev;
            const next = new Set(prev);
            next.delete(target.key);
            return next;
          });
          if (entry) {
            setEntriesByKey((prev) => ({ ...prev, [target.key]: entry }));
            setFailedKeys((prev) => {
              if (!prev.has(target.key)) return prev;
              const next = new Set(prev);
              next.delete(target.key);
              return next;
            });
          } else {
            setFailedKeys((prev) => {
              const next = new Set(prev);
              next.add(target.key);
              return next;
            });
          }
        }),
      );
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [enabled, uniqueTargets]);

  const retryWord = useCallback(async (word: string, lang: string) => {
    if (shouldSkipTranslation(word, lang)) return;
    const key = buildTranslationCacheKey('word', word, lang);
    setFailedKeys((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    setLoadingKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    const entry = await lookupWordTranslation(word, lang, { allowTranslatorDownload: true });
    setLoadingKeys((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    if (entry) {
      setEntriesByKey((prev) => ({ ...prev, [key]: entry }));
    } else {
      setFailedKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
    }
  }, []);

  const getWordState = useCallback(
    (word: string, lang: string): WordTranslationState => {
      if (shouldSkipTranslation(word, lang)) {
        return { loading: false, failed: false, skipped: true };
      }
      const key = buildTranslationCacheKey('word', word, lang);
      const entry = entriesByKey[key] ?? getMemoryCachedTranslation(key);
      return {
        entry,
        loading: !entry && loadingKeys.has(key),
        failed: !entry && failedKeys.has(key),
        skipped: false,
      };
    },
    [entriesByKey, failedKeys, loadingKeys],
  );

  return { getWordState, retryWord };
}

export function useSentenceTranslations() {
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const [entriesByKey, setEntriesByKey] = useState<Record<string, TranslationEntry>>({});
  const [loadingKeys, setLoadingKeys] = useState<Set<string>>(() => new Set());
  const [failedKeys, setFailedKeys] = useState<Set<string>>(() => new Set());

  const fetchSentence = useCallback(async (sentence: string, lang: string, key: string) => {
    setFailedKeys((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    setLoadingKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });

    const entry = await translateSentence(sentence, lang, { allowTranslatorDownload: true });
    setLoadingKeys((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });

    if (entry) {
      setEntriesByKey((prev) => ({ ...prev, [key]: entry }));
    } else {
      setFailedKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
    }
  }, []);

  const toggleSentence = useCallback(
    (sentence: string, lang: string) => {
      if (shouldSkipTranslation(sentence, lang)) return;
      const key = buildTranslationCacheKey('sentence', sentence, lang);
      const isExpanded = expandedKeys.has(key);
      if (isExpanded) {
        setExpandedKeys((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
        return;
      }

      setExpandedKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });

      const existing = entriesByKey[key] ?? getMemoryCachedTranslation(key);
      if (existing) {
        if (!entriesByKey[key]) {
          setEntriesByKey((prev) => ({ ...prev, [key]: existing }));
        }
        return;
      }
      if (!loadingKeys.has(key)) {
        void fetchSentence(sentence, lang, key);
      }
    },
    [entriesByKey, expandedKeys, fetchSentence, loadingKeys],
  );

  const retrySentence = useCallback(
    (sentence: string, lang: string) => {
      if (shouldSkipTranslation(sentence, lang)) return;
      const key = buildTranslationCacheKey('sentence', sentence, lang);
      setExpandedKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
      void fetchSentence(sentence, lang, key);
    },
    [fetchSentence],
  );

  const getSentenceState = useCallback(
    (sentence: string, lang: string): SentenceTranslationState => {
      if (shouldSkipTranslation(sentence, lang)) {
        return { expanded: false, loading: false, failed: false, skipped: true };
      }
      const key = buildTranslationCacheKey('sentence', sentence, lang);
      const entry = entriesByKey[key] ?? getMemoryCachedTranslation(key);
      return {
        expanded: expandedKeys.has(key),
        entry,
        loading: !entry && loadingKeys.has(key),
        failed: !entry && failedKeys.has(key),
        skipped: false,
      };
    },
    [entriesByKey, expandedKeys, failedKeys, loadingKeys],
  );

  return { getSentenceState, toggleSentence, retrySentence };
}

export function useSingleWordLookup(word: string, lang: string, active: boolean) {
  const skipped = shouldSkipTranslation(word, lang);
  const key = skipped ? '' : buildTranslationCacheKey('word', word, lang);
  const [entry, setEntry] = useState<TranslationEntry | undefined>(() =>
    key ? getMemoryCachedTranslation(key) : undefined,
  );
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const runLookup = useCallback(
    async (allowDownload: boolean) => {
      if (skipped || !key) return;
      const cached = getMemoryCachedTranslation(key);
      if (cached) {
        setEntry(cached);
        setLoading(false);
        setFailed(false);
        return;
      }
      setLoading(true);
      setFailed(false);
      const res = await lookupWordTranslation(word, lang, {
        allowTranslatorDownload: allowDownload,
      });
      setLoading(false);
      if (res) {
        setEntry(res);
      } else {
        setFailed(true);
      }
    },
    [key, lang, skipped, word],
  );

  useEffect(() => {
    if (!key) {
      setEntry(undefined);
      setLoading(false);
      setFailed(false);
      return;
    }
    const cached = getMemoryCachedTranslation(key);
    setEntry(cached);
    setFailed(false);
    if (!active || cached) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    void lookupWordTranslation(word, lang).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (res) {
        setEntry(res);
      } else {
        setFailed(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [active, key, lang, word]);

  return {
    entry,
    loading,
    failed,
    skipped,
    retry: () => void runLookup(true),
  };
}
