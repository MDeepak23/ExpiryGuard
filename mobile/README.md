# ExpiryGuard store companion

See ../docs/DEVICE-TEST.md for the packaged ARM64 test build. Use Flutter 3.44.4 / Dart 3.12.2, Android SDK 36, NDK 28.2.13676358, CMake 3.22.1 and JDK 21 for the matching source build. Android minSdk is 24.

```sh
flutter pub get
flutter analyze
flutter test
flutter build apk --release --target-platform android-arm64 --split-per-abi
```

The Gradle release variant uses the local development key for testing. Never distribute this build as a production release. Android signing keys, SDK paths and caches are excluded. The barcode and text models run on the device. A scan takes a photo or uses an existing picture. For an Android emulator, use 10.0.2.2 or adb reverse. For a connected phone, use the USB instructions in the device guide.

The optional command `dart run tool/api_check.dart http://127.0.0.1:3030` exercises the mobile HTTP client and writes one synthetic product to a running demo only. It is not a camera test.
