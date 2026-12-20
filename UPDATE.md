# ExpiryGuard 2.2 • Upgrade the existing store

This release builds on the supplied versions 2.0 and 2.1 for MDeepak23/ExpiryGuard. Compare any newer edits before replacing files. This release uses the same MongoDB inventory document. No migration or new hosting project is required. The Android app is a separately installed, development-signed ARM64 test build.

## Update in this order

1. **Atlas and Render.** Back up your store. If the database password has been shared, change it in MongoDB Atlas under Database Access. In Render, open ExpiryGuard-api → Environment. In MONGO_URI replace the password with the new URL-encoded value. Keep the same host and database. Preserve MONGO_DB if you already set it, both store passwords and WEB_ORIGIN. Use a database account that can read, write and create the session index in this database. Keep DEMO unset or 0. Save and deploy the change.
2. **GitHub.** Use the existing [repository](https://github.com/MDeepak23/ExpiryGuard). If you made later edits, compare first. Extract ExpiryGuard-2.2-Update.zip. In the root of the master branch, choose Add file → Upload files and drag the extracted contents, including the folders, together. Check for api/plan.js, ml/model.py, web/Deadline.jsx, web/style.css and mobile/lib/service.dart. The existing Dockerfile stays at the root beside package.json. Commit once to master, or merge a reviewed branch. Keep the existing files outside the update. Never upload the APK, credentials, local data or ZIP itself.
3. **Render.** Wait for the same commit to go Live. If needed use Manual Deploy → Deploy latest commit. The existing Docker service runs Express and Python together. Check [API health](https://expiryguard-api-19x7.onrender.com/api/health). Expect version 2.2.0, ok true, demo false and storage MongoDB. A request to the bare domain can say Cannot GET /. Show the health endpoint instead. A sleeping service can take time to respond.
4. **Vercel.** Check that the production build of the same commit is Ready. Keep the repository root, npm run build and dist as in vercel.json. PUBLIC_API_ORIGIN is the Render origin below, with no /api suffix. If you change it, save it for Production and redeploy. Use the existing project. Open [the production site](https://expiry-guard-one.vercel.app) and press Ctrl+F5. Open Forecasts and check for the ExpiryGuard 2.2 label beside the product picker on desktop. If you still see the old page, compare the production commit and build directory. Check your existing records before entering any new stock.
5. **Android.** Open ExpiryGuard-2.2.apk on an ARM64 phone running Android 7 or later. It appears as ExpiryGuard 2.2 (com.expiryguard.companion). The old icon can stay. Open the new icon. Sign in with your store username and password. The Render address is built in. The signing key for 2.1 was unavailable, so this app installs alongside it. A previous version's session may expire on upgrade. If an earlier API is running the new app limits the cart to one batch. Deploy both services to use every feature.

If you prefer Git, extract ExpiryGuard-2.2-Source.zip and copy the contents of its ExpiryGuard folder into an up-to-date working copy, preserving existing .git and private local files. Review git status and git diff. Commit only the intended changes. The smaller Update archive and the complete Source archive are alternatives. The source also includes the historical test evidence and the offline sample label.

| Setting | Where | Value |
| --- | --- | --- |
| WEB_ORIGIN | Render | https://expiry-guard-one.vercel.app |
| PUBLIC_API_ORIGIN | Vercel Production, public configuration | https://expiryguard-api-19x7.onrender.com |
| API_URL | Android build, mobile/lib/service.dart | https://expiryguard-api-19x7.onrender.com |
| MONGO_URI | Render only | Your private Atlas URI |
| STAFF_PASSWORD and MANAGER_PASSWORD | Render only | Two different private store passwords |

## Confirm the forecast

Open Forecasts on the laptop and phone. Refresh both, select the same product code and clear any custom rate. Compare the stock on hand, projected sales and balance for each active lot. A seven-day or fourteen-day bar measures demand over that period. Only sales before a batch expires can reduce its projected balance.

With 18 kg on hand, a single selling day left and 4 kg sold on the previous in-stock day, the early estimate is 4 kg sold and 14 kg left. The daily target is 18 kg. A target is the pace required to clear stock. It can be much higher than expected sales. These are example quantities.

With 25 and 50 pieces on hand and no sales during the only completed in-stock day, the estimate is 75 pieces left. No customer purchases are invented. If no days or sales are available, a clearly labelled scenario appears. A manager can enter genuine past sales to start immediately.

## Receive liquids and packages

| Choose once per SKU | How to enter quantities and prices |
| --- | --- |
| Litres (L) | Enter 1.25 for 1 L and 250 mL. Cost and price apply to a full litre. |
| Kilograms (kg) | Enter 0.125 for 125 g. Cost and price apply to a full kilogram. |
| Millilitres (mL) or grams (g) | Use whole units. Price is per mL or g. Choose L or kg if individual units cost less than a paise. |
| Pieces (pc), packs (pack), bottles (btl) or boxes (box) | Use whole units. Five one-litre bottles sold individually count as five bottles. |

A SKU keeps the unit used for its first receipt. The app never changes earlier quantities or prices. Use a separate unused SKU when you really sell a different pack size or unit. Record a physical quantity only once. A sale of 0.25 L from 1.25 L at ₹60/L costs ₹15 and leaves 1 L after confirmation.

## What to try

- **Receive.** Use the exact retail barcode as the SKU, preserving zeros. KitKat and Milkybar are separate SKUs. Receiving saves a new product when its code is unknown, then records its lot, date, quantity and prices. If you originally used a custom SKU instead, choose that product manually at checkout. Entering the printed barcode as another SKU would split its history. Confirm the full date on the package. A month and year alone cannot determine the exact day.
- **Checkout.** Use Scan to sell or the photo icon. A barcode identifies the product. If the lot is on the other side, use the scanner beside Printed lot, type it and tap Find, or select the matching active lot. Compare the label to the lot and date on screen. The app rejects unknown products, unmatched lots, expired or empty batches, a date mismatch and excess quantities. If the label is unclear, verify it manually before continuing.
- **Cart.** Select a quantity and Add to cart. Removal or cancelling the review leaves stock unchanged. A second scan of the same lot combines quantities. Review sale and Confirm sale deduct the exact lines together. If the connection breaks after confirmation, retry the same confirmation while the cart is open. After an app restart check the Reports activity log before attempting the sale again. The cart is temporary. The app records sales and does not collect payments.
- **Sign-in.** Back returns to Alerts, then backgrounds the app. Stay signed in binds the encrypted session to the configured server. The app skips a session saved for a different address. Sessions expire eight hours after login. Sign out on shared phones. The dashboard uses the current browser tab. A sleeping Render instance may need a retry.
- **Try it safely.** In the separate USB demo, try the same label twice to add two units, remove them and check the quantity on the dashboard. Try an unknown lot. Then confirm one unit and refresh the web inventory. For 19,000 pieces in the selected lot, expect 18,999. To test with loose stock, follow [the device procedure](docs/DEVICE-TEST.md).

## What predicts your sales

Every live SKU has its own completed daily history from store events. In Atlas the default database is expiryguard. The stores collection holds a single document with _id store, including products, batches, events and orders. The expiryguard_sessions collection stores token digests with expiry times. Each deployment operates one store. A fresh store starts with no sales history.

1. **On the first day**, a planning scenario uses 75% of the minimum pace that would clear all active lots, rounded to the unit. This is an illustration. Select Slower, Target or Faster, or set Daily sales and clear it to return. The target includes earlier batches. Selling stops at the start of the expiry date in India.
2. **As sales arrive**, the Python service averages the latest one to seven completed in-stock days. The API can use the same average locally when the service is unavailable. If no such sales are available, a first sale can supply today’s provisional pace. Today’s confirmed quantity is deducted from today’s modelled demand. Early estimates do not trigger automatic recommendations.
3. **To use existing records immediately**, sign in as manager, open Forecasts, select the SKU and choose Add past sales. Enter one actual daily quantity in that SKU’s unit, oldest first, separated by spaces, up to the date shown before the first receipt. A zero is a day with stock and no sales. Enter x for stockouts. Do not invent history. Save past sales. Edit or remove those totals on the website if necessary. Up to 90 prior days fit within the rolling 180-day window. This writes a forecast input and audit event only. The sales history CSV labels the source.
4. **After 14 completed in-stock days** and up to three stockout days in the last 14, the forecast uses a seven-observation moving average. After 42 valid days the Python service can compare a random forest with that average. When the forecast extends beyond 90 days, the last seven in-stock days provide the average for the extra days. Treat long-range results as approximate. Today counts after midnight in India.

**Rice example from 19 December 2026.** One active lot of 850 kg expiring 23 April 2027 had 125 selling days. At 5 kg/day, 625 kg would sell and 225 kg would remain. The target was 6.8 kg/day. By 20 December, with 850 kg still on hand, 124 days remain, so the same rate would leave 230 kg. Neither a scenario nor a forecast creates sales.

Assume only one KitKat batch, 19,000 pieces, and **30 April 2027** as an example exact date. From **19 December 2026** through **29 April 2027** there are 132 selling days. The minimum constant whole-piece rate is 144 per day. At 100 per day the scenario sells 13,200 and leaves 5,800. At 150 per day it sells out. A different date changes the result. The separate Milkybar A101 image shows 25 December 2026, which gives six selling days and a target of 3,167 pieces per day if it is the only batch. Entering a scenario never writes stock or sales.

The sales trend is daily rupee revenue across products. Select a bar to inspect the individual sales, lots and quantities for that day. One multi-lot cart produces several sale lines under one receipt.

## Which data is included

- The optional demo uses 12 synthetic products. They are toned milk, whole wheat bread, natural curd, wheat flour, orange juice, farm eggs, fresh paneer, brioche rolls, Sona masuri rice, silken tofu, salted butter and Gala apples.
- [FreshRetailNet-50K](https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K) supplies an offline benchmark with numeric store and product identifiers. Of 120 sampled series, 27 met the evaluation criteria. See [the experiment](docs/EXPERIMENTS.md). Its products do not restrict stock entry. The live store never adds sales to this external dataset.

## Verification

Read [results/v2.2-verification.txt](results/v2.2-verification.txt) for test scope. The local demos use sample data. For the React build run npm ci and npm run build. Run npm test, npm run test:e2e with Playwright Chromium installed, and python -m unittest discover -s ml with the requirements installed. Use a disposable TEST_MONGO_URI for database tests and TEST_ML_URL for the forecasting service tests. See [mobile instructions](mobile/README.md) for Flutter. Keep test services separate from your live store.
