// Script Canvas event binding and interaction setup.
IndexTTSApp.prototype.setupScriptCanvasEvents = function() {
    const generateBtn = document.getElementById('script-canvas-generate-btn');
    const sendBtn = document.getElementById('script-canvas-send-btn');
    const stopBtn = document.getElementById('script-canvas-stop-btn');
    const canvasModelSelect = document.getElementById('script-canvas-model-select');
    const canvasRefreshModelsBtn = document.getElementById('script-canvas-refresh-models-btn');
    const planEpisodeBtn = document.getElementById('script-canvas-plan-episode-btn');
    const draftScenesBtn = document.getElementById('script-canvas-draft-scenes-btn');
    const buildEpisodeTimelineBtn = document.getElementById('script-canvas-build-episode-timeline-btn');
    const planVisualsBtn = document.getElementById('script-canvas-plan-visuals-btn');
    const placeTimelineBtn = document.getElementById('script-canvas-generate-lines-btn');
    const detectEmotionsBtn = document.getElementById('script-canvas-detect-emotions-btn');
    const detectTimelineEmotionsBtn = document.getElementById('script-canvas-detect-timeline-emotions-btn');
    const generateAudioBtn = document.getElementById('script-canvas-generate-audio-btn');
    const generateNeutralAudioBtn = document.getElementById('script-canvas-generate-neutral-audio-btn');
    const judgeAudioBtn = document.getElementById('script-canvas-judge-audio-btn');
    const regenerateUnlockedBtn = document.getElementById('script-canvas-regenerate-unlocked-btn');
    const rewriteBtn = document.getElementById('script-canvas-rewrite-btn');
    const clearChatBtn = document.getElementById('script-canvas-clear-chat-btn');
    const editor = document.getElementById('script-canvas-editor');
    const rawSourcePanel = document.getElementById('script-canvas-raw-source-panel');
    const sourceEditorResizer = document.getElementById('script-canvas-source-resizer');
    const saveProjectBtn = document.getElementById('script-canvas-save-project-btn');
    const saveNameInput = document.getElementById('project-save-name');
    const chapterTitleInput = document.getElementById('script-canvas-chapter-title');
    const sceneTitleInput = document.getElementById('script-canvas-title');
    const copyBtn = document.getElementById('script-canvas-copy-btn');
    const importMarkdownBtn = document.getElementById('script-canvas-import-md-btn');
    const importMarkdownInput = document.getElementById('script-canvas-import-md-input');
    const generationPresetSelect = document.getElementById('script-canvas-generation-preset');
    const applyRewriteBtn = document.getElementById('script-canvas-apply-rewrite-btn');
    const discardRewriteBtn = document.getElementById('script-canvas-discard-rewrite-btn');
    const openSettingsBtn = document.getElementById('script-canvas-open-settings-btn');
    const collapseChatBtn = document.getElementById('script-canvas-collapse-chat-btn');
    const collapseEditorBtn = document.getElementById('script-canvas-collapse-editor-btn');
    const doubleViewButtons = document.querySelectorAll('.script-canvas-double-view-btn');
    const scriptCanvasResizer = document.getElementById('script-canvas-resizer');
    const cornerMenuBtn = document.getElementById('script-canvas-corner-menu-btn');
    const cornerMenuActions = document.querySelectorAll('[data-script-canvas-menu-action]');
    const timelineToggleBtn = document.getElementById('script-canvas-timeline-toggle');
    const tightenTimelineBtn = document.getElementById('script-canvas-tighten-timeline-btn');
    const tightenTightBtn = document.getElementById('script-canvas-tighten-tight-btn');
    const tightenMoreBtn = document.getElementById('script-canvas-tighten-more-btn');
    const gapSizeInput = document.getElementById('script-canvas-gap-size-input');
    const applyGapSliderBtn = document.getElementById('script-canvas-apply-gap-slider-btn');
    const gapPeriodBtn = document.getElementById('script-canvas-gap-period-btn');
    const gapCommaBtn = document.getElementById('script-canvas-gap-comma-btn');
    const deleteTimelineBtn = document.getElementById('script-canvas-delete-timeline-btn');
    const timelineResizer = document.getElementById('script-canvas-timeline-resizer');
    const addChapterBtn = document.getElementById('script-canvas-add-chapter-btn');
    const addSceneBtn = document.getElementById('script-canvas-add-scene-btn');
    const castSearchInput = document.getElementById('script-canvas-cast-search');
    const castFilterButtons = document.querySelectorAll('[data-cast-filter]');

    if (generateBtn) {
        generateBtn.addEventListener('click', () => {
            this.generateScriptCanvasDraft().catch((error) => {
                console.error('Failed to generate script canvas draft:', error);
            });
        });
    }

    if (sendBtn) {
        sendBtn.addEventListener('click', () => {
            this.sendScriptCanvasChatMessage().catch((error) => {
                console.error('Failed to send Script Canvas chat message:', error);
            });
        });
    }

    if (stopBtn) {
        stopBtn.addEventListener('click', () => {
            this.stopScriptCanvasAssistantRequest();
        });
    }

    if (rawSourcePanel) {
        rawSourcePanel.addEventListener('toggle', () => {
            if (rawSourcePanel.classList.contains('has-production-view')) {
                rawSourcePanel.dataset.userExpanded = rawSourcePanel.open ? 'true' : 'false';
            }
            this.applyScriptCanvasSourceEditorHeight?.();
        });
    }

    if (sourceEditorResizer) {
        sourceEditorResizer.addEventListener('mousedown', (event) => {
            event.preventDefault();
            this.startScriptCanvasSourceEditorResize?.(event.clientY);
        });
        sourceEditorResizer.addEventListener('keydown', (event) => {
            if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
                return;
            }
            event.preventDefault();
            const { minHeight = 112, maxHeight = 560 } = this.getScriptCanvasSourceEditorHeightBounds?.() || {};
            const currentHeight = Number(this.scriptCanvasState.scriptCanvasSourceEditorHeight) || 112;
            if (event.key === 'Home') {
                this.setScriptCanvasSourceEditorHeight?.(minHeight, { persist: true });
                return;
            }
            if (event.key === 'End') {
                this.setScriptCanvasSourceEditorHeight?.(maxHeight, { persist: true });
                return;
            }
            const delta = event.shiftKey ? 64 : 32;
            this.setScriptCanvasSourceEditorHeight?.(
                currentHeight + (event.key === 'ArrowUp' ? delta : -delta),
                { persist: true },
            );
        });
    }

    if (canvasModelSelect) {
        canvasModelSelect.addEventListener('change', () => {
            this.selectScriptCanvasAssistantModel?.(canvasModelSelect.value).catch((error) => {
                console.error('Failed to select Script Canvas model:', error);
            });
        });
    }

    if (canvasRefreshModelsBtn) {
        canvasRefreshModelsBtn.addEventListener('click', () => {
            this.refreshScriptCanvasAssistantModels?.().catch((error) => {
                console.error('Failed to refresh Script Canvas models:', error);
            });
        });
    }

    if (castSearchInput) {
        castSearchInput.addEventListener('input', () => {
            this.renderScriptCanvasCastOptions?.();
        });

        castSearchInput.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && castSearchInput.value) {
                event.preventDefault();
                castSearchInput.value = '';
                this.renderScriptCanvasCastOptions?.();
            }
        });
    }

    castFilterButtons.forEach((button) => {
        button.addEventListener('click', () => {
            this.scriptCanvasState.scriptCanvasCastFilter = button.dataset.castFilter || 'all';
            this.renderScriptCanvasCastOptions?.();
        });
    });

    if (planEpisodeBtn) {
        planEpisodeBtn.addEventListener('click', () => {
            this.planScriptCanvasEpisode().catch((error) => {
                console.error('Failed to plan Script Canvas episode:', error);
            });
        });
    }

    if (draftScenesBtn) {
        draftScenesBtn.addEventListener('click', () => {
            this.draftPlannedScriptCanvasScenes().catch((error) => {
                console.error('Failed to draft planned Script Canvas scenes:', error);
            });
        });
    }

    if (buildEpisodeTimelineBtn) {
        buildEpisodeTimelineBtn.addEventListener('click', () => {
            this.buildScriptCanvasEpisodeTimeline().catch((error) => {
                console.error('Failed to build Script Canvas episode timeline:', error);
            });
        });
    }

    if (planVisualsBtn) {
        planVisualsBtn.addEventListener('click', () => {
            this.planScriptCanvasActiveSceneVisuals?.().catch((error) => {
                console.error('Failed to plan Script Canvas visuals:', error);
            });
        });
    }

    if (placeTimelineBtn) {
        placeTimelineBtn.addEventListener('click', () => {
            this.generateScriptCanvasTimelineFromCanvas().catch((error) => {
                console.error('Failed to place Script Canvas lines on the timeline:', error);
            });
        });
    }

    if (detectEmotionsBtn) {
        detectEmotionsBtn.addEventListener('click', () => {
            this.detectScriptCanvasChapterEmotions().catch((error) => {
                console.error('Failed to detect Script Canvas emotions:', error);
            });
        });
    }

    if (detectTimelineEmotionsBtn) {
        detectTimelineEmotionsBtn.addEventListener('click', () => {
            this.detectScriptCanvasTimelineEmotions({ onlyMissingTimelineVectors: true }).catch((error) => {
                console.error('Failed to detect Script Canvas timeline emotions:', error);
            });
        });
    }

    if (generateAudioBtn) {
        generateAudioBtn.addEventListener('click', () => {
            this.generateScriptCanvasTimelineAudio().catch((error) => {
                console.error('Failed to generate Script Canvas timeline audio:', error);
            });
        });
    }

    if (generateNeutralAudioBtn) {
        generateNeutralAudioBtn.addEventListener('click', () => {
            this.generateScriptCanvasTimelineAudio({ skipEmotionDetection: true }).catch((error) => {
                console.error('Failed to generate neutral Script Canvas timeline audio:', error);
            });
        });
    }

    if (judgeAudioBtn) {
        judgeAudioBtn.addEventListener('click', () => {
            this.judgeScriptCanvasTimelineAudio().catch((error) => {
                console.error('Failed to judge Script Canvas timeline audio:', error);
            });
        });
    }

    if (generationPresetSelect) {
        this.updateScriptCanvasGenerationPresetUi?.(this.scriptCanvasState.scriptCanvasGenerationPreset);
        generationPresetSelect.addEventListener('change', () => {
            this.updateScriptCanvasGenerationPresetUi?.(generationPresetSelect.value);
        });
    }

    if (regenerateUnlockedBtn) {
        regenerateUnlockedBtn.addEventListener('click', () => {
            this.regenerateUnlockedScriptCanvasTimelineAudio().catch((error) => {
                    console.error('Failed to retry weak Script Canvas timeline takes:', error);
            });
        });
    }

    if (saveProjectBtn) {
        saveProjectBtn.addEventListener('click', () => {
            this.saveCurrentProject?.().catch((error) => {
                console.error('Failed to save Script Canvas project:', error);
            });
        });
    }

    if (saveNameInput) {
        saveNameInput.addEventListener('input', () => {
            this.setProjectSaveStatus?.('Save name changed. Press Save Project when you are ready.', 'warning');
            this.scheduleDraftSessionPersist?.();
        });
    }

    if (rewriteBtn) {
        rewriteBtn.addEventListener('click', () => {
            this.rewriteScriptCanvasSelection().catch((error) => {
                console.error('Failed to rewrite script canvas selection:', error);
            });
        });
    }

    if (clearChatBtn) {
        clearChatBtn.addEventListener('click', () => {
            this.clearScriptCanvasChat();
        });
    }

    if (editor) {
        ['select', 'keyup', 'mouseup', 'focus', 'input'].forEach((eventName) => {
            editor.addEventListener(eventName, () => {
                this.updateScriptCanvasSelectionStatus();
                if (eventName === 'input') {
                    const syncedToActiveScene = this.syncActiveScriptCanvasChapterContent?.({ render: true });
                    if (!syncedToActiveScene) {
                        this.renderScriptCanvasLinePreview?.();
                    }
                    this.renderScriptCanvasCastOptions?.();
                    this.setProjectSaveStatus?.('Unsaved changes. Local draft updated; use Save Project to keep it on Home.', 'warning');
                    this.scheduleDraftSessionPersist?.();
                }
            });
        });
        editor.addEventListener('dragover', (event) => {
            if (event.dataTransfer?.types?.includes('text/x-drafttotake-speaker')) {
                event.preventDefault();
            }
        });
        editor.addEventListener('drop', (event) => {
            const speakerLine = event.dataTransfer?.getData('text/x-drafttotake-speaker');
            if (!speakerLine) {
                return;
            }
            event.preventDefault();
            this.insertSpeakerLineIntoScriptCanvas(speakerLine);
            const syncedToActiveScene = this.syncActiveScriptCanvasChapterContent?.({ render: true });
            if (!syncedToActiveScene) {
                this.renderScriptCanvasLinePreview?.();
            }
            this.setProjectSaveStatus?.('Unsaved changes. Local draft updated; use Save Project to keep it on Home.', 'warning');
            this.scheduleDraftSessionPersist?.();
        });
    }

    const promptField = document.getElementById('script-canvas-user-prompt');
    if (promptField) {
        promptField.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                this.sendScriptCanvasChatMessage().catch((error) => {
                    console.error('Failed to send Script Canvas chat message from keyboard:', error);
                });
            }
        });
    }

    if (addChapterBtn) {
        addChapterBtn.addEventListener('click', () => {
            this.createScriptCanvasChapter();
        });
    }

    if (addSceneBtn) {
        addSceneBtn.addEventListener('click', () => {
            const activeChapter = this.getSelectedScriptCanvasChapter?.();
            if (activeChapter?.id) {
                this.createScriptCanvasScene(activeChapter.id);
                return;
            }
            this.createScriptCanvasChapter();
        });
    }

    if (copyBtn) {
        copyBtn.addEventListener('click', () => {
            this.copyScriptCanvasToClipboard();
        });
    }

    if (importMarkdownBtn && importMarkdownInput) {
        importMarkdownBtn.addEventListener('click', () => {
            importMarkdownInput.click();
        });
        importMarkdownInput.addEventListener('change', () => {
            const file = importMarkdownInput.files?.[0] || null;
            if (!file) {
                return;
            }
            this.importScriptCanvasMarkdownFile?.(file).catch((error) => {
                console.error('Failed to import Script Canvas Markdown:', error);
                this.showNotification?.('Error', error.message || 'Failed to import Markdown script.', 'error');
            }).finally(() => {
                importMarkdownInput.value = '';
            });
        });
    }

    if (chapterTitleInput) {
        const commitChapterTitle = (persist = false) => {
            const activeChapter = this.getSelectedScriptCanvasChapter?.();
            if (!activeChapter?.id) {
                chapterTitleInput.value = '';
                return;
            }
            const nextTitle = chapterTitleInput.value.trim();
            if (!nextTitle && !persist) {
                return;
            }
            this.renameScriptCanvasChapter?.(activeChapter.id, nextTitle, { persist });
            if (persist) {
                this.syncScriptCanvasStructureTitleInputs?.();
            }
        };

        chapterTitleInput.addEventListener('input', () => {
            commitChapterTitle(false);
        });

        chapterTitleInput.addEventListener('change', () => {
            commitChapterTitle(true);
        });

        chapterTitleInput.addEventListener('blur', () => {
            commitChapterTitle(true);
        });
    }

    if (sceneTitleInput) {
        const commitSceneTitle = (persist = false) => {
            const activeChapter = this.getSelectedScriptCanvasChapter?.();
            const activeScene = this.getSelectedScriptCanvasScene?.(activeChapter);
            if (!activeChapter?.id || !activeScene?.id) {
                sceneTitleInput.value = '';
                return;
            }
            const nextTitle = sceneTitleInput.value.trim();
            if (!nextTitle && !persist) {
                return;
            }
            this.renameScriptCanvasScene?.(activeChapter.id, activeScene.id, nextTitle, { persist });
            if (persist) {
                this.syncScriptCanvasStructureTitleInputs?.();
            }
        };

        sceneTitleInput.addEventListener('input', () => {
            commitSceneTitle(false);
        });

        sceneTitleInput.addEventListener('change', () => {
            commitSceneTitle(true);
        });

        sceneTitleInput.addEventListener('blur', () => {
            commitSceneTitle(true);
        });
    }

    if (applyRewriteBtn) {
        applyRewriteBtn.addEventListener('click', () => {
            this.applyPendingScriptCanvasRewrite();
        });
    }

    if (discardRewriteBtn) {
        discardRewriteBtn.addEventListener('click', () => {
            this.discardPendingScriptCanvasRewrite();
        });
    }

    if (openSettingsBtn) {
        openSettingsBtn.addEventListener('click', () => {
            this.openScriptCanvasSettingsModal();
        });
    }

    if (collapseChatBtn) {
        collapseChatBtn.addEventListener('click', () => {
            this.toggleScriptCanvasPanelCollapse?.('chat');
        });
    }

    if (collapseEditorBtn) {
        collapseEditorBtn.addEventListener('click', () => {
            this.toggleScriptCanvasPanelCollapse?.('editor');
        });
    }

    doubleViewButtons.forEach((button) => {
        button.addEventListener('click', () => {
            this.restoreScriptCanvasDoubleView?.();
        });
    });

    if (scriptCanvasResizer) {
        scriptCanvasResizer.addEventListener('mousedown', (event) => {
            event.preventDefault();
            this.startScriptCanvasResize?.(event.clientX);
        });

        scriptCanvasResizer.addEventListener('keydown', (event) => {
            if (event.key === 'ArrowLeft') {
                event.preventDefault();
                this.updateScriptCanvasSplit?.((Number(this.scriptCanvasState.scriptCanvasSplit) || 0.38) - 0.03, { persist: true });
            } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                this.updateScriptCanvasSplit?.((Number(this.scriptCanvasState.scriptCanvasSplit) || 0.38) + 0.03, { persist: true });
            } else if (event.key === 'Home') {
                event.preventDefault();
                this.updateScriptCanvasSplit?.(0.38, { persist: true });
            }
        });
    }

    if (cornerMenuBtn) {
        cornerMenuBtn.addEventListener('click', (event) => {
            event.preventDefault();
            this.toggleScriptCanvasCornerMenu();
        });
    }

    cornerMenuActions.forEach((button) => {
        button.addEventListener('click', (event) => {
            const action = event.currentTarget.dataset.scriptCanvasMenuAction;
            this.handleScriptCanvasCornerMenuAction?.(action);
        });
    });

    if (timelineToggleBtn) {
        timelineToggleBtn.addEventListener('click', () => {
            this.toggleScriptCanvasTimelinePanel();
        });
    }

    if (deleteTimelineBtn) {
        deleteTimelineBtn.addEventListener('click', () => {
            this.deleteSelectedTimelineProject();
        });
    }

    if (tightenTimelineBtn) {
        tightenTimelineBtn.addEventListener('click', () => {
            this.tightenScriptCanvasTimelineSpacing?.().catch((error) => {
                console.error('Failed to tighten Script Canvas timeline spacing:', error);
            });
        });
    }

    if (tightenTightBtn) {
        tightenTightBtn.addEventListener('click', () => {
            this.tightenScriptCanvasTimelineSpacing?.({ mode: 'tight' }).catch((error) => {
                console.error('Failed to tightly space Script Canvas timeline:', error);
            });
        });
    }

    if (tightenMoreBtn) {
        tightenMoreBtn.addEventListener('click', () => {
            this.tightenScriptCanvasTimelineSpacing?.({ mode: 'aggressive' }).catch((error) => {
                console.error('Failed to aggressively tighten Script Canvas timeline spacing:', error);
            });
        });
    }

    if (gapSizeInput) {
        this.syncScriptCanvasTimelineGapControl?.();
        gapSizeInput.addEventListener('input', () => {
            this.scriptCanvasState.scriptCanvasTimelineGapSeconds = this.getScriptCanvasTimelineGapControlValue?.() ?? 0.04;
            this.syncScriptCanvasTimelineGapControl?.();
        });
        gapSizeInput.addEventListener('change', () => {
            this.scriptCanvasState.scriptCanvasTimelineGapSeconds = this.getScriptCanvasTimelineGapControlValue?.() ?? 0.04;
            try {
                localStorage.setItem('indexttsScriptCanvasTimelineGapSeconds', String(this.scriptCanvasState.scriptCanvasTimelineGapSeconds));
            } catch (error) {
                console.warn('Failed to persist Script Canvas timeline gap size:', error);
            }
        });
    }

    if (applyGapSliderBtn) {
        applyGapSliderBtn.addEventListener('click', () => {
            this.applyScriptCanvasTimelineGapProfile?.('flat').catch((error) => {
                console.error('Failed to apply Script Canvas gap slider:', error);
            });
        });
    }

    if (gapPeriodBtn) {
        gapPeriodBtn.addEventListener('click', () => {
            this.applyScriptCanvasTimelineGapProfile?.('period').catch((error) => {
                console.error('Failed to apply Script Canvas period gap profile:', error);
            });
        });
    }

    if (gapCommaBtn) {
        gapCommaBtn.addEventListener('click', () => {
            this.applyScriptCanvasTimelineGapProfile?.('comma').catch((error) => {
                console.error('Failed to apply Script Canvas comma gap profile:', error);
            });
        });
    }

    if (timelineResizer) {
        timelineResizer.addEventListener('mousedown', (event) => {
            event.preventDefault();
            this.startScriptCanvasTimelineResize(event.clientY);
        });

        timelineResizer.addEventListener('keydown', (event) => {
            if (event.key === 'ArrowUp') {
                event.preventDefault();
                this.setScriptCanvasTimelineHeight((Number(this.scriptCanvasState.scriptCanvasTimelineHeight) || this.getScriptCanvasTimelineDefaultHeight?.() || 320) + 32, { persist: true });
            } else if (event.key === 'ArrowDown') {
                event.preventDefault();
                this.setScriptCanvasTimelineHeight((Number(this.scriptCanvasState.scriptCanvasTimelineHeight) || this.getScriptCanvasTimelineDefaultHeight?.() || 320) - 32, { persist: true });
            } else if (event.key === 'Home') {
                event.preventDefault();
                this.setScriptCanvasTimelineHeight(this.getScriptCanvasTimelineDefaultHeight?.() || 320, { persist: true });
            } else if (event.key === 'End') {
                event.preventDefault();
                const bounds = this.getScriptCanvasTimelineHeightBounds?.() || {};
                this.setScriptCanvasTimelineHeight(bounds.maxHeight || 720, { persist: true });
            }
        });
    }

    if (typeof this.renderScriptCanvasChatMessages === 'function') {
        this.renderScriptCanvasChatMessages();
    }
    if (typeof this.renderScriptCanvasCastOptions === 'function') {
        this.renderScriptCanvasCastOptions();
    }
    if (typeof this.renderScriptCanvasChapterList === 'function') {
        this.renderScriptCanvasChapterList();
    }
    this.setupScriptCanvasBookImportEvents?.();
    this.renderScriptCanvasBookImportPanel?.();
    if (typeof this.renderScriptCanvasPendingRewrite === 'function') {
        this.renderScriptCanvasPendingRewrite();
    }
    if (typeof this.updateScriptCanvasSelectionStatus === 'function') {
        this.updateScriptCanvasSelectionStatus();
    }
    if (typeof this.applyScriptCanvasSplit === 'function') {
        this.applyScriptCanvasSplit();
    }
    this.applyScriptCanvasPanelCollapse?.();
    this.renderScriptCanvasLinePreview?.();
    if (typeof this.applyScriptCanvasTimelineState === 'function') {
        this.applyScriptCanvasTimelineState();
    }
    if (typeof this.applyScriptCanvasCornerMenuState === 'function') {
        this.applyScriptCanvasCornerMenuState();
    }
};
