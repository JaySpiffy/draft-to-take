# Script Canvas Quality Smoke

Use this smoke test after frontend/backend changes that affect the main Script Canvas workflow.

## Purpose

Verify that the current primary path still works:

```text
Demo/manual text/Import MD -> Script Canvas -> Place Timeline -> Detect Emotions -> Generate Audio -> Judge/Lock -> Export/Download
```

## Preconditions

- The Docker stack is healthy.
- The frontend is available at `http://localhost:3000`.
- The backend is available at `http://localhost:8001`.
- Optional: the Script Analysis provider is connected if testing emotion detection or the experimental AI Thread.
- The local speaker folder contains the voices you intend to use.
- Optional: the `sfx` sidecar is running if this smoke includes SFX/ambience/music cues.
- Avoid private or restricted voice files in screenshots, commits, or public artifacts.

## Steps

1. From Home, click `New Blank Project`.
2. Open `Studio -> Script Canvas`.
3. Confirm the experimental `AI Thread` is hidden by default unless enabled in Settings.
4. Add a short `Speaker: line` script manually, open the bundled demo, or import Markdown with chapters/scenes, emotion rows, and `[[SFX: ...]]` / `[[MUSIC: ...]]` markers.
5. Optional lab check: open Settings, expand `Experimental writing assistant`, enable the AI Thread, then confirm the composer has send/stop controls and the model selector shows the expected analysis model.
6. Optional: ask the assistant for a short multi-scene script using only available speaker labels.
7. Optional: confirm the assistant writes valid `Speaker: line` dialogue and, if asked, chapter/scene structure.
8. Confirm a reasonable project title/save name appears after editing, importing, or autosave.
9. Confirm the next-action strip explains the current step.
10. Click `Place Timeline` for a single scene or `Build Full Episode Timeline` for all scenes.
11. Confirm dialogue clips and any SFX/ambience/music cues appear on the timeline.
12. Click `Detect Active Scene Emotions` or `Detect Timeline Emotions`.
13. Confirm emotion vectors use the official eight-vector order, max `0.5` per emotion, and total `<= 1.5`.
14. Click `Generate Audio`.
15. Wait until all visible dialogue lines have generated audio or an explicit quality state.
16. If SFX/ambience/music cues are present, confirm generation starts after dialogue and produces real assets or clear errors.
17. Run `Judge Takes`.
18. Play several lines directly from the canvas.
19. Lock at least one good line from the canvas.
20. Run `Retry Bad Takes`.
21. Confirm locked lines are preserved.
22. Click a timeline segment and confirm Script Canvas jumps to the matching scene/line when source metadata exists.
23. Export the timeline.
24. Download the exported mix.

## Expected Result

- The browser console has no uncaught frontend errors.
- Backend and frontend containers remain healthy.
- Every generated line has audio or a clear error state.
- Quality badges show useful `pass`, `review`, or `regenerate` triage.
- Emotion vectors are not re-detected over manually set vectors unless explicitly requested.
- Locked lines are not replaced by batch regeneration.
- Script Canvas source metadata can navigate from timeline clips back to script scenes for newly built timelines.
- Longer regenerated dialogue shifts later timeline clips instead of overlapping the next dialogue clip.
- SFX/ambience/music cues, when tested, live on separate timeline tracks and can overlap dialogue.
- The autosaved project appears in `Recent Projects` without reloading an old draft after `New Blank Project`.
- The downloaded WAV opens and plays.

## Recent Baseline

The `2026-04-24` long-form smoke pass completed through the current Script Canvas path:

- 55 voice-linked script lines
- all 55 lines generated
- timeline export/download succeeded
- exported file duration was about `258s` (`4m18s`)
- quality counts were `25 pass`, `22 review`, `8 regenerate`, `0 pending`, `0 missing`

The requested target was `10 minutes`, so this run also documents the current duration limitation: the LLM can under-shoot long episode targets. For long episodes, generate by chapter/scene chunks and check continuity plus actual duration between passes.
