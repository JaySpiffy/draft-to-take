# Draft to Take Deployment Guide

This project is Docker-first.

The supported way to run and deploy it is through the Docker stack in [../../docker/README.md](../../docker/README.md), not a host-managed Python workflow.

## Requirements

- Docker Desktop with WSL2 backend on Windows, or Docker Engine on Linux
- NVIDIA drivers and NVIDIA Container Toolkit if you want GPU acceleration
- 16GB RAM minimum, 32GB recommended
- Enough free disk space for the model bundle and generated outputs

## First Start

From the repo root:

```powershell
docker\start.bat
```

Or manually:

```powershell
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml up -d --build
```

The bundled starter launches the free-beta Full Studio sidecars by default when Docker can see an NVIDIA GPU. Manual profile commands are still useful for maintenance:

```powershell
# Synthetic reusable voice creation
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml --profile omnivoice up -d --build omnivoice backend

# SFX/ambience and instrumental music generation
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml --profile sfx --profile music up -d --build sfx music backend frontend
```

The bundled GPU starter launches MOSS-SoundEffect v2.0 for SFX/ambience and
ACE-Step 1.5 for instrumental music. Both download pinned official models into
`shared/models`, run in isolated containers, and unload after jobs by default.
User-owned audio import remains available, and there is no legacy fallback.

## Ports

- Frontend: `http://localhost:3000`
- Backend API: `http://localhost:8001`
- API docs: `http://localhost:8001/docs`
- MOSS worker: `http://localhost:8020`
- ACE-Step worker: `http://localhost:8040`

The helper script can automatically choose nearby free ports if the defaults are busy.

For another PC on the same private network, open the frontend with the host machine's LAN IP:

```text
http://<host-lan-ip>:3000
```

Normal browser use only needs the frontend port because the frontend proxies `/api` to the backend.

## Model Management

The backend uses:

```text
shared/models/checkpoints
```

If required model files are missing, the backend can auto-download the official IndexTTS2 bundle on first start.

Useful environment variables:

- `INDTEXTS_AUTO_DOWNLOAD_MODELS=true|false`
- `INDTEXTS_MODEL_REPO=IndexTeam/IndexTTS-2`
- `HF_TOKEN` for authenticated Hugging Face downloads when needed

## Common Runtime Options

- `INDTEXTS_USE_GPU=true|false`
- `INDTEXTS_DEVICE=auto|cpu|cuda|cuda:0|xpu|mps`
- `INDTEXTS_USE_FP16=auto|true|false`
- `INDTEXTS_SPEAKER_ANALYSIS_DEVICE=cpu|cuda|cuda:0`
- `INDTEXTS_TTS_LOAD_ON_STARTUP=true|false`
- `INDTEXTS_FRONTEND_HOST_PORT`
- `INDTEXTS_BACKEND_HOST_PORT`
- `INDTEXTS_OMNIVOICE_SERVICE_URL`

## Common Commands

```powershell
# Start everything
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml up -d --build

# Start just the backend
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml up -d --build backend

# View backend logs
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml logs -f backend

# Run a focused backend contract test
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml exec backend python3 -m pytest -q tests/backend/test_line_emotion_contract.py

# Stop the stack
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml down
```

## Backend Only Runtime

If you only want the API container during maintenance or debugging:

```powershell
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml up -d --build backend
```

Then open:

- Swagger UI: [http://localhost:8001/docs](http://localhost:8001/docs)
- ReDoc: [http://localhost:8001/redoc](http://localhost:8001/redoc)
- Health: [http://localhost:8001/health](http://localhost:8001/health)

Main backend route areas:

- `GET /health`
- `GET /api/script-assistant/settings`
- `POST /api/script-assistant/generate`
- `POST /api/script-assistant/rewrite-selection`
- `GET /api/runtime/tts`
- `POST /api/runtime/tts/load`
- `POST /api/conversation/generate`
- `GET /api/conversation/status/{conversation_id}`
- `GET /api/conversation/results/{conversation_id}`
- `POST /api/conversation/projects/save`
- `GET /api/speakers/`
- `GET /api/speakers-tools/quality-report/{filename}`
- `GET /api/sfx/status`
- `POST /api/sfx/generate`
- `POST /api/sfx/generate-batch`
- `POST /api/sfx/unload`
- `POST /api/audio-process/*`
- `POST /api/timeline/*`

Useful backend environment variables:

- `INDTEXTS_DEVICE`
- `INDTEXTS_USE_FP16`
- `INDTEXTS_USE_GPU`
- `INDTEXTS_SPEAKER_ANALYSIS_DEVICE`
- `INDTEXTS_TTS_LOAD_ON_STARTUP`
- `INDTEXTS_AUTO_DOWNLOAD_MODELS`
- `INDTEXTS_MODEL_REPO`
- `INDTEXTS_DEBUG`
- `HF_TOKEN`

## Health Checks

- Backend: `http://localhost:8001/health`
- Frontend proxy health: `http://localhost:3000/api/health`

## Production Notes

- Put a reverse proxy in front of the Dockerized frontend/backend if you need HTTPS or a domain name.
- Persist `shared/models`, `shared/audio`, and `shared/data`.
- Treat `shared/audio/speakers`, `shared/audio/source_clips`, `shared/audio/outputs`, `shared/audio/sfx`, `shared/audio/ambience`, `shared/audio/music`, and `shared/data/project_saves` as local user data, not repo assets.
- If you deploy on a GPU host, make sure Docker can see the NVIDIA runtime before starting the stack.
- Keep the OmniVoice and SFX/ambience/music sidecars optional. They have separate dependency stacks and should not be required for the normal Script Canvas dialogue path.

## Troubleshooting

- If GPU is not available, the backend will still run in CPU mode, but startup and generation will be slower.
- If `/health` reports `runtime_device: cuda:0` and `using_gpu: true`, the TTS model is on GPU. CPU usage can still appear during audio prep, export, waveform work, and speaker-analysis helpers.
- If the backend takes a long time on first start, it may be downloading models, compiling/warming DeepSpeed extensions, or eagerly loading TTS because `INDTEXTS_TTS_LOAD_ON_STARTUP=true`.
- By default, the backend uses lazy TTS loading, so `/health` can be healthy with `model_loaded: false` until the UI requests generation or runtime load.
- If model download should be disabled, set `INDTEXTS_AUTO_DOWNLOAD_MODELS=false` and pre-seed `shared/models/checkpoints` yourself.
- If SFX, ambience, or music generation is unavailable, confirm the `sfx` Compose profile is running and check `GET /api/sfx/status`. Script Canvas dialogue generation does not require the SFX sidecar, but the default GPU launcher starts it so the full studio workflow is available.
