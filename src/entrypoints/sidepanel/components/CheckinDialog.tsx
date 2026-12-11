import React, { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Check,
  CircleNotch,
  Crown,
  Fire,
  Gift,
  Microphone,
  Snowflake,
  Sparkle,
  Trophy,
  X,
} from '@phosphor-icons/react';
import type { CloudAuthState, UiLocale } from '../../../core/types';
import {
  buildCurrentWeekCalendar,
  DAILY_CHECKIN_POINTS,
  DAILY_GOAL_BONUS_POINTS,
  DAILY_GOAL_SENTENCES,
  DAILY_SPEAKING_CAP_POINTS,
  getNextStreakMilestone,
  HIGH_SCORE_BONUS_POINTS,
  isStreakAtRisk,
  MAX_STREAK_FREEZES,
  REWARD_CATALOG,
  SPEAKING_BASE_POINTS,
  type CheckinRewardsState,
  type LeaderboardMode,
  type RewardCatalogItem,
  type RewardItemId,
  type RewardsLeaderboardSnapshot,
  type WeekDayCell,
} from '../../../core/checkin-rewards';
import { isSignedIn } from '../../../cloud/auth';
import { formatLocalDateKey } from '../../../storage/daily-stats';
import {
  ShadoloMascot,
  type MascotAnimation,
  type MascotMood,
} from '../../shared/ShadoloMascot';
import {
  CheckinLeaderboardPanel,
  CommunityPresenceStrip,
} from './CheckinLeaderboardSection';

export interface CheckinDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: UiLocale;
  auth: CloudAuthState;
  state: CheckinRewardsState;
  leaderboard: RewardsLeaderboardSnapshot;
  leaderboardBoard: LeaderboardMode;
  leaderboardLoading: boolean;
  leaderboardSource: 'cloud' | 'local';
  busyAction: string | null;
  celebrationToken: number;
  onChangeLeaderboardBoard: (board: LeaderboardMode) => void;
  onRefreshLeaderboard: () => void;
  onRequestSignIn: () => void;
  onCheckinToday: () => void;
  onClaimGoalChest: () => void;
  onRedeemReward: (rewardId: RewardItemId) => void;
}

function resolveHubMascot(
  state: CheckinRewardsState,
  celebrationToken: number,
): { mood: MascotMood; anim: MascotAnimation } {
  if (celebrationToken > 0 && state.checkedInToday) {
    return { mood: 'cheer', anim: 'celebrate' };
  }
  if (state.todaySentences >= DAILY_GOAL_SENTENCES) {
    return { mood: 'cheer', anim: 'celebrate' };
  }
  if (isStreakAtRisk(state)) {
    return { mood: 'encourage', anim: 'encourage' };
  }
  if (state.checkedInToday) {
    return { mood: 'listen', anim: 'groove' };
  }
  return { mood: 'wave', anim: 'breathe' };
}

function formatPlanExpiryBadge(auth: CloudAuthState, isEn: boolean): string | null {
  const ent = auth.entitlement;
  if (!ent) return null;
  const iso = ent.plan === 'trial' ? ent.trialEndsAt : ent.proExpiresAt;
  if (!iso) return null;
  const diffDays = Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000));
  if (diffDays <= 0) return null;
  if (ent.plan === 'trial') {
    return isEn ? `Trial · ${diffDays}d left` : `试用中 · 剩 ${diffDays} 天`;
  }
  return isEn ? `Pro active · ${diffDays}d left` : `Pro 生效中 · 剩 ${diffDays} 天`;
}

const WeekDayPill: React.FC<{ cell: WeekDayCell; isEn: boolean }> = ({ cell, isEn }) => {
  const isDone = cell.status === 'done' || cell.status === 'today_done';
  const isFrozen = cell.status === 'frozen';
  const isTodayPending = cell.status === 'today_pending';

  return (
    <div className="flex flex-col items-center gap-1">
      <span
        className="text-[10.5px] font-bold"
        style={{
          color:
            cell.status === 'today_done' || isTodayPending
              ? 'var(--accent-primary-ink)'
              : 'var(--text-muted)',
        }}
      >
        {isEn ? cell.labelEn : cell.labelZh}
      </span>
      <span
        className="inline-flex h-8 w-8 items-center justify-center rounded-full border-2 text-[12px] font-bold transition-transform duration-150"
        style={
          isDone
            ? {
                backgroundColor: 'var(--accent-highlight)',
                borderColor: 'var(--accent-highlight-shade)',
                color: '#FFFFFF',
                boxShadow: '0 2px 0 var(--accent-highlight-shade)',
              }
            : isFrozen
              ? {
                  backgroundColor: 'rgba(76, 201, 240, 0.18)',
                  borderColor: '#4CC9F0',
                  color: '#137FA3',
                }
              : isTodayPending
                ? {
                    backgroundColor: 'var(--accent-primary-soft)',
                    borderColor: 'var(--accent-primary)',
                    color: 'var(--accent-primary-ink)',
                  }
                : {
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'transparent',
                    color: 'var(--text-muted)',
                  }
        }
      >
        {isDone ? (
          <Check className="h-4 w-4" weight="bold" />
        ) : isFrozen ? (
          <Snowflake className="h-4 w-4" weight="duotone" />
        ) : isTodayPending ? (
          <Fire className="h-4 w-4" weight="duotone" />
        ) : (
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--border-strong)' }} />
        )}
      </span>
    </div>
  );
};

const StreakHeroCard: React.FC<{
  isEn: boolean;
  state: CheckinRewardsState;
  leaderboard: RewardsLeaderboardSnapshot;
  leaderboardSource: 'cloud' | 'local';
  celebrationToken: number;
  weekCells: WeekDayCell[];
  onOpenLeaderboard: () => void;
}> = ({ isEn, state, leaderboard, leaderboardSource, celebrationToken, weekCells, onOpenLeaderboard }) => {
  const mascot = resolveHubMascot(state, celebrationToken);
  const nextMilestone = getNextStreakMilestone(state.streakDays);

  return (
    <section
      className="q-card-focus space-y-3 p-3.5"
      style={{ borderWidth: '1.5px' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-baseline gap-2">
            <span
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-2xl"
              style={{ backgroundColor: 'var(--accent-highlight-soft)', color: 'var(--accent-highlight)' }}
            >
              <Fire className="h-5 w-5" weight="fill" />
            </span>
            <span className="font-mono-tabular text-[26px] font-extrabold leading-none tracking-tight">
              {state.streakDays}
            </span>
            <span className="text-[13px] font-bold" style={{ color: 'var(--text-secondary)' }}>
              {isEn ? 'day streak' : '天连胜'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="font-mono-tabular inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-bold"
              style={{ backgroundColor: 'var(--accent-primary-soft)', color: 'var(--accent-primary-ink)' }}
            >
              <Sparkle className="h-3.5 w-3.5" weight="fill" />
              <span>
                {state.pointsBalance} {isEn ? 'pts' : '积分'}
              </span>
            </span>
            <span
              className="font-mono-tabular inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
              title={isEn ? 'Streak Freeze shields' : '连卡保护冻卡'}
            >
              <Snowflake className="h-3.5 w-3.5" weight="duotone" style={{ color: '#4CC9F0' }} />
              <span>
                {state.streakFreezes}/{MAX_STREAK_FREEZES}
              </span>
            </span>
          </div>
        </div>

        <ShadoloMascot
          key={`hub-${celebrationToken}-${mascot.mood}`}
          mood={mascot.mood}
          size="lg"
          animate={mascot.anim}
          showEmotes
          className="shrink-0"
        />
      </div>

      <div
        className="grid grid-cols-7 gap-1 rounded-2xl px-2 py-2.5"
        style={{ backgroundColor: 'var(--bg-canvas)' }}
      >
        {weekCells.map((cell) => (
          <WeekDayPill key={cell.dateKey} cell={cell} isEn={isEn} />
        ))}
      </div>

      {nextMilestone && (
        <div
          className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[11px] font-medium"
          style={{ backgroundColor: 'var(--accent-highlight-soft)', color: 'var(--accent-highlight-ink)' }}
        >
          <span className="inline-flex items-center gap-1.5">
            <Trophy className="h-3.5 w-3.5 shrink-0" weight="duotone" />
            <span>
              {isEn
                ? `${nextMilestone.days - state.streakDays} more day(s) to ${nextMilestone.days}d milestone`
                : `再连胜 ${nextMilestone.days - state.streakDays} 天解锁 ${nextMilestone.days} 天里程碑`}
            </span>
          </span>
          <span className="font-mono-tabular shrink-0 font-bold">+{nextMilestone.bonusPoints}</span>
        </div>
      )}

      <CommunityPresenceStrip
        isEn={isEn}
        leaderboard={leaderboard}
        source={leaderboardSource}
        onOpenLeaderboard={onOpenLeaderboard}
      />
    </section>
  );
};

const DailyQuestsCard: React.FC<{
  isEn: boolean;
  state: CheckinRewardsState;
  busyAction: string | null;
  onCheckinToday: () => void;
  onClaimGoalChest: () => void;
}> = ({ isEn, state, busyAction, onCheckinToday, onClaimGoalChest }) => {
  const goalRatio = Math.min(1, state.todaySentences / DAILY_GOAL_SENTENCES);
  const goalReady = state.todaySentences >= DAILY_GOAL_SENTENCES && !state.dailyGoalClaimed;
  const checkingIn = busyAction === 'checkin';
  const claimingGoal = busyAction === 'claim_goal';

  return (
    <section className="q-card space-y-3 p-3.5">
      <div className="flex items-center justify-between">
        <span className="text-[12.5px] font-bold">
          {isEn ? 'Today’s Quests' : '今日打卡与对话任务'}
        </span>
        <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {isEn
            ? `Speaking ${state.todaySpeakingPoints}/${DAILY_SPEAKING_CAP_POINTS} pts`
            : `今日对话积分 ${state.todaySpeakingPoints}/${DAILY_SPEAKING_CAP_POINTS}`}
        </span>
      </div>

      {/* Quest 1: Daily Check-In */}
      <div
        className="flex items-center justify-between gap-2.5 rounded-2xl p-2.5"
        style={{ backgroundColor: 'var(--bg-canvas)' }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
            style={{
              backgroundColor: state.checkedInToday ? 'var(--semantic-correct-soft)' : 'var(--accent-highlight-soft)',
              color: state.checkedInToday ? 'var(--semantic-correct)' : 'var(--accent-highlight-ink)',
            }}
          >
            {state.checkedInToday ? <Check className="h-4 w-4" weight="bold" /> : <Fire className="h-4 w-4" weight="duotone" />}
          </span>
          <div className="min-w-0">
            <div className="text-[12.5px] font-bold">
              {isEn ? 'Daily Check-In' : '每日签到打卡'}
            </div>
            <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {isEn ? `+${DAILY_CHECKIN_POINTS} pts · lights up today’s flame` : `+${DAILY_CHECKIN_POINTS} 积分 · 点亮今日连胜火焰`}
            </div>
          </div>
        </div>
        {state.checkedInToday ? (
          <span
            className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold"
            style={{ backgroundColor: 'var(--semantic-correct-soft)', color: 'var(--semantic-correct)' }}
          >
            {isEn ? 'Done' : '已打卡'}
          </span>
        ) : (
          <button
            type="button"
            data-sfx="reward"
            disabled={checkingIn}
            onClick={onCheckinToday}
            className="q-button inline-flex h-8 shrink-0 items-center gap-1 px-3 text-[11.5px] disabled:opacity-60"
            style={{ borderRadius: '999px', boxShadow: '0 2px 0 var(--accent-primary-shade)' }}
          >
            {checkingIn ? (
              <CircleNotch className="h-3.5 w-3.5 animate-spin" weight="bold" />
            ) : (
              <span>{isEn ? 'Check In' : `打卡 +${DAILY_CHECKIN_POINTS}`}</span>
            )}
          </button>
        )}
      </div>

      {/* Quest 2: Daily 5-Sentence Dialogue Goal */}
      <div
        className="space-y-2 rounded-2xl p-2.5"
        style={{ backgroundColor: 'var(--bg-canvas)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: state.dailyGoalClaimed ? 'var(--semantic-correct-soft)' : 'var(--accent-primary-soft)',
                color: state.dailyGoalClaimed ? 'var(--semantic-correct)' : 'var(--accent-primary-ink)',
              }}
            >
              <Microphone className="h-4 w-4" weight="duotone" />
            </span>
            <div className="min-w-0">
              <div className="text-[12.5px] font-bold">
                {isEn
                  ? `Speak ${DAILY_GOAL_SENTENCES} sentences (${Math.min(state.todaySentences, DAILY_GOAL_SENTENCES)}/${DAILY_GOAL_SENTENCES})`
                  : `开口跟读 ${DAILY_GOAL_SENTENCES} 句（${Math.min(state.todaySentences, DAILY_GOAL_SENTENCES)}/${DAILY_GOAL_SENTENCES}）`}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {isEn
                  ? `+${SPEAKING_BASE_POINTS} pts/line · +${HIGH_SCORE_BONUS_POINTS} bonus at 80%+`
                  : `每句 +${SPEAKING_BASE_POINTS} 分 · 80%+ 额外 +${HIGH_SCORE_BONUS_POINTS} 分`}
              </div>
            </div>
          </div>

          {state.dailyGoalClaimed ? (
            <span
              className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold"
              style={{ backgroundColor: 'var(--semantic-correct-soft)', color: 'var(--semantic-correct)' }}
            >
              {isEn ? 'Claimed' : '已领宝箱'}
            </span>
          ) : goalReady ? (
            <button
              type="button"
              data-sfx="reward"
              disabled={claimingGoal}
              onClick={onClaimGoalChest}
              className="q-button-highlight inline-flex h-8 shrink-0 items-center gap-1 px-2.5 text-[11.5px] disabled:opacity-60"
              style={{ borderRadius: '999px', boxShadow: '0 2px 0 var(--accent-highlight-shade)' }}
            >
              {claimingGoal ? (
                <CircleNotch className="h-3.5 w-3.5 animate-spin" weight="bold" />
              ) : (
                <>
                  <Gift className="h-3.5 w-3.5" weight="duotone" />
                  <span>+{DAILY_GOAL_BONUS_POINTS}</span>
                </>
              )}
            </button>
          ) : (
            <span
              className="font-mono-tabular shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold"
              style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
            >
              +{DAILY_GOAL_BONUS_POINTS}
            </span>
          )}
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <div
            className="countdown-bar-fill h-full w-full rounded-full"
            style={{
              transform: `scaleX(${Math.max(0.04, goalRatio)})`,
              backgroundColor: goalRatio >= 1 ? 'var(--semantic-correct)' : 'var(--accent-primary)',
              transition: 'transform 220ms var(--ease-out)',
            }}
          />
        </div>
      </div>
    </section>
  );
};

const RewardStoreItemCard: React.FC<{
  item: RewardCatalogItem;
  isEn: boolean;
  pointsBalance: number;
  streakFreezes: number;
  busy: boolean;
  onRedeem: (id: RewardItemId) => void;
}> = ({ item, isEn, pointsBalance, streakFreezes, busy, onRedeem }) => {
  const isFreeze = item.freezeDelta > 0;
  const maxFreezes = isFreeze && streakFreezes >= MAX_STREAK_FREEZES;
  const canAfford = pointsBalance >= item.costPoints && !maxFreezes;
  const missing = Math.max(0, item.costPoints - pointsBalance);
  const badge = isEn ? item.badgeEn : item.badgeZh;

  return (
    <div
      className="flex items-center justify-between gap-2.5 rounded-2xl border p-3"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: canAfford ? 'color-mix(in srgb, var(--accent-primary) 40%, transparent)' : 'var(--border-subtle)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <span
          className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          style={
            isFreeze
              ? { backgroundColor: 'rgba(76, 201, 240, 0.16)', color: '#137FA3' }
              : { backgroundColor: 'var(--accent-highlight-soft)', color: 'var(--accent-highlight-ink)' }
          }
        >
          {isFreeze ? <Snowflake className="h-4 w-4" weight="duotone" /> : <Crown className="h-4 w-4" weight="duotone" />}
        </span>
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[12.5px] font-bold">
              {isEn ? item.titleEn : item.titleZh}
            </span>
            {badge && (
              <span
                className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
                style={{ backgroundColor: 'var(--accent-primary-soft)', color: 'var(--accent-primary-ink)' }}
              >
                {badge}
              </span>
            )}
          </div>
          <p className="text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
            {isEn ? item.descEn : item.descZh}
          </p>
        </div>
      </div>

      <button
        type="button"
        data-sfx="reward"
        disabled={!canAfford || busy}
        onClick={() => onRedeem(item.id)}
        className={`font-mono-tabular inline-flex h-9 shrink-0 items-center justify-center gap-1 px-3 text-[11.5px] font-bold disabled:opacity-55 ${
          canAfford ? 'q-button' : 'q-button-soft'
        }`}
        style={canAfford ? { borderRadius: '12px', boxShadow: '0 2px 0 var(--accent-primary-shade)' } : undefined}
      >
        {busy ? (
          <CircleNotch className="h-3.5 w-3.5 animate-spin" weight="bold" />
        ) : maxFreezes ? (
          <span>{isEn ? 'Full' : '已满'}</span>
        ) : canAfford ? (
          <span>{item.costPoints} {isEn ? 'pts' : '分兑'}</span>
        ) : (
          <span>{isEn ? `-${missing}` : `差 ${missing} 分`}</span>
        )}
      </button>
    </div>
  );
};

export const CheckinDialog: React.FC<CheckinDialogProps> = ({
  open,
  onOpenChange,
  locale,
  auth,
  state,
  leaderboard,
  leaderboardBoard,
  leaderboardLoading,
  leaderboardSource,
  busyAction,
  celebrationToken,
  onChangeLeaderboardBoard,
  onRefreshLeaderboard,
  onRequestSignIn,
  onCheckinToday,
  onClaimGoalChest,
  onRedeemReward,
}) => {
  const [hubTab, setHubTab] = useState<'quests' | 'leaderboard'>('quests');
  const isEn = locale === 'en';
  const todayKey = state.date || formatLocalDateKey();
  const weekCells = useMemo(() => buildCurrentWeekCalendar(state, todayKey), [state, todayKey]);
  const planBadge = formatPlanExpiryBadge(auth, isEn);
  const signedIn = isSignedIn(auth);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-50 backdrop-blur-[2px]"
          style={{ backgroundColor: 'rgba(15, 23, 23, 0.45)' }}
        />
        <Dialog.Content
          aria-describedby={undefined}
          className="radix-pop-content fixed inset-x-2.5 inset-y-2.5 z-50 mx-auto flex max-w-[410px] flex-col overflow-hidden rounded-3xl border outline-none"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <div
            className="flex h-[52px] shrink-0 items-center justify-between border-b px-4"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <Dialog.Title className="flex items-center gap-2 text-[14.5px] font-extrabold tracking-tight">
              <Fire className="h-5 w-5" weight="fill" style={{ color: 'var(--accent-highlight)' }} />
              <span>{isEn ? 'Check-In & Points Store' : '每日打卡与积分兑换'}</span>
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                data-sfx="back"
                aria-label={isEn ? 'Close check-in hub' : '关闭打卡中心'}
                className="tactile-btn hover-surface inline-flex h-8 w-8 items-center justify-center rounded-full"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="h-4 w-4" weight="bold" />
              </button>
            </Dialog.Close>
          </div>

          <div className="studio-scroll flex-1 space-y-3.5 overflow-y-auto px-3.5 py-3.5">
            <StreakHeroCard
              isEn={isEn}
              state={state}
              leaderboard={leaderboard}
              leaderboardSource={leaderboardSource}
              celebrationToken={celebrationToken}
              weekCells={weekCells}
              onOpenLeaderboard={() => setHubTab('leaderboard')}
            />

            <div
              className="grid grid-cols-2 rounded-2xl border p-0.5 text-[12px] font-bold"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
              role="tablist"
              aria-label={isEn ? 'Check-in hub sections' : '打卡中心分区'}
            >
              {(
                [
                  { id: 'quests', label: isEn ? 'Quests & Pro' : '打卡与换 Pro' },
                  {
                    id: 'leaderboard',
                    label:
                      leaderboard.checkedInTodayCount > 0 && leaderboardSource === 'cloud'
                        ? isEn
                          ? `Leaderboard (${leaderboard.checkedInTodayCount})`
                          : `打卡排行 (${leaderboard.checkedInTodayCount}人)`
                        : isEn
                          ? 'Leaderboard'
                          : '打卡排行榜',
                  },
                ] as const
              ).map((item) => {
                const active = hubTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-sfx="tab"
                    onClick={() => setHubTab(item.id)}
                    className="tactile-btn rounded-xl px-3 py-1.5 text-center"
                    style={{
                      backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      boxShadow: active ? 'var(--shadow-card)' : 'none',
                    }}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {hubTab === 'leaderboard' ? (
              <CheckinLeaderboardPanel
                isEn={isEn}
                signedIn={signedIn}
                leaderboard={leaderboard}
                board={leaderboardBoard}
                loading={leaderboardLoading}
                source={leaderboardSource}
                onChangeBoard={onChangeLeaderboardBoard}
                onRefresh={onRefreshLeaderboard}
                onRequestSignIn={() => {
                  onOpenChange(false);
                  onRequestSignIn();
                }}
              />
            ) : (
              <>
                <DailyQuestsCard
                  isEn={isEn}
                  state={state}
                  busyAction={busyAction}
                  onCheckinToday={onCheckinToday}
                  onClaimGoalChest={onClaimGoalChest}
                />

                <section className="space-y-2">
                  <div className="flex items-center justify-between px-0.5">
                    <span className="flex items-center gap-1.5 text-[12.5px] font-bold">
                      <Gift className="h-4 w-4" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />
                      <span>{isEn ? 'Redeem Free Pro Time' : '积分兑换免费 Pro 时长'}</span>
                    </span>
                    {planBadge ? (
                      <span
                        className="font-mono-tabular rounded-full px-2 py-0.5 text-[10.5px] font-bold"
                        style={{ backgroundColor: 'var(--semantic-correct-soft)', color: 'var(--semantic-correct)' }}
                      >
                        {planBadge}
                      </span>
                    ) : !signedIn ? (
                      <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                        {isEn ? 'Sign in to redeem Pro' : '登录后即时到账'}
                      </span>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    {REWARD_CATALOG.map((item) => (
                      <RewardStoreItemCard
                        key={item.id}
                        item={item}
                        isEn={isEn}
                        pointsBalance={state.pointsBalance}
                        streakFreezes={state.streakFreezes}
                        busy={busyAction === `redeem:${item.id}`}
                        onRedeem={onRedeemReward}
                      />
                    ))}
                  </div>
                </section>

                {state.recentHistory.length > 0 && (
                  <section className="q-card space-y-2 p-3">
                    <div className="text-[11.5px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                      {isEn ? 'Recent Points Log' : '最近积分记录'}
                    </div>
                    <div className="divide-y divide-[var(--border-subtle)]">
                      {state.recentHistory.slice(0, 5).map((entry) => (
                        <div key={entry.id} className="flex items-center justify-between gap-2 py-1.5 text-[11.5px]">
                          <span className="truncate">{isEn ? entry.labelEn : entry.labelZh}</span>
                          <span
                            className="font-mono-tabular shrink-0 font-bold"
                            style={{
                              color: entry.delta >= 0 ? 'var(--semantic-correct)' : 'var(--accent-primary-ink)',
                            }}
                          >
                            {entry.delta >= 0 ? `+${entry.delta}` : entry.delta}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
