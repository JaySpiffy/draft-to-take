// Voice Library event binding and delegated voice actions.
IndexTTSApp.prototype.setupVoiceLibraryEvents = function() {
    const searchInput = document.getElementById('voice-library-search');
    const characterSearchInput = document.getElementById('character-library-search');
    const refreshLibraryBtn = document.getElementById('voices-refresh-library-btn');
    const refreshCharactersBtn = document.getElementById('characters-refresh-library-btn');
    const syntheticGenerateBtn = document.getElementById('synthetic-character-generate-btn');
    const syntheticUnloadBtn = document.getElementById('synthetic-character-unload-btn');
    const syntheticPresetSelect = document.getElementById('synthetic-character-preset');
    const syntheticAutoName = document.getElementById('synthetic-character-auto-name');
    const syntheticLabelInput = document.getElementById('synthetic-character-label');
    const syntheticOutputInput = document.getElementById('synthetic-character-output-name');
    const newCharacterSaveBtn = document.getElementById('new-character-save-btn');

    document.querySelectorAll('[data-voice-library-tab]').forEach((button) => {
        button.addEventListener('click', () => {
            this.setVoiceLibraryMode(button.dataset.voiceLibraryTab);
        });
    });

    document.querySelectorAll('[data-character-library-tab]').forEach((button) => {
        button.addEventListener('click', () => {
            this.setCharacterLibraryMode?.(button.dataset.characterLibraryTab);
        });
    });

    document.addEventListener('click', (event) => {
        const smartViewButton = event.target.closest('[data-asset-library-smart-view]');
        if (smartViewButton) {
            event.preventDefault();
            this.applyAssetLibrarySmartView?.(
                smartViewButton.dataset.assetLibraryKind || 'voices',
                smartViewButton.dataset.assetLibrarySmartView || '',
            );
            return;
        }

        const saveViewButton = event.target.closest('[data-asset-library-save-view]');
        if (saveViewButton) {
            event.preventDefault();
            this.saveCurrentAssetLibrarySmartView?.(saveViewButton.dataset.assetLibraryKind || 'voices');
            return;
        }

        const bulkActionButton = event.target.closest('[data-asset-library-bulk-action]');
        if (bulkActionButton) {
            event.preventDefault();
            this.applyAssetLibraryBulkAction?.(
                bulkActionButton.dataset.assetLibraryType || 'voices',
                bulkActionButton.dataset.assetLibraryBulkAction || 'favorite',
            );
            return;
        }

        const clearSelectionButton = event.target.closest('[data-asset-library-clear-selection]');
        if (clearSelectionButton) {
            event.preventDefault();
            this.clearAssetLibrarySelection?.(clearSelectionButton.dataset.assetLibraryType || 'voices');
            return;
        }

        const filterButton = event.target.closest('[data-asset-library-filter]');
        if (filterButton) {
            event.preventDefault();
            this.setVoiceAssetBrowserFilter?.(
                filterButton.dataset.assetLibraryKind || 'voices',
                filterButton.dataset.assetLibraryFilter || 'all',
            );
            return;
        }

        const clearVoiceAttributeButton = event.target.closest('[data-voice-attribute-clear]');
        if (clearVoiceAttributeButton) {
            event.preventDefault();
            this.clearVoiceLibraryAttributeFilters?.();
            return;
        }

        const viewButton = event.target.closest('[data-asset-library-view]');
        if (viewButton) {
            event.preventDefault();
            this.setVoiceAssetBrowserView?.(
                viewButton.dataset.assetLibraryKind || 'voices',
                viewButton.dataset.assetLibraryView || 'compact',
            );
            return;
        }

        const showMoreButton = event.target.closest('[data-asset-library-show-more]');
        if (showMoreButton) {
            event.preventDefault();
            this.showMoreVoiceAssetBrowserItems?.(showMoreButton.dataset.assetLibraryKind || 'voices');
            return;
        }

        const syntheticBaselineButton = event.target.closest('[data-synthetic-baseline-takes]');
        if (syntheticBaselineButton) {
            event.preventDefault();
            const takes = Number.parseInt(syntheticBaselineButton.dataset.syntheticBaselineTakes || '1', 10);
            this.startSyntheticVoiceBaseline?.(takes).catch((error) => {
                console.error('Failed to start synthetic voice baseline batch:', error);
                this.showNotification(
                    'Error',
                    error.message || 'Failed to start the synthetic voice baseline batch.',
                    'error',
                );
            });
        }
    });

    document.addEventListener('change', (event) => {
        const selectCheckbox = event.target.closest('[data-asset-library-select]');
        if (selectCheckbox) {
            this.toggleAssetLibrarySelection?.(
                selectCheckbox.dataset.assetLibraryType || 'voices',
                selectCheckbox.dataset.assetLibraryId || '',
                Boolean(selectCheckbox.checked),
            );
            return;
        }

        const sortSelect = event.target.closest('[data-asset-library-sort]');
        if (sortSelect) {
            this.setVoiceAssetBrowserSort?.(
                sortSelect.dataset.assetLibraryKind || 'voices',
                sortSelect.value || 'name',
            );
            return;
        }

        const voiceAttributeSelect = event.target.closest('[data-voice-attribute-filter]');
        if (voiceAttributeSelect) {
            this.setVoiceLibraryAttributeFilter?.(
                voiceAttributeSelect.dataset.voiceAttributeFilter || '',
                voiceAttributeSelect.value || 'all',
            );
        }
    });

    if (searchInput) {
        searchInput.addEventListener('input', () => {
            this.setVoiceLibrarySearch(searchInput.value);
        });
    }

    if (characterSearchInput) {
        characterSearchInput.addEventListener('input', () => {
            this.setCharacterLibrarySearch?.(characterSearchInput.value);
        });
    }

    document.querySelectorAll('.synthetic-character-design-select').forEach((select) => {
        select.addEventListener('change', () => {
            this.updateSyntheticVoicePromptPreview?.();
            this.updateSyntheticVoiceAutoName?.();
        });
    });

    if (syntheticPresetSelect) {
        syntheticPresetSelect.addEventListener('change', () => {
            this.applySyntheticVoicePreset?.(syntheticPresetSelect.value);
        });
    }

    if (syntheticAutoName) {
        syntheticAutoName.addEventListener('change', () => {
            if (syntheticAutoName.checked) {
                this.updateSyntheticVoiceAutoName?.({ force: true });
            }
        });
    }

    [syntheticLabelInput, syntheticOutputInput].forEach((input) => {
        input?.addEventListener('input', () => {
            if (syntheticAutoName) {
                syntheticAutoName.checked = false;
            }
        });
    });

    if (refreshLibraryBtn) {
        refreshLibraryBtn.addEventListener('click', () => {
            this.loadSpeakers();
            if (typeof this.loadSourceClips === 'function') {
                this.loadSourceClips(false);
            }
        });
    }

    if (refreshCharactersBtn) {
        refreshCharactersBtn.addEventListener('click', () => {
            this.loadSpeakers();
            this.loadCharacterProfiles?.({ suppressNotification: true });
        });
    }

    if (syntheticGenerateBtn) {
        syntheticGenerateBtn.addEventListener('click', () => {
            this.generateSyntheticCharacterVoice?.().catch((error) => {
                console.error('Failed to generate synthetic voice:', error);
                this.showNotification('Error', error.message || 'Failed to generate synthetic voice.', 'error');
            });
        });
    }

    if (syntheticUnloadBtn) {
        syntheticUnloadBtn.addEventListener('click', () => {
            this.unloadSyntheticVoiceModel?.().catch((error) => {
                console.error('Failed to unload synthetic voice model:', error);
                this.showNotification('Error', error.message || 'Failed to unload synthetic voice model.', 'error');
            });
        });
    }

    if (newCharacterSaveBtn) {
        newCharacterSaveBtn.addEventListener('click', () => {
            this.saveNewCharacterFromBuilder?.().catch((error) => {
                console.error('Failed to save character:', error);
                this.showNotification('Error', error.message || 'Failed to save character.', 'error');
            });
        });
    }
};

IndexTTSApp.prototype.addSpeakerToScriptCanvasCast = function(filename) {
    const speaker = (this.voiceLibraryState.speakers || []).find((item) => item.filename === filename);
    const label = this.getSpeakerScriptLabel(speaker || { filename });
    if (!label) {
        return;
    }

    const selected = new Set(this.scriptCanvasState.scriptCanvasSelectedCast || []);
    selected.add(label);
    if (typeof this.setScriptCanvasSelectedCastLabels === 'function') {
        this.setScriptCanvasSelectedCastLabels(Array.from(selected));
        return;
    }
    this.scriptCanvasState.scriptCanvasSelectedCast = Array.from(selected);
    this.renderScriptCanvasCastOptions?.();
};

IndexTTSApp.prototype.handleVoiceLibraryAction = function(target) {
    const action = target.dataset.voiceLibraryAction;
    const speakerFilename = target.dataset.speakerFilename;
    const sourceFilename = target.dataset.sourceFilename;
    const characterProfileId = target.dataset.characterProfileId;

    if (speakerFilename) {
        this.selectVoiceLibraryItem('speaker', speakerFilename);
    } else if (characterProfileId && action !== 'save-character-profile') {
        this.selectVoiceLibraryItem('character', characterProfileId);
    } else if (sourceFilename) {
        this.selectVoiceLibraryItem('source', sourceFilename);
    }

    if (action === 'open-synthetic-flow') {
        this.setVoiceLibraryMode?.('synthetic-flow');
        window.requestAnimationFrame(() => {
            const synthCard = document.getElementById('synthetic-character-voice-card');
            synthCard?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            document.getElementById('synthetic-character-label')?.focus({ preventScroll: true });
        });
        return;
    }

    if (action === 'create-starter-pack') {
        this.startStarterVoicePack?.().catch((error) => {
            console.error('Failed to create starter voice pack:', error);
            this.showNotification(
                'Starter Voice Pack',
                error.message || 'Failed to create the starter voice pack.',
                'error',
            );
        });
        return;
    }

    if (action === 'dismiss-starter-pack') {
        this.dismissStarterVoicePackPrompt?.();
        return;
    }

    if (action === 'open-source-flow') {
        this.switchPage('studio', { targetTab: 'speaker-prep' });
        this.showNotification?.(
            'Source Clip Voice Flow',
            'Prepare the clip as a reusable voice first, then assign it to a Script Canvas role in Voice Workbench.',
            'info',
        );
        return;
    }

    if (action === 'open-character-library') {
        if (this.layoutState.currentPage !== 'characters') {
            this.switchPage('characters', { characterLibraryMode: 'library' });
        } else {
            this.setCharacterLibraryMode?.('library');
        }
        return;
    }

    if (action === 'open-create-character') {
        if (this.layoutState.currentPage !== 'characters') {
            this.switchPage('characters', { characterLibraryMode: 'create-character' });
        } else {
            this.setCharacterLibraryMode?.('create-character');
        }
        window.requestAnimationFrame(() => {
            document.getElementById('new-character-script-label')?.focus({ preventScroll: true });
        });
        return;
    }

    if (action === 'open-my-voices') {
        if (this.layoutState.currentPage !== 'voices') {
            this.switchPage('voices', { voiceLibraryMode: 'my-voices' });
        } else {
            this.setVoiceLibraryMode?.('my-voices');
        }
        return;
    }

    if (action === 'open-source-library') {
        this.setVoiceLibraryMode?.('source-clips');
        return;
    }

    if (action === 'play-speaker') {
        this.playSpeakerByName(speakerFilename).catch((error) => {
            console.error('Failed to play speaker from voice library:', error);
        });
        return;
    }

    if (action === 'create-character-from-speaker') {
        this.startCharacterProfileFromSpeaker?.(speakerFilename);
        return;
    }

    if (action === 'delete-speaker') {
        this.deleteSpeakerFromVoiceLibrary?.(speakerFilename).catch((error) => {
            console.error('Failed to delete prepared voice:', error);
            this.showNotification('Error', error.message || 'Failed to delete prepared voice.', 'error');
        });
        return;
    }

    if (action === 'clear-character-builder') {
        this.clearNewCharacterBuilder?.();
        return;
    }

    if (action === 'save-character-profile') {
        this.saveCharacterProfileFromInspector?.(characterProfileId).catch((error) => {
            console.error('Failed to save character:', error);
            this.showNotification('Error', error.message || 'Failed to save character.', 'error');
        });
        return;
    }

    if (action === 'delete-character-profile') {
        this.deleteCharacterProfile?.(characterProfileId).catch((error) => {
            console.error('Failed to delete character:', error);
            this.showNotification('Error', error.message || 'Failed to delete character.', 'error');
        });
        return;
    }

    if (action === 'open-script-canvas-character') {
        if (characterProfileId) {
            this.addCharacterToScriptCanvasCast?.(characterProfileId);
        }
        this.switchPage('studio', { targetTab: 'script-canvas' });
        return;
    }

    if (action === 'open-script-canvas') {
        if (speakerFilename) {
            this.addSpeakerToScriptCanvasCast(speakerFilename);
        }
        this.switchPage('studio', { targetTab: 'script-canvas' });
        return;
    }

    if (action === 'play-source') {
        this.playSourceClipByName(sourceFilename).catch((error) => {
            console.error('Failed to play source clip from voice library:', error);
        });
        return;
    }

    if (action === 'delete-source') {
        this.deleteSourceClipFromVoiceLibrary?.(sourceFilename).catch((error) => {
            console.error('Failed to delete source clip from voice library:', error);
            this.showNotification('Error', error.message || 'Failed to delete source clip.', 'error');
        });
        return;
    }

    if (action === 'diagnose-source') {
        this.runSourceClipDiagnostics(sourceFilename).catch((error) => {
            console.error('Failed to diagnose source clip from voice library:', error);
        });
        return;
    }

    if (action === 'prep-source') {
        if (sourceFilename && typeof this.selectSourceClip === 'function') {
            this.selectSourceClip(sourceFilename);
        }
        this.switchPage('studio', { targetTab: 'speaker-prep' });
    }
};
