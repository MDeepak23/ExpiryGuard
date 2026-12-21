import { chromium } from 'playwright';
import { createApp } from '../api/app.js';
import { apply, empty, quote } from '../api/rules.js';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const day = '2026-12-20',
  initial = empty();
const manager = { name: 'manager', role: 'manager' };
apply(
  initial,
  'receive',
  {
    name: 'Dairy milk',
    sku: 'DAIRY123',
    lot: 'B001',
    expiry: '2026-12-23',
    unit: 'pc',
    quantity: 32,
    price: 25,
    cost: 20,
    verified: true,
    requestId: randomUUID(),
  },
  manager,
  '2026-12-19'
);
const line = { sku: 'DAIRY123', batchId: initial.batches[0].id, quantity: 7 };
apply(
  initial,
  'sale',
  { ...line, confirmation: quote(initial, line, '2026-12-19').confirmation, requestId: randomUUID() },
  manager,
  '2026-12-19'
);
const service = await createApp({
  initial,
  demo: true,
  today: () => day,
  mlUrl: process.env.TEST_ML_URL,
});
const server = service.app.listen(0, '127.0.0.1');
await once(server, 'listening');
let browser, page;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  page = await browser.newPage({ viewport: { width: 1400, height: 1130 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(6200);
  await page.goto('http://127.0.0.1:' + server.address().port);
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  const dialog = page.getByRole('dialog');
  const see = (t) => dialog.getByText(t, { exact: true }).first().waitFor();
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth));
    await dialog.screenshot({
      path: (process.env.ARTIFACTS || 'test-output') + '/' + name + '.png',
      animations: 'disabled',
    });
  };
  await click('Continue as manager');
  await click('Inventory');
  await click('Review B001');
  await see('7 pc sold');
  await see('4 pc left at expiry');
  await click('20%');
  await see('Below your minimum gross margin.');
  assert.equal(await dialog.getByRole('button', { name: 'Approve price' }).count(), 0);
  await dialog.getByLabel('Extra demand per 5% off', { exact: true }).fill('10');
  await see('10% is the smallest discount projected to clear this lot.');
  await click('10%');
  await see('0 pc left at expiry');
  await see('₹562.50');
  await see('₹2.50');
  const before = await service.db.read();
  assert.equal(before.batches[0].qty, 25);
  assert.equal(before.batches[0].rate, 2500);
  await shot('price-optimize');
  await page.setViewportSize({ width: 360, height: 800 });
  await shot('price-small');
  await page.setViewportSize({ width: 1400, height: 1130 });
  await click('5%');
  await see('2 pc left at expiry');
  await see('₹3.75');
  await click('Approve price');
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Price change saved').waitFor();
  assert.equal((await service.db.read()).batches[0].qty, 25);
  await click('Checkout');
  await dialog.getByLabel('Product', { exact: true }).selectOption('DAIRY123');
  await dialog.getByLabel('Quantity (pc)', { exact: true }).fill('3');
  await click('Review sale');
  await see('₹71.25');
  await click('Confirm sale');
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('22 pc', { exact: true }).first().waitFor();
  await click('Review B001');
  await see('3 pc sold');
  await see('₹71.25 revenue · ₹11.25 gross profit');
  await shot('price-sales');
  await click('Close');
  await click('Reports');
  await page.getByText('Price change results', { exact: true }).waitFor();
  await page.locator('.price-log').getByText('22 pc', { exact: true }).waitFor();
  assert.equal((await service.db.read()).batches[0].qty, 22);
  await click('Inventory');
  await click('Review B001');
  await click('10%');
  await see('₹2.50');
  await click('Approve price');
  await dialog.waitFor({ state: 'hidden' });
  await click('Checkout');
  await dialog.getByLabel('Product', { exact: true }).selectOption('DAIRY123');
  await dialog.getByLabel('Quantity (pc)', { exact: true }).fill('22');
  await click('Review sale');
  await see('₹495.00');
  await click('Confirm sale');
  await dialog.waitFor({ state: 'hidden' });
  await click('Reports');
  const log = page.locator('.price-log');
  await log.getByText('0 pc', { exact: true }).waitFor();
  const old = log.locator('tr').filter({ hasText: 'Ended' });
  const latest = log.locator('tr').filter({ hasText: 'Depleted' });
  for (const label of ['3 pc', '22 pc', '₹71.25', '₹11.25'])
    await old.getByText(label, { exact: true }).waitFor();
  for (const label of ['22 pc', '0 pc', '₹495.00', '₹55.00'])
    await latest.getByText(label, { exact: true }).waitFor();
  assert.equal((await service.db.read()).batches[0].qty, 0);
  await log.screenshot({
    path: (process.env.ARTIFACTS || 'test-output') + '/price-report.png',
    animations: 'disabled',
  });
  assert.deepEqual(errors, []);
  console.log(
    'PASS Pricing B001, 25 pieces, 5% at ₹23.75, 3 pieces sold, ₹11.25 gross profit and 22 pieces left. Responsive comparison, margin guard and separate results after selling the final 22 at 10% off.'
  );
} catch (e) {
  if (page) console.error((await page.locator('body').innerText()).slice(-1200));
  throw e;
} finally {
  await browser?.close();
  server.close();
  await service.close();
}
