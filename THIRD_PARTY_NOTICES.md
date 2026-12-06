# Third-Party Notices

This file summarizes important third-party model/runtime notices for Draft to
Take. It is not legal advice. Re-check the official sources before any public
release, tag, or announcement.

## User-Selected Models And Local Providers

Draft to Take may run models that users obtain independently or expose through
a compatible user-managed local provider. Compatibility is a technical claim,
not a licence or commercial-use approval. A model whose terms have not been
reviewed is labelled `Unverified licence` and remains available through a
compatible trusted adapter.

Draft to Take does not grant rights to those models or their outputs. Users
decide whether their intended use is consistent with the applicable model,
dataset, voice, sample, and content terms. Draft to Take remains responsible
for the models and runtimes it bundles, distributes as official managed packs,
or describes as reviewed defaults.

## IndexTTS2

Draft to Take is built around the official IndexTTS2 model/runtime family.

Official sources:

- Code: https://github.com/index-tts/index-tts
- Model: https://huggingface.co/IndexTeam/IndexTTS-2
- Model license: https://huggingface.co/IndexTeam/IndexTTS-2/blob/main/LICENSE.txt

Important release notes:

- Draft to Take is not the official IndexTTS repository.
- Draft to Take should not bundle IndexTTS2 model weights.
- Users should download or mount the official model files into
  `shared/models/checkpoints`.
- The upstream model license includes downstream responsibility, compliance,
  and attribution obligations.
- A separate commercial license is required only when a user exceeds either
  100 million monthly active users or RMB 1 billion annual revenue. Draft to
  Take is below both thresholds today; keep monitoring scale rather than
  treating written permission as a current release gate.
- Public docs should describe Draft to Take as an application layer built around
  IndexTTS2, not as the owner or publisher of the model.
- The small upstream MaskGCT/FAcodec runtime normalization and pitch-tracker
  artifacts in `backend/indextts/utils/maskgct/` (`wav2vec2bert_stats.pt` and
  `facodec/modules/JDC/bst.t7`) originate from `open-mmlab/Amphion` under the
  MIT License (attributed in `NOTICE`) and are not user data or IndexTTS2
  speech-checkpoint weights.

## OmniVoice

Draft to Take includes OmniVoice as the free beta's core Voice Designer for
reusable synthetic voices. The sidecar creates prepared speaker WAVs so users
do not have to clone or record every voice; Script Canvas and timeline dialogue
generation then use those prepared voices with IndexTTS2.

Official source:

- Model and docs: https://huggingface.co/k2-fsa/OmniVoice
- Code link from model card: https://github.com/k2-fsa/OmniVoice

Important release notes:

- OmniVoice code is Apache-2.0, but the published pretrained model is marked
  non-commercial because of its training data.
- OmniVoice is included in the current free beta because Voice Designer is a
  core onboarding feature. It must not be represented as commercially licensed.
- A future paid build must obtain separate permission for the pretrained model
  or replace it with commercially licensed weights.
- The app should not require OmniVoice for normal Script Canvas generation.
- The current Draft to Take UI exposes an English-only voice design flow.
- Users remain responsible for lawful, authorized use of generated voices.

## Qwen3 GGUF

Draft to Take uses the official Qwen3 8B GGUF model for local script analysis
and emotion-vector detection.

Official source:

- https://huggingface.co/Qwen/Qwen3-8B-GGUF

Release notes:

- The official model is Apache-2.0.
- Draft to Take pins the exact repository revision in
  `compliance/model-registry.json`.
- Model weights download into the user's local model folder and are not
  committed to this repository or bundled into the setup executable.

## SFX And Music Models

Draft to Take uses two isolated sound-generation workers. Model weights are
downloaded on the user's machine and are not bundled in the source repository
or setup executable.

Active sound-generation sources:

- MOSS-SoundEffect v2.0 code and model (Apache-2.0):
  https://github.com/OpenMOSS/MOSS-TTS and
  https://huggingface.co/OpenMOSS-Team/MOSS-SoundEffect-v2.0
- ACE-Step 1.5 code and model (MIT):
  https://github.com/ace-step/ACE-Step-1.5 and
  https://huggingface.co/ACE-Step/Ace-Step1.5

Draft to Take pins the exact source and model revisions in Docker, the native
installer manifest, and `compliance/model-registry.json`.

Legacy development sources:

- Woosh sound effects: https://github.com/SonyResearch/Woosh
- Woosh checkpoint mirror used by the sidecar default: https://huggingface.co/AEmotionStudio/woosh-models
- MusicGen music beds: https://huggingface.co/facebook/musicgen-small

License warning:

- `AEmotionStudio/woosh-models` and `facebook/musicgen-small` are published
  under CC BY-NC terms. They are not approved for Draft to Take commercial
  builds, are no longer downloaded by the Windows installer, and must remain
  disabled for commercial output.

Important release notes:

- The legacy Woosh/MusicGen Dockerfile, service, Compose profile, and image
  publish target were removed. There is no fallback to those models.
- The app must not bundle Woosh, MusicGen, third-party model weights, or
  generated sound assets.
- Draft to Take Pro should not sell access to non-commercial SFX/music model
  outputs. Pro may unlock surrounding workflow features, commercial-safe
  adapters, timeline tooling, and packaging convenience, but it does not grant
  extra rights to third-party models.
- Generated SFX, ambience, and music are local outputs under
  `shared/audio/sfx`, `shared/audio/ambience`, and `shared/audio/music`.
- User-imported audio is stored in the same local libraries. Users must own or
  license imported files for their intended use.
- Users remain responsible for checking upstream model licenses and lawful use
  before redistributing generated audio.

## Local Transcription And Speaker Segmentation

Draft to Take uses the following local providers for imported-audio
transcription and editable first-pass speaker clustering:

- faster-whisper 1.2.1 (MIT): https://github.com/SYSTRAN/faster-whisper
- CTranslate2 runtime (MIT): https://github.com/OpenNMT/CTranslate2
- `Systran/faster-whisper-small.en` model (MIT):
  https://huggingface.co/Systran/faster-whisper-small.en
- SpeechBrain runtime (Apache-2.0): https://github.com/speechbrain/speechbrain
- `speechbrain/spkrec-ecapa-voxceleb` model (Apache-2.0):
  https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb

Exact model revisions are pinned in `installer/windows-native/model-packs.json`
and `compliance/model-registry.json`. Model weights download locally and are
not committed to this repository or bundled in the setup executable.

The transcription model is English-only. ECAPA output is an anonymous,
editable speaker cluster and must not be represented as identity verification.
Users remain responsible for permission to process imported recordings and for
reviewing transcripts before publication.

## Packaged Runtime Tools

- FFmpeg: https://ffmpeg.org/legal.html
- Inno Setup: https://jrsoftware.org/isinfo.php

The current local installer staging has used a GPL-enabled Gyan FFmpeg full
build. That build is not approved for a paid Draft to Take package until its
redistribution obligations are fully met. The preferred production direction
is an audited LGPL-compatible FFmpeg build with the required notices and
corresponding source offer.

Inno Setup is used to compile the Windows installer. Purchase the appropriate
commercial licence before paid production distribution.

## Other Runtime Dependencies

Draft to Take also depends on normal Python, JavaScript, Docker, and audio
runtime packages. Some of the upstream IndexTTS stack acknowledges projects such
as XTTSv2, BigVGAN, maskgct, seed-vc, Tortoise TTS, and related speech tooling.

Before a paid or public production release:

- Re-check dependency licenses if redistributing packaged images or binaries.
- Generate and review a complete dependency SBOM; this notice records the
  important model/runtime decisions but is not yet a transitive-package audit.
- Keep generated audio, private speaker files, and model checkpoints out of git.
- Keep Docker images source-buildable from public dependency sources where
  practical.
