import assert from 'node:assert/strict';

globalThis.IndexTTSApp = class IndexTTSApp {};

await import('../../frontend/src/modules/scriptCanvasTimelinePlacementActions.js');

function createHarness(segment) {
    const app = new IndexTTSApp();
    const track = {
        track_id: 'track-narrator',
        track_name: 'Narrator',
        track_type: 'dialogue',
        speaker_filename: 'narrator.wav',
        segments: [segment],
    };
    app.currentTimelineProjectId = 'project-1';
    app.currentTimelineProject = {
        tracks: [track],
    };
    app.calls = [];
    app.loadTimelineProject = async () => {};
    app.renderScriptCanvasTimelineSummary = () => {};
    app.renderTimelineProject = () => {};
    app.estimateScriptCanvasLineDuration = () => 4;
    app.normalizeScriptCanvasSpeakerKey = (value) => String(value || '').trim().toLowerCase();
    app.getScriptCanvasOrderedTimelineEntries = () => [{ track, segment }];
    app.apiRequest = async (endpoint, options = {}) => {
        const body = options.body ? JSON.parse(options.body) : null;
        app.calls.push({ endpoint, method: options.method || 'GET', body });
        Object.assign(segment, body);
        return { segment };
    };
    return app;
}

const authoredSegment = {
    segment_id: 'line-1',
    segment_type: 'dialogue',
    text: 'Blackmere Road ended without warning, as if the rain had erased the rest.',
    start_time: 0,
    duration: 4,
    emotion_control_method: 'from_vectors',
    emotion_vectors: [0, 0, 0, 0.24, 0, 0.16, 0, 0.08],
    emotion_weight: 1,
    script_canvas_emotion_source: 'inline',
    script_canvas_emotion_auto_detected: false,
};
const authoredApp = createHarness(authoredSegment);
const authoredResult = await authoredApp.applyScriptCanvasDetectedEmotionsToTimeline(
    'project-1',
    [{ speakerLabel: 'Narrator', text: authoredSegment.text }],
    [{
        speakerLabel: 'Narrator',
        text: authoredSegment.text,
        emotionVectors: [0, 0, 0, 0, 0, 0, 0, 0.45],
        autoDetected: true,
        source: 'qwen',
    }],
);

assert.equal(authoredResult.matchedCount, 1);
assert.equal(authoredResult.preservedCount, 1);
assert.equal(authoredResult.updatedCount, 0);
assert.equal(authoredApp.calls.length, 0);
assert.deepEqual(authoredSegment.emotion_vectors, [0, 0, 0, 0.24, 0, 0.16, 0, 0.08]);
assert.equal(authoredSegment.emotion_weight, 1);

const blankSegment = {
    segment_id: 'line-2',
    segment_type: 'dialogue',
    text: 'The rain is talking in little clicks.',
    start_time: 4.2,
    duration: 3,
    emotion_control_method: 'from_speaker',
    emotion_vectors: [],
    emotion_weight: 1,
};
const blankApp = createHarness(blankSegment);
const blankResult = await blankApp.applyScriptCanvasDetectedEmotionsToTimeline(
    'project-1',
    [{ speakerLabel: 'Narrator', text: blankSegment.text }],
    [{
        speakerLabel: 'Narrator',
        text: blankSegment.text,
        emotionVectors: [0, 0, 0, 0.22, 0, 0, 0.14, 0.06],
        emotionLabel: 'afraid',
        autoDetected: true,
        source: 'qwen',
    }],
);

assert.equal(blankResult.matchedCount, 1);
assert.equal(blankResult.preservedCount, 0);
assert.equal(blankResult.updatedCount, 1);
assert.equal(blankApp.calls.length, 1);
assert.deepEqual(blankSegment.emotion_vectors, [0, 0, 0, 0.22, 0, 0, 0.14, 0.06]);
assert.equal(blankSegment.script_canvas_emotion_source, 'qwen');
assert.equal(blankSegment.script_canvas_emotion_label, 'afraid');
assert.equal(blankSegment.script_canvas_emotion_auto_detected, true);

const staleAutoSegment = {
    segment_id: 'line-3',
    segment_type: 'dialogue',
    text: 'Whenever I find myself growing grim about the mouth;',
    start_time: 7.5,
    duration: 4,
    audio_filename: 'legacy-overdriven-take.wav',
    emotion_control_method: 'from_vectors',
    emotion_vectors: [0, 0.05, 0.1, 0.05, 0, 0.45, 0.15, 0.15],
    emotion_weight: 1,
    script_canvas_emotion_source: 'qwen',
    script_canvas_emotion_auto_detected: true,
};
const staleAutoApp = createHarness(staleAutoSegment);
const staleAutoResult = await staleAutoApp.applyScriptCanvasDetectedEmotionsToTimeline(
    'project-1',
    [{ speakerLabel: 'Narrator', text: staleAutoSegment.text }],
    [{
        speakerLabel: 'Narrator',
        text: staleAutoSegment.text,
        emotionVectors: [0, 0.05, 0.1, 0.05, 0, 0.45, 0.15, 0.15],
        emotionLabel: 'melancholic',
        autoDetected: true,
        source: 'qwen',
    }],
    { replaceAutoDetectedTimelineVectors: true },
);

assert.equal(staleAutoResult.matchedCount, 1);
assert.equal(staleAutoResult.preservedCount, 0);
assert.equal(staleAutoResult.updatedCount, 1);
assert.equal(staleAutoResult.resetAudioCount, 1);
assert.equal(staleAutoSegment.audio_filename, null);
assert.equal(staleAutoSegment.emotion_weight, 0.45);

const missingOnlySegment = {
    ...staleAutoSegment,
    audio_filename: 'keep-this-take.wav',
    emotion_weight: 1,
};
const missingOnlyApp = createHarness(missingOnlySegment);
const missingOnlyResult = await missingOnlyApp.applyScriptCanvasDetectedEmotionsToTimeline(
    'project-1',
    [{ speakerLabel: 'Narrator', text: missingOnlySegment.text }],
    [{
        speakerLabel: 'Narrator',
        text: missingOnlySegment.text,
        emotionVectors: [0, 0.05, 0.1, 0.05, 0, 0.45, 0.15, 0.15],
        autoDetected: true,
        source: 'qwen',
    }],
    { onlyMissingTimelineVectors: true },
);

assert.equal(missingOnlyResult.preservedCount, 1);
assert.equal(missingOnlyResult.updatedCount, 0);
assert.equal(missingOnlySegment.audio_filename, 'keep-this-take.wav');
assert.equal(missingOnlySegment.emotion_weight, 1);

console.log('[unit] Script Canvas emotion provenance passed.');
