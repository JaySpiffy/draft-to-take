import {
    STARTER_VOICE_PACK_RECIPES,
    STARTER_VOICE_PACK_STORAGE_KEY,
    ensureVoiceLibrarySpeakerPrepState,
    ensureVoiceLibraryState,
} from './voiceLibraryShared.js?v=2026-12-06-quality-polish-216';

IndexTTSApp.prototype.applySharedAssetLibraryFields = function(item = {}, asset = {}) {
    return {
        ...item,
        asset_library_id: asset.id || item.asset_library_id || '',
        asset_library_badges: Array.isArray(asset.badges) ? asset.badges : item.asset_library_badges || [],
        asset_library_tags: Array.isArray(asset.tags) ? asset.tags : item.asset_library_tags || [],
        asset_library_review_status: asset.review_status || item.asset_library_review_status || null,
        asset_library_item: asset,
        last_used: asset.last_used ?? item.last_used,
        use_count: Number(asset.use_count ?? item.use_count ?? 0),
        favorite: Boolean(asset.favorite ?? item.favorite),
        locked: Boolean(asset.locked ?? item.locked),
        linked: Boolean(asset.linked ?? item.linked),
        missing_dependency: Boolean(asset.missing_dependency ?? item.missing_dependency),
    };
};

IndexTTSApp.prototype.applyVoiceAssetLibraryItems = function(assetItems = []) {
    ensureVoiceLibraryState(this);
    const byFilename = new Map();
    assetItems.forEach((asset) => {
        const filename = String(asset?.filename || '').toLowerCase();
        if (filename) {
            byFilename.set(filename, asset);
        }
    });

    this.voiceLibraryState.speakers = (this.voiceLibraryState.speakers || []).map((speaker) => {
        const asset = byFilename.get(String(speaker?.filename || '').toLowerCase());
        if (!asset) {
            return speaker;
        }
        return this.applySharedAssetLibraryFields(
            {
                ...speaker,
                voice_origin: asset.origin || speaker.voice_origin,
                voice_origin_label: asset.origin_label || speaker.voice_origin_label,
                voice_origin_engine: asset.engine || speaker.voice_origin_engine,
            },
            asset,
        );
    });
};

IndexTTSApp.prototype.applyCharacterAssetLibraryItems = function(assetItems = []) {
    ensureVoiceLibraryState(this);
    const byKey = new Map();
    assetItems.forEach((asset) => {
        const raw = asset?.raw || {};
        [asset.id, raw.id, raw.script_label, raw.scriptLabel, asset.name]
            .filter(Boolean)
            .forEach((key) => byKey.set(String(key).replace(/^character:/, '').toLowerCase(), asset));
    });

    this.voiceLibraryState.characterProfiles = (this.voiceLibraryState.characterProfiles || []).map((character) => {
        const keys = [
            character?.id,
            character?.script_label,
            character?.scriptLabel,
        ].filter(Boolean).map((key) => String(key).toLowerCase());
        const asset = keys.map((key) => byKey.get(key)).find(Boolean);
        return asset ? this.applySharedAssetLibraryFields(character, asset) : character;
    });
};

IndexTTSApp.prototype.applySourceClipAssetLibraryItems = function(assetItems = []) {
    ensureVoiceLibrarySpeakerPrepState(this);
    const byFilename = new Map();
    assetItems.forEach((asset) => {
        const filename = String(asset?.filename || '').toLowerCase();
        if (filename) {
            byFilename.set(filename, asset);
        }
    });

    this.speakerPrepState.sourceClips = (this.speakerPrepState.sourceClips || []).map((clip) => {
        const asset = byFilename.get(String(clip?.filename || '').toLowerCase());
        return asset ? this.applySharedAssetLibraryFields(clip, asset) : clip;
    });
};

// Speaker Management
IndexTTSApp.prototype.loadSpeakers = async function(options = {}) {
    ensureVoiceLibraryState(this);
    const {
        includeAssetMetadata = true,
        includeCharacterProfiles = true,
        includeSyntheticStatus = true,
    } = options || {};
    this.voiceLibraryState.speakersLoading = true;
    this.voiceLibraryState.speakersLoadError = '';
    if (typeof this.renderScriptCanvasCastOptions === 'function') {
        this.renderScriptCanvasCastOptions();
    }
    if (typeof this.renderVoiceLibraryShelf === 'function') {
        this.renderVoiceLibraryShelf();
    }
    try {
        const response = await this.apiRequest('/speakers/');
        this.voiceLibraryState.speakers = response.speakers || [];
        if (includeCharacterProfiles && typeof this.loadCharacterProfiles === 'function') {
            await this.loadCharacterProfiles({ render: false, suppressNotification: true });
        }
        if (includeSyntheticStatus && typeof this.refreshSyntheticVoiceStatus === 'function') {
            await this.refreshSyntheticVoiceStatus({ render: false, suppressNotification: true });
        }
        if (includeAssetMetadata && typeof this.fetchAssetLibrary === 'function') {
            try {
                const fetcher = typeof this.fetchCompleteAssetLibrary === 'function'
                    ? this.fetchCompleteAssetLibrary
                    : this.fetchAssetLibrary;
                const assetResponse = await fetcher.call(this, 'voices', {
                    limit: 200,
                    suppressErrorNotification: true,
                    suppressErrorLog: true,
                });
                this.applyVoiceAssetLibraryItems(this.getAssetLibraryItemsFromResponse(assetResponse));
            } catch (assetError) {
                console.warn('Shared voice asset library metadata unavailable; using speaker list only.', assetError);
            }
        }
        this.populateSpeakerSelects();
        this.renderAvailableVoices();
        if (typeof this.renderTimelineSpeakerOptions === 'function') {
            this.renderTimelineSpeakerOptions();
        }
        if (typeof this.renderScriptCanvasCastOptions === 'function') {
            this.renderScriptCanvasCastOptions();
        }
        if (typeof this.renderScriptCanvasBookImportPanel === 'function') {
            this.renderScriptCanvasBookImportPanel();
        }
        if (typeof this.renderVoiceLibraryShelf === 'function') {
            this.renderVoiceLibraryShelf();
        }
    } catch (error) {
        console.error('Failed to load speakers:', error);
        this.voiceLibraryState.speakersLoadError = error.message || 'Failed to load speakers';
        this.voiceLibraryState.speakers = [];
        this.renderAvailableVoices();
        if (typeof this.renderTimelineSpeakerOptions === 'function') {
            this.renderTimelineSpeakerOptions();
        }
        if (typeof this.renderScriptCanvasCastOptions === 'function') {
            this.renderScriptCanvasCastOptions();
        }
        if (typeof this.renderScriptCanvasBookImportPanel === 'function') {
            this.renderScriptCanvasBookImportPanel();
        }
        if (typeof this.renderVoiceLibraryShelf === 'function') {
            this.renderVoiceLibraryShelf();
        }
        if (!error?.__indexttsNotificationShown) {
            this.showNotification('Error', 'Failed to load speakers', 'error');
        }
    } finally {
        this.voiceLibraryState.speakersLoading = false;
        if (typeof this.renderScriptCanvasCastOptions === 'function') {
            this.renderScriptCanvasCastOptions();
        }
        if (typeof this.renderVoiceLibraryShelf === 'function') {
            this.renderVoiceLibraryShelf();
        }
        this.renderHomeVoicePreview?.();
        this.refreshWorkspaceSummaryCounts?.();
    }
};

IndexTTSApp.prototype.loadCharacterProfiles = async function(options = {}) {
    ensureVoiceLibraryState(this);
    const { render = true, suppressNotification = false } = options;
    try {
        const response = await this.apiRequest('/characters/', {
            suppressErrorNotification: suppressNotification,
            suppressErrorLog: suppressNotification,
        });
        this.voiceLibraryState.characterProfiles = Array.isArray(response.characters) ? response.characters : [];
        if (typeof this.fetchAssetLibrary === 'function') {
            try {
                const fetcher = typeof this.fetchCompleteAssetLibrary === 'function'
                    ? this.fetchCompleteAssetLibrary
                    : this.fetchAssetLibrary;
                const assetResponse = await fetcher.call(this, 'characters', {
                    limit: 200,
                    suppressErrorNotification: true,
                    suppressErrorLog: true,
                });
                this.applyCharacterAssetLibraryItems(this.getAssetLibraryItemsFromResponse(assetResponse));
            } catch (assetError) {
                console.warn('Shared character asset library metadata unavailable; using character list only.', assetError);
            }
        }
    } catch (error) {
        console.error('Failed to load character profiles:', error);
        this.voiceLibraryState.characterProfiles = [];
        if (!suppressNotification) {
            this.showNotification('Error', 'Failed to load characters', 'error');
        }
    }

    if (render) {
        this.renderVoiceLibraryShelf?.();
        this.renderScriptCanvasCastOptions?.();
    }
};

IndexTTSApp.prototype.refreshSyntheticVoiceStatus = async function(options = {}) {
    ensureVoiceLibraryState(this);
    const { render = true, suppressNotification = false } = options;
    try {
        const query = this.getVoiceDesignerSelectionQuery?.();
        const endpoint = query
            ? `/characters/synthetic-voice/status?${query}`
            : '/characters/synthetic-voice/status';
        const response = await this.apiRequest(endpoint, {
            suppressErrorNotification: suppressNotification,
            suppressErrorLog: suppressNotification,
        });
        this.voiceLibraryState.syntheticVoiceStatus = response.details || {};
    } catch (error) {
        console.error('Failed to read synthetic voice status:', error);
        this.voiceLibraryState.syntheticVoiceStatus = { available: false, error: error.message || String(error) };
        if (!suppressNotification) {
            this.showNotification('Error', 'Failed to read synthetic voice status', 'error');
        }
    }

    if (render) {
        this.updateSyntheticVoiceStatusUi();
    }
};

IndexTTSApp.prototype.updateSyntheticVoiceStatusUi = function() {
    ensureVoiceLibraryState(this);
    const status = this.voiceLibraryState.syntheticVoiceStatus || {};
    const badge = document.getElementById('synthetic-voice-status');
    const help = document.getElementById('synthetic-character-help');
    const licenseNotice = document.getElementById('synthetic-voice-license-notice');
    const generateBtn = document.getElementById('synthetic-character-generate-btn');
    const unloadBtn = document.getElementById('synthetic-character-unload-btn');
    const baselineOneBtn = document.getElementById('synthetic-baseline-one-btn');
    const baselineThreeBtn = document.getElementById('synthetic-baseline-three-btn');
    const available = Boolean(status.available);
    const loaded = Boolean(status.model_loaded || status.modelLoaded);
    const providerLabel = String(status.label || 'Voice Designer');

    if (badge) {
        badge.textContent = available
            ? (loaded ? `${providerLabel} loaded` : `${providerLabel} available`)
            : 'Voice Forge not ready';
    }
    if (licenseNotice) {
        const message = String(status.notice || 'Current Voice Designer model licensing has not been cleared for commercial use.');
        const text = licenseNotice.querySelector('span');
        if (text) text.textContent = message;
        licenseNotice.hidden = status.commercial_use === true && !String(status.blocked_reason || '').trim();
    }
    if (help) {
        const blockedReason = String(status.blocked_reason || '').trim();
        help.textContent = blockedReason || (available
            ? `${providerLabel} will create new prepared WAVs for this project. Assign them to readable roles in Voice Workbench when ready.`
            : 'Install the free-beta Voice Designer model from Model Manager, then restart Draft to Take. Existing IndexTTS2 flows still work.');
    }
    if (generateBtn) {
        generateBtn.disabled = !available || this.voiceLibraryState.syntheticVoiceBusy;
    }
    if (unloadBtn) {
        unloadBtn.disabled = !available || !loaded || this.voiceLibraryState.syntheticVoiceBusy;
    }
    [baselineOneBtn, baselineThreeBtn].forEach((button) => {
        if (button) {
            button.disabled = !available || this.voiceLibraryState.syntheticVoiceBusy || this.voiceLibraryState.syntheticVoiceBaselineBusy;
        }
    });
    this.updateSyntheticVoiceBaselineStatusUi?.();
};

IndexTTSApp.prototype.getStarterVoicePackRecipes = function() {
    return STARTER_VOICE_PACK_RECIPES;
};

IndexTTSApp.prototype.getStarterVoicePackState = function() {
    ensureVoiceLibraryState(this);
    const recipes = this.getStarterVoicePackRecipes();
    const speakers = Array.isArray(this.voiceLibraryState.speakers) ? this.voiceLibraryState.speakers : [];
    const speakerNames = new Set(
        speakers
            .map((speaker) => String(speaker?.filename || '').trim().toLowerCase())
            .filter(Boolean),
    );
    const readyRecipes = recipes.filter((recipe) => speakerNames.has(`${recipe.output_name}.wav`));
    const missingRecipes = recipes.filter((recipe) => !speakerNames.has(`${recipe.output_name}.wav`));

    return {
        recipes,
        speakerCount: speakers.length,
        readyRecipes,
        missingRecipes,
        readyCount: readyRecipes.length,
        missingCount: missingRecipes.length,
        totalCount: recipes.length,
    };
};

IndexTTSApp.prototype.shouldShowStarterVoicePackPrompt = function() {
    const state = this.getStarterVoicePackState();
    return Boolean(this.voiceLibraryState.starterVoicePackBusy || (!this.voiceLibraryState.starterVoicePackDismissed && state.speakerCount === 0));
};

IndexTTSApp.prototype.renderStarterVoicePackPrompt = function() {
    ensureVoiceLibraryState(this);
    const cards = document.querySelectorAll('[data-starter-voice-pack-card]');
    if (!cards.length) {
        return;
    }

    const state = this.getStarterVoicePackState();
    const shouldShow = this.shouldShowStarterVoicePackPrompt();
    const progress = this.voiceLibraryState.starterVoicePackProgress || {};
    const processed = Number(progress.processed || 0);
    const generated = Number(progress.generated || 0);
    const skipped = Number(progress.skipped || 0);
    const total = Number(progress.total || state.totalCount || 0);
    const percent = total ? Math.min(100, Math.round((processed / total) * 100)) : 0;
    const activeLabel = String(progress.currentLabel || '').trim();
    const hasStatus = Boolean(this.voiceLibraryState.starterVoicePackBusy || progress.message || progress.error);

    cards.forEach((card) => {
        card.hidden = !shouldShow;
        card.classList.toggle('is-active', Boolean(this.voiceLibraryState.starterVoicePackBusy));
        card.classList.toggle('has-status', hasStatus);

        card.querySelectorAll('[data-voice-library-action="create-starter-pack"]').forEach((button) => {
            button.disabled = Boolean(this.voiceLibraryState.starterVoicePackBusy);
            button.innerHTML = this.voiceLibraryState.starterVoicePackBusy
                ? '<i class="fas fa-spinner fa-spin"></i> Creating Starter Pack...'
                : '<i class="fas fa-wand-magic-sparkles"></i> Create Starter Voice Pack';
        });

        card.querySelectorAll('[data-voice-library-action="open-source-flow"], [data-voice-library-action="dismiss-starter-pack"]').forEach((button) => {
            button.disabled = Boolean(this.voiceLibraryState.starterVoicePackBusy);
        });

        const status = card.querySelector('[data-starter-voice-pack-status]');
        if (!status) {
            return;
        }

        if (this.voiceLibraryState.starterVoicePackBusy) {
            status.innerHTML = `
                <div class="voice-library-baseline-progress-row">
                    <strong>Creating voices</strong>
                    <span>${processed}/${total || state.totalCount} processed</span>
                    <span>${generated} generated</span>
                    ${skipped ? `<span>${skipped} already ready</span>` : ''}
                </div>
                <div class="starter-voice-pack-progress" aria-hidden="true">
                    <span style="width: ${percent}%"></span>
                </div>
                ${activeLabel ? `<small>Now working on ${this.escapeHtml(activeLabel)}</small>` : ''}
            `;
            return;
        }

        if (progress.error) {
            status.innerHTML = `<small class="voice-library-baseline-error">${this.escapeHtml(progress.error)}</small>`;
            return;
        }

        status.innerHTML = 'Creates six short WAV files in <code>shared/audio/speakers</code>. Keep Docker running while the pack is created.';
    });
};

IndexTTSApp.prototype.dismissStarterVoicePackPrompt = function() {
    ensureVoiceLibraryState(this);
    this.voiceLibraryState.starterVoicePackDismissed = true;
    localStorage.setItem(STARTER_VOICE_PACK_STORAGE_KEY, 'true');
    this.voiceLibraryState.starterVoicePackProgress = null;
    this.renderStarterVoicePackPrompt();
};

IndexTTSApp.prototype.buildStarterVoicePackPayload = function(recipe = {}, options = {}) {
    return {
        script_label: recipe.label,
        output_name: recipe.output_name,
        voice_prompt: recipe.voice_prompt,
        sample_text: recipe.sample_text || 'This is a reusable Draft to Take starter voice.',
        language: 'English',
        num_step: 32,
        guidance_scale: 2.0,
        denoise: true,
        speed: 1.0,
        preprocess_prompt: true,
        postprocess_output: true,
        keep_model_loaded: Boolean(options.keepModelLoaded),
        speaking_style: `Starter voice design: ${recipe.voice_prompt}`,
        rhythm: 'Keep the delivery clear and steady so the voice is useful across short demo scenes.',
        scene_role: 'Starter prepared voice for Script Canvas speaker labels.',
        best_use: 'First-run starter voice for demos and early Script Canvas tests.',
    };
};

IndexTTSApp.prototype.startStarterVoicePack = async function() {
    ensureVoiceLibraryState(this);
    if (this.voiceLibraryState.starterVoicePackBusy) {
        return;
    }

    const state = this.getStarterVoicePackState();
    if (state.speakerCount > 0 && !state.missingCount) {
        this.showNotification?.('Starter Voice Pack', 'The starter voices are already available.', 'info');
        return;
    }

    await this.refreshSyntheticVoiceStatus?.({ render: true, suppressNotification: true });
    const status = this.voiceLibraryState.syntheticVoiceStatus || {};
    if (!status.available) {
        this.voiceLibraryState.starterVoicePackProgress = {
            error: 'Voice Forge is not ready. Install Full Studio models, restart Draft to Take, then try again.',
        };
        this.renderStarterVoicePackPrompt();
        this.showNotification?.(
            'Voice Forge not ready',
            'Install Full Studio Models from the Start Menu folder, restart Draft to Take, then create the starter voice pack.',
            'warning',
        );
        this.setVoiceLibraryMode?.('synthetic-flow');
        return;
    }

    const missingRecipes = state.missingRecipes;
    const confirmMessage = [
        'Create the starter voice pack now?',
        `Draft to Take will generate ${missingRecipes.length} short reusable voice file${missingRecipes.length === 1 ? '' : 's'}.`,
        'This can take a few minutes and will keep OmniVoice loaded until the pack is finished.',
    ].join('\n');
    if (typeof window !== 'undefined' && !window.confirm(confirmMessage)) {
        return;
    }

    this.voiceLibraryState.starterVoicePackDismissed = false;
    localStorage.removeItem(STARTER_VOICE_PACK_STORAGE_KEY);
    this.voiceLibraryState.starterVoicePackBusy = true;
    this.voiceLibraryState.starterVoicePackProgress = {
        total: state.totalCount,
        processed: state.readyCount,
        generated: 0,
        skipped: state.readyCount,
        currentLabel: '',
    };
    this.renderStarterVoicePackPrompt();

    let generated = 0;
    let processed = state.readyCount;
    let encounteredError = null;
    try {
        for (let index = 0; index < missingRecipes.length; index += 1) {
            const recipe = missingRecipes[index];
            this.voiceLibraryState.starterVoicePackProgress = {
                total: state.totalCount,
                processed,
                generated,
                skipped: state.readyCount,
                currentLabel: recipe.label,
            };
            this.renderStarterVoicePackPrompt();

            const response = await this.apiRequest('/characters/synthetic-voice/speaker', {
                method: 'POST',
                body: JSON.stringify(this.buildStarterVoicePackPayload(recipe, {
                    keepModelLoaded: index < missingRecipes.length - 1,
                })),
            });
            if (response?.speaker_info || response?.speakerInfo) {
                generated += 1;
            }
            processed += 1;
            this.voiceLibraryState.starterVoicePackProgress = {
                total: state.totalCount,
                processed,
                generated,
                skipped: state.readyCount,
                currentLabel: recipe.label,
            };
            this.renderStarterVoicePackPrompt();
        }
    } catch (error) {
        encounteredError = error;
        this.voiceLibraryState.starterVoicePackProgress = {
            ...this.voiceLibraryState.starterVoicePackProgress,
            error: error.message || 'Starter voice pack failed.',
        };
        try {
            await this.apiRequest('/characters/synthetic-voice/unload', {
                method: 'POST',
                suppressErrorNotification: true,
                suppressErrorLog: true,
            });
        } catch (unloadError) {
            console.warn('Failed to unload OmniVoice after starter pack error:', unloadError);
        }
        throw error;
    } finally {
        this.voiceLibraryState.starterVoicePackBusy = false;
        this.renderStarterVoicePackPrompt();
    }

    if (!encounteredError) {
        this.voiceLibraryState.starterVoicePackProgress = {
            total: state.totalCount,
            processed: state.totalCount,
            generated,
            skipped: state.readyCount,
            message: 'Starter voice pack finished.',
        };
        await this.loadSpeakers({ includeSyntheticStatus: true });
        if (this.layoutState.currentPage === 'voices') {
            this.setVoiceLibraryMode?.('my-voices');
        }
        this.renderHomeVoicePreview?.();
        this.showNotification?.(
            'Starter Voice Pack Ready',
            'Six prepared voices are ready to use in Script Canvas and demos.',
            'success',
        );
    }
};
