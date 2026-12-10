import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  Square,
  Volume2,
} from 'lucide-react';
import { DEFAULT_SETTINGS, type UiLocale, type UserSettings } from '../../core/types';
import { pickLocaleText } from '../../core/i18n';
import { loadSettings, onSettingsChanged, saveSettings } from '../../storage/settings';
import { VoiceRecorder, type RecordingResult } from '../../audio/recorder';
import { AudioClipPlayer } from '../../audio/waveform';
import { isApiAsrConfigured, transcribeAudioViaApi } from '../../audio/asr';
import { LiveMicMeter, WaveformBars } from '../sidepanel/components/WaveformBars';

type PermState = 'checking' | 'granted' | 'prompt' | 'denied';

export const MicSetupApp: React.FC = () => {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [permState, setPermState] = useState<PermState>('checking');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [liveLevel, setLiveLevel] = useState(0);
  const [peakDetected, setPeakDetected] = useState(0);
  const [monitorElapsedSec, setMonitorElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Test recording & separate ASR diagnostic state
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

  const locale: UiLocale = settings.uiLocale;

  useEffect(() => {
    void loadSettings().then(setSettings);
    return onSettingsChanged(setSettings);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') root.dataset.theme = 'dark';
    else if (settings.theme === 'light') root.dataset.theme = 'light';
    else {
      root.dataset.theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  }, [settings.theme]);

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
        if (AudioCtx) {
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
            let sumSq = 0;
            for (let i = 0; i < data.length; i++) {
              const v = ((data[i] ?? 128) - 128) / 128;
              sumSq += v * v;
            }
            const lvl = Math.min(1, Math.sqrt(sumSq / data.length) * 5.2);
            setLiveLevel(lvl);
            setPeakDetected((prev) => (lvl > prev ? lvl : prev));
            setMonitorElapsedSec(Math.floor((performance.now() - startedAt) / 1000));
            monitorRafRef.current = requestAnimationFrame(poll);
          };
          monitorRafRef.current = requestAnimationFrame(poll);
        }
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
        if (navigator.permissions?.query) {
          const status = await navigator.permissions.query({
            name: 'microphone' as PermissionName,
          });
          if (!active) return;
          setPermState(status.state as PermState);
          if (status.state === 'granted') {
            const loaded = await loadSettings();
            void startMonitor(loaded.selectedMicDeviceId || undefined);
          }
        } else {
          setPermState('prompt');
        }
      } catch {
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

  const handleSelectDevice = async (deviceId: string) => {
    const next = { ...settings, selectedMicDeviceId: deviceId };
    setSettings(next);
    await saveSettings(next);
    await startMonitor(deviceId || undefined);
  };

  const handleToggleTestRecord = async () => {
    if (isTestingRec) {
      setIsTestingRec(false);
      const rec = await recorderRef.current.stop();
      if (rec) {
        setTestClip(rec);
        setPeakDetected((prev) => Math.max(prev, rec.peakLevel));
        setPlayProgress(0);
        if (isApiAsrConfigured(settings)) {
          setAsrChecking(true);
          setAsrResult(null);
          try {
            const text = await transcribeAudioViaApi(rec.blob, settings);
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
        }
      }
      void startMonitor(settings.selectedMicDeviceId || undefined);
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
        onMaxDuration: () => {
          void handleToggleTestRecord();
        },
      });
      setIsTestingRec(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const micHardwareOk = peakDetected >= 0.05;
  const micSeemsSilent = !micHardwareOk && monitorElapsedSec >= 4;

  return (
    <div
      className="flex min-h-[100dvh] items-center justify-center p-6"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      <div
        className="w-full max-w-lg space-y-5 rounded-2xl border p-6 shadow-sm"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        {/* Header */}
        <div className="flex items-start gap-3">
          <span
            className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
            style={{
              backgroundColor:
                permState === 'granted' && micHardwareOk
                  ? 'var(--semantic-correct-soft)'
                  : 'var(--accent-source-soft)',
              color:
                permState === 'granted' && micHardwareOk
                  ? 'var(--semantic-correct)'
                  : 'var(--accent-source)',
            }}
          >
            {permState === 'granted' && micHardwareOk ? (
              <CheckCircle2 className="h-5 w-5" />
            ) : (
              <Mic className="h-5 w-5" />
            )}
          </span>
          <div>
            <h1 className="text-[17px] font-semibold tracking-tight">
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

        {/* Step 1: Permission Status */}
        <div
          className="space-y-3 rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium">
              {pickLocaleText(locale, '1. 浏览器麦克风权限', '1. Browser Mic Permission', ' · ')}
            </span>
            <span
              className="font-mono-tabular shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase"
              style={{
                backgroundColor:
                  permState === 'granted'
                    ? 'var(--semantic-correct-soft)'
                    : permState === 'denied'
                      ? 'var(--semantic-missed-soft)'
                      : 'var(--semantic-close-soft)',
                color:
                  permState === 'granted'
                    ? 'var(--semantic-correct)'
                    : permState === 'denied'
                      ? 'var(--semantic-missed)'
                      : 'var(--semantic-close)',
              }}
            >
              {permState === 'granted'
                ? pickLocaleText(locale, '已授权', 'Granted', ' · ')
                : permState === 'denied'
                  ? pickLocaleText(locale, '已拒绝', 'Denied', ' · ')
                  : pickLocaleText(locale, '待授权', 'Pending', ' · ')}
            </span>
          </div>

          {permState !== 'granted' && (
            <button
              type="button"
              onClick={() => void startMonitor(settings.selectedMicDeviceId || undefined)}
              className="tactile-btn flex h-10 w-full items-center justify-center gap-2 rounded-xl text-[13.5px] font-medium"
              style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
            >
              <Mic className="h-4 w-4" />
              {pickLocaleText(locale, '点击允许麦克风权限', 'Grant Microphone Permission', ' · ')}
            </button>
          )}

          {permState === 'denied' && (
            <div
              className="flex items-start gap-2 rounded-lg border p-2.5 text-[12px]"
              style={{
                backgroundColor: 'var(--semantic-missed-soft)',
                borderColor: 'var(--semantic-missed)',
                color: 'var(--semantic-missed)',
              }}
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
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

        {/* Step 2: Explicit Microphone Hardware Diagnostic */}
        {permState === 'granted' && (
          <div
            className="space-y-3.5 rounded-xl border p-4"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="shadolo-mic-select" className="text-[13px] font-medium">
                {pickLocaleText(locale, '2. 麦克风硬件检测', '2. Microphone Hardware Check', ' · ')}
              </label>
              <button
                type="button"
                onClick={() => void refreshDevices()}
                aria-label="Refresh microphone list"
                className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-lg border"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>

            <select
              id="shadolo-mic-select"
              value={settings.selectedMicDeviceId}
              onChange={(e) => void handleSelectDevice(e.target.value)}
              className="h-9 w-full rounded-lg border px-2.5 text-[12.5px]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="">
                {pickLocaleText(locale, '系统默认麦克风', 'System Default Microphone', ' · ')}
              </option>
              {devices.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `Microphone ${i + 1}`}
                </option>
              ))}
            </select>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                <span>
                  {pickLocaleText(locale, '实时音量（当前 / 峰值）', 'Live Input (Now / Peak)', ' · ')}
                </span>
                <span className="font-mono-tabular">
                  {Math.round(liveLevel * 100)}% / Peak {Math.round(peakDetected * 100)}%
                </span>
              </div>
              <LiveMicMeter level={liveLevel} active />
            </div>

            {/* Crystal-clear Hardware Verdict Banner */}
            <div
              className="flex items-start gap-2 rounded-lg border px-3 py-2 text-[12px]"
              style={{
                backgroundColor: micHardwareOk
                  ? 'var(--semantic-correct-soft)'
                  : micSeemsSilent
                    ? 'var(--semantic-close-soft)'
                    : 'var(--bg-surface)',
                borderColor: micHardwareOk
                  ? 'var(--semantic-correct)'
                  : micSeemsSilent
                    ? 'var(--semantic-close)'
                    : 'var(--border-subtle)',
                color: micHardwareOk
                  ? 'var(--semantic-correct)'
                  : micSeemsSilent
                    ? 'var(--semantic-close)'
                    : 'var(--text-secondary)',
              }}
            >
              {micHardwareOk ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>
                {micHardwareOk
                  ? pickLocaleText(
                      locale,
                      `麦克风硬件工作正常！已检测到清晰人声（峰值 ${Math.round(peakDetected * 100)}%）。`,
                      `Microphone is working! Clear voice detected (peak ${Math.round(peakDetected * 100)}%).`,
                    )
                  : micSeemsSilent
                    ? pickLocaleText(
                        locale,
                        '未检测到声音输入：请对着麦克风说“Testing 1 2 3”，或检查硬件静音键 / 切换上方麦克风设备。',
                        'No sound detected yet: say "Testing 1 2 3", check mute switch, or pick another mic above.',
                      )
                    : pickLocaleText(
                        locale,
                        '请对着麦克风说一句 “Testing 1 2 3” 验证收音是否正常…',
                        'Say "Testing 1 2 3" into your microphone to verify hardware input…',
                      )}
              </span>
            </div>

            {/* Step 3: Test Recording + Separate ASR Check */}
            <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium">
                  {pickLocaleText(locale, '3. 试录回放与云端识别验测', '3. Record Playback & ASR Check', ' · ')}
                </span>
                <button
                  type="button"
                  onClick={() => void handleToggleTestRecord()}
                  className="tactile-btn inline-flex min-h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[12px] font-medium"
                  style={{
                    backgroundColor: isTestingRec ? 'var(--accent-record)' : 'var(--bg-surface)',
                    color: isTestingRec ? '#FFFFFF' : 'var(--text-primary)',
                    border: isTestingRec ? 'none' : '1px solid var(--border-strong)',
                  }}
                >
                  {isTestingRec ? <Square className="h-3 w-3" fill="currentColor" /> : <Mic className="h-3.5 w-3.5" />}
                  <span>
                    {isTestingRec
                      ? pickLocaleText(locale, '停止试录', 'Stop', ' · ')
                      : pickLocaleText(locale, '试录一句话', 'Record Test', ' · ')}
                  </span>
                </button>
              </div>

              {testClip && (
                <div
                  className="space-y-2.5 rounded-xl border p-3"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPlayProgress(0);
                        void playerRef.current.playBlob(testClip.blob, {
                          onProgress: setPlayProgress,
                        });
                      }}
                      className="tactile-btn inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                      style={{ backgroundColor: 'var(--accent-record-soft)', color: 'var(--accent-record)' }}
                      aria-label="Play test recording"
                    >
                      <Play className="h-3.5 w-3.5" fill="currentColor" />
                    </button>
                    <div className="flex-1">
                      <WaveformBars
                        peaks={testClip.peaks.slice(0, 40)}
                        progress={playProgress || 1}
                        accent="record"
                        height={28}
                      />
                    </div>
                    <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {(testClip.durationMs / 1000).toFixed(1)}s
                    </span>
                  </div>

                  {/* Separate Verdict A: Recorded Audio Level */}
                  <div
                    className="flex items-center gap-1.5 text-[12px]"
                    style={{
                      color: testClip.peakLevel >= 0.04 ? 'var(--semantic-correct)' : 'var(--semantic-close)',
                    }}
                  >
                    {testClip.peakLevel >= 0.04 ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>
                      {testClip.peakLevel >= 0.04
                        ? pickLocaleText(
                            locale,
                            '麦克风录音正常：已录到清晰音频，点左侧 ▶ 可回放听自己声音。',
                            'Recording healthy: clear audio captured — press ▶ to listen back.',
                          )
                        : pickLocaleText(
                            locale,
                            '录到的声音过小（几乎静音）：请调高系统麦克风输入增益或切换上方设备。',
                            'Recording is nearly silent: raise OS mic gain or pick another input device.',
                          )}
                    </span>
                  </div>

                  {/* Separate Verdict B: Cloud ASR Service */}
                  {asrChecking && (
                    <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>
                        {pickLocaleText(locale, '正在测试云端语音识别接口…', 'Testing cloud ASR endpoint…', ' · ')}
                      </span>
                    </div>
                  )}
                  {asrResult && (
                    <div
                      className="flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px]"
                      style={{
                        backgroundColor: asrResult.ok
                          ? 'var(--semantic-correct-soft)'
                          : 'var(--semantic-missed-soft)',
                        color: asrResult.ok ? 'var(--semantic-correct)' : 'var(--semantic-missed)',
                      }}
                    >
                      {asrResult.ok ? (
                        <Volume2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      )}
                      <span className="break-words">
                        {asrResult.ok
                          ? `${pickLocaleText(locale, '语音识别正常', 'ASR Connected', ' · ')}: ${asrResult.text}`
                          : `${pickLocaleText(locale, '麦克风没问题，但云端识别报错', 'Mic OK, Cloud ASR Error', ' · ')}: ${asrResult.text}`}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer CTA */}
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => window.close()}
            className="tactile-btn rounded-xl px-4 py-2 text-[13px] font-medium"
            style={{
              backgroundColor: permState === 'granted' ? 'var(--text-primary)' : 'var(--bg-subtle)',
              color: permState === 'granted' ? 'var(--bg-canvas)' : 'var(--text-primary)',
            }}
          >
            {permState === 'granted'
              ? pickLocaleText(locale, '完成，关闭并返回 Side Panel 跟读', 'Done — Return to Side Panel', ' · ')
              : pickLocaleText(locale, '稍后再说', 'Close', ' · ')}
          </button>
        </div>
      </div>
    </div>
  );
};
