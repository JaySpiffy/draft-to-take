@echo off
setlocal
set "APP_ROOT=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%APP_ROOT%installer\windows-native\scripts\install-full-studio.ps1"
if errorlevel 1 (
  echo.
  echo Draft to Take could not install the Full Studio model packs and voice runtime.
  echo Run DraftToTake-Diagnostics.bat for details.
  pause
  exit /b 1
)
echo.
echo Full Studio model packs, voice runtime, and script LLM runtime are ready.
pause
