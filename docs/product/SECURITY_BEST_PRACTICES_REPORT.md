# Security Best Practices Report

Date: 2026-04-26

Scope: local release-readiness security pass for Draft to Take before any future GitHub alpha. This is not a claim that the app is safe to expose to the public internet. The supported posture remains Docker-first, local-first, and trusted-home-network only.

## Verdict

Draft to Take is safer after this pass, but it should still be treated as a local creative tool rather than an internet-facing service.

The most important issue found was path handling around user-selected files. Several endpoints joined category, filename, or frontend asset path input directly to local storage directories. That has now been hardened with shared path validation and regression tests.

## Issues Fixed In This Pass

1. Path traversal protection for managed files.
   - Added `backend/api/core/path_security.py` with shared filename, category, child-path, and known-root audio resolution helpers.
   - Updated `backend/api/services/file_service.py` so uploads, downloads, deletes, moves, and copies reject path-like categories and filenames.
   - Added Docker-tested regressions in `tests/backend/test_file_path_security.py`.

2. Path traversal protection for frontend asset serving.
   - Updated `backend/api/routers/frontend.py` so `/assets/...` and `/src/...` requests must resolve inside the frontend asset/source roots.
   - Added regression coverage for attempted `../` asset access.

3. Path traversal protection for speaker and audio lookups.
   - Updated `backend/api/services/speaker_service.py` to sanitize speaker filenames and custom upload names.
   - Updated `backend/api/routers/audio_process.py`, `backend/api/routers/conversation.py`, `backend/api/services/timeline_audio_mixin.py`, and `backend/api/routers/timeline.py` to resolve audio and export paths through safe filename/category helpers.

4. Basic browser hardening headers.
   - Updated `docker/nginx.conf` to send `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer`.
   - A strict Content Security Policy is intentionally left for a later pass because the current UI still uses Google Fonts and Cloudflare Font Awesome, and local-network API setups can vary.

## Remaining Risks Before Public GitHub Release

1. No application authentication.
   - The app is designed for local use. If someone binds it to a LAN or public interface, any reachable browser/client can operate state-changing API endpoints.
   - Recommendation: keep docs explicit that this is trusted-network only. Before broader sharing, add optional single-user auth or a startup-generated local access token.

2. CORS and host binding are local-friendly, not hardened for hostile networks.
   - Backend defaults bind to `0.0.0.0` in Docker and allow local frontend origins through `INDTEXTS_CORS_ORIGINS`.
   - Recommendation: keep Docker docs clear that `0.0.0.0` is for container reachability, not public exposure. For LAN use, users should firewall ports and trust the network.

3. Upload validation is extension and size based.
   - Uploads are now path-safe and capped by `INDTEXTS_MAX_FILE_SIZE`, but the generic file manager still trusts extensions more than content signatures.
   - Recommendation: add lightweight MIME/magic sniffing for audio upload paths before a public alpha if the generic file manager remains exposed in the UI.

4. Hosted LLM provider settings can point to arbitrary OpenAI-compatible URLs.
   - This is an intended power-user feature, but if the app is exposed to untrusted users it becomes a server-side request vector from the backend.
   - Recommendation: keep the feature local-only, and add an allowlist or warning if future multi-user/network sharing is planned.

5. Root license encoding/legal clarity still needs human review.
   - `LICENSE_SCOPE.md` and `THIRD_PARTY_NOTICES.md` clarify intent, but the canonical upstream model license should be re-checked manually before release.
   - Current official IndexTTS2 Hugging Face license page identifies the license as the bilibili Model Use License Agreement and includes downstream obligations and restrictions.

## Plugin/External Checks

- Hugging Face model metadata was checked on 2026-04-26.
- `IndexTeam/IndexTTS-2` was updated on 2026-01-20 according to Hugging Face metadata, with English and Chinese language tags.
- `k2-fsa/OmniVoice` was updated on 2026-04-22 according to Hugging Face metadata, is tagged `license:apache-2.0`, and remains an optional sidecar rather than the Script Canvas renderer.
- CodeRabbit could not be run in this environment. `coderabbit` was not installed, and the documented install path failed because the available WSL shim could not launch `/bin/bash`.

Official sources checked:

- [IndexTTS-2 on Hugging Face](https://huggingface.co/IndexTeam/IndexTTS-2)
- [IndexTTS-2 license on Hugging Face](https://huggingface.co/IndexTeam/IndexTTS-2/blob/main/LICENSE.txt)
- [OmniVoice on Hugging Face](https://huggingface.co/k2-fsa/OmniVoice)

## Verification

Passed after the path-hardening changes:

```powershell
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml run --rm --no-deps -v C:/dev/draft-to-take:/app -e INDTEXTS_AUTO_DOWNLOAD_MODELS=false -e INDTEXTS_USE_GPU=false -e INDTEXTS_DEVICE=cpu -e INDTEXTS_USE_DEEPSPEED=false backend python3 -m pytest -q tests/backend/test_file_path_security.py
```

Result: `7 passed`.

```powershell
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml run --rm --no-deps -v C:/dev/draft-to-take:/app -e INDTEXTS_AUTO_DOWNLOAD_MODELS=false -e INDTEXTS_USE_GPU=false -e INDTEXTS_DEVICE=cpu -e INDTEXTS_USE_DEEPSPEED=false backend python3 -m pytest -q
```

Result: `124 passed`.

Other release-hygiene checks from this pass also passed:

- Private asset audit passed.
- Backend image build passed.
- Backend and frontend images rebuilt after the path/security-header changes.
- Frontend syntax and Script Canvas contract checks passed.
- Full frontend regression suite passed.

## Recommended Next Security Tasks

1. Add optional single-user auth for LAN mode.
2. Add MIME/magic sniffing for uploads used by Speaker Prep and generic file manager endpoints.
3. Add a conservative CSP after either self-hosting fonts/icons or documenting the exact external asset origins.
4. Move remaining direct `FileResponse` calls toward known-root path helpers where the path comes from saved project state.
5. Add a short `SECURITY.md` section stating the app is local-first and not designed for public internet exposure.
