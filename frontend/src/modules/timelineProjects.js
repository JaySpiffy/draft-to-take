IndexTTSApp.prototype.clearActiveTimelineProjectState = function({
    clearSavedProjects = false,
    clearPendingRoute = false,
    render = true,
} = {}) {
    this.stopTimelinePlayback({ resetTime: true, release: true });
    this.timelineState.currentTimelineProjectId = null;
    this.timelineState.currentTimelineProject = null;
    this.timelineState.selectedTimelineTrackId = null;
    this.timelineState.selectedTimelineSegmentId = null;
    this.timelineState.currentTimelineExportFilename = null;
    this.timelineState.currentTimelineExportStamp = 0;
    this.timelineState.currentTimelineExportLeadingTrimMs = 0;
    this.timelineState.currentTimelineExportTrailingTrimMs = 0;
    this.timelineState.timelineWaveformCache = {};
    this.timelineState.timelineTrackUiState = {};
    this.timelineState.timelineExportDirty = true;
    this.resetTimelineHistoryForProject?.('');
    this.resetProductionStudioWorkspaceState?.({ render: false });

    if (clearPendingRoute) {
        this.layoutState.pendingTimelineRouteProjectId = null;
    }
    if (clearSavedProjects) {
        this.timelineState.timelineProjects = [];
    }

    if (!render) {
        return;
    }

    this.renderTimelineProjectOptions?.();
    this.renderTimelineProject?.();
    this.renderScriptCanvasTimelineSummary?.();
    this.renderProductionStudioWorkspace?.();
};

IndexTTSApp.prototype.loadTimelineProjects = async function() {
    try {
        const response = await this.apiRequest('/timeline/list', { suppressErrorNotification: true });
        this.timelineState.timelineProjects = response.details?.projects || [];
        this.renderTimelineProjectOptions();
        if (typeof this.renderScriptCanvasTimelineSummary === 'function') {
            this.renderScriptCanvasTimelineSummary();
        }

        if (this.timelineState.currentTimelineProjectId) {
            const stillExists = this.timelineState.timelineProjects.some((project) => project.project_id === this.timelineState.currentTimelineProjectId);
            if (!stillExists) {
                this.clearScriptCanvasTimelineReference?.(this.timelineState.currentTimelineProjectId);
                this.clearActiveTimelineProjectState({ render: true });
            }
        }

        if (this.layoutState.pendingTimelineRouteProjectId && !this.timelineState.currentTimelineProjectId) {
            const routeProjectExists = this.timelineState.timelineProjects.some((project) => project.project_id === this.layoutState.pendingTimelineRouteProjectId);
            if (routeProjectExists) {
                const projectId = this.layoutState.pendingTimelineRouteProjectId;
                this.layoutState.pendingTimelineRouteProjectId = null;
                await this.loadTimelineProject(projectId);
            }
        }
    } catch (error) {
        console.error('Failed to load timeline projects:', error);
        this.timelineState.timelineProjects = [];
        this.renderTimelineProjectOptions?.();
        this.renderScriptCanvasTimelineSummary?.();
    }
};

IndexTTSApp.prototype.loadTimelineProject = async function(projectId, options = {}) {
    if (!projectId) {
        this.clearActiveTimelineProjectState({ render: true });
        return;
    }

    if (this.timelineState.timelinePlaybackProjectId && this.timelineState.timelinePlaybackProjectId !== projectId) {
        this.stopTimelinePlayback({ resetTime: true, release: true });
    }

    const previousProjectId = this.timelineState.currentTimelineProjectId;
    const response = await this.apiRequest(`/timeline/${projectId}`, options);
    this.timelineState.currentTimelineProjectId = response.project.project_id;
    this.timelineState.currentTimelineProject = response.project;
    this.syncProductionStudioStateFromTimelineProject?.(response.project);
    if (this.pronunciationState) {
        this.pronunciationState.projectEntries = this.normalizePronunciationEntries?.(
            response.project.pronunciation_entries || [],
            'project',
        ) || [];
        this.pronunciationState.editingEntryId = '';
        this.pronunciationState.previewResult = null;
        this.renderPronunciationDictionary?.();
    }
    this.timelineState.currentTimelineExportFilename = null;
    this.timelineState.currentTimelineExportStamp = 0;
    this.timelineState.currentTimelineExportLeadingTrimMs = 0;
    this.timelineState.currentTimelineExportTrailingTrimMs = 0;
    this.timelineState.timelineWaveformCache = {};
    this.timelineState.timelineExportDirty = true;
    if (previousProjectId !== this.timelineState.currentTimelineProjectId) {
        this.resetTimelineHistoryForProject?.(this.timelineState.currentTimelineProjectId);
    } else {
        this.updateTimelineHistoryControls?.();
    }
    this.syncCurrentTimelineProjectListEntry();

    if (!this.findTimelineTrack(this.timelineState.selectedTimelineTrackId)) {
        this.timelineState.selectedTimelineTrackId = this.timelineState.currentTimelineProject.tracks?.[0]?.track_id || null;
    }

    const selectedSegment = this.findTimelineSegment(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
    if (!selectedSegment) {
        this.timelineState.selectedTimelineSegmentId = null;
    }

    this.renderTimelineProjectOptions();
    this.renderTimelineProject();
    if (typeof this.renderScriptCanvasTimelineSummary === 'function') {
        this.renderScriptCanvasTimelineSummary();
    }
    this.renderScriptCanvasLinePreview?.();
    if (this.layoutState?.currentPage === 'cast-world') {
        this.renderProductionStudioWorkspace?.();
    }
};

IndexTTSApp.prototype.createBlankTimelineProject = async function() {
    const projectNameInput = document.getElementById('timeline-project-name');
    const projectName = (projectNameInput?.value || '').trim() || `timeline-${Date.now()}`;

    try {
        const response = await this.apiRequest('/timeline/create', {
            method: 'POST',
            body: JSON.stringify({
                project_name: projectName,
                description: 'Created from the Script Canvas timeline',
                production_language: 'en',
                dialogue_engine_selection: this.getEffectiveDialogueEngineSelection?.()
                    || { provider_id: 'indextts2' },
                pronunciation_entries: this.getProjectPronunciationEntriesForSave?.() || [],
            }),
        });

        if (projectNameInput) {
            projectNameInput.value = response.project.project_name;
        }

        await this.loadTimelineProjects();
        await this.loadTimelineProject(response.project.project_id);
        this.switchTab('timeline-editor');
        this.showNotification('Success', `Created timeline ${response.project.project_name}`, 'success');
    } catch (error) {
        console.error('Failed to create blank timeline project:', error);
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.importSelectedConversationToTimeline = async function() {
    if (!this.projectState.currentConversationId) {
        this.showNotification('Warning', 'Select a conversation in the results tab first', 'warning');
        return;
    }

    const projectNameInput = document.getElementById('timeline-project-name');
    const projectName = (projectNameInput?.value || '').trim() || `conversation-${this.projectState.currentConversationId.substring(0, 8)}-timeline`;

    try {
        const response = await this.apiRequest(`/timeline/create/${this.projectState.currentConversationId}`, {
            method: 'POST',
            body: JSON.stringify({
                project_name: projectName,
                description: `Imported from conversation ${this.projectState.currentConversationId}`,
                conversation_id: this.projectState.currentConversationId,
                production_language: 'en',
                pronunciation_entries: this.getProjectPronunciationEntriesForSave?.() || [],
            }),
        });

        if (projectNameInput) {
            projectNameInput.value = response.project.project_name;
        }

        await this.loadTimelineProjects();
        await this.loadTimelineProject(response.project.project_id);
        this.switchTab('timeline-editor');
        this.showNotification('Success', 'Conversation imported into the Script Canvas timeline', 'success');
    } catch (error) {
        console.error('Failed to import conversation into timeline:', error);
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.openSelectedConversationInTimeline = async function() {
    this.switchTab('timeline-editor');
    await this.importSelectedConversationToTimeline();
};

IndexTTSApp.prototype.loadSelectedTimelineProject = async function() {
    const select = document.getElementById('timeline-project-select');
    const projectId = select?.value || this.timelineState.currentTimelineProjectId;

    if (!projectId) {
        this.showNotification('Warning', 'Choose a timeline project to load', 'warning');
        return;
    }

    try {
        await this.loadTimelineProject(projectId);
        this.showNotification('Success', 'Timeline project loaded', 'success');
    } catch (error) {
        console.error('Failed to load selected timeline project:', error);
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.deleteSelectedTimelineProject = async function() {
    const select = document.getElementById('timeline-project-select');
    const projectId = select?.value || this.timelineState.currentTimelineProjectId;

    if (!projectId) {
        this.showNotification('Warning', 'Choose a timeline project to delete', 'warning');
        return;
    }

    if (!window.confirm('Delete this timeline project? This removes the saved layout but not the original conversation files.')) {
        return;
    }

    try {
        await this.apiRequest(`/timeline/${projectId}`, { method: 'DELETE' });
        this.clearScriptCanvasTimelineReference?.(projectId, { persist: false });

        if (projectId === this.timelineState.currentTimelineProjectId) {
            this.clearActiveTimelineProjectState({ render: true });
        }

        await this.loadTimelineProjects();
        this.scheduleDraftSessionPersist?.();
        this.renderTimelineProject();
        this.showNotification('Success', 'Timeline project deleted', 'success');
    } catch (error) {
        console.error('Failed to delete timeline project:', error);
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.findTimelineTrack = function(trackId) {
    if (!this.timelineState.currentTimelineProject || !trackId) {
        return null;
    }

    return (this.timelineState.currentTimelineProject.tracks || []).find((track) => track.track_id === trackId) || null;
};

IndexTTSApp.prototype.findTimelineSegment = function(trackId, segmentId) {
    const track = this.findTimelineTrack(trackId);
    if (!track || !segmentId) {
        return null;
    }

    return (track.segments || []).find((segment) => segment.segment_id === segmentId) || null;
};

IndexTTSApp.prototype.replaceTimelineSegmentInCurrentProject = function(trackId, segmentId, nextSegment) {
    if (!this.timelineState.currentTimelineProject || !segmentId || !nextSegment) {
        return false;
    }

    const resolvedTrackId = trackId || nextSegment.track_id;
    const track = this.findTimelineTrack(resolvedTrackId);
    if (!track || !Array.isArray(track.segments)) {
        return false;
    }

    const segmentIndex = track.segments.findIndex((segment) => segment.segment_id === segmentId);
    if (segmentIndex < 0) {
        return false;
    }

    track.segments[segmentIndex] = {
        ...track.segments[segmentIndex],
        ...nextSegment,
    };

    this.recalculateTimelineProjectDuration?.();
    return true;
};
