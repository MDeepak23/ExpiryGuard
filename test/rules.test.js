import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  apply,
  quote,
  shift,
  alerts,
  date,
  dateInIndia,
  empty,
  units,
  discounted,
} from '../api/rules.js';
import { baseline, project, history, planner } from '../api/plan.js';
import { demo } from '../api/demo.js';
const day = '2026-12-18',
  mgr = { name: 'manager', role: 'manager' },
  staff = { name: 'staff', role: 'staff' };
const act = (s, k, v, user = mgr, t = day) => apply(s, k, { requestId: randomUUID(), ...v }, user, t);
const receipt = {
  sku: 'MILK',
  name: 'Milk',
  unit: 'pc',
  lot: 'L1',
  quantity: '100',
  cost: 24,
  price: 30,
  verified: true,
  expiry: shift(day, 5),
};
const sale = (s, x) => act(s, 'sale', { ...x, confirmation: quote(s, x, day).confirmation }, staff);
function init(x = {}) {
  const s = empty();
  act(s, 'receive', { ...receipt, ...x });
  return s;
}
test('100 packets, 5 days, 12 per day', () => {
  const s = init(),
    f = { values: Array(14).fill(12) };
  assert.equal(project(s, s.products[0], day, f).batches[0].risk, 40);
  assert.equal(project(s, s.products[0], day, f).reorder, 48);
});
test('₹39 minus 5% falls below ₹38 cost', () => {
  assert.equal(discounted({ cost: 3000, list: 3900 }, 5), 3705);
  assert.throws(() => discounted({ cost: 3800, list: 3900 }, 5), /Below cost/);
});
test('First blocked day starts at Indian midnight', () => {
  assert.equal(dateInIndia(new Date('2026-12-18T18:29:59Z')), day);
  assert.equal(dateInIndia(new Date('2026-12-18T18:30:00Z')), '2026-12-19');
  const s = init();
  assert.throws(() => quote(s, { sku: 'milk', quantity: 1 }, receipt.expiry), /Expired/);
  assert.equal(alerts(s, receipt.expiry)[0].days, 0);
});
test('Date parsing rejects impossible or unverified dates', () => {
  for (const value of ['2026-02-29', '2026-13-10', '2027-04-31', null, '12/05/26'])
    assert.throws(() => date(value));
  assert.equal(date('2028-02-29'), '2028-02-29');
  assert.throws(() => init({ verified: false }), /physical label/);
  assert.throws(() => init({ expiry: day }), /after today/);
});
test('FEFO crosses two lots and respects a chosen lot', () => {
  const s = init();
  act(s, 'receive', { ...receipt, lot: 'L2', quantity: 4, expiry: shift(day, 2), price: 28 });
  assert.equal(quote(s, { sku: 'MILK', quantity: 1, batchId: s.batches[0].id }, day).lines[0].lot, 'L1');
  const { event } = sale(s, { sku: 'MILK', quantity: 7 });
  assert.deepEqual(
    event.lines.map((l) => l.qty),
    [4, 3]
  );
  assert.equal(event.total, 20200);
  assert.deepEqual(
    s.batches.map((b) => b.qty),
    [97, 0]
  );
});
test('A physical lot cannot borrow units from another lot', () => {
  const s = init();
  act(s, 'receive', { ...receipt, lot: 'OTHER' });
  assert.throws(
    () => quote(s, { sku: 'MILK', batchId: s.batches[1].id, quantity: 101 }, day),
    /Insufficient/
  );
});
test('Fractional kg stored in grams and charged in paise', () => {
  const s = init({ unit: 'kg', quantity: '1.250' });
  assert.equal(sale(s, { sku: 'MILK', quantity: '0.500' }).event.total, 1500);
  assert.equal(s.batches[0].qty, 750);
  for (const q of [0, -1, '1e4', true, '0.0001', 'NaN', ''])
    assert.throws(() => units(s.products[0], q));
  assert.throws(() => units({ unit: 'pc' }, '1.3'));
});
test('Request replay is idempotent and collisions are rejected', () => {
  const s = init(),
    x = { sku: 'MILK', quantity: 1, requestId: randomUUID() };
  x.confirmation = quote(s, x, day).confirmation;
  act(s, 'sale', x);
  assert.equal(act(s, 'sale', x).replayed, true);
  assert.equal(s.batches[0].qty, 99);
  assert.throws(() => act(s, 'sale', { ...x, quantity: 2 }), /another action/);
  assert.throws(() => act(s, 'receive', receipt), /already/);
});
test('Price changes require manager and invalidate old quotes', () => {
  const s = init(),
    x = { sku: 'MILK', quantity: 1 },
    v = { batchId: s.batches[0].id, percent: 10 };
  const offer = quote(s, x, day);
  assert.throws(() => act(s, 'price', v, staff), /Manager/);
  act(s, 'price', v);
  assert.throws(() => act(s, 'sale', { ...x, confirmation: offer.confirmation }), /changed/);
  assert.equal(sale(s, x).event.total, 2700);
});
test('Disposal is separate from sales and cannot exceed stock', () => {
  const s = init(),
    x = { batchId: s.batches[0].id, quantity: 12, reason: 'Damage' };
  assert.throws(() => act(s, 'waste', x, staff), /Manager/);
  assert.throws(() => act(s, 'waste', { ...x, quantity: 110 }), /exceeds/);
  assert.equal(act(s, 'waste', x).event.cost, 28800);
  assert.equal(s.batches[0].qty, 88);
});
test('Open order covers shortages and can only be received once', () => {
  const s = init(),
    p = s.products[0],
    f = { values: Array(14).fill(12) };
  const order = act(s, 'order', { sku: p.sku, quantity: 21, due: shift(day, 2) }).event;
  assert.equal(project(s, p, day, f).reorder, 27);
  const x = { ...receipt, lot: 'B', quantity: 21, orderId: order.id };
  act(s, 'receive', x);
  assert.equal(s.orders[0].status, 'received');
  assert.throws(() => act(s, 'receive', { ...x, lot: 'C' }), /matching/);
});
test('No double counting of demand between lots or after a sale', () => {
  const s = init({ quantity: 5, expiry: shift(day, 1) });
  act(s, 'receive', { ...receipt, lot: 'L2', quantity: 10, expiry: shift(day, 2) });
  sale(s, { sku: 'MILK', quantity: 3 });
  const r = project(s, s.products[0], day, { values: Array(14).fill(6) });
  assert.deepEqual(
    r.batches.map((b) => b.risk),
    [0, 3]
  );
});
test('New or censored products get date-only alerts', () => {
  const s = init(),
    p = s.products[0];
  assert.deepEqual(baseline(history(s, p, day), 14).values, []);
  const r = Array.from({ length: 28 }, (_, i) => ({ qty: 3, censored: i >= 24 }));
  assert.deepEqual(baseline(r, 14).values, []);
  assert.equal(project(s, p, day, { values: [] }).reorder, null);
  assert.equal(project(s, p, day, { values: [] }).batches[0].risk, null);
});
test('Stockout flag is retained on zero stock days', () => {
  const s = init({ expiry: shift(day, 30) });
  sale(s, { sku: 'MILK', quantity: 100 });
  act(s, 'receive', { ...receipt, lot: 'NEW', expiry: shift(day, 10) }, mgr, shift(day, 2));
  assert.deepEqual(
    history(s, s.products[0], shift(day, 3)).map((r) => r.censored),
    [true, true, false]
  );
});
test('ML outage switches to local moving average', async () => {
  const out = await planner('http://127.0.0.1:1')(demo(day), day);
  assert.equal(out.engine, 'fallback');
  assert.equal(out.results[0].batches[0].risk, 40);
  assert.equal(out.results.find((p) => p.sku === 'TOF-10').forecast.model, 'Date only');
});
