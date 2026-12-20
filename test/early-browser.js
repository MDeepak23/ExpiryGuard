import { chromium } from 'playwright';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createApp } from '../api/app.js';
import { empty, apply, quote } from '../api/rules.js';

// One completed trading day. These fixtures do not use the production store.
const day = '2026-12-20',
  prior = '2026-12-19',
  initial = empty();
const manager = { name: 'manager', role: 'manager' };
function receive(sku, name, lot, expiry, unit, quantity) {
  apply(
    initial,
    'receive',
    {
      sku,
      name,
      lot,
      expiry,
      unit,
      quantity,
      cost: 40,
      price: 60,
      verified: true,
      requestId: randomUUID(),
    },
    manager,
    prior
  );
}
receive('MILK001', 'Milk', 'B002', '2026-12-21', 'kg', 22);
const line = {
  sku: 'MILK001',
  batchId: initial.batches[0].id,
  lot: 'B002',
  expiry: '2026-12-21',
  quantity: 4,
};
const { confirmation } = quote(initial, line, prior);
apply(initial, 'sale', { ...line, confirmation, requestId: randomUUID() }, manager, prior);
receive('DAIRY123', 'Dairy milk', 'B001', '2026-12-23', 'pc', 25);
receive('DAIRY123', 'Dairy milk', '234', '2026-12-31', 'pc', 50);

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
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true,
  });
  page = await browser.newPage({ viewport: { width: 1360, height: 1050 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  const see = (name) => page.getByText(name, { exact: true }).first().waitFor();
  const select = (sku) => page.getByLabel('Forecast product').selectOption(sku);
  const output = process.env.ARTIFACTS || 'test-output';
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: output + '/' + name + '.png', animations: 'disabled' });
  };
  await page.goto('http://127.0.0.1:' + server.address().port);
  await click('Continue as staff');
  await click('Forecasts');
  await select('MILK001');
  const checkMilk = async () => {
    for (const value of [
      'Early estimate',
      '14 kg left',
      '4 kg projected sales before expiry',
      '7 days · 28 kg',
      '14 days · 56 kg',
      '18 kg / day',
      '1 completed in-stock day',
    ])
      await see(value);
    assert.equal(await page.getByText('Awaiting history').count(), 0);
    assert.equal(await page.getByText('14 kg left', { exact: true }).count(), 2);
  };
  await checkMilk();
  await shot('milk-early');
  await page
    .locator('.outlook-grid')
    .screenshot({ path: output + '/milk-card.png', animations: 'disabled' });
  await page.getByRole('button', { name: /^Target/ }).click();
  await see('0 kg left');
  await click('Clear');
  await checkMilk();
  await select('DAIRY123');
  for (const value of [
    '75 pc left',
    '25 pc left',
    '50 pc left',
    '0 pc projected sales',
    '7 days · 0 pc',
    '14 days · 0 pc',
    'Clear all batches at 9 pc / day',
  ])
    await see(value);
  await page.setViewportSize({ width: 360, height: 850 });
  await shot('dairy-early');
  // Check a rolling upgrade where the older API has no explicit starter data.
  await page.route('**/api/plan', async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    for (const p of json.results) {
      delete p.starter;
      delete p.forecast.early;
      delete p.forecast.soldToday;
      for (const batch of p.batches) delete batch.earlyLeft;
    }
    await route.fulfill({ response, json });
  });
  await page.reload();
  await page
    .getByRole('button', { name: /Continue as staff|Forecasts/ })
    .first()
    .waitFor();
  if (await page.getByText('Continue as staff', { exact: true }).isVisible())
    await click('Continue as staff');
  await click('Navigation');
  await click('Forecasts');
  await select('MILK001');
  await checkMilk();
  await shot('milk-legacy');
  const after = await service.db.read();
  assert.deepEqual(
    after.batches.map((b) => b.qty),
    [18000, 25, 50]
  );
  assert.equal(after.events.filter((e) => e.kind === 'sale').length, 1);
  assert.deepEqual(errors, []);
  console.log(
    'PASS One-day sales, 18 kg on hand and 14 kg left. Two zero-sales lots leave 25 + 50 pieces. Legacy API and 360px layout verified.'
  );
} catch (error) {
  if (page) console.error((await page.locator('body').innerText()).slice(-1400));
  throw error;
} finally {
  await browser?.close();
  server.close();
  await service.close();
}
