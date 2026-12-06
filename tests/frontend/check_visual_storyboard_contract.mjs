import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(repoRoot, ...parts), 'utf8');

const indexHtml = read('frontend', 'index.html');
const api = read('frontend', 'src', 'modules', 'api.js');
const visuals = read('frontend', 'src', 'modules', 'timelineVisuals.js');
const scriptCanvasTimelineSummary = read('frontend', 'src', 'modules', 'scriptCanvasTimelineSummaryView.js');
const timelineSelectedSegment = read('frontend', 'src', 'modules', 'timelineEditorSelectedSegment.js');
const generation = read('frontend', 'src', 'modules', 'timelineGenerationActions.js');
const models = read('backend', 'api', 'models.py');
const timelineRouter = read('backend', 'api', 'routers', 'timeline.py');
const visualRouter = read('backend', 'api', 'routers', 'visuals.py');
const nginxConfig = read('docker', 'nginx.conf');

for (const id of [
    'visual-storyboard-modal',
    'visual-storyboard-assets',
    'visual-storyboard-import-btn',
    'visual-storyboard-prompt',
    'visual-storyboard-motion',
    'visual-storyboard-transition',
    'visual-storyboard-motion-prompt',
    'visual-storyboard-video-profile',
    'visual-storyboard-video-profile-note',
    'visual-storyboard-animate-btn',
    'visual-storyboard-cancel-animation-btn',
    'visual-storyboard-add-btn',
    'visual-storyboard-export-btn',
]) {
    assert.match(indexHtml, new RegExp(`id="${id}"`), `${id} must be present in the storyboard workspace`);
}

for (const method of [
    'fetchVisualAssets',
    'importVisualAsset',
    'fetchVideoAssets',
    'testVideoProvider',
    'generateVideoAsset',
    'interruptVideoGeneration',
    'exportTimelineVideoRequest',
]) {
    assert.match(api, new RegExp(`IndexTTSApp\\.prototype\\.${method}`), `${method} must be implemented`);
}

for (const method of [
    'openVisualStoryboard',
    'generateStoryboardVisual',
    'animateStoryboardVisual',
    'cancelStoryboardAnimation',
    'addStoryboardVisualToTimeline',
    'exportStoryboardVideo',
    'buildTimelineVisualEditingControls',
    'readTimelineVisualEditingControls',
    'bindTimelineVisualEditingControls',
]) {
    assert.match(visuals, new RegExp(`IndexTTSApp\\.prototype\\.${method}`), `${method} must be implemented`);
}

assert.match(models, /VISUAL = "visual"/);
assert.match(models, /class VisualMotionPreset/);
assert.match(models, /class VisualTransitionPreset/);
assert.match(models, /class VisualMediaType/);
assert.match(models, /class TimelineVideoExportRequest/);
assert.match(timelineRouter, /video-export/);
assert.match(visualRouter, /assets\/import/);
assert.match(visualRouter, /video\/generate/);
assert.match(visualRouter, /video\/interrupt/);
assert.match(
    nginxConfig,
    /location \^~ \/api\//,
    'API image assets must take precedence over the generic static-image rule',
);
assert.match(generation, /!\['visual', 'title', 'caption'\]\.includes\(getTimelineSegmentMediaKind\(track, segment\)\)/);
assert.match(generation, /selectedMediaKind === 'visual'/);
assert.match(indexHtml, /visual-storyboard\.css/);
assert.match(scriptCanvasTimelineSummary, /activeSelectedVisualIsVideo/);
assert.match(scriptCanvasTimelineSummary, /\/api\/visuals\/video\/assets\//);
assert.match(scriptCanvasTimelineSummary, /aria-label="Selected animated timeline shot"/);
assert.match(scriptCanvasTimelineSummary, /script-canvas-save-selected-visual-framing-btn/);
assert.match(scriptCanvasTimelineSummary, /buildTimelineVisualEditingControls/);
assert.match(scriptCanvasTimelineSummary, /bindTimelineVisualEditingControls/);
assert.match(
    timelineSelectedSegment,
    /const mediaKind = getTimelineSegmentMediaKind\(track, segment\);\s*if \(mediaKind === 'visual'\) \{\s*this\.renderTimelineSelectedVisualSegmentPanel\?\.\(panel, track, segment\);/,
    'the authoritative selected panel must route visual clips to the visual editor',
);
assert.match(visuals, /visual_scale/);
assert.match(visuals, /visual_position_x/);
assert.match(visuals, /visual_position_y/);
assert.match(visuals, /visual_transition/);
assert.match(visuals, /Fade through black/);
assert.match(visuals, /Fade through white/);
assert.match(visuals, /Horizontal focus/);
assert.match(visuals, /Vertical focus/);
assert.match(models, /visual_scale: float = Field\(default=1\.0, ge=1\.0, le=3\.0\)/);
assert.match(models, /visual_position_x: float = Field\(default=0\.5, ge=0\.0, le=1\.0\)/);
assert.match(models, /visual_position_y: float = Field\(default=0\.5, ge=0\.0, le=1\.0\)/);
assert.match(models, /visual_transition: VisualTransitionPreset = VisualTransitionPreset\.CROSSFADE/);
assert.match(indexHtml, /Quality - Wan2\.2 TI2V 5B/);
assert.match(indexHtml, /Fast preview - LTX-Video 2B/);
assert.match(visuals, /model: 'wan2\.2-ti2v-5b'/);
assert.doesNotMatch(visuals, /controls loop muted/);

console.log('[unit] Visual Storyboard and motion-video export contract passed.');
