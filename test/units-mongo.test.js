import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createApp } from '../api/app.js';
if (process.env.TEST_MONGO_URI)
  test('Litres, past sales and reports survive an API restart with MongoDB', async (t) => {
    const accounts = { manager: randomUUID(), staff: randomUUID() };
    const options = {
      uri: process.env.TEST_MONGO_URI,
      dbName: 'units_' + randomUUID().replaceAll('-', ''),
      accounts,
      today: () => '2026-12-19',
      mlUrl: process.env.TEST_ML_URL,
    };
    async function start() {
      const app = await createApp(options);
      const srv = app.app.listen(0, '127.0.0.1');
      await once(srv, 'listening');
      const base = 'http://127.0.0.1:' + srv.address().port + '/api/';
      return {
        stop: async () => {
          await new Promise((resolve) => srv.close(resolve));
          await app.close();
        },
        req: async (path, token, body, status = 200) => {
          const r = await fetch(base + path, {
            method: body ? 'POST' : 'GET',
            headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
            body: body ? JSON.stringify(body) : undefined,
          });
          assert.equal(r.status, status, path);
          return path.startsWith('export/') ? r.text() : r.json();
        },
      };
    }
    let svc = await start();
    t.after(() => svc.stop());
    const phone = (await svc.req('login', '', { name: 'staff', password: accounts.staff })).token;
    const owner = (await svc.req('login', '', { name: 'manager', password: accounts.manager })).token;
    const sku = 'MILK',
      lot = 'M1',
      expiry = '2026-12-22';
    const batch = await svc.req(
      'actions/receive',
      phone,
      {
        sku,
        lot,
        expiry,
        unit: 'L',
        quantity: '1.25',
        verified: true,
        name: 'Milk',
        cost: 40,
        price: 60,
        requestId: randomUUID(),
      },
      201
    );
    const past = { sku, values: Array(14).fill('0.25'), requestId: randomUUID() };
    await svc.req('actions/prior', phone, past, 403);
    await svc.req('actions/prior', owner, past, 201);
    const item = { sku, lot, expiry, batchId: batch.event.batchId, quantity: '0.25' };
    const q = await svc.req('quote', phone, item);
    assert.equal(q.total, 1500);
    await svc.req(
      'actions/sale',
      phone,
      { ...item, requestId: randomUUID(), confirmation: q.confirmation },
      201
    );
    await svc.stop();
    svc = await start();
    const s = await svc.req('store', owner);
    assert.equal(s.role, 'manager');
    assert.equal(s.supportsPrior, true);
    assert.deepEqual(s.products[0].prior.values, Array(14).fill(250));
    assert.equal(s.batches[0].qty, 1000);
    const p = (await svc.req('plan', phone)).results[0];
    assert.equal(p.forecast.observed, 14);
    assert.equal(p.forecast.soldToday, 250);
    assert.equal(p.batches[0].risk, 500);
    assert.match(await svc.req('export/inventory', owner), /"1","L","40","60"/);
    const totals = await svc.req('export/sales', owner);
    assert.equal(totals.match(/"past daily total"/g)?.length, 14);
    assert.match(totals, /"0.25","L",""/);
    const ledger = await svc.req('export/ledger', owner);
    assert.equal(ledger.match(/"sale"/g)?.length, 1);
    assert.match(ledger, /"0.25","L"/);
    // Forecast history includes imported days, but these have no recorded selling price.
    const batchId = batch.event.batchId;
    const preview = await svc.req('pricing', owner, { batchId });
    assert.equal(preview.measured, null);
    assert.equal(preview.rows[0].left, 500);
    await svc.req(
      'actions/price',
      owner,
      {
        batchId,
        percent: 10,
        minimum: 13.5,
        expectedRev: preview.rev,
        expectedDay: preview.today,
        requestId: randomUUID(),
      },
      201
    );
    const updated = await svc.req('quote', phone, item);
    assert.equal(updated.total, 1350);
    await svc.req(
      'actions/sale',
      phone,
      { ...item, requestId: randomUUID(), confirmation: updated.confirmation },
      201
    );
    await svc.stop();
    svc = await start();
    const actual = await svc.req('pricing', owner, { batchId });
    assert.equal(actual.qty, 750);
    assert.equal(actual.minimum, 13.5);
    assert.equal(actual.active, 10);
    assert.deepEqual(actual.current, { since: '2026-12-19', sold: 250, revenue: 1350, profit: 350 });
    assert.deepEqual(actual.rows[0].actual, { sold: 250, revenue: 1500 });
    assert.deepEqual(actual.rows[2].actual, { sold: 250, revenue: 1350 });
  });
