# Windows laptop and Android phone check

## Existing store

The development-signed Android 7+ ARM64 APK always uses https://expiryguard-api-19x7.onrender.com. Install it as ExpiryGuard 2.3 and sign in with a store username and password. Use the same SKU on the web and phone. Compare stock and forecasts without recording a test sale against real inventory.

## Isolated USB demonstration

Use a separate test phone without the supplied cloud APK. Keep all sample transactions in a local demo. You need Flutter and Android tools for this development build.

1. Extract the full source ZIP, install Node.js 22.14+ and run Verify-Windows.cmd. Expect a PASS line. Run Start-Demo.cmd and keep the window open. In the browser choose Continue as manager.
2. Install [Android SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools) on Windows if adb is missing. If needed, copy the extracted platform-tools directory into the project beside Phone-Check.cmd.
3. Connect one unlocked test phone to your trusted laptop with a data cable. Enable USB debugging temporarily and accept the connection on that device. Run Phone-Check.cmd to verify demo mode and forward port 3030. Leave the window open. In another terminal open the mobile directory and run `flutter pub get`, then `flutter run --dart-define=API_URL=http://127.0.0.1:3030`. Select the connected test phone.
4. In this local build, use **staff** and **Demo-Staff-11**. A manager can use **manager** and **Demo-Manager-11** in demo mode. Tap refresh and compare alerts with the browser.
5. On the laptop open scan-card.pdf in this folder at full size. On the phone tap Receive and Scan label. Photograph the whole label, including the barcode. Check code EGDEMO01, lot EG271 and expiry 2028-12-31. Record the raw readings before any corrections. If a field is missing, enter it manually. Test Photos with scan-card.png separately if desired.
6. Use Oat flour, Kilograms, 1.25 kg, cost ₹38/kg and selling price ₹50/kg. Confirm only after checking all fields. Save the batch once. An attempt to save the same SKU and lot a second time must fail.
7. On the phone open Checkout, tap Scan to sell and scan the sample again. Alternatively look up EGDEMO01, then choose EG271. Enter 0.5 kg, tap Add to cart and Review sale. Check lot EG271 and the total ₹25. Confirm the sale once. In the laptop browser refresh Inventory and search for EG271. Expect 0.75 kg left and one sale in Reports. Run Check-Sale.cmd while the server is still running. It reads the sample receipt, sale, price and balance from the demo API and displays PASS if they match. It cannot tell how the fields were entered, so record the raw scan separately.
8. In the browser open EG-107A on a new demo and select 5%. The proposed ₹37.05 is below its ₹38 cost and approval is blocked. An expired lot must have no sale button. Sign out when done.
9. Press a key in Phone-Check.cmd to remove forwarding, disconnect the cable and turn off USB debugging. Stop the local server with Ctrl+C. If interrupted, the cleanup command is `adb -d reverse --remove tcp:3030`.

Record the Windows version, phone model, Android version, date, OCR output, corrected fields, observed stock, any errors and pass/fail. These device-specific results are intentionally unfilled. For a second attempt use a different lot code or rename the demo data directory while the server is stopped. The test date must still be in the future.
