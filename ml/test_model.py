import unittest
from datetime import date, timedelta
from model import forecast, samples, error
from simulation import take, projected_order, simulate
from app import app


def rows(n=90):
    return [
        dict(
            day=str(date(2026, 1, 1) + timedelta(days=i)),
            qty=20 if i % 7 in [5, 6] else 7,
            price=3000,
            censored=False,
        )
        for i in range(n)
    ]


class ModelTests(unittest.TestCase):
    def test_no_history(self):
        self.assertFalse(forecast([], 7)["values"])
        self.assertFalse(forecast(rows(13), 7)["values"])

    def test_short_history_and_zero_sales(self):
        self.assertIsNone(forecast([], 14).get("early"))
        self.assertEqual(forecast(rows(1), 14)["early"], {"count": 1, "rate": 7})
        data = rows(3)
        data[0].update(qty=0)
        data[1].update(qty=900, censored=True)
        self.assertEqual(forecast(data[:1], 14)["early"], {"count": 1, "rate": 0})
        result = forecast(data, 14)
        self.assertEqual(result["early"], {"count": 2, "rate": 3.5})
        self.assertFalse(result["values"])

    def test_weekly_pattern(self):
        out = forecast(rows(), 7)
        self.assertEqual(out["model"], "Random forest")
        self.assertEqual(out["validation"]["count"], 14)
        self.assertLess(
            out["validation"]["forest"]["mae"], out["validation"]["average"]["mae"]
        )
        self.assertEqual(len(out["values"]), 7)

    def test_uses_past_only(self):
        series = rows()
        first = samples(series)[0]
        series[-1].update(qty=5000, price=999)
        self.assertTrue((first == samples(series)[0]).all())

    def test_stockout_omitted(self):
        series = rows()
        series[-1].update(qty=900, censored=True)
        self.assertNotIn(900, samples(series)[1])
        for r in series[-4:]:
            r["censored"] = True
        self.assertEqual(forecast(series, 14)["model"], "Date only")

    def test_constant_uses_baseline(self):
        s = rows()
        for r in s:
            r["qty"] = 12
        self.assertEqual(forecast(s, 5)["values"], [12] * 5)
        self.assertEqual(forecast(s, 5)["model"], "Moving average")

    def test_zero_denominator(self):
        self.assertIsNone(error([0, 0], [2, 3])["wape"])

    def test_invalid_payloads(self):
        client = app.test_client()
        for data in [
            {},
            {"horizon": 91, "rows": rows()},
            {"horizon": 5, "rows": rows()[::2]},
            {"horizon": 2, "rows": [None]},
        ]:
            self.assertEqual(client.post("/forecast", json=data).status_code, 400)

    def test_http_forecast(self):
        r = app.test_client().post("/forecast", json=dict(horizon=4, rows=rows(30)))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(r.json["values"]), 4)


class PolicyTests(unittest.TestCase):
    def test_expired_lot_skipped(self):
        lots = [[9, 4], [3, 7], [2, 100]]
        self.assertEqual(take(lots, 2, 9), 0)
        self.assertEqual(lots, [[9, 2], [3, 0], [2, 100]])

    def test_projection_honors_expiry(self):
        current = [[5, 100]]
        self.assertEqual(projected_order(current, 0, [12] * 9), 48)
        self.assertEqual(current, [[5, 100]])

    def test_paired_demand_and_conservation(self):
        a, b = [simulate(17, "rising", p) for p in ("fixed", "forecast")]
        self.assertEqual(a["demand"], b["demand"])
        for r in [a, b]:
            self.assertEqual(r["sold"] + r["expired"] + r["closing"], r["received"])
            self.assertEqual(r["sold"] + r["missed"], r["demand"])


if __name__ == "__main__":
    unittest.main()
