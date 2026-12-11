import React, { useEffect, useState } from 'react';
import { IconContext } from '@phosphor-icons/react';
import { ShadoloBrandMark } from '../shared/ShadoloBrandMark';
import { ShadoloMascot } from '../shared/ShadoloMascot';
import { useUiButtonSounds } from '../shared/useUiButtonSounds';
import {
  DEFAULT_SETTINGS,
  type ThemePreference,
  type UiLocale,
  type UiPalette,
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

const GuideTopHeader: React.FC<{
  locale: UiLocale;
  theme: ThemePreference;
  palette: UiPalette;
  onSelectLocale: (locale: UiLocale) => void;
  onSelectTheme: (theme: ThemePreference) => void;
  onSelectPalette: (palette: UiPalette) => void;
}> = ({ locale, theme, palette, onSelectLocale, onSelectTheme, onSelectPalette }) => (
  <header
    className="sticky top-0 z-30 border-b backdrop-blur-md"
    style={{
      backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 92%, transparent)',
      borderColor: 'var(--border-subtle)',
    }}
  >
    <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-5">
      <div className="flex items-center gap-2.5">
        <ShadoloBrandMark size="md" />
        <span className="text-[16px] font-extrabold tracking-tight">Shadolo</span>
        <span
          className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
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
          className="hidden rounded-full border p-0.5 text-[11.5px] font-semibold md:inline-flex"
          style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
          role="group"
          aria-label="Color palette"
        >
          {(
            [
              { id: 'mint', label: locale === 'en' ? 'Mint' : '薄荷', dot: '#2EC4B6' },
              { id: 'apricot', label: locale === 'en' ? 'Apricot' : '杏桃', dot: '#FF7A59' },
            ] as const
          ).map((opt, idx) => (
            <button
              key={opt.id}
              type="button"
              data-sfx="cycle"
              data-sfx-step={idx + 1}
              onClick={() => onSelectPalette(opt.id)}
              className="tactile-btn inline-flex items-center gap-1.5 rounded-full px-2.5 py-1"
              style={{
                backgroundColor: palette === opt.id ? 'var(--bg-surface)' : 'transparent',
                color: palette === opt.id ? 'var(--text-primary)' : 'var(--text-secondary)',
                boxShadow: palette === opt.id ? 'var(--shadow-card)' : 'none',
              }}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: opt.dot }} />
              <span>{opt.label}</span>
            </button>
          ))}
        </div>

        <div
          className="inline-flex rounded-full border p-0.5 text-[12px] font-semibold"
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
              onClick={() => onSelectLocale(opt.id)}
              className="tactile-btn rounded-full px-2.5 py-1"
              style={{
                backgroundColor: locale === opt.id ? 'var(--bg-surface)' : 'transparent',
                color: locale === opt.id ? 'var(--text-primary)' : 'var(--text-secondary)',
                boxShadow: locale === opt.id ? 'var(--shadow-card)' : 'none',
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div
          className="hidden rounded-full border p-0.5 text-[11.5px] font-semibold sm:inline-flex"
          style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
        >
          {(['system', 'light', 'dark'] as ThemePreference[]).map((mode, idx) => (
            <button
              key={mode}
              type="button"
              data-sfx="cycle"
              data-sfx-step={idx}
              onClick={() => onSelectTheme(mode)}
              className="tactile-btn rounded-full px-2.5 py-1 capitalize"
              style={{
                backgroundColor: theme === mode ? 'var(--bg-surface)' : 'transparent',
                color: theme === mode ? 'var(--text-primary)' : 'var(--text-secondary)',
                boxShadow: theme === mode ? 'var(--shadow-card)' : 'none',
              }}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>
    </div>
  </header>
);

const GuideHeroSection: React.FC<{ locale: UiLocale }> = ({ locale }) => {
  const [poked, setPoked] = useState(false);
  return (
    <section className="space-y-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div className="max-w-3xl space-y-3">
          <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.02em] sm:text-[34px]">
            <BiCopy
              locale={locale}
              zh="把任意 YouTube / B站 / Netflix 视频或网页文章，变成轻松治愈的影子跟读角"
              en="Turn any YouTube, Bilibili, or Netflix video or web article into a tactile shadowing space"
            />
          </h1>
          <p className="text-[15px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            <BiCopy
              locale={locale}
              zh="有音视频时直接切片原声跟读，纯文本先合成自然语音；搭配 Q 版伙伴「洛洛」、每日连胜打卡与同伴排行榜，开口跟读就能兑换免费 Pro 时长。"
              en="Shadow native video clips or synthesize natural TTS for web articles — paired with chibi buddy Lolo, daily streak check-ins, live leaderboard, and points redeemable for free Pro days."
            />
          </p>
        </div>
        <ShadoloMascot
          mood={poked ? 'cheer' : 'wave'}
          size="xl"
          animate={poked ? 'poke' : 'breathe'}
          showEmotes
          alt={locale === 'en' ? 'Tap Lolo to say hi' : '点一点洛洛打招呼'}
          onClick={() => {
            setPoked(true);
            window.setTimeout(() => setPoked(false), 1200);
          }}
          className="shrink-0"
        />
      </div>

      <div className="q-card overflow-hidden p-2">
        <img
          src={resolveGuideAsset('hero-showcase.png')}
          alt="Shadolo Side Panel 4-screen showcase"
          className="w-full rounded-xl"
        />
      </div>
    </section>
  );
};

export const GuideApp: React.FC = () => {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  useUiButtonSounds(settings.uiSoundEffects, settings.rewardSoundVolume);

  useEffect(() => {
    void loadSettings().then(setSettings);
    return onSettingsChanged(setSettings);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.palette = settings.uiPalette === 'apricot' ? 'apricot' : 'mint';
    const apply = () => {
      root.dataset.theme =
        settings.theme === 'dark' || settings.theme === 'light'
          ? settings.theme
          : window.matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light';
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme, settings.uiPalette]);

  const updateSettings = (patch: Partial<UserSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    void saveSettings(next);
  };

  return (
    <IconContext.Provider value={{ weight: 'duotone' }}>
      <div className="min-h-[100dvh]" style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}>
        <GuideTopHeader
          locale={settings.uiLocale}
          theme={settings.theme}
          palette={settings.uiPalette}
          onSelectLocale={(uiLocale) => updateSettings({ uiLocale })}
          onSelectTheme={(theme) => updateSettings({ theme })}
          onSelectPalette={(uiPalette) => updateSettings({ uiPalette })}
        />
        <main className="mx-auto max-w-5xl space-y-12 px-5 py-10">
          <GuideHeroSection locale={settings.uiLocale} />
          <GuideWorkflowSection locale={settings.uiLocale} />
          <GuideScenariosSection locale={settings.uiLocale} />
          <GuideShortcutsAndPrivacy locale={settings.uiLocale} />
        </main>
      </div>
    </IconContext.Provider>
  );
};
