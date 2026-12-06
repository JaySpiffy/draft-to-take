# Draft to Take User Manual

This manual covers both the **Windows Native Installer** (`DraftToTake.bat` at `http://127.0.0.1:3000`) and the **Docker Compose** stack (`docker\start.bat` at `http://localhost:3000`). The main workflow is:

```text
Studio -> Script Canvas -> Timeline -> Download Mix / Video
```

Older saved projects open into Script Canvas through compatibility loading. New work starts in Script Canvas, while **Cast & World**, **Voices**, **SFX**, **Transcribe & Tools**, and **Settings** each have dedicated pages in the left navigation.

## Quick Start

1. Start Draft to Take via the Windows shortcut / `DraftToTake.bat` (`http://127.0.0.1:3000`) or `docker\start.bat` (`http://localhost:3000`).
2. Open `Starter Guide & Demo Projects` on **Home** if you want a ready-made short scene to inspect first, or reopen recent work right from **Recent Projects**.
4. Add prepared speaker WAV files in `shared/audio/speakers`, create synthetic voices in `Voices`, or prepare a source clip into a reusable voice.
5. Open `Studio -> Script Canvas` and choose the creative flow: Script, Audiobook, or Speech.
6. Paste `Speaker: line` text directly into the canvas, open the demo, or import a Markdown script.
7. Keep readable script roles such as `Narrator`, `Mara`, or `Jonas`, then use Voice Workbench to assign a prepared voice to each role.
8. Follow the Script Canvas next-action strip: assign voices, place the timeline, generate, judge, and export.
9. Use chapters and scenes for longer scripts.
10. Place the active scene or full episode on the timeline.
11. Detect emotions if you want Qwen to set IndexTTS2 delivery vectors.
12. Generate dialogue and any SFX/ambience/music cues.
13. Judge takes, listen, lock the good lines, and retry weak unlocked lines.
14. Download the final mix from the timeline controls.

## Local Transcription (`Transcribe & Tools`)

Use `Transcribe & Tools -> Transcribe Audio to Script` to turn an existing recording into an
editable Script Canvas draft (or switch to `Batch Format Converter` to convert and normalize local audio files).

1. Choose a WAV, MP3, FLAC, M4A/AAC, OGG/Opus, WebM, AIFF, or MP4 file.
2. Choose Whisper Large v3 Turbo for multilingual transcription, then leave
   source language on `Auto-detect` or select the known language. Choose
   `Translate speech to English` only when an English transcript is wanted.
   The lighter Faster Whisper Small option accepts English transcription only.
3. Leave `Identify editable speaker turns` enabled for a multi-speaker
   recording. Keep `SpeechBrain editable baseline` for the installed default.
   Docker users who deliberately enable the optional Community-1 profile and
   complete its gated Hugging Face access can select `pyannote Community-1`.
   If you know the number of speakers, choose it; otherwise leave automatic
   detection selected.
4. Choose `Automatic`, `CPU`, or `NVIDIA GPU`, then press `Transcribe Recording`.
5. Follow the visible stage and progress bar. `Cancel` stops after the current
   safe audio chunk. The imported source is preserved before model work starts.
6. If a job fails or is cancelled, use `Retry Preserved Source`; you do not
   need to select the recording again.
7. Review every speaker cluster and change labels such as `Speaker 1` into
   readable roles such as `Mara`, `Jonas`, or `Narrator`.
8. Correct any misheard words and press `Save Corrections`.
9. Press `Create Script Canvas Draft`. Draft to Take starts a new editable
   draft instead of overwriting the open project. Assign prepared voices in
   Voice Workbench before generation.

Whisper Turbo has been qualified locally with English audio. Its multilingual
and speech-to-English controls follow the upstream model contract, but other
languages still need human review. Speaker segmentation is an editable first
pass, not proof of a person's identity. Low-confidence and unidentified rows
must be reviewed by a human, especially with noise, overlap, or distant speech.
Community-1 remains anonymous too and does not report speaker confidence or
verify anyone's identity. If the selected provider fails, Draft to Take keeps
the transcript and does not silently run the other provider.

## Language And Dubbing Readiness

Draft to Take production dialogue currently supports English only.

- IndexTTS2 renders all Script Canvas, audiobook, speech, and timeline dialogue.
- OmniVoice creates prepared synthetic voice WAVs; it does not render the final
  script and does not make production dialogue multilingual.
- Settings -> `Language & Dubbing Readiness` shows the active production engine,
  supported language, Voice Designer boundary, and future dubbing status.
- English labels such as `English`, `en-GB`, and `en-US` normalize to the same
  production language. A request declaring another language is blocked before
  IndexTTS2 loads.
- Draft to Take does not currently detect arbitrary script language. Keep
  production scripts English; foreign names may still need a Pronunciation
  Dictionary rule and human listening.
- Multilingual generation and dubbing remain research-only until a production
  engine and the complete transcription, translation, timing, generation, and
  listening chain pass the recorded validation matrix.

## Native Windows Maintenance

`Settings` is organized into four focused tabs (`Models & Runtime`, `Writing & Dictionary`, `Appearance & Storage`, and `Updates`):

- `Updates` checks the official GitHub release channel only when you press
  `Check for Updates`. An update can be downloaded only when its release
  manifest supplies an exact size and SHA-256 (`Download Verified Update`).
  `Install Update` stays hidden until that verification succeeds.
- `Models & Runtime` includes Script Analysis Provider settings, TTS Runtime,
  Language & Dubbing Readiness, and `Model Manager` (`Script AI`, `Voice
  Designer`, `Dialogue`, `Visuals`, and `Installed` views).
- Voice Designer keeps OmniVoice as the managed free-beta default. Advanced
  users can connect a compatible user-managed local service, enter its model
  identifier, test it, and use it for the current project. `Unverified` means
  Draft to Take has not reviewed that model's licence, commercial rights,
  capabilities, or output quality.
- The `Installed` view shows whether each capability is ready, missing, partly
  downloaded, or damaged. Use `Install`, `Repair`, or `Install or Repair Full
  Studio` without reinstalling the app.
- Long model downloads show the current pack, pack count, and pinned download
  size. `Cancel` stops the active job rather than leaving an indefinite spinner.
- Optional manager-owned packs can be removed to recover disk space. Projects,
  prepared voices, source clips, generated audio, and exports remain in the
  shared data folder. The required IndexTTS2 dialogue pack cannot be removed
  from the app.
- Running the Windows setup again updates or repairs the app in place. Shared
  models and user work are reused and are not installed twice.

Docker users receive updates through versioned container images. The Windows
updater and native Model Manager correctly report that their actions are not
available while the app is running through Docker.

## Home And Projects

- `New Blank Project` clears the active Script Canvas draft, chat thread, linked timeline state, and locally cached draft session.
- `Try Demo Project` opens a bundled short scene with dialogue plus SFX, ambience, and music markers. It stays local until you press `Save Project`.
- `Open Script Canvas` opens the current Studio canvas without changing saved projects.
- `Recent Projects` shows saved sessions from `shared/data/project_saves`.
- Script Canvas can derive a project title from AI-generated work and autosave it.
- Autosaved projects preserve title, chat thread, chapter/scene structure, selected cast, generation preset, and timeline links.
- If an old project appears after `New Blank Project`, hard refresh once before assuming backend data is wrong.

## Script Canvas

Script Canvas is the main writing-to-audio surface.

### Creative Flow

- `Script / Episode` is for chapter and scene based dialogue, sitcoms, plays, podcasts, and screen-style work.
- `Audiobook` is for book chapters and page-sized narration sections, so long prose can be processed page by page instead of as scenes.
- `Speech / Monologue` is for speeches, talks, presentations, and single-speaker pieces split into sections and spoken beats.
- Saved projects remember the selected flow. The normal public workflow does not require the experimental AI Thread.

### Advanced Experimental AI Thread

- The visible AI Thread is a lab feature, experimental, and off by default.
- Leave it off for the normal manual/demo/import Script Canvas workflow.
- Enable it only from `Settings -> Script Analysis Provider -> Experimental writing assistant -> Enable experimental AI Thread in Script Canvas`.
- When enabled, use the chat composer to ask for a plan, request a scene, continue a chapter, or rewrite selected text.
- `Send` and `Stop` live inside the chat box.
- The model selector uses your configured Script Analysis provider.
- The refresh button reloads available local analysis models.
- The assistant should use clear, consistent script-role labels. Those roles can be assigned to prepared voices later in Voice Workbench.
- The assistant should write short, speakable lines and split long thoughts at natural punctuation.
- When the assistant asks a question, answer in the thread or use the quick-choice buttons.
- Production actions stay on the canvas and timeline, not as permanent LLM action buttons.

### Layout

- When the experimental AI Thread is enabled, it is separated from Script Canvas by a draggable vertical divider.
- `Collapse AI` gives the canvas more room.
- `Collapse Canvas` gives the AI Thread more room.
- `Double View` returns to the side-by-side layout.
- With the AI Thread off, Script Canvas opens as one clean production surface.
- The left Studio tool rail currently exposes working sections only: `Edit`, `Chapters`, and `Voices`.

### Chapters And Scenes

- Use `Chapters` to create or rename chapters and scenes.
- The active scene controls the script shown in the raw editor.
- Scene metadata can include summary, narrator setup, target length, emotion strength, and linked timeline ID.
- For longer episodes, continue scene by scene with a short story-so-far summary.
- Keep narrator lines as normal `Narrator: text` lines when you want narration rendered by TTS.
- Markdown import can create chapters/scenes, attach manual emotion vectors, and preserve SFX/ambience/music markers.

### Canvas Review

- The canvas expects production lines in `Speaker: text` format.
- The text before the colon is always treated as a voice role. If prose contains a colon, keep the role label explicit, for example `Narrator: The automated response blared from overhead speakers. "All systems nominal."` instead of `The automated response blared from overhead speakers: All systems nominal.`
- The next-action strip shows the safest current step, from assigning voices through export.
- Script roles do not need to match prepared voice filenames. Script Canvas offers `Assign Voices` for normal casting and `Rename Speaker Label` only when the script label itself is wrong.
- In Voice Workbench, select a missing role, audition prepared voices, then click or drag one onto that role. This lets readable script roles use real prepared voice files without renaming the script.
- `Place Timeline` turns the active scene into dialogue clips and placeholder sound cues.
- `Build Full Episode Timeline` places every drafted chapter and scene into one timeline project.
- `Detect Active Scene Emotions` applies Qwen-generated IndexTTS2 vectors to the active scene.
- `Detect Timeline Emotions` applies vectors across the loaded Script Canvas timeline.
- `Generate Audio` renders missing dialogue. MOSS generates SFX/ambience and ACE-Step generates instrumental music; imported assets can be placed and mixed through the same timeline workflow.
- `Judge Takes` scores existing placed audio without regenerating it.
- The take filter row can show all lines, lines needing audio, flagged review takes, locked takes, or script lines not yet placed.
- Each line gives a plain reason when something needs attention, such as missing voice, not placed, missing audio, judge not run, low similarity, too quiet, clipping, or silence gaps.
- `Play` previews a generated line.
- `Lock` protects a good take from batch regeneration.
- `Regenerate` reruns one unlocked line.
- Generating the same line again keeps the previous audio as a durable take.
  Open the selected-line inspector to play A and B, make an older take active,
  reject or restore alternatives, and lock the chosen result. These choices
  remain after a reload.
- `Reject` is reversible. `Delete` permanently removes one unlocked saved take
  and its unreferenced generated WAV. The app blocks deletion of a final take,
  a locked take, or the only usable active take, and clears arrangement undo
  history after deletion so a removed audio file cannot return as a broken
  reference.
- `Retry Bad Takes` preserves locked and passing lines while rerunning unlocked missing/review/regenerate lines.
- Quality badges are triage signals; human listening is still the final decision.
- The raw editor remains available underneath the cleaner production-line view.
- If script edits make the timeline stale, use `Update Matched Clips` for safe one-line text edits or `Rebuild Scene` when line count, speaker order, or clip identity changed.
- If you manually set emotion sliders on a line, `Generate Audio` should not overwrite them unless that clip has no vectors.

### Performance Direction

Select a placed dialogue clip to direct how its next take should be delivered.
The same Performance Direction panel appears from Script Canvas and the expanded
timeline.

- Choose `This line`, `This scene`, or `Whole project`. A line overrides its
  scene, and a scene overrides the project default.
- `Pacing` changes the generated audio rate from 85% to 115%. It does not edit
  the written line.
- `Performance intensity` controls the existing IndexTTS2 emotion weight.
- `Direction method` can use the prepared voice default, a separate text prompt,
  or the official manual emotion sliders.
- `Emotional direction`, `Delivery notes`, and `Emphasis phrases` are sent to
  IndexTTS2 only with `Text prompt (advanced)`. They remain separate from the
  spoken script, so production notes are not read aloud.
- `Pause before` and `Pause after` change timeline spacing. They are arrangement
  controls, not hidden words or unsupported engine parameters.
- A saved user direction is authoritative. Running Qwen emotion detection later
  may fill undirected lines, but it does not replace the user direction.
- `Generate Directed Take` preserves the previous take and records the exact
  effective scope, pacing, emotion settings, direction source, and engine-applied
  controls with the new take for later A/B comparison.

### Pronunciation Dictionary

Use `Settings -> Pronunciation Dictionary` for names, abbreviations, or words
that IndexTTS2 should receive differently from the readable script.

- `This project` rules travel with the current saved project, draft session,
  and Script Canvas timeline.
- `Every project` rules are stored in the shared Draft to Take data folder and
  apply unless the current project defines the same written word.
- Enter the text as it appears under `Written in script`, then enter the
  literal spelling IndexTTS2 should receive under `Say as`.
- `Match whole words only` prevents a short rule from changing part of a longer
  word. `Case sensitive` limits a rule to the exact capitalization.
- `Preview Spoken Text` shows the unchanged script beside the text that will be
  sent to IndexTTS2.
- Script Canvas shows a `Pronunciation` badge when rules affect a line. Click
  it to bypass or re-enable all dictionary rules for that placed line before
  regenerating.
- Existing audio is never changed silently. Regenerate the line when you want
  a newly added, edited, disabled, or bypassed rule to affect the take.
- Rules are literal text aliases, not phoneme controls. Use readable spellings
  such as `A P I` or `Ash-ling`; phoneme syntax is not currently supported.

### Markdown Import

Use `Import MD` when you want to prepare a script outside the LLM or keep precise structure under source control.

- Use headings for chapters and scenes.
- Use normal `Speaker: line` entries for dialogue.
- Keep narration under a chosen voice role such as `Narrator:`. A long sentence before a colon becomes a new script role and will need a voice assignment.
- Optional emotion rows can set the official IndexTTS2 vector order: `joy`, `anger`, `sadness`, `fear`, `disgust`, `low_mood`, `surprise`, `calm`.
- Each emotion is clamped to `0.5`, and the total vector sum is capped at `1.5`.
- Place inline cues where sound should happen: `[[SFX: short metal latch click | duration=1.2]]`, `[[AMBIENCE: steady rain outside, no voices | scene]]`, or `[[MUSIC: low dread pulse | duration=12]]`.
- Imported SFX, ambience, and music cues become separate timeline tracks so they can overlap dialogue.
- Ambience is for scene-wide environment beds. It usually does not need a duration because the timeline stretches it to the current scene and loops a shorter generated bed during export.
- Prefer `AMBIENCE` in scripts for background beds. `AMBIANCE`, `BACKGROUND`, and `BG` are accepted aliases, but the UI labels the track as Ambience.

### Timeline Drawer And Export

- The bottom timeline drawer shows generated clips in sequence.
- The drawer can expand/collapse and has a resize handle.
- Use playback to check timing before export.
- Clicking a Script Canvas-sourced timeline clip jumps back to the matching chapter, scene, and line when source metadata exists.
- Dialogue, SFX, ambience, and music can occupy separate tracks and overlap in time.
- Regenerated dialogue can push later timeline clips forward if the new take is longer than the old estimate.
- Export/download creates the final mix.
- If a generated episode is shorter than requested, continue with the next scene rather than forcing one giant generation.

## Voices

Voices is the home for reusable audio assets. A voice is the prepared WAV and label that Script Canvas uses for matching `Speaker: line` text.

- `Create Voice` makes a reusable prepared WAV through the project's selected
  Voice Designer. OmniVoice is the managed free-beta default; a tested
  compatible local service can be selected in Model Manager.
- `Voice Library` lists prepared speaker prompts from `shared/audio/speakers`.
- `Source Clips` lists raw clips from `shared/audio/source_clips`.
- Source clip prep can trim, normalize, diagnose, and promote a raw clip into the reusable voice library.
- Voice rows identify whether the asset came from AI synthesis or audio cloning/source prep so large libraries stay easier to scan.
- Voice, source-clip, SFX, ambience, and music libraries support `Compact`, `Roomy`, and `Grid` views. Grid view shows compact cards, up to five per row on wide screens, while the side inspector keeps full metadata readable.
- Select a voice or source clip to see its full details and actions in the inspector. Use library delete actions when you need to remove old prepared voices or source clips from disk.
- With OmniVoice selected, synthetic voice creation can generate a prepared
  WAV from the adult/teen preset controls for gender, age, pitch, style, and
  English accent. With a compatible local provider selected, its trusted
  contract receives the voice prompt and sample text instead. In both cases,
  the prepared WAV is still used by IndexTTS2 in Script Canvas.
- A selected compatible provider that is unavailable or reports the wrong
  protocol/model fails directly. Draft to Take does not silently switch the
  project back to OmniVoice.
- Advanced baseline generation is available from the backend container: `python3 backend/scripts/generate_synthetic_voice_baseline.py --dry-run` shows the full matrix, and running without `--dry-run` creates the voices. The full UI-safe matrix is 480 voice recipes; `--takes-per-combo 3` creates 1,440 variant voice files. Use `--limit`, `--offset`, and the default `--skip-existing` resume behavior when building it over multiple sessions.
- The app does not include bundled voice clones or private speaker packs.

## Legacy Character Profiles

Older builds included a separate Characters workspace for cast profiles. The normal public workflow no longer asks users to create characters.

- Use readable roles directly in Script Canvas and assign them to prepared voices in Voice Workbench.
- Keep `Speaker: line` labels simple and consistent across the script; they do not need to match voice filenames.
- Existing saved projects that contain character profile data should still load through compatibility paths.
- Use the experimental AI Thread only when deliberately testing advanced writing/profile behavior.

## Speaker Prep

Speaker Prep now lives under the Voices flow. Use it when a voice sounds weak, noisy, robotic, unstable, or less faithful than expected.

### Source Clip Intake

- `Audio File` uploads a local source clip.
- `Optional Save Name` gives the uploaded clip a cleaner filename.
- `Upload Source Clip` imports the clip into the source library.
- `Refresh Clips` reloads source clips from disk.
- Good prompt clips are usually `8 to 20 seconds`, one clear speaker, low noise, and natural pacing.

### Diagnostics

- `Diagnose` runs clone-readiness checks on a clip.
- The score badge gives a quick readiness summary.
- Recommendations explain what to fix before cloning.
- `Apply Recommended Prep` copies recommended cleanup settings into the prep controls.
- `Use Suggested Trim` applies the diagnostic trim window.

### Prepare Clip

- `Trim Start` and `Trim End` isolate the strongest speaking section.
- `Output Name` controls the saved filename.
- Save prepared output to either `shared/audio/speakers` or `shared/audio/source_clips`.
- `Convert to mono` is the safest speaker-prompt default.
- `Normalize loudness` helps weak clips.
- `Noise cleanup` can help noisy clips, but too much cleanup can make clones less natural.
- `Vocal isolation` is a rescue tool for messy clips, not a default.
- `Prepare And Create Speaker` saves the processed result as a live speaker prompt.

## SFX Studio

SFX Studio manages local SFX, ambience, and music libraries.

- Open `Import Audio`, choose a WAV, MP3, FLAC, OGG, or M4A file, choose its
  library, and optionally give it a clearer display name.
- Only import audio you own or are licensed to use. Files stay on this computer.
- Imported assets can be auditioned, locked, placed, mixed, and deleted through
  the same workflow as generated assets.
- MOSS-SoundEffect v2.0 generates SFX and ambience; ACE-Step 1.5 generates
  instrumental music. First use downloads their pinned official models and can
  take several minutes.
- The workers unload after a batch by default so IndexTTS2 can reclaim GPU
  memory. There is no Woosh, MusicGen, or procedural fallback.
- Script Canvas can batch-generate SFX, ambience, and music markers after dialogue generation.
- SFX, ambience, and music are timeline assets, not dialogue clips, so they can overlap spoken lines.
- SFX, ambience, and music libraries have compact, roomy, and grid views so large libraries do not become one giant wall of full-width cards.
- Select a sound asset to open the inspector with prompt, filename, duration, size, engine, status, and actions.
- Use `Delete` from a sound library row/card or the inspector to remove a generated SFX, ambience, or music asset and its metadata.
- Large imported scripts can batch up to 200 sound cues; if you have more than that, split the episode into smaller sound-design passes.

## Embedded Timeline

The old standalone Timeline Editor page has been retired. Timeline work now happens inside Script Canvas so writing, cue placement, audio generation, preview, export, and download stay in one flow.

- Place the active scene or the full episode from Script Canvas.
- Add dialogue, SFX, ambience, and music tracks.
- Move clips in time and shape overlaps.
- Generate missing or selected dialogue audio.
- Batch optional SFX, ambience, and music cues after dialogue.
- Preview and export the final arranged scene.
- Download the rendered mix from the embedded timeline controls.

## Older Saved Projects

Older project-save files are still worth keeping. When opened from `Recent Projects`, they should restore their title and script into Script Canvas rather than requiring the removed Conversation Workflow or Conversation Results screens.

If an old project does not restore as expected:

- hard refresh once to clear a stale frontend bundle
- confirm the save still exists in `shared/data/project_saves`
- open the project from `Recent Projects` again
- rebuild the current Script Canvas timeline with `Place Timeline` if old source metadata is missing

## Runtime Folders

- `shared/audio/speakers` - live speaker prompts.
- `shared/audio/speakers_backups` - backups of replaced speakers.
- `shared/audio/source_clips` - raw prep clips.
- `shared/audio/sfx` - generated/imported SFX assets.
- `shared/audio/ambience` - generated/imported ambience beds.
- `shared/audio/music` - generated/imported music assets.
- `shared/audio/outputs` - final exports.
- `shared/audio/temp_conversation_segments` - per-line temporary generation audio. The folder name is historical.
- `shared/data/project_saves` - saved projects.
- `shared/data/timeline_projects` - saved timelines.
- `shared/models/checkpoints` - IndexTTS2 model files.

## Quality Notes

- Use clean, dry source clips before blaming the model.
- Keep random sampling off when voice identity matters.
- Use natural punctuation and sentence casing.
- Split long lines at natural breath points.
- Qwen emotion vectors are useful, but overdriving them can hurt stability. Manual sliders cap each emotion at `0.5`, and the IndexTTS2 vector total cannot exceed `1.5`.
- Imported sound assets should still be auditioned and locked before final export. Future model-generated sound takes will require the same human review.
- The automatic judge is a practical safety net, not a replacement for listening.
- Lock good takes before retrying bad ones.

## Local Network Use

From another PC on the same private network, open:

```text
http://<this-computer-lan-ip>:3000
```

If Windows blocks the connection, allow port `3000` on the private network profile.

## If The UI Changes

Update this manual first, then add fresh screenshots or videos only when they show the current Script Canvas-first product. Avoid reintroducing old workflow media as primary documentation.
