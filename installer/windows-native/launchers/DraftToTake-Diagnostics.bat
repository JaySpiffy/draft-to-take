@echo off
setlocal
set "APP_ROOT=%~dp0"
set "DIAG_DIR=%USERPROFILE%\DraftToTake\native"
if not exist "%DIAG_DIR%" mkdir "%DIAG_DIR%"
for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmmss"') do set "STAMP=%%i"
set "DIAG_FILE=%DIAG_DIR%\diagnostics-%STAMP%.txt"

echo Writing diagnostics to:
echo   %DIAG_FILE%
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command "& '%APP_ROOT%installer\windows-native\scripts\diagnostics-native.ps1' 2>&1 | Tee-Object -FilePath '%DIAG_FILE%'"
echo.
echo Diagnostics saved to:
echo   %DIAG_FILE%
pause
