<div align="center">
  <img src="assets/index_icon.png" width="160" alt="Draft to Take icon"/>

# Draft to Take

**Local-first AI script-to-audio production studio.**

[![Sponsor JaySpiffy](https://img.shields.io/badge/Sponsor-JaySpiffy-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/JaySpiffy)
[![Discord](https://img.shields.io/badge/Discord-Join%20the%20community-5865F2?style=for-the-badge&logo=discord&logoColor=white)](https://discord.gg/QJqBpCCg)
[![License: Apache-2.0](https://img.shields.io/badge/App%20Source-Apache%202.0-blue.svg?style=for-the-badge)](LICENSE)
[![CI Checks](https://github.com/JaySpiffy/draft-to-take/actions/workflows/ci.yml/badge.svg)](https://github.com/JaySpiffy/draft-to-take/actions/workflows/ci.yml)

</div>

Turn your scripts, chapters, or speeches into finished multi-speaker audio—complete with reusable voice design, emotion direction, SFX, ambience, music, and timeline mixing—all running locally on your machine.

**Open Source Release:** This repository now contains the complete Draft to Take application source code (`backend/`, `frontend/`, `docker/`, `installer/`, `tests/`). Model weights are never bundled and download directly to your own machine when needed.

![Draft to Take app preview](media/draft-to-take-20s-app-clip.gif)

Prefer video playback? [Watch the 23-second MP4 preview](media/draft-to-take-20s-app-clip.mp4).

---

## Listen First

Short generated examples rendered locally through Draft to Take:

- [Script Canvas mini mix](media/audio-examples/script-canvas-mini-mix.mp3)
- [Emotion example: fear](media/audio-examples/emotion-fear.mp3)
- [Emotion example: anger + disgust](media/audio-examples/emotion-anger-disgust.mp3)

If Draft to Take helped you bring a script or audiobook to life, you can [sponsor me monthly](https://github.com/sponsors/JaySpiffy) or [give once](https://github.com/sponsors/JaySpiffy?frequency=one-time). Your support helps me improve voice consistency across chapters, simplify installation and make scenes easier to edit.

---

## The Production Loop

Most TTS tools only render one isolated text box at a time. Draft to Take is built around a durable studio workflow:

```text
Write or import a script -> assign prepared voices -> detect or set delivery -> generate takes -> lock the good ones -> add SFX/ambience/music -> export the mix
```

**Bring your own voices—or synthesize new ones locally.** This repository ships zero bundled voice clones, private speaker files, or pretrained model weights.

---

## Quick Start

### Option A: Windows Installer (Recommended — No Docker Required)

Prerequisites: Windows 10/11 (64-bit) + NVIDIA GPU with current drivers (12–16 GB VRAM recommended). Python and FFmpeg are managed automatically.

1. Download **`DraftToTake-Setup-v3.0.1.exe`** from the [**Latest Release**](https://github.com/JaySpiffy/draft-to-take/releases/latest).
   *(Because the open-source installer is not Authenticode-signed yet, click **`More info -> Run anyway`** if Windows SmartScreen prompts on first launch.)*
2. Choose where to store your shared data and downloaded AI models (supports secondary drives such as `D:\DraftToTake\shared` if your `C:` drive is low on space).
3. Select **`Full Studio (recommended)`** for dialogue, Qwen script/emotion analysis, OmniVoice Voice Designer, MOSS SFX/ambience, ACE-Step music, and Whisper local transcription—or **`Core dialogue only`** for a lighter install.
4. Launch **Draft to Take** (`http://127.0.0.1:3000`), then manage model packs anytime in **`Settings -> Models & Runtime`** or check verified updates in **`Settings -> Updates`**.
5. **Clean Uninstall:** Uninstalling from Windows Settings removes all Python runtimes and package caches automatically and asks whether you also want to reclaim disk space from downloaded AI models while keeping your voices and projects safe by default.

### Option B: Run From Source With Docker (Developers, Contributors & Linux)

Prerequisites: Docker + NVIDIA Container Toolkit.

1. Clone this repository:
   ```powershell
   git clone https://github.com/JaySpiffy/draft-to-take.git
   cd draft-to-take
   ```
2. Start the stack:
   ```powershell
   docker\start.bat
   ```
   *(Or manually: `docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml --profile llm --profile omnivoice --profile sfx --profile music up -d --build`)*
3. Open **[http://localhost:3000](http://localhost:3000)** and use **`Try Demo Project`** on Home or import [`samples/try-this-first/blackmere-road-45s.md`](samples/try-this-first/blackmere-road-45s.md) in **`Studio -> Script Canvas`**.

To store large downloaded models on a secondary drive in Docker mode, set `DRAFT_TO_TAKE_MODELS_ROOT=D:/YourModelsFolder` in `docker/.env`.

*(Looking for the original prototype? It remains archived on the [`legacy-v2`](https://github.com/JaySpiffy/draft-to-take/tree/legacy-v2) branch.)*

---

## Product Tour

### Home: Recent Work, Voices & Guided Onboarding
![Draft to Take home and demo setup](screenshots/00-home.png)

Returning creators jump straight into **Recent Projects** and **Top Voices** above the fold, while first-run demo scenes (**Cinematic**, **Podcast**, **Audiobook**) and starter voice packs fold cleanly into an expandable guide.

### Script Canvas: Write, Cast, Direct, and Generate
![Script Canvas production view](screenshots/01-script-canvas.png)

A streamlined 2-tier command ribbon and collapsible left tool rail keep your script and timeline above the fold together. Switch `Creative Flow` between **`Script / Episode`**, **`Audiobook`**, and **`Speech / Monologue`**, import Markdown with `[[SFX: ...]]`, `[[AMBIENCE: ...]]`, and `[[MUSIC: ...]]` cues, and judge or lock takes line by line.

### Voice Workbench & Voice Studio
![Voice Workbench role assignment](screenshots/04-voice-workbench.png)

![Voice Studio](screenshots/03-voice-studio.png)

Prepare clean source clips, synthesize original voices via the isolated OmniVoice / Qwen3-TTS Voice Designer workers, filter by voice attributes, and map voices to readable script role labels.

### Embedded Multi-Track Timeline, Visual Storyboard & Cast & World
![Script Canvas built-in timeline drawer](screenshots/02-script-canvas-timeline.png)

Fine-tune clip timing and `Pacing & Gaps`, lock approved takes, balance dialogue/SFX/ambience/music lanes, maintain visual continuity across actors/locations/props in **Cast & World**, attach still artwork or local motion shots in **Visual Storyboard**, and export WAV/MP3/FLAC/OGG mixes, MP4 video renders, or full production packages.

### Transcribe & Tools + Tabbed App Settings
![App Settings 4-tab layout](screenshots/05-settings-tabs.png)

Use **`Transcribe & Tools`** to turn local audio/video recordings into speaker-clustered **Script Canvas** drafts (`Whisper Large v3 Turbo` + `SpeechBrain`) or batch convert/normalize audio, and manage providers, pronunciation rules, theme/storage paths, and SHA-256 verified updates across the 4 **`Settings`** tabs.

---

## Model Defaults (Downloaded Locally on Demand)

This repository does **not** bundle model weights. All managed models are pinned to exact Hugging Face revisions in [`compliance/model-registry.json`](compliance/model-registry.json) and coordinated on GPU via an on-demand VRAM guard:

| Feature Area | Default Model | Storage | License Note |
| :--- | :--- | :--- | :--- |
| **Dialogue TTS** | `IndexTeam/IndexTTS-2` | `shared/models/checkpoints` | bilibili Model Use License Agreement |
| **Script Analysis & Emotion Vectors** | `Qwen/Qwen3-8B-GGUF` (`Q4_K_M`) | `shared/models/llm` | Apache-2.0 |
| **Synthetic Voice Designer** | `k2-fsa/OmniVoice` *(or optional `Qwen3-TTS`)* | `shared/models/checkpoints/hf_cache` | Code: Apache-2.0; **pretrained weights: non-commercial** |
| **SFX & Ambience** | `OpenMOSS-Team/MOSS-SoundEffect-v2.0` | `shared/models/moss-sfx` | Apache-2.0 |
| **Instrumental Music** | `ACE-Step/Ace-Step1.5` | `shared/models/ace-step` | MIT |
| **Local Transcription & Speaker Clustering** | `faster-whisper` + `speechbrain/spkrec-ecapa-voxceleb` | `shared/models/transcription` | MIT / Apache-2.0 |
| **Visual Storyboard & Motion Shots *(Optional)*** | User-managed local `ComfyUI` (`Z-Image-Turbo`, `Qwen Image Edit`, `Wan2.2`, `LTX-Video`) | External loopback (`127.0.0.1:8188`) | Governed by each selected workflow model's license |

---

## Documentation & Testing

- **Guides & Manuals:**
  - [Docs Index](docs/README.md) & [Project Map](docs/PROJECT_MAP.md)
  - [User Manual](docs/manual/USER_MANUAL.md) & [Step-by-Step Tutorials](docs/tutorials/README.md)
  - [Script Canvas Authoring Guide](docs/research/SCRIPT_CANVAS_AUTHORING_GUIDE.md) & [IndexTTS2 Prompting Guide](docs/research/INDEXTTS2_PROMPTING_GUIDE.md)
  - [Backend API Summary](docs/api/API_README.md) & [Docker Runtime Guide](docker/README.md)
  - [Security Policy](SECURITY.md) & [Known Limitations](docs/product/KNOWN_LIMITATIONS.md)
- **Running Local Checks:**
  ```powershell
  # Hygiene, open-source license gate, JS syntax (136 files), and 25 frontend contract suites
  python tools/check_open_source_release.py --strict-public
  powershell -ExecutionPolicy Bypass -File tools\run_local_checks.ps1 -SkipBackend
  ```

---

## Licensing And Upstream Notice

Draft to Take uses a clear split between application code, embedded upstream speech runtime code, and user-downloaded weights:

- **Draft to Take Application Code (`backend/api`, `frontend`, `docker`, `installer`, `tools`, `tests`):** Licensed under the **Apache License, Version 2.0** ([LICENSE](LICENSE) and [NOTICE](NOTICE)).
- **Embedded IndexTTS2 Runtime (`backend/indextts/` and `indextts/`):** Governed by the **bilibili Model Use License Agreement** ([backend/indextts/LICENSE](backend/indextts/LICENSE) and [backend/indextts/LICENSE_ZH.txt](backend/indextts/LICENSE_ZH.txt)) alongside upstream MIT/Apache-2.0 subcomponents documented in [NOTICE](NOTICE).
- **Required IndexTTS2 Derivative Notice:** *"Any modifications made to the original model in this Derivative Work are not endorsed, warranted, or guaranteed by the original right-holder of the original model, and the original right-holder disclaims all liability related to this Derivative Work."*
- **Model Weights:** Never bundled in this repository; governed separately by each publisher's license terms. Read [LICENSE_SCOPE.md](LICENSE_SCOPE.md) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) (in particular, `k2-fsa/OmniVoice` pretrained weights are non-commercial).

## Acknowledgements

- [index-tts/index-tts](https://github.com/index-tts/index-tts)
- [OpenMOSS/MOSS-TTS](https://github.com/OpenMOSS/MOSS-TTS) & [ACE-Step/ACE-Step-1.5](https://github.com/ace-step/ACE-Step-1.5)
- [NVIDIA/BigVGAN](https://github.com/NVIDIA/BigVGAN), [open-mmlab/Amphion (MaskGCT)](https://github.com/open-mmlab/Amphion), [tortoise-tts](https://github.com/neonbjb/tortoise-tts), & [XTTSv2](https://github.com/coqui-ai/TTS)
