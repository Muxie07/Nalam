/**
 * Live-mode dashboard (signed in, real rows) with phone calling inactive. Supabase is faked in
 * the browser: nothing leaves the machine.
 */
import { expect, test } from '@playwright/test';

const dashboard = 'http://127.0.0.1:4176'; // second server in playwright.config.ts
const supabase = 'http://127.0.0.1:4177'; // never listens; every request is intercepted
const userId = 'ca0f6749-a68f-48d2-9f4a-a743c1535689';

test.use({ baseURL: dashboard });

test('signed-in campaigns are simulated and nothing reaches telephony', async ({ page }) => {
  const tables: Record<string, unknown[]> = {
    contacts: [
      {
        id: 'contact-1',
        name: 'E2E Caller',
        phone: '+919999999993',
        district: 'Thanjavur',
        preferred_language: 'ta',
        consent_to_call: true,
        is_sample: false,
      },
    ],
    calls: [
      {
        id: 'phone-record-1',
        contact_id: 'contact-1',
        contact_name: 'Earlier Phone Call',
        status: 'failed',
        outcome: null,
        consent_status: 'unknown',
        urgent: false,
        recording_sid: 'RE-test',
        started_at: '2026-01-01T05:00:00.000Z',
      },
    ],
  };
  const outside: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith(dashboard)) outside.push(`${request.method()} ${request.url()}`);
  });
  await page.route(`${supabase}/**`, async (route) => {
    const url = new URL(route.request().url());
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (url.pathname === '/auth/v1/token')
      return route.fulfill({
        headers,
        json: {
          access_token: 'e2e-access-token',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          refresh_token: 'e2e-refresh-token',
          user: { id: userId, email: 'operator@example.test', app_metadata: {} },
        },
      });
    return route.fulfill({ headers, json: tables[url.pathname.replace('/rest/v1/', '')] ?? [] });
  });

  await page.goto('/');
  await page.getByLabel('Email address').fill('operator@example.test');
  await page.getByLabel('Password').fill('e2e-test-password');
  await page.getByRole('button', { name: /Sign in/ }).click();

  const nav = page.locator('.sidebar nav');
  const placed = page.locator('.stat-card', { hasText: 'Calls placed' }).locator('.stat-value');
  await expect(placed).toHaveText('1');
  await expect(nav.getByRole('button', { name: /Voice test/ })).toHaveCount(0);

  await nav.getByRole('button', { name: /Calls & campaigns/ }).click();
  await expect(page.getByText('Simulation only — no phone calls are placed')).toBeVisible();
  await expect(page.getByText(/Calling hours/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Start campaign/ })).toHaveCount(0);
  await page.getByRole('button', { name: /Start mock batch/ }).click();
  await expect(page.getByRole('status')).toContainText('No phone calls were placed.');
  await expect(page.getByText('1 phone records · 1 simulations')).toBeVisible();

  // An earlier phone record does not fetch its recording from the provider.
  await page.getByTestId('open-report-phone-record-1').click();
  await expect(
    page.getByText('Phone recordings are not retrieved while phone calling is inactive.'),
  ).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/twilio|upgrade/i);

  // Simulations do not change telephone statistics.
  await nav.getByRole('button', { name: /Overview/ }).click();
  await expect(placed).toHaveText('1');

  await nav.getByRole('button', { name: /Calls & campaigns/ }).click();
  await page.getByRole('button', { name: 'Open Voice demo' }).click();
  await expect(page.getByRole('button', { name: 'Start conversation' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/twilio|upgrade/i);

  expect(outside.filter((entry) => /functions\/v1|twilio/i.test(entry))).toEqual([]);
  // The only write is the sign-in itself: simulations are not stored.
  expect(
    outside.filter((entry) => /^(POST|PATCH|PUT|DELETE) /.test(entry) && !entry.includes('/auth/')),
  ).toEqual([]);
});
