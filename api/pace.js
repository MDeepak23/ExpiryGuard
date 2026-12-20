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
