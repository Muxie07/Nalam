/**
 * Real browser, real dashboard and relay, simulated microphone and FAKE Deepgram agent.
 * This is not a live voice session.
 */
import { expect, test } from '@playwright/test';
import { WebSocket } from 'ws';
import { MockVoiceAgentServer } from '../../mock/deepgram-voice-agent-server';
import { startWebVoiceHost } from '../../scripts/web-voice-host';
import type { WebVoiceSocket } from '../../supabase/functions/_shared/web-voice-core';
import { buildWebVoiceSettings } from '../../supabase/functions/_shared/web-voice-settings';
import { MemoryWebVoiceStore } from '../../supabase/functions/_shared/web-voice-store';

test.use({
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
});

test('browser voice demo: microphone, transcript, interruption, mute and end', async ({
  page,
  baseURL,
}) => {
  const agent = new MockVoiceAgentServer();
  const agentUrl = await agent.listen();
  const host = await startWebVoiceHost({
    port: 8790, // matches VITE_WEB_VOICE_URL in playwright.config.ts
    allowedOrigins: new Set([new URL(baseURL ?? '').origin]),
    dependencies: {
      authenticate: async () => 'e2e-user',
      connectAgent: () => new WebSocket(agentUrl, ['token', 'test']) as unknown as WebVoiceSocket,
      settings: () => buildWebVoiceSettings(),
      store: new MemoryWebVoiceStore(),
      activeUsers: new Set(),
      log: () => undefined,
    },
  });
  const outsideRequests: string[] = [];
  page.on('request', (request) => {
    if (/outbound-call|trial-outbound|functions\/v1|twilio/i.test(request.url()))
      outsideRequests.push(request.url());
  });
  try {
    await page.goto('/');
    await page.getByRole('button', { name: /enter demo dashboard/i }).click();
    const dashboardNotice = page.getByText('Demo mode is active.', { exact: false });
    await expect(dashboardNotice).toBeVisible();
    await page
      .locator('.sidebar nav')
      .getByRole('button', { name: /Voice demo/ })
      .click();
    await page
      .locator('.sidebar nav')
      .getByRole('button', { name: /Calls & campaigns/ })
      .click();
    const callsBefore = await page.getByTestId(/^open-report-/).count();
    await page
      .locator('.sidebar nav')
      .getByRole('button', { name: /Voice demo/ })
      .click();
    // Dashboard notices (for example phone-call failures) do not appear on the voice demo.
    await expect(dashboardNotice).toBeHidden();
    const state = page.getByTestId('web-voice-state');
    const start = page.getByRole('button', { name: 'Start conversation' });
    await expect(start).toBeDisabled();
    await page.getByRole('checkbox', { name: /I understand/ }).check();
    await start.click();
    await expect(state).toHaveText('Listening');
    await expect(page.getByText('This server has no database: nothing is saved.')).toBeVisible();

    // Real microphone frames from the browser reach the agent as 20 ms PCM16 chunks.
    await expect.poll(() => agent.audio.length).toBeGreaterThan(10);
    expect(agent.audio[0].length).toBe(640);

    agent.send({ type: 'ConversationText', role: 'assistant', content: 'வணக்கம்' });
    await expect(page.getByText('வணக்கம்', { exact: true })).toBeVisible();
    agent.sendAudio(Buffer.alloc(24_000 * 2 * 3)); // three seconds of agent audio
    await expect(state).toHaveText('NALAM speaking');
    agent.send({ type: 'UserStartedSpeaking' });
    await expect(state).toHaveText('Listening');

    await page.getByRole('button', { name: 'Mute' }).click();
    await expect(state).toHaveText('Muted');
    await page.waitForTimeout(300);
    const whileMuted = agent.audio.length;
    await page.waitForTimeout(300);
    expect(agent.audio.length).toBe(whileMuted);
    await page.getByRole('button', { name: 'Unmute' }).click();
    await expect.poll(() => agent.audio.length).toBeGreaterThan(whileMuted);

    agent.callFunction('u', 'flag_urgent', { reason: 'breathing difficulty' });
    await expect(page.getByRole('alert')).toContainText('108');

    await page.getByRole('button', { name: 'End call' }).click();
    await expect(state).toHaveText('Ended');
    await expect.poll(() => agent.openConnections).toBe(0);
    await expect(start).toBeEnabled();

    // The whole session used no phone-call or edge-function request, and added no call row.
    expect(outsideRequests).toEqual([]);
    await page
      .locator('.sidebar nav')
      .getByRole('button', { name: /Calls & campaigns/ })
      .click();
    await expect(dashboardNotice).toBeVisible();
    await expect(page.getByTestId(/^open-report-/)).toHaveCount(callsBefore);
  } finally {
    await host.close();
    await agent.close();
  }
});
