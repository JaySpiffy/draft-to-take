@echo off
setlocal
set "APP_ROOT=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%APP_ROOT%installer\windows-native\scripts\launch-native.ps1"
if errorlevel 1 (
  echo.
  echo Draft to Take could not start.
  echo Run DraftToTake-Diagnostics.bat for details.
  pause
  exit /b 1
)
