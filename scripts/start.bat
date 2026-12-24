@echo off
setlocal
cd /d "%~dp0\.."

if not exist "node_modules" (
  echo [INFO] node_modules missing. Running scripts\setup.bat first...
  call "%~dp0setup.bat"
  if errorlevel 1 exit /b 1
)

if exist ".venv\Scripts\python.exe" (
  set "PYTHON_EXEC=%cd%\.venv\Scripts\python.exe"
)

echo Launching Spatial Room Studio...
call npm run dev
