function safeTimelineNumber(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

IndexTTSApp.prototype.formatTimelinePlaybackClock = function(value) {
    const totalSeconds = Math.max(0, Math.floor(safeTimelineNumber(value, 0)));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    }

    return `${minutes}:${String(seconds).padStart(2, '0')}`;
};

IndexTTSApp.prototype.isTimelinePlaybackBoundToProject = function(projectId = this.timelineState.currentTimelineProjectId) {
    return Boolean(projectId && this.timelineState.timelinePlaybackAudio && this.timelineState.timelinePlaybackProjectId === projectId);
};

IndexTTSApp.prototype.getTimelinePlaybackStatusText = function(projectId = this.timelineState.currentTimelineProjectId) {
    if (!projectId) {
        return 'Load a timeline to preview the mix.';
    }

    const duration = this.isTimelinePlaybackBoundToProject(projectId)
        ? Math.max(
            safeTimelineNumber(this.timelineState.timelinePlaybackDuration, 0),
            this.getTimelinePlaybackBoundDuration(),
        )
        : safeTimelineNumber(this.timelineState.currentTimelineProject?.total_duration, 0);

    if (this.isTimelinePlaybackBoundToProject(projectId)) {
        const current = this.formatTimelinePlaybackClock(this.timelineState.timelinePlaybackCurrentTime);
        const total = this.formatTimelinePlaybackClock(duration);
        if (this.timelineState.timelinePlaybackIsPlaying) {
            return `Playing ${current} / ${total}`;
        }
        if (safeTimelineNumber(this.timelineState.timelinePlaybackCurrentTime, 0) > 0) {
            return `Paused ${current} / ${total}`;
        }
        return `Ready ${current} / ${total}`;
    }

    if (this.timelineState.timelineExportDirty) {
        return 'Preview will export the latest mix first.';
    }

    return `Ready 0:00 / ${this.formatTimelinePlaybackClock(duration)}`;
};

IndexTTSApp.prototype.getTimelinePlaybackToggleLabel = function(projectId = this.timelineState.currentTimelineProjectId, context = 'timeline') {
    const isMixContext = context === 'mix';
    const baseLabel = isMixContext ? 'Preview Mix' : 'Preview Timeline';
    const resumeLabel = isMixContext ? 'Resume Mix' : 'Resume Timeline';
    const pauseLabel = isMixContext ? 'Pause Mix' : 'Pause Timeline';

    if (this.isTimelinePlaybackBoundToProject(projectId) && this.timelineState.timelinePlaybackIsPlaying) {
        return pauseLabel;
    }

    if (this.isTimelinePlaybackBoundToProject(projectId) && safeTimelineNumber(this.timelineState.timelinePlaybackCurrentTime, 0) > 0) {
        return resumeLabel;
    }

    return baseLabel;
};

IndexTTSApp.prototype.getTimelinePlaybackToggleIcon = function(projectId = this.timelineState.currentTimelineProjectId) {
    return this.isTimelinePlaybackBoundToProject(projectId) && this.timelineState.timelinePlaybackIsPlaying
        ? 'fa-pause'
        : 'fa-play';
};

IndexTTSApp.prototype.getTimelinePlaybackLeadingTrimSeconds = function() {
    return Math.max(0, safeTimelineNumber(this.timelineState.currentTimelineExportLeadingTrimMs, 0) / 1000);
};

IndexTTSApp.prototype.getTimelinePlaybackTrailingTrimSeconds = function() {
    return Math.max(0, safeTimelineNumber(this.timelineState.currentTimelineExportTrailingTrimMs, 0) / 1000);
};

IndexTTSApp.prototype.getTimelinePlaybackTimelineTime = function(audioSeconds) {
    return Math.max(0, safeTimelineNumber(audioSeconds, 0) + this.getTimelinePlaybackLeadingTrimSeconds());
};

IndexTTSApp.prototype.getTimelinePlaybackAudioTime = function(timelineSeconds) {
    return Math.max(0, safeTimelineNumber(timelineSeconds, 0) - this.getTimelinePlaybackLeadingTrimSeconds());
};

IndexTTSApp.prototype.getTimelinePlaybackBoundDuration = function() {
    const audioDuration = safeTimelineNumber(this.timelineState.timelinePlaybackAudio?.duration, 0);
    const mappedAudioDuration = this.getTimelinePlaybackTimelineTime(audioDuration);
    const projectedDuration = Math.max(
        0,
        safeTimelineNumber(this.timelineState.currentTimelineProject?.total_duration, 0) - this.getTimelinePlaybackTrailingTrimSeconds(),
    );

    return Math.max(mappedAudioDuration, projectedDuration);
};

IndexTTSApp.prototype.stopTimelinePlaybackLoop = function() {
    if (this.timelineState.timelinePlaybackAnimationFrame) {
        window.cancelAnimationFrame(this.timelineState.timelinePlaybackAnimationFrame);
        this.timelineState.timelinePlaybackAnimationFrame = null;
    }
};

IndexTTSApp.prototype.setTimelinePlaybackPosition = function(seconds, {
    autoScroll = false,
    refreshControls = false,
    refreshStatus = true,
    forceStatus = false,
} = {}) {
    this.timelineState.timelinePlaybackCurrentTime = Math.max(0, safeTimelineNumber(seconds, 0));
    if (this.timelineState.timelinePlaybackAudio) {
        this.timelineState.timelinePlaybackDuration = Math.max(
            this.getTimelinePlaybackBoundDuration(),
            safeTimelineNumber(this.timelineState.timelinePlaybackDuration, 0),
        );
    }
    this.syncTimelinePlaybackVisuals({ autoScroll });
    if (refreshStatus) {
        this.updateTimelinePlaybackStatusText(forceStatus);
    }
    if (refreshControls) {
        this.updateTimelinePlaybackControls();
    }
};

IndexTTSApp.prototype.startTimelinePlaybackLoop = function() {
    this.stopTimelinePlaybackLoop();

    const tick = () => {
        if (!this.timelineState.timelinePlaybackAudio) {
            this.timelineState.timelinePlaybackAnimationFrame = null;
            return;
        }

        this.setTimelinePlaybackPosition(this.getTimelinePlaybackTimelineTime(this.timelineState.timelinePlaybackAudio.currentTime), {
            autoScroll: this.timelineState.timelinePlaybackIsPlaying,
        });

        if (!this.timelineState.timelinePlaybackAudio.paused && !this.timelineState.timelinePlaybackAudio.ended) {
            this.timelineState.timelinePlaybackAnimationFrame = window.requestAnimationFrame(tick);
        } else {
            this.timelineState.timelinePlaybackAnimationFrame = null;
        }
    };

    this.timelineState.timelinePlaybackAnimationFrame = window.requestAnimationFrame(tick);
};

IndexTTSApp.prototype.bindTimelinePlaybackAudio = function(audio) {
    if (!audio) {
        return;
    }

    audio.preload = 'auto';
    audio.crossOrigin = 'anonymous';

    audio.onloadedmetadata = () => {
        this.timelineState.timelinePlaybackDuration = this.getTimelinePlaybackBoundDuration();
        this.setTimelinePlaybackPosition(this.getTimelinePlaybackTimelineTime(audio.currentTime), {
            autoScroll: false,
            forceStatus: true,
        });
    };

    audio.ontimeupdate = () => {
        if (!this.timelineState.timelinePlaybackIsPlaying) {
            this.setTimelinePlaybackPosition(this.getTimelinePlaybackTimelineTime(audio.currentTime), {
                autoScroll: false,
                forceStatus: true,
            });
        }
    };

    audio.onseeking = () => {
        this.setTimelinePlaybackPosition(this.getTimelinePlaybackTimelineTime(audio.currentTime), {
            autoScroll: false,
            forceStatus: true,
        });
    };

    audio.onplay = () => {
        this.timelineState.timelinePlaybackIsPlaying = true;
        this.startTimelinePlaybackLoop();
        this.updateTimelinePlaybackControls();
    };

    audio.onpause = () => {
        this.timelineState.timelinePlaybackIsPlaying = false;
        this.stopTimelinePlaybackLoop();
        this.setTimelinePlaybackPosition(this.getTimelinePlaybackTimelineTime(audio.currentTime), {
            autoScroll: false,
            forceStatus: true,
        });
        this.renderTimelineSelectedSegmentPanel?.();
        this.refreshScriptCanvasTimelineSelection?.();
        this.updateTimelinePlaybackControls();
    };

    audio.onended = () => {
        this.timelineState.timelinePlaybackIsPlaying = false;
        this.stopTimelinePlaybackLoop();
        this.setTimelinePlaybackPosition(this.getTimelinePlaybackTimelineTime(audio.duration || 0), {
            autoScroll: false,
            forceStatus: true,
        });
        this.renderTimelineSelectedSegmentPanel?.();
        this.refreshScriptCanvasTimelineSelection?.();
        this.updateTimelinePlaybackControls();
    };
};

IndexTTSApp.prototype.ensureTimelinePlaybackAudio = async function() {
    if (!this.timelineState.currentTimelineProjectId) {
        throw new Error('Load a timeline project first');
    }

    await this.ensureTimelineExportReady();

    if (!this.timelineState.timelinePlaybackAudio) {
        this.timelineState.timelinePlaybackAudio = new Audio();
        this.bindTimelinePlaybackAudio(this.timelineState.timelinePlaybackAudio);
    }

    const playbackAudio = this.timelineState.timelinePlaybackAudio;
    const exportStamp = safeTimelineNumber(this.timelineState.currentTimelineExportStamp, 0);
    const needsReload = !this.isTimelinePlaybackBoundToProject(this.timelineState.currentTimelineProjectId)
        || this.timelineState.timelinePlaybackExportStamp !== exportStamp;

    if (!needsReload) {
        return playbackAudio;
    }

    try {
        playbackAudio.pause();
    } catch (error) {
        console.warn('Failed to pause timeline playback before reload:', error);
    }

    const audioUrl = `${this.apiBaseUrl}/timeline/${this.timelineState.currentTimelineProjectId}/export/download?_t=${exportStamp || Date.now()}`;

    await new Promise((resolve, reject) => {
        const handleLoaded = () => {
            cleanup();
            resolve();
        };
        const handleError = () => {
            cleanup();
            reject(new Error('Timeline preview audio could not be loaded'));
        };
        const cleanup = () => {
            playbackAudio.removeEventListener('loadedmetadata', handleLoaded);
            playbackAudio.removeEventListener('error', handleError);
        };

        playbackAudio.addEventListener('loadedmetadata', handleLoaded, { once: true });
        playbackAudio.addEventListener('error', handleError, { once: true });
        playbackAudio.src = audioUrl;
        playbackAudio.load();
    });

    this.timelineState.timelinePlaybackProjectId = this.timelineState.currentTimelineProjectId;
    this.timelineState.timelinePlaybackExportStamp = exportStamp;
    this.timelineState.timelinePlaybackDuration = this.getTimelinePlaybackBoundDuration();
    this.timelineState.timelinePlaybackCurrentTime = 0;
    this.timelineState.timelinePlaybackIsPlaying = false;
    this.timelineState.timelinePlaybackActiveSegmentIds = new Set();
    this.timelineState.timelinePlaybackLastStatusText = '';
    this.syncTimelinePlaybackVisuals({ autoScroll: false });
    this.updateTimelinePlaybackControls();

    return playbackAudio;
};

IndexTTSApp.prototype.stopTimelinePlayback = function({ resetTime = true, release = false } = {}) {
    this.stopTimelinePlaybackLoop();

    if (this.timelineState.timelinePlaybackAudio) {
        try {
            this.timelineState.timelinePlaybackAudio.pause();
            if (resetTime) {
                this.timelineState.timelinePlaybackAudio.currentTime = 0;
            }
        } catch (error) {
            console.warn('Failed to stop timeline playback:', error);
        }
    }

    this.timelineState.timelinePlaybackIsPlaying = false;

    if (resetTime) {
        this.timelineState.timelinePlaybackCurrentTime = 0;
    } else if (this.timelineState.timelinePlaybackAudio) {
        this.timelineState.timelinePlaybackCurrentTime = this.getTimelinePlaybackTimelineTime(
            safeTimelineNumber(this.timelineState.timelinePlaybackAudio.currentTime, this.timelineState.timelinePlaybackCurrentTime),
        );
    }

    if (release) {
        if (this.timelineState.timelinePlaybackAudio) {
            this.timelineState.timelinePlaybackAudio.src = '';
            this.timelineState.timelinePlaybackAudio.load();
        }
        this.timelineState.timelinePlaybackAudio = null;
        this.timelineState.timelinePlaybackProjectId = null;
        this.timelineState.timelinePlaybackDuration = 0;
        this.timelineState.timelinePlaybackExportStamp = 0;
    }

    this.timelineState.timelinePlaybackActiveSegmentIds = new Set();
    this.timelineState.timelinePlaybackLastStatusText = '';
    this.syncTimelinePlaybackVisuals({ autoScroll: false });
    this.updateTimelinePlaybackControls();
};

IndexTTSApp.prototype.getTimelinePlaybackSeekTime = function(clientX, rulerElement) {
    const rawTime = this.getTimelineRawTimeFromLaneClientX(clientX, rulerElement);
    const maxDuration = Math.max(
        0,
        safeTimelineNumber(this.timelineState.currentTimelineProject?.total_duration, 0),
        safeTimelineNumber(this.timelineState.timelinePlaybackDuration, 0),
    );

    if (maxDuration <= 0) {
        return Math.max(0, rawTime);
    }

    return Math.max(0, Math.min(rawTime, maxDuration));
};

IndexTTSApp.prototype.seekTimelinePlayback = async function(seconds, { resumeIfPlaying = true } = {}) {
    if (!this.timelineState.currentTimelineProjectId) {
        throw new Error('Load a timeline project first');
    }

    const targetSeconds = Math.max(0, safeTimelineNumber(seconds, 0));
    const playbackAudio = await this.ensureTimelinePlaybackAudio();
    const wasPlaying = resumeIfPlaying && !playbackAudio.paused && !playbackAudio.ended;
    const duration = Math.max(0, this.getTimelinePlaybackBoundDuration());
    const previewableStart = this.getTimelinePlaybackLeadingTrimSeconds();
    const clampedSeconds = duration > 0
        ? Math.max(previewableStart, Math.min(targetSeconds, duration))
        : Math.max(previewableStart, targetSeconds);

    const audioSeekSeconds = Math.max(
        0,
        Math.min(
            this.getTimelinePlaybackAudioTime(clampedSeconds),
            safeTimelineNumber(playbackAudio.duration, 0),
        ),
    );

    if (playbackAudio.ended && audioSeekSeconds < safeTimelineNumber(playbackAudio.duration, 0)) {
        playbackAudio.currentTime = 0;
    }

    playbackAudio.currentTime = audioSeekSeconds;
    this.timelineState.timelinePlaybackProjectId = this.timelineState.currentTimelineProjectId;
    this.timelineState.timelinePlaybackExportStamp = safeTimelineNumber(this.timelineState.currentTimelineExportStamp, this.timelineState.timelinePlaybackExportStamp);
    this.timelineState.timelinePlaybackDuration = duration;
    this.setTimelinePlaybackPosition(this.getTimelinePlaybackTimelineTime(playbackAudio.currentTime), {
        autoScroll: false,
        refreshControls: true,
        forceStatus: true,
    });

    if (wasPlaying) {
        await playbackAudio.play();
    }

    return clampedSeconds;
};

IndexTTSApp.prototype.handleTimelineRulerSeek = async function(event) {
    if (!this.timelineState.currentTimelineProjectId) {
        this.showNotification('Warning', 'Load a timeline project first', 'warning');
        return;
    }

    const rulerElement = event.currentTarget;
    if (!rulerElement) {
        return;
    }

    event.preventDefault();

    try {
        const targetSeconds = this.getTimelinePlaybackSeekTime(event.clientX, rulerElement);
        await this.seekTimelinePlayback(targetSeconds);
    } catch (error) {
        console.error('Failed to seek timeline playback:', error);
        this.showNotification('Error', 'Failed to seek the timeline mix', 'error');
    }
};

IndexTTSApp.prototype.ensureTimelinePlaybackVisible = function(container, playheadLeftPx) {
    if (!container || !Number.isFinite(playheadLeftPx)) {
        return;
    }

    const computed = window.getComputedStyle(container);
    const headerWidth = safeTimelineNumber(
        computed.getPropertyValue('--timeline-track-header-width'),
        240,
    );
    const laneViewportWidth = Math.max(0, container.clientWidth - headerWidth);
    if (laneViewportWidth <= 0) {
        return;
    }

    const margin = Math.max(60, laneViewportWidth * 0.2);
    const visibleStart = container.scrollLeft;
    const visibleEnd = visibleStart + laneViewportWidth;

    if (playheadLeftPx < visibleStart + margin || playheadLeftPx > visibleEnd - margin) {
        const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
        const desiredScrollLeft = Math.max(
            0,
            Math.min(playheadLeftPx - laneViewportWidth * 0.35, maxScrollLeft),
        );
        container.scrollLeft = desiredScrollLeft;
    }
};

IndexTTSApp.prototype.getTimelinePlaybackActiveSegmentIds = function(playbackTime, playbackVisible) {
    if (!playbackVisible || !this.timelineState.currentTimelineProject?.tracks?.length) {
        return new Set();
    }

    const activeIds = new Set();
    (this.timelineState.currentTimelineProject.tracks || []).forEach((track) => {
        (track.segments || []).forEach((segment) => {
            const start = safeTimelineNumber(segment.start_time, 0);
            const end = start + safeTimelineNumber(segment.duration, 0);
            if (playbackTime >= start && playbackTime < end) {
                activeIds.add(String(segment.segment_id));
            }
        });
    });
    return activeIds;
};

IndexTTSApp.prototype.getTimelinePlaybackPrimaryActiveSegment = function(playbackTime, playbackVisible) {
    if (!playbackVisible || !this.timelineState.currentTimelineProject?.tracks?.length) {
        return null;
    }

    let selectedCandidate = null;
    (this.timelineState.currentTimelineProject.tracks || []).forEach((track, trackIndex) => {
        (track.segments || []).forEach((segment, segmentIndex) => {
            const start = safeTimelineNumber(segment.start_time, 0);
            const end = start + safeTimelineNumber(segment.duration, 0);
            if (playbackTime < start || playbackTime >= end) {
                return;
            }

            const candidate = {
                trackId: track.track_id,
                segmentId: segment.segment_id,
                start,
                end,
                trackIndex,
                segmentIndex,
            };

            if (!selectedCandidate) {
                selectedCandidate = candidate;
                return;
            }

            if (candidate.start < selectedCandidate.start) {
                selectedCandidate = candidate;
                return;
            }

            if (candidate.start === selectedCandidate.start && candidate.trackIndex < selectedCandidate.trackIndex) {
                selectedCandidate = candidate;
                return;
            }

            if (
                candidate.start === selectedCandidate.start
                && candidate.trackIndex === selectedCandidate.trackIndex
                && candidate.segmentIndex < selectedCandidate.segmentIndex
            ) {
                selectedCandidate = candidate;
            }
        });
    });

    return selectedCandidate;
};

IndexTTSApp.prototype.applyTimelineSelectionVisuals = function(trackId, segmentId) {
    const normalizedTrackId = trackId == null ? '' : String(trackId);
    const normalizedSegmentId = segmentId == null ? '' : String(segmentId);

    document.querySelectorAll('.timeline-track-header[data-track-id], .timeline-track-lane[data-track-id]').forEach((element) => {
        element.classList.toggle('selected', Boolean(normalizedTrackId) && element.dataset.trackId === normalizedTrackId);
    });

    document.querySelectorAll('.timeline-track-segment[data-track-id][data-segment-id]').forEach((element) => {
        const isSelected = Boolean(normalizedTrackId)
            && Boolean(normalizedSegmentId)
            && element.dataset.trackId === normalizedTrackId
            && element.dataset.segmentId === normalizedSegmentId;
        element.classList.toggle('selected', isSelected);
        if (element.hasAttribute('aria-pressed')) {
            element.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
        }
    });
};

IndexTTSApp.prototype.refreshScriptCanvasTimelineSelection = function() {
    if (typeof this.renderScriptCanvasTimelineSummary !== 'function') {
        return;
    }

    const content = document.getElementById('script-canvas-timeline-content');
    if (!content) {
        return;
    }

    const scrollContainer = content.querySelector('.script-canvas-timeline-scroll');
    const scrollLeft = scrollContainer?.scrollLeft ?? 0;
    const scrollTop = scrollContainer?.scrollTop ?? 0;

    this.renderScriptCanvasTimelineSummary();

    const refreshedScrollContainer = content.querySelector('.script-canvas-timeline-scroll');
    if (refreshedScrollContainer) {
        refreshedScrollContainer.scrollLeft = scrollLeft;
        refreshedScrollContainer.scrollTop = scrollTop;
    }
};

IndexTTSApp.prototype.selectTimelinePlaybackSegment = function(trackId, segmentId) {
    const normalizedTrackId = trackId == null ? null : String(trackId);
    const normalizedSegmentId = segmentId == null ? null : String(segmentId);
    if (!normalizedTrackId || !normalizedSegmentId) {
        return false;
    }

    if (
        String(this.timelineState.selectedTimelineTrackId || '') === normalizedTrackId
        && String(this.timelineState.selectedTimelineSegmentId || '') === normalizedSegmentId
    ) {
        return false;
    }

    this.timelineState.selectedTimelineTrackId = normalizedTrackId;
    this.timelineState.selectedTimelineSegmentId = normalizedSegmentId;
    this.applyTimelineSelectionVisuals(normalizedTrackId, normalizedSegmentId);
    if (!this.timelineState.timelinePlaybackIsPlaying) {
        this.renderTimelineSelectedSegmentPanel?.();
        this.refreshScriptCanvasTimelineSelection?.();
    }
    return true;
};

IndexTTSApp.prototype.updateTimelinePlaybackStatusText = function(force = false) {
    const playbackStatus = this.getTimelinePlaybackStatusText(this.timelineState.currentTimelineProjectId);
    if (!force && playbackStatus === this.timelineState.timelinePlaybackLastStatusText) {
        return;
    }

    this.timelineState.timelinePlaybackLastStatusText = playbackStatus;

    const timelineInlineStatus = document.getElementById('timeline-inline-playback-status');
    if (timelineInlineStatus) {
        timelineInlineStatus.textContent = playbackStatus;
    }

    const scriptCanvasStatus = document.getElementById('script-canvas-timeline-playback-status');
    if (scriptCanvasStatus) {
        scriptCanvasStatus.textContent = playbackStatus;
    }
};

IndexTTSApp.prototype.syncTimelinePlaybackVisuals = function({ autoScroll = false } = {}) {
    const playbackTime = safeTimelineNumber(this.timelineState.timelinePlaybackCurrentTime, 0);
    const playbackVisible = this.isTimelinePlaybackBoundToProject(this.timelineState.currentTimelineProjectId)
        && (this.timelineState.timelinePlaybackIsPlaying || playbackTime > 0);
    const playheadLeftPx = Math.max(0, playbackTime * safeTimelineNumber(this.timelineState.timelinePixelsPerSecond, 140));

    document.querySelectorAll('.timeline-playhead').forEach((element) => {
        element.style.left = `${playheadLeftPx}px`;
        element.classList.toggle('is-visible', playbackVisible);
    });

    const nextActiveSegmentIds = this.getTimelinePlaybackActiveSegmentIds(playbackTime, playbackVisible);
    const primaryActiveSegment = this.getTimelinePlaybackPrimaryActiveSegment(playbackTime, playbackVisible);
    if (primaryActiveSegment) {
        this.selectTimelinePlaybackSegment?.(primaryActiveSegment.trackId, primaryActiveSegment.segmentId);
    }
    const previousActiveSegmentIds = this.timelineState.timelinePlaybackActiveSegmentIds instanceof Set
        ? this.timelineState.timelinePlaybackActiveSegmentIds
        : new Set();

    previousActiveSegmentIds.forEach((segmentId) => {
        if (nextActiveSegmentIds.has(segmentId)) {
            return;
        }
        document.querySelectorAll(`.timeline-track-segment[data-segment-id="${segmentId}"]`).forEach((segmentElement) => {
            segmentElement.classList.remove('playback-active');
        });
    });

    nextActiveSegmentIds.forEach((segmentId) => {
        if (previousActiveSegmentIds.has(segmentId)) {
            return;
        }
        document.querySelectorAll(`.timeline-track-segment[data-segment-id="${segmentId}"]`).forEach((segmentElement) => {
            segmentElement.classList.add('playback-active');
        });
    });
    this.timelineState.timelinePlaybackActiveSegmentIds = nextActiveSegmentIds;

    if (playbackVisible && autoScroll && this.timelineState.timelinePlaybackIsPlaying) {
        document.querySelectorAll('.timeline-scroll-container').forEach((container) => {
            this.ensureTimelinePlaybackVisible(container, playheadLeftPx);
        });
    }
};

IndexTTSApp.prototype.updateTimelinePlaybackControls = function() {
    const activeProjectId = this.timelineState.currentTimelineProjectId;
    const toggleLabel = this.getTimelinePlaybackToggleLabel(activeProjectId);
    const toggleIcon = this.getTimelinePlaybackToggleIcon(activeProjectId);
    const isProjectLoaded = Boolean(activeProjectId);
    const stopDisabled = !this.isTimelinePlaybackBoundToProject(activeProjectId)
        || (!this.timelineState.timelinePlaybackIsPlaying && safeTimelineNumber(this.timelineState.timelinePlaybackCurrentTime, 0) <= 0);

    const staticToggle = document.getElementById('timeline-play-export-btn');
    if (staticToggle) {
        staticToggle.disabled = !isProjectLoaded;
        staticToggle.innerHTML = `<i class="fas ${toggleIcon}"></i> ${toggleLabel}`;
    }

    const timelineInlineToggle = document.getElementById('timeline-inline-playback-toggle-btn');
    if (timelineInlineToggle) {
        timelineInlineToggle.disabled = !isProjectLoaded;
        timelineInlineToggle.innerHTML = `<i class="fas ${toggleIcon}"></i> ${toggleLabel}`;
    }

    const timelineInlineStop = document.getElementById('timeline-inline-playback-stop-btn');
    if (timelineInlineStop) {
        timelineInlineStop.disabled = stopDisabled;
    }

    const scriptCanvasToggle = document.getElementById('script-canvas-play-timeline-btn');
    if (scriptCanvasToggle) {
        scriptCanvasToggle.innerHTML = `<i class="fas ${toggleIcon}"></i> ${this.getTimelinePlaybackToggleLabel(activeProjectId, 'mix')}`;
    }

    const scriptCanvasStop = document.getElementById('script-canvas-stop-timeline-btn');
    if (scriptCanvasStop) {
        scriptCanvasStop.disabled = stopDisabled;
    }

    this.updateTimelinePlaybackStatusText(true);
};
