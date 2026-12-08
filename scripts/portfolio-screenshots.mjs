// Takes portfolio screenshots from a demo-mode dashboard (SAMPLE data only).
// Usage: start `vite --port 4180` with VITE_MOCK_MODE=true, then `node scripts/portfolio-screenshots.mjs`
import { chromium } from '@playwright/test';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto('http://127.0.0.1:4180/');
await page.getByRole('button', { name: /enter demo dashboard/i }).click();
for (const [name, file] of [
  ['Reports', 'reports'],
  ['Hospital directory', 'hospitals'],
  ['Overview', 'overview'],
]) {
  await page
    .locator('.sidebar nav')
    .getByRole('button', { name: new RegExp(name) })
    .click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `portfolio/${file}.png` });
}
await browser.close();
