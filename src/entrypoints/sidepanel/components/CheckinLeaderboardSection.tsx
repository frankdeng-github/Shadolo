import React from 'react';
import {
  ArrowsClockwise,
  CaretRight,
  Crown,
  Fire,
  Sparkle,
  Trophy,
  UsersThree,
} from '@phosphor-icons/react';
import type {
  LeaderboardEntry,
  LeaderboardMode,
  RewardsLeaderboardSnapshot,
} from '../../../core/checkin-rewards';

const AVATAR_TONES = [
  { bg: 'rgba(46, 196, 182, 0.18)', fg: '#0E7C73' },
  { bg: 'rgba(255, 183, 3, 0.2)', fg: '#A36800' },
  { bg: 'rgba(255, 122, 89, 0.18)', fg: '#B84225' },
  { bg: 'rgba(76, 201, 240, 0.18)', fg: '#137FA3' },
  { bg: 'rgba(139, 92, 246, 0.16)', fg: '#5B35B5' },
] as const;

function pickAvatarTone(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length]!;
}

/**
 * Compact live community presence strip rendered inside StreakHeroCard so learners immediately
 * feel how many peers are checking in today and can jump into the full leaderboard in 1 tap.
 */
export const CommunityPresenceStrip: React.FC<{
  isEn: boolean;
  leaderboard: RewardsLeaderboardSnapshot;
  source: 'cloud' | 'local';
  onOpenLeaderboard: () => void;
}> = ({ isEn, leaderboard, source, onOpenLeaderboard }) => {
  const todayCount = leaderboard.checkedInTodayCount;
  const activeCount = leaderboard.activeStreakersCount;

  const presenceText =
    source === 'local'
      ? isEn
        ? 'Sign in to join the live check-in leaderboard'
        : '登录后查看全站今日打卡人数与实时排名'
      : todayCount > 0
        ? isEn
          ? `${todayCount} checked in today · ${activeCount} on a streak`
          : `今日已有 ${todayCount} 人打卡 · ${activeCount} 人连胜中`
        : activeCount > 0
          ? isEn
            ? `${activeCount} keeping streaks · Be #1 today!`
            : `${activeCount} 位伙伴坚持连胜 · 抢今日首位打卡`
          : isEn
            ? 'Be the first learner to check in today!'
            : '快来成为今日首位坚持打卡的伙伴！';

  return (
    <button
      type="button"
      data-sfx="tab"
      onClick={onOpenLeaderboard}
      className="tactile-btn hover-border flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left text-[11.5px]"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className="relative flex h-2 w-2 shrink-0">
          <span
            className="absolute inline-flex h-full w-full rounded-full opacity-75"
            style={{ backgroundColor: 'var(--semantic-correct)' }}
          />
          <span
            className="relative inline-flex h-2 w-2 rounded-full"
            style={{ backgroundColor: 'var(--semantic-correct)' }}
          />
        </span>
        <UsersThree
          className="h-3.5 w-3.5 shrink-0"
          weight="duotone"
          style={{ color: 'var(--accent-primary-ink)' }}
        />
        <span className="truncate font-semibold" style={{ color: 'var(--text-primary)' }}>
          {presenceText}
        </span>
      </span>

      <span className="flex shrink-0 items-center gap-1">
        {leaderboard.myRank !== null && (
          <span
            className="font-mono-tabular rounded-full px-2 py-0.5 text-[10.5px] font-extrabold"
            style={{
              backgroundColor: 'var(--accent-primary-soft)',
              color: 'var(--accent-primary-ink)',
            }}
          >
            #{leaderboard.myRank}
          </span>
        )}
        <CaretRight className="h-3.5 w-3.5" weight="bold" style={{ color: 'var(--text-muted)' }} />
      </span>
    </button>
  );
};

const RankBadge: React.FC<{ rank: number }> = ({ rank }) => {
  if (rank === 1) {
    return (
      <span
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px]"
        style={{ backgroundColor: 'rgba(255, 183, 3, 0.22)', color: '#B46900' }}
        aria-label="Rank 1"
      >
        <Crown className="h-3.5 w-3.5" weight="fill" />
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span
        className="font-mono-tabular inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold"
        style={{ backgroundColor: 'rgba(148, 163, 184, 0.24)', color: '#475569' }}
      >
        2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span
        className="font-mono-tabular inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold"
        style={{ backgroundColor: 'rgba(217, 119, 6, 0.18)', color: '#9A5104' }}
      >
        3
      </span>
    );
  }
  return (
    <span
      className="font-mono-tabular inline-flex h-6 w-6 shrink-0 items-center justify-center text-[11.5px] font-bold"
      style={{ color: 'var(--text-muted)' }}
    >
      {rank}
    </span>
  );
};

const LeaderboardRow: React.FC<{
  entry: LeaderboardEntry;
  board: LeaderboardMode;
  isEn: boolean;
}> = ({ entry, board, isEn }) => {
  const tone = pickAvatarTone(entry.displayName + entry.avatarSeed);
  return (
    <div
      className="flex items-center justify-between gap-2.5 rounded-2xl border px-3 py-2"
      style={{
        backgroundColor: entry.isCurrentUser ? 'var(--accent-primary-soft)' : 'var(--bg-surface)',
        borderColor: entry.isCurrentUser ? 'var(--accent-primary)' : 'var(--border-subtle)',
      }}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <RankBadge rank={entry.rank} />
        <span
          className="font-mono-tabular inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10.5px] font-extrabold"
          style={{ backgroundColor: tone.bg, color: tone.fg }}
        >
          {entry.avatarSeed}
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[12.5px] font-bold">
              {entry.isCurrentUser
                ? isEn
                  ? `You${entry.displayName !== 'You' ? ` (${entry.displayName})` : ''}`
                  : `你${entry.displayName !== 'You' ? ` · ${entry.displayName}` : ''}`
                : entry.displayName}
            </span>
            {entry.checkedInToday && (
              <span
                className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
                style={{
                  backgroundColor: 'var(--semantic-correct-soft)',
                  color: 'var(--semantic-correct)',
                }}
              >
                {isEn ? 'Today' : '今日已打'}
              </span>
            )}
          </div>
          <div className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
            {board === 'streak'
              ? isEn
                ? `${entry.totalPointsEarned} pts total · Best ${entry.bestStreakDays}d`
                : `累计 ${entry.totalPointsEarned} 分 · 最长 ${entry.bestStreakDays} 天`
              : isEn
                ? `${entry.streakDays}d streak · Best ${entry.bestStreakDays}d`
                : `连胜 ${entry.streakDays} 天 · 最长 ${entry.bestStreakDays} 天`}
          </div>
        </div>
      </div>

      <div className="shrink-0 text-right">
        {board === 'streak' ? (
          <span
            className="font-mono-tabular inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-extrabold"
            style={{
              backgroundColor: entry.streakDays > 0 ? 'var(--accent-highlight-soft)' : 'var(--bg-subtle)',
              color: entry.streakDays > 0 ? 'var(--accent-highlight-ink)' : 'var(--text-muted)',
            }}
          >
            <Fire className="h-3.5 w-3.5" weight="fill" style={{ color: 'var(--accent-highlight)' }} />
            <span>
              {entry.streakDays}
              {isEn ? 'd' : ' 天'}
            </span>
          </span>
        ) : (
          <span
            className="font-mono-tabular inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-extrabold"
            style={{
              backgroundColor: 'var(--accent-primary-soft)',
              color: 'var(--accent-primary-ink)',
            }}
          >
            <Sparkle className="h-3 w-3" weight="fill" />
            <span>
              {entry.totalPointsEarned}
              {isEn ? ' pts' : ' 分'}
            </span>
          </span>
        )}
      </div>
    </div>
  );
};

export const CheckinLeaderboardPanel: React.FC<{
  isEn: boolean;
  signedIn: boolean;
  leaderboard: RewardsLeaderboardSnapshot;
  board: LeaderboardMode;
  loading: boolean;
  source: 'cloud' | 'local';
  onChangeBoard: (board: LeaderboardMode) => void;
  onRefresh: () => void;
  onRequestSignIn: () => void;
}> = ({
  isEn,
  signedIn,
  leaderboard,
  board,
  loading,
  source,
  onChangeBoard,
  onRefresh,
  onRequestSignIn,
}) => {
  const isMeInTop = leaderboard.topEntries.some((e) => e.isCurrentUser);

  const rankHeadline =
    leaderboard.myRank === null
      ? isEn
        ? 'Check in or speak 1 sentence to enter the board!'
        : '今日打卡或开口跟读 1 句即可登上榜单！'
      : leaderboard.myRank === 1
        ? isEn
          ? leaderboard.totalRankedCount > 1
            ? `You’re #1 across ${leaderboard.totalRankedCount} learners!`
            : 'You’re leading the board today!'
          : leaderboard.totalRankedCount > 1
            ? `你目前位列第 1 名，领跑全站 ${leaderboard.totalRankedCount} 位打卡伙伴！`
            : '你正在领跑今日打卡榜！'
        : leaderboard.nextTarget
          ? board === 'streak' && leaderboard.nextTarget.streakGap > 0
            ? isEn
              ? `${leaderboard.nextTarget.streakGap} more streak day(s) to tie #${leaderboard.nextTarget.targetRank}`
              : `再坚持 ${leaderboard.nextTarget.streakGap} 天连胜即可追平第 ${leaderboard.nextTarget.targetRank} 名`
            : isEn
              ? `Earn ${leaderboard.nextTarget.pointsGap} more pts to pass #${leaderboard.nextTarget.targetRank}`
              : `再赚 ${leaderboard.nextTarget.pointsGap} 积分即可超越第 ${leaderboard.nextTarget.targetRank} 名`
          : isEn
            ? `Ranked #${leaderboard.myRank} of ${leaderboard.totalRankedCount}`
            : `当前第 ${leaderboard.myRank} / ${leaderboard.totalRankedCount} 名`;

  return (
    <section className="space-y-3">
      {/* 3 Community Presence & Personal Rank KPI Tiles */}
      <div className="grid grid-cols-3 gap-2">
        <div className="q-card space-y-0.5 p-2.5 text-center">
          <div className="font-mono-tabular text-[18px] font-extrabold leading-tight" style={{ color: 'var(--semantic-correct)' }}>
            {leaderboard.checkedInTodayCount}
          </div>
          <div className="text-[10.5px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {isEn ? 'Checked In Today' : '今日已打卡'}
          </div>
        </div>
        <div className="q-card space-y-0.5 p-2.5 text-center">
          <div className="font-mono-tabular text-[18px] font-extrabold leading-tight" style={{ color: 'var(--accent-highlight-ink)' }}>
            {leaderboard.activeStreakersCount}
          </div>
          <div className="text-[10.5px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {isEn ? 'Active Streaks' : '坚持连胜中'}
          </div>
        </div>
        <div className="q-card space-y-0.5 p-2.5 text-center">
          <div className="font-mono-tabular text-[18px] font-extrabold leading-tight" style={{ color: 'var(--accent-primary-ink)' }}>
            {leaderboard.myRank !== null ? `#${leaderboard.myRank}` : '—'}
          </div>
          <div className="text-[10.5px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {leaderboard.myPercentile !== null
              ? isEn
                ? `Top ${Math.max(1, 100 - leaderboard.myPercentile)}%`
                : `超过 ${leaderboard.myPercentile}%`
              : isEn
                ? 'Your Rank'
                : '我的排名'}
          </div>
        </div>
      </div>

      {/* Board Mode Switch + Refresh */}
      <div className="flex items-center justify-between gap-2">
        <div
          className="inline-flex rounded-full border p-0.5 text-[11.5px] font-bold"
          style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
          role="group"
          aria-label={isEn ? 'Leaderboard sort mode' : '排行榜维度'}
        >
          {(
            [
              { id: 'streak', label: isEn ? 'Streak Board' : '连胜天数榜' },
              { id: 'points', label: isEn ? 'Points Board' : '累计积分榜' },
            ] as const
          ).map((opt) => {
            const active = board === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-sfx="tab"
                onClick={() => onChangeBoard(opt.id)}
                className="tactile-btn rounded-full px-3 py-1"
                style={{
                  backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  boxShadow: active ? 'var(--shadow-card)' : 'none',
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-sfx="cycle"
          disabled={loading}
          onClick={onRefresh}
          aria-label={isEn ? 'Refresh leaderboard' : '刷新排行榜'}
          className="tactile-btn hover-border inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold disabled:opacity-50"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <ArrowsClockwise className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} weight="bold" />
          <span>{isEn ? 'Refresh' : '刷新'}</span>
        </button>
      </div>

      {/* Personal Rank & Next Overtake Motivation Banner */}
      <div
        className="flex items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 text-[11.5px]"
        style={{
          backgroundColor: 'var(--accent-highlight-soft)',
          borderColor: 'color-mix(in srgb, var(--accent-highlight) 45%, transparent)',
          color: 'var(--accent-highlight-ink)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2 font-semibold">
          <Trophy className="h-4 w-4 shrink-0" weight="duotone" />
          <span className="leading-snug">{rankHeadline}</span>
        </div>
        {!signedIn && (
          <button
            type="button"
            data-sfx="primary"
            onClick={onRequestSignIn}
            className="q-button shrink-0 px-2.5 py-1 text-[10.5px]"
            style={{ borderRadius: '999px', boxShadow: '0 2px 0 var(--accent-primary-shade)' }}
          >
            {isEn ? 'Sign In' : '登录上榜'}
          </button>
        )}
      </div>

      {/* Top 10 Ranked Learners List */}
      <div className="space-y-1.5">
        {leaderboard.topEntries.length === 0 ? (
          <div
            className="q-card px-4 py-6 text-center text-[12px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {isEn
              ? 'No check-ins recorded yet today. Tap Check In to claim #1!'
              : '今天还没有人上榜，立即完成打卡即可抢占第 1 名！'}
          </div>
        ) : (
          leaderboard.topEntries.map((entry) => (
            <LeaderboardRow
              key={`${entry.rank}-${entry.displayName}-${entry.isCurrentUser ? 'me' : 'peer'}`}
              entry={entry}
              board={board}
              isEn={isEn}
            />
          ))
        )}

        {leaderboard.myEntry && !isMeInTop && (
          <div className="pt-1">
            <div className="mb-1.5 text-center text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
              · · ·
            </div>
            <LeaderboardRow entry={leaderboard.myEntry} board={board} isEn={isEn} />
          </div>
        )}
      </div>

      <p className="text-center text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
        {source === 'cloud'
          ? isEn
            ? 'Handles are privacy-masked · Updated live from active Shadolo learners'
            : '榜单昵称已做隐私脱敏 · 实时统计正在坚持打卡的 Shadolo 伙伴'
          : isEn
            ? 'Local preview mode · Sign in to sync with the global check-in leaderboard'
            : '当前为本地预览 · 登录账号即可加入全站实时打卡排行榜'}
      </p>
    </section>
  );
};
