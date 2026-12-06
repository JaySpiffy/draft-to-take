// IndexTTS2 Event Listeners Module
IndexTTSApp.prototype.setupEventListeners = function() {
    console.log('DEBUG: setupEventListeners called');
    
    try {
        // Page navigation
        const pageButtons = document.querySelectorAll('.page-nav-button');
        pageButtons.forEach(button => {
            button.addEventListener('click', (e) => {
                const pageName = e.target.closest('.page-nav-button').dataset.page;
                this.switchPage(pageName);
            });
        });

        // Tab navigation
        const tabButtons = document.querySelectorAll('.tab-button');
        console.log(`DEBUG: Found ${tabButtons.length} tab buttons`);
        
        tabButtons.forEach(button => {
            button.addEventListener('click', (e) => {
                const tabName = e.target.closest('.tab-button').dataset.tab;
                console.log(`DEBUG: Tab button clicked: ${tabName}`);
                this.switchTab(tabName);
            });
        });

        document.addEventListener('click', async (event) => {
            const visualStoryboardButton = event.target.closest('#script-canvas-open-visuals-btn, #timeline-open-visuals-btn, [data-open-visual-storyboard]');
            if (!visualStoryboardButton) return;
            event.preventDefault();
            try {
                if (typeof this.openVisualStoryboard !== 'function') {
                    await import(`./timelineVisuals.js?v=${window.__INDEXTTS_BUILD_VERSION || '2026-12-06-powerhouse-220'}`);
                }
                this.setupVisualStoryboardEvents?.();
                await this.openVisualStoryboard?.();
            } catch (error) {
                console.error('Failed to open Visual Storyboard:', error);
                this.showNotification?.('Visual Storyboard unavailable', error.message || 'Could not open the visual workspace.', 'error');
            }
        }, true);

        document.addEventListener('click', (event) => {
            const timelineCommandButton = event.target.closest('[data-timeline-command]');
            if (timelineCommandButton) {
                event.preventDefault();
                this.executeTimelineCommand?.(timelineCommandButton.dataset.timelineCommand);
                return;
            }

            this.hideTimelineContextMenu?.();

            const pacingPopover = document.getElementById('script-canvas-pacing-popover');
            if (pacingPopover?.open && !pacingPopover.contains(event.target)) {
                pacingPopover.open = false;
            }

            const scriptCanvasCornerMenu = document.getElementById('script-canvas-corner-menu');
            if (
                this.scriptCanvasState.scriptCanvasCornerMenuOpen
                && scriptCanvasCornerMenu
                && !scriptCanvasCornerMenu.contains(event.target)
            ) {
                this.closeScriptCanvasCornerMenu?.();
            }

            const scriptFlowTarget = event.target.closest('[data-start-script-flow]');
            if (scriptFlowTarget) {
                event.preventDefault();
                event.stopPropagation();
                const mode = scriptFlowTarget.dataset.startScriptFlow || 'script';
                if (typeof this.startScriptCanvasFlow === 'function') {
                    this.startScriptCanvasFlow(mode);
                } else {
                    this.switchPage('studio', { targetTab: 'script-canvas' });
                }
                return;
            }

            const continueDraftTarget = event.target.closest('[data-continue-current-draft]');
            if (continueDraftTarget) {
                event.preventDefault();
                event.stopPropagation();
                const targetTab = continueDraftTarget.dataset.continueTargetTab || 'script-canvas';
                const restoreDraft = async () => {
                    const restored = await this.restoreDraftSession?.();
                    if (!restored) {
                        this.showNotification?.('Current Draft', 'No local draft was found in this browser session.', 'warning');
                    }
                    this.switchPage('studio', { targetTab });
                };
                restoreDraft().catch((error) => {
                    console.error('Failed to continue current draft:', error);
                    this.showNotification?.('Current Draft', error.message || 'Failed to continue the current draft.', 'error');
                });
                return;
            }

            const demoProjectTarget = event.target.closest('[data-open-demo-project]');
            if (demoProjectTarget) {
                event.preventDefault();
                event.stopPropagation();
                const demoId = demoProjectTarget.dataset.openDemoProject || 'cinematic';
                this.openBundledDemoProject?.({ demoId }).catch((error) => {
                    console.error('Failed to open bundled demo project:', error);
                    this.showNotification?.('Demo project', error.message || 'Failed to open the demo project.', 'error');
                });
                return;
            }

            const prepareDemoVoicesTarget = event.target.closest('[data-prepare-demo-voices]');
            if (prepareDemoVoicesTarget) {
                event.preventDefault();
                event.stopPropagation();
                const demoId = prepareDemoVoicesTarget.dataset.prepareDemoVoices || 'cinematic';
                this.openBundledDemoProject?.({ demoId, openVoiceWorkbench: true }).catch((error) => {
                    console.error('Failed to prepare bundled demo voices:', error);
                    this.showNotification?.('Demo voices', error.message || 'Failed to open the demo voice workbench.', 'error');
                });
                return;
            }

            const voiceAssignmentTarget = event.target.closest('[data-open-script-canvas-voice-assignment-modal]');
            if (voiceAssignmentTarget) {
                event.preventDefault();
                event.stopPropagation();
                this.openScriptCanvasVoiceAssignmentModal?.();
                return;
            }

            const pageTarget = event.target.closest('[data-open-page]');
            if (pageTarget) {
                const pageName = pageTarget.dataset.openPage;
                const tabName = pageTarget.dataset.openTab;
                const forceHub = pageTarget.dataset.forceStudioHub === 'true';
                const audioToolView = pageTarget.dataset.audioToolsView || '';
                if (pageName === 'studio' && tabName) {
                    this.switchPage('studio', { targetTab: tabName });
                } else if (pageName === 'studio' && forceHub) {
                    this.switchPage('studio', { forceHub: true });
                } else if (pageName === 'audio-tools' && audioToolView) {
                    this.switchPage('audio-tools', { audioToolView });
                } else {
                    this.switchPage(pageName);
                }
                return;
            }

            const deleteProjectTarget = event.target.closest('[data-delete-save-name]');
            if (deleteProjectTarget) {
                event.preventDefault();
                event.stopPropagation();
                const saveName = deleteProjectTarget.dataset.deleteSaveName;
                if (saveName && typeof this.deleteProjectBySaveName === 'function') {
                    this.deleteProjectBySaveName(saveName);
                }
                return;
            }

            const loadProjectTarget = event.target.closest('[data-load-save-name]');
            if (loadProjectTarget) {
                const saveName = loadProjectTarget.dataset.loadSaveName;
                const targetTab = loadProjectTarget.dataset.loadTargetTab;
                const select = document.getElementById('saved-projects-select');
                if (select && saveName) {
                    select.value = saveName;
                }

                if (saveName && typeof this.loadProjectBySaveName === 'function') {
                    this.loadProjectBySaveName(saveName).then(() => {
                        this.switchPage('studio', { targetTab: targetTab || 'script-canvas' });
                    }).catch((error) => {
                        console.error('Failed to load selected project from shelf:', error);
                    });
                }
                return;
            }

            const homeVoicePreviewTab = event.target.closest('[data-home-voice-preview-mode]');
            if (homeVoicePreviewTab) {
                event.preventDefault();
                event.stopPropagation();
                this.setHomeVoicePreviewMode?.(homeVoicePreviewTab.dataset.homeVoicePreviewMode);
                return;
            }

        const assetLibrarySelect = event.target.closest('[data-asset-library-select]');
        if (assetLibrarySelect) {
            event.stopImmediatePropagation();
            return;
        }

        const voiceLibraryAction = event.target.closest('[data-voice-library-action]');
        if (voiceLibraryAction) {
            event.preventDefault();
            event.stopPropagation();
            this.handleVoiceLibraryAction(voiceLibraryAction);
            return;
        }

            const voiceLibrarySpeaker = event.target.closest('[data-voice-library-speaker]');
            if (voiceLibrarySpeaker) {
                this.selectVoiceLibraryItem('speaker', voiceLibrarySpeaker.dataset.voiceLibrarySpeaker);
                return;
            }

            const characterProfile = event.target.closest('[data-character-profile]');
            if (characterProfile) {
                this.selectVoiceLibraryItem('character', characterProfile.dataset.characterProfile);
                return;
            }

        const voiceLibrarySource = event.target.closest('[data-voice-library-source]');
        if (voiceLibrarySource) {
            this.selectVoiceLibraryItem('source', voiceLibrarySource.dataset.voiceLibrarySource);
            return;
        }

        const sfxAsset = event.target.closest('[data-sfx-asset-key]');
        if (sfxAsset && typeof this.findSfxAssetByKey === 'function') {
            this.sfxState.selectedSfxAsset = this.findSfxAssetByKey(sfxAsset.dataset.sfxAssetKey || '');
            this.renderSfxLibraryShelf?.();
            return;
        }
        });

        const preloadVoicePreview = (event) => {
            const target = event.target.closest?.('[data-voice-library-action="play-speaker"], [data-script-canvas-workbench-play]');
            if (!target) {
                return;
            }
            const filename = target.dataset.speakerFilename || target.dataset.scriptCanvasWorkbenchPlay || '';
            if (!filename) {
                return;
            }
            this.preloadSpeakerPreview?.(filename).catch((error) => {
                console.warn('Failed to preload voice preview:', error);
            });
        };
        document.addEventListener('pointerover', preloadVoicePreview);
        document.addEventListener('mouseover', preloadVoicePreview);
        document.addEventListener('focusin', preloadVoicePreview);

        document.addEventListener('input', (event) => {
            if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) {
                this.scheduleDraftSessionPersist();
            }
        });

        document.addEventListener('change', (event) => {
            if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) {
                this.scheduleDraftSessionPersist();
            }
        });

        const sidebarCollapseBtn = document.getElementById('sidebar-collapse-btn');
        if (sidebarCollapseBtn) {
            sidebarCollapseBtn.addEventListener('click', () => {
                this.toggleGlobalSidebarCollapsed();
            });
        }

        document.querySelectorAll('[data-studio-tool]').forEach((button) => {
            button.addEventListener('click', () => {
                this.setStudioToolMode(button.dataset.studioTool);
            });
        });

        const studioToolPanelCollapseBtn = document.getElementById('studio-tool-panel-collapse-btn');
        if (studioToolPanelCollapseBtn) {
            studioToolPanelCollapseBtn.addEventListener('click', () => {
                this.toggleStudioToolPanelCollapsed();
            });
        }

        const studioNewProjectBtn = document.getElementById('studio-new-project-btn');
        if (studioNewProjectBtn) {
            studioNewProjectBtn.addEventListener('click', (event) => {
                event.preventDefault();
                if (typeof this.startNewProject === 'function') {
                    this.startNewProject({ targetTab: 'script-canvas' });
                    return;
                }
                this.switchPage('studio', { targetTab: 'script-canvas' });
            });
        }

        const scriptCanvasModeSelect = document.getElementById('script-canvas-mode-select');
        if (scriptCanvasModeSelect) {
            scriptCanvasModeSelect.addEventListener('change', () => {
                this.setScriptCanvasCreativeMode?.(scriptCanvasModeSelect.value);
            });
        }

        window.addEventListener('resize', () => {
            if (typeof this.applyScriptCanvasSplit === 'function') {
                this.applyScriptCanvasSplit();
            }
            if (typeof this.applyScriptCanvasTimelineHeight === 'function') {
                this.applyScriptCanvasTimelineHeight();
            }
            if (typeof this.applyScriptCanvasSourceEditorHeight === 'function') {
                this.applyScriptCanvasSourceEditorHeight();
            }
        });

        document.addEventListener('contextmenu', (event) => {
            const segmentButton = event.target.closest('.timeline-track-segment');
            if (!segmentButton) {
                this.hideTimelineContextMenu?.();
                return;
            }
            const trackId = segmentButton.dataset.trackId;
            const segmentId = segmentButton.dataset.segmentId;
            if (trackId && segmentId) {
                this.showTimelineContextMenu?.(event, trackId, segmentId);
            }
        });

        window.addEventListener('mousemove', (event) => {
            if (this.scriptCanvasState.scriptCanvasResizeState && typeof this.updateScriptCanvasResize === 'function') {
                this.updateScriptCanvasResize(event.clientX);
            }
            if (this.scriptCanvasState.scriptCanvasTimelineResizeState && typeof this.updateScriptCanvasTimelineResize === 'function') {
                this.updateScriptCanvasTimelineResize(event.clientY);
            }
            if (this.scriptCanvasState.scriptCanvasSourceEditorResizeState && typeof this.updateScriptCanvasSourceEditorResize === 'function') {
                this.updateScriptCanvasSourceEditorResize(event.clientY);
            }
        });

        window.addEventListener('mouseup', () => {
            if (this.scriptCanvasState.scriptCanvasResizeState && typeof this.stopScriptCanvasResize === 'function') {
                this.stopScriptCanvasResize();
            }
            if (this.scriptCanvasState.scriptCanvasTimelineResizeState && typeof this.stopScriptCanvasTimelineResize === 'function') {
                this.stopScriptCanvasTimelineResize();
            }
            if (this.scriptCanvasState.scriptCanvasSourceEditorResizeState && typeof this.stopScriptCanvasSourceEditorResize === 'function') {
                this.stopScriptCanvasSourceEditorResize();
            }
        });

        window.addEventListener('blur', () => {
            if (this.scriptCanvasState.scriptCanvasResizeState && typeof this.stopScriptCanvasResize === 'function') {
                this.stopScriptCanvasResize();
            }
            if (this.scriptCanvasState.scriptCanvasTimelineResizeState && typeof this.stopScriptCanvasTimelineResize === 'function') {
                this.stopScriptCanvasTimelineResize();
            }
            if (this.scriptCanvasState.scriptCanvasSourceEditorResizeState && typeof this.stopScriptCanvasSourceEditorResize === 'function') {
                this.stopScriptCanvasSourceEditorResize();
            }
        });

        window.addEventListener('pagehide', () => {
            this.isPageUnloading = true;
        });

        window.addEventListener('pageshow', () => {
            this.isPageUnloading = false;
        });

        window.addEventListener('beforeunload', () => {
            this.isPageUnloading = true;
            if (typeof this.persistDraftSession === 'function') {
                this.persistDraftSession();
            }
        });

        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.scriptCanvasState.scriptCanvasCornerMenuOpen) {
                this.closeScriptCanvasCornerMenu?.();
            }
            if (event.key === 'Escape' && this.scriptCanvasState.scriptCanvasSettingsModalOpen) {
                this.closeScriptCanvasSettingsModal();
            }
            if (event.key === 'Escape') {
                const storyboardModal = document.getElementById('visual-storyboard-modal');
                if (storyboardModal && (storyboardModal.classList.contains('show') || storyboardModal.getAttribute('aria-hidden') === 'false')) {
                    event.preventDefault();
                    if (typeof this.closeVisualStoryboard === 'function') {
                        this.closeVisualStoryboard();
                    } else {
                        storyboardModal.classList.remove('show');
                        storyboardModal.setAttribute('aria-hidden', 'true');
                    }
                }
                this.hideTimelineContextMenu?.();
            }
            this.handleTimelineKeyboardCommand?.(event);
        });

        if (typeof this.setupVoiceLibraryEvents === 'function') {
            this.setupVoiceLibraryEvents();
        }

        // Script Canvas
        if (typeof this.setupScriptCanvasEvents === 'function') {
            this.setupScriptCanvasEvents();
        }

        // App Settings
        if (typeof this.setupAppSettingsEvents === 'function') {
            this.setupAppSettingsEvents();
        }

        // Speaker Prep
        if (typeof this.setupSpeakerPrepEvents === 'function') {
            this.setupSpeakerPrepEvents();
        }
        
        // Shared timeline controls used by Script Canvas.
        if (typeof this.setupTimelineEditorEvents === 'function') {
            this.setupTimelineEditorEvents();
        }
        if (typeof this.setupSfxLibraryEvents === 'function') {
            this.setupSfxLibraryEvents();
        }
        if (typeof this.setupAudioToolsEvents === 'function') {
            this.setupAudioToolsEvents();
        }
        if (typeof this.setupProductionStudioEvents === 'function') {
            this.setupProductionStudioEvents();
        }
        
        // Modal
        this.setupModalEvents();
        
        // Range inputs
        this.setupRangeInputs();

        // Shared collapsible sections
        if (typeof this.setupCollapsibleSections === 'function') {
            this.setupCollapsibleSections();
        }
        
        // Theme controls
        this.setupThemeControls();

        if (typeof this.setupNotificationHistoryEvents === 'function') {
            this.setupNotificationHistoryEvents();
        }
        
        console.log('DEBUG: setupEventListeners completed successfully');
    } catch (error) {
        console.error('DEBUG: setupEventListeners error:', error);
    }
};
