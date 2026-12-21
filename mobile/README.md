# ExpiryGuard store companion

In 2.3 a manager can open Forecasts → Stock at expiry → Price optimizer. Compare prices, select a discount, then review and confirm the change. The new button requires the 2.3 API.

See ../UPDATE.md for the Android test build, and ../docs/DEVICE-TEST.md for the USB demo. Use Flutter 3.44.4 / Dart 3.12.2, Android SDK 36, NDK 28.2.13676358, CMake 3.22.1 and JDK 21 for the matching source build. Android minSdk is 24.

```sh
flutter pub get
flutter analyze
flutter test
flutter build apk --release --target-platform android-arm64 --split-per-abi --dart-define=API_URL=https://expiryguard-api-19x7.onrender.com
```

The Gradle release variant uses the local development key for testing. Never distribute this build as a production release. Android signing keys, SDK paths and caches are excluded. The barcode and text models run on the device. A scan takes a photo or uses an existing picture. The public API origin defaults to the Render service in lib/service.dart. Changing the server requires a new build. For a local development emulator, use `flutter run --dart-define=API_URL=http://10.0.2.2:3030`. For a connected phone, use the USB instructions in the device guide.

The optional command `dart run tool/api_check.dart http://127.0.0.1:3030` exercises the mobile HTTP client and writes one synthetic product to a running demo only. It is not a camera test.

For the new cart, use `dart run tool/cart_check.dart http://127.0.0.1:3030` against an isolated local demo. It creates a synthetic SKU and two lots, removes an unconfirmed item, checks out from two batches, retries and verifies stock and revenue. Neither command exercises the physical camera.

For the release build, Flutter supplies the Gradle wrapper on a fresh Android setup. The packaged development APK uses the test app ID com.expiryguard.companion. Your local signing key may differ. Keep your own stable release key outside the repository for any future production distribution.
