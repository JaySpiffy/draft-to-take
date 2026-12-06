@echo off
REM Draft to Take Docker Logs Viewer

cd /d "%~dp0"
docker compose logs -f
