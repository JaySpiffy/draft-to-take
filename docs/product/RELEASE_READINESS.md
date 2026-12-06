# Release-Ready Posture

This project is not being released right now. This document defines the standard for keeping Draft to Take ready for a future alpha release without doing the release today.

## Current Target

Keep `main` in a clean, source-only, Docker-verifiable state where a future release is mostly a checklist pass rather than a rescue mission.

Draft to Take should remain:

- Docker-first
- Script Canvas-first
- BYO-voices
- separated between reusable prepared voices, Voice Workbench role assignment, and Script Canvas production
- source-only for model weights and private audio
- honest about IndexTTS2 quality and pacing limitations
- honest that SFX/ambience/music generation is optional and still young

## Always-Ready Rules

- Do not commit private speaker WAV files, source clips, generated outputs, model weights, `.env` files, or tokens.
- Keep `README.md` focused on the current `Voices -> Studio -> Script Canvas -> Voice Workbench -> Timeline / Mix Export` workflow.
- Keep old workflow media, old screenshots, and stale demo packs out of the repo unless they are regenerated for the current UI.
- Keep `shared/audio/*` and `shared/data/*` folders represented with README/gitkeep files only.
- Keep `LICENSE_SCOPE.md` and `THIRD_PARTY_NOTICES.md` honest when upstream model or sidecar terms change.
- Keep Docker Compose as the supported runtime path.
- Keep backend tests runnable inside the backend container with `python3 -m pytest`.
- Keep `tools/run_local_checks.ps1` as the local replacement for hosted GitHub Actions.
- Keep the UI honest: do not show placeholder feature panels unless they do real work.
- Keep security posture local-first: do not document LAN/public exposure without firewall/auth warnings.

## Pre-Release Gates

Before any public release, repo promotion, or major announcement:

1. Confirm `git status --short` is clean.
2. Rebuild with GPU compose from a clean checkout.
3. Run focused backend tests inside Docker.
4. Run one real Script Canvas smoke from LLM draft through downloaded mix.
5. Run Markdown import smoke if `.md` import, emotion vectors, or sound cues changed.
6. Run Speaker Prep smoke if voice prep changed.
7. Run Voices and Voice Workbench smoke if voice creation, the prepared voice library, or role assignment changed.
8. Run SFX Studio smoke if sound effects, music, or cue placement changed.
9. Run standalone Timeline smoke if timeline editor behavior changed.
10. Run the private asset audit.
11. Run `python tools\check_commercial_release.py` and resolve every policy failure.
12. Re-check upstream IndexTTS2 license/model terms from official sources.
13. Confirm the retired Woosh/MusicGen workers are absent and only the pinned
    MOSS/ACE sound models are active. For a paid commercial package, also
    exclude the non-commercial OmniVoice pretrained model unless separate
    commercial permission or replacement weights have been secured.
14. Confirm README, user manual, known limitations, and API docs match the live app.
15. Listen to generated dialogue and imported or approved-generator audio before claiming quality improvements.
16. Re-read the current security audit: [SECURITY_BEST_PRACTICES_REPORT.md](SECURITY_BEST_PRACTICES_REPORT.md).
17. For a native release, publish `draft-to-take-update.json` beside the
    installer with its exact byte size and SHA-256, then verify update check,
    download, cancellation, hash rejection, and installer launch.
18. Run the clean-machine native matrix: fresh install, restart, short scene
    generation/export, repair, in-place update, uninstall while preserving
    shared data, low-disk failure, and an RTX 5070 Ti 16 GB run.
19. If pronunciation handling changed, verify one global rule, one overriding
    project rule, one per-line bypass, project reload, and a real IndexTTS2
    generation where visible text remains unchanged.
20. Run the provider contract suite and inspect `/api/providers/`. Confirm each
    fixed engine uses its canonical registry model ID, unregistered flexible
    models remain commercially unknown but runtime-compatible models are not
    blocked solely for being unregistered, and generated voice/dialogue/SFX/
    music/transcription artifacts carry no secrets in provenance.
21. Inspect the exact official installer/model-pack manifest. Unknown or
    non-commercial user models may remain connectable through compatible
    adapters, but they must not be bundled or described as commercially
    reviewed by Draft to Take.

## Minimum Commands

```powershell
powershell -ExecutionPolicy Bypass -File tools\run_local_checks.ps1
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml up -d --build
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml exec backend python3 -m pytest -q
powershell -ExecutionPolicy Bypass -File tools/audit_private_assets.ps1
```

GitHub Actions is intentionally disabled for now to avoid paid hosted CI usage. Treat the local check script as the required pre-push/pre-tag gate.

## Manual Smoke To Keep Practicing

Use the app like a real user:

1. Open `Studio -> Script Canvas`.
2. Use the bundled demo, import Markdown, or paste a short multi-speaker scene using available local voices. Test the experimental AI Thread separately only after enabling it in Settings.
3. Place the script on the timeline.
4. Detect emotions if needed.
5. Confirm vectors stay within the `0.5` per-emotion and `1.5` total caps.
6. Add or import at least one SFX cue and one music cue if the SFX sidecar changed.
7. Generate audio.
8. Run `Judge Takes`.
9. Play lines from the canvas.
10. Lock good takes.
11. Retry only weak unlocked takes.
12. Preview and download the mix.
13. When a line contains a Pronunciation Dictionary match, compare the visible
    script, spoken-text preview, and regenerated take before locking it.
14. Generate two takes for one line. Reload the project, A/B both files, switch
    the active take, reject/restore one, lock/unlock one, and confirm each
    action completes without a generation request.
15. Attach judge evidence to both exact filenames. Permanently delete an
    unlocked previous take, confirm the remaining take stays active, and verify
    timeline undo history is reset rather than restoring a missing WAV.

Record any real run in `docs/testing/runs/` only when the evidence is useful.

## Legal And Trust Notes

- This app should not bundle IndexTTS2 weights.
- This app should not bundle private or celebrity voice prompts.
- Users must provide voices they have the right to use.
- Users may connect or import compatible local models whose licences Draft to
  Take has not reviewed. Label those models `Unverified licence`; do not turn
  the notice into a claim that use is permitted or prohibited.
- The installer and official managed packs remain Draft to Take's distribution
  responsibility and must include only components approved for that surface.
- Public docs should say the app is built on top of the official IndexTTS2 project, not that Draft to Take owns the model.
- Public docs should link `LICENSE_SCOPE.md` and `THIRD_PARTY_NOTICES.md`.
- Before release, re-check official IndexTTS2 sources:
  - https://github.com/index-tts/index-tts
  - https://huggingface.co/IndexTeam/IndexTTS-2
  - https://huggingface.co/IndexTeam/IndexTTS-2/blob/main/LICENSE.txt
- If OmniVoice is mentioned as an optional sidecar, re-check:
  - https://huggingface.co/k2-fsa/OmniVoice
- If SFX/ambience/music sidecars are mentioned, re-check:
  - https://github.com/OpenMOSS/MOSS-TTS
  - https://huggingface.co/OpenMOSS-Team/MOSS-SoundEffect-v2.0
  - https://github.com/ace-step/ACE-Step-1.5
  - https://huggingface.co/ACE-Step/Ace-Step1.5
- If demo/pro language is mentioned, confirm non-commercial or unclear
  SFX/music model-backed generation is not described as a paid Pro entitlement.

## Release Type Recommendation

When the time comes, release as `v0.1.0-alpha`, not `v1.0`.

Reasons:

- Script Canvas is usable but still evolving.
- Long-form duration targets need scene-by-scene checks.
- Audio quality still depends heavily on source clips.
- The automatic judge is a triage tool, not a replacement for human listening.

## Definition Of Ready

The repo is ready-for-release when:

- `main` is clean and pushed.
- Docker stack starts cleanly.
- Backend tests pass in Docker.
- Script Canvas can generate and download a complete mix.
- Optional SFX/ambience/music cue generation has either passed a smoke test or is clearly marked as optional/experimental.
- No private assets are tracked.
- Docs reflect the current UI.
- Known limitations are honest.
- Upstream license/model terms have been freshly checked.
