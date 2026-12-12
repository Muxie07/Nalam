/**
 * The hospital list is the phone agent's data: it stays in the project but has no menu entry.
 * The agent's use of it is covered by tests/unit/hospital-finder.test.ts.
 */
import { expect, test } from '@playwright/test';

test('the menu has no hospital directory page', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /enter demo dashboard/i }).click();
  const nav = page.locator('.sidebar nav');
  await expect(nav.getByRole('button', { name: /Surveillance/ })).toBeVisible();
  await expect(nav.getByRole('button', { name: /Hospital directory/ })).toHaveCount(0);
});
