import React, { useState } from 'react';
import {
  ArrowSquareOut,
  Article,
  BookOpenText,
  CircleNotch,
  Clock,
  FilmSlate,
  GearSix,
  Microphone,
  Play,
  Sparkle,
  TelevisionSimple,
  WarningCircle,
  X,
  YoutubeLogo,
} from '@phosphor-icons/react';
import { ShadoloBrandMark } from '../../../shared/ShadoloBrandMark';
import { MascotGreetingBadge } from '../../../shared/ShadoloMascot';
import {
  isVideoSourceKind,
  type SessionProgressRecord,
  type UiLocale,
} from '../../../../core/types';
import type { CheckinRewardsState } from '../../../../core/checkin-rewards';
import { formatRelativeTime } from '../../../../core/session-resume';
import { summarizeSessionScores } from '../../../../core/rewards';
import { t } from '../../../../core/i18n';

interface EmptyLandingViewProps {
  locale: UiLocale;
  checkinState?: CheckinRewardsState;
  recentSessions: SessionProgressRecord[];
  resumingSessionId: string | null;
  isCapturing?: boolean;
  captureError?: string | null;
  onOpenCheckin?: () => void;
  onResumeSession?: (session: SessionProgressRecord) => void;
  onDeleteRecentSession?: (sessionId: string) => void;
  onCaptureActiveTab: () => void;
  onStartQuickText: (text: string) => void;
  onOpenGuide: () => void;
  onOpenMicSetup: () => void;
  onOpenSettings: () => void;
}

const SourceKindIcon: React.FC<{ kind: SessionProgressRecord['sourceKind'] }> = ({ kind }) => {
  if (kind === 'youtube') {
    return <YoutubeLogo className="h-4 w-4 shrink-0" weight="duotone" style={{ color: '#FF4D4F' }} />;
  }
  if (kind === 'netflix') {
    return <FilmSlate className="h-4 w-4 shrink-0" weight="duotone" style={{ color: '#E50914' }} />;
  }
  if (kind === 'bilibili') {
    return <TelevisionSimple className="h-4 w-4 shrink-0" weight="duotone" style={{ color: '#FB7299' }} />;
  }
  return <Article className="h-4 w-4 shrink-0" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />;
};

const ContinueLearningCard: React.FC<{
  session: SessionProgressRecord;
  isEn: boolean;
  resumingSessionId: string | null;
  onResume: (session: SessionProgressRecord) => void;
  onDelete?: (sessionId: string) => void;
}> = ({ session, isEn, resumingSessionId, onResume, onDelete }) => {
  const summary = summarizeSessionScores(session.scoresByIndex, 0);
  const progressRatio = Math.max(0.05, Math.min(1, (session.currentIndex + 1) / Math.max(1, session.totalUnits)));
  const isInstant = !isVideoSourceKind(session.sourceKind) && Boolean(session.cachedTexts?.length);
  const isLoading = resumingSessionId === session.sessionId;

  const scoreCaption =
    summary.attemptedCount > 0 && summary.averageScore !== null
      ? isEn
        ? `${summary.attemptedCount} scored · Avg ${summary.averageScore}%`
        : `已练 ${summary.attemptedCount} 句 · 均分 ${summary.averageScore}%`
      : session.lang;

  return (
    <section
      className="q-card-focus space-y-3 p-4"
      style={{ borderWidth: '1.5px' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[12px] font-bold">
          <SourceKindIcon kind={session.sourceKind} />
          <span style={{ color: 'var(--accent-primary-ink)' }}>
            {isEn ? 'Continue Learning' : '继续上次练习'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="font-mono-tabular inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <Clock className="h-3.5 w-3.5" weight="duotone" />
            {formatRelativeTime(session.updatedAt, isEn)}
          </span>
          {onDelete && (
            <button
              type="button"
              data-sfx="danger"
              onClick={() => onDelete(session.sessionId)}
              aria-label={isEn ? 'Remove from recent' : '从最近练习移除'}
              className="tactile-btn hover-surface inline-flex h-6 w-6 items-center justify-center rounded-full"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="h-3.5 w-3.5" weight="bold" />
            </button>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="line-clamp-2 text-[14.5px] font-bold leading-snug">
          {session.sourceTitle || session.sourceUrl}
        </div>
        {session.currentSentencePreview && (
          <p
            className="line-clamp-2 rounded-xl px-3 py-2 text-[12px] leading-relaxed"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
          >
            “{session.currentSentencePreview}”
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11.5px]">
          <span className="font-mono-tabular font-semibold">
            {isEn
              ? `Sentence ${session.currentIndex + 1} / ${session.totalUnits}`
              : `第 ${session.currentIndex + 1} / ${session.totalUnits} 句`}
          </span>
          <span className="font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
            {scoreCaption}
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <div
            className="countdown-bar-fill h-full w-full rounded-full"
            style={{ transform: `scaleX(${progressRatio})`, backgroundColor: 'var(--accent-primary)' }}
          />
        </div>
      </div>

      <button
        type="button"
        disabled={Boolean(resumingSessionId)}
        onClick={() => onResume(session)}
        className="q-button inline-flex h-11 w-full items-center justify-center gap-2 text-[13.5px] disabled:opacity-60"
      >
        {isLoading ? (
          <>
            <CircleNotch className="h-4 w-4 animate-spin" weight="bold" />
            <span>{isEn ? 'Opening & restoring…' : '正在打开并恢复进度…'}</span>
          </>
        ) : isInstant ? (
          <>
            <Play className="h-4 w-4" weight="fill" />
            <span>{isEn ? 'Resume Instantly' : '立即接着练'}</span>
          </>
        ) : (
          <>
            <ArrowSquareOut className="h-4 w-4" weight="duotone" />
            <span>{isEn ? 'Open Video & Resume' : '回到原视频并续练'}</span>
          </>
        )}
      </button>
    </section>
  );
};

const RecentSessionsList: React.FC<{
  sessions: SessionProgressRecord[];
  isEn: boolean;
  resumingSessionId: string | null;
  onResume: (session: SessionProgressRecord) => void;
  onDelete?: (sessionId: string) => void;
}> = ({ sessions, isEn, resumingSessionId, onResume, onDelete }) => (
  <section className="q-card overflow-hidden">
    <div
      className="flex items-center justify-between border-b px-3.5 py-2.5 text-[12px] font-bold"
      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
    >
      <span>{isEn ? 'Recent Materials' : '最近练习'}</span>
      <span
        className="font-mono-tabular rounded-full px-2 py-0.5 text-[10.5px]"
        style={{ backgroundColor: 'var(--bg-subtle)' }}
      >
        {sessions.length}
      </span>
    </div>
    <div className="divide-y divide-[var(--border-subtle)]">
      {sessions.map((item) => {
        const isLoading = resumingSessionId === item.sessionId;
        return (
          <div key={item.sessionId} className="hover-surface flex items-center justify-between gap-2 px-3.5 py-2.5">
            <button
              type="button"
              disabled={Boolean(resumingSessionId)}
              onClick={() => onResume(item)}
              className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:opacity-60"
            >
              {isLoading ? (
                <CircleNotch
                  className="h-4 w-4 shrink-0 animate-spin"
                  weight="bold"
                  style={{ color: 'var(--accent-primary)' }}
                />
              ) : (
                <SourceKindIcon kind={item.sourceKind} />
              )}
              <span className="truncate text-[12.5px] font-semibold">{item.sourceTitle || item.sourceUrl}</span>
            </button>
            <div className="flex shrink-0 items-center gap-1.5">
              <span
                className="font-mono-tabular rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
              >
                {item.currentIndex + 1}/{item.totalUnits}
              </span>
              {onDelete && (
                <button
                  type="button"
                  data-sfx="danger"
                  onClick={() => onDelete(item.sessionId)}
                  aria-label={isEn ? 'Remove from recent' : '从最近练习移除'}
                  className="tactile-btn hover-surface inline-flex h-6 w-6 items-center justify-center rounded-full"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="h-3.5 w-3.5" weight="bold" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  </section>
);

const EmptyReadyCard: React.FC<{
  locale: UiLocale;
  checkinState?: CheckinRewardsState;
  isCapturing: boolean;
  captureError: string | null;
  onOpenCheckin?: () => void;
  onCaptureActiveTab: () => void;
  onOpenGuide: () => void;
  onOpenMicSetup: () => void;
  onOpenSettings: () => void;
}> = ({
  locale,
  checkinState,
  isCapturing,
  captureError,
  onOpenCheckin,
  onCaptureActiveTab,
  onOpenGuide,
  onOpenMicSetup,
  onOpenSettings,
}) => (
  <div className="q-card p-4">
    <div className="mb-2 flex items-start justify-between gap-2.5">
      <div className="min-w-0 flex-1 space-y-1.5 pt-0.5">
        <div className="flex items-center gap-2">
          <ShadoloBrandMark size="sm" />
          <h2 className="text-[15.5px] font-extrabold tracking-tight">{t(locale, 'readyTitle')}</h2>
        </div>
        <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {t(locale, 'readyDesc')}
        </p>
      </div>
    </div>
    <div className="mt-2">
      <MascotGreetingBadge
        locale={locale}
        checkinState={checkinState}
        size="md"
        onOpenCheckin={onOpenCheckin}
      />
    </div>
    <div className="mt-3.5 flex flex-col gap-2.5">
      <button
        type="button"
        disabled={isCapturing}
        aria-busy={isCapturing}
        onClick={onCaptureActiveTab}
        className="q-button flex h-11 w-full items-center justify-center gap-2 px-4 text-[13.5px] disabled:opacity-65"
      >
        {isCapturing ? (
          <>
            <CircleNotch className="h-4 w-4 shrink-0 animate-spin" weight="bold" />
            <span className="truncate">{t(locale, 'loadingActiveTab')}</span>
          </>
        ) : (
          <>
            <Play className="h-4 w-4 shrink-0" weight="fill" />
            <span className="truncate">{t(locale, 'loadActiveTab')}</span>
          </>
        )}
      </button>

      {captureError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl border px-3 py-2.5 text-[12px] font-medium leading-snug"
          style={{
            backgroundColor: 'var(--semantic-missed-soft)',
            borderColor: 'var(--semantic-missed)',
            color: 'var(--semantic-missed)',
          }}
        >
          <WarningCircle className="mt-0.5 h-4 w-4 shrink-0" weight="duotone" />
          <span className="min-w-0 flex-1 break-words">{captureError}</span>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2 pt-0.5">
        <button
          type="button"
          onClick={onOpenGuide}
          className="q-button-soft flex h-9 items-center justify-center gap-1 px-2 text-[11.5px]"
        >
          <BookOpenText className="h-4 w-4 shrink-0" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />
          <span className="truncate">{locale === 'en' ? 'Guide' : '指南'}</span>
        </button>
        <button
          type="button"
          onClick={onOpenMicSetup}
          className="q-button-soft flex h-9 items-center justify-center gap-1 px-2 text-[11.5px]"
        >
          <Microphone className="h-4 w-4 shrink-0" weight="duotone" style={{ color: 'var(--accent-highlight-ink)' }} />
          <span className="truncate">{locale === 'en' ? 'Mic' : '麦克风'}</span>
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          className="q-button-soft flex h-9 items-center justify-center gap-1 px-2 text-[11.5px]"
        >
          <GearSix className="h-4 w-4 shrink-0" weight="duotone" style={{ color: 'var(--text-secondary)' }} />
          <span className="truncate">{locale === 'en' ? 'Voices' : '语音'}</span>
        </button>
      </div>
    </div>
  </div>
);

const QuickScratchpadCard: React.FC<{
  locale: UiLocale;
  quickPaste: string;
  onChangePaste: (val: string) => void;
  onStartQuickText: (text: string) => void;
}> = ({ locale, quickPaste, onChangePaste, onStartQuickText }) => (
  <div className="q-card p-4">
    <label
      htmlFor="shadolo-quick-paste"
      className="mb-2 flex items-center gap-1.5 text-[12.5px] font-bold"
      style={{ color: 'var(--text-primary)' }}
    >
      <Sparkle className="h-4 w-4 shrink-0" weight="duotone" style={{ color: 'var(--accent-highlight)' }} />
      <span>{t(locale, 'quickScratchpadLabel')}</span>
    </label>
    <textarea
      id="shadolo-quick-paste"
      rows={3}
      value={quickPaste}
      onChange={(e) => onChangePaste(e.target.value)}
      placeholder={t(locale, 'quickScratchpadPlaceholder')}
      className="w-full resize-none rounded-2xl border p-3 text-[13px] leading-relaxed focus:outline-none"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--text-primary)',
      }}
    />
    <div className="mt-2.5 flex items-center justify-between gap-2">
      <span className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
        {t(locale, 'autoDetectHint')}
      </span>
      <button
        type="button"
        disabled={quickPaste.trim().length < 2}
        onClick={() => {
          const text = quickPaste.trim();
          if (text) {
            onStartQuickText(text);
            onChangePaste('');
          }
        }}
        className="q-button shrink-0 px-3.5 py-2 text-[12px] disabled:opacity-40"
      >
        {t(locale, 'shadowTextBtn')}
      </button>
    </div>
  </div>
);

export const EmptyLandingView: React.FC<EmptyLandingViewProps> = ({
  locale,
  checkinState,
  recentSessions,
  resumingSessionId,
  isCapturing = false,
  captureError = null,
  onOpenCheckin,
  onResumeSession,
  onDeleteRecentSession,
  onCaptureActiveTab,
  onStartQuickText,
  onOpenGuide,
  onOpenMicSetup,
  onOpenSettings,
}) => {
  const [quickPaste, setQuickPaste] = useState('');
  const isEn = locale === 'en';
  const latestSession = recentSessions[0];
  const olderSessions = recentSessions.slice(1, 4);

  return (
    <div className="studio-scroll flex flex-1 flex-col justify-between gap-3.5 overflow-y-auto px-3.5 pb-4 pt-1.5">
      <div className="space-y-3.5">
        {latestSession && onResumeSession && (
          <ContinueLearningCard
            session={latestSession}
            isEn={isEn}
            resumingSessionId={resumingSessionId}
            onResume={onResumeSession}
            onDelete={onDeleteRecentSession}
          />
        )}
        {olderSessions.length > 0 && onResumeSession && (
          <RecentSessionsList
            sessions={olderSessions}
            isEn={isEn}
            resumingSessionId={resumingSessionId}
            onResume={onResumeSession}
            onDelete={onDeleteRecentSession}
          />
        )}
        <EmptyReadyCard
          locale={locale}
          checkinState={checkinState}
          isCapturing={isCapturing}
          captureError={captureError}
          onOpenCheckin={onOpenCheckin}
          onCaptureActiveTab={onCaptureActiveTab}
          onOpenGuide={onOpenGuide}
          onOpenMicSetup={onOpenMicSetup}
          onOpenSettings={onOpenSettings}
        />
        <QuickScratchpadCard
          locale={locale}
          quickPaste={quickPaste}
          onChangePaste={setQuickPaste}
          onStartQuickText={onStartQuickText}
        />
      </div>
      <div
        className="rounded-2xl px-3.5 py-2.5 text-[11.5px]"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        {t(locale, 'welcomeFooterTip')}
      </div>
    </div>
  );
};
