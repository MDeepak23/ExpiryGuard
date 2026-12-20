import { chromium } from 'playwright';
import { createApp } from '../api/app.js';
import { empty, apply, dateInIndia, shift } from '../api/rules.js';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const day = dateInIndia(),
  initial = empty();
apply(
  initial,
  'receive',
  {
    name: 'Rice',
    sku: 'RICE',
    lot: '12B',
    expiry: shift(day, 125),
    quantity: 850,
    unit: 'kg',
    cost: 40,
    price: 60,
    requestId: randomUUID(),
    verified: true,
  },
  { name: 'manager', role: 'manager' },
  day
);
const service = await createApp({ initial, demo: true });
const server = service.app.listen(0, '127.0.0.1');
await once(server, 'listening');
let browser, page;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true,
  });
  page = await browser.newPage({ viewport: { width: 1450, height: 1070 } });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.setDefaultTimeout(5500);
  await page.goto('http://127.0.0.1:' + server.address().port);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const click = (name) => button(name).click();
  const field = (name) => page.getByLabel(name, { exact: true });
  const see = (name) => page.getByText(name, { exact: true }).first().waitFor();
  const dialog = page.getByRole('dialog');
  const shut = () => dialog.waitFor({ state: 'hidden' });
  const shot = async (name, fullPage = false) => {
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({
      path: (process.env.ARTIFACTS || 'test-output') + '/' + name + '.png',
      animations: 'disabled',
      fullPage,
    });
  };
  await click('Continue as manager');
  await see('Stock overview');
  await click('Forecasts');
  await see('212.5 kg left');
  await see('6.8 kg / day');
  await shot('rice-plan');
  await click('7 days');
  assert.equal(await page.locator('.day-columns button').count(), 7);
  await click('14 days');
  assert.equal(await page.locator('.day-columns button').count(), 14);
  await field('Daily sales').fill('5');
  await see('225 kg left');
  await see('625 kg projected sales');
  await page.getByText('Add past sales', { exact: true }).click();
  await field('Daily totals').fill(Array(14).fill('5').join(' '));
  await click('Save past sales');
  await see('225 kg at risk');
  assert.equal(await field('Daily sales').inputValue(), '');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('rice-model');
  const state = await service.db.read();
  assert.equal(state.events.filter((e) => e.kind === 'sale').length, 0);
  assert.equal(state.batches[0].qty, 850000);
  await page.setViewportSize({ width: 360, height: 800 });
  await shot('rice-mobile', true);
  await page.setViewportSize({ width: 1450, height: 1070 });
  await click('Inventory');
  await click('Receive stock');
  await field('SKU or barcode').fill('MLK01');
  await field('Product name').fill('Fresh milk');
  assert.deepEqual(await field('Unit').locator('option').allTextContents(), [
    'Pieces (pc)',
    'Kilograms (kg)',
    'Grams (g)',
    'Litres (L)',
    'Millilitres (mL)',
    'Packs (pack)',
    'Boxes (box)',
    'Bottles (btl)',
  ]);
  await field('Unit').selectOption('L');
  await field('Lot code').fill('MILK09');
  await field('Expiry date').fill(shift(day, 12));
  await field('Quantity (L)').fill('1.25');
  await field('Cost per L (₹)').fill('40');
  await field('Price per L (₹)').fill('60');
  await dialog.getByRole('checkbox').check();
  await shot('receive-litres');
  await click('Save batch');
  await shut();
  await see('MILK09');
  await click('Checkout');
  await field('Product').selectOption('MLK01');
  await field('Quantity (L)').fill('0.25');
  await click('Review sale');
  await dialog.getByText('₹15.00', { exact: true }).first().waitFor();
  await click('Confirm sale');
  await shut();
  await see('1 L');
  const final = await service.db.read();
  assert.equal(final.batches.find((b) => b.sku === 'MLK01').qty, 1000);
  assert.equal(final.batches.find((b) => b.sku === 'RICE').qty, 850000);
  assert.deepEqual(errors, []);
  console.log(
    'PASS 125-day plan, manager past sales, 14-day forecast and 360px layout. All units selectable. 1.25 L minus 0.25 L = 1 L. Sale ₹15.'
  );
} catch (error) {
  if (page) console.error((await page.locator('body').innerText()).slice(-950));
  throw error;
} finally {
  await browser?.close();
  server.close();
  await service.close();
}
