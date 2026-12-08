import { expect, test } from '@playwright/test';

test('operator imports contacts, starts a mock batch and opens an honest report', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: /enter demo dashboard/i }).click();
  await page
    .locator('.sidebar nav')
    .getByRole('button', { name: /Contacts/ })
    .click();
  await page.getByRole('button', { name: /import csv/i }).click();
  await page
    .getByLabel('Contact CSV')
    .fill(
      'name,phone,district,consent_to_call\nA. Lakshmi,+919999999991,Thanjavur,true\nM. Ravi,+919999999992,Salem,true',
    );
  await page.getByRole('button', { name: 'Import contacts' }).click();
  await expect(page.getByText('2 contacts imported into this local demo.')).toBeVisible();
  await page
    .locator('.sidebar nav')
    .getByRole('button', { name: /Calls & campaigns/ })
    .click();
  await expect(page.getByText('Simulation only — no phone calls are placed')).toBeVisible();
  await page.getByTestId('start-batch').click();
  await expect(page.getByText('Mock simulation').first()).toBeVisible();
  await page
    .getByTestId(/^open-report-/)
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'A. Lakshmi' })).toBeVisible();
  await expect(page.getByText('Recording unavailable')).toBeVisible();
  await expect(page.getByText(/No transcript or symptom details were generated/)).toBeVisible();
});
