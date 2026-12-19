@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 goto fail
where py.exe >nul 2>nul
if errorlevel 1 goto fail
echo This setup uses a running local MongoDB server on port 27017.
echo Installing Node dependencies and creating a local Python 3.12 environment.
if not exist "node_modules\mongoose" call npm ci --no-audit --no-fund
if not exist "node_modules\mongoose" goto fail
if not exist ".venv\Scripts\python.exe" py -3.12 -m venv .venv
if errorlevel 1 goto fail
.venv\Scripts\python.exe -m pip install -r ml\requirements.txt
if errorlevel 1 goto fail
set "ML_PORT=5055"
set "DEMO=1"
set "ML_URL=http://127.0.0.1:5055"
set "MONGO_URI=mongodb://127.0.0.1:27017"
set "MONGO_DB=expiryguard"
set "PORT=3030"
set "OPEN_BROWSER=1"
start "ExpiryGuard forecasts" ".venv\Scripts\python.exe" ml\app.py
node api\main.js
if errorlevel 1 goto fail
exit /b
:fail
echo Verify Node.js 22.14+, Python 3.12 with the py launcher, internet access and a running MongoDB server.
echo Start-Demo.cmd runs the lightweight version with only Node.js.
pause
exit /b 1
