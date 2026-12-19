import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Check only the sample card on a running local demo. Never create or modify stock.
export function verifySale(store) {
  assert.equal(store.demo, true, 'The sample check requires demo mode.');
  const sku = 'EGDEMO01',
    lot = 'EG271';
  const product = store.products.find((p) => p.sku === sku);
  const b = store.batches.find((b) => b.sku === sku && b.lot === lot);
  assert.ok(product && b, 'Sample lot EG271 was not found under EGDEMO01.');
  assert.equal(product.unit, 'kg', 'Choose Kilograms for Oat flour.');
  assert.equal(b.expiry, '2028-12-31', 'The expiry date differs from the sample label.');
  assert.equal(b.received, 1250, 'Expected a receipt of 1.25 kg.');
  assert.equal(b.cost, 3800, 'Expected a cost of INR 38/kg.');
  assert.equal(b.list, 5000, 'Expected a selling price of INR 50/kg.');
  const receipts = store.events.filter((e) => e.kind === 'receive' && e.batchId === b.id);
  const sales = store.events.filter((e) => e.kind === 'sale' && e.lines.some((l) => l.id === b.id));
  assert.equal(receipts.length, 1, 'Expected one receipt.');
  assert.equal(sales.length, 1, 'Expected one confirmed sale from lot EG271.');
  const sale = sales[0];
  assert.equal(sale.lines.length, 1, 'Expected one lot for this sale.');
  assert.equal(sale.qty, 500, 'Expected a 0.50 kg sale.');
  assert.equal(sale.total, 2500, 'Expected INR 25 at checkout.');
  assert.equal(b.qty, 750, 'Expected 0.75 kg remaining.');
  return 'PASS  EGDEMO01 / EG271   1.25 kg in, 0.50 kg sold for INR 25, 0.75 kg left.';
}

async function checkLocal() {
  let token;
  async function api(path, data) {
    const res = await fetch('http://127.0.0.1:3030/api/' + path, {
      method: data ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: 'Bearer ' + token }),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    if (!res.ok) throw Error('Local service returned HTTP ' + res.status);
    return res.json();
  }
  assert.equal((await api('health')).demo, true, 'Start the demo first.');
  try {
    token = (await api('login', { name: 'staff', password: 'Demo-Staff-11' })).token;
    const snapshot = await api('store');
    console.log(verifySale(snapshot));
    console.log('Checked local ' + snapshot.mode + ' data. Verify the camera reading separately.');
  } finally {
    if (token) await api('logout', {});
  }
}
if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkLocal().catch((error) => {
    console.error('Check incomplete. ' + error.message);
    process.exitCode = 1;
  });
}
