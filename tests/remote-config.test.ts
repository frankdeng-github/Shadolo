// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CLOUD_RUNTIME_CONFIG,
  type CloudAuthState,
  type CloudRuntimeConfig,
} from '../src/core/types';
import {
  loadAuthState,
  loadRuntimeConfigSync,
  saveAuthState,
} from '../src/cloud/auth';
import { onCloudQuotaBlocked, ShadoloCloudClient } from '../src/cloud/client';
import { AccountBanner, AccountSettingsCard } from '../src/entrypoints/sidepanel/components/AccountBanner';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeSignedInAuth(plan: 'free' | 'trial' = 'free'): CloudAuthState {
  return {
    accessToken: 'test-access-token',
    refreshToken: 'test-refresh-token',
    profile: {
      userId: 'user-1',
      email: 'learner@example.com',
      onboardingCompleted: true,
      preferredSource: 'youtube',
    },
    entitlement: {
      userId: 'user-1',
      plan,
      trialEligible: false,
      trialStartedAt: null,
      trialEndsAt: null,
      proExpiresAt: null,
      ttsCharsUsed: 1000,
      ttsCharsLimit: plan === 'free' ? 0 : 20000,
      asrSecondsUsed: 60,
      asrSecondsLimit: plan === 'free' ? 0 : 3600,
      quotaPeriodStart: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    installFingerprint: 'fp-1',
    lastSyncAtMs: Date.now(),
    onboardingDismissed: true,
  };
}

describe('Remote Runtime Config & Dynamic Billing UI', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('fetches /v1/config, persists it locally, and clears session when backend returns ACCOUNT_DISABLED', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/v1/config')) {
        return new Response(
          JSON.stringify({
            ok: true,
            config: {
              billingEnabled: false,
              cloudSpeechEnabled: true,
              freeApiFirst: true,
              freeTtsCharsLimit: 80000,
              freeAsrSecondsLimit: 9000,
              noticeBanner: '公测免费中',
              updatedAt: '2026-12-11T10:00:00.000Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/v1/me')) {
        return new Response(
          JSON.stringify({ error: 'ACCOUNT_DISABLED', message: '该账号已被停用。' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;

    const client = new ShadoloCloudClient({ baseUrl: 'https://api.example.com', fetchImpl: fetchMock });
    const cfg = await client.fetchRuntimeConfig();
    expect(cfg.billingEnabled).toBe(false);
    expect(cfg.freeTtsCharsLimit).toBe(80000);
    expect(cfg.noticeBanner).toBe('公测免费中');
    expect(loadRuntimeConfigSync().freeTtsCharsLimit).toBe(80000);

    await saveAuthState(makeSignedInAuth('free'));
    const blockedEvents: string[] = [];
    const unsub = onCloudQuotaBlocked((e) => blockedEvents.push(e.code));
    await expect(client.fetchMe()).rejects.toThrow('该账号已被停用');
    unsub();

    expect(blockedEvents).toContain('ACCOUNT_DISABLED');
    const afterAuth = await loadAuthState();
    expect(afterAuth.accessToken).toBeNull();
  });

  it('hides upgrade buttons & paywall prompts when billingEnabled=false and restores them when billingEnabled=true', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const auth = makeSignedInAuth('free');
    const freeCfg: CloudRuntimeConfig = {
      ...DEFAULT_CLOUD_RUNTIME_CONFIG,
      billingEnabled: false,
      freeTtsCharsLimit: 50000,
      freeAsrSecondsLimit: 7200,
      noticeBanner: '免费开放体验中',
    };
    const paidCfg: CloudRuntimeConfig = {
      ...freeCfg,
      billingEnabled: true,
      noticeBanner: '',
    };

    // Free open-beta mode: hides upgrade CTA, shows Free Beta badge & remote notice banner
    await act(async () => {
      root.render(
        React.createElement(
          React.Fragment,
          null,
          React.createElement(AccountBanner, {
            locale: 'zh',
            auth,
            runtimeConfig: freeCfg,
            dismissed: false,
            onDismiss: () => {},
            onOpenPaywall: () => {},
          }),
          React.createElement(AccountSettingsCard, {
            locale: 'zh',
            auth,
            runtimeConfig: freeCfg,
            syncing: false,
            onOpenSignIn: () => {},
            onOpenPaywall: () => {},
            onSyncNow: () => {},
            onSignOut: () => {},
          }),
        ),
      );
    });

    expect(container.textContent).toContain('免费开放体验中');
    expect(container.textContent).toContain('公测免费');
    expect(container.textContent).not.toContain('升级 Pro');
    expect(container.textContent).not.toContain('兑换码');

    // Switch remote flag to billingEnabled=true -> upgrade CTA & free-mode warning reappear seamlessly
    await act(async () => {
      root.render(
        React.createElement(
          React.Fragment,
          null,
          React.createElement(AccountBanner, {
            locale: 'zh',
            auth,
            runtimeConfig: paidCfg,
            dismissed: false,
            onDismiss: () => {},
            onOpenPaywall: () => {},
          }),
          React.createElement(AccountSettingsCard, {
            locale: 'zh',
            auth,
            runtimeConfig: paidCfg,
            syncing: false,
            onOpenSignIn: () => {},
            onOpenPaywall: () => {},
            onSyncNow: () => {},
            onSignOut: () => {},
          }),
        ),
      );
    });

    expect(container.textContent).toContain('升级 Pro / 兑换码');
    expect(container.textContent).toContain('试用已结束');

    await act(async () => {
      root.unmount();
    });
  });
});
