# Testing Guide

This folder holds repeatable manual test packs for the live app.

Use these documents when:
- checking a new feature before calling it done
- running a smoke test after a Docker rebuild
- doing a release-readiness pass
- reproducing a bug with shared steps and expected results

## Structure

- `smoke/`
  - short, reusable checks for major surfaces of the app
- `release/`
  - broader end-to-end verification packs used before publishing

## Local Automated Checks

GitHub Actions is intentionally disabled for this repo right now to avoid paid hosted CI usage. Use the Docker-first local check bundle instead:

```powershell
powershell -ExecutionPolicy Bypass -File tools\run_local_checks.ps1
```

Useful variants:

```powershell
powershell -ExecutionPolicy Bypass -File tools\run_local_checks.ps1 -SkipBackend
powershell -ExecutionPolicy Bypass -File tools\run_local_checks.ps1 -SkipDockerBuild
powershell -ExecutionPolicy Bypass -File tools\run_local_checks.ps1 -FullFrontendRegression
```

The bundle runs the private asset audit, patch whitespace checks, frontend syntax/unit/UI-contract checks, and backend tests inside Docker unless skipped.

## Recording A Run

If you want a written record of a smoke pass or release pass:

1. Copy [test-run-log-template.md](test-run-log-template.md)
2. Save the copy into `docs/testing/runs/` locally if you want to keep the record in the repo
3. Fill in what passed, what failed, and what still needs follow-up

## Recommended Order

1. Run [smoke/00-stack-startup-smoke.md](smoke/00-stack-startup-smoke.md)
2. Run [smoke/05-script-canvas-quality-smoke.md](smoke/05-script-canvas-quality-smoke.md) for the current main workflow
3. Run one real `Import MD -> Build Full Episode Timeline -> Detect Timeline Emotions -> Generate Audio -> Preview/Download Mix` pass when Markdown import, emotions, SFX cues, music cues, or timeline placement changed
4. Run [smoke/01-speaker-prep-smoke.md](smoke/01-speaker-prep-smoke.md) when voice prep, source clips, or speaker folders changed
5. Run [smoke/04-timeline-editor-smoke.md](smoke/04-timeline-editor-smoke.md) when standalone timeline behavior changed; include a two-take reload/A-B/activate/reject/lock/delete pass when take history changed
6. Run [smoke/06-sfx-music-smoke.md](smoke/06-sfx-music-smoke.md) when `/api/sfx/*`, `SFX Studio`, or sound-cue placement changed
7. Run [smoke/07-local-transcription-smoke.md](smoke/07-local-transcription-smoke.md) when imported-audio transcription, speaker segmentation, or transcript-to-draft behavior changes
8. Run [smoke/08-language-readiness-smoke.md](smoke/08-language-readiness-smoke.md) when production-language enforcement, OmniVoice wording, or future dubbing capability reporting changes
9. Run [release/full-release-checklist.md](release/full-release-checklist.md) before a release

## Test Data

These smoke packs assume you have your own local voices in `shared/audio/speakers`.

Recommended script packs:
- [../../examples/script-packs/public/dark_garden_parody.md](../../examples/script-packs/public/dark_garden_parody.md)
- [../../examples/script-packs/public/absurd_garden_parody.md](../../examples/script-packs/public/absurd_garden_parody.md)
- [../../examples/script-packs/public/flower_crisis_parody_timeline_pack.md](../../examples/script-packs/public/flower_crisis_parody_timeline_pack.md)
- [../samples/script-canvas/horror-10-minute-emotion-import.md](../samples/script-canvas/horror-10-minute-emotion-import.md)

The Markdown import sample includes chapters/scenes, manual emotion vectors, SFX markers, and music markers. It is useful when you want to verify the production path without asking the LLM to write a fresh script.

Legacy Conversation Workflow / Results smoke docs were removed from the main test set because those frontend screens are no longer part of normal startup. Older saved-project compatibility is covered by frontend regression tests instead.

## Evidence To Capture

When a test fails, record:
- the exact step number
- a screenshot of the page state
- any toast or modal error text
- browser console errors if relevant
- backend logs if the issue looks server-side

The latest cross-phase verification summary is
[runs/2026-07-14-productization-audit.md](runs/2026-07-14-productization-audit.md).
The provider-contract and real-engine migration evidence is
[runs/2026-07-14-phase-9-provider-foundation.md](runs/2026-07-14-phase-9-provider-foundation.md).

## Release Notes

These test packs are manual by design. They complement, not replace, the focused backend contract tests in `tests/backend/`.
