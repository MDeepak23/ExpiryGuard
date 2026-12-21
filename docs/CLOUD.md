# ExpiryGuard cloud deployment

For an existing store start with [UPDATE.md](../UPDATE.md). The steps below cover a fresh deployment.

The Vercel dashboard and the Flutter app call one HTTPS API on Render. The API uses Mongoose to connect to your MongoDB Atlas database. Flask runs on loopback inside the same Render container and does not need its own public URL. The local quick demo remains available independently.

1. Extract the ZIP and push the **contents of the ExpiryGuard directory** to a Git repository you control. Keep the Android APK and local demo data out of the repository. The existing .gitignore excludes them. Import that repository into [Vercel](https://vercel.com/) and reserve its dashboard domain. The first build can be redeployed once the API URL is known.
2. Create a MongoDB Atlas database user with read and write access to the expiryguard database. In Atlas Network Access, allow the outbound IP ranges listed for your Render service. Use the Atlas connection URI, with the database user's password URL-encoded if required. Keep the URI private.
3. Create a [Render](https://render.com/) Blueprint using render.yaml or create a Docker web service from the same repository and set the health check path to /api/health. Select a plan that can run Node and scikit-learn together. Set the following service variables in Render.

   | Variable | Value |
   | --- | --- |
   | MONGO_URI | Your private Atlas URI |
   | WEB_ORIGIN | Your exact Vercel HTTPS origin without a trailing slash |
   | MANAGER_PASSWORD | A private password of 10 to 128 characters |
   | STAFF_PASSWORD | A different private password of 10 to 128 characters |

4. Check /api/health on your Render HTTPS URL. Expect ok true and storage MongoDB. Set PUBLIC_API_ORIGIN in Vercel to that Render HTTPS origin with no path. Redeploy Vercel so the frontend bundle picks it up. Use your production Vercel URL because the API allows that exact browser origin.
5. Open Vercel and sign in as manager. The cloud store starts empty. Receive a product and check the expiryguard database and stores collection in Atlas.
6. If your backend is https://expiryguard-api-19x7.onrender.com, install the development-signed ExpiryGuard-2.3.apk on an ARM64 Android 7+ phone. Sign in with a store username and password. Open Forecasts on both devices and compare the same product. Check the version field at /api/health for 2.3.0.
7. If you host a different backend, build the APK with your own public HTTPS origin. Run these commands from mobile.

   ```sh
   flutter pub get
   flutter build apk --release --target-platform android-arm64 --split-per-abi --dart-define=API_URL=https://YOUR-SERVICE.onrender.com
   ```

   The output is build/app/outputs/flutter-apk/app-arm64-v8a-release.apk. The backend origin is public configuration. Keep passwords and the Atlas URI in Render. The Android sign-in screen has no server field.

The local MongoDB schema is retained. Cloud deployment does not copy the local JSON demo or local database to Atlas. This is a single-store project with manager and staff accounts.
