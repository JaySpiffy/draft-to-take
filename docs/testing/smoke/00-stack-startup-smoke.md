# Stack Startup Smoke

## Purpose

Confirm the Docker stack starts cleanly and the app reaches a usable ready state before you test any tab.

## Preconditions

- Docker Desktop is running
- NVIDIA runtime is available if you expect GPU mode
- model files already exist in `shared/models/checkpoints`, or you are prepared to wait for first-start download

## Steps

1. Start the app with [../../../docker/start.bat](../../../docker/start.bat).
2. Wait for the frontend link to appear.
3. Open [http://localhost:3000](http://localhost:3000).
4. If the page shows a temporary backend error, wait for model load to finish and refresh once.
5. Check [http://localhost:3000/api/health](http://localhost:3000/api/health).
6. Check [http://localhost:8001/health](http://localhost:8001/health).
7. Confirm the header badge in the UI changes from `Checking API...` to a connected state.
8. Optional: if testing synthetic voices, start the `omnivoice` profile and confirm its status from the Voices page.
9. Optional: if testing SFX/ambience/music, start the `sfx` profile and confirm [http://localhost:8001/api/sfx/status](http://localhost:8001/api/sfx/status).

## Expected Results

- frontend loads without a blank page
- `api/health` returns JSON
- backend `health` returns JSON
- the health payload is `healthy`
- `model_loaded` may be `false` when lazy loading is enabled; this is OK if `lazy_loading_enabled` is `true`
- if GPU is available, the header shows `GPU: cuda:0 + DeepSpeed` or the actual active CUDA device
- if GPU is available, backend `/health` reports `runtime_device: cuda:0`, `using_gpu: true`, and the expected DeepSpeed state
- if GPU is not available, the header still shows connected status and CPU mode cleanly
- optional sidecars can be unavailable without breaking normal Script Canvas dialogue generation

## Common Failure Signs

- `502 Bad Gateway` that never clears after startup
- header remains `API Disconnected`
- repeated `Failed to fetch` toasts after the backend is healthy
- backend health says `model_loaded: false` while `lazy_loading_enabled` is also `false`
- unexpected CPU fallback when you expected GPU
- confusing CPU activity while `/health` still reports CUDA. This is usually prep/export/helper work, not necessarily TTS fallback.

## Notes

- A short temporary `502` during model load is acceptable on cold startup.
- Do one `Ctrl+F5` if you suspect a stale frontend bundle after a rebuild.
- To test eager model loading specifically, set `INDTEXTS_TTS_LOAD_ON_STARTUP=true` before starting the backend.
- To prove the backend container can see the GPU, run `docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml exec backend nvidia-smi` from the repo root.
