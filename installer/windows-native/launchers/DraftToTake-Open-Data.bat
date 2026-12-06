@echo off
setlocal
set "DATA_DIR=%DRAFT_TO_TAKE_SHARED_DIR%"
if "%DATA_DIR%"=="" if exist "%~dp0.env.native" (
    for /f "usebackq tokens=1,* delims==" %%A in ("%~dp0.env.native") do (
        if /i "%%A"=="DRAFT_TO_TAKE_SHARED_DIR" set "DATA_DIR=%%B"
    )
)
if "%DATA_DIR%"=="" set "DATA_DIR=%USERPROFILE%\DraftToTake\shared"
if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"
start "" "%DATA_DIR%"
