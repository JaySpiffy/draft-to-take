import {
    CHARACTER_LIBRARY_FILTERS,
    SOURCE_CLIP_LIBRARY_FILTERS,
    VOICE_ATTRIBUTE_FILTER_OPTIONS,
    VOICE_LIBRARY_FILTERS,
    VOICE_LIBRARY_SORTS,
    VOICE_LIBRARY_VIEW_OPTIONS,
    chunkAssetLibraryIds,
    ensureVoiceLibrarySpeakerPrepState,
    ensureVoiceLibraryState,
    findVoiceAttributeInText,
    getVoiceAttributeOptionLabel,
    getVoiceLibraryTimestamp,
    normalizeLibraryFilterForState,
    normalizeVoiceAttributeValue,
} from './voiceLibraryShared.js?v=2026-12-06-powerhouse-220';

IndexTTSApp.prototype.setVoiceLibraryMode = function(mode) {
    ensureVoiceLibraryState(this);
    if (mode === 'create-character') {
        this.switchPage?.('characters', { characterLibraryMode: 'create-character' });
        return;
    }
    if (mode === 'characters' || mode === 'character-library' || mode === 'library') {
        this.switchPage?.('characters', { characterLibraryMode: 'library' });
        return;
    }
    const validModes = ['home', 'synthetic-flow', 'my-voices', 'source-clips'];
    const nextMode = validModes.includes(mode) ? mode : 'home';
    if (nextMode !== this.voiceLibraryState.voiceLibraryMode) {
        this.voiceLibraryState.selectedVoiceLibraryItem = null;
    }
    this.voiceLibraryState.voiceLibraryMode = nextMode;
    if (nextMode === 'home' || nextMode === 'synthetic-flow') {
        this.voiceLibraryState.voiceLibrarySearch = '';
    }
    this.renderVoiceLibraryShelf();
};

IndexTTSApp.prototype.setCharacterLibraryMode = function(mode) {
    ensureVoiceLibraryState(this);
    const aliases = {
        characters: 'library',
        'character-library': 'library',
    };
    const requestedMode = aliases[mode] || mode;
    const validModes = ['home', 'create-character', 'library'];
    const nextMode = validModes.includes(requestedMode) ? requestedMode : 'home';
    if (nextMode !== 'library' && this.voiceLibraryState.selectedVoiceLibraryItem?.type === 'character') {
        this.voiceLibraryState.selectedVoiceLibraryItem = null;
    }
    this.voiceLibraryState.characterLibraryMode = nextMode;
    if (nextMode === 'home' || nextMode === 'create-character') {
        this.voiceLibraryState.characterLibrarySearch = '';
    }
    this.renderVoiceLibraryShelf();
};

IndexTTSApp.prototype.setVoiceLibrarySearch = function(searchTerm) {
    ensureVoiceLibraryState(this);
    this.voiceLibraryState.voiceLibrarySearch = String(searchTerm || '').trim();
    this.voiceLibraryState.voiceLibraryVisibleLimit = 80;
    this.voiceLibraryState.voiceSourceClipVisibleLimit = 80;
    this.renderVoiceLibraryShelf();
};

IndexTTSApp.prototype.setCharacterLibrarySearch = function(searchTerm) {
    ensureVoiceLibraryState(this);
    this.voiceLibraryState.characterLibrarySearch = String(searchTerm || '').trim();
    this.voiceLibraryState.characterLibraryVisibleLimit = 80;
    this.renderVoiceLibraryShelf();
};

IndexTTSApp.prototype.getVoiceAssetBrowserState = function(kind = 'voices') {
    ensureVoiceLibraryState(this);
    const states = {
        voices: {
            filter: this.voiceLibraryState.voiceLibraryFilter || 'all',
            sort: this.voiceLibraryState.voiceLibrarySort || 'name',
            view: this.voiceLibraryState.voiceLibraryView || 'compact',
            limit: this.voiceLibraryState.voiceLibraryVisibleLimit || 80,
            filterKey: 'voiceLibraryFilter',
            sortKey: 'voiceLibrarySort',
            viewKey: 'voiceLibraryView',
            limitKey: 'voiceLibraryVisibleLimit',
            filters: VOICE_LIBRARY_FILTERS,
        },
        characters: {
            filter: this.voiceLibraryState.characterLibraryFilter || 'all',
            sort: this.voiceLibraryState.characterLibrarySort || 'name',
            view: this.voiceLibraryState.characterLibraryView || 'compact',
            limit: this.voiceLibraryState.characterLibraryVisibleLimit || 80,
            filterKey: 'characterLibraryFilter',
            sortKey: 'characterLibrarySort',
            viewKey: 'characterLibraryView',
            limitKey: 'characterLibraryVisibleLimit',
            filters: CHARACTER_LIBRARY_FILTERS,
        },
        sources: {
            filter: this.voiceLibraryState.voiceSourceClipFilter || 'all',
            sort: this.voiceLibraryState.voiceSourceClipSort || 'newest',
            view: this.voiceLibraryState.voiceSourceClipView || 'compact',
            limit: this.voiceLibraryState.voiceSourceClipVisibleLimit || 80,
            filterKey: 'voiceSourceClipFilter',
            sortKey: 'voiceSourceClipSort',
            viewKey: 'voiceSourceClipView',
            limitKey: 'voiceSourceClipVisibleLimit',
            filters: SOURCE_CLIP_LIBRARY_FILTERS,
        },
    };
    return states[kind] || states.voices;
};

IndexTTSApp.prototype.getAssetLibraryTypeForKind = function(kind = 'voices') {
    const map = {
        voices: 'voices',
        characters: 'characters',
        sources: 'source-clips',
        sfx: 'sfx',
        ambience: 'ambience',
        music: 'music',
    };
    return map[kind] || 'voices';
};

IndexTTSApp.prototype.getAssetLibraryItemId = function(kind = 'voices', item = {}) {
    const assetType = this.getAssetLibraryTypeForKind(kind);
    if (item.asset_library_id) {
        return item.asset_library_id;
    }
    if (assetType === 'characters') {
        return `character:${item.id || item.script_label || item.scriptLabel || item.name || ''}`;
    }
    if (assetType === 'source-clips') {
        return `source-clip:${item.filename || item.name || ''}`;
    }
    if (assetType === 'sfx' || assetType === 'ambience' || assetType === 'music') {
        return `${assetType}:${item.filename || item.name || ''}`;
    }
    return `voice:${item.filename || item.name || ''}`;
};

IndexTTSApp.prototype.renderAssetLibrarySelectionControl = function(assetType = 'voices', itemId = '', label = 'asset') {
    const selected = this.isAssetLibrarySelected(assetType, itemId);
    return `
        <label class="asset-browser-select-control" title="Select ${this.escapeHtml(label)}">
            <input type="checkbox" data-asset-library-select data-asset-library-type="${this.escapeHtml(assetType)}" data-asset-library-id="${this.escapeHtml(itemId)}" ${selected ? 'checked' : ''} aria-label="Select ${this.escapeHtml(label)}">
        </label>
    `;
};

IndexTTSApp.prototype.getAssetLibrarySelection = function(assetType = 'voices') {
    ensureVoiceLibraryState(this);
    this.voiceLibraryState.assetLibrarySelectedIds = this.voiceLibraryState.assetLibrarySelectedIds || {};
    const ids = this.voiceLibraryState.assetLibrarySelectedIds[assetType] || [];
    return new Set(ids);
};

IndexTTSApp.prototype.setAssetLibrarySelection = function(assetType = 'voices', ids = []) {
    ensureVoiceLibraryState(this);
    this.voiceLibraryState.assetLibrarySelectedIds = this.voiceLibraryState.assetLibrarySelectedIds || {};
    this.voiceLibraryState.assetLibrarySelectedIds[assetType] = Array.from(new Set(ids.filter(Boolean)));
};

IndexTTSApp.prototype.isAssetLibrarySelected = function(assetType = 'voices', itemId = '') {
    return this.getAssetLibrarySelection(assetType).has(itemId);
};

IndexTTSApp.prototype.toggleAssetLibrarySelection = function(assetType = 'voices', itemId = '', checked = false) {
    if (!itemId) {
        return;
    }
    const selection = this.getAssetLibrarySelection(assetType);
    if (checked) {
        selection.add(itemId);
    } else {
        selection.delete(itemId);
    }
    this.setAssetLibrarySelection(assetType, Array.from(selection));
    this.renderVoiceLibraryShelf?.();
    this.renderSfxLibraryShelf?.();
};

IndexTTSApp.prototype.clearAssetLibrarySelection = function(assetType = 'voices') {
    this.setAssetLibrarySelection(assetType, []);
    this.renderVoiceLibraryShelf?.();
    this.renderSfxLibraryShelf?.();
};

IndexTTSApp.prototype.applyAssetLibraryBulkAction = async function(assetType = 'voices', action = 'favorite') {
    ensureVoiceLibraryState(this);
    const itemIds = Array.from(this.getAssetLibrarySelection(assetType));
    if (!itemIds.length) {
        this.showNotification?.('Info', 'Select one or more library assets first.', 'info');
        return;
    }

    const payload = { action };
    if (action === 'add-tags') {
        const tags = window.prompt('Add tags separated by commas');
        if (!tags) {
            return;
        }
        payload.tags = tags.split(',').map((tag) => tag.trim()).filter(Boolean);
    }
    if (action === 'set-review-status') {
        payload.review_status = 'Needs Review';
    }

    try {
        for (const chunk of chunkAssetLibraryIds(itemIds)) {
            await this.updateAssetLibraryBulk?.({
                ...payload,
                item_ids: chunk,
            }, { suppressErrorNotification: true });
        }
        this.clearAssetLibrarySelection(assetType);
        if (assetType === 'voices') {
            await this.loadSpeakers?.();
        } else if (assetType === 'characters') {
            await this.loadCharacterProfiles?.({ suppressNotification: true });
        } else if (assetType === 'source-clips') {
            await this.loadSourceClips?.(false);
        } else if (assetType === 'sfx' || assetType === 'ambience' || assetType === 'music') {
            await this.loadSfxAssets?.({ suppressNotifications: true });
        }
        this.showNotification?.('Success', `Updated ${itemIds.length} asset${itemIds.length === 1 ? '' : 's'}.`, 'success');
    } catch (error) {
        console.error('Failed to apply asset library bulk action:', error);
        this.showNotification?.('Error', error.message || 'Failed to update selected assets.', 'error');
    }
};

IndexTTSApp.prototype.getAssetLibrarySmartViews = function(assetType = 'voices') {
    const response = this.sfxState.assetLibraryResponses?.[assetType] || {};
    return Array.isArray(response.smart_views) ? response.smart_views : [];
};

IndexTTSApp.prototype.applyAssetLibrarySmartView = function(kind = 'voices', viewId = '') {
    ensureVoiceLibraryState(this);
    const assetType = this.getAssetLibraryTypeForKind(kind);
    const view = this.getAssetLibrarySmartViews(assetType).find((item) => item.id === viewId);
    if (!view) {
        return;
    }
    if (kind === 'sfx' || kind === 'ambience' || kind === 'music') {
        const sfxFilters = ['all', 'favorites', 'locked', 'needs-review', 'unused', 'short', 'long', 'recent'];
        const sfxSorts = ['newest', 'recently-used', 'name', 'duration', 'size'];
        this.sfxState.sfxLibrarySearch = String(view.query || '').trim().toLowerCase();
        this.sfxState.sfxLibraryFilter = normalizeLibraryFilterForState(view.filter, sfxFilters.map((id) => ({ id })));
        this.sfxState.sfxLibrarySort = sfxSorts.includes(view.sort) ? view.sort : 'newest';
        this.sfxState.sfxLibraryVisibleLimit = 60;
        this.loadSfxAssets?.({ suppressNotifications: true });
        this.renderSfxLibraryShelf?.();
        return;
    }
    const state = this.getVoiceAssetBrowserState(kind);
    const nextFilter = normalizeLibraryFilterForState(view.filter, state.filters);
    const query = String(view.query || '').trim();
    if (kind === 'characters') {
        this.voiceLibraryState.characterLibrarySearch = query;
    } else {
        this.voiceLibraryState.voiceLibrarySearch = query;
    }
    this[state.filterKey] = nextFilter;
    this[state.sortKey] = VOICE_LIBRARY_SORTS.some((sort) => sort.id === view.sort) ? view.sort : (kind === 'sources' ? 'newest' : 'name');
    this[state.limitKey] = 80;
    this.renderVoiceLibraryShelf?.();
};

IndexTTSApp.prototype.saveCurrentAssetLibrarySmartView = async function(kind = 'voices') {
    if (kind === 'sfx' || kind === 'ambience' || kind === 'music') {
        const label = window.prompt('Name this smart view');
        if (!label) {
            return;
        }
        const assetType = this.getAssetLibraryTypeForKind(kind);
        try {
            await this.saveAssetLibrarySmartView?.({
                label,
                asset_type: assetType,
                query: this.sfxState.sfxLibrarySearch || '',
                filter: this.sfxState.sfxLibraryFilter || 'all',
                sort: this.sfxState.sfxLibrarySort || 'newest',
            });
            await this.loadSfxAssets?.({ suppressNotifications: true });
            this.showNotification?.('Success', `Saved smart view "${label}".`, 'success');
            this.renderSfxLibraryShelf?.();
        } catch (error) {
            console.error('Failed to save SFX smart view:', error);
            this.showNotification?.('Error', error.message || 'Failed to save smart view.', 'error');
        }
        return;
    }
    const state = this.getVoiceAssetBrowserState(kind);
    const label = window.prompt('Name this smart view');
    if (!label) {
        return;
    }
    const assetType = this.getAssetLibraryTypeForKind(kind);
    const query = kind === 'characters' ? (this.voiceLibraryState.characterLibrarySearch || '') : (this.voiceLibraryState.voiceLibrarySearch || '');
    try {
        await this.saveAssetLibrarySmartView?.({
            label,
            asset_type: assetType,
            query,
            filter: state.filter || 'all',
            sort: state.sort || 'newest',
        });
        if (assetType === 'voices') {
            await this.loadSpeakers?.();
        } else if (assetType === 'characters') {
            await this.loadCharacterProfiles?.({ suppressNotification: true });
        } else if (assetType === 'source-clips' && typeof this.fetchCompleteAssetLibrary === 'function') {
            await this.fetchCompleteAssetLibrary('source-clips', { limit: 200, suppressErrorNotification: true, suppressErrorLog: true });
        }
        this.showNotification?.('Success', `Saved smart view "${label}".`, 'success');
        this.renderVoiceLibraryShelf?.();
    } catch (error) {
        console.error('Failed to save asset library smart view:', error);
        this.showNotification?.('Error', error.message || 'Failed to save smart view.', 'error');
    }
};

IndexTTSApp.prototype.setVoiceAssetBrowserFilter = function(kind = 'voices', value = 'all') {
    ensureVoiceLibraryState(this);
    const state = this.getVoiceAssetBrowserState(kind);
    const nextValue = state.filters.some((filter) => filter.id === value) ? value : 'all';
    this[state.filterKey] = nextValue;
    this[state.limitKey] = 80;
    this.renderVoiceLibraryShelf();
};

IndexTTSApp.prototype.setVoiceLibraryAttributeFilter = function(kind = '', value = 'all') {
    ensureVoiceLibraryState(this);
    if (!VOICE_ATTRIBUTE_FILTER_OPTIONS[kind]) {
        return;
    }
    const normalized = normalizeVoiceAttributeValue(value) || 'all';
    const isAllowed = VOICE_ATTRIBUTE_FILTER_OPTIONS[kind].some((option) => (
        normalizeVoiceAttributeValue(option.id) === normalized
    ));
    this.voiceLibraryState.voiceLibraryAttributeFilters = {
        ...this.getVoiceLibraryAttributeFilters(),
        [kind]: isAllowed ? normalized : 'all',
    };
    this.voiceLibraryState.voiceLibraryVisibleLimit = 80;
    this.renderVoiceLibraryShelf();
};

IndexTTSApp.prototype.clearVoiceLibraryAttributeFilters = function() {
    ensureVoiceLibraryState(this);
    this.voiceLibraryState.voiceLibraryAttributeFilters = {
        gender: 'all',
        age: 'all',
        pitch: 'all',
        accent: 'all',
    };
    this.voiceLibraryState.voiceLibraryVisibleLimit = 80;
    this.renderVoiceLibraryShelf();
};

IndexTTSApp.prototype.setVoiceAssetBrowserSort = function(kind = 'voices', value = 'name') {
    ensureVoiceLibraryState(this);
    const fallback = kind === 'sources' ? 'newest' : 'name';
    const nextValue = VOICE_LIBRARY_SORTS.some((sort) => sort.id === value) ? value : fallback;
    const state = this.getVoiceAssetBrowserState(kind);
    this[state.sortKey] = nextValue;
    this[state.limitKey] = 80;
    this.renderVoiceLibraryShelf();
};

IndexTTSApp.prototype.setVoiceAssetBrowserView = function(kind = 'voices', value = 'compact') {
    ensureVoiceLibraryState(this);
    const nextValue = VOICE_LIBRARY_VIEW_OPTIONS.some((view) => view.id === value) ? value : 'compact';
    const state = this.getVoiceAssetBrowserState(kind);
    this[state.viewKey] = nextValue;
    this.renderVoiceLibraryShelf();
};

IndexTTSApp.prototype.showMoreVoiceAssetBrowserItems = function(kind = 'voices') {
    ensureVoiceLibraryState(this);
    const state = this.getVoiceAssetBrowserState(kind);
    this[state.limitKey] = Math.max(Number(state.limit || 80) + 80, 80);
    this.renderVoiceLibraryShelf();
};

IndexTTSApp.prototype.sortVoiceAssetBrowserItems = function(items = [], kind = 'voices', getters = {}) {
    const state = this.getVoiceAssetBrowserState(kind);
    const sort = state.sort || (kind === 'sources' ? 'newest' : 'name');
    const getName = getters.name || ((item) => item?.filename || item?.name || '');
    const getSize = getters.size || ((item) => Number(item?.size_kb || item?.size_bytes || 0));
    const getTimestamp = getters.timestamp || getVoiceLibraryTimestamp;
    const getLastUsed = getters.lastUsed || ((item) => Number(item?.last_used || item?.lastUsed || 0));
    return [...items].sort((left, right) => {
        if (sort === 'newest') {
            return getTimestamp(right) - getTimestamp(left)
                || String(getName(left)).localeCompare(String(getName(right)));
        }
        if (sort === 'recently-used') {
            return getLastUsed(right) - getLastUsed(left)
                || getTimestamp(right) - getTimestamp(left)
                || String(getName(left)).localeCompare(String(getName(right)));
        }
        if (sort === 'size') {
            return Number(getSize(right) || 0) - Number(getSize(left) || 0)
                || String(getName(left)).localeCompare(String(getName(right)));
        }
        return String(getName(left)).localeCompare(String(getName(right)));
    });
};

IndexTTSApp.prototype.renderVoiceAttributeFilterPanel = function() {
    const activeFilters = this.getVoiceLibraryAttributeFilters();
    const selectMarkup = Object.entries(VOICE_ATTRIBUTE_FILTER_OPTIONS).map(([kind, options]) => {
        const label = `${kind.charAt(0).toUpperCase()}${kind.slice(1)}`;
        const currentValue = normalizeVoiceAttributeValue(activeFilters[kind] || 'all') || 'all';
        const optionMarkup = options.map((option) => {
            const optionValue = normalizeVoiceAttributeValue(option.id) || 'all';
            return `
                <option value="${this.escapeHtml(optionValue)}" ${currentValue === optionValue ? 'selected' : ''}>
                    ${this.escapeHtml(option.label)}
                </option>
            `;
        }).join('');
        return `
            <label class="voice-attribute-filter">
                <span>${this.escapeHtml(label)}</span>
                <select data-voice-attribute-filter="${this.escapeHtml(kind)}">
                    ${optionMarkup}
                </select>
            </label>
        `;
    }).join('');

    return `
        <div class="asset-browser-toolbar-row voice-attribute-row">
            <div class="voice-attribute-filter-title">
                <i class="fas fa-sliders"></i>
                <span>Voice attributes</span>
                <small>Filter prepared voices by gender, age, pitch, and accent.</small>
            </div>
            <div class="voice-attribute-filter-grid">
                ${selectMarkup}
            </div>
            <button class="btn btn-secondary btn-small" type="button" data-voice-attribute-clear ${this.hasActiveVoiceAttributeFilters() ? '' : 'disabled'}>
                Clear filters
            </button>
        </div>
    `;
};

IndexTTSApp.prototype.renderVoiceAssetBrowserToolbar = function(kind = 'voices', options = {}) {
    const toolbar = document.getElementById(options.toolbarId);
    if (!toolbar) {
        return;
    }

    const state = this.getVoiceAssetBrowserState(kind);
    const assetType = this.getAssetLibraryTypeForKind(kind);
    const visibleCount = Number(options.visibleCount || 0);
    const totalCount = Number(options.totalCount || 0);
    const selectedCount = this.getAssetLibrarySelection(assetType).size;
    const smartViews = this.getAssetLibrarySmartViews(assetType).slice(0, 8);
    const filterMarkup = state.filters.map((filter) => `
        <button class="asset-browser-chip ${state.filter === filter.id ? 'active' : ''}" type="button" data-asset-library-kind="${kind}" data-asset-library-filter="${filter.id}">
            ${this.escapeHtml(filter.label)}
        </button>
    `).join('');
    const smartViewMarkup = smartViews.map((view) => `
        <button class="asset-browser-chip smart-view" type="button" data-asset-library-kind="${kind}" data-asset-library-smart-view="${this.escapeHtml(view.id)}">
            ${view.system ? '<i class="fas fa-sparkles"></i>' : '<i class="fas fa-bookmark"></i>'}
            ${this.escapeHtml(view.label)}
        </button>
    `).join('');
    const sortMarkup = VOICE_LIBRARY_SORTS.map((sort) => `
        <option value="${sort.id}" ${state.sort === sort.id ? 'selected' : ''}>${this.escapeHtml(sort.label)}</option>
    `).join('');
    const viewMarkup = VOICE_LIBRARY_VIEW_OPTIONS.map((view) => `
        <button class="${state.view === view.id ? 'active' : ''}" type="button" data-asset-library-kind="${kind}" data-asset-library-view="${view.id}">
            ${this.escapeHtml(view.label)}
        </button>
    `).join('');
    const voiceAttributeMarkup = kind === 'voices' ? this.renderVoiceAttributeFilterPanel() : '';

    toolbar.innerHTML = `
        <div class="asset-browser-toolbar-row">
            <div class="asset-browser-summary">
                <span class="studio-panel-kicker">${this.escapeHtml(options.title || 'Library')}</span>
                <strong>${visibleCount} of ${totalCount} shown</strong>
                ${selectedCount ? `<span class="asset-browser-selection-pill">${selectedCount} selected</span>` : ''}
            </div>
            <div class="asset-browser-filter-row" aria-label="${this.escapeHtml(options.title || 'Library')} filters">
                ${filterMarkup}
            </div>
            <div class="asset-browser-tools">
                <label class="asset-browser-sort">
                    <span>Sort</span>
                    <select data-asset-library-kind="${kind}" data-asset-library-sort>
                        ${sortMarkup}
                    </select>
                </label>
                <div class="asset-browser-view-toggle" aria-label="${this.escapeHtml(options.title || 'Library')} density">
                    ${viewMarkup}
                </div>
            </div>
        </div>
        <div class="asset-browser-toolbar-row secondary">
            <div class="asset-browser-filter-row smart-views" aria-label="${this.escapeHtml(options.title || 'Library')} smart views">
                ${smartViewMarkup || '<span class="asset-browser-hint">Smart views appear after the library loads.</span>'}
                <button class="asset-browser-chip save-view" type="button" data-asset-library-kind="${kind}" data-asset-library-save-view>
                    <i class="fas fa-plus"></i> Save view
                </button>
            </div>
            <div class="asset-browser-bulk-actions ${selectedCount ? 'active' : ''}" aria-live="polite">
                <button class="btn btn-secondary btn-small" type="button" data-asset-library-type="${assetType}" data-asset-library-bulk-action="favorite" ${selectedCount ? '' : 'disabled'}>Favorite</button>
                <button class="btn btn-secondary btn-small" type="button" data-asset-library-type="${assetType}" data-asset-library-bulk-action="lock" ${selectedCount ? '' : 'disabled'}>Lock</button>
                <button class="btn btn-secondary btn-small" type="button" data-asset-library-type="${assetType}" data-asset-library-bulk-action="set-review-status" ${selectedCount ? '' : 'disabled'}>Needs review</button>
                <button class="btn btn-secondary btn-small" type="button" data-asset-library-type="${assetType}" data-asset-library-bulk-action="add-tags" ${selectedCount ? '' : 'disabled'}>Tag</button>
                <button class="btn btn-secondary btn-small" type="button" data-asset-library-type="${assetType}" data-asset-library-clear-selection ${selectedCount ? '' : 'disabled'}>Clear</button>
            </div>
        </div>
        ${voiceAttributeMarkup}
    `;
};

IndexTTSApp.prototype.selectVoiceLibraryItem = function(type, id) {
    ensureVoiceLibraryState(this);
    ensureVoiceLibrarySpeakerPrepState(this);
    if (!type || !id) {
        this.voiceLibraryState.selectedVoiceLibraryItem = null;
        this.renderVoiceLibraryShelf();
        return;
    }

    this.voiceLibraryState.selectedVoiceLibraryItem = { type, id };
    if (type === 'source') {
        this.speakerPrepState.selectedSourceClip = id;
        this.speakerPrepState.currentSourceClipDiagnostics = this.getCachedSourceClipDiagnostics(id);
        this.maybeAutofillSpeakerPrepOutputName(id);
        if (typeof this.renderSourceClipList === 'function') {
            this.renderSourceClipList();
        }
        if (typeof this.updateSelectedSourceClipUi === 'function') {
            this.updateSelectedSourceClipUi();
        }
    }
    this.renderVoiceLibraryShelf();
};

IndexTTSApp.prototype.getVoiceLibrarySearchHaystack = function(values) {
    return values
        .filter((value) => value != null && value !== '')
        .map((value) => String(value).toLowerCase())
        .join(' ');
};

IndexTTSApp.prototype.getSpeakerVoiceAttributeText = function(speaker = {}) {
    const metadata = speaker.voice_metadata || speaker.voiceMetadata || {};
    const values = [
        speaker.voice_prompt,
        speaker.voicePrompt,
        speaker.prompt,
        metadata.voice_prompt,
        metadata.prompt,
        metadata.script_label,
        this.getSpeakerScriptLabel?.(speaker),
        speaker.filename,
        speaker.name,
        ...(Array.isArray(speaker.asset_library_tags) ? speaker.asset_library_tags : []),
        ...(Array.isArray(speaker.asset_library_badges) ? speaker.asset_library_badges : []),
    ];
    return values.filter(Boolean).join(' ');
};

IndexTTSApp.prototype.getSpeakerVoiceAttribute = function(speaker = {}, kind = '') {
    const metadata = speaker.voice_metadata || speaker.voiceMetadata || {};
    const directKeys = {
        gender: ['voice_gender', 'voiceGender', 'gender', 'voice_gender_label'],
        age: ['voice_age', 'voiceAge', 'age', 'voice_age_label'],
        pitch: ['voice_pitch', 'voicePitch', 'pitch', 'voice_pitch_label'],
        accent: ['voice_accent', 'voiceAccent', 'accent', 'english_accent', 'englishAccent'],
    }[kind] || [];
    const directValue = directKeys
        .map((key) => speaker[key] ?? metadata[key])
        .map(normalizeVoiceAttributeValue)
        .find(Boolean);
    if (directValue) {
        return directValue;
    }
    return findVoiceAttributeInText(
        this.getSpeakerVoiceAttributeText(speaker),
        VOICE_ATTRIBUTE_FILTER_OPTIONS[kind] || [],
    );
};

IndexTTSApp.prototype.getSpeakerVoiceAttributes = function(speaker = {}) {
    return {
        gender: this.getSpeakerVoiceAttribute(speaker, 'gender'),
        age: this.getSpeakerVoiceAttribute(speaker, 'age'),
        pitch: this.getSpeakerVoiceAttribute(speaker, 'pitch'),
        accent: this.getSpeakerVoiceAttribute(speaker, 'accent'),
    };
};

IndexTTSApp.prototype.getVoiceLibraryAttributeFilters = function() {
    ensureVoiceLibraryState(this);
    return {
        gender: 'all',
        age: 'all',
        pitch: 'all',
        accent: 'all',
        ...(this.voiceLibraryState.voiceLibraryAttributeFilters || {}),
    };
};

IndexTTSApp.prototype.hasActiveVoiceAttributeFilters = function() {
    return Object.values(this.getVoiceLibraryAttributeFilters()).some((value) => {
        const normalized = normalizeVoiceAttributeValue(value);
        return normalized && normalized !== 'all';
    });
};

IndexTTSApp.prototype.speakerMatchesVoiceAttributeFilters = function(speaker = {}) {
    const activeFilters = this.getVoiceLibraryAttributeFilters();
    const attributes = this.getSpeakerVoiceAttributes(speaker);
    return Object.entries(activeFilters).every(([kind, filterValue]) => {
        const normalizedFilter = normalizeVoiceAttributeValue(filterValue);
        if (!normalizedFilter || normalizedFilter === 'all') {
            return true;
        }
        const normalizedAttribute = normalizeVoiceAttributeValue(attributes[kind] || 'unknown');
        return normalizedFilter === normalizedAttribute;
    });
};

IndexTTSApp.prototype.formatSpeakerVoiceAttributeSummary = function(speaker = {}) {
    const attributes = this.getSpeakerVoiceAttributes(speaker);
    const parts = Object.entries(attributes)
        .filter(([, value]) => value && value !== 'unknown')
        .map(([kind, value]) => getVoiceAttributeOptionLabel(kind, value));
    return parts.length ? parts.join(' | ') : 'Attributes not set';
};

IndexTTSApp.prototype.matchesAssetLibraryMetadataFilter = function(item = {}, filter = 'all') {
    const key = String(filter || 'all').replace(/_/g, '-');
    if (!key || key === 'all') {
        return true;
    }
    if (key === 'favorites') {
        return Boolean(item.favorite);
    }
    if (key === 'locked') {
        return Boolean(item.locked);
    }
    if (key === 'needs-review') {
        const status = String(item.asset_library_review_status || item.review_status || item.reviewStatus || '').toLowerCase();
        const badges = (item.asset_library_badges || item.badges || []).join(' ').toLowerCase();
        return status.includes('review') || badges.includes('review');
    }
    if (key === 'unused') {
        return Number(item.use_count || item.asset_library_item?.use_count || 0) === 0;
    }
    if (key === 'linked') {
        return Boolean(item.linked);
    }
    if (key === 'missing-voice') {
        return Boolean(item.missing_dependency);
    }
    return false;
};

IndexTTSApp.prototype.getFilteredVoiceLibrarySpeakers = function() {
    ensureVoiceLibraryState(this);
    const searchTerm = String(this.voiceLibraryState.voiceLibrarySearch || '').toLowerCase();
    const filter = this.voiceLibraryState.voiceLibraryFilter || 'all';
    let speakers = Array.isArray(this.voiceLibraryState.speakers) ? [...this.voiceLibraryState.speakers] : [];

    if (filter !== 'all') {
        speakers = speakers.filter((speaker) => {
            if (filter === 'ai_synth' || filter === 'audio_clone') {
                return this.getSpeakerVoiceOrigin(speaker).code === filter;
            }
            return this.matchesAssetLibraryMetadataFilter(speaker, filter);
        });
    }

    if (this.hasActiveVoiceAttributeFilters()) {
        speakers = speakers.filter((speaker) => this.speakerMatchesVoiceAttributeFilters(speaker));
    }

    if (searchTerm) {
        speakers = speakers.filter((speaker) => {
            const origin = this.getSpeakerVoiceOrigin(speaker);
            const attributes = this.getSpeakerVoiceAttributes(speaker);
            const haystack = this.getVoiceLibrarySearchHaystack([
                this.getSpeakerScriptLabel(speaker),
                speaker.filename,
                this.formatSpeakerSize(speaker),
                origin.label,
                origin.code,
                speaker.voice_prompt,
                this.formatSpeakerVoiceAttributeSummary(speaker),
                attributes.gender,
                attributes.age,
                attributes.pitch,
                attributes.accent,
                ...(Array.isArray(speaker.asset_library_tags) ? speaker.asset_library_tags : []),
                ...(Array.isArray(speaker.asset_library_badges) ? speaker.asset_library_badges : []),
            ]);
            return haystack.includes(searchTerm);
        });
    }

    return this.sortVoiceAssetBrowserItems(speakers, 'voices', {
        name: (speaker) => this.getSpeakerScriptLabel(speaker),
        size: (speaker) => Number(speaker?.size_kb || 0),
        timestamp: getVoiceLibraryTimestamp,
    });
};

IndexTTSApp.prototype.getFilteredVoiceLibraryCharacters = function() {
    ensureVoiceLibraryState(this);
    const searchTerm = String(this.voiceLibraryState.characterLibrarySearch || '').toLowerCase();
    const filter = this.voiceLibraryState.characterLibraryFilter || 'all';
    let characters = Array.isArray(this.voiceLibraryState.characterProfiles) ? [...this.voiceLibraryState.characterProfiles] : [];

    if (filter !== 'all') {
        characters = characters.filter((character) => {
            const voice = this.getCharacterProfileVoice(character);
            const origin = this.getSpeakerVoiceOrigin(voice || { filename: this.getCharacterProfileVoiceFilename(character) });
            if (filter === 'linked') {
                return Boolean(voice);
            }
            if (filter === 'missing_voice') {
                return !voice;
            }
            if (filter === 'ai_synth' || filter === 'audio_clone') {
                return origin.code === filter;
            }
            return this.matchesAssetLibraryMetadataFilter(character, filter);
        });
    }

    if (searchTerm) {
        characters = characters.filter((character) => {
            const voice = this.getCharacterProfileVoice(character);
            const origin = this.getSpeakerVoiceOrigin(voice || { filename: this.getCharacterProfileVoiceFilename(character) });
            const haystack = this.getVoiceLibrarySearchHaystack([
                this.getCharacterProfileScriptLabel(character),
                this.getCharacterProfileVoiceFilename(character),
                this.formatCharacterProfileAliases(character),
                character.speaking_style || character.speakingStyle,
                character.rhythm,
                ...(Array.isArray(character.example_lines) ? character.example_lines : []),
                ...(Array.isArray(character.exampleLines) ? character.exampleLines : []),
                character.catchphrases,
                character.avoid_wording || character.avoidWording,
                character.comedy_function || character.comedyFunction,
                character.emotional_range || character.emotionalRange,
                character.relationship_notes || character.relationshipNotes,
                character.scene_role || character.sceneRole,
                character.best_use || character.bestUse,
                voice ? this.getSpeakerScriptLabel(voice) : '',
                origin.label,
                origin.code,
                ...(Array.isArray(character.asset_library_tags) ? character.asset_library_tags : []),
                ...(Array.isArray(character.asset_library_badges) ? character.asset_library_badges : []),
            ]);
            return haystack.includes(searchTerm);
        });
    }

    return this.sortVoiceAssetBrowserItems(characters, 'characters', {
        name: (character) => this.getCharacterProfileScriptLabel(character),
        size: () => 0,
        timestamp: getVoiceLibraryTimestamp,
    });
};

IndexTTSApp.prototype.getFilteredVoiceLibrarySourceClips = function() {
    ensureVoiceLibraryState(this);
    ensureVoiceLibrarySpeakerPrepState(this);
    const searchTerm = String(this.voiceLibraryState.voiceLibrarySearch || '').toLowerCase();
    const filter = this.voiceLibraryState.voiceSourceClipFilter || 'all';
    let clips = Array.isArray(this.speakerPrepState.sourceClips) ? [...this.speakerPrepState.sourceClips] : [];

    if (filter !== 'all') {
        clips = clips.filter((clip) => {
            const diagnostics = this.getCachedSourceClipDiagnostics(clip.filename);
            const readiness = String(diagnostics?.clone_readiness_label || diagnostics?.cloneReadinessLabel || '').toLowerCase();
            if (filter === 'ready') {
                return readiness.includes('excellent') || readiness.includes('ready') || readiness.includes('good');
            }
            if (filter === 'needs_review') {
                return this.matchesAssetLibraryMetadataFilter(clip, 'needs-review')
                    || !readiness
                    || readiness.includes('review')
                    || readiness.includes('fix')
                    || readiness.includes('prep');
            }
            return this.matchesAssetLibraryMetadataFilter(clip, filter);
        });
    }

    if (searchTerm) {
        clips = clips.filter((clip) => {
            const diagnostics = this.getCachedSourceClipDiagnostics(clip.filename);
            const haystack = this.getVoiceLibrarySearchHaystack([
                clip.filename,
                clip.content_type,
                this.formatSpeakerSize(clip),
                diagnostics?.clone_readiness_label,
                diagnostics?.recommended_action_summary,
                ...(Array.isArray(clip.asset_library_tags) ? clip.asset_library_tags : []),
                ...(Array.isArray(clip.asset_library_badges) ? clip.asset_library_badges : []),
            ]);
            return haystack.includes(searchTerm);
        });
    }

    return this.sortVoiceAssetBrowserItems(clips, 'sources', {
        name: (clip) => clip?.filename || '',
        size: (clip) => Number(clip?.size_kb || 0),
        timestamp: getVoiceLibraryTimestamp,
    });
};

IndexTTSApp.prototype.resolveVoiceLibrarySelection = function(filteredCharacters = [], filteredSpeakers = [], filteredSourceClips = []) {
    ensureVoiceLibraryState(this);
    ensureVoiceLibrarySpeakerPrepState(this);
    const selected = this.voiceLibraryState.selectedVoiceLibraryItem;
    if (selected?.type === 'character') {
        const character = (this.voiceLibraryState.characterProfiles || []).find((item) => item.id === selected.id);
        if (character) {
            return { type: 'character', data: character };
        }
    }
    if (selected?.type === 'speaker') {
        const speaker = (this.voiceLibraryState.speakers || []).find((item) => item.filename === selected.id);
        if (speaker) {
            return { type: 'speaker', data: speaker };
        }
    }
    if (selected?.type === 'source') {
        const clip = (this.speakerPrepState.sourceClips || []).find((item) => item.filename === selected.id);
        if (clip) {
            return { type: 'source', data: clip };
        }
    }

    return null;
};

IndexTTSApp.prototype.renderVoiceLibraryCharacterList = function(characters) {
    const container = document.getElementById('character-profile-list');
    if (!container) {
        return;
    }

    const state = this.getVoiceAssetBrowserState('characters');
    const visibleCharacters = characters.slice(0, Math.max(1, Number(state.limit || 80)));
    const hasMore = characters.length > visibleCharacters.length;
    container.classList.add('asset-browser-list');
    container.dataset.assetBrowserView = state.view || 'compact';
    this.renderVoiceAssetBrowserToolbar('characters', {
        toolbarId: 'character-library-browser-toolbar',
        title: 'Character Library',
        visibleCount: visibleCharacters.length,
        totalCount: characters.length,
    });

    if (!visibleCharacters.length) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-user-group"></i>
                <p>No characters match this view.</p>
                <p class="empty-state-detail">Create one from a prepared voice, or clear the search.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = state.view === 'grid' ? '' : this.renderVoiceAssetBrowserTableHeader('characters');
    visibleCharacters.forEach((character) => {
        const label = this.getCharacterProfileScriptLabel(character);
        const id = character.id || label;
        const voiceFilename = this.getCharacterProfileVoiceFilename(character);
        const voice = this.getCharacterProfileVoice(character);
        const origin = this.getSpeakerVoiceOrigin(voice || { filename: voiceFilename });
        const aliases = this.formatCharacterProfileAliases(character);
        const isSelected = this.voiceLibraryState.selectedVoiceLibraryItem?.type === 'character' && this.voiceLibraryState.selectedVoiceLibraryItem.id === id;
        const voiceStatus = voice ? (voiceFilename || 'Linked voice') : (voiceFilename ? 'Missing voice' : 'No voice linked');
        const roleSummary = aliases || character.scene_role || character.sceneRole || character.best_use || character.bestUse || 'Ready for Script Canvas';
        const assetBadges = this.renderAssetLibraryBadges(character, {
            excludeLabels: [origin.label],
        });
        const assetTags = this.renderAssetLibraryTags(character);
        const assetType = this.getAssetLibraryTypeForKind('characters');
        const assetItemId = this.getAssetLibraryItemId('characters', character);
        const row = document.createElement('article');
        row.className = `voice-library-row asset-browser-row${isSelected ? ' selected' : ''}`;
        row.dataset.characterProfile = id;
        row.dataset.voiceOrigin = origin.code;
        row.tabIndex = 0;
        row.innerHTML = `
            <div class="asset-browser-select-cell">
                ${this.renderAssetLibrarySelectionControl(assetType, assetItemId, label || 'character')}
                <div class="voice-library-row-icon voice-origin-${this.escapeHtml(origin.type)}" title="${this.escapeHtml(origin.label)}"><i class="fas ${this.escapeHtml(origin.iconClass)}"></i></div>
            </div>
            <div class="voice-library-row-copy asset-browser-row-main">
                <div class="voice-library-row-title">
                    <strong>${this.escapeHtml(label || 'Untitled character')}</strong>
                    ${this.renderVoiceOriginBadge(origin)}
                </div>
                <span>${this.escapeHtml(roleSummary)}</span>
                ${assetTags}
            </div>
            <div class="asset-browser-row-meta">
                <span>Linked voice</span>
                <strong>${this.escapeHtml(voiceStatus)}</strong>
                <small>${this.escapeHtml(voiceFilename || 'Choose a prepared voice')}</small>
            </div>
            <div class="asset-browser-row-status">
                ${assetBadges || `<span class="asset-library-badge ${voice ? 'linked' : 'warning'}">${voice ? 'Linked' : 'Missing Voice'}</span>`}
                <small>${this.escapeHtml(this.formatAssetLibraryDate(character))}</small>
            </div>
            <div class="voice-library-row-actions">
                <button class="btn btn-primary btn-small" data-voice-library-action="open-script-canvas-character" data-character-profile-id="${this.escapeHtml(id)}">Use</button>
                <button class="btn btn-secondary btn-small" data-voice-library-action="delete-character-profile" data-character-profile-id="${this.escapeHtml(id)}">Delete</button>
            </div>
        `;
        container.appendChild(row);
    });

    if (hasMore) {
        container.insertAdjacentHTML('beforeend', `
            <button class="asset-browser-show-more" type="button" data-asset-library-kind="characters" data-asset-library-show-more>
                Show next 80 (${characters.length - visibleCharacters.length} remaining)
            </button>
        `);
    }
};

IndexTTSApp.prototype.renderVoiceLibrarySpeakerList = function(speakers) {
    const container = document.getElementById('voice-library-list');
    if (!container) {
        return;
    }

    const state = this.getVoiceAssetBrowserState('voices');
    const visibleSpeakers = speakers.slice(0, Math.max(1, Number(state.limit || 80)));
    const hasMore = speakers.length > visibleSpeakers.length;
    container.classList.add('asset-browser-list');
    container.dataset.assetBrowserView = state.view || 'compact';
    this.renderVoiceAssetBrowserToolbar('voices', {
        toolbarId: 'voice-library-browser-toolbar',
        title: 'Voice Library',
        visibleCount: visibleSpeakers.length,
        totalCount: speakers.length,
    });

    if (!visibleSpeakers.length) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-microphone-slash"></i>
                <p>No prepared voices match this view.</p>
                <p class="empty-state-detail">Prepare a source clip into <code>shared/audio/speakers</code> or clear the search.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = state.view === 'grid' ? '' : this.renderVoiceAssetBrowserTableHeader('voices');
    visibleSpeakers.forEach((speaker) => {
        const label = this.getSpeakerScriptLabel(speaker);
        const filename = speaker.filename || label;
        const origin = this.getSpeakerVoiceOrigin(speaker);
        const isSelected = this.voiceLibraryState.selectedVoiceLibraryItem?.type === 'speaker' && this.voiceLibraryState.selectedVoiceLibraryItem.id === filename;
        const details = [filename, this.formatSpeakerSize(speaker)].filter(Boolean).join(' | ');
        const attributeSummary = this.formatSpeakerVoiceAttributeSummary(speaker);
        const assetBadges = this.renderAssetLibraryBadges(speaker, {
            excludeLabels: [origin.label],
        });
        const assetTags = this.renderAssetLibraryTags(speaker);
        const linkedCharacters = Array.isArray(speaker?.asset_library_item?.raw?.linked_characters)
            ? speaker.asset_library_item.raw.linked_characters
            : [];
        const linkedText = linkedCharacters.length
            ? 'Linked profile'
            : 'Ready voice';
        const assetType = this.getAssetLibraryTypeForKind('voices');
        const assetItemId = this.getAssetLibraryItemId('voices', speaker);
        const row = document.createElement('article');
        row.className = `voice-library-row asset-browser-row${isSelected ? ' selected' : ''}`;
        row.dataset.voiceLibrarySpeaker = filename;
        row.dataset.voiceOrigin = origin.code;
        row.tabIndex = 0;
        row.innerHTML = `
            <div class="asset-browser-select-cell">
                ${this.renderAssetLibrarySelectionControl(assetType, assetItemId, label || 'voice asset')}
                <div class="voice-library-row-icon voice-origin-${this.escapeHtml(origin.type)}" title="${this.escapeHtml(origin.label)}"><i class="fas ${this.escapeHtml(origin.iconClass)}"></i></div>
            </div>
            <div class="voice-library-row-copy asset-browser-row-main">
                <div class="voice-library-row-title">
                    <strong>${this.escapeHtml(label)}</strong>
                    ${this.renderVoiceOriginBadge(origin)}
                </div>
                <small>${this.escapeHtml(details || 'Local prepared speaker')}</small>
                ${assetTags}
            </div>
            <div class="asset-browser-row-meta">
                <span>Origin</span>
                <strong>${this.escapeHtml(origin.label)}</strong>
                <small>${this.escapeHtml(attributeSummary)}</small>
            </div>
            <div class="asset-browser-row-status">
                ${assetBadges || '<span class="asset-library-badge neutral">Ready</span>'}
                <small>${this.escapeHtml(linkedText)} &middot; ${this.escapeHtml(this.formatAssetLibraryDate(speaker))}</small>
            </div>
            <div class="voice-library-row-actions">
                <button class="btn btn-secondary btn-small" data-voice-library-action="play-speaker" data-speaker-filename="${this.escapeHtml(filename)}" data-preview-audio-key="speakers/${this.escapeHtml(filename)}"><i class="fas fa-play"></i> Play</button>
                <button class="btn btn-secondary btn-small" data-voice-library-action="delete-speaker" data-speaker-filename="${this.escapeHtml(filename)}">Delete</button>
            </div>
        `;
        container.appendChild(row);
    });

    if (hasMore) {
        container.insertAdjacentHTML('beforeend', `
            <button class="asset-browser-show-more" type="button" data-asset-library-kind="voices" data-asset-library-show-more>
                Show next 80 (${speakers.length - visibleSpeakers.length} remaining)
            </button>
        `);
    }
};

IndexTTSApp.prototype.renderVoiceLibrarySourceClipList = function(sourceClips) {
    const container = document.getElementById('voice-source-clips-list');
    if (!container) {
        return;
    }

    const state = this.getVoiceAssetBrowserState('sources');
    const visibleSourceClips = sourceClips.slice(0, Math.max(1, Number(state.limit || 80)));
    const hasMore = sourceClips.length > visibleSourceClips.length;
    container.classList.add('asset-browser-list');
    container.dataset.assetBrowserView = state.view || 'compact';
    this.renderVoiceAssetBrowserToolbar('sources', {
        toolbarId: 'voice-source-browser-toolbar',
        title: 'Source Clips',
        visibleCount: visibleSourceClips.length,
        totalCount: sourceClips.length,
    });

    if (!visibleSourceClips.length) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-file-audio"></i>
                <p>No source clips match this view.</p>
                <p class="empty-state-detail">Upload local source audio in Speaker Prep or clear the search.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = state.view === 'grid' ? '' : this.renderVoiceAssetBrowserTableHeader('sources');
    visibleSourceClips.forEach((clip) => {
        const filename = clip.filename || '';
        const diagnostics = this.getCachedSourceClipDiagnostics(filename);
        const isSelected = this.voiceLibraryState.selectedVoiceLibraryItem?.type === 'source' && this.voiceLibraryState.selectedVoiceLibraryItem.id === filename;
        const details = [this.formatSpeakerSize(clip), clip.content_type || 'audio file'].filter(Boolean).join(' | ');
        const badgeMarkup = this.buildSourceClipBadges(diagnostics)
            .map((badge) => `
                <span class="source-clip-badge" ${badge.readiness ? `data-readiness="${this.escapeHtml(badge.readiness)}"` : ''}>
                    ${this.escapeHtml(badge.label)}
                </span>
            `)
            .join('');
        const summary = diagnostics
            ? this.describeSuggestedPrep(diagnostics.suggested_prep)
            : 'Run diagnostics before promoting this into a speaker voice.';
        const readiness = diagnostics?.clone_readiness_label || diagnostics?.cloneReadinessLabel || 'Not diagnosed';
        const assetType = this.getAssetLibraryTypeForKind('sources');
        const assetItemId = this.getAssetLibraryItemId('sources', clip);

        const row = document.createElement('article');
        row.className = `voice-library-row asset-browser-row${isSelected ? ' selected' : ''}`;
        row.dataset.voiceLibrarySource = filename;
        row.tabIndex = 0;
        row.innerHTML = `
            <div class="asset-browser-select-cell">
                ${this.renderAssetLibrarySelectionControl(assetType, assetItemId, filename || 'source clip')}
                <div class="voice-library-row-icon"><i class="fas fa-file-waveform"></i></div>
            </div>
            <div class="voice-library-row-copy asset-browser-row-main">
                <strong>${this.escapeHtml(filename || 'Source clip')}</strong>
                <span>${this.escapeHtml(summary)}</span>
                <small>${this.escapeHtml(details || 'Local source clip')}</small>
            </div>
            <div class="asset-browser-row-meta">
                <span>Origin</span>
                <strong>Uploaded clip</strong>
                <small>${this.escapeHtml(this.formatAssetLibraryDate(clip))}</small>
            </div>
            <div class="asset-browser-row-status">
                ${badgeMarkup ? `<div class="source-clip-summary">${badgeMarkup}</div>` : '<span class="asset-library-badge warning">Needs diagnostics</span>'}
                <small>${this.escapeHtml(readiness)}</small>
            </div>
            <div class="voice-library-row-actions">
                <button class="btn btn-secondary btn-small" data-voice-library-action="play-source" data-source-filename="${this.escapeHtml(filename)}">Play</button>
                <button class="btn btn-secondary btn-small" data-voice-library-action="diagnose-source" data-source-filename="${this.escapeHtml(filename)}">Diagnose</button>
                <button class="btn btn-secondary btn-small" data-voice-library-action="prep-source" data-source-filename="${this.escapeHtml(filename)}">Prep</button>
                <button class="btn btn-secondary btn-small" data-voice-library-action="delete-source" data-source-filename="${this.escapeHtml(filename)}">Delete</button>
            </div>
        `;
        container.appendChild(row);
    });

    if (hasMore) {
        container.insertAdjacentHTML('beforeend', `
            <button class="asset-browser-show-more" type="button" data-asset-library-kind="sources" data-asset-library-show-more>
                Show next 80 (${sourceClips.length - visibleSourceClips.length} remaining)
            </button>
        `);
    }
};

IndexTTSApp.prototype.renderCreateCharacterVoiceSelect = function() {
    const select = document.getElementById('new-character-voice-filename');
    if (!select) {
        return;
    }

    const currentValue = select.value || this.pendingCharacterVoiceFilename || '';
    const speakers = (this.voiceLibraryState.speakers || []).filter((speaker) => speaker?.filename);
    select.innerHTML = speakers.length
        ? speakers
            .map((speaker) => {
                const selected = speaker.filename === currentValue ? ' selected' : '';
                return `<option value="${this.escapeHtml(speaker.filename)}"${selected}>${this.escapeHtml(this.getSpeakerScriptLabel(speaker))} (${this.escapeHtml(speaker.filename)})</option>`;
            })
            .join('')
        : '<option value="">No prepared voices available</option>';

    if (currentValue && speakers.some((speaker) => speaker.filename === currentValue)) {
        select.value = currentValue;
    }
};

IndexTTSApp.prototype.renderVoiceLibraryInspector = function(selection) {
    const inspector = (this.layoutState.currentPage === 'characters' || selection?.type === 'character')
        ? document.getElementById('character-library-inspector')
        : document.getElementById('voice-library-inspector');
    if (!inspector) {
        return;
    }

    if (!selection) {
        inspector.innerHTML = `
            <span class="studio-panel-kicker">Inspector</span>
            <h4>${this.layoutState.currentPage === 'characters' ? 'Select a character' : 'Select a voice or source clip'}</h4>
            <p>Pick an item to see where it lives and what you can do next.</p>
        `;
        return;
    }

    if (selection.type === 'character') {
        const character = selection.data;
        const id = character.id || '';
        const label = this.getCharacterProfileScriptLabel(character);
        const voiceFilename = this.getCharacterProfileVoiceFilename(character);
        const voiceOrigin = this.getSpeakerVoiceOrigin(this.getCharacterProfileVoice(character) || { filename: voiceFilename });
        const aliases = this.formatCharacterProfileAliases(character);
        const voiceOptions = (this.voiceLibraryState.speakers || [])
            .filter((speaker) => speaker?.filename)
            .map((speaker) => {
                const selected = speaker.filename === voiceFilename ? ' selected' : '';
                return `<option value="${this.escapeHtml(speaker.filename)}"${selected}>${this.escapeHtml(this.getSpeakerScriptLabel(speaker))} (${this.escapeHtml(speaker.filename)})</option>`;
            })
            .join('');

        inspector.innerHTML = `
            <span class="studio-panel-kicker">Character Profile</span>
            <h4 class="voice-library-inspector-title">
                <span>${this.escapeHtml(label || 'Untitled character')}</span>
                ${this.renderVoiceOriginBadge(voiceOrigin)}
            </h4>
            <p>Script Canvas will write this exact label and route generated audio to the linked voice.</p>
            <div class="voice-library-profile-form" data-character-profile-form="${this.escapeHtml(id)}">
                <label>
                    <span>Character label</span>
                    <input id="character-profile-script-label" type="text" value="${this.escapeHtml(label)}" placeholder="Captain Nova">
                </label>
                <label>
                    <span>Linked voice</span>
                    <select id="character-profile-voice-filename">
                        ${voiceOptions || '<option value="">No prepared voices available</option>'}
                    </select>
                </label>
                <label>
                    <span>Role aliases</span>
                    <input id="character-profile-role-aliases" type="text" value="${this.escapeHtml(aliases)}" placeholder="captain, narrator, villain">
                </label>
                <label>
                    <span>Speaking style</span>
                    <textarea id="character-profile-speaking-style" rows="2" placeholder="deadpan, formal, chaotic">${this.escapeHtml(character.speaking_style || character.speakingStyle || '')}</textarea>
                </label>
                <label>
                    <span>Rhythm</span>
                    <textarea id="character-profile-rhythm" rows="2" placeholder="short bursts, slow measured delivery">${this.escapeHtml(character.rhythm || '')}</textarea>
                </label>
                <label>
                    <span>Example lines</span>
                    <textarea id="character-profile-example-lines" rows="3" placeholder="One short line that sounds like them.&#10;Another line with the same rhythm.">${this.escapeHtml(this.formatCharacterExampleLines(character))}</textarea>
                </label>
                <label>
                    <span>Catchphrases / wording habits</span>
                    <textarea id="character-profile-catchphrases" rows="2" placeholder="recurring phrases, filler words, sentence shapes">${this.escapeHtml(character.catchphrases || '')}</textarea>
                </label>
                <label>
                    <span>Avoid wording</span>
                    <textarea id="character-profile-avoid-wording" rows="2" placeholder="phrases or tones that sound wrong for this character">${this.escapeHtml(character.avoid_wording || character.avoidWording || '')}</textarea>
                </label>
                <label>
                    <span>Comedy function</span>
                    <textarea id="character-profile-comedy-function" rows="2" placeholder="straight man, chaos engine, sarcastic narrator">${this.escapeHtml(character.comedy_function || character.comedyFunction || '')}</textarea>
                </label>
                <label>
                    <span>Emotional range</span>
                    <textarea id="character-profile-emotional-range" rows="2" placeholder="calm until cornered, panics quickly, secretly warm">${this.escapeHtml(character.emotional_range || character.emotionalRange || '')}</textarea>
                </label>
                <label>
                    <span>Relationship notes</span>
                    <textarea id="character-profile-relationship-notes" rows="2" placeholder="how they talk to the other characters">${this.escapeHtml(character.relationship_notes || character.relationshipNotes || '')}</textarea>
                </label>
                <label>
                    <span>Scene role</span>
                    <textarea id="character-profile-scene-role" rows="2" placeholder="mission commander, sidekick, villain, wildcard">${this.escapeHtml(character.scene_role || character.sceneRole || '')}</textarea>
                </label>
                <label>
                    <span>Role notes</span>
                    <textarea id="character-profile-best-use" rows="2" placeholder="narrator, comic relief, commander">${this.escapeHtml(character.best_use || character.bestUse || '')}</textarea>
                </label>
            </div>
            <div class="voice-library-inspector-actions">
                <button class="btn btn-primary btn-small" data-voice-library-action="save-character-profile" data-character-profile-id="${this.escapeHtml(id)}">Save Character</button>
                <button class="btn btn-secondary btn-small" data-voice-library-action="open-script-canvas-character" data-character-profile-id="${this.escapeHtml(id)}">Use In Script Canvas</button>
                <button class="btn btn-secondary btn-small" data-voice-library-action="delete-character-profile" data-character-profile-id="${this.escapeHtml(id)}">Delete</button>
            </div>
        `;
        return;
    }

    if (selection.type === 'speaker') {
        const speaker = selection.data;
        const label = this.getSpeakerScriptLabel(speaker);
        const filename = speaker.filename || label;
        const origin = this.getSpeakerVoiceOrigin(speaker);
        const details = [this.formatSpeakerSize(speaker), 'prepared speaker'].filter(Boolean).join(' | ');
        const attributeSummary = this.formatSpeakerVoiceAttributeSummary(speaker);
        const voicePrompt = speaker.voice_prompt || speaker.voicePrompt || speaker.voice_metadata?.voice_prompt || '';
        inspector.innerHTML = `
            <span class="studio-panel-kicker">Prepared Voice</span>
            <h4 class="voice-library-inspector-title">
                <span>${this.escapeHtml(label)}</span>
                ${this.renderVoiceOriginBadge(origin)}
            </h4>
            <p>${this.escapeHtml(origin.description)}</p>
            <dl class="voice-library-inspector-meta">
                <dt>Script label</dt>
                <dd><code>${this.escapeHtml(label)}:</code></dd>
                <dt>File</dt>
                <dd><code>${this.escapeHtml(filename)}</code></dd>
                <dt>Origin</dt>
                <dd>${this.renderVoiceOriginBadge(origin)}</dd>
                <dt>Status</dt>
                <dd>${this.escapeHtml(details || 'prepared speaker')}</dd>
                <dt>Attributes</dt>
                <dd>${this.escapeHtml(attributeSummary)}</dd>
                ${voicePrompt ? `
                    <dt>Voice prompt</dt>
                    <dd>${this.escapeHtml(voicePrompt)}</dd>
                ` : ''}
            </dl>
            <div class="voice-library-inspector-actions">
                <button class="btn btn-primary btn-small" data-voice-library-action="play-speaker" data-speaker-filename="${this.escapeHtml(filename)}" data-preview-audio-key="speakers/${this.escapeHtml(filename)}"><i class="fas fa-play"></i> Play Voice</button>
                <button class="btn btn-secondary btn-small" data-open-page="studio" data-open-tab="timeline-editor">Open Timeline</button>
                <button class="btn btn-secondary btn-small" data-voice-library-action="delete-speaker" data-speaker-filename="${this.escapeHtml(filename)}">Delete Voice</button>
            </div>
        `;
        return;
    }

    const clip = selection.data;
    const filename = clip.filename || '';
    const diagnostics = this.getCachedSourceClipDiagnostics(filename);
    const badges = this.buildSourceClipBadges(diagnostics)
        .map((badge) => `<span class="source-clip-badge" ${badge.readiness ? `data-readiness="${this.escapeHtml(badge.readiness)}"` : ''}>${this.escapeHtml(badge.label)}</span>`)
        .join('');
    inspector.innerHTML = `
        <span class="studio-panel-kicker">Source Clip</span>
        <h4>${this.escapeHtml(filename || 'Source clip')}</h4>
        <p>${this.escapeHtml(diagnostics ? this.describeSuggestedPrep(diagnostics.suggested_prep) : 'Run diagnostics to see clone readiness and cleanup suggestions.')}</p>
        ${badges ? `<div class="source-clip-summary">${badges}</div>` : ''}
        <dl class="voice-library-inspector-meta">
            <dt>File</dt>
            <dd><code>${this.escapeHtml(filename)}</code></dd>
            <dt>Type</dt>
            <dd>${this.escapeHtml(clip.content_type || 'audio file')}</dd>
            <dt>Size</dt>
            <dd>${this.escapeHtml(this.formatSpeakerSize(clip) || 'Unknown')}</dd>
        </dl>
        <div class="voice-library-inspector-actions">
            <button class="btn btn-primary btn-small" data-voice-library-action="prep-source" data-source-filename="${this.escapeHtml(filename)}">Open In Speaker Prep</button>
            <button class="btn btn-secondary btn-small" data-voice-library-action="diagnose-source" data-source-filename="${this.escapeHtml(filename)}">Run Diagnostics</button>
            <button class="btn btn-secondary btn-small" data-voice-library-action="play-source" data-source-filename="${this.escapeHtml(filename)}">Play Clip</button>
            <button class="btn btn-secondary btn-small" data-voice-library-action="delete-source" data-source-filename="${this.escapeHtml(filename)}">Delete Clip</button>
        </div>
    `;
};
