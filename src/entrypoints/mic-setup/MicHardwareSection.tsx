import React from 'react';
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
import type { UiLocale } from '../../core/types';
import { pickLocaleText } from '../../core/i18n';
import type { RecordingResult } from '../../audio/recorder';
import { LiveMicMeter, WaveformBars } from '../sidepanel/components/WaveformBars';

interface MicHardwareSectionProps {
  locale: UiLocale;
  selectedMicDeviceId: string;
  devices: MediaDeviceInfo[];
  liveLevel: number;
  peakDetected: number;
  micHardwareOk: boolean;
  micSeemsSilent: boolean;
  isTestingRec: boolean;
  testClip: RecordingResult | null;
  playProgress: number;
  asrChecking: boolean;
  asrResult: { ok: boolean; text: string } | null;
  onRefreshDevices: () => void;
  onSelectDevice: (deviceId: string) => void;
  onToggleTestRecord: () => void;
  onPlayTestClip: () => void;
}

const HardwareVerdictBanner: React.FC<{
  locale: UiLocale;
  micHardwareOk: boolean;
  micSeemsSilent: boolean;
  peakDetected: number;
}> = ({ locale, micHardwareOk, micSeemsSilent, peakDetected }) => {
  const bg = micHardwareOk
    ? 'var(--semantic-correct-soft)'
    : micSeemsSilent
      ? 'var(--semantic-close-soft)'
      : 'var(--bg-surface)';
  const border = micHardwareOk
    ? 'var(--semantic-correct)'
    : micSeemsSilent
      ? 'var(--semantic-close)'
      : 'var(--border-subtle)';
  const color = micHardwareOk
    ? 'var(--semantic-correct)'
    : micSeemsSilent
      ? 'var(--semantic-close)'
      : 'var(--text-secondary)';

  const message = micHardwareOk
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
        );

  return (
    <div
      className="flex items-start gap-2 rounded-lg border px-3 py-2 text-[12px]"
      style={{ backgroundColor: bg, borderColor: border, color }}
    >
      {micHardwareOk ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
      ) : (
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      )}
      <span>{message}</span>
    </div>
  );
};

const TestClipCard: React.FC<{
  locale: UiLocale;
  testClip: RecordingResult;
  playProgress: number;
  asrChecking: boolean;
  asrResult: { ok: boolean; text: string } | null;
  onPlay: () => void;
}> = ({ locale, testClip, playProgress, asrChecking, asrResult, onPlay }) => {
  const clipHealthy = testClip.peakLevel >= 0.04;
  return (
    <div
      className="space-y-2.5 rounded-xl border p-3"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onPlay}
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

      <div
        className="flex items-center gap-1.5 text-[12px]"
        style={{ color: clipHealthy ? 'var(--semantic-correct)' : 'var(--semantic-close)' }}
      >
        {clipHealthy ? (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>
          {clipHealthy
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

      {asrChecking && (
        <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>{pickLocaleText(locale, '正在测试云端语音识别接口…', 'Testing cloud ASR endpoint…', ' · ')}</span>
        </div>
      )}

      {asrResult && (
        <div
          className="flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px]"
          style={{
            backgroundColor: asrResult.ok ? 'var(--semantic-correct-soft)' : 'var(--semantic-missed-soft)',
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
  );
};

export const MicHardwareSection: React.FC<MicHardwareSectionProps> = ({
  locale,
  selectedMicDeviceId,
  devices,
  liveLevel,
  peakDetected,
  micHardwareOk,
  micSeemsSilent,
  isTestingRec,
  testClip,
  playProgress,
  asrChecking,
  asrResult,
  onRefreshDevices,
  onSelectDevice,
  onToggleTestRecord,
  onPlayTestClip,
}) => (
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
        onClick={onRefreshDevices}
        aria-label="Refresh microphone list"
        className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-lg border"
        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
      >
        <RefreshCw className="h-3.5 w-3.5" />
      </button>
    </div>

    <select
      id="shadolo-mic-select"
      value={selectedMicDeviceId}
      onChange={(e) => onSelectDevice(e.target.value)}
      className="h-9 w-full rounded-lg border px-2.5 text-[12.5px]"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--text-primary)',
      }}
    >
      <option value="">{pickLocaleText(locale, '系统默认麦克风', 'System Default Microphone', ' · ')}</option>
      {devices.map((d, i) => (
        <option key={d.deviceId || i} value={d.deviceId}>
          {d.label || `Microphone ${i + 1}`}
        </option>
      ))}
    </select>

    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
        <span>{pickLocaleText(locale, '实时音量（当前 / 峰值）', 'Live Input (Now / Peak)', ' · ')}</span>
        <span className="font-mono-tabular">
          {Math.round(liveLevel * 100)}% / Peak {Math.round(peakDetected * 100)}%
        </span>
      </div>
      <LiveMicMeter level={liveLevel} active />
    </div>

    <HardwareVerdictBanner
      locale={locale}
      micHardwareOk={micHardwareOk}
      micSeemsSilent={micSeemsSilent}
      peakDetected={peakDetected}
    />

    <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-medium">
          {pickLocaleText(locale, '3. 试录回放与云端识别验测', '3. Record Playback & ASR Check', ' · ')}
        </span>
        <button
          type="button"
          onClick={onToggleTestRecord}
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
        <TestClipCard
          locale={locale}
          testClip={testClip}
          playProgress={playProgress}
          asrChecking={asrChecking}
          asrResult={asrResult}
          onPlay={onPlayTestClip}
        />
      )}
    </div>
  </div>
);
