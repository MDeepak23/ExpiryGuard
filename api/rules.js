import { factor, unitNames } from './units.js';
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
export const scale = factor;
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
  check(p, 'This product is not registered in this store.', 404);
  return p;
}
export function quote(s, x, today) {
  const p = product(s, x.sku),
    qty = units(p, x.quantity);
  // Older web checkouts send an empty ID for the explicit automatic option.
  if (x.lot != null || x.expiry != null) check(x.batchId, 'Choose the printed lot for this sale.', 409);
  if (x.batchId != null && x.batchId !== '') {
    const b = s.batches.find((b) => b.id === x.batchId && b.sku === p.sku);
    check(b, 'This batch is not registered for this product in your store.', 404);
    check(b.expiry > today, 'Expired lot. Choose an unexpired batch.', 409);
    check(b.qty > 0, 'This batch is sold out.', 409);
    check(x.lot == null || code(x.lot) === b.lot, 'The printed lot does not match this batch.', 409);
    check(
      x.expiry == null || x.expiry === b.expiry,
      'The printed expiry does not match this batch.',
      409
    );
  }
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
// Each physical lot can occur once. Review is read-only. Confirmation
// re-quotes every item before making a single optimistic MongoDB commit.
export function quoteCart(s, items, today) {
  check(
    Array.isArray(items) && items.length > 0 && items.length <= 50,
    'Add 1 to 50 different batches.'
  );
  const seen = new Set();
  const sales = items.map((item) => {
    check(
      item && typeof item.batchId === 'string' && item.batchId.length && item.lot,
      'Choose the printed lot for each item.'
    );
    check(!seen.has(item.batchId), 'Combine quantities for the same batch.');
    seen.add(item.batchId);
    return quote(s, item, today);
  });
  const total = sales.reduce((n, q) => n + q.total, 0);
  check(Number.isSafeInteger(total), 'Sale total too large.');
  return { sales, total, confirmation: hash([today, sales.map((q) => q.confirmation)]) };
}

export const priceSteps = [0, 5, 10, 15, 20];
export function marginFloor(value) {
  check(
    ['number', 'string'].includes(typeof value) &&
      /^\d{1,3}(\.\d{1,2})?$/.test(String(value)) &&
      +value <= 100,
    'Enter a minimum gross margin from 0 to 100%.'
  );
  return Math.round(+value * 100);
}
export const priceAt = (b, percent) => Math.round((b.list * (100 - percent)) / 100);
export const meetsFloor = (rate, cost, bps) => (rate - cost) * 10000 >= rate * bps;
export function discounted(b, percent) {
  check(priceSteps.includes(percent), 'Choose a permitted percentage.');
  const r = priceAt(b, percent);
  check(r >= b.cost, 'Below cost. This discount is blocked.', 409);
  return r;
}
export function apply(s, kind, x, user, today) {
  const id = x.requestId;
  check(typeof id === 'string' && /^[a-zA-Z0-9_-]{8,96}$/.test(id), 'A unique request ID is required.');
  check(
    ['receive', 'sale', 'cart', 'waste', 'price', 'order', 'cancel', 'prior'].includes(kind),
    'Unknown action.',
    404
  );
  check(
    ['receive', 'sale', 'cart'].includes(kind) || user.role === 'manager',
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
  if (kind === 'cart') {
    const q = quoteCart(s, x.items, today);
    check(q.confirmation === x.confirmation, 'Prices or stock changed. Review the cart again.', 409);
    for (const sale of q.sales) {
      for (const l of sale.lines) batch(s, l.id).qty -= l.qty;
    }
    // Keep one ordinary sale per line so analytics, exports and previous apps
    // automatically see the same quantities. Only the first owns the retry ID.
    const events = q.sales.map((sale, i) => ({
      ...e,
      kind: 'sale',
      id: i ? randomUUID() : id,
      receiptId: id,
      ...sale,
      soldOut: !s.batches.some((b) => b.sku === sale.sku && live(b, today)),
    }));
    s.events.push(...events);
    s.rev++;
    return { event: events[0], replayed: false };
  }
  if (kind === 'prior') {
    // No overlap with tracked days and no inventory or financial effects.
    const p = product(s, x.sku);
    check(
      (p.prior?.id ?? null) === (x.previousId ?? null),
      'Past sales changed. Refresh before editing.',
      409
    );
    check(Array.isArray(x.values) && x.values.length <= 90, 'Enter up to 90 daily totals.');
    check(x.values.length || p.prior, 'Enter at least one day.');
    check(
      !x.values.length || days(p.since, today) + x.values.length <= 180,
      'Past sales must fit within the last 180 days.'
    );
    const values = x.values.map((v) => {
      if (v === null) return null;
      if (v === 0 || v === '0' || (scale(p) === 1000 && typeof v === 'string' && /^0\.0{1,3}$/.test(v)))
        return 0;
      return units(p, v);
    });
    check(!values.length || values.some((v) => v !== null), 'Enter an observed day.');
    if (values.length) p.prior = { id, values };
    else delete p.prior;
    Object.assign(e, {
      sku: p.sku,
      reason: values.length
        ? 'Past sales · ' + values.length + ' days through ' + shift(p.since, -1)
        : 'Past sales removed',
    });
  } else if (kind === 'receive') {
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
      check(typeof x.unit === 'string' && Object.hasOwn(unitNames, x.unit), 'Choose a supported unit.');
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
    if (x.expectedRev !== undefined || x.expectedDay !== undefined) {
      check(
        x.expectedRev === s.rev && x.expectedDay === today,
        'Stock or pricing changed. Reopen this lot before approving.',
        409
      );
    }
    const rate = discounted(b, x.percent);
    const floor = x.minimum == null ? (b.marginBps ?? 0) : marginFloor(x.minimum);
    check(meetsFloor(rate, b.cost, floor), 'Below your minimum gross margin.', 409);
    b.marginBps = floor;
    b.markdown = x.percent;
    e.minimum = floor / 100;
    e.qtyAtChange = b.qty;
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
