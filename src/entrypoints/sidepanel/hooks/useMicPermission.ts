import { useEffect, useState } from 'react';
import type { UserSettings } from '../../../core/types';
import { logIgnoredError } from '../../../core/log';

export type MicPermissionState = 'checking' | 'granted' | 'prompt' | 'denied';

export function useMicPermission() {
  const [micPermission, setMicPermission] = useState<MicPermissionState>('checking');

  useEffect(() => {
    let statusRef: PermissionStatus | null = null;
    let active = true;

    const syncPerm = async () => {
      try {
        if (navigator.permissions?.query) {
          const status = await navigator.permissions.query({
            name: 'microphone' as PermissionName,
          });
          if (!active) return;
          statusRef = status;
          setMicPermission(status.state as 'granted' | 'prompt' | 'denied');
          status.onchange = () => {
            if (active) setMicPermission(status.state as 'granted' | 'prompt' | 'denied');
          };
          return;
        }
      } catch (err) {
        logIgnoredError('mic-permission:query', err);
      }
      if (active) setMicPermission('prompt');
    };

    void syncPerm();
    const onFocus = () => {
      void syncPerm();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      window.removeEventListener('focus', onFocus);
      if (statusRef) statusRef.onchange = null;
    };
  }, []);

  return { micPermission, setMicPermission };
}

export function useStudioTheme(
  theme: UserSettings['theme'],
  palette: UserSettings['uiPalette'] = 'mint',
) {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.palette = palette === 'apricot' ? 'apricot' : 'mint';
    const apply = () => {
      if (theme === 'dark' || theme === 'light') {
        root.dataset.theme = theme;
        return;
      }
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      root.dataset.theme = prefersDark ? 'dark' : 'light';
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme, palette]);
}
