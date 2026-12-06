import assert from 'node:assert/strict';

globalThis.IndexTTSApp = class IndexTTSApp {};
globalThis.document = {
    getElementById: () => null,
};
globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
};

await import('../../frontend/src/modules/scriptCanvas.js');
const { matchesScriptCanvasVoiceSearch } = await import('../../frontend/src/modules/scriptCanvasVoiceAssignments.js');

assert.equal(
    matchesScriptCanvasVoiceSearch('starter_neutral_narrator starter_neutral_narrator.wav', 'starter neutral narrator'),
    true,
);
assert.equal(
    matchesScriptCanvasVoiceSearch('elderly_female_high_pitch_british_accent', 'female british'),
    true,
);
assert.equal(
    matchesScriptCanvasVoiceSearch(
        'elderly_female_high_pitch_american_accent_take_01 elderly_female_high_pitch_american_accent_take_01.wav',
        'elderly_female_high_pitch_american_accent_take_01',
    ),
    true,
);
assert.equal(
    matchesScriptCanvasVoiceSearch('elderly_female_high_pitch_british_accent', 'male british'),
    false,
);

const parserApp = new IndexTTSApp();
const parsedLines = parserApp.parseScriptCanvasSpeakerLines(`
Narrator: The rain found the loose tiles first.
SFX: distant metal door slam | 1.5s
Ambience: quiet woodland night with distant wind | scene
Music: low tense synth pulse | 8s
Mara: Keep your torch low.
`);

assert.equal(parsedLines.length, 2);
assert.deepEqual(parsedLines.map((line) => line.speakerLabel), ['Narrator', 'Mara']);
assert.deepEqual(
    parsedLines[0].soundMarkers.map(({ kind, prompt, duration, durationMode }) => ({
        kind,
        prompt,
        duration,
        durationMode,
    })),
    [
        {
            kind: 'sfx',
            prompt: 'distant metal door slam',
            duration: 1.5,
            durationMode: 'fixed',
        },
        {
            kind: 'ambience',
            prompt: 'quiet woodland night with distant wind',
            duration: null,
            durationMode: 'scene',
        },
        {
            kind: 'music',
            prompt: 'low tense synth pulse',
            duration: 8,
            durationMode: 'fixed',
        },
    ],
);

globalThis.document = {
    getElementById: (id) => (
        id === 'script-canvas-editor'
            ? {
                value: 'Mara: Keep moving.\nSFX: glass snap | 0.8s\nMusic: quiet pulse | 6s\nJonas: I heard it too.',
            }
            : null
    ),
};

const readiness = parserApp.getScriptCanvasVoiceReadiness();
assert.deepEqual(readiness.roleLabels, ['Mara', 'Jonas']);
assert.deepEqual(readiness.missingLabels, ['Mara', 'Jonas']);

const standaloneRoleApp = new IndexTTSApp();
standaloneRoleApp.scriptCanvasState = {
    scriptCanvasVoiceAssignments: {},
    scriptCanvasVoiceAssignmentModalOpen: true,
    scriptCanvasVoiceAssignmentRole: 'Narrator',
};
standaloneRoleApp.voiceLibraryState = {
    speakers: [],
    characterProfiles: [],
};
globalThis.document = {
    getElementById: (id) => (id === 'script-canvas-editor' ? { value: '' } : null),
};
const standaloneRows = standaloneRoleApp.getScriptCanvasVoiceAssignmentRows();
assert.equal(standaloneRows.length, 1);
assert.equal(standaloneRows[0].label, 'Narrator');
assert.equal(standaloneRows[0].status, 'missing');

const restoredAssignmentApp = new IndexTTSApp();
restoredAssignmentApp.scriptCanvasState = {
    scriptCanvasVoiceAssignments: {
        narrator: {
            speakerLabel: 'Narrator',
            filename: 'saved-narrator.wav',
            voiceLabel: 'Saved Narrator',
        },
    },
};
restoredAssignmentApp.voiceLibraryState = {
    speakers: [],
    characterProfiles: [],
};
const restoredAssignment = restoredAssignmentApp.getScriptCanvasAssignedVoiceForLabel('Narrator');
assert.equal(restoredAssignment.filename, 'saved-narrator.wav');
assert.equal(restoredAssignment.assignedVoiceLabel, 'Saved Narrator');

const syncApp = new IndexTTSApp();
const syncCalls = [];
globalThis.document = {
    getElementById: (id) => (
        id === 'script-canvas-editor'
            ? { value: 'Mara: Keep moving.\nJonas: I heard it too.' }
            : null
    ),
};
syncApp.currentTimelineProjectId = 'project-voice-sync';
syncApp.currentTimelineProject = {
    project_id: 'project-voice-sync',
    tracks: [
        {
            track_id: 'mara-track',
            track_name: 'Mara',
            track_type: 'dialogue',
            segments: [
                {
                    segment_id: 'mara-unlocked',
                    segment_type: 'dialogue',
                    speaker_filename: 'old.wav',
                    audio_filename: 'old-generated.wav',
                    locked: false,
                    script_canvas_chapter_id: 'chapter-1',
                    script_canvas_scene_id: 'scene-1',
                    script_canvas_line_id: 'scene-1:line:0',
                    script_canvas_line_index: 0,
                },
                {
                    segment_id: 'mara-locked',
                    segment_type: 'dialogue',
                    speaker_filename: 'old.wav',
                    audio_filename: 'locked-generated.wav',
                    locked: true,
                    script_canvas_chapter_id: 'chapter-1',
                    script_canvas_scene_id: 'scene-1',
                    script_canvas_line_id: 'scene-1:line:0',
                    script_canvas_line_index: 0,
                },
            ],
        },
        {
            track_id: 'jonas-track',
            track_name: 'Jonas',
            track_type: 'dialogue',
            segments: [
                {
                    segment_id: 'jonas-unlocked',
                    segment_type: 'dialogue',
                    speaker_filename: 'jonas.wav',
                    audio_filename: 'jonas-generated.wav',
                    locked: false,
                    script_canvas_chapter_id: 'chapter-1',
                    script_canvas_scene_id: 'scene-1',
                    script_canvas_line_id: 'scene-1:line:1',
                    script_canvas_line_index: 1,
                },
            ],
        },
    ],
};
syncApp.getSelectedScriptCanvasChapter = () => ({ id: 'chapter-1' });
syncApp.getSelectedScriptCanvasScene = () => ({ id: 'scene-1' });
syncApp.selectedScriptCanvasSceneId = 'scene-1';
syncApp.apiRequest = async (endpoint, options = {}) => {
    const body = JSON.parse(options.body || '{}');
    syncCalls.push({ endpoint, body });
    return {
        segment: {
            segment_id: endpoint.includes('mara-unlocked') ? 'mara-unlocked' : 'unknown',
            ...body,
        },
    };
};
syncApp.replaceTimelineSegmentInCurrentProject = () => {};
syncApp.loadTimelineProject = async () => {};
syncApp.renderScriptCanvasLinePreview = () => {};
syncApp.renderScriptCanvasTimelineSummary = () => {};
syncApp.renderTimelineProject = () => {};
syncApp.showNotification = () => {};

const syncResult = await syncApp.syncScriptCanvasVoiceAssignmentToTimeline('Mara', {
    filename: 'new-mara.wav',
    label: 'New Mara',
});

assert.equal(syncResult.updatedCount, 1);
assert.equal(syncResult.lockedCount, 1);
assert.equal(syncCalls.length, 1);
assert.match(syncCalls[0].endpoint, /mara-unlocked\/properties$/);
assert.equal(syncCalls[0].body.speaker_filename, 'new-mara.wav');
assert.equal(syncCalls[0].body.audio_filename, null);
assert.equal(syncCalls[0].body.quality_verdict, null);

console.log('[unit] Script Canvas voice roles passed.');
