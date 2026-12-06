# Draft to Take Docker Deployment

Quick start guide for running Draft to Take with Docker.

The bundled startup flow is GPU-first:

- if Docker can see your NVIDIA runtime, the backend starts on GPU
- if not, the app falls back to CPU so it still comes up

## Prerequisites

- Docker Desktop with WSL2 backend (Windows) or Docker Engine (Linux)
- NVIDIA Container Toolkit (for GPU support)
- NVIDIA GPU with CUDA 12.8 support
- At least 16GB RAM, 32GB recommended
- 50GB+ disk space for models

### Install NVIDIA Container Toolkit (Windows)

1. Install latest NVIDIA drivers
2. In Docker Desktop: Settings > General > enable "Use WSL 2 based engine"
3. Settings > Resources > WSL Integration > enable for your distro

### Install NVIDIA Container Toolkit (Linux)

```bash
curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey | sudo gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg
curl -s -L https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list | \
  sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#' | \
  sudo tee /etc/apt/sources.list.d/nvidia-container-toolkit.list
sudo apt-get update
sudo apt-get install -y nvidia-container-toolkit
sudo nvidia-ctk runtime configure --runtime=docker
sudo systemctl restart docker
```

## Quick Start

### Option 1: Use the bundled starter (recommended)

From the repo root:

```powershell
docker\start.bat
```

The starter keeps the app Docker-first, checks for an NVIDIA runtime, and picks free host ports in the usual ranges when the defaults are occupied.

### Option 2: Start Compose manually

If you already have models downloaded:

```powershell
# From the repo root, with GPU override
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml up -d
```

Or from the repo's `docker/` folder:

```powershell
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d
```

The bundled `docker\start.bat` starts the current free-beta Full Studio sidecars by default:

- managed local Qwen for AI Thread and emotion detection
- OmniVoice Voice Designer for creating prepared voices without recordings
- MOSS-SoundEffect v2.0 for SFX and ambience
- ACE-Step 1.5 for instrumental music

The OmniVoice pretrained model is non-commercial, so it is allowed only in the
current free-beta/non-commercial workflow unless separate permission is
obtained. You can still start services manually:

```powershell
# Managed local script LLM with llama.cpp / GGUF Qwen
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml --profile llm up -d --build script-llm backend frontend

# Synthetic voice design with OmniVoice
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml --profile omnivoice up -d --build omnivoice backend

# SFX/ambience and instrumental music generation
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml --profile sfx --profile music up -d --build sfx music backend frontend

# Optional CosyVoice3 production dialogue (IndexTTS2 remains the default)
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml --profile cosy-dialogue up -d --build cosy-dialogue backend frontend

```

The bundled `docker\start.bat` starts the `llm` and `omnivoice` profiles by default. Set
`INDTEXTS_SCRIPT_LLM_ENABLED=false` before running it if you want to use an
external provider such as LM Studio only. Set
`INDTEXTS_OMNIVOICE_ENABLED=false` to disable Voice Designer. Set
`INDTEXTS_SFX_ENABLED=false` to skip the MOSS and ACE workers. User-owned sound
imports remain available either way.

Set `INDTEXTS_COSY_DIALOGUE_ENABLED=true` before `docker\start.bat` to start the
experimental managed CosyVoice3 dialogue worker. The pinned model downloads to
the shared Hugging Face cache on first use. This does not change a project's
dialogue engine automatically; select CosyVoice3 in Model Manager when wanted.

### Option 3: First-time setup with model download

```powershell
# Build and run (the backend downloads the official IndexTTS2 model bundle into shared/models/checkpoints on first start)
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml up -d --build

# Watch logs
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml logs -f backend
```

If you want to disable the automatic download and provide the models yourself, set:

```powershell
$env:INDTEXTS_AUTO_DOWNLOAD_MODELS="false"
```

### Access the Application

- **Frontend UI:** http://localhost:3000
- **Backend API:** http://localhost:8001
- **API Docs:** http://localhost:8001/docs

The bundled `start.bat` script auto-picks the next free frontend port in the `3000-3010` range and the next free backend port in the `8001-8010` range, so it can usually start cleanly even if other local services already occupy the defaults.

### Access From Another PC On Your Local Network

From another computer on the same private network, use the host machine's LAN IP:

```text
http://<host-lan-ip>:3000
```

The frontend proxies `/api` to the backend, so normal browser use only needs the frontend port. If Windows blocks the connection, allow the frontend port on the private profile:

```powershell
New-NetFirewallRule -DisplayName "Draft to Take Frontend LAN" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3000 -Profile Private
```

Only expose the backend port (`8001` by default) if you intentionally need direct API access from another machine.

## Architecture

```
┌─────────────────────────────────────────┐
│  Frontend (Nginx) :80                   │
│  - Serves static HTML/CSS/JS            │
│  - Proxies /api/* to backend            │
└──────────────┬──────────────────────────┘
               │
┌──────────────▼──────────────────────────┐
│  Backend (FastAPI) :8000                │
│  - IndexTTS2 engine                     │
│  - REST API endpoints                   │
│  - GPU accelerated inference            │
└─────────────────────────────────────────┘
               │
┌──────────────▼──────────────────────────┐
│  Managed Script LLM Sidecar :8030       │
│  - llama.cpp OpenAI-compatible server   │
│  - Qwen GGUF models from shared/models  │
│  - AI Thread + emotion detection        │
└─────────────────────────────────────────┘
               │
┌──────────────▼──────────────────────────┐
│  Optional OmniVoice Sidecar :8010       │
│  - Synthetic prepared voice WAVs only   │
│  - Separate Python dependency stack     │
└─────────────────────────────────────────┘
               │
┌──────────────▼──────────────────────────┐
│  MOSS SFX Sidecar :8020                 │
│  - SFX and ambience at 48 kHz           │
│  - Lazy-loads and unloads after jobs    │
└─────────────────────────────────────────┘
               │
┌──────────────▼──────────────────────────┐
│  ACE Music Sidecar :8040               │
│  - Instrumental music beds             │
│  - Lazy-loads and unloads after jobs    │
└─────────────────────────────────────────┘
               │
┌──────────────▼──────────────────────────┐
│  Bind-Mounted Project Data              │
│  - shared/models (TTS, LLM, HF cache)   │
│  - shared/audio/outputs                 │
│  - shared/audio/speakers                │
│  - shared/audio/sfx                     │
│  - shared/audio/ambience                │
│  - shared/audio/music                   │
│  - shared/audio/source_clips/temp/uploads │
└─────────────────────────────────────────┘
```

## Data Management

The stack uses bind-mounted folders, so generated files and downloaded models
survive container rebuilds. By default Docker uses this checkout's ignored
`shared/` folder. For a cleaner source checkout, set an absolute external root
before starting:

```powershell
$env:DRAFT_TO_TAKE_SHARED_ROOT = "$env:USERPROFILE\DraftToTake\shared"
docker\start.bat
```

You can also save `DRAFT_TO_TAKE_SHARED_ROOT` in the repo-local `.env` file.
The selected root must contain the `models/`, `audio/`, and `data/`
subdirectories. Draft to Take never deletes or merges an existing shared root
automatically.

```powershell
Get-ChildItem $env:DRAFT_TO_TAKE_SHARED_ROOT\models
```

### Backup outputs

```powershell
Compress-Archive -Path $env:DRAFT_TO_TAKE_SHARED_ROOT\audio\outputs\* -DestinationPath .\draft-to-take-outputs-backup.zip -Force
```

### Clean up (WARNING: deletes all data)

```powershell
docker compose down -v
```

## Configuration

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| DRAFT_TO_TAKE_SHARED_ROOT | `../shared` relative to `docker/` | Absolute host root for models, voices, projects, and generated audio. |
| INDTEXTS_USE_GPU | true | Enable GPU acceleration |
| INDTEXTS_DEVICE | auto | Device selection: auto, cpu, cuda, cuda:0, xpu, or mps |
| INDTEXTS_USE_FP16 | auto | Precision mode: auto, true, or false |
| INDTEXTS_USE_DEEPSPEED | true | Enable DeepSpeed inference acceleration inside the backend container |
| INDTEXTS_INSTALL_DEEPSPEED | true | Install the DeepSpeed package into the backend image during `docker compose build` |
| INDTEXTS_OMNIVOICE_ENABLED | true | Starts the free-beta OmniVoice Voice Designer; paid builds require separate model permission or replacement weights |
| INDTEXTS_OMNIVOICE_SERVICE_URL | http://omnivoice:8010 | OmniVoice sidecar URL used only by the Voices synthetic voice flow |
| INDTEXTS_OMNIVOICE_SERVICE_TIMEOUT | 10 | Backend timeout for checking whether the optional OmniVoice sidecar is available |
| INDTEXTS_OMNIVOICE_HOST_PORT | 8010 | Host port for the optional OmniVoice sidecar API |
| INDTEXTS_COSY_DIALOGUE_ENABLED | false | Start the optional experimental CosyVoice3 production-dialogue worker from `docker\start.bat` |
| INDTEXTS_COSY_DIALOGUE_SERVICE_URL | http://cosy-dialogue:8065 | Trusted internal URL for the managed CosyVoice3 worker |
| INDTEXTS_COSY_DIALOGUE_SERVICE_TIMEOUT | 900 | Backend timeout for CosyVoice3 model load and generation |
| INDTEXTS_COSY_DIALOGUE_HOST_PORT | 8065 | Loopback host port for the optional CosyVoice3 worker API |
| INDTEXTS_SFX_ENABLED | true | Start the isolated MOSS SFX/ambience and ACE-Step music workers when an NVIDIA GPU is available |
| OMNIVOICE_DEVICE | auto | Device selection inside the optional OmniVoice sidecar |
| OMNIVOICE_MODEL_ID | k2-fsa/OmniVoice | Hugging Face model ID used by the optional OmniVoice sidecar |
| OMNIVOICE_AUTO_DOWNLOAD | true | Download the OmniVoice model snapshot into the shared Hugging Face cache when missing |
| OMNIVOICE_DOWNLOAD_ON_START | true | Begin the OmniVoice download from sidecar health/status checks instead of waiting for the first generation |
| INDTEXTS_SCRIPT_LLM_ENABLED | true | `docker\start.bat` flag that starts the managed local script LLM sidecar by default |
| INDTEXTS_SCRIPT_LLM_HOST_PORT | 8030 | Host port for the managed local script LLM sidecar API |
| INDTEXTS_SCRIPT_LLM_SERVICE_URL | http://script-llm:8030 | Backend URL for the managed Draft to Take Local Qwen provider |
| INDTEXTS_SCRIPT_LLM_SERVICE_TIMEOUT | 180 | Backend timeout for managed local LLM requests |
| SCRIPT_LLM_MODEL_ROOT | /app/shared/models/llm | Mounted folder scanned for `.gguf` script-writing models |
| SCRIPT_LLM_DEFAULT_MODEL |  | Optional default GGUF filename or model id to load first |
| SCRIPT_LLM_AUTO_LOAD | true | Load the selected/default model when the first OpenAI-compatible request arrives |
| SCRIPT_LLM_AUTO_DOWNLOAD | true | Download the default Qwen GGUF into `shared/models/llm` when the folder is empty |
| SCRIPT_LLM_MODEL_REPO_ID | Qwen/Qwen3-8B-GGUF | Official Hugging Face repo used for the managed script LLM first-run download |
| SCRIPT_LLM_MODEL_REVISION | 7c41481f57cb95916b40956ab2f0b139b296d974 | Pinned official Qwen model revision |
| SCRIPT_LLM_MODEL_FILENAME | Qwen3-8B-Q4_K_M.gguf | GGUF filename downloaded from `SCRIPT_LLM_MODEL_REPO_ID` |
| SCRIPT_LLM_CTX_SIZE | 10000 | llama.cpp context window used for the managed script model |
| SCRIPT_LLM_GPU_LAYERS | -1 | Number of layers offloaded to GPU; `-1` asks llama.cpp to offload as much as possible |
| SCRIPT_LLM_PARALLEL | 1 | llama.cpp parallel request slots |
| SCRIPT_LLM_LOAD_TIMEOUT_SECONDS | 300 | Time allowed for the GGUF model to load |
| SCRIPT_LLM_REQUEST_TIMEOUT_SECONDS | 180 | Time allowed for proxied completion requests |
| SCRIPT_LLM_DISABLE_THINKING | true | Adds Qwen's `/no_think` switch to requests unless the prompt explicitly includes `/think` or `/no_think`, which keeps AI Thread actions and JSON emotion detection concise |
| SCRIPT_LLM_EXTRA_ARGS |  | Optional extra `llama-server` arguments for advanced local tuning |
| INDTEXTS_SFX_SERVICE_URL | http://sfx:8020 | MOSS SFX/ambience worker URL |
| INDTEXTS_MUSIC_SERVICE_URL | http://music:8040 | ACE-Step instrumental music worker URL |
| INDTEXTS_SFX_SERVICE_TIMEOUT | 900 | Timeout for first-run download/load and sound generation |
| INDTEXTS_SFX_HOST_PORT | 8020 | Host port for the MOSS worker API |
| INDTEXTS_MUSIC_HOST_PORT | 8040 | Host port for the ACE-Step worker API |
| MOSS_SFX_DEVICE | cuda | Device used by MOSS-SoundEffect v2.0 |
| MOSS_SFX_MODEL_ID | OpenMOSS-Team/MOSS-SoundEffect-v2.0 | Official MOSS model repository |
| MOSS_SFX_MODEL_REVISION | e35df4d82fbe87fcd5d14e5d100e349c0c3c076d | Pinned MOSS model revision |
| MOSS_SFX_INFERENCE_STEPS | 100 | MOSS denoising steps |
| ACE_MUSIC_DEVICE | cuda | Device used by ACE-Step 1.5 |
| ACE_MUSIC_MODEL_ID | ACE-Step/Ace-Step1.5 | Official ACE-Step model repository |
| ACE_MUSIC_MODEL_REVISION | 19671f406d603126926c1b7e2adc169acbcade22 | Pinned ACE-Step model revision |
| ACE_MUSIC_MODEL_NAME | acestep-v15-turbo | ACE-Step checkpoint used for local instrumental beds |
| ACE_MUSIC_INFERENCE_STEPS | 8 | Turbo-model denoising steps |
| INDTEXTS_SFX_AUTO_UNLOAD_AFTER_GENERATION | true | Unload sound models after each batch to return VRAM to IndexTTS2 |
| SFX_VRAM_MIN_FREE_MB | 4096 | Minimum free VRAM target before loading the SFX model |
| MUSIC_VRAM_MIN_FREE_MB | 4096 | Minimum free VRAM target before loading the music model |
| INDTEXTS_VRAM_GUARD_SFX_MIN_FREE_MB | 4096 | Backend-side free VRAM target before asking the SFX sidecar to load |
| INDTEXTS_VRAM_GUARD_MUSIC_MIN_FREE_MB | 4096 | Backend-side free VRAM target before asking the music sidecar path to load |
| INDTEXTS_SPEAKER_ANALYSIS_DEVICE | cpu | Device for speaker/audio-analysis helpers. Keep this on CPU unless you are deliberately trading more VRAM for helper speed. |
| INDTEXTS_TTS_LOAD_ON_STARTUP | false | Load the TTS model during backend startup instead of lazy-loading on first generation |
| INDTEXTS_DEBUG | false | Enable debug logging |
| INDTEXTS_AUTO_DOWNLOAD_MODELS | true | Automatically download the official IndexTTS2 model bundle when required files are missing |
| INDTEXTS_MODEL_REPO | IndexTeam/IndexTTS-2 | Hugging Face repo used for automatic model download |
| INDTEXTS_PORT | 8000 | Backend port inside the container |
| INDTEXTS_FRONTEND_HOST_PORT | 3000 | Frontend port exposed on your host |
| INDTEXTS_BACKEND_HOST_PORT | 8001 | Backend port exposed on your host |

`INDTEXTS_DEVICE=auto` lets the Python runtime pick the best supported accelerator it can see. Today the app can choose between `cuda`, `xpu`, `mps`, and `cpu` in code, but this Docker stack is still built on an NVIDIA CUDA image, so non-NVIDIA accelerators would need a different container base image and runtime setup.

DeepSpeed is the default in the Docker GPU path. The first DeepSpeed-enabled startup can take longer while extensions warm up or compile, but the compose stack mounts persistent Torch extension and Triton cache volumes so those compiled artifacts survive container recreation. If DeepSpeed initialization fails on a given run, the backend falls back to standard GPU inference instead of taking the API down.

The current default is lazy TTS loading: the backend can be healthy while `model_loaded` is `false`, then Script Canvas, Timeline, or the runtime controls load the model on demand. Set `INDTEXTS_TTS_LOAD_ON_STARTUP=true` only if you deliberately want startup to block until the model is loaded.

Seeing CPU activity does not always mean TTS fell back to CPU. The health payload is the source of truth for the loaded TTS runtime (`runtime_device`, `using_gpu`, and `using_deepspeed`). Audio preprocessing, ffmpeg/pydub export, waveform work, and speaker-analysis helpers can still use CPU while the IndexTTS2 model is loaded on `cuda:0`.

The managed Draft to Take Local Qwen provider is a separate `script-llm` sidecar backed by llama.cpp. It exposes the same local model controls as LM Studio inside Settings, but the model files live in `shared/models/llm` and the app can load or unload them through Docker. On first run, if that folder has no `.gguf`, the sidecar downloads the pinned official `Qwen/Qwen3-8B-GGUF/Qwen3-8B-Q4_K_M.gguf` unless `SCRIPT_LLM_AUTO_DOWNLOAD=false`. This provider is used by the AI Thread, planning/validation helpers, and Qwen emotion detection. LM Studio remains supported as an external provider, but it is optional.

Start or rebuild the managed local script LLM sidecar manually:

```powershell
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml --profile llm up -d --build script-llm backend frontend
```

Stop just the managed script LLM sidecar when you want to free its VRAM:

```powershell
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml --profile llm stop script-llm
```

OmniVoice is not part of the Script Canvas rendering path. It runs as a
separate `omnivoice` Compose profile and creates prepared voices that IndexTTS2
then uses for dialogue. The profile is enabled in the current free beta because
it removes the need for users to record clone prompts. Its published pretrained
weights are non-commercial, so a paid package must separately license or
replace them.

The sidecar accepts the upstream voice-design controls exposed in the app: `language`, `num_step`, `guidance_scale`, `denoise`, `speed`, optional `duration`, `preprocess_prompt`, and `postprocess_output`.

Start or rebuild the sidecar manually:

```powershell
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml --profile omnivoice up -d --build omnivoice backend
```

Stop just the sidecar when you are done designing voices:

```powershell
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml stop omnivoice
```

SFX and ambience generation runs through MOSS-SoundEffect v2.0; instrumental
music runs through ACE-Step 1.5. The retired Woosh/MusicGen sidecar and publish
target remain removed. Script Canvas also imports and places user-owned audio,
and preserves `[[SFX: ...]]`, `[[AMBIENCE: ...]]`, and `[[MUSIC: ...]]` cues.
There is no procedural or legacy-model fallback.

In the normal `docker\start.bat` flow, Docker GPU detection happens before the containers start:

- NVIDIA runtime available: `INDTEXTS_USE_GPU=true` and `INDTEXTS_DEVICE=auto`
- NVIDIA runtime unavailable: `INDTEXTS_USE_GPU=false` and `INDTEXTS_DEVICE=cpu`

### Edit docker-compose.yml

```yaml
environment:
  INDTEXTS_USE_GPU: true
  INDTEXTS_DEVICE: auto
  INDTEXTS_USE_FP16: auto
  INDTEXTS_DEBUG: false
```

### Common Overrides

Run these from the `docker/` folder. Keep the `docker-compose.gpu.yml` override in GPU commands so Docker passes the NVIDIA device into the backend container.

```powershell
# Force CPU mode inside the container
$env:INDTEXTS_USE_GPU="false"; $env:INDTEXTS_DEVICE="cpu"; docker compose -f docker-compose.yml up -d

# Force a specific NVIDIA GPU
$env:INDTEXTS_DEVICE="cuda:1"; docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d

# Force FP16 on supported accelerators
$env:INDTEXTS_USE_FP16="true"; docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d

# Disable DeepSpeed but keep GPU inference enabled
$env:INDTEXTS_USE_DEEPSPEED="false"; docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d

# Start the optional OmniVoice reusable voice sidecar
docker compose -f docker-compose.yml -f docker-compose.gpu.yml --profile omnivoice up -d --build omnivoice backend

# Start the managed local Qwen / llama.cpp sidecar
docker compose -f docker-compose.yml -f docker-compose.gpu.yml --profile llm up -d --build script-llm backend frontend

# Force eager TTS model load during backend startup
$env:INDTEXTS_TTS_LOAD_ON_STARTUP="true"; docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d

# Build a smaller backend image without DeepSpeed installed
$env:INDTEXTS_INSTALL_DEEPSPEED="false"; docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --build

# Override the host ports if you do want the classic mappings
$env:INDTEXTS_FRONTEND_HOST_PORT="80"; $env:INDTEXTS_BACKEND_HOST_PORT="8000"; docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d

# Disable automatic model download
$env:INDTEXTS_AUTO_DOWNLOAD_MODELS="false"; docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d

# Keep Local Transcription model downloads manual
$env:INDTEXTS_TRANSCRIPTION_AUTO_DOWNLOAD="false"; docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d
```

Local Transcription uses `shared/models/transcription/whisper-small-en` and
stores durable jobs under `shared/data/transcriptions`. The source recording is
copied into the job directory before inference. The default upload limit is 2
GB and can be changed with `INDTEXTS_TRANSCRIPTION_MAX_FILE_SIZE`. Automatic
model download can be disabled with `INDTEXTS_TRANSCRIPTION_AUTO_DOWNLOAD=false`;
the UI then directs the user to Model Manager instead of choosing another model.

## Troubleshooting

### GPU not detected

```powershell
# Test NVIDIA runtime
docker run --rm --gpus all nvidia/cuda:12.8.0-base-ubuntu22.04 nvidia-smi
```

Then check the app runtime:

```powershell
Invoke-RestMethod http://localhost:8001/health
docker compose -f docker-compose.yml -f docker-compose.gpu.yml exec backend nvidia-smi
```

If `/health` reports `runtime_device: cuda:0` and `using_gpu: true`, the TTS model is on GPU even if Task Manager also shows CPU usage during prep/export work.

### Models not loading

Check the mounted model directory:

```powershell
Get-ChildItem ..\shared\models\checkpoints
```

### Out of memory

Reduce batch size or enable FP16:

```yaml
environment:
  INDTEXTS_USE_FP16: true
```

### View logs

```powershell
docker compose -f docker-compose.yml -f docker-compose.gpu.yml logs -f backend
docker compose -f docker-compose.yml -f docker-compose.gpu.yml logs -f frontend
docker compose -f docker-compose.yml -f docker-compose.gpu.yml --profile llm logs -f script-llm
```

## Development

### Rebuild after code changes

```powershell
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --build
```

### Run backend only (for debugging)

```powershell
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up backend
```

### Shell into container

```powershell
docker compose -f docker-compose.yml -f docker-compose.gpu.yml exec backend /bin/bash
```

## Port Reference

| Service | Port | Purpose |
|---------|------|---------|
| Frontend | 3000 | Default host port for the web UI |
| Backend | 8001 | Default host port for the API |
| Script LLM | 8030 | Managed local Qwen / llama.cpp sidecar |

