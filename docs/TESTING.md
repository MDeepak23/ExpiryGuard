# Verification for version 2.3

See [the current test record](../results/v2.3-verification.txt) and [APK checksum](../results/v2.3-apk.sha256). The following sections document earlier releases and rerun commands. The emulator and camera evidence below is historical. Test the new installer on a physical phone separately.

The price checks cover margin limits, expiry allocation, alternate price assumptions, a MongoDB restart after a discounted sale, and two consecutive discounts through sell-out in Chromium. Flutter widget tests cover mobile confirmation and blocking. Device installation and production services require separate verification.

For version 2.3, run `npm ci`, `npm run build`, `npm test` and `npm run test:e2e` with Playwright Chromium available. TEST_ML_URL can point to an isolated running Flask service. Use only an isolated disposable local MongoDB instance for TEST_MONGO_URI. The early-browser.js test starts its own memory store, checks one completed day, zero sales, scenario reset and an older API response. From ml run `python -m unittest test_model.py` with requirements installed. From mobile run `flutter analyze` and `flutter test`.

# Verification record for the original release

For version 2, see [the new test record](../results/v2-verification.txt) and [the upgrade steps](../UPDATE.md). The historical table and original results below describe the earlier build.

Automated runs were performed in a Linux workspace on 19 December 2026, India time. Test data is synthetic. The external forecast experiment is documented separately. Each pass applies to the recorded version and conditions.

| Layer | Observed result | Evidence in results |
| --- | --- | --- |
| API, inventory rules, persistence and service integration | 24 tests passed, zero skips | node-tests.txt |
| Prediction service and order simulation | 11 tests passed | python-tests.txt |
| Dart API client, label parser and Flutter widgets | 6 tests passed, analyzer clean | flutter-tests.txt and flutter-analysis.txt |
| Desktop and phone-width Chromium journeys | 11 checkpoints including Dart interoperability | browser-tests.txt |
| Android 11 AOSP emulator | x86_64 sign-in, alerts, image recognition, stock receipt, checkout and desktop confirmation | android-emulator.txt |
| Local sample sale verifier | Detected missing receipt, validated expected sale, kept inventory file unchanged | sample-verifier.txt |
| Rebuild from extracted ZIP | Both JavaScript bundles matched, full local demo passed | unpacked-build.txt |
| Standalone packaged server | Login, forecast, checkout, replay and saved state passed | standalone.txt |
| ARM64 APK | Built and signature verified with Android build tools | APK.sha256 and apk-verification.txt |
| Sample label | Code 128 decoded by ZXing, lot and expiry read by Tesseract | scan-card-check.txt |

The **41 tests** count only the first three rows. Node reports its six nested MongoDB assertions and their enclosing test in the test runner total. Browser checkpoints and package checks are additional evidence. The browser ran with Chromium at 1440 by 1170 and 390 by 844 pixels. A narrow viewport measures layout. It cannot test an Android camera, USB driver or system permission prompt.

## What the integration checks covered

- An unauthenticated call failed. A staff receipt became visible to a manager. A staff account could not approve prices, write off goods, place orders or export records. Logging out invalidated the session.
- Eight simultaneous requests tried to buy the last available quantity. Exactly one committed. A second submission with the original request key returned the original result. A stale quote failed when its price changed.
- The manager used an expiry alert, wrote off expired stock, planned and received a purchase order, checked out across two batches and downloaded three CSV files. The 5% reduction on a ₹39 item was blocked at a cost of ₹38.
- In a separate browser transaction the manager discounted flour priced at ₹50/kg by 10%. A half-kilo sale totaled ₹22.50. The physical device walkthrough keeps the original price, so its expected total is ₹25.
- The actual Dart HTTP client sent a 1.25 kg receipt and a 0.50 kg sale to the test API. A duplicate sale retry left 750 g. The React page showed the same lot after refresh.
- Off-device OCR correctly read the lot and date. The same OCR confused a digit with a letter on the printed product code. The barcode decoder returned EGDEMO01. Check every suggested value before saving.

## Re-run from source

The recorded stack used Node 24.24, Python 3.12, MongoDB 7.0.24 and Flutter 3.44.4. See mobile/README.md for the Android toolchain. Run these commands from the project root with the Python environment active. The source suite needs npm dependencies. The lightweight startup check runs independently.

```sh
node tools/verify.mjs
npm ci
npm run build
python -m pip install -r ml/requirements.txt
python -m unittest discover -s ml -p "test_*.py" -v
cd mobile
flutter pub get
flutter analyze
flutter test
cd ..
npx playwright install chromium
```

Start a local **test** MongoDB instance and run `python ml/app.py` in another terminal. The tests generate temporary database names. Use a disposable database server. In PowerShell, set the following test values before running the suites.

```powershell
$env:TEST_MONGO_URI = "mongodb://127.0.0.1:27017"
$env:TEST_ML_URL = "http://127.0.0.1:5055"
$env:DART_BIN = (Get-Command dart.exe).Source
npm test
npm run test:e2e
Get-FileHash .\ExpiryGuard-Android.apk -Algorithm SHA256
```

If the Dart command is a batch file, use the full path to the Flutter SDK's bin\cache\dart-sdk\bin\dart.exe for DART_BIN. CHROMIUM_PATH can point to a separately installed Chromium executable. The optional service checks require the TEST variables. The Dart browser integration runs only with DART_BIN set. Check the runner output for skips. Compare the hash against results/APK.sha256.

## Browser check against a connected app

In the recorded run, the Android emulator loaded scan-card.png from Photos. ML Kit read the barcode, lot and date. An employee entered the name, quantity and rates, checked the values and saved the lot. Chromium then retrieved the receipt from that same demo. After confirming the half-kilo sale in the Android app, both Android and Chromium showed 0.75 kg. The ledger contained exactly one receipt and one sale. The initial emulator launch exceeded the Android activity wait time, then completed. See results/android-emulator.txt.

On a fresh demo, follow the phone walkthrough with the included card. From a source installation with Playwright and Chromium available, use the following two commands at the indicated points. The first reads the manager dashboard immediately after saving the lot, before checkout. The second reads it after selling 0.50 kg. Neither command registers a receipt or sale. They expect exactly the sample product, lot, price and date.

```sh
node test/check-sample.js --received
node test/check-sample.js
```

For the lightweight version, run Check-Sale.cmd or `node tools/verify-sale.mjs` after the sale to check the server's receipt, sale and closing balance. This only needs Node and the running demo. An automated record of these values cannot certify camera image quality or how the values were entered.

## Physical verification pending

The Windows command files and the included ARM64 APK still need to run on the target laptop and phone. Follow [the device checklist](DEVICE-TEST.md). Camera focus, glare, different fonts, camera permissions, actual USB connectivity, hardware speed and device-specific installation policies remain open. No load, penetration or long-term field study was performed. A passing test suite cannot guarantee an error-free project.
