# Local Transcription Smoke

Use one clean English two-speaker recording, one non-English recording with a
verified reference transcript, and one noisy or overlapping sample for the
review path.

1. Open `Audio Tools -> Local Transcription`.
2. Confirm Whisper Large v3 Turbo is selected, source language defaults to
   `Auto-detect`, and the page shows no selected recording.
3. Import the clean English recording, leave speaker turns enabled, keep
   `Transcribe in the source language`, and start with `Automatic` device.
4. Confirm the source-preserved message appears before model loading, progress
   advances, and Cancel is visible while work is active.
5. Let the job complete. Confirm timestamps, word confidence, speaker
   confidence, and readable role fields are visible.
6. Correct one word, rename both speakers, save, refresh the page if practical,
   and confirm the corrections remain.
7. Create a Script Canvas draft. Confirm Draft to Take asks before replacing
   unsaved work, opens a new draft, preserves readable roles, and does not
   pretend voices are already assigned.
8. Start the noisy sample, cancel it, and retry the preserved source.
9. Exercise a speaker-segmentation failure or unavailable-pack state. Confirm
   the transcript remains available with an explicit warning and unidentified
   speakers; no second provider should start.
10. Check light and dark modes at 2560x1440 and a laptop-width viewport. Ensure
    all labels, progress, warnings, transcript text, and buttons remain visible.
11. Import the non-English fixture twice: first transcribe in the source
    language, then choose `Translate speech to English`. Confirm the detected
    source language, task, source/runtime model revisions, and outputs are
    recorded. Treat this as validation evidence, not a general quality claim.
12. Select Faster Whisper Small English and confirm non-English language and
    translation controls are disabled and rejected by the API if forced.
13. Confirm SpeechBrain is the default speaker-identification provider. With
    the optional pyannote profile disabled, Community-1 must be visibly
    unavailable rather than silently selected.
14. In a gated-access Docker test, enable Community-1 explicitly, transcribe a
    multi-speaker fixture, and confirm the job records Community-1 provenance,
    anonymous labels, no fabricated confidence, and exclusive-turn alignment.
    Stop release qualification if model access, CUDA inference, or listening
    evidence is missing.

Record the job ID, provider/model revisions, duration, device, warnings, browser
console output, and backend logs in the phase evidence file.
