import { useCallback, useEffect, useRef, useState } from 'react';
import type { UiLocale, UserSettings } from '../../core/types';
import { pickLocaleText } from '../../core/i18n';
import { loadSettings } from '../../storage/settings';
import { VoiceRecorder, type RecordingResult } from '../../audio/recorder';
import { AudioClipPlayer } from '../../audio/waveform';
import { isApiAsrConfigured, transcribeAudioViaApi } from '../../audio/asr';
import { logIgnoredError } from '../../core/log';

export type PermState = 'checking' | 'granted' | 'prompt' | 'denied';

function computeTimeDomainRms(data: Uint8Array): number {
  let sumSq = 0;
  for (let i = 0; i < data.length; i++) {
    const v = ((data[i] ?? 128) - 128) / 128;
    sumSq += v * v;
  }
  return Math.min(1, Math.sqrt(sumSq / data.length) * 5.2);
}

export function useMicMonitor(settings: UserSettings, locale: UiLocale) {
  const [permState, setPermState] = useState<PermState>('checking');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [liveLevel, setLiveLevel] = useState(0);
  const [peakDetected, setPeakDetected] = useState(0);
  const [monitorElapsedSec, setMonitorElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [isTestingRec, setIsTestingRec] = useState(false);
  const [testClip, setTestClip] = useState<RecordingResult | null>(null);
  const [playProgress, setPlayProgress] = useState(0);
  const [asrChecking, setAsrChecking] = useState(false);
  const [asrResult, setAsrResult] = useState<{ ok: boolean; text: string } | null>(null);

  const monitorStreamRef = useRef<MediaStream | null>(null);
  const monitorCtxRef = useRef<AudioContext | null>(null);
  const monitorRafRef = useRef<number | null>(null);
  const recorderRef = useRef(new VoiceRecorder());
  const playerRef = useRef(new AudioClipPlayer());

  const stopMonitor = useCallback(() => {
    if (monitorRafRef.current !== null) {
      cancelAnimationFrame(monitorRafRef.current);
      monitorRafRef.current = null;
    }
    if (monitorCtxRef.current) {
      void monitorCtxRef.current.close().catch(() => {});
      monitorCtxRef.current = null;
    }
    if (monitorStreamRef.current) {
      monitorStreamRef.current.getTracks().forEach((t) => t.stop());
      monitorStreamRef.current = null;
    }
    setLiveLevel(0);
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const all = await navigator.mediaDevices.enumerateDevices();
    setDevices(all.filter((d) => d.kind === 'audioinput'));
  }, []);

  const startMonitor = useCallback(
    async (deviceId?: string) => {
      stopMonitor();
      setErrorMsg(null);
      setPeakDetected(0);
      setMonitorElapsedSec(0);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: deviceId
            ? { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true }
            : { echoCancellation: true, noiseSuppression: true },
        });
        monitorStreamRef.current = stream;
        setPermState('granted');
        await refreshDevices();

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;

        const ctx = new AudioCtx();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        monitorCtxRef.current = ctx;

        const data = new Uint8Array(analyser.frequencyBinCount);
        const startedAt = performance.now();
        const poll = () => {
          if (!monitorCtxRef.current) return;
          analyser.getByteTimeDomainData(data);
          const lvl = computeTimeDomainRms(data);
          setLiveLevel(lvl);
          setPeakDetected((prev) => (lvl > prev ? lvl : prev));
          setMonitorElapsedSec(Math.floor((performance.now() - startedAt) / 1000));
          monitorRafRef.current = requestAnimationFrame(poll);
        };
        monitorRafRef.current = requestAnimationFrame(poll);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMsg(msg);
        setPermState(msg.toLowerCase().includes('denied') ? 'denied' : 'prompt');
      }
    },
    [refreshDevices, stopMonitor],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (!navigator.permissions?.query) {
          setPermState('prompt');
          return;
        }
        const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (!active) return;
        setPermState(status.state as PermState);
        if (status.state === 'granted') {
          const loaded = await loadSettings();
          void startMonitor(loaded.selectedMicDeviceId || undefined);
        }
      } catch (err) {
        logIgnoredError('mic-setup:perm-query', err);
        setPermState('prompt');
      }
    })();

    return () => {
      active = false;
      stopMonitor();
      recorderRef.current.releaseMic();
      playerRef.current.stop();
    };
  }, [startMonitor, stopMonitor]);

  const runAsrCheck = useCallback(
    async (blob: Blob) => {
      if (!isApiAsrConfigured(settings)) return;
      setAsrChecking(true);
      setAsrResult(null);
      try {
        const text = await transcribeAudioViaApi(blob, settings);
        setAsrResult({
          ok: true,
          text: text || pickLocaleText(locale, '（未识别到清晰语音，请大声一点再试）', '(No clear words detected)'),
        });
      } catch (err) {
        setAsrResult({
          ok: false,
          text: err instanceof Error ? err.message : 'ASR request failed',
        });
      } finally {
        setAsrChecking(false);
      }
    },
    [locale, settings],
  );

  const stopTestRecording = useCallback(async () => {
    setIsTestingRec(false);
    const rec = await recorderRef.current.stop();
    if (rec) {
      setTestClip(rec);
      setPeakDetected((prev) => Math.max(prev, rec.peakLevel));
      setPlayProgress(0);
      await runAsrCheck(rec.blob);
    }
    void startMonitor(settings.selectedMicDeviceId || undefined);
  }, [runAsrCheck, settings.selectedMicDeviceId, startMonitor]);

  const handleToggleTestRecord = useCallback(async () => {
    if (isTestingRec) {
      await stopTestRecording();
      return;
    }
    stopMonitor();
    setTestClip(null);
    setAsrResult(null);
    setErrorMsg(null);
    try {
      await recorderRef.current.start({
        deviceId: settings.selectedMicDeviceId || undefined,
        maxDurationMs: 6000,
        onLevel: (lvl) => {
          setLiveLevel(lvl);
          setPeakDetected((prev) => (lvl > prev ? lvl : prev));
        },
        onMaxDuration: () => void stopTestRecording(),
      });
      setIsTestingRec(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }, [isTestingRec, settings.selectedMicDeviceId, stopMonitor, stopTestRecording]);

  const playTestClip = useCallback(() => {
    if (!testClip) return;
    setPlayProgress(0);
    void playerRef.current.playBlob(testClip.blob, { onProgress: setPlayProgress });
  }, [testClip]);

  return {
    permState,
    devices,
    liveLevel,
    peakDetected,
    monitorElapsedSec,
    errorMsg,
    isTestingRec,
    testClip,
    playProgress,
    asrChecking,
    asrResult,
    refreshDevices,
    startMonitor,
    handleToggleTestRecord,
    playTestClip,
  };
}
