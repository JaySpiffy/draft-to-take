"""
Canonical runtime paths for the Docker-first app layout.
"""

from pathlib import Path

from ..config import settings


UPLOAD_DIR = Path(settings.upload_dir)
OUTPUT_DIR = Path(settings.output_dir)
EXPORT_PACKAGES_DIR = OUTPUT_DIR / "export_packages"
TEMP_DIR = Path(settings.temp_dir)
SPEAKERS_DIR = Path(settings.speakers_dir)
SOURCE_CLIPS_DIR = Path(settings.source_clips_dir)
SFX_ASSETS_DIR = Path(settings.sfx_assets_dir)
AMBIENCE_ASSETS_DIR = Path(settings.ambience_assets_dir)
MUSIC_ASSETS_DIR = Path(settings.music_assets_dir)
VISUAL_ASSETS_DIR = Path(settings.visual_assets_dir)
VISUAL_IMPORTS_DIR = VISUAL_ASSETS_DIR.parent / "imported"
VIDEO_ASSETS_DIR = Path(settings.video_assets_dir)
AUDIO_TOOLS_DIR = Path(settings.audio_tools_dir)
TRANSCRIPTION_JOBS_DIR = Path(settings.transcription_jobs_dir)
TRANSCRIPTION_MODEL_DIR = Path(settings.transcription_model_dir)
TEMP_CONVERSATION_SEGMENTS_DIR = Path(settings.temp_conversation_dir)
PROJECT_SAVES_DIR = Path(settings.project_saves_dir)
TIMELINE_PROJECTS_DIR = Path(settings.timeline_projects_dir)
APP_SETTINGS_FILE = Path(settings.app_settings_file)
APP_SETTINGS_KEY_FILE = Path(settings.app_settings_key_file)
GLOBAL_PRONUNCIATIONS_FILE = Path(settings.global_pronunciations_file)
PRETRAINED_MODELS_DIR = Path(settings.pretrained_models_dir)
HF_CACHE_DIR = Path(settings.hf_cache_dir)
