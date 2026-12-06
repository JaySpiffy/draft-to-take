// Project save/load and restoration helpers. Loaded before app initialization.

const DRAFT_TO_TAKE_DEMO_PROJECTS = Object.freeze({
    cinematic: Object.freeze({
        id: 'cinematic',
        label: 'Cinematic Dialogue',
        title: 'Try Demo Project - The Missing Signal',
        saveName: 'try-demo-project-the-missing-signal.json',
        chapterId: 'demo-chapter-the-missing-signal',
        sceneId: 'demo-scene-signal-room',
        chapterTitle: 'Chapter 1',
        sceneTitle: 'The Missing Signal',
        creativeMode: 'script',
        tone: 'contained, tense, cinematic',
        summary: 'A short scene with dialogue, SFX, ambience, and music markers.',
        requiredVoices: Object.freeze(['Cinematic Voice A', 'Cinematic Voice B', 'Cinematic Narrator Voice']),
        nextStep: 'Step 1: assign prepared voices to Cinematic Voice A, Cinematic Voice B, and Cinematic Narrator Voice. Then place the scene on the timeline.',
        scriptText: [
            'Cinematic Voice A: Keep your voice down. The old relay is still transmitting.',
            'Cinematic Voice B: It has been dead for twenty years.',
            'Cinematic Voice A: Then why is it answering us? [[SFX: short radio burst with old static | duration=1.2]]',
            'Cinematic Narrator Voice: Rain taps the roof while a low transmitter hum fills the room. [[AMBIENCE: steady night rain on a metal roof and soft electrical hum | scene]]',
            'Cinematic Voice B: If anyone hears this, we are not alone.',
            'Cinematic Voice A: Good. That means someone can find us. [[MUSIC: restrained hopeful synth swell under tension | duration=8]]',
        ].join('\n'),
    }),
    podcast: Object.freeze({
        id: 'podcast',
        label: 'Podcast Roundtable',
        title: 'Try Demo Project - Studio Roundtable',
        saveName: 'try-demo-project-studio-roundtable.json',
        chapterId: 'demo-chapter-studio-roundtable',
        sceneId: 'demo-scene-studio-roundtable',
        chapterTitle: 'Episode 1',
        sceneTitle: 'Opening Roundtable',
        creativeMode: 'script',
        tone: 'warm, conversational, lightly funny',
        summary: 'A short podcast-style exchange with host, guest, producer, room tone, SFX, and music markers.',
        requiredVoices: Object.freeze(['Podcast Host Voice', 'Podcast Guest Voice', 'Podcast Producer Voice']),
        nextStep: 'Step 1: assign prepared voices to Podcast Host Voice, Podcast Guest Voice, and Podcast Producer Voice. Then place the scene before generating.',
        scriptText: [
            'Podcast Host Voice: Welcome back. Today we are testing whether local voices can carry a real conversation. [[AMBIENCE: quiet podcast studio room tone with faint headphones, no voices | scene]]',
            'Podcast Guest Voice: The trick is not just the voice. It is the tiny pauses that make it feel alive.',
            'Podcast Producer Voice: I am watching the levels. Keep the opening tight and give me one clean laugh. [[SFX: soft studio button click | duration=0.5]]',
            'Podcast Host Voice: That is the whole promise of Draft to Take: write the line, shape the take, keep the good one.',
            'Podcast Guest Voice: And no cloud bill waiting at the end of the episode.',
            'Podcast Host Voice: Exactly. Let us make one small scene sound finished. [[MUSIC: light podcast intro bed fading under speech | duration=6]]',
        ].join('\n'),
    }),
    audiobook: Object.freeze({
        id: 'audiobook',
        label: 'Audiobook Narration',
        title: 'Try Demo Project - The Lantern Path',
        saveName: 'try-demo-project-the-lantern-path.json',
        chapterId: 'demo-chapter-the-lantern-path',
        sceneId: 'demo-scene-the-lantern-path',
        chapterTitle: 'Chapter 1',
        sceneTitle: 'The Lantern Path',
        creativeMode: 'audiobook',
        tone: 'clear, intimate, storybook suspense',
        summary: 'A narrator-first audiobook sample with ambience, music, one SFX cue, and one quoted character line.',
        requiredVoices: Object.freeze(['Audiobook Narrator Voice', 'Audiobook Dialogue Voice']),
        nextStep: 'Step 1: assign prepared voices to Audiobook Narrator Voice and Audiobook Dialogue Voice. Then place the page and generate the narration.',
        scriptText: [
            'Audiobook Narrator Voice: The path behind the mill had no name on any village map. [[AMBIENCE: quiet woodland night with distant wind and a far stream, no voices | scene]]',
            'Audiobook Narrator Voice: By daylight it was only mud, nettles, and the smell of rain.',
            'Audiobook Narrator Voice: But after sunset, when the lanterns woke one by one, every stone seemed to remember a footstep. [[MUSIC: faint storybook suspense strings under soft wind, no vocals | duration=10]]',
            'Audiobook Dialogue Voice: If the light turns blue, do not answer it.',
            'Audiobook Narrator Voice: Thomas laughed because he thought she was teasing him. Then the first lantern flickered blue. [[SFX: single lantern glass flicker and soft flame catch | duration=1.2]]',
        ].join('\n'),
    }),
});

const DRAFT_TO_TAKE_DEMO_PROJECT = DRAFT_TO_TAKE_DEMO_PROJECTS.cinematic;

IndexTTSApp.prototype.generateDefaultProjectSaveName = function() {
    const title = document.getElementById('script-canvas-title')?.value?.trim();
    const baseName = (title || 'project')
        .replace(/[\\/*?:"<>|]+/g, '_')
        .replace(/\s+/g, '_')
        .replace(/^_+|_+$/g, '');
    return `${baseName || 'project'}.json`;
};

IndexTTSApp.prototype.normalizeProjectSaveName = function(name = '') {
    const baseName = String(name || 'project')
        .replace(/[\\/*?:"<>|]+/g, '_')
        .replace(/\s+/g, '_')
        .replace(/^_+|_+$/g, '')
        .replace(/\.json$/i, '');
    return `${baseName || 'project'}.json`;
};

IndexTTSApp.prototype.applyProjectIdentity = function(title = '', { onlyIfBlank = true } = {}) {
    const cleanedTitle = String(title || '').trim();
    if (!cleanedTitle) {
        return '';
    }

    const canvasTitleInput = document.getElementById('script-canvas-title');
    const saveNameInput = document.getElementById('project-save-name');
    const currentTitle = canvasTitleInput?.value?.trim() || '';
    const currentSaveName = saveNameInput?.value?.trim() || '';
    const hasDefaultSaveName = !currentSaveName || /^project(?:_\d+)?\.json$/i.test(currentSaveName);

    if (canvasTitleInput && (!onlyIfBlank || !currentTitle)) {
        canvasTitleInput.value = cleanedTitle;
    }

    if (saveNameInput && (!onlyIfBlank || hasDefaultSaveName)) {
        saveNameInput.value = this.normalizeProjectSaveName(cleanedTitle);
    }

    return cleanedTitle;
};

IndexTTSApp.prototype.setProjectSaveStatus = function(message, type = 'info') {
    const statusElement = document.getElementById('project-save-status');
    if (!statusElement) return;

    statusElement.textContent = message;
    statusElement.dataset.status = type;
};

IndexTTSApp.prototype.cloneProjectState = function(data) {
    if (data === null || data === undefined) {
        return data;
    }

    if (typeof structuredClone === 'function') {
        return structuredClone(data);
    }

    return JSON.parse(JSON.stringify(data));
};

IndexTTSApp.prototype.buildProjectSavePayload = function() {
    const scriptCanvasTitle = document.getElementById('script-canvas-title')?.value?.trim() || '';
    const scriptCanvasText = typeof this.getScriptCanvasCombinedText === 'function'
        ? this.getScriptCanvasCombinedText()
        : document.getElementById('script-canvas-editor')?.value || '';

    return {
        conversationTitle: scriptCanvasTitle,
        scriptText: scriptCanvasText,
        autoDetectEmotion: false,
        overlapPlanText: '',
        generationSettings: this.captureGenerationSettings(),
        parsedScript: this.scriptCanvasState.parsedScript ? this.cloneProjectState(this.scriptCanvasState.parsedScript) : null,
        conversationScript: this.scriptCanvasState.conversationScript ? this.cloneProjectState(this.scriptCanvasState.conversationScript) : [],
        currentConversationId: this.projectState.currentConversationId,
        currentConversationData: this.projectState.currentConversationData ? this.cloneProjectState(this.projectState.currentConversationData) : null,
        scriptAssistantSelection: this.getScriptAssistantProjectSelection?.(),
        voiceDesignerSelection: this.getVoiceDesignerProjectSelection?.(),
        imageGenerationSelection: this.getImageGenerationProjectSelection?.(),
        dialogueEngineSelection: this.getDialogueEngineProjectSelection?.(),
        pronunciationEntries: this.cloneProjectState(this.pronunciationState?.projectEntries || []),
        scriptCanvasState: typeof this.captureScriptCanvasState === 'function' ? this.captureScriptCanvasState() : null,
        currentTab: this.layoutState.currentTab || 'script-canvas'
    };
};

IndexTTSApp.prototype.renderSavedProjects = function(selectedSaveName = '') {
    const select = document.getElementById('saved-projects-select');
    if (!select) return;

    const selectedValue = selectedSaveName || select.value;
    select.innerHTML = '<option value="">Select a saved projectÃ¢â‚¬Â¦</option>';

    this.projectState.savedProjects.forEach(project => {
        const option = document.createElement('option');
        option.value = project.save_name;
        const savedAt = project.saved_at ? new Date(project.saved_at).toLocaleString() : 'unknown time';
        option.textContent = `${project.title || project.save_name} (${savedAt})`;
        select.appendChild(option);
    });

    if (selectedValue && this.projectState.savedProjects.some(project => project.save_name === selectedValue)) {
        select.value = selectedValue;
    }
};

IndexTTSApp.prototype.formatSavedProjectTimestamp = function(savedAt) {
    return savedAt ? new Date(savedAt).toLocaleString() : 'unknown time';
};

IndexTTSApp.prototype.createSavedProjectCard = function(project, options = {}) {
    const {
        targetTab = '',
        compact = false,
    } = options;
    const saveName = String(project?.save_name || '').trim();
    const title = String(project?.title || saveName || 'Untitled project').trim();
    const savedAt = this.formatSavedProjectTimestamp(project?.saved_at);
    const card = document.createElement('div');
    card.className = compact ? 'page-list-item saved-project-card-shell' : 'saved-project-card saved-project-card-shell';

    const openButton = document.createElement('button');
    openButton.type = 'button';
    openButton.className = compact ? 'page-list-item-main saved-project-card-main' : 'saved-project-card-main';
    openButton.dataset.loadSaveName = saveName;
    if (targetTab) {
        openButton.dataset.loadTargetTab = targetTab;
    }

    const titleElement = document.createElement('span');
    titleElement.className = compact ? 'page-list-item-title' : 'saved-project-card-title';
    titleElement.textContent = title;
    openButton.appendChild(titleElement);

    if (!compact) {
        const copyElement = document.createElement('span');
        copyElement.className = 'saved-project-card-copy';
        copyElement.textContent = saveName;
        openButton.appendChild(copyElement);
    }

    const metaElement = document.createElement('span');
    metaElement.className = compact ? 'page-list-item-copy' : 'saved-project-card-meta';
    metaElement.textContent = compact ? savedAt : savedAt;
    openButton.appendChild(metaElement);

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'saved-project-delete-btn';
    deleteButton.dataset.deleteSaveName = saveName;
    deleteButton.setAttribute('aria-label', `Delete saved project ${title}`);
    deleteButton.title = 'Delete saved project';
    deleteButton.innerHTML = '<i class="fas fa-trash"></i>';

    card.appendChild(openButton);
    card.appendChild(deleteButton);
    return card;
};

IndexTTSApp.prototype.createCurrentDraftSessionCard = function(preview = {}, options = {}) {
    const {
        targetTab = 'script-canvas',
        compact = false,
    } = options;
    const title = String(preview?.title || 'Current draft').trim();
    const savedAt = preview?.savedAt ? this.formatSavedProjectTimestamp(preview.savedAt) : 'local draft';
    const meta = String(preview?.meta || savedAt || 'local draft').trim();
    const card = document.createElement('div');
    card.className = compact
        ? 'page-list-item saved-project-card-shell current-draft-card'
        : 'saved-project-card saved-project-card-shell current-draft-card';

    const openButton = document.createElement('button');
    openButton.type = 'button';
    openButton.className = compact ? 'page-list-item-main saved-project-card-main' : 'saved-project-card-main';
    openButton.dataset.continueCurrentDraft = 'true';
    openButton.dataset.continueTargetTab = targetTab;
    openButton.setAttribute('aria-label', `Continue Current Draft: ${title}. ${meta}`);

    const titleElement = document.createElement('span');
    titleElement.className = compact ? 'page-list-item-title' : 'saved-project-card-title';
    titleElement.textContent = 'Continue Current Draft ';
    openButton.appendChild(titleElement);

    const metaElement = document.createElement('span');
    metaElement.className = compact ? 'page-list-item-copy' : 'saved-project-card-meta';
    metaElement.textContent = `${title} | ${meta}`;
    openButton.appendChild(metaElement);

    if (!compact && preview?.excerpt) {
        const excerptElement = document.createElement('span');
        excerptElement.className = 'saved-project-card-copy current-draft-card-excerpt';
        excerptElement.textContent = preview.excerpt;
        openButton.appendChild(excerptElement);
    }

    card.appendChild(openButton);
    return card;
};

IndexTTSApp.prototype.getBundledDemoProject = function(demoId = 'cinematic') {
    const requestedDemoId = String(demoId || 'cinematic').trim().toLowerCase();
    const demo = DRAFT_TO_TAKE_DEMO_PROJECTS[requestedDemoId] || DRAFT_TO_TAKE_DEMO_PROJECT;
    return this.cloneProjectState?.(demo)
        || JSON.parse(JSON.stringify(demo));
};

IndexTTSApp.prototype.hasActiveProjectContent = function() {
    return Boolean(
        document.getElementById('script-canvas-title')?.value?.trim()
        || document.getElementById('script-canvas-editor')?.value?.trim()
        || this.scriptCanvasState.parsedScript
        || this.scriptCanvasState.scriptCanvasChapters?.some((chapter) => (
            chapter?.scenes?.some((scene) => String(scene?.content || '').trim())
        ))
    );
};

IndexTTSApp.prototype.openBundledDemoProject = async function(options = {}) {
    const demo = this.getBundledDemoProject(options.demoId || options.id || 'cinematic');
    const shouldConfirm = options.confirm !== false && this.hasActiveProjectContent?.();

    if (shouldConfirm) {
        const shouldOpen = window.confirm(
            'Open the bundled demo project? This clears the current draft on the page. Saved projects will stay available.'
        );
        if (!shouldOpen) {
            return false;
        }
    }

    if (typeof this.clearDraftSession === 'function') {
        this.clearDraftSession();
    }

    const creativeMode = this.normalizeScriptCanvasCreativeMode?.(demo.creativeMode) || 'script';
    this.resetActiveProjectUi?.({ targetTab: 'script-canvas', creativeMode });
    const saveNameInput = document.getElementById('project-save-name');
    if (saveNameInput) {
        saveNameInput.value = demo.saveName;
    }

    this.applyScriptCanvasState?.({
        creativeMode,
        title: demo.title,
        scriptText: demo.scriptText,
        tone: demo.tone,
        generationPreset: 'balanced',
        chatMessages: [{
            role: 'assistant',
            content: `Demo loaded. ${demo.nextStep || 'Match the voices, then place the scene on the timeline.'}`,
        }],
        chapters: [{
            id: demo.chapterId,
            title: demo.chapterTitle,
            selectedSceneId: demo.sceneId,
            scenes: [{
                id: demo.sceneId,
                title: demo.sceneTitle,
                content: demo.scriptText,
                summary: demo.summary || '',
                autoDetectedEmotionWeight: this.getScriptCanvasAutoDetectedEmotionWeightDefault?.() ?? 0.7,
                timelineProjectId: null,
                detectedEmotions: [],
                timelineSyncState: null,
            }],
        }],
        selectedChapterId: demo.chapterId,
        selectedSceneId: demo.sceneId,
    });

    if (saveNameInput) {
        saveNameInput.value = demo.saveName;
    }
    this.setProjectSaveStatus?.('Demo project loaded. Use Save Project when you want it on Home.', 'success');
    this.switchPage?.('studio', { targetTab: 'script-canvas' });
    this.setStudioToolMode?.('voices');
    this.refreshStudioShell?.();
    this.scheduleDraftSessionPersist?.(0);
    const requiredVoices = Array.isArray(demo.requiredVoices) ? demo.requiredVoices.join(', ') : '';
    this.showNotification?.(
        'Demo project ready',
        options.openVoiceWorkbench && requiredVoices
            ? `${demo.label || 'Demo'} is open. Pick prepared voices for: ${requiredVoices}.`
            : requiredVoices
            ? `${demo.label || 'Demo'} is open. Assign prepared voices to: ${requiredVoices}.`
            : `${demo.label || 'Demo'} is open in Script Canvas.`,
        'success',
    );

    if (options.openVoiceWorkbench) {
        const firstRole = Array.isArray(demo.requiredVoices) ? demo.requiredVoices[0] : '';
        const openWorkbench = () => {
            if (typeof this.openScriptCanvasVoiceAssignmentModal === 'function') {
                this.openScriptCanvasVoiceAssignmentModal(firstRole);
            }
        };
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(openWorkbench);
        } else {
            setTimeout(openWorkbench, 0);
        }
    }

    return true;
};

IndexTTSApp.prototype.renderSavedProjectsShelf = function() {
    const grid = document.getElementById('saved-projects-grid');
    const preview = document.getElementById('home-projects-preview');
    const studioPreview = document.getElementById('studio-projects-preview');
    const projects = Array.isArray(this.projectState.savedProjects) ? this.projectState.savedProjects : [];
    const currentDraftPreview = this.getCurrentDraftSessionPreview?.() || null;

    if (grid) {
        grid.innerHTML = '';
        if (!projects.length && !currentDraftPreview) {
            grid.innerHTML = `
                <div class="empty-state">
                    <i class="fas fa-folder-open"></i>
                    <p>No saved projects yet.</p>
                    <p class="empty-state-detail">Start a blank Script Canvas project, import Markdown, or upload a book in Audiobook mode.</p>
                </div>
            `;
        } else {
            if (currentDraftPreview) {
                grid.appendChild(this.createCurrentDraftSessionCard(currentDraftPreview));
            }
            projects.slice(0, 8).forEach((project) => {
                grid.appendChild(this.createSavedProjectCard(project));
            });
        }
    }

    if (preview) {
        preview.innerHTML = '';
        if (!projects.length && !currentDraftPreview) {
            preview.innerHTML = `
                <div class="empty-state compact-empty-state">
                    <i class="fas fa-folder-open"></i>
                    <p>No saved projects yet.</p>
                    <p class="empty-state-detail">Open Studio to start your first scene.</p>
                </div>
            `;
        } else {
            if (currentDraftPreview) {
                preview.appendChild(this.createCurrentDraftSessionCard(currentDraftPreview, { compact: true }));
            }
            projects.slice(0, currentDraftPreview ? 3 : 4).forEach((project) => {
                preview.appendChild(this.createSavedProjectCard(project, { compact: true }));
            });
        }
    }

    if (studioPreview) {
        studioPreview.innerHTML = '';
        if (!projects.length && !currentDraftPreview) {
            studioPreview.innerHTML = `
                <div class="empty-state">
                    <i class="fas fa-folder-open"></i>
                    <p>No saved projects yet.</p>
                    <p class="empty-state-detail">Use New Blank Project for a clean canvas, then save once the draft has a name.</p>
                </div>
            `;
        } else {
            if (currentDraftPreview) {
                studioPreview.appendChild(this.createCurrentDraftSessionCard(currentDraftPreview, { targetTab: 'script-canvas' }));
            }
            projects.slice(0, currentDraftPreview ? 5 : 6).forEach((project) => {
                studioPreview.appendChild(this.createSavedProjectCard(project, { targetTab: 'script-canvas' }));
            });
        }
    }
};

IndexTTSApp.prototype.refreshSavedProjects = async function(options = {}) {
    const {
        suppressErrorNotification = false,
        suppressErrorLog = false,
        suppressStatusUpdate = false,
    } = options;

    try {
        const response = await this.apiRequest('/conversation/projects', {
            suppressErrorNotification,
            suppressErrorLog,
        });
        this.projectState.savedProjects = response.details?.projects || [];
        this.renderSavedProjects();
        if (typeof this.renderSavedProjectsShelf === 'function') {
            this.renderSavedProjectsShelf();
        }

        const saveNameInput = document.getElementById('project-save-name');
        if (saveNameInput && !saveNameInput.value.trim()) {
            saveNameInput.value = this.generateDefaultProjectSaveName();
        }

        if (typeof this.refreshStudioShell === 'function') {
            this.refreshStudioShell();
        }
    } catch (error) {
        if (this.isSilentBackgroundError?.(error)) {
            return;
        }
        console.error('Failed to refresh saved projects:', error);
        if (!suppressStatusUpdate) {
            this.setProjectSaveStatus(`Failed to refresh saved projects: ${error.message}`, 'error');
        }
    }
};

IndexTTSApp.prototype.saveCurrentProject = async function() {
    try {
        const saveNameInput = document.getElementById('project-save-name');
        const saveName = saveNameInput?.value?.trim() || this.generateDefaultProjectSaveName();
        this.setProjectSaveStatus('Saving project...', 'info');

        const response = await this.apiRequest('/conversation/projects/save', {
            method: 'POST',
            body: JSON.stringify({
                save_name: saveName,
                project_data: this.buildProjectSavePayload()
            })
        });

        if (saveNameInput) {
            saveNameInput.value = response.details?.save_name || saveName;
        }

        await this.refreshSavedProjects();
        this.renderSavedProjects(response.details?.save_name || saveName);
        this.setProjectSaveStatus(`Saved project to ${response.details?.save_name || saveName}`, 'success');
        this.showNotification('Success', 'Project saved successfully', 'success');
        if (typeof this.refreshStudioShell === 'function') {
            this.refreshStudioShell();
        }
        if (typeof this.scheduleDraftSessionPersist === 'function') {
            this.scheduleDraftSessionPersist();
        }
    } catch (error) {
        console.error('Failed to save project:', error);
        this.setProjectSaveStatus(`Failed to save project: ${error.message}`, 'error');
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.autosaveCurrentProject = async function(options = {}) {
    const {
        title = '',
        reason = 'Autosaved project',
        onlySetTitleIfBlank = true,
    } = options;

    try {
        if (title) {
            this.applyProjectIdentity?.(title, { onlyIfBlank: onlySetTitleIfBlank });
        }

        const saveNameInput = document.getElementById('project-save-name');
        const saveName = saveNameInput?.value?.trim() || this.generateDefaultProjectSaveName();
        const response = await this.apiRequest('/conversation/projects/save', {
            method: 'POST',
            body: JSON.stringify({
                save_name: saveName,
                project_data: this.buildProjectSavePayload(),
            }),
            suppressErrorNotification: true,
        });

        const resolvedSaveName = response.details?.save_name || saveName;
        if (saveNameInput) {
            saveNameInput.value = resolvedSaveName;
        }

        await this.refreshSavedProjects({
            suppressErrorNotification: true,
            suppressErrorLog: true,
            suppressStatusUpdate: true,
        });
        this.renderSavedProjects?.(resolvedSaveName);
        this.setProjectSaveStatus?.(`${reason}: ${resolvedSaveName}`, 'success');
        this.scheduleDraftSessionPersist?.(0);
        return resolvedSaveName;
    } catch (error) {
        console.warn('Project autosave failed:', error);
        this.setProjectSaveStatus?.(`Autosave failed: ${error.message}`, 'warning');
        return null;
    }
};

IndexTTSApp.prototype.restoreProjectState = async function(loadDetails) {
    const projectData = loadDetails?.project_data || {};
    const uiState = projectData.ui_state || {};

    const saveNameInput = document.getElementById('project-save-name');

    if (saveNameInput && loadDetails?.save_name) saveNameInput.value = loadDetails.save_name;

    this.applyGenerationSettings(uiState.generationSettings || {});

    this.scriptCanvasState.parsedScript = uiState.parsedScript || null;
    this.scriptCanvasState.conversationScript = uiState.conversationScript || (this.scriptCanvasState.parsedScript?.lines ? this.cloneProjectState(this.scriptCanvasState.parsedScript.lines) : []);
    this.projectState.currentConversationId = loadDetails?.restored_conversation_id || uiState.currentConversationId || null;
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
        this.applyScriptCanvasState(uiState.scriptCanvasState || {
            title: uiState.conversationTitle || '',
            scriptText: uiState.scriptText || '',
        });
    }

    if (this.scriptCanvasState.conversationScript && this.scriptCanvasState.conversationScript.length > 0) {
        this.renderSpeakerPacingControls(this.scriptCanvasState.conversationScript);
    } else {
        this.renderSpeakerPacingControls([]);
    }
    this.populateScriptAssistantModelSelect?.();
    this.refreshScriptAssistantProviderSummary?.();
    this.renderScriptAiModelManager?.();
    this.renderVoiceDesignerManager?.();
    this.renderDialogueEngineManager?.();
    this.refreshSyntheticVoiceStatus?.({ render: true, suppressNotification: true });

    const targetTab = this.resolveRestoredStudioTab(
        uiState.currentTab || 'script-canvas',
        'script-canvas',
    );
    this.switchTab(targetTab);
    if (typeof this.refreshStudioShell === 'function') {
        this.refreshStudioShell();
    }
    if (typeof this.persistDraftSession === 'function') {
        this.persistDraftSession();
    } else if (typeof this.scheduleDraftSessionPersist === 'function') {
        this.scheduleDraftSessionPersist(0);
    }
};

IndexTTSApp.prototype.loadSelectedProject = async function() {
    const select = document.getElementById('saved-projects-select');
    const saveName = select?.value;

    if (!saveName) {
        this.showNotification('Error', 'Please select a saved project', 'error');
        return;
    }

    await this.loadProjectBySaveName(saveName);
};

IndexTTSApp.prototype.loadProjectBySaveName = async function(saveName) {
    const normalizedSaveName = String(saveName || '').trim();

    if (!normalizedSaveName) {
        this.showNotification('Error', 'Please select a saved project', 'error');
        return;
    }

    try {
        const response = await this.apiRequest(`/conversation/projects/${encodeURIComponent(normalizedSaveName)}`);
        await this.restoreProjectState({
            ...(response.details || {}),
            save_name: response.details?.save_name || normalizedSaveName,
        });
        this.setProjectSaveStatus(`Loaded project from ${response.details?.save_name || normalizedSaveName}`, 'success');
        this.showNotification('Success', 'Project loaded successfully', 'success');
        if (typeof this.refreshStudioShell === 'function') {
            this.refreshStudioShell();
        }
    } catch (error) {
        console.error('Failed to load project:', error);
        this.setProjectSaveStatus(`Failed to load project: ${error.message}`, 'error');
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.deleteProjectBySaveName = async function(saveName) {
    const normalizedSaveName = String(saveName || '').trim();

    if (!normalizedSaveName) {
        this.showNotification('Error', 'Please select a saved project', 'error');
        return false;
    }

    if (!window.confirm(`Delete saved project "${normalizedSaveName}"? This cannot be undone.`)) {
        return false;
    }

    try {
        await this.apiRequest(`/conversation/projects/${encodeURIComponent(normalizedSaveName)}`, {
            method: 'DELETE',
        });
        const select = document.getElementById('saved-projects-select');
        if (select?.value === normalizedSaveName) {
            select.value = '';
        }
        await this.refreshSavedProjects();
        this.setProjectSaveStatus(`Deleted project ${normalizedSaveName}`, 'success');
        this.showNotification('Success', 'Project deleted successfully', 'success');
        return true;
    } catch (error) {
        console.error('Failed to delete project:', error);
        this.setProjectSaveStatus(`Failed to delete project: ${error.message}`, 'error');
        this.showNotification('Error', error.message, 'error');
        return false;
    }
};

IndexTTSApp.prototype.deleteSelectedProject = async function() {
    const select = document.getElementById('saved-projects-select');
    const saveName = select?.value;

    await this.deleteProjectBySaveName(saveName);
};

IndexTTSApp.prototype.resetActiveProjectUi = function(options = {}) {
    const targetTab = options.targetTab || 'script-canvas';
    const requestedCreativeMode = Object.prototype.hasOwnProperty.call(options, 'creativeMode')
        ? options.creativeMode
        : 'script';
    const creativeMode = this.normalizeScriptCanvasCreativeMode?.(requestedCreativeMode) || 'script';
    if (this.projectState.generationInterval) {
        clearInterval(this.projectState.generationInterval);
        this.projectState.generationInterval = null;
    }

    if (this.projectState.regenerationInterval) {
        clearInterval(this.projectState.regenerationInterval);
        this.projectState.regenerationInterval = null;
    }

    this.scriptCanvasState.parsedScript = null;
    this.scriptCanvasState.conversationScript = [];
    this.projectState.currentConversationId = null;
    this.projectState.currentConversationData = null;
    this.projectState.loadedScriptPack = null;
    this.projectState.scriptAssistantSelection = null;
    this.projectState.voiceDesignerSelection = null;
    this.projectState.imageGenerationSelection = null;
    this.projectState.dialogueEngineSelection = null;
    this.populateScriptAssistantModelSelect?.();
    this.refreshScriptAssistantProviderSummary?.();
    this.renderScriptAiModelManager?.();
    this.renderVoiceDesignerManager?.();
    this.renderVisualManager?.();
    this.renderDialogueEngineManager?.();
    this.refreshSyntheticVoiceStatus?.({ render: true, suppressNotification: true });
    this.scriptCanvasState.scriptCanvasChatMessages = [];
    this.scriptCanvasState.scriptCanvasBrief = {};
    this.scriptCanvasState.scriptCanvasBriefQuestion = null;
    this.scriptCanvasState.scriptCanvasPendingRewrite = null;
    this.scriptCanvasState.scriptCanvasSelectedCast = [];
    this.scriptCanvasState.scriptCanvasVoiceAssignments = {};
    this.scriptCanvasState.scriptCanvasPendingVoiceAssignmentLabel = '';
    this.scriptCanvasState.scriptCanvasProposedCharacterProfiles = [];
    this.scriptCanvasState.scriptCanvasEpisodeOutline = null;
    this.scriptCanvasState.scriptCanvasBookImportState = {};
    this.scriptCanvasState.scriptCanvasChapters = [];
    this.scriptCanvasState.selectedScriptCanvasChapterId = null;
    this.scriptCanvasState.selectedScriptCanvasSceneId = null;
    this.setScriptCanvasCreativeMode?.(creativeMode, { render: false, persist: true });

    const saveNameInput = document.getElementById('project-save-name');
    const savedProjectsSelect = document.getElementById('saved-projects-select');
    const audioPlayerModal = document.getElementById('audio-player-modal');
    const scriptCanvasTitleInput = document.getElementById('script-canvas-title');
    const scriptCanvasChapterTitleInput = document.getElementById('script-canvas-chapter-title');
    const scriptCanvasEditor = document.getElementById('script-canvas-editor');
    const scriptCanvasPrompt = document.getElementById('script-canvas-user-prompt');
    const scriptCanvasUseCase = document.getElementById('script-canvas-use-case');
    const scriptCanvasTone = document.getElementById('script-canvas-tone');
    const scriptCanvasTargetLength = document.getElementById('script-canvas-target-length');
    const scriptCanvasBookFile = document.getElementById('script-canvas-book-file');
    const scriptCanvasBookSource = document.getElementById('script-canvas-book-source');
    const scriptCanvasBookImportMode = document.getElementById('script-canvas-book-import-mode');
    const scriptCanvasBookTargetWords = document.getElementById('script-canvas-book-target-words');
    const scriptCanvasBookNarrator = document.getElementById('script-canvas-book-narrator');

    if (saveNameInput) saveNameInput.value = 'project.json';
    if (savedProjectsSelect) savedProjectsSelect.value = '';
    if (scriptCanvasTitleInput) scriptCanvasTitleInput.value = '';
    if (scriptCanvasChapterTitleInput) scriptCanvasChapterTitleInput.value = '';
    if (scriptCanvasEditor) scriptCanvasEditor.value = '';
    if (scriptCanvasPrompt) scriptCanvasPrompt.value = '';
    if (scriptCanvasUseCase) scriptCanvasUseCase.value = 'podcast';
    if (scriptCanvasTone) scriptCanvasTone.value = '';
    if (scriptCanvasTargetLength) scriptCanvasTargetLength.value = '';
    if (scriptCanvasBookFile) scriptCanvasBookFile.value = '';
    if (scriptCanvasBookSource) scriptCanvasBookSource.value = '';
    if (scriptCanvasBookImportMode) scriptCanvasBookImportMode.value = 'preserve';
    if (scriptCanvasBookTargetWords) scriptCanvasBookTargetWords.value = '650';
    if (scriptCanvasBookNarrator) scriptCanvasBookNarrator.value = 'Narrator';

    this.layoutState.studioToolMode = 'chapters';
    this.layoutState.studioToolPanelCollapsed = false;

    this.applyGenerationSettings(this.getDefaultGenerationSettings());
    this.renderSpeakerPacingControls([]);
    this.projectState.lastConcatenationPlanApplied = false;

    if (audioPlayerModal) {
        audioPlayerModal.classList.remove('show');
    }

    this.applyScriptCanvasCreativeModeUi?.();

    if (this.customMediaPlayer?.stop) {
        try {
            this.customMediaPlayer.stop();
        } catch (error) {
            console.warn('Failed to stop media player during project reset:', error);
        }
    }

    if (typeof this.renderScriptCanvasChatMessages === 'function') {
        this.renderScriptCanvasChatMessages();
    }
    if (typeof this.renderScriptCanvasPendingRewrite === 'function') {
        this.renderScriptCanvasPendingRewrite();
    }
    if (typeof this.renderScriptCanvasCastOptions === 'function') {
        this.renderScriptCanvasCastOptions();
    }
    if (typeof this.renderScriptCanvasChapterList === 'function') {
        this.renderScriptCanvasChapterList();
    }
    if (typeof this.updateScriptCanvasSelectionStatus === 'function') {
        this.updateScriptCanvasSelectionStatus();
    }
    if (typeof this.renderScriptCanvasLinePreview === 'function') {
        this.renderScriptCanvasLinePreview();
    }
    if (typeof this.clearActiveTimelineProjectState === 'function') {
        this.clearActiveTimelineProjectState({ render: true });
    } else if (typeof this.renderScriptCanvasTimelineSummary === 'function') {
        this.renderScriptCanvasTimelineSummary();
    }

    this.switchTab(targetTab);
    this.setProjectSaveStatus('New project ready. Enter a script or load a saved project.', 'info');
    if (typeof this.refreshStudioShell === 'function') {
        this.refreshStudioShell();
    }
};

IndexTTSApp.prototype.startNewProject = function(options = {}) {
    const targetTab = options.targetTab || 'script-canvas';
    const hasProjectState = this.hasActiveProjectContent?.();

    if (hasProjectState) {
        const shouldReset = window.confirm(
            'Start a new project? This clears the current script, loaded timeline, and selections from the page. Saved projects will stay available.'
        );

        if (!shouldReset) {
            return false;
        }
    }

    if (typeof this.clearDraftSession === 'function') {
        this.clearDraftSession();
    }
    const resetOptions = { targetTab };
    if (Object.prototype.hasOwnProperty.call(options, 'creativeMode')) {
        resetOptions.creativeMode = options.creativeMode;
    }
    this.resetActiveProjectUi(resetOptions);
    if (typeof this.clearDraftSession === 'function') {
        this.clearDraftSession();
    }
    this.showNotification('Success', 'Started a new project', 'success');
    return true;
};
