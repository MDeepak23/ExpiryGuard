"""External forecast validation. Supply FreshRetailNet train and eval parquet files."""

from collections import defaultdict, Counter
from pathlib import Path
from statistics import mean
from hashlib import sha256
import argparse, csv, json
import duckdb
from model import forecast, forest_path, error

OUT = Path(__file__).resolve().parents[1] / "results"


def read(directory):
    db = duckdb.connect()
    db.execute("SET threads=2")
    for name in ["train", "eval"]:
        db.read_parquet(str(directory / (name + ".parquet"))).create_view(name + "_set")
    db.execute(
        """CREATE TEMP TABLE chosen AS SELECT DISTINCT store_id, product_id,
        md5(cast(store_id AS VARCHAR)||'/'||cast(product_id AS VARCHAR)) AS sortkey
        FROM train_set ORDER BY sortkey LIMIT 120"""
    )

    def data(view):
        records = defaultdict(list)
        for store, product, dt, q, discount, h in db.execute(
            f"""SELECT store_id,product_id,dt,sale_amount,discount,stock_hour6_22_cnt
          FROM {view}_set JOIN chosen USING(store_id,product_id) ORDER BY store_id,product_id,dt"""
        ).fetchall():
            records[store, product].append(
                dict(
                    day=dt,
                    qty=round(q * 1000),
                    price=round(10000 * discount),
                    censored=h > 0,
                )
            )
        return records

    return data("train"), data("eval")


def benchmark(directory):
    train, test = read(directory)
    metrics = Counter()
    pairs = []
    for (store, sku), rows in train.items():
        hold = test[store, sku]
        assert len(rows) == 90 and len(hold) == 7 and rows[-1]["day"] < hold[0]["day"]
        result = forecast(rows, 7)
        metrics[result["model"]] += 1
        if not result["values"]:
            continue
        predictions = forest_path(rows, 7)
        observed = [r["qty"] for r in rows if not r["censored"]]
        for i, r in enumerate(hold):
            if r["censored"]:
                metrics["excluded_stockout_days"] += 1
                continue
            pairs.append(
                [
                    store,
                    sku,
                    r["day"],
                    r["qty"] / 1000,
                    round(mean(observed[-7:])) / 1000,
                    predictions[i] / 1000,
                    result["values"][i] / 1000,
                    result["model"],
                ]
            )
    with open(OUT / "external_forecasts.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(
            [
                "store",
                "product",
                "day",
                "normalized_sales",
                "seven_day_mean",
                "random_forest",
                "selected",
                "model",
            ]
        )
        w.writerows(pairs)
    report = {
        "sample_series": len(train),
        "scored_series": len(set((p[0], p[1]) for p in pairs)),
        "scored_days": len(pairs),
        "selection": dict(metrics),
        "metrics": {
            model: error([p[3] for p in pairs], [p[i] for p in pairs])
            for i, model in enumerate(
                ["moving_average", "random_forest", "selected"], 4
            )
        },
        "sha256": {
            name: sha256((directory / (name + ".parquet")).read_bytes()).hexdigest()
            for name in ["train", "eval"]
        },
    }
    (OUT / "external_summary.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    benchmark(parser.parse_args().directory)
