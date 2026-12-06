# Dockerless Windows Runtime Plan

Date: 2026-05-12

This plan turns Draft to Take into something a normal Windows user can install and run without Docker Desktop.

The Docker beta remains the known-good delivery path while this is built. The dockerless path should start smaller, prove dialogue generation first, then absorb the heavier optional sidecars.

## Goal

Ship a Windows installer that launches Draft to Take locally without asking the user to install Docker.

The first success target:

```text
Clean Windows machine + NVIDIA driver + installer
-> open Draft to Take
-> create/select a prepared voice
-> generate one Script Canvas dialogue line with IndexTTS2
-> export/download a short mix
```

## Product Direction

The dockerless runtime should still be local-first and model-download-on-demand:

- Do not bundle model weights.
- Do not bundle private source clips, generated outputs, or speaker files.
- Preserve `%USERPROFILE%\DraftToTake\shared`.
- Keep user-facing name `Draft to Take`.
- Keep upstream runtime names like `IndexTTS2` for model/runtime identifiers.
- Keep Docker docs available for developers and fallback beta users, but stop making Docker the normal-user path.

## Milestone 0: Native Developer Runtime

Status: working in `installer/windows-native`.

Purpose:

- Prove the backend can run on Windows without Docker.
- Serve the existing frontend directly from the FastAPI backend at `http://localhost:3000`.
- Use a local Python virtual environment.
- Install CUDA PyTorch wheels directly.
- Reuse the Docker model downloader for `IndexTeam/IndexTTS-2` when checkpoints are missing.
- Disable DeepSpeed by default because it is not the first Windows target.
- Keep OmniVoice and SFX/music disabled until the base TTS path works.

Validated on 2026-05-12:

- Native venv created with managed Python 3.10.19.
- CUDA PyTorch 2.8.0+cu128 reported `cuda_available True`.
- FastAPI health passed on a non-default test port while Docker occupied `3000`.
- IndexTTS2 loaded on `cuda:0` with DeepSpeed disabled.
- `/api/conversation/generate-single` produced a short WAV in `%USERPROFILE%\DraftToTake\shared\audio\outputs`.
- Native diagnostics reported GPU, Python, dependency, health, and log paths.

Key files:

```text
installer/windows-native/README.md
installer/windows-native/native.env.example
installer/windows-native/scripts/bootstrap-runtime.ps1
installer/windows-native/scripts/start-native.ps1
installer/windows-native/scripts/stop-native.ps1
installer/windows-native/scripts/smoke-native.ps1
installer/windows-native/scripts/launch-native.ps1
installer/windows-native/scripts/diagnostics-native.ps1
```

## Milestone 1: Dialogue-Only Installer

Status: scaffolded and expanding toward Full Studio/Core installer choices.

Package a native Windows app that includes:

- Python runtime or a managed virtual environment.
- Locked Python wheelhouse for backend dependencies.
- CUDA PyTorch wheels matched to the supported NVIDIA driver path.
- `ffmpeg.exe`.
- backend, frontend, and `indextts` source needed at runtime.
- Start/stop/open/diagnostics shortcuts.

Still download on first use:

- `IndexTeam/IndexTTS-2` into `%USERPROFILE%\DraftToTake\shared\models\checkpoints`.
- Optional user-provided prepared voices into `%USERPROFILE%\DraftToTake\shared\audio\speakers`.

Installer choices:

- `Full Studio (recommended)`: selected by default for normal testers; downloads IndexTTS2, official Qwen, and the free-beta OmniVoice Voice Designer.
- `Core dialogue only`: keeps the first native proof small for weaker PCs; downloads only IndexTTS2 checkpoints.
- `Custom`: lets a tester choose individual model packs.

The current Full Studio path includes isolated native Qwen, OmniVoice, MOSS,
and ACE-Step services. OmniVoice is essential to no-recording voice creation
but its published weights are non-commercial, so a paid release needs separate
permission or replacement weights. MOSS and ACE-Step are commercially suitable
replacements for the retired sound models and remain isolated because their
Python/Torch requirements conflict. Clean-install generation verification on
the primary RTX 5070 Ti 16 GB target is still required before public installer
promotion.

Acceptance:

- Installer runs without admin by default.
- App opens at `http://localhost:3000`.
- Health endpoint reports healthy.
- TTS runtime can load IndexTTS2 on CUDA or clearly explain CPU fallback.
- Script Canvas can generate and export a short dialogue-only mix.
- Uninstall leaves `%USERPROFILE%\DraftToTake\shared` intact.

Current scaffold:

```text
installer/windows-native/DraftToTakeNative.iss
installer/windows-native/model-packs.json
installer/windows-native/launchers/
installer/windows-native/scripts/install-model-packs.ps1
installer/windows-native/scripts/install_model_packs.py
installer/windows-native/scripts/build-installer.ps1
installer/windows-native/scripts/smoke-installer.ps1
```

The build script stages app files into `release/windows-native/staging/app`, copies `uv.exe` and `ffmpeg.exe` from the build machine when available, and can compile with Inno Setup 6 when installed.

Latest local rebuild on 2026-06-19 for the native Qwen script-LLM sidecar, Script Canvas emotion-flow repair, and broken venv auto-repair:

```text
release/windows-native/DraftToTake-Native-Setup.exe
SHA256: 3588B7395D4DE79F0A943847545B7EBF05E4696564D2948DD5DE98F875B35E31
Size: 94,210,782 bytes
```

This artifact has passed staging/compiler smoke, native runtime smoke, frontend syntax checks, a fake broken-venv repair rehearsal, a script-LLM Python compile check, and installer reinstall-option smoke checks. It includes the Full Studio/Core/Custom setup flow plus isolated native OmniVoice and Qwen script-LLM runtime bootstraps. It stages `docker/omnivoice_service.py` and `docker/script_llm_service.py`, fixes the installed-app startup error where the OmniVoice sidecar could not find its service script, adds the missing `huggingface_hub` dependency required for first-run model downloads, repairs stale managed `.venv` installs before model download, fixes a PowerShell one-line-log `.Count` diagnostic crash, routes pip/uv caches through `%USERPROFILE%\DraftToTake\native` so broken user pip caches cannot abort dependency installation, falls back to a nearby port when `3000` is busy, waits longer for native startup, starts the Qwen analysis sidecar for Full Studio installs, adds an explicit update/reinstall message, offers an unchecked clean local runtime reinstall option that removes only `{app}\.runtime`, reuses an already-running tracked backend instead of starting a duplicate on a fallback port, falls back to timestamped log files when `backend.log` or sidecar logs are locked, detects incomplete native `.venv` installs such as missing `pyvenv.cfg`, rebuilds only that local venv, fails fast when external pip/venv commands fail, and writes saved diagnostics under `%USERPROFILE%\DraftToTake\native`. It has not yet been install/uninstall tested on a clean Windows machine after the 2026-06-19 script-LLM/reinstall/log-lock/venv-integrity repairs.

## Future Model Manager

The native installer now has a model-pack manifest and downloader that can be reused by an in-app Model Manager later. The app-side manager should:

- show installed/missing status for each model pack;
- install missing packs without reinstalling the app;
- warn about download size, disk use, GPU expectations, and Hugging Face authentication where needed;
- keep Core dialogue usable even if optional Full Studio packs are missing;
- eventually offer unload/remove controls for Qwen and approved sound-design runtimes once native sidecar packaging exists.

## Milestone 2: Native Qwen

Status: implemented as a native llama.cpp sidecar path; still needs clean-machine smoke and later in-app unload controls.

Add a Windows-managed script LLM process:

- package or download `llama-server.exe`;
- serve OpenAI-compatible API on `127.0.0.1:8030`;
- keep `.gguf` files in `%USERPROFILE%\DraftToTake\shared\models\llm`;
- preserve `/no_think` default for Qwen3.

Acceptance:

- Optional Qwen emotion detection works without Docker or LM Studio, and the experimental AI Thread works only when enabled in Settings.
- The user can unload Qwen to free VRAM.

## Milestone 3: Optional Native Sidecars

Only after dialogue and Qwen work:

- evaluate a commercially approved native voice-design engine;
- evaluate native SFX/music packaging;
- keep these optional because they are heavy and license-dependent;
- consider separate downloadable add-ons if dependency conflicts remain.

## Hard Problems

- Windows CUDA/PyTorch compatibility.
- DeepSpeed should not be assumed on Windows.
- `ffmpeg` distribution and PATH handling.
- Large wheelhouse size.
- SmartScreen and code signing.
- GPU/driver detection that normal users understand.
- clean updates without deleting user data.
- optional model license messaging during first run.

## Recommended Packaging Strategy

Do not start with PyInstaller for the whole backend. The ML stack is too large and native-extension heavy.

Prefer:

1. Inno Setup or WiX installer.
2. Embedded Python or managed venv.
3. Prebuilt locked wheelhouse.
4. Bundled `ffmpeg.exe`.
5. Small launcher scripts or a later small tray app.
6. Model downloads at first runtime.

## Current Decision

The Docker launcher installer is transitional. It helps beta testers today, but the normal-user product should become dockerless once Milestone 1 passes a clean-machine smoke.
