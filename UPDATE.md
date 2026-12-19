# ExpiryGuard 2 • Upgrade the existing store

The source is based on MDeepak23/ExpiryGuard, master at 4b2a3ac. This release uses the same MongoDB inventory document. No migration or new hosting project is required. The Android app is a separately installed, development-signed ARM64 test build.

## Update in this order

1. **Atlas and Render.** Back up your store. If the database password has been shared, change it in MongoDB Atlas under Database Access. In Render, open ExpiryGuard-api → Environment. In MONGO_URI replace the password with the new URL-encoded value. Keep the same host and database. Preserve MONGO_DB if you already set it, both store passwords and WEB_ORIGIN. Use a database account that can read, write and create the session index in this database. Keep DEMO unset or 0. Save and deploy the change.
2. **GitHub.** Use the existing [repository](https://github.com/MDeepak23/ExpiryGuard). If you made later edits, compare first. Extract ExpiryGuard-2-Update.zip. In the root of the master branch, choose Add file → Upload files and drag the extracted contents, including the folders, together. Check that the new api/pace.js appears next to api/plan.js, and web/Deadline.jsx appears next to web/views.jsx. Commit once to master, or merge a reviewed branch. Keep the existing files outside the update. Never upload the APK, credentials, local data or ZIP itself.
3. **Render.** Wait for the same commit to go Live. If needed use Manual Deploy → Deploy latest commit. The existing Docker service runs Express and Python together. Check [API health](https://expiryguard-api-19x7.onrender.com/api/health). Expect ok true, demo false and storage MongoDB. A request to the bare domain can say Cannot GET /. Show the health endpoint instead. A sleeping service can take time to respond.
4. **Vercel.** Check that the production build of the same commit is Ready. Keep the repository root, npm run build and dist as in vercel.json. PUBLIC_API_ORIGIN is the Render origin below, with no /api suffix. If you change it, save it for Production and redeploy. Use the existing project. Open [the production site](https://expiry-guard-one.vercel.app) and refresh. Check your existing records before entering any new stock.
5. **Android.** Open ExpiryGuard-2.apk on an ARM64 phone running Android 7 or later. It appears as ExpiryGuard 2 (com.expiryguard.store). The old icon can stay. Verify the prefilled HTTPS URL and sign in once with your store account. A previous version's session may expire on upgrade. If an earlier API is running the new app limits the cart to one batch. Deploy both services to use every feature.

If you prefer Git, extract ExpiryGuard-2-Source.zip and copy the contents of its ExpiryGuard folder into an up-to-date working copy, preserving existing .git and private local files. Review git status and git diff. Commit only the intended changes. The smaller Update archive and the complete Source archive are alternatives. The source also includes the historical test evidence and the offline sample label.

| Setting | Where | Value |
| --- | --- | --- |
| WEB_ORIGIN | Render | https://expiry-guard-one.vercel.app |
| PUBLIC_API_ORIGIN | Vercel Production, public configuration | https://expiryguard-api-19x7.onrender.com |
| Server URL | ExpiryGuard 2 | https://expiryguard-api-19x7.onrender.com |
| MONGO_URI | Render only | Your private Atlas URI |
| STAFF_PASSWORD and MANAGER_PASSWORD | Render only | Two different private store passwords |

## What to try

- **Receive.** Use the exact retail barcode as the SKU, preserving zeros. KitKat and Milkybar are separate SKUs. Receiving saves a new product when its code is unknown, then records its lot, date, quantity and prices. If you originally used a custom SKU instead, choose that product manually at checkout. Entering the printed barcode as another SKU would split its history. Confirm the full date on the package. A month and year alone cannot determine the exact day.
- **Checkout.** Use Scan to sell or the photo icon. A barcode identifies the product. If the lot is on the other side, use the scanner beside Printed lot, type it and tap Find, or select the matching active lot. Compare the label to the lot and date on screen. The app rejects unknown products, unmatched lots, expired or empty batches, a date mismatch and excess quantities. If the label is unclear, verify it manually before continuing.
- **Cart.** Select a quantity and Add to cart. Removal or cancelling the review leaves stock unchanged. A second scan of the same lot combines quantities. Review sale and Confirm sale deduct the exact lines together. If the connection breaks after confirmation, retry the same confirmation while the cart is open. After an app restart check the Reports activity log before attempting the sale again. The cart is temporary. The app records sales and does not collect payments.
- **Sign-in.** Back returns to Alerts, then backgrounds the app. Stay signed in saves the token and server URL on the phone using Android Keystore encryption. Sessions expire eight hours after login. Sign out on shared phones. The dashboard uses the current browser tab. A sleeping Render instance may need a retry.
- **Try it safely.** In the separate USB demo, try the same label twice to add two units, remove them and check the quantity on the dashboard. Try an unknown lot. Then confirm one unit and refresh the web inventory. For 19,000 pieces in the selected lot, expect 18,999. To test with loose stock, follow [the device procedure](docs/DEVICE-TEST.md).

## What predicts your sales

Every live SKU has its own completed daily history from store events. In Atlas the default database is expiryguard. The stores collection holds a single document with _id store, including products, batches, events and orders. The expiryguard_sessions collection stores token digests with expiry times. Each deployment operates one store. A fresh store starts with no sales history.

1. **Today.** The new SKU gets a daily target and an optional what-if rate immediately. Targets are rounded up and include earlier-expiring batches. Only eligible pieces or grams count. The clock uses Asia/Kolkata. Sales on the expiry date are blocked. A completed in-stock day can count even if sales were zero. Selling 14 times today still represents one day.
2. **After 14 observed days.** At most three of the last 14 days may be marked as stockouts. A moving average uses the last seven observed days. From 42 valid days, the forecast service can compare a random forest with the average and choose it if its validation error is lower. The average is the fallback if the forecast service is unavailable.
3. **Future stock.** Forecast demand is assigned to the earliest expiry first. After day 90 the recent seven-observation average is applied to stock still unsold. The app labels the result a long-range estimate. It is less certain. With insufficient data the forecast stays unknown. A blank estimate says nothing about how many units will remain.

Assume only one KitKat batch, 19,000 pieces, and **30 April 2027** as an example exact date. From **19 December 2026** through **29 April 2027** there are 132 selling days. The minimum constant whole-piece rate is 144 per day. At 100 per day the scenario sells 13,200 and leaves 5,800. At 150 per day it sells out. A different date changes the result. The separate Milkybar A101 image shows 25 December 2026, which gives six selling days and a target of 3,167 pieces per day if it is the only batch. Entering a scenario never writes stock or sales.

The sales trend is daily rupee revenue across products. Select a bar to inspect the individual sales, lots and quantities for that day. One multi-lot cart produces several sale lines under one receipt.

## Which data is included

- The optional demo uses 12 synthetic products. They are toned milk, whole wheat bread, natural curd, wheat flour, orange juice, farm eggs, fresh paneer, brioche rolls, Sona masuri rice, silken tofu, salted butter and Gala apples.
- [FreshRetailNet-50K](https://huggingface.co/datasets/Dingdong-Inc/FreshRetailNet-50K) supplies an offline benchmark with numeric store and product identifiers. Of 120 sampled series, 27 met the evaluation criteria. See [the experiment](docs/EXPERIMENTS.md). Its products do not restrict stock entry. The live store never adds sales to this external dataset.

## Verification

Read [results/v2-verification.txt](results/v2-verification.txt) for test scope. The local demos use sample data. For the React build run npm ci and npm run build. Run npm test, npm run test:e2e with Playwright Chromium installed, and python -m unittest discover -s ml with the requirements installed. Use a disposable TEST_MONGO_URI for database tests and TEST_ML_URL for the forecasting service tests. See [mobile instructions](mobile/README.md) for Flutter. Keep test services separate from your live store.
