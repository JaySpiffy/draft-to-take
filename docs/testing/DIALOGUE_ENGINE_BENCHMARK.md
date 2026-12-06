# Dialogue Engine Benchmark

Use this benchmark to compare production-dialogue engines with the same prepared voices, authored text, emotion direction, and seed. It records generation speed, whole-GPU VRAM observations, voice similarity, deterministic audio-health scores, provenance, and a blind human listening sheet.

The automatic judge does **not** claim to understand semantic emotion delivery. Open `listening_review.html`, score samples A and B, and export the completed review. Reveal the engine mapping only afterward with `listening_key.json`.

## Smoke Run

Start the normal GPU stack with the optional CosyVoice3 worker, then run:

```powershell
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml --profile cosy-dialogue exec backend python3 backend/scripts/dialogue_engine_benchmark.py --profile smoke
```

The smoke profile uses one representative prepared voice and three short lines: neutral, subtle, and extreme emotion.

## Full RTX Matrix

```powershell
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml --profile cosy-dialogue exec backend python3 backend/scripts/dialogue_engine_benchmark.py --profile full
```

The full profile uses three representative prepared voices and six cases covering neutral, subtle, and extreme delivery across short and long lines. Pass `--speaker Voice.wav` more than once to use exact prepared voices.

Results are written to `shared/data/benchmarks/dialogue-engines-<UTC timestamp>/` and are ignored by git. Each run contains:

- `results.json`: full machine-readable evidence and provenance.
- `summary.csv`: per-engine cold/warmed latency, API generation timing, whole-GPU peak and request-relative VRAM delta, similarity, and quality.
- `listening_review.csv`: blind A/B emotion and identity listening rubric.
- `listening_review.html`: local blind-listening player with saved ratings and JSON export.
- `listening_key.json`: engine identity for A/B samples; open it after scoring.

When a run contains one engine, the listening worksheet shows only its
available blind sample and does not pretend a second sample exists. The strict
CosyVoice3 qualification run uses that single-engine mode to avoid keeping
IndexTTS2 and CosyVoice3 resident together. Complete and bind the human review
with `tools/finalize-cosyvoice3-qualification.ps1` before authorizing installer
inclusion.
- `audio/`: generated comparison samples.
- `references/`: exact prepared voices used for similarity analysis.

The runner groups engines and unloads the other managed dialogue runtime before each group. This makes memory behavior more realistic on smaller GPUs and prevents an optional engine from inheriting another engine's VRAM allocation.

The first successful request for each engine is marked `cold_start`. Summary output reports end-to-end request latency separately from the API's generation timer, and warmed averages exclude that first load. This prevents lazy model startup from being hidden for one provider or charged inconsistently to another.

## Hardware Qualification

CosyVoice3 must not become a default native-installer component until the full
profile completes on the primary RTX 5070 Ti 16 GB target without an
out-of-memory failure. Record the exact GPU, success count, peak VRAM, warmed
generation time, judge scores, and completed blind listening sheet. Results on
other hardware are separate compatibility evidence rather than substitutes.

Follow the complete hardware checklist and acceptance criteria in
[`COSYVOICE3_QUALIFICATION.md`](COSYVOICE3_QUALIFICATION.md). Keep its generated
evidence private because it contains prepared voices and generated audio.
