import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createApp } from '../api/app.js';
import { apply, empty, days, shift, quote, quoteCart } from '../api/rules.js';
import { allocation } from '../api/pace.js';
import { planner } from '../api/plan.js';
const now = '2026-12-19',
  expiry = '2027-04-30',
  sku = '9876543210002';
const staff = { name: 'staff', role: 'staff' };
function add(store, lot = 'K47', id = sku, qty = 19000, expires = expiry, day = now) {
  const r = apply(
    store,
    'receive',
    {
      sku: id,
      name: 'KitKat',
      unit: 'pc',
      quantity: qty,
      lot,
      expiry: expires,
      price: 20,
      cost: 15,
      verified: true,
      requestId: randomUUID(),
    },
    staff,
    day
  );
  return { sku: id, batchId: r.event.batchId, lot, expiry: expires, quantity: 3 };
}
test('Unseen barcode creates a new SKU with 19,000 pieces and no artificial history', async () => {
  const s = empty();
  add(s);
  assert.equal(s.products.length, 1);
  assert.equal(s.batches[0].qty, 19000);
  assert.equal(s.history.length, 0);
  const result = (await planner()(s, now)).results[0];
  assert.equal(days(now, expiry), 132);
  assert.equal(result.forecast.observed, 0);
  assert.equal(result.batches[0].risk, null);
  assert.equal(result.batches[0].target, 144);
  assert.deepEqual(allocation([{ days: 132, qty: 19000 }], 100), [{ target: 144, remaining: 5800 }]);
  assert.deepEqual(allocation([{ days: 6, qty: 19000 }], 100), [{ target: 3167, remaining: 18400 }]);
  assert.equal(result.reorder, null);
});
test('Long expiry uses the forecast once then extends at the last seven in-stock days’ mean', async () => {
  const s = empty();
  add(s, 'K47', sku, 19000, expiry, shift(now, -17));
  for (let i = 17; i > 0; i--)
    s.history.push({ sku, day: shift(now, -i), price: 2000, qty: 100, censored: false });
  const f = (await planner(process.env.TEST_ML_URL)(s, now)).results[0];
  assert.equal(f.forecast.observed, 17);
  assert.equal(f.batches[0].extended, true);
  assert.equal(f.batches[0].risk, 5800);
  assert.equal(f.batches[0].suggestion, 0);
});
test('Long range, expired and overlapping lots never double count demand or apply a new forecast to earlier lots', async () => {
  const s = empty();
  add(s, 'A', sku, 700, '2026-12-25', shift(now, -14));
  add(s, 'B', sku, 10000, '2027-04-01');
  add(s, 'C', sku, 9000, expiry);
  for (let i = 14; i > 0; i--)
    s.history.push({ sku, day: shift(now, -i), price: 2000, qty: 100, censored: false });
  const f = (await planner()(s, now)).results[0];
  assert.deepEqual(
    f.batches.map((b) => b.risk),
    [100, 300, 6100]
  );
  const test = allocation(
    [
      { days: 1, qty: 150 },
      { days: 2, qty: 200 },
      { days: 2, qty: 30 },
    ],
    100
  );
  assert.deepEqual(
    test.map((b) => b.remaining),
    [50, 100, 30]
  );
  assert.deepEqual(allocation([{ days: 132, qty: 19000 }], 0), [{ target: 144, remaining: 19000 }]);
});
test('A missing product, unrelated batch, changed label, expired or empty batch cannot sell', () => {
  const s = empty();
  const a = add(s),
    b = add(s, 'K47', '9876'),
    c = add(s, 'D', sku, 2, '2026-12-20');
  assert.throws(() => quote(s, { ...a, sku: 'MISS' }, now), /product is not registered/);
  for (const overrides of [
    { batchId: b.batchId },
    { lot: 'K50' },
    { batchId: 'missing' },
    { expiry: '2027-04-04' },
  ]) {
    assert.throws(() => quote(s, { ...a, ...overrides }, now), /product|lot|expiry/);
  }
  assert.throws(() => quote(s, c, '2026-12-20'), /Expired/);
  s.batches[0].qty = 0;
  assert.throws(() => quote(s, a, now), /sold out/);
  assert.throws(() => quoteCart(s, [{ ...b, batchId: null }], now), /printed lot/);
  assert.throws(() => quoteCart(s, [b, b], now), /Combine/);
});
test('Review and cancel do nothing. Confirm and retry take three from only the scanned batch', () => {
  const s = empty();
  add(s, 'EARLY', sku, 74, '2026-12-26');
  const x = add(s),
    rev = s.rev;
  const q = quote(s, x, now);
  assert.equal(s.rev, rev);
  assert.deepEqual(
    s.batches.map((b) => b.qty),
    [74, 19000]
  );
  const send = { ...x, confirmation: q.confirmation, requestId: randomUUID() };
  apply(s, 'sale', send, staff, now);
  assert.equal(apply(s, 'sale', send, staff, now).replayed, true);
  assert.deepEqual(
    s.batches.map((b) => b.qty),
    [74, 18997]
  );
});
test('A stale cart never commits the first item alone. A confirmed cart retries once', () => {
  const s = empty();
  const a = add(s),
    b = add(s, 'K50', 'OTHER', 3);
  const items = [a, b];
  const q = quoteCart(s, items, now);
  const x = { requestId: randomUUID(), items, confirmation: q.confirmation };
  s.batches[1].qty = 2;
  assert.throws(() => apply(s, 'cart', x, staff, now), /Insufficient/);
  assert.equal(s.batches[0].qty, 19000);
  s.batches[1].qty = 3;
  s.batches[1].rate = 2100;
  assert.throws(() => apply(s, 'cart', x, staff, now), /Prices/);
  assert.equal(s.batches[0].qty, 19000);
  x.confirmation = quoteCart(s, items, now).confirmation;
  apply(s, 'cart', x, staff, now);
  assert.equal(apply(s, 'cart', x, staff, now).replayed, true);
  assert.deepEqual(
    s.batches.map((b) => b.qty),
    [18997, 0]
  );
  assert.equal(s.events.filter((e) => e.kind === 'sale').length, 2);
});
if (process.env.TEST_MONGO_URI) {
  test('Live-style MongoDB restart, sign-out, cross-account refresh, cart and receipt total', async (t) => {
    const accounts = { manager: 'test-' + randomUUID(), staff: 'test-' + randomUUID() };
    const opts = {
      uri: process.env.TEST_MONGO_URI,
      dbName: 'v2_' + randomUUID().replaceAll('-', ''),
      accounts,
      today: () => now,
    };
    let app, server, base;
    async function start() {
      app = await createApp(opts);
      server = app.app.listen(0, '127.0.0.1');
      await once(server, 'listening');
      base = 'http://127.0.0.1:' + server.address().port + '/api/';
    }
    async function stop() {
      await new Promise((done) => server.close(done));
      await app.close();
    }
    async function call(path, token, body, status = 200) {
      const r = await fetch(base + path, {
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await r.json();
      assert.equal(r.status, status, data.error);
      return data;
    }
    await start();
    t.after(stop);
    const phone = (await call('login', '', { name: 'staff', password: accounts.staff })).token;
    const manager = (await call('login', '', { name: 'manager', password: accounts.manager })).token;
    const items = [];
    for (const [key, lot] of [
      [sku, 'K47'],
      ['9876', 'A101'],
    ]) {
      const r = await call(
        'actions/receive',
        phone,
        {
          sku: key,
          lot,
          name: key === sku ? 'KitKat' : 'Milkybar',
          unit: 'pc',
          quantity: 19000,
          price: 20,
          cost: 15,
          expiry,
          verified: true,
          requestId: randomUUID(),
        },
        201
      );
      items.push({ sku: key, lot, quantity: 3, batchId: r.event.batchId, expiry });
    }
    const q = await call('cart/quote', phone, { items });
    assert.equal(q.total, 12000);
    assert.deepEqual(
      (await call('store', manager)).batches.map((b) => b.qty),
      [19000, 19000]
    );
    const sale = { items, confirmation: q.confirmation, requestId: randomUUID() };
    await call('actions/cart', phone, sale, 201);
    await stop();
    await start();
    assert.equal((await call('actions/cart', phone, sale)).replayed, true);
    const s = await call('store', manager);
    assert.deepEqual(
      s.batches.map((b) => b.qty),
      [18997, 18997]
    );
    assert.equal(s.trend.at(-1).value, 12000);
    await call('logout', phone, {});
    await call('store', phone, null, 401);
    await app.db.sessions.updateMany({}, { $set: { expiresAt: new Date(0) } });
    await call('store', manager, null, 401);
  });
}

test('An empty web selection uses FEFO only without a printed label', () => {
  const s = empty();
  add(s);
  add(s, 'FIRST', sku, 2, '2026-12-23');
  const payload = { sku, batchId: '', quantity: 1 };
  assert.equal(quote(s, payload, now).lines[0].lot, 'FIRST');
  assert.throws(() => quote(s, { ...payload, lot: 'BAD' }, now), /printed lot/);
});
