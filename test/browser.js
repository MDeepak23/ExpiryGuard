import { chromium } from 'playwright';
import { createApp } from '../api/app.js';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import { shift, dateInIndia } from '../api/rules.js';
const path = process.env.ARTIFACTS || 'test-output';
mkdirSync(path, { recursive: true });
const app = await createApp({
  demo: true,
  uri: process.env.TEST_MONGO_URI,
  dbName: 'test_browser_' + randomUUID().replaceAll('-', ''),
  mlUrl: process.env.TEST_ML_URL,
});
const server = app.app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port;
let browser, page;
const errors = [];
const log = (msg) => console.log('PASS ' + msg);
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true,
  });
  page = await browser.newPage({
    viewport: { width: 1440, height: 1170 },
    locale: 'en-IN',
    acceptDownloads: true,
  });
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e);
  });
  page.setDefaultTimeout(10000);
  const click = async (name) => page.getByRole('button', { name, exact: true }).click();
  const field = (label) => page.getByLabel(label, { exact: true });
  const see = async (name) => page.getByText(name, { exact: true }).first().waitFor();
  const dialog = page.getByRole('dialog');
  const shut = async () => dialog.waitFor({ state: 'hidden' });
  const snapshot = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path + '/' + name + '.png', fullPage: true });
  };
  const next = async (name) => page.locator('nav').getByRole('button', { name }).click();
  await page.goto(base);
  await click('Continue as manager');
  await see('Stock overview');
  await page
    .getByText(process.env.TEST_ML_URL ? 'Forecast service' : 'Local forecast', { exact: true })
    .waitFor({ timeout: 60000 });
  await snapshot('dashboard');
  log('Manager sign-in and stock overview');
  await next('Forecasts');
  await see('40 pc at risk');
  await snapshot('forecasts');
  log('Demand allocated once across milk batches');
  await next('Inventory');
  await click('Review EG-107A');
  await click('5%');
  await see('Below cost. This discount is blocked.');
  await click('Close');
  await click('Review EG-106A');
  assert.equal(await dialog.getByText('Sell this lot').count(), 0);
  await click('Record waste');
  await click('Confirm write-off');
  await shut();
  await see('Write-off saved');
  log('Below-cost markdown rejected and expired lot written off');
  await click('Receive stock');
  const fill = async (k, v) => field(k).fill(v);
  await fill('SKU or barcode', 'OAT-20');
  await fill('Product name', 'Oat flour');
  await field('Unit').selectOption('kg');
  await fill('Lot code', 'LOT777');
  await fill('Expiry date', shift(dateInIndia(), 6));
  await fill('Quantity (kg)', '1.25');
  await fill('Cost per kg (₹)', '38');
  await fill('Price per kg (₹)', '50');
  await dialog.getByRole('checkbox').check();
  await click('Save batch');
  await shut();
  await see('LOT777');
  await click('Review LOT777');
  await click('10%');
  await click('Approve price');
  await shut();
  await see('Price change saved');
  await click('Checkout');
  await field('Product').selectOption('OAT-20');
  await fill('Quantity (kg)', '0.5');
  await click('Review sale');
  await dialog.getByText('₹22.50', { exact: true }).first().waitFor();
  await click('Confirm sale');
  await shut();
  await see('0.75 kg');
  log('Loose stock, manager markdown, quote confirmation and sale');
  await next('Orders');
  await click('New order');
  await field('Product').selectOption('OAT-20');
  await fill('Order quantity (kg)', '3');
  await click('Save order');
  await shut();
  const shipment = page.locator('.shipment').filter({ hasText: 'Oat flour' });
  await shipment.getByRole('button', { name: 'Receive' }).click();
  await fill('Lot code', 'LOT778');
  await fill('Expiry date', shift(dateInIndia(), 20));
  await fill('Cost per kg (₹)', '40');
  await fill('Price per kg (₹)', '52');
  await dialog.getByRole('checkbox').check();
  await click('Save batch');
  await shut();
  await next('Inventory');
  await see('LOT778');
  log('Plan and receive new order');
  await click('Checkout');
  await field('Product').selectOption('OAT-20');
  await fill('Quantity (kg)', '1');
  await click('Review sale');
  await dialog.getByText('Confirm sale', { exact: true }).waitFor();
  await dialog.getByText(/LOT777/).waitFor();
  await dialog.getByText(/LOT778/).waitFor();
  await click('Confirm sale');
  await shut();
  await see('2.75 kg');
  log('FEFO checkout spanning two verified lots');
  await next('Reports');
  await page
    .locator('td')
    .filter({ hasText: /^sale$/i })
    .first()
    .waitFor();
  for (const key of ['inventory', 'ledger', 'sales']) {
    const download = page.waitForEvent('download');
    await click(key + ' CSV');
    const f = await download;
    assert.ok(f.suggestedFilename().endsWith('.csv'));
    assert.equal(await f.failure(), null);
  }
  log('Three CSV downloads');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await see('Stock overview');
  await snapshot('phone-width');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await click('Navigation');
  await next('Alerts');
  await see('Expiry alerts');
  await click('Navigation');
  await click('Sign out');
  await click('Continue as staff');
  await see('Stock overview');
  await click('Navigation');
  await next('Inventory');
  await click('Review LOT778');
  assert.equal(await dialog.getByText('Approve price').count(), 0);
  await click('Close');
  log('390×844 browser layout, navigation and staff restrictions');
  if (process.env.DART_BIN) {
    const { stdout } = await promisify(execFile)(process.env.DART_BIN, ['tool/api_check.dart', base], {
      cwd: 'mobile',
      timeout: 45000,
    });
    console.log(stdout.trim());
    await click('Refresh');
    await page.getByText('Test flour', { exact: true }).waitFor();
    log('Refresh shows Dart client lot in React');
  }
  assert.deepEqual(errors, []);
  log('No uncaught page exceptions');
} catch (e) {
  if (page) {
    await page.screenshot({ path: path + '/failure.png', fullPage: true });
    console.error((await page.locator('body').innerText()).slice(-850));
  }
  throw e;
} finally {
  await browser?.close();
  server.close();
  await app.close();
}
