@echo off
setlocal
cd /d "%~dp0"
set "PATH=%PATH%;%LOCALAPPDATA%\Android\Sdk\platform-tools;%~dp0platform-tools"
where adb.exe >nul 2>nul
if errorlevel 1 (
 echo Install Android SDK Platform-Tools or place the platform-tools folder beside this file.
 goto fail
)
node -e "fetch('http://127.0.0.1:3030/api/health').then(r=>r.json()).then(b=>{if(!b.demo)throw Error('Demo required')}).catch(()=>process.exit(1))"
if errorlevel 1 (
 echo Start the demo server from this folder and leave it open.
 goto fail
)
adb devices
adb -d get-state | findstr /x "device" >nul
if errorlevel 1 (
 echo Connect one physical phone with USB debugging enabled and authorize only this laptop.
 goto fail
)
adb -d shell pm path com.expiryguard.retail | findstr "package:" >nul
if errorlevel 1 (
 if not exist "ExpiryGuard-2.1.apk" (
   echo Place ExpiryGuard-2.1.apk here before running this check.
   goto fail
 )
 echo Installing the local test APK on the connected phone.
 adb -d install "ExpiryGuard-2.1.apk"
 if errorlevel 1 goto fail
) else (
 echo The app is already installed. Its current version is preserved.
)
adb -d reverse tcp:3030 tcp:3030
if errorlevel 1 goto fail
adb -d shell am start -W -n com.expiryguard.retail/com.expiryguard.expiry_guard.MainActivity
if errorlevel 1 goto cleanup
echo USB forwarding is active. Check the sign-in screen.
echo Change the address to the demo server http://127.0.0.1:3030
echo Username staff    Password Demo-Staff-11
echo Follow docs\DEVICE-TEST.md for camera and sale checks.
echo When finished, press a key here to remove forwarding.
pause
:cleanup
adb -d reverse --remove tcp:3030
exit /b
:fail
echo Phone connection failed.
pause
exit /b 1
