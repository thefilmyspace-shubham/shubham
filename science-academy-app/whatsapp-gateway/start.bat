@echo off
title Science Academy WhatsApp
cd /d %~dp0
if not exist node_modules (
  echo First time: installing, please wait...
  call npm install --no-audit --no-fund
)
:again
node index.mjs
echo Stopped. Starting again in 10 seconds (close this window to stop)...
timeout /t 10 /nobreak >nul
goto again
