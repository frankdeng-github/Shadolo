import { useEffect, useRef } from 'react';
import { attachUiSoundDelegate, uiSoundEngine } from '../../audio/ui-sfx';

/**
 * Installs the capture-phase tactile button sound delegate for an extension page
 * (Side Panel, Guide, Mic Setup) synchronized with the user's persisted settings.
 */
export function useUiButtonSounds(enabled: boolean, volume: number): void {
  const cfgRef = useRef({ enabled, volume });
  cfgRef.current = { enabled, volume };

  useEffect(() => {
    return attachUiSoundDelegate(() => cfgRef.current, uiSoundEngine);
  }, []);
}
