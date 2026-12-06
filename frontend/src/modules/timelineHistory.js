const TIMELINE_HISTORY_LIMIT = 40;

function cloneTimelineProjectForHistory(project) {
    if (!project || typeof project !== 'object') {
        return null;
    }
    try {
        return JSON.parse(JSON.stringify(project));
    } catch (error) {
        console.warn('Failed to clone timeline project for history:', error);
        return null;
    }
}

function getHistoryLabel(entry, fallback = 'timeline edit') {
    return String(entry?.label || fallback || 'timeline edit').trim();
}

function isTimelineTextInputTarget(target) {
    if (!target) {
        return false;
    }
    const tagName = String(target.tagName || '').toLowerCase();
    return tagName === 'input'
        || tagName === 'textarea'
        || tagName === 'select'
        || Boolean(target.isContentEditable)
        || Boolean(target.closest?.('[contenteditable="true"]'));
}

function isTimelineMenuOpenKey(event) {
    return event?.key === 'ContextMenu' || (event?.shiftKey && event?.key === 'F10');
}

function getVisibleTimelineSegmentElement(trackId, segmentId) {
    if (!trackId || !segmentId) {
        return null;
    }
    const trackSelector = CSS.escape(String(trackId));
    const segmentSelector = CSS.escape(String(segmentId));
    const candidates = document.querySelectorAll(
        `.timeline-track-segment[data-track-id="${trackSelector}"][data-segment-id="${segmentSelector}"]`,
    );
    return Array.from(candidates).find((candidate) => {
        const rect = candidate.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && candidate.offsetParent !== null;
    }) || null;
}

function getSelectedTimelineJoinTarget(track, segment) {
    if (!track || !segment || String(segment.segment_type || track.track_type || 'dialogue') === 'visual') {
        return null;
    }
    const ordered = [...(track.segments || [])].sort((left, right) => (
        Number(left.start_time || 0) - Number(right.start_time || 0)
    ));
    const index = ordered.findIndex((item) => item.segment_id === segment.segment_id);
    const next = index >= 0 ? ordered[index + 1] : null;
    if (!next || segment.locked || next.locked) {
        return null;
    }
    const mediaType = String(segment.segment_type || track.track_type || 'dialogue');
    const nextMediaType = String(next.segment_type || track.track_type || 'dialogue');
    return mediaType === nextMediaType ? next : null;
}

IndexTTSApp.prototype.ensureTimelineHistoryState = function() {
    if (!Array.isArray(this.timelineState.timelineUndoStack)) {
        this.timelineState.timelineUndoStack = [];
    }
    if (!Array.isArray(this.timelineState.timelineRedoStack)) {
        this.timelineState.timelineRedoStack = [];
    }
    if (typeof this.timelineState.timelineHistoryBusy !== 'boolean') {
        this.timelineState.timelineHistoryBusy = false;
    }
    if (!this.timelineState.timelineHistoryProjectId && this.timelineState.currentTimelineProjectId) {
        this.timelineState.timelineHistoryProjectId = this.timelineState.currentTimelineProjectId;
    }
};

IndexTTSApp.prototype.resetTimelineHistoryForProject = function(projectId = '') {
    this.timelineState.timelineHistoryProjectId = String(projectId || '').trim();
    this.timelineState.timelineUndoStack = [];
    this.timelineState.timelineRedoStack = [];
    this.timelineState.timelineHistoryBusy = false;
    this.updateTimelineHistoryControls?.();
};

IndexTTSApp.prototype.captureTimelineHistory = function(label = 'Timeline edit') {
    this.ensureTimelineHistoryState?.();
    if (!this.timelineState.currentTimelineProjectId || !this.timelineState.currentTimelineProject) {
        return null;
    }

    if (this.timelineState.timelineHistoryProjectId && this.timelineState.timelineHistoryProjectId !== this.timelineState.currentTimelineProjectId) {
        this.resetTimelineHistoryForProject?.(this.timelineState.currentTimelineProjectId);
    } else {
        this.timelineState.timelineHistoryProjectId = this.timelineState.currentTimelineProjectId;
    }

    const project = cloneTimelineProjectForHistory(this.timelineState.currentTimelineProject);
    if (!project) {
        return null;
    }

    const entry = {
        projectId: this.timelineState.currentTimelineProjectId,
        label: String(label || 'Timeline edit').trim() || 'Timeline edit',
        project,
        selectedTrackId: this.timelineState.selectedTimelineTrackId || null,
        selectedSegmentId: this.timelineState.selectedTimelineSegmentId || null,
        capturedAt: Date.now(),
    };

    this.timelineState.timelineUndoStack.push(entry);
    if (this.timelineState.timelineUndoStack.length > TIMELINE_HISTORY_LIMIT) {
        this.timelineState.timelineUndoStack.splice(0, this.timelineState.timelineUndoStack.length - TIMELINE_HISTORY_LIMIT);
    }
    this.timelineState.timelineRedoStack = [];
    this.updateTimelineHistoryControls?.();
    return entry;
};

IndexTTSApp.prototype.removeTimelineHistoryEntry = function(entry) {
    if (!entry || !Array.isArray(this.timelineState.timelineUndoStack)) {
        return;
    }
    const index = this.timelineState.timelineUndoStack.lastIndexOf(entry);
    if (index >= 0) {
        this.timelineState.timelineUndoStack.splice(index, 1);
        this.updateTimelineHistoryControls?.();
    }
};

IndexTTSApp.prototype.runTimelineHistoryMutation = async function(label, mutationFn) {
    if (typeof mutationFn !== 'function') {
        return undefined;
    }

    const entry = this.captureTimelineHistory?.(label);
    try {
        const result = await mutationFn();
        this.updateTimelineHistoryControls?.();
        return result;
    } catch (error) {
        this.removeTimelineHistoryEntry?.(entry);
        throw error;
    }
};

IndexTTSApp.prototype.restoreTimelineHistoryEntry = async function(entry, direction = 'undo') {
    if (!entry?.projectId || !entry.project) {
        this.showNotification?.('Timeline History', 'No timeline snapshot is available to restore.', 'warning');
        return false;
    }

    const activeProject = this.timelineState.currentTimelineProject;
    const activeProjectId = this.timelineState.currentTimelineProjectId || entry.projectId;
    const currentSnapshot = cloneTimelineProjectForHistory(activeProject);
    const currentEntry = currentSnapshot && activeProjectId === entry.projectId
        ? {
            projectId: activeProjectId,
            label: direction === 'undo' ? `Redo ${getHistoryLabel(entry)}` : `Undo ${getHistoryLabel(entry)}`,
            project: currentSnapshot,
            selectedTrackId: this.timelineState.selectedTimelineTrackId || null,
            selectedSegmentId: this.timelineState.selectedTimelineSegmentId || null,
            capturedAt: Date.now(),
        }
        : null;

    const pushCurrentSnapshot = () => {
        if (!currentEntry) {
            return;
        }
        if (direction === 'undo') {
            this.timelineState.timelineRedoStack.push(currentEntry);
            if (this.timelineState.timelineRedoStack.length > TIMELINE_HISTORY_LIMIT) {
                this.timelineState.timelineRedoStack.splice(0, this.timelineState.timelineRedoStack.length - TIMELINE_HISTORY_LIMIT);
            }
        } else {
            this.timelineState.timelineUndoStack.push(currentEntry);
            if (this.timelineState.timelineUndoStack.length > TIMELINE_HISTORY_LIMIT) {
                this.timelineState.timelineUndoStack.splice(0, this.timelineState.timelineUndoStack.length - TIMELINE_HISTORY_LIMIT);
            }
        }
    };

    const restoringLabel = direction === 'redo' ? 'Redoing timeline edit' : 'Undoing timeline edit';
    try {
        this.showOperationStatus?.(
            'timeline-history-restore',
            restoringLabel,
            `Restoring "${getHistoryLabel(entry)}" from the saved timeline snapshot.`,
            { progress: 45 },
        );
        const response = await this.apiRequest(`/timeline/${entry.projectId}/restore-snapshot`, {
            method: 'POST',
            body: JSON.stringify({ project: entry.project }),
        });

        pushCurrentSnapshot();
        this.timelineState.currentTimelineProjectId = response.project?.project_id || entry.projectId;
        this.timelineState.currentTimelineProject = response.project || cloneTimelineProjectForHistory(entry.project);
        this.timelineState.currentTimelineExportFilename = null;
        this.timelineState.currentTimelineExportStamp = 0;
        this.timelineState.currentTimelineExportLeadingTrimMs = 0;
        this.timelineState.currentTimelineExportTrailingTrimMs = 0;
        this.timelineState.timelineWaveformCache = {};
        this.timelineState.timelineExportDirty = true;
        this.timelineState.selectedTimelineTrackId = entry.selectedTrackId || this.timelineState.currentTimelineProject?.tracks?.[0]?.track_id || null;
        if (!this.findTimelineSegment?.(this.timelineState.selectedTimelineTrackId, entry.selectedSegmentId)) {
            this.timelineState.selectedTimelineSegmentId = null;
        } else {
            this.timelineState.selectedTimelineSegmentId = entry.selectedSegmentId;
        }

        this.syncCurrentTimelineProjectListEntry?.();
        this.renderTimelineProjectOptions?.();
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderScriptCanvasLinePreview?.();
        this.updateTimelineHistoryControls?.();
        this.finishOperationStatus?.(
            'timeline-history-restore',
            direction === 'redo' ? 'Timeline edit redone' : 'Timeline edit undone',
            `Restored "${getHistoryLabel(entry)}".`,
            { progress: 100 },
        );
        if (!this.finishOperationStatus) {
            this.showNotification?.(
                'Timeline History',
                direction === 'redo' ? `Redid ${getHistoryLabel(entry)}.` : `Undid ${getHistoryLabel(entry)}.`,
                'success',
            );
        }
        return true;
    } catch (error) {
        console.error('Failed to restore timeline history snapshot:', error);
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                'timeline-history-restore',
                'Timeline history failed',
                error.message || 'Could not restore the timeline snapshot.',
                { type: 'error', durationMs: 7000 },
            );
        } else {
            this.showNotification?.('Timeline History', error.message || 'Could not restore the timeline snapshot.', 'error');
        }
        this.updateTimelineHistoryControls?.();
        return false;
    }
};

IndexTTSApp.prototype.undoTimelineEdit = async function() {
    this.ensureTimelineHistoryState?.();
    if (this.timelineState.timelineHistoryBusy) {
        this.showNotification?.('Timeline History', 'Finish the current undo or redo first.', 'info');
        return false;
    }
    if (!this.timelineState.timelineUndoStack.length) {
        this.showNotification?.('Timeline History', 'Nothing to undo yet.', 'info');
        return false;
    }

    const entry = this.timelineState.timelineUndoStack.pop();
    this.timelineState.timelineHistoryBusy = true;
    this.updateTimelineHistoryControls?.();
    try {
        const restored = await this.restoreTimelineHistoryEntry?.(entry, 'undo');
        if (!restored) {
            this.timelineState.timelineUndoStack.push(entry);
            this.updateTimelineHistoryControls?.();
        }
        return restored;
    } finally {
        this.timelineState.timelineHistoryBusy = false;
        this.updateTimelineHistoryControls?.();
    }
};

IndexTTSApp.prototype.redoTimelineEdit = async function() {
    this.ensureTimelineHistoryState?.();
    if (this.timelineState.timelineHistoryBusy) {
        this.showNotification?.('Timeline History', 'Finish the current undo or redo first.', 'info');
        return false;
    }
    if (!this.timelineState.timelineRedoStack.length) {
        this.showNotification?.('Timeline History', 'Nothing to redo yet.', 'info');
        return false;
    }

    const entry = this.timelineState.timelineRedoStack.pop();
    this.timelineState.timelineHistoryBusy = true;
    this.updateTimelineHistoryControls?.();
    try {
        const restored = await this.restoreTimelineHistoryEntry?.(entry, 'redo');
        if (!restored) {
            this.timelineState.timelineRedoStack.push(entry);
            this.updateTimelineHistoryControls?.();
        }
        return restored;
    } finally {
        this.timelineState.timelineHistoryBusy = false;
        this.updateTimelineHistoryControls?.();
    }
};

IndexTTSApp.prototype.updateTimelineHistoryControls = function() {
    this.ensureTimelineHistoryState?.();
    const busy = Boolean(this.timelineState.timelineHistoryBusy);
    const canUndo = Boolean(!busy && this.timelineState.currentTimelineProjectId && this.timelineState.timelineUndoStack.length);
    const canRedo = Boolean(!busy && this.timelineState.currentTimelineProjectId && this.timelineState.timelineRedoStack.length);
    document.querySelectorAll('[data-timeline-command="undo"]').forEach((button) => {
        button.disabled = !canUndo;
        button.title = busy
            ? 'Restoring timeline snapshot...'
            : canUndo
            ? `Undo ${getHistoryLabel(this.timelineState.timelineUndoStack[this.timelineState.timelineUndoStack.length - 1])}`
            : 'Nothing to undo yet';
    });
    document.querySelectorAll('[data-timeline-command="redo"]').forEach((button) => {
        button.disabled = !canRedo;
        button.title = busy
            ? 'Restoring timeline snapshot...'
            : canRedo
            ? `Redo ${getHistoryLabel(this.timelineState.timelineRedoStack[this.timelineState.timelineRedoStack.length - 1])}`
            : 'Nothing to redo yet';
    });
};

IndexTTSApp.prototype.isTimelineCommandSurfaceActive = function() {
    if (this.layoutState.currentPage !== 'studio') {
        return false;
    }
    if (this.layoutState.currentTab === 'timeline-editor') {
        return true;
    }
    if (this.layoutState.currentTab !== 'script-canvas') {
        return false;
    }
    const pane = document.getElementById('script-canvas');
    return Boolean(pane?.classList.contains('active'));
};

IndexTTSApp.prototype.getTimelineCommandRegistry = function() {
    this.ensureTimelineHistoryState?.();
    const busy = Boolean(this.timelineState.timelineHistoryBusy);
    const hasSelection = Boolean(this.timelineState.selectedTimelineTrackId && this.timelineState.selectedTimelineSegmentId);
    const selectedSegment = this.findTimelineSegment?.(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
    const selectedTrack = this.findTimelineTrack?.(this.timelineState.selectedTimelineTrackId);
    const joinTarget = getSelectedTimelineJoinTarget(selectedTrack, selectedSegment);
    const trackLocked = Boolean(this.isTimelineTrackLocked?.(this.timelineState.selectedTimelineTrackId));
    return {
        undo: {
            label: 'Undo',
            icon: 'fa-rotate-left',
            shortcut: 'Ctrl+Z',
            enabled: !busy && Boolean(this.timelineState.timelineUndoStack?.length),
            run: () => this.undoTimelineEdit?.(),
        },
        redo: {
            label: 'Redo',
            icon: 'fa-rotate-right',
            shortcut: 'Ctrl+Y',
            enabled: !busy && Boolean(this.timelineState.timelineRedoStack?.length),
            run: () => this.redoTimelineEdit?.(),
        },
        play: {
            label: 'Play Clip',
            icon: 'fa-play',
            shortcut: 'Enter',
            enabled: !busy && hasSelection && Boolean(selectedSegment?.audio_filename),
            run: () => this.playTimelineSegment?.(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId),
        },
        split: {
            label: 'Split Clip',
            icon: 'fa-scissors',
            shortcut: 'S',
            enabled: !busy && hasSelection,
            run: () => this.splitSelectedTimelineSegment?.(),
        },
        duplicate: {
            label: 'Duplicate Clip',
            icon: 'fa-clone',
            shortcut: 'Ctrl+D',
            enabled: !busy && hasSelection && !trackLocked,
            run: () => this.duplicateSelectedTimelineSegment?.(),
        },
        joinNext: {
            label: 'Join Next',
            icon: 'fa-link',
            shortcut: 'J',
            enabled: !busy && hasSelection && !trackLocked && Boolean(joinTarget),
            run: () => this.joinScriptCanvasSelectedWithNextTimelineSegment?.(),
        },
        addBefore: {
            label: 'Add Before',
            icon: 'fa-plus',
            shortcut: '',
            enabled: !busy && hasSelection && typeof this.addScriptCanvasManualTimelineClip === 'function',
            run: () => this.addScriptCanvasManualTimelineClip?.('before'),
        },
        addAfter: {
            label: 'Add After',
            icon: 'fa-plus',
            shortcut: '',
            enabled: !busy && hasSelection && typeof this.addScriptCanvasManualTimelineClip === 'function',
            run: () => this.addScriptCanvasManualTimelineClip?.('after'),
        },
        rippleDelete: {
            label: 'Delete + Close Lane Gap',
            icon: 'fa-compress-arrows-alt',
            shortcut: 'Shift+Delete',
            enabled: !busy && hasSelection && !trackLocked && !Boolean(selectedSegment?.locked),
            dangerous: true,
            run: () => this.rippleDeleteSelectedTimelineSegment?.(),
        },
        delete: {
            label: 'Delete Clip',
            icon: 'fa-trash',
            shortcut: 'Delete',
            enabled: !busy && hasSelection,
            dangerous: true,
            run: () => {
                if (typeof this.deleteScriptCanvasSelectedTimelineSegment === 'function' && this.hasScriptCanvasTimelineSourceMetadata?.(selectedSegment)) {
                    return this.deleteScriptCanvasSelectedTimelineSegment();
                }
                return this.deleteSelectedTimelineSegment?.();
            },
        },
    };
};

IndexTTSApp.prototype.executeTimelineCommand = async function(commandId, context = {}) {
    if (context.trackId) {
        this.timelineState.selectedTimelineTrackId = context.trackId;
    }
    if (context.segmentId) {
        this.timelineState.selectedTimelineSegmentId = context.segmentId;
    }
    const registry = this.getTimelineCommandRegistry?.() || {};
    const command = registry[commandId];
    if (!command || !command.enabled || typeof command.run !== 'function') {
        return false;
    }
    this.hideTimelineContextMenu?.();
    await command.run();
    return true;
};

IndexTTSApp.prototype.showTimelineContextMenu = function(event, trackId, segmentId) {
    if (!trackId || !segmentId) {
        return;
    }
    event?.preventDefault?.();
    event?.stopPropagation?.();
    this.timelineState.selectedTimelineTrackId = trackId;
    this.timelineState.selectedTimelineSegmentId = segmentId;
    this.renderTimelineProject?.();
    this.renderScriptCanvasTimelineSummary?.();

    let menu = document.getElementById('timeline-segment-context-menu');
    if (!menu) {
        menu = document.createElement('div');
        menu.id = 'timeline-segment-context-menu';
        menu.className = 'timeline-context-menu';
        menu.setAttribute('role', 'menu');
        document.body.appendChild(menu);
    }

    const registry = this.getTimelineCommandRegistry?.() || {};
    const commandIds = ['play', 'split', 'duplicate', 'joinNext', 'addBefore', 'addAfter', 'rippleDelete', 'delete'];
    menu.innerHTML = commandIds.map((commandId) => {
        const command = registry[commandId];
        if (!command) {
            return '';
        }
        const shortcut = command.shortcut ? `<span class="timeline-context-shortcut">${command.shortcut}</span>` : '';
        return `
            <button type="button" role="menuitem" data-timeline-context-command="${commandId}" ${command.enabled ? '' : 'disabled'} class="${command.dangerous ? 'danger' : ''}">
                <span><i class="fas ${command.icon}"></i> ${this.escapeHtml?.(command.label) || command.label}</span>
                ${shortcut}
            </button>
        `;
    }).join('');

    menu.querySelectorAll('[data-timeline-context-command]').forEach((button) => {
        button.addEventListener('click', () => {
            this.executeTimelineCommand?.(button.dataset.timelineContextCommand, { trackId, segmentId });
        });
    });

    const x = Math.max(8, Math.min(event?.clientX || 8, window.innerWidth - 240));
    const y = Math.max(8, Math.min(event?.clientY || 8, window.innerHeight - 220));
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    menu.hidden = false;
    const firstEnabledButton = menu.querySelector('[data-timeline-context-command]:not([disabled])');
    firstEnabledButton?.focus?.({ preventScroll: true });
};

IndexTTSApp.prototype.hideTimelineContextMenu = function() {
    const menu = document.getElementById('timeline-segment-context-menu');
    if (menu) {
        menu.hidden = true;
    }
};

IndexTTSApp.prototype.handleTimelineKeyboardCommand = function(event) {
    if (!event || isTimelineTextInputTarget(event.target)) {
        return;
    }

    const menu = document.getElementById('timeline-segment-context-menu');
    if (menu && !menu.hidden && menu.contains(event.target)) {
        const buttons = Array.from(menu.querySelectorAll('[data-timeline-context-command]:not([disabled])'));
        const activeIndex = buttons.indexOf(document.activeElement);
        if (event.key === 'Escape') {
            event.preventDefault();
            this.hideTimelineContextMenu?.();
            return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!buttons.length) {
                return;
            }
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            const nextIndex = activeIndex >= 0
                ? (activeIndex + direction + buttons.length) % buttons.length
                : 0;
            buttons[nextIndex]?.focus?.();
            return;
        }
        if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            const target = event.key === 'Home' ? buttons[0] : buttons[buttons.length - 1];
            target?.focus?.();
            return;
        }
    }

    if (!this.isTimelineCommandSurfaceActive?.()) {
        return;
    }

    const key = String(event.key || '').toLowerCase();
    const usesModifier = event.ctrlKey || event.metaKey;
    if (isTimelineMenuOpenKey(event)) {
        if (this.timelineState.selectedTimelineTrackId && this.timelineState.selectedTimelineSegmentId) {
            const segmentEl = getVisibleTimelineSegmentElement(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
            if (segmentEl) {
                const rect = segmentEl.getBoundingClientRect();
                event.preventDefault();
                this.showTimelineContextMenu?.(
                    {
                        preventDefault: () => {},
                        stopPropagation: () => {},
                        clientX: rect.left + Math.min(48, Math.max(8, rect.width / 2)),
                        clientY: rect.top + Math.min(24, Math.max(8, rect.height / 2)),
                    },
                    this.timelineState.selectedTimelineTrackId,
                    this.timelineState.selectedTimelineSegmentId,
                );
            }
        }
        return;
    }
    if (usesModifier && key === 'z') {
        event.preventDefault();
        this.executeTimelineCommand?.(event.shiftKey ? 'redo' : 'undo');
        return;
    }
    if (usesModifier && key === 'y') {
        event.preventDefault();
        this.executeTimelineCommand?.('redo');
        return;
    }
    if (usesModifier && key === 'd') {
        if (this.timelineState.selectedTimelineTrackId && this.timelineState.selectedTimelineSegmentId) {
            event.preventDefault();
            this.executeTimelineCommand?.('duplicate');
        }
        return;
    }
    if (!usesModifier && (event.key === 'Delete' || event.key === 'Backspace')) {
        if (this.timelineState.selectedTimelineTrackId && this.timelineState.selectedTimelineSegmentId) {
            event.preventDefault();
            this.executeTimelineCommand?.(event.shiftKey ? 'rippleDelete' : 'delete');
        }
        return;
    }
    if (!usesModifier && key === 's') {
        if (this.timelineState.selectedTimelineTrackId && this.timelineState.selectedTimelineSegmentId) {
            event.preventDefault();
            this.executeTimelineCommand?.('split');
        }
        return;
    }
    if (!usesModifier && key === 'j') {
        if (this.timelineState.selectedTimelineTrackId && this.timelineState.selectedTimelineSegmentId) {
            event.preventDefault();
            this.executeTimelineCommand?.('joinNext');
        }
    }
};

IndexTTSApp.prototype.duplicateSelectedTimelineSegment = async function() {
    this.ensureTimelineHistoryState?.();
    const projectId = String(this.timelineState.currentTimelineProjectId || '').trim();
    const trackId = String(this.timelineState.selectedTimelineTrackId || '').trim();
    const segmentId = String(this.timelineState.selectedTimelineSegmentId || '').trim();
    const segment = this.findTimelineSegment?.(trackId, segmentId);
    if (!projectId || !trackId || !segment) {
        this.showNotification?.('Select A Clip', 'Pick a timeline clip before duplicating it.', 'warning');
        return false;
    }

    try {
        const response = await this.runTimelineHistoryMutation?.('Duplicate timeline clip', () => this.apiRequest(
            `/timeline/${projectId}/tracks/${trackId}/segments/${segmentId}/duplicate`,
            { method: 'POST', body: JSON.stringify({ ripple_dialogue: true }) },
        ));
        const duplicatedId = response?.segment?.segment_id;
        await this.loadTimelineProject?.(projectId);
        this.timelineState.selectedTimelineTrackId = trackId;
        this.timelineState.selectedTimelineSegmentId = duplicatedId || null;
        this.timelineState.timelineExportDirty = true;
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderScriptCanvasLinePreview?.();
        const shifted = Number(response?.ripple_shifted_segment_count || 0);
        this.showNotification?.(
            'Clip Duplicated',
            shifted
                ? `Copied the clip and moved ${shifted} later dialogue clip${shifted === 1 ? '' : 's'} forward.`
                : 'Copied the clip with its existing media. The duplicate is unlocked for editing.',
            'success',
        );
        return true;
    } catch (error) {
        console.error('Failed to duplicate selected timeline clip:', error);
        this.showNotification?.('Duplicate Failed', error.message || 'Could not duplicate the selected clip.', 'error');
        return false;
    }
};

IndexTTSApp.prototype.rippleDeleteSelectedTimelineSegment = async function() {
    this.ensureTimelineHistoryState?.();
    const projectId = String(this.timelineState.currentTimelineProjectId || '').trim();
    const trackId = String(this.timelineState.selectedTimelineTrackId || '').trim();
    const segmentId = String(this.timelineState.selectedTimelineSegmentId || '').trim();
    const track = this.findTimelineTrack?.(trackId);
    const segment = this.findTimelineSegment?.(trackId, segmentId);
    if (!projectId || !track || !segment) {
        this.showNotification?.('Select A Clip', 'Pick a timeline clip before closing its lane gap.', 'warning');
        return false;
    }
    const confirmation = [
        `Delete this clip and pull later clips on ${track.track_name || 'this lane'} left?`,
        'Other lanes stay anchored. Script source text and shared media files are kept.',
        'You can undo this timeline edit.',
    ].join('\n\n');
    if (typeof window !== 'undefined' && !window.confirm(confirmation)) {
        return false;
    }
    try {
        const response = await this.runTimelineHistoryMutation?.('Ripple delete timeline clip', () => this.apiRequest(
            `/timeline/${projectId}/tracks/${trackId}/segments/${segmentId}/ripple-delete`,
            { method: 'POST' },
        ));
        await this.loadTimelineProject?.(projectId);
        const remaining = (this.findTimelineTrack?.(trackId)?.segments || [])
            .slice()
            .sort((left, right) => Number(left.start_time || 0) - Number(right.start_time || 0));
        const nearest = remaining.find((item) => Number(item.start_time || 0) >= Number(segment.start_time || 0) - 0.001)
            || remaining[remaining.length - 1]
            || null;
        this.timelineState.selectedTimelineTrackId = trackId;
        this.timelineState.selectedTimelineSegmentId = nearest?.segment_id || null;
        this.timelineState.timelineExportDirty = true;
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderScriptCanvasLinePreview?.();
        const shifted = Number(response?.details?.shifted_segment_count || 0);
        this.showNotification?.(
            'Lane Gap Closed',
            shifted
                ? `Deleted the clip and pulled ${shifted} later clip${shifted === 1 ? '' : 's'} left on this lane.`
                : 'Deleted the clip. No later clips on this lane needed moving.',
            'success',
        );
        return true;
    } catch (error) {
        console.error('Failed to ripple delete selected timeline clip:', error);
        this.showNotification?.('Ripple Delete Failed', error.message || 'Could not delete and close the lane gap.', 'error');
        return false;
    }
};
