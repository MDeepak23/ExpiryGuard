// Quantities use integer base units. Feed current batches in FEFO order. Today is
// the first selling day, and a batch is blocked at the start of its expiry date.
export function allocation(lots, daily = null, soldToday = 0) {
  let cumulative = 0;
  let sold = 0;
  let target = 0;
  return lots.map(({ days, qty }) => {
    if (days <= 0 || qty <= 0) return { target: null, remaining: null };
    cumulative += qty;
    target = Math.max(target, Math.ceil(cumulative / days));
    if (daily == null) return { target, remaining: null };
    // Earlier lots have already consumed part of this SKU's demand.
    const take = Math.min(
      qty,
      Math.max(0, Math.round(daily * (days - 1) + Math.max(0, daily - soldToday)) - sold)
    );
    sold += take;
    return { target, remaining: qty - take };
  });
}

// Used by the API and by the website during an upgrade from v2.
// Cumulative rounding ensures that whole items are never counted twice.
export function earlyPlan(recentRate, observed, soldToday = 0, engine = 'local') {
  const useToday = soldToday > 0 && !recentRate;
  const rate = useToday ? soldToday : recentRate;
  if (!Number.isFinite(rate) || rate < 0) return null;
  const cumulative = (n) => (n ? Math.round(rate * (n - 1) + Math.max(0, rate - soldToday)) : 0);
  return {
    source: useToday ? 'today' : 'recent',
    count: Math.min(7, observed || 0),
    engine: useToday ? 'today' : engine,
    rate,
    days: Array.from({ length: 14 }, (_, i) => cumulative(i + 1) - cumulative(i)),
  };
}
