import React, { useState } from 'react';
import {
  BookOpen,
  Clock,
  ExternalLink,
  FileText,
  Film,
  Loader2,
  Mic,
  Play,
  Volume2,
  X,
  Youtube,
} from 'lucide-react';
import {
  isVideoSourceKind,
  type SessionProgressRecord,
  type UiLocale,
} from '../../../../core/types';
import { formatRelativeTime } from '../../../../core/session-resume';
import { summarizeSessionScores } from '../../../../core/rewards';
import { t } from '../../../../core/i18n';

interface EmptyLandingViewProps {
  locale: UiLocale;
  recentSessions: SessionProgressRecord[];
  resumingSessionId: string | null;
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
    return <Youtube className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-record)' }} />;
  }
  if (kind === 'netflix') {
    return <Film className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-record)' }} />;
  }
  return <FileText className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-source)' }} />;
};

const ContinueLearningCard: React.FC<{
  session: SessionProgressRecord;
  isEn: boolean;
  resumingSessionId: string | null;
  onResume: (session: SessionProgressRecord) => void;
}> = ({ session, isEn, resumingSessionId, onResume }) => {
  const summary = summarizeSessionScores(session.scoresByIndex, 0);
  const progressRatio = Math.max(0.04, Math.min(1, (session.currentIndex + 1) / Math.max(1, session.totalUnits)));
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
      className="space-y-3 rounded-xl border p-4"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em]">
          <SourceKindIcon kind={session.sourceKind} />
          <span style={{ color: 'var(--accent-source)' }}>
            {isEn ? 'Continue Learning' : '继续上次练习 · CONTINUE'}
          </span>
        </div>
        <span className="font-mono-tabular inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <Clock className="h-3 w-3" />
          {formatRelativeTime(session.updatedAt, isEn)}
        </span>
      </div>

      <div className="space-y-1">
        <div className="line-clamp-2 text-[14px] font-semibold leading-snug">
          {session.sourceTitle || session.sourceUrl}
        </div>
        {session.currentSentencePreview && (
          <p
            className="line-clamp-2 rounded-lg px-2.5 py-1.5 text-[12px] leading-relaxed"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
          >
            “{session.currentSentencePreview}”
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11.5px]">
          <span className="font-mono-tabular font-medium">
            {isEn
              ? `Sentence ${session.currentIndex + 1} / ${session.totalUnits}`
              : `第 ${session.currentIndex + 1} / ${session.totalUnits} 句`}
          </span>
          <span className="font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
            {scoreCaption}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <div
            className="countdown-bar-fill h-full w-full rounded-full"
            style={{ transform: `scaleX(${progressRatio})`, backgroundColor: 'var(--accent-source)' }}
          />
        </div>
      </div>

      <button
        type="button"
        disabled={Boolean(resumingSessionId)}
        onClick={() => onResume(session)}
        className="tactile-btn inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl text-[13px] font-semibold text-white disabled:opacity-60"
        style={{ backgroundColor: 'var(--accent-source)' }}
      >
        {isLoading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{isEn ? 'Opening & restoring…' : '正在打开并恢复进度…'}</span>
          </>
        ) : isInstant ? (
          <>
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>{isEn ? 'Resume Instantly' : '立即接着练'}</span>
          </>
        ) : (
          <>
            <ExternalLink className="h-3.5 w-3.5" />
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
  <section
    className="rounded-xl border"
    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
  >
    <div
      className="flex items-center justify-between border-b px-3.5 py-2 text-[11px] font-medium uppercase tracking-[0.04em]"
      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
    >
      <span>{isEn ? 'Recent Materials' : '最近练习 · RECENT'}</span>
      <span className="font-mono-tabular">{sessions.length}</span>
    </div>
    <div className="divide-y divide-[var(--border-subtle)]">
      {sessions.map((item) => {
        const isLoading = resumingSessionId === item.sessionId;
        return (
          <div key={item.sessionId} className="hover-surface flex items-center justify-between gap-2 px-3 py-2">
            <button
              type="button"
              disabled={Boolean(resumingSessionId)}
              onClick={() => onResume(item)}
              className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:opacity-60"
            >
              {isLoading ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: 'var(--accent-source)' }} />
              ) : (
                <SourceKindIcon kind={item.sourceKind} />
              )}
              <span className="truncate text-[12.5px] font-medium">{item.sourceTitle || item.sourceUrl}</span>
            </button>
            <div className="flex shrink-0 items-center gap-1.5">
              <span
                className="font-mono-tabular rounded px-1.5 py-0.5 text-[10.5px]"
                style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
              >
                {item.currentIndex + 1}/{item.totalUnits}
              </span>
              {onDelete && (
                <button
                  type="button"
                  onClick={() => onDelete(item.sessionId)}
                  aria-label={isEn ? 'Remove from recent' : '从最近练习移除'}
                  className="tactile-btn hover-surface inline-flex h-6 w-6 items-center justify-center rounded-md"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  </section>
);

export const EmptyLandingView: React.FC<EmptyLandingViewProps> = ({
  locale,
  recentSessions,
  resumingSessionId,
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
    <div className="studio-scroll flex flex-1 flex-col justify-between overflow-y-auto p-4">
      <div className="space-y-3.5">
        {latestSession && onResumeSession && (
          <ContinueLearningCard
            session={latestSession}
            isEn={isEn}
            resumingSessionId={resumingSessionId}
            onResume={onResumeSession}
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

        <div
          className="rounded-xl border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-2 flex items-center gap-2">
            <span
              className="inline-flex h-6 w-6 items-center justify-center rounded-md"
              style={{ backgroundColor: 'var(--accent-source-soft)', color: 'var(--accent-source)' }}
            >
              <Volume2 className="h-3.5 w-3.5" strokeWidth={1.85} />
            </span>
            <h2 className="text-[15px] font-semibold tracking-tight">{t(locale, 'readyTitle')}</h2>
          </div>
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {t(locale, 'readyDesc')}
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              onClick={onCaptureActiveTab}
              className="tactile-btn flex h-10 w-full items-center justify-center gap-2 rounded-xl px-4 text-[13px] font-medium"
              style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
            >
              <Play className="h-4 w-4 shrink-0" strokeWidth={2} />
              <span className="truncate">{t(locale, 'loadActiveTab')}</span>
            </button>
            <button
              type="button"
              onClick={onOpenGuide}
              className="tactile-btn hover-surface flex h-9 w-full items-center justify-center gap-2 rounded-xl border px-3 text-[12.5px] font-medium"
              style={{
                borderColor: 'var(--accent-source)',
                backgroundColor: 'var(--accent-source-soft)',
                color: 'var(--accent-source)',
              }}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t(locale, 'readGuideBtn')}</span>
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onOpenMicSetup}
                className="tactile-btn hover-surface flex h-9 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-[12px] font-medium"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                <Mic className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t(locale, 'micSetupBtn')}</span>
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className="tactile-btn hover-surface flex h-9 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-[12px] font-medium"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                <span className="truncate">{t(locale, 'configureTtsBtn')}</span>
              </button>
            </div>
          </div>
        </div>

        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <label
            htmlFor="shadolo-quick-paste"
            className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t(locale, 'quickScratchpadLabel')}
          </label>
          <textarea
            id="shadolo-quick-paste"
            rows={3}
            value={quickPaste}
            onChange={(e) => setQuickPaste(e.target.value)}
            placeholder={t(locale, 'quickScratchpadPlaceholder')}
            className="w-full resize-none rounded-lg border p-2.5 text-[13px] leading-relaxed focus:outline-none"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span className="truncate text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              {t(locale, 'autoDetectHint')}
            </span>
            <button
              type="button"
              disabled={quickPaste.trim().length < 2}
              onClick={() => {
                const text = quickPaste.trim();
                if (text) {
                  onStartQuickText(text);
                  setQuickPaste('');
                }
              }}
              className="tactile-btn shrink-0 rounded-lg px-3 py-1.5 text-[12.5px] font-medium disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent-source)', color: '#FFFFFF' }}
            >
              {t(locale, 'shadowTextBtn')}
            </button>
          </div>
        </div>
      </div>

      <div
        className="rounded-xl border px-3.5 py-2.5 text-[11.5px]"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        {t(locale, 'welcomeFooterTip')}
      </div>
    </div>
  );
};
