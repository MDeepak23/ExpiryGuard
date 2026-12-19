@echo off
setlocal
cd /d "%~dp0"
node tools\verify-sale.mjs
set "result=%errorlevel%"
pause
exit /b %result%
