import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..', '..');
const modulePath = path.join(root, 'frontend', 'src', 'modules', 'timelinePerformanceDirection.js');
const source = fs.readFileSync(modulePath, 'utf8');

globalThis.IndexTTSApp = class IndexTTSApp {};
const elements = new Map();
globalThis.document = {
    getElementById(id) {
        return elements.get(id) || null;
    },
};

await import(`${pathToFileURL(modulePath).href}?test=${Date.now()}`);
const app = new globalThis.IndexTTSApp();

const project = {
    performance_direction: {
        delivery_rate: 0.9,
        emotion_control_method: 'from_text',
        emotion_text: 'restrained fear',
        source: 'user',
        authoritative: true,
    },
    scene_performance_directions: {},
};
const qwenSegment = {
    segment_id: 'line-1',
    script_canvas_scene_id: 'scene-1',
    emotion_control_method: 'from_vectors',
    emotion_vectors: [0, 0, 0, 0.3, 0, 0, 0, 0.1],
    script_canvas_emotion_source: 'qwen',
    script_canvas_emotion_auto_detected: true,
    performance_direction: {
        emotion_control_method: 'from_vectors',
        emotion_vectors: [0, 0, 0, 0.3, 0, 0, 0, 0.1],
        source: 'qwen',
    },
};
const effective = app.resolveTimelinePerformanceDirectionClient(project, qwenSegment);
assert.equal(effective.delivery_rate, 0.9);
assert.equal(effective.emotion_control_method, 'from_text');
assert.equal(effective.emotion_text, 'restrained fear');
assert.equal(effective.source, 'user');
assert.equal(effective.authoritative, true);
assert.equal(effective.resolved_scope, 'line');

const markup = app.buildTimelinePerformanceDirectionMarkup({
    prefix: 'timeline-selected',
    project,
    segment: qwenSegment,
    spacingContext: { gapBefore: 0.2, gapAfter: 0.4 },
});
assert.match(markup, /Performance direction/);
assert.match(markup, /Apply direction to/);
assert.match(markup, /Pacing/);
assert.match(markup, /Emphasis phrases/);
assert.match(markup, /Delivery notes/);
assert.match(markup, /The spoken script is not changed/);

[
    ['timeline-selected-performance-scope', 'scene'],
    ['timeline-selected-delivery-rate', '108'],
    ['timeline-selected-pause-before', '0.25'],
    ['timeline-selected-pause-after', '0.5'],
    ['timeline-selected-emphasis-phrases', 'the signal, do not answer, the signal'],
    ['timeline-selected-delivery-notes', 'Close and restrained'],
].forEach(([id, value]) => elements.set(id, { value }));

const collected = app.collectTimelinePerformanceDirection({
    prefix: 'timeline-selected',
    segment: qwenSegment,
    spacingContext: { gapBefore: 0, gapAfter: 0 },
    emotionMode: 'from_text',
    emotionText: 'controlled alarm',
    emotionWeight: 1.4,
    emotionVectors: [],
});
assert.equal(collected.scope, 'scene');
assert.equal(collected.direction.delivery_rate, 1.08);
assert.equal(collected.direction.pause_before_seconds, 0.25);
assert.deepEqual(collected.direction.emphasis_phrases, ['the signal', 'do not answer']);
assert.equal(collected.direction.delivery_notes, 'Close and restrained');
assert.equal(collected.direction.source, 'user');
assert.equal(collected.direction.authoritative, true);

assert.doesNotMatch(source, /segment\.text\s*=/, 'The shared direction helper must not rewrite authored segment text');

const timelineEditorSource = fs.readFileSync(
    path.join(root, 'frontend', 'src', 'modules', 'timelineEditorSelectedSegment.js'),
    'utf8',
);
const scriptCanvasSource = fs.readFileSync(
    path.join(root, 'frontend', 'src', 'modules', 'scriptCanvasTimelineEmotionEditing.js'),
    'utf8',
);
assert.match(timelineEditorSource, /saveTimelinePerformanceDirectionScope/);
assert.match(scriptCanvasSource, /saveTimelinePerformanceDirectionScope/);
assert.match(timelineEditorSource, /Generate New Directed Take/);
assert.match(timelineEditorSource, /activePerformanceDirection\?\.emotion_text/);
assert.match(scriptCanvasSource, /effectivePerformance\?\.emotion_control_method/);

console.log('Timeline performance direction contract checks passed.');
