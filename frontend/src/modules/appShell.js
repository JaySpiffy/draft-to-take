// Extends IndexTTSApp from core.js. Loaded by app.js before app initialization.

IndexTTSApp.prototype.getWorkspaceMeta = function(tabName) {
    if (tabName === 'script-canvas' && typeof this.getScriptCanvasCreativeModeDescriptor === 'function') {
        const descriptor = this.getScriptCanvasCreativeModeDescriptor();
        return {
            eyebrow: descriptor.eyebrow,
            title: descriptor.title,
            subtitle: descriptor.subtitle,
        };
    }

    const metadata = {
        'speaker-prep': {
            eyebrow: 'Voice Library',
            title: 'Speaker Prep',
            subtitle: 'Prepare source clips, diagnose them quickly, and promote clean speaker files.',
        },
        'script-canvas': {
            eyebrow: 'Script Canvas',
            title: 'Script Canvas',
            subtitle: 'Draft scenes with AI, then rewrite only the selected lines.',
        },
        'app-settings': {
            eyebrow: 'Settings',
            title: 'App Settings',
            subtitle: 'Connect the local analysis model for emotion detection and optional advanced writing help.',
        },
    };

    return metadata[tabName] || metadata['script-canvas'];
};

IndexTTSApp.prototype.normalizeStudioTabName = function(tabName, fallbackTab = 'script-canvas') {
    const visibleTabs = ['speaker-prep', 'script-canvas', 'app-settings'];
    const legacyTabs = ['conversation-workflow', 'conversation-results', 'timeline-editor'];
    const normalizedFallback = visibleTabs.includes(fallbackTab) ? fallbackTab : 'script-canvas';

    if (legacyTabs.includes(tabName)) {
        return 'script-canvas';
    }

    return visibleTabs.includes(tabName) ? tabName : normalizedFallback;
};

IndexTTSApp.prototype.getPageMeta = function(pageName = this.layoutState.currentPage) {
    const pageMetadata = {
        home: {
            eyebrow: 'Workspace',
            title: 'Build scenes, not just clips',
            subtitle: 'Jump into a focused page, then use local tools without dragging every option into the same sidebar.',
        },
        studio: {
            eyebrow: 'Studio',
            title: 'Choose a writing flow, then open Script Canvas',
            subtitle: 'Start a script, audiobook, or speech flow, reopen saved work, or jump back into the draft already waiting here.',
        },
        'cast-world': {
            eyebrow: 'Production Bible',
            title: 'Keep the cast and world consistent',
            subtitle: 'Define reusable visual identities, approve trusted references, and cast readable script roles for the active production.',
        },
        voices: {
            eyebrow: 'Voice Studio',
            title: 'Create reusable voices for Script Canvas',
            subtitle: 'Make and manage prepared voice assets, then assign them to readable Script Canvas roles.',
        },
        sfx: {
            eyebrow: 'SFX Studio',
            title: 'Create SFX, ambience, and music cues for Script Canvas',
            subtitle: 'Import and manage reusable sound assets, audition them, then place approved cues on separate timeline lanes.',
        },
        'audio-tools': {
            eyebrow: 'Transcribe & Audio Tools',
            title: 'Transcribe speech to script or convert audio locally',
            subtitle: 'Turn recorded audio or video into an editable Script Canvas draft, or batch convert and normalize local audio.',
        },
        settings: this.getWorkspaceMeta('app-settings'),
    };

    if (pageName === 'studio' && this.layoutState.studioViewMode === 'editor') {
        return this.getWorkspaceMeta(this.layoutState.currentTab);
    }

    return pageMetadata[pageName] || pageMetadata.home;
};

IndexTTSApp.prototype.getStudioSessionLabel = function() {
    const conversationTitle = document.getElementById('conversation-title')?.value?.trim();
    const scriptCanvasTitle = document.getElementById('script-canvas-title')?.value?.trim();
    const saveName = document.getElementById('project-save-name')?.value?.trim();

    if (conversationTitle) {
        return conversationTitle;
    }

    if (scriptCanvasTitle) {
        return scriptCanvasTitle;
    }

    if (this.projectState.currentConversationId) {
        return `Conversation ${this.projectState.currentConversationId.substring(0, 8)}`;
    }

    if (saveName && saveName !== 'project.json') {
        return saveName;
    }

    if (document.getElementById('conversation-script')?.value?.trim()) {
        return 'Draft In Progress';
    }

    if (document.getElementById('script-canvas-editor')?.value?.trim()) {
        return 'Canvas Draft In Progress';
    }

    return 'New Session';
};

IndexTTSApp.prototype.getActivePagePaneId = function(pageName = this.layoutState.currentPage) {
    if (pageName === 'settings') {
        return null;
    }

    if (pageName === 'studio') {
        return this.layoutState.studioViewMode === 'editor' ? null : 'studio-page';
    }

    return `${pageName}-page`;
};

IndexTTSApp.prototype.activatePagePane = function(pageName = this.layoutState.currentPage) {
    const activePaneId = this.getActivePagePaneId(pageName);
    const tabContent = document.querySelector('.tab-content');

    document.querySelectorAll('.page-pane').forEach((pane) => {
        pane.classList.toggle('active', pane.id === activePaneId);
    });

    if (tabContent) {
        const showTabContent = pageName === 'settings' || (pageName === 'studio' && this.layoutState.studioViewMode === 'editor');
        tabContent.classList.toggle('page-active', showTabContent);
        tabContent.style.display = showTabContent ? '' : 'none';
    }
};

IndexTTSApp.prototype.getWorkspaceCollectionCounts = function() {
    const sfxCount = Array.isArray(this.sfxState?.sfxAssets) ? this.sfxState.sfxAssets.length : 0;
    const ambienceCount = Array.isArray(this.sfxState?.ambienceAssets) ? this.sfxState.ambienceAssets.length : 0;
    const musicCount = Array.isArray(this.sfxState?.musicAssets) ? this.sfxState.musicAssets.length : 0;
    return {
        voiceCount: Array.isArray(this.voiceLibraryState?.speakers) ? this.voiceLibraryState.speakers.length : 0,
        characterCount: Array.isArray(this.voiceLibraryState?.characterProfiles) ? this.voiceLibraryState.characterProfiles.length : 0,
        projectCount: Array.isArray(this.projectState?.savedProjects) ? this.projectState.savedProjects.length : 0,
        sceneCount: Array.isArray(this.scriptCanvasState?.scriptCanvasChapters)
            ? this.scriptCanvasState.scriptCanvasChapters.reduce(
                (total, chapter) => total + (Array.isArray(chapter.scenes) ? chapter.scenes.length : 0),
                0,
            )
            : 0,
        sfxCount,
        ambienceCount,
        musicCount,
        soundCount: sfxCount + ambienceCount + musicCount,
        productionElementCount: Array.isArray(this.productionStudioState?.productionStudio?.elements)
            ? this.productionStudioState.productionStudio.elements.length
            : 0,
    };
};

IndexTTSApp.prototype.refreshWorkspaceSummaryCounts = function() {
    const counts = this.getWorkspaceCollectionCounts();
    const pluralize = (count, singular, plural) => `${count} ${count === 1 ? singular : plural}`;
    const voiceLoading = Boolean(this.voiceLibraryState?.speakersLoading);
    const soundLoading = Boolean(this.sfxState?.sfxAssetsLoading);
    const voicesStat = document.getElementById('workspace-stat-voices');
    const projectsStat = document.getElementById('workspace-stat-projects');
    const scenesStat = document.getElementById('workspace-stat-scenes');
    const sidebarVoicesBadge = document.getElementById('sidebar-voices-badge');
    const sidebarProjectsBadge = document.getElementById('sidebar-projects-badge');
    const workspaceSessionPill = document.getElementById('workspace-session-pill');

    if (voicesStat) voicesStat.textContent = voiceLoading ? '...' : String(counts.voiceCount);
    if (projectsStat) projectsStat.textContent = String(counts.projectCount);
    if (scenesStat) scenesStat.textContent = String(counts.sceneCount);
    if (sidebarVoicesBadge) {
        sidebarVoicesBadge.textContent = voiceLoading
            ? 'Loading voices...'
            : pluralize(counts.voiceCount, 'Voice Ready', 'Voices Ready');
    }
    if (sidebarProjectsBadge) {
        sidebarProjectsBadge.textContent = pluralize(counts.projectCount, 'Saved Project', 'Saved Projects');
    }

    if (workspaceSessionPill && this.layoutState.currentPage === 'voices') {
        workspaceSessionPill.textContent = voiceLoading
            ? 'Loading Voices...'
            : pluralize(counts.voiceCount, 'Voice Ready', 'Voices Ready');
    }
    if (workspaceSessionPill && this.layoutState.currentPage === 'sfx') {
        workspaceSessionPill.textContent = soundLoading
            ? 'Loading Sound Assets...'
            : pluralize(counts.soundCount, 'Sound Asset', 'Sound Assets');
    }
    const onboardingDisclosure = document.getElementById('home-onboarding-disclosure');
    if (onboardingDisclosure && onboardingDisclosure.dataset.userToggled !== 'true') {
        const hasReturningAssets = counts.voiceCount > 0 || counts.projectCount > 0;
        onboardingDisclosure.open = !hasReturningAssets;
        if (!onboardingDisclosure.dataset.toggleListenerBound) {
            onboardingDisclosure.dataset.toggleListenerBound = 'true';
            onboardingDisclosure.addEventListener('toggle', () => {
                onboardingDisclosure.dataset.userToggled = 'true';
            });
        }
    }

    return counts;
};

IndexTTSApp.prototype.refreshStudioShell = function() {
    const workspaceMeta = this.getPageMeta(this.layoutState.currentPage);
    const counts = this.getWorkspaceCollectionCounts();
    const { voiceCount, characterCount, projectCount, sceneCount } = counts;
    const pluralize = (count, singular, plural) => `${count} ${count === 1 ? singular : plural}`;

    const workspaceEyebrow = document.getElementById('workspace-eyebrow');
    const workspaceTitle = document.getElementById('workspace-title');
    const workspaceDescription = document.getElementById('workspace-description');
    const workspaceSessionPill = document.getElementById('workspace-session-pill');

    if (workspaceEyebrow) workspaceEyebrow.textContent = workspaceMeta.eyebrow;
    if (workspaceTitle) workspaceTitle.textContent = workspaceMeta.title;
    if (workspaceDescription) workspaceDescription.textContent = workspaceMeta.subtitle;
    if (workspaceSessionPill) {
        if (this.layoutState.currentPage === 'settings' || (this.layoutState.currentPage === 'studio' && this.layoutState.studioViewMode === 'editor')) {
            workspaceSessionPill.textContent = this.getStudioSessionLabel();
        } else if (this.layoutState.currentPage === 'studio') {
            workspaceSessionPill.textContent = pluralize(projectCount, 'Saved Project', 'Saved Projects');
        } else if (this.layoutState.currentPage === 'cast-world') {
            workspaceSessionPill.textContent = this.timelineState?.currentTimelineProjectId
                ? pluralize(counts.productionElementCount, 'Production Element', 'Production Elements')
                : 'No Active Project';
        } else if (this.layoutState.currentPage === 'characters') {
            workspaceSessionPill.textContent = pluralize(characterCount, 'Character Saved', 'Characters Saved');
        } else if (this.layoutState.currentPage === 'voices') {
            workspaceSessionPill.textContent = this.voiceLibraryState?.speakersLoading
                ? 'Loading Voices...'
                : pluralize(voiceCount, 'Voice Ready', 'Voices Ready');
        } else if (this.layoutState.currentPage === 'sfx') {
            workspaceSessionPill.textContent = this.sfxState?.sfxAssetsLoading
                ? 'Loading Sound Assets...'
                : pluralize(counts.soundCount, 'Sound Asset', 'Sound Assets');
        } else if (this.layoutState.currentPage === 'audio-tools') {
            const convertedCount = Array.isArray(this.audioToolsState?.audioToolResults)
                ? this.audioToolsState.audioToolResults.length
                : 0;
            workspaceSessionPill.textContent = convertedCount
                ? pluralize(convertedCount, 'Converted File', 'Converted Files')
                : 'Local Converter';
        } else {
            workspaceSessionPill.textContent = `${pluralize(projectCount, 'Project', 'Projects')} Saved`;
        }
    }

    const voicesStat = document.getElementById('workspace-stat-voices');
    const projectsStat = document.getElementById('workspace-stat-projects');
    const scenesStat = document.getElementById('workspace-stat-scenes');
    const sidebarVoicesBadge = document.getElementById('sidebar-voices-badge');
    const sidebarProjectsBadge = document.getElementById('sidebar-projects-badge');

    if (voicesStat) voicesStat.textContent = this.voiceLibraryState?.speakersLoading ? '...' : String(voiceCount);
    if (projectsStat) projectsStat.textContent = String(projectCount);
    if (scenesStat) scenesStat.textContent = String(sceneCount);
    if (sidebarVoicesBadge) {
        sidebarVoicesBadge.textContent = this.voiceLibraryState?.speakersLoading
            ? 'Loading voices...'
            : pluralize(voiceCount, 'Voice Ready', 'Voices Ready');
    }
    if (sidebarProjectsBadge) sidebarProjectsBadge.textContent = pluralize(projectCount, 'Saved Project', 'Saved Projects');
    this.refreshWorkspaceSummaryCounts();

    document.querySelectorAll('.page-nav-button').forEach((button) => {
        const isActive = button.dataset.page === this.layoutState.currentPage;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-current', isActive ? 'page' : 'false');
    });

    document.querySelectorAll('[data-sidebar-context]').forEach((panel) => {
        panel.classList.toggle('active', panel.dataset.sidebarContext === this.layoutState.currentPage);
    });

    document.querySelectorAll('.studio-flow-item').forEach((item) => {
        item.classList.toggle('active', item.dataset.flowTab === this.layoutState.currentTab);
    });

    const studioTabs = document.querySelector('.tab-navigation');
    const studioFlowPanel = document.querySelector('.studio-flow-panel');

    if (studioTabs) {
        const showStudioTabs = false;
        studioTabs.hidden = !showStudioTabs;
        studioTabs.style.display = showStudioTabs ? '' : 'none';
    }
    if (studioFlowPanel) {
        const showStudioFlow = false;
        studioFlowPanel.hidden = !showStudioFlow;
        studioFlowPanel.style.display = showStudioFlow ? '' : 'none';
    }
    if ((this.layoutState.currentPage === 'voices' || this.layoutState.currentPage === 'characters') && typeof this.renderVoiceLibraryShelf === 'function') {
        this.renderVoiceLibraryShelf();
    }
    if (this.layoutState.currentPage === 'home' && typeof this.renderHomeVoicePreview === 'function') {
        this.renderHomeVoicePreview();
    }
    if ((this.layoutState.currentPage === 'home' || this.layoutState.currentPage === 'studio') && typeof this.renderSavedProjectsShelf === 'function') {
        this.renderSavedProjectsShelf();
    }
    if (this.layoutState.currentPage === 'sfx' && typeof this.renderSfxLibraryShelf === 'function') {
        this.renderSfxLibraryShelf();
    }
    if (this.layoutState.currentPage === 'cast-world' && typeof this.renderProductionStudioWorkspace === 'function') {
        this.renderProductionStudioWorkspace();
    }
    if (typeof this.applyStudioToolPanelState === 'function') {
        this.applyStudioToolPanelState();
    }
    if (typeof this.applyScriptCanvasCreativeModeUi === 'function') {
        this.applyScriptCanvasCreativeModeUi();
    }
    if (typeof this.applyScriptCanvasSplit === 'function') {
        this.applyScriptCanvasSplit();
    }
    if (typeof this.applyScriptCanvasPanelCollapse === 'function') {
        this.applyScriptCanvasPanelCollapse();
    }
    if (typeof this.applyScriptCanvasTimelineState === 'function') {
        this.applyScriptCanvasTimelineState();
    }
    if (typeof this.applyScriptCanvasSourceEditorHeight === 'function') {
        this.applyScriptCanvasSourceEditorHeight();
    }
    if (typeof this.applyScriptCanvasCornerMenuState === 'function') {
        this.applyScriptCanvasCornerMenuState();
    }

    document.querySelectorAll('.workspace-editor-actions [data-open-page]').forEach((btn) => {
        const targetPage = btn.dataset.openPage || '';
        const targetTab = btn.dataset.openTab || '';
        const isCurrentEditorTab = this.layoutState.currentPage === 'studio'
            && this.layoutState.studioViewMode === 'editor'
            && targetPage === 'studio'
            && targetTab === this.layoutState.currentTab;
        btn.classList.toggle('btn-primary', isCurrentEditorTab);
        btn.classList.toggle('btn-secondary', !isCurrentEditorTab);
        if (targetTab) {
            btn.setAttribute('aria-current', isCurrentEditorTab ? 'page' : 'false');
        }
    });

    document.body.dataset.currentPage = this.layoutState.currentPage;
    document.body.dataset.currentTab = this.layoutState.currentTab;
    document.body.dataset.studioView = this.layoutState.studioViewMode;
};

IndexTTSApp.prototype.applyInitialRouteState = function() {
    this.layoutState.hasExplicitRoute = false;

    if (this.settingsState.routeParams.has('page') || this.settingsState.routeParams.has('tab') || this.settingsState.routeParams.has('timelineProject') || this.settingsState.routeParams.has('timelinePopout')) {
        const sanitizedParams = new URLSearchParams(window.location.search);
        sanitizedParams.delete('page');
        sanitizedParams.delete('tab');
        sanitizedParams.delete('timelineProject');
        sanitizedParams.delete('timelinePopout');

        const sanitizedQuery = sanitizedParams.toString();
        const sanitizedUrl = `${window.location.pathname}${sanitizedQuery ? `?${sanitizedQuery}` : ''}${window.location.hash || ''}`;
        window.history.replaceState({}, '', sanitizedUrl);
        this.settingsState.routeParams = sanitizedParams;
    }

    document.body.classList.remove('timeline-popout-mode');
};

IndexTTSApp.prototype.escapeHtml = function(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};

// Tab Management
IndexTTSApp.prototype.handleTabActivation = function(tabName) {
    if (tabName === 'speaker-prep' && typeof this.loadSourceClips === 'function') {
        this.loadSourceClips();
    } else if ((tabName === 'script-canvas' || tabName === 'app-settings') && typeof this.loadScriptAssistantSettings === 'function') {
        this.loadScriptAssistantSettings(false, {
            suppressErrorNotification: true,
            suppressErrorLog: true,
        })
            .then(() => {
                const shouldRefreshScriptModels = tabName === 'app-settings'
                    || (tabName === 'script-canvas' && this.isScriptCanvasAiThreadEnabled?.() !== false);
                if (shouldRefreshScriptModels && typeof this.refreshScriptAssistantModels === 'function') {
                    return this.refreshScriptAssistantModels({
                        suppressNotifications: true,
                        suppressErrorNotification: true,
                        suppressErrorLog: true,
                    })
                        .then(() => {
                            if (tabName === 'app-settings' && typeof this.refreshTtsRuntimeStatus === 'function') {
                                return this.refreshTtsRuntimeStatus({
                                    suppressNotifications: true,
                                    suppressErrorNotification: true,
                                    suppressErrorLog: true,
                                });
                            }
                            return null;
                        });
                }
                return null;
            })
            .catch((error) => {
                if (!error?.__indexttsSilent && !this.isPageUnloading) {
                    console.warn('Failed to initialize script assistant tab:', error);
                }
            });
    }
};

IndexTTSApp.prototype.playSpeakerByName = async function(filename) {
    if (!filename) {
        return;
    }
    const audioUrl = this.getSpeakerPreviewAudioUrl(filename);
    await this.playVersionAudio(`speakers/${filename}`, audioUrl);
};

IndexTTSApp.prototype.getSpeakerPreviewAudioUrl = function(filename = '') {
    const safeFilename = String(filename || '').trim();
    if (!safeFilename) {
        return '';
    }
    return `${this.apiBaseUrl}/speakers/${encodeURIComponent(safeFilename)}/audio`;
};

IndexTTSApp.prototype.getPreviewAudioCacheKey = function(audioKey = '', audioUrl = '') {
    return String(audioKey || audioUrl || '').trim();
};

IndexTTSApp.prototype.getPreviewAudioCachedUrl = function(audioKey = '', audioUrl = '') {
    const key = this.getPreviewAudioCacheKey(audioKey, audioUrl);
    if (!key || !(this.previewAudioBlobCache instanceof Map)) {
        return '';
    }

    const cached = this.previewAudioBlobCache.get(key);
    if (!cached?.objectUrl) {
        return '';
    }

    cached.lastUsed = Date.now();
    return cached.objectUrl;
};

IndexTTSApp.prototype.rememberPreviewAudioBlob = function(audioKey = '', audioUrl = '', blob = null) {
    const key = this.getPreviewAudioCacheKey(audioKey, audioUrl);
    if (!key || !blob || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        return '';
    }

    if (!(this.previewAudioBlobCache instanceof Map)) {
        this.previewAudioBlobCache = new Map();
    }

    const existing = this.previewAudioBlobCache.get(key);
    if (existing?.objectUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(existing.objectUrl);
    }

    const objectUrl = URL.createObjectURL(blob);
    this.previewAudioBlobCache.set(key, {
        objectUrl,
        lastUsed: Date.now(),
        size: Number(blob.size || 0),
    });
    this.trimPreviewAudioBlobCache();
    return objectUrl;
};

IndexTTSApp.prototype.trimPreviewAudioBlobCache = function() {
    if (!(this.previewAudioBlobCache instanceof Map)) {
        return;
    }

    const limit = Math.max(1, Number(this.previewAudioBlobCacheLimit || 16));
    if (this.previewAudioBlobCache.size <= limit) {
        return;
    }

    const entries = [...this.previewAudioBlobCache.entries()]
        .sort((left, right) => Number(left[1]?.lastUsed || 0) - Number(right[1]?.lastUsed || 0));
    entries.slice(0, Math.max(0, entries.length - limit)).forEach(([key, cached]) => {
        if (cached?.objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
            URL.revokeObjectURL(cached.objectUrl);
        }
        this.previewAudioBlobCache.delete(key);
    });
};

IndexTTSApp.prototype.preloadVersionAudio = function(audioKey = '', audioUrl = '') {
    const key = this.getPreviewAudioCacheKey(audioKey, audioUrl);
    if (!key || !audioUrl || typeof fetch !== 'function') {
        return Promise.resolve('');
    }

    const cachedUrl = this.getPreviewAudioCachedUrl(audioKey, audioUrl);
    if (cachedUrl) {
        return Promise.resolve(cachedUrl);
    }

    if (!(this.previewAudioPrefetchPromises instanceof Map)) {
        this.previewAudioPrefetchPromises = new Map();
    }

    const pending = this.previewAudioPrefetchPromises.get(key);
    if (pending) {
        return pending;
    }

    const promise = fetch(audioUrl, { cache: 'force-cache' })
        .then((response) => {
            if (!response.ok) {
                throw new Error(`Audio preview preload failed (${response.status})`);
            }
            return response.blob();
        })
        .then((blob) => this.rememberPreviewAudioBlob(audioKey, audioUrl, blob))
        .catch((error) => {
            console.warn('Audio preview preload failed:', error);
            return '';
        })
        .finally(() => {
            this.previewAudioPrefetchPromises?.delete?.(key);
        });

    this.previewAudioPrefetchPromises.set(key, promise);
    return promise;
};

IndexTTSApp.prototype.preloadSpeakerPreview = function(filename = '') {
    const safeFilename = String(filename || '').trim();
    if (!safeFilename) {
        return Promise.resolve('');
    }
    return this.preloadVersionAudio(
        `speakers/${safeFilename}`,
        this.getSpeakerPreviewAudioUrl(safeFilename),
    );
};

IndexTTSApp.prototype.scheduleSpeakerPreviewWarmup = function(speakers = [], options = {}) {
    if (!Array.isArray(speakers) || !speakers.length || typeof window === 'undefined') {
        return;
    }

    const limit = Math.max(1, Number(options.limit || 6));
    const maxBytes = Math.max(1, Number(options.maxBytes || 2 * 1024 * 1024));
    const delayMs = Math.max(0, Number(options.delayMs || 250));
    const filenames = [];
    const seen = new Set();

    speakers.some((speaker) => {
        const filename = typeof speaker === 'string' ? speaker : speaker?.filename;
        const sizeBytes = Number(speaker?.size_bytes || speaker?.sizeBytes || 0);
        const safeFilename = String(filename || '').trim();
        if (!safeFilename || seen.has(safeFilename)) {
            return false;
        }
        seen.add(safeFilename);

        const key = `speakers/${safeFilename}`;
        if (
            this.getPreviewAudioCachedUrl?.(key, this.getSpeakerPreviewAudioUrl(safeFilename))
            || this.previewAudioPrefetchPromises?.has?.(key)
            || (sizeBytes > 0 && sizeBytes > maxBytes)
        ) {
            return false;
        }

        filenames.push(safeFilename);
        return filenames.length >= limit;
    });

    if (!filenames.length) {
        return;
    }

    if (this.previewAudioWarmupTimer) {
        window.clearTimeout(this.previewAudioWarmupTimer);
    }

    this.previewAudioWarmupTimer = window.setTimeout(() => {
        const runWarmup = async () => {
            for (const filename of filenames) {
                await this.preloadSpeakerPreview?.(filename);
            }
        };
        runWarmup().catch((error) => {
            console.warn('Voice preview warmup failed:', error);
        });
    }, delayMs);
};

IndexTTSApp.prototype.getPreviewAudioButtonSelector = function(audioKey = '') {
    const key = String(audioKey || '').trim();
    if (!key) {
        return '';
    }
    const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(key)
        : key.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `[data-preview-audio-key="${escaped}"]`;
};

IndexTTSApp.prototype.setPreviewAudioLoadingState = function(audioKey = '', isLoading = false) {
    if (typeof document === 'undefined') {
        return;
    }

    const selector = this.getPreviewAudioButtonSelector(audioKey);
    if (!selector) {
        return;
    }

    document.querySelectorAll(selector).forEach((button) => {
        if (!button.dataset.previewDefaultHtml) {
            button.dataset.previewDefaultHtml = button.innerHTML;
        }
        if (!button.dataset.previewDefaultDisabled && 'disabled' in button) {
            button.dataset.previewDefaultDisabled = button.disabled ? 'true' : 'false';
        }
        button.dataset.previewAudioState = isLoading ? 'loading' : 'idle';
        button.classList.toggle('audio-preview-loading', Boolean(isLoading));
        button.setAttribute('aria-busy', isLoading ? 'true' : 'false');
        if ('disabled' in button) {
            button.disabled = isLoading ? true : button.dataset.previewDefaultDisabled === 'true';
        }
        const iconOnly = button.classList.contains('script-canvas-voice-icon-btn');
        button.innerHTML = isLoading
            ? (iconOnly ? '<i class="fas fa-spinner fa-spin"></i>' : '<i class="fas fa-spinner fa-spin"></i> Loading')
            : button.dataset.previewDefaultHtml;
    });
};

IndexTTSApp.prototype.playVersionAudio = async function(audioKey = '', audioUrl = '') {
    if (!audioUrl) {
        this.showNotification?.('Warning', 'This item does not have an audio URL yet.', 'warning');
        return;
    }

    if (typeof Audio === 'undefined') {
        window.open(audioUrl, '_blank', 'noopener,noreferrer');
        return;
    }

    if (!this.previewAudioPlayer) {
        this.previewAudioPlayer = new Audio();
        this.previewAudioPlayer.preload = 'auto';
    }

    const player = this.previewAudioPlayer;
    const key = audioKey || audioUrl;
    if (this.previewAudioKey === key && !player.paused) {
        player.pause();
        player.currentTime = 0;
        this.previewAudioKey = '';
        this.setPreviewAudioLoadingState(key, false);
        return;
    }

    try {
        player.pause();
        player.currentTime = 0;
    } catch (error) {
        console.warn('Failed to reset preview audio before playback:', error);
    }

    const previousKey = this.previewAudioKey;
    if (previousKey && previousKey !== key) {
        this.setPreviewAudioLoadingState(previousKey, false);
    }

    this.previewAudioKey = key;
    this.setPreviewAudioLoadingState(key, true);
    let cachedUrl = this.getPreviewAudioCachedUrl(audioKey, audioUrl);
    const pendingPreload = this.previewAudioPrefetchPromises?.get?.(this.getPreviewAudioCacheKey(audioKey, audioUrl));
    if (!cachedUrl && pendingPreload) {
        cachedUrl = await pendingPreload;
    }
    player.src = cachedUrl || audioUrl;
    player.load?.();
    const clearLoadingState = () => {
        this.setPreviewAudioLoadingState(key, false);
    };
    player.onplaying = clearLoadingState;
    player.onwaiting = () => {
        this.setPreviewAudioLoadingState(key, true);
    };
    player.onended = () => {
        if (this.previewAudioKey === key) {
            this.previewAudioKey = '';
        }
        clearLoadingState();
    };
    player.onerror = () => {
        if (this.previewAudioKey === key) {
            this.previewAudioKey = '';
        }
        clearLoadingState();
    };

    try {
        await player.play();
        clearLoadingState();
    } catch (error) {
        console.error('Failed to play preview audio:', error);
        this.previewAudioKey = '';
        this.setPreviewAudioLoadingState(key, false);
        this.showNotification?.('Error', error.message || 'Browser blocked audio playback.', 'error');
    }
};

IndexTTSApp.prototype.switchPage = function(pageName, options = {}) {
    const validPages = ['home', 'studio', 'cast-world', 'voices', 'sfx', 'audio-tools', 'settings'];
    const normalizedPage = validPages.includes(pageName) ? pageName : 'home';

    if (typeof this.closeScriptCanvasCornerMenu === 'function') {
        this.closeScriptCanvasCornerMenu();
    }

    if (this.scriptCanvasState.scriptCanvasSettingsModalOpen && normalizedPage !== this.layoutState.currentPage) {
        this.closeScriptCanvasSettingsModal();
    }

    this.layoutState.currentPage = normalizedPage;
    if (normalizedPage === 'studio') {
        const hasActiveDraft = Boolean(
            options.targetTab
            || (Array.isArray(this.scriptCanvasState?.scriptCanvasChapters) && this.scriptCanvasState.scriptCanvasChapters.length > 0)
            || document.getElementById('script-canvas-editor')?.value?.trim()
            || this.timelineState?.currentTimelineProjectId
        );
        const forceHub = Boolean(options.forceHub);
        this.layoutState.studioViewMode = (!forceHub && hasActiveDraft) ? 'editor' : 'hub';
    } else {
        this.layoutState.studioViewMode = 'hub';
    }
    this.activatePagePane(normalizedPage);

    if (normalizedPage === 'settings') {
        document.querySelectorAll('.tab-button').forEach((button) => {
            button.classList.remove('active');
            button.setAttribute('aria-selected', 'false');
        });
        document.querySelectorAll('.tab-pane').forEach((pane) => {
            pane.classList.toggle('active', pane.id === 'app-settings');
        });
        this.layoutState.currentTab = 'app-settings';
        this.refreshStudioShell();
        this.handleTabActivation('app-settings');
        return;
    }

    if (normalizedPage === 'studio') {
        if (this.layoutState.studioViewMode === 'editor') {
            const targetTab = this.normalizeStudioTabName(options.targetTab || this.layoutState.lastStudioTab || 'script-canvas');
            this.switchTab(targetTab, { fromPageSwitch: true });
        } else {
            this.refreshStudioShell();
            this.refreshSavedProjects?.();
            this.scheduleDraftSessionPersist();
        }
        return;
    }

    this.refreshStudioShell();

    if (normalizedPage === 'cast-world') {
        this.loadProductionStudioWorkspace?.({ force: Boolean(options.forceRefresh) });
    } else if (normalizedPage === 'voices') {
        if (!options.voiceLibraryMode) {
            const hasVoices = Array.isArray(this.voiceLibraryState?.speakers) && this.voiceLibraryState.speakers.length > 0;
            this.voiceLibraryState.voiceLibraryMode = hasVoices ? 'my-voices' : 'home';
        } else {
            this.voiceLibraryState.voiceLibraryMode = options.voiceLibraryMode;
        }
        this.renderVoiceLibraryShelf?.();
        Promise.resolve(this.loadSpeakers()).then(() => {
            if (
                this.layoutState.currentPage === 'voices'
                && !options.voiceLibraryMode
                && this.voiceLibraryState.voiceLibraryMode === 'home'
                && Array.isArray(this.voiceLibraryState?.speakers)
                && this.voiceLibraryState.speakers.length > 0
            ) {
                this.voiceLibraryState.voiceLibraryMode = 'my-voices';
                this.renderVoiceLibraryShelf?.();
            }
        }).catch(() => {});
        if (typeof this.loadSourceClips === 'function') {
            this.loadSourceClips();
        }
    } else if (normalizedPage === 'sfx') {
        if (options.sfxLibraryMode) {
            this.sfxState.sfxLibraryMode = options.sfxLibraryMode;
        } else if (this.sfxState.sfxLibraryMode === 'home' && this.getWorkspaceCollectionCounts().soundCount > 0) {
            this.sfxState.sfxLibraryMode = 'sfx-library';
        } else {
            this.sfxState.sfxLibraryMode = this.sfxState.sfxLibraryMode || 'home';
        }
        this.renderSfxLibraryShelf?.();
        Promise.resolve(this.loadSfxAssets?.({ suppressNotifications: true })).then(() => {
            if (
                this.layoutState.currentPage === 'sfx'
                && !options.sfxLibraryMode
                && this.sfxState.sfxLibraryMode === 'home'
                && this.getWorkspaceCollectionCounts().soundCount > 0
            ) {
                this.sfxState.sfxLibraryMode = 'sfx-library';
                this.renderSfxLibraryShelf?.();
            }
        }).catch(() => {});
        this.refreshSfxStatus?.({ suppressNotifications: true });
    } else if (normalizedPage === 'audio-tools') {
        if (options.audioToolView) {
            this.setAudioToolsView?.(options.audioToolView);
        } else {
            this.setAudioToolsView?.(this.audioToolsState?.activeAudioToolsView || 'transcribe');
        }
        this.renderAudioToolsPage?.();
        this.loadAudioToolFormats?.({ suppressNotifications: true });
        if (!this.audioToolsState.transcriptionCapability) {
            this.loadTranscriptionCapability?.();
        }
    } else if (normalizedPage === 'studio') {
        this.refreshSavedProjects();
    }

    this.scheduleDraftSessionPersist();
};

IndexTTSApp.prototype.switchTab = function(tabName, options = {}) {
    const normalizedTab = this.normalizeStudioTabName(tabName);

    if (typeof this.closeScriptCanvasCornerMenu === 'function') {
        this.closeScriptCanvasCornerMenu();
    }

    if (normalizedTab === 'app-settings') {
        this.switchPage('settings');
        return;
    }

    if (!options.fromPageSwitch) {
        if (this.scriptCanvasState.scriptCanvasSettingsModalOpen) {
            this.closeScriptCanvasSettingsModal();
        }
        this.layoutState.currentPage = 'studio';
        this.layoutState.studioViewMode = 'editor';
        this.activatePagePane('studio');
    }

    document.querySelectorAll('.tab-button').forEach((button) => {
        const isActive = button.dataset.tab === normalizedTab;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });

    document.querySelectorAll('.tab-pane').forEach((pane) => {
        pane.classList.toggle('active', pane.id === normalizedTab);
    });

    this.layoutState.currentTab = normalizedTab;
    this.layoutState.lastStudioTab = normalizedTab;
    this.refreshStudioShell();
    this.handleTabActivation(normalizedTab);
    this.scheduleDraftSessionPersist();
};

IndexTTSApp.prototype.applyScriptCanvasCornerMenuState = function() {
    const button = document.getElementById('script-canvas-corner-menu-btn');
    const popover = document.getElementById('script-canvas-corner-popover');
    const themeLabel = document.getElementById('script-canvas-theme-action-label');
    const isOpen = Boolean(this.scriptCanvasState.scriptCanvasCornerMenuOpen);

    if (button) {
        button.setAttribute('aria-expanded', String(isOpen));
    }
    if (popover) {
        popover.hidden = !isOpen;
    }
    if (themeLabel) {
        themeLabel.textContent = 'Theme Settings';
    }
};

IndexTTSApp.prototype.closeScriptCanvasCornerMenu = function() {
    if (!this.scriptCanvasState.scriptCanvasCornerMenuOpen) {
        this.applyScriptCanvasCornerMenuState();
        return;
    }

    this.scriptCanvasState.scriptCanvasCornerMenuOpen = false;
    this.applyScriptCanvasCornerMenuState();
};

IndexTTSApp.prototype.toggleScriptCanvasCornerMenu = function(forceOpen) {
    if (typeof forceOpen === 'boolean') {
        this.scriptCanvasState.scriptCanvasCornerMenuOpen = forceOpen;
    } else {
        this.scriptCanvasState.scriptCanvasCornerMenuOpen = !this.scriptCanvasState.scriptCanvasCornerMenuOpen;
    }
    this.applyScriptCanvasCornerMenuState();
};

IndexTTSApp.prototype.handleScriptCanvasCornerMenuAction = function(action) {
    switch (action) {
    case 'studio':
        this.switchPage('studio', { forceHub: true });
        break;
    case 'home':
        this.switchPage('home');
        break;
    case 'projects':
        this.switchPage('studio', { forceHub: true });
        break;
    case 'settings':
        this.openScriptCanvasSettingsModal?.();
        this.setAppSettingsTab?.('models');
        break;
    case 'theme':
        this.openScriptCanvasSettingsModal?.();
        this.setAppSettingsTab?.('appearance');
        break;
    default:
        break;
    }

    this.closeScriptCanvasCornerMenu();
};

IndexTTSApp.prototype.openScriptCanvasSettingsModal = function() {
    const pane = document.getElementById('app-settings');
    if (!pane) {
        return;
    }

    this.scriptCanvasState.scriptCanvasSettingsModalOpen = true;
    document.body.classList.add('script-settings-modal-open');
    pane.classList.add('settings-modal-active');

    if (typeof this.loadScriptAssistantSettings === 'function') {
        this.loadScriptAssistantSettings(false, {
            suppressErrorNotification: true,
            suppressErrorLog: true,
        }).catch((error) => {
            if (!error?.__indexttsSilent && !this.isPageUnloading) {
                console.warn('Failed to load script assistant settings for modal:', error);
            }
        });
    }
    if (typeof this.refreshScriptAssistantModels === 'function') {
        this.refreshScriptAssistantModels({
            suppressNotifications: true,
            suppressErrorNotification: true,
            suppressErrorLog: true,
        }).catch((error) => {
            if (!error?.__indexttsSilent && !this.isPageUnloading) {
                console.warn('Failed to refresh script assistant models for modal:', error);
            }
        });
    }
    if (typeof this.refreshTtsRuntimeStatus === 'function') {
        this.refreshTtsRuntimeStatus({
            suppressNotifications: true,
            suppressErrorNotification: true,
            suppressErrorLog: true,
        }).catch((error) => {
            if (!error?.__indexttsSilent && !this.isPageUnloading) {
                console.warn('Failed to refresh TTS runtime status for modal:', error);
            }
        });
    }
    if (typeof this.refreshLanguageCapabilities === 'function') {
        this.refreshLanguageCapabilities().catch((error) => {
            if (!error?.__indexttsSilent && !this.isPageUnloading) {
                console.warn('Failed to refresh language capabilities for modal:', error);
            }
        });
    }
};

IndexTTSApp.prototype.openScriptCanvasModelManager = function(view = 'dialogue') {
    this.openScriptCanvasSettingsModal?.();
    this.setAppSettingsTab?.('models');
    this.setModelManagerView?.(view, { focus: true });
    if (view === 'visuals' && typeof this.refreshVisualManager === 'function') {
        this.refreshVisualManager({ suppressNotifications: true }).catch((error) => {
            if (!error?.__indexttsSilent && !this.isPageUnloading) {
                console.warn('Failed to refresh visual providers for Model Manager:', error);
            }
        });
    }
    document.getElementById('model-manager-section')?.scrollIntoView({ block: 'start' });
};

IndexTTSApp.prototype.closeScriptCanvasSettingsModal = function() {
    const pane = document.getElementById('app-settings');
    this.scriptCanvasState.scriptCanvasSettingsModalOpen = false;
    document.body.classList.remove('script-settings-modal-open');
    if (pane) {
        pane.classList.remove('settings-modal-active');
    }
};
