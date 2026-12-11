import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { CloudAuthState, EntitlementSnapshot, UserSettings } from '../../../core/types';
import {
  buildLocalLeaderboardPreview,
  createInitialCheckinState,
  DAILY_GOAL_SENTENCES,
  type CheckinRewardsState,
  type LeaderboardMode,
  type RewardItemId,
  type RewardsLeaderboardSnapshot,
} from '../../../core/checkin-rewards';
import { logIgnoredError } from '../../../core/log';
import { formatLocalDateKey } from '../../../storage/daily-stats';
import {
  claimLocalDailyGoalChest,
  loadCheckinState,
  performLocalCheckin,
  recordLocalPracticePoints,
  redeemLocalReward,
  saveCheckinState,
} from '../../../storage/checkin-store';
import { isSignedIn } from '../../../cloud/auth';
import { defaultCloudClient, type ShadoloCloudClient } from '../../../cloud/client';

interface UseCheckinRewardsOptions {
  auth: CloudAuthState;
  settingsRef: React.RefObject<UserSettings>;
  cloudClient?: ShadoloCloudClient;
  onEntitlementUpdated: (entitlement: EntitlementSnapshot) => void;
  onRequestSignIn: () => void;
}

export function useCheckinRewards({
  auth,
  settingsRef,
  cloudClient = defaultCloudClient,
  onEntitlementUpdated,
  onRequestSignIn,
}: UseCheckinRewardsOptions) {
  const [checkinState, setCheckinState] = useState<CheckinRewardsState>(() =>
    createInitialCheckinState(formatLocalDateKey()),
  );
  const [checkinOpen, setCheckinOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [celebrationToken, setCelebrationToken] = useState(0);
  const [leaderboardBoard, setLeaderboardBoard] = useState<LeaderboardMode>('streak');
  const [remoteLeaderboard, setRemoteLeaderboard] = useState<RewardsLeaderboardSnapshot | null>(null);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);

  const signedIn = isSignedIn(auth);
  const userId = auth.profile?.userId ?? null;

  const refreshLeaderboard = useCallback(
    async (boardOverride?: LeaderboardMode) => {
      const todayKey = formatLocalDateKey();
      const board = boardOverride ?? leaderboardBoard;
      setLeaderboardLoading(true);
      try {
        const { leaderboard } = await cloudClient.fetchRewardsLeaderboard(todayKey, board, 10);
        setRemoteLeaderboard(leaderboard);
      } catch (err) {
        logIgnoredError('checkin-rewards:leaderboard', err);
      } finally {
        setLeaderboardLoading(false);
      }
    },
    [cloudClient, leaderboardBoard],
  );

  useEffect(() => {
    if (!checkinOpen) return;
    void refreshLeaderboard(leaderboardBoard);
  }, [checkinOpen, leaderboardBoard, signedIn, userId, refreshLeaderboard]);

  const leaderboard = useMemo(
    () =>
      buildLocalLeaderboardPreview(
        checkinState,
        checkinState.date || formatLocalDateKey(),
        leaderboardBoard,
        remoteLeaderboard && remoteLeaderboard.board === leaderboardBoard ? remoteLeaderboard : null,
      ),
    [checkinState, leaderboardBoard, remoteLeaderboard],
  );
  const leaderboardSource: 'cloud' | 'local' = remoteLeaderboard ? 'cloud' : 'local';

  useEffect(() => {
    let active = true;
    const todayKey = formatLocalDateKey();
    void loadCheckinState(todayKey).then((localState) => {
      if (active) setCheckinState(localState);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!signedIn || !userId) return;
    let active = true;
    const todayKey = formatLocalDateKey();
    void cloudClient
      .fetchRewardsState(todayKey)
      .then(async ({ state }) => {
        if (!active) return;
        setCheckinState(state);
        await saveCheckinState(state);
      })
      .catch((err) => logIgnoredError('checkin-rewards:fetch', err));
    return () => {
      active = false;
    };
  }, [signedIn, userId, cloudClient]);

  const handleCheckinToday = useCallback(async () => {
    const todayKey = formatLocalDateKey();
    const isEn = settingsRef.current.uiLocale === 'en';
    setBusyAction('checkin');
    try {
      const outcome = signedIn
        ? await cloudClient.recordRewardsEvent({ type: 'checkin', date: todayKey }).catch(() =>
            performLocalCheckin(todayKey),
          )
        : await performLocalCheckin(todayKey);

      setCheckinState(outcome.state);
      await saveCheckinState(outcome.state);

      if (!outcome.alreadyDone && outcome.pointsDelta > 0) {
        setCelebrationToken((k) => k + 1);
        void refreshLeaderboard();
        const milestoneText =
          outcome.milestoneDays && outcome.milestoneBonus > 0
            ? isEn
              ? ` (+${outcome.milestoneBonus} ${outcome.milestoneDays}d milestone!)`
              : `（含 ${outcome.milestoneDays} 天连胜奖励 +${outcome.milestoneBonus} 分！）`
            : '';
        toast.success(
          isEn
            ? `Checked in! ${outcome.state.streakDays}d streak · +${outcome.pointsDelta} pts${milestoneText}`
            : `打卡成功！连胜 ${outcome.state.streakDays} 天，获得 +${outcome.pointsDelta} 积分${milestoneText}`,
        );
      }
    } catch (err) {
      logIgnoredError('checkin-rewards:checkin', err);
      toast.error(isEn ? 'Could not complete check-in.' : '打卡失败，请稍后重试');
    } finally {
      setBusyAction(null);
    }
  }, [cloudClient, refreshLeaderboard, settingsRef, signedIn]);

  const handlePracticePoints = useCallback(
    async (score: number | null) => {
      const todayKey = formatLocalDateKey();
      const isEn = settingsRef.current.uiLocale === 'en';
      const prevSentences = checkinState.todaySentences;
      const prevCheckedIn = checkinState.checkedInToday;

      try {
        const localOutcome = await recordLocalPracticePoints(score, todayKey);
        setCheckinState(localOutcome.state);

        let finalOutcome = localOutcome;
        if (signedIn) {
          const remote = await cloudClient
            .recordRewardsEvent({ type: 'practice', date: todayKey, score })
            .catch(() => null);
          if (remote) {
            finalOutcome = remote;
            setCheckinState(remote.state);
            await saveCheckinState(remote.state);
          }
        }

        if (
          prevSentences < DAILY_GOAL_SENTENCES &&
          finalOutcome.state.todaySentences >= DAILY_GOAL_SENTENCES &&
          !finalOutcome.state.dailyGoalClaimed
        ) {
          toast.success(
            isEn
              ? 'Daily 5-sentence goal complete! Tap the Flame to claim +20 pts chest.'
              : '今日 5 句目标达成！点右上角火焰领取 +20 积分宝箱 ✨',
          );
        } else if (!prevCheckedIn && finalOutcome.state.checkedInToday && finalOutcome.pointsDelta > 0) {
          toast.success(
            isEn
              ? `Daily check-in lit! ${finalOutcome.state.streakDays}d streak · +${finalOutcome.pointsDelta} pts`
              : `自动完成今日打卡！连胜 ${finalOutcome.state.streakDays} 天，+${finalOutcome.pointsDelta} 积分`,
          );
        }
      } catch (err) {
        logIgnoredError('checkin-rewards:practice', err);
      }
    },
    [checkinState.checkedInToday, checkinState.todaySentences, cloudClient, settingsRef, signedIn],
  );

  const handleClaimGoalChest = useCallback(async () => {
    const todayKey = formatLocalDateKey();
    const isEn = settingsRef.current.uiLocale === 'en';
    setBusyAction('claim_goal');
    try {
      const outcome = signedIn
        ? await cloudClient.recordRewardsEvent({ type: 'claim_goal', date: todayKey }).catch(() =>
            claimLocalDailyGoalChest(todayKey),
          )
        : await claimLocalDailyGoalChest(todayKey);

      setCheckinState(outcome.state);
      await saveCheckinState(outcome.state);

      if (!outcome.alreadyDone && outcome.pointsDelta > 0) {
        setCelebrationToken((k) => k + 1);
        void refreshLeaderboard();
        toast.success(
          isEn
            ? `Goal chest opened! +${outcome.pointsDelta} points earned.`
            : `宝箱已开启！获得 +${outcome.pointsDelta} 积分奖励 🎉`,
        );
      }
    } catch (err) {
      logIgnoredError('checkin-rewards:claim-goal', err);
      toast.error(isEn ? 'Could not claim chest yet.' : '暂时无法领取宝箱，请稍后重试');
    } finally {
      setBusyAction(null);
    }
  }, [cloudClient, refreshLeaderboard, settingsRef, signedIn]);

  const handleRedeemReward = useCallback(
    async (rewardId: RewardItemId) => {
      const todayKey = formatLocalDateKey();
      const isEn = settingsRef.current.uiLocale === 'en';
      const requiresAccount = rewardId !== 'streak_freeze';

      if (requiresAccount && !signedIn) {
        setCheckinOpen(false);
        toast.info(
          isEn
            ? 'Sign in first so we can add the free Pro days to your account.'
            : '请先登录 Shadolo 账号，兑换后免费 Pro 时长将立即生效',
        );
        onRequestSignIn();
        return;
      }

      setBusyAction(`redeem:${rewardId}`);
      try {
        if (signedIn) {
          const res = await cloudClient.redeemPointsReward(rewardId, todayKey);
          setCheckinState(res.state);
          await saveCheckinState(res.state);
          if (res.entitlement) {
            onEntitlementUpdated(res.entitlement);
          }
          setCelebrationToken((k) => k + 1);
          toast.success(
            res.item.proDays > 0
              ? isEn
                ? `Redeemed! +${res.item.proDays} free Pro day${res.item.proDays > 1 ? 's' : ''} added.`
                : `兑换成功！已为账号增加 ${res.item.proDays} 天免费 Pro 时长 🎉`
              : isEn
                ? 'Streak Freeze equipped! Your next missed day is protected.'
                : '连卡保护冻卡已装备！下次漏练自动保住连胜 ❄️',
          );
          return;
        }

        // Offline local Streak Freeze redemption
        const localRes = await redeemLocalReward(rewardId, todayKey);
        if (!localRes.ok) {
          toast.error(
            localRes.reason === 'MAX_FREEZES_REACHED'
              ? isEn ? 'You already hold the max (2) Streak Freezes.' : '冻卡已达上限（最多 2 张）'
              : isEn ? 'Not enough points yet.' : '当前积分不足',
          );
          return;
        }
        setCheckinState(localRes.state);
        setCelebrationToken((k) => k + 1);
        toast.success(
          isEn
            ? 'Streak Freeze equipped locally!'
            : '连卡保护冻卡已装备！漏练 1 天自动保连胜 ❄️',
        );
      } catch (err) {
        toast.error(err instanceof Error ? err.message : isEn ? 'Redemption failed.' : '兑换失败，请稍后重试');
      } finally {
        setBusyAction(null);
      }
    },
    [cloudClient, onEntitlementUpdated, onRequestSignIn, settingsRef, signedIn],
  );

  return {
    checkinState,
    checkinOpen,
    setCheckinOpen,
    busyAction,
    celebrationToken,
    leaderboard,
    leaderboardBoard,
    setLeaderboardBoard,
    leaderboardLoading,
    leaderboardSource,
    refreshLeaderboard,
    handleCheckinToday,
    handlePracticePoints,
    handleClaimGoalChest,
    handleRedeemReward,
  };
}
