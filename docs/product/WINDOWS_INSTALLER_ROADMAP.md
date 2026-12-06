# Windows Installer Roadmap

Date: 2026-05-12

This is the proposed next big productization task for Draft to Take.

## Goal

Make Draft to Take feel installable for normal Windows testers without changing the current Docker-first architecture.

The first installer should be a launcher installer, not a native app rewrite. It should make the existing Docker beta easier to install, start, stop, update, diagnose, and uninstall.

## Product Position

Keep the current split:

- `JaySpiffy/draft-to-take-source` remains the private/source app repo.
- `JaySpiffy/draft-to-take` remains the public launcher and traffic repo.
- GHCR images remain the runtime delivery mechanism.
- The installer installs and updates the public launcher experience.

Do not bundle model weights or private source code in the installer.

## Direction Update

The Docker launcher installer is now a transitional beta step, not the final normal-user answer.

For average Windows users, the product should move toward a dockerless native runtime. See [DOCKERLESS_WINDOWS_RUNTIME_PLAN.md](DOCKERLESS_WINDOWS_RUNTIME_PLAN.md).

The first native milestone should keep Core dialogue reliable while making Full
Studio the friendly recommended installer choice. Core installs only IndexTTS2
dialogue generation for weaker PCs. Full Studio downloads official Qwen,
OmniVoice Voice Designer, MOSS-SoundEffect v2.0, and ACE-Step 1.5. OmniVoice's
published weights are non-commercial, so it remains a free-beta feature until
separate permission or replacement weights exist. MOSS and ACE now have
isolated native runtime paths; clean-machine RTX 5070 Ti 16 GB generation tests
remain release gates. A future in-app Model Manager should use the same
model-pack manifest.

As of 2026-07-12, the native runtime proof has loaded IndexTTS2 on CUDA and generated a short WAV without Docker. The Inno Setup scaffold includes isolated official Qwen and OmniVoice runtimes plus a staged first-run progress page that keeps PowerShell hidden and fails at the responsible setup stage. Inno Setup 6.7.1 compiles `release/windows-native/DraftToTake-Native-Setup.exe` with Full Studio/Core/Custom choices. The remaining paid-release gates include OmniVoice commercial permission/replacement, source-protected packaging, FFmpeg/Inno licensing, and repeatable clean-machine install/update/uninstall smoke.

As of 2026-07-15, CosyVoice3 is the first optional alternative production
dialogue engine behind the provider contract. It is not an installer component
yet. It must first pass the complete RTX 5070 Ti 16 GB automatic and listening
qualification in
[COSYVOICE3_QUALIFICATION.md](../testing/COSYVOICE3_QUALIFICATION.md). A valid
run ends with a private `gate-final-decision.json` containing
`installer_inclusion_authorized: true` for a clean private source commit.

When that gate passes, add CosyVoice3 as an unchecked optional dialogue-engine
component available through Custom setup and the in-app Model Manager. Do not
place it in Full Studio and do not download its extra 9-10 GB model unless the
user explicitly chooses it. The implementation must update the pinned model
pack, isolated runtime bootstrap, start/stop lifecycle, diagnostics, staging
payload, Inno component, and installer smoke contract together. A Docker-only
pass does not replace the subsequent native clean-machine generation check.

## Recommended First Installer

Use Inno Setup or WiX Toolset.

Recommendation: start with Inno Setup because it is simpler for a first Windows beta installer.

Installer responsibilities:

- Install the public launcher files under a normal app folder.
- Create Start Menu shortcuts:
  - `Draft to Take`
  - `Start Draft to Take`
  - `Stop Draft to Take`
  - `Open Draft to Take`
  - `Collect Diagnostics`
  - `Open Shared Folder`
- Create or preserve `%USERPROFILE%\DraftToTake\shared`.
- Copy or generate `.env` from `.env.example`.
- Keep user data outside the install folder.
- Check whether Docker Desktop is installed and running.
- Check whether Docker can see the NVIDIA GPU.
- Pull or start the configured GHCR image tag.
- Open the browser at the frontend URL when startup succeeds.
- Leave clear terminal/log output when startup fails.

## What Not To Do First

Do not start by:

- Rewriting the app as Electron.
- Bundling Docker Desktop inside the installer.
- Bundling IndexTTS2, Qwen, OmniVoice, MOSS, ACE-Step, or Whisper weights.
- Hiding model license/download requirements.
- Removing the public launcher repo flow.
- Making SFX/music default-on.

Model downloads can be selected during setup, but the setup `.exe` should stay weight-free. Those can be revisited later, but the first installer should reduce setup friction without changing the architecture.

## User Flow

Target first-run flow:

1. User downloads `DraftToTakeSetup.exe` from GitHub Releases.
2. Installer explains that Docker Desktop and NVIDIA GPU support are required/recommended.
3. Installer places launcher files and shortcuts.
4. User clicks `Start Draft to Take`.
5. The launcher checks Docker, GPU, ports, and shared folders.
6. The launcher pulls GHCR images.
7. Containers start.
8. The browser opens at the printed frontend URL.
9. Models download on demand into `%USERPROFILE%\DraftToTake\shared`.

## Installer Checks

The installer or launcher should surface these states clearly:

- Docker Desktop missing.
- Docker Desktop installed but not running.
- WSL2 not enabled.
- Docker GPU support unavailable.
- NVIDIA driver missing or too old.
- Ports `3000` or `8001` already busy.
- Disk space too low for images/models.
- Image pull failed.
- Model download requires Hugging Face authentication.
- Backend started but frontend URL is on a fallback port.

The current `start.bat` already handles some of this. The installer should wrap and improve it rather than replace everything at once.

## Update Flow

The installer needs a clean answer for updates.

Recommended beta path:

- Public launcher `.env` controls `DRAFT_TO_TAKE_IMAGE_TAG`.
- `Update Draft to Take` shortcut pulls the latest launcher files or updates `.env` to the newest tested tag.
- Do not auto-update silently during beta.
- Always preserve `%USERPROFILE%\DraftToTake\shared`.
- Provide `Reset Containers` separately from `Delete My Data`.

## Uninstall Flow

Uninstall should remove:

- Installed launcher files.
- Start Menu shortcuts.
- Optional desktop shortcut.

Uninstall should not delete by default:

```text
%USERPROFILE%\DraftToTake\shared
```

If adding a data-delete option, make it explicit and scary enough that users do not accidentally delete voices, projects, models, and exports.

## Code Signing

Plan for code signing before public marketing.

Unsigned Windows installers trigger SmartScreen warnings, which will make non-technical testers think the app is unsafe. This is not just polish; it affects trust and adoption.

Initial beta can be unsigned if necessary, but release notes should clearly say so.

## GitHub Release Integration

When the installer exists, GitHub Releases in `JaySpiffy/draft-to-take` should include:

- Source code zip from GitHub.
- `DraftToTakeSetup.exe`.
- Installer checksum file.
- Short release notes.
- Link to docs/manuals.
- Current GHCR image tag.

Keep release notes clear that Draft to Take is still beta software, but mark the newest public beta as GitHub `Latest` so normal users find the right installer first.

## Suggested Build Layout

Potential source-repo layout:

```text
installer/
  windows/
    README.md
    DraftToTake.iss
    scripts/
      build-installer.ps1
      smoke-installer.ps1
```

Potential public launcher layout:

```text
installer/
  README.md
  DraftToTakeSetup.exe
  checksums.txt
```

Only publish built installer artifacts to the public launcher release when they have been tested.

## First Milestone

Milestone 1 should be:

- Inno Setup script exists.
- Installer installs current public launcher files.
- Start/stop/open/diagnostics shortcuts work.
- Fresh install on a clean Windows machine reaches the app frontend.
- Uninstall leaves `%USERPROFILE%\DraftToTake\shared` intact.
- README and release notes explain Docker/GPU/model-download requirements.

Do not attempt to solve every native-app concern in milestone 1. The value is removing manual ZIP/extract/start.bat friction.

## Second Milestone

Milestone 2 should add:

- Better prerequisite UI.
- More readable startup progress.
- Optional desktop shortcut.
- Update shortcut.
- Installer version shown in diagnostics.
- Signed installer if budget/process allows.

## Open Questions

- Inno Setup vs WiX vs NSIS.
- Whether to publish installer artifacts from the source repo workflow or build manually for early beta.
- Whether to create a small GUI bootstrapper later.
- Whether to support LAN access setup in the installer.
- How to message Docker Desktop licensing/requirements cleanly.
- How to handle users without NVIDIA GPUs.
