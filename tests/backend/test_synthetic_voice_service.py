import tempfile
import unittest
import asyncio
import base64
import json
from pathlib import Path
from types import SimpleNamespace

from backend.api.exceptions import TTSError, ValidationError
from backend.api.models import SyntheticCharacterVoiceRequest
from backend.api.routers.characters import create_synthetic_prepared_voice, synthetic_voice_providers
from backend.api.services.synthetic_voice_service import SyntheticVoiceService


class FakeOmniVoice:
    def __init__(self):
        self.calls = []

    def generate(self, **kwargs):
        self.calls.append(kwargs)
        return ["fake-audio"]


class SyntheticVoiceServiceTests(unittest.TestCase):
    def test_synthesize_voice_saves_prepared_speaker_and_unloads_by_default(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            fake_model = FakeOmniVoice()
            saved = {}

            def save_audio(audio, output_path, sample_rate):
                saved["audio"] = audio
                saved["sample_rate"] = sample_rate
                Path(output_path).write_bytes(b"RIFFsynthetic")

            service = SyntheticVoiceService(
                speakers_dir=Path(temp_dir),
                model_factory=lambda *args, **kwargs: fake_model,
                audio_saver=save_audio,
            )

            result = service.synthesize_voice(
                {
                    "script_label": "Captain Nova",
                    "voice_prompt": "male, young adult, moderate pitch, british accent",
                    "sample_text": "This is my synthetic voice.",
                    "output_name": "Captain Nova",
                    "language": "English",
                    "num_step": 32,
                    "guidance_scale": 2.0,
                    "denoise": True,
                    "speed": 1.0,
                    "preprocess_prompt": True,
                    "postprocess_output": True,
                }
            )

            self.assertEqual(result["filename"], "Captain_Nova.wav")
            self.assertEqual(result["voice_origin"], "ai_synth")
            self.assertEqual(result["voice_origin_label"], "AI Synth")
            self.assertTrue((Path(temp_dir) / result["filename"]).exists())
            metadata = json.loads((Path(temp_dir) / "Captain_Nova.voice.json").read_text(encoding="utf-8"))
            self.assertEqual(metadata["voice_origin"], "ai_synth")
            self.assertEqual(metadata["engine"], "omnivoice")
            self.assertEqual(metadata["voice_designer_provider"], "omnivoice")
            self.assertFalse(metadata["model_commercial_use"])
            self.assertEqual(metadata["distribution_tier"], "free-beta")
            self.assertEqual(saved["sample_rate"], 24000)
            self.assertEqual(fake_model.calls[0]["instruct"], "male, young adult, moderate pitch, british accent")
            self.assertEqual(fake_model.calls[0]["language"], "English")
            self.assertEqual(fake_model.calls[0]["num_step"], 32)
            self.assertEqual(fake_model.calls[0]["guidance_scale"], 2.0)
            self.assertTrue(fake_model.calls[0]["denoise"])
            self.assertTrue(fake_model.calls[0]["preprocess_prompt"])
            self.assertTrue(fake_model.calls[0]["postprocess_output"])
            self.assertFalse(service.status()["model_loaded"])

    def test_synthesize_voice_can_keep_model_loaded_for_auditioning(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = SyntheticVoiceService(
                speakers_dir=Path(temp_dir),
                model_factory=lambda *args, **kwargs: FakeOmniVoice(),
                audio_saver=lambda audio, output_path, sample_rate: Path(output_path).write_bytes(b"RIFF"),
            )

            service.synthesize_voice(
                {
                    "script_label": "Pilot",
                    "voice_prompt": "female, teenager, high pitch, american accent",
                    "sample_text": "Audition line.",
                    "keep_model_loaded": True,
                }
            )

            self.assertTrue(service.status()["model_loaded"])
            self.assertTrue(service.unload_model()["unloaded"])

    def test_synthesize_voice_requires_voice_prompt(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            service = SyntheticVoiceService(
                speakers_dir=Path(temp_dir),
                model_factory=lambda *args, **kwargs: FakeOmniVoice(),
                audio_saver=lambda audio, output_path, sample_rate: Path(output_path).write_bytes(b"RIFF"),
            )

            with self.assertRaises(ValidationError):
                service.synthesize_voice({"script_label": "No Prompt", "sample_text": "Test"})

    def test_synthesize_voice_rejects_unsupported_omnivoice_english_attributes_before_loading(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            fake_model = FakeOmniVoice()
            service = SyntheticVoiceService(
                speakers_dir=Path(temp_dir),
                model_factory=lambda *args, **kwargs: fake_model,
                audio_saver=lambda audio, output_path, sample_rate: Path(output_path).write_bytes(b"RIFF"),
            )

            with self.assertRaises(ValidationError) as context:
                service.synthesize_voice(
                    {
                        "script_label": "Alien Guide",
                        "voice_prompt": "male, calm, friendly alien navigator",
                        "sample_text": "Audition line.",
                    }
                )

            self.assertIn("calm", str(context.exception))
            self.assertEqual(fake_model.calls, [])

    def test_synthesize_voice_rejects_child_voice_attribute(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            fake_model = FakeOmniVoice()
            service = SyntheticVoiceService(
                speakers_dir=Path(temp_dir),
                model_factory=lambda *args, **kwargs: fake_model,
                audio_saver=lambda audio, output_path, sample_rate: Path(output_path).write_bytes(b"RIFF"),
            )

            with self.assertRaises(ValidationError) as context:
                service.synthesize_voice(
                    {
                        "script_label": "Child Test",
                        "voice_prompt": "female, child, high pitch",
                        "sample_text": "Audition line.",
                    }
                )

            self.assertIn("child", str(context.exception))
            self.assertEqual(fake_model.calls, [])

    def test_synthesize_voice_can_delegate_to_external_container(self):
        calls = []

        def fake_http_client(method, path, payload, timeout):
            calls.append((method, path, payload, timeout))
            if path == "/status":
                return {
                    "available": True,
                    "model_loaded": False,
                    "device": "cuda:0",
                    "model_revision": "c5fdb5ccb189668d56333f77ba2629f4cd7535f4",
                }
            if path == "/generate":
                return {
                    "filename": "External_Captain.wav",
                    "size_bytes": 4096,
                    "engine": "omnivoice",
                    "model_revision": "c5fdb5ccb189668d56333f77ba2629f4cd7535f4",
                }
            raise AssertionError(path)

        with tempfile.TemporaryDirectory() as temp_dir:
            service = SyntheticVoiceService(
                speakers_dir=Path(temp_dir),
                external_service_url="http://omnivoice:8010",
                http_client=fake_http_client,
            )

            self.assertTrue(service.status()["available"])
            result = service.synthesize_voice(
                {
                    "script_label": "External Captain",
                    "voice_prompt": "male, middle-aged, low pitch, canadian accent",
                    "sample_text": "External sidecar test.",
                    "guidance_scale": 2.5,
                }
            )

            self.assertEqual(result["filename"], "External_Captain.wav")
            self.assertEqual(result["voice_origin"], "ai_synth")
            self.assertTrue((Path(temp_dir) / "External_Captain.voice.json").exists())
            self.assertEqual(calls[2][0], "POST")
            self.assertEqual(calls[1][1], "/status")
            self.assertEqual(calls[2][1], "/generate")
            self.assertEqual(calls[2][2]["voice_prompt"], "male, middle-aged, low pitch, canadian accent")
            self.assertEqual(calls[2][2]["guidance_scale"], 2.5)

    def test_external_revision_mismatch_blocks_generation_before_sidecar_request(self):
        calls = []

        def fake_http_client(method, path, payload, timeout):
            calls.append((method, path, payload, timeout))
            if path == "/status":
                return {
                    "available": True,
                    "model_loaded": False,
                    "model_revision": "0" * 40,
                }
            raise AssertionError("Generation must not run with the wrong model revision")

        with tempfile.TemporaryDirectory() as temp_dir:
            service = SyntheticVoiceService(
                speakers_dir=Path(temp_dir),
                external_service_url="http://omnivoice:8010",
                http_client=fake_http_client,
            )

            status = service.status()
            self.assertFalse(status["available"])
            self.assertFalse(status["revision_match"])
            self.assertIn("revision mismatch", status["service_error"])

            with self.assertRaises(TTSError):
                service.synthesize_voice(
                    {
                        "script_label": "Pinned Voice",
                        "voice_prompt": "female, young adult, moderate pitch",
                        "sample_text": "The pinned provider must be used.",
                    }
                )

            self.assertEqual([call[1] for call in calls], ["/status", "/status"])

    def test_commercial_distribution_blocks_omnivoice_before_sidecar_request(self):
        calls = []

        def fake_http_client(method, path, payload, timeout):
            calls.append((method, path, payload, timeout))
            return {"available": True}

        with tempfile.TemporaryDirectory() as temp_dir:
            service = SyntheticVoiceService(
                speakers_dir=Path(temp_dir),
                external_service_url="http://omnivoice:8010",
                http_client=fake_http_client,
                distribution_tier="commercial",
            )

            status = service.status()
            self.assertFalse(status["available"])
            self.assertEqual(status["mode"], "policy-blocked")
            self.assertIn("disabled in commercial packages", status["blocked_reason"])
            with self.assertRaises(TTSError):
                service.synthesize_voice(
                    {
                        "script_label": "Blocked Voice",
                        "voice_prompt": "female, young adult, moderate pitch",
                        "sample_text": "This must never reach the provider.",
                    }
                )
            self.assertEqual(calls, [])

    def test_managed_qwen_provider_requires_matching_protocol_model_and_revision(self):
        calls = []

        def fake_http_client(method, path, payload, timeout):
            calls.append((method, path, payload, timeout))
            if path == "/status":
                return {
                    "available": True,
                    "model_loaded": False,
                    "protocol": "draft-voice-designer-v1",
                    "model_id": "Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign",
                    "model_revision": "5ecdb67327fd37bb2e042aab12ff7391903235d3",
                }
            raise AssertionError(path)

        with tempfile.TemporaryDirectory() as temp_dir:
            service = SyntheticVoiceService(
                speakers_dir=Path(temp_dir),
                provider_id="qwen3-tts-voice-design",
                external_service_url="http://qwen-voice:8055",
                http_client=fake_http_client,
                distribution_tier="free-beta",
            )

            status = service.status()
            self.assertTrue(status["available"])
            self.assertTrue(status["revision_match"])
            self.assertEqual(status["provider_id"], "qwen3-tts-voice-design")
            self.assertEqual(calls[0][1], "/status")

    def test_compatible_local_provider_persists_returned_audio_and_unknown_licence_provenance(self):
        calls = []
        audio_bytes = b"RIFF-compatible-local-voice"

        def fake_http_client(method, path, payload, timeout):
            calls.append((method, path, payload, timeout))
            if path == "/status":
                return {
                    "available": True,
                    "model_loaded": True,
                    "protocol": "draft-voice-designer-v1",
                    "model_id": "user/voice-model",
                    "provider_version": "1.0-test",
                }
            if path == "/generate":
                return {
                    "filename": "Local Guide.wav",
                    "audio_base64": base64.b64encode(audio_bytes).decode("ascii"),
                    "sample_rate": 24000,
                }
            raise AssertionError(path)

        with tempfile.TemporaryDirectory() as temp_dir:
            service = SyntheticVoiceService(
                speakers_dir=Path(temp_dir),
                provider_id="compatible-local",
                model_id="user/voice-model",
                external_service_url="http://127.0.0.1:8040",
                http_client=fake_http_client,
            )

            self.assertTrue(service.status()["available"])
            result = service.synthesize_voice(
                {
                    "script_label": "Local Guide",
                    "voice_prompt": "warm documentary guide",
                    "sample_text": "This voice came from a compatible local provider.",
                }
            )

            output_path = Path(temp_dir) / result["filename"]
            self.assertEqual(output_path.read_bytes(), audio_bytes)
            self.assertEqual(result["provider_engine_id"], "compatible-local-voice-designer")
            self.assertEqual(result["generation_provenance"]["model_id"], "user/voice-model")
            self.assertEqual(result["generation_provenance"]["commercial_status"], "unknown")
            metadata = json.loads(output_path.with_suffix(".voice.json").read_text(encoding="utf-8"))
            self.assertEqual(metadata["voice_designer_provider"], "compatible-local")
            self.assertEqual(metadata["model_license"], "Unverified")
            self.assertEqual(calls[-1][2]["model_id"], "user/voice-model")

    def test_compatible_local_provider_rejects_non_loopback_url(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            with self.assertRaisesRegex(ValueError, "loopback URL"):
                SyntheticVoiceService(
                    speakers_dir=Path(temp_dir),
                    provider_id="compatible-local",
                    model_id="user/voice-model",
                    external_service_url="https://example.com/voice",
                )

    def test_voice_designer_provider_catalog_is_credential_free_and_honest(self):
        response = asyncio.run(synthetic_voice_providers())
        providers = {item["provider_id"]: item for item in response.details["providers"]}

        self.assertFalse(response.details["credentials_supported"])
        self.assertTrue(providers["omnivoice"]["selectable"])
        self.assertTrue(providers["compatible-local"]["selectable"])
        self.assertTrue(providers["qwen3-tts-voice-design"]["selectable"])
        self.assertEqual(providers["omnivoice"]["commercial_status"], "noncommercial")
        self.assertEqual(providers["compatible-local"]["commercial_status"], "unknown")
        self.assertEqual(providers["qwen3-tts-voice-design"]["commercial_status"], "allowed")

    def test_synthetic_prepared_voice_endpoint_does_not_create_character(self):
        class FakeSyntheticVoiceService:
            def synthesize_voice(self, payload):
                return {
                    "filename": "Reusable_Nova.wav",
                    "size_bytes": 2048,
                    "size_kb": 2.0,
                    "sample_rate": 24000,
                    "model_id": "fake-omnivoice",
                    "engine": "omnivoice",
                    "voice_prompt": payload["voice_prompt"],
                    "sample_text": payload["sample_text"],
                    "generation_options": {},
                    "generation_provenance": {
                        "engine_id": "omnivoice-voice-designer",
                        "model_id": "omnivoice-pretrained",
                        "commercial_status": "noncommercial",
                    },
                }

        request = SimpleNamespace(
            app=SimpleNamespace(state=SimpleNamespace(synthetic_voice_service=FakeSyntheticVoiceService()))
        )
        payload = SyntheticCharacterVoiceRequest(
            script_label="Reusable Nova",
            voice_prompt="female, young adult, high pitch",
            sample_text="Reusable voice audition.",
        )

        response = asyncio.run(create_synthetic_prepared_voice(payload, request))

        self.assertEqual(response.speaker_info.filename, "Reusable_Nova.wav")
        self.assertEqual(response.speaker_info.name, "Reusable_Nova")
        self.assertEqual(response.speaker_info.voice_origin, "ai_synth")
        self.assertEqual(
            response.details["generation_provenance"]["commercial_status"],
            "noncommercial",
        )
        self.assertFalse(hasattr(request.app.state, "character_profile_service"))


if __name__ == "__main__":
    unittest.main()
