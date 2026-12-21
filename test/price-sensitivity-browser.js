import { chromium } from 'playwright';
import { createApp } from '../api/app.js';
import { apply, empty, quote } from '../api/rules.js';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

// Synthetic A101 fixture. Prior sales on an earlier lot contribute to SKU demand.
const day = '2026-12-21',
  initial = empty(),
  manager = { name: 'manager', role: 'manager' };
const sku = 'MILKY';
const commit = (kind, body, date) =>
  apply(initial, kind, { ...body, requestId: randomUUID() }, manager, date);
for (const [lot, quantity, expiry] of [
  ['A100', 18, '2026-12-22'],
  ['A101', 19000, '2026-12-25'],
]) {
  commit(
    'receive',
    { name: 'Milkybar', sku, lot, quantity, unit: 'pc', price: 15, cost: 10, verified: true, expiry },
    '2026-12-19'
  );
}
for (const [date, quantity] of [
  ['2026-12-19', 38],
  [day, 3],
]) {
  const x = { sku, quantity };
  commit('sale', { ...x, confirmation: quote(initial, x, date).confirmation }, date);
}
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
  const original = await service.db.read();
  await click('Review A101');
  await see('23 pc sold');
  const example = dialog.getByRole('button', { name: 'Try 10% example' });
  await example.waitFor();
  const options = dialog.locator('.price-option');
  const snapshot = () =>
    options.evaluateAll((nodes) =>
      nodes.map((n) => [...n.querySelectorAll('[data-label]')].map((e) => e.firstChild.textContent))
    );
  const base = await snapshot();
  assert.deepEqual(
    base.map((r) => r[2]),
    Array(5).fill('73 pc')
  );
  const trial = await options.evaluateAll((nodes) =>
    nodes.map((n) =>
      [...n.querySelectorAll('[data-label] .price-trial-value')].map((e) => e.textContent)
    )
  );
  assert.deepEqual(trial, [
    ['73 pc', '18,904 pc', '₹365.00'],
    ['80 pc', '18,897 pc', '₹340.00'],
    ['88 pc', '18,889 pc', '₹308.00'],
    ['95 pc', '18,882 pc', '₹261.25'],
    ['102 pc', '18,875 pc', '₹204.00'],
  ]);
  await shot('a101-compare');
  await click('20%');
  await dialog.getByText(/183 pc in sales/).waitFor();
  await example.click();
  await see('18,875 pc left at expiry');
  assert.deepEqual(
    (await snapshot()).map((r) => r.slice(2)),
    trial
  );
  await click('Use automatic estimate');
  await example.waitFor();
  assert.deepEqual(await snapshot(), base);
  await page.setViewportSize({ width: 360, height: 810 });
  await shot('a101-small');
  await dialog.getByLabel('Extra demand per 5% off', { exact: true }).fill('0');
  await dialog.getByText(/0% extra demand per 5% off/).waitFor();
  assert.equal(await example.count(), 0);
  await dialog.getByLabel('Extra demand per 5% off', { exact: true }).fill('20');
  await see('18,846 pc left at expiry');
  await click('Reset');
  await example.waitFor();
  await dialog.getByLabel('Daily sales at current price', { exact: true }).fill('0');
  await see('18,977 pc left at expiry');
  assert.equal(await example.count(), 0);
  await dialog.getByLabel('Daily sales at current price', { exact: true }).fill('10000');
  await see('0 pc left at expiry');
  assert.equal(await example.count(), 0);
  assert.deepEqual(await service.db.read(), original);
  assert.deepEqual(errors, []);
  console.log(
    'PASS A101 current forecast, what-if, custom, zero demand, stock cap, mobile viewport and no writes.'
  );
} catch (e) {
  if (page) console.error((await page.locator('body').innerText()).slice(-1200));
  throw e;
} finally {
  await browser?.close();
  server.close();
  await service.close();
}
