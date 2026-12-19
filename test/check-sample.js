// Optional, read-only browser check of the sample entered through the Android app.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = 'http://127.0.0.1:3030';
const expected = process.argv.includes('--received') ? '1.25 kg' : '0.75 kg';
const { demo } = await (await fetch(url + '/api/health', { redirect: 'error' })).json();
assert.equal(demo, true, 'Only run against a local demo.');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  headless: true,
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 970 } });
  page.setDefaultTimeout(12500);
  await page.goto(url);
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await click('Continue as manager');
  await page.getByText('Stock overview', { exact: true }).waitFor();
  await page.locator('nav').getByRole('button', { name: 'Inventory' }).click();
  await page.getByLabel('Find inventory').fill('EG271');
  const row = page.locator('tr').filter({ has: page.getByText('EG271', { exact: true }) });
  await row.waitFor();
  const cells = await row.locator('td').allInnerTexts();
  assert.match(cells[0], /EGDEMO01/);
  assert.equal(cells[1], 'EG271');
  assert.equal(cells[2], expected);
  assert.equal(cells[3], '31 Dec 2028');
  assert.equal(cells[5], '₹50.00');
  console.log('PASS  Manager inventory | ' + cells.slice(0, 6).join(' | ').replace(/\s+/g, ' '));
  await click('Sign out');
} finally {
  await browser.close();
}
