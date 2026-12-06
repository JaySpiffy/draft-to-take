import {
    escapeTimelineHtml,
    formatTimelineVolumePercent,
    getTimelineSegmentMediaKind,
    getTimelineTrackMediaKind,
    safeTimelineNumber,
    sortTimelineTracksForDisplay,
} from './timelineEditorShared.js';

const TIMELINE_TARGET_RULER_MARKS = 180;

function getTimelineRulerStep(totalDurationSeconds, pixelsPerSecond, targetMarks = TIMELINE_TARGET_RULER_MARKS) {
    const duration = Math.max(0, Number(totalDurationSeconds) || 0);
    const pxPerSecond = Math.max(1, Number(pixelsPerSecond) || 1);
    const safeTargetMarks = Math.max(24, Number(targetMarks) || TIMELINE_TARGET_RULER_MARKS);
    const minimumStep = Math.max(1, duration / safeTargetMarks, 64 / pxPerSecond);
    const baseSteps = [1, 2, 5];
    let magnitude = 1;
    while (magnitude < 1_000_000_000) {
        for (const baseStep of baseSteps) {
            const step = baseStep * magnitude;
            if (step >= minimumStep) {
                return step;
            }
        }
        magnitude *= 10;
    }
    return magnitude;
}

function formatTimelineRulerLabel(seconds) {
    const safeSeconds = Math.max(0, Math.round(Number(seconds) || 0));
    if (safeSeconds < 60) {
        return `${safeSeconds}s`;
    }
    const minutes = Math.floor(safeSeconds / 60);
    const remainingSeconds = safeSeconds % 60;
    return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
}

IndexTTSApp.prototype.renderTimelineProject = function() {
    const shell = document.getElementById('timeline-editor-shell');
    if (!shell) {
        return;
    }

    if (!this.timelineState.currentTimelineProject) {
        shell.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-grip-lines"></i>
                <p>No timeline loaded yet.</p>
                <p class="empty-state-detail">Create a blank timeline above, add speaker tracks, then write segments directly in the standalone builder.</p>
            </div>
        `;
        this.renderTimelineSelectedSegmentPanel();
        this.updateTimelineProjectSummary();
        this.updateTimelineStandaloneBuilder();
        return;
    }

    const project = this.timelineState.currentTimelineProject;
    const trackCount = project.tracks?.length || 0;
    const segmentCount = (project.tracks || []).reduce((total, track) => total + (track.segments?.length || 0), 0);
    const hasVisualMedia = (project.tracks || []).some((track) => (track.segments || []).some((segment) => (
        getTimelineSegmentMediaKind(track, segment) === 'visual' && Boolean(segment.visual_filename)
    )));
    const totalDuration = this.getTimelineVisualDuration();
    const widthPx = Math.ceil(totalDuration * this.timelineState.timelinePixelsPerSecond);
    const zoomLabel = `${Math.round(this.timelineState.timelinePixelsPerSecond)} px/s`;
    const playbackStatusText = this.getTimelinePlaybackStatusText(project.project_id);
    const playbackToggleLabel = this.getTimelinePlaybackToggleLabel(project.project_id);
    const playbackToggleIcon = this.getTimelinePlaybackToggleIcon(project.project_id);
    const playbackStopDisabled = !this.isTimelinePlaybackBoundToProject(project.project_id)
        || (!this.timelineState.timelinePlaybackIsPlaying && safeTimelineNumber(this.timelineState.timelinePlaybackCurrentTime, 0) <= 0);
    const rulerMarks = [];
    const displayTracks = sortTimelineTracksForDisplay(project.tracks || []);
    const selectedTrackId = this.timelineState.selectedTimelineTrackId || displayTracks[0]?.track_id || '';
    const selectedTrack = this.findTimelineTrack(selectedTrackId);
    const speakerOptionsHtml = this.getTimelineSpeakerOptionsHtml();

    const rulerStep = getTimelineRulerStep(totalDuration, this.timelineState.timelinePixelsPerSecond);
    for (let second = 0; second <= Math.ceil(totalDuration); second += rulerStep) {
        rulerMarks.push(`
            <div class="timeline-ruler-mark" style="left:${second * this.timelineState.timelinePixelsPerSecond}px">
                <span>${formatTimelineRulerLabel(second)}</span>
            </div>
        `);
    }

    const tracksHtml = displayTracks.map((track, trackIndex) => {
        const trackMediaKind = getTimelineTrackMediaKind(track);
        const isVisualTrack = trackMediaKind === 'visual';
        const isTextOverlayTrack = trackMediaKind === 'title' || trackMediaKind === 'caption';
        const isScreenTrack = isVisualTrack || isTextOverlayTrack;
        const isSelectedTrack = track.track_id === this.timelineState.selectedTimelineTrackId;
        const isCollapsedTrack = this.isTimelineTrackCollapsed(track.track_id);
        const nextStartTime = this.getTimelineRecommendedStartTime(track.track_id).toFixed(2);
        const speakerDisplayName = this.getTimelineSpeakerDisplayName(track.speaker_filename) || track.speaker_filename;
        const trackSubtitle = isVisualTrack
            ? 'Planned and generated shots'
            : trackMediaKind === 'title'
                ? 'Opening cards and on-screen titles'
                : trackMediaKind === 'caption'
                    ? 'Dialogue captions for film export'
                    : speakerDisplayName;
        const orderedTrackSegments = [...(track.segments || [])]
            .sort((left, right) => safeTimelineNumber(left.start_time, 0) - safeTimelineNumber(right.start_time, 0));

        const segmentsHtml = orderedTrackSegments.map((segment, segmentIndex) => {
            const segmentMediaKind = getTimelineSegmentMediaKind(track, segment);
            const isVisualPlaceholder = segmentMediaKind === 'visual' && !segment.visual_filename;
            const isTextOverlay = segmentMediaKind === 'title' || segmentMediaKind === 'caption';
            const isSelectedSegment = track.track_id === this.timelineState.selectedTimelineTrackId && segment.segment_id === this.timelineState.selectedTimelineSegmentId;
            const isGeneratingSegment = this.isTimelineSegmentGenerating?.(track.track_id, segment.segment_id, project.project_id);
            const nextSegment = orderedTrackSegments[segmentIndex + 1] || null;
            const metrics = this.getTimelineSegmentRenderMetrics(segment, {
                collapsed: isCollapsedTrack,
                maxEndTime: nextSegment ? safeTimelineNumber(nextSegment.start_time, Number.POSITIVE_INFINITY) : Number.POSITIVE_INFINITY,
            });
            const audioClass = segmentMediaKind === 'visual'
                ? isVisualPlaceholder ? 'visual-placeholder' : 'has-visual'
                : isTextOverlay ? 'has-text-overlay'
                : segment.audio_filename ? 'has-audio' : 'missing-audio';
            const qualitySummary = isTextOverlay || segmentMediaKind === 'visual'
                ? null
                : this.getScriptCanvasSegmentQualitySummary?.(
                    track.track_id,
                    segment.segment_id,
                    segment,
                    project.project_id,
                );
            const emotionLabel = segment.emotion_text || (segment.emotion_control_method === 'from_text' ? 'custom' : 'speaker');
            const metaLabel = this.getTimelineSegmentMetaLabel(segment, {
                collapsed: isCollapsedTrack,
                metrics,
                track,
                emotionLabel,
            });

            return `
                <button
                    type="button"
                    class="timeline-track-segment ${audioClass} ${isVisualPlaceholder ? 'is-placeholder' : ''} ${qualitySummary?.className || ''} ${isSelectedSegment ? 'selected' : ''} ${isGeneratingSegment ? 'generating' : ''} ${isCollapsedTrack ? 'compact' : ''}"
                    data-track-id="${track.track_id}"
                    data-segment-id="${segment.segment_id}"
                    data-start-time="${safeTimelineNumber(segment.start_time, 0)}"
                    data-end-time="${safeTimelineNumber(segment.start_time, 0) + safeTimelineNumber(segment.duration, 0)}"
                    style="left:${metrics.leftPx}px;width:${metrics.widthPx}px"
                    title="${escapeTimelineHtml(segment.text)}"
                >
                    <span class="timeline-segment-trim-handle left" data-trim-edge="left" aria-hidden="true"></span>
                    <span class="timeline-segment-trim-handle right" data-trim-edge="right" aria-hidden="true"></span>
                    <span class="timeline-segment-title">${escapeTimelineHtml(segment.text)}</span>
                    <span class="timeline-segment-meta">${escapeTimelineHtml(metaLabel)}</span>
                </button>
            `;
        }).join('');

        return `
            <div class="timeline-track-row ${isCollapsedTrack ? 'is-collapsed' : ''}">
                <div class="timeline-track-header ${isSelectedTrack ? 'selected' : ''} ${isCollapsedTrack ? 'collapsed' : ''}" data-track-id="${track.track_id}">
                    <div class="timeline-track-header-top">
                        <div class="timeline-track-labels" title="${escapeTimelineHtml(`${track.track_name || 'Untitled Track'} - ${trackSubtitle}`)}">
                            <div class="timeline-track-title">${escapeTimelineHtml(track.track_name)}</div>
                            <div class="timeline-track-subtitle">${escapeTimelineHtml(trackSubtitle)}</div>
                        </div>
                        <div class="timeline-track-header-actions">
                            <button type="button" class="btn btn-secondary btn-small timeline-track-order" data-track-id="${track.track_id}" data-direction="up" ${trackIndex === 0 ? 'disabled' : ''} title="Move lane up">
                                <i class="fas fa-arrow-up"></i> Up
                            </button>
                            <button type="button" class="btn btn-secondary btn-small timeline-track-order" data-track-id="${track.track_id}" data-direction="down" ${trackIndex === displayTracks.length - 1 ? 'disabled' : ''} title="Move lane down">
                                <i class="fas fa-arrow-down"></i> Down
                            </button>
                            <button
                                type="button"
                                class="btn btn-secondary btn-small timeline-track-collapse"
                                data-track-id="${track.track_id}"
                            >
                                <i class="fas ${isCollapsedTrack ? 'fa-chevron-down' : 'fa-chevron-up'}"></i> ${isCollapsedTrack ? 'Expand' : 'Collapse'}
                            </button>
                            <button
                                type="button"
                                class="btn btn-secondary btn-small ${isVisualTrack ? 'timeline-open-visual-storyboard' : 'timeline-track-add-segment'}"
                                data-track-id="${track.track_id}"
                                data-start-time="${nextStartTime}"
                            >
                                <i class="fas ${isVisualTrack ? 'fa-clapperboard' : 'fa-plus'}"></i> ${isVisualTrack ? 'Add Shot' : 'Segment'}
                            </button>
                        </div>
                    </div>
                    <div class="timeline-track-controls ${isScreenTrack ? 'timeline-visual-track-controls' : ''}">
                        ${isScreenTrack ? '' : `
                        <label class="timeline-track-volume-control">
                            <span class="timeline-track-volume-label">Level</span>
                            <input
                                type="range"
                                class="timeline-track-volume"
                                data-track-id="${track.track_id}"
                                min="0"
                                max="150"
                                step="5"
                                value="${Math.round(safeTimelineNumber(track.volume, 1) * 100)}"
                                aria-label="Track level for ${escapeTimelineHtml(track.track_name)}"
                            />
                            <span class="timeline-track-volume-value">${formatTimelineVolumePercent(track.volume)}</span>
                        </label>
                        `}
                        <button type="button" class="btn btn-secondary btn-small timeline-track-toggle" data-track-id="${track.track_id}" data-action="mute">
                            <i class="fas ${isScreenTrack ? (track.muted ? 'fa-eye-slash' : 'fa-eye') : (track.muted ? 'fa-volume-xmark' : 'fa-volume-high')}"></i> ${isScreenTrack ? (track.muted ? 'Hidden' : 'Visible') : (track.muted ? 'Muted' : 'Mute')}
                        </button>
                        ${isScreenTrack ? '' : `
                        <button type="button" class="btn btn-secondary btn-small timeline-track-toggle" data-track-id="${track.track_id}" data-action="solo">
                            <i class="fas fa-headphones"></i> ${track.solo ? 'Soloed' : 'Solo'}
                        </button>
                        `}
                        <button type="button" class="btn btn-secondary btn-small timeline-track-lock ${this.isTimelineTrackLocked?.(track.track_id) ? 'is-active' : ''}" data-track-id="${track.track_id}">
                            <i class="fas ${this.isTimelineTrackLocked?.(track.track_id) ? 'fa-lock' : 'fa-lock-open'}"></i> ${this.isTimelineTrackLocked?.(track.track_id) ? 'Locked' : 'Lock'}
                        </button>
                        <button type="button" class="btn btn-secondary btn-small timeline-track-delete" data-track-id="${track.track_id}">
                            <i class="fas fa-trash"></i> Remove
                        </button>
                    </div>
                </div>
                <div class="timeline-track-lane-wrapper">
                    <div class="timeline-track-lane ${isSelectedTrack ? 'selected' : ''} ${isCollapsedTrack ? 'collapsed' : ''}" data-track-id="${track.track_id}" style="width:${widthPx}px">
                        <div class="timeline-playhead timeline-playhead-lane ${this.isTimelinePlaybackBoundToProject(project.project_id) ? 'is-visible' : ''}" style="left:${Math.max(0, safeTimelineNumber(this.timelineState.timelinePlaybackCurrentTime, 0) * this.timelineState.timelinePixelsPerSecond)}px" aria-hidden="true"></div>
                        ${segmentsHtml || `
                            <div class="timeline-lane-empty">
                                <div class="timeline-lane-empty-copy">
                                    <span>${isVisualTrack ? 'No visual shots on this track yet.' : isTextOverlayTrack ? `No ${trackMediaKind}s on this track yet.` : 'No segments on this track yet.'}</span>
                                    <small>${isVisualTrack ? 'Plan shots from Script Canvas or open the visual library to place existing media.' : isTextOverlayTrack ? 'Add timed text here, or build captions automatically from the active dialogue.' : 'Double-click anywhere on this lane or use the quick add button to place the first line.'}</small>
                                </div>
                                <button
                                    type="button"
                                    class="btn btn-secondary btn-small ${isVisualTrack ? 'timeline-open-visual-storyboard' : 'timeline-lane-add-btn'}"
                                    data-track-id="${track.track_id}"
                                    data-start-time="${nextStartTime}"
                                >
                                    <i class="fas ${isVisualTrack ? 'fa-clapperboard' : 'fa-plus'}"></i> ${isVisualTrack ? 'Add shot' : 'Add segment here'}
                                </button>
                            </div>
                        `}
                    </div>
                </div>
            </div>
        `;
    }).join('');

    shell.innerHTML = `
        <div class="timeline-scroll-container" style="--timeline-lane-width:${widthPx}px">
            <div class="timeline-editor-toolbar" id="timeline-editor-toolbar">
                <div class="timeline-editor-toolbar-copy">
                    <span class="timeline-editor-toolbar-title">Edit On The Canvas</span>
                    <span class="timeline-editor-toolbar-subtitle">Use the ruler to judge timing, zoom the lane scale, and collapse tracks when you want more canvas.</span>
                    <div class="timeline-zoom-controls" role="group" aria-label="Timeline zoom">
                        <button type="button" class="btn btn-secondary btn-small" id="timeline-zoom-out-btn">
                            <i class="fas fa-magnifying-glass-minus"></i>
                        </button>
                        <label class="timeline-zoom-readout" for="timeline-zoom-slider">
                            <span>Zoom</span>
                            <input
                                id="timeline-zoom-slider"
                                type="range"
                                min="60"
                                max="260"
                                step="10"
                                value="${Math.round(this.timelineState.timelinePixelsPerSecond)}"
                            />
                            <strong id="timeline-zoom-label">${zoomLabel}</strong>
                        </label>
                        <button type="button" class="btn btn-secondary btn-small" id="timeline-zoom-in-btn">
                            <i class="fas fa-magnifying-glass-plus"></i>
                        </button>
                        <button type="button" class="btn btn-secondary btn-small" id="timeline-zoom-fit-btn">
                            <i class="fas fa-arrows-left-right-to-line"></i> Fit
                        </button>
                    </div>
                </div>
                <div class="timeline-editor-toolbar-actions">
                    <button type="button" class="btn btn-secondary btn-small" data-timeline-command="undo" title="Nothing to undo yet" disabled>
                        <i class="fas fa-rotate-left"></i> Undo
                    </button>
                    <button type="button" class="btn btn-secondary btn-small" data-timeline-command="redo" title="Nothing to redo yet" disabled>
                        <i class="fas fa-rotate-right"></i> Redo
                    </button>
                    <div class="timeline-inline-playback">
                        <span class="timeline-inline-playback-status" id="timeline-inline-playback-status">${escapeTimelineHtml(playbackStatusText)}</span>
                        <div class="timeline-inline-playback-actions">
                            <button type="button" class="btn btn-secondary btn-small" id="timeline-inline-playback-toggle-btn" ${segmentCount ? '' : 'disabled'}>
                                <i class="fas ${playbackToggleIcon}"></i> ${escapeTimelineHtml(playbackToggleLabel)}
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" id="timeline-inline-playback-stop-btn" ${playbackStopDisabled ? 'disabled' : ''}>
                                <i class="fas fa-stop"></i> Stop
                            </button>
                        </div>
                    </div>
                    <button type="button" class="btn btn-secondary" id="timeline-editor-add-track-btn">
                        <i class="fas fa-plus"></i> Speaker Track
                    </button>
                    <button type="button" class="btn btn-secondary" id="timeline-editor-add-selected-segment-btn" ${selectedTrack ? '' : 'disabled'}>
                        <i class="fas fa-plus"></i> Segment On Selected Track
                    </button>
                    <button type="button" class="btn btn-primary" id="timeline-editor-visuals-btn">
                        <i class="fas fa-photo-film"></i> Visual Storyboard
                    </button>
                    <button type="button" class="btn btn-secondary" id="timeline-editor-build-captions-btn" ${segmentCount ? '' : 'disabled'}>
                        <i class="fas fa-closed-captioning"></i> Build Captions
                    </button>
                    <button type="button" class="btn btn-secondary" id="timeline-editor-export-film-btn" ${hasVisualMedia ? '' : 'disabled'}>
                        <i class="fas fa-file-video"></i> Export Film
                    </button>
                </div>
            </div>
            <div class="timeline-track-create-strip">
                <label class="timeline-track-create-field">
                    <span>Speaker</span>
                    <select id="timeline-editor-track-speaker">
                        ${speakerOptionsHtml}
                    </select>
                </label>
                <label class="timeline-track-create-field timeline-track-create-field-wide">
                    <span>Track Name</span>
                    <input id="timeline-editor-track-name" type="text" placeholder="Trump Lead" />
                </label>
                <button type="button" class="btn btn-primary" id="timeline-editor-create-track-btn">
                    <i class="fas fa-plus"></i> Add Track To Timeline
                </button>
            </div>
            <div class="timeline-ruler-row">
                <div class="timeline-ruler-spacer"></div>
                <div class="timeline-ruler" style="width:${widthPx}px" title="Click to seek the timeline preview">
                    ${rulerMarks.join('')}
                    <div class="timeline-playhead ${this.isTimelinePlaybackBoundToProject(project.project_id) ? 'is-visible' : ''}" style="left:${Math.max(0, safeTimelineNumber(this.timelineState.timelinePlaybackCurrentTime, 0) * this.timelineState.timelinePixelsPerSecond)}px" aria-hidden="true"></div>
                </div>
            </div>
            <div class="timeline-track-list">
                ${tracksHtml || `
                    <div class="empty-state">
                        <i class="fas fa-layer-group"></i>
                        <p>No tracks yet. Add a speaker track above, then start placing segments directly on the canvas.</p>
                    </div>
                `}
            </div>
        </div>
    `;

    document.getElementById('timeline-editor-track-speaker')?.addEventListener('change', () => this.maybeSuggestTimelineEditorTrackName());
    document.getElementById('timeline-editor-create-track-btn')?.addEventListener('click', () => this.createTimelineTrackFromEditor());
    document.getElementById('timeline-editor-add-track-btn')?.addEventListener('click', () => this.focusTimelineEditorTrackCreator());
    document.getElementById('timeline-editor-visuals-btn')?.addEventListener('click', () => this.openVisualStoryboard?.());
    document.getElementById('timeline-editor-build-captions-btn')?.addEventListener('click', () => this.createTimelineCaptionsFromDialogue?.());
    document.getElementById('timeline-editor-export-film-btn')?.addEventListener('click', () => this.exportStoryboardVideo?.());
    document.getElementById('timeline-editor-add-selected-segment-btn')?.addEventListener('click', () => {
        const trackId = this.timelineState.selectedTimelineTrackId || this.timelineState.currentTimelineProject?.tracks?.[0]?.track_id;
        if (!trackId) {
            this.showNotification('Warning', 'Add a speaker track first', 'warning');
            return;
        }

        this.timelineState.selectedTimelineTrackId = trackId;
        this.openCreateTimelineSegmentModal(trackId, this.getTimelineRecommendedStartTime(trackId));
    });
    document.getElementById('timeline-zoom-out-btn')?.addEventListener('click', () => this.adjustTimelineZoom(-20));
    document.getElementById('timeline-zoom-in-btn')?.addEventListener('click', () => this.adjustTimelineZoom(20));
    document.getElementById('timeline-zoom-fit-btn')?.addEventListener('click', () => this.fitTimelineZoomToProject());
    document.getElementById('timeline-inline-playback-toggle-btn')?.addEventListener('click', () => this.playTimelineExport());
    document.getElementById('timeline-inline-playback-stop-btn')?.addEventListener('click', () => this.stopTimelinePlayback());
    document.getElementById('timeline-zoom-slider')?.addEventListener('change', (event) => {
        this.setTimelineZoom(event.target.value);
    });
    shell.querySelectorAll('.timeline-ruler').forEach((ruler) => {
        ruler.addEventListener('click', (event) => {
            this.handleTimelineRulerSeek(event);
        });
    });

    this.maybeSuggestTimelineEditorTrackName();

    shell.querySelectorAll('.timeline-track-header, .timeline-track-lane').forEach((element) => {
        element.addEventListener('click', (event) => {
            if (
                event.target.closest('.timeline-track-toggle') ||
                event.target.closest('.timeline-track-add-segment') ||
                event.target.closest('.timeline-track-collapse') ||
                event.target.closest('.timeline-track-order') ||
                event.target.closest('.timeline-track-lock') ||
                event.target.closest('.timeline-track-delete') ||
                event.target.closest('.timeline-lane-add-btn') ||
                event.target.closest('.timeline-open-visual-storyboard')
            ) {
                return;
            }

            const trackId = event.currentTarget.dataset.trackId;
            this.timelineState.selectedTimelineTrackId = trackId;
            if (!this.findTimelineSegment(trackId, this.timelineState.selectedTimelineSegmentId)) {
                this.timelineState.selectedTimelineSegmentId = null;
            }
            this.renderTimelineProject();
        });

        if (element.classList.contains('timeline-track-lane')) {
            element.addEventListener('dblclick', (event) => {
                if (event.target.closest('.timeline-track-segment') || event.target.closest('.timeline-lane-add-btn')) {
                    return;
                }

                const trackId = event.currentTarget.dataset.trackId;
                const targetTrack = this.findTimelineTrack(trackId);
                if (getTimelineTrackMediaKind(targetTrack) === 'visual') {
                    this.openVisualStoryboard?.();
                    return;
                }
                this.timelineState.selectedTimelineTrackId = trackId;
                this.timelineState.selectedTimelineSegmentId = null;
                this.openCreateTimelineSegmentModal(trackId, this.getTimelineTimeFromLaneEvent(event, event.currentTarget));
            });
        }
    });

    shell.querySelectorAll('.timeline-track-toggle').forEach((button) => {
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            const trackId = event.currentTarget.dataset.trackId;
            const action = event.currentTarget.dataset.action;
            if (action === 'mute') {
                this.toggleTimelineTrackMute(trackId);
            } else if (action === 'solo') {
                this.toggleTimelineTrackSolo(trackId);
            }
        });
    });

    shell.querySelectorAll('.timeline-track-collapse').forEach((button) => {
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            this.toggleTimelineTrackCollapsed(event.currentTarget.dataset.trackId);
        });
    });

    shell.querySelectorAll('.timeline-track-add-segment, .timeline-lane-add-btn').forEach((button) => {
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            const trackId = event.currentTarget.dataset.trackId;
            const startTime = safeTimelineNumber(event.currentTarget.dataset.startTime, this.getTimelineRecommendedStartTime(trackId));
            this.timelineState.selectedTimelineTrackId = trackId;
            this.timelineState.selectedTimelineSegmentId = null;
            this.openCreateTimelineSegmentModal(trackId, startTime);
        });
    });

    shell.querySelectorAll('.timeline-track-order').forEach((button) => {
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            this.moveTimelineTrack?.(button.dataset.trackId, button.dataset.direction);
        });
    });

    shell.querySelectorAll('.timeline-track-lock').forEach((button) => {
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            this.toggleTimelineTrackLocked?.(button.dataset.trackId);
        });
    });

    shell.querySelectorAll('.timeline-track-delete').forEach((button) => {
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            this.deleteTimelineTrack?.(button.dataset.trackId);
        });
    });

    shell.querySelectorAll('.timeline-open-visual-storyboard').forEach((button) => {
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            this.openVisualStoryboard?.();
        });
    });

    shell.querySelectorAll('.timeline-track-volume').forEach((input) => {
        const updateLabel = () => {
            const label = input.closest('.timeline-track-volume-control')?.querySelector('.timeline-track-volume-value');
            if (label) {
                label.textContent = `${input.value}%`;
            }
        };

        input.addEventListener('click', (event) => event.stopPropagation());
        input.addEventListener('pointerdown', (event) => event.stopPropagation());
        input.addEventListener('input', (event) => {
            event.stopPropagation();
            updateLabel();
        });
        input.addEventListener('change', async (event) => {
            event.stopPropagation();
            const trackId = input.dataset.trackId;
            const volume = safeTimelineNumber(input.value, 100) / 100;
            await this.updateTimelineTrackVolume(trackId, volume);
        });
    });

    shell.querySelectorAll('.timeline-track-segment').forEach((segmentButton) => {
        segmentButton.addEventListener('click', (event) => {
            if (this.suppressTimelineSegmentClick) {
                this.suppressTimelineSegmentClick = false;
                return;
            }

            const trackId = event.currentTarget.dataset.trackId;
            const segmentId = event.currentTarget.dataset.segmentId;
            const segment = this.findTimelineSegment?.(trackId, segmentId);
            if (this.hasScriptCanvasTimelineSourceMetadata?.(segment)) {
                this.selectScriptCanvasSourceForTimelineSegment?.(trackId, segmentId, {
                    openScriptCanvas: true,
                    revealTimeline: false,
                    revealCanvas: true,
                    notifyOnFailure: true,
                });
                return;
            }

            this.timelineState.selectedTimelineTrackId = trackId;
            this.timelineState.selectedTimelineSegmentId = segmentId;
            this.renderTimelineProject();
        });

        segmentButton.addEventListener('dblclick', (event) => {
            event.preventDefault();
            const trackId = event.currentTarget.dataset.trackId;
            const segmentId = event.currentTarget.dataset.segmentId;
            const segment = this.findTimelineSegment?.(trackId, segmentId);
            if (this.hasScriptCanvasTimelineSourceMetadata?.(segment)) {
                this.selectScriptCanvasSourceForTimelineSegment?.(trackId, segmentId, {
                    openScriptCanvas: true,
                    revealTimeline: false,
                    revealCanvas: true,
                    notifyOnFailure: true,
                });
                return;
            }

            this.timelineState.selectedTimelineTrackId = trackId;
            this.timelineState.selectedTimelineSegmentId = segmentId;
            this.openEditTimelineSegmentModal();
        });

        segmentButton.addEventListener('pointerdown', (event) => {
            if (event.target.closest('.timeline-segment-trim-handle')) {
                return;
            }
            this.beginTimelineSegmentDrag(event);
        });

        segmentButton.querySelectorAll('.timeline-segment-trim-handle').forEach((handle) => {
            handle.addEventListener('pointerdown', (event) => {
                event.stopPropagation();
                this.beginTimelineSegmentTrim(event, handle.dataset.trimEdge);
            });
        });
    });

    this.renderTimelineSelectedSegmentPanel();
    this.updateTimelineProjectSummary();
    this.updateTimelineStandaloneBuilder();
    this.updateTimelineHistoryControls?.();
    this.updateTimelinePlaybackControls();
    this.syncTimelinePlaybackVisuals({ autoScroll: false });
};
