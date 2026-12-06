@echo off
REM Draft to Take Docker Startup Script

if "%DRAFT_TO_TAKE_SHARED_ROOT%"=="" set "DRAFT_TO_TAKE_SHARED_ROOT=%~dp0..\shared"
if "%DRAFT_TO_TAKE_MODELS_ROOT%"=="" set "DRAFT_TO_TAKE_MODELS_ROOT=%DRAFT_TO_TAKE_SHARED_ROOT%\models"

echo ============================================
echo   Draft to Take Docker Stack
echo ============================================
echo.

if "%INDTEXTS_FRONTEND_HOST_PORT%"=="" (
    for /f %%i in ('powershell -NoProfile -Command "$ports = 3000..3010; foreach ($port in $ports) { if (-not (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) { $port; break } }"') do set "INDTEXTS_FRONTEND_HOST_PORT=%%i"
)

if "%INDTEXTS_BACKEND_HOST_PORT%"=="" (
    for /f %%i in ('powershell -NoProfile -Command "$ports = 8001..8010; foreach ($port in $ports) { if (-not (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) { $port; break } }"') do set "INDTEXTS_BACKEND_HOST_PORT=%%i"
)

if "%INDTEXTS_FRONTEND_HOST_PORT%"=="" (
    echo [ERROR] Could not find a free frontend host port in the 3000-3010 range.
    pause
    exit /b 1
)

if "%INDTEXTS_BACKEND_HOST_PORT%"=="" (
    echo [ERROR] Could not find a free backend host port in the 8001-8010 range.
    pause
    exit /b 1
)

REM Check Docker is running
docker info >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Docker is not running. Please start Docker Desktop.
    pause
    exit /b 1
)

REM Check for NVIDIA GPU
echo [INFO] Checking NVIDIA GPU...
docker run --rm --gpus all nvidia/cuda:12.8.0-base-ubuntu22.04 nvidia-smi >nul 2>&1
if errorlevel 1 (
    echo [WARNING] NVIDIA GPU not detected or NVIDIA Container Toolkit not installed.
    echo           The application will run in CPU mode ^(slower^).
    echo           SFX/music generation is disabled unless you opt in manually.
    echo.
    set "INDTEXTS_USE_GPU=false"
    set "INDTEXTS_DEVICE=cpu"
    if "%INDTEXTS_SFX_ENABLED%"=="" set "INDTEXTS_SFX_ENABLED=false"
    set "COMPOSE_FILES=-f docker-compose.yml"
) else (
    echo [INFO] NVIDIA GPU detected. Starting with GPU support.
    echo.
    set "INDTEXTS_USE_GPU=true"
    if "%INDTEXTS_DEVICE%"=="" set "INDTEXTS_DEVICE=auto"
    if "%INDTEXTS_USE_DEEPSPEED%"=="" set "INDTEXTS_USE_DEEPSPEED=true"
    if "%INDTEXTS_SFX_ENABLED%"=="" set "INDTEXTS_SFX_ENABLED=true"
    set "COMPOSE_FILES=-f docker-compose.yml -f docker-compose.gpu.yml"
)

REM Check if models exist
echo [INFO] Checking for models...
if not exist "%DRAFT_TO_TAKE_MODELS_ROOT%\checkpoints\gpt.pth" (
    echo [WARNING] Model files not found in %DRAFT_TO_TAKE_MODELS_ROOT%\checkpoints\
    echo           Models will be downloaded on first run ^(~5GB^).
    echo.
)

echo [INFO] Starting Draft to Take...
echo [INFO] Frontend host port: %INDTEXTS_FRONTEND_HOST_PORT%
echo [INFO] Backend host port:  %INDTEXTS_BACKEND_HOST_PORT%
echo [INFO] Shared data root:   %DRAFT_TO_TAKE_SHARED_ROOT%
if "%INDTEXTS_SCRIPT_LLM_ENABLED%"=="" set "INDTEXTS_SCRIPT_LLM_ENABLED=true"
if "%INDTEXTS_OMNIVOICE_ENABLED%"=="" set "INDTEXTS_OMNIVOICE_ENABLED=true"
if "%INDTEXTS_QWEN_VOICE_DESIGNER_ENABLED%"=="" set "INDTEXTS_QWEN_VOICE_DESIGNER_ENABLED=false"
if "%INDTEXTS_COSY_DIALOGUE_ENABLED%"=="" set "INDTEXTS_COSY_DIALOGUE_ENABLED=false"
if "%INDTEXTS_PYANNOTE_DIARIZATION_ENABLED%"=="" set "INDTEXTS_PYANNOTE_DIARIZATION_ENABLED=false"
set "COMPOSE_PROFILES_ARGS="
if /I not "%INDTEXTS_SCRIPT_LLM_ENABLED%"=="false" (
    set "COMPOSE_PROFILES_ARGS=--profile llm"
    echo [INFO] Managed local Qwen sidecar: enabled
) else (
    echo [INFO] Managed local Qwen sidecar: disabled
)
if /I not "%INDTEXTS_OMNIVOICE_ENABLED%"=="false" (
    set "COMPOSE_PROFILES_ARGS=%COMPOSE_PROFILES_ARGS% --profile omnivoice"
    echo [INFO] OmniVoice Voice Designer: enabled for the free beta
    echo [WARNING] Its published pretrained weights are non-commercial.
) else (
    echo [INFO] OmniVoice Voice Designer: disabled
)
if /I "%INDTEXTS_QWEN_VOICE_DESIGNER_ENABLED%"=="true" (
    set "COMPOSE_PROFILES_ARGS=%COMPOSE_PROFILES_ARGS% --profile qwen-voice"
    echo [INFO] Qwen3-TTS Voice Designer: enabled ^(model downloads on first use^)
) else (
    echo [INFO] Qwen3-TTS Voice Designer: optional; enable it in Model Manager setup or .env
)
if /I "%INDTEXTS_COSY_DIALOGUE_ENABLED%"=="true" (
    set "COMPOSE_PROFILES_ARGS=%COMPOSE_PROFILES_ARGS% --profile cosy-dialogue"
    echo [INFO] CosyVoice3 dialogue engine: enabled ^(model downloads on first use^)
) else (
    echo [INFO] CosyVoice3 dialogue engine: optional; IndexTTS2 remains the default
)
if /I "%INDTEXTS_SFX_ENABLED%"=="true" (
    set "COMPOSE_PROFILES_ARGS=%COMPOSE_PROFILES_ARGS% --profile sfx --profile music"
    echo [INFO] MOSS-SoundEffect v2: enabled for SFX and ambience
    echo [INFO] ACE-Step 1.5: enabled for instrumental music
) else (
    echo [INFO] SFX/music generation: disabled; user-owned imports remain available
)
if /I "%INDTEXTS_PYANNOTE_DIARIZATION_ENABLED%"=="true" (
    if "%INDTEXTS_PYANNOTE_DIARIZATION_SERVICE_URL%"=="" set "INDTEXTS_PYANNOTE_DIARIZATION_SERVICE_URL=http://pyannote-diarization:8085"
    set "COMPOSE_PROFILES_ARGS=%COMPOSE_PROFILES_ARGS% --profile pyannote"
    echo [INFO] pyannote Community-1 diarization: enabled ^(gated model; HF_TOKEN required for first download^)
) else (
    echo [INFO] pyannote Community-1 diarization: optional and disabled; SpeechBrain remains the default
)
echo.

cd /d "%~dp0"
docker compose %COMPOSE_FILES% %COMPOSE_PROFILES_ARGS% up -d --build

echo.
echo ============================================
echo   Draft to Take is starting...
echo ============================================
echo.
echo   Frontend:  http://localhost:%INDTEXTS_FRONTEND_HOST_PORT%
echo   Backend:   http://localhost:%INDTEXTS_BACKEND_HOST_PORT%
echo   API Docs:  http://localhost:%INDTEXTS_BACKEND_HOST_PORT%/docs
echo   Device:    %INDTEXTS_DEVICE%
echo   DeepSpeed: %INDTEXTS_USE_DEEPSPEED%
echo   Script LLM: %INDTEXTS_SCRIPT_LLM_ENABLED%
echo   OmniVoice: %INDTEXTS_OMNIVOICE_ENABLED%
echo   Qwen Voice Designer: %INDTEXTS_QWEN_VOICE_DESIGNER_ENABLED%
echo   CosyVoice3 dialogue: %INDTEXTS_COSY_DIALOGUE_ENABLED%
echo   SFX/music: %INDTEXTS_SFX_ENABLED%
echo   pyannote Community-1: %INDTEXTS_PYANNOTE_DIARIZATION_ENABLED%
echo.
echo   View logs: docker compose logs -f
echo   Stop:      docker compose down
echo ============================================
echo.

REM Wait and show logs
timeout /t 5 /nobreak >nul
docker compose %COMPOSE_FILES% %COMPOSE_PROFILES_ARGS% logs backend --tail 20

pause
