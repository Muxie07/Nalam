/** The EN / தமிழ் switch translates the whole dashboard, including the Excel download. */
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('operator switches the dashboard to Tamil and back', async ({ page }) => {
  await page.goto('/');
  // The switch is on the sign-in page too.
  await page.getByRole('button', { name: 'தமிழ்' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ta');
  await page.getByRole('button', { name: /டெமோ டாஷ்போர்டைத் திற/ }).click();

  const nav = page.locator('.sidebar nav');
  await expect(page.getByRole('heading', { name: 'சமூக சுகாதாரக் கண்ணோட்டம்' })).toBeVisible();
  await expect(page.getByText('டெமோ நிலை இயக்கத்தில் உள்ளது.', { exact: false })).toBeVisible();
  await expect(page.getByText(/உறுதிசெய்யப்பட்ட நோய்ப் பரவல் அல்ல/)).toBeVisible();

  await nav.getByRole('button', { name: /அறிக்கைகள்/ }).click();
  await expect(page.getByRole('heading', { name: 'அழைப்பு அறிக்கைகள்' })).toBeVisible();
  const sheet = page.getByTestId('reports-sheet');
  await expect(sheet.getByRole('columnheader', { name: 'காய்ச்சல்' })).toBeVisible();
  await expect(sheet.getByText('ஆம் - டெங்கு சந்தேகம் (பணியாளருக்கு மட்டும்)')).toBeVisible();
  // Filters still work: they use the stored values, not the shown words.
  await page.getByRole('button', { name: 'அவசரம்', exact: true }).click();
  await expect(sheet.locator('tbody tr')).toHaveCount(2);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-excel').click(),
  ]);
  const workbook = readFileSync(await download.path()).toString('utf8');
  expect(workbook).toContain('அழைப்பு முடிவு');

  // The choice is remembered on this browser.
  await page.reload();
  await page.getByRole('button', { name: /டெமோ டாஷ்போர்டைத் திற/ }).click();
  await expect(nav.getByRole('button', { name: /அவசர வரிசை/ })).toBeVisible();

  await page.getByRole('button', { name: 'EN' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(nav.getByRole('button', { name: /Urgent queue/ })).toBeVisible();
});
