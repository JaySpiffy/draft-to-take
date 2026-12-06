@echo off
setlocal
set "DATA_DIR=%USERPROFILE%\DraftToTake\shared"
if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"
start "" "%DATA_DIR%"
