@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 goto neednode
node -e "process.exit(+process.versions.node.split('.')[0] < 22 ? 1 : 0)"
if errorlevel 1 goto neednode
set "PORT=3030"
set "OPEN_BROWSER=1"
set "ML_URL="
echo Keep this window open. Open http://127.0.0.1:3030 if the browser does not open.
node dist-demo.cjs
if errorlevel 1 pause
exit /b
:neednode
echo Install Node.js 22.14 or later from https://nodejs.org/ then reopen Start-Demo.cmd.
pause
exit /b 1
