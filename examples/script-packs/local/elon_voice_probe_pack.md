# Elon Voice Probe - Local Test Pack

Local-only benchmark script for checking whether the Elon prompt stays clear, steady, and recognizable.

This folder is ignored via `.git/info/exclude`, so it should stay local.

Use this only as clearly labeled synthetic/parody audio. Do not present generated speech as if it were a real recording.

## Why This Pack Exists

- tuned for the weaker Elon prompt we inspected
- shorter declarative lines for steadier cloning
- low-emotion delivery so the voice match can carry the test
- good for comparing `ElonMusk.wav` against `ElonMusk_dense.wav`

## Suggested App Settings

- `Speaker file`: start with `ElonMusk_dense.wav`
- `Preset`: `Clone Fidelity`
- `Use random sampling`: off
- `Global emotion weight`: `0.7`
- `Scene pacing`: balanced
- `Versions per line`: 2
- `Per-line emotion`: keep it calm, analytical, or dry unless a line really needs more color

## Pasteable Script

```text
ElonMusk: The main constraint is not ambition. The main constraint is throughput.
ElonMusk: A prototype can look impressive and still fail the production test.

ElonMusk: The hard part is making a simple thing work the same way every time.
ElonMusk: If a part is unnecessary, the fastest version is to delete it.

ElonMusk: Then you simplify the process. Only after that do you optimize it.
ElonMusk: Speed matters, but speed without clarity just creates expensive confusion.

ElonMusk: People often overvalue the presentation and undervalue the physics.
ElonMusk: If reality disagrees with the slide deck, reality wins immediately.

ElonMusk: That is not pessimism. It is just how engineering stays honest.
ElonMusk: The best signal is whether the system works outside the demo.

ElonMusk: If the robot looks confident while failing, that is still failure.
ElonMusk: A polished mistake is still a mistake. It just costs more.

ElonMusk: Once the fundamentals are correct, progress starts to compound.
ElonMusk: Until then, every shortcut is just delayed friction.
```

## Line IDs For Planning

- `L01` ElonMusk
- `L02` ElonMusk
- `L03` ElonMusk
- `L04` ElonMusk
- `L05` ElonMusk
- `L06` ElonMusk
- `L07` ElonMusk
- `L08` ElonMusk
- `L09` ElonMusk
- `L10` ElonMusk
- `L11` ElonMusk
- `L12` ElonMusk
- `L13` ElonMusk
- `L14` ElonMusk

## Emotion And Timing Plan

Use this as a companion planning block for manual setup or future automation.

```yaml
scene:
  title: "Elon Voice Probe"
  overlap_policy: none
  default_gap_ms: 155
  default_duck_db: -3
  max_auto_overlap_ms: 0

lines:
  - id: L01
    speaker: ElonMusk
    emotion_text: "calm, analytical"
    emotion_weight: 0.68
    start_mode: after_previous
    gap_after_ms: 130
    allow_overlap: false

  - id: L02
    speaker: ElonMusk
    emotion_text: "measured, dry"
    emotion_weight: 0.7
    start_mode: after_previous
    gap_after_ms: 180
    allow_overlap: false

  - id: L03
    speaker: ElonMusk
    emotion_text: "calm, explanatory"
    emotion_weight: 0.68
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L04
    speaker: ElonMusk
    emotion_text: "dry confidence"
    emotion_weight: 0.72
    start_mode: after_previous
    gap_after_ms: 170
    allow_overlap: false

  - id: L05
    speaker: ElonMusk
    emotion_text: "calm, methodical"
    emotion_weight: 0.66
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L06
    speaker: ElonMusk
    emotion_text: "controlled emphasis"
    emotion_weight: 0.72
    start_mode: after_previous
    gap_after_ms: 180
    allow_overlap: false

  - id: L07
    speaker: ElonMusk
    emotion_text: "neutral, technical"
    emotion_weight: 0.66
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L08
    speaker: ElonMusk
    emotion_text: "firm, matter-of-fact"
    emotion_weight: 0.74
    start_mode: after_previous
    gap_after_ms: 190
    allow_overlap: false

  - id: L09
    speaker: ElonMusk
    emotion_text: "calm conviction"
    emotion_weight: 0.7
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L10
    speaker: ElonMusk
    emotion_text: "dry seriousness"
    emotion_weight: 0.72
    start_mode: after_previous
    gap_after_ms: 180
    allow_overlap: false

  - id: L11
    speaker: ElonMusk
    emotion_text: "dry humor"
    emotion_weight: 0.76
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L12
    speaker: ElonMusk
    emotion_text: "flat emphasis"
    emotion_weight: 0.74
    start_mode: after_previous
    gap_after_ms: 180
    allow_overlap: false

  - id: L13
    speaker: ElonMusk
    emotion_text: "calm, forward-looking"
    emotion_weight: 0.7
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L14
    speaker: ElonMusk
    emotion_text: "measured, understated"
    emotion_weight: 0.68
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false
```
