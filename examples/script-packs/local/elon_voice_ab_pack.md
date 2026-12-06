# Elon Voice A/B - Original vs Dense

Local-only A/B comparison pack for testing the two Elon prompt files directly against each other.

This folder is ignored via `.git/info/exclude`, so it should stay local.

Use this only as clearly labeled synthetic/parody audio. Do not present generated speech as if it were a real recording.

## Voice Mapping

Map the labels like this in the app:

- `ElonMusk` -> `ElonMusk.wav`
- `ElonDense` -> `ElonDense.wav`

## Suggested App Settings

- `Preset`: `Clone Fidelity`
- `Use random sampling`: off
- `Global emotion weight`: `0.7`
- `Versions per line`: 2
- `Scene pacing`: balanced
- `Goal`: compare steadiness, identity, and pacing, not dramatic acting

## Pasteable Script

```text
ElonMusk: The main constraint is not ambition. The main constraint is throughput.
ElonDense: The main constraint is not ambition. The main constraint is throughput.

ElonMusk: A prototype can look impressive and still fail the production test.
ElonDense: A prototype can look impressive and still fail the production test.

ElonMusk: The hard part is making a simple thing work the same way every time.
ElonDense: The hard part is making a simple thing work the same way every time.

ElonMusk: If a part is unnecessary, the fastest version is to delete it.
ElonDense: If a part is unnecessary, the fastest version is to delete it.

ElonMusk: People often overvalue the presentation and undervalue the physics.
ElonDense: People often overvalue the presentation and undervalue the physics.

ElonMusk: If reality disagrees with the slide deck, reality wins immediately.
ElonDense: If reality disagrees with the slide deck, reality wins immediately.

ElonMusk: The best signal is whether the system works outside the demo.
ElonDense: The best signal is whether the system works outside the demo.

ElonMusk: A polished mistake is still a mistake. It just costs more.
ElonDense: A polished mistake is still a mistake. It just costs more.
```

## What To Listen For

- `ElonDense` should usually sound steadier and less stop-start
- `ElonOriginal` may drift more on pacing or identity
- if `ElonDense` sounds too chopped, keep it only as a fallback and go get a cleaner source clip

## Line IDs For Planning

- `L01` ElonMusk
- `L02` ElonDense
- `L03` ElonMusk
- `L04` ElonDense
- `L05` ElonMusk
- `L06` ElonDense
- `L07` ElonMusk
- `L08` ElonDense
- `L09` ElonMusk
- `L10` ElonDense
- `L11` ElonMusk
- `L12` ElonDense
- `L13` ElonMusk
- `L14` ElonDense
- `L15` ElonMusk
- `L16` ElonDense

## Emotion And Timing Plan

```yaml
scene:
  title: "Elon Voice A/B"
  overlap_policy: none
  default_gap_ms: 160
  default_duck_db: -3
  max_auto_overlap_ms: 0

lines:
  - id: L01
    speaker: ElonMusk
    emotion_text: "calm, analytical"
    emotion_weight: 0.68
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L02
    speaker: ElonDense
    emotion_text: "calm, analytical"
    emotion_weight: 0.68
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L03
    speaker: ElonMusk
    emotion_text: "measured, dry"
    emotion_weight: 0.7
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L04
    speaker: ElonDense
    emotion_text: "measured, dry"
    emotion_weight: 0.7
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L05
    speaker: ElonMusk
    emotion_text: "calm, explanatory"
    emotion_weight: 0.68
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L06
    speaker: ElonDense
    emotion_text: "calm, explanatory"
    emotion_weight: 0.68
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L07
    speaker: ElonMusk
    emotion_text: "dry confidence"
    emotion_weight: 0.72
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L08
    speaker: ElonDense
    emotion_text: "dry confidence"
    emotion_weight: 0.72
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L09
    speaker: ElonMusk
    emotion_text: "neutral, technical"
    emotion_weight: 0.66
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L10
    speaker: ElonDense
    emotion_text: "neutral, technical"
    emotion_weight: 0.66
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L11
    speaker: ElonMusk
    emotion_text: "firm, matter-of-fact"
    emotion_weight: 0.74
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L12
    speaker: ElonDense
    emotion_text: "firm, matter-of-fact"
    emotion_weight: 0.74
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L13
    speaker: ElonMusk
    emotion_text: "calm conviction"
    emotion_weight: 0.7
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L14
    speaker: ElonDense
    emotion_text: "calm conviction"
    emotion_weight: 0.7
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L15
    speaker: ElonMusk
    emotion_text: "dry seriousness"
    emotion_weight: 0.72
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L16
    speaker: ElonDense
    emotion_text: "dry seriousness"
    emotion_weight: 0.72
    start_mode: after_previous
    gap_after_ms: 260
    allow_overlap: false
```
