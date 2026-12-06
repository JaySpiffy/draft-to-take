# Known Limitations

These are the main limitations still worth documenting in the current Draft to Take build.

## Runtime

- The Docker GPU image is NVIDIA/CUDA-based today.
- GPU-first startup works well, but AMD and Apple GPU paths are not supported by this Docker image.
- The first DeepSpeed-enabled startup can take longer while extensions warm up or compile.
- CPU spikes can still happen while the TTS model is on CUDA because prep, export, waveform, and speaker-analysis helpers do not all run on the GPU.
- Native App Updates requires a verified `draft-to-take-update.json` asset on
  the public release. Until that asset is published, update checks say that no
  verified update manifest is available instead of guessing from an EXE name.
- Native model removal is limited to optional manager-owned model directories.
  The app does not remove required IndexTTS2 checkpoints or arbitrary custom
  model files.
- A full fresh-install, update, repair, uninstall-with-data-preservation, and
  low-disk matrix still needs recording on clean Windows test machines before
  the native path is called production-ready.

## Audio Quality

- Reference clip quality still heavily affects clone fidelity.
- Pacing controls are much better now, but public IndexTTS2 still does not expose fully precise duration control as a normal released feature.
- Automatic quality badges are triage signals, not final human listening decisions.
- `Retry Bad Takes` depends on those badges and missing-audio status, so locked lines and human review still matter for final quality.
- Some recognizable voices can still break up, drift, or sound slightly off when the source clip is noisy, too short, too processed, or not emotionally close to the target line.
- Advanced FX-style finishing is lighter than a dedicated audio editor or a fully loaded v1 mastering chain.
- Qwen emotion detection is a helpful first pass, but it can still overstate emotions without human review. The UI caps each official IndexTTS2 emotion at `0.5` and total vectors at `1.5` to avoid overdriven delivery.
- Pronunciation Dictionary rules are literal text aliases. They do not expose
  IPA, ARPAbet, SSML phonemes, or another phoneme format because IndexTTS2
  compatibility has not been proven. Users should preview and listen after
  spelling a name or abbreviation the way they want it spoken.
- Changing or bypassing a pronunciation rule does not rewrite existing audio.
  The affected line must be regenerated intentionally.
- Performance pacing is applied through audio rate processing rather than exact
  duration synthesis. The public IndexTTS2 runtime does not currently provide a
  frame-accurate target-duration control.
- Performance delivery notes and emphasis phrases are sent to IndexTTS2 only in
  `Text direction` mode. In voice-default or manual-vector modes they remain
  saved take metadata and are not presented as engine-applied controls.
- Pause-before and pause-after are timeline arrangement controls. They do not
  change the internal cadence of words inside one generated clip.

## Timeline

- The timeline editor is real and usable, but it is still not a full DAW.
- Selected-segment waveform preview exists, but full inline waveform lanes and trim handles are still lighter than pro audio tools.
- Dialogue, SFX, and music are separate track types now. Dialogue regeneration shifts later clips when a regenerated take is longer, but complex manual overlaps can still need human checking.
- Dialogue take history is durable and supports A/B comparison, activation,
  rejection/restoration, locking, quality evidence, and explicit deletion.
  Keeping alternatives uses additional disk space. Reject unwanted takes when
  you may reconsider them; permanently delete only when you are sure.

## Workflow

- The LLM can under-shoot long requested episode durations. A recent `10 minute` smoke target produced a complete export of about `4m18s`, so long episodes need chapter/scene chunking and duration checks rather than one giant prompt.
- Continuity across long scripts works best when the assistant is given an explicit story-so-far, cast list, chapter/scene plan, and previous-scene summary before continuing.
- Markdown import is the safest path when you want a hand-authored script with exact scene structure, manual emotions, SFX cues, and music cues.
- Script Canvas treats every `Label: text` row as a voice-role line. Long prose before a colon can still import as an accidental speaker label; import now warns about likely narration labels, but users should still rewrite those rows under `Narrator:` or another chosen role before generation.
- Script Canvas autosave preserves the current project state, but it is still a browser-driven workflow. If an old draft appears after a UI rebuild, hard refresh before assuming backend data is wrong.
- Timeline source jumps depend on Script Canvas-created source metadata. Older timeline projects may load and play normally without being able to jump back to the exact chapter/scene/line.
- Seed export/reporting exists, but seed replay/import is still less polished than the rest of the workflow.
- During active development, frontend bundle updates can still require a hard refresh in an already-open browser tab.

## Transcription And Speaker Segmentation

- Local transcription defaults to the pinned Whisper Large v3 Turbo runtime
  conversion. English CUDA inference is qualified. Automatic language
  detection, multilingual transcription, and speech-to-English translation
  are implemented, but quality has not yet been validated language by language.
  Transcription is separate from IndexTTS2 production dialogue and does not
  make Script Canvas generation multilingual.
- Faster Whisper Small English remains available as a lighter explicit option;
  it does not accept non-English source language or translation tasks.
- Automatic speaker segmentation is an editable ECAPA voice-embedding baseline.
  It can merge similar voices or split one voice when speech is short, noisy,
  overlapping, reverberant, or recorded through different microphones.
- Speaker labels are anonymous clusters, not real-person identification. Review
  unidentified and low-confidence rows before creating a draft.
- A failed speaker-segmentation pass keeps the transcript and reports a warning.
  There is no hidden provider fallback.
- pyannote Community-1 is an optional Docker-only provider, disabled by
  default. First use requires accepted upstream access conditions and
  `HF_TOKEN`. Its adapter is implemented but real-model quality, speed, and
  memory are not yet qualified, so it is not included in Full Studio or the
  native Windows installer.
- Community-1 labels are anonymous and expose no speaker confidence or identity
  claim. Draft to Take maps its exclusive turns to transcript segments and
  leaves unmatched speech unidentified for human review.
- Very long files need enough local storage for the preserved source, job JSON,
  and model cache. Only one transcription job runs at a time so GPU memory and
  status remain predictable.

## UI Surface

- The Script Canvas tool rail focuses on working Edit, Chapters, Voices, and production controls. Files and cleanup tools should return only when they have production behavior.
- Voices, Voice Workbench, Speaker Prep, and SFX Studio are real workflow pieces, but they are still evolving visually and should be smoke-tested after layout changes at `1920x1080`, `2560x1440`, and laptop widths.
- The optional SFX/ambience/music path is young. MOSS-SoundEffect v2.0 and ACE-Step 1.5 can produce useful beds and cues, but model output still needs audition/regeneration before claiming production quality.

## Future Research

- Production Script Canvas, audiobook, speech, and timeline dialogue is
  English-only through IndexTTS2. OmniVoice remains the prepared synthetic
  Voice Designer and does not expand production language support.
- The API validates the declared `production_language`; it does not detect the
  language of arbitrary script text. Foreign names and mixed-language text need
  human listening and may need Pronunciation Dictionary rules.
- Future dubbing is disabled and research-only. No second production language
  will be exposed until every row in
  `compliance/language-capability-matrix.json` passes with recorded evidence.
- SFX/ambience/music generation is now integrated as an optional sidecar, but model selection, prompt templates, and quality judging still need more real listening evidence before strong quality claims.
- Qwen2-Audio was considered for audio judging, but SpeechBrain/CAMPPlus plus deterministic audio checks remain the practical quality-review path today.
