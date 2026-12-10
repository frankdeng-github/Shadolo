import React, { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, ExternalLink, Mic, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { CloudAuthState, UiLocale, UserSettings } from '../../../core/types';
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

const InterfaceAndMicSection: React.FC<{
  locale: UiLocale;
  micPermission: SettingsViewProps['micPermission'];
  onChangeLocale: (uiLocale: UiLocale) => void;
  onOpenGuide: () => void;
  onOpenMicSetup: () => void;
}> = ({ locale, micPermission, onChangeLocale, onOpenGuide, onOpenMicSetup }) => {
  const micOk = micPermission === 'granted';
  const micColor = micOk ? 'var(--semantic-correct)' : 'var(--semantic-close)';
  const micSoft = micOk ? 'var(--semantic-correct-soft)' : 'var(--semantic-close-soft)';
  const micBadge = micOk
    ? locale === 'en'
      ? 'Granted'
      : '已授权'
    : locale === 'en'
      ? 'Needs Setup'
      : '待检测';

  return (
    <section className="space-y-2">
      <SectionHeading>{t(locale, 'secInterfaceAndGuide')}</SectionHeading>

      <div
        className="divide-y divide-[var(--border-subtle)] rounded-xl border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-3 p-3.5">
          <div className="min-w-0">
            <div className="text-[13px] font-medium">{t(locale, 'uiLocaleLabel')}</div>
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
              className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
              style={{ backgroundColor: 'var(--accent-source-soft)', color: 'var(--accent-source)' }}
            >
              <BookOpen className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[13px] font-medium">{t(locale, 'guideCardTitle')}</div>
              <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                {t(locale, 'guideCardDesc')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenGuide}
            className="tactile-btn inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[12px] font-medium"
            style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
          >
            <span>{t(locale, 'openBtn')}</span>
            <ExternalLink className="h-3 w-3" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 p-3.5">
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
              style={{ backgroundColor: micSoft, color: micColor }}
            >
              <Mic className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[13px] font-medium">{t(locale, 'micSettingsTitle')}</span>
                <span
                  className="font-mono-tabular rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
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
            className="tactile-btn hover-surface inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-medium"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            <span>{t(locale, 'micSetupBtn')}</span>
            <ExternalLink className="h-3 w-3" />
          </button>
        </div>
      </div>
    </section>
  );
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  storageStats,
  asrLocalReady,
  micPermission,
  auth,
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

  const ttsMb = storageStats.ttsBytes / (1024 * 1024);
  const recMb = storageStats.recordingBytes / (1024 * 1024);
  const cachePct = Math.min(100, (ttsMb / Math.max(10, settings.ttsCacheMaxMb)) * 100);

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

  const localizedShortcuts = [
    { key: 'Space', desc: t(locale, 'scRecord') },
    { key: 'Shift+Space', desc: t(locale, 'scPtt') },
    { key: 'R', desc: t(locale, 'scReplay') },
    { key: 'A', desc: t(locale, 'scCompare') },
    { key: 'B', desc: t(locale, 'scBlind') },
    { key: 'N', desc: t(locale, 'scNext') },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="flex h-12 shrink-0 items-center justify-between border-b px-3.5"
        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label={t(locale, 'backToPractice')}
            className="tactile-btn hover-surface inline-flex h-8 w-8 items-center justify-center rounded-lg"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <h1 className="text-[14.5px] font-semibold tracking-tight">{t(locale, 'settingsTitle')}</h1>
        </div>
        <span
          className="font-mono-tabular rounded-md px-2 py-0.5 text-[11px]"
          style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
        >
          v0.1.0
        </span>
      </div>

      <div className="studio-scroll flex-1 space-y-5 overflow-y-auto px-3.5 py-4">
        <section className="space-y-2">
          <SectionHeading>
            {locale === 'en' ? 'Account & Cloud Quota' : '账号、试用额度与云同步'}
          </SectionHeading>
          <AccountSettingsCard
            locale={locale}
            auth={auth}
            syncing={syncing}
            onOpenSignIn={onOpenSignIn}
            onOpenPaywall={onOpenPaywall}
            onSyncNow={onSyncNow}
            onSignOut={onSignOut}
          />
        </section>

        <InterfaceAndMicSection
          locale={locale}
          micPermission={micPermission}
          onChangeLocale={(uiLocale) => onUpdateSettings({ ...settings, uiLocale })}
          onOpenGuide={onOpenGuide}
          onOpenMicSetup={onOpenMicSetup}
        />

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

        <AsrAndPrefsSection
          locale={locale}
          settings={settings}
          asrLocalReady={asrLocalReady}
          showKey={showKey}
          rewardPreviewEngine={rewardPreviewEngine}
          onUpdateSettings={onUpdateSettings}
        />

        <section className="space-y-2">
          <SectionHeading>{t(locale, 'secStorage')}</SectionHeading>
          <div
            className="space-y-2.5 rounded-xl border p-3.5"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="font-mono-tabular text-[12px]">
              TTS Audio Cache: {ttsMb.toFixed(1)} MB / {settings.ttsCacheMaxMb} MB ({storageStats.ttsCount} clips)
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.max(2, cachePct)}%`, backgroundColor: 'var(--accent-source)' }}
              />
            </div>
            <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
              <span className="font-mono-tabular">
                Saved Recordings: {recMb.toFixed(1)} MB ({storageStats.recordingCount})
              </span>
              <button
                type="button"
                onClick={() => void onClearTtsCache()}
                className="tactile-btn hover-surface inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11.5px] font-medium"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                <Trash2 className="h-3 w-3" />
                {t(locale, 'clearTtsCache')}
              </button>
            </div>
          </div>
        </section>

        <section className="space-y-2 pb-2">
          <SectionHeading>{t(locale, 'secShortcuts')}</SectionHeading>
          <div
            className="grid grid-cols-2 gap-2 rounded-xl border p-3"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            {localizedShortcuts.map((sc) => (
              <div key={sc.key} className="flex items-center justify-between gap-2 text-[11.5px]">
                <span style={{ color: 'var(--text-secondary)' }}>{sc.desc}</span>
                <span className="keycap shrink-0">{sc.key}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
