# Architecture and operating rules

## System boundary

One store per deployment. The optional Flask process sees numerical daily history. Photos stay on the Android device.

```mermaid
flowchart TD
  A["Camera or gallery"] --> B["ML Kit · barcode and printed text"]
  B --> C["Flutter · staff confirmation"]
  C --> D["Express · session and role checks"]
  E["React · store dashboard"] --> D
  D --> F["Rules · checkout, pricing, orders"]
  F --> G[("MongoDB · versioned ledger")]
  G --> H["Completed days and stockout flags"]
  H --> I["Flask · model comparison"]
  H --> J["Moving average fallback"]
  I --> K["FEFO demand allocation"]
  J --> K
  K --> E
  K --> C
  G --> L["Expiry alerts"]
  L --> C
  L --> E
```

## API contract

The server listens on 127.0.0.1 port 3030. Send JSON, then the login token as a Bearer header. Sessions last up to eight hours. Logout revokes the token. Demo sessions expire at server restart. For the MongoDB store, the server checks the digest of an opaque token in expiryguard_sessions for each call. It verifies the expiry time independently of TTL cleanup. Back preserves the session. Android can encrypt the token and address using a key held by the Android Keystore. The web dashboard uses sessionStorage for the current tab. The credentials are hashed with separate salts and scrypt at startup. Routes check roles on the server.

| Method and route | Input or output | Access |
| --- | --- | --- |
| GET /api/health | Mode and storage adapter | Public |
| POST /api/login | name, password to token, name and role | Public, rate limited |
| POST /api/logout | Revokes the current session | Signed in |
| GET /api/store | Current day, revision, products, batches, orders, events, sales trend and alerts | Both |
| GET /api/plan | Forecast values, validation, projected lot surplus, expected shortfall and orders | Both |
| POST /api/quote | sku, quantity and optional batchId to allocation lines and confirmation hash | Both |
| POST /api/actions/receive | sku, lot, expiry, quantity, cost, price, verified, optional orderId. New SKU also needs name and unit | Both |
| POST /api/actions/sale | Same quote inputs and confirmation hash | Both |
| POST /api/cart/quote | 1 to 50 distinct batch lines with sku, batchId, lot, expiry and quantity. Returns the total, per-line quotes and one confirmation | Both |
| POST /api/actions/cart | Same items, confirmation and requestId. All lines commit together. Sales share receiptId | Both |
| POST /api/actions/price | batchId and percent | Manager |
| POST /api/actions/waste | batchId, quantity, reason | Manager |
| POST /api/actions/prior | sku, values, previousId and requestId. Each value is in the SKU unit. Use null for a stockout. An empty array removes prior totals. | Manager |
| POST /api/actions/order | sku, quantity, due | Manager |
| POST /api/actions/cancel | orderId | Manager |
| GET /api/export/inventory, /sales or /ledger | UTF-8 CSV. Sales export represents completed daily observations | Manager |
| POST /forecast on port 5055 | rows of day, qty, price, censored and horizon from 1 to 90 | Local Flask service |

Each action needs a unique requestId of 8 to 96 alphanumeric, hyphen or underscore characters. A retry must reuse the same ID and payload. The first success returns 201, a replay returns 200 and conflicting state returns 409. A quotation is read-only. A changed price or allocation invalidates the previous confirmation.

## Data and consistency

The MongoDB database defaults to expiryguard. Its stores collection has separate demo and store documents. A document contains products, batches, orders, history, an event ledger and a revision. Products use SKU as the identifier. A lot is unique within a SKU. An order carries a due date, quantity and open, received or cancelled status. A receipt closes its matching open order atomically. Only complete receipt of an order is supported. Sales retain individual batch allocations, prices, costs and gross value. Disposal records include a reason and cost.

A write reads the current revision, validates the action and replaces the document only if the original revision still matches. A lost race retries validation against new stock. The entire multi-lot sale and its audit event commit together. A request fingerprint distinguishes a retry from accidental ID reuse. For the file demo, only one process may write the file. The app writes a temporary copy and atomically renames it. The 12 MiB serialized-size guard keeps the prototype small. Larger deployments need separate event storage, archival, transactions and load testing.

## Sales inputs and first-day projections

Every product may have prior.id and prior.values in integer base units covering daily totals immediately before its first receipt. Null marks a stockout. Zero is an observed day. A manager can replace this sequence with a matching prior ID or clear it. These numbers affect forecasting only. The price of the first receipt is a proxy for historical model features. The export leaves unknown prices blank. Store sales, checkout count, stock and revenue do not change.

When the history is too short or recent stockouts exceed three, Flask returns an early rate from the latest one to seven completed in-stock days if available. The API validates this rate and can reproduce it locally. When no positive rate is available, a confirmed sale today can supply a provisional daily rate. Android restricts restored sessions to the origin selected at build time.

The API returns an optional starter with the early daily pace, 14 demand values, a source and a sample count. Its per-batch earlyLeft is separate from model risk. Planning scenarios are computed in each client when there is no estimate or a manual rate is active. They use the same earliest-expiry-first allocation as the API. No scenario input is persisted.

## Decision rules

- The unit codes are pc, kg, g, L, mL, pack, box and btl. Stock is stored in integer base units. L and kg use 1000 base units. Other units use one. Prices are paise per selected unit. The API rounds a fractional line to the nearest paise. An employee may select the actual physical lot, or use first-expired, first-out (FEFO) and confirm the allocation. Earlier expiries come first. Lot code breaks ties.
- The expiry day begins at midnight in Asia/Kolkata. It is blocked even if a tab has a stale quote. No batch can be received without a valid future date and explicit verification. Unknown dates require supplier confirmation. OCR ignores manufacturing dates and leaves ambiguous dates blank.
- The API checks date alerts each minute and on read. The browser refreshes every minute. Staff can refresh the Android alerts. Expired stock remains visible until a manager records disposal. Expiring stock is eligible for review within seven days.
- The forecast starts from completed days. Today's sales reduce today's remaining demand. Each projected sale is assigned once to the earliest eligible batch. The balance at each expiry is the projected surplus. No forecast means an unknown risk, never an invented zero. Beyond day 90, the remaining live batches use the mean of the last seven observed days if the forecast is eligible. The UI flags this as a long-range estimate. A fresh SKU immediately gets a daily target. Take the maximum of cumulative base units divided by selling days at each deadline so far, rounded up. A manual scenario in either UI uses a constant user-supplied rate. It never writes sales or stock.
- Usable pending stock arrives on its due day. Its date is unverified, so the planning model assumes it outlasts existing stock. Past-due deliveries are excluded until received. Report the shortage before delivery separately. The suggested order is unmet demand for the seven days starting at delivery. A new SKU defaults to a two-day delivery lead time.
- The plan retains a legacy, date-based markdown field for older clients. Version 2.3 clients use the manager price comparison below.

## Manager price comparison

POST /api/pricing reads the current revision and day. It returns five independent price scenarios and recorded results. The forecast allocates demand to earlier expiry dates first. The optimizer scales the residual demand available to this lot, capped at its on-hand units. This is a single-lot comparison. Do not add scenario totals for separate lots as if they were one joint plan.

The original price anchors 0%, 5%, 10%, 15% and 20% off. Let h be the extra demand percentage per five discount points. For current discount c and candidate d, the scenario multiplier is (100 + h × d / 5) / (100 + h × c / 5). Each quantity is rounded to the stock unit and capped at current stock. With no usable data, a 75% target example is labelled and does not recommend a price.

The comparison looks back up to 90 days for the same SKU at the same list price. It requires three complete regular-price days and three at one discounted rate. It excludes stockouts, stock adjustments, day-of-price changes, multiple active lots and unpriced imported totals. The estimate compares mean sales per day, normalizes by discount steps and averages across qualifying discounts weighted by observed days. The estimate is capped between zero and 100%. It is an association. The manager can override the rate or the assumed effect for a scenario.

Gross margin is (price − cost) / price. The server checks the exact ratio against the selected threshold in basis points. The default comparison uses 10%. Recommendations exclude prices above the current rate, non-positive unit profit and blocked rows. Fewest leftovers wins, then highest revenue after charging the cost of the entire remaining batch, then highest price. A sell-out projection is conditional on demand.

Only POST /api/actions/price commits the new price, discount and minimum for the lot. The current clients provide the reviewed revision and day. A stale review returns 409. Actual results use the batch IDs, quantities and paise values of confirmed sales. The report keeps successive periods separate, including repeat visits to the same price. A write-off changes remaining stock without creating a sale.
