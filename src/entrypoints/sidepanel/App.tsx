import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { IconContext } from '@phosphor-icons/react';
import { Toaster, toast } from 'sonner';
import {
  DEFAULT_SETTINGS,
  isVideoSegmentAudio,
  type RuntimeMessage,
  type ShadowMode,
  type ShadowUnit,
  type UserSettings,
} from '../../core/types';
import { logIgnoredError } from '../../core/log';
import { clearAuthSession, isSignedIn, updateAuthState } from '../../cloud/auth';
import { createInitialSessionState, sessionReducer } from '../../core/session-machine';
import { saveSettings } from '../../storage/settings';
import {
  formatLocalDateKey,
  incrementTodayPracticeCount,
  loadDailyStats,
  type DailyPracticeStats,
} from '../../storage/daily-stats';
import { PracticeStage } from './components/PracticeStage';
import { QueueView, VaultView } from './components/QueueAndVault';
import { SettingsView } from './components/SettingsView';
import { OnboardingFlow } from './components/OnboardingFlow';
import { PaywallDialog } from './components/PaywallDialog';
import { CheckinDialog } from './components/CheckinDialog';
import { AccountBanner } from './components/AccountBanner';
import { MicSetupBanner, StudioHeader } from './components/StudioHeader';
import {
  applyVoicePresetToSettings,
  LOOP_STEPS,
  openBuiltInGuide,
  openMicSetupPage,
  SPEED_STEPS,
  type MainTab,
} from './hooks/navigation';
import { useMicPermission, useStudioTheme } from './hooks/useMicPermission';
import { useUiButtonSounds } from '../shared/useUiButtonSounds';
import { useCloudSync } from './hooks/useCloudSync';
import { useCheckinRewards } from './hooks/useCheckinRewards';
import { useAudioControl } from './hooks/useAudioControl';
import { DAILY_GOAL_SENTENCES } from '../../core/checkin-rewards';
import { useVaultAndMistakes } from './hooks/useVaultAndMistakes';
import { useRecordingPipeline } from './hooks/useRecordingPipeline';
import { usePracticeAudio } from './hooks/usePracticeAudio';
import { usePayloadLoader } from './hooks/usePayloadLoader';
import { useSessionPersistence } from './hooks/useSessionPersistence';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';

function useStudioController() {
  const [tab, setTab] = useState<MainTab>('practice');
  const [vaultSubTab, setVaultSubTab] = useState<'words' | 'sentences'>('words');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [onboardingOverlayStep, setOnboardingOverlayStep] = useState<1 | 2 | null>(null);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [dailyStats, setDailyStats] = useState<DailyPracticeStats>(() => ({
    date: formatLocalDateKey(),
    count: 0,
    streakDays: 0,
  }));
  const [state, dispatch] = useReducer(sessionReducer, undefined, () => createInitialSessionState());

  const stateRef = useRef(state);
  stateRef.current = state;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const scheduleCloudSyncRef = useRef<() => void>(() => {});

  const { micPermission, setMicPermission } = useMicPermission();
  useStudioTheme(settings.theme, settings.uiPalette);
  useUiButtonSounds(settings.uiSoundEffects, settings.rewardSoundVolume);

  useEffect(() => {
    void loadDailyStats().then(setDailyStats);
  }, []);

  const audio = useAudioControl(stateRef);
  const audioControl = audio.control;
  const vault = useVaultAndMistakes({ stateRef, settingsRef, audioControl, scheduleCloudSyncRef });
  const openPaywall = useCallback(() => setPaywallOpen(true), []);
  const cloud = useCloudSync({
    settingsRef,
    onPulledData: vault.refreshVaultAndStats,
    onOpenPaywall: openPaywall,
  });
  scheduleCloudSyncRef.current = cloud.scheduleCloudSync;

  const requestSignInFromOverlay = useCallback(() => {
    setSettingsOpen(false);
    setOnboardingOverlayStep(2);
  }, []);

  const checkin = useCheckinRewards({
    auth: cloud.authState,
    settingsRef,
    onEntitlementUpdated: (entitlement) => void updateAuthState((cur) => ({ ...cur, entitlement })),
    onRequestSignIn: requestSignInFromOverlay,
  });

  const handlePracticeRecorded = useCallback(
    (score: number | null) => {
      void incrementTodayPracticeCount().then(setDailyStats);
      void checkin.handlePracticePoints(score);
    },
    [checkin.handlePracticePoints],
  );

  const recording = useRecordingPipeline({
    stateRef,
    settingsRef,
    dispatch,
    audioControl,
    setMicPermission,
    refreshVaultAndStats: vault.refreshVaultAndStats,
    scheduleCloudSyncRef,
    onPracticeRecorded: handlePracticeRecorded,
  });
  const practiceAudio = usePracticeAudio({
    stateRef,
    settingsRef,
    dispatch,
    audioControl,
    latestRecordingRef: recording.latestRecordingRef,
    setMicLevel: recording.setMicLevel,
    setLastAutoCapturedWords: recording.setLastAutoCapturedWords,
    beginRecording: recording.beginRecording,
    finalizeRecording: recording.finalizeRecording,
    refreshVaultAndStats: vault.refreshVaultAndStats,
  });
  const loader = usePayloadLoader({
    stateRef,
    settingsRef,
    dispatch,
    audioControl,
    playUnitAtIndex: practiceAudio.playUnitAtIndex,
    setTab,
    setSettingsOpen,
  });
  const persistence = useSessionPersistence({
    state,
    stateRef,
    settingsRef,
    setSettings,
    dispatch,
    audioControl,
    loadIncomingPayload: loader.loadIncomingPayload,
    handleSourcePlaybackCompleted: practiceAudio.handleSourcePlaybackCompleted,
    beginRecording: recording.beginRecording,
    finalizeRecording: recording.finalizeRecording,
    schedulePttAutoCompare: practiceAudio.schedulePttAutoCompare,
    refreshVaultAndStats: vault.refreshVaultAndStats,
    refreshRecentSessionsOnly: vault.refreshRecentSessionsOnly,
    scheduleCloudSyncRef,
  });
  const { handleNext } = useKeyboardShortcuts({
    stateRef,
    settingsRef,
    dispatch,
    audioControl,
    settingsOpen,
    tab,
    beginRecording: recording.beginRecording,
    finalizeRecording: recording.finalizeRecording,
    handleToggleRecord: recording.handleToggleRecord,
    playUnitAtIndex: practiceAudio.playUnitAtIndex,
    playCompareAB: practiceAudio.playCompareAB,
    schedulePttAutoCompare: practiceAudio.schedulePttAutoCompare,
  });

  const updateSettingsPersisted = useCallback((next: UserSettings) => {
    settingsRef.current = next;
    setSettings(next);
    void saveSettings(next);
  }, []);

  return {
    tab, setTab, vaultSubTab, setVaultSubTab, settingsOpen, setSettingsOpen,
    settings, settingsRef, state, stateRef, dispatch, dailyStats,
    onboardingOverlayStep, setOnboardingOverlayStep,
    paywallOpen, setPaywallOpen, openPaywall, bannerDismissed, setBannerDismissed,
    micPermission, audio, audioControl, vault, cloud, checkin, recording, practiceAudio,
    loader, persistence, handleNext, updateSettingsPersisted,
  };
}

type StudioController = ReturnType<typeof useStudioController>;

const PracticeTabPane: React.FC<{ ctrl: StudioController; currentUnit: ShadowUnit | undefined; isCurrentBookmarked: boolean }> = ({
  ctrl,
  currentUnit,
  isCurrentBookmarked,
}) => {
  const { settings, settingsRef, state, stateRef, dispatch, audio, audioControl, vault, recording, practiceAudio, loader, persistence } = ctrl;

  const handleCycleRate = () => {
    const idx = SPEED_STEPS.indexOf(settings.playbackRate);
    const nextRate = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length] ?? 1.0;
    ctrl.updateSettingsPersisted({ ...settings, playbackRate: nextRate });
    if (currentUnit && isVideoSegmentAudio(currentUnit.audio) && currentUnit.audio.tabId > 0) {
      void chrome.runtime
        .sendMessage({ type: 'SHADOLO_VIDEO_SET_RATE', tabId: currentUnit.audio.tabId, rate: nextRate } satisfies RuntimeMessage)
        .catch((err) => logIgnoredError('app:video-set-rate', err));
    }
  };

  const handleToggleRewardSound = () => {
    const nextMode: UserSettings['rewardFeedbackMode'] =
      settingsRef.current.rewardFeedbackMode === 'full' ? 'visual' : 'full';
    if (nextMode !== 'full') audioControl.rewardSfxRef.current.stop();
    ctrl.updateSettingsPersisted({ ...settingsRef.current, rewardFeedbackMode: nextMode });
  };

  return (
    <PracticeStage
      locale={settings.uiLocale}
      settings={settings}
      state={state}
      currentUnit={currentUnit}
      tracks={loader.tracks}
      activeTrackCode={loader.activeTrackCode}
      playbackRate={settings.playbackRate}
      sourceProgress={audio.sourceProgress}
      userProgress={audio.userProgress}
      isComparingPlayback={audio.comparingTrack}
      micLevel={recording.micLevel}
      recordingElapsedMs={recording.recordingElapsedMs}
      userRecordingPeaks={recording.latestRecording?.peaks ?? null}
      userRecordingDurationMs={recording.latestRecording?.durationMs ?? 0}
      asrMode={audio.asrMode}
      isBookmarked={isCurrentBookmarked}
      mistakeWordsMap={vault.mistakeWordsMap}
      lastAutoCapturedWords={recording.lastAutoCapturedWords}
      recentSessions={vault.recentSessions}
      resumingSessionId={persistence.resumingSessionId}
      isCapturing={loader.isCapturing}
      captureError={loader.captureError}
      checkinState={ctrl.checkin.checkinState}
      onOpenCheckin={() => ctrl.checkin.setCheckinOpen(true)}
      onResumeSession={(record) => void persistence.handleResumeSession(record)}
      onDeleteRecentSession={(id) => void vault.handleDeleteRecentSession(id)}
      onCaptureActiveTab={() => void loader.handleCaptureActiveTab()}
      onStartQuickText={(text) => {
        void loader.loadIncomingPayload({
          sourceKind: 'selection',
          sourceUrl: 'shadolo://scratchpad',
          sourceTitle: 'Quick Scratchpad',
          tabId: -1,
          rawText: text,
        });
      }}
      onSelectTrack={(trackKey) => void loader.handleSelectVideoTrack(trackKey)}
      onSelectVoicePreset={(model, voice) => {
        ctrl.updateSettingsPersisted(applyVoicePresetToSettings(settingsRef.current, model, voice));
        if (stateRef.current.units.length > 0) void practiceAudio.playUnitAtIndex(stateRef.current.currentIndex);
      }}
      onToggleBlind={() => dispatch({ type: 'TOGGLE_BLIND' })}
      onToggleBookmark={() => void vault.handleToggleBookmark(currentUnit, isCurrentBookmarked, recording.latestRecording)}
      onSpeakWord={(word, lang) => void vault.handleSpeakWord(word, lang)}
      onToggleMistakeWord={(word, lang, spoken) => void vault.handleToggleMistakeWord(word, lang, spoken)}
      onIgnoreMistakeWord={(word, lang) => void vault.handleIgnoreMistakeWord(word, lang)}
      onOpenMistakesTab={() => {
        ctrl.setVaultSubTab('words');
        ctrl.setTab('vault');
      }}
      onReplay={() => void practiceAudio.playUnitAtIndex(state.currentIndex)}
      onToggleRecord={recording.handleToggleRecord}
      onPlayOriginalOnly={() => void practiceAudio.playOriginalOnly()}
      onPlayUserOnly={() => void practiceAudio.playUserOnly()}
      onPlayCompareAB={() => void practiceAudio.playCompareAB()}
      onNext={ctrl.handleNext}
      onJumpToUnit={(idx) => void practiceAudio.playUnitAtIndex(idx)}
      onSetMode={(mode: ShadowMode) => {
        dispatch({ type: 'SET_MODE', mode });
        ctrl.updateSettingsPersisted({ ...settings, mode });
      }}
      onCycleRate={handleCycleRate}
      onCycleLoop={() => {
        const idx = LOOP_STEPS.indexOf(state.loopTarget);
        const nextLoop = LOOP_STEPS[(idx + 1) % LOOP_STEPS.length] ?? 1;
        dispatch({ type: 'SET_LOOP', loopTarget: nextLoop });
        ctrl.updateSettingsPersisted({ ...settings, loopCount: nextLoop });
      }}
      onToggleAutoAdvance={(enabled) => {
        dispatch({ type: 'SET_AUTO_ADVANCE', enabled });
        ctrl.updateSettingsPersisted({ ...settings, autoAdvance: enabled });
      }}
      onToggleRewardSound={handleToggleRewardSound}
      onOpenSettings={() => ctrl.setSettingsOpen(true)}
      onOpenGuide={openBuiltInGuide}
      onOpenMicSetup={openMicSetupPage}
    />
  );
};

const StudioWorkspaceShell: React.FC<{ ctrl: StudioController; currentUnit: ShadowUnit | undefined; isCurrentBookmarked: boolean }> = ({
  ctrl,
  currentUnit,
  isCurrentBookmarked,
}) => {
  const { settings, state, cloud, checkin, vault, practiceAudio, loader } = ctrl;
  const effectiveDailyCount = Math.max(ctrl.dailyStats.count, checkin.checkinState.todaySentences);
  const effectiveStreak = Math.max(ctrl.dailyStats.streakDays, checkin.checkinState.streakDays);
  const hasClaimableReward =
    checkin.checkinState.todaySentences >= DAILY_GOAL_SENTENCES &&
    !checkin.checkinState.dailyGoalClaimed;
  return (
    <>
      <StudioHeader
        locale={settings.uiLocale}
        tab={ctrl.tab}
        micPermission={ctrl.micPermission}
        currentIndex={state.currentIndex}
        totalUnits={state.units.length}
        dailyCount={effectiveDailyCount}
        streakDays={effectiveStreak}
        pointsBalance={checkin.checkinState.pointsBalance}
        checkedInToday={checkin.checkinState.checkedInToday}
        hasClaimableReward={hasClaimableReward}
        comboStreak={state.comboStreak}
        onSelectTab={ctrl.setTab}
        onExitSession={loader.handleExitSession}
        onOpenCheckin={() => checkin.setCheckinOpen(true)}
        onOpenSettings={() => ctrl.setSettingsOpen(true)}
      />
      <AccountBanner
        locale={settings.uiLocale}
        auth={cloud.authState}
        runtimeConfig={cloud.runtimeConfig}
        dismissed={ctrl.bannerDismissed}
        onDismiss={() => ctrl.setBannerDismissed(true)}
        onOpenPaywall={ctrl.openPaywall}
      />
      <MicSetupBanner locale={settings.uiLocale} micPermission={ctrl.micPermission} onOpenMicSetup={openMicSetupPage} />
      {ctrl.tab === 'queue' && (
        <QueueView
          locale={settings.uiLocale}
          units={state.units}
          currentIndex={state.currentIndex}
          scoresByIndex={state.scoresByIndex}
          onJumpTo={(idx) => {
            ctrl.setTab('practice');
            void practiceAudio.playUnitAtIndex(idx);
          }}
        />
      )}
      {ctrl.tab === 'vault' && (
        <VaultView
          locale={settings.uiLocale}
          initialSubTab={ctrl.vaultSubTab}
          cards={vault.savedCards}
          mistakes={vault.mistakeWords}
          recordingBytes={vault.storageStats.recordingBytes}
          onPlayCard={vault.handlePlaySavedCard}
          onPracticeCard={(card) => loader.handleDrillVaultCards([card])}
          onDeleteCard={vault.handleDeleteSavedCard}
          onDrillAll={loader.handleDrillVaultCards}
          onSpeakWord={(word, lang) => void vault.handleSpeakWord(word, lang)}
          onDrillMistakes={loader.handleDrillMistakes}
          onSetMistakeStatus={vault.handleSetMistakeStatus}
          onDeleteMistake={vault.handleDeleteMistake}
          onExportMistakesTsv={(entries) => void vault.handleExportMistakesTsv(entries)}
        />
      )}
      {ctrl.tab === 'practice' && (
        <PracticeTabPane ctrl={ctrl} currentUnit={currentUnit} isCurrentBookmarked={isCurrentBookmarked} />
      )}
    </>
  );
};

export const App: React.FC = () => {
  const ctrl = useStudioController();
  const { settings, settingsRef, state, stateRef, cloud, vault, loader } = ctrl;
  const currentUnit: ShadowUnit | undefined = state.units[state.currentIndex];
  const isCurrentBookmarked = Boolean(currentUnit && vault.savedCards.some((c) => c.id === currentUnit.id));
  const showOnboarding =
    ctrl.onboardingOverlayStep !== null ||
    (cloud.authLoaded && !cloud.authState.onboardingDismissed && !isSignedIn(cloud.authState));

  const handleUpdateSettingsFromPanel = (next: UserSettings) => {
    const prevPreset = settingsRef.current.chunkingPreset;
    ctrl.updateSettingsPersisted(next);
    if (next.chunkingPreset !== prevPreset && loader.lastPayloadRef.current) {
      const cur = stateRef.current.units[stateRef.current.currentIndex];
      const resumeAtMs = cur && isVideoSegmentAudio(cur.audio) ? cur.audio.startMs : undefined;
      void loader.loadIncomingPayload(loader.lastPayloadRef.current, {
        keepSettingsOpen: true,
        autoPlay: false,
        resumeAtMs,
        chunkingPreset: next.chunkingPreset,
      });
    }
  };

  return (
    <IconContext.Provider value={{ weight: 'duotone' }}>
      <Tooltip.Provider delayDuration={380} skipDelayDuration={280}>
        <div className="flex h-[100dvh] w-full flex-col overflow-hidden">
          <Toaster
            position="top-center"
            offset={{ top: 56 }}
            mobileOffset={{ top: 56 }}
            toastOptions={{
              style: {
                background: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '16px',
                boxShadow: 'var(--shadow-pop)',
                fontSize: '12.5px',
                fontWeight: 500,
              },
            }}
          />
        <PaywallDialog
          open={ctrl.paywallOpen && cloud.runtimeConfig.billingEnabled}
          onOpenChange={ctrl.setPaywallOpen}
          locale={settings.uiLocale}
          auth={cloud.authState}
          savedCardCount={vault.savedCards.length}
          mistakeWordCount={vault.storageStats.mistakeWordCount}
          onRequestSignIn={() => {
            ctrl.setSettingsOpen(false);
            ctrl.setOnboardingOverlayStep(2);
          }}
          onEntitlementUpdated={(entitlement) => void updateAuthState((cur) => ({ ...cur, entitlement }))}
        />
        <CheckinDialog
          open={ctrl.checkin.checkinOpen}
          onOpenChange={ctrl.checkin.setCheckinOpen}
          locale={settings.uiLocale}
          auth={cloud.authState}
          state={ctrl.checkin.checkinState}
          leaderboard={ctrl.checkin.leaderboard}
          leaderboardBoard={ctrl.checkin.leaderboardBoard}
          leaderboardLoading={ctrl.checkin.leaderboardLoading}
          leaderboardSource={ctrl.checkin.leaderboardSource}
          busyAction={ctrl.checkin.busyAction}
          celebrationToken={ctrl.checkin.celebrationToken}
          onChangeLeaderboardBoard={ctrl.checkin.setLeaderboardBoard}
          onRefreshLeaderboard={() => void ctrl.checkin.refreshLeaderboard()}
          onRequestSignIn={() => {
            ctrl.setSettingsOpen(false);
            ctrl.setOnboardingOverlayStep(2);
          }}
          onCheckinToday={() => void ctrl.checkin.handleCheckinToday()}
          onClaimGoalChest={() => void ctrl.checkin.handleClaimGoalChest()}
          onRedeemReward={(rewardId) => void ctrl.checkin.handleRedeemReward(rewardId)}
        />
        {showOnboarding ? (
          <OnboardingFlow
            settings={settings}
            micPermission={ctrl.micPermission}
            initialStep={ctrl.onboardingOverlayStep ?? 1}
            runtimeConfig={cloud.runtimeConfig}
            onUpdateSettings={ctrl.updateSettingsPersisted}
            onOpenMicSetup={openMicSetupPage}
            onSignedIn={(nextAuth) => {
              cloud.setAuthState(nextAuth);
              ctrl.setOnboardingOverlayStep(null);
              void cloud.runCloudSyncNow(true);
            }}
            onContinueOffline={() => ctrl.setOnboardingOverlayStep(null)}
          />
        ) : ctrl.settingsOpen ? (
          <SettingsView
            settings={settings}
            storageStats={vault.storageStats}
            asrLocalReady={ctrl.audio.asrMode === 'local'}
            auth={cloud.authState}
            runtimeConfig={cloud.runtimeConfig}
            syncing={cloud.syncing}
            onOpenSignIn={() => {
              ctrl.setSettingsOpen(false);
              ctrl.setOnboardingOverlayStep(2);
            }}
            onOpenPaywall={ctrl.openPaywall}
            onSyncNow={() => void cloud.runCloudSyncNow(false)}
            onSignOut={() => {
              void clearAuthSession().then(() => {
                toast(settings.uiLocale === 'en' ? 'Signed out.' : '已退出登录');
              });
            }}
            onUpdateSettings={handleUpdateSettingsFromPanel}
            onOpenGuide={openBuiltInGuide}
            onOpenMicSetup={openMicSetupPage}
            micPermission={ctrl.micPermission}
            onClearTtsCache={vault.handleClearTtsCache}
            onBack={() => ctrl.setSettingsOpen(false)}
          />
        ) : (
          <StudioWorkspaceShell ctrl={ctrl} currentUnit={currentUnit} isCurrentBookmarked={isCurrentBookmarked} />
        )}
        </div>
      </Tooltip.Provider>
    </IconContext.Provider>
  );
};
