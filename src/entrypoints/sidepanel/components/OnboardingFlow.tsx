import React, { useState } from 'react';
import type { CloudAuthState, CloudRuntimeConfig, ScoreResult, UserSettings } from '../../../core/types';
import { defaultCloudClient, type ShadoloCloudClient } from '../../../cloud/client';
import { OnboardingSampleStep } from './onboarding/OnboardingSampleStep';
import { OnboardingAuthStep } from './onboarding/OnboardingAuthStep';

export interface OnboardingFlowProps {
  settings: UserSettings;
  micPermission: 'checking' | 'granted' | 'prompt' | 'denied';
  initialStep?: 1 | 2;
  cloudClient?: ShadoloCloudClient;
  runtimeConfig?: CloudRuntimeConfig;
  onUpdateSettings: (next: UserSettings) => void;
  onOpenMicSetup: () => void;
  onSignedIn: (auth: CloudAuthState) => void;
  onContinueOffline: () => void;
}

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  settings,
  micPermission,
  initialStep = 1,
  cloudClient = defaultCloudClient,
  runtimeConfig,
  onUpdateSettings,
  onOpenMicSetup,
  onSignedIn,
  onContinueOffline,
}) => {
  const [step, setStep] = useState<1 | 2>(initialStep);
  const [sampleScore, setSampleScore] = useState<ScoreResult | null>(null);

  if (step === 1) {
    return (
      <OnboardingSampleStep
        settings={settings}
        micPermission={micPermission}
        sampleScore={sampleScore}
        onSampleScoreChange={setSampleScore}
        onUpdateSettings={onUpdateSettings}
        onOpenMicSetup={onOpenMicSetup}
        onContinue={() => setStep(2)}
      />
    );
  }

  return (
    <OnboardingAuthStep
      settings={settings}
      sampleScore={sampleScore}
      cloudClient={cloudClient}
      runtimeConfig={runtimeConfig}
      onUpdateSettings={onUpdateSettings}
      onBack={() => setStep(1)}
      onSignedIn={onSignedIn}
      onContinueOffline={onContinueOffline}
    />
  );
};
