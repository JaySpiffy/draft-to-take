# Draft to Take Project Map

Use this page to find the owner of a feature before editing. Draft to Take is a
private-source, Docker-first local audio production application. The public
`JaySpiffy/draft-to-take` repository contains launchers, public documentation,
and release assets only.

## Top-Level Layout

| Path | Responsibility |
| --- | --- |
| `backend/` | FastAPI routes, services, audio processing, IndexTTS2 integration, and native runtime entry point. |
| `frontend/` | Browser application, product pages, Script Canvas, Voice Library, SFX Studio, and timeline UI. |
| `docker/` | Compose stack, container definitions, sidecar services, model bootstrap, and Docker launchers. |
| `installer/windows-native/` | Dockerless Windows installer source, model-pack manifest, runtime bootstrap, diagnostics, and smoke checks. |
| `compliance/` | Machine-readable model/license decisions and commercial-package policy. |
| `tests/` | Backend pytest suites, frontend contract checks, scenarios, and maintenance-tool tests. |
| `tools/` | Repository health, release verification, security/privacy audits, and maintenance commands. |
| `docs/` | Current operational docs, durable reference material, and archived historical decisions. |
| `examples/` | Public-safe script and configuration examples. |
| `shared/` | Ignored local models, voices, projects, and generated audio when an external shared root is not configured. |
| `release/` | Ignored installer/release staging and generated package output. |
| `.runtime/` | Ignored local development runtimes and temporary tooling state. |

## Runtime Services

| Service | Source | Default port | Purpose |
| --- | --- | --- | --- |
| Frontend | `frontend/`, `docker/Dockerfile.frontend` | `3000` | Local browser interface. |
| Backend | `backend/main.py`, `docker/Dockerfile.backend` | `8001` host / `8000` container | API, IndexTTS2 dialogue generation, assets, projects, and timeline operations. |
| Script LLM | `docker/script_llm_service.py` | `8030` | Managed Qwen emotion detection and optional experimental writing helpers. |
| OmniVoice | `docker/omnivoice_service.py` | `8010` | Free-beta synthetic prepared-voice creation. Published weights are non-commercial. |
| MOSS SFX | `docker/moss_sfx_service.py` | `8020` | SFX and ambience generation. |
| ACE music | `docker/ace_music_service.py` | `8040` | Instrumental music generation. |

The backend routes SFX/ambience to MOSS and music to ACE through
`backend/api/services/sfx_asset_service.py`. Do not merge these isolated Python
environments into the IndexTTS2 backend image.

Trusted engine contracts, descriptors, built-in adapter inventory, normalized
health/provenance, and the compliance-backed provider view live under
`backend/api/providers/`. Model and commercial policy authority remains in
`compliance/`; do not create a second provider metadata registry.

## Frontend Ownership

| Area | Primary modules |
| --- | --- |
| App construction and domain state | `frontend/src/modules/core.js` |
| Navigation and workspace shell | `appShell.js`, `layoutState.js` |
| API client methods | `api.js` |
| Voice and source-clip libraries | `voiceLibrary.js`, `speakerPrep.js` |
| SFX, ambience, and music | `sfxLibrary.js` |
| Script Canvas | `scriptCanvas.js` and `scriptCanvas*.js` modules |
| Timeline | `timelineEditor.js` and `timeline*.js` modules |
| Project persistence | `projectState.js`, `draftSession.js` |
| Settings | `appSettings.js`, `conversationGenerationSettings.js` |
| DOM event wiring | `eventListeners.js` and domain event modules as they are extracted |

Large frontend modules must be split by behavior ownership, one tested domain
at a time. Do not combine structural extraction with feature changes.

## Data Locations

Docker uses `shared/` by default. Set `DRAFT_TO_TAKE_SHARED_ROOT` to an absolute
host path to keep models and user data outside the source checkout, for example:

```text
C:/Users/you/DraftToTake/shared
```

The chosen shared root contains:

```text
audio/   prepared voices, source clips, SFX, ambience, music, and exports
data/    projects, timeline state, metadata, and reports
models/  IndexTTS2, Qwen, OmniVoice, MOSS, ACE, and analysis caches
```

The Windows installer already uses `%USERPROFILE%\DraftToTake\shared`. Never
commit any content from these data folders.

## Common Commands

```powershell
# Start Docker runtime
docker\start.bat

# Full local verification
powershell -ExecutionPolicy Bypass -File tools\run_local_checks.ps1

# Repository health summary
powershell -ExecutionPolicy Bypass -File tools\project-health.ps1

# Local storage report (read-only by default)
powershell -ExecutionPolicy Bypass -File tools\local-cache-maintenance.ps1

# Remove only generated browser/test artifacts
powershell -ExecutionPolicy Bypass -File tools\local-cache-maintenance.ps1 -Execute -CleanBrowserCaches -CleanTestArtifacts

# Shared-data migration plan (read-only by default)
powershell -ExecutionPolicy Bypass -File tools\migrate-shared-data.ps1

# Pre-release gate
powershell -ExecutionPolicy Bypass -File tools\verify-release-readiness.ps1

# Native installer build and smoke
powershell -ExecutionPolicy Bypass -File installer\windows-native\scripts\build-installer.ps1
powershell -ExecutionPolicy Bypass -File installer\windows-native\scripts\smoke-installer.ps1 -CheckStaging -CheckCompiler
```

## Release Boundaries

- Private source: `C:\dev\draft-to-take` / `JaySpiffy/draft-to-take-source`.
- Public launcher: `C:\dev\IndexTTS-Workflow-Studio` / `JaySpiffy/draft-to-take`.
- Never copy private source, model weights, voice samples, generated audio, or
  installer staging into the public repository.
- Built installers may be attached to a tested public GitHub release, but they
  are not committed to either repository.
- Read `docs/product/AI_HANDOVER_CURRENT.md` before substantial work and the
  beta/installer handovers before release work.

## Where To Start

| Task | Start here |
| --- | --- |
| Product behavior | `docs/product/AI_HANDOVER_CURRENT.md` |
| User workflow | `docs/manual/USER_MANUAL.md` |
| Docker/runtime issue | `docker/README.md` |
| Installer issue | `installer/windows-native/README.md` |
| API change | `docs/api/API_README.md` and the matching router/service tests |
| Script format | `docs/research/SCRIPT_CANVAS_AUTHORING_GUIDE.md` |
| UI decision | `docs/design/UI_DECISIONS.md` |
| Release preparation | `docs/product/BETA_RELEASE_HANDOVER.md` |
| Licensing/product sale | `docs/product/COMMERCIAL_RELEASE_PLAN.md` and `compliance/` |
| Provider/engine integration | `docs/product/PROVIDER_ENGINE_ARCHITECTURE.md` and `backend/api/providers/` |
| Historical rationale | `docs/archive/README.md` |
