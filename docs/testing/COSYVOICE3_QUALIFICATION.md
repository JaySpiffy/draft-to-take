# CosyVoice3 Dialogue Qualification

Use this gate before adding CosyVoice3 to the native Windows installer or
describing it as supported on a particular GPU. Every run records the exact GPU,
VRAM, source commit, generated samples, and listening decision. Do not transfer
a result from one hardware profile to another without a separate run.

## Target

- Windows 10 or 11
- NVIDIA RTX 5070 Ti 16 GB as the primary qualification target
- Current private Draft to Take source at the intended release checkpoint
- Current NVIDIA driver and Docker Desktop GPU support
- At least three prepared voice WAVs

Do not run a game, video renderer, or another GPU model during the test.

## Preflight

1. Record `nvidia-smi` output and free disk space.
2. Start Draft to Take with the optional CosyVoice worker:

   ```powershell
   docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml --profile cosy-dialogue up -d
   ```

3. Open **Settings > Model Manager > Dialogue**.
4. Confirm CosyVoice3 is installed but unloaded.
5. Confirm IndexTTS2 is not loaded into VRAM at the same time.
6. Load CosyVoice3, wait for **Loaded**, unload it, and confirm the UI returns
   to **Installed** without deleting the downloaded model.

## Full Run

From a clean private source checkpoint, use the strict runner:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\run-cosyvoice3-qualification.ps1
```

It verifies the source commit, GPU, idle VRAM, free disk, Docker health, prepared
voice count, complete generation count, VRAM headroom, and model unload. It
writes `gate-host-evidence.json` beside the benchmark output and returns a
failure exit code when an automatic gate fails.

For a compatibility run on another GPU, use `-AllowNonTargetGpu` and, only when
necessary, `-AllowDirtyWorktree`. Keep the exact hardware identity attached to
that evidence; it does not qualify the primary RTX 5070 Ti target.

The underlying full benchmark command is shown below for debugging. It covers
three prepared voices and neutral, subtle, and extreme delivery across short
and long lines.

```powershell
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml --profile cosy-dialogue exec backend python3 backend/scripts/dialogue_engine_benchmark.py --profile full --engine cosyvoice3 --fail-fast
```

The runner records the GPU model, total VRAM, baseline and peak whole-GPU VRAM,
cold and warmed generation times, deterministic quality scores, generated
audio, and provenance under `shared/data/benchmarks/`.

After generation:

1. Open `listening_review.html` in the new run directory.
2. Score emotional delivery and voice identity without opening the key.
3. Export the completed review JSON.
4. Only then inspect `listening_key.json`.
5. Exercise Script Canvas manually with Text direction and **Emotion sliders
   (translated)**, then verify the saved take identifies CosyVoice3 and the
   selected model.
6. Unload CosyVoice3 and record the final `nvidia-smi` output.
7. Finalize the evidence. Pass the benchmark run directory and the exported
   review to the strict finalizer:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File tools\finalize-cosyvoice3-qualification.ps1 `
     -RunDirectory "shared\data\benchmarks\cosyvoice3-qualification-YYYYMMDDTHHMMSSZ" `
     -ReviewPath "$env:USERPROFILE\Downloads\listening-review-completed.json" `
     -Decision pass
   ```

   The finalizer verifies every available sample score, requires notes for weak
   cases, requires at least two representative voices to average 3/5 or better
   for both emotion delivery and identity, binds the review to the automatic
   evidence with SHA-256 values, and writes `gate-final-decision.json`.

## Pass Criteria

All of these must be true:

- The full benchmark finishes with every case successful and no CUDA OOM,
  worker crash, hanging request, or silent engine fallback.
- Peak whole-GPU VRAM leaves the configured headroom on the recorded GPU and
  the Windows desktop and browser remain responsive.
- The UI reports Installed, Loading, Loaded, and Unloaded accurately.
- IndexTTS2 and CosyVoice3 are not resident in VRAM together during the run.
- Text direction and translated slider direction produce an audible, useful
  change in the intended delivery.
- Generated takes preserve engine, model, control method, direction, seed, and
  capability provenance.
- Unload releases accelerator memory while keeping downloaded model files.
- At least two representative voices are judged usable for identity and
  emotional delivery; any weak case is recorded rather than hidden.
- `gate-final-decision.json` records `installer_inclusion_authorized: true` for
  the same clean private source commit and target GPU evidence.

## Failure Rule

Any OOM, worker crash, false-ready UI state, ignored control, fallback to
IndexTTS2, or missing provenance is a failed gate. Keep CosyVoice3 optional and
out of the native installer until the failure is fixed and the complete run is
repeated.

## Evidence To Keep Private

Keep the benchmark directory, completed listening review, final gate decision,
`nvidia-smi` captures, Draft to Take logs, GPU driver version, Docker version,
and tested source commit together. These files can include prepared voices and
generated audio, so do not publish or copy them to the public launcher
repository.
