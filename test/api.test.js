import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../api/app.js';
import { demo } from '../api/demo.js';
const day = '2026-12-18';
const accounts = { manager: 'Manager-Testing-794', staff: 'Staff-Testing-491' };
const settings = {
  accounts,
  today: () => day,
  uri: process.env.TEST_MONGO_URI,
  dbName: 'test_' + randomUUID().replaceAll('-', ''),
  mlUrl: process.env.TEST_ML_URL,
};
async function serve(options) {
  const service = await createApp(options);
  const server = service.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  async function request(path, body, token) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: response.status,
      data: response.headers.get('content-type').includes('json')
        ? await response.json()
        : await response.text(),
    };
  }
  const login = async (name) => (await request('login', { name, password: accounts[name] })).data.token;
  return {
    request,
    login,
    stop: async () => {
      await new Promise((r) => server.close(r));
      await service.close();
    },
  };
}
test('HTTP integration · ' + (settings.uri ? 'MongoDB' : 'memory'), async (t) => {
  const { request, login, stop } = await serve(settings);
  t.after(stop);
  const manager = await login('manager'),
    staff = await login('staff');
  const body = {
    sku: 'ORANGE',
    name: 'Orange',
    category: 'Produce',
    quantity: 4,
    lot: 'AA001',
    expiry: '2026-12-24',
    cost: '30',
    price: '38',
    unit: 'pc',
    verified: true,
    requestId: randomUUID(),
  };
  await t.test('Unauthenticated or incorrect login fails', async () => {
    assert.equal((await request('store')).status, 401);
    assert.equal((await request('login', { name: '__proto__', password: 'wrong' })).status, 401);
  });
  await t.test('Staff receipt appears once in manager inventory', async () => {
    assert.equal((await request('actions/receive', body, staff)).status, 201);
    assert.equal((await request('actions/receive', body, staff)).data.replayed, true);
    assert.equal((await request('store', null, manager)).data.batches.length, 1);
  });
  const batchId = (await request('store', null, manager)).data.batches[0].id;
  await t.test(
    'Manager price preview is read-only and approval validates minimum and revision',
    async () => {
      assert.equal((await request('pricing', { batchId }, staff)).status, 403);
      const preview = await request('pricing', { batchId, daily: 1, lift: 10 }, manager);
      assert.equal(preview.status, 200);
      assert.equal(preview.data.rows.length, 5);
      const payload = { batchId, percent: 5, expectedDay: day, expectedRev: preview.data.rev };
      for (const extra of [{ minimum: 20 }, { minimum: 1, expectedRev: 0 }]) {
        assert.equal(
          (await request('actions/price', { ...payload, ...extra, requestId: randomUUID() }, manager))
            .status,
          409
        );
      }
      assert.equal((await request('store', null, manager)).data.rev, preview.data.rev);
    }
  );
  await t.test('Manager-only pricing, ordering, disposal and export', async () => {
    for (const kind of ['order', 'price', 'cancel', 'waste'])
      assert.equal((await request('actions/' + kind, { requestId: randomUUID() }, staff)).status, 403);
    assert.equal((await request('export/inventory', null, staff)).status, 403);
    assert.match((await request('export/inventory', null, manager)).data, /ORANGE/);
    assert.equal(
      (await request('actions/price', { batchId, percent: 5, requestId: randomUUID() }, manager)).status,
      201
    );
  });
  await t.test('Only one of eight concurrent last-stock purchases succeeds', async () => {
    const x = { sku: 'ORANGE', quantity: 4 },
      q = (await request('quote', x, staff)).data;
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        request('actions/sale', { ...x, confirmation: q.confirmation, requestId: randomUUID() }, staff)
      )
    );
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 7);
    const stock = (await request('store', null, manager)).data;
    assert.equal(stock.batches[0].qty, 0);
    assert.equal(stock.events.filter((e) => e.kind === 'sale').length, 1);
  });
  await t.test('Order cancellation and CSV formula neutralization', async () => {
    const order = { requestId: randomUUID(), sku: 'ORANGE', quantity: 6, due: '2026-12-21' };
    assert.equal((await request('actions/order', order, manager)).status, 201);
    assert.equal(
      (await request('actions/cancel', { requestId: randomUUID(), orderId: order.requestId }, manager))
        .status,
      201
    );
    await request(
      'actions/receive',
      { ...body, name: '=1+1', sku: 'A009', requestId: randomUUID() },
      manager
    );
    assert.ok((await request('export/inventory', null, manager)).data.includes("'=1+1"));
  });
  await t.test('Logout invalidates session', async () => {
    await request('logout', {}, manager);
    assert.equal((await request('store', null, manager)).status, 401);
  });
});
test('File demo survives restart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'egtest-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const opts = { ...settings, uri: null, file: join(dir, 'test.json'), initial: demo(day) };
  const a = await serve(opts),
    token = await a.login('manager');
  await a.request(
    'actions/waste',
    { batchId: 'MILK-01-0', quantity: 3, reason: 'Leak', requestId: randomUUID() },
    token
  );
  await a.stop();
  const b = await serve(opts);
  t.after(b.stop);
  assert.equal((await b.request('store', null, await b.login('staff'))).data.batches[0].qty, 97);
});
if (settings.mlUrl)
  test('Flask to Express forecasting', async (t) => {
    const srv = await serve({ ...settings, initial: demo(day), dbName: settings.dbName + '_ml' });
    t.after(srv.stop);
    const plan = (await srv.request('plan', null, await srv.login('manager'))).data;
    assert.equal(plan.engine, 'service');
    assert.equal(plan.results[0].batches[0].risk, 40);
    assert.ok(plan.results.some((p) => p.forecast.model === 'Random forest'));
  });
