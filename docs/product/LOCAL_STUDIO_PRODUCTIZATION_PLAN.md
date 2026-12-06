# Local Studio Productization Plan

## Objective

Turn Draft to Take from a capable local beta into a dependable, commercially
shippable local audio-production product without overstating model, language,
or licensing support.

This plan is executed one phase at a time. A later phase does not begin until
the current phase has focused tests, updated documentation, and an explicit
record of any remaining clean-machine or human-listening checks.

## Fixed Product Decisions

- IndexTTS2 remains the production dialogue engine used by Script Canvas.
- OmniVoice remains the optional prepared-voice designer. Its current
  published weights are non-commercial, so it cannot be included in a paid
  commercial package without replacement weights or written permission.
- English is the supported production language until repeatable validation
  proves more.
- Missing or failed capabilities are reported directly. The app does not hide
  failures behind a lower-quality fallback.
- Users may run separately obtained models through compatible trusted
  adapters. Unknown licence status produces an informational notice, not a
  runtime block.
- Draft to Take controls what its installer bundles, what its managed packs
  download, and what it describes as reviewed or commercially cleared. That
  distribution policy is separate from user model choice.
- Do not load arbitrary third-party Python plugins. Add model freedom by
  extending reviewed adapter families and capability contracts.
- User projects, models, source clips, and generated audio live outside the app
  install directory and survive an app repair, update, or uninstall.
- Private source, model weights, speaker samples, generated media, and release
  artifacts are never copied into the public launcher repository.

## Phase 1: Installer, Updater, Model Manager, And Generation Reliability

### Current baseline

- The native Windows installer can install or repair a managed Python 3.10
  runtime and can reuse the shared model/data directory.
- Full Studio and Core install types exist.
- Model packs are pinned in `installer/windows-native/model-packs.json`.
- Native MOSS uses a Windows-compatible cache separate from Docker's Linux
  cache so cross-runtime reparse links cannot produce a false-ready state.
- Native OmniVoice, Hugging Face metadata, and SpeechBrain auxiliary models
  also use Windows-owned caches. SpeechBrain copies files on Windows instead
  of requiring symlink privileges.
- First-run preparation has staged progress, diagnostics, port selection, and
  stale-process handling.
- Generation exposes queue and inference progress through existing backend
  contracts.

### Required work

- Make model-pack status distinguish `missing`, `partial`, `installed`, and
  `error`; never treat a partly downloaded directory as ready.
- Use the same manifest and integrity checks for installer repair and the
  future in-app Model Manager.
- Add cancellable, visible model-install jobs with size/progress/error details.
- Let users install, repair, remove, and inspect optional packs without
  reinstalling the whole app.
- Add an update manifest and an explicit in-app update check. Updates must
  preserve shared data and support repair/reinstall.
- Keep generation progress visible from queueing through model load, inference,
  post-processing, and final file placement.

Implemented in the current development tree: integrity-aware pack states,
pack-by-pack progress with pinned sizes, cancellation, optional pack removal,
an HTTPS update channel, verified update download, and installer launch gated
by exact size and SHA-256. Development-machine Docker generation and native
speaker-quality evidence is recorded in
`docs/testing/runs/2026-07-13-phase-1-reliability.md`. Publishing the release
manifest and recording the clean-machine Windows matrix remain Phase 1 release
gates.
- Complete clean-machine Windows evidence: fresh install, restart, generation,
  repair, update, uninstall with data preservation, low-disk behavior, and an
  RTX 5070 Ti 16 GB qualification run.

### Exit gate

No false-ready model state, no indefinite spinner, no hidden fallback, and a
clean-machine native run that can generate and export a short scene.

## Phase 2: Commercially Safe Voice Designer

- Preserve OmniVoice as an optional non-commercial beta capability while that
  is the honest license position.
- Define a provider boundary for prepared synthetic voice creation.
- Evaluate replacement models by output quality, Windows/NVIDIA support,
  reproducible packaging, model and code licenses, and generated-output terms.
- Do not label the paid product commercially safe until the complete voice
  designer chain has a recorded license review.

Implemented in the current development tree: an explicit provider/policy
boundary, provenance fields on designed voices, a commercial-package hard
block for non-commercial managed packs, and a visible free-beta notice. This
packaging gate does not define what separately installed user models may run.
Qwen3-TTS
VoiceDesign 1.7B is recorded as the leading Apache-2.0 candidate in
`VOICE_DESIGNER_PROVIDER_EVALUATION.md`; it remains unavailable until the
Windows, RTX 5070 Ti 16 GB, listening, and IndexTTS2 handoff benchmark passes.
The live pinned-revision generation proof and provider-policy checks are
recorded in `docs/testing/runs/2026-07-14-phase-2-voice-designer.md`.

## Phase 3: Pronunciation Dictionaries

- Add project and global dictionaries for words, names, abbreviations, and
  literal replacement forms supported by the production engine.
- Show which rule affected a line and allow a one-line bypass.
- Preserve rules in project save/export data and add deterministic tests.

Implemented in the current development tree: global and per-project literal
aliases, deterministic non-cascading longest-match substitution, project
override precedence, case and whole-word options, edit/enable/delete controls,
spoken-text preview, per-line bypass, timeline persistence, project save and
draft-session persistence, and generation metadata showing the exact rules
used. The authored Script Canvas text is never rewritten. Docker tests, API
smoke, 2560x1440 light/dark browser QA, and a real GPU IndexTTS2 generation are
recorded in `docs/testing/runs/2026-07-13-phase-3-pronunciation-dictionaries.md`.
Phoneme controls remain out of scope until IndexTTS2 compatibility is proven.

## Phase 4: Durable Take History And A/B Comparison

- Preserve generated takes, settings, prompts, quality evidence, and provenance
  across refreshes and restarts.
- Add direct A/B listening, waveform/loudness comparison, chosen-take history,
  and safe restoration without regenerating audio.
- Keep generation spending/work distinct from arrangement undo history.

Implementation contract for this phase:

- Every dialogue timeline segment owns a durable take list and an explicit
  active-take id. The existing `audio_filename` field remains the compatibility
  pointer used by playback, waveform, mix, and export code.
- Each take records its immutable audio filename, creation time, duration,
  prepared voice, visible and spoken text, pronunciation matches, emotion
  controls, generation settings, seed, and engine identity. Judge results are
  attached to the take they evaluated, never to whichever take happens to be
  active later.
- Regeneration creates a new take and activates it without deleting or
  overwriting earlier audio. Existing projects with only `audio_filename` are
  migrated to one stable legacy take when loaded.
- Activating, rejecting/restoring, and locking takes are metadata-only actions.
  They must not call IndexTTS2, create a new file, or enter arrangement undo
  history. Rejecting the active take chooses a surviving previous take or fails
  clearly when none exists.
- Permanent deletion is a separate, explicitly confirmed action. Locked takes,
  the final saved take, and the only usable active take cannot be deleted. A
  deleted take is removed from project history and its unreferenced generated
  WAV is removed only from Draft to Take's managed output storage; this action
  is intentionally excluded from arrangement undo because deleted audio cannot
  be regenerated silently. The frontend clears that project's arrangement
  undo/redo history after permanent deletion so an older snapshot cannot
  restore metadata for the removed WAV.
- The selected-line/timeline inspector shows Active, Previous, Rejected, and
  Locked states with full-word labels. Its A/B controls compare the active take
  with a chosen previous take and allow either one to become active without
  losing the other.

Acceptance criteria:

1. Generate at least two takes for one line, reload the timeline project, and
   confirm both remain available with the same active selection and metadata.
2. Play A and B directly, switch the active take, reject and restore a take,
   lock/unlock the active take, then explicitly delete an unlocked previous
   take without any generation request.
3. Judge both takes and confirm each quality report remains attached to the
   correct audio filename after switching and reloading.
4. Export and timeline preview use only the active take while preserving every
   inactive take file.
5. Arrangement undo/redo neither generates audio nor discards the durable take
   list contained in its project snapshot.
6. Focused backend/frontend tests, broad regression tests, Docker verification,
   2560x1440 light/dark browser QA, and a real two-take IndexTTS2 generation are
   recorded before the phase is marked complete.

Risks and controls:

- Take audio increases disk use, so the UI must show take counts and make
  rejected history visible. Destructive file cleanup is intentionally deferred
  until a separately tested retention workflow exists.
- Older snapshots may not contain take metadata. Load-time migration must be
  deterministic and must not rename, move, or regenerate the referenced WAV.
- A quality response can arrive after the user changes selection. Persistence
  therefore keys quality evidence by take id and audio filename, not current UI
  selection.

## Phase 5: Professional Export Packages

- Add reliable mix, stems, dialogue-only, SFX, ambience, and music exports.
- Include project metadata, take/provenance reports, naming templates, sample
  rate/format controls, and loudness targets.
- Validate exported duration, channel layout, silence, clipping, and missing
  assets before presenting a package as complete.

## Phase 6: Performance-Directed Speech

- Add a shared Performance Direction panel to the Script Canvas and embedded
  timeline selected-clip surfaces. It exposes project, scene, and line scope;
  pacing; emphasis phrases; delivery notes; IndexTTS2 direction method;
  intensity; and the existing emotion controls.
- Resolve direction deterministically as project -> scene -> line. User-authored
  direction is authoritative and later Qwen suggestions cannot replace it.
- Keep authored script text separate from the IndexTTS2 text-direction channel.
  Delivery notes and emphasis phrases are sent only when `Text direction` is
  selected; they never get appended to the words being spoken.
- Apply pacing through the real audio delivery-rate path. Keep pause-before and
  pause-after as timeline arrangement controls rather than claiming IndexTTS2
  applies them inside speech generation.
- Snapshot the effective direction, provenance, and applied generation settings
  into every new durable take so A/B comparison remains auditable after reload.
- Validate with focused contracts, the full regression suite, Docker health,
  2560x1440 light/dark browser QA, and real fixed-text IndexTTS2 takes at visibly
  different pacing values before marking the phase complete.

## Phase 7: Local Transcription And Diarization

### Selected local providers

- Default local transcription uses `faster-whisper==1.2.1` with the pinned
  `mobiuslabsgmbh/faster-whisper-large-v3-turbo` runtime conversion of
  `openai/whisper-large-v3-turbo`. Source and runtime revisions are recorded
  separately. The provider is MIT licensed, supports multilingual
  transcription and speech-to-English translation, and is qualified locally
  for English CUDA inference.
- The pinned `Systran/faster-whisper-small.en` provider remains a lighter
  English-only option and rejects unsupported language or translation tasks.
- Editable first-pass speaker segmentation uses the already approved
  `speechbrain/spkrec-ecapa-voxceleb` ECAPA embedding model at a pinned
  revision. The model is Apache-2.0. It clusters voices; it does not identify a
  real person and must not be presented as identity verification.
- `pyannote/speaker-diarization-community-1` is available as an optional,
  disabled-by-default Docker provider. Its gated download requires a Hugging
  Face account, token, and acceptance of user conditions. It runs in an
  isolated NumPy 2/Torch 2.8 sidecar and is not in Full Studio or the native
  installer. It remains `compatible`, not qualified, until real inference and
  listening evidence is recorded. NVIDIA's diarization model was rejected
  because its published model terms are non-commercial.

### Implemented workflow

- Audio Tools accepts common audio/video containers, preserves the source file
  before model loading, and starts one persistent local job at a time.
- Jobs expose queued, running, cancelling, completed, warning, failed, and
  cancelled states with stage text and percentage progress.
- Cancellation stops at a safe chunk boundary. Failed and cancelled jobs can
  retry from the preserved source without asking the user to import it again.
- Results preserve timestamps, word confidence when reported, speaker-cluster
  confidence, unidentified speakers, provider/revision/license provenance,
  and manual corrections.
- If speaker segmentation fails, the transcript completes with an explicit
  warning and unidentified speakers. No hidden second provider runs. The job
  records the selected diarization provider so retry remains explicit.
- Users can correct words, map speaker clusters to readable roles, save those
  edits, and create a new Script Canvas draft. The active script is never
  silently overwritten, and prepared voices are assigned later in Voice
  Workbench.
- Model Manager includes the pinned Whisper Turbo and ECAPA packs in Full
  Studio while keeping Small English available as an optional lightweight pack
  and still allowing first-job download/repair.

### Acceptance evidence

- Focused contracts cover preserved source audio, corrections, long multi-
  speaker results, cancellation, retry, rejected imports, automatic clustering,
  and partial diarization failure.
- The broad frontend and backend suites, real local inference, 2560x1440
  light/dark browser QA, and native model-pack smoke must pass before this phase
  is marked complete.

Completed in the current development tree: pinned local multilingual-capable transcription,
editable two-speaker clustering, preserved source recovery, persisted text and
role corrections, transcript-to-Script-Canvas import, Recent Transcriptions,
real progress/cancellation/retry, broad frontend and backend verification,
Docker health, native CUDA/runtime smoke, and compiled installer staging. The
original phase evidence is recorded in
`docs/testing/runs/2026-07-14-phase-7-local-transcription-diarization.md`; the
Whisper Turbo qualification is recorded in
`docs/testing/runs/2026-07-16-whisper-turbo-qualification.md`.
The optional Community-1 adapter boundary is recorded in
`docs/testing/runs/2026-07-16-pyannote-community-1-adapter.md`.
Clean-machine Windows transcription remains a release gate rather than an
unverified development-tree claim.

## Phase 8: Language Capability Audit And Future Dubbing Research

- Do not present OmniVoice language support as Script Canvas dubbing support.
  OmniVoice creates prepared source voices; IndexTTS2 generates production
  script dialogue and therefore defines the current speech-language ceiling.
- Build a repeatable IndexTTS2 language test matrix covering pronunciation,
  intelligibility, speaker similarity, emotion retention, punctuation, and
  mixed-language text.
- Keep the product English-only until another language passes listening tests
  on multiple voices and hardware profiles.
- Research a future dubbing architecture only after transcription, translation,
  timing, and a multilingual production TTS engine can be validated as one
  end-to-end chain.

Implemented in the current development tree: a typed production-dialogue
engine capability boundary, explicit IndexTTS2 English support, separate
OmniVoice Voice Designer reporting, `production_language` provenance on
generation requests/projects/takes, pre-model rejection of unsupported declared
languages, a model-free runtime capability endpoint, visible Settings status,
a machine-readable validation matrix, and a documented future dubbing chain.
No multilingual production language or dubbing feature has been enabled.

Browser, API, Docker, focused-test, and broad-regression evidence is recorded
in `docs/testing/runs/2026-07-14-phase-8-language-readiness.md`. The architecture
and current boundary are documented in
`docs/product/LANGUAGE_READINESS_AND_DUBBING_ARCHITECTURE.md`. Any future
candidate engine or language still requires commercial, hardware, listening,
and clean-machine validation before it can change the English-only product
claim.

## Phase 9: Provider Engines And User Model Freedom

### Foundation completed

- Separate trusted contracts now cover script AI, dialogue, voice design, SFX,
  music, transcription, and diarization.
- The existing compliance model registry remains the authority for recorded
  licence, redistribution, support, revision, and commercial-review status.
- Generation provenance identifies the engine, adapter family, model, revision,
  and recorded policy status.
- Compatible unregistered LM Studio models are reported as unknown rather than
  being misrepresented as commercially reviewed.

### Script AI hot-swap MVP completed

- Model Manager discovers managed Qwen and connected LM Studio Script AI
  models, with search, readiness, load/unload, and provider/model test actions.
- Users can select a Script AI model for the current project or return to the
  global App Settings default without editing configuration files.
- Project and draft-session saves persist only provider id, base URL, and model;
  credentials are never written into project files.
- Every Script AI production request can carry the project override. The
  backend resolves it per request and preserves provider/model/policy
  provenance without changing global settings or silently falling back.
- Known models display registry-derived licence and commercial-review metadata.
  Compatible unregistered LM Studio models remain available with an explicit
  unverified notice.

### Voice Designer hot-swap MVP completed

- Model Manager keeps OmniVoice as the managed free-beta default and can select
  a compatible user-managed local Voice Designer for the current project.
- The local contract is protocol-checked, loopback-only, credential-free, and
  cannot load arbitrary downloaded Python into the app process.
- Project and draft-session saves persist provider id, service URL, and model
  identifier. Prepared voice generation records the selected provider/model
  provenance and never silently falls back.
- Unknown user models remain usable with an explicit unverified notice, while
  official packs and commercial claims stay governed by the existing
  compliance registry and commercial-build policy.
- Model Manager now separates Script AI, Voice Designer, and Installed views,
  with browse-and-inspect provider selection rather than one stacked settings
  form.

### Required product work

- Extend writable project selection from Script AI and Voice Designer to
  dialogue, SFX, music, transcription, and diarization.
- Add local model discovery/import and connection to user-managed local
  providers without copying model weights into the application repository.
- Extend Model Manager discovery and lifecycle feedback for `Draft to Take
  managed`, `User installed`, and `External local provider` sources across the
  remaining domains.
- Present known licence metadata, source links, and `Unverified licence`
  notices. Acknowledgement records that the notice was shown; it is not a legal
  approval workflow.
- Allow compatible user-selected models to run even when their licence is
  unregistered. Keep official packaging and commercial-support claims gated by
  the compliance registry.
- Add load, unload, download, cancellation, disk-use, RAM/VRAM, and readiness
  feedback without silent provider fallback.
- Add new models through trusted adapter families with capability negotiation;
  never execute arbitrary downloaded Python plugins.
- Extend provider/model selection and provenance preservation from Script AI
  project save/reopen into exports and the remaining provider domains.

### Exit gate

A user can hot-swap between compatible installed models without editing config
files, understands which features each model supports, and can distinguish
Draft to Take-reviewed packs from user-selected models. Official packages still
contain only reviewed redistributable components.

## Verification Discipline

For every phase:

1. Preserve unrelated worktree changes.
2. Add focused contract tests before broad smoke tests.
3. Run backend tests in Docker when the behavior belongs to the Docker runtime.
4. Run native installer smoke checks for packaging changes.
5. Update the user manual, known limitations, installer docs, and release gates
   whenever behavior or support claims change.
6. Record manual GPU/listening/clean-machine checks that automation cannot
   honestly replace.
