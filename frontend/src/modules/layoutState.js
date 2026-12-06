// Extends IndexTTSApp from core.js. Loaded by app.js before app initialization.

IndexTTSApp.prototype.persistSectionCollapseState = function() {
    try {
        localStorage.setItem('indexttsSectionCollapseState', JSON.stringify(this.layoutState.sectionCollapseState || {}));
    } catch (error) {
        console.warn('Failed to persist section collapse state:', error);
    }
};

IndexTTSApp.prototype.applyGlobalSidebarCollapsed = function() {
    const collapsed = Boolean(this.layoutState.globalSidebarCollapsed);
    const toggle = document.getElementById('sidebar-collapse-btn');

    document.body.classList.toggle('sidebar-collapsed', collapsed);
    if (toggle) {
        toggle.setAttribute('aria-expanded', String(!collapsed));
        toggle.setAttribute('title', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
        toggle.innerHTML = collapsed
            ? '<i class="fas fa-bars"></i>'
            : '<i class="fas fa-bars-staggered"></i>';
    }
};

IndexTTSApp.prototype.toggleGlobalSidebarCollapsed = function() {
    this.layoutState.globalSidebarCollapsed = !Boolean(this.layoutState.globalSidebarCollapsed);
    try {
        localStorage.setItem('indexttsSidebarCollapsed', String(this.layoutState.globalSidebarCollapsed));
    } catch (error) {
        console.warn('Failed to persist sidebar collapse state:', error);
    }
    this.applyGlobalSidebarCollapsed();
};

IndexTTSApp.prototype.applyStudioToolPanelState = function() {
    const mode = this.layoutState.studioToolMode || 'edit';
    const creativeMode = this.getScriptCanvasCreativeMode?.() || 'script';
    const editLabel = creativeMode === 'audiobook'
        ? 'Edit Audiobook'
        : creativeMode === 'speech'
            ? 'Edit Speech'
            : 'Edit Script';
    const workspace = document.getElementById('studio-canvas-workspace');
    const panel = document.getElementById('studio-tool-panel');
    const title = document.getElementById('studio-tool-panel-title');
    const collapseButton = document.getElementById('studio-tool-panel-collapse-btn');
    const labels = {
        edit: editLabel,
        chapters: 'Chapters',
        voices: 'Voices',
    };

    document.querySelectorAll('[data-studio-tool]').forEach((button) => {
        const active = button.dataset.studioTool === mode;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    });

    document.querySelectorAll('[data-studio-tool-panel]').forEach((view) => {
        view.classList.toggle('active', view.dataset.studioToolPanel === mode);
    });

    if (title) {
        title.textContent = labels[mode] || editLabel;
    }
    if (panel) {
        panel.classList.toggle('collapsed', Boolean(this.layoutState.studioToolPanelCollapsed));
    }
    if (workspace) {
        workspace.classList.toggle('tool-panel-collapsed', Boolean(this.layoutState.studioToolPanelCollapsed));
    }
    if (collapseButton) {
        collapseButton.setAttribute('aria-expanded', String(!this.layoutState.studioToolPanelCollapsed));
        collapseButton.setAttribute('title', this.layoutState.studioToolPanelCollapsed ? 'Expand panel' : 'Collapse panel');
        collapseButton.innerHTML = this.layoutState.studioToolPanelCollapsed
            ? '<i class="fas fa-chevron-right"></i>'
            : '<i class="fas fa-chevron-left"></i>';
    }
};

IndexTTSApp.prototype.applyScriptCanvasSplit = function() {
    const layout = document.querySelector('.studio-canvas-workspace .script-canvas-layout');
    if (!layout) {
        return;
    }

    if (this.isScriptCanvasAiThreadEnabled?.() === false) {
        layout.style.removeProperty('--script-canvas-chat-width');
        return;
    }

    if (this.scriptCanvasState.scriptCanvasCollapsedPanel || window.innerWidth <= 1180) {
        layout.style.removeProperty('--script-canvas-chat-width');
        return;
    }

    const bounds = layout.getBoundingClientRect();
    if (!layout.offsetParent || bounds.width < 820) {
        return;
    }

    const availableWidth = Math.max(0, bounds.width);
    const minChatWidth = 300;
    const minEditorWidth = 560;
    const minRatio = Math.min(0.72, Math.max(0.28, minChatWidth / Math.max(availableWidth, minChatWidth + minEditorWidth)));
    const maxRatio = Math.max(minRatio, Math.min(0.72, 1 - (minEditorWidth / Math.max(availableWidth, minChatWidth + minEditorWidth))));
    const nextRatio = Math.min(maxRatio, Math.max(minRatio, Number(this.scriptCanvasState.scriptCanvasSplit) || 0.5));

    this.scriptCanvasState.scriptCanvasSplit = nextRatio;
    layout.style.setProperty('--script-canvas-chat-width', `${Math.round(availableWidth * nextRatio)}px`);
};

IndexTTSApp.prototype.applyScriptCanvasAiThreadPreference = function() {
    const enabled = this.isScriptCanvasAiThreadEnabled?.() !== false;
    document.body.dataset.scriptCanvasAiThread = enabled ? 'enabled' : 'disabled';

    const layout = document.querySelector('.studio-canvas-workspace .script-canvas-layout');
    if (layout) {
        layout.dataset.aiThread = enabled ? 'enabled' : 'disabled';
    }

    if (!enabled) {
        this.scriptCanvasState.scriptCanvasCollapsedPanel = '';
        document.body.classList.remove('script-canvas-chat-collapsed', 'script-canvas-editor-collapsed');
        try {
            localStorage.setItem('indexttsScriptCanvasCollapsedPanel', '');
        } catch (error) {
            console.warn('Failed to clear script canvas collapsed panel state:', error);
        }
    }

    this.applyScriptCanvasPanelCollapse?.();
    this.applyScriptCanvasSplit?.();

    if (enabled) {
        this.renderScriptCanvasChatMessages?.();
        this.updateScriptCanvasSelectionStatus?.();
    }
};

IndexTTSApp.prototype.applyScriptCanvasPanelCollapse = function() {
    if (this.isScriptCanvasAiThreadEnabled?.() === false) {
        this.scriptCanvasState.scriptCanvasCollapsedPanel = '';
        document.body.classList.remove('script-canvas-chat-collapsed', 'script-canvas-editor-collapsed');
        const chatButton = document.getElementById('script-canvas-collapse-chat-btn');
        const editorButton = document.getElementById('script-canvas-collapse-editor-btn');
        if (chatButton) chatButton.setAttribute('aria-pressed', 'false');
        if (editorButton) editorButton.setAttribute('aria-pressed', 'false');
        return;
    }

    const collapsedPanel = ['chat', 'editor'].includes(this.scriptCanvasState.scriptCanvasCollapsedPanel)
        ? this.scriptCanvasState.scriptCanvasCollapsedPanel
        : '';
    document.body.classList.toggle('script-canvas-chat-collapsed', collapsedPanel === 'chat');
    document.body.classList.toggle('script-canvas-editor-collapsed', collapsedPanel === 'editor');

    const chatButton = document.getElementById('script-canvas-collapse-chat-btn');
    if (chatButton) {
        const collapsed = collapsedPanel === 'chat';
        chatButton.setAttribute('aria-pressed', String(collapsed));
        chatButton.innerHTML = collapsed
            ? '<i class="fas fa-chevron-right"></i> Expand AI'
            : '<i class="fas fa-chevron-left"></i> Collapse AI';
        chatButton.title = collapsed
            ? 'Expand the AI thread'
            : 'Collapse the AI thread sideways';
    }

    const editorButton = document.getElementById('script-canvas-collapse-editor-btn');
    if (editorButton) {
        const collapsed = collapsedPanel === 'editor';
        editorButton.setAttribute('aria-pressed', String(collapsed));
        editorButton.innerHTML = collapsed
            ? '<i class="fas fa-chevron-left"></i> Expand Canvas'
            : '<i class="fas fa-chevron-right"></i> Collapse Canvas';
        editorButton.title = collapsed
            ? 'Expand Script Canvas'
            : 'Collapse Script Canvas sideways';
    }

    this.applyScriptCanvasSplit?.();
};

IndexTTSApp.prototype.toggleScriptCanvasPanelCollapse = function(panel) {
    if (this.isScriptCanvasAiThreadEnabled?.() === false) {
        return;
    }
    if (!['chat', 'editor'].includes(panel)) {
        return;
    }
    this.scriptCanvasState.scriptCanvasCollapsedPanel = this.scriptCanvasState.scriptCanvasCollapsedPanel === panel ? '' : panel;
    try {
        localStorage.setItem('indexttsScriptCanvasCollapsedPanel', this.scriptCanvasState.scriptCanvasCollapsedPanel);
    } catch (error) {
        console.warn('Failed to persist script canvas collapsed panel:', error);
    }
    this.applyScriptCanvasPanelCollapse();
};

IndexTTSApp.prototype.restoreScriptCanvasDoubleView = function() {
    this.scriptCanvasState.scriptCanvasCollapsedPanel = '';
    try {
        localStorage.setItem('indexttsScriptCanvasCollapsedPanel', '');
    } catch (error) {
        console.warn('Failed to persist script canvas double view:', error);
    }
    this.applyScriptCanvasPanelCollapse();
};

IndexTTSApp.prototype.updateScriptCanvasSplit = function(nextRatio, { persist = false } = {}) {
    const numericRatio = Number(nextRatio);
    if (!Number.isFinite(numericRatio)) {
        return;
    }

    this.scriptCanvasState.scriptCanvasSplit = numericRatio;
    this.applyScriptCanvasSplit();

    if (persist) {
        try {
            localStorage.setItem('indexttsScriptCanvasSplit', String(this.scriptCanvasState.scriptCanvasSplit));
        } catch (error) {
            console.warn('Failed to persist script canvas split:', error);
        }
    }
};

IndexTTSApp.prototype.startScriptCanvasResize = function(clientX) {
    const layout = document.querySelector('.studio-canvas-workspace .script-canvas-layout');
    if (!layout || window.innerWidth <= 1180 || this.isScriptCanvasAiThreadEnabled?.() === false) {
        return;
    }

    const bounds = layout.getBoundingClientRect();
    if (!bounds.width) {
        return;
    }

    this.scriptCanvasState.scriptCanvasResizeState = {
        layoutLeft: bounds.left,
        layoutWidth: bounds.width,
    };
    document.body.classList.add('script-canvas-resizing');
    this.updateScriptCanvasResize(clientX);
};

IndexTTSApp.prototype.updateScriptCanvasResize = function(clientX) {
    if (!this.scriptCanvasState.scriptCanvasResizeState) {
        return;
    }

    const { layoutLeft, layoutWidth } = this.scriptCanvasState.scriptCanvasResizeState;
    if (!layoutWidth) {
        return;
    }

    this.updateScriptCanvasSplit((Number(clientX) - layoutLeft) / layoutWidth, { persist: false });
};

IndexTTSApp.prototype.stopScriptCanvasResize = function() {
    if (!this.scriptCanvasState.scriptCanvasResizeState) {
        return;
    }

    this.scriptCanvasState.scriptCanvasResizeState = null;
    document.body.classList.remove('script-canvas-resizing');
    this.updateScriptCanvasSplit(this.scriptCanvasState.scriptCanvasSplit, { persist: true });
};

IndexTTSApp.prototype.getScriptCanvasTimelineDefaultHeight = function() {
    const viewportHeight = typeof window !== 'undefined' ? window.innerHeight || 900 : 900;
    return Math.round(Math.max(240, Math.min(340, viewportHeight * 0.32)));
};

IndexTTSApp.prototype.getScriptCanvasTimelineHeightBounds = function() {
    const workspace = document.getElementById('studio-canvas-workspace');
    const viewportHeight = typeof window !== 'undefined' ? window.innerHeight || 900 : 900;
    const workspaceHeight = workspace?.getBoundingClientRect?.().height || Math.max(420, viewportHeight - 106);
    const minHeight = 150;
    const reservedCanvasHeight = Math.max(24, Math.min(56, workspaceHeight * 0.025));
    const maxHeight = Math.max(
        240,
        Math.min(
            workspaceHeight - reservedCanvasHeight,
            viewportHeight * 0.92,
        ),
    );

    return {
        minHeight,
        maxHeight: Math.max(minHeight, maxHeight),
    };
};

IndexTTSApp.prototype.setScriptCanvasTimelineHeight = function(height, { persist = false } = {}) {
    const numericHeight = Number(height);
    if (!Number.isFinite(numericHeight)) {
        return;
    }

    const { minHeight, maxHeight } = this.getScriptCanvasTimelineHeightBounds();
    this.scriptCanvasState.scriptCanvasTimelineHeight = Math.round(Math.min(maxHeight, Math.max(minHeight, numericHeight)));
    this.applyScriptCanvasTimelineHeight();

    if (persist) {
        try {
            localStorage.setItem('indexttsScriptCanvasTimelineHeight', String(this.scriptCanvasState.scriptCanvasTimelineHeight));
        } catch (error) {
            console.warn('Failed to persist script canvas timeline height:', error);
        }
    }
};

IndexTTSApp.prototype.applyScriptCanvasTimelineHeight = function() {
    const workspace = document.getElementById('studio-canvas-workspace');
    if (!workspace) {
        return;
    }

    if (!this.scriptCanvasState.scriptCanvasTimelineExpanded) {
        workspace.style.removeProperty('--script-canvas-timeline-height');
        workspace.classList.remove('timeline-maximized');
        return;
    }

    const { minHeight, maxHeight } = this.getScriptCanvasTimelineHeightBounds();
    this.scriptCanvasState.scriptCanvasTimelineHeight = Math.round(Math.min(
        maxHeight,
        Math.max(minHeight, Number(this.scriptCanvasState.scriptCanvasTimelineHeight) || this.getScriptCanvasTimelineDefaultHeight()),
    ));
    workspace.style.setProperty('--script-canvas-timeline-height', `${this.scriptCanvasState.scriptCanvasTimelineHeight}px`);
    const workspaceHeight = workspace.getBoundingClientRect?.().height || 0;
    workspace.classList.toggle(
        'timeline-maximized',
        Boolean(workspaceHeight) && workspaceHeight - this.scriptCanvasState.scriptCanvasTimelineHeight <= 72,
    );
};

IndexTTSApp.prototype.startScriptCanvasTimelineResize = function(clientY) {
    const shell = document.getElementById('script-canvas-timeline-shell');
    if (!shell) {
        return;
    }

    if (!this.scriptCanvasState.scriptCanvasTimelineExpanded) {
        this.scriptCanvasState.scriptCanvasTimelineExpanded = true;
        try {
            localStorage.setItem('indexttsScriptCanvasTimelineExpanded', 'true');
        } catch (error) {
            console.warn('Failed to persist script canvas timeline state:', error);
        }
        this.applyScriptCanvasTimelineState();
    }

    this.scriptCanvasState.scriptCanvasTimelineResizeState = {
        startY: clientY,
        startHeight: Number(this.scriptCanvasState.scriptCanvasTimelineHeight) || shell.getBoundingClientRect().height || this.getScriptCanvasTimelineDefaultHeight(),
    };
    document.body.classList.add('script-canvas-timeline-resizing');
};

IndexTTSApp.prototype.updateScriptCanvasTimelineResize = function(clientY) {
    if (!this.scriptCanvasState.scriptCanvasTimelineResizeState) {
        return;
    }

    const { startY, startHeight } = this.scriptCanvasState.scriptCanvasTimelineResizeState;
    const nextHeight = startHeight + (startY - clientY);
    this.setScriptCanvasTimelineHeight(nextHeight);
};

IndexTTSApp.prototype.stopScriptCanvasTimelineResize = function() {
    if (!this.scriptCanvasState.scriptCanvasTimelineResizeState) {
        return;
    }

    this.scriptCanvasState.scriptCanvasTimelineResizeState = null;
    document.body.classList.remove('script-canvas-timeline-resizing');
    this.setScriptCanvasTimelineHeight(this.scriptCanvasState.scriptCanvasTimelineHeight, { persist: true });
};

IndexTTSApp.prototype.getScriptCanvasSourceEditorHeightBounds = function() {
    const content = document.querySelector('.script-canvas-editor-column .section-content');
    const viewportHeight = typeof window !== 'undefined' ? window.innerHeight || 900 : 900;
    const contentHeight = content?.getBoundingClientRect?.().height || Math.max(420, viewportHeight - 180);
    const minHeight = 112;
    const reservedCanvasHeight = Math.max(64, Math.min(112, contentHeight * 0.06));
    const maxHeight = Math.max(
        minHeight,
        Math.min(
            viewportHeight * 0.92,
            contentHeight - reservedCanvasHeight,
        ),
    );

    return {
        minHeight,
        maxHeight,
    };
};

IndexTTSApp.prototype.setScriptCanvasSourceEditorHeight = function(height, { persist = false } = {}) {
    const numericHeight = Number(height);
    if (!Number.isFinite(numericHeight)) {
        return;
    }

    const { minHeight, maxHeight } = this.getScriptCanvasSourceEditorHeightBounds();
    this.scriptCanvasState.scriptCanvasSourceEditorHeight = Math.round(Math.min(maxHeight, Math.max(minHeight, numericHeight)));
    this.applyScriptCanvasSourceEditorHeight();

    if (persist) {
        try {
            localStorage.setItem('indexttsScriptCanvasSourceEditorHeight', String(this.scriptCanvasState.scriptCanvasSourceEditorHeight));
        } catch (error) {
            console.warn('Failed to persist Script Canvas source editor height:', error);
        }
    }
};

IndexTTSApp.prototype.applyScriptCanvasSourceEditorHeight = function() {
    const panel = document.getElementById('script-canvas-raw-source-panel');
    const workspace = document.getElementById('studio-canvas-workspace');
    if (!panel) {
        workspace?.classList.remove('source-editor-maximized');
        return;
    }

    if (!panel.classList.contains('has-production-view') || !panel.open) {
        panel.style.removeProperty('--script-canvas-source-editor-height');
        workspace?.classList.remove('source-editor-maximized');
        return;
    }

    const { minHeight, maxHeight } = this.getScriptCanvasSourceEditorHeightBounds();
    this.scriptCanvasState.scriptCanvasSourceEditorHeight = Math.round(Math.min(
        maxHeight,
        Math.max(minHeight, Number(this.scriptCanvasState.scriptCanvasSourceEditorHeight) || 112),
    ));
    panel.style.setProperty('--script-canvas-source-editor-height', `${this.scriptCanvasState.scriptCanvasSourceEditorHeight}px`);
    workspace?.classList.toggle(
        'source-editor-maximized',
        this.scriptCanvasState.scriptCanvasSourceEditorHeight >= maxHeight - 12,
    );
};

IndexTTSApp.prototype.startScriptCanvasSourceEditorResize = function(clientY) {
    const panel = document.getElementById('script-canvas-raw-source-panel');
    const editor = document.getElementById('script-canvas-editor');
    if (!panel || !editor) {
        return;
    }

    if (!panel.open) {
        panel.open = true;
        panel.dataset.userExpanded = 'true';
    }

    this.applyScriptCanvasSourceEditorHeight();
    this.scriptCanvasState.scriptCanvasSourceEditorResizeState = {
        startY: clientY,
        startHeight: Number(this.scriptCanvasState.scriptCanvasSourceEditorHeight)
            || editor.getBoundingClientRect?.().height
            || 112,
    };
    document.body.classList.add('script-canvas-source-resizing');
};

IndexTTSApp.prototype.updateScriptCanvasSourceEditorResize = function(clientY) {
    if (!this.scriptCanvasState.scriptCanvasSourceEditorResizeState) {
        return;
    }

    const { startY, startHeight } = this.scriptCanvasState.scriptCanvasSourceEditorResizeState;
    const nextHeight = startHeight + (startY - clientY);
    this.setScriptCanvasSourceEditorHeight(nextHeight);
};

IndexTTSApp.prototype.stopScriptCanvasSourceEditorResize = function() {
    if (!this.scriptCanvasState.scriptCanvasSourceEditorResizeState) {
        return;
    }

    this.scriptCanvasState.scriptCanvasSourceEditorResizeState = null;
    document.body.classList.remove('script-canvas-source-resizing');
    this.setScriptCanvasSourceEditorHeight(this.scriptCanvasState.scriptCanvasSourceEditorHeight, { persist: true });
};

IndexTTSApp.prototype.applyScriptCanvasTimelineState = function() {
    const workspace = document.getElementById('studio-canvas-workspace');
    const shell = document.getElementById('script-canvas-timeline-shell');
    const toggle = document.getElementById('script-canvas-timeline-toggle');
    const expanded = Boolean(this.scriptCanvasState.scriptCanvasTimelineExpanded);

    if (workspace) {
        workspace.classList.toggle('timeline-expanded', expanded);
    }
    if (shell) {
        shell.classList.toggle('expanded', expanded);
        shell.classList.toggle('collapsed', !expanded);
    }
    if (toggle) {
        toggle.setAttribute('aria-expanded', String(expanded));
        toggle.setAttribute('aria-label', expanded ? 'Collapse timeline drawer' : 'Expand timeline drawer');
        toggle.setAttribute('title', expanded ? 'Collapse timeline drawer' : 'Expand timeline drawer');
        toggle.innerHTML = expanded
            ? '<i class="fas fa-chevron-down"></i>'
            : '<i class="fas fa-chevron-up"></i>';
    }

    this.applyScriptCanvasTimelineHeight();

    if (typeof this.renderScriptCanvasTimelineSummary === 'function') {
        this.renderScriptCanvasTimelineSummary();
    }
};

IndexTTSApp.prototype.toggleScriptCanvasTimelinePanel = function() {
    this.scriptCanvasState.scriptCanvasTimelineExpanded = !Boolean(this.scriptCanvasState.scriptCanvasTimelineExpanded);
    try {
        localStorage.setItem('indexttsScriptCanvasTimelineExpanded', String(this.scriptCanvasState.scriptCanvasTimelineExpanded));
    } catch (error) {
        console.warn('Failed to persist script canvas timeline state:', error);
    }

    this.applyScriptCanvasTimelineState();

    if (this.scriptCanvasState.scriptCanvasTimelineExpanded && typeof this.loadTimelineProjects === 'function') {
        this.loadTimelineProjects().catch((error) => {
            console.error('Failed to refresh timeline projects for script canvas drawer:', error);
        });
    }
};

IndexTTSApp.prototype.setStudioToolMode = function(mode) {
    const validModes = ['edit', 'chapters', 'voices'];
    const nextMode = validModes.includes(mode) ? mode : 'edit';
    const isSameActiveMode = this.layoutState.studioToolMode === nextMode && !this.layoutState.studioToolPanelCollapsed;
    this.layoutState.studioToolMode = nextMode;
    if (isSameActiveMode) {
        this.layoutState.studioToolPanelCollapsed = true;
        try {
            localStorage.setItem('indexttsStudioToolPanelCollapsed', 'true');
        } catch (error) {
            console.warn('Failed to persist studio tool panel state:', error);
        }
        this.applyStudioToolPanelState();
        return;
    }
    if (this.layoutState.studioToolMode === 'voices' && typeof this.renderScriptCanvasCastOptions === 'function') {
        this.renderScriptCanvasCastOptions();
        if (!this.scriptCanvasState.scriptCanvasVoiceBrowserLibraryRequested && typeof this.loadSpeakers === 'function') {
            this.scriptCanvasState.scriptCanvasVoiceBrowserLibraryRequested = true;
            this.loadSpeakers({ includeSyntheticStatus: false }).catch((error) => {
                console.warn('Failed to refresh Script Canvas voice browser:', error);
            });
        }
    }
    if (this.layoutState.studioToolPanelCollapsed) {
        this.layoutState.studioToolPanelCollapsed = false;
        try {
            localStorage.setItem('indexttsStudioToolPanelCollapsed', 'false');
        } catch (error) {
            console.warn('Failed to persist studio tool panel state:', error);
        }
    }
    this.applyStudioToolPanelState();
};

IndexTTSApp.prototype.toggleStudioToolPanelCollapsed = function() {
    this.layoutState.studioToolPanelCollapsed = !Boolean(this.layoutState.studioToolPanelCollapsed);
    try {
        localStorage.setItem('indexttsStudioToolPanelCollapsed', String(this.layoutState.studioToolPanelCollapsed));
    } catch (error) {
        console.warn('Failed to persist studio tool panel state:', error);
    }
    this.applyStudioToolPanelState();
};

IndexTTSApp.prototype.persistTimelineTrackUiState = function() {
    try {
        localStorage.setItem('indexttsTimelineTrackUiState', JSON.stringify(this.timelineState.timelineTrackUiState || {}));
    } catch (error) {
        console.warn('Failed to persist timeline track UI state:', error);
    }
};

IndexTTSApp.prototype.getCollapsibleSectionKey = function(section) {
    if (!section) {
        return '';
    }

    if (section.dataset.sectionKey) {
        return section.dataset.sectionKey;
    }

    const tabId = section.closest('.tab-pane')?.id || 'workspace';
    const headingText = section.querySelector('.section-header h3')?.textContent?.trim() || 'section';
    const normalizedHeading = headingText.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return `${tabId}:${normalizedHeading || 'section'}`;
};

IndexTTSApp.prototype.setSectionCollapsed = function(section, collapsed, options = {}) {
    const header = section?.querySelector(':scope > .section-header, :scope > .studio-panel-header');
    const content = section?.querySelector(':scope > .section-content, :scope > .collapsible-content, :scope > .studio-panel-body');
    const toggleButton = section?.querySelector('.section-collapse-toggle');
    if (!section || !header || !content) {
        return;
    }

    const normalizedCollapsed = Boolean(collapsed);
    section.classList.toggle('section-collapsed', normalizedCollapsed);
    section.classList.toggle('expanded', !normalizedCollapsed);
    content.hidden = normalizedCollapsed;
    content.style.display = normalizedCollapsed ? 'none' : '';
    content.classList.toggle('show', !normalizedCollapsed);
    if (toggleButton) {
        toggleButton.setAttribute('aria-expanded', String(!normalizedCollapsed));
        toggleButton.setAttribute('title', normalizedCollapsed ? 'Expand section' : 'Collapse section');
    }

    if (!options.skipPersist) {
        this.layoutState.sectionCollapseState = this.layoutState.sectionCollapseState || {};
        this.layoutState.sectionCollapseState[this.getCollapsibleSectionKey(section)] = normalizedCollapsed;
        this.persistSectionCollapseState();
    }
};

IndexTTSApp.prototype.toggleSectionCollapsed = function(section) {
    if (!section) {
        return;
    }

    const isCollapsed = section.classList.contains('section-collapsed');
    this.setSectionCollapsed(section, !isCollapsed);
};

IndexTTSApp.prototype.setupCollapsibleSections = function() {
    document.querySelectorAll('.studio-panel, .workflow-section, .results-section').forEach((section) => {
        if (section.dataset.collapsibleReady === 'true') {
            return;
        }
        if (section.classList.contains('sidebar-context-panel')) {
            return;
        }
        if (section.closest('.script-canvas-layout')) {
            return;
        }

        const header = section.querySelector(':scope > .section-header, :scope > .studio-panel-header');
        const content = section.querySelector(':scope > .section-content, :scope > .collapsible-content, :scope > .studio-panel-body');
        if (!header || !content) {
            return;
        }

        section.dataset.collapsibleReady = 'true';
        section.classList.add('is-collapsible-section');

        let actions = header.querySelector(':scope > .section-actions');
        if (!actions) {
            actions = document.createElement('div');
            actions.className = 'section-actions section-actions-collapse';
            header.appendChild(actions);
        }

        const toggleButton = document.createElement('button');
        toggleButton.type = 'button';
        toggleButton.className = 'btn btn-secondary btn-small section-collapse-toggle';
        toggleButton.setAttribute('aria-label', 'Toggle section');
        toggleButton.innerHTML = '<i class="fas fa-chevron-down"></i>';
        actions.appendChild(toggleButton);

        toggleButton.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            this.toggleSectionCollapsed(section);
        });

        const collapseKey = this.getCollapsibleSectionKey(section);
        const hasStoredState = Object.prototype.hasOwnProperty.call(this.layoutState.sectionCollapseState || {}, collapseKey);
        const defaultCollapsed = section.dataset.defaultCollapsed === 'true' || content.style.display === 'none' || content.hidden;
        this.setSectionCollapsed(section, hasStoredState ? Boolean(this.layoutState.sectionCollapseState[collapseKey]) : defaultCollapsed, { skipPersist: true });
    });
};

IndexTTSApp.prototype.setTimelineZoom = function(nextValue) {
    const clamped = Math.min(260, Math.max(60, Math.round(Number(nextValue) || 140)));
    if (clamped === this.timelineState.timelinePixelsPerSecond) {
        return;
    }

    this.timelineState.timelinePixelsPerSecond = clamped;
    try {
        localStorage.setItem('indexttsTimelineZoom', String(clamped));
    } catch (error) {
        console.warn('Failed to persist timeline zoom:', error);
    }

    if (this.timelineState.currentTimelineProject && typeof this.renderTimelineProject === 'function') {
        this.renderTimelineProject();
    }
    if (this.timelineState.currentTimelineProject && typeof this.renderScriptCanvasTimelineSummary === 'function') {
        this.renderScriptCanvasTimelineSummary();
    }
};

IndexTTSApp.prototype.adjustTimelineZoom = function(step) {
    this.setTimelineZoom(this.timelineState.timelinePixelsPerSecond + step);
};

IndexTTSApp.prototype.fitTimelineZoomToProject = function() {
    if (!this.timelineState.currentTimelineProject) {
        return;
    }

    const shell = document.getElementById('timeline-editor-shell')
        || document.querySelector('.script-canvas-timeline-editor-shell')
        || document.querySelector('.script-canvas-timeline-scroll');
    const totalDuration = typeof this.getTimelineVisualDuration === 'function' ? this.getTimelineVisualDuration() : 8;
    const availableWidth = Math.max(420, (shell?.clientWidth || 1080) - 280);
    const suggestedZoom = availableWidth / Math.max(totalDuration, 1);
    this.setTimelineZoom(suggestedZoom);
};

IndexTTSApp.prototype.getTimelineTrackUiKey = function(trackId) {
    return `${this.timelineState.currentTimelineProjectId || 'timeline'}:${trackId || 'track'}`;
};

IndexTTSApp.prototype.isTimelineTrackCollapsed = function(trackId) {
    const key = this.getTimelineTrackUiKey(trackId);
    return Boolean(this.timelineState.timelineTrackUiState?.[key]?.collapsed);
};

IndexTTSApp.prototype.toggleTimelineTrackCollapsed = function(trackId) {
    if (!trackId) {
        return;
    }

    const key = this.getTimelineTrackUiKey(trackId);
    const currentState = this.timelineState.timelineTrackUiState?.[key] || {};
    this.timelineState.timelineTrackUiState = this.timelineState.timelineTrackUiState || {};
    this.timelineState.timelineTrackUiState[key] = {
        ...currentState,
        collapsed: !Boolean(currentState.collapsed),
    };
    this.persistTimelineTrackUiState();
    if (typeof this.renderTimelineProject === 'function') {
        this.renderTimelineProject();
    }
    if (typeof this.renderScriptCanvasTimelineSummary === 'function') {
        this.renderScriptCanvasTimelineSummary();
    }
};

IndexTTSApp.prototype.isTimelineTrackLocked = function(trackId) {
    const key = this.getTimelineTrackUiKey(trackId);
    return Boolean(this.timelineState.timelineTrackUiState?.[key]?.locked);
};

IndexTTSApp.prototype.toggleTimelineTrackLocked = function(trackId) {
    if (!trackId) {
        return;
    }

    const key = this.getTimelineTrackUiKey(trackId);
    const currentState = this.timelineState.timelineTrackUiState?.[key] || {};
    this.timelineState.timelineTrackUiState = this.timelineState.timelineTrackUiState || {};
    this.timelineState.timelineTrackUiState[key] = {
        ...currentState,
        locked: !Boolean(currentState.locked),
    };
    this.persistTimelineTrackUiState();
    if (typeof this.renderTimelineProject === 'function') {
        this.renderTimelineProject();
    }
    if (typeof this.renderScriptCanvasTimelineSummary === 'function') {
        this.renderScriptCanvasTimelineSummary();
    }
};
