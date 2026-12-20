import { chromium } from 'playwright';
import { createApp } from '../api/app.js';
import { empty, apply, dateInIndia, shift, quoteCart } from '../api/rules.js';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const day = dateInIndia();
const initial = empty(),
  p = {
    name: 'KitKat',
    sku: '8901',
    lot: 'KIT01',
    expiry: shift(day, 132),
    quantity: 19000,
    unit: 'pc',
    cost: 15,
    price: 20,
    requestId: randomUUID(),
    verified: true,
  };
apply(initial, 'receive', p, { name: 'manager', role: 'manager' }, day);
const svc = await createApp({ initial, demo: true });
const srv = svc.app.listen(0, '127.0.0.1');
await once(srv, 'listening');
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.setDefaultTimeout(12000);
  await page.goto('http://127.0.0.1:' + srv.address().port);
  const click = async (name) => page.getByRole('button', { name, exact: true }).click();
  await click('Continue as staff');
  await page.getByText('Stock overview', { exact: true }).waitFor();
  await page.getByText('0.00 revenue', { exact: false }).first().waitFor();
  await page
    .getByRole('button', { name: /revenue/ })
    .first()
    .click();
  await click('Navigation');
  await click('Forecasts');
  await page.getByText('144 pc / day', { exact: true }).first().waitFor();
  await page.getByText('Planning scenario', { exact: true }).waitFor();
  const rate = page.getByLabel('Daily sales', { exact: true });
  await rate.fill('100');
  await page.getByText('5,800 pc left', { exact: true }).first().waitFor();
  await page.getByText('13,200 pc projected sales', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({
    path: (process.env.ARTIFACTS || 'test-output') + '/forecast-132.png',
    fullPage: true,
  });
  await rate.fill('150');
  await page.getByText('0 pc left', { exact: true }).first().waitFor();
  await rate.fill('0');
  await page.getByText('19,000 pc left', { exact: true }).first().waitFor();
  await click('Clear');
  await page.getByText('Planning scenario', { exact: true }).waitFor();
  assert.equal(await page.locator('.whatnumber').count(), 0);
  const untouched = await svc.db.read();
  assert.equal(untouched.events.length, 1);
  assert.equal(untouched.batches[0].qty, 19000);
  assert.deepEqual(errors, []);
  console.log(
    'PASS 360px browser, 132 selling days, scenario 0/100/150 pieces, no changes to stock or sales.'
  );
  const user = { name: 'staff', role: 'staff' };
  await svc.db.act(
    'receive',
    { ...p, quantity: 1, requestId: randomUUID(), lot: 'KIT02' },
    user,
    () => day
  );
  const snapshot = await svc.db.read();
  const items = snapshot.batches.map(({ id, sku, lot, expiry }) => ({
    sku,
    lot,
    expiry,
    batchId: id,
    quantity: 1,
  }));
  const { confirmation } = quoteCart(snapshot, items, day);
  await svc.db.act('cart', { requestId: randomUUID(), items, confirmation }, user, () => day);
  await page.reload();
  await page.getByText('Stock overview', { exact: true }).waitFor();
  await page.getByText('₹40.00 revenue', { exact: false }).first().waitFor();
  await page.getByText('View 2 sale lines').click();
  await page.getByText('Lot KIT02', { exact: true }).first().waitFor();
  await click('Navigation');
  await click('Reports');
  await page.getByText('1 checkout', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS One receipt with two sale lines counts as one checkout and ₹40.00 revenue.');
} finally {
  await browser?.close();
  srv.close();
  await svc.close();
}
