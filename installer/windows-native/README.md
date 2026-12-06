# Draft to Take Dockerless Windows Runtime

This is the native Windows runtime track for Draft to Take.

It is intentionally smaller than the Docker stack at first. The first target is dialogue-only Script Canvas generation with IndexTTS2, served from one local FastAPI process at:

```text
http://localhost:3000
```

The backend already serves the static frontend, so the native MVP does not need nginx or a separate frontend server.

## Current Status

This is a developer/MVP scaffold, not the finished consumer installer.

It should let us prove:

- Python dependencies can install on Windows.
- CUDA PyTorch can see the NVIDIA GPU.
- the FastAPI backend can serve the frontend and `/api` routes directly.
- user data can live in `%USERPROFILE%\DraftToTake\shared`.
- the installer can offer a friendly Full Studio default while keeping a lighter Core install available for weaker PCs.

## Prerequisites For The Packaged Installer

- Windows 11.
- NVIDIA driver installed.
- Enough disk space for Python packages and model downloads.

The packaged installer carries `uv.exe` and `ffmpeg.exe` in its app payload. It uses `uv` to install and locate the isolated Python 3.10 runtime, so users do not need to prepare a host Python installation or put ffmpeg on `PATH` first.

## Bootstrap

From the repo root:

```powershell
powershell -ExecutionPolicy Bypass -File installer\windows-native\scripts\bootstrap-runtime.ps1
```

This creates:

```text
.runtime\windows-native\.venv
```

It installs CUDA PyTorch first, installs Draft to Take without DeepSpeed, then downloads the official IndexTTS2 checkpoint bundle into `%USERPROFILE%\DraftToTake\shared\models\checkpoints` when it is not already present.

Use `-SkipModelDownload` for packaging tests that should not download model weights.

## Start

```powershell
powershell -ExecutionPolicy Bypass -File installer\windows-native\scripts\start-native.ps1
```

The app opens at:

```text
http://localhost:3000
```

Use `-NoBrowser` if you only want to start the backend.

For the installed-app flow, use the launcher wrapper instead:

```powershell
powershell -ExecutionPolicy Bypass -File installer\windows-native\scripts\launch-native.ps1
```

It runs the bootstrap first when the native Python runtime is missing, then starts the app.

## Stop

```powershell
powershell -ExecutionPolicy Bypass -File installer\windows-native\scripts\stop-native.ps1
```

## Smoke Check

Static checks:

```powershell
powershell -ExecutionPolicy Bypass -File installer\windows-native\scripts\smoke-native.ps1
```

Runtime checks after bootstrap:

```powershell
powershell -ExecutionPolicy Bypass -File installer\windows-native\scripts\smoke-native.ps1 -CheckRuntime
```

Running-app checks after `start-native.ps1`:

```powershell
powershell -ExecutionPolicy Bypass -File installer\windows-native\scripts\smoke-native.ps1 -CheckRunning
```

## Installer Scaffold

The native installer scaffold lives in:

```text
installer\windows-native\DraftToTakeNative.iss
installer\windows-native\launchers\
installer\windows-native\scripts\build-installer.ps1
installer\windows-native\scripts\smoke-installer.ps1
```

Build a staging payload without compiling the installer:

```powershell
powershell -ExecutionPolicy Bypass -File installer\windows-native\scripts\build-installer.ps1 -NoCompile
```

The build script stages selected app files into:

```text
release\windows-native\staging\app
```

If `uv.exe` and `ffmpeg.exe` are available on the build machine PATH, the staging step copies them into `runtime\tools` inside the staged app. They are not committed to the repo.

Compile the installer by installing Inno Setup 6, then run the same build command without `-NoCompile`.

The installer offers three setup types:

- `Full Studio (recommended)`: core dialogue, official Qwen script/emotion
  analysis, free-beta OmniVoice Voice Designer, MOSS SFX/ambience, ACE-Step
  instrumental music, multilingual local transcription, and editable speaker
  segmentation.
- `Core dialogue only`: the smallest supported path for weaker PCs; Script Canvas dialogue generation only.
- `Custom`: lets testers choose individual model packs.

Model weights are still downloaded after install into `%USERPROFILE%\DraftToTake\shared`; they are not bundled into the setup `.exe`. If a tester skips the runtime setup task during install, the app can still prepare the core dialogue runtime on first launch, and the Start Menu includes `Install Full Studio Models` to fetch the full pack later.

During runtime preparation, Inno Setup shows a dedicated progress page with the
active stage: core dialogue, Qwen script/emotion analysis, OmniVoice Voice
Designer, and isolated sound workers. PowerShell runs hidden. Setup stops at
the first failed stage with a direct diagnostics instruction instead of
continuing into a partially prepared install. Existing packages and model
downloads are reused whenever their integrity checks pass.

The native app also exposes `Settings -> App Updates` and `Settings -> Model
Manager`. Model Manager reports each pinned pack as `Not installed`, `Needs
repair`, `Ready`, or `Check failed`, shows the pinned download size and live
pack progress, and can install, repair, cancel, or remove optional
manager-owned packs. Required IndexTTS2 dialogue checkpoints cannot be removed
from the app. Removing a model pack never removes projects, voices, or
generated audio.

App Updates reads `installer\windows-native\update-channel.json`. A published
update must provide an HTTPS `draft-to-take-update.json` release asset with the
new version, installer URL, exact byte size, and SHA-256. The app downloads to
`%LOCALAPPDATA%\DraftToTake\Updates`, verifies size and SHA-256, and only then
enables `Install Update`. A missing update manifest is reported directly; the
updater does not fall back to executing an unverified latest-release asset.

If Draft to Take is already installed, running the setup again works as an update/reinstall. The installer keeps `%USERPROFILE%\DraftToTake\shared` intact, offers `Prepare or repair runtime`, and includes an unchecked `Clean reinstall local runtime first` option for broken local Python/runtime files. That clean runtime option removes only `{app}\.runtime`; it does not delete projects, voices, exported audio, or downloaded model packs under the shared user folder.

When `Qwen Script Analysis` is selected, the installer also prepares a native llama.cpp runtime under `.runtime\windows-native\script-llm` and starts the managed `script-llm` sidecar at `http://127.0.0.1:8030`. That sidecar powers Qwen emotion detection and script-assistant calls without Docker or LM Studio.

OmniVoice is an installer option because it supplies the free-beta Voice
Designer. Its published pretrained weights are non-commercial, so a paid build
must obtain separate permission or replace/exclude that pack.

The sound-design pack prepares MOSS in an isolated Python 3.12 runtime and
ACE-Step in an isolated Python 3.11 runtime. Their pinned model snapshots live
under `%USERPROFILE%\DraftToTake\shared\models` and are reused after updates.

The default transcription pack installs the pinned MIT
`mobiuslabsgmbh/faster-whisper-large-v3-turbo` runtime conversion under
`%USERPROFILE%\DraftToTake\shared\models\transcription\whisper-large-v3-turbo`.
The lighter `Systran/faster-whisper-small.en` pack remains available as an
optional English-only model.
The speaker-analysis pack installs the Apache-2.0 SpeechBrain ECAPA snapshot.
The optional gated pyannote Community-1 provider is Docker-only and is not
installed, repaired, or selected by the native Windows installer.
All packs are reused after repair or update. Whisper Turbo can transcribe
multiple languages and translate speech into English; English CUDA inference
is qualified while other languages still require human review. Speaker labels
are editable clusters rather than identity claims.

The model-pack manifest and downloader live here:

```text
installer\windows-native\model-packs.json
installer\windows-native\scripts\install-model-packs.ps1
installer\windows-native\scripts\install-full-studio.ps1
installer\windows-native\scripts\bootstrap-omnivoice-runtime.ps1
installer\windows-native\scripts\start-omnivoice-native.ps1
installer\windows-native\scripts\bootstrap-sound-runtimes.ps1
installer\windows-native\scripts\start-moss-sfx-native.ps1
installer\windows-native\scripts\start-ace-music-native.ps1
installer\windows-native\scripts\install_model_packs.py
```

The native MOSS worker stores its Hugging Face cache under
`%USERPROFILE%\DraftToTake\shared\models\moss-sfx-native`. Docker uses
`shared\models\moss-sfx`; keeping the native cache separate prevents Linux
symlink/reparse entries created by Docker from being misreported as usable by
Windows. Both caches remain outside the app install folder and survive an app
repair or update.

The native OmniVoice worker similarly uses
`%USERPROFILE%\DraftToTake\shared\models\omnivoice-native`. This keeps its
manager-owned cache removable without touching the shared IndexTTS2 cache.

Auxiliary SpeechBrain analysis and separation models use
`%USERPROFILE%\DraftToTake\shared\models\pretrained-native`. The native launcher
does not reuse Docker's `shared\models\pretrained` cache because Linux-created
links in that cache cannot be opened reliably by Windows.

General native Hugging Face metadata is kept in
`%USERPROFILE%\DraftToTake\shared\models\hf-cache-native`. Model-pack caches
such as OmniVoice and MOSS remain in their own manager-owned directories.

## Scope Boundaries

Included in the first native MVP:

- frontend served by FastAPI
- backend API
- Script Canvas dialogue generation
- prepared voices and Voice Workbench role assignment
- timeline preview/export
- model download into `%USERPROFILE%\DraftToTake\shared`
- installer model-pack choices for Full Studio, Core, and Custom

Deferred:

- DeepSpeed on Windows
- managed Qwen unload/remove controls beyond the first native sidecar runtime
- a commercially approved synthetic voice-design runtime
- clean-machine generation verification for the native MOSS/ACE workers on the
  primary RTX 5070 Ti 16 GB target
- signed installer

## Data Location

Native runtime data lives in:

```text
%USERPROFILE%\DraftToTake\shared
```

Uninstallers must preserve this folder by default.
