import React from 'react';
import {
  ArrowsClockwise,
  CheckCircle,
  CircleNotch,
  Microphone,
  Play,
  SpeakerHigh,
  Stop,
  WarningCircle,
} from '@phosphor-icons/react';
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
      ? 'var(--accent-highlight-soft)'
      : 'var(--bg-surface)';
  const border = micHardwareOk
    ? 'var(--semantic-correct)'
    : micSeemsSilent
      ? 'var(--accent-highlight)'
      : 'var(--border-subtle)';
  const color = micHardwareOk
    ? 'var(--semantic-correct)'
    : micSeemsSilent
      ? 'var(--accent-highlight-ink)'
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
      className="flex items-start gap-2 rounded-2xl border px-3 py-2.5 text-[12px] font-medium"
      style={{ backgroundColor: bg, borderColor: border, color }}
    >
      {micHardwareOk ? (
        <CheckCircle className="mt-0.5 h-4 w-4 shrink-0" weight="duotone" />
      ) : (
        <WarningCircle className="mt-0.5 h-4 w-4 shrink-0" weight="duotone" />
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
    <div className="q-card space-y-2.5 p-3">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onPlay}
          className="tactile-btn inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
          style={{ backgroundColor: 'var(--accent-record-soft)', color: 'var(--accent-record-ink)' }}
          aria-label="Play test recording"
        >
          <Play className="h-3.5 w-3.5" weight="fill" />
        </button>
        <div className="flex-1">
          <WaveformBars
            peaks={testClip.peaks.slice(0, 36)}
            progress={playProgress || 1}
            accent="record"
            height={26}
          />
        </div>
        <span className="font-mono-tabular text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
          {(testClip.durationMs / 1000).toFixed(1)}s
        </span>
      </div>

      <div
        className="flex items-center gap-1.5 text-[12px]"
        style={{ color: clipHealthy ? 'var(--semantic-correct)' : 'var(--accent-highlight-ink)' }}
      >
        {clipHealthy ? (
          <CheckCircle className="h-4 w-4 shrink-0" weight="duotone" />
        ) : (
          <WarningCircle className="h-4 w-4 shrink-0" weight="duotone" />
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
          <CircleNotch className="h-4 w-4 animate-spin" weight="bold" />
          <span>{pickLocaleText(locale, '正在测试云端语音识别接口…', 'Testing cloud ASR endpoint…', ' · ')}</span>
        </div>
      )}

      {asrResult && (
        <div
          className="flex items-start gap-1.5 rounded-xl px-2.5 py-2 text-[12px]"
          style={{
            backgroundColor: asrResult.ok ? 'var(--semantic-correct-soft)' : 'var(--semantic-missed-soft)',
            color: asrResult.ok ? 'var(--semantic-correct)' : 'var(--semantic-missed)',
          }}
        >
          {asrResult.ok ? (
            <SpeakerHigh className="mt-0.5 h-4 w-4 shrink-0" weight="duotone" />
          ) : (
            <WarningCircle className="mt-0.5 h-4 w-4 shrink-0" weight="duotone" />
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
    className="space-y-3.5 rounded-2xl border p-4"
    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
  >
    <div className="flex items-center justify-between gap-2">
      <label htmlFor="shadolo-mic-select" className="text-[13px] font-bold">
        {pickLocaleText(locale, '2. 麦克风硬件检测', '2. Microphone Hardware Check', ' · ')}
      </label>
      <button
        type="button"
        onClick={onRefreshDevices}
        aria-label="Refresh microphone list"
        className="tactile-btn hover-surface inline-flex h-8 w-8 items-center justify-center rounded-full border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
      >
        <ArrowsClockwise className="h-4 w-4" weight="duotone" />
      </button>
    </div>

    <select
      id="shadolo-mic-select"
      value={selectedMicDeviceId}
      onChange={(e) => onSelectDevice(e.target.value)}
      className="h-10 w-full rounded-xl border px-3 text-[12.5px] font-medium"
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
        <span className="font-mono-tabular font-semibold">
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
        <span className="text-[12.5px] font-bold">
          {pickLocaleText(locale, '3. 试录回放与云端识别验测', '3. Record Playback & ASR Check', ' · ')}
        </span>
        <button
          type="button"
          onClick={onToggleTestRecord}
          className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 text-[12px] ${
            isTestingRec ? 'q-button-record' : 'q-button'
          }`}
        >
          {isTestingRec ? <Stop className="h-3.5 w-3.5" weight="fill" /> : <Microphone className="h-4 w-4" weight="duotone" />}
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
