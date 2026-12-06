# Language Readiness Smoke

Use this smoke when language capability reporting, production generation
requests, OmniVoice wording, transcription language, or future dubbing research
changes.

## Automated Contract

```powershell
node tests\frontend\check_language_capability_contract.mjs
docker compose -f docker\docker-compose.yml -f docker\docker-compose.gpu.yml exec backend python3 -m pytest -q tests/backend/test_language_capability_contract.py
```

Expected:

- both checks pass
- the compliance matrix dimensions match the backend capability contract
- English aliases normalize to `en`
- declared French, Spanish, German, and Japanese requests are rejected

## Live API

1. Start the GPU stack.
2. Request `GET http://localhost:8001/api/runtime/language-capabilities`.
3. Confirm production dialogue reports IndexTTS2 and English.
4. Confirm prepared voice design reports OmniVoice and explicitly says it does
   not expand production dialogue language support.
5. Confirm future dubbing reports `enabled: false` and `research_only`.
6. Record `GET /api/runtime/tts`, then send a single-generation request with
   `production_language: "fr"`.
7. Confirm the request is rejected with the English-only product message and
   that the TTS runtime was not loaded by the rejected request.
8. Create an English timeline and confirm its saved project records
   `production_language: "en"`.

## Browser

1. Open Settings at 2560x1440 in light mode.
2. Open `Language & Dubbing Readiness`.
3. Confirm the four rows read English, IndexTTS2, OmniVoice, and Research only.
4. Confirm the notice explains that Voice Designer and production dialogue are
   separate stages.
5. Repeat in dark mode and at a laptop-width viewport.
6. Confirm text remains readable, rows do not overlap, and the page has no
   horizontal overflow.

## Evidence

Record the API payload, unsupported-language response, test commands, Docker
service health, browser viewports, and any unresolved human-listening or
clean-machine gates in `docs/testing/runs/`.
