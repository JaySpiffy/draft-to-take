# Product Polish Plan

Date: 2026-07-12

## Goal

Move Draft to Take from a capable beta to a calm, trustworthy creator tool without adding another major feature surface.

The implementation direction is a **calm production desk**:

- one semantic colour system for light and dark mode;
- counters and empty states derived from the same loaded state;
- readable script roles mapped to prepared voices in Voice Workbench;
- the stateful next action receives the strongest emphasis;
- collapsed production drawers communicate status without competing with the editor;
- native first run explains each long-running stage and leaves useful diagnostics on failure.

## Stage 1: Semantic Theme Foundation

### Work

- Define semantic tokens for page, shell, panel, raised panel, input, subtle, selected, text, muted text, border, focus, status, and shadow colours.
- Flip those tokens once under `body.dark-mode`.
- Migrate the high-traffic Home, Voice Library, Script Canvas, Voice Workbench, SFX Studio, notification, and timeline surfaces to those tokens.
- Repair disabled-control contrast without making disabled actions look enabled.
- Add a reduced-motion rule for transitions and animations.

### Acceptance

- Home onboarding text is readable in both themes.
- Voice Library filter, density, sort, and smart-view controls are readable in both themes.
- Script Canvas no longer appears as an accidental light island inside the dark shell.
- Focus rings remain visible.
- Screenshots pass visual inspection at 1920x1080, 1440x900, and 1280x720.

## Stage 2: Trustworthy State Summaries

### Work

- Make shell counts and landing-page empty states use the loaded voice, project, scene, SFX, ambience, and music collections.
- Hide starter-voice empty prompts once prepared voices exist.
- Make loading states explicit so a temporarily empty collection is not presented as permanent.
- Remove contradictory aggregate counts such as `0 Sound Assets` beside populated sound categories.

### Acceptance

- `No voices yet` cannot appear when the prepared voice collection is populated.
- Sound totals equal SFX + ambience + music counts.
- Loading, error, empty, and ready states are visibly distinct.

## Stage 3: Role And Voice Language

### Work

- Replace instructions that require speaker labels to match voice filenames.
- Explain that scripts use readable roles such as `Narrator`, `Mara`, or `Jonas`.
- Explain that Voice Workbench assigns each role to a prepared voice.
- Keep direct filename matching as an automatic convenience, not a user requirement.
- Align the user manual and authoring guidance with the same wording.

### Acceptance

- Home, Voice Studio, Voice Library, Script Canvas, notifications, and docs all describe the same assignment model.
- Generate blocking tells the user to assign missing roles, not rename everything to filenames.

## Stage 4: Script Canvas Hierarchy

### Work

- Keep all command buttons available; do not reintroduce a hidden `More` menu.
- Group commands into clear production phases and let the computed next action carry the primary blue treatment.
- Keep project name, quality preset, and save together as project controls.
- Make the command area wrap cleanly without horizontal scrolling at laptop widths.
- Reduce visual weight of inactive/advanced actions while preserving labels.
- Make the collapsed timeline show only title, useful status, and expand control.
- Show editing, spacing, preview, and export controls only in the expanded drawer.

### Acceptance

- The next recommended action is obvious within two seconds.
- No command-bar horizontal scroll at 1280px.
- The collapsed timeline does not cover script content or present disabled control clutter.
- Expanded timeline retains undo/redo, spacing, editing, preview, export, and download capabilities.

## Stage 5: Native First Run And Recovery

### Work

- Add a single native setup orchestrator with named stages and progress reporting.
- Reuse existing runtime/model bootstrap scripts rather than duplicating install logic.
- Record progress and failure details under `%USERPROFILE%\DraftToTake\native`.
- Improve update/reinstall messaging and preserve `%USERPROFILE%\DraftToTake\shared`.
- Keep the setup executable free of model weights and user data.
- Keep core dialogue usable when optional sidecars fail, with clear diagnostics for missing optional capabilities.

### Acceptance

- A new user sees the current stage during runtime preparation and model downloads.
- A failure names the failed stage and the diagnostics path.
- Reinstall repairs app/runtime files without redownloading existing model packs or deleting user data.
- Staging/compiler, native smoke, broken-venv repair, and installer contract checks pass.

## Verification

Run after implementation:

```powershell
node tests\frontend\check_syntax.mjs
npm.cmd --prefix tests\frontend run unit
powershell -ExecutionPolicy Bypass -File tools\run_local_checks.ps1
powershell -ExecutionPolicy Bypass -File installer\windows-native\scripts\smoke-native.ps1
powershell -ExecutionPolicy Bypass -File installer\windows-native\scripts\smoke-installer.ps1 -CheckStaging -CheckCompiler
```

Browser smoke:

1. Home in light and dark mode.
2. Voice Start and Voice Library with populated and empty/loading states.
3. Script Canvas with missing roles, ready roles, and placed timeline.
4. Collapsed and expanded timeline at three desktop/laptop viewports.
5. SFX Start and one populated library.

## Out Of Scope

- New AI writing features.
- A framework migration.
- A full DAW rewrite.
- Public release publication.
- Model weights in source control or the installer.
