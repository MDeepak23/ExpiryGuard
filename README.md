# ExpiryGuard 2.3

Start with [UPDATE.md](UPDATE.md) to update an existing Render, Vercel and MongoDB Atlas deployment. For a new deployment, see [docs/CLOUD.md](docs/CLOUD.md). The Android installer is a separate download called ExpiryGuard-2.3.apk. See [mobile/README.md](mobile/README.md) to rebuild it.

This single-store prototype shares an Express and Mongoose API between Flutter and React. It tracks packaged and loose goods by batch. Version 2 adds a camera-assisted cart, exact batch checks, optional Android sign-in restoration, daily sales targets, editable scenarios and estimates beyond 90 days. The local demo includes synthetic records and prebuilt browser files.

Read the [version 2.3 verification record](results/v2.3-verification.txt) for current test results. ExpiryGuard-Guide.pdf and other earlier test files are historical. The sample label is still usable.

## Price optimizer in 2.3

A manager can open a batch in Inventory on the website or use Forecasts → Stock at expiry → Price optimizer on the phone. Compare the original price, current price, unit cost, projected sales and stock remaining at expiry for five levels of discount. Check margin and the effect of discarding leftovers before you approve a price. See [the worked example](UPDATE.md#compare-discounts) and Reports → Price change results on the website for the actual outcome.

## Forecast changes in 2.2

- The website and phone show the same green summary, cumulative demand, pace options and remaining quantity per batch. Check the same SKU in both clients. With one in-stock day and zero sales, the estimate leaves all current stock.
- The Android app uses the public Render origin configured in mobile/lib/service.dart. Sign in with a store username and password. The server field has been removed.
- The Python endpoint now calculates early estimates for short histories. The API falls back to the same calculation locally when needed. See [the forecast rules](UPDATE.md#what-predicts-your-sales).

## Other features

- In Forecasts, pick a SKU to see projected sales and stock remaining at expiry. A scenario appears immediately. A confirmed sale or completed day enables an early estimate. Use the 7-day and 14-day totals to compare demand.
- A manager can open **Add past sales** to enter real totals for the days before the first receipt. Staff can view the results. Neither the scenario nor previous daily totals create purchases, revenue or inventory movement.
- New SKUs support pieces, kilograms, grams, litres, millilitres, packs, boxes and bottles. Enter 0.25 for 250 mL sold from a litre SKU. Each SKU keeps its original unit.
- For the update ZIP, copy its contents to the repository root, preserving all subfolders. The full source ZIP has one outer ExpiryGuard directory. See [UPDATE.md](UPDATE.md) for the exact sequence and the rice example.

## Run the demo on Windows

1. Extract the **entire** ZIP to a writable folder. Use [Node.js](https://nodejs.org/) 22.14 or newer. The recorded tests used Node 24.
2. Double-click **Verify-Windows.cmd** to check the demo server against an isolated temporary inventory. The check does not modify your store.
3. Double-click **Start-Demo.cmd**. Keep the console open. If necessary open [the dashboard](http://127.0.0.1:3030). Choose **Continue as manager** or **Continue as staff**.
4. Open Forecasts and choose Toned milk. On the first simulated day the 100-packet lot has five selling days at 12 per day, leaving 40 at risk. Search for EG-107A in Inventory to see the below-cost block. Checkout uses an explicit quote and confirmation.
5. Use **Phone-Check.cmd** and [the physical device procedure](docs/DEVICE-TEST.md) to connect a locally built demo app over USB. The downloadable APK connects to Render. After the sample sale, run **Check-Sale.cmd** to verify the receipt and remaining quantity. A fresh demo can be created by stopping the server and renaming the local data folder as a backup.

On macOS or Linux, run `node tools/verify.mjs` followed by `node dist-demo.cjs`. Run commands from this directory. The quick demo uses a single local file in data/demo.json and a seven-day moving average. It needs no npm install. The history, lots and opening orders are synthetic. Do not use its shared passwords for real stock.

## Full local demonstration with MongoDB and Python

Use **Start-Full-Demo.cmd** in place of the quick launcher if Node, npm, Python 3.12 with the Windows py launcher and a local MongoDB service are available. This script installs dependencies from the package registries on first use. It starts Flask through Waitress and launches the Express server with simulated data in the MongoDB demo document. Close both windows when finished. The quick demo and MongoDB demo keep separate records. Do not start both web servers on port 3030.

For manual setup on Windows, use two PowerShell windows in this folder. Start MongoDB Community Server locally, then run the following in the first window.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r ml\requirements.txt
.\.venv\Scripts\python.exe ml\app.py
```

Run the following in the second window.

```powershell
npm ci
npm run build
$env:DEMO = "1"
$env:MONGO_URI = "mongodb://127.0.0.1:27017"
$env:ML_URL = "http://127.0.0.1:5055"
npm start
```

For a clean, non-demo store in the same database, stop Express and set `DEMO` to `0`. Set `MANAGER_PASSWORD` and `STAFF_PASSWORD` as different environment values of 10 to 128 characters before restarting it. Use usernames **manager** and **staff**. A new product can be created from Receive stock. No passwords are written to the project. The MongoDB store preserves valid sessions for up to eight hours. The demo ends sessions at restart. Both services bind only to loopback. Do not expose the demo to the internet.

## Code and evidence

| Directory | Purpose |
| --- | --- |
| api | Authentication, database access, sales and forecast allocation |
| web | React pages, forms, responsive styles and dashboard charts |
| mobile | Flutter project, ML Kit scanner, Android resources, tests and HTTP client |
| ml | Flask, scikit-learn, benchmark and paired order simulation |
| test | Node and browser journeys |
| tools | Build, demo launcher and isolated startup check |
| results | Test output, APK verification and reproducible CSV/JSON experiments |
| docs | Architecture, phone test, barcode fixture and research notes |

Read [architecture](docs/ARCHITECTURE.md), [experiments](docs/EXPERIMENTS.md), [testing](docs/TESTING.md) and the [device test](docs/DEVICE-TEST.md). In-app alerts refresh in the browser. On Android use the refresh icon. No paid push service or automatic purchase is configured.

## Boundaries

The expiry day is the first blocked day in India time. This is a conservative prototype rule. Employees verify labels and physical lots. The system cannot detect spoilage. It records local orders, sales and waste without supplier messaging, payments or automatic POS integration. The ledger is bounded to one small store. The APK uses a development signing key and is for local evaluation only. For production, add named user accounts, backups, external access controls, load tests, release signing and operational review.

## Cloud deployment

See [the Vercel, Render and MongoDB Atlas setup](docs/CLOUD.md). This version uses Mongoose for MongoDB. The Android build uses the Render HTTPS origin configured at build time. The cloud walkthrough uses your own hosting accounts and starts with an empty store.
