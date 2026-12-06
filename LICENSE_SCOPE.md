# License Scope

Draft to Take is a mixed-source repository that pairs an open-source studio
application with embedded upstream speech-synthesis runtime code and
user-downloaded model weights.

Do not assume that every directory or downloaded model weight is governed by a
single license without reading the boundaries below.

## 1. Draft to Take Application Code — Apache-2.0

Unless a file or directory states otherwise, Draft-to-Take-owned application
code—including `backend/api/`, `backend/main.py`, `frontend/`, `docker/`,
`installer/`, `compliance/`, `tools/`, `docs/`, and `tests/`—is licensed under
the **Apache License, Version 2.0** ([LICENSE](LICENSE) and [NOTICE](NOTICE)).

## 2. Embedded IndexTTS2 Runtime (`backend/indextts/` and `indextts/`)

The upstream IndexTTS2 inference package under `backend/indextts/` and
`indextts/` is retained under the **bilibili Model Use License Agreement**
([backend/indextts/LICENSE](backend/indextts/LICENSE) and
[backend/indextts/LICENSE_ZH.txt](backend/indextts/LICENSE_ZH.txt)), alongside
permissive MIT/Apache-2.0 subcomponents (BigVGAN, MaskGCT/Amphion, Descript
Audio Codec, and Hugging Face Transformers) documented in [NOTICE](NOTICE).

Per Section 4.1(a) of the bilibili Model Use License Agreement:
> "Any modifications made to the original model in this Derivative Work are not
> endorsed, warranted, or guaranteed by the original right-holder of the
> original model, and the original right-holder disclaims all liability related
> to this Derivative Work."

Downstream redistributors of `backend/indextts/` or IndexTTS2 model derivatives
must retain `backend/indextts/LICENSE`, `NOTICE`, and comply with the upstream
agreement (including the scale threshold in Section 2.2).

## 3. Model Weights Are Never Bundled

This repository does **not** bundle or grant rights to third-party pretrained
model weights, private speaker WAVs, or user-generated media:

- `IndexTeam/IndexTTS-2` — bilibili Model Use License Agreement
- `Qwen/Qwen3-8B-GGUF` — Apache-2.0
- `OpenMOSS-Team/MOSS-SoundEffect-v2.0` — Apache-2.0
- `ACE-Step/Ace-Step1.5` — MIT
- `Systran/faster-whisper-large-v3-turbo` / `small.en` — MIT
- `speechbrain/spkrec-ecapa-voxceleb` — Apache-2.0
- `k2-fsa/OmniVoice` — **Code is Apache-2.0, but published pretrained weights are non-commercial.** Commercial projects must disable OmniVoice or use commercially licensed voices.

## 4. User-Selected Models & Third-Party Notices

Compatibility with a local model or OpenAI-compatible endpoint is a technical
integration, not a license grant. Users remain responsible for verifying the
terms of any models, reference voices, and imported media they use. See
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for upstream links and notes.
