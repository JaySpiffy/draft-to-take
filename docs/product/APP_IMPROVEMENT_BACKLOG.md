# App Improvement Backlog: P0-P3

Updated: 2026-09-07.

## Purpose And Direction

This is the cross-application priority queue following the September product
and engineering audit. It orders work; it does not replace domain designs,
licence records, or release procedures. Read this before expanding an older
feature plan. Creating this document does not authorise implementing every
item, publishing, deleting assets, or changing model policy.

The near-term direction is a dependable, human-operated local audio studio.
Keep the existing visual/video work, but defer further film expansion while
audio quality, usability and reliability are brought to an accepted baseline.

Preserve these existing capabilities:

- OmniVoice synthetic voice creation, so users do not have to clone a voice.
- Voice import, cloning and Speaker Prep as separate supported paths.
- Readable script roles assigned through Voice Workbench.
- Multiple production engines, their distinct emotion/performance controls,
  provider contracts, project selections and on-demand model loading.
- Script/Episode, Audiobook and Speech workflows on the authoritative timeline.
- Durable takes, A/B review, locks, undo, pronunciation and export functionality.
- Existing film projects, visual assets, takes and provenance.

Do not replace this work with another broad architecture or start regenerating
the user's voice library merely because an audit raised a question.

## Direction Decisions To Resolve

The user raised these possibilities while this backlog was being written. They
are proposals for discussion, not approval to publish source or remove Docker.

**DEC-01 - Native Windows as the normal-user path.** Build on the existing
native installer, managed runtimes and isolated model workers. Qualify the core
path and each offered optional worker under P1-03/P1-05 before changing the
recommended download. Preserve on-demand loading, shared model reuse and
OmniVoice creation. Retain Docker for development and users who want it during
the transition; do not remove it or prune its data as a side effect. Native
packaging does not eliminate the size of model weights or dependency runtimes.

**DEC-02 - Release the complete application source as open source.** First
decide the intended rights for forks/commercial redistribution, inventory
ownership and third-party compatibility, select an appropriate licence, and
review the proposed public source tree and any history to be disclosed. Keep
private data, credentials, weights and generated assets out. Publishing readable
code alone does not supply an open-source licence, and an app licence cannot
relicense third-party model weights or runtime code.

If DEC-02 is explicitly approved, revise P1-04, source-packaging documents and
the private/public workflow together: authorised app-source publication would
be intentional, while secrets, user media and unapproved third-party material
remain protected. Do not continue unnecessary source-concealment work under
an approved open-source strategy. Until then, the existing release freeze,
licence scope and private/public separation remain unchanged.

## Priority System

| Priority | Meaning | Response |
| --- | --- | --- |
| P0 - Critical | Confirmed data loss/corruption, secret/private-source exposure, exploitable critical security issue, or widespread supported-path startup failure without recovery. | Stop affected work or release. Contain the problem without destroying evidence, fix it and verify recovery. |
| P1 - High | A core workflow is unreliable, its output cannot be accepted, or a required release-safety gate is incomplete. | Address before the affected workflow or release is called ready. Not every P1 blocks unrelated local development. |
| P2 - Normal | Confirmed bounded bugs, confusing states, accessibility/readability defects, workflow friction or focused maintainability work. | Schedule small tested fixes. These can land before a larger P1 investigation when independent. |
| P3 - Later | New capabilities, wider hardware/language reach and optional expansion beyond the current accepted scope. | Keep deferred until its prerequisites pass and the user chooses to resume it. |

Priority is impact, not proof. Track evidence separately:

- **Confirmed:** reproduced against the September source/runtime.
- **Static risk:** supported by code inspection, but the failure was not induced.
- **Historical:** previously reported; needs reproduction on current code.
- **Validation gap:** implemented capability without sufficient fresh evidence.
- **Proposal:** an improvement, not a claim that the feature is broken.

Statuses: `Open`, `Investigating`, `In progress`, `Blocked`, `Ready for review`,
`Done`, `Deferred`. Move to `Done` only with recorded tests and acceptance.
Record a concrete blocker rather than silently dropping blocked work.

Each implementation should cite its backlog ID, scope, evidence and test result.
Raise or lower priority when new evidence changes impact; retain the reason.

## Audit Baseline

Fresh verification on 2026-09-07 used existing Docker images with current
source mounted read-only, isolated projects/output directories, and existing
model files mounted read-only. Original projects were not edited.

- 135 JavaScript syntax checks and 24 frontend unit suites passed.
- 477 backend tests passed inside the isolated backend container.
- Private-asset and recorded commercial-build policy checks passed. This does
  not lift the public release freeze or constitute a new legal/security review.
- Script/Episode, a two-chapter Audiobook and Speech produced seven IndexTTS2
  clips and three valid PCM WAV mix exports through the UI.
- Explicit local Qwen detection supplied all three requested episode vectors.
- Assignment, episode save/reload, take lock, saved move/trim and undo worked.
- IndexTTS2 loaded on demand on the RTX 5070 Ti 16 GB. Fresh verification did
  not cover every provider's load/unload/switch sequence.
- New OmniVoice generation, other dialogue engines, SFX/music, transcription,
  diarization, film generation, the complete browser suite and clean-machine
  installer paths were not freshly qualified in this audit.
- Playback opened and technical audio measurements were inspected. Human
  acting/intelligibility acceptance was not established by those checks.

Detailed evidence is retained locally in
`<user-home>\.codex\visualizations\2026\09\07\draft-to-take-audit\AUDIT.md`.
Screenshots and generated test audio stay outside git. This backlog includes
the essential findings so it remains useful without that machine-local folder.

## P0: Critical

**No confirmed open P0 was found in this scoped audit.** This is not a guarantee
that none exists elsewhere. Keep release safeguards active.

Escalate immediately if testing demonstrates lost projects/takes, destructive
cleanup of unrelated data, credential leakage, private-source publication or a
critical reachable security issue. Use the existing incident/release process;
do not treat hypothetical emergencies as completed findings.

## P1: Core Reliability And Release Gates

### P1-01 - Establish an accepted voice-quality baseline

Status: Open. Evidence: Validation gap; inconsistent source-quality guidance
confirmed. Scope: synthetic voices, imported/cloned references, production
engines, performance controls and judging.

The local library contains 1,454 WAVs: 1,453 are under five seconds, all are
under eight seconds, and the median is 2.8 seconds. Speaker Prep rejects total
prompt audio under five seconds and recommends 8-20 seconds; starter recipes
use brief single-sentence texts. This is a mismatch, not proof that short
synthetic references are invalid for every engine or that OmniVoice is faulty.

Next: compare short and longer references for the same synthetic voice, then
repeat with representative imported references and each available production
engine. Hold script, identity and supported settings steady. Test neutral,
subtle and strong direction separately, with documented engine-specific
controls. Do not infer an audible improvement from a score alone.

Done when: human A/B listening records identity, intelligibility, unwanted
pauses and performance; objective checks support rather than replace that
review; approved presets/reference guidance are justified per provider; no
existing library is regenerated or deleted without explicit approval.

References: [starter recipes](../../frontend/src/modules/voiceLibraryShared.js),
[source checker](../../backend/api/core/source_clip_prep.py),
[audio limitations](KNOWN_LIMITATIONS.md). Related: P2-06.

### P1-02 - Make the core workflow regression suite safely repeatable

Status: Open. Evidence: Validation gap. Scope: all three audio flows, persistence
and timeline editing.

Next: give the existing browser harness isolated test projects, assets and
ports. Exercise import/type, assign, place, neutral/directed generation, edit,
split/join, add/delete, ripple, lock, A/B, undo/redo, save/reopen and export.
Include interrupted jobs and stale-page recovery. Test native dialogs in a
normal supported browser: the audit's embedded browser rejects `prompt()`.

Done when: the matrix passes without touching user projects; undo never
regenerates audio; deletion cannot restore a nonexistent WAV; edits preserve
source text and the intended active take; failures identify the exact step.
Do not count the small September smoke as this entire matrix passing.

References: [testing guide](../testing/README.md),
[frontend tests](../../tests/frontend). Related: P2-01 through P2-05.

### P1-03 - Verify model lifecycle and job recovery across existing engines

Status: Open. Evidence: Validation gap, not a claim that on-demand loading is
missing. Scope: Model Manager, worker services, generation and error reporting.

Next: inventory implemented/selectable providers from the existing registry.
Test cold/warm load, explicit switch, unload, low VRAM, unavailable worker,
request timeout, cancellation and a failed generation followed by a successful
one. Verify project choice, model identity and provenance match the real worker.

Done when: progress separates loading from generating; the UI cannot remain
indefinitely busy after a terminal failure; queued/cancelled work behaves as
documented; user settings and completed takes survive; no silent model/provider
fallback is introduced. Record memory, time and limitations on the actual
RTX 5070 Ti 16 GB without claiming universal hardware support.

References: [provider architecture](PROVIDER_ENGINE_ARCHITECTURE.md),
[registry](../../compliance/model-registry.json). Related: P2-10.

### P1-04 - Keep packaging, privacy and security gates closed until verified

Status: Open. Evidence: Existing release gate. Blocks: public release, not
independent local bug fixes.

Next: follow the current private-source/public-launcher process; inspect exact
artifacts for source, secrets and private media exposure; refresh the security
review for the eventual release candidate; verify registry and distribution
policy evidence against that candidate. Re-check relevant upstream terms at
release time rather than treating an old note as current permission.

Done when: the exact package passes source/private-asset and security review,
notices and permitted managed components match policy, unresolved critical/high
risks are addressed, and public release is explicitly authorised. Preserve the
distinction between user-connected models and components distributed by us.
No automatic push, upload or release-freeze removal belongs to this backlog.

References: [release handover](BETA_RELEASE_HANDOVER.md),
[release readiness](RELEASE_READINESS.md),
[source packaging plan](SOURCE_OWNERSHIP_AND_PACKAGING_PLAN.md),
[security review](SECURITY_BEST_PRACTICES_REPORT.md).

### P1-05 - Qualify installation, repair and update on clean Windows machines

Status: Open. Evidence: Recorded validation gap. Blocks: native production-ready
claims and a native release, not Docker-first maintenance.

Next: run the existing installer matrix: fresh install, restart, real short
generation/export, in-place update, repair, cancel/retry, low disk, occupied
ports, corrupt/incomplete runtime and uninstall preserving shared data. Test
already-downloaded model reuse and verified updater size/hash handling.

Done when: results are recorded on clean supported Windows machines; there are
no manual package-install workarounds; progress truthfully shows download,
installation and model-start stages; actionable diagnostics remain available.
Do not invent a percentage for a stage with unknown progress or reinstall the
developer's host as an incidental test.

References: [installer roadmap](WINDOWS_INSTALLER_ROADMAP.md),
[runtime plan](DOCKERLESS_WINDOWS_RUNTIME_PLAN.md). Depends on P1-04 for release.

## P2: Confirmed Fixes And Focused Improvements

### P2-01 - Respect intentional neutral/reference delivery in status badges

Status: Open. Evidence: Confirmed. After Generate Neutral Audio, successful
`from_speaker` takes still display amber "Needs emotion".

Change: distinguish reference delivery, directed delivery, not analysed and
analysis failure using the selected engine's supported controls. Do not make
emotion detection mandatory or discard valid reference/text directions.

Done when: all three flows render the correct state before/after generation and
reload; neutral audio remains usable without detection; failed detection is
still visible. Add a focused helper test and browser regression.

Location: [emotion status helper](../../frontend/src/modules/scriptCanvasLineTakesShared.js).

### P2-02 - Preserve names and flow vocabulary on first text entry

Status: Open. Evidence: Confirmed in Script and Speech. Entered chapter/scene
or section/beat names become hardcoded Chapter 1 / Scene 1.

Change: initialise structure from entered names and the current flow descriptor.
Done when: first-entry, empty-name defaults, import, rename and save/reopen work
in all three flows without replacing user text or changing existing projects.

Location: [initial structure creation](../../frontend/src/modules/scriptCanvasTimelineSync.js).

### P2-03 - Honour Speaker Prep's Optional Save Name

Status: Open. Evidence: Confirmed. Frontend sends multipart `output_name`; the
backend reads a query parameter, so the entered upload name is ignored.

Change: align the multipart contract. Done when: a browser upload and endpoint
test prove the requested name is used; omitted names still work; duplicate,
Unicode and invalid/path-like names use the established filename-safety rules.
Do not introduce silent overwrites.

Locations: [upload client](../../frontend/src/modules/speakerPrep.js),
[upload endpoint](../../backend/api/routers/speakers_tools.py).

### P2-04 - Finish semantic dark-mode and focus/readability fixes

Status: Open. Evidence: Confirmed timeline warning defect; remaining surfaces
need verification. The measured warning-badge contrast was about 1.36:1. The
old white Settings-panel defect was not reproduced.

Change: fix paired foreground/background tokens, then inspect enabled controls,
warnings, empty states, selection and keyboard focus across the main surfaces.
Done when: affected text meets the applicable contrast target, status is not
colour-only, keyboard focus remains visible, and light/dark screenshots at
2560x1440, 1920x1080 and 1280x800 show no unreadable text or overlap.

Location: [timeline warning styles](../../frontend/assets/css/workflows.css).

### P2-05 - Rebalance the audio workspace and timeline hierarchy

Status: Open. Evidence: Confirmed crowding; proposed layout change.

Change: consolidate duplicate Undo/Redo and spacing controls; retain direct
access to essential audio commands. Adapt expanded/collapsed drawer height so
the working content is visible at laptop sizes. Separate experimental Film
mode from the default audio workflow without deleting film data or features.

Done when: a user can see/select/edit clips and script text without first
rearranging a wall of toolbars; resizing/collapse/reopen remains reliable;
the next-action emphasis follows the real task; essential controls are not
hidden behind a generic More menu. Validate all three flows and both themes.

Location: [timeline summary](../../frontend/src/modules/scriptCanvasTimelineSummaryView.js).

### P2-06 - Make quality scores understandable and provider-aware

Status: Open. Evidence: Confirmed confusing output: "POOR 88/100", followed by
"POOR 83/100" after default preparation of a 2.49-second synthetic reference.

Change: separate technical measurements, readiness, provider requirements and
human acceptance. Avoid implying a heuristic "perceptual" score is a listening
verdict. Explain why preparation cannot repair a structural limitation and
preview changes that may make a measurement worse.

Done when: source readiness and its numeric evidence cannot misleadingly imply
opposite recommendations; thresholds are justified rather than blanket rules
for cloned and synthetic voices; changing a score does not silently change
generation or bulk-regenerate assets. Depends on P1-01 for threshold changes.

### P2-07 - Align labels, counters and current documentation

Status: Open. Evidence: Confirmed examples plus documentation review needed.

Change: remove Episode/Scene messages from audiobook/speech-specific actions;
label project favourites, assigned roles, unused assets and library totals
distinctly; correct Line 0 and fractional Quality labels in line playback.
Ensure docs describe synthetic creation, cloning and selectable engines, not a
cloning-only or universally IndexTTS2-only product. Detection is optional.

Done when: empty/loading/filtered/populated counts agree with their labels;
all flows use consistent terms; README, manual, known limitations, model help
and release guidance match implemented versus qualified capabilities. Preserve
technical engine names and do not infer language support from Voice Designer.

### P2-08 - Recheck large libraries and first-run voice onboarding

Status: Open. Evidence: Existing scalable controls; broader validation gap.

Next: test empty, one-item and 1,000+ asset libraries, filtering, preview,
assignment, unavailable files and interrupted library refresh. Verify both
synthetic creation and import paths, including skip/later for setup.

Done when: loading is not presented as an empty/deleted library; selection and
preview do not drift after filtering; role assignment persists; a synthetic
starter pack is optional and its guidance matches P1-01/P2-06 evidence. No
mass voice regeneration is implied.

### P2-09 - Validate generated and imported SFX, ambience and music end to end

Status: Open. Evidence: Existing implemented path; no fresh September generation
qualification. This is not a request to add another sound-model collection.

Next: test each installed sound provider and user-imported audio through
library, cue parsing, timeline placement, trim/extend, mix preview and export.
Use the existing registry for model identity and policy.

Done when: marker text is not spoken as dialogue; cue type/duration/scene span
survive save/reopen; extended beds appear in the complete export; preview and
export agree; unrelated dialogue takes remain intact; audition records quality
and failures visibly identify the responsible provider.

### P2-10 - Make storage use and cleanup ownership understandable

Status: Open. Evidence: Historical disk reports; current visibility proposal.

Next: distinguish images/build cache, Docker virtual-disk allocation, downloaded
models, project assets and retained takes. Show manager-owned locations and
explain what a cleanup operation can actually reclaim.

Done when: cleanup offers a scoped preview with sizes and ownership; unrelated
projects, user-managed models and referenced takes are protected; shared layers
are not counted multiple times; UI does not claim host disk was reclaimed when
only internal Docker space became reusable. No automatic prune/VHD compaction
or deletion of old projects is authorised here.

### P2-11 - Complete export-package and project-portability verification

Status: Open. Evidence: Simple WAV mixes passed; broader validation gap.

Next: verify existing export presets/packages, chapters, stems and metadata where
implemented, active/locked takes, pronunciation provenance, missing assets,
timeline edits and cancellation. Reopen a saved project with its referenced
assets from the supported storage layout.

Done when: preview and export use the same current arrangement; deliberate
gaps/tails and selected takes are preserved; missing files are reported rather
than silently dropped; outputs parse correctly and private paths/secrets are
not unnecessarily disclosed in portable metadata. Do not add formats merely
to enlarge the feature list.

### P2-12 - Verify transcription and diarization handoff, not just inference

Status: Open. Evidence: Historical qualification and documented limitations.

Next: test existing providers on a short recording with multiple speakers,
editable transcript text/turn boundaries, role assignment and draft creation.
Include overlapping/unknown speakers, cancellation and unavailable providers.

Done when: source text and timestamps survive editing/import; uncertain speaker
labels stay editable; a segmentation failure preserves the transcript and is
reported; no silent provider fallback occurs. Do not equate transcription
language support with production dialogue or dubbing support.

References: [known limitations](KNOWN_LIMITATIONS.md).

### P2-13 - Isolate optional feature failures from core startup

Status: Open. Evidence: Static risk, not a reproduced startup outage.

`app.js` waits for all feature imports, including production-studio modules,
before creating the app; startup failure currently logs to the console.

Change: add actionable startup failure reporting and deliberate optional-feature
boundaries using the existing module architecture. Done when: injected optional
load failures leave safe core audio functions usable or clearly unavailable;
core failures cannot look like a ready app; retry is bounded and testable.
Avoid swallowing errors or inventing replacement behaviour. No whole-app
controller/framework rewrite is required for this item.

Location: [app startup](../../frontend/src/app.js).

### P2-14 - Preserve existing film projects and verify reported cut defects

Status: Open. Evidence: Historical one/two-frame black gaps and rejected creative
output; not freshly reproduced in September.

Next: reproduce cuts, footage coverage, timing and audio alignment using existing
private test assets. Keep current visual-take/approval/lock/provenance data intact
when making Audio the default workspace.

Done when: existing film projects still load and export; any reproduced unwanted
black frame is fixed and covered by a frame-level regression; intentionally
short footage is reported honestly. Do not mask insufficient footage through
unrequested loops or held frames. This is maintenance, not film expansion.

References: [production studio plan](LOCAL_PRODUCTION_STUDIO_PLAN.md).

## P3: Deferred Expansion

### P3-01 - Further generative film, actors and continuity features

Status: Deferred. Evidence: Proposal. Resume only after accepted audio, P2-05
and P2-14, and an explicit user decision. Build on existing Cast & World,
shot/take and timeline data. Completion must include human creative acceptance,
not merely a runner reporting `complete: true`.

### P3-02 - Additional models or broader hardware support

Status: Deferred. Evidence: Proposal. First qualify the current selectable
providers under P1-01/P1-03. Add models individually for a demonstrated job or
quality/performance benefit, with their actual control mapping and provenance.
Do not add ten candidates per category or an untested "available" label.

### P3-03 - Multilingual production and dubbing expansion

Status: Deferred. Evidence: Proposal. Base eligibility on the selected production
engine, not OmniVoice's synthesis languages or transcription support. Resume
with the existing language/provider contracts and language-by-language listening
evidence; do not promise that every engine supports the same features.

### P3-04 - Cloud/BYOK, external API and YouTube automation

Status: Deferred. Evidence: Proposal. Separate consent, credentials, outbound
privacy, costs and network security from local generation. Publishing must
remain an explicit reviewed action. No automatic channel uploads are implied
by a successful local export or this backlog.

## Suggested Execution Order

1. Fix P2-01, P2-02, P2-03 and the confirmed P2-04 warning defect as independent
   patches; add their focused regressions to P1-02.
2. Run P1-01's controlled reference/engine comparison and P1-03's lifecycle
   checks. Use results to finish P2-06; retain existing voices and model choices.
3. Complete P2-05 and P2-07, then extend P1-02's browser matrix across all three
   flows and themes. Protect existing film data through P2-14.
4. Work through P2-08 to P2-13 based on reproduced user impact. Promote any
   confirmed data-loss/security finding immediately rather than waiting.
5. Prepare a release candidate only when requested. P1-04 and P1-05 remain gates
   for their affected release surfaces. P3 work does not start automatically.

## Verification And Change Rules

- Read `AGENTS.md`, the current handover and git diff before each implementation.
  Preserve unrelated pending work. No `git add .`, automatic commits or pushes.
- Keep private source in `JaySpiffy/draft-to-take-source`. Do not touch the public
  launcher checkout, publish, or move models, voices, audio or build artifacts.
- Use small commit-ready changes. Extend existing registries and helpers; do
  not duplicate metadata sources or mix fixes with unrelated refactors.
- Run focused tests and `node tests/frontend/check_syntax.mjs` plus
  `npm.cmd --prefix tests/frontend run unit` for frontend changes. For backend
  changes, run focused tests inside Docker and broader tests for shared contracts.
- Use GPU Compose configuration for real backend generation. Isolate test data,
  start only needed services and record the exact engine/model/settings.
- Run rendered browser checks for UI changes. Generation changes need real
  outputs and listening evidence; snapshots, scores and mocked tests alone are
  insufficient to claim quality improvements.
- Record passing and failing checks, skipped environments and remaining risks.
  Attach private evidence outside git; write a portable textual summary here or
  in the appropriate dated testing note. Mark only verified work `Done`.

## Completion Log

| Date | Item | Outcome | Verification |
| --- | --- | --- | --- |
| 2026-09-07 | Backlog created | Documentation only; no backlog fix implemented | Audit baseline recorded; references and Markdown checked |
