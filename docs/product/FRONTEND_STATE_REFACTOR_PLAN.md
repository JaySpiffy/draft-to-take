# Frontend State Refactor Plan

Date: 2026-06-30

This plan captures the intended Draft to Take frontend state cleanup. It should be executed only after the current feature and installer work is checkpointed, because the refactor touches the same Script Canvas, timeline, and core frontend files that are currently modified.

## Goal

Move flat frontend app state off the root app object into safer domain-owned state objects while preserving existing behavior.

This is a mechanical refactor, not a redesign. Do not combine it with feature work, UI changes, backend changes, release work, or public launcher updates.

## Safety Rules

- Work only in `C:\dev\draft-to-take`.
- Do not touch the public launcher repo at `C:\dev\IndexTTS-Workflow-Studio`.
- Do not publish anything.
- Do not copy private source, model weights, speaker samples, generated audio, release builds, or installer artifacts anywhere.
- Do not use `git add .`.
- Do not revert user changes.
- Do not rename what state means. Only change where it lives.
- Do not refactor backend unless a frontend test proves a frontend/backend contract mismatch.
- Stop before code changes if the working tree contains broad unrelated edits in `frontend/src/modules`.

## Prerequisite Check

Before editing code:

1. Read `AGENTS.md`.
2. Read `docs/product/AI_HANDOVER_CURRENT.md`.
3. Run `git status --short`.
4. Run `git diff --stat`.
5. Confirm the current feature work is checkpointed or otherwise isolated.

If the working tree is already broad and dirty, write down what needs checkpointing and stop before state refactoring.

## Refactor Method

For each domain:

1. Identify root-level state properties in `frontend/src/modules/core.js` that belong to the domain.
2. Create a namespaced domain state object such as `this.sfxState`, `this.voiceLibraryState`, or `this.timelineState`.
3. Add temporary compatibility getters/setters where helpful so old `this.foo` reads and writes keep working while cross-module references are migrated.
4. Update the owning domain module first.
5. Update every cross-file reference in `frontend/src/modules`.
6. Grep for old flat property names and confirm remaining hits are intentional compatibility shims only.
7. Run the focused test for that domain when one exists.
8. Run the broad frontend checks.
9. Record remaining compatibility shims before moving to the next domain.

Compatibility shims are allowed during migration. Do not remove them until every reference has been migrated and tests pass.

## Domain Order

Proceed from isolated state to load-bearing state:

1. SFX/music
2. Speaker Prep
3. Audio Tools
4. Settings
5. Layout/shell
6. Project/draft session
7. Voice Library
8. Timeline
9. Script Canvas

Timeline and Script Canvas must stay last. Timeline selection state is touched across both `timeline*` and `scriptCanvas*` modules, so it is the highest-risk state boundary.

## Domain Notes

### 1. SFX/Music

Start here as the proof of pattern. Candidate root state includes SFX, ambience, music asset collections, generation status, filters/view state, and selected asset state currently initialized in `core.js` and used by `sfxLibrary.js`, Script Canvas audio actions, and shell counters.

Suggested checks:

```powershell
node tests\frontend\check_sfx_asset_library_paging.mjs
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

### 2. Speaker Prep

Move Speaker Prep source clip, selected clip, result, diagnostics, and filter state into a speaker-prep domain object. This should remain mostly local to `speakerPrep.js`, but verify with grep.

Suggested checks:

```powershell
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

### 3. Audio Tools

Move Audio Tools conversion/normalization/zip state into an audio-tools domain object. Keep the backend API contract unchanged.

Suggested checks:

```powershell
node tests\frontend\check_audio_tools_contract.mjs
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

### 4. Settings

Move app settings and generation settings into settings-owned state. Keep persisted setting keys and environment-backed defaults unchanged.

Suggested checks:

```powershell
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

### 5. Layout/Shell

Move page, shell, sidebar, panel, view-mode, and transient layout state into layout-owned state. Do not change user-facing navigation or hidden/experimental feature behavior.

Suggested checks:

```powershell
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

### 6. Project/Draft Session

Move project save/load and draft-session state into a project or draft-session domain object. Preserve legacy project compatibility and local draft restoration.

Suggested checks:

```powershell
node tests\frontend\check_script_canvas_ui_contract.mjs
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

### 7. Voice Library

Move voice library browsing, filters, selected prepared voice, voice page mode, source clip state, and related metadata state into a voice-library domain object.

Suggested checks:

```powershell
node tests\frontend\check_voice_library_asset_metadata.mjs
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

### 8. Timeline

Move timeline project, selected track, selected segment, playback, history, drawer, spacing, and editing state only after every smaller domain is clean.

This is high risk because selection state is shared by the dedicated timeline editor and Script Canvas embedded timeline. Use compatibility shims first, then migrate references gradually.

Suggested checks:

```powershell
node tests\frontend\check_script_canvas_timeline_preview.mjs
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

Manual smoke should include selecting a timeline clip, moving/trimming it, undo/redo, deleting a clip, adding a clip, previewing the mix, and verifying Script Canvas still highlights the selected line.

### 9. Script Canvas

Move Script Canvas script, import prompt, line/take, voice assignment, emotion, assistant, chapter/scene, and placement state last. Preserve the prepared-voice workflow, Voice Workbench mapping, local Qwen emotion detection, Markdown marker handling, and timeline linkage.

Suggested checks:

```powershell
node tests\frontend\check_script_canvas_utils.mjs
node tests\frontend\check_script_canvas_ui_contract.mjs
node tests\frontend\check_script_canvas_markdown_import.mjs
node tests\frontend\check_script_canvas_sound_batch.mjs
node tests\frontend\check_script_canvas_emotion_provenance.mjs
node tests\frontend\check_script_canvas_book_import.mjs
node tests\frontend\check_script_canvas_timeline_preview.mjs
node tests\frontend\check_script_canvas_voice_roles.mjs
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

Manual smoke should include importing/pasting a script, assigning voices in the Voice Workbench, detecting missing emotions, placing the scene, generating audio, judging takes, retrying bad takes, editing timeline clips, previewing the mix, exporting, and reopening the project.

## Grep Checklist

After each domain, run targeted searches for old flat property names. Examples:

```powershell
rg -n "sfxAssets|sfxStatus|selectedSfxAsset|musicAssets" frontend\src\modules -S
rg -n "voiceLibraryMode" frontend\src\modules -S
rg -n "parsedScript|conversationScript" frontend\src\modules -S
rg -n "selectedTimelineTrackId|selectedTimelineSegmentId" frontend\src\modules -S
```

Remaining hits should be either migrated domain-state access or deliberate compatibility getters/setters.

## End State

- Frontend state is grouped by domain.
- Existing behavior is preserved.
- Focused and broad frontend tests pass.
- Compatibility shims are documented and minimized.
- High-risk timeline and Script Canvas state migrations happen only after smaller domains are already proven.

## Progress Log

### 2026-06-30 - SFX/Music

Status: completed and verified.

State moved under `this.sfxState`:

- `sfxAssets`
- `ambienceAssets`
- `musicAssets`
- `assetLibraryResponses`
- `sfxStatus`
- `sfxBusy`
- `sfxGenerationStatus`
- `sfxLibraryMode`
- `sfxLibrarySearch`
- `sfxLibraryFilter`
- `sfxLibrarySort`
- `sfxLibraryView`
- `sfxLibraryVisibleLimit`
- `sfxTakes`
- `selectedSfxAsset`
- `sfxAssetLibraryPaging`
- `sfxAssetLibraryReloadTimer`

Compatibility shims:

- `core.js` defines temporary root-level getters/setters for the SFX/music keys via `defineStateAliases('sfxState', ...)`.
- `sfxLibrary.js` and Script Canvas sound actions lazily define the same aliases for lightweight test harnesses that do not run the full app constructor.
- These shims should stay until later domains are migrated and cross-module flat-state access is no longer needed.

Verification:

```powershell
node tests\frontend\check_script_canvas_sound_batch.mjs
node tests\frontend\check_sfx_asset_library_paging.mjs
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

Grep audit:

```powershell
rg -n "this\.(sfxAssets|musicAssets|ambienceAssets|sfxTakes|sfxStatus|selectedSfxAsset|sfxBusy|sfxGenerationStatus|sfxLibraryMode|sfxLibrarySearch|sfxLibraryFilter|sfxLibrarySort|sfxLibraryView|sfxLibraryVisibleLimit|sfxAssetLibraryPaging|sfxAssetLibraryReloadTimer|assetLibraryResponses)" frontend\src\modules -S
```

Result: no accidental direct root-state references remained in `frontend/src/modules`.

### 2026-06-30 - Speaker Prep

Status: completed and verified.

State moved under `this.speakerPrepState`:

- `sourceClips`
- `selectedSourceClip`
- `currentSourceClipDiagnostics`
- `sourceClipDiagnosticsCache`
- `lastSpeakerPrepResult`

Compatibility shims:

- `core.js` defines temporary root-level getters/setters for the Speaker Prep keys via `defineStateAliases('speakerPrepState', ...)`.
- `speakerPrep.js`, `voiceLibrary.js`, and `webmcp.js` lazily initialize compatible `speakerPrepState` access for lightweight test harnesses and cross-module entry points.
- These shims keep existing `app.sourceClips = [...]` test/setup code writing through to the new state object.

Verification:

```powershell
node tests\frontend\check_voice_library_asset_metadata.mjs
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

Grep audit:

```powershell
rg -n "this\.(sourceClips|selectedSourceClip|currentSourceClipDiagnostics|sourceClipDiagnosticsCache|lastSpeakerPrepResult)" frontend\src\modules -S
```

Result: no accidental direct root-state references remained in `frontend/src/modules`.

### 2026-06-30 - Audio Tools

Status: completed and verified.

State moved under `this.audioToolsState`:

- `audioToolFiles`
- `audioToolResults`
- `audioToolJob`
- `audioToolBusy`
- `audioToolFormats`

Compatibility shims:

- `core.js` defines temporary root-level getters/setters for the Audio Tools keys via `defineStateAliases('audioToolsState', ...)`.
- `audioTools.js` lazily initializes compatible aliases for lightweight tests that import the module without constructing the full app.

Verification:

```powershell
node tests\frontend\check_audio_tools_contract.mjs
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

Grep audit:

```powershell
rg -n "this\.(audioToolFiles|audioToolResults|audioToolJob|audioToolBusy|audioToolFormats)" frontend\src\modules -S
```

Result: no accidental direct root-state references remained in `frontend/src/modules`.

### 2026-06-30 - Settings

Status: completed and verified.

State moved under `this.settingsState`:

- `isDarkMode`
- `pendingSpeakerPacingSettings`
- `currentConversationDialoguePacingPreset`
- `routeParams`
- `enableApiDebugLogging`
- `enableWebMcpDebugLogging`
- `scriptAssistantSettings`
- `scriptAssistantProviderPresets`
- `scriptAssistantModels`
- `scriptAssistantSettingsLoaded`
- `scriptAssistantAutoLoadedModelIds`
- `scriptAssistantAutoLoadedInstanceIds`
- `scriptAssistantIdleUnloadTimer`
- `scriptAssistantIdleUnloadDeadline`
- `scriptAssistantIdleUnloadModelId`
- `scriptAssistantIdleUnloadInstanceId`

Compatibility shims:

- `core.js` defines temporary root-level getters/setters for Settings keys via `defineStateAliases('settingsState', ...)`.
- `appSettings.js` provides `ensureSettingsState()` for settings-only contexts and preserves Set/Map defaults for the local script-analysis model runtime state.
- API and WebMCP debug logging checks use optional settings access so lightweight module tests do not require the full app constructor.

Verification:

```powershell
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

Grep audit:

```powershell
rg -n "this\.(isDarkMode|pendingSpeakerPacingSettings|currentConversationDialoguePacingPreset|routeParams|enableApiDebugLogging|enableWebMcpDebugLogging|scriptAssistantSettings|scriptAssistantProviderPresets|scriptAssistantModels|scriptAssistantSettingsLoaded|scriptAssistantAutoLoadedModelIds|scriptAssistantAutoLoadedInstanceIds|scriptAssistantIdleUnloadTimer|scriptAssistantIdleUnloadDeadline|scriptAssistantIdleUnloadModelId|scriptAssistantIdleUnloadInstanceId)" frontend\src\modules -S
```

Result: no accidental direct root-state references remained in `frontend/src/modules`.

### 2026-06-30 - Layout/Shell

Status: completed and verified.

State moved under `this.layoutState`:

- `currentPage`
- `currentTab`
- `lastStudioTab`
- `studioViewMode`
- `globalSidebarCollapsed`
- `studioToolMode`
- `studioToolPanelCollapsed`
- `hasExplicitRoute`
- `pendingTimelineRouteProjectId`
- `sectionCollapseState`

Compatibility shims:

- `core.js` defines temporary root-level getters/setters for Layout/Shell keys via `defineStateAliases('layoutState', ...)`.
- Existing routing, sidebar, studio tool-panel, and section-collapse behavior is preserved through `layoutState.*` references.

Verification:

```powershell
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

Grep audit:

```powershell
rg -n "this\.(currentPage|currentTab|lastStudioTab|studioViewMode|globalSidebarCollapsed|studioToolMode|studioToolPanelCollapsed|hasExplicitRoute|pendingTimelineRouteProjectId|sectionCollapseState)" frontend\src\modules -S
```

Result: no accidental direct root-state references remained in `frontend/src/modules`.

### 2026-06-30 - Project/Draft Session

Status: completed and verified.

State moved under `this.projectState`:

- `currentConversationId`
- `conversations`
- `savedProjects`
- `generationInterval`
- `regenerationInterval`
- `healthStatusInterval`
- `currentConversationData`
- `loadedScriptPack`
- `listeningReviews`
- `lastConcatenationPlanApplied`
- `draftSessionStorageKey`
- `pendingDraftSessionPersist`
- `restoringDraftSession`
- `draftSessionRevision`

Compatibility shims:

- `core.js` defines temporary root-level getters/setters for Project/Draft Session keys via `defineStateAliases('projectState', ...)`.
- Script text and parsed script state were intentionally left for the Script Canvas domain.

Verification:

```powershell
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

Grep audit:

```powershell
rg -n "this\.(currentConversationId|conversations|savedProjects|generationInterval|regenerationInterval|healthStatusInterval|currentConversationData|loadedScriptPack|listeningReviews|lastConcatenationPlanApplied|draftSessionStorageKey|pendingDraftSessionPersist|restoringDraftSession|draftSessionRevision)" frontend\src\modules -S
```

Result: no accidental direct root-state references remained in `frontend/src/modules`.

### 2026-06-30 - Voice Library

Status: completed and verified.

State moved under `this.voiceLibraryState`:

- `speakers`
- `characterProfiles`
- `syntheticVoiceStatus`
- `syntheticVoiceBusy`
- `syntheticVoiceBaselineBusy`
- `starterVoicePackBusy`
- `starterVoicePackProgress`
- `starterVoicePackDismissed`
- `speakersLoading`
- `speakersLoadError`
- `assetLibrarySelectedIds`
- `voiceLibraryMode`
- `characterLibraryMode`
- `voiceLibrarySearch`
- `characterLibrarySearch`
- `voiceLibraryFilter`
- `voiceLibraryAttributeFilters`
- `characterLibraryFilter`
- `voiceSourceClipFilter`
- `voiceLibrarySort`
- `characterLibrarySort`
- `voiceSourceClipSort`
- `voiceLibraryView`
- `characterLibraryView`
- `voiceSourceClipView`
- `voiceLibraryVisibleLimit`
- `characterLibraryVisibleLimit`
- `voiceSourceClipVisibleLimit`
- `selectedVoiceLibraryItem`

Compatibility shims:

- `core.js` defines temporary root-level getters/setters for Voice Library keys via `defineStateAliases('voiceLibraryState', ...)`.
- `voiceLibrary.js` provides `ensureVoiceLibraryState()` for voice-library-only test harnesses and entry points.
- `scriptCanvas.js` provides a lightweight fallback `ensureVoiceLibraryState()` so Script Canvas voice-readiness helpers can run when the Voice Library module is not loaded first.
- Script Canvas book import and assistant workflow paths use the voice state guard before reading prepared voices or character profiles.

Verification:

```powershell
node tests\frontend\check_voice_library_asset_metadata.mjs
node tests\frontend\check_script_canvas_voice_roles.mjs
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

Grep audit:

```powershell
rg -n "this\.(speakers|characterProfiles|syntheticVoiceStatus|syntheticVoiceBusy|syntheticVoiceBaselineBusy|starterVoicePackBusy|starterVoicePackProgress|starterVoicePackDismissed|speakersLoading|speakersLoadError|assetLibrarySelectedIds|voiceLibraryMode|characterLibraryMode|voiceLibrarySearch|characterLibrarySearch|voiceLibraryFilter|voiceLibraryAttributeFilters|characterLibraryFilter|voiceSourceClipFilter|voiceLibrarySort|characterLibrarySort|voiceSourceClipSort|voiceLibraryView|characterLibraryView|voiceSourceClipView|voiceLibraryVisibleLimit|characterLibraryVisibleLimit|voiceSourceClipVisibleLimit|selectedVoiceLibraryItem)" frontend\src\modules -S
```

Result: no accidental direct root-state references remained in `frontend/src/modules`.

### 2026-06-30 - Timeline

Status: completed and verified.

State moved under `this.timelineState`:

- `timelineProjects`
- `currentTimelineProjectId`
- `currentTimelineProject`
- `selectedTimelineTrackId`
- `selectedTimelineSegmentId`
- `timelineDragState`
- `currentTimelineExportFilename`
- `timelineExportDirty`
- `timelineWaveformCache`
- `timelineTrackUiState`
- `timelinePlaybackAudio`
- `timelinePlaybackProjectId`
- `timelinePlaybackCurrentTime`
- `timelinePlaybackDuration`
- `timelinePlaybackIsPlaying`
- `timelinePlaybackAnimationFrame`
- `timelinePlaybackExportStamp`
- `timelinePlaybackActiveSegmentIds`
- `timelinePlaybackLastStatusText`
- `timelineGenerationState`
- `currentTimelineExportStamp`
- `currentTimelineExportLeadingTrimMs`
- `currentTimelineExportTrailingTrimMs`
- `timelinePixelsPerSecond`
- `timelineUndoStack`
- `timelineRedoStack`
- `timelineHistoryBusy`
- `timelineHistoryProjectId`

Compatibility shims:

- `core.js` defines temporary root-level getters/setters for Timeline keys via `defineStateAliases('timelineState', ...)`.
- `timelineEditorShared.js` provides `ensureTimelineState()` for timeline-only and Script Canvas test harnesses that do not run the full app constructor.
- Script Canvas timeline placement, editing, audio, selected-segment, line preview, and SFX placement entry points call the timeline state guard before reading embedded timeline state.

Verification:

```powershell
node tests\frontend\check_script_canvas_timeline_preview.mjs
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

Grep audit:

```powershell
rg -n "this\.(timelineProjects|currentTimelineProjectId|currentTimelineProject|selectedTimelineTrackId|selectedTimelineSegmentId|timelineDragState|currentTimelineExportFilename|timelineExportDirty|timelineWaveformCache|timelineTrackUiState|timelinePlaybackAudio|timelinePlaybackProjectId|timelinePlaybackCurrentTime|timelinePlaybackDuration|timelinePlaybackIsPlaying|timelinePlaybackAnimationFrame|timelinePlaybackExportStamp|timelinePlaybackActiveSegmentIds|timelinePlaybackLastStatusText|timelineGenerationState|currentTimelineExportStamp|currentTimelineExportLeadingTrimMs|currentTimelineExportTrailingTrimMs|timelinePixelsPerSecond|timelineUndoStack|timelineRedoStack|timelineHistoryBusy|timelineHistoryProjectId)" frontend\src\modules -S
```

Result: no accidental direct root-state references remained in `frontend/src/modules`.

### 2026-06-30 - Script Canvas

Status: completed and verified.

State moved under `this.scriptCanvasState`:

- `parsedScript`
- `conversationScript`
- `pendingScriptCanvasTimelineSync`
- `scriptCanvasAbortController`
- `scriptCanvasAudioQualityReports`
- `scriptCanvasAutoDetectedEmotionWeightDefault`
- `scriptCanvasBookImportEventsBound`
- `scriptCanvasBookImportState`
- `scriptCanvasBrief`
- `scriptCanvasBriefQuestion`
- `scriptCanvasBusy`
- `scriptCanvasBusyActivity`
- `scriptCanvasCastFilter`
- `scriptCanvasChapters`
- `scriptCanvasChatMessages`
- `scriptCanvasCollapsedPanel`
- `scriptCanvasCornerMenuOpen`
- `scriptCanvasCreativeMode`
- `scriptCanvasEpisodeOutline`
- `scriptCanvasEpisodeTargets`
- `scriptCanvasGenerationPreset`
- `scriptCanvasImportVoicePrompt`
- `scriptCanvasLastSubmittedPrompt`
- `scriptCanvasLinePreviewVisibleLimit`
- `scriptCanvasPendingRewrite`
- `scriptCanvasPendingSfxPass`
- `scriptCanvasPendingVoiceAssignmentLabel`
- `scriptCanvasProposedCharacterProfiles`
- `scriptCanvasResizeState`
- `scriptCanvasSelectedCast`
- `scriptCanvasSelectedEditorDock`
- `scriptCanvasSettingsModalOpen`
- `scriptCanvasSourceEditorHeight`
- `scriptCanvasSourceEditorResizeState`
- `scriptCanvasSplit`
- `scriptCanvasTakeFilter`
- `scriptCanvasTimelineExpanded`
- `scriptCanvasTimelineGapSeconds`
- `scriptCanvasTimelineHeight`
- `scriptCanvasTimelineResizeState`
- `scriptCanvasTimelineSyncInFlight`
- `scriptCanvasTimelineSyncNoticeKey`
- `scriptCanvasTimelineSyncTimer`
- `scriptCanvasVoiceAssignmentAttributeFilters`
- `scriptCanvasVoiceAssignmentFilter`
- `scriptCanvasVoiceAssignmentModalOpen`
- `scriptCanvasVoiceAssignmentRole`
- `scriptCanvasVoiceAssignments`
- `scriptCanvasVoiceAssignmentSearch`
- `scriptCanvasVoiceAssignmentSort`
- `scriptCanvasVoiceAssignmentView`
- `scriptCanvasVoiceAssignmentVisibleLimit`
- `scriptCanvasVoiceBrowserLibraryRequested`
- `selectedScriptCanvasChapterId`
- `selectedScriptCanvasSceneId`

Compatibility shims:

- `core.js` defines temporary root-level getters/setters for Script Canvas keys via `defineStateAliases('scriptCanvasState', ...)`.
- `scriptCanvasUtils.js` provides `createScriptCanvasStateDefaults()` and `ensureScriptCanvasState()` for Script Canvas-only test harnesses and installs prototype aliases for the same root keys.
- The prototype aliases preserve older setup code such as `app.selectedScriptCanvasSceneId = ...` while implementation code reads `app.scriptCanvasState.selectedScriptCanvasSceneId`.

Verification:

```powershell
node tests\frontend\check_script_canvas_utils.mjs
node tests\frontend\check_script_canvas_ui_contract.mjs
node tests\frontend\check_script_canvas_markdown_import.mjs
node tests\frontend\check_script_canvas_sound_batch.mjs
node tests\frontend\check_script_canvas_emotion_provenance.mjs
node tests\frontend\check_script_canvas_book_import.mjs
node tests\frontend\check_script_canvas_timeline_preview.mjs
node tests\frontend\check_script_canvas_voice_roles.mjs
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
```

Grep audit:

```powershell
rg -n "this\.(conversationScript|parsedScript|pendingScriptCanvasTimelineSync|scriptCanvasAbortController|scriptCanvasAudioQualityReports|scriptCanvasAutoDetectedEmotionWeightDefault|scriptCanvasBookImportEventsBound|scriptCanvasBookImportState|scriptCanvasBrief|scriptCanvasBriefQuestion|scriptCanvasBusy|scriptCanvasBusyActivity|scriptCanvasCastFilter|scriptCanvasChapters|scriptCanvasChatMessages|scriptCanvasCollapsedPanel|scriptCanvasCornerMenuOpen|scriptCanvasCreativeMode|scriptCanvasEpisodeOutline|scriptCanvasEpisodeTargets|scriptCanvasGenerationPreset|scriptCanvasImportVoicePrompt|scriptCanvasLastSubmittedPrompt|scriptCanvasLinePreviewVisibleLimit|scriptCanvasPendingRewrite|scriptCanvasPendingSfxPass|scriptCanvasPendingVoiceAssignmentLabel|scriptCanvasProposedCharacterProfiles|scriptCanvasResizeState|scriptCanvasSelectedCast|scriptCanvasSelectedEditorDock|scriptCanvasSettingsModalOpen|scriptCanvasSourceEditorHeight|scriptCanvasSourceEditorResizeState|scriptCanvasSplit|scriptCanvasTakeFilter|scriptCanvasTimelineExpanded|scriptCanvasTimelineGapSeconds|scriptCanvasTimelineHeight|scriptCanvasTimelineResizeState|scriptCanvasTimelineSyncInFlight|scriptCanvasTimelineSyncNoticeKey|scriptCanvasTimelineSyncTimer|scriptCanvasVoiceAssignmentAttributeFilters|scriptCanvasVoiceAssignmentFilter|scriptCanvasVoiceAssignmentModalOpen|scriptCanvasVoiceAssignmentRole|scriptCanvasVoiceAssignments|scriptCanvasVoiceAssignmentSearch|scriptCanvasVoiceAssignmentSort|scriptCanvasVoiceAssignmentView|scriptCanvasVoiceAssignmentVisibleLimit|scriptCanvasVoiceBrowserLibraryRequested|selectedScriptCanvasChapterId|selectedScriptCanvasSceneId)\b" frontend\src\modules -S
```

Result: no accidental direct root-state references remained in `frontend/src/modules`.
