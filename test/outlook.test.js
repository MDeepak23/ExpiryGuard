import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { apply, empty, quote, shift } from '../api/rules.js';
import { history, planner } from '../api/plan.js';
import { allocation } from '../api/pace.js';
import { unitNames } from '../api/units.js';

const now = '2026-12-19',
  expiry = '2027-04-23',
  sku = 'RICE12';
const manager = { role: 'manager', name: 'owner' },
  staff = { role: 'staff', name: 'staff' };
function receive(s, unit = 'kg', quantity = '850', lot = '12B') {
  return apply(
    s,
    'receive',
    {
      sku,
      name: 'Rice',
      lot,
      expiry,
      quantity,
      unit,
      cost: 40,
      price: 60,
      verified: true,
      requestId: randomUUID(),
    },
    staff,
    now
  );
}
function prior(s, values, user = manager, previousId = s.products[0].prior?.id) {
  return apply(s, 'prior', { sku, values, previousId, requestId: randomUUID() }, user, now);
}
async function outlook(s, day = now, url) {
  return (await planner(url)(s, day)).results[0];
}
function sell(s, quantity, day = now) {
  const line = { sku, batchId: s.batches[0].id, lot: '12B', expiry, quantity };
  const q = quote(s, line, day);
  apply(s, 'sale', { ...line, confirmation: q.confirmation, requestId: randomUUID() }, staff, day);
  return q;
}
test('Rice, 125 days, a scenario stays separate from real sales and the forecast', async () => {
  const s = empty();
  receive(s);
  const first = await outlook(s);
  assert.equal(first.starter, null);
  assert.equal(first.batches[0].target, 6800);
  assert.equal(first.batches[0].days, 125);
  assert.equal(allocation([{ days: 125, qty: 850000 }], 5100)[0].remaining, 212500);
  prior(s, Array(14).fill('5'));
  const p = await outlook(s);
  assert.equal(p.forecast.observed, 14);
  assert.equal(p.forecast.values.length, 14);
  assert.equal(p.batches[0].risk, 225000);
  assert.equal(p.batches[0].extended, true);
  assert.equal(s.batches[0].qty, 850000);
  assert.equal(s.events.filter((e) => e.kind === 'sale').length, 0);
  assert.equal(history(s, s.products[0], now).at(-1).day, '2026-12-18');
  if (process.env.TEST_ML_URL) {
    const ml = await outlook(s, now, process.env.TEST_ML_URL);
    assert.equal(ml.batches[0].risk, 225000);
    assert.ok(!ml.forecast.offline);
  }
});
test('Only managers can add or replace past totals. Stockouts are distinct from 0', async () => {
  const s = empty();
  receive(s);
  assert.throws(() => prior(s, ['5'], staff), /Manager/);
  for (const bad of [[-1], ['0.0001'], Array(91).fill(1), [null], ['abc']])
    assert.throws(() => prior(s, bad));
  prior(s, ['5', null, 0, '4.75']);
  const p = await outlook(s);
  assert.equal(p.forecast.stockouts14, 1);
  assert.equal(p.forecast.observed, 3);
  assert.equal(p.starter.rate, 3250);
  assert.equal(p.starter.source, 'recent');
  assert.equal(p.batches[0].earlyLeft, 443750);
  assert.equal(p.reorder, null);
  assert.throws(() => prior(s, ['3'], manager, null), /changed/);
  prior(s, [...Array(14).fill(4), null, null, null, null]);
  assert.equal((await outlook(s)).forecast.values.length, 0);
  prior(s, []);
  assert.equal((await outlook(s)).forecast.observed, 0);
  assert.equal(s.batches[0].qty, 850000);
});
test('Early pace uses the first checkout without counting the purchase twice', async () => {
  const s = empty();
  receive(s);
  sell(s, 5);
  const p = await outlook(s);
  assert.equal(p.starter.source, 'today');
  assert.deepEqual(p.starter.days.slice(0, 2), [0, 5000]);
  assert.equal(p.batches[0].earlyLeft, 225000);
  const next = await outlook(s, shift(now, 1));
  assert.equal(next.starter.source, 'recent');
  assert.equal(next.batches[0].earlyLeft, 225000);
  assert.equal(next.batches[0].risk, null);
  const s2 = empty();
  receive(s2);
  sell(s2, 5, shift(now, 1));
  assert.equal((await outlook(s2, shift(now, 1))).starter.source, 'today');
});
test('All eight units use exact stock and per-unit prices, including 250 mL from 1.25 L', async () => {
  assert.deepEqual(Object.keys(unitNames), ['pc', 'kg', 'g', 'L', 'mL', 'pack', 'box', 'btl']);
  for (const u of Object.keys(unitNames)) {
    const s = empty(),
      fractional = ['kg', 'L'].includes(u);
    receive(s, u, fractional ? '1.25' : 12);
    assert.throws(() => receive(s, u === 'L' ? 'pc' : 'L', 1, 'ABC'), /original unit/);
    if (!fractional) assert.throws(() => sell(s, '0.25'));
    const q = sell(s, fractional ? '0.25' : 2);
    assert.equal(q.total, fractional ? 1500 : 12000);
    assert.equal(s.batches[0].qty, fractional ? 1000 : 10);
    assert.equal((await outlook(s)).starter.rate, fractional ? 250 : 2);
  }
});
test('Litre history is stored in millilitres and 1 mL precision is retained', async () => {
  const s = empty();
  receive(s, 'L', '4.6');
  prior(s, ['0.125', '0.375']);
  assert.deepEqual(s.products[0].prior.values, [125, 375]);
  assert.equal((await outlook(s)).starter.rate, 250);
  assert.throws(() => sell(s, '0.0001'));
  assert.equal(sell(s, '0.001').total, 6);
  assert.equal(s.batches[0].qty, 4599);
});

test('One completed day supplies a usable early balance while orders stay gated', async () => {
  const s = empty();
  receive(s);
  prior(s, ['4']);
  const p = await outlook(s, now, process.env.TEST_ML_URL);
  assert.equal(p.starter.engine, process.env.TEST_ML_URL ? 'service' : 'local');
  assert.equal(p.starter.rate, 4000);
  assert.equal(p.forecast.model, 'Early estimate');
  assert.deepEqual(p.forecast.values, []);
  assert.equal(p.batches[0].earlyLeft, 350000);
  assert.equal(p.batches[0].risk, null);
  assert.equal(p.reorder, null);
  prior(s, ['0']);
  const zero = await outlook(s, now, process.env.TEST_ML_URL);
  assert.equal(zero.starter.engine, process.env.TEST_ML_URL ? 'service' : 'local');
  assert.equal(zero.starter.rate, 0);
  assert.equal(zero.batches[0].earlyLeft, 850000);
  prior(s, [...Array(14).fill(2), null, null, null, null]);
  const censored = await outlook(s, now, process.env.TEST_ML_URL);
  assert.equal(censored.starter.engine, process.env.TEST_ML_URL ? 'service' : 'local');
  assert.equal(censored.batches[0].earlyLeft, 600000);
  assert.equal(censored.reorder, null);
});
