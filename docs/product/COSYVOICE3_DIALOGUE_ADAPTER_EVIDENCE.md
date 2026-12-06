# CosyVoice3 Dialogue Adapter Evidence

Date: 2026-07-15
Status: experimental working vertical slice

## Pinned Inputs

- Source: `FunAudioLLM/CosyVoice`
- Source revision: `074ca6dc9e80a2f424f1f74b48bdd7d3fea531cc`
- Matcha-TTS submodule revision: `dd9105b34bf2be2230f4aa1e4769fb586a3c824e`
- Model: `FunAudioLLM/Fun-CosyVoice3-0.5B-2512`
- Model revision: `29e01c4e8d000f4bcd70751be16fa94bf3d85a18`
- Recorded source/model licence: Apache-2.0
- Weights: downloaded on the user's machine; not bundled in Draft to Take

## Contract Mapping

The managed worker implements `draft-dialogue-v1` and advertises only:

- prepared reference audio and voice cloning;
- English dialogue in this validated adapter;
- Draft emotion vectors translated to bounded natural-language instruction;
- authored emotion text;
- seed, provenance, and app-side delivery-rate post-processing.

It rejects a separate emotion-reference WAV. It does not claim IndexTTS2
sampling controls. Unsupported authored controls block generation rather than
silently becoming neutral speech.

## Verified Evidence

Validated on an NVIDIA GeForce RTX 5070 Ti in Docker:

- worker Torch `2.8.0+cu128` and Torchaudio `2.8.0+cu128`;
- CUDA available with runtime 12.8;
- worker health/status returned the exact protocol, model, revisions, and
  capabilities;
- direct worker reference-voice generation returned a 24 kHz PCM WAV;
- backend `/api/conversation/generate-single` selected `cosyvoice3`, returned
  engine/model provenance, and did not fall back to IndexTTS2;
- end-to-end validation output was 5.04 seconds at 24 kHz, peak 0.990021 and
  RMS 0.095545;
- focused provider/worker/contract tests passed: 25;
- frontend Model Manager contract and JavaScript syntax checks passed.

The private speaker sample and generated validation WAV are test inputs and
artifacts only. They are not committed, packaged, or copied to the public
launcher.

## Remaining Release Gates

- clean Windows native installer packaging and repair flow;
- RTX 5070 Ti 16 GB qualification and clear hardware messaging;
- structured listening comparison against IndexTTS2 across neutral, subtle,
  and strong emotion directions;
- long-line, repeated-generation, unload/reload, cancellation, and failure
  recovery tests;
- full backend/frontend regression suite;
- user-facing progress while the optional model downloads and first loads.

Until these pass, CosyVoice3 remains optional and experimental. IndexTTS2 is
the default production-dialogue engine.
