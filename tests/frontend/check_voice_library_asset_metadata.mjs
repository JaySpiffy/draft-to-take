import assert from 'node:assert/strict';

globalThis.IndexTTSApp = class IndexTTSApp {};

await import('../../frontend/src/modules/api.js');
await import('../../frontend/src/modules/voiceLibrary.js');

function createVoiceAsset(index) {
    return {
        id: `voice:voice-${index}.wav`,
        asset_type: 'voices',
        filename: `voice-${index}.wav`,
        name: `Voice ${index}`,
        favorite: index === 80,
        locked: index === 80,
        badges: index === 80 ? ['AI Synth'] : [],
        tags: index === 80 ? ['page-81'] : [],
    };
}

function createCharacterAsset(index) {
    return {
        id: `character:character-${index}`,
        asset_type: 'characters',
        name: `Character ${index}`,
        favorite: index === 80,
        locked: index === 80,
        raw: {
            id: `character-${index}`,
            script_label: `Character ${index}`,
        },
    };
}

function pagedItems(factory, offset, limit, total = 81) {
    const count = Math.min(limit, Math.max(0, total - offset));
    const items = Array.from({ length: count }, (_, index) => factory(offset + index));
    const nextOffset = offset + count;
    return {
        items,
        has_more: nextOffset < total,
        next_offset: nextOffset,
        smart_views: [
            {
                id: 'synth-nova',
                label: 'Synth Nova',
                query: 'nova',
                filter: 'ai-synth',
                sort: 'newest',
            },
        ],
    };
}

const app = new IndexTTSApp();
globalThis.document = {
    getElementById: (id) => (
        id === 'synthetic-character-sample-text'
            ? { value: 'Baseline sample line.' }
            : null
    ),
};
app.populateSpeakerSelects = () => {};
app.renderAvailableVoices = () => {};
app.renderVoiceLibraryShelf = () => {};
app.renderTimelineSpeakerOptions = () => {};
app.renderScriptCanvasCastOptions = () => {};
app.showNotification = () => {};
app.apiRequest = async (url, options = {}) => {
    if (options.method === 'DELETE' && String(url).startsWith('/speakers/')) {
        return { success: true };
    }
    if (options.method === 'DELETE' && String(url).startsWith('/files/source_clips/')) {
        return { success: true };
    }
    if (url === '/speakers/') {
        return {
            speakers: Array.from({ length: 81 }, (_, index) => ({
                filename: `voice-${index}.wav`,
                name: `Voice ${index}`,
            })),
        };
    }
    if (url === '/characters/') {
        return {
            characters: Array.from({ length: 81 }, (_, index) => ({
                id: `character-${index}`,
                script_label: `Character ${index}`,
                voice_filename: `voice-${index}.wav`,
            })),
        };
    }
    if (url === '/characters/synthetic-voice/status') {
        return { available: false };
    }
    if (String(url).startsWith('/characters/synthetic-voice/baseline/plan')) {
        return {
            details: {
                takes_per_combo: 3,
                selected_recipe_count: 2,
                total_selected: 6,
                full_ui_voice_count: 1440,
            },
        };
    }
    if (url === '/characters/synthetic-voice/baseline/start') {
        return {
            details: {
                job_id: 'synthetic-baseline-test',
                status: 'queued',
                total_count: 6,
            },
        };
    }
    const [path, queryString = ''] = String(url).split('?');
    const params = new URLSearchParams(queryString);
    const offset = Number.parseInt(params.get('offset') || '0', 10);
    const limit = Number.parseInt(params.get('limit') || '200', 10);
    if (path.endsWith('/asset-library/voices')) {
        return pagedItems(createVoiceAsset, offset, limit);
    }
    if (path.endsWith('/asset-library/characters')) {
        return pagedItems(createCharacterAsset, offset, limit);
    }
    throw new Error(`Unexpected API request: ${url}`);
};

await app.loadSpeakers({
    includeCharacterProfiles: false,
    includeSyntheticStatus: false,
});
const lastVoice = app.speakers.find((speaker) => speaker.filename === 'voice-80.wav');
assert.equal(lastVoice.favorite, true);
assert.equal(lastVoice.locked, true);
assert.deepEqual(lastVoice.asset_library_tags, ['page-81']);

await app.loadCharacterProfiles({ render: false, suppressNotification: true });
const lastCharacter = app.characterProfiles.find((character) => character.id === 'character-80');
assert.equal(lastCharacter.favorite, true);
assert.equal(lastCharacter.locked, true);

app.applyAssetLibrarySmartView('voices', 'synth-nova');
assert.equal(app.voiceLibrarySearch, 'nova');
assert.equal(app.voiceLibraryFilter, 'ai_synth');
assert.equal(app.voiceLibrarySort, 'newest');

app.setVoiceAssetBrowserView('voices', 'grid');
app.setVoiceAssetBrowserView('characters', 'grid');
app.setVoiceAssetBrowserView('sources', 'grid');
assert.equal(app.voiceLibraryView, 'grid');
assert.equal(app.characterLibraryView, 'grid');
assert.equal(app.voiceSourceClipView, 'grid');

let startedBaselineJobId = '';
app.pollSyntheticVoiceBaselineJob = async (jobId) => {
    startedBaselineJobId = jobId;
};
app.getSyntheticVoiceBaselineLimit = () => 2;
await app.startSyntheticVoiceBaseline(3);
assert.equal(startedBaselineJobId, 'synthetic-baseline-test');

const bulkCalls = [];
app.updateAssetLibraryBulk = async (payload) => {
    bulkCalls.push(payload);
    return { success: true };
};
app.assetLibrarySelectedIds = {
    voices: Array.from({ length: 1001 }, (_, index) => `voice:bulk-${index}.wav`),
};
await app.applyAssetLibraryBulkAction('voices', 'favorite');
assert.equal(bulkCalls.length, 3);
assert.deepEqual(bulkCalls.map((call) => call.item_ids.length), [500, 500, 1]);
assert.equal(bulkCalls.every((call) => call.action === 'favorite'), true);

app.sourceClips = [
    {
        filename: 'needs-review.wav',
        asset_library_review_status: 'Needs Review',
        asset_library_badges: [],
    },
    {
        filename: 'ready.wav',
    },
];
app.voiceLibrarySearch = '';
app.getCachedSourceClipDiagnostics = (filename) => (
    filename === 'needs-review.wav'
        ? { clone_readiness_label: 'EXCELLENT' }
        : { clone_readiness_label: 'EXCELLENT' }
);
app.voiceSourceClipFilter = 'needs_review';
assert.equal(
    app.getFilteredVoiceLibrarySourceClips().map((clip) => clip.filename).includes('needs-review.wav'),
    true,
);

app.speakers = [
    {
        filename: 'young_adult_male_very_low_pitch_british_accent_take_01.wav',
        name: 'Young Adult Male Very Low Pitch British Accent Take 01',
        voice_origin: 'ai_synth',
        voice_prompt: 'male, young adult, very low pitch, british accent',
    },
    {
        filename: 'elderly_female_high_pitch_american_accent_take_01.wav',
        name: 'Elderly Female High Pitch American Accent Take 01',
        voice_origin: 'ai_synth',
        voice_prompt: 'female, elderly, high pitch, american accent',
    },
    {
        filename: 'unknown_clone.wav',
        name: 'Unknown Clone',
        voice_origin: 'audio_clone',
    },
];
app.voiceLibrarySearch = '';
app.voiceLibraryFilter = 'all';
app.voiceLibraryAttributeFilters = {
    gender: 'male',
    age: 'young adult',
    pitch: 'very low pitch',
    accent: 'british accent',
};
assert.deepEqual(
    app.getFilteredVoiceLibrarySpeakers().map((speaker) => speaker.filename),
    ['young_adult_male_very_low_pitch_british_accent_take_01.wav'],
);
app.setVoiceLibraryAttributeFilter('gender', 'female');
assert.deepEqual(app.getFilteredVoiceLibrarySpeakers().map((speaker) => speaker.filename), []);
app.clearVoiceLibraryAttributeFilters();
assert.equal(app.getFilteredVoiceLibrarySpeakers().length, 3);

app.speakers = [
    { filename: 'delete-me.wav', name: 'Delete Me' },
    { filename: 'keep-me.wav', name: 'Keep Me' },
];
await app.deleteSpeakerFromVoiceLibrary('delete-me.wav');
assert.equal(app.speakers.some((speaker) => speaker.filename === 'delete-me.wav'), false);

app.sourceClips = [
    { filename: 'delete-source.wav' },
    { filename: 'keep-source.wav' },
];
app.sourceClipDiagnosticsCache = { 'delete-source.wav': { clone_readiness_label: 'GOOD' } };
app.loadSourceClips = async () => {};
await app.deleteSourceClipFromVoiceLibrary('delete-source.wav');
assert.equal(app.sourceClips.some((clip) => clip.filename === 'delete-source.wav'), false);
assert.equal(app.sourceClipDiagnosticsCache['delete-source.wav'], undefined);

console.log('Voice library asset metadata checks passed');
