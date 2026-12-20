"""Forecast ledger units using completed calendar days only."""

from datetime import date, timedelta
from statistics import mean
import math
import numpy as np
from sklearn.ensemble import RandomForestRegressor


def validate(rows, horizon):
    if (
        type(horizon) is not int
        or not 1 <= horizon <= 90
        or not isinstance(rows, list)
        or len(rows) > 365
    ):
        raise ValueError("Check history or forecast length")
    last = None
    for r in rows:
        if not isinstance(r, dict):
            raise ValueError("Expected a daily record")
        day = date.fromisoformat(r["day"])
        if last and day != last + timedelta(days=1):
            raise ValueError("Provide consecutive days")
        last = day
        if type(r.get("censored")) != bool or any(
            type(r[k]) not in (int, float)
            or not math.isfinite(r[k])
            or not 0 <= r[k] <= 1e8
            for k in ("qty", "price")
        ):
            raise ValueError("Check quantities, stockouts and prices")


def features(day, qty, price):
    return [
        day.weekday(),
        int(day.weekday() > 4),
        qty[-1],
        qty[-7],
        mean(qty[-7:]),
        mean(qty[-14:]),
        price,
    ]


def samples(rows):
    x, y, idx, base, qty, valid = [], [], [], [], [], []
    for i, r in enumerate(rows):
        estimate = mean(valid[-7:]) if valid else 0
        if not r["censored"]:
            if i >= 14 and len(valid) >= 7:
                x.append(
                    features(date.fromisoformat(r["day"]), qty, rows[i - 1]["price"])
                )
                y.append(r["qty"])
                idx.append(i)
                base.append(estimate)
            valid.append(r["qty"])
        # Censored targets are skipped. Censored lag inputs use preceding values.
        qty.append(estimate if r["censored"] else r["qty"])
    return np.array(x), np.array(y), np.array(idx), np.array(base), qty, valid


def error(actual, predicted):
    diff = np.abs(np.asarray(actual) - np.asarray(predicted))
    total = float(np.sum(actual))
    return {
        "mae": round(float(np.mean(diff)), 3),
        "wape": round(100 * float(np.sum(diff)) / total, 2) if total else None,
    }


def forest():
    return RandomForestRegressor(
        n_estimators=32, max_depth=7, min_samples_leaf=2, random_state=11, n_jobs=1
    )


def forest_path(rows, horizon):
    x, y, _, _, qty, _ = samples(rows)
    rf = forest().fit(x, y)
    last = date.fromisoformat(rows[-1]["day"])
    values = []
    for i in range(1, horizon + 1):
        v = features(last + timedelta(days=i), qty, rows[-1]["price"])
        pred = max(0, round(float(rf.predict([v])[0])))
        qty.append(pred)
        values.append(pred)
    return values


def forecast(rows, horizon):
    validate(rows, horizon)
    x, y, idx, base, _, valid = samples(rows)
    if len(valid) < 14 or sum(r["censored"] for r in rows[-14:]) > 3:
        # A short sample supports a provisional rate only. Do not make the
        # early output eligible for automated ordering or markdown rules.
        recent = valid[-7:]
        return {
            "model": "Date only",
            "values": [],
            "reason": "Insufficient uncensored observations",
            "early": (
                {"rate": mean(recent), "count": len(recent)}
                if recent else None
            ),
        }
    result = {"model": "Moving average", "values": [round(mean(valid[-7:]))] * horizon}
    if len(valid) < 42:
        return result
    train = idx < len(rows) - 14
    if train.sum() < 12 or (~train).sum() < 7:
        return result
    # Validate one day ahead over the final fortnight before refitting.
    rf = forest().fit(x[train], y[train])
    ma_score = error(y[~train], base[~train])
    rf_score = error(y[~train], rf.predict(x[~train]))
    result["validation"] = {
        "count": int((~train).sum()),
        "average": ma_score,
        "forest": rf_score,
    }
    if ma_score["mae"] <= rf_score["mae"]:
        return result
    return {**result, "model": "Random forest", "values": forest_path(rows, horizon)}
