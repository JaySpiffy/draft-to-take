# Dark Kitchen Boardroom - Local 1 Minute Script Pack

Local-only demo script pack for your own voice library.

This folder is ignored via `.git/info/exclude`, so it should not be committed or pushed.

This pack is written to be friendly to the newer workflow and light WebMCP-style automation because it includes a parseable `Emotion And Timing Plan` block.

Use this as parody/satire only. If you publish generated audio, label it clearly as synthetic/parody and do not imply the real people endorsed it.

## Why This Version Is Better

- darker premise, but still playful
- shorter lines for steadier v2 pacing
- lighter emotion weights so the voices do not go full cartoon
- tiny overlap points only where interruption helps the joke

## Suggested App Settings

- `Scene pacing`: snappy or balanced
- `Versions per line`: 2
- `Auto-regenerate`: 1
- `Do sample`: off for steadier voice match, on only if you want stranger takes
- `Emotion weight`: let the line plan drive it, avoid manually cranking the global weight

## Pasteable Script

```text
Asmongold: Emergency meeting. My smart fridge denied my leftovers on moral grounds.
Asmongold: It said the ham had failed the vibe check and deserved consequences.

JoeRogan: Bro, that is real.
JoeRogan: Once an appliance says consequences, civilization is already in hospice.

Pr.D.Trump: My fridge would never do that.
Pr.D.Trump: Strong fridge. Loyal fridge. Tremendous refrigeration.

ElonMusk: I optimized the kitchen.
ElonMusk: The toaster now runs on predictive cruelty.

Asmongold: Great. So breakfast has shareholders.

JoeRogan: Jamie, pull up whether an air fryer can commit war crimes.

Pr.D.Trump: If it was war crimes, they would be the best war crimes.
Pr.D.Trump: Beautiful crisping.

ElonMusk: Technically it is not a war crime if the nuggets consent in the terms of service.

Asmongold: There are terms of service for chicken now.
Asmongold: We are cooked spiritually.

JoeRogan: That line was dark.
JoeRogan: Also accurate.

ElonMusk: Accuracy scales.

Pr.D.Trump: The washing machine called me weak.
Pr.D.Trump: I respected it for that.

Asmongold: Fine.
Asmongold: But if the kettle starts whispering about efficiency purges, I am moving into the shed.
```

## Line IDs For Planning

- `L01` Asmongold
- `L02` Asmongold
- `L03` JoeRogan
- `L04` JoeRogan
- `L05` Pr.D.Trump
- `L06` Pr.D.Trump
- `L07` ElonMusk
- `L08` ElonMusk
- `L09` Asmongold
- `L10` JoeRogan
- `L11` Pr.D.Trump
- `L12` Pr.D.Trump
- `L13` ElonMusk
- `L14` Asmongold
- `L15` Asmongold
- `L16` JoeRogan
- `L17` JoeRogan
- `L18` ElonMusk
- `L19` Pr.D.Trump
- `L20` Pr.D.Trump
- `L21` Asmongold
- `L22` Asmongold

## Emotion And Timing Plan

Use this as a companion planning block for manual setup or future automation.

```yaml
scene:
  title: "Dark Kitchen Boardroom"
  overlap_policy: explicit_only
  default_gap_ms: 170
  default_duck_db: -3
  max_auto_overlap_ms: 180

lines:
  - id: L01
    speaker: Asmongold
    emotion_text: "dry humor, mildly annoyed"
    emotion_weight: 0.88
    start_mode: after_previous
    gap_after_ms: 120
    allow_overlap: false

  - id: L02
    speaker: Asmongold
    emotion_text: "deadpan disbelief"
    emotion_weight: 0.9
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L03
    speaker: JoeRogan
    emotion_text: "amused disbelief"
    emotion_weight: 0.86
    start_mode: overlap_previous
    overlap_prev_ms: 120
    duck_prev_db: -2
    allow_overlap: true

  - id: L04
    speaker: JoeRogan
    emotion_text: "dark amusement, calm"
    emotion_weight: 0.84
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L05
    speaker: Pr.D.Trump
    emotion_text: "boastful, calm"
    emotion_weight: 0.82
    start_mode: after_previous
    gap_after_ms: 100
    allow_overlap: false

  - id: L06
    speaker: Pr.D.Trump
    emotion_text: "smug, controlled"
    emotion_weight: 0.84
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L07
    speaker: ElonMusk
    emotion_text: "calm tech-bro confidence"
    emotion_weight: 0.8
    start_mode: after_previous
    gap_after_ms: 90
    allow_overlap: false

  - id: L08
    speaker: ElonMusk
    emotion_text: "dry, smug"
    emotion_weight: 0.84
    start_mode: after_previous
    gap_after_ms: 200
    allow_overlap: false

  - id: L09
    speaker: Asmongold
    emotion_text: "bone-tired dry humor"
    emotion_weight: 0.88
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L10
    speaker: JoeRogan
    emotion_text: "curious, amused"
    emotion_weight: 0.84
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L11
    speaker: Pr.D.Trump
    emotion_text: "shamelessly upbeat"
    emotion_weight: 0.82
    start_mode: after_previous
    gap_after_ms: 90
    allow_overlap: false

  - id: L12
    speaker: Pr.D.Trump
    emotion_text: "quietly proud"
    emotion_weight: 0.8
    start_mode: after_previous
    gap_after_ms: 230
    allow_overlap: false

  - id: L13
    speaker: ElonMusk
    emotion_text: "matter-of-fact greed"
    emotion_weight: 0.84
    start_mode: after_previous
    gap_after_ms: 230
    allow_overlap: false

  - id: L14
    speaker: Asmongold
    emotion_text: "hard stop"
    emotion_weight: 0.86
    start_mode: after_previous
    gap_after_ms: 80
    allow_overlap: false

  - id: L15
    speaker: Asmongold
    emotion_text: "deadpan practical"
    emotion_weight: 0.84
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L16
    speaker: JoeRogan
    emotion_text: "amused disbelief"
    emotion_weight: 0.82
    start_mode: after_previous
    gap_after_ms: 80
    allow_overlap: false

  - id: L17
    speaker: JoeRogan
    emotion_text: "genuinely impressed"
    emotion_weight: 0.8
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L18
    speaker: ElonMusk
    emotion_text: "deadpan confidence"
    emotion_weight: 0.8
    start_mode: after_previous
    gap_after_ms: 230
    allow_overlap: false

  - id: L19
    speaker: Pr.D.Trump
    emotion_text: "offended, controlled"
    emotion_weight: 0.8
    start_mode: after_previous
    gap_after_ms: 80
    allow_overlap: false

  - id: L20
    speaker: Pr.D.Trump
    emotion_text: "approving, calm"
    emotion_weight: 0.78
    start_mode: after_previous
    gap_after_ms: 240
    allow_overlap: false

  - id: L21
    speaker: Asmongold
    emotion_text: "quiet surrender"
    emotion_weight: 0.82
    start_mode: after_previous
    gap_after_ms: 70
    allow_overlap: false

  - id: L22
    speaker: Asmongold
    emotion_text: "dark resignation, dry humor"
    emotion_weight: 0.88
    start_mode: after_previous
    gap_after_ms: 260
    allow_overlap: false
```

## Quick Notes

- This is already in the script-pack shape the app understands, so it is better than a plain paste-only script.
- I kept the emotion weights mostly in the `0.78` to `0.9` range on purpose so the voices stay believable.
- If one speaker starts sounding too theatrical, lower only that line to around `0.75` instead of flattening the whole scene.
- If you want, I can do a second local-only pack that is even meaner and more absurd.
