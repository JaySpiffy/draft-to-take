import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(repoRoot, ...parts), 'utf8');

const models = read('backend', 'api', 'models.py');
const router = read('backend', 'api', 'routers', 'timeline.py');
const timelineService = read('backend', 'api', 'services', 'timeline_service.py');
const videoExport = read('backend', 'api', 'services', 'timeline_video_export_service.py');
const shared = read('frontend', 'src', 'modules', 'timelineEditorShared.js');
const overlays = read('frontend', 'src', 'modules', 'timelineTextOverlays.js');
const selected = read('frontend', 'src', 'modules', 'timelineEditorSelectedSegment.js');
const renderer = read('frontend', 'src', 'modules', 'timelineEditorRenderer.js');
const scriptTimeline = read('frontend', 'src', 'modules', 'scriptCanvasTimelineSummaryView.js');
const scriptAudio = read('frontend', 'src', 'modules', 'scriptCanvasTimelineAudioActions.js');

assert.match(models, /TITLE = "title"/);
assert.match(models, /CAPTION = "caption"/);
assert.match(models, /class TextOverlayPosition/);
assert.match(models, /class TextOverlayAlignment/);
assert.match(models, /text_overlay_font_size: int = Field\(default=48, ge=16, le=160\)/);
assert.match(router, /captions\/from-dialogue/);
assert.match(timelineService, /def create_captions_from_dialogue/);
assert.match(videoExport, /def collect_text_overlays/);
assert.match(videoExport, /drawtext=/);
assert.match(videoExport, /not self\._is_text_overlay_track\(track\)/);

assert.match(shared, /segmentType === 'title'/);
assert.match(shared, /segmentType === 'caption'/);
for (const method of [
    'buildTimelineTextOverlayEditorMarkup',
    'readTimelineTextOverlayControls',
    'bindTimelineTextOverlayEditingControls',
    'saveTimelineSelectedTextOverlay',
    'renderTimelineSelectedTextOverlayPanel',
    'createTimelineCaptionsFromDialogue',
]) {
    assert.match(overlays, new RegExp(`IndexTTSApp\\.prototype\\.${method}`));
}
assert.match(selected, /mediaKind === 'title' \|\| mediaKind === 'caption'/);
assert.match(renderer, /timeline-editor-build-captions-btn/);
assert.match(renderer, /timeline-editor-export-film-btn/);
assert.match(renderer, /exportStoryboardVideo/);
assert.match(scriptTimeline, /script-canvas-build-captions-btn/);
assert.match(scriptTimeline, /script-canvas-export-film-btn/);
assert.match(scriptTimeline, /exportStoryboardVideo/);
assert.match(scriptTimeline, /selectedTextOverlayMarkup/);
assert.match(scriptTimeline, /has-text-overlay/);
assert.match(scriptAudio, /rawSegmentType === 'title' \|\| rawSegmentType === 'caption'/);

console.log('[unit] Timeline title, caption, and film-overlay contract passed.');
