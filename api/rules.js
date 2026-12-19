import { createHash, randomUUID } from 'node:crypto';
export class Problem extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export function check(ok, message, status) {
  if (!ok) throw new Problem(message, status);
}
export const dateInIndia = (now = new Date()) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(now);
export const shift = (d, n) => new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
export const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
export const scale = (p) => (p.unit === 'kg' ? 1000 : 1);
export const amount = (p, q, r) => Math.round((q * r) / scale(p));
export const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
export const empty = () => ({ rev: 0, products: [], batches: [], events: [], orders: [], history: [] });
export const byExpiry = (a, b) => a.expiry.localeCompare(b.expiry) || a.lot.localeCompare(b.lot);
export const live = (b, t) => b.qty > 0 && b.expiry > t;
export function clean(x, label, max = 60) {
  check(
    typeof x === 'string' && x.trim().length > 0 && x.trim().length <= max && !/[\x00-\x1f]/.test(x),
    'Check ' + label + '.'
  );
  return x.trim();
}
function code(x) {
  const v = clean(x, 'SKU or lot', 40).toUpperCase();
  check(/^[A-Z0-9][A-Z0-9_./-]*$/.test(v), 'Check the SKU or lot code.');
  return v;
}
export function date(x) {
  check(
    typeof x === 'string' &&
      /^20\d\d-\d\d-\d\d$/.test(x) &&
      Number.isFinite(Date.parse(x)) &&
      shift(x, 0) === x,
    'Enter a valid date (YYYY-MM-DD).'
  );
  return x;
}
function decimal(x, m, max, label) {
  const re = m === 1 ? /^\d{1,8}$/ : m === 100 ? /^\d{1,8}(\.\d{1,2})?$/ : /^\d{1,8}(\.\d{1,3})?$/;
  check(
    ['number', 'string'].includes(typeof x) && re.test(String(x)) && +x > 0 && +x <= max,
    'Check ' + label + ' and its decimal places.'
  );
  return Math.round(+x * m);
}
export const units = (p, q) => decimal(q, scale(p), 100000, 'quantity (' + p.unit + ')');
const price = (x) => decimal(x, 100, 100000, 'price');
function batch(s, id) {
  const b = s.batches.find((b) => b.id === id);
  check(b, 'Batch not found.', 404);
  return b;
}
export function product(s, sku) {
  const p = s.products.find((p) => p.sku === code(sku));
  check(p, 'Product not found.', 404);
  return p;
}
export function quote(s, x, today) {
  const p = product(s, x.sku),
    qty = units(p, x.quantity);
  const lots = s.batches
    .filter((b) => b.sku === p.sku && live(b, today) && (!x.batchId || b.id === x.batchId))
    .sort(byExpiry);
  let left = qty,
    total = 0,
    cost = 0;
  const lines = [];
  for (const b of lots) {
    if (!left) break;
    const n = Math.min(left, b.qty),
      value = amount(p, n, b.rate);
    lines.push({ id: b.id, lot: b.lot, expiry: b.expiry, qty: n, rate: b.rate, value });
    left -= n;
    total += value;
    cost += amount(p, n, b.cost);
  }
  check(!left, 'Insufficient sellable stock. Expired or empty lots cannot be sold.', 409);
  check(total > 0, 'Total is below one paise.');
  return { sku: p.sku, qty, lines, total, cost, confirmation: hash([today, p.sku, lines]) };
}
export function discounted(b, percent) {
  check([0, 5, 10, 15, 20].includes(percent), 'Choose a permitted percentage.');
  const r = Math.round((b.list * (100 - percent)) / 100);
  check(r >= b.cost, 'Below cost. This discount is blocked.', 409);
  return r;
}
export function apply(s, kind, x, user, today) {
  const id = x.requestId;
  check(typeof id === 'string' && /^[a-zA-Z0-9_-]{8,96}$/.test(id), 'A unique request ID is required.');
  check(['receive', 'sale', 'waste', 'price', 'order', 'cancel'].includes(kind), 'Unknown action.', 404);
  check(
    ['receive', 'sale'].includes(kind) || user.role === 'manager',
    'Manager approval required.',
    403
  );
  const fingerprint = hash([kind, user.name, Object.entries(x).sort(([a], [b]) => a.localeCompare(b))]);
  const previous = s.events.find((e) => e.id === id);
  if (previous) {
    check(previous.fingerprint === fingerprint, 'Request ID used by another action.', 409);
    return { event: previous, replayed: true };
  }
  const e = { id, kind, fingerprint, actor: user.name, day: today, at: new Date().toISOString() };
  if (kind === 'receive') {
    check(x.verified === true, 'Check the physical label and confirm the details.');
    const sku = code(x.sku),
      lot = code(x.lot),
      expiry = date(x.expiry);
    check(expiry > today, 'The expiry date must be after today.');
    check(
      !s.batches.some((b) => b.sku === sku && b.lot === lot),
      'This product and lot already exist.',
      409
    );
    let p = s.products.find((p) => p.sku === sku);
    const fresh = !p;
    if (!p) {
      check(['pc', 'kg'].includes(x.unit), 'Choose pieces or kilograms.');
      p = {
        sku,
        name: clean(x.name, 'product name'),
        category: clean(x.category || 'General', 'category', 30),
        unit: x.unit,
        lead: decimal(x.lead ?? 2, 1, 21, 'lead time'),
        since: today,
      };
    } else check(!x.unit || x.unit === p.unit, 'Use the original unit.');
    const qty = units(p, x.quantity),
      cost = price(x.cost),
      rate = price(x.price);
    check(rate >= cost, 'Selling price cannot be below cost.');
    if (x.orderId) {
      const o = s.orders.find((o) => o.id === x.orderId && o.status === 'open' && o.sku === sku);
      check(o && o.qty === qty, 'Receive the full matching open order or unlink it.', 409);
      o.status = 'received';
      o.closed = today;
      e.orderId = o.id;
    }
    const b = {
      id: randomUUID(),
      sku,
      lot,
      expiry,
      qty,
      received: qty,
      cost,
      rate,
      list: rate,
      arrived: today,
    };
    if (fresh) s.products.push(p);
    s.batches.push(b);
    Object.assign(e, { sku, lot, qty, batchId: b.id, expiry, cost, rate });
  } else if (kind === 'sale') {
    const q = quote(s, x, today);
    check(q.confirmation === x.confirmation, 'Allocation or price changed. Review checkout again.', 409);
    for (const l of q.lines) batch(s, l.id).qty -= l.qty;
    Object.assign(e, q);
  } else if (kind === 'waste') {
    const b = batch(s, x.batchId),
      p = product(s, b.sku),
      qty = units(p, x.quantity);
    check(qty <= b.qty, 'Write-off exceeds stock.', 409);
    const reason = clean(x.reason, 'reason', 120);
    b.qty -= qty;
    Object.assign(e, {
      sku: b.sku,
      batchId: b.id,
      lot: b.lot,
      qty,
      reason,
      cost: amount(p, qty, b.cost),
    });
  } else if (kind === 'price') {
    const b = batch(s, x.batchId);
    check(live(b, today), 'Only sellable lots can be repriced.', 409);
    const rate = discounted(b, x.percent);
    Object.assign(e, {
      sku: b.sku,
      batchId: b.id,
      lot: b.lot,
      oldRate: b.rate,
      percent: x.percent,
      rate,
    });
    b.rate = rate;
  } else if (kind === 'order') {
    const p = product(s, x.sku),
      qty = units(p, x.quantity),
      due = date(x.due);
    check(due > today, 'Choose a future delivery date.');
    s.orders.push({ id, sku: p.sku, qty, due, status: 'open' });
    Object.assign(e, { sku: p.sku, qty, due });
  } else {
    const o = s.orders.find((o) => o.id === x.orderId && o.status === 'open');
    check(o, 'Order is no longer open.', 409);
    o.status = 'cancelled';
    o.closed = today;
    Object.assign(e, { sku: o.sku, qty: o.qty, orderId: o.id });
  }
  if (kind === 'sale' || kind === 'waste')
    e.soldOut = !s.batches.some((b) => b.sku === e.sku && live(b, today));
  s.events.push(e);
  s.rev++;
  return { event: e, replayed: false };
}
export function alerts(s, today) {
  return s.batches
    .filter((b) => b.qty > 0 && days(today, b.expiry) <= 7)
    .sort(byExpiry)
    .map((b) => ({
      id: b.id,
      sku: b.sku,
      lot: b.lot,
      qty: b.qty,
      expiry: b.expiry,
      days: days(today, b.expiry),
    }));
}
