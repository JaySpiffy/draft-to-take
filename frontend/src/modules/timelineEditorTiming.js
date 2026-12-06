import {
    buildTimelineSegmentMeta,
    formatTimelineSeconds,
    getTimelineSegmentMediaKind,
    getTimelineSegmentMediaLabel,
    safeTimelineNumber,
} from './timelineEditorShared.js';

IndexTTSApp.prototype.getTimelineTimeFromLaneEvent = function(event, laneElement) {
    if (!laneElement) {
        return 0;
    }

    const seconds = this.getTimelineRawTimeFromLaneClientX(event?.clientX, laneElement);
    return this.snapTimelineValue(seconds);
};

IndexTTSApp.prototype.getTimelineRawTimeFromLaneClientX = function(clientX, laneElement) {
    if (!laneElement) {
        return 0;
    }

    const bounds = laneElement.getBoundingClientRect();
    const relativeX = Math.max(0, safeTimelineNumber(clientX, bounds.left) - bounds.left);
    return Math.max(0, relativeX / this.timelineState.timelinePixelsPerSecond);
};

IndexTTSApp.prototype.updateTimelineStandaloneBuilder = function() {
    const status = document.getElementById('timeline-builder-status');
    const trackSelect = document.getElementById('timeline-inline-segment-track');
    const startInput = document.getElementById('timeline-inline-segment-start-time');
    const autoPlaceCheckbox = document.getElementById('timeline-inline-segment-autoplace');
    const addSegmentButton = document.getElementById('timeline-inline-add-segment-btn');
    const addTrackSegmentButton = document.getElementById('timeline-inline-add-track-segment-btn');
    const advancedSegmentButton = document.getElementById('timeline-add-segment-btn');

    if (trackSelect) {
        const preferredTrackId = this.timelineState.selectedTimelineTrackId || trackSelect.value || this.timelineState.currentTimelineProject?.tracks?.[0]?.track_id || '';
        this.populateTimelineTrackSelect(trackSelect, preferredTrackId);
    }

    const hasProject = Boolean(this.timelineState.currentTimelineProjectId && this.timelineState.currentTimelineProject);
    const trackCount = this.timelineState.currentTimelineProject?.tracks?.length || 0;
    const selectedTrackId = trackSelect?.value || this.timelineState.selectedTimelineTrackId || this.timelineState.currentTimelineProject?.tracks?.[0]?.track_id || '';
    const selectedTrack = this.findTimelineTrack(selectedTrackId);
    const autoPlace = autoPlaceCheckbox?.checked ?? true;

    if (startInput && autoPlace) {
        startInput.value = this.getTimelineRecommendedStartTime(selectedTrackId);
    }

    if (addSegmentButton) {
        addSegmentButton.disabled = !hasProject || !trackCount;
    }
    if (addTrackSegmentButton) {
        addTrackSegmentButton.disabled = !hasProject;
    }
    if (advancedSegmentButton) {
        advancedSegmentButton.disabled = !hasProject || !trackCount;
    }

    if (!status) {
        return;
    }

    if (!hasProject) {
        status.textContent = 'Create a blank timeline first. Once it exists, you can add speaker tracks and write the scene directly in this tab.';
        return;
    }

    if (!trackCount) {
        status.textContent = `Timeline "${this.timelineState.currentTimelineProject.project_name}" is ready. Add your first speaker track, then write a segment here.`;
        return;
    }

    if (selectedTrack) {
        const recommendedStart = this.getTimelineRecommendedStartTime(selectedTrack.track_id).toFixed(2);
        status.textContent = `Writing into ${selectedTrack.track_name}. The next clean start point on this track is ${recommendedStart}s. Use another track if you want an interruption or overlap.`;
        return;
    }

    status.textContent = `Timeline "${this.timelineState.currentTimelineProject.project_name}" is loaded. Choose a track, write a line, and add it straight to the canvas.`;
};

IndexTTSApp.prototype.updateTimelineProjectSummary = function() {
    const summary = document.getElementById('timeline-project-summary');
    const status = document.getElementById('timeline-project-status');

    if (!summary || !status) {
        return;
    }

    if (!this.timelineState.currentTimelineProject) {
        summary.textContent = 'No timeline loaded';
        status.textContent = 'Create a blank timeline to build a scene here from scratch, or import a conversation from results if you want a head start. Same-track overlap is blocked on purpose; use multiple tracks for interruptions.';
        return;
    }

    const project = this.timelineState.currentTimelineProject;
    const trackCount = project.tracks?.length || 0;
    const segmentCount = (project.tracks || []).reduce((total, track) => total + (track.segments?.length || 0), 0);
    summary.textContent = `${trackCount} track${trackCount === 1 ? '' : 's'} | ${segmentCount} segment${segmentCount === 1 ? '' : 's'} | ${project.total_duration?.toFixed(1) || '0.0'}s | ${Math.round(this.timelineState.timelinePixelsPerSecond)} px/s`;

    const selectedTrack = this.findTimelineTrack(this.timelineState.selectedTimelineTrackId);
    if (selectedTrack) {
        status.textContent = `Selected track: ${selectedTrack.track_name}. Build the scene by adding new lines above, then drag segments horizontally to retime them or move them between tracks from the edit panel.`;
    } else {
        status.textContent = `Timeline "${project.project_name}" loaded. Add tracks and lines from the standalone builder, or drag existing segments to retime them.`;
    }
};

IndexTTSApp.prototype.setTimelineGenerationState = function(state = null) {
    this.timelineState.timelineGenerationState = state ? { ...state } : null;
};

IndexTTSApp.prototype.getTimelineGenerationState = function(projectId = this.timelineState.currentTimelineProjectId) {
    const state = this.timelineState.timelineGenerationState;
    if (!state) {
        return null;
    }
    if (projectId && state.projectId && state.projectId !== projectId) {
        return null;
    }
    return state;
};

IndexTTSApp.prototype.isTimelineSegmentGenerating = function(trackId, segmentId, projectId = this.timelineState.currentTimelineProjectId) {
    const state = this.getTimelineGenerationState?.(projectId);
    return Boolean(
        state
        && String(state.trackId || '') === String(trackId || '')
        && String(state.segmentId || '') === String(segmentId || ''),
    );
};

IndexTTSApp.prototype.getTimelineGenerationStatusText = function(projectId = this.timelineState.currentTimelineProjectId) {
    const state = this.getTimelineGenerationState?.(projectId);
    if (!state) {
        return '';
    }

    const currentIndex = Math.max(1, Math.round(safeTimelineNumber(state.currentIndex, 1)));
    const total = Math.max(currentIndex, Math.round(safeTimelineNumber(state.total, currentIndex)));
    const phaseLabel = String(state.phaseLabel || state.phase || 'Generating').trim() || 'Generating';
    const customMessage = String(state.message || '').trim();
    if (customMessage) {
        return customMessage;
    }
    const segment = this.findTimelineSegment?.(state.trackId, state.segmentId);
    const track = this.findTimelineTrack?.(state.trackId);
    const trackLabel = track?.track_name || this.getTimelineSpeakerDisplayName?.(track?.speaker_filename) || 'selected track';
    const segmentLabel = String(segment?.text || '').replace(/\s+/g, ' ').trim();
    const shortSegmentLabel = segmentLabel.length > 56 ? `${segmentLabel.slice(0, 53)}...` : segmentLabel;

    if (shortSegmentLabel) {
        return `${phaseLabel} clip ${currentIndex} of ${total} on ${trackLabel}: ${shortSegmentLabel}`;
    }
    return `${phaseLabel} clip ${currentIndex} of ${total} on ${trackLabel}.`;
};

IndexTTSApp.prototype.revealTimelineSegmentInView = function(trackId, segmentId, options = {}) {
    if (!trackId || !segmentId) {
        return;
    }

    const behavior = options.behavior || 'smooth';
    const topMargin = Math.max(24, safeTimelineNumber(options.topMargin, 88));
    const bottomMargin = Math.max(16, safeTimelineNumber(options.bottomMargin, 36));
    const leftMargin = Math.max(32, safeTimelineNumber(options.leftMargin, 96));
    const selectorTrackId = window.CSS?.escape ? window.CSS.escape(String(trackId)) : String(trackId);
    const selectorSegmentId = window.CSS?.escape ? window.CSS.escape(String(segmentId)) : String(segmentId);

    window.requestAnimationFrame(() => {
        document.querySelectorAll(`.timeline-track-segment[data-track-id="${selectorTrackId}"][data-segment-id="${selectorSegmentId}"]`).forEach((element) => {
            const container = element.closest('.timeline-scroll-container');
            if (!container) {
                return;
            }

            const containerRect = container.getBoundingClientRect();
            const elementRect = element.getBoundingClientRect();
            const computed = window.getComputedStyle(container);
            const headerWidth = safeTimelineNumber(
                computed.getPropertyValue('--timeline-track-header-width'),
                240,
            );
            const laneViewportWidth = Math.max(0, container.clientWidth - headerWidth);
            const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
            const elementCenterX = element.offsetLeft + (element.offsetWidth / 2);
            const desiredScrollLeft = Math.max(
                0,
                Math.min(elementCenterX - (laneViewportWidth / 2), maxScrollLeft),
            );
            const visibleLeft = container.scrollLeft + leftMargin;
            const visibleRight = container.scrollLeft + laneViewportWidth - leftMargin;
            const elementLeft = element.offsetLeft;
            const elementRight = element.offsetLeft + element.offsetWidth;

            if (elementLeft < visibleLeft || elementRight > visibleRight) {
                container.scrollTo({
                    left: desiredScrollLeft,
                    behavior,
                });
            }

            const elementTop = (elementRect.top - containerRect.top) + container.scrollTop;
            const elementBottom = (elementRect.bottom - containerRect.top) + container.scrollTop;
            const visibleTop = container.scrollTop + topMargin;
            const visibleBottom = container.scrollTop + container.clientHeight - bottomMargin;
            if (elementTop < visibleTop || elementBottom > visibleBottom) {
                const desiredScrollTop = Math.max(
                    0,
                    elementTop - Math.max(16, (container.clientHeight - element.offsetHeight) / 2),
                );
                container.scrollTo({
                    top: desiredScrollTop,
                    behavior,
                });
            }
        });
    });
};

IndexTTSApp.prototype.getTimelineVisualDuration = function() {
    const totalDuration = safeTimelineNumber(this.timelineState.currentTimelineProject?.total_duration, 0);
    return Math.max(totalDuration + 1, 8);
};

IndexTTSApp.prototype.formatTimelineSecondsLabel = function(value, digits = 2) {
    return formatTimelineSeconds(value, digits);
};

IndexTTSApp.prototype.recalculateTimelineProjectDuration = function() {
    if (!this.timelineState.currentTimelineProject) {
        return 0;
    }

    const totalDuration = (this.timelineState.currentTimelineProject.tracks || []).reduce((maxEnd, track) => {
        const trackEnd = (track.segments || []).reduce((segmentEnd, segment) => {
            const start = safeTimelineNumber(segment.start_time, 0);
            const duration = Math.max(0, safeTimelineNumber(segment.duration, 0));
            return Math.max(segmentEnd, start + duration);
        }, 0);
        return Math.max(maxEnd, trackEnd);
    }, 0);

    this.timelineState.currentTimelineProject.total_duration = Math.round(totalDuration * 1000) / 1000;
    return this.timelineState.currentTimelineProject.total_duration;
};

IndexTTSApp.prototype.applyTimelineSegmentTimingLocal = function(trackId, segmentId, startTime, duration, sourceOffset = undefined) {
    const track = this.findTimelineTrack(trackId);
    const segment = this.findTimelineSegment(trackId, segmentId);
    if (!track || !segment) {
        return false;
    }

    segment.start_time = this.snapTimelineValue(startTime);
    segment.duration = Math.max(0.1, safeTimelineNumber(duration, segment.duration || 0.1));
    if (sourceOffset !== undefined) {
        segment.source_offset = Math.max(0, this.snapTimelineValue(sourceOffset));
    } else if (!Number.isFinite(Number(segment.source_offset))) {
        segment.source_offset = 0;
    }
    track.segments.sort((a, b) => safeTimelineNumber(a.start_time, 0) - safeTimelineNumber(b.start_time, 0));
    this.recalculateTimelineProjectDuration();
    return true;
};

IndexTTSApp.prototype.getTimelineSegmentSiblings = function(trackId, segmentId) {
    const track = this.findTimelineTrack(trackId);
    const segment = this.findTimelineSegment(trackId, segmentId);
    if (!track || !segment) {
        return {
            track: null,
            segment: null,
            currentIndex: -1,
            previousSegment: null,
            nextSegment: null,
        };
    }

    const sortedSegments = [...(track.segments || [])]
        .sort((a, b) => safeTimelineNumber(a.start_time, 0) - safeTimelineNumber(b.start_time, 0));
    const currentIndex = sortedSegments.findIndex((item) => item.segment_id === segmentId);

    return {
        track,
        segment,
        currentIndex,
        previousSegment: currentIndex > 0 ? sortedSegments[currentIndex - 1] : null,
        nextSegment: currentIndex >= 0 && currentIndex < sortedSegments.length - 1
            ? sortedSegments[currentIndex + 1]
            : null,
    };
};

IndexTTSApp.prototype.getTimelineSegmentDragBounds = function(trackId, segmentId) {
    const { segment, previousSegment, nextSegment } = this.getTimelineSegmentSiblings(trackId, segmentId);
    if (!segment) {
        return {
            minStartTime: 0,
            maxStartTime: Number.POSITIVE_INFINITY,
        };
    }

    const duration = Math.max(0.1, safeTimelineNumber(segment.duration, 0.1));
    let minStartTime = 0;
    let maxStartTime = Number.POSITIVE_INFINITY;

    if (previousSegment) {
        minStartTime = safeTimelineNumber(previousSegment.start_time, 0)
            + Math.max(0.1, safeTimelineNumber(previousSegment.duration, 0.1));
    }

    if (nextSegment) {
        maxStartTime = safeTimelineNumber(nextSegment.start_time, 0) - duration;
    }

    if (maxStartTime < minStartTime) {
        maxStartTime = minStartTime;
    }

    return {
        minStartTime,
        maxStartTime,
    };
};

IndexTTSApp.prototype.snapTimelineValue = function(value) {
    return Math.round(Math.max(0, safeTimelineNumber(value, 0)) * 100) / 100;
};

IndexTTSApp.prototype.floorTimelineValue = function(value) {
    return Math.floor(Math.max(0, safeTimelineNumber(value, 0)) * 100) / 100;
};

IndexTTSApp.prototype.ceilTimelineValue = function(value) {
    return Math.ceil(Math.max(0, safeTimelineNumber(value, 0)) * 100) / 100;
};

IndexTTSApp.prototype.getTimelineSafeSnappedValue = function(value, minValue = 0, maxValue = Number.POSITIVE_INFINITY) {
    const normalizedMin = Math.max(0, safeTimelineNumber(minValue, 0));
    const normalizedMax = Number.isFinite(maxValue)
        ? Math.max(normalizedMin, safeTimelineNumber(maxValue, normalizedMin))
        : Number.POSITIVE_INFINITY;
    const clampedStartTime = Math.max(
        normalizedMin,
        Number.isFinite(normalizedMax)
            ? Math.min(normalizedMax, safeTimelineNumber(value, normalizedMin))
            : safeTimelineNumber(value, normalizedMin),
    );
    const minSafeStartTime = this.ceilTimelineValue(normalizedMin);
    const maxSafeStartTime = Number.isFinite(normalizedMax)
        ? this.floorTimelineValue(normalizedMax)
        : Number.POSITIVE_INFINITY;

    if (Number.isFinite(maxSafeStartTime) && maxSafeStartTime < minSafeStartTime) {
        return clampedStartTime;
    }

    const snappedStartTime = this.snapTimelineValue(clampedStartTime);
    if (snappedStartTime < minSafeStartTime) {
        return minSafeStartTime;
    }
    if (Number.isFinite(maxSafeStartTime) && snappedStartTime > maxSafeStartTime) {
        return maxSafeStartTime;
    }
    return snappedStartTime;
};

IndexTTSApp.prototype.getTimelineSafeSnappedStartTime = function(startTime, minStartTime = 0, maxStartTime = Number.POSITIVE_INFINITY) {
    return this.getTimelineSafeSnappedValue(startTime, minStartTime, maxStartTime);
};

IndexTTSApp.prototype.getTimelineSegmentTrimBounds = function(trackId, segmentId, edge = 'right') {
    const { segment, previousSegment, nextSegment } = this.getTimelineSegmentSiblings(trackId, segmentId);
    if (!segment) {
        return {
            minEdgeTime: 0,
            maxEdgeTime: Number.POSITIVE_INFINITY,
            originalStartTime: 0,
            originalEndTime: 0.1,
            originalSourceOffset: 0,
        };
    }

    const originalStartTime = safeTimelineNumber(segment.start_time, 0);
    const originalDuration = Math.max(0.1, safeTimelineNumber(segment.duration, 0.1));
    const originalEndTime = originalStartTime + originalDuration;
    const originalSourceOffset = Math.max(0, safeTimelineNumber(segment.source_offset, 0));

    if (edge === 'left') {
        const previousBoundary = previousSegment
            ? safeTimelineNumber(previousSegment.start_time, 0)
                + Math.max(0.1, safeTimelineNumber(previousSegment.duration, 0.1))
            : 0;
        const revealBoundary = Math.max(0, this.snapTimelineValue(originalStartTime - originalSourceOffset));
        const minEdgeTime = Math.max(previousBoundary, revealBoundary);
        const maxEdgeTime = Math.max(minEdgeTime, originalEndTime - 0.1);
        return {
            minEdgeTime,
            maxEdgeTime,
            originalStartTime,
            originalEndTime,
            originalSourceOffset,
        };
    }

    const minEdgeTime = originalStartTime + 0.1;
    const maxEdgeTime = nextSegment
        ? Math.max(minEdgeTime, safeTimelineNumber(nextSegment.start_time, minEdgeTime))
        : Number.POSITIVE_INFINITY;
    return {
        minEdgeTime,
        maxEdgeTime,
        originalStartTime,
        originalEndTime,
        originalSourceOffset,
    };
};

IndexTTSApp.prototype.getTimelineSegmentRenderMetrics = function(segment, options = {}) {
    const collapsed = options.collapsed === true;
    const startTime = this.snapTimelineValue(segment?.start_time ?? 0);
    const duration = Math.max(0.1, safeTimelineNumber(segment?.duration, 0.1));
    const maxEndTime = Number.isFinite(options.maxEndTime)
        ? Math.max(startTime, safeTimelineNumber(options.maxEndTime, startTime))
        : Number.POSITIVE_INFINITY;
    const naturalEndTime = startTime + duration;
    let visualDuration = duration;

    if (Number.isFinite(maxEndTime) && maxEndTime < naturalEndTime) {
        const overlapAmount = naturalEndTime - maxEndTime;
        if (overlapAmount <= 0.011) {
            visualDuration = Math.max(0.1, maxEndTime - startTime);
        }
    }

    const leftPx = Math.max(0, startTime * this.timelineState.timelinePixelsPerSecond);
    const widthPx = this.getTimelineSegmentVisualWidthPx(visualDuration, { collapsed });

    return {
        startTime,
        duration,
        visualDuration,
        leftPx,
        widthPx,
    };
};

IndexTTSApp.prototype.getTimelineSegmentMetaLabel = function(segment, options = {}) {
    const metrics = options.metrics || this.getTimelineSegmentRenderMetrics(segment, options);
    const mediaKind = getTimelineSegmentMediaKind(options.track || null, segment);
    if (mediaKind !== 'dialogue') {
        return buildTimelineSegmentMeta(metrics.startTime, metrics.duration, getTimelineSegmentMediaLabel(mediaKind));
    }
    const fallbackEmotion = options.includeEmotion === false
        ? ''
        : (segment?.emotion_text || (segment?.emotion_control_method === 'from_text' ? 'custom' : 'speaker'));
    const emotionLabel = options.emotionLabel ?? fallbackEmotion;
    return buildTimelineSegmentMeta(metrics.startTime, metrics.duration, emotionLabel);
};

IndexTTSApp.prototype.getTimelineSegmentVisualWidthPx = function(duration, options = {}) {
    const collapsed = options.collapsed === true;
    const minimumWidthPx = collapsed ? 28 : 36;
    const pixelsPerSecond = Math.max(
        0,
        safeTimelineNumber(options.pixelsPerSecond, this.timelineState.timelinePixelsPerSecond),
    );
    const durationWidthPx = Math.max(
        0,
        safeTimelineNumber(duration, 0.1) * pixelsPerSecond,
    );

    return Math.max(minimumWidthPx, durationWidthPx);
};
