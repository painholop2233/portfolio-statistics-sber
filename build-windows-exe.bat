@echo off
setlocal
pushd "%~dp0"

echo ==================================================
echo   FinScope - Windows 10/11 Installer Builder
echo ==================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed.
  echo Download and install Node.js LTS from https://nodejs.org/
  pause
  exit /b 1
)

echo [1/2] Installing dependencies (npm install)...
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo Retrying with --legacy-peer-deps...
  call npm install --legacy-peer-deps --no-audit --no-fund
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

echo.
echo [2/2] Building FinScope-Setup-1.0.0.exe...
call npm run dist:win
if errorlevel 1 (
  echo [ERROR] Build failed.
  pause
  exit /b 1
)

echo.
echo Done! Installer saved in release\
if exist release explorer release
pause
