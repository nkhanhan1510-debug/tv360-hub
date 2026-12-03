@echo off
chcp 65001 >nul
title TV360 Sports Content Hub
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [LOI] Chua cai Node.js. Tai ban LTS tai https://nodejs.org roi chay lai file nay.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Dang cai thu vien lan dau, vui long cho 1-3 phut...
  call npm install
  if errorlevel 1 (
    echo [LOI] npm install that bai. Kiem tra ket noi mang roi thu lai.
    pause
    exit /b 1
  )
)

echo Dang khoi dong web tai http://localhost:5173 ...
start "" http://localhost:5173
call npm run dev -- --port 5173 --host
pause
