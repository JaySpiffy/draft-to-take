import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const repoRoot = path.resolve(path.dirname(__filename), '..', '..');
const read = (...parts) => fs.readFileSync(path.join(repoRoot, ...parts), 'utf8');

const selectedSegmentSource = read('frontend', 'src', 'modules', 'timelineEditorSelectedSegment.js');
const selectedVisualSource = read('frontend', 'src', 'modules', 'timelineVisuals.js');
const scriptCanvasTimelineSource = read('frontend', 'src', 'modules', 'scriptCanvasTimelineSummaryView.js');
const rendererSource = read('frontend', 'src', 'modules', 'timelineEditorRenderer.js');

assert.match(selectedSegmentSource, /data-timeline-command="duplicate"/);
assert.match(selectedSegmentSource, /data-timeline-command="joinNext"/);
assert.match(selectedVisualSource, /data-timeline-command="duplicate"/);
assert.match(scriptCanvasTimelineSource, /data-timeline-command="duplicate"/);
assert.match(scriptCanvasTimelineSource, /data-timeline-command="rippleDelete"/);
assert.match(scriptCanvasTimelineSource, /timeline-track-order/);
assert.match(scriptCanvasTimelineSource, /timeline-track-delete/);
assert.match(rendererSource, /timeline-track-order/);
assert.match(rendererSource, /timeline-track-delete/);

globalThis.IndexTTSApp = class IndexTTSApp {};

await import('../../frontend/src/modules/timelineHistory.js');

const app = new IndexTTSApp();
app.timelineState = {
    currentTimelineProjectId: 'project-1',
    currentTimelineProject: {
        project_id: 'project-1',
        tracks: [{
            track_id: 'dialogue-1',
            track_type: 'dialogue',
            segments: [
                { segment_id: 'line-1', segment_type: 'dialogue', start_time: 0, duration: 2, audio_filename: 'take.wav' },
                { segment_id: 'line-2', segment_type: 'dialogue', start_time: 2, duration: 1.5 },
            ],
        }],
    },
    selectedTimelineTrackId: 'dialogue-1',
    selectedTimelineSegmentId: 'line-1',
    timelineUndoStack: [],
    timelineRedoStack: [],
    timelineHistoryBusy: false,
};
app.findTimelineTrack = (trackId) => app.timelineState.currentTimelineProject.tracks.find((track) => track.track_id === trackId);
app.findTimelineSegment = (trackId, segmentId) => app.findTimelineTrack(trackId)?.segments.find((segment) => segment.segment_id === segmentId);
app.isTimelineTrackLocked = () => false;
app.joinScriptCanvasSelectedWithNextTimelineSegment = async () => {};
app.splitSelectedTimelineSegment = async () => {};
app.playTimelineSegment = async () => {};
app.deleteSelectedTimelineSegment = async () => {};

const registry = app.getTimelineCommandRegistry();
assert.equal(registry.duplicate.enabled, true);
assert.equal(registry.duplicate.shortcut, 'Ctrl+D');
assert.equal(registry.joinNext.enabled, true);
assert.equal(registry.joinNext.shortcut, 'J');
assert.equal(registry.rippleDelete.enabled, true);
assert.equal(registry.rippleDelete.shortcut, 'Shift+Delete');

app.timelineState.currentTimelineProject.tracks[0].track_type = 'visual';
app.timelineState.currentTimelineProject.tracks[0].segments[0].segment_type = 'visual';
app.timelineState.currentTimelineProject.tracks[0].segments[1].segment_type = 'visual';
assert.equal(app.getTimelineCommandRegistry().joinNext.enabled, false, 'visual shots must not expose a destructive fake join');

app.timelineState.currentTimelineProject.tracks[0].track_type = 'dialogue';
app.timelineState.currentTimelineProject.tracks[0].segments[0].segment_type = 'dialogue';
app.timelineState.currentTimelineProject.tracks[0].segments[1].segment_type = 'dialogue';
const requests = [];
app.runTimelineHistoryMutation = async (label, mutation) => {
    assert.ok(
        ['Duplicate timeline clip', 'Ripple delete timeline clip'].includes(label),
        `Unexpected timeline history label: ${label}`,
    );
    return mutation();
};
app.apiRequest = async (endpoint, options) => {
    requests.push({ endpoint, options });
    if (endpoint.endsWith('/ripple-delete')) {
        return { details: { shifted_segment_count: 1 } };
    }
    return {
        segment: { segment_id: 'line-copy' },
        ripple_shifted_segment_count: 1,
    };
};
app.loadTimelineProject = async () => {};
app.renderTimelineProject = () => {};
app.renderScriptCanvasTimelineSummary = () => {};
app.renderScriptCanvasLinePreview = () => {};
app.showNotification = () => {};

assert.equal(await app.duplicateSelectedTimelineSegment(), true);
assert.equal(requests.length, 1);
assert.match(requests[0].endpoint, /line-1\/duplicate$/);
assert.equal(requests[0].options.method, 'POST');
assert.deepEqual(JSON.parse(requests[0].options.body), { ripple_dialogue: true });
assert.equal(app.timelineState.selectedTimelineSegmentId, 'line-copy');

app.timelineState.selectedTimelineSegmentId = 'line-1';
assert.equal(await app.rippleDeleteSelectedTimelineSegment(), true);
assert.match(requests[1].endpoint, /line-1\/ripple-delete$/);
assert.equal(requests[1].options.method, 'POST');

console.log('[unit] Timeline editing command registry passed.');
