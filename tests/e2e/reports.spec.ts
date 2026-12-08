/** Reports page in demo mode: SAMPLE rows, colours, filters and the Excel download. */
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('operator filters the call reports and downloads them as Excel', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /enter demo dashboard/i }).click();
  await page
    .locator('.sidebar nav')
    .getByRole('button', { name: /Reports/ })
    .click();

  await expect(page.getByRole('heading', { name: 'Call reports' })).toBeVisible();
  await expect(page.getByText('SAMPLE data: demo mode')).toBeVisible();
  const sheet = page.getByTestId('reports-sheet');
  await expect(sheet.locator('tbody tr')).toHaveCount(4);
  await expect(sheet.locator('td.tone-green')).toHaveCount(1);
  await expect(sheet.locator('td.tone-orange')).toHaveCount(1);
  // Fever with an emergency and the emergency cells themselves: two rows, two cells each.
  await expect(sheet.locator('td.tone-red')).toHaveCount(4);
  await expect(sheet.getByText('Yes - possible dengue (staff only)')).toBeVisible();

  await page.getByRole('button', { name: 'Emergency', exact: true }).click();
  await expect(sheet.locator('tbody tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'All calls' }).click();
  await page.getByRole('searchbox', { name: 'Search reports' }).fill('Anna Nagar');
  await expect(sheet.locator('tbody tr')).toHaveCount(1);
  await sheet.getByRole('button', { name: 'View' }).click();
  await expect(
    page.getByText('sample transcript, not a real call', { exact: false }),
  ).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-excel').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^nalam-call-reports-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const bytes = readFileSync(await download.path());
  // An .xlsx file is a ZIP: it starts with "PK".
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
});
