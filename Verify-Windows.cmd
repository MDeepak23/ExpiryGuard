@echo off
setlocal
cd /d "%~dp0"
node tools/verify.mjs
if errorlevel 1 (
  echo Check failed. Read the message above.
) else (
  echo The isolated service check passed. Start-Demo.cmd opens the dashboard.
)
pause
