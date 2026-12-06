import assert from 'node:assert/strict';

globalThis.IndexTTSApp = class IndexTTSApp {};

await import('../../frontend/src/modules/scriptCanvasTimelineSync.js');
await import('../../frontend/src/modules/timelineEditorSelectedSegment.js');
await import('../../frontend/src/modules/scriptCanvasTimelineEditing.js');
const {
    hasScriptCanvasTimelineTextDrift,
    getScriptCanvasExpandedLinePreviewLimit,
    getScriptCanvasLinePreviewLimit,
} = await import('../../frontend/src/modules/scriptCanvasLineTakesView.js');
const {
    formatScriptCanvasTimelineRulerLabel,
    getScriptCanvasTimelineRulerStep,
} = await import('../../frontend/src/modules/scriptCanvasTimelineSummaryView.js');
const {
    sortTimelineTracksForDisplay,
} = await import('../../frontend/src/modules/timelineEditorShared.js');

const app = new IndexTTSApp();
app.currentTimelineProjectId = 'project-preview';
app.selectedTimelineTrackId = '';
app.selectedTimelineSegmentId = '';
app.getSelectedScriptCanvasChapter = () => ({ id: 'chapter-1' });
app.getSelectedScriptCanvasScene = () => ({ id: 'scene-1', timelineProjectId: 'project-preview' });
app.normalizeScriptCanvasSpeakerKey = (value = '') => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '');
app.currentTimelineProject = {
    project_id: 'project-preview',
    tracks: [
        {
            track_id: 'dialogue-track',
            track_name: 'Professor Plink',
            track_type: 'dialogue',
            segments: [
                {
                    segment_id: 'dialogue-1',
                    segment_type: 'dialogue',
                    text: 'The brass knocker has a pulse.',
                    start_time: 0,
                    duration: 2.5,
                    script_canvas_chapter_id: 'chapter-1',
                    script_canvas_scene_id: 'scene-1',
                },
                {
                    segment_id: 'dialogue-2',
                    segment_type: 'dialogue',
                    text: 'Rain ran upward along the doorframe.',
                    start_time: 4,
                    duration: 2.5,
                    script_canvas_chapter_id: 'chapter-1',
                    script_canvas_scene_id: 'scene-1',
                },
            ],
        },
        {
            track_id: 'sfx-track',
            track_name: 'SFX',
            track_type: 'sfx',
            segments: [
                {
                    segment_id: 'sfx-1',
                    segment_type: 'sfx',
                    text: 'wet brass heartbeat under fingertips',
                    start_time: 2.6,
                    duration: 2,
                    script_canvas_chapter_id: 'chapter-1',
                    script_canvas_scene_id: 'scene-1',
                },
            ],
        },
        {
            track_id: 'music-track',
            track_name: 'Music',
            track_type: 'music',
            segments: [
                {
                    segment_id: 'music-1',
                    segment_type: 'music',
                    text: 'low analog dread pulse',
                    start_time: 0,
                    duration: 10,
                    script_canvas_chapter_id: 'chapter-1',
                    script_canvas_scene_id: 'scene-1',
                },
            ],
        },
    ],
};

const reviewEntries = app.getScriptCanvasReviewTimelineEntries();

const lineIndexMap = app.getScriptCanvasTimelineEntriesByLineIndex([
    { segment: { script_canvas_line_id: 'scene-1:line:5' } },
    { segment: { script_canvas_line_index: 2 } },
    { segment: { segment_id: 'legacy-without-source' } },
]);
assert.equal(lineIndexMap.get(5).segment.script_canvas_line_id, 'scene-1:line:5');
assert.equal(lineIndexMap.get(2).segment.script_canvas_line_index, 2);
assert.equal(lineIndexMap.has(0), false);
assert.equal(lineIndexMap.size, 2);
assert.equal(getScriptCanvasLinePreviewLimit(undefined, 1000), 80);
assert.equal(getScriptCanvasExpandedLinePreviewLimit(80, 249), 320);
assert.equal(getScriptCanvasTimelineRulerStep(1000, 140) > 1, true);
assert.equal(formatScriptCanvasTimelineRulerLabel(125), '2:05');
assert.deepEqual(
    sortTimelineTracksForDisplay([
        { track_id: 'music', track_type: 'music' },
        { track_id: 'dialogue', track_type: 'dialogue' },
        { track_id: 'sfx', track_type: 'sfx' },
        { track_id: 'ambience', track_type: 'ambience' },
    ]).map((track) => track.track_id),
    ['music', 'dialogue', 'sfx', 'ambience'],
);

assert.deepEqual(
    reviewEntries.map((entry) => entry.segmentId),
    ['dialogue-1', 'dialogue-2'],
);
assert.equal(reviewEntries.every((entry) => entry.track.track_type === 'dialogue'), true);
assert.equal(
    hasScriptCanvasTimelineTextDrift(
        'The brass knocker has a pulse.',
        'The brass knocker has a pulse. [[SFX: wet brass heartbeat | 2s]]',
    ),
    false,
);
assert.equal(
    hasScriptCanvasTimelineTextDrift('Rain ran upward along the doorframe.', 'Rain ran upward in the ceiling.'),
    true,
);

const syncApiCalls = [];
app.parseScriptCanvasSpeakerLines = (scriptText = '') => String(scriptText)
    .split(/\r?\n/)
    .map((line) => line.match(/^([^:]+):\s*(.*)$/))
    .filter(Boolean)
    .map((match) => ({ speakerLabel: match[1].trim(), text: match[2].trim() }));
app.setScriptCanvasChapterTimelineSyncState = () => {};
app.loadTimelineProject = async () => {};
app.renderScriptCanvasTimelineSummary = () => {};
app.renderTimelineProject = () => {};
app.estimateScriptCanvasLineDuration = () => 2.5;
app.apiRequest = async (endpoint, options = {}) => {
    syncApiCalls.push({ endpoint, body: JSON.parse(options.body || '{}') });
    return {};
};
app.currentTimelineProject = {
    project_id: 'project-preview',
    tracks: [
        {
            track_id: 'dialogue-track',
            track_name: 'Professor Plink',
            track_type: 'dialogue',
            segments: [
                {
                    segment_id: 'line-1',
                    segment_type: 'dialogue',
                    text: 'Second line stays put.',
                    start_time: 0,
                    duration: 2.5,
                    script_canvas_chapter_id: 'chapter-1',
                    script_canvas_scene_id: 'scene-1',
                    script_canvas_line_id: 'scene-1:line:1',
                    script_canvas_line_index: 1,
                },
                {
                    segment_id: 'line-0',
                    segment_type: 'dialogue',
                    text: 'Old first line.',
                    start_time: 5,
                    duration: 2.5,
                    script_canvas_chapter_id: 'chapter-1',
                    script_canvas_scene_id: 'scene-1',
                    script_canvas_line_id: 'scene-1:line:0',
                    script_canvas_line_index: 0,
                },
            ],
        },
    ],
};

await app.syncScriptCanvasTimelineToMatchEditor({
    chapterId: 'chapter-1',
    projectId: 'project-preview',
    scriptText: 'Professor Plink: New first line.\nProfessor Plink: Second line stays put.',
});

assert.equal(syncApiCalls.length, 1);
assert.match(syncApiCalls[0].endpoint, /line-0\/properties$/);
assert.equal(syncApiCalls[0].body.text, 'New first line.');

syncApiCalls.length = 0;
app.currentTimelineProject.tracks[0].segments = [
    {
        segment_id: 'line-0',
        segment_type: 'dialogue',
        text: 'Original first line.',
        start_time: 0,
        duration: 2.5,
        script_canvas_chapter_id: 'chapter-1',
        script_canvas_scene_id: 'scene-1',
        script_canvas_line_id: 'scene-1:line:0',
        script_canvas_line_index: 0,
    },
    {
        segment_id: 'line-1',
        segment_type: 'dialogue',
        text: 'Original second line.',
        start_time: 3,
        duration: 2.5,
        script_canvas_chapter_id: 'chapter-1',
        script_canvas_scene_id: 'scene-1',
        script_canvas_line_id: 'scene-1:line:1',
        script_canvas_line_index: 1,
    },
];
const reorderResult = await app.syncScriptCanvasTimelineToMatchEditor({
    chapterId: 'chapter-1',
    projectId: 'project-preview',
    scriptText: 'Professor Plink: Original second line.\nProfessor Plink: Original first line.',
});
assert.equal(reorderResult.synced, false);
assert.match(reorderResult.noticeKey, /^line-reorder:/);
assert.equal(syncApiCalls.length, 0);

syncApiCalls.length = 0;
const editedReorderResult = await app.syncScriptCanvasTimelineToMatchEditor({
    chapterId: 'chapter-1',
    projectId: 'project-preview',
    scriptText: 'Professor Plink: Edited second line.\nProfessor Plink: Edited first line.',
});
assert.equal(editedReorderResult.synced, false);
assert.match(editedReorderResult.noticeKey, /^line-multi-change:/);
assert.equal(syncApiCalls.length, 0);

const editor = { value: 'Speaker: Wait.\nSpeaker: Wait.' };
globalThis.document = {
    getElementById(id) {
        return id === 'script-canvas-editor' ? editor : null;
    },
};
const duplicateEditApp = new IndexTTSApp();
duplicateEditApp.normalizeScriptCanvasSpeakerKey = (value = '') => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '');
duplicateEditApp.syncActiveScriptCanvasChapterContent = () => {};
duplicateEditApp.scheduleDraftSessionPersist = () => {};
duplicateEditApp.syncScriptCanvasEditorLineFromTimelineSegment(
    { track_name: 'Speaker' },
    'Wait.',
    'Actually wait.',
    {
        script_canvas_line_id: 'scene-1:line:1',
        script_canvas_line_index: 1,
    },
);
assert.equal(editor.value, 'Speaker: Wait.\nSpeaker: Actually wait.');

editor.value = 'Speaker: Open the door. [[SFX: rusty hinge | 1s]]';
duplicateEditApp.syncScriptCanvasEditorLineFromTimelineSegment(
    { track_name: 'Speaker' },
    'Open the door.',
    'Open the red door.',
    {
        script_canvas_line_id: 'scene-1:line:0',
        script_canvas_line_index: 0,
    },
);
assert.equal(editor.value, 'Speaker: Open the red door. [[SFX: rusty hinge | 1s]]');

duplicateEditApp.parseScriptCanvasSpeakerLines = (scriptText = '') => String(scriptText)
    .split(/\r?\n/)
    .map((line) => line.match(/^([^:]+):\s*(.*)$/))
    .filter(Boolean)
    .map((match) => {
        const markerMatches = Array.from(String(match[2] || '').matchAll(/\[\[(?:SFX|MUSIC|AMBIENCE):[^\]]+\]\]/gi));
        return {
            speakerLabel: match[1].trim(),
            text: String(match[2] || '').replace(/\[\[(?:SFX|MUSIC|AMBIENCE):[^\]]+\]\]/gi, '').trim(),
            soundMarkers: markerMatches.map((marker) => ({ raw: marker[0] })),
        };
    });
let editSynced = false;
let editPersisted = false;
let editCastRendered = false;
duplicateEditApp.syncActiveScriptCanvasChapterContent = () => { editSynced = true; };
duplicateEditApp.scheduleDraftSessionPersist = () => { editPersisted = true; };
duplicateEditApp.renderScriptCanvasCastOptions = () => { editCastRendered = true; };
editor.value = 'Speaker: Open the door. [[SFX: rusty hinge | 1s]]\nOther: Keep waiting.';
assert.equal(
    duplicateEditApp.updateScriptCanvasEditorLineText(0, 'Open the blue door.', { sync: true, render: true }),
    true,
);
assert.equal(editor.value, 'Speaker: Open the blue door. [[SFX: rusty hinge | 1s]]\nOther: Keep waiting.');
assert.equal(editSynced, true);
assert.equal(editPersisted, true);
assert.equal(editCastRendered, true);

const staleIndexNotifications = [];
editor.value = 'Speaker: Different.\nSpeaker: Other.';
duplicateEditApp.showNotification = (...args) => staleIndexNotifications.push(args);
duplicateEditApp.syncScriptCanvasEditorLineFromTimelineSegment(
    { track_name: 'Speaker' },
    'Wait.',
    'Should not overwrite.',
    {
        script_canvas_line_id: 'scene-1:line:0',
        script_canvas_line_index: 0,
    },
);
assert.equal(editor.value, 'Speaker: Different.\nSpeaker: Other.');
assert.equal(staleIndexNotifications.length, 1);

editor.value = 'Speaker: Wait.\nSpeaker: Different.';
staleIndexNotifications.length = 0;
duplicateEditApp.syncScriptCanvasEditorLineFromTimelineSegment(
    { track_name: 'Speaker' },
    'Wait.',
    'Should not update duplicate.',
    {
        script_canvas_line_id: 'scene-1:line:1',
        script_canvas_line_index: 1,
    },
);
assert.equal(editor.value, 'Speaker: Wait.\nSpeaker: Different.');
assert.equal(staleIndexNotifications.length, 1);

const sourceSelectApp = new IndexTTSApp();
sourceSelectApp.currentTimelineProject = {
    tracks: [
        {
            track_id: 'free-track',
            segments: [{ segment_id: 'free-segment', text: 'Standalone timeline clip.' }],
        },
        {
            track_id: 'script-track',
            segments: [{
                segment_id: 'script-segment',
                text: 'Linked Script Canvas clip.',
                script_canvas_chapter_id: 'chapter-1',
                script_canvas_scene_id: 'scene-1',
                script_canvas_line_id: 'scene-1:line:0',
                script_canvas_line_index: 0,
            }],
        },
        {
            track_id: 'partial-script-track',
            segments: [{
                segment_id: 'partial-script-segment',
                text: 'Only old line metadata.',
                script_canvas_line_id: 'scene-1:line:1',
                script_canvas_line_index: 1,
            }],
        },
    ],
};
sourceSelectApp.findTimelineSegment = (trackId, segmentId) => (
    sourceSelectApp.currentTimelineProject.tracks
        .find((track) => track.track_id === trackId)
        ?.segments.find((segment) => segment.segment_id === segmentId) || null
);
sourceSelectApp.switchPage = () => { sourceSelectApp.switched = true; };
sourceSelectApp.getSelectedScriptCanvasChapter = () => ({ id: 'chapter-1' });
sourceSelectApp.getSelectedScriptCanvasScene = () => ({ id: 'scene-1' });
sourceSelectApp.parseScriptCanvasSpeakerLines = () => [
    { speakerLabel: 'Speaker', text: 'Linked Script Canvas clip.' },
    { speakerLabel: 'Speaker', text: 'Only old line metadata.' },
];
sourceSelectApp.renderScriptCanvasLinePreview = () => {};
sourceSelectApp.renderScriptCanvasTimelineSummary = () => {};
sourceSelectApp.renderTimelineProject = () => {};
sourceSelectApp.revealTimelineSegmentInView = () => {};
sourceSelectApp.revealScriptCanvasSourceLine = () => {};
assert.equal(
    sourceSelectApp.selectScriptCanvasSourceForTimelineSegment('free-track', 'free-segment', { openScriptCanvas: true }),
    false,
);
assert.equal(sourceSelectApp.switched, undefined);
assert.equal(sourceSelectApp.selectedTimelineSegmentId, 'free-segment');
assert.equal(
    sourceSelectApp.selectScriptCanvasSourceForTimelineSegment('partial-script-track', 'partial-script-segment', { openScriptCanvas: true }),
    false,
);
assert.equal(sourceSelectApp.switched, undefined);
assert.equal(sourceSelectApp.selectedTimelineSegmentId, 'partial-script-segment');
assert.equal(
    sourceSelectApp.selectScriptCanvasSourceForTimelineSegment('script-track', 'script-segment', { openScriptCanvas: true }),
    true,
);
assert.equal(sourceSelectApp.switched, true);
assert.equal(sourceSelectApp.selectedTimelineSegmentId, 'script-segment');

const shiftApp = new IndexTTSApp();
const shiftCalls = [];
shiftApp.currentTimelineProject = {
    project_id: 'project-shift',
    tracks: [
        {
            track_id: 'dialogue-a',
            track_name: 'Dialogue A',
            segments: [
                { segment_id: 'selected', start_time: 0, duration: 2, text: 'Selected clip.' },
                { segment_id: 'next-dialogue', start_time: 4, duration: 1, text: 'Next clip.' },
            ],
        },
        {
            track_id: 'dialogue-b',
            track_name: 'Dialogue B',
            segments: [
                { segment_id: 'later-dialogue', start_time: 6, duration: 1, text: 'Later clip.' },
            ],
        },
    ],
};
shiftApp.snapTimelineValue = (value) => Math.round(Math.max(0, Number(value) || 0) * 100) / 100;
shiftApp.isTimelineTrackLocked = () => false;
shiftApp.showNotification = () => {};
shiftApp.apiRequest = async (endpoint, options = {}) => {
    shiftCalls.push({ endpoint, body: JSON.parse(options.body || '{}') });
    return { details: { shifted_segment_count: 2 } };
};

const shiftedLeftCount = await shiftApp.shiftTimelineSegmentsAfterSelected(
    'project-shift',
    'dialogue-a',
    'selected',
    -5,
    { minGapSeconds: 0.03 },
);
assert.equal(shiftedLeftCount, 2);
assert.deepEqual(
    shiftCalls,
    [{
        endpoint: '/timeline/project-shift/ripple-shift',
        body: {
            anchor_track_id: 'dialogue-a',
            anchor_segment_id: 'selected',
            delta_seconds: -1.97,
        },
    }],
    'timeline ripple shifts should be sent as one atomic project-wide request',
);
shiftApp.currentTimelineProject.tracks[0].segments[1].locked = true;
shiftCalls.length = 0;
assert.equal(
    await shiftApp.shiftTimelineSegmentsAfterSelected('project-shift', 'dialogue-a', 'selected', 0.5),
    0,
);
assert.equal(shiftCalls.length, 0, 'locked later clips must block project-wide ripple movement');

const joinApp = new IndexTTSApp();
const joinCalls = [];
joinApp.currentTimelineProjectId = 'project-join';
joinApp.selectedTimelineTrackId = 'dialogue-a';
joinApp.selectedTimelineSegmentId = 'line-a';
joinApp.currentTimelineProject = {
    project_id: 'project-join',
    tracks: [
        {
            track_id: 'dialogue-a',
            track_type: 'dialogue',
            segments: [
                { segment_id: 'line-a', start_time: 0, duration: 1, text: 'First half.' },
                { segment_id: 'line-b', start_time: 1.2, duration: 1.4, text: 'Second half.' },
            ],
        },
    ],
};
joinApp.findTimelineTrack = (trackId) => joinApp.currentTimelineProject.tracks.find((track) => track.track_id === trackId);
joinApp.findTimelineSegment = (trackId, segmentId) => joinApp.findTimelineTrack(trackId)?.segments.find((segment) => segment.segment_id === segmentId);
joinApp.isTimelineTrackLocked = () => false;
joinApp.apiRequest = async (endpoint, options = {}) => {
    joinCalls.push({ endpoint, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null });
    return {};
};
joinApp.loadTimelineProject = async () => {};
joinApp.renderScriptCanvasLinePreview = () => {};
joinApp.renderScriptCanvasTimelineSummary = () => {};
joinApp.renderTimelineProject = () => {};
joinApp.showOperationStatus = () => {};
joinApp.finishOperationStatus = () => {};

await joinApp.joinScriptCanvasSelectedWithNextTimelineSegment();

assert.equal(joinCalls.length, 3);
assert.match(joinCalls[0].endpoint, /line-a$/);
assert.equal(joinCalls[0].method, 'PUT');
assert.equal(joinCalls[0].body.duration, 2.6);
assert.match(joinCalls[1].endpoint, /line-a\/properties$/);
assert.equal(joinCalls[1].body.text, 'First half. Second half.');
assert.equal(joinCalls[1].body.audio_filename, null);
assert.match(joinCalls[2].endpoint, /line-b$/);
assert.equal(joinCalls[2].method, 'DELETE');

const addClipApp = new IndexTTSApp();
const addClipCalls = [];
globalThis.window = {
    prompt: () => 'Inserted repair line.',
    confirm: () => true,
};
globalThis.document = {
    getElementById(id) {
        if (id === 'script-canvas-selected-add-clip-type') {
            return { value: 'dialogue' };
        }
        if (id === 'use-random-sampling') {
            return { checked: false };
        }
        return null;
    },
};
addClipApp.currentTimelineProjectId = 'project-add';
addClipApp.selectedTimelineTrackId = 'dialogue-a';
addClipApp.selectedTimelineSegmentId = 'selected';
addClipApp.scriptCanvasTimelineGapSeconds = 0.04;
addClipApp.currentTimelineProject = {
    project_id: 'project-add',
    tracks: [
        {
            track_id: 'dialogue-a',
            track_name: 'Speaker A',
            track_type: 'dialogue',
            segments: [
                {
                    segment_id: 'selected',
                    segment_type: 'dialogue',
                    text: 'Selected clip.',
                    start_time: 4,
                    duration: 2,
                    script_canvas_chapter_id: 'chapter-1',
                    script_canvas_scene_id: 'scene-1',
                },
                {
                    segment_id: 'later',
                    segment_type: 'dialogue',
                    text: 'Later clip.',
                    start_time: 8,
                    duration: 2,
                },
            ],
        },
    ],
};
addClipApp.findTimelineTrack = (trackId) => addClipApp.currentTimelineProject.tracks.find((track) => track.track_id === trackId);
addClipApp.findTimelineSegment = (trackId, segmentId) => addClipApp.findTimelineTrack(trackId)?.segments.find((segment) => segment.segment_id === segmentId);
addClipApp.snapTimelineValue = (value) => Math.round(Math.max(0, Number(value) || 0) * 100) / 100;
addClipApp.isTimelineTrackLocked = () => false;
addClipApp.showNotification = () => {};
addClipApp.setScriptCanvasBusyState = () => {};
addClipApp.showOperationStatus = () => {};
addClipApp.finishOperationStatus = () => {};
addClipApp.loadTimelineProject = async () => {};
addClipApp.renderScriptCanvasLinePreview = () => {};
addClipApp.renderScriptCanvasTimelineSummary = () => {};
addClipApp.renderTimelineProject = () => {};
addClipApp.apiRequest = async (endpoint, options = {}) => {
    addClipCalls.push({ endpoint, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null });
    if (endpoint.endsWith('/segments') && options.method === 'POST') {
        return { segment: { track_id: 'dialogue-a', segment_id: 'inserted' } };
    }
    return {};
};

await addClipApp.addScriptCanvasManualTimelineClip('before');

assert.equal(addClipCalls.length, 2);
assert.match(addClipCalls[0].endpoint, /dialogue-a\/segments\/bulk-timing$/);
assert.deepEqual(
    addClipCalls[0].body.segments.map((segment) => [segment.segment_id, segment.start_time]),
    [
        ['selected', 6.04],
        ['later', 10.04],
    ],
);
assert.match(addClipCalls[1].endpoint, /dialogue-a\/segments$/);
assert.equal(addClipCalls[1].body.text, 'Inserted repair line.');
assert.equal(addClipCalls[1].body.start_time, 4);
assert.equal(addClipCalls[1].body.segment_type, 'dialogue');
assert.equal(addClipApp.selectedTimelineSegmentId, 'inserted');

const deleteClipApp = new IndexTTSApp();
const deleteClipCalls = [];
deleteClipApp.currentTimelineProjectId = 'project-delete';
deleteClipApp.selectedTimelineTrackId = 'dialogue-a';
deleteClipApp.selectedTimelineSegmentId = 'old-clip';
deleteClipApp.currentTimelineProject = {
    project_id: 'project-delete',
    tracks: [
        {
            track_id: 'dialogue-a',
            track_name: 'Speaker A',
            track_type: 'dialogue',
            segments: [
                { segment_id: 'old-clip', text: 'Remove me.', start_time: 0, duration: 2, audio_filename: 'old.wav' },
                { segment_id: 'keep-clip', text: 'Keep me.', start_time: 3, duration: 2 },
            ],
        },
    ],
};
deleteClipApp.findTimelineTrack = (trackId) => deleteClipApp.currentTimelineProject.tracks.find((track) => track.track_id === trackId);
deleteClipApp.findTimelineSegment = (trackId, segmentId) => deleteClipApp.findTimelineTrack(trackId)?.segments.find((segment) => segment.segment_id === segmentId);
deleteClipApp.isTimelineTrackLocked = () => false;
deleteClipApp.showNotification = () => {};
deleteClipApp.setScriptCanvasBusyState = () => {};
deleteClipApp.showOperationStatus = () => {};
deleteClipApp.finishOperationStatus = () => {};
deleteClipApp.loadTimelineProject = async () => {
    deleteClipApp.currentTimelineProject.tracks[0].segments = [
        { segment_id: 'keep-clip', text: 'Keep me.', start_time: 3, duration: 2 },
    ];
};
deleteClipApp.renderScriptCanvasLinePreview = () => {};
deleteClipApp.renderScriptCanvasTimelineSummary = () => {};
deleteClipApp.renderTimelineProject = () => {};
deleteClipApp.apiRequest = async (endpoint, options = {}) => {
    deleteClipCalls.push({ endpoint, method: options.method || 'GET' });
    return {};
};

await deleteClipApp.deleteScriptCanvasSelectedTimelineSegment();

assert.equal(deleteClipCalls.length, 1);
assert.match(deleteClipCalls[0].endpoint, /old-clip$/);
assert.equal(deleteClipCalls[0].method, 'DELETE');
assert.equal(deleteClipApp.selectedTimelineSegmentId, 'keep-clip');

console.log('[unit] Script Canvas timeline preview passed.');
