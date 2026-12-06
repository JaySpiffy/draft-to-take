# SFX, Ambience, And Music Generation Smoke

Use this smoke test after changes to SFX Studio, Script Canvas sound cues, or
timeline SFX/ambience/music tracks.

## Current Boundary

MOSS-SoundEffect v2.0 generates SFX and ambience, while ACE-Step 1.5 generates
instrumental music. Both are isolated from IndexTTS2 and from each other. This
smoke verifies real generation, user-owned import, cue placement, and mixing.

## Preconditions

- The normal Docker stack is healthy.
- The `sfx` and `music` profiles are running on an NVIDIA GPU.
- You have one short audio file you are licensed to use for each category you
  want to test.
- You have at least one prepared voice for dialogue testing.

## Steps

1. Open `SFX Studio` and generate one short SFX take. Confirm the first-run MOSS
   loading state remains visible until generation finishes.
2. Generate an ambience bed and an instrumental music bed. Confirm music routes
   to ACE-Step and not the SFX worker.
3. Preview each generated asset, then import one user-owned audio file.
4. Open `Studio -> Script Canvas` and write dialogue plus cue markers:

```text
[[SFX: short wooden door creak | duration=1.5]]
[[AMBIENCE: steady rain on windows | scene]]
[[MUSIC: low uneasy pulse | duration=12]]
```

5. Place the scene or episode on the timeline.
6. Confirm dialogue, SFX, ambience, and music use separate track types.
7. Assign generated or imported assets to their cues and adjust timing.
8. Preview and export the full mix.
9. Check `/api/sfx/status` and confirm `engines.sound.engine` is
   `moss-soundeffect-v2` and `engines.music.engine` is `ace-step-1.5`.

## Expected Results

- Generated and imported files are stored in the correct local libraries.
- Audio previews work.
- Sound tracks can overlap dialogue without breaking dialogue sync.
- The exported mix includes assigned imported audio.
- No Woosh, MusicGen, procedural, or undisclosed fallback runs.
