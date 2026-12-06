# Voice Designer Provider Evaluation

## Product Boundary

Voice Designer providers create a short reusable prepared WAV. They do not
render Script Canvas dialogue, timeline clips, or exports. IndexTTS2 remains
the production speech engine.

The managed default is explicit through `INDTEXTS_VOICE_DESIGNER_PROVIDER`,
and a project can override it through Model Manager. There is no provider
fallback. The current free beta selects `omnivoice`; a commercial distribution
tier blocks that provider before any model or sidecar request.

## Current Provider

### OmniVoice

- Role: implemented free-beta Voice Designer.
- Model: `k2-fsa/OmniVoice` at pinned revision
  `c5fdb5ccb189668d56333f77ba2629f4cd7535f4`.
- Weights: non-commercial.
- Decision: keep available only in the explicitly labelled free beta; exclude
  it from paid/commercial packages and do not clear its generated assets for
  commercial use.

## Compatible Local Provider

Phase 9D adds a user-managed `draft-voice-designer-v1` HTTP contract. This is
an interoperability boundary, not a bundled model and not a universal Python
plugin system.

- The user supplies the local service and model identifier.
- Draft to Take tests the service protocol/model before use and records the
  available provider/model provenance.
- An unregistered model is shown as `Unverified`; Draft to Take does not claim
  that its licence, commercial rights, capabilities, or output quality have
  been reviewed.
- Draft to Take does not silently substitute OmniVoice when the selected local
  service is unavailable.
- The official installer and managed packs remain governed by the compliance
  registry and commercial-build policy. User choice does not make an
  unreviewed model eligible for official redistribution.

## Leading Commercial Candidate

### Qwen3-TTS VoiceDesign 1.7B

- Official model: `Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign`.
- Pinned evaluation revision:
  `5ecdb67327fd37bb2e042aab12ff7391903235d3`.
- Published size: approximately 4.52 GB.
- Published license: Apache-2.0 for the official repository and model card.
- Official capability: free-form voice design from target text plus a natural
  language voice instruction.
- Packaging note: the official setup recommends a fresh Python 3.12
  environment and recommends FlashAttention 2 for compatible hardware.
- Decision: implemented as an experimental managed provider. CUDA generation
  and an IndexTTS2 prepared-voice handoff pass on the development workstation.
  The RTX 5070 Ti 16 GB development qualification passed. It is not yet a
  commercial release default: clean Windows packaging, the listening benchmark
  below, and clean-machine testing remain open gates.

Primary sources:

- https://github.com/QwenLM/Qwen3-TTS
- https://github.com/QwenLM/Qwen3-TTS/blob/main/LICENSE
- https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign

## Expanded Research Catalogue

The authoritative model registry now records ten genuine Voice Designer
candidates. In addition to OmniVoice and managed Qwen3-TTS VoiceDesign, it
includes MOSS-VoiceGenerator, VoxCPM2, Spark-TTS 0.5B, Parler-TTS Large v1,
Maya1, VoiceSculptor-VD, Irodori-TTS VoiceDesign, and 3arab-TTS VoiceDesign.

These eight additions are catalogue-only. They have no Draft to Take adapter,
install action, selected-provider state, or hardware qualification. Spark-TTS
is non-commercial under its current published model terms and is blocked from
official commercial packs. CosyVoice3 remains an experimental production
dialogue provider; its reference-cloning path is not mislabelled as a
description-driven Voice Designer.

See the dated
[Voice Designer catalogue evidence](../testing/runs/2026-07-16-model-catalogue-voice-designer.md)
for pinned revisions, recorded terms, snapshot sizes, dependencies, and
qualification boundaries.

## Required Benchmark

Run the same fixed English voice-design set through OmniVoice and the candidate:

1. Twelve personas covering gender, teen/adult age, pitch, accent, narrator,
   dialogue, whisper, and expressive extremes.
2. Three generations per persona with fixed and varied seeds.
3. Cold-load time, warm generation time, peak VRAM, peak RAM, disk footprint,
   and unload/reload recovery.
4. RTX 5070 Ti 16 GB primary target, with any other hardware recorded as a
   separate compatibility run.
5. Human blind ratings for clarity, instruction adherence, naturalness,
   consistency across takes, unwanted noise, and suitability as an IndexTTS2
   prepared reference.
6. IndexTTS2 follow-on generation from each prepared WAV, measuring speaker
   similarity and checking whether the designed voice survives the handoff.

## Promotion Gate

The candidate may replace OmniVoice only when:

- exact code and weight licenses are recorded;
- a pinned model and isolated Windows/Docker runtime are reproducible;
- the model runs acceptably on the primary RTX 5070 Ti 16 GB target;
- generated assets have explicit provenance metadata;
- listening and IndexTTS2 handoff results meet the recorded threshold; and
- the commercial packaging audit passes with OmniVoice absent.
