# Forecast and ordering experiments

The two experiments answer different questions. The external data measures forecast error. A controlled simulation compares ordering policies where demand, shelf life and procurement costs are known. The dashboard has separate synthetic stock for interactive testing.

## 1. Can we predict sales on new dates?

Data source: Dingdong Inc., [FreshRetailNet-50K](https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K), [paper](https://arxiv.org/abs/2505.16319), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The included external forecast CSV is an adapted subset with rounded sales and added predictions. The original data files are external to this package. Their SHA-256 checksums appear in results/external_summary.json.

1. Order distinct store and product pairs by the MD5 value of store_id/product_id as text. Keep the first 120 pairs. Use all 90 training days per pair, 28 March through 25 June 2024, then the next seven dates in the evaluation split. The test week never enters training.
2. Scale normalized sale_amount by 1,000 and round to use integer units. Use discount times 10,000 as a relative price feature. Divide sales and predictions by 1,000 for scoring. These sales are in normalized units. Do not interpret them as INR or packages.
3. Flag any day with stock_hour6_22_cnt greater than zero as censored because sales can understate demand when a product is unavailable. Skip those targets. For missing lag values only, fill with the preceding seven valid values' mean, or zero if none exist yet.
4. With fewer than 14 observed days or more than three censored days in the last fortnight, show only date alerts. Otherwise use the last seven uncensored observations' mean. At 42 or more valid days, compare it with a random forest when there are at least 12 training examples and seven validation targets. Evaluate one day ahead over the last 14 training dates using past observations. The mean wins ties on rounded MAE.
5. The forest uses 32 trees, maximum depth seven, minimum leaf size two and seed 11. Its inputs are weekday, weekend flag, sales one and seven days back, 7- and 14-day means and the previous price. Refit on the training split if selected. Forecast recursively with the last available price held constant.

The date-only rule removed 93 series. Of the 27 remaining, 18 used the mean and nine used the forest. There were 189 candidate evaluation days. Excluding 55 censored days left 134 pairs of observations and predictions.

| Seven-day forecast | MAE | WAPE |
| --- | ---: | ---: |
| Seven-observation mean | 0.371 | 39.06% |
| Random forest | 0.391 | 41.22% |
| Selected per series | 0.374 | 39.46% |

MAE averages absolute error across scored observations. WAPE divides total absolute error by total observed sales, multiplied by 100. WAPE is undefined if total sales are zero. Lower is better on both measures. The moving average did best here. A one-day selection criterion can disagree with seven-day accuracy. The strict availability filter also favors regularly stocked products. This small sample cannot establish general superiority or the effects of a price change.

## 2. How much would an ordering rule change waste?

The synthetic experiment pairs 12 seeds (11 through 22) with three demand patterns, for 36 comparisons. Each pair receives identical generated demand, opening stock, shelf life, lead time and unit economics. There are 90 historical and 56 evaluation days. Daily demand includes weekend uplift and seeded Gaussian noise. Its trend is steady, rising toward 60% above baseline, or falling toward 50% below baseline. All stock sells in first-expired, first-out order. The expiry date is blocked.

Both policies order weekly with a two-day lead and seven to ten days of shelf life on arrival. The fixed policy orders rounded historical mean demand times seven. The forecast policy first consumes usable stock over the lead time and orders the projected shortfall over the next seven days. It uses only sales observed so far and marks days ending with no supply as censored. Its fixed fallback was used 14 times. No price changes, substitutions, delivery failures or supplier constraints are modeled.

| Total over the 36 scenarios | Fixed | Forecast |
| --- | ---: | ---: |
| Demand in units | 23,745 | 23,745 |
| Received including opening stock | 24,804 | 23,503 |
| Sold | 21,885 | 22,531 |
| Expired | 1,770 | 290 |
| Expired share of receipts | 7.14% | 1.23% |
| Closing stock | 1,149 | 682 |
| Unmet demand | 1,860 | 1,214 |
| Unmet share of demand | 7.83% | 5.11% |
| Days with unmet demand | 173 | 158 |
| Contribution after waste | ₹88,830 | ₹128,226 |

Contribution equals ₹6 per unit sold less ₹24 per unit discarded, assuming a ₹30 selling price and ₹24 cost. Closing stock has no charge or credit here. This is a partial margin measure that excludes labor, carrying cost, overhead and taxes.

The forecast policy reduced missed units under rising demand from 1,832 to 1,010. It increased them from 28 to 160 in steady cases and from zero to 44 in falling cases. Most of the waste reduction came from the falling cases. Before recommending this in a store, compare safety stock levels on held-out real store histories and track service levels separately. These are simulated outcomes.

## Reproduction

From the project directory, activate the Python 3.12 environment described in README.md. Save the original [train](https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K/resolve/main/data/train.parquet) and [eval](https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K/resolve/main/data/eval.parquet) files as train.parquet and eval.parquet in a dataset folder. Only the external experiment requires these files and DuckDB.

```sh
python -m pip install -r ml/benchmark-requirements.txt
python ml/benchmark.py dataset
python ml/simulation.py
```

The scripts replace external_summary.json, external_forecasts.csv, simulated_summary.json and simulated_orders.csv under results. Preserve a copy first if comparing versions. Each simulated run checks that receipts equal sold plus expired plus closing inventory, and that demand equals sold plus unmet units.
