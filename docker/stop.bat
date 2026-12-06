@echo off
REM Draft to Take Docker Stop Script

echo ============================================
echo   Stopping Draft to Take Docker Stack
echo ============================================
echo.

cd /d "%~dp0"
docker compose -f docker-compose.yml -f docker-compose.gpu.yml down

echo.
echo [INFO] Draft to Take stopped.
echo.
echo To remove volumes (delete all data), run:
echo   docker compose -f docker-compose.yml -f docker-compose.gpu.yml down -v
echo.

pause
