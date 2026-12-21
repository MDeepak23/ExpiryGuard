import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { empty, apply, quote, shift } from '../api/rules.js';
import { planner } from '../api/plan.js';
import { priceReview } from '../api/pricing.js';
const today = '2026-12-20',
  sku = 'MILK',
  manager = { role: 'manager', name: 'owner' };
const commit = (s, kind, x, date = today) =>
  apply(s, kind, { ...x, requestId: randomUUID() }, manager, date);
function receive(s, options = {}, day = today) {
  commit(
    s,
    'receive',
    {
      sku,
      name: 'Dairy milk',
      lot: 'B001',
      quantity: 25,
      price: 25,
      cost: 20,
      verified: true,
      unit: 'pc',
      expiry: shift(today, 3),
      ...options,
    },
    day
  );
  return s.batches.at(-1).id;
}
function sell(s, quantity, day = today) {
  const x = { sku, quantity };
  commit(s, 'sale', { ...x, confirmation: quote(s, x, day).confirmation }, day);
}
const review = (s, batchId, options = {}) => priceReview(s, today, { batchId, ...options }, planner());

test('B001 comparisons use list price, cap sales at stock, and preserve the margin floor', async () => {
  const s = empty(),
    id = receive(s),
    original = structuredClone(s);
  const d = await review(s, id, { daily: 7, lift: 10 });
  assert.deepEqual(s, original);
  assert.deepEqual(
    d.rows.map((r) => r.sold),
    [21, 23, 25, 25, 25]
  );
  assert.deepEqual(
    d.rows.map((r) => r.left),
    [4, 2, 0, 0, 0]
  );
  const five = d.rows[1];
  assert.deepEqual(
    [five.price, five.unitProfit, five.revenue, five.profit, five.afterWaste],
    [2375, 375, 54625, 8625, 4625]
  );
  assert.equal(d.suggestion, 10);
  assert.equal(d.rows[2].margin, 11.11);
  assert.equal(d.rows[2].profit, 6250);
  assert.match(d.rows[3].blocked, /minimum/);
  assert.match(d.rows[4].blocked, /minimum/);
  assert.equal((await review(s, id, { daily: 7, lift: 10, minimum: 12 })).suggestion, 5);
  assert.equal((await review(s, id, { daily: 9, lift: 10 })).suggestion, 0);
  assert.equal((await review(s, id, { daily: 7, minimum: 25 })).suggestion, null);
});

test('Missing history, no sales, and unknown price response cannot manufacture an uplift', async () => {
  const s = empty(),
    id = receive(s);
  const demo = await review(s, id);
  assert.equal(demo.example, true);
  assert.equal(demo.suggestion, null);
  assert.equal(demo.measured, null);
  assert.equal(demo.lift, 0);
  assert.ok(demo.rows.every((r) => r.sold === demo.rows[0].sold));
  const none = await review(s, id, { daily: 0, lift: 100 });
  assert.equal(none.suggestion, null);
  assert.ok(none.rows.every((r) => r.left === 25));
  for (const params of [
    { daily: -1 },
    { daily: '0.4' },
    { lift: 101 },
    { minimum: -1 },
    { lift: 'NaN' },
  ])
    await assert.rejects(review(s, id, params));
});

test('Earlier lots consume demand once and decimal litres work past 90 days', async () => {
  const s = empty();
  receive(s, { lot: 'EARLY', quantity: 5, expiry: shift(today, 1) });
  const b = receive(s);
  const later = await review(s, b, { daily: 7 });
  assert.equal(later.rows[0].sold, 16);
  const t = empty(),
    id = receive(t, { unit: 'L', quantity: '125.500', expiry: shift(today, 125) });
  const d = await review(t, id, { daily: '1.001' });
  assert.equal(d.rows[0].sold, 125125);
  assert.equal(d.rows[0].left, 375);
  assert.equal(d.rows[0].revenue, 312813);
});

test('Current price period and repeat discount totals separate sales from write-offs', async () => {
  const s = empty(),
    batchId = receive(s);
  const change = (percent) => commit(s, 'price', { batchId, percent, minimum: 10 });
  change(5);
  sell(s, 3);
  commit(s, 'waste', { batchId, quantity: 2, reason: 'damaged' });
  const d = await review(s, batchId);
  assert.deepEqual(d.current, { since: today, sold: 3, revenue: 7125, profit: 1125 });
  assert.equal(d.qty, 20);
  change(10);
  sell(s, 2);
  change(5);
  sell(s, 1);
  const final = await review(s, batchId);
  assert.equal(final.current.sold, 1);
  assert.deepEqual(final.rows[1].actual, { sold: 4, revenue: 9500 });
  assert.equal(final.rows[2].actual.sold, 2);
  assert.equal(final.qty, 17);
});

test('Observed price response requires complete single-price days at both prices', async () => {
  const s = empty(),
    batchId = receive(s, { quantity: 120 }, shift(today, -8));
  for (let n = -7; n <= -5; n++) sell(s, 5, shift(today, n));
  commit(s, 'price', { batchId, percent: 5, minimum: 10 }, shift(today, -4));
  for (let n = -3; n <= -1; n++) sell(s, 6, shift(today, n));
  const d = await review(s, batchId, { daily: 6 });
  assert.deepEqual(d.measured, { regular: 3, discounted: 3, lift: 20 });
  assert.equal(d.active, 5);
  assert.equal(d.rows[0].sold, 15);
  assert.equal(d.rows[1].sold, 18);
  assert.equal(d.rows[2].sold, 21);
  assert.equal(d.current.sold, 18);
  assert.equal((await review(s, batchId, { daily: 6, lift: 0 })).rows[0].sold, 18);
});

test('Existing floor, below-cost discounts, stale reviews and sold-out approvals are rejected', async () => {
  const s = empty(),
    batchId = receive(s);
  const req = { batchId, percent: 5, minimum: 12, expectedRev: s.rev, expectedDay: today };
  commit(s, 'price', req);
  assert.throws(() => commit(s, 'price', req), /changed/);
  assert.throws(() => commit(s, 'price', { batchId, percent: 10 }), /minimum/);
  assert.equal(s.batches[0].rate, 2375);
  assert.equal((await review(s, batchId)).minimum, 12);
  sell(s, 25);
  await assert.rejects(review(s, batchId), /sellable/);
  assert.throws(() => commit(s, 'price', { batchId, percent: 0 }), /sellable/);
  const t = empty(),
    id = receive(t, { cost: 24 });
  assert.throws(() => commit(t, 'price', { batchId: id, percent: 5, minimum: 0 }), /cost/i);
});
