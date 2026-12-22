@echo off
setlocal
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Please install Node.js 18 or newer.
  pause
  exit /b 1
)
if not exist "dist\index.html" (
  echo Building UI...
  if not exist ".tmp" mkdir ".tmp"
  set "TEMP=%~dp0.tmp"
  set "TMP=%~dp0.tmp"
  call npm run build
  if errorlevel 1 (
    echo Build failed. See the messages above.
    pause
    exit /b 1
  )
)
start "" wscript.exe "%~dp0launcher.vbs"
endlocal
