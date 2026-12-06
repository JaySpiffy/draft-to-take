# Frontend Browser Regressions

This folder is for focused browser regressions around the Studio UI and timeline behavior.

Right now this lane is intentionally lightweight:

- it uses the local `playwright-core` dependency declared in this folder
- it does not depend on `@playwright/test`
- it is meant to reproduce and lock down high-risk UI flows while the Studio redesign is still moving quickly

## Current coverage

- `timeline-segment-move-persistence`
  - seeds a tiny timeline project through the backend API
  - opens the real frontend in Chrome
  - moves a segment in the Timeline Editor
  - verifies the new start time sticks after rerender and page reload
- `script-canvas-timeline-move-persistence`
  - seeds a tiny timeline project through the backend API
  - opens the embedded Script Canvas timeline drawer
  - moves a segment in the Studio surface itself
  - verifies the new start time sticks after rerender and page reload
- `timeline-neighbor-boundary-clamp-persistence`
  - seeds two clips on the same track
  - drags the first clip past the second clip's boundary
  - verifies the visible clamp matches the saved start time after rerender and reload
- `timeline-dense-multitrack-move-selection-persistence`
  - seeds a denser scene with two tracks and four clips
  - moves one clip on the primary track
  - verifies the moved clip stays selected after drag and rerender
  - verifies the saved timing survives reload without disturbing the other clips
- `script-canvas-generated-scene-move-persistence`
  - writes a real Script Canvas scene using prepared speakers
  - clicks `Generate Lines` so the app creates and generates the clips itself
  - moves one generated clip in the embedded timeline
  - verifies the generated scene stays stable after rerender and reload
- `script-canvas-generated-contiguous-layout`
  - generates several lines for the same speaker on one Script Canvas track
  - verifies each generated clip starts exactly where the previous clip ends
  - checks the rendered segment boxes visually touch instead of showing fake padding
- `script-canvas-legacy-project-restore`
  - saves an old-style project payload through the backend project-save API
  - loads it from the current app shell
  - verifies it opens in Script Canvas with the legacy title/script restored
  - verifies the removed Conversation Workflow / Conversation Results panes are not present in the DOM
- `studio-new-blank-project-opens-script-canvas`
  - opens the real Studio hub
  - clicks `New Blank Project`
  - verifies the app lands in the Script Canvas editor with a blank title, blank editor, and default save name
- `timeline-preview-export-arrangement-truth`
  - generates a real clip, moves it on the timeline, and previews the mix
  - captures the export request triggered by `Preview Timeline`
  - measures the first audible sample in the exported WAV
  - verifies the preview mix timing matches the moved clip position
- `script-canvas-regenerate-selected-line-isolated`
  - generates a real Script Canvas scene with multiple clips
  - rewrites one selected line and clicks `Regenerate Line`
  - verifies only that clip is regenerated and the neighboring clips stay unchanged
- `script-canvas-generated-same-track-boundary-clamp`
  - generates several lines for the same speaker so they land on one track
  - drags the first generated clip into the next clip's boundary
  - verifies the embedded timeline clamp is what gets saved after rerender and reload
- `timeline-left-trim-boundary-persistence`
  - seeds a lane with a blocking clip to the left of the target clip
  - trims the target clip's left edge past the allowed boundary when there is no hidden source audio to reveal
  - verifies the handle clamp, saved start time, and saved duration all survive rerender and reload
- `script-canvas-generated-right-trim-boundary-persistence`
  - generates several lines for the same speaker so they land on one Studio track
  - trims the first generated clip's right edge into the next clip's boundary
  - verifies the embedded trim clamp, saved duration, and reload persistence all match
- `timeline-preview-export-right-trim-truth`
  - generates a real clip, trims its right edge, and previews the mix
  - measures the exported WAV duration after the trim
  - verifies the preview/export output respects the trimmed clip length, not just the editor state
- `timeline-preview-export-left-trim-truth`
  - stages a synthetic WAV with leading silence followed by audible tone
  - trims the clip's left edge so the segment gains a real source in-point
  - measures the first audible sample in the exported WAV
  - verifies the preview/export output honors the saved source offset, not just the shifted clip box
- `timeline-drag-anchor-consistency`
  - drags the same clip from different grab points inside the segment
  - verifies the preview and the saved timing still land on the requested left edge
  - guards against "where you clicked inside the segment changes where it drops"
- `timeline-selected-line-regenerate-persistence`
  - opens the dedicated Timeline Editor with a real generated scene
  - rewrites one selected clip through the inline selected-line panel
  - changes the emotion prompt and weight, then regenerates just that clip
  - verifies the updated line, emotion settings, and audio persist without touching neighboring clips
- `timeline-quick-drop-pointerup-persistence`
  - drags a clip quickly with a minimal move-step path
  - verifies the final drop position uses the actual release point, not a stale in-flight preview
  - guards against clips landing at an older position when you drag and release fast

## Prerequisites

- Docker stack running on:
  - `http://localhost:3000`
  - `http://localhost:8001`
- A Chromium browser installed locally
  - the harness prefers Microsoft Edge on this machine
  - then falls back across the other local Chromium candidates
- At least one prepared speaker available through `/api/speakers/`

## Run everything

```powershell
cd tests\frontend
npm install
node .\run_frontend_regressions.mjs
```

## Run one scenario

```powershell
cd tests\frontend
npm install
node .\run_frontend_regressions.mjs timeline-segment-move-persistence
```

## Keep seeded projects for debugging

```powershell
cd tests\frontend
npm install
$env:INDEXTTS_KEEP_FRONTEND_TEST_PROJECTS='1'
node .\run_frontend_regressions.mjs timeline-segment-move-persistence
```

## Artifacts

Failure screenshots are written to:

- `tests/frontend/artifacts/`

## Why this exists

The Studio timeline is now a core workflow surface. Small browser regressions can break:

- clip dragging
- rerender persistence
- page refresh restore behavior
- arrangement playback truthfulness

These tests are meant to give us a tight safety rail around those interactions before we widen coverage.
