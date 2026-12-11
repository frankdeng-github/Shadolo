import { describe, expect, it } from 'vitest';
import {
  applyClaimDailyGoalChest,
  applyManualCheckin,
  applyPointsRedemption,
  applyPracticeReward,
  buildCurrentWeekCalendar,
  buildLocalLeaderboardPreview,
  DAILY_CHECKIN_POINTS,
  DAILY_GOAL_BONUS_POINTS,
  DAILY_SPEAKING_CAP_POINTS,
  HIGH_SCORE_BONUS_POINTS,
  maskLeaderboardDisplayName,
  normalizeCheckinState,
  SPEAKING_BASE_POINTS,
  type RewardsLeaderboardSnapshot,
} from '../src/core/checkin-rewards';

describe('Daily check-in, dialogue points, leaderboard, and rewards redemption', () => {
  it('awards idempotent daily check-in points and streak milestone bonus on day 3', () => {
    const day1 = applyManualCheckin(undefined, '2026-12-09');
    expect(day1.pointsDelta).toBe(DAILY_CHECKIN_POINTS);
    expect(day1.state.streakDays).toBe(1);
    expect(day1.state.pointsBalance).toBe(10);

    // Repeating check-in on the same day is a no-op
    const day1Dup = applyManualCheckin(day1.state, '2026-12-09');
    expect(day1Dup.alreadyDone).toBe(true);
    expect(day1Dup.pointsDelta).toBe(0);

    const day2 = applyManualCheckin(day1.state, '2026-12-10');
    expect(day2.state.streakDays).toBe(2);
    expect(day2.pointsDelta).toBe(10);

    const day3 = applyManualCheckin(day2.state, '2026-12-11');
    expect(day3.state.streakDays).toBe(3);
    expect(day3.milestoneDays).toBe(3);
    expect(day3.milestoneBonus).toBe(15);
    expect(day3.pointsDelta).toBe(25);
    expect(day3.state.pointsBalance).toBe(45);
  });

  it('auto-checks in on first spoken sentence, awards high-score bonus, respects daily cap, and unlocks 5-sentence chest', () => {
    let cur = applyPracticeReward(undefined, 92, '2026-12-11');
    expect(cur.state.checkedInToday).toBe(true);
    expect(cur.state.streakDays).toBe(1);
    // 10 checkin + 5 base + 3 high-score bonus
    expect(cur.pointsDelta).toBe(DAILY_CHECKIN_POINTS + SPEAKING_BASE_POINTS + HIGH_SCORE_BONUS_POINTS);

    for (let i = 0; i < 4; i++) {
      cur = applyPracticeReward(cur.state, 70, '2026-12-11');
    }
    expect(cur.state.todaySentences).toBe(5);
    // 10 + 8 + 4*5 = 38 pts before goal chest
    expect(cur.state.pointsBalance).toBe(38);

    const chest = applyClaimDailyGoalChest(cur.state, '2026-12-11');
    expect(chest.pointsDelta).toBe(DAILY_GOAL_BONUS_POINTS);
    expect(chest.state.dailyGoalClaimed).toBe(true);
    expect(chest.state.pointsBalance).toBe(58);

    // Claiming chest twice yields 0
    const chestDup = applyClaimDailyGoalChest(chest.state, '2026-12-11');
    expect(chestDup.alreadyDone).toBe(true);
    expect(chestDup.pointsDelta).toBe(0);

    // Spamming many takes stops at DAILY_SPEAKING_CAP_POINTS
    let capped = chest.state;
    for (let i = 0; i < 30; i++) {
      capped = applyPracticeReward(capped, 95, '2026-12-11').state;
    }
    expect(capped.todaySpeakingPoints).toBe(DAILY_SPEAKING_CAP_POINTS);
  });

  it('redeems streak freeze and automatically preserves streak across one missed day', () => {
    // Accumulate >= 80 pts on Dec 9
    let state = applyManualCheckin(undefined, '2026-12-09').state;
    for (let i = 0; i < 10; i++) {
      state = applyPracticeReward(state, 90, '2026-12-09').state;
    }
    expect(state.pointsBalance).toBeGreaterThanOrEqual(80);

    const redeemed = applyPointsRedemption(state, 'streak_freeze', '2026-12-09');
    expect(redeemed.ok).toBe(true);
    if (!redeemed.ok) return;
    expect(redeemed.state.streakFreezes).toBe(1);

    // Skip Dec 10, return on Dec 11 -> freeze auto-consumed to keep streak alive!
    const norm = normalizeCheckinState(redeemed.state, '2026-12-11');
    expect(norm.freezeConsumed).toBe(true);
    expect(norm.state.streakFreezes).toBe(0);
    expect(norm.state.streakDays).toBe(1);
    expect(norm.state.frozenDates).toContain('2026-12-10');

    const week = buildCurrentWeekCalendar(norm.state, '2026-12-11');
    expect(week).toHaveLength(7);
    expect(week.find((d) => d.dateKey === '2026-12-09')?.status).toBe('done');
    expect(week.find((d) => d.dateKey === '2026-12-10')?.status).toBe('frozen');
    expect(week.find((d) => d.dateKey === '2026-12-11')?.status).toBe('today_pending');
  });

  it('blocks redemption when points are insufficient and deducts accurately when affordable', () => {
    const start = applyManualCheckin(undefined, '2026-12-11').state; // 10 pts
    const denied = applyPointsRedemption(start, 'pro_1d', '2026-12-11');
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.reason).toBe('INSUFFICIENT_POINTS');

    let rich = start;
    for (let i = 0; i < 7; i++) {
      rich = applyPracticeReward(rich, 90, '2026-12-11').state;
    }
    // 10 + 7*8 = 66 pts
    const ok = applyPointsRedemption(rich, 'pro_1d', '2026-12-11');
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.state.pointsBalance).toBe(6);
      expect(ok.item.proDays).toBe(1);
    }
  });

  it('masks learner emails safely and computes local / guest-merged leaderboard ranks', () => {
    expect(maskLeaderboardDisplayName('frank.lin@gmail.com', 'u1')).toBe('fr***in');
    expect(maskLeaderboardDisplayName('910441900@qq.com', 'u2')).toBe('91***00');
    expect(maskLeaderboardDisplayName('ab@x.com', 'u3')).toBe('a***');
    expect(maskLeaderboardDisplayName('alex@x.com', 'u4')).toBe('a**x');

    const local = applyPracticeReward(
      applyManualCheckin(undefined, '2026-12-10').state,
      90,
      '2026-12-11',
    ).state;
    // 2d streak, 28 pts total

    const remotePublic: RewardsLeaderboardSnapshot = {
      date: '2026-12-11',
      board: 'streak',
      checkedInTodayCount: 2,
      activeStreakersCount: 3,
      totalRankedCount: 3,
      myRank: null,
      myPercentile: null,
      myEntry: null,
      nextTarget: null,
      topEntries: [
        {
          rank: 1,
          displayName: 'al***ce',
          avatarSeed: 'AL',
          streakDays: 5,
          bestStreakDays: 5,
          totalPointsEarned: 140,
          checkedInToday: true,
          isCurrentUser: false,
        },
        {
          rank: 2,
          displayName: 'bo***ob',
          avatarSeed: 'BO',
          streakDays: 1,
          bestStreakDays: 2,
          totalPointsEarned: 20,
          checkedInToday: true,
          isCurrentUser: false,
        },
      ],
      updatedAtMs: Date.now(),
    };

    const preview = buildLocalLeaderboardPreview(local, '2026-12-11', 'streak', remotePublic);
    expect(preview.checkedInTodayCount).toBe(3);
    expect(preview.activeStreakersCount).toBe(4);
    expect(preview.myRank).toBe(2);
    expect(preview.myPercentile).toBe(50);
    expect(preview.nextTarget).toEqual({
      targetRank: 1,
      streakGap: 3,
      pointsGap: 113,
    });
  });
});
