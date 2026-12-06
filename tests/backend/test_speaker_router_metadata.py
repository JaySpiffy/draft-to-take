from backend.api.routers.speakers import speaker_info_from_data


def test_speaker_info_from_data_preserves_voice_attributes():
    speaker = speaker_info_from_data(
        {
            "filename": "young_adult_male_very_low_pitch_british_accent_take_01.wav",
            "name": "young_adult_male_very_low_pitch_british_accent_take_01",
            "size_bytes": 1234,
            "size_kb": 1.2,
            "duration_seconds": 3.4,
            "voice_origin": "ai_synth",
            "voice_origin_label": "AI Synth",
            "voice_origin_engine": "omnivoice",
            "voice_prompt": "male, young adult, very low pitch, british accent",
            "voice_gender": "male",
            "voice_age": "young adult",
            "voice_pitch": "very low pitch",
            "voice_accent": "british accent",
            "voice_style": "whisper",
            "voice_metadata": {"engine": "omnivoice"},
            "character_profile": {"script_label": "Captain Low"},
        }
    )

    assert speaker.voice_prompt == "male, young adult, very low pitch, british accent"
    assert speaker.voice_gender == "male"
    assert speaker.voice_age == "young adult"
    assert speaker.voice_pitch == "very low pitch"
    assert speaker.voice_accent == "british accent"
    assert speaker.voice_style == "whisper"
    assert speaker.voice_metadata == {"engine": "omnivoice"}
    assert speaker.character_profile is not None
    assert speaker.character_profile.script_label == "Captain Low"


def test_upload_source_clip_and_video_preserve_multipart_form_output_name(tmp_path, monkeypatch):
    import asyncio
    import json
    from fastapi import FastAPI
    from backend.api.routers import speakers_tools
    import backend.api.services.file_service as file_service_module
    from backend.api.services.file_service import FileService

    for attr, name in (
        ("UPLOAD_DIR", "uploads"),
        ("OUTPUT_DIR", "outputs"),
        ("SPEAKERS_DIR", "speakers"),
        ("SOURCE_CLIPS_DIR", "source_clips"),
        ("TEMP_CONVERSATION_SEGMENTS_DIR", "temp"),
    ):
        d = tmp_path / name
        d.mkdir(parents=True, exist_ok=True)
        monkeypatch.setattr(file_service_module, attr, d)

    app = FastAPI()
    app.state.file_service = FileService()
    app.include_router(speakers_tools.router)

    def send_multipart_asgi(path: str, query_string: str, filename: str, content_type: str, file_bytes: bytes, form_fields: dict):
        boundary = "----DraftToTakeBoundary987654"
        parts = []
        for k, v in form_fields.items():
            parts.append(
                f"--{boundary}\r\n"
                f'Content-Disposition: form-data; name="{k}"\r\n\r\n'
                f"{v}\r\n".encode("utf-8")
            )
        parts.append(
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
            f"Content-Type: {content_type}\r\n\r\n".encode("utf-8")
            + file_bytes
            + f"\r\n--{boundary}--\r\n".encode("utf-8")
        )
        body = b"".join(parts)
        headers = [
            (b"content-type", f"multipart/form-data; boundary={boundary}".encode("ascii")),
            (b"content-length", str(len(body)).encode("ascii")),
        ]
        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": "POST",
            "scheme": "http",
            "path": path,
            "raw_path": path.encode("ascii"),
            "query_string": query_string.encode("ascii"),
            "headers": headers,
            "client": ("127.0.0.1", 12345),
            "server": ("testserver", 80),
        }
        sent_body = False
        messages = []

        async def receive():
            nonlocal sent_body
            if not sent_body:
                sent_body = True
                return {"type": "http.request", "body": body, "more_body": False}
            return {"type": "http.disconnect"}

        async def send(message):
            messages.append(message)

        asyncio.run(app(scope, receive, send))
        start_msg = next(m for m in messages if m["type"] == "http.response.start")
        resp_body = b"".join(m.get("body", b"") for m in messages if m["type"] == "http.response.body")
        return start_msg["status"], json.loads(resp_body.decode("utf-8"))

    status, payload = send_multipart_asgi(
        "/upload-source-clip",
        "",
        "raw_upload_123.wav",
        "audio/wav",
        b"RIFF\x24\x00\x00\x00WAVEfmt ",
        {"output_name": "audit_narrator_source"},
    )
    assert status == 200, payload
    assert payload["details"]["filename"] == "audit_narrator_source.wav"

    status_q, payload_q = send_multipart_asgi(
        "/upload-source-clip",
        "output_name=query_fallback_source",
        "raw_upload_456.wav",
        "audio/wav",
        b"RIFF\x24\x00\x00\x00WAVEfmt ",
        {},
    )
    assert status_q == 200, payload_q
    assert payload_q["details"]["filename"] == "query_fallback_source.wav"

    status_v, payload_v = send_multipart_asgi(
        "/upload-video",
        "",
        "clip.mp4",
        "video/mp4",
        b"\x00\x00\x00\x18ftypmp42",
        {"output_name": "custom_video_clip"},
    )
    assert status_v == 200, payload_v
    assert payload_v["details"]["filename"] == "custom_video_clip.mp4"
