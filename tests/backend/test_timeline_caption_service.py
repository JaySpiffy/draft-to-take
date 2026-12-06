from backend.api.services.timeline_service import TimelineService


def build_project():
    return {
        "project_id": "caption-project",
        "project_name": "Caption Project",
        "total_duration": 8.0,
        "tracks": [
            {
                "track_id": "dialogue-a",
                "track_name": "Narrator",
                "track_type": "dialogue",
                "speaker_filename": "narrator.wav",
                "muted": False,
                "solo": False,
                "segments": [
                    {
                        "segment_id": "line-1",
                        "segment_type": "dialogue",
                        "text": "Call me Ishmael.",
                        "start_time": 0.5,
                        "duration": 2.25,
                        "script_canvas_scene_id": "scene-1",
                        "script_canvas_line_index": 0,
                    },
                    {
                        "segment_id": "line-2",
                        "segment_type": "dialogue",
                        "text": "Some years ago, never mind how long precisely.",
                        "start_time": 3.0,
                        "duration": 4.0,
                        "script_canvas_scene_id": "scene-1",
                        "script_canvas_line_index": 1,
                    },
                ],
            },
            {
                "track_id": "dialogue-muted",
                "track_name": "Muted",
                "track_type": "dialogue",
                "speaker_filename": "muted.wav",
                "muted": True,
                "solo": False,
                "segments": [{
                    "segment_id": "line-muted",
                    "segment_type": "dialogue",
                    "text": "Do not caption this.",
                    "start_time": 1.0,
                    "duration": 1.0,
                }],
            },
        ],
    }


def test_create_captions_mirrors_active_dialogue_and_persists(monkeypatch):
    service = TimelineService()
    project = build_project()
    service.active_projects[project["project_id"]] = {"project": project, "updated_at": 0}
    saved = []
    monkeypatch.setattr(service, "_save_project_to_file", lambda project_id: saved.append(project_id))

    result = service.create_captions_from_dialogue(project["project_id"])

    captions = next(track for track in project["tracks"] if str(getattr(track["track_type"], "value", track["track_type"])) == "caption")
    assert result["caption_track_id"] == captions["track_id"]
    assert result["generated_caption_count"] == 2
    assert [caption["text"] for caption in captions["segments"]] == [
        "Call me Ishmael.",
        "Some years ago, never mind how long precisely.",
    ]
    assert [(caption["start_time"], caption["duration"]) for caption in captions["segments"]] == [(0.5, 2.25), (3.0, 4.0)]
    assert [caption["text_overlay_source_segment_id"] for caption in captions["segments"]] == ["line-1", "line-2"]
    assert captions["segments"][0]["script_canvas_scene_id"] == "scene-1"
    assert saved == [project["project_id"]]


def test_caption_rebuild_preserves_manual_overlays_and_replaces_generated(monkeypatch):
    service = TimelineService()
    project = build_project()
    project["tracks"].append({
        "track_id": "captions",
        "track_name": "Captions",
        "track_type": "caption",
        "speaker_filename": "",
        "muted": False,
        "solo": False,
        "segments": [
            {
                "segment_id": "manual-title-like-caption",
                "segment_type": "caption",
                "text": "Manual caption",
                "start_time": 7.0,
                "duration": 1.0,
                "text_overlay_source_segment_id": None,
            },
            {
                "segment_id": "stale-generated",
                "segment_type": "caption",
                "text": "Old generated text",
                "start_time": 0.0,
                "duration": 1.0,
                "text_overlay_source_segment_id": "line-1",
            },
        ],
    })
    service.active_projects[project["project_id"]] = {"project": project, "updated_at": 0}
    monkeypatch.setattr(service, "_save_project_to_file", lambda _project_id: None)

    result = service.create_captions_from_dialogue(project["project_id"], replace_generated=True)
    captions = next(track for track in project["tracks"] if track["track_id"] == "captions")

    assert result["generated_caption_count"] == 2
    assert "Manual caption" in [caption["text"] for caption in captions["segments"]]
    assert "Old generated text" not in [caption["text"] for caption in captions["segments"]]
    assert len(captions["segments"]) == 3


def test_caption_generation_respects_solo_dialogue(monkeypatch):
    service = TimelineService()
    project = build_project()
    project["tracks"][0]["solo"] = True
    project["tracks"][1]["muted"] = False
    project["tracks"][1]["solo"] = False
    service.active_projects[project["project_id"]] = {"project": project, "updated_at": 0}
    monkeypatch.setattr(service, "_save_project_to_file", lambda _project_id: None)

    service.create_captions_from_dialogue(project["project_id"])
    captions = next(track for track in project["tracks"] if str(getattr(track["track_type"], "value", track["track_type"])) == "caption")

    assert "Do not caption this." not in [caption["text"] for caption in captions["segments"]]
