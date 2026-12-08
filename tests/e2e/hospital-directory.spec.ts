/** Hospital directory page in demo mode (bundled research dataset, nothing saved). */
import { expect, test } from '@playwright/test';

test('operator browses the verified government hospital directory', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /enter demo dashboard/i }).click();
  await page
    .locator('.sidebar nav')
    .getByRole('button', { name: /Hospital directory/ })
    .click();

  await expect(page.getByRole('heading', { name: 'Hospital directory' })).toBeVisible();
  await expect(page.getByText('This list is not exhaustive', { exact: false })).toBeVisible();
  const table = page.getByTestId('directory-table');
  await expect(table.locator('tbody tr')).toHaveCount(197);

  await page.getByRole('textbox', { name: 'Search' }).fill('Anna Nagar');
  await page.getByRole('combobox', { name: 'Category' }).selectOption('C');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await table.getByRole('button', { name: 'Anna Nagar GH' }).click();

  const detail = page.getByRole('region', { name: 'Selected facility' });
  await expect(
    detail.getByRole('heading', { name: 'Government Peripheral Hospital, Anna Nagar' }),
  ).toBeVisible();
  await expect(detail.getByText('official (S1 (official GCC list))')).toBeVisible();
  // The demo operator is an administrator; verifying needs a note, and nothing is saved.
  await detail.getByRole('combobox', { name: 'Verification status' }).selectOption('needs_review');
  await detail.getByRole('button', { name: 'Save' }).click();
  await expect(detail.getByText('Updated in this demo only; nothing was saved.')).toBeVisible();
  await detail
    .getByRole('combobox', { name: 'Verification status' })
    .selectOption('verified_official');
  await expect(detail.getByRole('button', { name: 'Save' })).toBeDisabled();
  await detail.getByRole('textbox', { name: /Evidence/ }).fill('Checked against GCC list S1');
  await expect(detail.getByRole('button', { name: 'Save' })).toBeEnabled();

  await page.getByRole('textbox', { name: 'Search' }).fill('');
  await page.getByRole('combobox', { name: 'Category' }).selectOption('all');
  await page
    .getByRole('combobox', { name: 'Status', exact: true })
    .selectOption('ownership_secondary');
  await expect(
    table.getByRole('button', { name: 'Guindy Super Speciality Hospital' }),
  ).toBeVisible();
});
