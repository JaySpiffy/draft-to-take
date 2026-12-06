function safeTimelineNumber(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function formatTimelineSeconds(value, digits = 2) {
    const numeric = safeTimelineNumber(value, 0);
    return numeric.toFixed(digits).replace(/\.?0+$/, '');
}

function buildTimelineSegmentMeta(startTime, duration, emotionLabel = '') {
    const parts = [
        `${formatTimelineSeconds(startTime)}s`,
        `${formatTimelineSeconds(duration)}s`,
    ];
    if (emotionLabel) {
        parts.push(String(emotionLabel));
    }
    return parts.join(' | ');
}

function getTimelineDropGuideState(previewStartTime, minStartTime, maxStartTime) {
    const tolerance = 0.011;
    const preview = safeTimelineNumber(previewStartTime, 0);
    const min = Math.max(0, safeTimelineNumber(minStartTime, 0));
    const hasFiniteMax = Number.isFinite(maxStartTime);
    const max = hasFiniteMax ? Math.max(min, safeTimelineNumber(maxStartTime, min)) : Number.POSITIVE_INFINITY;

    if (hasFiniteMax && Math.abs(max - min) <= tolerance) {
        return 'locked';
    }
    if (Math.abs(preview - min) <= tolerance) {
        return 'clamped-left';
    }
    if (hasFiniteMax && Math.abs(preview - max) <= tolerance) {
        return 'clamped-right';
    }
    return 'free';
}

function buildTimelineDropGuideLabel(guideTime, guideState = 'free') {
    const base = `${formatTimelineSeconds(guideTime)}s`;
    switch (guideState) {
        case 'clamped-left':
            return `Previous clip ends here - ${base}`;
        case 'clamped-right':
            return `Next clip starts here - ${base}`;
        case 'locked':
            return `No room on this track - ${base}`;
        default:
            return base;
    }
}

function buildTimelineMoveResultMessage(savedStartTime, guideState = 'free') {
    const base = `Moved segment to ${formatTimelineSeconds(savedStartTime)}s`;
    switch (guideState) {
        case 'clamped-left':
            return `${base}. It stopped at the previous clip on this track.`;
        case 'clamped-right':
            return `${base}. It stopped before the next clip on this track.`;
        case 'locked':
            return `${base}. There was no extra room on this track.`;
        default:
            return base;
    }
}

IndexTTSApp.prototype.getTimelineSegmentPreviewCollapsed = function(element) {
    return Boolean(
        element?.classList?.contains('compact')
        || element?.closest('.timeline-track-row')?.classList?.contains('is-collapsed'),
    );
};

IndexTTSApp.prototype.renderTimelineSegmentInteractionPreview = function(state, options = {}) {
    if (!state?.element) {
        return;
    }

    const previewStartTime = this.snapTimelineValue(options.startTime ?? state.previewStartTime ?? state.originalStartTime ?? 0);
    const previewDuration = Math.max(0.1, safeTimelineNumber(options.duration, state.previewDuration ?? state.duration ?? 0.1));
    const guideTime = safeTimelineNumber(options.guideTime, previewStartTime);
    const guideState = options.guideState || 'free';
    const collapsed = this.getTimelineSegmentPreviewCollapsed(state.element);
    const leftPx = Math.max(0, previewStartTime * this.timelineState.timelinePixelsPerSecond);
    const widthPx = this.getTimelineSegmentVisualWidthPx(previewDuration, { collapsed });
    const guideX = Math.max(0, guideTime * this.timelineState.timelinePixelsPerSecond);

    state.element.style.left = `${leftPx}px`;
    state.element.style.width = `${widthPx}px`;

    const meta = state.element.querySelector('.timeline-segment-meta');
    if (meta) {
        meta.textContent = buildTimelineSegmentMeta(previewStartTime, previewDuration);
    }

    if (state.laneElement) {
        state.laneElement.classList.add('drag-target');
        state.laneElement.style.setProperty('--timeline-drop-x', `${guideX}px`);
        state.laneElement.dataset.dropLabel = buildTimelineDropGuideLabel(guideTime, guideState);
        state.laneElement.dataset.dropState = guideState;
    }
};

IndexTTSApp.prototype.renderTimelineAfterSegmentTimingChange = function(trackId, segmentId) {
    this.timelineState.selectedTimelineTrackId = trackId;
    this.timelineState.selectedTimelineSegmentId = segmentId;
    this.renderTimelineProject();
    if (typeof this.renderScriptCanvasTimelineSummary === 'function') {
        this.renderScriptCanvasTimelineSummary();
    }
};

IndexTTSApp.prototype.suppressNextTimelineSegmentClickEvent = function() {
    this.suppressTimelineSegmentClick = true;
    window.setTimeout(() => {
        this.suppressTimelineSegmentClick = false;
    }, 0);
};

IndexTTSApp.prototype.beginTimelineSegmentDrag = function(event) {
    if (!this.timelineState.currentTimelineProjectId || this.timelineTrimState) {
        return;
    }

    const element = event.currentTarget;
    if (event.target.closest('.timeline-segment-trim-handle')) {
        return;
    }
    const trackId = element.dataset.trackId;
    const segmentId = element.dataset.segmentId;
    const segment = this.findTimelineSegment(trackId, segmentId);

    if (!segment) {
        return;
    }

    event.preventDefault();

    const laneElement = element.closest('.timeline-track-lane');

    this.timelineState.timelineDragState = {
        trackId,
        segmentId,
        startClientX: event.clientX,
        originalStartTime: safeTimelineNumber(segment.start_time, 0),
        duration: safeTimelineNumber(segment.duration, 2.0),
        ...this.getTimelineSegmentDragBounds(trackId, segmentId),
        element,
        laneElement,
        moved: false,
        previewStartTime: safeTimelineNumber(segment.start_time, 0),
        pointerId: event.pointerId,
        dragAnchorMode: 'left-edge',
        originalMetaText: element.querySelector('.timeline-segment-meta')?.textContent || '',
        renderQueued: false,
    };

    element.classList.add('dragging');
    laneElement?.classList.add('drag-target');
    if (typeof element.setPointerCapture === 'function' && event.pointerId !== undefined) {
        try {
            element.setPointerCapture(event.pointerId);
        } catch (captureError) {
            console.debug('Timeline pointer capture failed:', captureError);
        }
    }

    if (!this.boundTimelinePointerMove) {
        this.boundTimelinePointerMove = (moveEvent) => this.handleTimelineSegmentDragMove(moveEvent);
    }
    if (!this.boundTimelinePointerUp) {
        this.boundTimelinePointerUp = (upEvent) => this.handleTimelineSegmentDragEnd(upEvent);
    }

    document.addEventListener('pointermove', this.boundTimelinePointerMove);
    document.addEventListener('pointerup', this.boundTimelinePointerUp);
    this.requestTimelineSegmentDragRender();
};

IndexTTSApp.prototype.requestTimelineSegmentDragRender = function() {
    const state = this.timelineState.timelineDragState;
    if (!state || state.renderQueued) {
        return;
    }

    state.renderQueued = true;
    window.requestAnimationFrame(() => {
        const activeState = this.timelineState.timelineDragState;
        if (!activeState || activeState !== state) {
            return;
        }

        activeState.renderQueued = false;
        const previewStartTime = this.getTimelineSafeSnappedStartTime(
            activeState.previewStartTime,
            activeState.minStartTime,
            activeState.maxStartTime,
        );
        this.renderTimelineSegmentInteractionPreview(activeState, {
            startTime: previewStartTime,
            duration: activeState.duration,
            guideTime: previewStartTime,
            guideState: getTimelineDropGuideState(
                previewStartTime,
                activeState.minStartTime,
                activeState.maxStartTime,
            ),
        });
    });
};

IndexTTSApp.prototype.clearTimelineSegmentDragPreview = function(state) {
    if (!state) {
        return;
    }

    if (state.laneElement) {
        state.laneElement.classList.remove('drag-target');
        state.laneElement.style.removeProperty('--timeline-drop-x');
        delete state.laneElement.dataset.dropLabel;
        delete state.laneElement.dataset.dropState;
    }

    const meta = state.element?.querySelector('.timeline-segment-meta');
    if (meta && state.originalMetaText) {
        meta.textContent = state.originalMetaText;
    }
};

IndexTTSApp.prototype.handleTimelineSegmentDragMove = function(event) {
    const state = this.timelineState.timelineDragState;
    if (!state) {
        return;
    }
    if (state.pointerId !== undefined && event.pointerId !== undefined && event.pointerId !== state.pointerId) {
        return;
    }

    const pointerTime = state.laneElement
        ? this.getTimelineRawTimeFromLaneClientX(event.clientX, state.laneElement)
        : safeTimelineNumber(state.originalStartTime, 0)
            + ((event.clientX - state.startClientX) / this.timelineState.timelinePixelsPerSecond);
    const unclampedStartTime = pointerTime;
    const clampedStartTime = Math.max(
        state.minStartTime,
        Math.min(state.maxStartTime, unclampedStartTime),
    );
    const newStartTime = this.getTimelineSafeSnappedStartTime(
        clampedStartTime,
        state.minStartTime,
        state.maxStartTime,
    );
    state.previewStartTime = newStartTime;
    state.moved = Math.abs(event.clientX - state.startClientX) > 3;

    this.requestTimelineSegmentDragRender();
};

IndexTTSApp.prototype.handleTimelineSegmentDragEnd = async function(event) {
    const state = this.timelineState.timelineDragState;
    if (!state) {
        return;
    }
    if (state.pointerId !== undefined && event?.pointerId !== undefined && event.pointerId !== state.pointerId) {
        return;
    }

    if (event && Number.isFinite(event.clientX)) {
        const pointerTime = state.laneElement
            ? this.getTimelineRawTimeFromLaneClientX(event.clientX, state.laneElement)
            : safeTimelineNumber(state.originalStartTime, 0)
                + ((event.clientX - state.startClientX) / this.timelineState.timelinePixelsPerSecond);
        const clampedStartTime = Math.max(
            state.minStartTime,
            Math.min(state.maxStartTime, pointerTime),
        );
        state.previewStartTime = this.getTimelineSafeSnappedStartTime(
            clampedStartTime,
            state.minStartTime,
            state.maxStartTime,
        );
        state.moved = Math.abs(event.clientX - state.startClientX) > 3 || state.moved;
    }

    document.removeEventListener('pointermove', this.boundTimelinePointerMove);
    document.removeEventListener('pointerup', this.boundTimelinePointerUp);
    state.element.classList.remove('dragging');
    if (
        typeof state.element.releasePointerCapture === 'function'
        && state.pointerId !== undefined
    ) {
        try {
            state.element.releasePointerCapture(state.pointerId);
        } catch (releaseError) {
            console.debug('Timeline pointer release failed:', releaseError);
        }
    }
    this.timelineState.timelineDragState = null;
    this.clearTimelineSegmentDragPreview(state);

    if (!state.moved) {
        this.suppressNextTimelineSegmentClickEvent?.();
        const segment = this.findTimelineSegment?.(state.trackId, state.segmentId);
        if (this.hasScriptCanvasTimelineSourceMetadata?.(segment)) {
            const selectedSource = this.selectScriptCanvasSourceForTimelineSegment?.(state.trackId, state.segmentId, {
                openScriptCanvas: true,
                revealTimeline: false,
                revealCanvas: true,
                notifyOnFailure: true,
            });
            if (selectedSource) {
                return;
            }
            return;
        }

        this.renderTimelineAfterSegmentTimingChange(state.trackId, state.segmentId);
        return;
    }

    this.suppressNextTimelineSegmentClickEvent?.();

    const normalizedPreviewStartTime = this.getTimelineSafeSnappedStartTime(
        state.previewStartTime,
        state.minStartTime,
        state.maxStartTime,
    );
    const finalGuideState = getTimelineDropGuideState(
        normalizedPreviewStartTime,
        state.minStartTime,
        state.maxStartTime,
    );
    if (Math.abs(normalizedPreviewStartTime - this.snapTimelineValue(state.originalStartTime)) <= 0.0001) {
        this.renderTimelineAfterSegmentTimingChange(state.trackId, state.segmentId);
        return;
    }

    try {
        const response = await (this.runTimelineHistoryMutation
            ? this.runTimelineHistoryMutation('Move timeline segment', () => this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${state.trackId}/segments/${state.segmentId}`, {
                method: 'PUT',
                body: JSON.stringify({
                    start_time: normalizedPreviewStartTime,
                    duration: state.duration,
                }),
            }))
            : this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${state.trackId}/segments/${state.segmentId}`, {
            method: 'PUT',
            body: JSON.stringify({
                start_time: normalizedPreviewStartTime,
                duration: state.duration,
            }),
        }));

        const updatedSegment = response?.segment || {};
        const savedStartTime = this.snapTimelineValue(
            updatedSegment.start_time ?? normalizedPreviewStartTime,
        );
        const savedDuration = Math.max(
            0.1,
            safeTimelineNumber(updatedSegment.duration, state.duration),
        );

        this.applyTimelineSegmentTimingLocal(
            state.trackId,
            state.segmentId,
            savedStartTime,
            savedDuration,
        );
        this.markTimelineExportDirty();
        this.renderTimelineAfterSegmentTimingChange(state.trackId, state.segmentId);
        this.showNotification('Success', buildTimelineMoveResultMessage(savedStartTime, finalGuideState), 'success');
    } catch (error) {
        console.error('Failed to move timeline segment:', error);
        this.applyTimelineSegmentTimingLocal(
            state.trackId,
            state.segmentId,
            state.originalStartTime,
            state.duration,
        );
        this.renderTimelineAfterSegmentTimingChange(state.trackId, state.segmentId);
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.beginTimelineSegmentTrim = function(event, edge = 'right') {
    if (!this.timelineState.currentTimelineProjectId || this.timelineState.timelineDragState || this.timelineTrimState) {
        return;
    }

    const handle = event.currentTarget;
    const element = handle.closest('.timeline-track-segment');
    const trackId = element?.dataset.trackId;
    const segmentId = element?.dataset.segmentId;
    const segment = this.findTimelineSegment(trackId, segmentId);
    if (!element || !trackId || !segmentId || !segment) {
        return;
    }

    event.preventDefault();

    const laneElement = element.closest('.timeline-track-lane');
    const trimBounds = this.getTimelineSegmentTrimBounds(trackId, segmentId, edge);
    const originalStartTime = safeTimelineNumber(segment.start_time, 0);
    const originalDuration = Math.max(0.1, safeTimelineNumber(segment.duration, 0.1));
    const originalEndTime = originalStartTime + originalDuration;
    const originalSourceOffset = Math.max(0, safeTimelineNumber(segment.source_offset, 0));

    this.timelineTrimState = {
        trackId,
        segmentId,
        edge,
        startClientX: event.clientX,
        originalStartTime,
        originalDuration,
        originalEndTime,
        originalSourceOffset,
        previewStartTime: originalStartTime,
        previewDuration: originalDuration,
        previewSourceOffset: originalSourceOffset,
        element,
        laneElement,
        moved: false,
        pointerId: event.pointerId,
        originalMetaText: element.querySelector('.timeline-segment-meta')?.textContent || '',
        renderQueued: false,
        ...trimBounds,
    };

    element.classList.add('trimming', edge === 'left' ? 'trim-left' : 'trim-right');
    laneElement?.classList.add('drag-target');
    if (typeof element.setPointerCapture === 'function' && event.pointerId !== undefined) {
        try {
            element.setPointerCapture(event.pointerId);
        } catch (captureError) {
            console.debug('Timeline pointer capture failed:', captureError);
        }
    }

    if (!this.boundTimelineTrimPointerMove) {
        this.boundTimelineTrimPointerMove = (moveEvent) => this.handleTimelineSegmentTrimMove(moveEvent);
    }
    if (!this.boundTimelineTrimPointerUp) {
        this.boundTimelineTrimPointerUp = () => this.handleTimelineSegmentTrimEnd();
    }

    document.addEventListener('pointermove', this.boundTimelineTrimPointerMove);
    document.addEventListener('pointerup', this.boundTimelineTrimPointerUp);
    this.requestTimelineSegmentTrimRender();
};

IndexTTSApp.prototype.requestTimelineSegmentTrimRender = function() {
    const state = this.timelineTrimState;
    if (!state || state.renderQueued) {
        return;
    }

    state.renderQueued = true;
    window.requestAnimationFrame(() => {
        const activeState = this.timelineTrimState;
        if (!activeState || activeState !== state) {
            return;
        }

        activeState.renderQueued = false;
        const previewStartTime = this.snapTimelineValue(activeState.previewStartTime);
        const previewDuration = Math.max(0.1, safeTimelineNumber(activeState.previewDuration, activeState.originalDuration));
        const previewEdgeTime = activeState.edge === 'left'
            ? previewStartTime
            : previewStartTime + previewDuration;

        this.renderTimelineSegmentInteractionPreview(activeState, {
            startTime: previewStartTime,
            duration: previewDuration,
            guideTime: previewEdgeTime,
            guideState: getTimelineDropGuideState(
                previewEdgeTime,
                activeState.minEdgeTime,
                activeState.maxEdgeTime,
            ),
        });
    });
};

IndexTTSApp.prototype.handleTimelineSegmentTrimMove = function(event) {
    const state = this.timelineTrimState;
    if (!state) {
        return;
    }
    if (state.pointerId !== undefined && event.pointerId !== undefined && event.pointerId !== state.pointerId) {
        return;
    }

    const deltaSeconds = (event.clientX - state.startClientX) / this.timelineState.timelinePixelsPerSecond;

    if (state.edge === 'left') {
        const newStartTime = this.getTimelineSafeSnappedValue(
            state.originalStartTime + deltaSeconds,
            state.minEdgeTime,
            state.maxEdgeTime,
        );
        const startDelta = newStartTime - state.originalStartTime;
        state.previewStartTime = newStartTime;
        state.previewDuration = Math.max(0.1, this.snapTimelineValue(state.originalEndTime - newStartTime));
        state.previewSourceOffset = Math.max(0, this.snapTimelineValue(state.originalSourceOffset + startDelta));
    } else {
        const newEndTime = this.getTimelineSafeSnappedValue(
            state.originalEndTime + deltaSeconds,
            state.minEdgeTime,
            state.maxEdgeTime,
        );
        state.previewStartTime = state.originalStartTime;
        state.previewDuration = Math.max(0.1, this.snapTimelineValue(newEndTime - state.originalStartTime));
        state.previewSourceOffset = state.originalSourceOffset;
    }

    state.moved = Math.abs(event.clientX - state.startClientX) > 3;
    this.requestTimelineSegmentTrimRender();
};

IndexTTSApp.prototype.handleTimelineSegmentTrimEnd = async function() {
    const state = this.timelineTrimState;
    if (!state) {
        return;
    }

    document.removeEventListener('pointermove', this.boundTimelineTrimPointerMove);
    document.removeEventListener('pointerup', this.boundTimelineTrimPointerUp);
    state.element.classList.remove('trimming', 'trim-left', 'trim-right');
    if (
        typeof state.element.releasePointerCapture === 'function'
        && state.pointerId !== undefined
    ) {
        try {
            state.element.releasePointerCapture(state.pointerId);
        } catch (releaseError) {
            console.debug('Timeline pointer release failed:', releaseError);
        }
    }
    this.timelineTrimState = null;
    this.clearTimelineSegmentDragPreview(state);

    if (!state.moved) {
        this.renderTimelineAfterSegmentTimingChange(state.trackId, state.segmentId);
        return;
    }

    this.suppressNextTimelineSegmentClickEvent?.();

    const normalizedStartTime = state.edge === 'left'
        ? this.getTimelineSafeSnappedValue(state.previewStartTime, state.minEdgeTime, state.maxEdgeTime)
        : this.snapTimelineValue(state.originalStartTime);
    const normalizedEndTime = state.edge === 'left'
        ? state.originalEndTime
        : this.getTimelineSafeSnappedValue(
            normalizedStartTime + state.previewDuration,
            state.minEdgeTime,
            state.maxEdgeTime,
        );
    const normalizedDuration = Math.max(0.1, this.snapTimelineValue(normalizedEndTime - normalizedStartTime));
    const normalizedSourceOffset = state.edge === 'left'
        ? Math.max(0, this.snapTimelineValue(state.previewSourceOffset ?? state.originalSourceOffset))
        : Math.max(0, this.snapTimelineValue(state.originalSourceOffset));

    if (
        Math.abs(normalizedStartTime - this.snapTimelineValue(state.originalStartTime)) <= 0.0001
        && Math.abs(normalizedDuration - this.snapTimelineValue(state.originalDuration)) <= 0.0001
        && Math.abs(normalizedSourceOffset - this.snapTimelineValue(state.originalSourceOffset)) <= 0.0001
    ) {
        this.renderTimelineAfterSegmentTimingChange(state.trackId, state.segmentId);
        return;
    }

    try {
        const response = await (this.runTimelineHistoryMutation
            ? this.runTimelineHistoryMutation('Trim timeline segment', () => this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${state.trackId}/segments/${state.segmentId}`, {
                method: 'PUT',
                body: JSON.stringify({
                    start_time: normalizedStartTime,
                    duration: normalizedDuration,
                    source_offset: normalizedSourceOffset,
                }),
            }))
            : this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${state.trackId}/segments/${state.segmentId}`, {
            method: 'PUT',
            body: JSON.stringify({
                start_time: normalizedStartTime,
                duration: normalizedDuration,
                source_offset: normalizedSourceOffset,
            }),
        }));

        const updatedSegment = response?.segment || {};
        const savedStartTime = this.snapTimelineValue(updatedSegment.start_time ?? normalizedStartTime);
        const savedDuration = Math.max(0.1, safeTimelineNumber(updatedSegment.duration, normalizedDuration));
        const savedSourceOffset = Math.max(0, this.snapTimelineValue(updatedSegment.source_offset ?? normalizedSourceOffset));

        this.applyTimelineSegmentTimingLocal(
            state.trackId,
            state.segmentId,
            savedStartTime,
            savedDuration,
            savedSourceOffset,
        );
        this.markTimelineExportDirty();
        this.renderTimelineAfterSegmentTimingChange(state.trackId, state.segmentId);
    } catch (error) {
        console.error('Failed to trim timeline segment:', error);
        this.applyTimelineSegmentTimingLocal(
            state.trackId,
            state.segmentId,
            state.originalStartTime,
            state.originalDuration,
            state.originalSourceOffset,
        );
        this.renderTimelineAfterSegmentTimingChange(state.trackId, state.segmentId);
        this.showNotification('Error', error.message, 'error');
    }
};
