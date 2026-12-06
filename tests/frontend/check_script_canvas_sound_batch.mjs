import assert from 'node:assert/strict';

globalThis.IndexTTSApp = class IndexTTSApp {};

await import('../../frontend/src/modules/api.js');
await import('../../frontend/src/modules/scriptCanvasTimelineAudioActions.js');
await import('../../frontend/src/modules/timelineEditorActions.js');

function createHarness() {
    const app = new IndexTTSApp();
    app.notifications = [];
    app.events = [];
    app.currentTimelineProjectId = 'project-1';
    app.currentTimelineProject = {
        tracks: [
            {
                track_id: 'dialogue-track',
                track_name: 'Captain Nova',
                track_type: 'dialogue',
                segments: [
                    {
                        segment_id: 'line-1',
                        segment_type: 'dialogue',
                        text: 'We are opening the hatch.',
                        start_time: 0,
                        duration: 1,
                        emotion_control_method: 'from_vectors',
                        emotion_vectors: [0.2, 0, 0, 0, 0, 0, 0, 0.1],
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
                        text: 'dry spaceship door hiss',
                        sfx_prompt: 'dry spaceship door hiss',
                        start_time: 1.2,
                        duration: 1.4,
                        script_canvas_scene_id: 'scene-1',
                        script_canvas_line_index: 1,
                    },
                ],
            },
            {
                track_id: 'ambience-track',
                track_name: 'Ambience',
                track_type: 'sfx',
                segments: [
                    {
                        segment_id: 'ambience-1',
                        segment_type: 'sfx',
                        asset_category: 'ambience',
                        text: 'steady exterior rain and wet road room tone',
                        sfx_prompt: 'steady exterior rain and wet road room tone',
                        start_time: 0,
                        duration: 18,
                        script_canvas_scene_id: 'scene-1',
                        script_canvas_line_index: 1,
                        script_canvas_marker_kind: 'ambience',
                    },
                ],
            },
        ],
    };

    app.getSelectedScriptCanvasChapter = () => ({ id: 'chapter-1' });
    app.getSelectedScriptCanvasScene = () => ({ id: 'scene-1' });
    app.showNotification = (title, message, kind) => app.notifications.push({ title, message, kind });
    app.scriptCanvasState = {
        ...(app.scriptCanvasState || {}),
        scriptCanvasBusy: false,
        scriptCanvasBusyActivity: '',
        scriptCanvasTimelineSyncTimer: null,
    };
    app.setScriptCanvasBusyState = (isBusy, activity = '') => {
        app.scriptCanvasState.scriptCanvasBusy = Boolean(isBusy);
        app.scriptCanvasState.scriptCanvasBusyActivity = isBusy ? String(activity || '') : '';
    };
    app.setTimelineGenerationState = () => {};
    app.renderScriptCanvasTimelineSummary = () => {};
    app.renderTimelineProject = () => {};
    app.renderScriptCanvasLinePreview = () => {};
    app.revealScriptCanvasTimeline = () => {};
    app.revealTimelineSegmentInView = () => {};
    app.fetchScriptCanvasSegmentQualityReport = async () => {};
    app.syncScriptCanvasTimelineForActiveChapter = async () => {};
    app.reflowScriptCanvasGeneratedTimeline = async () => {};
    app.getScriptCanvasGeneratedTimelineGapSeconds = () => 0.15;
    app.loadTimelineProject = async () => {};
    app.loadSfxAssets = async () => {
        app.events.push('load-sfx-assets');
    };
    app.findTimelineSegment = (trackId, segmentId) => (
        app.currentTimelineProject.tracks
            .find((track) => track.track_id === trackId)
            ?.segments.find((segment) => segment.segment_id === segmentId) || null
    );
    app.replaceTimelineSegmentInCurrentProject = (trackId, segmentId, segmentUpdate) => {
        const segment = app.findTimelineSegment(trackId, segmentId);
        if (segment) {
            Object.assign(segment, segmentUpdate);
        }
    };

    app.requestSfxAssetBatch = async (payload) => {
        app.events.push({ type: 'batch', payload });
        return {
            assets: payload.items.map((item) => ({
                filename: `${item.output_name}.wav`,
                category: item.category,
                prompt: item.prompt,
                duration: item.category === 'ambience' ? 12 : 1.45,
                take_index: 1,
            })),
            status: {
                model_loaded: false,
            },
        };
    };

    app.apiRequest = async (endpoint, options = {}) => {
        const body = options.body ? JSON.parse(options.body) : null;
        app.events.push({ type: 'api', endpoint, method: options.method || 'GET', body });
        const segmentMatch = endpoint.match(/\/tracks\/([^/]+)\/segments\/([^/]+)\/(properties|generate)$/);
        if (segmentMatch?.[3] === 'properties') {
            const [, trackId, segmentId] = segmentMatch;
            const segment = app.findTimelineSegment(trackId, segmentId);
            if (segment) {
                Object.assign(segment, body);
            }
            return { segment };
        }

        if (endpoint === '/sfx/generate-batch') {
            return { ok: true };
        }
        if (endpoint.endsWith('/tracks/dialogue-track/segments/line-1/generate')) {
            return {
                segment: {
                    segment_id: 'line-1',
                    audio_filename: 'line-1.wav',
                    duration: 1.3,
                },
            };
        }
        if (endpoint.endsWith('/tracks/sfx-track/segments/sfx-1/generate')) {
            return {
                segment: {
                    segment_id: 'sfx-1',
                    audio_filename: body?.asset_filename || 'script_sfx_scene-1_1_sfx-1.wav',
                    asset_filename: body?.asset_filename || 'script_sfx_scene-1_1_sfx-1.wav',
                    duration: 1.45,
                },
            };
        }
        if (endpoint.endsWith('/tracks/ambience-track/segments/ambience-1/generate')) {
            const segment = app.findTimelineSegment('ambience-track', 'ambience-1');
            return {
                segment: {
                    segment_id: 'ambience-1',
                    audio_filename: segment?.asset_filename || body?.asset_filename || 'script_ambience_scene-1_1_ambience-1.wav',
                    asset_filename: segment?.asset_filename || body?.asset_filename || 'script_ambience_scene-1_1_ambience-1.wav',
                    asset_category: segment?.asset_category || body?.asset_category || 'ambience',
                    duration: segment?.duration || body?.duration || 18,
                },
            };
        }
        return {};
    };

    return app;
}

function createLibraryRecoveryHarness() {
    const app = createHarness();
    app.sfxAssets = [];
    app.requestSfxAssetBatch = async (payload) => {
        app.events.push({ type: 'batch-empty-response', payload });
        return {
            assets: [],
            status: {
                model_loaded: false,
            },
        };
    };
    app.loadSfxAssets = async () => {
        app.events.push('load-sfx-assets');
        app.sfxAssets = [
            {
                filename: 'script_sfx_scene-1_1_sfx-1_take_1.wav',
                category: 'sfx',
                prompt: 'dry spaceship door hiss',
                duration: 1.45,
                take_index: 1,
            },
        ];
        return app.sfxAssets;
    };
    app.apiRequest = async (endpoint, options = {}) => {
        const body = options.body ? JSON.parse(options.body) : null;
        app.events.push({ type: 'api', endpoint, method: options.method || 'GET', body });

        if (endpoint.endsWith('/tracks/dialogue-track/segments/line-1/generate')) {
            return {
                segment: {
                    segment_id: 'line-1',
                    audio_filename: 'line-1.wav',
                    duration: 1.3,
                },
            };
        }
        if (endpoint.endsWith('/tracks/sfx-track/segments/sfx-1/generate')) {
            return {
                segment: {
                    segment_id: 'sfx-1',
                    audio_filename: body?.asset_filename || 'script_sfx_scene-1_1_sfx-1_take_1.wav',
                    asset_filename: body?.asset_filename || 'script_sfx_scene-1_1_sfx-1_take_1.wav',
                    duration: 1.45,
                },
            };
        }
        return {};
    };
    return app;
}

function createDroppedResponseHarness() {
    const app = createLibraryRecoveryHarness();
    app.requestSfxAssetBatch = async (payload) => {
        app.events.push({ type: 'batch-dropped-response', payload });
        throw new Error('gateway timeout after asset generation');
    };
    return app;
}

function createFreshSoundRegenerateHarness() {
    const app = createHarness();
    const oldFilename = 'script_ambience_scene-1_1_ambience-1_take_1.wav';
    const newFilename = 'script_ambience_scene-1_1_ambience-1_freshabc_take_1.wav';
    const segment = app.findTimelineSegment('ambience-track', 'ambience-1');
    Object.assign(segment, {
        text: 'old winter street room tone',
        sfx_prompt: 'old winter street room tone',
        asset_filename: oldFilename,
        audio_filename: oldFilename,
    });
    app.requestSfxAssetBatch = async (payload) => {
        app.events.push({ type: 'batch-fresh-regenerate', payload });
        return {
            assets: [],
            status: {
                model_loaded: false,
            },
        };
    };
    app.loadSfxAssets = async () => {
        app.events.push('load-sfx-assets');
        app.ambienceAssets = [
            {
                filename: oldFilename,
                category: 'ambience',
                prompt: 'harbor, winter wind, distant carts, no clear voices',
                duration: 12,
                take_index: 1,
            },
            {
                filename: newFilename,
                category: 'ambience',
                prompt: 'harbor, winter wind, distant carts, no clear voices',
                duration: 12,
                take_index: 1,
            },
        ];
        return app.ambienceAssets;
    };
    return { app, oldFilename, newFilename };
}

async function captureExpectedConsoleWarnings(run) {
    const originalWarn = console.warn;
    const warnings = [];
    console.warn = (...args) => {
        warnings.push(args);
    };
    try {
        await run();
    } finally {
        console.warn = originalWarn;
    }
    return warnings;
}

function createTruncatedResponseHarness() {
    const app = createHarness();
    const sfxTrack = app.currentTimelineProject.tracks.find((track) => track.track_id === 'sfx-track');
    sfxTrack.segments[0] = {
        ...sfxTrack.segments[0],
        segment_id: 'very-long-segment-id-alpha-bravo-charlie-delta-echo',
        script_canvas_scene_id: 'very-long-scene-alpha-bravo-charlie',
        script_canvas_line_index: 1,
    };
    const truncatedFilename = 'script_sfx_very-long-scene-alpha-bravo-charlie_1_very-long-segment.wav';
    app.requestSfxAssetBatch = async (payload) => {
        app.events.push({ type: 'batch-truncated-response', payload });
        return {
            assets: [
                {
                    filename: truncatedFilename,
                    category: 'sfx',
                    prompt: 'dry spaceship door hiss',
                    duration: 1.45,
                    take_index: 1,
                },
            ],
            status: {
                model_loaded: false,
            },
        };
    };
    app.apiRequest = async (endpoint, options = {}) => {
        const body = options.body ? JSON.parse(options.body) : null;
        app.events.push({ type: 'api', endpoint, method: options.method || 'GET', body });

        if (endpoint.endsWith('/tracks/dialogue-track/segments/line-1/generate')) {
            return {
                segment: {
                    segment_id: 'line-1',
                    audio_filename: 'line-1.wav',
                    duration: 1.3,
                },
            };
        }
        if (endpoint.includes('/tracks/sfx-track/segments/very-long-segment-id-alpha-bravo-charlie-delta-echo/generate')) {
            return {
                segment: {
                    segment_id: 'very-long-segment-id-alpha-bravo-charlie-delta-echo',
                    audio_filename: body?.asset_filename || truncatedFilename,
                    asset_filename: body?.asset_filename || truncatedFilename,
                    duration: 1.45,
                },
            };
        }
        return {};
    };
    return { app, truncatedFilename };
}

function createManySoundCueHarness() {
    const app = createHarness();
    const sfxSegments = Array.from({ length: 25 }, (_, index) => ({
        segment_id: `sfx-${index + 1}`,
        segment_type: 'sfx',
        text: `metallic hatch click ${index + 1}`,
        sfx_prompt: `metallic hatch click ${index + 1}`,
        start_time: index,
        duration: 1.2,
        script_canvas_scene_id: 'scene-1',
        script_canvas_line_index: index + 1,
    }));
    const musicSegments = Array.from({ length: 5 }, (_, index) => ({
        segment_id: `music-${index + 1}`,
        segment_type: 'music',
        text: `cold drone bed ${index + 1}`,
        sfx_prompt: `cold drone bed ${index + 1}`,
        start_time: index * 8,
        duration: 6,
        script_canvas_scene_id: 'scene-1',
        script_canvas_line_index: index + 30,
    }));
    app.currentTimelineProject = {
        tracks: [
            {
                track_id: 'sfx-track',
                track_name: 'SFX',
                track_type: 'sfx',
                segments: sfxSegments,
            },
            {
                track_id: 'music-track',
                track_name: 'Music',
                track_type: 'music',
                segments: musicSegments,
            },
        ],
    };
    app.loadTimelineProject = async () => {
        app.events.push('load-project');
    };
    app.requestSfxAssetBatch = async (payload) => {
        app.events.push({ type: 'batch-many', payload });
        return {
            assets: payload.items.map((item) => ({
                filename: `${item.output_name}.wav`,
                category: item.category,
                prompt: item.prompt,
                duration: item.duration,
                take_index: 1,
            })),
            status: {
                model_loaded: false,
            },
        };
    };
    app.apiRequest = async (endpoint, options = {}) => {
        const body = options.body ? JSON.parse(options.body) : null;
        app.events.push({ type: 'api-many', endpoint, method: options.method || 'GET', body });
        const match = endpoint.match(/\/tracks\/([^/]+)\/segments\/([^/]+)\/(properties|generate)$/);
        if (!match) {
            return {};
        }
        const [, trackId, segmentId, action] = match;
        const segment = app.findTimelineSegment(trackId, segmentId);
        if (!segment) {
            return {};
        }
        if (action === 'properties') {
            Object.assign(segment, body);
            return { segment };
        }
        segment.audio_filename = segment.asset_filename;
        return { segment };
    };
    return app;
}

function createGenerateMissingDelegationHarness() {
    const app = new IndexTTSApp();
    app.currentTimelineProjectId = 'project-1';
    app.currentTimelineProject = {
        tracks: [
            {
                track_id: 'sfx-track',
                track_type: 'sfx',
                segments: [
                    {
                        segment_id: 'sfx-1',
                        segment_type: 'sfx',
                        text: 'wet brass heartbeat',
                        script_canvas_scene_id: 'scene-1',
                    },
                ],
            },
        ],
    };
    app.generateScriptCanvasTimelineAudio = async () => {
        app.delegated = true;
        return 'delegated';
    };
    app.showNotification = () => {};
    return app;
}

const apiHarness = new IndexTTSApp();
let apiEndpoint = '';
apiHarness.apiRequest = async (endpoint, options = {}) => {
    apiEndpoint = endpoint;
    return {
        method: options.method,
        body: JSON.parse(options.body),
    };
};
const batchApiResult = await apiHarness.requestSfxAssetBatch({ items: [] });
assert.equal(apiEndpoint, '/sfx/generate-batch');
assert.equal(batchApiResult.method, 'POST');
assert.deepEqual(batchApiResult.body, { items: [] });

const app = createHarness();

await app.generateScriptCanvasTimelineAudio();

const dialogueGenerateIndex = app.events.findIndex((event) => (
    event.type === 'api' && event.endpoint.endsWith('/tracks/dialogue-track/segments/line-1/generate')
));
const batchEvents = app.events.filter((event) => event.type === 'batch');
const batchIndex = app.events.findIndex((event) => event.type === 'batch');
const sfxAttachIndex = app.events.findIndex((event) => (
    event.type === 'api' && event.endpoint.endsWith('/tracks/sfx-track/segments/sfx-1/generate')
));
const ambienceAttachIndex = app.events.findIndex((event) => (
    event.type === 'api' && event.endpoint.endsWith('/tracks/ambience-track/segments/ambience-1/generate')
));

assert.ok(dialogueGenerateIndex >= 0, 'dialogue generation should run');
assert.equal(batchEvents.length, 2, 'SFX and ambience should be batched separately by category');
assert.ok(batchIndex > dialogueGenerateIndex, 'sound cue batch generation should wait until after dialogue');
assert.ok(sfxAttachIndex > batchIndex, 'SFX attachment should happen after batch generation');
assert.ok(ambienceAttachIndex > batchIndex, 'ambience attachment should happen after batch generation');

const [sfxBatchEvent, ambienceBatchEvent] = batchEvents;
assert.equal(sfxBatchEvent.payload.keep_model_loaded, false);
assert.equal(sfxBatchEvent.payload.items.length, 1);
assert.equal(sfxBatchEvent.payload.items[0].category, 'sfx');
assert.equal(sfxBatchEvent.payload.items[0].prompt, 'dry spaceship door hiss');
assert.equal(sfxBatchEvent.payload.items[0].take_count, 1);
assert.match(sfxBatchEvent.payload.items[0].output_name, /^script_sfx_scene-1_1_sfx-1/);
assert.equal(ambienceBatchEvent.payload.keep_model_loaded, false);
assert.equal(ambienceBatchEvent.payload.items.length, 1);
assert.equal(ambienceBatchEvent.payload.items[0].category, 'ambience');
assert.equal(ambienceBatchEvent.payload.items[0].prompt, 'steady exterior rain and wet road room tone');
assert.equal(ambienceBatchEvent.payload.items[0].duration, 12);
assert.match(ambienceBatchEvent.payload.items[0].output_name, /^script_ambience_scene-1_1_ambience-1/);

const sfxPropertyUpdate = app.events.find((event) => (
    event.type === 'api' && event.endpoint.endsWith('/tracks/sfx-track/segments/sfx-1/properties')
));
assert.equal(sfxPropertyUpdate.body.asset_filename, 'script_sfx_scene-1_1_sfx-1.wav');
assert.equal(sfxPropertyUpdate.body.asset_category, 'sfx');
assert.equal(sfxPropertyUpdate.body.audio_filename, null);
const ambiencePropertyUpdate = app.events.find((event) => (
    event.type === 'api' && event.endpoint.endsWith('/tracks/ambience-track/segments/ambience-1/properties')
));
assert.equal(ambiencePropertyUpdate.body.asset_filename, 'script_ambience_scene-1_1_ambience-1.wav');
assert.equal(ambiencePropertyUpdate.body.asset_category, 'ambience');
assert.equal(ambiencePropertyUpdate.body.duration, 18, 'ambience timeline duration should be preserved while using the shorter generated bed');
assert.equal(ambiencePropertyUpdate.body.script_canvas_marker_kind, 'ambience');

assert.equal(app.findTimelineSegment('dialogue-track', 'line-1').audio_filename, 'line-1.wav');
assert.equal(app.findTimelineSegment('sfx-track', 'sfx-1').audio_filename, 'script_sfx_scene-1_1_sfx-1.wav');
assert.equal(app.findTimelineSegment('ambience-track', 'ambience-1').audio_filename, 'script_ambience_scene-1_1_ambience-1.wav');
assert.ok(app.notifications.some(({ message }) => message.includes('Batched and attached 2 sound cues')));

const explicitEmotionApp = createHarness();
const explicitEmotionDialogue = explicitEmotionApp.findTimelineSegment('dialogue-track', 'line-1');
explicitEmotionDialogue.emotion_vectors = [];
explicitEmotionDialogue.emotion_control_method = 'from_vectors';
explicitEmotionApp.getSelectedScriptCanvasScene = () => ({ id: 'scene-1', timelineProjectId: 'project-1' });
explicitEmotionApp.detectScriptCanvasTimelineEmotions = async () => {
    explicitEmotionApp.events.push({ type: 'detect-emotions' });
};
await explicitEmotionApp.generateScriptCanvasTimelineAudio();
assert.equal(
    explicitEmotionApp.events.some((event) => event.type === 'detect-emotions'),
    false,
    'Generate Audio must never start emotion detection implicitly',
);
assert.equal(
    explicitEmotionApp.events.some((event) => event.type === 'api' && event.endpoint.endsWith('/generate')),
    false,
    'directed generation must pause until missing emotion vectors are prepared',
);
assert.ok(
    explicitEmotionApp.notifications.some(({ title, message }) => (
        title === 'Choose emotion direction first'
        && message.includes('Run Detect Active Scene Emotions')
        && message.includes('Generate Neutral Audio')
    )),
    'the paused generation should explain both explicit next steps',
);

await explicitEmotionApp.generateScriptCanvasTimelineAudio({ skipEmotionDetection: true });
assert.equal(
    explicitEmotionApp.events.some((event) => event.type === 'detect-emotions'),
    false,
    'neutral generation must also avoid emotion detection',
);
assert.equal(explicitEmotionApp.findTimelineSegment('dialogue-track', 'line-1').audio_filename, 'line-1.wav');

const operationLockApp = createHarness();
operationLockApp.scriptCanvasState.scriptCanvasBusy = true;
operationLockApp.scriptCanvasState.scriptCanvasBusyActivity = 'detect-emotions';
await operationLockApp.generateScriptCanvasTimelineAudio();
assert.ok(
    operationLockApp.notifications.some(({ title, message }) => (
        title === 'Already working'
        && message.includes('before starting audio generation')
    )),
    'audio generation should refuse to overlap another Script Canvas operation',
);
assert.equal(
    operationLockApp.events.some((event) => event.type === 'api' && event.endpoint.endsWith('/generate')),
    false,
    'an overlapping generation request must not reach the backend',
);

const realignExistingCueApp = createHarness();
realignExistingCueApp.findTimelineSegment('sfx-track', 'sfx-1').audio_filename = 'sfx-1.wav';
realignExistingCueApp.findTimelineSegment('ambience-track', 'ambience-1').audio_filename = 'ambience-1.wav';
realignExistingCueApp.findTimelineSegment('ambience-track', 'ambience-1').asset_filename = 'ambience-1.wav';
await realignExistingCueApp.generateScriptCanvasTimelineAudio();
assert.ok(
    realignExistingCueApp.events.some((event) => (
        event.type === 'api' && event.endpoint.endsWith('/align-sound-cues')
    )),
    'existing sound cues should be realigned after dialogue-only regeneration',
);

const ambienceReconcileApp = createHarness();
ambienceReconcileApp.findTimelineSegment('dialogue-track', 'line-1').script_canvas_chapter_id = 'chapter-1';
ambienceReconcileApp.findTimelineSegment('dialogue-track', 'line-1').script_canvas_scene_id = 'scene-1';
ambienceReconcileApp.findTimelineSegment('sfx-track', 'sfx-1').audio_filename = 'sfx-1.wav';
ambienceReconcileApp.findTimelineSegment('sfx-track', 'sfx-1').script_canvas_chapter_id = 'chapter-1';
ambienceReconcileApp.findTimelineSegment('ambience-track', 'ambience-1').audio_filename = 'ambience-1.wav';
ambienceReconcileApp.findTimelineSegment('ambience-track', 'ambience-1').asset_filename = 'ambience-1.wav';
ambienceReconcileApp.findTimelineSegment('ambience-track', 'ambience-1').script_canvas_chapter_id = 'chapter-1';
ambienceReconcileApp.findTimelineSegment('ambience-track', 'ambience-1').script_canvas_marker_duration_mode = 'scene';
const originalAmbienceApi = ambienceReconcileApp.apiRequest;
ambienceReconcileApp.apiRequest = async (endpoint, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    const timingMatch = endpoint.match(/\/tracks\/([^/]+)\/segments\/([^/]+)$/);
    if (timingMatch) {
        ambienceReconcileApp.events.push({ type: 'api', endpoint, method: options.method || 'GET', body });
        const segment = ambienceReconcileApp.findTimelineSegment(timingMatch[1], timingMatch[2]);
        if (segment) {
            Object.assign(segment, body);
        }
        return { segment };
    }
    return originalAmbienceApi(endpoint, options);
};
await ambienceReconcileApp.generateScriptCanvasTimelineAudio();
assert.ok(
    ambienceReconcileApp.events.some((event) => (
        event.type === 'api'
        && event.endpoint.endsWith('/tracks/ambience-track/segments/ambience-1')
        && event.body.duration === 1.3
    )),
    'scene-wide ambience should shrink/expand to the real generated dialogue duration',
);

const recoveryApp = createLibraryRecoveryHarness();
await recoveryApp.generateScriptCanvasTimelineAudio();

const recoveryPropertyUpdate = recoveryApp.events.find((event) => (
    event.type === 'api' && event.endpoint.endsWith('/tracks/sfx-track/segments/sfx-1/properties')
));
assert.equal(recoveryPropertyUpdate.body.asset_filename, 'script_sfx_scene-1_1_sfx-1_take_1.wav');
assert.equal(recoveryApp.findTimelineSegment('sfx-track', 'sfx-1').audio_filename, 'script_sfx_scene-1_1_sfx-1_take_1.wav');
assert.ok(
    recoveryApp.events.includes('load-sfx-assets'),
    'empty batch responses should recover by refreshing the sound asset library',
);

const droppedResponseApp = createDroppedResponseHarness();
const droppedWarnings = await captureExpectedConsoleWarnings(async () => {
    await droppedResponseApp.generateScriptCanvasTimelineAudio();
});
assert.equal(
    droppedWarnings.filter(([message]) => (
        String(message).includes('Script Canvas sound cue batch response failed')
    )).length,
    2,
    'dropped SFX and ambience batch responses should warn internally without polluting unit output',
);
assert.equal(
    droppedResponseApp.findTimelineSegment('sfx-track', 'sfx-1').audio_filename,
    'script_sfx_scene-1_1_sfx-1_take_1.wav',
    'dropped batch responses should still attach files found during library refresh',
);

const {
    app: freshRegenerateApp,
    oldFilename: previousAmbienceFilename,
    newFilename: regeneratedAmbienceFilename,
} = createFreshSoundRegenerateHarness();
await freshRegenerateApp.generateScriptCanvasTimelineSoundAssets('project-1', [{
    trackId: 'ambience-track',
    segmentId: 'ambience-1',
    speakerLabel: 'Ambience',
    text: 'harbor, winter wind, distant carts, no clear voices',
    startTime: 0,
    duration: 51.86,
    segmentType: 'sfx',
    forceFreshAsset: true,
    generationToken: 'freshabc',
    previousAssetFilenames: [previousAmbienceFilename],
    segment: {
        ...freshRegenerateApp.findTimelineSegment('ambience-track', 'ambience-1'),
        text: 'harbor, winter wind, distant carts, no clear voices',
        sfx_prompt: 'harbor, winter wind, distant carts, no clear voices',
        asset_filename: null,
        audio_filename: null,
        previous_asset_filename: previousAmbienceFilename,
        previous_audio_filename: previousAmbienceFilename,
        previous_asset_filenames: [previousAmbienceFilename],
        script_canvas_sound_generation_token: 'freshabc',
    },
}]);
const freshBatchEvent = freshRegenerateApp.events.find((event) => event.type === 'batch-fresh-regenerate');
assert.equal(
    freshBatchEvent.payload.items[0].output_name,
    'script_ambience_scene-1_1_ambience-1_freshabc',
    'manual regenerate should request a fresh output stem instead of the old stable one',
);
const freshPropertyUpdate = freshRegenerateApp.events.find((event) => (
    event.type === 'api' && event.endpoint.endsWith('/tracks/ambience-track/segments/ambience-1/properties')
));
assert.equal(
    freshPropertyUpdate.body.asset_filename,
    regeneratedAmbienceFilename,
    'fresh sound regenerate should attach the new library asset, not the previous one with the same prompt',
);
assert.notEqual(freshPropertyUpdate.body.asset_filename, previousAmbienceFilename);

const {
    app: truncatedApp,
    truncatedFilename,
} = createTruncatedResponseHarness();
await truncatedApp.generateScriptCanvasTimelineAudio();

const truncatedPropertyUpdate = truncatedApp.events.find((event) => (
    event.type === 'api'
    && event.endpoint.endsWith('/tracks/sfx-track/segments/very-long-segment-id-alpha-bravo-charlie-delta-echo/properties')
));
assert.equal(truncatedPropertyUpdate.body.asset_filename, truncatedFilename);

const manySoundCueApp = createManySoundCueHarness();
const manySoundSegments = manySoundCueApp.currentTimelineProject.tracks.flatMap((track) => (
    track.segments.map((segment) => ({
        trackId: track.track_id,
        segmentId: segment.segment_id,
        startTime: segment.start_time,
        duration: segment.duration,
        segmentType: segment.segment_type,
        segment,
    }))
));
const manyResult = await manySoundCueApp.generateScriptCanvasTimelineSoundAssets('project-1', manySoundSegments);
const manyBatchEvents = manySoundCueApp.events.filter((event) => event.type === 'batch-many');
assert.equal(manyBatchEvents.length, 4, 'large sound passes should be split into smaller model requests');
assert.deepEqual(
    manyBatchEvents.map((event) => event.payload.items.map((item) => item.category)),
    [
        Array.from({ length: 24 }, () => 'sfx'),
        ['sfx'],
        Array.from({ length: 4 }, () => 'music'),
        ['music'],
    ],
);
assert.equal(manyResult.attachedCount, 30);
assert.equal(manyResult.skippedCount, 0);
assert.ok(
    manySoundCueApp.currentTimelineProject.tracks.every((track) => (
        track.segments.every((segment) => segment.audio_filename?.endsWith('.wav'))
    )),
    'each generated sound cue should be attached to its timeline marker as soon as its batch returns',
);

const delegationApp = createGenerateMissingDelegationHarness();
const delegationResult = await delegationApp.generateMissingTimelineAudio();
assert.equal(delegationResult, 'delegated');
assert.equal(delegationApp.delegated, true);

console.log('[unit] Script Canvas sound cue batch flow passed.');
