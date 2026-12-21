import { allocation, earlyPlan } from './pace.js';
import { shift, amount, byExpiry, days, discounted, hash, live, scale } from './rules.js';
// Reconstruct completed daily records, including zero sales and stockout flags.
export function history(s, p, today) {
  const map = new Map(),
    archive = new Set(),
    removed = new Map();
  const entered = p.prior?.values ?? [];
  for (let i = Math.min(180, days(p.since, today) + entered.length); i > 0; i--) {
    const day = shift(today, -i);
    map.set(day, { day, qty: 0, price: 0, censored: false });
  }
  for (const r of s.history)
    if (r.sku === p.sku && map.has(r.day)) {
      archive.add(r.day);
      map.set(r.day, { ...r });
    }
  const lots = s.batches.filter((b) => b.sku === p.sku),
    remaining = new Map(lots.map((b) => [b.id, b.received]));
  entered.forEach((q, i) => {
    const day = shift(p.since, i - entered.length);
    if (map.has(day) && !archive.has(day)) {
      archive.add(day);
      map.set(day, { day, qty: q ?? 0, price: lots[0]?.list ?? 0, censored: q == null, prior: true });
    }
  });
  for (const b of lots) {
    const row = map.get(b.arrived);
    if (row && !row.price) row.price = b.list;
  }
  for (const e of s.events)
    if (e.sku === p.sku && e.day < today) {
      const r = map.get(e.day);
      if (r && e.kind === 'sale') {
        r.qty += e.qty;
        r.price = Math.round((e.total * scale(p)) / e.qty);
      }
      if (r && e.soldOut) r.censored = true;
      const moves =
        e.kind === 'sale' ? e.lines : e.kind === 'waste' ? [{ id: e.batchId, qty: e.qty }] : [];
      for (const m of moves) {
        if (!r) remaining.set(m.id, remaining.get(m.id) - m.qty);
        else {
          if (!removed.has(e.day)) removed.set(e.day, []);
          removed.get(e.day).push(m);
        }
      }
    }
  let lastPrice = 0;
  for (const [day, r] of map) {
    if (
      !archive.has(day) &&
      !lots.some((b) => b.arrived <= day && b.expiry > day && remaining.get(b.id) > 0)
    )
      r.censored = true;
    for (const m of removed.get(day) || []) remaining.set(m.id, remaining.get(m.id) - m.qty);
    if (r.price) lastPrice = r.price;
    else r.price = lastPrice;
  }
  return [...map.values()];
}
export function baseline(rows, horizon, offline = false) {
  const valid = rows.filter((r) => !r.censored);
  if (valid.length < 14 || rows.slice(-14).filter((r) => r.censored).length > 3)
    return {
      model: 'Date only',
      values: [],
      reason: 'Need 14 observed days and at most 3 stockout days in the last 14.',
      offline: offline && valid.length > 0,
    };
  const n = valid.slice(-7).reduce((v, r) => v + r.qty, 0) / 7;
  return { model: 'Moving average', values: Array(horizon).fill(Math.round(n)), offline };
}
export function project(s, p, today, f) {
  const lots = s.batches.filter((b) => b.sku === p.sku && live(b, today)).sort(byExpiry);
  const stock = lots.map((b) => ({ ...b })),
    pending = s.orders.filter((o) => o.sku === p.sku && o.status === 'open');
  const sold = s.events
    .filter((e) => e.kind === 'sale' && e.sku === p.sku && e.day === today)
    .reduce((v, e) => v + e.qty, 0);
  const values = f.values.map((v, i) => Math.max(0, Math.round(v) - (i === 0 ? sold : 0)));
  let before = 0,
    reorder = 0,
    incoming = 0;
  for (let i = 0; i < values.length; i++) {
    const day = shift(today, i);
    for (const o of pending) if (o.due === day) incoming += o.qty;
    let need = values[i];
    for (const b of stock) {
      if (b.expiry <= day) continue;
      const n = Math.min(need, b.qty);
      b.qty -= n;
      need -= n;
      if (!need) break;
    }
    // Pending lots have no verified expiry yet. Treat them as longer-lived than existing stock.
    const incomingUse = Math.min(need, incoming);
    incoming -= incomingUse;
    need -= incomingUse;
    if (i < p.lead) before += need;
    else if (i < p.lead + 7) reorder += need;
  }
  // The model has a 90-day limit. Extend only the unsold stock beyond
  // that window using the recent daily mean, never a second 90-day allocation.
  const tail =
    values.length === 90 && f.recentRate != null
      ? allocation(
          stock.map((b) => ({ qty: b.qty, days: days(today, b.expiry) - 90 })),
          f.recentRate
        )
      : null;
  const targets = allocation(lots.map((b) => ({ qty: b.qty, days: days(today, b.expiry) })));
  // Early estimates never trigger automatic buying or markdown recommendations.
  const starter = values.length
    ? null
    : earlyPlan(f.early?.rate ?? f.recentRate, f.observed, sold, f.early ? 'service' : 'local');
  const earlyLots =
    starter &&
    allocation(
      lots.map((b) => ({ qty: b.qty, days: days(today, b.expiry) })),
      starter.rate,
      sold
    );
  // Demand available to a batch, before capping it at its current quantity.
  // Earlier FEFO allocations must not be counted twice in the pricing view.
  let used = 0;
  const batches = lots.map((b, i) => {
    const left = days(today, b.expiry),
      extended = left > 90 && tail != null,
      risk = left <= values.length ? stock[i].qty : extended ? (tail[i].remaining ?? 0) : null;
    const cumulativeDemand = starter
      ? Math.round(starter.rate * (left - 1) + Math.max(0, starter.rate - sold))
      : !values.length
        ? null
        : values.slice(0, left).reduce((v, q) => v + q, 0) +
          (extended ? Math.round((left - 90) * f.recentRate) : 0);
    const availableDemand = cumulativeDemand === null ? null : Math.max(0, cumulativeDemand - used);
    used += b.qty - (risk ?? earlyLots?.[i].remaining ?? b.qty);
    const offered = risk > 0 && left <= 7 ? (left <= 1 ? 20 : left <= 2 ? 15 : left <= 4 ? 10 : 5) : 0;
    let suggestion = 0,
      blocked = false;
    if (offered) {
      try {
        if (discounted(b, offered) < b.rate) suggestion = offered;
      } catch {
        blocked = true;
      }
    }
    return {
      id: b.id,
      risk,
      availableDemand,
      extended,
      days: left,
      target: targets[i].target,
      earlyLeft: starter ? earlyLots[i].remaining : null,
      projectedCost: risk === null ? null : amount(p, risk, b.cost),
      suggestion,
      blocked,
      offered,
    };
  });
  return {
    sku: p.sku,
    forecast: {
      ...f,
      model: starter ? 'Early estimate' : f.model,
      soldToday: sold,
      values: values.slice(0, 14),
    },
    starter,
    batches,
    reorder: values.length ? reorder : null,
    before: values.length ? before : null,
    incoming: pending
      .filter((o) => o.due >= today && days(today, o.due) < p.lead + 7)
      .reduce((v, o) => v + o.qty, 0),
    due: shift(today, p.lead),
  };
}
export function planner(url) {
  const cache = new Map();
  async function predict(rows, horizon) {
    const fallback = baseline(rows, horizon, !!url);
    const partial = fallback.values.length === 0;
    if (!url || (partial && !rows.some((r) => !r.censored))) return fallback;
    const key = hash([rows, horizon]);
    if (cache.has(key)) return cache.get(key);
    try {
      const response = await fetch(url + '/forecast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows, horizon }),
        signal: AbortSignal.timeout(6000),
      });
      const f = await response.json();
      if (!response.ok || !Array.isArray(f.values)) throw Error();
      if (partial) {
        const count = Math.min(7, rows.filter((r) => !r.censored).length);
        if (
          f.values.length ||
          f.early?.count !== count ||
          !Number.isFinite(f.early.rate) ||
          f.early.rate < 0 ||
          f.early.rate > 1e8
        )
          throw Error();
      } else if (
        f.values.length !== horizon ||
        !f.values.every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e8)
      )
        throw Error();
      if (cache.size >= 150) cache.clear();
      cache.set(key, f);
      return f;
    } catch {
      return fallback;
    }
  }
  return async (s, today) => {
    const results = [];
    let failed = false;
    for (const p of s.products) {
      const rows = history(s, p, today),
        horizon = Math.min(
          90,
          Math.max(
            14,
            p.lead + 7,
            ...s.batches.filter((b) => b.sku === p.sku && b.qty > 0).map((b) => days(today, b.expiry))
          )
        );
      const f = failed ? baseline(rows, horizon, true) : await predict(rows, horizon);
      if (f.offline) failed = true;
      const valid = rows.filter((r) => !r.censored);
      const recent = valid.slice(-7);
      results.push(
        project(s, p, today, {
          ...f,
          observed: valid.length,
          stockouts14: rows.slice(-14).filter((r) => r.censored).length,
          recentRate: recent.length ? recent.reduce((n, r) => n + r.qty, 0) / recent.length : null,
        })
      );
    }
    return { today, rev: s.rev, results, engine: failed ? 'fallback' : url ? 'service' : 'local' };
  };
}
