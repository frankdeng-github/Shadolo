import React, { useCallback, useReducer, useRef, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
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
import { PracticeStage } from './components/PracticeStage';
import { QueueView, VaultView } from './components/QueueAndVault';
import { SettingsView } from './components/SettingsView';
import { OnboardingFlow } from './components/OnboardingFlow';
import { PaywallDialog } from './components/PaywallDialog';
import { AccountBanner } from './components/AccountBanner';
import { MicSetupBanner, StudioHeader } from './components/StudioHeader';
import {
  applyVoicePresetToSettings,
  LOCALE_STEPS,
  LOOP_STEPS,
  openBuiltInGuide,
  openMicSetupPage,
  SPEED_STEPS,
  type MainTab,
} from './hooks/navigation';
import { useMicPermission, useStudioTheme } from './hooks/useMicPermission';
import { useCloudSync } from './hooks/useCloudSync';
import { useAudioControl } from './hooks/useAudioControl';
import { useVaultAndMistakes } from './hooks/useVaultAndMistakes';
import { useRecordingPipeline } from './hooks/useRecordingPipeline';
import { usePracticeAudio } from './hooks/usePracticeAudio';
import { usePayloadLoader } from './hooks/usePayloadLoader';
import { useSessionPersistence } from './hooks/useSessionPersistence';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';

export const App: React.FC = () => {
  const [tab, setTab] = useState<MainTab>('practice');
  const [vaultSubTab, setVaultSubTab] = useState<'words' | 'sentences'>('words');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [onboardingOverlayStep, setOnboardingOverlayStep] = useState<1 | 2 | null>(null);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [state, dispatch] = useReducer(sessionReducer, undefined, () =>
    createInitialSessionState(),
  );

  const stateRef = useRef(state);
  stateRef.current = state;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const scheduleCloudSyncRef = useRef<() => void>(() => {});

  const { micPermission, setMicPermission } = useMicPermission();
  useStudioTheme(settings.theme);

  const audioControl = useAudioControl(stateRef);
  const vault = useVaultAndMistakes({
    stateRef,
    settingsRef,
    audioControl,
    scheduleCloudSyncRef,
  });

  const openPaywall = useCallback(() => setPaywallOpen(true), []);
  const cloud = useCloudSync({
    settingsRef,
    onPulledData: vault.refreshVaultAndStats,
    onOpenPaywall: openPaywall,
  });
  scheduleCloudSyncRef.current = cloud.scheduleCloudSync;

  const recording = useRecordingPipeline({
    stateRef,
    settingsRef,
    dispatch,
    audioControl,
    setMicPermission,
    refreshVaultAndStats: vault.refreshVaultAndStats,
    scheduleCloudSyncRef,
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

  const currentUnit: ShadowUnit | undefined = state.units[state.currentIndex];
  const isCurrentBookmarked = Boolean(
    currentUnit && vault.savedCards.some((c) => c.id === currentUnit.id),
  );
  const showOnboarding =
    onboardingOverlayStep !== null ||
    (cloud.authLoaded && !cloud.authState.onboardingDismissed && !isSignedIn(cloud.authState));

  const handleUpdateSettingsFromPanel = (next: UserSettings) => {
    const prevPreset = settingsRef.current.chunkingPreset;
    updateSettingsPersisted(next);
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

  const handleCycleRate = () => {
    const idx = SPEED_STEPS.indexOf(settings.playbackRate);
    const nextRate = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length] ?? 1.0;
    updateSettingsPersisted({ ...settings, playbackRate: nextRate });
    if (currentUnit && isVideoSegmentAudio(currentUnit.audio) && currentUnit.audio.tabId > 0) {
      void chrome.runtime
        .sendMessage({
          type: 'SHADOLO_VIDEO_SET_RATE',
          tabId: currentUnit.audio.tabId,
          rate: nextRate,
        } satisfies RuntimeMessage)
        .catch((err) => logIgnoredError('app:video-set-rate', err));
    }
  };

  const handleToggleRewardSound = () => {
    const nextMode: UserSettings['rewardFeedbackMode'] =
      settingsRef.current.rewardFeedbackMode === 'full' ? 'visual' : 'full';
    if (nextMode !== 'full') audioControl.rewardSfxRef.current.stop();
    updateSettingsPersisted({ ...settingsRef.current, rewardFeedbackMode: nextMode });
  };

  return (
    <Tooltip.Provider delayDuration={400} skipDelayDuration={300}>
      <div className="flex h-[100dvh] w-full flex-col overflow-hidden">
        <Toaster
          position="top-center"
          offset={54}
          toastOptions={{
            style: {
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-strong)',
              fontSize: '12.5px',
            },
          }}
        />

        <PaywallDialog
          open={paywallOpen}
          onOpenChange={setPaywallOpen}
          locale={settings.uiLocale}
          auth={cloud.authState}
          savedCardCount={vault.savedCards.length}
          mistakeWordCount={vault.storageStats.mistakeWordCount}
          onRequestSignIn={() => {
            setSettingsOpen(false);
            setOnboardingOverlayStep(2);
          }}
          onEntitlementUpdated={(entitlement) => {
            void updateAuthState((cur) => ({ ...cur, entitlement }));
          }}
        />

        {showOnboarding ? (
          <OnboardingFlow
            settings={settings}
            micPermission={micPermission}
            initialStep={onboardingOverlayStep ?? 1}
            onUpdateSettings={updateSettingsPersisted}
            onOpenMicSetup={openMicSetupPage}
            onSignedIn={(nextAuth) => {
              cloud.setAuthState(nextAuth);
              setOnboardingOverlayStep(null);
              void cloud.runCloudSyncNow(true);
            }}
            onContinueOffline={() => setOnboardingOverlayStep(null)}
          />
        ) : settingsOpen ? (
          <SettingsView
            settings={settings}
            storageStats={vault.storageStats}
            asrLocalReady={audioControl.asrMode === 'local'}
            auth={cloud.authState}
            syncing={cloud.syncing}
            onOpenSignIn={() => {
              setSettingsOpen(false);
              setOnboardingOverlayStep(2);
            }}
            onOpenPaywall={openPaywall}
            onSyncNow={() => void cloud.runCloudSyncNow(false)}
            onSignOut={() => {
              void clearAuthSession().then(() => {
                toast(settings.uiLocale === 'en' ? 'Signed out.' : '已退出登录');
              });
            }}
            onUpdateSettings={handleUpdateSettingsFromPanel}
            onOpenGuide={openBuiltInGuide}
            onOpenMicSetup={openMicSetupPage}
            micPermission={micPermission}
            onClearTtsCache={vault.handleClearTtsCache}
            onBack={() => setSettingsOpen(false)}
          />
        ) : (
          <>
            <StudioHeader
              locale={settings.uiLocale}
              tab={tab}
              micPermission={micPermission}
              onSelectTab={setTab}
              onCycleLocale={() => {
                const idx = LOCALE_STEPS.indexOf(settings.uiLocale);
                const nextLocale = LOCALE_STEPS[(idx + 1) % LOCALE_STEPS.length] ?? 'bilingual';
                updateSettingsPersisted({ ...settings, uiLocale: nextLocale });
              }}
              onOpenMicSetup={openMicSetupPage}
              onOpenGuide={openBuiltInGuide}
              onOpenSettings={() => setSettingsOpen(true)}
            />

            <AccountBanner
              locale={settings.uiLocale}
              auth={cloud.authState}
              dismissed={bannerDismissed}
              onDismiss={() => setBannerDismissed(true)}
              onOpenPaywall={openPaywall}
            />

            <MicSetupBanner
              locale={settings.uiLocale}
              micPermission={micPermission}
              onOpenMicSetup={openMicSetupPage}
            />

            {tab === 'practice' && (
              <PracticeStage
                locale={settings.uiLocale}
                settings={settings}
                state={state}
                currentUnit={currentUnit}
                tracks={loader.tracks}
                activeTrackCode={loader.activeTrackCode}
                playbackRate={settings.playbackRate}
                sourceProgress={audioControl.sourceProgress}
                userProgress={audioControl.userProgress}
                isComparingPlayback={audioControl.comparingTrack}
                micLevel={recording.micLevel}
                recordingElapsedMs={recording.recordingElapsedMs}
                userRecordingPeaks={recording.latestRecording?.peaks ?? null}
                userRecordingDurationMs={recording.latestRecording?.durationMs ?? 0}
                asrMode={audioControl.asrMode}
                isBookmarked={isCurrentBookmarked}
                mistakeWordsMap={vault.mistakeWordsMap}
                lastAutoCapturedWords={recording.lastAutoCapturedWords}
                recentSessions={vault.recentSessions}
                resumingSessionId={persistence.resumingSessionId}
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
                  updateSettingsPersisted(
                    applyVoicePresetToSettings(settingsRef.current, model, voice),
                  );
                  if (stateRef.current.units.length > 0) {
                    void practiceAudio.playUnitAtIndex(stateRef.current.currentIndex);
                  }
                }}
                onToggleBlind={() => dispatch({ type: 'TOGGLE_BLIND' })}
                onToggleBookmark={() =>
                  void vault.handleToggleBookmark(
                    currentUnit,
                    isCurrentBookmarked,
                    recording.latestRecording,
                  )
                }
                onSpeakWord={(word, lang) => void vault.handleSpeakWord(word, lang)}
                onToggleMistakeWord={(word, lang, spoken) =>
                  void vault.handleToggleMistakeWord(word, lang, spoken)
                }
                onIgnoreMistakeWord={(word, lang) => void vault.handleIgnoreMistakeWord(word, lang)}
                onOpenMistakesTab={() => {
                  setVaultSubTab('words');
                  setTab('vault');
                }}
                onReplay={() => void practiceAudio.playUnitAtIndex(state.currentIndex)}
                onToggleRecord={recording.handleToggleRecord}
                onPlayOriginalOnly={() => void practiceAudio.playOriginalOnly()}
                onPlayUserOnly={() => void practiceAudio.playUserOnly()}
                onPlayCompareAB={() => void practiceAudio.playCompareAB()}
                onNext={handleNext}
                onJumpToUnit={(idx) => void practiceAudio.playUnitAtIndex(idx)}
                onSetMode={(mode: ShadowMode) => {
                  dispatch({ type: 'SET_MODE', mode });
                  updateSettingsPersisted({ ...settings, mode });
                }}
                onCycleRate={handleCycleRate}
                onCycleLoop={() => {
                  const idx = LOOP_STEPS.indexOf(state.loopTarget);
                  const nextLoop = LOOP_STEPS[(idx + 1) % LOOP_STEPS.length] ?? 1;
                  dispatch({ type: 'SET_LOOP', loopTarget: nextLoop });
                  updateSettingsPersisted({ ...settings, loopCount: nextLoop });
                }}
                onToggleAutoAdvance={(enabled) => {
                  dispatch({ type: 'SET_AUTO_ADVANCE', enabled });
                  updateSettingsPersisted({ ...settings, autoAdvance: enabled });
                }}
                onToggleRewardSound={handleToggleRewardSound}
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenGuide={openBuiltInGuide}
                onOpenMicSetup={openMicSetupPage}
              />
            )}

            {tab === 'queue' && (
              <QueueView
                locale={settings.uiLocale}
                units={state.units}
                currentIndex={state.currentIndex}
                scoresByIndex={state.scoresByIndex}
                onJumpTo={(idx) => {
                  setTab('practice');
                  void practiceAudio.playUnitAtIndex(idx);
                }}
              />
            )}

            {tab === 'vault' && (
              <VaultView
                locale={settings.uiLocale}
                initialSubTab={vaultSubTab}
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
          </>
        )}
      </div>
    </Tooltip.Provider>
  );
};
