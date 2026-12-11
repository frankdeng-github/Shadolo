import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { CloudAuthState, CloudRuntimeConfig, UserSettings } from '../../../core/types';
import { logIgnoredError } from '../../../core/log';
import {
  createDefaultAuthState,
  isSignedIn,
  loadAuthState,
  loadRuntimeConfigSync,
  onAuthStateChanged,
  onRuntimeConfigChanged,
} from '../../../cloud/auth';
import { defaultCloudClient, onCloudQuotaBlocked } from '../../../cloud/client';
import { syncWithCloud } from '../../../cloud/sync';

interface UseCloudSyncOptions {
  settingsRef: React.RefObject<UserSettings>;
  onPulledData: () => Promise<void>;
  onOpenPaywall: () => void;
}

export function useCloudSync({
  settingsRef,
  onPulledData,
  onOpenPaywall,
}: UseCloudSyncOptions) {
  const [authState, setAuthState] = useState<CloudAuthState>(() => createDefaultAuthState());
  const [runtimeConfig, setRuntimeConfig] = useState<CloudRuntimeConfig>(() => loadRuntimeConfigSync());
  const runtimeConfigRef = useRef(runtimeConfig);
  runtimeConfigRef.current = runtimeConfig;
  const [authLoaded, setAuthLoaded] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const syncDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const runCloudSyncNow = useCallback(
    async (silent = true) => {
      setSyncing(true);
      try {
        const summary = await syncWithCloud();
        if (summary && summary.pulled > 0) {
          await onPulledData();
        }
        if (!silent) {
          toast.success(
            settingsRef.current.uiLocale === 'en' ? 'Cloud sync complete.' : '云同步已完成',
          );
        }
      } catch (err) {
        logIgnoredError('cloud-sync:run', err);
        if (!silent) {
          toast.warning(
            settingsRef.current.uiLocale === 'en'
              ? 'Cloud sync paused (offline).'
              : '当前离线，云同步将在联网后自动重试',
          );
        }
      } finally {
        setSyncing(false);
      }
    },
    [onPulledData, settingsRef],
  );

  const scheduleCloudSync = useCallback(() => {
    if (syncDebounceRef.current) clearTimeout(syncDebounceRef.current);
    syncDebounceRef.current = setTimeout(() => {
      void runCloudSyncNow(true);
    }, 2000);
  }, [runCloudSyncNow]);

  useEffect(() => {
    let active = true;
    void loadAuthState().then((loaded) => {
      if (!active) return;
      setAuthState(loaded);
      setAuthLoaded(true);
      if (isSignedIn(loaded)) {
        void defaultCloudClient
          .fetchMe()
          .then(() => runCloudSyncNow(true))
          .catch((err) => logIgnoredError('cloud-sync:boot-fetch-me', err));
      } else {
        void defaultCloudClient
          .fetchRuntimeConfig()
          .catch((err) => logIgnoredError('cloud-sync:boot-fetch-config', err));
      }
    });

    const unsubAuth = onAuthStateChanged((next) => {
      setAuthState(next);
    });

    const unsubConfig = onRuntimeConfigChanged((next) => {
      runtimeConfigRef.current = next;
      setRuntimeConfig(next);
    });

    const unsubQuota = onCloudQuotaBlocked(({ code }) => {
      const isEn = settingsRef.current.uiLocale === 'en';
      const billingEnabled = runtimeConfigRef.current.billingEnabled;

      if (code === 'ACCOUNT_DISABLED') {
        toast.error(
          isEn
            ? 'This account has been disabled by the administrator.'
            : '该账号已被管理员停用，已自动退出登录',
        );
        return;
      }

      if (code === 'CLOUD_SPEECH_DISABLED') {
        toast.warning(
          isEn
            ? 'Cloud speech is paused — switched to Free browser voice.'
            : '云端语音维护中，已自动切回免费浏览器语音',
        );
        return;
      }

      if (!billingEnabled) {
        toast.warning(
          isEn
            ? 'Free cloud quota reached for this period — switched to browser voice.'
            : '本期免费云端配额已用尽，已自动切回浏览器免费语音',
        );
        return;
      }

      const message =
        code === 'TRIAL_EXPIRED'
          ? isEn
            ? '7-day Pro trial ended — switched to Free browser voice.'
            : '7 天试用已到期，已自动切回免费浏览器语音'
          : isEn
            ? 'Cloud quota reached — switched to Free browser voice.'
            : '云端配额已用尽，已自动切回免费浏览器语音';

      toast.warning(message, {
        action: {
          label: isEn ? 'Upgrade' : '升级 / 兑换',
          onClick: onOpenPaywall,
        },
      });
    });

    return () => {
      active = false;
      unsubAuth();
      unsubConfig();
      unsubQuota();
      if (syncDebounceRef.current) clearTimeout(syncDebounceRef.current);
    };
  }, [onOpenPaywall, runCloudSyncNow, settingsRef]);

  return {
    authState,
    setAuthState,
    runtimeConfig,
    authLoaded,
    syncing,
    runCloudSyncNow,
    scheduleCloudSync,
  };
}
