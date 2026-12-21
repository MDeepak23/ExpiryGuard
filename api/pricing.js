import {
  amount,
  byExpiry,
  check,
  days,
  live,
  marginFloor,
  meetsFloor,
  priceAt,
  priceSteps,
  product,
  scale,
  units,
} from './rules.js';
import { history } from './plan.js';
import { allocation } from './pace.js';

// Compare complete trading days on this SKU. Use only days with one price
// and one eligible lot. Imported totals have no verified price information.
function observedResponse(s, p, today) {
  const stock = new Map(),
    groups = new Map();
  const daily = new Map();
  for (const e of s.events) {
    if (e.sku !== p.sku || e.day >= today) continue;
    if (!daily.has(e.day)) daily.set(e.day, []);
    daily.get(e.day).push(e);
  }
  const allowed = new Set(
    history(s, p, today)
      .slice(-90)
      .filter((r) => !r.prior && !r.censored)
      .map((r) => r.day)
  );
  const byDate = [...new Set([...daily.keys(), ...allowed])].sort();
  for (const date of byDate) {
    let changed = false,
      sold = 0;
    for (const [id, b] of stock) if (b.qty === 0 || b.expiry <= date) stock.delete(id);
    for (const e of daily.get(date) ?? []) {
      if (e.kind === 'receive') {
        stock.set(e.batchId, { qty: e.qty, expiry: e.expiry, price: e.rate, list: e.rate, percent: 0 });
        changed = true;
      } else if (e.kind === 'price') {
        const lot = stock.get(e.batchId);
        if (lot) {
          lot.price = e.rate;
          lot.percent = e.percent;
        }
        changed = true;
      } else if (e.kind === 'waste') {
        const lot = stock.get(e.batchId);
        if (lot) lot.qty -= e.qty;
        changed = true;
      } else if (e.kind === 'sale') {
        for (const line of e.lines) {
          const lot = stock.get(line.id);
          if (!lot || lot.price !== line.rate) {
            changed = true;
            continue;
          }
          lot.qty -= line.qty;
          sold += line.qty;
        }
      }
    }
    if (changed || !allowed.has(date) || stock.size !== 1) continue;
    const b = stock.values().next().value;
    if (b.qty <= 0) continue;
    if (!groups.has(b.list)) groups.set(b.list, new Map());
    const prices = groups.get(b.list);
    const step = b.price === b.list ? 0 : b.percent;
    if (!prices.has(step)) prices.set(step, { n: 0, total: 0 });
    const bucket = prices.get(step);
    bucket.n++;
    bucket.total += sold;
  }
  return groups;
}
function liftFrom(prices) {
  const base = prices?.get(0);
  if (!base || base.n < 3 || !base.total) return null;
  let sum = 0,
    n = 0;
  for (const [pct, g] of prices) {
    if (!pct || g.n < 3) continue;
    sum += (g.n * (g.total / g.n / (base.total / base.n) - 1) * 500) / pct;
    n += g.n;
  }
  // Do not assume that a discount caused an observed sales difference.
  return n
    ? {
        regular: base.n,
        discounted: n,
        lift: Math.max(0, Math.min(100, Math.round((sum / n) * 100) / 100)),
      }
    : null;
}

function actuals(s, b) {
  const totals = new Map();
  let current = { since: b.arrived, sold: 0, revenue: 0, profit: 0 },
    percent = b.markdown ?? 0;
  for (const e of s.events) {
    if (e.kind === 'price' && e.batchId === b.id) {
      current = { since: e.day, sold: 0, revenue: 0, profit: 0 };
      percent = e.percent;
    }
    if (e.kind !== 'sale' || e.sku !== b.sku) continue;
    for (const line of e.lines) {
      if (line.id !== b.id) continue;
      current.sold += line.qty;
      current.revenue += line.value;
      current.profit += line.value - amount(product(s, b.sku), line.qty, b.cost);
      const a = totals.get(line.rate) ?? { sold: 0, revenue: 0 };
      a.sold += line.qty;
      a.revenue += line.value;
      totals.set(line.rate, a);
    }
  }
  return { totals, current, percent };
}
const present = (n) => n !== '' && n != null;
export async function priceReview(s, today, input, predict) {
  const b = s.batches.find((x) => x.id === input.batchId);
  check(b, 'Batch not found.', 404);
  check(live(b, today), 'Only sellable lots can be repriced.', 409);
  const p = product(s, b.sku),
    unit = scale(p);
  const minimum = present(input.minimum) ? marginFloor(input.minimum) : (b.marginBps ?? 1000);
  const custom = present(input.daily),
    manualLift = present(input.lift);
  const daily = custom
    ? /^0(?:\.0{1,3})?$/.test(String(input.daily)) && ['string', 'number'].includes(typeof input.daily)
      ? 0
      : units(p, input.daily)
    : null;
  const { totals, current, percent } = actuals(s, b);
  const measured = liftFrom(observedResponse(s, p, today).get(b.list));
  if (manualLift)
    check(
      ['string', 'number'].includes(typeof input.lift) &&
        /^\d{1,3}(\.\d{1,2})?$/.test(String(input.lift)) &&
        +input.lift <= 100,
      'Enter extra demand from 0 to 100%.'
    );
  const lift = manualLift ? marginFloor(input.lift) / 100 : (measured?.lift ?? 0);
  const a = (await predict({ ...s, products: [p] }, today)).results[0];
  const lot = a.batches.find((r) => r.id === b.id);
  const now = lot.risk ?? lot.earlyLeft;
  const example = now == null && !custom;
  let demand = lot.availableDemand;
  if (custom || example) {
    const rate = custom ? daily : Math.round(lot.target * 0.75);
    const queue = s.batches.filter((l) => l.sku === b.sku && live(l, today)).sort(byExpiry);
    const earlier = queue
      .slice(
        0,
        queue.findIndex((l) => l.id === b.id)
      )
      .map((l) => ({ days: days(today, l.expiry), qty: l.qty }));
    const allocations = allocation(earlier, rate);
    demand = Math.max(
      0,
      rate * lot.days - earlier.reduce((sum, l, i) => sum + l.qty - allocations[i].remaining, 0)
    );
  }
  const initial = amount(p, b.qty, b.cost);
  const rows = priceSteps.map((n) => {
    const price = priceAt(b, n),
      gain = price - b.cost;
    const ratio = (100 + (lift * n) / 5) / (100 + (lift * percent) / 5);
    const sold =
      price === b.rate && !custom && !example
        ? b.qty - now
        : Math.min(b.qty, Math.round(demand * (price === b.rate ? 1 : ratio)));
    const left = b.qty - sold,
      revenue = amount(p, sold, price),
      profit = revenue - amount(p, sold, b.cost);
    const blocked =
      price < b.cost
        ? 'Below cost. This discount is blocked.'
        : !meetsFloor(price, b.cost, minimum)
          ? 'Below your minimum gross margin.'
          : null;
    return {
      percent: n,
      price,
      sold,
      left,
      revenue,
      profit,
      unitProfit: gain,
      margin: Math.round((gain * 10000) / price) / 100,
      afterWaste: revenue - initial,
      blocked,
      actual: totals.get(price) ?? { sold: 0, revenue: 0 },
    };
  });
  const active =
    rows.find((r) => r.percent === percent && r.price === b.rate) ??
    rows.find((r) => r.price === b.rate);
  const best = rows
    .filter((r) => !r.blocked && r.price <= b.rate && r.unitProfit > 0)
    .sort(
      (x, y) =>
        x.left - y.left || y.afterWaste - x.afterWaste || y.price - x.price || x.percent - y.percent
    )[0];
  const suggestion = example || !best || !best.sold ? null : best.percent;
  const advice = example
    ? 'Enter a daily rate or record sales to compare realistic prices.'
    : !best
      ? 'No markdown keeps a positive profit within your margin limit.'
      : !best.sold
        ? 'No sales projected. Check your daily rate before reducing the price.'
        : best.left === 0
          ? best.price === b.rate
            ? 'Keep the current price to clear this lot.'
            : best.percent + '% is the smallest discount projected to clear this lot.'
          : best.price === b.rate
            ? 'Keep the current price. No allowed discount is projected to sell more.'
            : best.percent +
              '% leaves the least stock within your margin limit. No option clears this lot.';
  const basis = custom
    ? 'Your daily rate from now'
    : example
      ? 'Example at 75% of the daily target'
      : a.forecast.model;
  const response = manualLift
    ? 'Your assumption'
    : measured
      ? 'Observed sales comparison'
      : 'No proven increase';
  return {
    rev: s.rev,
    today,
    sku: p.sku,
    batchId: b.id,
    lot: b.lot,
    unit: p.unit,
    expiry: b.expiry,
    days: lot.days,
    qty: b.qty,
    list: b.list,
    cost: b.cost,
    price: b.rate,
    minimum: minimum / 100,
    daily: daily == null ? null : daily / unit,
    lift,
    measured,
    manualLift,
    target: lot.target,
    source: basis,
    example,
    scenario: custom || example || manualLift,
    response,
    active: active.percent,
    current,
    rows,
    suggestion,
    advice,
  };
}
