# API Summary

This is the current high-level API summary for the Docker-first Draft to Take app.

For the exact live schema, use:

- Swagger UI: [http://localhost:8001/docs](http://localhost:8001/docs)
- ReDoc: [http://localhost:8001/redoc](http://localhost:8001/redoc)
- Health: [http://localhost:8001/health](http://localhost:8001/health)

## Base URL

```text
http://localhost:8001
```

Most app routes live under `/api/...`.

## Main Route Groups

### Health

- `GET /health`
- `GET /api/health`

### Speakers

- `GET /api/speakers/`
- `POST /api/speakers/upload`
- `GET /api/speakers/{speaker_name}`
- `GET /api/speakers/{speaker_name}/audio`
- `PUT /api/speakers/{speaker_name}/character-profile`
- `DELETE /api/speakers/{speaker_name}`
- `POST /api/speakers/{speaker_name}/validate`
- `GET /api/speakers/statistics/overview`
- `POST /api/speakers/search`
- `POST /api/speakers/batch-validate`
- `POST /api/speakers/{speaker_name}/copy-to-source-clips`
- `POST /api/speakers/refresh-database`

The speaker-level `character-profile` route is compatibility metadata. The current Script Canvas cast path uses the character endpoints below.

### Characters

- `GET /api/characters/`
- `GET /api/characters/synthetic-voice/status`
- `POST /api/characters/synthetic-voice`
- `POST /api/characters/synthetic-voice/speaker`
- `POST /api/characters/synthetic-voice/unload`
- `POST /api/characters/`
- `PUT /api/characters/{profile_id}`
- `DELETE /api/characters/{profile_id}`

Character profiles live in `shared/data/character_profiles.json`. Each profile must link to an existing prepared WAV in `shared/audio/speakers`, then supplies the Script Canvas LLM harness with exact script label, role aliases, speaking style, rhythm, role notes, example lines, comedy function, emotional range, relationship notes, and scene role.

The synthetic voice endpoints are Voice Designer adapters for creating reusable prepared WAVs. `POST /api/characters/synthetic-voice/speaker` generates a prepared WAV into `shared/audio/speakers`; the voice can then be assigned to readable Script Canvas roles. `POST /api/characters/synthetic-voice` is retained as a compatibility route that generates a WAV and creates a linked character in one request. Voice Designer selection is separate from the production Dialogue engine used by Script Canvas and timelines.

The synthetic voice routes accept voice-design controls:

- `voice_prompt`: comma-separated speaker attributes such as `female, young adult, high pitch, british accent`.
- `language`: `Auto` by default.
- `num_step`: `32` default, range `4` to `64`.
- `guidance_scale`: `2.0` default, range `0` to `4`.
- `denoise`, `preprocess_prompt`, `postprocess_output`: enabled by default.
- `speed`: `1.0` default, range `0.5` to `1.5`.
- `duration`: optional fixed seconds; when set, it overrides speed.

### SFX And Music Assets

- `GET /api/sfx/`
- `GET /api/sfx/?category=sfx`
- `GET /api/sfx/?category=ambience`
- `GET /api/sfx/?category=music`
- `GET /api/sfx/status`
- `POST /api/sfx/generate`
- `POST /api/sfx/generate-batch`
- `POST /api/sfx/unload`
- `GET /api/sfx/audio/{category}/{filename}`
- `DELETE /api/sfx/{category}/{filename}`

These routes use MOSS-SoundEffect v2.0 for `sfx` and `ambience`, and ACE-Step
1.5 for `music`. The backend routes each category to its isolated worker and
combines mixed batch results behind the same API. There is no procedural or
legacy fallback. User-owned assets can also be imported into
`shared/audio/sfx`, `shared/audio/ambience`, or `shared/audio/music`.

`POST /api/sfx/generate` accepts:

- `prompt`: human-readable SFX, ambience, or music prompt.
- `category`: `sfx`, `ambience`, or `music`.
- `duration`: seconds, up to `30`.
- `take_count`: `1` to `6`.
- `output_name`: optional filename stem.
- `keep_model_loaded`: optional warm-model override.

`POST /api/sfx/generate-batch` accepts multiple generation items. Script Canvas
uses it after dialogue generation; the backend sends SFX/ambience items to MOSS
and music items to ACE-Step in warm category batches.

`DELETE /api/sfx/{category}/{filename}` removes a generated/imported SFX, ambience, or music asset and its sidecar metadata. The route is used by the SFX Studio library and accepts `category` values of `sfx`, `ambience`, or `music`.

### Speaker Prep

- `GET /api/speakers-tools/list-source-clips`
- `GET /api/speakers-tools/source-clip-diagnostics/{filename}`
- `GET /api/speakers-tools/quality-report/{filename}`
- `POST /api/speakers-tools/upload-source-clip`
- `POST /api/speakers-tools/prepare-source-clip`
- `POST /api/speakers-tools/extract-audio`
- `POST /api/speakers-tools/upload-video`
- `POST /api/speakers-tools/trim-audio`
- `POST /api/speakers-tools/batch-process`
- `GET /api/speakers-tools/refresh-lists`
- `GET /api/speakers-tools/check-audio-quality/{filename}`
- `POST /api/speakers-tools/detect-robotic/{filename}`

`quality-report` is used by Script Canvas and timeline review to classify generated takes as `pass`, `review`, or `regenerate`. It is a triage signal for line review, not a final human listening decision.

### Provider And Engine Inventory

- `GET /api/providers/`
- `GET /api/providers/{engine_id}`
- `GET /api/providers/{engine_id}/model-compatibility?model_id=...`

These read-only routes merge the trusted adapter descriptors with the existing
model/commercial registry. Compatibility reports whether a trusted protocol can
carry a model; it does not grant commercial permission. Unregistered flexible
models remain commercially unknown but may run when the adapter reports them
compatible. That notice governs Draft to Take claims and packaging rather than
acting as a user-runtime whitelist. Fixed built-in adapters reject unknown model
IDs where their model-specific request/conditioning contract cannot carry them.

### Script Assistant

- `GET /api/script-assistant/provider-presets`
- `GET /api/script-assistant/settings`
- `PUT /api/script-assistant/settings`
- `POST /api/script-assistant/test-provider`
- `POST /api/script-assistant/models`
- `POST /api/script-assistant/load-model`
- `POST /api/script-assistant/unload-model`
- `POST /api/script-assistant/generate`
- `POST /api/script-assistant/outline`
- `POST /api/script-assistant/rewrite-selection`

These routes power optional Script Canvas model helpers such as emotion detection, validation, and advanced writing support. The visible AI Thread is experimental and only uses these routes when explicitly enabled in Settings. The managed Draft to Take Local Qwen provider is the expected local default; LM Studio remains available as an external local provider.

### Conversation Generation And Compatibility

- `GET /api/conversation/dialogue-providers`
- `POST /api/conversation/dialogue-provider/test`
- `POST /api/conversation/generate-single`
- `POST /api/conversation/parse-script`
- `POST /api/conversation/generate`
- `GET /api/conversation/status/{conversation_id}`
- `POST /api/conversation/stop/{conversation_id}`
- `DELETE /api/conversation/{conversation_id}`
- `GET /api/conversation/list`
- `GET /api/conversation/results/{conversation_id}`
- `GET /api/conversation/results/{conversation_id}/line/{line_index}/version/{version_index}/download`
- `POST /api/conversation/results/{conversation_id}/line/{line_number}/select-version`
- `POST /api/conversation/results/{conversation_id}/line/{line_number}/regenerate`
- `GET /api/conversation/results/{conversation_id}/line/{line_index}/regenerate/status`
- `POST /api/conversation/results/{conversation_id}/concatenate`
- `GET /api/conversation/results/{conversation_id}/download`
- `GET /api/conversation/assets/audio/{filename}`
- `GET /api/conversation/emotion-methods`
- `GET /api/conversation/default-parameters`

These routes still power lower-level generation, parsing, line assets, and compatibility behavior used by Script Canvas and saved projects. Dialogue provider discovery and testing cover the managed IndexTTS2 default and a user-managed loopback service implementing `draft-dialogue-v1`. The old Conversation Workflow / Conversation Results frontend screens are no longer part of normal startup.

### Saved Projects

- `GET /api/conversation/projects`
- `GET /api/conversation/projects/{save_name}`
- `POST /api/conversation/projects/save`
- `DELETE /api/conversation/projects/{save_name}`

Project saves are the compatibility layer between old project files and the current Script Canvas state model. New UI work should treat these as neutral project saves, not as a legacy workflow-only feature.

### Pronunciation Dictionaries

- `GET /api/pronunciations/global`
- `PUT /api/pronunciations/global`
- `POST /api/pronunciations/preview`
- `PUT /api/timeline/{project_id}/pronunciations`

Rules contain `source`, `replacement`, `case_sensitive`, `whole_word`, and
`enabled`. Project rules override global rules with the same case-insensitive
source. Substitution is deterministic, longest-match-first, and non-cascading.
The API returns both `visible_text` and `spoken_text`; only `spoken_text` is sent
to IndexTTS2. Timeline dialogue segments persist `pronunciation_enabled`,
`spoken_text`, and `pronunciation_matches` so the generated take remains
auditable without rewriting the authored segment text.

### Audio Processing

- `POST /api/audio-process/similarity-analysis`
- `POST /api/audio-process/batch-similarity`
- `POST /api/audio-process/robotic-detection/{filename}`

### Local Transcription

- `GET /api/transcription/capabilities`
- `POST /api/transcription/jobs`
- `GET /api/transcription/jobs/{job_id}`
- `POST /api/transcription/jobs/{job_id}/cancel`
- `POST /api/transcription/jobs/{job_id}/retry`
- `GET /api/transcription/jobs/{job_id}/result`
- `PATCH /api/transcription/jobs/{job_id}/result`
- `POST /api/transcription/jobs/{job_id}/script-draft`
- `GET /api/transcription/jobs/{job_id}/source`

`POST /jobs` is multipart form data with `file`, `diarize`, optional
`speaker_count` from 1 to 8, and `device` (`auto`, `cpu`, or `cuda`). The source
is copied into the persistent job directory before inference starts. Jobs can
finish as `completed_with_warnings` when transcription succeeds but speaker
segmentation does not. In that state segments remain editable and are marked
`unidentified`; the service does not silently switch providers.

The result records timestamps, confidence when the provider reports it,
speaker-cluster evidence, manual corrections, readable role mappings, and exact
provider/model revision/license provenance. `script-draft` returns text for a
new Script Canvas draft and never mutates the current project.
- `GET /api/audio-process/audio-quality/{filename}`
- `POST /api/audio-process/compare-versions`
- `POST /api/audio-process/trim`
- `GET /api/audio-process/model-status`

### Files

- `POST /api/files/upload`
- `GET /api/files/download/{category}/{filename}`
- `GET /api/files/list/{category}`
- `DELETE /api/files/{category}/{filename}`
- `GET /api/files/categories`
- `POST /api/files/cleanup/{category}`
- `GET /api/files/storage-info`
- `POST /api/files/move-file`
- `POST /api/files/copy-file`

### Visual Assets

- `GET /api/visuals/providers`
- `POST /api/visuals/models`
- `POST /api/visuals/test`
- `POST /api/visuals/generate`
- `GET /api/visuals/assets`
- `POST /api/visuals/assets/import`
- `GET /api/visuals/assets/{kind}/{filename}`
- `GET /api/visuals/video/providers`
- `POST /api/visuals/video/models`
- `POST /api/visuals/video/test`
- `POST /api/visuals/video/generate`
- `POST /api/visuals/video/interrupt`
- `GET /api/visuals/video/assets`
- `GET /api/visuals/video/assets/{filename}`

The reviewed still-image provider creates images and the separate experimental
video provider animates one managed still through the trusted LTX-Video 0.9.5
ComfyUI profile. Imported image files are validated and copied into managed
shared storage. Visual Storyboard can place generated/imported images or
generated video assets as visual timeline segments. Deterministic camera motion
applies to stills; video assets render their real frames during export.

### Timeline

- `POST /api/timeline/create/{conversation_id}`
- `GET /api/timeline/list`
- `POST /api/timeline/create`
- `GET /api/timeline/{project_id}`
- `POST /api/timeline/{project_id}/restore-snapshot`
- `GET /api/timeline/{project_id}/production-studio`
- `PUT /api/timeline/{project_id}/production-studio`
- `PUT /api/timeline/{project_id}/dialogue-engine`
- `PUT /api/timeline/{project_id}/pronunciations`
- `GET /api/timeline/{project_id}/performance-direction`
- `PUT /api/timeline/{project_id}/performance-direction`
- `DELETE /api/timeline/{project_id}`
- `POST /api/timeline/{project_id}/tracks`
- `POST /api/timeline/{project_id}/tracks/{track_id}/segments`
- `POST /api/timeline/{project_id}/align-sound-cues`
- `PUT /api/timeline/{project_id}/tracks/{track_id}/segments/{segment_id}`
- `POST /api/timeline/{project_id}/tracks/{track_id}/segments/bulk-timing`
- `PUT /api/timeline/{project_id}/tracks/{track_id}/segments/{segment_id}/properties`
- `POST /api/timeline/{project_id}/tracks/{track_id}/segments/{segment_id}/split`
- `DELETE /api/timeline/{project_id}/tracks/{track_id}/segments/{segment_id}`
- `PUT /api/timeline/{project_id}/tracks/{source_track_id}/segments/{segment_id}/move`
- `PUT /api/timeline/{project_id}/tracks/{track_id}/mute`
- `PUT /api/timeline/{project_id}/tracks/{track_id}/solo`
- `PUT /api/timeline/{project_id}/tracks/{track_id}/volume`
- `POST /api/timeline/{project_id}/tracks/{track_id}/segments/{segment_id}/generate`
- `PUT /api/timeline/{project_id}/tracks/{track_id}/segments/{segment_id}/takes/{take_id}/activate`
- `PUT /api/timeline/{project_id}/tracks/{track_id}/segments/{segment_id}/takes/{take_id}/rejected`
- `PUT /api/timeline/{project_id}/tracks/{track_id}/segments/{segment_id}/takes/{take_id}/locked`
- `PUT /api/timeline/{project_id}/tracks/{track_id}/segments/{segment_id}/takes/{take_id}/quality`
- `DELETE /api/timeline/{project_id}/tracks/{track_id}/segments/{segment_id}/takes/{take_id}`
- `GET /api/timeline/{project_id}/assets/audio/{filename}`
- `GET /api/timeline/{project_id}/tracks/{track_id}/segments/{segment_id}/waveform`
- `POST /api/timeline/{project_id}/export`
- `GET /api/timeline/{project_id}/export/download`
- `POST /api/timeline/{project_id}/video-export`
- `GET /api/timeline/{project_id}/video-export/download`

Timeline segments can be dialogue, SFX, ambience, music, or visual. Dialogue generation uses the project's `dialogue_engine_selection`; IndexTTS2 remains the managed default, while a compatible local engine must implement `draft-dialogue-v1` and advertise the conditioning capabilities required by each request. Sound-design segments attach existing generated assets when `asset_filename` and `asset_category` are present. Ambience segments can occupy a full scene while looping a shorter generated bed during export. Visual segments refer only to validated generated/imported image or generated-video filenames, record `visual_media_type`, and keep motion, framing, fade, timing, and provenance. Video export renders still motion or real video frames at 1920 x 1080 and combines the arrangement with the same authoritative timeline audio mix. `align-sound-cues` can use Whisper alignment, with a ratio fallback, to place Script Canvas sound markers closer to the spoken words after dialogue audio exists.

Every timeline project also embeds a versioned `production_studio` object. Its
typed records keep reusable actors, locations, wardrobe, props, vehicles,
objects, styles, reference packs, readable-role casting, shot plans, immutable
visual takes, continuity evidence, and visual-bible defaults with the same
authoritative project. `GET` returns the complete production state and `PUT`
replaces it only after duplicate IDs, dangling references, non-actor casting,
approved-take links, and managed filenames pass validation. Snapshot restore and
normal project save/load include this state; no second visual-project database is
created.

Each successful dialogue generation appends a durable take containing its own
take ID, immutable audio filename, seed, voice, spoken text, pronunciation
evidence, emotion controls, generation settings, and quality report. Activating,
rejecting/restoring, locking/unlocking, and recording quality are metadata-only
operations and never call IndexTTS2. Permanent deletion is separate from
reversible rejection: locked/final takes and the only usable active take cannot
be deleted, and an unreferenced generated WAV is removed only from Draft to
Take-managed output storage.

Performance direction uses a project -> scene -> line inheritance chain. The
`PUT .../performance-direction` body contains `scope`, `direction`, and the
required target IDs for scene or line scope. A user-authored direction is stored
with `source=user` and `authoritative=true`; Qwen direction cannot replace its
emotion fields. Dialogue generation resolves the effective direction, sends
`delivery_rate` and the IndexTTS2 emotion channel separately from authored
segment text, and stores that effective direction in the resulting durable take.
Pause fields are persisted for arrangement evidence but remain timeline spacing
controls rather than TTS-engine parameters.

### Emotion

- `POST /api/emotion-detection/detect`
- `GET /api/emotion-detection/emotions`
- `POST /api/emotion-timeline/segments/{segment_id}/keyframes`
- `PUT /api/emotion-timeline/keyframes/{keyframe_id}`
- `DELETE /api/emotion-timeline/keyframes/{keyframe_id}`
- `GET /api/emotion-timeline/segments/{segment_id}/keyframes`
- `POST /api/emotion-timeline/segments/{segment_id}/preview`
- `GET /api/emotion-timeline/segments/{segment_id}/timeline`
- `PUT /api/emotion-timeline/segments/{segment_id}/settings`
- `GET /api/emotion-timeline/segments/{segment_id}/emotion-at-time`
- `POST /api/emotion-timeline/segments/calculate-transition`

The Script Canvas path uses Qwen-backed text emotion detection to produce the official IndexTTS2 vector order: `joy`, `anger`, `sadness`, `fear`, `disgust`, `low_mood`, `surprise`, `calm`. The UI and import parser clamp each emotion to `0.5` and the total vector budget to `1.5`.

### Runtime

- `GET /api/runtime/tts`
- `GET /api/runtime/language-capabilities`
- `POST /api/runtime/tts/load`
- `POST /api/runtime/tts/unload`
- `GET /api/runtime/model-packs`
- `POST /api/runtime/model-packs/install`
- `POST /api/runtime/model-packs/remove`
- `GET /api/runtime/model-packs/jobs/{job_id}`
- `POST /api/runtime/model-packs/jobs/{job_id}/cancel`
- `GET /api/runtime/updates`
- `POST /api/runtime/updates/check`
- `POST /api/runtime/updates/download`
- `GET /api/runtime/updates/jobs/{job_id}`
- `POST /api/runtime/updates/jobs/{job_id}/cancel`
- `POST /api/runtime/updates/jobs/{job_id}/install`

The app can keep the TTS runtime lazy-loaded and let the UI request load/unload explicitly. Model-pack and updater mutation endpoints are available only in the native Windows runtime. Pack IDs come from the installed allowlisted manifest. Update installation is gated by the installed HTTPS channel plus exact installer size and SHA-256 verification.

`language-capabilities` is a model-free product contract. It reports IndexTTS2
as the English-only production dialogue engine, OmniVoice as the separate
prepared-voice designer, the disabled future-dubbing state, and the required
validation dimensions. Production TTS, conversation, and timeline-create
requests accept `production_language`, default it to `en`, and reject any
unsupported declared language before production model loading. This field is a
declaration and provenance value; the API does not claim automatic script
language detection.

## Runtime Notes

- This API is meant to run through Docker Compose, not a host-managed Python setup.
- The backend model path defaults to `shared/models/checkpoints`.
- The health payload reports the actual runtime device and whether DeepSpeed is active.
- CPU usage can still appear while the TTS runtime is on CUDA because audio prep, ffmpeg/pydub work, waveform/export tasks, and speaker-analysis helpers can run on CPU.
- Use the frontend at [http://localhost:3000](http://localhost:3000) for the full Script Canvas workflow unless you are integrating the API directly.
- The frontend proxies `/api`, so another computer on the same LAN normally only needs access to the frontend port.

## Focused Maintenance Commands

```powershell
# Backend only
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml up -d --build backend

# View logs
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml logs -f backend

# Run a focused backend contract test
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml exec backend python3 -m pytest -q tests/backend/test_line_emotion_contract.py
```

## Note On Older Docs

Older long-form API notes have been moved to the archive because they drifted from the current route structure and runtime defaults.
