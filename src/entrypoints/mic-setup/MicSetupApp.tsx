import React, { useEffect, useState } from 'react';
import { CheckCircle, IconContext, Microphone, WarningCircle } from '@phosphor-icons/react';
import { DEFAULT_SETTINGS, type UiLocale, type UserSettings } from '../../core/types';
import { pickLocaleText } from '../../core/i18n';
import { loadSettings, onSettingsChanged, saveSettings } from '../../storage/settings';
import { useUiButtonSounds } from '../shared/useUiButtonSounds';
import { useMicMonitor, type PermState } from './useMicMonitor';
import { MicHardwareSection } from './MicHardwareSection';

const PERM_BADGE_STYLES: Record<PermState, { bg: string; color: string; zh: string; en: string }> = {
  granted: { bg: 'var(--semantic-correct-soft)', color: 'var(--semantic-correct)', zh: '已授权', en: 'Granted' },
  denied: { bg: 'var(--semantic-missed-soft)', color: 'var(--semantic-missed)', zh: '已拒绝', en: 'Denied' },
  prompt: { bg: 'var(--accent-highlight-soft)', color: 'var(--accent-highlight-ink)', zh: '待授权', en: 'Pending' },
  checking: { bg: 'var(--accent-highlight-soft)', color: 'var(--accent-highlight-ink)', zh: '待授权', en: 'Pending' },
};

const MicPermissionCard: React.FC<{
  locale: UiLocale;
  permState: PermState;
  errorMsg: string | null;
  onRequestPermission: () => void;
}> = ({ locale, permState, errorMsg, onRequestPermission }) => {
  const badge = PERM_BADGE_STYLES[permState];
  return (
    <div
      className="space-y-3 rounded-2xl border p-4"
      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-bold">
          {pickLocaleText(locale, '1. 浏览器麦克风权限', '1. Browser Mic Permission', ' · ')}
        </span>
        <span
          className="font-mono-tabular shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold"
          style={{ backgroundColor: badge.bg, color: badge.color }}
        >
          {pickLocaleText(locale, badge.zh, badge.en, ' · ')}
        </span>
      </div>

      {permState !== 'granted' && (
        <button
          type="button"
          onClick={onRequestPermission}
          className="q-button flex h-11 w-full items-center justify-center gap-2 text-[13.5px]"
        >
          <Microphone className="h-4 w-4" weight="duotone" />
          {pickLocaleText(locale, '点击允许麦克风权限', 'Grant Microphone Permission', ' · ')}
        </button>
      )}

      {permState === 'denied' && (
        <div
          className="flex items-start gap-2 rounded-2xl border p-3 text-[12px]"
          style={{
            backgroundColor: 'var(--semantic-missed-soft)',
            borderColor: 'var(--semantic-missed)',
            color: 'var(--semantic-missed)',
          }}
        >
          <WarningCircle className="mt-0.5 h-4 w-4 shrink-0" weight="duotone" />
          <span>
            {pickLocaleText(
              locale,
              '浏览器已拒绝权限：请点地址栏左侧设置图标 → 将「麦克风」改为「允许」，再点击重试。',
              'Denied: click the site-settings icon left of the address bar, set Microphone to Allow, then retry.',
            )}
          </span>
        </div>
      )}

      {errorMsg && permState !== 'denied' && (
        <p className="text-[12px]" style={{ color: 'var(--semantic-missed)' }}>
          {errorMsg}
        </p>
      )}
    </div>
  );
};

export const MicSetupApp: React.FC = () => {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const locale: UiLocale = settings.uiLocale;
  useUiButtonSounds(settings.uiSoundEffects, settings.rewardSoundVolume);

  useEffect(() => {
    void loadSettings().then(setSettings);
    return onSettingsChanged(setSettings);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.palette = settings.uiPalette === 'apricot' ? 'apricot' : 'mint';
    root.dataset.theme =
      settings.theme === 'dark' || settings.theme === 'light'
        ? settings.theme
        : window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
  }, [settings.theme, settings.uiPalette]);

  const monitor = useMicMonitor(settings, locale);
  const micHardwareOk = monitor.peakDetected >= 0.05;
  const micSeemsSilent = !micHardwareOk && monitor.monitorElapsedSec >= 4;
  const isReady = monitor.permState === 'granted' && micHardwareOk;

  const handleSelectDevice = async (deviceId: string) => {
    const next = { ...settings, selectedMicDeviceId: deviceId };
    setSettings(next);
    await saveSettings(next);
    await monitor.startMonitor(deviceId || undefined);
  };

  return (
    <IconContext.Provider value={{ weight: 'duotone' }}>
      <div
        className="flex min-h-[100dvh] items-center justify-center p-6"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      >
        <div className="q-card w-full max-w-lg space-y-5 p-6">
          <div className="flex items-start gap-3">
            <span
              className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
              style={{
                backgroundColor: isReady ? 'var(--semantic-correct-soft)' : 'var(--accent-primary-soft)',
                color: isReady ? 'var(--semantic-correct)' : 'var(--accent-primary-ink)',
              }}
            >
              {isReady ? <CheckCircle className="h-5 w-5" weight="duotone" /> : <Microphone className="h-5 w-5" weight="duotone" />}
            </span>
            <div>
              <h1 className="text-[17.5px] font-extrabold tracking-tight">
                {pickLocaleText(locale, 'Shadolo 麦克风授权与设备测试', 'Shadolo Microphone Setup & Test', ' · ')}
              </h1>
              <p className="mt-0.5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                {pickLocaleText(
                  locale,
                  '在此完成一次授权和收音检测，右侧 Side Panel 以后永久免弹窗直接录音。',
                  'Grant & test once here so the Side Panel can record seamlessly.',
                )}
              </p>
            </div>
          </div>

          <MicPermissionCard
            locale={locale}
            permState={monitor.permState}
            errorMsg={monitor.errorMsg}
            onRequestPermission={() => void monitor.startMonitor(settings.selectedMicDeviceId || undefined)}
          />

          {monitor.permState === 'granted' && (
            <MicHardwareSection
              locale={locale}
              selectedMicDeviceId={settings.selectedMicDeviceId}
              devices={monitor.devices}
              liveLevel={monitor.liveLevel}
              peakDetected={monitor.peakDetected}
              micHardwareOk={micHardwareOk}
              micSeemsSilent={micSeemsSilent}
              isTestingRec={monitor.isTestingRec}
              testClip={monitor.testClip}
              playProgress={monitor.playProgress}
              asrChecking={monitor.asrChecking}
              asrResult={monitor.asrResult}
              onRefreshDevices={() => void monitor.refreshDevices()}
              onSelectDevice={(id) => void handleSelectDevice(id)}
              onToggleTestRecord={() => void monitor.handleToggleTestRecord()}
              onPlayTestClip={monitor.playTestClip}
            />
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => window.close()}
              className={monitor.permState === 'granted' ? 'q-button px-4 py-2.5 text-[13px]' : 'q-button-soft px-4 py-2 text-[13px]'}
            >
              {monitor.permState === 'granted'
                ? pickLocaleText(locale, '完成，关闭并返回 Side Panel 跟读', 'Done — Return to Side Panel', ' · ')
                : pickLocaleText(locale, '稍后再说', 'Close', ' · ')}
            </button>
          </div>
        </div>
      </div>
    </IconContext.Provider>
  );
};
