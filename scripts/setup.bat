@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0\.."

echo ========================================================
echo   Spatial Room Studio - Windows Setup
echo ========================================================

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found on PATH. Please install Node.js v20+ from https://nodejs.org/
  pause
  exit /b 1
)

where python >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python not found on PATH. Please install Python 3.10+ and check "Add Python to PATH".
  pause
  exit /b 1
)

where ffmpeg >nul 2>nul
if errorlevel 1 (
  echo [WARN] ffmpeg not found on PATH. Dual Audio FFmpeg decode and some codecs require ffmpeg.
)

echo.
echo [1/3] Installing Node.js dependencies...
call npm install
if errorlevel 1 (
  echo [ERROR] npm install failed.
  pause
  exit /b 1
)

echo.
echo [2/3] Creating Python virtual environment (.venv)...
if not exist ".venv\Scripts\python.exe" (
  python -m venv .venv
  if errorlevel 1 (
    echo [ERROR] Failed to create .venv
    pause
    exit /b 1
  )
)

echo.
echo [3/3] Installing Python audio/DSP dependencies...
".venv\Scripts\python.exe" -m pip install --upgrade pip
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 (
  echo [ERROR] pip install -r requirements.txt failed.
  pause
  exit /b 1
)

echo.
echo [OK] Setup complete! Run scripts\start.bat to launch Spatial Room Studio.
pause
