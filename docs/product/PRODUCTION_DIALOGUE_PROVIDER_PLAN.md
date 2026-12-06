# Production Dialogue Provider Plan

Date: 2026-07-15

## Goal

Make the engine that renders Script Canvas and timeline dialogue replaceable
without pretending every speech model accepts the same controls. Voice Designer
remains a separate domain that creates reusable prepared reference WAVs.

Phase 9F establishes a trusted adapter boundary. It does not load arbitrary
third-party Python into the Draft to Take backend and it does not silently
discard authored emotion or performance direction.

## Current Status

The first vertical slice is implemented:

- IndexTTS2 is the managed default behind `IndexTTS2DialogueAdapter`.
- CosyVoice3 is the first optional named alternative behind an isolated,
  pinned `CosyVoice3DialogueAdapter` and `cosy-dialogue` worker.
- `compatible-local-dialogue` carries a user-selected model through the trusted
  loopback-only `draft-dialogue-v1` HTTP protocol.
- Model Manager has a separate **Dialogue** view.
- dialogue selection is project-scoped and persists in project and draft state;
- Script Canvas stores the selection when it creates a scene or episode
  timeline;
- changing the project engine updates an already active timeline immediately,
  without changing its existing takes or arrangement;
- timeline generation resolves the stored selection for every new take;
- unknown user models are allowed through the trusted adapter with unverified
  licence and commercial-status notices;
- output provenance records the adapter, model, revision when reported,
  commercial status, and generation time;
- there is no silent fallback to IndexTTS2.

CosyVoice3 translates Draft to Take emotion vectors or authored emotion text
into a bounded instruction for `inference_instruct2`. It does not claim support
for a separate emotion-reference WAV or IndexTTS2 sampling controls. Its model
downloads only when the optional worker is enabled or explicitly repaired.
See `COSYVOICE3_DIALOGUE_ADAPTER_EVIDENCE.md` for the current validation record.

IndexTTS2 remains the default for old projects because their missing selection
normalizes to `{ "provider_id": "indextts2" }`.

## Trusted Protocol

A compatible service is user-managed and must use an `http://` loopback URL.
Draft to Take accepts `localhost`, `127.0.0.1`, `::1`, and
`host.docker.internal`. URLs containing credentials, queries, or fragments are
rejected.

`GET /status` must return a JSON object similar to:

```json
{
  "available": true,
  "protocol": "draft-dialogue-v1",
  "model_id": "owner/model-name",
  "model_revision": "optional exact revision",
  "capabilities": [
    "reference_audio",
    "emotion_vectors",
    "emotion_text"
  ]
}
```

`POST /generate` receives normalized text, bounded base64 reference audio,
selected model identity, language, seed, sampling controls, and only the
emotion fields authored for that take. It must return a bounded base64 PCM WAV:

```json
{
  "audio_base64": "...",
  "model_revision": "optional exact revision",
  "provider_version": "optional service version"
}
```

Filesystem paths from compatible services are not trusted. JSON responses,
reference audio, and generated audio have explicit size limits.

## Capability Vocabulary

The following names are stable product capabilities, not model marketing
labels:

| Capability | Meaning in Draft to Take |
| --- | --- |
| `reference_audio` | Can condition speech on a prepared speaker WAV |
| `voice_cloning` | Claims speaker identity transfer from reference audio |
| `emotion_vectors` | Accepts Draft to Take's eight-value emotion vector |
| `emotion_reference` | Accepts a separate emotion-reference WAV |
| `emotion_text` | Accepts natural-language emotional direction |
| `seed` | Can reproduce a take from a recorded seed |
| `sampling_controls` | Accepts temperature/top-p/top-k style controls |
| `pronunciation_dictionary` | Accepts pronunciation rules itself |
| `delivery_rate_postprocess` | Draft to Take can apply safe rate adjustment after generation |
| `streaming` | Can return incremental audio; not implemented in Phase 9F |
| `batch_generation` | Can generate several lines in one engine call; not implemented in Phase 9F |
| `provenance` | Reports enough identity to preserve a useful generation record |

Prepared reference audio is required for the current Script Canvas contract.
An adapter for a model that uses speaker IDs, embeddings, or text-only voice
instructions must translate that model into a stable project voice identity
before it can claim compatibility.

## Emotion And Performance Rules

Draft to Take resolves performance direction before calling the adapter. The
adapter then maps only controls the selected engine explicitly advertises:

| Authored control | Required capability | Failure behavior |
| --- | --- | --- |
| speaker/reference delivery | `reference_audio` | engine cannot be selected |
| eight-value emotion vector | `emotion_vectors` or an explicit `emotion_vector_translation` profile | block generation and explain the missing capability |
| emotion-reference WAV | `emotion_reference` | block generation and offer another method/engine |
| emotion text/direction | `emotion_text` | block generation and offer another method/engine |
| delivery rate | app post-processing | preserve through bounded local post-processing |
| pronunciation rule | app text normalization | send normalized spoken text while preserving authored text |

The app must never convert a vector-directed line to neutral speech without an
explicit user choice. Model Manager and the selected-line controls should show
only the methods the active engine supports.

`emotion_vectors` means an engine accepts the Draft vector at its adapter
boundary; it does not imply that the model has a native vector API. Provenance
must distinguish native transport from an application translation. See
[MODEL_EMOTION_COMPATIBILITY_PLAN.md](MODEL_EMOTION_COMPATIBILITY_PLAN.md) for
the current model-specific profiles and qualification gates.

## Migration Order

1. **IndexTTS2 managed adapter** - implemented; preserve current English
   dialogue, reference voices, vectors, emotion reference, emotion text,
   sampling, seeds, pronunciation, rate adjustment, and take provenance.
2. **Compatible local HTTP adapter** - protocol and project selection
   implemented; validate against real external engines before calling any one
   supported.
3. **First named alternative engine** - CosyVoice3 Docker vertical slice is
   implemented with pinned Apache-2.0 source/model revisions, reference-voice
   generation, explicit emotion mapping, and provenance. It remains
   experimental until clean Windows packaging, RTX 5070 Ti 16 GB regression,
   and structured listening gates pass. Its dependencies remain isolated from
   IndexTTS2.
4. **Additional local engines** - migrate one at a time through the same gates.
   Record their actual capabilities instead of copying IndexTTS2's controls.
5. **Conversation batch generation** - move the older Conversation Manager
   path onto the project dialogue selector after timeline generation is stable.
6. **Cloud/BYOK engines** - separate security-reviewed goal covering
   credentials, consent, outbound text/audio privacy, rate limits, and cost.

For each named engine: add descriptor and registry records, implement one
adapter, add protocol and capability tests, run real reference-voice and
emotion generations, inspect take provenance, listen to outputs, and only then
mark it supported in Model Manager.

## Remaining Phase 9F Work

- hide or explain unsupported line controls as soon as a compatible service is
  tested, rather than waiting for generation;
- persist the last successful live capability snapshot without treating it as
  permanent truth;
- add a small downloadable reference service example for engine authors;
- migrate legacy multi-line Conversation Manager generation;
- add cancellation/progress and optional streaming to a later protocol version;
- complete structured listening and RTX 5070 Ti 16 GB benchmarks for CosyVoice3;
- validate clean Windows native and Docker connectivity for a user-managed
  service.

## Non-Goals

- no arbitrary Python plugins inside the app process;
- no universal promise that any checkpoint works without an adapter;
- no automatic model-rights approval;
- no silent provider fallback;
- no multilingual production claim until each dialogue engine/language pair is
  separately validated.
