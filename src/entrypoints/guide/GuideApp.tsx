import React, { useEffect, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  type ThemePreference,
  type UiLocale,
  type UserSettings,
} from '../../core/types';
import { loadSettings, onSettingsChanged, saveSettings } from '../../storage/settings';
import {
  BiCopy,
  GuideScenariosSection,
  GuideShortcutsAndPrivacy,
  GuideWorkflowSection,
  resolveGuideAsset,
} from './GuideSections';

export const GuideApp: React.FC = () => {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    void loadSettings().then(setSettings);
    return onSettingsChanged(setSettings);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      if (settings.theme === 'dark' || settings.theme === 'light') {
        root.dataset.theme = settings.theme;
      } else {
        root.dataset.theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      }
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  const setLocale = (uiLocale: UiLocale) => {
    const next = { ...settings, uiLocale };
    setSettings(next);
    void saveSettings(next);
  };

  const setTheme = (theme: ThemePreference) => {
    const next = { ...settings, theme };
    setSettings(next);
    void saveSettings(next);
  };

  const locale = settings.uiLocale;

  return (
    <div className="min-h-[100dvh]" style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}>
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 92%, transparent)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-5">
          <div className="flex items-center gap-2.5">
            <svg
              className="h-5 w-5"
              style={{ color: 'var(--accent-source)' }}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />
            </svg>
            <span className="text-[16px] font-semibold tracking-tight">Shadolo</span>
            <span
              className="rounded-full border px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <BiCopy locale={locale} zh="内置使用指南" en="Built-in Guide" inline />
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="inline-flex rounded-full border p-0.5 text-[12px] font-medium"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
              role="group"
              aria-label="Interface language mode"
            >
              {(
                [
                  { id: 'zh', label: '中文' },
                  { id: 'en', label: 'EN' },
                  { id: 'bilingual', label: '中英' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLocale(opt.id)}
                  className="tactile-btn rounded-full px-2.5 py-1"
                  style={{
                    backgroundColor: locale === opt.id ? 'var(--bg-surface)' : 'transparent',
                    color: locale === opt.id ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div
              className="hidden rounded-full border p-0.5 text-[11.5px] font-medium sm:inline-flex"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
            >
              {(['system', 'light', 'dark'] as ThemePreference[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTheme(mode)}
                  className="rounded-full px-2 py-1 capitalize"
                  style={{
                    backgroundColor: settings.theme === mode ? 'var(--bg-surface)' : 'transparent',
                    color: settings.theme === mode ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-12 px-5 py-10">
        <section className="space-y-6">
          <div className="max-w-3xl space-y-3">
            <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] sm:text-[34px]">
              <BiCopy
                locale={locale}
                zh="把任意 YouTube / Netflix 视频或网页文章，变成你的影子跟读工作室"
                en="Turn any YouTube or Netflix video or web article into one calm shadowing studio"
              />
            </h1>
            <p className="text-[15px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <BiCopy
                locale={locale}
                zh="有音视频时直接切片原声跟读；没有音频时先自动合成自然语音并缓存在本地，再进入完全一致的「听原声 → 录音跟读 → AB 波形对比与多语言逐词打分」闭环。"
                en="Shadow native video audio directly when media exists, or synthesize & cache natural TTS speech automatically for text articles — all inside one keyboard-first Side Panel loop."
              />
            </p>
          </div>

          <div
            className="overflow-hidden rounded-2xl border p-2 shadow-sm"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <img
              src={resolveGuideAsset('hero-showcase.png')}
              alt="Shadolo 4-screen Acoustic Studio preview"
              className="w-full rounded-xl"
            />
          </div>
        </section>

        <GuideWorkflowSection locale={locale} />
        <GuideScenariosSection locale={locale} />
        <GuideShortcutsAndPrivacy locale={locale} />
      </main>
    </div>
  );
};
