# Local Production Studio Plan

Status: active private-source implementation plan

Last updated: 2026-09-07

Current handoff: [AGENT_HANDOVER_2026-09-07.md](AGENT_HANDOVER_2026-09-07.md).
Phase 9 has a technical export, not creative acceptance. Earlier phase test
counts below are dated evidence, not tests rerun for this documentation update.

## Objective

Turn Draft to Take into one coherent local production environment:

`Script -> Cast & World -> Voices -> Shot Plan -> Generate -> Edit Timeline -> Review -> Export`

The finished product must keep reusable visual actors, locations, wardrobe,
props, vehicles, styles, generated takes, and continuity evidence with the same
saved project that already owns dialogue, SFX, ambience, music, visuals, and
timeline history.

This is not a second application beside Script Canvas. Visual production must
land in the existing selected-line inspector and authoritative timeline. The
current Visual Storyboard modal is temporary scaffolding and will be removed
after the integrated path is complete.

## Non-Negotiable Decisions

1. `TimelineProject` is the authoritative production record.
   A versioned `production_studio` object is embedded in the existing project
   JSON so save/load, snapshot restore, and undo include the whole film state.
2. Do not create another database or provider registry.
   Model and licence authority remains in `compliance/model-registry.json` and
   `compliance/commercial-build-policy.json`.
3. Voice identity and visual identity are independent.
   A readable role such as `Ishmael` may map to one prepared voice and one
   visual actor without turning every object into a character.
4. Actors, locations, wardrobe, props, vehicles, and significant objects are
   typed production elements. A ship such as the Pequod is an `object` or
   `vehicle`, never an actor.
5. Generated media is take-based and immutable.
   Retrying creates another take. Approving a take updates the approved take id
   and does not overwrite or delete previous media.
6. Continuity checks advise; people decide.
   Automated checks can flag drift but cannot silently replace, delete, or lock
   media.
7. Generated footage is never looped or frozen to fill a timeline slot.
   Longer scenes use additional planned shots or a qualified extension model.
8. The public launcher remains untouched during this plan.

## Phase 1: Production Domain Contracts

Add the following Pydantic contracts to `backend/api/models.py` and persist them
through `TimelineService`:

### `ProductionElement`

- `element_id`
- `element_type`: `actor`, `location`, `prop`, `vehicle`, `object`, `wardrobe`,
  or `style`
- `name`, `aliases`, `description`
- structured `traits` and `colours`
- `reference_pack_id`
- `revision`, `approved`, and `locked`
- ownership and source provenance

### `ReferencePack` and `VisualReference`

- stable pack and reference ids
- trusted asset kind and filename, never an arbitrary filesystem path
- content hash
- view label such as front, profile, full body, deck, hull, or location wide
- approval and lock state
- ownership, source, and generation provenance

### `RoleCasting`

- normalized readable `role_label`
- optional `voice_filename`
- optional `visual_actor_id`
- independent voice and visual assignment provenance

### `ShotPlan`

- stable shot id and script chapter/scene/line links
- start and duration hints
- actor role assignments
- location, wardrobe, prop, vehicle, object, and style element ids
- framing, camera movement, action, prompt, and negative prompt
- selected provider/model information
- take ids, approved take id, lock state, and continuity status

### `VisualTake`

- immutable take id and asset filename
- media type, duration, source-frame/reference hashes
- provider/model/revision/licence provenance
- prompt, negative prompt, seed, and generation settings
- created time and human review state

### `ContinuityReview`

- review id, shot/take id, and compared element/reference ids
- face/body, wardrobe/colour, object, location, style, and adjacent-shot scores
- overall score, typed findings, status, and reviewer decision

### `ProductionStudioState`

- `schema_version`
- typed collections for all records above
- project-level visual bible defaults: aspect ratio, palette, lighting, camera
  language, style element, and negative prompt
- migration notes and updated time

Phase 1 exposes a bounded project-scoped GET/PUT contract under the existing
timeline router. Validation must reject duplicate ids, dangling references,
non-actor visual casting targets, missing approved take references, and unsafe
filenames. Existing projects receive an empty version-1 state automatically.

## Phase 2: Cast & World

Status: implemented and privately verified on 2026-07-22.

Build a compact project tool using the current library pattern:

- searchable row/list browser for all production elements;
- type filters for actors, locations, wardrobe, props/vehicles/objects, styles;
- one inspector for description, traits, colours, ownership, versions, and
  references;
- reference-pack management with view labels and approval/lock controls;
- role casting that shows voice assignment and visual actor assignment as
  separate fields;
- useful empty state that points to the first missing role or reference.

Do not use a card wall, landing-page hero, nested cards, or a blocking modal.
Use the dedicated `Cast & World` project workspace: a compact element browser,
bounded work surface, and inspector that remain usable with large libraries.

Implemented evidence:

- project-scoped element, reference-pack, visual-bible, and role-casting CRUD;
- separate prepared-voice and visual-actor assignments for readable script roles;
- trusted image references with content hashes, ownership declarations, approval,
  and lock controls;
- searchable and type-filtered bounded lists with independent workspace scrolling;
- persistence verified through a project reload and backend contract inspection;
- frontend contract, syntax (`130` modules), complete frontend unit (`21`
  suites), complete backend (`428` tests), Docker health, commercial-policy,
  private-asset, dark/light, and 1440p UI checks.

## Phase 3: Script Canvas And Timeline Integration

Status: implemented and privately verified on 2026-07-22.

- Add `Audio | Visual | SFX` modes to the existing selected-line inspector.
- Let the Visual mode assign actor roles, location, wardrobe, objects, framing,
  action, motion, and shot duration.
- Add `Plan Visuals` beside the existing scene/timeline actions.
- Create shot placeholders aligned to authoritative dialogue timing.
- Use a normal visual track with the same select, drag, trim, split, delete,
  lock, undo, and redo behavior as other timeline clips.
- Link to the Cast & World project workspace only when a reference or assignment
  is needed; do not interrupt Script Canvas with a blocking modal or drawer.
- Remove links that require the Visual Storyboard modal once equivalent inline
  behavior is verified.

Implemented evidence:

- the selected dialogue-line inspector now exposes persistent `Audio | Visual |
  SFX` modes without replacing the existing audio controls;
- Visual mode writes project-scoped shot plans with actor, location, wardrobe,
  prop/object, framing, movement, duration, action, prompt, and negative-prompt
  intent;
- `Plan Visuals` can create shot plans for an active scene in bulk, while a
  single line can be planned or revised in place;
- every planned shot creates or updates an explicit visual placeholder aligned
  to authoritative dialogue timing and linked by shot-plan and source-segment
  provenance;
- placeholders use the normal visual track and show `Needs media` instead of a
  broken preview; double-clicking one returns to its source shot plan;
- video export fails closed with a clear missing-media error until a planned
  placeholder is resolved to a generated or imported visual take;
- project reload preserved the shot plan and placeholder at 2560 x 1440 and
  1440 x 900 with no horizontal overflow or browser warnings;
- frontend syntax (`132` modules), complete frontend unit (`22` suites),
  complete backend (`433` tests), Docker health, commercial-policy, and
  private-asset checks passed.

## Phase 4: Consistent Storyboard Stills

Completed privately on 2026-07-22. Qwen-Image-Edit-2511 is now a qualified but
experimental multi-reference storyboard provider. The trusted backend profile
accepts one to three approved managed references, verifies their hashes, builds
the reviewed core-node ComfyUI graph internally, and records model, runtime,
prompt, settings, reference, and output provenance. Script Canvas creates
immutable visual takes, supports approve/reject and shot locking, and resolves
the existing visual placeholder only through the exact approved take. Export
fails closed if a planned shot has no approved take or if its timeline media no
longer matches that take.

A real 1344 x 768 three-reference run completed on the RTX 5070 Ti 16 GB in
544.55 seconds and preserved the reviewed actor, transmitter design language,
coastal station, storm, and project palette in one coherent frame. Human review
remains authoritative because equipment and scene geometry can still be
re-composed. Evidence:
`docs/testing/runs/2026-07-22-qwen-image-edit-2511-live-verification.md`.

## Phase 5: Generated Video Takes

Status: implemented and privately verified on 2026-07-22.

- Wan2.2 TI2V 5B remains the reviewed general-quality provider; LTX-Video 2B
  remains an explicitly labelled fast-preview profile.
- Motion generation accepts only an approved storyboard image from the same
  shot, or an explicitly confirmed user-owned imported image.
- Every motion take persists its source take, source/output hashes, inherited
  references, provider/model/revision, settings, seed, duration, and licence
  provenance in the project production state.
- Script Canvas reviews image and motion takes together with inline A/B compare,
  approve, reject, retry, lock, and exact replace-on-timeline actions.
- The approved storyboard remains reusable after a derived video is approved;
  the selected motion take becomes the exact media used by the existing visual
  timeline segment.
- Duration rules are provider-specific. Wan blocks shots longer than 5 seconds
  with a split/shorten instruction; LTX permits previews up to 8 seconds and
  exposes its storyboard-adherence control.
- Generated video is never looped or held to cover a longer shot, and export
  continues to fail closed when media is shorter than its timeline assignment.

Verification evidence:

- focused backend production-motion and graph-contract tests: `15 passed`;
- complete rebuilt-container backend suite: `447 passed`;
- frontend visual-planning contract, syntax (`132` modules), and complete unit
  suite (`22` suites) passed;
- rebuilt Docker backend/frontend remained healthy and exposed the project-aware
  motion endpoint in OpenAPI;
- real-browser QA passed at 2560 x 1440 and 1440 x 900 in light and dark modes,
  with no horizontal overflow or console errors;
- browser approval persisted the motion take as the shot's approved take and
  updated the exact visual placeholder to the generated MP4 while retaining the
  storyboard image as an approved source;
- detailed evidence is in
  `docs/testing/runs/2026-07-22-production-motion-takes.md`.

## Phase 6: Continuity Review

Status: implemented and privately verified on 2026-07-22.

The project now stores typed, traceable continuity reviews for:

- actor appearance;
- wardrobe and palette;
- object silhouette and distinguishing features;
- location appearance;
- project style;
- adjacent-shot continuity.

The model-independent `reference-evidence-v1` contract records approved
references, nearby approved takes, missing coverage, provenance, and targeted
regeneration guidance without claiming that a model ran. The qualified local
`dinov2-visual-similarity-v1` scorer uses the pinned Apache-2.0 DINOv2 Base
revision to compare approved images and representative first/middle/last video
frames. It records category scores, minimum-frame scores, conservative review
thresholds, content hashes, reference ids, compared take ids, device, and
runtime provenance. The model is downloaded to the shared Hugging Face cache
on first use and released after each check.

Script Canvas presents this evidence beside the approved take, requires an
editor note for regeneration or override decisions, and persists the human
decision through project reload. Scores are evidence, not truth: DINOv2 is not
presented as face recognition, biometric identity verification, object
detection, segmentation, or automatic take approval. It never approves,
rejects, replaces, or deletes a take.

Verification evidence:

- focused backend continuity and production graph tests: `12 passed`;
- complete rebuilt-container backend suite: `451 passed`;
- frontend syntax (`132` modules) and complete unit suite (`22` suites) passed;
- real local DINOv2 image and three-frame video checks ran on CUDA on the RTX
  5070 Ti 16 GB, with the scorer unloading after each request;
- real-browser QA passed the loading state, required-note gate, persisted
  regeneration decision, project reload, 2560 x 1440 light mode, 1440 x 900
  dark mode, and zero console warnings/errors;
- detailed evidence is in
  `docs/testing/runs/2026-07-22-production-continuity-review.md`.

## Phase 7: Performance Providers

Research Wan2.2 Animate behind a separate capability contract for reference
character plus motion/pose input. It remains unselectable until licensing,
dependencies, provenance, listening/viewing quality, and RTX 5070 Ti 16 GB
runtime are measured. HunyuanVideo models are not Draft to Take defaults because
their current licence excludes the UK.

Contract/catalogue checkpoint (2026-07-22):

- `wan2.2-animate-14b` is pinned to its official Apache-2.0 repository revision
  and recorded as catalogue-only, not installed, qualified, or selectable;
- a dedicated performance-video profile distinguishes animation from character
  replacement and records their exact required conditioning artifacts;
- raw performer video is never treated as generation-ready: pose/face controls
  are required, and replacement also requires background/mask controls;
- reference-image rights, performance-video rights, and likeness/performance
  consent are mandatory contract inputs;
- text prompting, native audio, arbitrary workflow JSON, automatic custom-node
  installation, and unverified LoRAs are explicitly unsupported;
- the official pinned repository is over 72 GB and no 16 GB runtime claim is
  recorded, so no files were downloaded and no runtime adapter was enabled.

Phase 7 remains in progress until the measured gates in
`docs/testing/runs/2026-07-22-wan22-animate-provider-qualification.md` pass on
the RTX 5070 Ti 16 GB workstation.

## Phase 8: Professional Editing

Use the existing timeline history and command registry for visual operations:

- split, join, add, delete, duplicate, trim, move, ripple, and gap control;
- transitions, fades, transforms, crop, framing, titles, and captions;
- audio/video synchronization and visual take comparison;
- keyboard editing and the same interaction behavior in embedded/full timeline;
- final film export with dialogue, SFX, ambience, music, and captions.

Editing command checkpoint (2026-07-22):

- timeline clips can now be duplicated atomically without regenerating media;
- dialogue duplicates are inserted after the source clip and ripple later
  dialogue just enough to avoid an overlap, while visual and sound-bed clips
  retain normal overlay behavior;
- copied take history and media provenance are preserved with fresh IDs, while
  Script Canvas line/marker links are cleared so the copy cannot masquerade as
  the original authored line;
- `Duplicate` and `Join Next` now use the shared command registry across the
  selected-clip panels, context menu, and keyboard (`Ctrl+D` and `J`);
- duplicate operations participate in authoritative snapshot undo/redo, and
  the backend restores the exact pre-edit arrangement;
- the 2560 x 1440 Script Canvas timeline smoke covered visible controls,
  dialogue ripple, selection, undo/redo, context-menu parity, and zero console
  errors;
- frontend syntax (`133` modules), all `23` frontend contract suites, all `18`
  browser regression scenarios, and all `454` backend tests passed;
- detailed evidence is in
  `docs/testing/runs/2026-07-22-professional-timeline-editing.md`.

Export-aware visual framing checkpoint (2026-07-22):

- image and video clips now share Fit, Zoom, Horizontal Focus, Vertical Focus,
  Motion, and Crossfade controls in both timeline inspectors;
- zoom and focus update the selected visual preview immediately, persist through
  the authoritative timeline API, and survive project reload;
- the final FFmpeg film export applies the same contain/cover, scale, crop, and
  focus rules to still images and generated video instead of treating the UI as
  a non-exporting preview effect;
- invalid or non-finite transform values are rejected or safely normalized at
  the backend boundary;
- a real 2560 x 1440 browser smoke saved 175% zoom with 80% horizontal and 20%
  vertical focus, reloaded those exact values, and exported a 640 x 360,
  24 fps, three-second MP4 with the transform recorded in its manifest;
- frontend syntax (`133` modules), all `23` frontend contract suites, all `18`
  browser regression scenarios, and all `457` backend tests passed;
- detailed evidence is in
  `docs/testing/runs/2026-07-22-visual-framing-export.md`.

Timeline title and caption checkpoint (2026-07-22):

- title and caption clips are first-class timeline media on the same
  authoritative project as dialogue, sound, and visual shots;
- `Build Captions` mirrors active dialogue text and exact timing into editable
  caption clips, respects mute/solo state, preserves manual captions, and
  replaces only previously generated captions;
- both timeline inspectors edit overlay text, start, duration, position,
  alignment, font size, text colour, background colour, and background opacity
  with a live 16:9 preview;
- titles, captions, and visual clips are excluded from dialogue generation and
  audio-quality scoring, so screen media never reports contradictory
  `Needs audio` guidance;
- final FFmpeg export burns timed UTF-8 title/caption text into the film and
  records overlay provenance in the video manifest;
- `Export Film` is visible on both authoritative timeline surfaces and renders
  the current project directly instead of requiring a separate storyboard
  workflow;
- a real 2560 x 1440 browser smoke built captions, edited and reloaded caption
  text, and exported a 1920 x 1080, 30 fps MP4. A 1280 x 800 pass confirmed
  the sticky timeline toolbar remains inside the viewport;
- frontend syntax (`135` modules), all `24` frontend contract suites, all `18`
  browser regression scenarios, and all `464` backend tests passed;
- detailed evidence is in
  `docs/testing/runs/2026-07-22-timeline-titles-captions.md`.

Visual transition checkpoint (2026-07-22):

- visual timeline clips now persist an explicit `Cut`, `Crossfade`, `Fade
  through black`, or `Fade through white` transition instead of presenting one
  ambiguous crossfade-only field;
- the Visual Storyboard placement flow and both authoritative selected-shot
  inspectors share the same transition selector and duration control;
- `Cut` disables its unused duration with direct explanatory copy, while the
  other treatments keep the existing bounded 0-2 second duration contract;
- final FFmpeg export emits distinct alpha, black, white, or no-fade filter
  chains and records the chosen treatment in the video manifest;
- old projects retain `Crossfade` as the default, and transition edits use the
  existing authoritative timeline API and snapshot history path;
- a real 2560 x 1440 browser smoke selected `Cut`, verified its disabled
  duration, saved `Fade through black`, reloaded the persisted value, and used
  the visible `Export Film` control to download an MP4. The disposable project
  and export were removed through the real APIs, and a fresh page reported
  zero console errors;
- frontend syntax (`135` modules), all `24` frontend contract suites, all `18`
  browser regression scenarios, and all `465` backend tests passed;
- detailed evidence is in
  `docs/testing/runs/2026-07-22-visual-transitions.md`.

Ripple and lane operations checkpoint (2026-07-22):

- project-wide shifts now use one atomic timeline mutation, so partial lane
  updates cannot leave an arrangement half-moved;
- `Delete + Close Lane Gap` closes only the selected lane's occupied time,
  while normal Delete still leaves an intentional gap and other lanes remain
  anchored;
- both timeline surfaces expose custom later-clip shifts, lane Up/Down order,
  and safe lane removal without deleting shared media files;
- authoritative lane order is preserved instead of silently re-sorting tracks
  by media type;
- ripple delete, lane order/removal, mute, solo, level, and mix helpers use the
  existing snapshot Undo/Redo architecture;
- locked lanes and clips block ripple movement or destructive removal;
- a real two-lane, five-clip browser smoke at 2560 x 1440 and 1440 x 900 proved
  project ripple, lane-only ripple delete, lane reorder, lane removal, and Undo
  with zero fresh console errors;
- frontend syntax (`135` modules), all `24` frontend contract suites, all `18`
  browser regression scenarios, and all `468` backend tests passed;
- detailed evidence is in
  `docs/testing/runs/2026-07-22-ripple-track-operations.md`.

Phase 8 is complete for this production-studio goal. Phase 9 private
end-to-end qualification is in progress; technical export alone does not pass it.

## Phase 9: Private End-To-End Qualification

Status: technical run completed; creative quality and a fully human-operated
workflow remain unaccepted. The private Moby Dick run records eight shots,
six reloaded tracks, eleven continuity reviews, and an 18.84-second export.
The user found the acting wrong and the visuals below the desired standard.
`complete: true` in the automation state is not approval of the film.

Build a private public-domain production containing at least:

- two recurring visual actors;
- one recurring location;
- one recurring complex object or period vehicle such as a ship;
- dialogue, narration, SFX, ambience, and music;
- eight distinct generated shots.

Reload the project and prove that casting, references, shot plans, takes,
continuity decisions, locks, and timeline edits survive. Watch the complete
export and record both visual continuity strengths and visible failures.

### Remaining Acceptance Work

1. Preserve the existing film, run state, and takes as a comparison baseline.
   Review and test the uncommitted seed/frame-duration changes before including
   them in a private checkpoint. Do not reset the qualification runner or
   overwrite its media to begin a new audition.
2. Audition a short scene voice-first. Use existing casting, per-line performance
   direction, and durable take history to compare distinct performances and let
   the user choose and lock them. Emotion controls must follow each engine's
   supported methods; do not enable automatic emotion detection on Generate
   Audio or increase every emotion weight as a blanket fix.
3. Reproduce and fix the brief black gaps previously detected at shot boundaries.
   Inspect export frame/timestamp alignment and add focused regression coverage.
   The runner's 0.5-second black-detection threshold misses one/two-frame defects.
   Keep the no-loop/no-frozen-padding rule and preserve intended transitions.
4. Produce a 30-60-second private scene through visible Script Canvas and timeline
   controls: cast, direct, audition, select, lock, arrange, review, and export.
   Record missing or confusing UI steps. A successful API/PowerShell runner does
   not prove that a human can complete the workflow inside the app.
5. With the audio approved, regenerate only weak visuals and review recurring
   actors, wardrobe, location, and objects against approved references. Keep
   existing good takes and require human continuity approval.
6. Reopen the saved project, verify casting/takes/locks/edits, export, and listen
   to/watch the complete film. Record technical checks separately from human
   acting, pacing, continuity, and overall quality acceptance. Run the applicable
   full checks and audits before checkpointing only the private source repo.

No public release, cloud upload, new model batch, or performance-video provider
qualification is implied by this remaining work. Wan2.2 Animate 14B is still a
research candidate, not an implemented/qualified 16 GB runtime.

## Verification And Evidence Map

| Requirement | Authoritative evidence |
| --- | --- |
| Domain contracts | Pydantic validation tests and serialized project fixture |
| Persistence | Save, process restart/reload, and snapshot-restore tests |
| No dangling identity links | Invalid-reference contract tests |
| UI integration | Frontend contract tests and 1440p/smaller screenshots |
| Timeline behavior | Browser drag/trim/split/delete/undo tests |
| Provider accuracy | Provider capability and provenance tests |
| No repeated/frozen footage | Export command tests plus frame-hash report |
| Continuity | Reference-to-shot score report and human review record |
| Commercial boundary | Commercial policy check and private-asset audit |
| Finished studio flow | Reloaded private project and watched final film |

After every phase run focused backend tests, frontend syntax, the complete
frontend unit suite, relevant browser/Docker smoke tests, the commercial policy
check, and the private-asset audit. Commit each completed phase separately to
`JaySpiffy/draft-to-take-source` and update `AI_HANDOVER_CURRENT.md` with the
actual evidence and remaining risks.
