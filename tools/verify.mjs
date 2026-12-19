import { verifySale } from './verify-sale.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync, cpSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
const dir = mkdtempSync(join(tmpdir(), 'ExpiryGuard-'));
cpSync('dist', join(dir, 'dist'), { recursive: true });
const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const port = probe.address().port;
await new Promise((r) => probe.close(r));
const child = spawn(process.execPath, [resolve('dist-demo.cjs')], {
  cwd: dir,
  env: { ...process.env, PORT: String(port), OPEN_BROWSER: '0', ML_URL: '' },
  stdio: 'inherit',
});
const exited = once(child, 'exit');
const base = 'http://127.0.0.1:' + port + '/api/';
try {
  let token = '';
  async function request(path, body) {
    const r = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5000),
    });
    const json = await r.json();
    assert.ok(r.ok, json.error);
    return json;
  }
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if ((await request('health')).demo) break;
    } catch {
      if (child.exitCode !== null) throw Error('Demo process stopped.');
    }
    await sleep(150);
  }
  assert.match(await (await fetch(new URL('/', base))).text(), /ExpiryGuard/);
  token = (await request('login', { name: 'staff', password: 'Demo-Staff-11' })).token;
  const before = await request('store');
  assert.equal(before.products.length, 12);
  assert.equal((await request('plan')).results[0].batches[0].risk, 40);
  const payload = { sku: 'MILK-01', quantity: 2, requestId: randomUUID() };
  payload.confirmation = (await request('quote', payload)).confirmation;
  await request('actions/sale', payload);
  assert.equal((await request('actions/sale', payload)).replayed, true);
  assert.equal((await request('store')).batches[0].qty, 98);
  if (before.today < '2028-12-31') {
    const receipt = {
      sku: 'EGDEMO01',
      name: 'Oat flour',
      lot: 'EG271',
      expiry: '2028-12-31',
      unit: 'kg',
      quantity: '1.25',
      cost: '38',
      price: '50',
      verified: true,
      requestId: randomUUID(),
    };
    await request('actions/receive', receipt);
    assert.throws(() => verifySale({ ...before, demo: true }), /not found/);
    const batchState = await request('store');
    assert.throws(() => verifySale(batchState), /confirmed sale/);
    const sale = { sku: receipt.sku, quantity: '0.5', requestId: randomUUID() };
    sale.confirmation = (await request('quote', sale)).confirmation;
    await request('actions/sale', sale);
    console.log('Isolated sample check. ' + verifySale(await request('store')));
  }
  await request('logout', {});
  console.log(
    'PASS · Standalone demo home, login, forecast, checkout, duplicate retry and persisted quantity.'
  );
} finally {
  if (child.exitCode === null) child.kill();
  await exited;
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
