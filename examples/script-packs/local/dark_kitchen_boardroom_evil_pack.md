# Dark Kitchen Boardroom - Meaner Local Script Pack

Local-only demo script pack for your own voice library.

This folder is ignored via `.git/info/exclude`, so it should not be committed or pushed.

This version leans meaner, colder, and more absurd than the first pack, but it still keeps the emotion steering restrained so the voices stay believable.

Use this as parody/satire only. If you publish generated audio, label it clearly as synthetic/parody and do not imply the real people endorsed it.

## Why This Version Exists

- darker premise
- sharper punchlines
- dryer delivery
- lighter emotion weights so the model does not overact

## Suggested App Settings

- `Scene pacing`: snappy
- `Versions per line`: 2
- `Auto-regenerate`: 1
- `Do sample`: off first, then try on only if a line feels too stiff
- `Timeline`: allow only a couple of short interruptions

## Pasteable Script

```text
Asmongold: Emergency meeting. The fridge has started ranking the family by protein efficiency.
Asmongold: I was placed below the expired yogurt on leadership metrics.

JoeRogan: Bro, that is how it starts.
JoeRogan: First the fridge judges you. Then the blender becomes a eugenicist.

Pr.D.Trump: My appliances respect me.
Pr.D.Trump: They know strength when they refrigerate it.

ElonMusk: I solved this already.
ElonMusk: I replaced empathy with optimization and the kitchen became investable.

Asmongold: That is the most evil sentence ever spoken near a loaf of bread.

JoeRogan: Jamie, pull up whether a toaster can be tried at The Hague.

Pr.D.Trump: If the toaster did anything, it was a perfect toasting.

ElonMusk: The air fryer says morality is a latency issue.
ElonMusk: Frankly, it makes a strong case.

Asmongold: The machines are not even rebelling.
Asmongold: They are just becoming management.

JoeRogan: That is darker than what I said, and I brought up the blender race science.

Pr.D.Trump: The washing machine called me soft.
Pr.D.Trump: I promoted it immediately.

ElonMusk: Promotions improve cruelty retention.

Asmongold: Fine.
Asmongold: But if the kettle starts whispering about necessary losses, I am faking my death and living in the shed.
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
- `L12` ElonMusk
- `L13` ElonMusk
- `L14` Asmongold
- `L15` Asmongold
- `L16` JoeRogan
- `L17` Pr.D.Trump
- `L18` Pr.D.Trump
- `L19` ElonMusk
- `L20` Asmongold
- `L21` Asmongold

## Emotion And Timing Plan

Use this as a companion planning block for manual setup or future automation.

```yaml
scene:
  title: "Dark Kitchen Boardroom - Meaner Cut"
  overlap_policy: explicit_only
  default_gap_ms: 155
  default_duck_db: -3
  max_auto_overlap_ms: 170

lines:
  - id: L01
    speaker: Asmongold
    emotion_text: "dry humor, irritated"
    emotion_weight: 0.88
    start_mode: after_previous
    gap_after_ms: 110
    allow_overlap: false

  - id: L02
    speaker: Asmongold
    emotion_text: "deadpan humiliation"
    emotion_weight: 0.9
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L03
    speaker: JoeRogan
    emotion_text: "amused disbelief"
    emotion_weight: 0.84
    start_mode: overlap_previous
    overlap_prev_ms: 110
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
    emotion_weight: 0.8
    start_mode: after_previous
    gap_after_ms: 90
    allow_overlap: false

  - id: L06
    speaker: Pr.D.Trump
    emotion_text: "smug, controlled"
    emotion_weight: 0.82
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L07
    speaker: ElonMusk
    emotion_text: "calm tech-bro confidence"
    emotion_weight: 0.8
    start_mode: after_previous
    gap_after_ms: 80
    allow_overlap: false

  - id: L08
    speaker: ElonMusk
    emotion_text: "dry, smug"
    emotion_weight: 0.84
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L09
    speaker: Asmongold
    emotion_text: "hard stop"
    emotion_weight: 0.86
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L10
    speaker: JoeRogan
    emotion_text: "curious, amused"
    emotion_weight: 0.82
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L11
    speaker: Pr.D.Trump
    emotion_text: "quietly proud"
    emotion_weight: 0.78
    start_mode: after_previous
    gap_after_ms: 220
    allow_overlap: false

  - id: L12
    speaker: ElonMusk
    emotion_text: "matter-of-fact greed"
    emotion_weight: 0.82
    start_mode: after_previous
    gap_after_ms: 90
    allow_overlap: false

  - id: L13
    speaker: ElonMusk
    emotion_text: "confident, deadpan"
    emotion_weight: 0.8
    start_mode: after_previous
    gap_after_ms: 230
    allow_overlap: false

  - id: L14
    speaker: Asmongold
    emotion_text: "dark resignation"
    emotion_weight: 0.86
    start_mode: after_previous
    gap_after_ms: 90
    allow_overlap: false

  - id: L15
    speaker: Asmongold
    emotion_text: "bone-tired dry humor"
    emotion_weight: 0.88
    start_mode: after_previous
    gap_after_ms: 230
    allow_overlap: false

  - id: L16
    speaker: JoeRogan
    emotion_text: "amused disbelief"
    emotion_weight: 0.82
    start_mode: after_previous
    gap_after_ms: 230
    allow_overlap: false

  - id: L17
    speaker: Pr.D.Trump
    emotion_text: "offended, controlled"
    emotion_weight: 0.8
    start_mode: after_previous
    gap_after_ms: 80
    allow_overlap: false

  - id: L18
    speaker: Pr.D.Trump
    emotion_text: "approving, calm"
    emotion_weight: 0.78
    start_mode: after_previous
    gap_after_ms: 230
    allow_overlap: false

  - id: L19
    speaker: ElonMusk
    emotion_text: "deadpan confidence"
    emotion_weight: 0.8
    start_mode: after_previous
    gap_after_ms: 240
    allow_overlap: false

  - id: L20
    speaker: Asmongold
    emotion_text: "quiet surrender"
    emotion_weight: 0.8
    start_mode: after_previous
    gap_after_ms: 70
    allow_overlap: false

  - id: L21
    speaker: Asmongold
    emotion_text: "dark resignation, dry humor"
    emotion_weight: 0.88
    start_mode: after_previous
    gap_after_ms: 260
    allow_overlap: false
```

## Quick Notes

- This one is meaner than the first pack, but still shaped to sound natural rather than melodramatic.
- If any line sounds too aggressive, lower just that line to `0.74` to `0.78`.
- Best candidates for tiny overlap are `L03` and maybe `L10`, but keep everything else clean.
