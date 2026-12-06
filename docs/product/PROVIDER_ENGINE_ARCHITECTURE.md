# Provider And Engine Architecture

Date: 2026-07-19

This document records the Phase 9 local provider foundation. It is an
engineering architecture note, not legal advice. Phase 9 preserves the
validated product workflows and does not add cloud providers, credentials,
arbitrary plugins, or multilingual production claims.

## Authoritative Sources

Provider code and model policy are deliberately separate:

- `backend/api/providers/catalog.py` declares trusted built-in adapters and
  their testable capabilities.
- `compliance/model-registry.json` is the authoritative model, revision,
  licence, commercial-status, redistribution, language, and hardware record.
- `compliance/commercial-build-policy.json` is the authoritative packaging
  policy and commercial release gate.
- `installer/windows-native/model-packs.json` references model-registry IDs;
  it does not redefine model policy.

Do not create another provider or model metadata registry.

## Domain Contracts

There is no universal model interface. Each production domain has a distinct
runtime-checkable protocol in `backend/api/providers/contracts.py`:

| Domain | Contract | Current trusted adapter |
| --- | --- | --- |
| Script analysis | `ScriptAIProvider` | managed Qwen or user-managed LM Studio over OpenAI-compatible chat |
| Dialogue | `DialogueEngine` | IndexTTS2, managed CosyVoice3, or a compatible user-managed local Dialogue v1 service |
| Voice design | `VoiceDesignerEngine` | OmniVoice, managed Qwen3-TTS VoiceDesign, or a compatible user-managed local Voice Designer v1 service |
| Sound effects and ambience | `SoundEffectEngine` | MOSS-SoundEffect v2 worker |
| Music | `MusicEngine` | ACE-Step 1.5 worker |
| Transcription | `TranscriptionEngine` | Whisper Large v3 Turbo default; faster-whisper small.en lightweight option |
| Diarization | `DiarizationEngine` | SpeechBrain ECAPA baseline; optional gated pyannote Community-1 sidecar |
| Audio restoration | `RestorationEngine` | DeepFilterNet3, with classic cleanup kept as explicit DSP rather than a model fallback |
| Image generation | `ImageGenerationEngine` | user-managed loopback ComfyUI with the reviewed Z-Image-Turbo workflow profile |

Shared serializable descriptors cover engine identity, execution location,
capabilities, lifecycle, health, jobs, progress, and generation provenance.
Capabilities are contract-tested declarations, not marketing claims.

## Current Provider Inventory

| Engine ID | Process boundary | Main call site | Model policy ID |
| --- | --- | --- | --- |
| `omnivoice-voice-designer` | local sidecar | `SyntheticVoiceService` | `omnivoice-pretrained` |
| `compatible-local-voice-designer` | user-managed local server | `SyntheticVoiceService` | user-selected; unknown until registered |
| `draft-local-qwen-script` | local sidecar | `ScriptAssistantService` | `qwen3-8b-gguf` |
| `lm-studio-script` | user-managed local server | `ScriptAssistantService` | user-selected; unknown until registered |
| `indextts2-dialogue` | backend process | `TTSService` | `indextts2` |
| `cosyvoice3-dialogue` | optional local sidecar | `TTSService` | `cosyvoice3-dialogue` |
| `compatible-local-dialogue` | user-managed local server | `TTSService` | user-selected; unknown until registered |
| `moss-soundeffect` | local sidecar | `SfxAssetService` | `moss-soundeffect-v2` |
| `ace-step-music` | local sidecar | `SfxAssetService` | `ace-step-1.5` |
| `whisper-large-v3-turbo-transcription` | backend process | `LocalTranscriptionService` | `whisper-large-v3-turbo` |
| `faster-whisper-transcription` | backend process | `LocalTranscriptionService` | `faster-whisper-small-en` |
| `speechbrain-ecapa-diarization` | backend process | `LocalTranscriptionService` | `speechbrain-speaker-ecapa` |
| `pyannote-community-1-diarization` | optional isolated sidecar | `LocalTranscriptionService` | `pyannote-speaker-diarization-community-1` |
| `comfyui-image-generation` | user-managed local server | `ImageGenerationService` | `z-image-turbo` |

The read-only `/api/providers/` API exposes the merged engine and compliance
view. It does not select providers or mutate settings.

## Model Freedom And Distribution Boundary

Draft to Take should let users run any model that a trusted domain adapter can
carry. The model registry informs the user and governs what Draft to Take may
officially package or represent as reviewed; it is not a whitelist of models
the user is permitted to run.

Built-in fixed-model adapters still reject a different model because their
request, conditioning, and output contracts are model-specific. Flexible
adapters such as LM Studio may accept any user-selected model that speaks the
trusted protocol. Additional dialogue, voice-design, SFX, music,
transcription, and diarization models require compatible adapter families;
there is no honest universal model interface.

For an unregistered user-selected model:

- runtime use is allowed when a trusted adapter reports it as compatible;
- commercial and redistribution status remain `unknown`;
- capabilities, quality, language support, and licence are not claimed;
- the UI presents an informational licence notice rather than blocking use;
- generation provenance records the exact provider/model identity available;
- no arbitrary third-party Python code is loaded into the application process.

The stricter rule applies to Draft to Take's own distribution and claims:

| Surface | Unknown or non-commercial user model |
| --- | --- |
| User imports a local model or connects a local provider | Allow through a compatible trusted adapter with a visible notice |
| User opens an existing project made with that model | Preserve the selection and provenance; report missing/incompatible runtimes directly |
| Draft to Take official installer or managed model pack | Exclude unless redistribution has been reviewed and recorded |
| Draft to Take labels a model commercially cleared or supported | Prohibit unless that status has been reviewed and recorded |

Warnings do not grant model rights, but unknown rights are not a runtime
permission system. Users decide whether a separately obtained model fits their
intended use. Draft to Take remains responsible for what it bundles,
downloads as an official pack, and claims to have reviewed.

## Provenance

Generated outputs carry an additive `generation_provenance` record with the
trusted engine ID, adapter family, domain, canonical model ID, pinned revision,
recorded licence, commercial status, redistribution status, provider version
when available, and generation timestamp. Domain-specific settings and inputs
remain in their existing records:

- prepared voices: `.voice.json` metadata;
- dialogue: timeline take plus generation settings and authored/spoken text;
- SFX/music: WAV sidecar metadata with prompt, seed, model data, and provenance;
- transcription/diarization: persisted job result JSON;
- Script AI: generation response alongside provider/model/runtime data.
- image generation: PNG output plus workflow profile, prompt ID, output hash,
  dimensions, steps, seed, and provider/model provenance.

Project save/reopen and professional export manifests preserve timeline take
provenance. Credentials and secrets must never be copied into provenance.

## Migration Status

All existing local engine paths now enter through their domain adapter while
retaining the existing service APIs and user-visible defaults. IndexTTS2
remains the English production dialogue engine. OmniVoice remains a separate
prepared Voice Designer and does not replace dialogue generation.

Provider-specific process mechanics remain inside their owning services and
installer scripts where they are unavoidable. Script Canvas, Timeline,
persistence, and export consume domain results rather than selecting a model
by provider name.

## Catalogue Discovery Status

The authoritative model registry uses schema version 4. Catalogue records now
separate researched compatibility from installed, loaded, and project-selected
runtime state. Each record carries unsupported controls, access/custom-code
flags, provenance requirements, known limitations, and categorized primary
evidence links. Unknown hardware requirements remain `null` rather than being
estimated from parameter or download size.

The bounded catalogue expansion now records:

- ten transcription candidates: qualified Whisper Large v3 Turbo and Faster
  Whisper Small English adapters plus eight catalogue-only models;
- ten diarization candidates: the existing qualified SpeechBrain ECAPA
  editable baseline, an optional gated Community-1 adapter that still needs
  real model qualification, and eight catalogue-only full-pipeline or
  component alternatives; and
- ten audio-restoration candidates, including a trusted
  `deepfilternet-restoration` adapter and nine candidates that still need
  adapters. DeepFilterNet remains `compatible` pending listening qualification;
  its adapter records source/settings provenance and never substitutes another
  processor. VoiceFixer records separate MIT-code and CC-BY-4.0
  checkpoint terms; AudioSR remains commercially unknown because its official
  speech-checkpoint repository does not state checkpoint terms;
- ten voice-cloning candidates, including the existing qualified IndexTTS2
  baseline, experimental CosyVoice3 adapter, and eight researched alternatives;
- ten multilingual/dubbing pipeline candidates spanning cloned speech,
  transcription/translation, speech-to-speech translation, and text translation;
- ten sound-effect candidates, retaining MOSS as the only qualified adapter and
  keeping every new engine catalogue-only; and
- ten music candidates, retaining ACE-Step as the only qualified adapter while
  recording full-song, long-form, and short-form alternatives without downloads;
  and
- ten Voice Designer candidates: qualified OmniVoice, experimental managed
  Qwen3-TTS VoiceDesign, and eight catalogue-only description- or
  attribute-driven alternatives. The catalogue does not treat cloning-only
  checkpoints as Voice Designers and does not claim installation or hardware
  support for the eight unadapted entries; and
- ten Script AI candidates: the existing qualified Qwen3 8B GGUF baseline and
  nine catalogue-only alternatives spanning current Qwen3.5, Harmony,
  Gemma, Llama, Mistral, Phi, DeepSeek reasoning, Granite, and SmolLM adapter
  families. Their distinct prompt/response formats are recorded as adapter
  requirements rather than hidden behind a generic compatibility claim.

The catalogue does not pad a domain with weak duplicates to reach ten. Model
Manager can filter and inspect these records but does not offer an install
action for catalogue-only candidates. Diarization records do not make identity
claims, restoration records do not hide model substitution, and every cloning
record requires an owned or authorized reference voice. The multilingual list
is not a production-language claim: every entry remains unqualified until its
adapter, language pairs, timing, voice preservation, and listening checks pass.
See the
[transcription evidence](../testing/runs/2026-07-16-model-catalogue-transcription.md)
and [diarization/restoration evidence](../testing/runs/2026-07-16-model-catalogue-diarization-restoration.md),
plus the [Community-1 adapter evidence](../testing/runs/2026-07-16-pyannote-community-1-adapter.md),
plus the [cloning/multilingual evidence](../testing/runs/2026-07-16-model-catalogue-cloning-multilingual.md).
The SFX/music terms and dependency boundaries are recorded in the
[SFX/music catalogue evidence](../testing/runs/2026-07-16-model-catalogue-sfx-music.md).
The Voice Designer selection and commercial/runtime boundaries are recorded in
the [Voice Designer catalogue evidence](../testing/runs/2026-07-16-model-catalogue-voice-designer.md).
The Script AI selection, prompt-contract differences, and gated-term boundaries
are recorded in the
[Script AI catalogue evidence](../testing/runs/2026-07-16-model-catalogue-script-ai.md).

## Audited Model-Specific Seams

The following remaining names are implementation seams, not adapter bypasses:

- `SyntheticVoiceService` owns OmniVoice HTTP/SDK loading and validates its
  fixed attribute vocabulary before its adapter returns normalized results.
- `ScriptAssistantService` owns managed-Qwen and LM Studio connection settings;
  all current Script Canvas emotion calls enter the script adapter.
- `TTSService` owns IndexTTS2 runtime loading and inference; conversation and
  timeline callers enter through this service and receive adapter provenance.
- `SfxAssetService` owns MOSS/ACE worker URLs and payload translation; generation
  enters the sound-effect or music adapter before persistence.
- transcription provider classes own faster-whisper and SpeechBrain model
  loading. Community-1 stays in an isolated optional sidecar because its
  NumPy/Torch requirements conflict with IndexTTS2; `LocalTranscriptionService`
  consumes each provider through the same diarization contract without hidden
  substitution.
- `source_clip_prep` owns WAV conversion around DeepFilterNet inference; the
  trusted restoration adapter owns model identity, policy, and provenance.
- speaker-origin filename/metadata checks still recognize `omnivoice` so older
  prepared voices remain compatible.
- `/api/emotion-detection/detect` is a retained legacy compatibility endpoint
  around IndexTTS2's internal emotion helper. The current frontend does not call
  it for Script Canvas; `/api/script-assistant/detect-emotions` is the managed
  Qwen production path. Removing the legacy route requires a separate
  compatibility decision.

SpeechBrain/CAMPPlus take-quality judging is an analysis subsystem rather than
the diarization provider path and was not moved into the diarization contract.

## Phase 9I Visual Generation Foundation

Still-image generation now has its own trusted contract and loopback-only
ComfyUI adapter. The first reviewed profile is Z-Image-Turbo. Draft to Take
constructs the core-node workflow internally, discovers its three required
files, records output provenance, and refuses remote provider URLs, redirects,
unreviewed model IDs, and arbitrary workflow graphs. Model Manager exposes a
separate Visuals tab for provider testing and project assignment. This slice
does not download the roughly 19 GB workflow, expose a creation workspace, or
claim a real generation qualification yet. Video remains a separate future
domain. See [VISUAL_GENERATION_PROVIDER_PLAN.md](VISUAL_GENERATION_PROVIDER_PLAN.md).

## Phase 9C Script AI Selection

The first writable provider-selection slice is implemented for Script AI:

- App Settings remains the global Script AI default.
- A project can select a provider, base URL, and model without changing that
  global default.
- Project selection is persisted in project and draft-session UI state and is
  included as an explicit override on Script AI production requests.
- Saved projects never contain provider credentials. The current slice supports
  the managed local Qwen provider and user-managed LM Studio endpoints that do
  not require Draft to Take to store a secret.
- Model Manager exposes search, policy/licence metadata, readiness, provider and
  model tests, load/unload controls, `Use for Project`, and
  `Use Global Default`.
- Registered models receive policy and provenance metadata from
  `compliance/model-registry.json`. Compatible unregistered LM Studio models
  remain usable but are identified as unverified rather than commercially
  reviewed.

The backend resolves a project override for each request without mutating the
process-wide provider configuration. Production responses continue to carry the
resolved provider/model identity and registry-derived provenance.

## Phase 9D Voice Designer Selection

The second writable provider-selection slice is implemented for Voice
Designer:

- OmniVoice remains the managed free-beta default and keeps its pinned model,
  revision, licence, and commercial-use boundary.
- A project can instead select `compatible-local`, an HTTP service URL, and a
  model identifier. Project and draft-session saves persist that selection;
  they do not store credentials.
- The trusted `draft-voice-designer-v1` contract uses `GET /status`,
  `POST /generate`, and optional `POST /unload` on a user-managed local
  service. The status response must advertise the protocol and selected model.
- Service URLs are restricted to `http://` loopback hosts: `localhost`,
  `127.0.0.1`, `::1`, or `host.docker.internal`.
- Generated audio must be returned as bounded base64 data or as a file already
  inside Draft to Take's prepared-speaker directory. Arbitrary returned paths
  are rejected.
- Compatible models with no registry record remain usable but are labelled
  unverified. Draft to Take makes no licence, commercial-rights, capability,
  or quality claim for them.
- Voice Designer selection affects only prepared WAV creation. IndexTTS2
  remains the production dialogue renderer for Script Canvas and timelines.
- There is no silent fallback. An unavailable or incompatible selected service
  produces a direct test or generation error.

## Phase 9E Managed Qwen Voice Designer

The managed Qwen3-TTS VoiceDesign provider is implemented as a separate GPU
sidecar and keeps Voice Designer distinct from production dialogue:

- it creates short reusable prepared-speaker WAVs only;
- its exact model and revision come from `compliance/model-registry.json`;
- Docker can start it through the `qwen-voice` profile without changing the
  managed OmniVoice free-beta default;
- real CUDA generation and a real IndexTTS2 prepared-voice handoff have passed
  on the development workstation;
- clean Windows packaging, listening quality, and the full clean-machine matrix
  remain release gates. The primary qualification workstation is an RTX 5070 Ti
  16 GB; other hardware must be recorded as separate evidence rather than
  assumed from that result.

## Phase 9F Production Dialogue Selection

Production dialogue now has its own project-scoped provider boundary:

- IndexTTS2 remains the managed default and keeps existing behavior;
- CosyVoice3 is the first optional managed alternative. It runs in an isolated
  Docker profile, uses exact source/model revisions, and maps supported Draft
  emotion controls into model instructions without claiming unsupported
  emotion-reference or sampling controls;
- a project can select a user-managed loopback service implementing
  `draft-dialogue-v1`, with its service URL and model id saved in the project;
- the service must advertise its exact protocol, model, and capabilities before
  generation;
- reference audio and PCM WAV output are mandatory and bounded;
- emotion vectors, emotion-reference audio, and emotion text are negotiated as
  separate capabilities. A selected engine that cannot honor the requested
  conditioning fails directly instead of silently generating neutral audio;
- the adapter returns provider/model provenance with each generated take;
- arbitrary checkpoints are usable only through an adapter that translates the
  model's inputs and outputs into this domain contract.

See [PRODUCTION_DIALOGUE_PROVIDER_PLAN.md](PRODUCTION_DIALOGUE_PROVIDER_PLAN.md)
for the protocol and migration sequence.
See [MODEL_EMOTION_COMPATIBILITY_PLAN.md](MODEL_EMOTION_COMPATIBILITY_PLAN.md)
for the canonical performance intent, model-specific emotion transports, and
the qualification rules that prevent controls from being copied between model
families.

The current CosyVoice3 evidence is recorded in
[COSYVOICE3_DIALOGUE_ADAPTER_EVIDENCE.md](COSYVOICE3_DIALOGUE_ADAPTER_EVIDENCE.md).
It is a working experimental adapter, not a new default or a claim that every
CosyVoice checkpoint is compatible.

Model Manager presents Script AI, Voice Designer, Dialogue, and Installed
capability views as separate tabs. Provider browsers and selected-provider
detail panes keep policy notices and connection fields attached to the provider
the user is evaluating.

## Deferred Goals

The following require separate goals and security review:

- writable provider selection for SFX, music, transcription, and diarization;
- local model import/discovery beyond managed Qwen, user-managed LM Studio,
  compatible local Voice Designer services, and compatible local Dialogue
  services, plus the remaining
  cross-domain hot-swap Model Manager experience;
- cloud/BYOK providers and credential storage;
- outbound privacy controls and consent;
- an external production API;
- third-party adapter distribution or a marketplace;
- multilingual production validation and dubbing.
