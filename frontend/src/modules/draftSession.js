// Extends IndexTTSApp from core.js. Loaded by app.js before app initialization.

IndexTTSApp.prototype.hasMeaningfulDraftSessionState = function(uiState = {}) {
    return Boolean(
        uiState?.conversationTitle?.trim?.()
        || uiState?.scriptText?.trim?.()
        || uiState?.overlapPlanText?.trim?.()
        || uiState?.parsedScript
        || uiState?.currentConversationId
        || uiState?.currentConversationData?.lines?.length
        || uiState?.scriptCanvasState?.title?.trim?.()
        || uiState?.scriptCanvasState?.scriptText?.trim?.()
        || uiState?.scriptCanvasState?.chapters?.length
        || uiState?.scriptCanvasState?.chatMessages?.length
        || uiState?.pronunciationEntries?.length
        || Object.keys(uiState?.scriptCanvasState?.brief || {}).length
    );
};

IndexTTSApp.prototype.captureDraftSessionState = function() {
    if (typeof this.buildProjectSavePayload !== 'function') {
        return null;
    }

    const uiState = this.buildProjectSavePayload();
    if (!this.hasMeaningfulDraftSessionState(uiState)) {
        return null;
    }

    return {
        version: 1,
        saved_at: new Date().toISOString(),
        projectSaveName: document.getElementById('project-save-name')?.value?.trim() || '',
        currentPage: this.layoutState.currentPage || 'home',
        currentTab: this.layoutState.currentTab || 'script-canvas',
        lastStudioTab: this.layoutState.lastStudioTab || 'script-canvas',
        uiState,
    };
};

IndexTTSApp.prototype.getStoredDraftSessionPayload = function() {
    try {
        const raw = localStorage.getItem(this.projectState.draftSessionStorageKey);
        if (!raw) {
            return null;
        }
        const payload = JSON.parse(raw);
        const uiState = payload?.uiState || {};
        if (!this.hasMeaningfulDraftSessionState(uiState)) {
            return null;
        }
        return payload;
    } catch (error) {
        console.warn('Failed to inspect saved draft session:', error);
        return null;
    }
};

IndexTTSApp.prototype.getCurrentDraftSessionPreview = function() {
    const payload = this.getStoredDraftSessionPayload?.();
    const uiState = payload?.uiState || {};
    if (!payload || !this.hasMeaningfulDraftSessionState(uiState)) {
        return null;
    }

    const canvasState = uiState.scriptCanvasState || {};
    const chapters = Array.isArray(canvasState.chapters) ? canvasState.chapters : [];
    const scenes = chapters.flatMap((chapter) => Array.isArray(chapter?.scenes) ? chapter.scenes : []);
    const firstSceneText = scenes.map((scene) => String(scene?.content || '').trim()).find(Boolean) || '';
    const scriptText = String(
        canvasState.scriptText
        || uiState.scriptText
        || firstSceneText
        || '',
    ).trim();
    const firstLine = scriptText.split(/\r?\n/).map((line) => line.trim()).find(Boolean) || '';
    const title = String(
        canvasState.title
        || uiState.conversationTitle
        || chapters.find((chapter) => String(chapter?.title || '').trim())?.title
        || 'Untitled draft',
    ).trim();
    const sceneCount = scenes.length || chapters.reduce((total, chapter) => total + (chapter?.scenes?.length || 0), 0);
    const chapterCount = chapters.length;
    const savedAt = payload.saved_at || '';
    const parts = [];
    if (chapterCount) {
        parts.push(`${chapterCount} chapter${chapterCount === 1 ? '' : 's'}`);
    }
    if (sceneCount) {
        parts.push(`${sceneCount} scene${sceneCount === 1 ? '' : 's'}`);
    }
    if (savedAt) {
        parts.push(`local draft ${this.formatSavedProjectTimestamp?.(savedAt) || new Date(savedAt).toLocaleString()}`);
    }

    return {
        title,
        savedAt,
        meta: parts.join(' | ') || 'local draft in this browser',
        excerpt: firstLine.length > 96 ? `${firstLine.slice(0, 93)}...` : firstLine,
    };
};

IndexTTSApp.prototype.persistDraftSession = function() {
    if (this.projectState.restoringDraftSession) {
        return;
    }

    try {
        const payload = this.captureDraftSessionState();
        if (!payload) {
            localStorage.removeItem(this.projectState.draftSessionStorageKey);
            this.renderSavedProjectsShelf?.();
            return;
        }

        localStorage.setItem(this.projectState.draftSessionStorageKey, JSON.stringify(payload));
        this.renderSavedProjectsShelf?.();
    } catch (error) {
        console.warn('Failed to persist draft session:', error);
    }
};

IndexTTSApp.prototype.scheduleDraftSessionPersist = function(delay = 250) {
    if (this.projectState.restoringDraftSession) {
        return;
    }

    if (this.projectState.pendingDraftSessionPersist) {
        clearTimeout(this.projectState.pendingDraftSessionPersist);
    }

    this.projectState.pendingDraftSessionPersist = window.setTimeout(() => {
        this.projectState.pendingDraftSessionPersist = null;
        this.persistDraftSession();
    }, delay);
};

IndexTTSApp.prototype.clearDraftSession = function() {
    this.projectState.draftSessionRevision += 1;

    if (this.projectState.pendingDraftSessionPersist) {
        clearTimeout(this.projectState.pendingDraftSessionPersist);
        this.projectState.pendingDraftSessionPersist = null;
    }

    try {
        localStorage.removeItem(this.projectState.draftSessionStorageKey);
        this.renderSavedProjectsShelf?.();
    } catch (error) {
        console.warn('Failed to clear draft session:', error);
    }
};

IndexTTSApp.prototype.resolveRestoredStudioTab = function(tabName, fallbackTab = 'script-canvas') {
    if (typeof this.normalizeStudioTabName === 'function') {
        return this.normalizeStudioTabName(tabName, fallbackTab);
    }

    const validTabs = ['speaker-prep', 'script-canvas', 'app-settings'];
    const normalizedFallback = validTabs.includes(fallbackTab) ? fallbackTab : 'script-canvas';
    return validTabs.includes(tabName) ? tabName : normalizedFallback;
};

IndexTTSApp.prototype.resolveRestoredPage = function(pageName, fallbackPage = 'studio') {
    const validPages = ['home', 'studio', 'cast-world', 'voices', 'sfx', 'audio-tools', 'settings'];
    return validPages.includes(pageName) ? pageName : (validPages.includes(fallbackPage) ? fallbackPage : 'studio');
};

IndexTTSApp.prototype.applyDraftSessionUiState = function(uiState = {}) {
    const saveNameInput = document.getElementById('project-save-name');

    if (saveNameInput) {
        saveNameInput.value = saveNameInput.value?.trim() || this.generateDefaultProjectSaveName();
    }

    if (typeof this.applyGenerationSettings === 'function') {
        this.applyGenerationSettings(uiState.generationSettings || {});
    }

    this.scriptCanvasState.parsedScript = uiState.parsedScript || null;
    this.scriptCanvasState.conversationScript = uiState.conversationScript || (this.scriptCanvasState.parsedScript?.lines ? this.cloneProjectState(this.scriptCanvasState.parsedScript.lines) : []);
    this.projectState.currentConversationId = uiState.currentConversationId || null;
    this.projectState.currentConversationData = uiState.currentConversationData || null;
    this.projectState.scriptAssistantSelection = this.normalizeScriptAssistantProjectSelection?.(
        uiState.scriptAssistantSelection || uiState.script_assistant_selection,
    ) || null;
    this.projectState.voiceDesignerSelection = this.normalizeVoiceDesignerProjectSelection?.(
        uiState.voiceDesignerSelection || uiState.voice_designer_selection,
    ) || null;
    this.projectState.imageGenerationSelection = this.normalizeImageGenerationSelection?.(
        uiState.imageGenerationSelection || uiState.image_generation_selection,
    ) || null;
    this.projectState.dialogueEngineSelection = this.normalizeDialogueEngineSelection?.(
        uiState.dialogueEngineSelection || uiState.dialogue_engine_selection,
    ) || null;
    if (this.pronunciationState) {
        this.pronunciationState.projectEntries = this.normalizePronunciationEntries?.(
            uiState.pronunciationEntries || [],
            'project',
        ) || [];
        this.pronunciationState.editingEntryId = '';
        this.pronunciationState.previewResult = null;
        this.renderPronunciationDictionary?.();
    }

    if (typeof this.applyScriptCanvasState === 'function') {
        this.applyScriptCanvasState(uiState.scriptCanvasState || {});
    }
    this.populateScriptAssistantModelSelect?.();
    this.refreshScriptAssistantProviderSummary?.();
    this.renderScriptAiModelManager?.();
    this.renderVoiceDesignerManager?.();
    this.renderDialogueEngineManager?.();
    this.refreshSyntheticVoiceStatus?.({ render: true, suppressNotification: true });

    if (this.scriptCanvasState.conversationScript && this.scriptCanvasState.conversationScript.length > 0) {
        if (typeof this.renderSpeakerPacingControls === 'function') {
            this.renderSpeakerPacingControls(this.scriptCanvasState.conversationScript);
        }
    } else {
        if (typeof this.renderSpeakerPacingControls === 'function') {
            this.renderSpeakerPacingControls([]);
        }
    }

    if (typeof this.refreshStudioShell === 'function') {
        this.refreshStudioShell();
    }
};

IndexTTSApp.prototype.restoreDraftSession = async function() {
    const raw = localStorage.getItem(this.projectState.draftSessionStorageKey);
    if (!raw) {
        return false;
    }
    const restoreRevision = this.projectState.draftSessionRevision;

    let payload = null;
    try {
        payload = JSON.parse(raw);
    } catch (error) {
        console.warn('Failed to parse saved draft session:', error);
        this.clearDraftSession();
        return false;
    }

    const uiState = payload?.uiState || {};
    if (!this.hasMeaningfulDraftSessionState(uiState)) {
        this.clearDraftSession();
        return false;
    }

    this.projectState.restoringDraftSession = true;
    let shouldPersistRestoredSession = false;

    try {
        if (restoreRevision !== this.projectState.draftSessionRevision || localStorage.getItem(this.projectState.draftSessionStorageKey) !== raw) {
            return false;
        }

        const saveNameInput = document.getElementById('project-save-name');
        if (saveNameInput && payload.projectSaveName) {
            saveNameInput.value = payload.projectSaveName;
        }

        this.applyDraftSessionUiState(uiState);

        const desiredTab = this.resolveRestoredStudioTab(
            (payload.currentTab && payload.currentTab !== 'app-settings'
            ? payload.currentTab
            : payload.lastStudioTab),
            'script-canvas',
        );
        const desiredPage = this.resolveRestoredPage(
            payload.currentPage,
            payload.currentTab === 'app-settings' ? 'settings' : 'studio',
        );

        if (restoreRevision !== this.projectState.draftSessionRevision || localStorage.getItem(this.projectState.draftSessionStorageKey) !== raw) {
            return false;
        }

        if (!this.layoutState.hasExplicitRoute) {
            this.layoutState.lastStudioTab = desiredTab;
            if (desiredPage === 'settings') {
                this.switchPage('settings');
            } else if (desiredPage === 'studio') {
                this.switchPage('studio', { targetTab: desiredTab });
            } else {
                this.switchPage(desiredPage);
            }
        } else if (this.layoutState.currentPage === 'studio') {
            this.switchPage('studio', { targetTab: this.layoutState.currentTab || desiredTab });
        } else {
            this.refreshStudioShell();
        }

        if (typeof this.setProjectSaveStatus === 'function') {
            this.setProjectSaveStatus('Restored the local draft from this browser session.', 'info');
        }
        shouldPersistRestoredSession = true;
        return true;
    } finally {
        this.projectState.restoringDraftSession = false;
        if (
            shouldPersistRestoredSession
            && restoreRevision === this.projectState.draftSessionRevision
            && localStorage.getItem(this.projectState.draftSessionStorageKey) === raw
        ) {
            this.scheduleDraftSessionPersist(0);
        }
    }
};
