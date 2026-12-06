import assert from 'node:assert/strict';

globalThis.IndexTTSApp = class IndexTTSApp {};

await import('../../frontend/src/modules/api.js');
await import('../../frontend/src/modules/sfxLibrary.js');

function createAsset(assetType, index) {
    return {
        id: `${assetType}-${index}`,
        asset_type: assetType,
        name: `${assetType} prompt ${index}`,
        filename: `${assetType}-${index}.wav`,
        duration: assetType === 'music' ? 12 : 1.5,
        size_bytes: 120_000 + index,
        engine: assetType === 'music' ? 'ace-step-1.5' : 'moss-soundeffect-v2',
        badges: [assetType],
        tags: index === 0 ? ['generated', 'rare-metal-door'] : ['generated'],
        raw: {
            filename: `${assetType}-${index}.wav`,
            prompt: `${assetType} prompt ${index}`,
            engine: assetType === 'music' ? 'ace-step-1.5' : 'moss-soundeffect-v2',
            quality_score: index === 1 ? 0.42 : 0.9,
            quality_warning: index === 1 ? 'Needs audition' : '',
        },
    };
}

function createPagedResponse(assetType, offset, limit) {
    const total = assetType === 'sfx' ? 100 : 82;
    const remaining = Math.max(0, total - offset);
    const count = Math.min(limit, remaining);
    const items = Array.from({ length: count }, (_, index) => createAsset(assetType, offset + index));
    const nextOffset = offset + count;
    return {
        items,
        has_more: nextOffset < total,
        next_offset: nextOffset,
        smart_views: [
            { id: 'recent', label: 'Recently added', system: true },
        ],
    };
}

const app = new IndexTTSApp();
const requestedUrls = [];
app.escapeHtml = (value = '') => String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
app.renderSfxLibraryShelf = () => {};
app.showNotification = () => {};
app.apiRequest = async (url, options = {}) => {
    requestedUrls.push(url);
    if (options.method === 'DELETE') {
        return { success: true, message: 'Deleted' };
    }
    const [path, queryString = ''] = String(url).split('?');
    const assetType = decodeURIComponent(path.split('/').pop() || 'sfx');
    const params = new URLSearchParams(queryString);
    const offset = Number.parseInt(params.get('offset') || '0', 10);
    const limit = Number.parseInt(params.get('limit') || '80', 10);
    return createPagedResponse(assetType, offset, limit);
};

const directStatusApp = new IndexTTSApp();
directStatusApp.apiRequest = async () => ({
    available: true,
    partially_available: false,
    engines: {
        sound: { available: true, engine: 'moss-soundeffect-v2' },
        music: { available: true, engine: 'ace-step-1.5' },
    },
});
directStatusApp.renderSfxLibraryShelf = () => {};
assert.equal((await directStatusApp.refreshSfxStatus()).available, true);
assert.equal(directStatusApp.sfxStatus.engines.music.engine, 'ace-step-1.5');
assert.equal(directStatusApp.sfxStatusLoading, false);

const wrappedStatusApp = new IndexTTSApp();
wrappedStatusApp.apiRequest = async () => ({
    success: true,
    details: {
        available: true,
        partially_available: false,
        engines: {
            sound: { available: true, engine: 'moss-soundeffect-v2' },
            music: { available: true, engine: 'ace-step-1.5' },
        },
    },
});
wrappedStatusApp.renderSfxLibraryShelf = () => {};
assert.equal((await wrappedStatusApp.refreshSfxStatus()).available, true);
assert.equal(wrappedStatusApp.sfxStatus.engines.sound.engine, 'moss-soundeffect-v2');
assert.equal(wrappedStatusApp.sfxStatusLoading, false);

await app.loadSfxAssets({ suppressNotifications: true });

assert.equal(app.sfxAssets.length, 80);
assert.equal(app.musicAssets.length, 80);
assert.equal(app.ambienceAssets.length, 80);
assert.equal(app.sfxAssetLibraryPaging.sfx.hasMore, true);
assert.equal(app.assetLibraryResponses.sfx.smart_views[0].id, 'recent');

app.sfxLibraryMode = 'sfx-library';
app.sfxLibraryVisibleLimit = 60;
await app.showMoreSfxLibraryAssets('sfx');

assert.equal(app.sfxAssets.length, 100);
assert.equal(app.sfxAssetLibraryPaging.sfx.hasMore, false);
assert.ok(requestedUrls.some((url) => url.includes('/asset-library/sfx') && url.includes('offset=80')));

requestedUrls.length = 0;
app.sfxLibrarySearch = 'rare door';
app.sfxLibraryFilter = 'locked';
app.sfxLibrarySort = 'name';
await app.loadSfxAssets({ suppressNotifications: true });
await app.loadMoreSfxAssets('sfx');
assert.ok(requestedUrls.some((url) => (
    url.includes('/asset-library/sfx')
    && url.includes('query=rare+door')
    && url.includes('filter=locked')
    && url.includes('sort=name')
    && url.includes('offset=80')
)));

requestedUrls.length = 0;
app.sfxLibrarySearch = '';
app.sfxLibraryFilter = 'short';
app.sfxLibrarySort = 'duration';
await app.loadSfxAssets({ suppressNotifications: true });
assert.ok(requestedUrls.every((url) => (
    url.includes('filter=short')
    && url.includes('sort=duration')
)));

app.sfxLibrarySearch = 'rare-metal-door';
app.sfxLibraryFilter = 'all';
assert.equal(app.getVisibleSfxAssets('sfx').length, 1);
assert.equal(app.getVisibleSfxAssets('sfx')[0].filename, 'sfx-0.wav');

app.sfxLibrarySearch = '';
app.sfxLibraryFilter = 'needs-review';
assert.equal(app.getVisibleSfxAssets('sfx').some((asset) => asset.filename === 'sfx-1.wav'), true);

const musicBrowser = app.renderSfxAssetBrowser('music');
assert.match(musicBrowser, /Load more Music/);
assert.match(musicBrowser, /data-sfx-view="grid"/);

app.setSfxLibraryView('grid');
assert.equal(app.sfxLibraryView, 'grid');
const gridBrowser = app.renderSfxAssetBrowser('sfx');
assert.match(gridBrowser, /data-sound-browser-view="grid"/);
assert.match(gridBrowser, /data-sfx-action="delete"/);

app.setSfxLibraryMode('import');
assert.equal(app.sfxLibraryMode, 'import');
assert.equal(typeof app.importSfxAsset, 'function');

app.sfxAssets = [
    {
        category: 'sfx',
        prompt: 'delete this sound',
        filename: 'delete-this.wav',
        duration: 1.5,
        url: '/api/sfx/audio/sfx/delete-this.wav',
    },
];
app.selectedSfxAsset = app.sfxAssets[0];
app.loadSfxAssets = async () => [];
await app.deleteSfxAsset(app.sfxAssets[0]);
assert.equal(app.sfxAssets.some((asset) => asset.filename === 'delete-this.wav'), false);
assert.equal(app.selectedSfxAsset, null);
assert.ok(requestedUrls.some((url) => url.includes('/sfx/sfx/delete-this.wav')));

const placementApp = new IndexTTSApp();
let createdTrack = null;
let createdSegmentBody = null;
placementApp.currentTimelineProjectId = 'project-sfx';
placementApp.currentTimelineProject = { project_id: 'project-sfx', total_duration: 7, tracks: [] };
placementApp.createTimelineTrackInternal = async (payload) => {
    createdTrack = payload;
    return { track_id: 'track-ambience', track_name: payload.trackName, track_type: payload.trackType };
};
placementApp.apiRequest = async (_url, options = {}) => {
    createdSegmentBody = JSON.parse(options.body || '{}');
    return { segment: { segment_id: 'segment-ambience' } };
};
placementApp.loadTimelineProject = async () => {};
placementApp.renderTimelineProject = () => {};
placementApp.showNotification = () => {};
await placementApp.placeSfxAssetOnTimeline({
    category: 'ambience',
    prompt: 'steady rain on windows',
    filename: 'rain.wav',
    duration: 12,
});
assert.equal(createdTrack.trackType, 'ambience');
assert.equal(createdTrack.trackName, 'Ambience');
assert.equal(createdSegmentBody.segment_type, 'ambience');
assert.equal(createdSegmentBody.asset_category, 'ambience');

const lockCalls = [];
placementApp.updateAssetLibraryBulk = async (payload) => {
    lockCalls.push(payload);
    return { success: true };
};
placementApp.loadSfxAssets = async () => [];
await placementApp.lockSfxAsset({
    filename: 'rain.wav',
    asset_library_id: 'ambience:rain.wav',
});
assert.deepEqual(lockCalls[0], {
    item_ids: ['ambience:rain.wav'],
    action: 'lock',
});

console.log('SFX asset library paging checks passed');
