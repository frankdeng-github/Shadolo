import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowSquareOut,
  BookOpenText,
  Cloud,
  Database,
  Keyboard,
  Microphone,
  Palette,
  SlidersHorizontal,
  Trash,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import type {
  CloudAuthState,
  CloudRuntimeConfig,
  ThemePreference,
  UiLocale,
  UiPalette,
  UserSettings,
} from '../../../core/types';
import { t } from '../../../core/i18n';
import type { StorageStats } from '../../../storage/db';
import { testTtsProvider } from '../../../tts/providers';
import { AudioClipPlayer } from '../../../audio/waveform';
import { RewardSoundEngine } from '../../../audio/reward-sfx';
import { AccountSettingsCard } from './AccountBanner';
import { SectionHeading, SegmentedControl } from './settings/SettingsPrimitives';
import { TtsProviderSection } from './settings/TtsProviderSection';
import { AsrAndPrefsSection } from './settings/AsrAndPrefsSection';

interface SettingsViewProps {
  settings: UserSettings;
  storageStats: StorageStats;
  asrLocalReady: boolean;
  micPermission: 'checking' | 'granted' | 'prompt' | 'denied';
  auth: CloudAuthState;
  runtimeConfig?: CloudRuntimeConfig;
  syncing: boolean;
  onOpenSignIn: () => void;
  onOpenPaywall: () => void;
  onSyncNow: () => void;
  onSignOut: () => void;
  onUpdateSettings: (next: UserSettings) => void;
  onOpenGuide: () => void;
  onOpenMicSetup: () => void;
  onClearTtsCache: () => Promise<void>;
  onBack: () => void;
}

const PaletteSwatchPicker: React.FC<{
  locale: UiLocale;
  palette: UiPalette;
  onSelect: (palette: UiPalette) => void;
}> = ({ locale, palette, onSelect }) => {
  const options: Array<{
    id: UiPalette;
    name: string;
    desc: string;
    primary: string;
    secondary: string;
    canvas: string;
  }> = [
    {
      id: 'mint',
      name: t(locale, 'paletteMintName'),
      desc: t(locale, 'paletteMintDesc'),
      primary: '#2EC4B6',
      secondary: '#FFB703',
      canvas: '#F7F9F8',
    },
    {
      id: 'apricot',
      name: t(locale, 'paletteApricotName'),
      desc: t(locale, 'paletteApricotDesc'),
      primary: '#FF7A59',
      secondary: '#4CC9F0',
      canvas: '#FAF8F5',
    },
  ];

  return (
    <div className="space-y-2 p-3.5">
      <div className="text-[13px] font-semibold">{t(locale, 'studioPaletteLabel')}</div>
      <div className="grid grid-cols-2 gap-2.5">
        {options.map((opt, idx) => {
          const active = palette === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              data-sfx="cycle"
              data-sfx-step={idx + 1}
              onClick={() => onSelect(opt.id)}
              aria-pressed={active}
              className="tactile-btn flex items-center gap-2.5 rounded-2xl border-2 p-2.5 text-left"
              style={{
                backgroundColor: active ? 'var(--accent-primary-soft)' : 'var(--bg-canvas)',
                borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
              }}
            >
              <span
                className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
                style={{ backgroundColor: opt.canvas, borderColor: 'rgba(0,0,0,0.06)' }}
              >
                <span
                  className="h-5 w-5 rounded-full"
                  style={{ backgroundColor: opt.primary }}
                />
                <span
                  className="absolute bottom-1 right-1 h-3 w-3 rounded-full ring-2 ring-white"
                  style={{ backgroundColor: opt.secondary }}
                />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[12.5px] font-bold">{opt.name}</span>
                <span className="block truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {opt.desc}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

const InterfaceAndMicSection: React.FC<{
  locale: UiLocale;
  theme: ThemePreference;
  palette: UiPalette;
  micPermission: SettingsViewProps['micPermission'];
  onChangeLocale: (uiLocale: UiLocale) => void;
  onChangeTheme: (theme: ThemePreference) => void;
  onChangePalette: (uiPalette: UiPalette) => void;
  onOpenGuide: () => void;
  onOpenMicSetup: () => void;
}> = ({
  locale,
  theme,
  palette,
  micPermission,
  onChangeLocale,
  onChangeTheme,
  onChangePalette,
  onOpenGuide,
  onOpenMicSetup,
}) => {
  const micOk = micPermission === 'granted';
  const micColor = micOk ? 'var(--semantic-correct)' : 'var(--accent-highlight-ink)';
  const micSoft = micOk ? 'var(--semantic-correct-soft)' : 'var(--accent-highlight-soft)';
  const micBadge = micOk
    ? locale === 'en'
      ? 'Granted'
      : '已授权'
    : locale === 'en'
      ? 'Needs Setup'
      : '待检测';

  return (
    <section className="space-y-2">
      <SectionHeading icon={<Palette className="h-4 w-4" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />}>
        {t(locale, 'secInterfaceAndGuide')}
      </SectionHeading>

      <div className="q-card divide-y divide-[var(--border-subtle)] overflow-hidden">
        <PaletteSwatchPicker locale={locale} palette={palette} onSelect={onChangePalette} />

        <div className="flex items-center justify-between gap-3 p-3.5">
          <span className="text-[13px] font-semibold">{t(locale, 'studioThemeLabel')}</span>
          <SegmentedControl<ThemePreference>
            value={theme}
            onChange={onChangeTheme}
            options={[
              { id: 'system', label: t(locale, 'themeSystem') },
              { id: 'light', label: t(locale, 'themeLight') },
              { id: 'dark', label: t(locale, 'themeDark') },
            ]}
          />
        </div>

        <div className="flex items-center justify-between gap-3 p-3.5">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold">{t(locale, 'uiLocaleLabel')}</div>
            <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
              {t(locale, 'uiLocaleDesc')}
            </div>
          </div>
          <SegmentedControl<UiLocale>
            ariaLabel="Interface language mode"
            value={locale}
            onChange={onChangeLocale}
            options={[
              { id: 'zh', label: '中文' },
              { id: 'en', label: 'EN' },
              { id: 'bilingual', label: '中英' },
            ]}
          />
        </div>

        <div className="flex items-center justify-between gap-3 p-3.5">
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--accent-primary-soft)', color: 'var(--accent-primary-ink)' }}
            >
              <BookOpenText className="h-4 w-4" weight="duotone" />
            </span>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold">{t(locale, 'guideCardTitle')}</div>
              <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                {t(locale, 'guideCardDesc')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenGuide}
            className="q-button-soft inline-flex h-8 shrink-0 items-center gap-1 px-2.5 text-[12px]"
          >
            <span>{t(locale, 'openBtn')}</span>
            <ArrowSquareOut className="h-3.5 w-3.5" weight="duotone" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 p-3.5">
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: micSoft, color: micColor }}
            >
              <Microphone className="h-4 w-4" weight="duotone" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[13px] font-semibold">{t(locale, 'micSettingsTitle')}</span>
                <span
                  className="font-mono-tabular rounded-full px-2 py-0.5 text-[10px] font-bold"
                  style={{ backgroundColor: micSoft, color: micColor }}
                >
                  {micBadge}
                </span>
              </div>
              <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                {t(locale, 'micSettingsDesc')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenMicSetup}
            className="q-button-soft inline-flex h-8 shrink-0 items-center gap-1 px-2.5 text-[12px]"
          >
            <span>{t(locale, 'micSetupBtn')}</span>
            <ArrowSquareOut className="h-3.5 w-3.5" weight="duotone" />
          </button>
        </div>
      </div>
    </section>
  );
};

const SettingsTopBar: React.FC<{ locale: UiLocale; onBack: () => void }> = ({ locale, onBack }) => (
  <div
    className="flex h-[52px] shrink-0 items-center justify-between px-3.5"
    style={{ backgroundColor: 'var(--bg-canvas)' }}
  >
    <div className="flex items-center gap-2">
      <button
        type="button"
        data-sfx="back"
        onClick={onBack}
        aria-label={t(locale, 'backToPractice')}
        className="tactile-btn hover-surface inline-flex h-8 w-8 items-center justify-center rounded-xl border"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        <ArrowLeft className="h-4 w-4" weight="bold" />
      </button>
      <h1 className="text-[15px] font-extrabold tracking-tight">{t(locale, 'settingsTitle')}</h1>
    </div>
    <span
      className="font-mono-tabular rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
      style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
    >
      v0.1.0
    </span>
  </div>
);

const StorageAndShortcutsSections: React.FC<{
  locale: UiLocale;
  storageStats: StorageStats;
  ttsCacheMaxMb: number;
  onClearTtsCache: () => Promise<void>;
}> = ({ locale, storageStats, ttsCacheMaxMb, onClearTtsCache }) => {
  const ttsMb = storageStats.ttsBytes / (1024 * 1024);
  const recMb = storageStats.recordingBytes / (1024 * 1024);
  const cachePct = Math.min(100, (ttsMb / Math.max(10, ttsCacheMaxMb)) * 100);
  const localizedShortcuts = [
    { key: 'Space', desc: t(locale, 'scRecord') },
    { key: 'Shift+Space', desc: t(locale, 'scPtt') },
    { key: 'R', desc: t(locale, 'scReplay') },
    { key: 'A', desc: t(locale, 'scCompare') },
    { key: 'B', desc: t(locale, 'scBlind') },
    { key: 'N', desc: t(locale, 'scNext') },
  ];

  return (
    <>
      <section className="space-y-2">
        <SectionHeading icon={<Database className="h-4 w-4" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />}>
          {t(locale, 'secStorage')}
        </SectionHeading>
        <div className="q-card space-y-2.5 p-3.5">
          <div className="font-mono-tabular text-[12px] font-medium">
            TTS Audio Cache: {ttsMb.toFixed(1)} MB / {ttsCacheMaxMb} MB ({storageStats.ttsCount} clips)
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <div
              className="h-full rounded-full"
              style={{ width: `${Math.max(3, cachePct)}%`, backgroundColor: 'var(--accent-primary)' }}
            />
          </div>
          <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            <span className="font-mono-tabular">
              Saved Recordings: {recMb.toFixed(1)} MB ({storageStats.recordingCount})
            </span>
            <button
              type="button"
              data-sfx="danger"
              onClick={() => void onClearTtsCache()}
              className="q-button-soft inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px]"
            >
              <Trash className="h-3.5 w-3.5" weight="duotone" />
              {t(locale, 'clearTtsCache')}
            </button>
          </div>
        </div>
      </section>

      <section className="space-y-2 pb-2">
        <SectionHeading icon={<Keyboard className="h-4 w-4" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />}>
          {t(locale, 'secShortcuts')}
        </SectionHeading>
        <div className="q-card grid grid-cols-2 gap-2.5 p-3.5">
          {localizedShortcuts.map((sc) => (
            <div key={sc.key} className="flex items-center justify-between gap-2 text-[11.5px]">
              <span style={{ color: 'var(--text-secondary)' }}>{sc.desc}</span>
              <span className="keycap shrink-0">{sc.key}</span>
            </div>
          ))}
        </div>
      </section>
    </>
  );
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  storageStats,
  asrLocalReady,
  micPermission,
  auth,
  runtimeConfig,
  syncing,
  onOpenSignIn,
  onOpenPaywall,
  onSyncNow,
  onSignOut,
  onUpdateSettings,
  onOpenGuide,
  onOpenMicSetup,
  onClearTtsCache,
  onBack,
}) => {
  const locale = settings.uiLocale;
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testLatencyMs, setTestLatencyMs] = useState<number | null>(null);
  const [previewPlayer] = useState(() => new AudioClipPlayer());
  const [rewardPreviewEngine] = useState(() => new RewardSoundEngine());

  useEffect(() => {
    return () => {
      previewPlayer.stop();
      rewardPreviewEngine.dispose();
    };
  }, [previewPlayer, rewardPreviewEngine]);

  const handleTestVoice = async () => {
    setTesting(true);
    setTestLatencyMs(null);
    try {
      const { latencyMs, blob } = await testTtsProvider(settings);
      setTestLatencyMs(latencyMs);
      toast.success(`TTS connected (${latencyMs}ms)`);
      void previewPlayer.playBlob(blob).catch(() => {});
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'TTS connection failed');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SettingsTopBar locale={locale} onBack={onBack} />
      <div className="studio-scroll flex-1 space-y-5 overflow-y-auto px-3.5 pb-5 pt-1.5">
        <InterfaceAndMicSection
          locale={locale}
          theme={settings.theme}
          palette={settings.uiPalette}
          micPermission={micPermission}
          onChangeLocale={(uiLocale) => onUpdateSettings({ ...settings, uiLocale })}
          onChangeTheme={(theme) => onUpdateSettings({ ...settings, theme })}
          onChangePalette={(uiPalette) => onUpdateSettings({ ...settings, uiPalette })}
          onOpenGuide={onOpenGuide}
          onOpenMicSetup={onOpenMicSetup}
        />

        <section className="space-y-2">
          <SectionHeading icon={<Cloud className="h-4 w-4" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />}>
            {runtimeConfig?.billingEnabled
              ? locale === 'en'
                ? 'Account & Cloud Quota'
                : '账号、试用额度与云同步'
              : locale === 'en'
                ? 'Account & Free Cloud Quota'
                : '账号、免费云端额度与云同步'}
          </SectionHeading>
          <AccountSettingsCard
            locale={locale}
            auth={auth}
            runtimeConfig={runtimeConfig}
            syncing={syncing}
            onOpenSignIn={onOpenSignIn}
            onOpenPaywall={onOpenPaywall}
            onSyncNow={onSyncNow}
            onSignOut={onSignOut}
          />
        </section>

        <TtsProviderSection
          locale={locale}
          settings={settings}
          showKey={showKey}
          testing={testing}
          testLatencyMs={testLatencyMs}
          onToggleShowKey={() => setShowKey((v) => !v)}
          onUpdateSettings={onUpdateSettings}
          onTestVoice={() => void handleTestVoice()}
        />

        <section className="space-y-2">
          <SectionHeading icon={<SlidersHorizontal className="h-4 w-4" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />}>
            {t(locale, 'secAsrDisplay')}
          </SectionHeading>
          <AsrAndPrefsSection
            locale={locale}
            settings={settings}
            asrLocalReady={asrLocalReady}
            showKey={showKey}
            rewardPreviewEngine={rewardPreviewEngine}
            onUpdateSettings={onUpdateSettings}
          />
        </section>

        <StorageAndShortcutsSections
          locale={locale}
          storageStats={storageStats}
          ttsCacheMaxMb={settings.ttsCacheMaxMb}
          onClearTtsCache={onClearTtsCache}
        />
      </div>
    </div>
  );
};
