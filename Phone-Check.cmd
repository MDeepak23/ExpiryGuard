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
adb -d reverse tcp:3030 tcp:3030
if errorlevel 1 goto fail
echo USB forwarding is active for the local demo. No app has been installed.
echo On a separate test device use the Flutter demo build in docs\DEVICE-TEST.md.
echo The downloadable APK always connects to Render.
echo When finished, press a key here to remove forwarding.
pause
adb -d reverse --remove tcp:3030
exit /b
:fail
echo Phone connection failed.
pause
exit /b 1
