# Draft to Take Documentation

Start with the [project map](PROJECT_MAP.md) when you need to find code,
runtime, installer, test, or release ownership.

## Current Operational Docs

- [App improvement backlog: P0-P3](product/APP_IMPROVEMENT_BACKLOG.md) - cross-app fixes, validation gates and deferred expansion following the September audit.
- [User manual](manual/USER_MANUAL.md) - supported user workflow.
- [Known limitations](product/KNOWN_LIMITATIONS.md) - honest current constraints.
- [Docker runtime](../docker/README.md) - services, ports, GPU setup, and startup.
- [Windows installer](../installer/windows-native/README.md) - native packaging and diagnostics.
- [Release readiness](product/RELEASE_READINESS.md) - required verification gates.
- [Provider and engine architecture](product/PROVIDER_ENGINE_ARCHITECTURE.md) - trusted domain adapters, authoritative model policy, flexible-model rules, and provenance.
- [Local studio productization plan](product/LOCAL_STUDIO_PRODUCTIZATION_PLAN.md) - phased path from installer reliability to validated future dubbing research.
- [Local production studio plan](product/LOCAL_PRODUCTION_STUDIO_PLAN.md) - active path from Script Canvas to reusable cast/world identities, shot planning, generated visual takes, continuity review, and professional film export.
- [Language readiness and dubbing architecture](product/LANGUAGE_READINESS_AND_DUBBING_ARCHITECTURE.md) - enforced English-only production boundary and evidence gate for any future language.

## Reference

- [API summary](api/API_README.md)
- [Deployment guide](deployment/DEPLOYMENT_GUIDE.md)
- [Testing guide](testing/README.md)
- [Language readiness smoke](testing/smoke/08-language-readiness-smoke.md)
- [Script Canvas authoring](research/SCRIPT_CANVAS_AUTHORING_GUIDE.md)
- [External-AI system prompt](research/SCRIPT_CANVAS_AI_SYSTEM_PROMPT.md)
- [IndexTTS2 prompting](research/INDEXTTS2_PROMPTING_GUIDE.md)
- [Dialogue generation prompt](research/DIALOGUE_GENERATION_PROMPT.md)
- [Listening feedback syntax](research/LISTENING_FEEDBACK_SYNTAX.md)
- [Design decisions](design/UI_DECISIONS.md)
- [Product polish plan](design/PRODUCT_POLISH_PLAN.md)
- [Frontend state refactor plan](product/FRONTEND_STATE_REFACTOR_PLAN.md)
- [Security review](product/SECURITY_BEST_PRACTICES_REPORT.md)

## Product And Packaging

- [Windows installer roadmap](product/WINDOWS_INSTALLER_ROADMAP.md)
- [Dockerless runtime plan](product/DOCKERLESS_WINDOWS_RUNTIME_PLAN.md)
- [Sound-model license migration](product/SOUND_MODEL_LICENSE_MIGRATION.md)

## Archive

Superseded plans, dated marketing drafts, historical model findings, rejected UI
Archive content is context, not current instruction.

## Local-Only Material

- `.runtime/` - development runtimes and temporary artifacts.
- `release/` - installer/release staging and generated packages.
- `shared/` - models, voices, projects, and generated audio when an external
  `DRAFT_TO_TAKE_SHARED_ROOT` is not configured.
- `docs/media/*/assets` and render frames - generated media working files.

Do not commit model weights, user audio, generated output, release executables,
or ad hoc screenshots.
