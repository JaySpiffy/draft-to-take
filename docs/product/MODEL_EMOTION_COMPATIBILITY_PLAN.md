# Model Emotion Compatibility

Last updated: 2026-07-16

## Decision

Draft to Take does not pretend that every speech or script model consumes the
same emotion controls. The application owns one canonical performance intent,
then a model-specific profile translates that intent into controls the selected
engine actually supports.

```text
Script context
  -> Script AI emotion profile
  -> strict Draft performance intent
  -> dialogue-engine emotion profile
  -> native model controls
  -> take provenance
```

A catalogue entry is not the same as an implemented or qualified provider.
Models remain unselectable for a workflow until their adapter and profile pass
the gates in this document.

## Canonical Performance Intent

The current canonical emotion payload contains all eight official IndexTTS2
keys in this order:

```text
happy, angry, sad, afraid, disgusted, melancholic, surprised, calm
```

Every value must be finite and between `0.0` and `0.5`; the total must not
exceed `1.5`. The label must use one of the eight keys and name a dominant
value. Script AI output must cover every requested line index exactly once.

These rules define Draft to Take's stored intent. They do not claim that every
dialogue engine has native eight-value vectors.

## Dialogue Profiles

| Model | Actual emotion method | Draft handling | Authored emotion selection |
| --- | --- | --- | --- |
| IndexTTS2 | native eight-value vectors, emotion text, or an emotion reference | pass native vectors/text/reference through the managed adapter | qualified |
| CosyVoice3 | natural-language `inference_instruct2` instructions and supported vocal tags | translate the Draft vector into a bounded instruction using `draft-vector-to-cosy-instruction-v1` | experimental; translation is explicit |
| Qwen3-TTS 0.6B Base | reference audio plus reference transcript voice cloning | preserve reference style; do not claim per-line text or vector control | blocked until a verified control exists |
| Qwen3-TTS 1.7B VoiceDesign | natural-language voice description | use emotion/prosody while creating a prepared voice | available only in Voice Designer, not as a dialogue renderer |

The runtime records `emotion_transport`, `emotion_profile`, and any translation
profile in generation provenance. This prevents translated instructions from
being mistaken for native vectors.

## Script AI Profiles

Script models infer the canonical intent; they do not render speech. Each model
needs its own prompt/template and structured-output settings.

| Model | Thinking/template handling | Structured output | Current status |
| --- | --- | --- | --- |
| Qwen3 8B | `/no_think` | JSON object, temperature `0.0` | qualified baseline |
| SmolLM3 3B Fast | Jinja template, `/no_think`, and `enable_thinking=false` | strict JSON schema, temperature `0.0`, 3-line chunks | qualified; can flatten subtle sarcasm/disgust |
| Ministral 3 14B Quality | no Qwen directive; native Mistral chat template | strict JSON schema, temperature `0.05`, 6-line chunks | qualified on RTX 5070 Ti 16 GB |

Unknown models are also blocked from emotion detection. Ordinary script writing
can use a broader provider set, but emotion detection must not silently accept
an unqualified model.

## Qualification Gates

### Script AI

1. Record the exact model file/revision and chat template.
2. Configure the model's real thinking/reasoning controls.
3. Return one top-level JSON object containing only `results`.
4. Pass exact eight-key schema, range, total, label, and line-index checks.
5. Pass malformed-output recovery with at most one automatic repair request.
6. Fail clearly after repair; never invent calm vectors for missing lines.
7. Run representative scenes covering subtle, mixed, extreme, and neutral delivery.
8. Record hardware, latency, and qualification evidence before enabling selection.

### Dialogue engines

1. Record the engine's real emotion transport from its official API/model card.
2. Implement a dedicated adapter or translation profile without silent fallback.
3. Preserve reference audio, authored intent, native controls, and model identity
   in take provenance.
4. Pass deterministic request/response contract tests.
5. Generate a fixed listening set covering subtle and extreme delivery.
6. Compare identity retention, intelligibility, pacing, and emotional direction.
7. Expose only controls the engine can honor; block incompatible requests.
8. Qualify Docker, Windows packaging, cancellation, and failure messages before
   presenting the engine as supported.

## Current Implementation

- Profiles and resolvers: `backend/api/providers/emotion_profiles.py`
- Strict Script AI output and automatic repair:
  `backend/api/services/script_assistant_service.py`
- CosyVoice vector-to-instruction transport: `docker/cosy_dialogue_service.py`
- Managed Script AI family handling: `docker/script_llm_service.py`
- Model facts and selection status: `compliance/model-registry.json`

Primary upstream references:

- IndexTTS2: <https://github.com/index-tts/index-tts>
- CosyVoice: <https://github.com/FunAudioLLM/CosyVoice>
- Qwen3-TTS: <https://github.com/QwenLM/Qwen3-TTS>
- SmolLM3: <https://huggingface.co/HuggingFaceTB/SmolLM3-3B>
- Ministral 3 14B: <https://huggingface.co/mistralai/Ministral-3-14B-Instruct-2512-GGUF>
