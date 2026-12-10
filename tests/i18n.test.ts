import { describe, expect, it } from 'vitest';
import { pickLocaleText, t, UI_STRINGS, type UiStringKey } from '../src/core/i18n';
import { DEFAULT_SETTINGS, type UiLocale } from '../src/core/types';

describe('Trilingual UI i18n (zh / en / bilingual)', () => {
  it('returns non-empty localized text for every key across all three modes', () => {
    const keys = Object.keys(UI_STRINGS) as UiStringKey[];
    const modes: UiLocale[] = ['zh', 'en', 'bilingual'];

    expect(keys.length).toBeGreaterThan(40);
    for (const key of keys) {
      for (const mode of modes) {
        const value = t(mode, key);
        expect(value.trim().length, `${key} (${mode})`).toBeGreaterThan(0);
      }
    }
  });

  it('distinguishes Chinese, English, and Bilingual display modes cleanly', () => {
    expect(t('zh', 'openGuide')).toBe('使用文档');
    expect(t('en', 'openGuide')).toBe('User Guide');
    expect(t('bilingual', 'openGuide')).toContain('使用文档');
    expect(t('bilingual', 'openGuide')).toContain('Guide');

    expect(pickLocaleText('zh', '内置文档', 'Built-in Guide')).toBe('内置文档');
    expect(pickLocaleText('en', '内置文档', 'Built-in Guide')).toBe('Built-in Guide');
    expect(pickLocaleText('bilingual', '内置文档', 'Built-in Guide')).toBe('内置文档 / Built-in Guide');
  });

  it('defaults uiLocale in DEFAULT_SETTINGS to bilingual', () => {
    expect(DEFAULT_SETTINGS.uiLocale).toBe('bilingual');
  });
});
