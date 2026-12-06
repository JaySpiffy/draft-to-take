# Language Readiness And Future Dubbing Architecture

## Current Product Boundary

Draft to Take production dialogue is English-only.

- IndexTTS2 renders Script Canvas, audiobook, speech, and timeline dialogue.
- OmniVoice creates reusable prepared synthetic voice WAVs.
- An OmniVoice language option does not make IndexTTS2 production dialogue
  multilingual.
- Local transcription defaults to Whisper Large v3 Turbo. It can auto-detect
  and transcribe multiple source languages or translate speech into English.
  English CUDA inference is qualified; other languages remain unvalidated.
- The lighter `faster-whisper-small.en` pack remains an optional English-only
  transcription provider.
- Future dubbing is disabled and labelled research-only.

The API accepts a declared `production_language` field. English aliases such as
`en-GB` and `English` normalize to `en`. Any other declared language is rejected
before the production TTS model is loaded. The application does not currently
claim to detect the language of arbitrary script text.

## Runtime Contract

`backend/api/language_capabilities.py` is the authoritative runtime
boundary. It defines:

- the current IndexTTS2 production capability record
- the separate OmniVoice prepared-voice role
- the typed future `ProductionDialogueEngine` protocol
- the validation dimensions required before another language can be exposed
- the clear error returned for unsupported declared languages

`GET /api/runtime/language-capabilities` returns the same boundary for Settings
and integrations without loading a speech model. Timeline projects and durable
takes record `production_language` so exports and future migrations retain the
declared language provenance.

## Repeatable Validation Gate

The machine-readable gate lives in
`compliance/language-capability-matrix.json`. A candidate language must provide
linked evidence for every required dimension:

1. pronunciation
2. intelligibility
3. speaker similarity
4. emotion retention
5. punctuation and numbers
6. long-form stability
7. mixed-language behavior
8. hardware reproducibility
9. commercial license review
10. human listening review

Validation uses multiple prepared voices, short and long fixed scripts,
emotionally directed dialogue, numbers and punctuation, mixed-language boundary
cases, Docker GPU, native Windows GPU, and the primary RTX 5070 Ti 16 GB
qualification profile. A
candidate remains unavailable until every row passes and links to recorded
evidence. There are no candidate languages in the current matrix.

## Future Dubbing Chain

A production dubbing feature needs more than a multilingual voice designer. The
minimum end-to-end chain is:

```text
source transcription
-> translation
-> human script review
-> pronunciation review
-> speaker mapping
-> timing adaptation
-> validated production dialogue generation
-> human listening and export QA
```

Any future production dialogue engine must implement the declared engine
capability contract and report its supported languages before generation. The
UI must only offer languages that have passed the matrix. Missing stages or
failed providers must be reported directly; the app must not silently switch to
OmniVoice, neutral speech, a remote service, or another unapproved fallback.

## What Would Change This Boundary

English-only support can change only after all of the following are true:

- a production dialogue engine is selected and pinned
- its code, weights, dependencies, and output terms pass commercial review
- installer and Docker packaging are reproducible
- the language matrix passes on all supported hardware profiles
- human listening evidence is recorded for multiple prepared voices
- transcription, translation, timing, project provenance, and export behavior
  are tested as one workflow
- user-facing docs and capability reporting are updated together

Until then, multilingual generation and dubbing are research topics rather than
product features.
