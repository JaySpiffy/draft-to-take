// SFX/ambience/music asset library and audition workflow.

import { ensureTimelineState } from './timelineEditorShared.js';

const SFX_CATEGORY_LABELS = {
    sfx: 'SFX',
    ambience: 'Ambience',
    music: 'Music',
};
const SFX_ASSET_LIBRARY_PAGE_LIMIT = 80;

const SFX_LIBRARY_FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'favorites', label: 'Favorites' },
    { id: 'locked', label: 'Locked' },
    { id: 'needs-review', label: 'Needs review' },
    { id: 'unused', label: 'Unused' },
    { id: 'short', label: 'Short' },
    { id: 'long', label: 'Long' },
    { id: 'recent', label: 'Recently added' },
];

const SFX_LIBRARY_SORTS = [
    { id: 'newest', label: 'Newest' },
    { id: 'recently-used', label: 'Recently used' },
    { id: 'name', label: 'Name' },
    { id: 'duration', label: 'Duration' },
    { id: 'size', label: 'File size' },
];

const SFX_LIBRARY_VIEW_OPTIONS = [
    { id: 'compact', label: 'Compact' },
    { id: 'comfortable', label: 'Roomy' },
    { id: 'grid', label: 'Grid' },
];

function isLegacyNonCommercialSoundEngine(status = {}) {
    const nestedEngines = Object.values(status.engines || {});
    const identifiers = [status, ...nestedEngines].flatMap((engineStatus) => [
        engineStatus?.engine,
        engineStatus?.model_id,
        engineStatus?.sfx_model_id,
        engineStatus?.music_model_id,
    ]);
    const engine = identifiers.filter(Boolean).join(' ').toLowerCase();
    return engine.includes('woosh') || engine.includes('musicgen') || engine.includes('aemotionstudio');
}

function getSoundWorkerStatus(status = {}, category = 'sfx') {
    const engines = status.engines || {};
    if (category === 'music' && engines.music) {
        return engines.music;
    }
    if (category !== 'music' && engines.sound) {
        return engines.sound;
    }
    return status;
}

const SFX_STATE_DEFAULTS = {
    sfxAssets: [],
    ambienceAssets: [],
    musicAssets: [],
    assetLibraryResponses: {},
    sfxStatus: null,
    sfxStatusLoading: false,
    sfxAssetsLoading: false,
    sfxAssetsLoadError: '',
    sfxBusy: false,
    sfxImportBusy: false,
    sfxGenerationStatus: null,
    sfxLibraryMode: 'home',
    sfxLibrarySearch: '',
    sfxLibraryFilter: 'all',
    sfxLibrarySort: 'newest',
    sfxLibraryView: 'compact',
    sfxLibraryVisibleLimit: 60,
    sfxTakes: [],
    selectedSfxAsset: null,
    sfxAssetLibraryPaging: {},
    sfxAssetLibraryReloadTimer: null,
};

const SFX_STATE_ALIAS_PROPERTIES = Object.keys(SFX_STATE_DEFAULTS);

function cloneSfxStateDefault(value) {
    if (Array.isArray(value)) {
        return [];
    }
    if (value && typeof value === 'object') {
        return { ...value };
    }
    return value;
}

function defineSfxStateAliases(app) {
    SFX_STATE_ALIAS_PROPERTIES.forEach((propertyName) => {
        const descriptor = Object.getOwnPropertyDescriptor(app, propertyName);
        if (descriptor?.get && descriptor?.set) {
            return;
        }
        const hasOwnValue = Object.prototype.hasOwnProperty.call(app, propertyName);
        const ownValue = hasOwnValue ? app[propertyName] : undefined;
        if (hasOwnValue) {
            app.sfxState[propertyName] = ownValue;
        }
        Object.defineProperty(app, propertyName, {
            configurable: true,
            enumerable: true,
            get() {
                return this.sfxState?.[propertyName];
            },
            set(value) {
                if (!this.sfxState) {
                    this.sfxState = {};
                }
                this.sfxState[propertyName] = value;
            },
        });
    });
}

function ensureSfxState(app) {
    if (!app.sfxState || typeof app.sfxState !== 'object') {
        app.sfxState = {};
    }
    Object.entries(SFX_STATE_DEFAULTS).forEach(([key, value]) => {
        if (typeof app.sfxState[key] === 'undefined') {
            app.sfxState[key] = cloneSfxStateDefault(value);
        }
    });
    if (typeof app.defineStateAliases === 'function') {
        app.defineStateAliases('sfxState', SFX_STATE_ALIAS_PROPERTIES);
    } else {
        defineSfxStateAliases(app);
    }
    return app.sfxState;
}

function normalizeSoundAssetCategory(value = 'sfx') {
    const category = String(value || 'sfx').toLowerCase();
    if (category === 'music' || category === 'ambience') {
        return category;
    }
    return 'sfx';
}

function normalizeSfxAsset(asset = {}) {
    const category = normalizeSoundAssetCategory(asset.category);
    const createdAt = asset.created_at
        || asset.createdAt
        || (Number(asset.created_time || asset.createdTime || 0) > 0
            ? new Date(Number(asset.created_time || asset.createdTime) * 1000).toISOString()
            : '');
    return {
        filename: asset.filename || '',
        category,
        prompt: asset.prompt || '',
        duration: Number(asset.duration || 0),
        size_bytes: Number(asset.size_bytes || 0),
        locked: Boolean(asset.locked),
        favorite: Boolean(asset.favorite),
        tags: Array.isArray(asset.tags) ? asset.tags : [],
        badges: Array.isArray(asset.badges) ? asset.badges : [],
        review_status: asset.review_status || asset.reviewStatus || null,
        asset_library_id: asset.asset_library_id || asset.assetLibraryId || '',
        last_used: asset.last_used ?? asset.lastUsed ?? null,
        use_count: Number(asset.use_count ?? asset.useCount ?? 0),
        take_index: asset.take_index ?? null,
        engine: asset.engine || '',
        quality_score: Number.isFinite(Number(asset.quality_score)) ? Number(asset.quality_score) : null,
        quality_warning: asset.quality_warning || '',
        created_at: createdAt,
        url: asset.url || `/api/sfx/audio/${category}/${encodeURIComponent(asset.filename || '')}`,
    };
}

function normalizeSfxAssetLibraryItem(item = {}) {
    const raw = item.raw || {};
    return normalizeSfxAsset({
        ...raw,
        filename: item.filename || raw.filename,
        category: normalizeSoundAssetCategory(item.asset_type),
        prompt: raw.prompt || item.name,
        duration: item.duration ?? raw.duration,
        size_bytes: item.size_bytes ?? raw.size_bytes,
        engine: item.engine || raw.engine,
        locked: item.locked ?? raw.locked,
        url: item.url || raw.url,
        created_time: item.created_time,
        created_at: raw.created_at,
        asset_library_id: item.id,
        badges: item.badges,
        tags: item.tags,
        favorite: item.favorite,
        review_status: item.review_status,
        last_used: item.last_used,
        use_count: item.use_count,
    });
}

function formatSfxDuration(seconds) {
    const value = Number(seconds || 0);
    if (!Number.isFinite(value) || value <= 0) {
        return 'unknown';
    }
    return `${value.toFixed(value >= 10 ? 1 : 2)}s`;
}

function formatSfxSize(bytes) {
    const value = Number(bytes || 0);
    if (!Number.isFinite(value) || value <= 0) {
        return '';
    }
    if (value >= 1024 * 1024) {
        return `${(value / (1024 * 1024)).toFixed(1)} MB`;
    }
    return `${Math.max(1, Math.round(value / 1024))} KB`;
}

function formatSfxCreatedAt(value) {
    const timestamp = Date.parse(value || '');
    if (!Number.isFinite(timestamp)) {
        return 'local asset';
    }
    return new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }).format(new Date(timestamp));
}

function getSoundAssetBadgeClass(label = '') {
    const key = String(label || '').toLowerCase();
    if (key.includes('music')) {
        return 'music';
    }
    if (key.includes('ambience') || key.includes('ambient') || key.includes('background')) {
        return 'ambience';
    }
    if (key.includes('sfx')) {
        return 'sfx';
    }
    if (key.includes('locked')) {
        return 'locked';
    }
    if (key.includes('review') || key.includes('needs')) {
        return 'warning';
    }
    if (key.includes('generated') || key.includes('woosh') || key.includes('musicgen')) {
        return 'generated';
    }
    return 'neutral';
}

function renderSoundAssetMetadataBadges(app, asset = {}) {
    const labels = [
        SFX_CATEGORY_LABELS[asset.category] || 'SFX',
        ...(Array.isArray(asset.badges) ? asset.badges : []),
    ];
    if (asset.locked) {
        labels.push('Locked');
    }
    if (asset.review_status) {
        labels.push(asset.review_status);
    }
    if (asset.quality_warning) {
        labels.push('Needs audition');
    }

    const seen = new Set();
    return labels
        .map((label) => String(label || '').trim())
        .filter((label) => {
            const key = label.toLowerCase();
            if (!label || seen.has(key)) {
                return false;
            }
            seen.add(key);
            return true;
        })
        .slice(0, 5)
        .map((label) => `
            <span class="sound-origin-badge ${app.escapeHtml(getSoundAssetBadgeClass(label))}">
                ${app.escapeHtml(label)}
            </span>
        `)
        .join('');
}

function renderSoundAssetTags(app, asset = {}) {
    const tags = (Array.isArray(asset.tags) ? asset.tags : [])
        .map((tag) => String(tag || '').trim())
        .filter(Boolean)
        .slice(0, 3);
    if (!tags.length) {
        return '';
    }
    return `
        <div class="asset-library-tags sound-asset-tags">
            ${tags.map((tag) => `<span class="asset-library-tag">${app.escapeHtml(tag)}</span>`).join('')}
        </div>
    `;
}

function getSfxAssetTimestamp(asset = {}) {
    const value = Date.parse(asset.created_at || '');
    return Number.isFinite(value) ? value : 0;
}

function getSfxAssetSearchHaystack(asset = {}) {
    return [
        asset.filename,
        asset.prompt,
        asset.engine,
        asset.category,
        SFX_CATEGORY_LABELS[asset.category],
        asset.review_status,
        asset.quality_warning,
        asset.asset_library_id,
        ...(Array.isArray(asset.tags) ? asset.tags : []),
        ...(Array.isArray(asset.badges) ? asset.badges : []),
    ].join(' ').toLowerCase();
}

function createSfxGenerationStatus(status = {}) {
    return {
        state: status.state || 'idle',
        title: status.title || 'Ready to generate',
        detail: status.detail || 'SFX, ambience, and music models load on demand. Long first runs can take a few minutes.',
        meta: status.meta || 'Idle',
    };
}

function getSfxCategoryAssetKey(category = 'sfx') {
    const normalizedCategory = normalizeSoundAssetCategory(category);
    if (normalizedCategory === 'music') {
        return 'musicAssets';
    }
    if (normalizedCategory === 'ambience') {
        return 'ambienceAssets';
    }
    return 'sfxAssets';
}

function mergeSfxAssets(existing = [], incoming = []) {
    const seen = new Set();
    const merged = [];
    [...(existing || []), ...(incoming || [])].forEach((asset) => {
        const key = String(asset.id || asset.filename || asset.path || `${asset.category}:${asset.prompt}`).trim();
        if (!key || seen.has(key)) {
            return;
        }
        seen.add(key);
        merged.push(asset);
    });
    return merged;
}

function createSfxPagingState(response = {}, itemCount = 0) {
    const nextOffset = Number.isFinite(Number(response.next_offset))
        ? Number(response.next_offset)
        : itemCount;
    return {
        nextOffset,
        hasMore: Boolean(response.has_more),
        loading: false,
    };
}

function getSfxFilterForServer(filter = 'all') {
    const raw = String(filter || 'all').trim() || 'all';
    const candidates = [raw, raw.replace(/_/g, '-'), raw.replace(/-/g, '_')];
    return candidates.find((candidate) => SFX_LIBRARY_FILTERS.some((item) => item.id === candidate)) || 'all';
}

function getSfxSortForServer(sort = 'newest') {
    return SFX_LIBRARY_SORTS.some((item) => item.id === sort) ? sort : 'newest';
}

IndexTTSApp.prototype.getSfxAssetLibraryRequestOptions = function(options = {}) {
    ensureSfxState(this);
    const offset = Math.max(0, Number(options.offset || 0));
    return {
        query: this.sfxState.sfxLibrarySearch || '',
        filter: getSfxFilterForServer(this.sfxState.sfxLibraryFilter || 'all'),
        sort: getSfxSortForServer(this.sfxState.sfxLibrarySort || 'newest'),
        limit: SFX_ASSET_LIBRARY_PAGE_LIMIT,
        offset,
        suppressErrorNotification: true,
        suppressErrorLog: true,
    };
};

IndexTTSApp.prototype.loadSfxAssets = async function(options = {}) {
    ensureSfxState(this);
    this.sfxState.sfxAssetsLoading = true;
    this.sfxState.sfxAssetsLoadError = '';
    this.refreshWorkspaceSummaryCounts?.();
    try {
        if (typeof this.fetchAssetLibrary === 'function') {
            try {
                const categories = ['sfx', 'ambience', 'music'];
                const responses = await Promise.all(categories.map((category) => this.fetchAssetLibrary(category, {
                    ...this.getSfxAssetLibraryRequestOptions({ offset: 0 }),
                })));
                this.sfxState.sfxAssetLibraryPaging = this.sfxState.sfxAssetLibraryPaging || {};
                const assets = [];
                categories.forEach((category, index) => {
                    const response = responses[index] || {};
                    const categoryAssets = this.getAssetLibraryItemsFromResponse(response).map(normalizeSfxAssetLibraryItem);
                    const normalizedAssets = categoryAssets.filter((asset) => asset.category === category);
                    this.sfxState[getSfxCategoryAssetKey(category)] = normalizedAssets;
                    this.sfxState.sfxAssetLibraryPaging[category] = createSfxPagingState(response, normalizedAssets.length);
                    assets.push(...normalizedAssets);
                });
                this.renderSfxLibraryShelf?.();
                this.refreshWorkspaceSummaryCounts?.();
                return assets;
            } catch (assetError) {
                console.warn('Shared sound asset library metadata unavailable; falling back to SFX endpoint.', assetError);
            }
        }
        const response = await this.apiRequest('/sfx/');
        const assets = Array.isArray(response.assets) ? response.assets.map(normalizeSfxAsset) : [];
        this.sfxState.sfxAssets = assets.filter((asset) => asset.category === 'sfx');
        this.sfxState.ambienceAssets = assets.filter((asset) => asset.category === 'ambience');
        this.sfxState.musicAssets = assets.filter((asset) => asset.category === 'music');
        this.renderSfxLibraryShelf?.();
        this.refreshWorkspaceSummaryCounts?.();
        return assets;
    } catch (error) {
        console.error('Failed to load SFX assets:', error);
        this.sfxState.sfxAssetsLoadError = error.message || 'Failed to load sound assets';
        if (!options.suppressNotifications) {
            this.showNotification?.('Error', error.message || 'Failed to load SFX assets.', 'error');
        }
        return [];
    } finally {
        this.sfxState.sfxAssetsLoading = false;
        this.refreshWorkspaceSummaryCounts?.();
    }
};

IndexTTSApp.prototype.refreshSfxStatus = async function(options = {}) {
    ensureSfxState(this);
    if (this.sfxState.sfxStatusLoading) {
        return this.sfxState.sfxStatus;
    }
    this.sfxState.sfxStatusLoading = true;
    try {
        const response = await this.apiRequest('/sfx/status');
        this.sfxState.sfxStatus = response && Object.prototype.hasOwnProperty.call(response, 'details')
            ? response.details
            : response || null;
        this.renderSfxLibraryShelf?.();
        return this.sfxState.sfxStatus;
    } catch (error) {
        console.error('Failed to refresh SFX status:', error);
        this.sfxState.sfxStatus = { available: false, service_error: error.message };
        if (!options.suppressNotifications) {
            this.showNotification?.('Error', error.message || 'Failed to refresh SFX status.', 'error');
        }
        this.renderSfxLibraryShelf?.();
        return this.sfxState.sfxStatus;
    } finally {
        this.sfxState.sfxStatusLoading = false;
    }
};

IndexTTSApp.prototype.setSfxLibraryMode = function(mode = 'home') {
    ensureSfxState(this);
    const allowed = ['home', 'create', 'import', 'sfx-library', 'ambience-library', 'music-library'];
    this.sfxState.sfxLibraryMode = allowed.includes(mode) ? mode : 'home';
    this.renderSfxLibraryShelf?.();
};

IndexTTSApp.prototype.setSfxLibrarySearch = function(value = '') {
    ensureSfxState(this);
    this.sfxState.sfxLibrarySearch = String(value || '').trim().toLowerCase();
    this.sfxState.sfxLibraryVisibleLimit = 60;
    this.renderSfxLibraryShelf?.();
    this.scheduleSfxAssetLibraryReload?.();
};

IndexTTSApp.prototype.setSfxLibraryFilter = function(value = 'all') {
    ensureSfxState(this);
    this.sfxState.sfxLibraryFilter = getSfxFilterForServer(value);
    this.sfxState.sfxLibraryVisibleLimit = 60;
    this.renderSfxLibraryShelf?.();
    this.scheduleSfxAssetLibraryReload?.();
};

IndexTTSApp.prototype.setSfxLibrarySort = function(value = 'newest') {
    ensureSfxState(this);
    this.sfxState.sfxLibrarySort = getSfxSortForServer(value);
    this.renderSfxLibraryShelf?.();
    this.scheduleSfxAssetLibraryReload?.();
};

IndexTTSApp.prototype.setSfxLibraryView = function(value = 'compact') {
    ensureSfxState(this);
    this.sfxState.sfxLibraryView = SFX_LIBRARY_VIEW_OPTIONS.some((view) => view.id === value) ? value : 'compact';
    this.renderSfxLibraryShelf?.();
};

IndexTTSApp.prototype.scheduleSfxAssetLibraryReload = function() {
    ensureSfxState(this);
    if (this.sfxState.sfxAssetLibraryReloadTimer) {
        clearTimeout(this.sfxState.sfxAssetLibraryReloadTimer);
    }
    this.sfxState.sfxAssetLibraryReloadTimer = setTimeout(() => {
        this.sfxState.sfxAssetLibraryReloadTimer = null;
        this.loadSfxAssets?.({ suppressNotifications: true });
    }, 200);
};

IndexTTSApp.prototype.loadMoreSfxAssets = async function(category = 'sfx') {
    ensureSfxState(this);
    const normalizedCategory = normalizeSoundAssetCategory(category);
    const paging = this.sfxState.sfxAssetLibraryPaging?.[normalizedCategory];
    if (!paging?.hasMore || paging.loading || typeof this.fetchAssetLibrary !== 'function') {
        return false;
    }

    paging.loading = true;
    this.renderSfxLibraryShelf?.();
    try {
        const response = await this.fetchAssetLibrary(normalizedCategory, {
            ...this.getSfxAssetLibraryRequestOptions({ offset: Math.max(0, Number(paging.nextOffset || 0)) }),
            offset: Math.max(0, Number(paging.nextOffset || 0)),
        });
        const incoming = this.getAssetLibraryItemsFromResponse(response)
            .map(normalizeSfxAssetLibraryItem)
            .filter((asset) => asset.category === normalizedCategory);
        const assetKey = getSfxCategoryAssetKey(normalizedCategory);
        this.sfxState[assetKey] = mergeSfxAssets(this.sfxState[assetKey] || [], incoming);
        this.sfxState.sfxAssetLibraryPaging[normalizedCategory] = {
            ...createSfxPagingState(response, this.sfxState[assetKey].length),
            loading: false,
        };
        return incoming.length > 0;
    } catch (error) {
        console.warn(`Failed to load more ${normalizedCategory} assets:`, error);
        paging.loading = false;
        this.showNotification?.('Error', error.message || `Failed to load more ${SFX_CATEGORY_LABELS[normalizedCategory]} assets.`, 'error');
        return false;
    } finally {
        this.renderSfxLibraryShelf?.();
    }
};

IndexTTSApp.prototype.showMoreSfxLibraryAssets = async function(category = null) {
    ensureSfxState(this);
    const modeCategory = this.sfxState.sfxLibraryMode === 'music-library'
        ? 'music'
        : this.sfxState.sfxLibraryMode === 'ambience-library'
            ? 'ambience'
            : 'sfx';
    const normalizedCategory = normalizeSoundAssetCategory(category || modeCategory);
    this.sfxState.sfxLibraryVisibleLimit = Number(this.sfxState.sfxLibraryVisibleLimit || 60) + 60;
    const loadedCount = (this.sfxState[getSfxCategoryAssetKey(normalizedCategory)] || []).length;
    if (loadedCount < this.sfxState.sfxLibraryVisibleLimit || this.sfxState.sfxAssetLibraryPaging?.[normalizedCategory]?.hasMore) {
        await this.loadMoreSfxAssets(normalizedCategory);
    }
    this.renderSfxLibraryShelf?.();
};

IndexTTSApp.prototype.getVisibleSfxAssets = function(category = 'sfx') {
    ensureSfxState(this);
    const normalizedCategory = normalizeSoundAssetCategory(category);
    const source = (normalizedCategory === 'music'
        ? this.sfxState.musicAssets
        : normalizedCategory === 'ambience'
            ? this.sfxState.ambienceAssets
            : this.sfxState.sfxAssets) || [];
    const query = this.sfxState.sfxLibrarySearch || '';
    const filter = this.sfxState.sfxLibraryFilter || 'all';
    const sort = this.sfxState.sfxLibrarySort || 'newest';

    let assets = [...source];
    if (query) {
        assets = assets.filter((asset) => getSfxAssetSearchHaystack(asset).includes(query));
    }

    if (filter === 'favorites') {
        assets = assets.filter((asset) => asset.favorite);
    } else if (filter === 'locked') {
        assets = assets.filter((asset) => asset.locked);
    } else if (filter === 'needs-review') {
        assets = assets.filter((asset) => (
            asset.review_status
            || asset.quality_warning
            || (asset.quality_score !== null && asset.quality_score < 0.7)
        ));
    } else if (filter === 'unused') {
        assets = assets.filter((asset) => Number(asset.use_count || 0) === 0);
    } else if (filter === 'short') {
        assets = assets.filter((asset) => Number(asset.duration || 0) > 0 && Number(asset.duration || 0) <= 2);
    } else if (filter === 'long') {
        assets = assets.filter((asset) => Number(asset.duration || 0) >= 8);
    } else if (filter === 'recent') {
        const newest = Math.max(0, ...source.map(getSfxAssetTimestamp));
        const recentCutoff = newest ? newest - 1000 * 60 * 60 * 24 * 14 : 0;
        assets = assets.filter((asset) => getSfxAssetTimestamp(asset) >= recentCutoff);
    }

    assets.sort((left, right) => {
        if (sort === 'name') {
            return String(left.prompt || left.filename).localeCompare(String(right.prompt || right.filename));
        }
        if (sort === 'duration') {
            return Number(left.duration || 0) - Number(right.duration || 0);
        }
        if (sort === 'size') {
            return Number(right.size_bytes || 0) - Number(left.size_bytes || 0);
        }
        if (sort === 'recently-used') {
            return Number(right.last_used || 0) - Number(left.last_used || 0)
                || getSfxAssetTimestamp(right) - getSfxAssetTimestamp(left);
        }
        return getSfxAssetTimestamp(right) - getSfxAssetTimestamp(left)
            || String(right.filename || '').localeCompare(String(left.filename || ''));
    });

    return assets;
};

IndexTTSApp.prototype.renderSfxAssetBrowser = function(category = 'sfx', options = {}) {
    ensureSfxState(this);
    const normalizedCategory = normalizeSoundAssetCategory(category);
    const assets = this.getVisibleSfxAssets(normalizedCategory);
    const total = normalizedCategory === 'music'
        ? (this.sfxState.musicAssets || []).length
        : normalizedCategory === 'ambience'
            ? (this.sfxState.ambienceAssets || []).length
            : (this.sfxState.sfxAssets || []).length;
    const limit = Math.max(1, Number(this.sfxState.sfxLibraryVisibleLimit || 60));
    const visibleAssets = assets.slice(0, limit);
    const paging = this.sfxState.sfxAssetLibraryPaging?.[normalizedCategory] || {};
    const hasMore = assets.length > visibleAssets.length || Boolean(paging.hasMore);
    const title = `${SFX_CATEGORY_LABELS[normalizedCategory] || 'SFX'} Library`;
    const activeFilter = this.sfxState.sfxLibraryFilter || 'all';
    const activeSort = this.sfxState.sfxLibrarySort || 'newest';
    const activeView = this.sfxState.sfxLibraryView || 'compact';
    const selectedCount = this.getAssetLibrarySelection?.(normalizedCategory)?.size || 0;
    const smartViews = (this.getAssetLibrarySmartViews?.(normalizedCategory) || []).slice(0, 8);

    const filters = SFX_LIBRARY_FILTERS.map((filter) => `
        <button class="sound-browser-chip ${activeFilter === filter.id ? 'active' : ''}" type="button" data-sfx-filter="${filter.id}">
            ${this.escapeHtml(filter.label)}
        </button>
    `).join('');
    const sortOptions = SFX_LIBRARY_SORTS.map((sort) => `
        <option value="${sort.id}" ${activeSort === sort.id ? 'selected' : ''}>${this.escapeHtml(sort.label)}</option>
    `).join('');
    const smartViewMarkup = smartViews.map((view) => `
        <button class="asset-browser-chip smart-view" type="button" data-asset-library-kind="${normalizedCategory}" data-asset-library-smart-view="${this.escapeHtml(view.id)}">
            ${view.system ? '<i class="fas fa-sparkles"></i>' : '<i class="fas fa-bookmark"></i>'}
            ${this.escapeHtml(view.label)}
        </button>
    `).join('');
    const viewMarkup = SFX_LIBRARY_VIEW_OPTIONS.map((view) => `
        <button class="${activeView === view.id ? 'active' : ''}" type="button" data-sfx-view="${view.id}">
            ${this.escapeHtml(view.label)}
        </button>
    `).join('');

    return `
        <div class="sound-asset-browser" data-sound-browser-category="${normalizedCategory}" data-sound-browser-view="${activeView}">
            <div class="sound-browser-header asset-browser-toolbar">
                <div class="asset-browser-toolbar-row sound-browser-toolbar-row">
                    <div class="asset-browser-summary">
                        <span class="studio-panel-kicker">${this.escapeHtml(title)}</span>
                        <strong>${visibleAssets.length} of ${assets.length} shown${assets.length !== total ? ` from ${total} total` : ''}</strong>
                        ${selectedCount ? `<span class="asset-browser-selection-pill">${selectedCount} selected</span>` : ''}
                    </div>
                    <div class="asset-browser-filter-row sound-browser-filter-row" aria-label="${this.escapeHtml(title)} filters">
                        ${filters}
                    </div>
                    <div class="sound-browser-controls asset-browser-tools">
                        <label class="sound-browser-sort asset-browser-sort">
                            <span>Sort</span>
                            <select data-sfx-sort>
                                ${sortOptions}
                            </select>
                        </label>
                        <div class="sound-browser-view-toggle asset-browser-view-toggle" aria-label="Library density">
                            ${viewMarkup}
                        </div>
                    </div>
                </div>
                <div class="asset-browser-toolbar-row secondary">
                    <div class="asset-browser-filter-row smart-views" aria-label="${this.escapeHtml(title)} smart views">
                        ${smartViewMarkup || '<span class="asset-browser-hint">Smart views appear after the library loads.</span>'}
                        <button class="asset-browser-chip save-view" type="button" data-asset-library-kind="${normalizedCategory}" data-asset-library-save-view>
                            <i class="fas fa-plus"></i> Save view
                        </button>
                    </div>
                    <div class="asset-browser-bulk-actions ${selectedCount ? 'active' : ''}" aria-live="polite">
                        <button class="btn btn-secondary btn-small" type="button" data-asset-library-type="${normalizedCategory}" data-asset-library-bulk-action="favorite" ${selectedCount ? '' : 'disabled'}>Favorite</button>
                        <button class="btn btn-secondary btn-small" type="button" data-asset-library-type="${normalizedCategory}" data-asset-library-bulk-action="lock" ${selectedCount ? '' : 'disabled'}>Lock</button>
                        <button class="btn btn-secondary btn-small" type="button" data-asset-library-type="${normalizedCategory}" data-asset-library-bulk-action="set-review-status" ${selectedCount ? '' : 'disabled'}>Needs review</button>
                        <button class="btn btn-secondary btn-small" type="button" data-asset-library-type="${normalizedCategory}" data-asset-library-bulk-action="add-tags" ${selectedCount ? '' : 'disabled'}>Tag</button>
                        <button class="btn btn-secondary btn-small" type="button" data-asset-library-type="${normalizedCategory}" data-asset-library-clear-selection ${selectedCount ? '' : 'disabled'}>Clear</button>
                    </div>
                </div>
            </div>
            <div class="sound-asset-table" role="list" aria-label="${this.escapeHtml(title)} assets">
                ${visibleAssets.length && activeView !== 'grid' ? `
                    <div class="sound-asset-table-head" aria-hidden="true">
                        <span>Select</span>
                        <span>Asset</span>
                        <span>Duration</span>
                        <span>Size</span>
                        <span>Engine</span>
                        <span>Actions</span>
                    </div>
                ` : ''}
                <div class="sound-asset-browser-list">
                    ${this.renderSfxAssetRows(visibleAssets, {
                        emptyText: options.emptyText,
                        compact: activeView === 'compact',
                        grid: activeView === 'grid',
                    })}
                </div>
            </div>
            ${hasMore ? `
                <button class="btn btn-secondary btn-small sound-browser-show-more" type="button" data-sfx-show-more data-sfx-show-more-category="${this.escapeHtml(normalizedCategory)}" ${paging.loading ? 'disabled' : ''}>
                    ${paging.loading
                        ? 'Loading more...'
                        : paging.hasMore
                            ? `Load more ${this.escapeHtml(SFX_CATEGORY_LABELS[normalizedCategory] || 'assets')}`
                            : `Show next 60 (${assets.length - visibleAssets.length} remaining)`}
                </button>
            ` : ''}
        </div>
    `;
};

IndexTTSApp.prototype.renderSfxAssetRows = function(assets = [], options = {}) {
    ensureSfxState(this);
    if (!assets.length) {
        return `
            <div class="empty-state compact-empty-state">
                <i class="fas fa-volume-xmark"></i>
                <p>${options.emptyText || 'No sound assets yet.'}</p>
            </div>
        `;
    }

    return assets.map((asset) => {
        const key = encodeURIComponent(`${asset.category}:${asset.filename}`);
        const selected = this.sfxState.selectedSfxAsset?.filename === asset.filename && this.sfxState.selectedSfxAsset?.category === asset.category;
        const durationText = asset.duration ? formatSfxDuration(asset.duration) : 'unknown';
        const sizeText = asset.size_bytes ? formatSfxSize(asset.size_bytes) : 'unknown';
        const engineText = asset.engine || 'local';
        const createdText = formatSfxCreatedAt(asset.created_at);
        const promptText = asset.prompt || asset.filename;
        const badgeMarkup = renderSoundAssetMetadataBadges(this, asset);
        const tagMarkup = renderSoundAssetTags(this, asset);
        const itemId = this.getAssetLibraryItemId?.(asset.category, asset) || `${asset.category}:${asset.filename}`;
        const iconClass = asset.category === 'music'
            ? 'fa-music'
            : asset.category === 'ambience'
                ? 'fa-cloud-rain'
                : 'fa-bolt';
        return `
            <article class="sound-asset-row ${options.compact ? 'compact' : ''} ${options.grid ? 'grid-card' : ''} ${selected ? 'selected' : ''}" data-sfx-asset-key="${key}" role="listitem" tabindex="0">
                <div class="asset-browser-select-cell sound-asset-select-cell">
                    ${this.renderAssetLibrarySelectionControl?.(asset.category, itemId, promptText) || ''}
                    <button class="sound-asset-play-dot" type="button" data-sfx-action="play" data-sfx-key="${key}" aria-label="Play ${this.escapeHtml(promptText)}">
                        <i class="fas ${iconClass}"></i>
                    </button>
                </div>
                <div class="sound-asset-main">
                    <div class="sound-asset-title-row">
                        <strong>${this.escapeHtml(promptText)}</strong>
                        ${badgeMarkup}
                    </div>
                    <span class="sound-asset-meta">${this.escapeHtml(asset.filename)}</span>
                    <span class="sound-asset-submeta">${this.escapeHtml(createdText)}</span>
                    ${tagMarkup}
                    ${asset.quality_warning ? `<span class="sound-asset-warning">${this.escapeHtml(asset.quality_warning)}</span>` : ''}
                </div>
                <div class="sound-asset-metric">
                    <span>Duration</span>
                    <strong>${this.escapeHtml(durationText)}</strong>
                </div>
                <div class="sound-asset-metric">
                    <span>Size</span>
                    <strong>${this.escapeHtml(sizeText)}</strong>
                </div>
                <div class="sound-asset-metric sound-asset-engine">
                    <span>Engine</span>
                    <strong>${this.escapeHtml(engineText)}</strong>
                </div>
                <div class="sound-asset-actions">
                    <button class="btn btn-secondary btn-small sound-action-label" type="button" data-sfx-action="play" data-sfx-key="${key}">
                        <i class="fas fa-play"></i> Play
                    </button>
                    <button class="btn btn-secondary btn-small" type="button" data-sfx-action="lock" data-sfx-key="${key}">
                        <i class="fas fa-lock"></i> Lock
                    </button>
                    <button class="btn btn-primary btn-small" type="button" data-sfx-action="place" data-sfx-key="${key}">
                        <i class="fas fa-grip-lines"></i> Place
                    </button>
                    <button class="btn btn-secondary btn-small" type="button" data-sfx-action="delete" data-sfx-key="${key}">
                        <i class="fas fa-trash"></i> Delete
                    </button>
                </div>
            </article>
        `;
    }).join('');
};

IndexTTSApp.prototype.findSfxAssetByKey = function(encodedKey = '') {
    ensureSfxState(this);
    const decoded = decodeURIComponent(encodedKey || '');
    const [category, ...filenameParts] = decoded.split(':');
    const filename = filenameParts.join(':');
    const assets = [
        ...(this.sfxState.sfxAssets || []),
        ...(this.sfxState.ambienceAssets || []),
        ...(this.sfxState.musicAssets || []),
        ...(this.sfxState.sfxTakes || []),
    ];
    return assets.find((asset) => asset.category === category && asset.filename === filename) || null;
};

IndexTTSApp.prototype.renderSfxAssetInspector = function() {
    ensureSfxState(this);
    const inspector = document.getElementById('sfx-library-inspector');
    if (!inspector) {
        return;
    }

    const asset = this.sfxState.selectedSfxAsset || null;
    if (!asset) {
        inspector.innerHTML = `
            <span class="studio-panel-kicker">Sound Inspector</span>
            <h4>Select an asset</h4>
            <p>Pick an SFX, ambience bed, or music cue to see full metadata, preview it, place it on the timeline, or delete it.</p>
            <div class="voice-library-inspector-actions">
                <button class="btn btn-secondary btn-small" type="button" data-open-page="studio" data-open-tab="script-canvas">
                    Open Script Canvas
                </button>
            </div>
        `;
        return;
    }

    const key = encodeURIComponent(`${asset.category}:${asset.filename}`);
    const label = SFX_CATEGORY_LABELS[asset.category] || 'Sound';
    const duration = formatSfxDuration(asset.duration);
    const size = formatSfxSize(asset.size_bytes) || 'Unknown';
    const created = formatSfxCreatedAt(asset.created_at);
    const badges = renderSoundAssetMetadataBadges(this, asset);
    const tags = renderSoundAssetTags(this, asset);
    inspector.innerHTML = `
        <span class="studio-panel-kicker">${this.escapeHtml(label)} Asset</span>
        <h4 class="voice-library-inspector-title">
            <span>${this.escapeHtml(asset.prompt || asset.filename || 'Sound asset')}</span>
            ${badges}
        </h4>
        <p>${this.escapeHtml(asset.category === 'ambience'
            ? 'Scene-length ambience bed. Place it where the location starts, then adjust duration on the timeline.'
            : asset.category === 'music'
                ? 'Music cue or bed. Keep it on the music track so dialogue stays easy to mix.'
                : 'Reusable sound effect. Place it at the exact moment the cue should happen.')}</p>
        ${tags}
        <dl class="voice-library-inspector-meta">
            <dt>File</dt>
            <dd><code>${this.escapeHtml(asset.filename || '')}</code></dd>
            <dt>Duration</dt>
            <dd>${this.escapeHtml(duration)}</dd>
            <dt>Size</dt>
            <dd>${this.escapeHtml(size)}</dd>
            <dt>Engine</dt>
            <dd>${this.escapeHtml(asset.engine || 'local')}</dd>
            <dt>Created</dt>
            <dd>${this.escapeHtml(created)}</dd>
            ${asset.quality_warning ? `
                <dt>Review</dt>
                <dd>${this.escapeHtml(asset.quality_warning)}</dd>
            ` : ''}
        </dl>
        <div class="voice-library-inspector-actions">
            <button class="btn btn-primary btn-small" type="button" data-sfx-action="play" data-sfx-key="${key}">
                <i class="fas fa-play"></i> Play
            </button>
            <button class="btn btn-secondary btn-small" type="button" data-sfx-action="place" data-sfx-key="${key}">
                <i class="fas fa-grip-lines"></i> Place
            </button>
            <button class="btn btn-secondary btn-small" type="button" data-sfx-action="lock" data-sfx-key="${key}">
                <i class="fas fa-lock"></i> Lock
            </button>
            <button class="btn btn-secondary btn-small" type="button" data-sfx-action="delete" data-sfx-key="${key}">
                <i class="fas fa-trash"></i> Delete
            </button>
        </div>
    `;
};

IndexTTSApp.prototype.renderSfxLibraryShelf = function() {
    ensureSfxState(this);
    const page = document.getElementById('sfx-page');
    if (!page) {
        return;
    }

    const sfxCount = this.sfxState.sfxAssets?.length || 0;
    const ambienceCount = this.sfxState.ambienceAssets?.length || 0;
    const musicCount = this.sfxState.musicAssets?.length || 0;
    const hasStatus = this.sfxState.sfxStatus !== null;
    const status = this.sfxState.sfxStatus || {};

    if (!hasStatus && !this.sfxState.sfxStatusLoading) {
        queueMicrotask(() => this.refreshSfxStatus?.({ suppressNotifications: true }));
    }

    const countBadge = document.getElementById('sfx-library-count');
    const ambienceBadge = document.getElementById('ambience-library-count');
    const musicBadge = document.getElementById('music-library-count');
    const statusBadge = document.getElementById('sfx-service-status');
    const searchInput = document.getElementById('sfx-library-search');
    const takesList = document.getElementById('sfx-takes-list');
    const sfxList = document.getElementById('sfx-library-list');
    const ambienceList = document.getElementById('ambience-library-list');
    const musicList = document.getElementById('music-library-list');
    const generateButton = document.getElementById('sfx-generate-btn');
    const importButton = document.getElementById('sfx-import-btn');
    const generationStatusEl = document.getElementById('sfx-generation-status');
    const generationStatusIcon = document.getElementById('sfx-generation-status-icon');
    const generationStatusTitle = document.getElementById('sfx-generation-status-title');
    const generationStatusDetail = document.getElementById('sfx-generation-status-detail');
    const generationStatusMeta = document.getElementById('sfx-generation-status-meta');

    page.dataset.sfxLibraryMode = this.sfxState.sfxLibraryMode || 'home';

    if (countBadge) countBadge.textContent = `${sfxCount} SFX`;
    if (ambienceBadge) ambienceBadge.textContent = `${ambienceCount} ambience`;
    if (musicBadge) musicBadge.textContent = `${musicCount} music`;
    if (statusBadge) {
        statusBadge.textContent = !hasStatus
            ? 'Checking...'
            : isLegacyNonCommercialSoundEngine(status)
            ? 'Legacy engine blocked'
            : status.partially_available
                ? 'Generation partly ready'
            : status.service_error || !status.available
                ? 'Generation offline'
                : 'Generation ready';
        statusBadge.classList.toggle('offline', hasStatus && !status.available && !status.partially_available);
        statusBadge.dataset.available = String(Boolean(status.available));
        statusBadge.dataset.partiallyAvailable = String(Boolean(status.partially_available));
        statusBadge.title = !hasStatus
            ? 'Checking the local MOSS and ACE-Step sound-generation workers.'
            : status.service_error
            || (status.available
                ? 'MOSS SFX/ambience and ACE-Step music workers are ready.'
                : 'Sound-generation workers have not reported ready yet.');
    }
    if (searchInput && searchInput.value !== (this.sfxState.sfxLibrarySearch || '')) {
        searchInput.value = this.sfxState.sfxLibrarySearch || '';
    }
    if (generateButton) {
        generateButton.disabled = Boolean(this.sfxState.sfxBusy);
        generateButton.innerHTML = this.sfxState.sfxBusy
            ? '<i class="fas fa-spinner"></i> Generating...'
            : '<i class="fas fa-wand-magic-sparkles"></i> Generate Takes';
    }
    if (importButton) {
        importButton.disabled = Boolean(this.sfxState.sfxImportBusy);
        importButton.innerHTML = this.sfxState.sfxImportBusy
            ? '<i class="fas fa-spinner fa-spin"></i> Importing...'
            : '<i class="fas fa-file-audio"></i> Import Audio';
    }
    if (generationStatusEl) {
        const generationStatus = createSfxGenerationStatus(this.sfxState.sfxGenerationStatus || {});
        const state = this.sfxState.sfxBusy ? 'working' : generationStatus.state;
        generationStatusEl.className = `sound-generation-status ${state}`;
        generationStatusEl.setAttribute('aria-busy', this.sfxState.sfxBusy ? 'true' : 'false');
        if (generationStatusTitle) generationStatusTitle.textContent = generationStatus.title;
        if (generationStatusDetail) generationStatusDetail.textContent = generationStatus.detail;
        if (generationStatusMeta) generationStatusMeta.textContent = generationStatus.meta;
        if (generationStatusIcon) {
            const iconClass = state === 'working'
                ? 'fa-spinner'
                : state === 'success'
                    ? 'fa-circle-check'
                    : state === 'error'
                        ? 'fa-triangle-exclamation'
                        : 'fa-circle';
            generationStatusIcon.innerHTML = `<i class="fas ${iconClass}"></i>`;
        }
    }

    page.querySelectorAll('[data-sfx-library-tab]').forEach((button) => {
        const active = button.dataset.sfxLibraryTab === this.sfxState.sfxLibraryMode;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    page.querySelectorAll('[data-sfx-library-panel]').forEach((panel) => {
        panel.classList.toggle('active', panel.dataset.sfxLibraryPanel === this.sfxState.sfxLibraryMode);
    });

    if (takesList) {
        takesList.innerHTML = this.renderSfxAssetRows(this.sfxState.sfxTakes || [], {
            emptyText: 'Generate takes to audition them here.',
        });
    }
    if (sfxList) {
        sfxList.innerHTML = this.renderSfxAssetBrowser('sfx', {
            emptyText: 'No SFX assets yet.',
            description: 'Reusable sound effects with filters for locked takes, review warnings, duration, and recency.',
        });
    }
    if (ambienceList) {
        ambienceList.innerHTML = this.renderSfxAssetBrowser('ambience', {
            emptyText: 'No ambience beds yet.',
            description: 'Reusable room tones, weather, traffic, spaceship hums, and other scene-long beds.',
        });
    }
    if (musicList) {
        musicList.innerHTML = this.renderSfxAssetBrowser('music', {
            emptyText: 'No music assets yet.',
            description: 'Reusable music beds and stingers. Keep them searchable by prompt, engine, duration, and file size.',
        });
    }
    this.renderSfxAssetInspector();
};

IndexTTSApp.prototype.importSfxAsset = async function() {
    ensureSfxState(this);
    const fileInput = document.getElementById('sfx-import-file');
    const categoryInput = document.getElementById('sfx-import-category');
    const nameInput = document.getElementById('sfx-import-name');
    const file = fileInput?.files?.[0];
    if (!file) {
        this.showNotification?.('Choose audio', 'Select a WAV, MP3, FLAC, OGG, or M4A file to import.', 'warning');
        return;
    }

    const category = normalizeSoundAssetCategory(categoryInput?.value || 'sfx');
    const formData = new FormData();
    formData.append('file', file, file.name || 'audio.wav');
    formData.append('category', category);
    const displayName = (nameInput?.value || '').trim();
    if (displayName) {
        formData.append('display_name', displayName);
    }

    this.sfxState.sfxImportBusy = true;
    this.renderSfxLibraryShelf?.();
    try {
        const response = await fetch(`${this.apiBaseUrl}/sfx/import`, {
            method: 'POST',
            body: formData,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            const detail = typeof data.detail === 'string' ? data.detail : data.message;
            throw new Error(detail || `Import failed (${response.status})`);
        }

        await this.loadSfxAssets({ suppressNotifications: true });
        if (fileInput) fileInput.value = '';
        if (nameInput) nameInput.value = '';
        const destinationMode = category === 'music'
            ? 'music-library'
            : category === 'ambience'
                ? 'ambience-library'
                : 'sfx-library';
        this.setSfxLibraryMode(destinationMode);
        this.showNotification?.('Audio imported', data.message || `${file.name} is ready in the local library.`, 'success');
    } catch (error) {
        console.error('Failed to import sound asset:', error);
        this.showNotification?.('Import failed', error.message || 'Could not import that audio file.', 'error');
    } finally {
        this.sfxState.sfxImportBusy = false;
        this.renderSfxLibraryShelf?.();
    }
};

IndexTTSApp.prototype.generateSfxTakes = async function() {
    ensureSfxState(this);
    const promptInput = document.getElementById('sfx-prompt-input');
    const durationInput = document.getElementById('sfx-duration-input');
    const countInput = document.getElementById('sfx-take-count-input');
    const categorySelect = document.getElementById('sfx-category-select');
    const outputNameInput = document.getElementById('sfx-output-name-input');
    const category = normalizeSoundAssetCategory(categorySelect?.value || 'sfx');
    const workerStatus = getSoundWorkerStatus(this.sfxState.sfxStatus || {}, category);

    if (isLegacyNonCommercialSoundEngine(this.sfxState.sfxStatus || {})) {
        this.showNotification?.(
            'Legacy engine blocked',
            'This saved status came from the retired Woosh/MusicGen runtime. Restart with the MOSS and ACE-Step workers or import licensed audio.',
            'warning',
        );
        return;
    }
    if (!workerStatus?.available) {
        const workerName = category === 'music' ? 'ACE-Step music' : 'MOSS SFX/ambience';
        this.showNotification?.(
            `${workerName} worker is not ready`,
            workerStatus?.service_error || `Start the ${workerName} worker, or import licensed audio.`,
            'warning',
        );
        return;
    }

    const prompt = (promptInput?.value || '').trim();
    if (!prompt) {
        this.showNotification?.('Warning', 'Describe the SFX or music cue first.', 'warning');
        return;
    }

    const payload = {
        prompt,
        category,
        duration: Number(durationInput?.value || 1.5),
        take_count: Number(countInput?.value || 3),
        output_name: (outputNameInput?.value || '').trim() || undefined,
    };
    const categoryLabel = SFX_CATEGORY_LABELS[payload.category] || 'SFX';

    this.sfxState.sfxBusy = true;
    this.sfxState.sfxGenerationStatus = createSfxGenerationStatus({
        state: 'working',
        title: `Generating ${payload.take_count} ${categoryLabel} take${payload.take_count === 1 ? '' : 's'}...`,
        detail: 'Loading the sidecar model if needed, then rendering audio. This can take a few minutes on the first run.',
        meta: `${payload.duration}s | ${prompt.slice(0, 80)}${prompt.length > 80 ? '...' : ''}`,
    });
    this.renderSfxLibraryShelf?.();
    try {
        const response = await this.apiRequest('/sfx/generate', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
        this.sfxState.sfxTakes = Array.isArray(response.assets) ? response.assets.map(normalizeSfxAsset) : [];
        await this.loadSfxAssets({ suppressNotifications: true });
        this.sfxState.sfxStatus = response.status || this.sfxState.sfxStatus;
        this.sfxState.sfxGenerationStatus = createSfxGenerationStatus({
            state: 'success',
            title: `${this.sfxState.sfxTakes.length || 0} take${this.sfxState.sfxTakes.length === 1 ? '' : 's'} ready`,
            detail: 'Audition the results below, lock the best one, then place it on the matching timeline track.',
            meta: categoryLabel,
        });
        this.setSfxLibraryMode('create');
        this.showNotification?.('Success', response.message || `Generated ${this.sfxState.sfxTakes.length} take(s).`, 'success');
    } catch (error) {
        console.error('Failed to generate SFX takes:', error);
        this.sfxState.sfxGenerationStatus = createSfxGenerationStatus({
            state: 'error',
            title: 'Generation failed',
            detail: error.message || 'Failed to generate SFX takes.',
            meta: 'Needs attention',
        });
        this.showNotification?.('Error', error.message || 'Failed to generate SFX takes.', 'error');
    } finally {
        this.sfxState.sfxBusy = false;
        this.renderSfxLibraryShelf?.();
    }
};

IndexTTSApp.prototype.playSfxAsset = function(asset) {
    if (!asset?.url && !asset?.filename) {
        this.showNotification?.('Warning', 'This asset does not have audio to play yet.', 'warning');
        return;
    }
    const category = String(asset.category || asset.asset_category || asset.assetCategory || 'sfx')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '');
    const audioUrl = asset.url || `${this.apiBaseUrl}/sfx/audio/${encodeURIComponent(category || 'sfx')}/${encodeURIComponent(asset.filename)}`;
    if (typeof this.playVersionAudio === 'function') {
        this.playVersionAudio(`${category || 'sfx'}/${asset.filename || audioUrl}`, audioUrl).catch((error) => {
            console.error('Failed to play sound asset:', error);
        });
        return;
    }
    const audio = new Audio(audioUrl);
    audio.play().catch((error) => {
        this.showNotification?.('Error', error.message || 'Browser blocked audio playback.', 'error');
    });
};

IndexTTSApp.prototype.lockSfxAsset = async function(asset) {
    ensureSfxState(this);
    if (!asset) {
        return;
    }
    asset.locked = true;
    this.sfxState.selectedSfxAsset = asset;
    if (asset.asset_library_id && typeof this.updateAssetLibraryBulk === 'function') {
        try {
            await this.updateAssetLibraryBulk({
                item_ids: [asset.asset_library_id],
                action: 'lock',
            }, {
                suppressErrorNotification: true,
                suppressErrorLog: true,
            });
            await this.loadSfxAssets?.({ suppressNotifications: true });
        } catch (error) {
            console.warn('Failed to persist SFX asset lock:', error);
            this.showNotification?.('Warning', error.message || 'The take is locked locally, but the library metadata could not be saved.', 'warning');
        }
    }
    this.showNotification?.('Selected', `${asset.filename} is locked as the preferred take.`, 'success');
    if (typeof document !== 'undefined') {
        this.renderSfxLibraryShelf?.();
    }
};

IndexTTSApp.prototype.deleteSfxAsset = async function(asset) {
    ensureSfxState(this);
    if (!asset?.filename) {
        return;
    }
    const category = normalizeSoundAssetCategory(asset.category);
    const label = SFX_CATEGORY_LABELS[category] || 'sound asset';
    const displayName = asset.prompt || asset.filename;
    if (
        typeof window !== 'undefined'
        && !window.confirm(`Delete ${label} "${displayName}"?\n\nThis removes the generated audio file from the local library.`)
    ) {
        return;
    }

    await this.apiRequest(`/sfx/${encodeURIComponent(category)}/${encodeURIComponent(asset.filename)}`, {
        method: 'DELETE',
    });
    const assetKey = getSfxCategoryAssetKey(category);
    this.sfxState[assetKey] = (this.sfxState[assetKey] || []).filter((item) => item.filename !== asset.filename);
    this.sfxState.sfxTakes = (this.sfxState.sfxTakes || []).filter((item) => item.filename !== asset.filename || item.category !== category);
    if (this.sfxState.selectedSfxAsset?.filename === asset.filename && this.sfxState.selectedSfxAsset?.category === category) {
        this.sfxState.selectedSfxAsset = null;
    }
    await this.loadSfxAssets?.({ suppressNotifications: true });
    this.showNotification?.('Deleted', `${displayName} was removed from the ${label} library.`, 'success');
    this.renderSfxLibraryShelf?.();
};

IndexTTSApp.prototype.placeSfxAssetOnTimeline = async function(asset) {
    ensureTimelineState(this);
    if (!asset) {
        return;
    }
    if (!this.timelineState.currentTimelineProjectId) {
        const projectResponse = await this.apiRequest('/timeline/create', {
            method: 'POST',
            body: JSON.stringify({
                project_name: document.getElementById('script-canvas-title')?.value?.trim() || 'SFX Timeline',
                description: 'Created from the SFX Studio',
                production_language: 'en',
            }),
        });
        await this.loadTimelineProjects?.();
        await this.loadTimelineProject?.(projectResponse.project.project_id);
    }
    if (!this.timelineState.currentTimelineProjectId) {
        this.showNotification?.('Warning', 'Create or load a timeline project first.', 'warning');
        return;
    }

    const assetCategory = normalizeSoundAssetCategory(asset.category);
    const desiredTrackType = ['sfx', 'ambience', 'music'].includes(assetCategory) ? assetCategory : 'sfx';
    const desiredTrackName = assetCategory === 'music'
        ? 'Music'
        : assetCategory === 'ambience'
            ? 'Ambience'
            : 'SFX';
    let track = (this.timelineState.currentTimelineProject?.tracks || []).find((item) => (
        String(item.track_type || '').toLowerCase() === desiredTrackType
        && String(item.track_name || item.name || '').toLowerCase() === desiredTrackName.toLowerCase()
    ));
    if (!track) {
        track = await this.createTimelineTrackInternal?.({
            trackName: desiredTrackName,
            trackType: desiredTrackType,
            speakerFilename: '',
            preserveTrackInputs: true,
        });
    }
    if (!track?.track_id) {
        this.showNotification?.('Error', 'Could not create the SFX timeline track.', 'error');
        return;
    }

    const project = this.timelineState.currentTimelineProject || {};
    const startTime = Math.max(0, Number(project.total_duration || 0));
    const response = await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${track.track_id}/segments`, {
        method: 'POST',
        body: JSON.stringify({
            track_id: track.track_id,
            text: asset.prompt || asset.filename,
            segment_type: desiredTrackType,
            start_time: startTime,
            duration: asset.duration || 1.5,
            audio_filename: asset.filename,
            asset_filename: asset.filename,
            asset_category: assetCategory,
            sfx_prompt: asset.prompt || '',
            take_index: asset.take_index,
            script_canvas_marker_kind: assetCategory === 'ambience' ? 'ambience' : assetCategory,
        }),
    });

    await this.loadTimelineProject?.(this.timelineState.currentTimelineProjectId);
    this.timelineState.selectedTimelineTrackId = track.track_id;
    this.timelineState.selectedTimelineSegmentId = response.segment?.segment_id || null;
    this.renderTimelineProject?.();
    this.showNotification?.('Placed', `${asset.filename} was placed on the ${desiredTrackName} track.`, 'success');
};

IndexTTSApp.prototype.handleSfxLibraryAction = async function(actionElement) {
    ensureSfxState(this);
    const action = actionElement?.dataset?.sfxAction || '';
    if (!action) {
        return;
    }
    const asset = this.findSfxAssetByKey(actionElement.dataset.sfxKey || '');

    if (action === 'tab') {
        this.setSfxLibraryMode(actionElement.dataset.sfxTab || 'home');
        return;
    }
    if (action === 'refresh') {
        await Promise.all([
            this.loadSfxAssets(),
            this.refreshSfxStatus({ suppressNotifications: true }),
        ]);
        return;
    }
    if (action === 'generate') {
        await this.generateSfxTakes();
        return;
    }
    if (action === 'import') {
        await this.importSfxAsset();
        return;
    }
    if (action === 'unload') {
        const response = await this.apiRequest('/sfx/unload', { method: 'POST' });
        const unloadResult = response && Object.prototype.hasOwnProperty.call(response, 'details')
            ? response.details
            : response;
        this.sfxState.sfxStatus = unloadResult || { available: true, model_loaded: false };
        this.showNotification?.('SFX', response.message || 'SFX service unloaded.', 'success');
        this.renderSfxLibraryShelf?.();
        return;
    }
    if (action === 'play') {
        this.playSfxAsset(asset);
        return;
    }
    if (action === 'lock') {
        await this.lockSfxAsset(asset);
        return;
    }
    if (action === 'place') {
        await this.placeSfxAssetOnTimeline(asset);
        return;
    }
    if (action === 'delete') {
        await this.deleteSfxAsset(asset);
    }
};

IndexTTSApp.prototype.setupSfxLibraryEvents = function() {
    document.addEventListener('click', async (event) => {
        const tab = event.target.closest('[data-sfx-library-tab]');
        if (tab) {
            event.preventDefault();
            this.setSfxLibraryMode(tab.dataset.sfxLibraryTab || 'home');
            return;
        }

        const action = event.target.closest('[data-sfx-action]');
        if (action) {
            event.preventDefault();
            event.stopPropagation();
            this.handleSfxLibraryAction(action);
            return;
        }

        const filter = event.target.closest('[data-sfx-filter]');
        if (filter) {
            event.preventDefault();
            this.setSfxLibraryFilter(filter.dataset.sfxFilter || 'all');
            return;
        }

        const view = event.target.closest('[data-sfx-view]');
        if (view) {
            event.preventDefault();
            this.setSfxLibraryView(view.dataset.sfxView || 'compact');
            return;
        }

        const showMore = event.target.closest('[data-sfx-show-more]');
        if (showMore) {
            event.preventDefault();
            await this.showMoreSfxLibraryAssets(showMore.dataset.sfxShowMoreCategory);
        }
    });

    document.addEventListener('change', (event) => {
        const sortSelect = event.target.closest('[data-sfx-sort]');
        if (sortSelect) {
            this.setSfxLibrarySort(sortSelect.value || 'newest');
        }
    });

    const searchInput = document.getElementById('sfx-library-search');
    if (searchInput) {
        searchInput.addEventListener('input', () => this.setSfxLibrarySearch(searchInput.value || ''));
    }
};
