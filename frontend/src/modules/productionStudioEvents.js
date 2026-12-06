IndexTTSApp.prototype.setupProductionStudioEvents = function() {
    const state = this.productionStudioState;
    if (!state || state.eventsBound) return;
    state.eventsBound = true;

    const renderAfterSearch = (inputId) => {
        window.clearTimeout(state.searchTimer);
        state.searchTimer = window.setTimeout(() => {
            this.updateProductionStudioElementDraftFromForm?.();
            this.renderProductionStudioWorkspace?.();
            const input = document.getElementById(inputId);
            if (input) {
                input.focus();
                input.setSelectionRange(input.value.length, input.value.length);
            }
        }, 160);
    };

    document.addEventListener('input', (event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement) && !(target instanceof HTMLTextAreaElement)) return;
        if (target.id === 'production-studio-search-input') {
            state.searchQuery = target.value;
            renderAfterSearch(target.id);
        } else if (target.id === 'production-reference-search') {
            state.visualAssetSearch = target.value;
            renderAfterSearch(target.id);
        } else if (target.id === 'production-reference-view-label') {
            state.referenceViewLabel = target.value;
        } else if (target.id === 'production-casting-voice-search') {
            state.castingVoiceSearch = target.value;
            renderAfterSearch(target.id);
        } else if (target.id === 'production-casting-actor-search') {
            state.castingActorSearch = target.value;
            renderAfterSearch(target.id);
        } else if (target.closest('#production-studio-editor')) {
            this.updateProductionStudioElementDraftFromForm?.();
        }
    });

    document.addEventListener('change', (event) => {
        const target = event.target;
        if (target?.id === 'production-studio-project-select') {
            const selectedProjectId = String(target.value || '').trim();
            if (!selectedProjectId) {
                if (this.timelineState) {
                    this.timelineState.currentTimelineProjectId = '';
                    this.timelineState.currentTimelineProject = null;
                }
                this.resetProductionStudioWorkspaceState?.({ render: true });
                return;
            }
            Promise.resolve(this.loadTimelineProject?.(selectedProjectId))
                .then(() => this.loadProductionStudioWorkspace?.({ force: true }))
                .catch((error) => {
                    console.error('Failed to switch Cast & World project:', error);
                });
            return;
        }
        if (target?.id === 'production-element-type-filter') {
            state.elementTypeFilter = target.value || 'all';
            this.renderProductionStudioWorkspace?.();
        } else if (target?.closest?.('#production-studio-editor')) {
            this.updateProductionStudioElementDraftFromForm?.();
        }
    });

    document.addEventListener('click', async (event) => {
        const target = event.target;
        const refreshButton = target.closest('#production-studio-refresh-btn');
        if (refreshButton) {
            event.preventDefault();
            await this.loadProductionStudioWorkspace?.({ force: true });
            return;
        }

        const viewButton = target.closest('[data-production-view]');
        if (viewButton) {
            state.activeView = viewButton.dataset.productionView === 'casting' ? 'casting' : 'elements';
            state.searchQuery = '';
            state.selectedVisualAssetId = '';
            if (state.activeView === 'casting' && !state.selectedCastingId) {
                const firstRow = this.getProductionStudioCastingRows?.()[0];
                if (firstRow) this.selectProductionStudioCasting?.(firstRow.rowId);
                else this.renderProductionStudioWorkspace?.();
            } else {
                this.renderProductionStudioWorkspace?.();
            }
            return;
        }

        const castingFilter = target.closest('[data-production-casting-filter]');
        if (castingFilter) {
            state.castingStatusFilter = castingFilter.dataset.productionCastingFilter || 'all';
            this.renderProductionStudioWorkspace?.();
            return;
        }

        if (target.closest('#production-studio-add-btn')) {
            event.preventDefault();
            const type = state.elementTypeFilter === 'all' ? 'actor' : state.elementTypeFilter;
            this.startProductionStudioElement?.(type);
            return;
        }

        const elementRow = target.closest('[data-production-element-id]');
        if (elementRow) {
            this.updateProductionStudioElementDraftFromForm?.();
            this.selectProductionStudioElement?.(elementRow.dataset.productionElementId || '');
            return;
        }

        if (target.closest('#production-element-save-btn')) {
            event.preventDefault();
            await this.saveProductionStudioElement?.();
            return;
        }

        if (target.closest('#production-element-delete-btn')) {
            event.preventDefault();
            await this.deleteProductionStudioElement?.();
            return;
        }

        const visualAsset = target.closest('[data-production-visual-asset-id]');
        if (visualAsset) {
            this.updateProductionStudioElementDraftFromForm?.();
            state.selectedVisualAssetId = visualAsset.dataset.productionVisualAssetId || '';
            this.renderProductionStudioWorkspace?.();
            return;
        }

        if (target.closest('#production-reference-add-btn')) {
            event.preventDefault();
            this.updateProductionStudioElementDraftFromForm?.();
            await this.addProductionStudioReference?.();
            return;
        }

        const referenceButton = target.closest('[data-production-reference-action]');
        if (referenceButton) {
            event.preventDefault();
            this.updateProductionStudioElementDraftFromForm?.();
            await this.updateProductionStudioReference?.(
                referenceButton.dataset.productionReferenceId || '',
                referenceButton.dataset.productionReferenceAction || '',
            );
            return;
        }

        const packButton = target.closest('[data-production-pack-action]');
        if (packButton) {
            event.preventDefault();
            this.updateProductionStudioElementDraftFromForm?.();
            await this.updateProductionStudioReferencePack?.(packButton.dataset.productionPackAction || '');
            return;
        }

        if (target.closest('#production-bible-save-btn')) {
            event.preventDefault();
            this.updateProductionStudioElementDraftFromForm?.();
            await this.saveProductionStudioVisualBible?.();
            return;
        }

        const castingRow = target.closest('[data-production-casting-id]');
        if (castingRow) {
            this.selectProductionStudioCasting?.(castingRow.dataset.productionCastingId || '');
            return;
        }

        const voiceChoice = target.closest('[data-production-casting-voice]');
        if (voiceChoice) {
            this.setProductionStudioCastingChoice?.('voice', voiceChoice.dataset.productionCastingVoice || '');
            return;
        }

        const actorChoice = target.closest('[data-production-casting-actor]');
        if (actorChoice) {
            this.setProductionStudioCastingChoice?.('actor', actorChoice.dataset.productionCastingActor || '');
            return;
        }

        const clearChoice = target.closest('[data-production-clear-casting]');
        if (clearChoice) {
            this.setProductionStudioCastingChoice?.(clearChoice.dataset.productionClearCasting || '', '');
            return;
        }

        const previewVoice = target.closest('[data-production-preview-voice]');
        if (previewVoice) {
            event.preventDefault();
            const filename = previewVoice.dataset.productionPreviewVoice || '';
            if (filename) {
                this.playSpeakerByName?.(filename).catch((error) => {
                    this.showNotification?.('Voice preview failed', error.message || 'Could not play this prepared voice.', 'error');
                });
            }
            return;
        }

        if (target.closest('#production-casting-save-btn')) {
            event.preventDefault();
            await this.saveProductionStudioCasting?.();
            return;
        }

        if (target.closest('#production-casting-delete-btn')) {
            event.preventDefault();
            await this.deleteProductionStudioCasting?.();
            return;
        }

        if (target.closest('[data-production-open-visuals]')) {
            event.preventDefault();
            try {
                if (typeof this.openVisualStoryboard !== 'function') {
                    await import(`./timelineVisuals.js?v=${window.__INDEXTTS_BUILD_VERSION || 'production-studio'}`);
                }
                this.setupVisualStoryboardEvents?.();
                await this.openVisualStoryboard?.();
            } catch (error) {
                this.showNotification?.('Visual tools unavailable', error.message || 'Could not open image import and generation.', 'error');
            }
        }
    });
};
