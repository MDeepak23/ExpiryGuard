"""Paired synthetic experiment with identical demand and logistics across policies."""

from datetime import date, timedelta
import csv, json, random
from pathlib import Path
from statistics import mean
from model import forecast

OUT = Path(__file__).resolve().parents[1] / "results"
LEAD, INTERVAL, N = 2, 7, 56
START = date(2026, 1, 1)


def take(lots, day, amount):
    for lot in sorted(lots):
        if lot[0] <= day:
            continue
        count = min(lot[1], amount)
        lot[1] -= count
        amount -= count
        if amount == 0:
            break
    return amount


def projected_order(lots, day, prediction):
    sim = [lot.copy() for lot in lots]
    qty = 0
    for i, expected in enumerate(prediction):
        missing = take(sim, day + i, expected)
        if i >= LEAD:
            qty += missing
    return qty


def series(seed, regime):
    rng = random.Random(seed)
    level = 5 + seed % 12
    amounts = []
    for d in range(-90, N):
        slope = max(0, d) / N
        factor = 1 + {"steady": 0, "rising": 0.6, "falling": -0.5}[regime] * slope
        units = (
            level * factor * (1.35 if (START + timedelta(days=d)).weekday() > 4 else 1)
        )
        amounts.append(max(0, round(rng.gauss(units, level * 0.15))))
    return amounts[:90], amounts[90:]


def observation(day, q, censored):
    return dict(
        day=str(START + timedelta(days=day)), qty=q, price=3000, censored=censored
    )


def simulate(seed, regime, policy):
    train, demand = series(seed, regime)
    records = [observation(i - 90, q, False) for i, q in enumerate(train)]
    fixed = round(mean(train) * INTERVAL)
    received = round(mean(train) * 3)
    life = 7 + seed % 4
    lots = [[3, received]]
    deliveries = {}
    waste = unmet = sold = stockout_days = fallbacks = 0
    for d, q in enumerate(demand):
        waste += sum(n for exp, n in lots if exp <= d)
        lots = [b for b in lots if b[0] > d and b[1]]
        if deliveries.get(d):
            lots.append([d + life, deliveries[d]])
            received += deliveries[d]
        if d % INTERVAL == 0:
            quantity = fixed
            if policy == "forecast":
                pred = forecast(records, LEAD + INTERVAL)["values"]
                if pred:
                    quantity = projected_order(lots, d, pred)
                else:
                    fallbacks += 1
            deliveries[d + LEAD] = quantity
        short = take(lots, d, q)
        stockout_days += int(short > 0)
        sold += q - short
        unmet += short
        records.append(
            observation(d, q - short, short > 0 or not sum(b[1] for b in lots))
        )
    closing = sum(n for _, n in lots)
    assert received == sold + waste + closing and sum(demand) == sold + unmet
    return dict(
        regime=regime,
        seed=seed,
        policy=policy,
        shelf_life=life,
        demand=sum(demand),
        received=received,
        sold=sold,
        expired=waste,
        missed=unmet,
        shortage_days=stockout_days,
        closing=closing,
        contribution_inr=sold * 6 - waste * 24,
        fixed_fallbacks=fallbacks,
    )


def main():
    rows = [
        simulate(seed, regime, policy)
        for regime in ("steady", "rising", "falling")
        for seed in range(11, 23)
        for policy in ("fixed", "forecast")
    ]
    with (OUT / "simulated_orders.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)
    groups = []
    for regime in ("steady", "rising", "falling", "all"):
        for policy in ("fixed", "forecast"):
            subset = [
                r
                for r in rows
                if (regime == "all" or r["regime"] == regime) and r["policy"] == policy
            ]
            a = {k: sum(r[k] for r in subset) for k in list(rows[0])[4:]}
            groups.append(
                {
                    "regime": regime,
                    "policy": policy,
                    **a,
                    "expired_pct": round(a["expired"] * 100 / a["received"], 2),
                    "unmet_pct": round(100 * a["missed"] / a["demand"], 2),
                }
            )
    (OUT / "simulated_summary.json").write_text(json.dumps(groups, indent=2) + "\n")
    for g in groups:
        print(
            g["regime"],
            g["policy"],
            g["expired"],
            g["missed"],
            g["contribution_inr"],
            g["fixed_fallbacks"],
        )


if __name__ == "__main__":
    main()
