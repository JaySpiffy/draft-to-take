// Script Canvas timeline summary renderer.

import {
    normalizeScriptCanvasEmotionVector,
    safeScriptCanvasNumber,
} from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';
import {
    getTimelineSegmentActionNoun,
    getTimelineSegmentMediaKind,
    getTimelineSegmentMediaLabel,
    getTimelineSegmentSelectedTitle,
    getTimelineSegmentTextLabel,
    getTimelineTrackMediaKind,
    formatTimelineVolumePercent,
    sortTimelineTracksForDisplay,
} from './timelineEditorShared.js';
import './timelinePerformanceDirection.js';

const SCRIPT_CANVAS_TIMELINE_TARGET_RULER_MARKS = 180;

const SCRIPT_CANVAS_TIMELINE_TRACK_KIND = {
    dialogue: {
        label: 'Dialogue',
        icon: 'fa-microphone-lines',
        hint: 'Voice lines and narrator takes',
    },
    sfx: {
        label: 'SFX',
        icon: 'fa-bolt',
        hint: 'Short sound effects',
    },
    music: {
        label: 'Music',
        icon: 'fa-music',
        hint: 'Music cues and score beds',
    },
    ambience: {
        label: 'Ambience',
        icon: 'fa-cloud-rain',
        hint: 'Scene ambience beds',
    },
    visual: {
        label: 'Visual',
        icon: 'fa-image',
        hint: 'Still images with camera motion',
    },
    title: {
        label: 'Title',
        icon: 'fa-heading',
        hint: 'Opening cards and on-screen titles',
    },
    caption: {
        label: 'Caption',
        icon: 'fa-closed-captioning',
        hint: 'Dialogue captions timed to the finished film',
    },
};

function getScriptCanvasTimelineTrackKindConfig(kind = 'dialogue') {
    return SCRIPT_CANVAS_TIMELINE_TRACK_KIND[kind] || SCRIPT_CANVAS_TIMELINE_TRACK_KIND.dialogue;
}

function normalizeScriptCanvasMarkerKind(segment = {}, segmentKind = 'dialogue') {
    const markerKind = String(segment?.script_canvas_marker_kind || '').toLowerCase().trim();
    if (markerKind === 'ambience' || markerKind === 'ambient' || markerKind === 'background' || markerKind === 'bg') {
        return 'ambience';
    }
    if (markerKind === 'music' || segmentKind === 'music') {
        return 'music';
    }
    if (markerKind === 'sfx' || segmentKind === 'sfx') {
        return 'sfx';
    }
    return '';
}

function getScriptCanvasMarkerBadge(segment = {}, segmentKind = 'dialogue') {
    const markerKind = normalizeScriptCanvasMarkerKind(segment, segmentKind);
    if (markerKind) {
        const labelMap = {
            sfx: 'SFX marker',
            ambience: 'Ambience marker',
            music: 'Music marker',
        };
        return {
            className: `marker-${markerKind}`,
            label: labelMap[markerKind] || 'Script marker',
        };
    }

    const rawLineIndex = Number(segment?.script_canvas_line_index);
    if (Number.isInteger(rawLineIndex) && rawLineIndex >= 0) {
        return {
            className: 'marker-line',
            label: `Line ${rawLineIndex + 1}`,
        };
    }

    return null;
}

function getScriptCanvasTimelineTrackWarnings(track) {
    const segments = [...(track?.segments || [])].sort((a, b) => (
        safeScriptCanvasNumber(a.start_time, 0) - safeScriptCanvasNumber(b.start_time, 0)
    ));
    const warnings = {
        overlaps: 0,
        missingAudio: 0,
    };
    let previousEnd = -Infinity;
    segments.forEach((segment) => {
        const start = safeScriptCanvasNumber(segment.start_time, 0);
        const end = start + Math.max(0, safeScriptCanvasNumber(segment.duration, 0));
        if (!['visual', 'title', 'caption'].includes(getTimelineSegmentMediaKind(track, segment)) && !segment.audio_filename) {
            warnings.missingAudio += 1;
        }
        if (start < previousEnd - 0.03) {
            warnings.overlaps += 1;
        }
        previousEnd = Math.max(previousEnd, end);
    });
    return warnings;
}

function normalizeScriptCanvasSelectedEditorDock(value = '') {
    const normalized = String(value || '').toLowerCase().trim();
    return ['inline', 'left', 'right'].includes(normalized) ? normalized : 'inline';
}

export function getScriptCanvasTimelineRulerStep(totalDurationSeconds, pixelsPerSecond, targetMarks = SCRIPT_CANVAS_TIMELINE_TARGET_RULER_MARKS) {
    const duration = Math.max(0, Number(totalDurationSeconds) || 0);
    const pxPerSecond = Math.max(1, Number(pixelsPerSecond) || 1);
    const safeTargetMarks = Math.max(24, Number(targetMarks) || SCRIPT_CANVAS_TIMELINE_TARGET_RULER_MARKS);
    const minimumStep = Math.max(
        1,
        duration / safeTargetMarks,
        64 / pxPerSecond,
    );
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

export function formatScriptCanvasTimelineRulerLabel(seconds) {
    const safeSeconds = Math.max(0, Math.round(Number(seconds) || 0));
    if (safeSeconds < 60) {
        return `${safeSeconds}s`;
    }

    const minutes = Math.floor(safeSeconds / 60);
    const remainingSeconds = safeSeconds % 60;
    return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
}

IndexTTSApp.prototype.setScriptCanvasSelectedEditorDock = function(value = 'inline') {
    const normalized = normalizeScriptCanvasSelectedEditorDock(value);
    this.scriptCanvasState.scriptCanvasSelectedEditorDock = normalized;
    try {
        window.localStorage?.setItem('indexttsScriptCanvasSelectedEditorDock', normalized);
    } catch (error) {
        console.warn('Failed to persist Script Canvas selected editor dock:', error);
    }
    this.renderScriptCanvasTimelineSummary?.();
};

IndexTTSApp.prototype.renderScriptCanvasTimelineSummary = function() {
    const summary = document.getElementById('script-canvas-timeline-summary');
    const content = document.getElementById('script-canvas-timeline-content');
    const deleteButton = document.getElementById('script-canvas-delete-timeline-btn');
    const tightenButton = document.getElementById('script-canvas-tighten-timeline-btn');
    const tightenTightButton = document.getElementById('script-canvas-tighten-tight-btn');
    const tightenMoreButton = document.getElementById('script-canvas-tighten-more-btn');
    const gapSliderButton = document.getElementById('script-canvas-apply-gap-slider-btn');
    const gapPeriodButton = document.getElementById('script-canvas-gap-period-btn');
    const gapCommaButton = document.getElementById('script-canvas-gap-comma-btn');
    if (!summary || !content) {
        return;
    }

    const project = this.timelineState.currentTimelineProject;
    const trackCount = project?.tracks?.length || 0;
    const segmentCount = (project?.tracks || []).reduce((total, track) => total + (track.segments?.length || 0), 0);
    const hasVisualMedia = (project?.tracks || []).some((track) => (track.segments || []).some((segment) => (
        getTimelineSegmentMediaKind(track, segment) === 'visual' && Boolean(segment.visual_filename)
    )));
    const missingAudioCount = (project?.tracks || []).reduce((total, track) => (
        total + (track.segments || []).filter((segment) => (
            !['visual', 'title', 'caption'].includes(getTimelineSegmentMediaKind(track, segment)) && !segment.audio_filename
        )).length
    ), 0);
    const savedProjectCount = this.timelineState.timelineProjects?.length || 0;
    const hasLoadedProject = Boolean(project?.project_id || this.timelineState.currentTimelineProjectId);
    const displayTracks = sortTimelineTracksForDisplay(project?.tracks || []);
    const timelineHealth = displayTracks.reduce((health, track) => {
        const trackWarnings = getScriptCanvasTimelineTrackWarnings(track);
        const trackKind = getTimelineTrackMediaKind(track);
        const segments = track.segments || [];
        health.overlaps += trackWarnings.overlaps;
        health.missingAudio += trackWarnings.missingAudio;
        if (track.muted) {
            health.muted += 1;
        }
        if (track.solo) {
            health.solo += 1;
        }
        segments.forEach((segment) => {
            const qualitySummary = this.getScriptCanvasSegmentQualitySummary?.(
                track.track_id,
                segment.segment_id,
                segment,
                project?.project_id,
            );
            const qualityClass = String(qualitySummary?.className || '');
            if (qualityClass.includes('regenerate') || qualityClass.includes('review')) {
                health.staleOrReview += 1;
            }
        });
        if (
            ['ambience', 'music'].includes(trackKind)
            && safeScriptCanvasNumber(project?.total_duration, 0) > 8
            && segments.length
        ) {
            const coversStart = segments.some((segment) => safeScriptCanvasNumber(segment.start_time, 0) <= 0.25);
            const longestBed = segments.reduce((maxDuration, segment) => Math.max(maxDuration, safeScriptCanvasNumber(segment.duration, 0)), 0);
            if (!coversStart || longestBed < Math.min(12, safeScriptCanvasNumber(project?.total_duration, 0) * 0.45)) {
                health.shortBeds += 1;
            }
        }
        return health;
    }, {
        overlaps: 0,
        missingAudio: 0,
        muted: 0,
        solo: 0,
        staleOrReview: 0,
        shortBeds: 0,
    });

    if (deleteButton) {
        deleteButton.disabled = !hasLoadedProject;
        deleteButton.title = hasLoadedProject ? 'Delete current timeline project' : 'Generate or load a timeline first';
    }
    if (tightenButton) {
        tightenButton.disabled = !hasLoadedProject || !segmentCount;
        tightenButton.title = hasLoadedProject && segmentCount
            ? 'Rebuild spacing from current audio durations while preserving clip order'
            : 'Place or load a timeline before tightening gaps';
    }
    if (tightenTightButton) {
        tightenTightButton.disabled = !hasLoadedProject || !segmentCount;
        tightenTightButton.title = hasLoadedProject && segmentCount
            ? 'Use tighter spacing while preserving sentence-ending pauses'
            : 'Place or load a timeline before tightening gaps';
    }
    if (tightenMoreButton) {
        tightenMoreButton.disabled = !hasLoadedProject || !segmentCount;
        tightenMoreButton.title = hasLoadedProject && segmentCount
            ? 'Close larger gaps while preserving stronger sentence-ending pauses'
            : 'Place or load a timeline before tightening gaps';
    }
    [gapSliderButton, gapPeriodButton, gapCommaButton].forEach((button) => {
        if (!button) {
            return;
        }
        button.disabled = !hasLoadedProject || !segmentCount;
        if (!hasLoadedProject || !segmentCount) {
            button.title = 'Place or load a timeline before changing gap spacing';
        }
    });
    this.syncScriptCanvasTimelineGapControl?.();

    if (project && trackCount) {
        const selectedTrack = displayTracks.find((track) => track.track_id === this.timelineState.selectedTimelineTrackId);
        const selectedSegment = (selectedTrack?.segments || []).find((segment) => segment.segment_id === this.timelineState.selectedTimelineSegmentId);
        if (!selectedSegment) {
            const firstTrackWithSegment = displayTracks.find((track) => track.segments?.length);
            if (firstTrackWithSegment) {
                this.timelineState.selectedTimelineTrackId = firstTrackWithSegment.track_id;
                this.timelineState.selectedTimelineSegmentId = firstTrackWithSegment.segments[0].segment_id;
            }
        }

        const visualDuration = this.getTimelineVisualDuration?.() || Math.max(Number(project.total_duration) || 0, 8);
        const pixelsPerSecond = Math.max(1, safeScriptCanvasNumber(this.timelineState.timelinePixelsPerSecond, 120));
        const widthPx = Math.ceil(visualDuration * pixelsPerSecond);
        const playbackStatusText = this.getTimelinePlaybackStatusText?.(project.project_id) || 'Ready to preview the mix.';
        const playbackToggleLabel = this.getTimelinePlaybackToggleLabel?.(project.project_id, 'mix') || 'Preview Mix';
        const playbackToggleIcon = this.getTimelinePlaybackToggleIcon?.(project.project_id) || 'fa-play';
        const chapterSyncState = this.getScriptCanvasChapterTimelineSyncState?.();
        const playbackStopDisabled = !this.isTimelinePlaybackBoundToProject?.(project.project_id)
            || (!this.timelineState.timelinePlaybackIsPlaying && safeScriptCanvasNumber(this.timelineState.timelinePlaybackCurrentTime, 0) <= 0);
        const rulerMarks = [];
        const markerStep = getScriptCanvasTimelineRulerStep(visualDuration, pixelsPerSecond);
        for (let second = 0; second <= Math.ceil(visualDuration); second += markerStep) {
            rulerMarks.push(`
                <div class="timeline-ruler-mark" style="left:${Math.round(second * pixelsPerSecond)}px">
                    <span>${formatScriptCanvasTimelineRulerLabel(second)}</span>
                </div>
            `);
        }

        const trackMarkup = displayTracks.map((track, trackIndex) => {
            const segments = track.segments || [];
            const isSelectedTrack = track.track_id === this.timelineState.selectedTimelineTrackId;
            const speakerDisplayName = this.getTimelineSpeakerDisplayName?.(track.speaker_filename) || track.speaker_filename || '';
            const trackVolume = Math.max(0, Math.min(2, safeScriptCanvasNumber(track.volume, 1)));
            const trackKind = getTimelineTrackMediaKind(track);
            const isScreenTrack = ['visual', 'title', 'caption'].includes(trackKind);
            const trackSubtitle = trackKind === 'visual'
                ? 'Planned and generated shots'
                : trackKind === 'title'
                    ? 'Opening cards and on-screen text'
                    : trackKind === 'caption'
                        ? 'Dialogue captions for film export'
                        : speakerDisplayName;
            const trackKindConfig = getScriptCanvasTimelineTrackKindConfig(trackKind);
            const trackWarnings = getScriptCanvasTimelineTrackWarnings(track);
            const isMutedTrack = Boolean(track.muted);
            const isSoloTrack = Boolean(track.solo);
            const isCollapsedTrack = this.isTimelineTrackCollapsed?.(track.track_id);
            const isLockedTrack = this.isTimelineTrackLocked?.(track.track_id);
            const segmentMarkup = segments.map((segment) => {
                const isSelected = track.track_id === this.timelineState.selectedTimelineTrackId && segment.segment_id === this.timelineState.selectedTimelineSegmentId;
                const isGenerating = this.isTimelineSegmentGenerating?.(track.track_id, segment.segment_id, project.project_id);
                const start = this.snapTimelineValue ? this.snapTimelineValue(segment.start_time) : Math.max(0, Number(segment.start_time) || 0);
                const duration = Math.max(0.1, Number(segment.duration) || 2);
                const leftPx = Math.max(0, start * pixelsPerSecond);
                const widthForDuration = this.getTimelineSegmentVisualWidthPx
                    ? this.getTimelineSegmentVisualWidthPx(duration, { pixelsPerSecond })
                    : Math.max(36, duration * pixelsPerSecond);
                const segmentKind = getTimelineSegmentMediaKind(track, segment);
                const isVisualPlaceholder = segmentKind === 'visual' && !segment.visual_filename;
                const isTextOverlay = segmentKind === 'title' || segmentKind === 'caption';
                const audioClass = segmentKind === 'visual'
                    ? isVisualPlaceholder ? 'visual-placeholder' : 'has-visual'
                    : isTextOverlay ? 'has-text-overlay'
                    : segment.audio_filename ? 'has-audio' : 'missing-audio';
                const qualitySummary = isTextOverlay || segmentKind === 'visual'
                    ? null
                    : this.getScriptCanvasSegmentQualitySummary?.(
                        track.track_id,
                        segment.segment_id,
                        segment,
                        project.project_id,
                    );
                const emotionLabel = segment.emotion_text || (segment.emotion_control_method === 'from_text' ? 'custom' : 'speaker');
                const metaLabel = this.getTimelineSegmentMetaLabel
                    ? this.getTimelineSegmentMetaLabel(segment, { track, emotionLabel })
                    : `${start.toFixed(2).replace(/\.?0+$/, '')}s | ${duration.toFixed(2).replace(/\.?0+$/, '')}s | ${emotionLabel}`;
                const markerBadge = getScriptCanvasMarkerBadge(segment, segmentKind);
                const segmentVolume = Math.max(0, Math.min(2, safeScriptCanvasNumber(segment.volume, 1)));
                const statusLabel = isTextOverlay
                    ? 'Text ready'
                    : segmentKind === 'visual'
                    ? isVisualPlaceholder
                        ? 'Needs media'
                        : String(segment.visual_media_type || 'image').toLowerCase() === 'video'
                            ? 'Video ready'
                            : 'Image ready'
                    : isGenerating
                    ? 'Generating'
                    : segment.audio_filename
                        ? 'Ready'
                        : 'Needs audio';
                const statusClass = isTextOverlay
                    ? 'ready'
                    : segmentKind === 'visual'
                    ? isVisualPlaceholder ? 'planned' : 'ready'
                    : isGenerating
                    ? 'generating'
                    : segment.audio_filename
                        ? 'ready'
                        : 'missing';
                const clipBadges = [
                    `<span class="timeline-segment-badge status-${statusClass}">${this.escapeHtml(statusLabel)}</span>`,
                    segment.locked ? '<span class="timeline-segment-badge is-locked"><i class="fas fa-lock"></i></span>' : '',
                    markerBadge ? `<span class="timeline-segment-badge script-marker ${this.escapeHtml(markerBadge.className)}">${this.escapeHtml(markerBadge.label)}</span>` : '',
                    Math.abs(segmentVolume - 1) > 0.005 ? `<span class="timeline-segment-badge">${formatTimelineVolumePercent(segmentVolume)}</span>` : '',
                    qualitySummary?.className ? `<span class="timeline-segment-badge ${this.escapeHtml(qualitySummary.className)}">${this.escapeHtml(qualitySummary.label || 'Review')}</span>` : '',
                ].filter(Boolean).join('');

                return `
                    <button
                        type="button"
                        class="timeline-track-segment script-canvas-timeline-segment timeline-segment-kind-${this.escapeHtml(segmentKind)} ${audioClass} ${isVisualPlaceholder ? 'is-placeholder' : ''} ${qualitySummary?.className || ''} ${segment.locked ? 'locked' : ''} ${isSelected ? 'selected' : ''} ${isGenerating ? 'generating' : ''}"
                        data-track-id="${this.escapeHtml(track.track_id)}"
                        data-segment-id="${this.escapeHtml(segment.segment_id)}"
                        data-start-time="${safeScriptCanvasNumber(segment.start_time, 0)}"
                        data-end-time="${safeScriptCanvasNumber(segment.start_time, 0) + safeScriptCanvasNumber(segment.duration, 0)}"
                        style="left:${leftPx}px;width:${widthForDuration}px"
                        aria-pressed="${isSelected ? 'true' : 'false'}"
                        title="${this.escapeHtml(segment.text || '')}"
                    >
                        <span class="timeline-segment-trim-handle left" data-trim-edge="left" aria-hidden="true"></span>
                        <span class="timeline-segment-trim-handle right" data-trim-edge="right" aria-hidden="true"></span>
                        <span class="timeline-segment-waveform" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></span>
                        <span class="timeline-segment-title">${this.escapeHtml(segment.text || 'Untitled line')}</span>
                        <span class="timeline-segment-meta">${this.escapeHtml(metaLabel)}</span>
                        <span class="timeline-segment-badges">${clipBadges}</span>
                    </button>
                `;
            }).join('');

            return `
                <div class="timeline-track-row script-canvas-timeline-track-row timeline-track-kind-${this.escapeHtml(trackKind)} ${isCollapsedTrack ? 'is-collapsed' : ''} ${isMutedTrack ? 'is-muted' : ''} ${isSoloTrack ? 'is-solo' : ''} ${isLockedTrack ? 'is-locked' : ''}">
                    <div class="timeline-track-header ${isSelectedTrack ? 'selected' : ''}" data-track-id="${this.escapeHtml(track.track_id)}">
                        <div class="timeline-track-header-top">
                            <div class="timeline-track-labels" title="${this.escapeHtml(`${track.track_name || 'Untitled Track'} - ${trackSubtitle}`)}">
                                <div class="timeline-track-title">${this.escapeHtml(track.track_name || 'Untitled Track')}</div>
                                <div class="timeline-track-subtitle">${this.escapeHtml(trackSubtitle)}</div>
                            </div>
                            <div class="script-canvas-track-header-actions">
                                <span class="timeline-track-type-pill ${this.escapeHtml(trackKind)}" title="${this.escapeHtml(trackKindConfig.hint)}">
                                    <i class="fas ${this.escapeHtml(trackKindConfig.icon)}"></i> ${this.escapeHtml(trackKindConfig.label)}
                                </span>
                                ${trackWarnings.overlaps ? `<span class="timeline-track-warning-pill" title="Same-lane clips overlap">${trackWarnings.overlaps} overlap</span>` : ''}
                                ${trackWarnings.missingAudio ? `<span class="timeline-track-warning-pill" title="Clips without generated audio">${trackWarnings.missingAudio} missing</span>` : ''}
                            </div>
                        </div>
                        <div class="timeline-track-controls script-canvas-track-level-controls">
                            <button type="button" class="btn btn-secondary btn-small script-canvas-track-action timeline-track-order" data-track-id="${this.escapeHtml(track.track_id)}" data-direction="up" ${trackIndex === 0 ? 'disabled' : ''} title="Move lane up">
                                <i class="fas fa-arrow-up"></i> Up
                            </button>
                            <button type="button" class="btn btn-secondary btn-small script-canvas-track-action timeline-track-order" data-track-id="${this.escapeHtml(track.track_id)}" data-direction="down" ${trackIndex === displayTracks.length - 1 ? 'disabled' : ''} title="Move lane down">
                                <i class="fas fa-arrow-down"></i> Down
                            </button>
                            <button type="button" class="btn btn-secondary btn-small script-canvas-track-action timeline-track-collapse" data-track-id="${this.escapeHtml(track.track_id)}" title="${isCollapsedTrack ? 'Expand lane' : 'Collapse lane'}" aria-pressed="${isCollapsedTrack ? 'true' : 'false'}" aria-label="${isCollapsedTrack ? 'Expand lane' : 'Collapse lane'}">
                                <i class="fas ${isCollapsedTrack ? 'fa-chevron-down' : 'fa-chevron-up'}"></i>
                            </button>
                            <button type="button" class="btn btn-secondary btn-small script-canvas-track-action timeline-track-toggle ${isMutedTrack ? 'is-active' : ''}" data-track-id="${this.escapeHtml(track.track_id)}" data-action="mute" title="${isScreenTrack ? (isMutedTrack ? 'Show lane' : 'Hide lane') : (isMutedTrack ? 'Unmute lane' : 'Mute lane')}">
                                <i class="fas ${isScreenTrack ? (isMutedTrack ? 'fa-eye-slash' : 'fa-eye') : (isMutedTrack ? 'fa-volume-xmark' : 'fa-volume-high')}"></i>
                            </button>
                            ${isScreenTrack ? '' : `
                            <button type="button" class="btn btn-secondary btn-small script-canvas-track-action timeline-track-toggle ${isSoloTrack ? 'is-active' : ''}" data-track-id="${this.escapeHtml(track.track_id)}" data-action="solo" title="${isSoloTrack ? 'Unsolo lane' : 'Solo lane'}">
                                <i class="fas fa-headphones"></i>
                            </button>
                            `}
                            <button type="button" class="btn btn-secondary btn-small script-canvas-track-action timeline-track-lock ${isLockedTrack ? 'is-active' : ''}" data-track-id="${this.escapeHtml(track.track_id)}" title="${isLockedTrack ? 'Unlock lane editing' : 'Lock lane editing'}">
                                <i class="fas ${isLockedTrack ? 'fa-lock' : 'fa-lock-open'}"></i>
                            </button>
                            <button type="button" class="btn btn-secondary btn-small script-canvas-track-action timeline-track-delete" data-track-id="${this.escapeHtml(track.track_id)}" title="Remove lane">
                                <i class="fas fa-trash"></i> Remove
                            </button>
                            ${isScreenTrack ? '' : `
                            <label class="timeline-track-volume-control" title="Set this lane's mix level">
                                <span class="timeline-track-volume-label">Vol</span>
                                <input
                                    type="range"
                                    class="timeline-track-volume"
                                    data-track-id="${this.escapeHtml(track.track_id)}"
                                    min="0"
                                    max="150"
                                    step="5"
                                    value="${Math.round(trackVolume * 100)}"
                                    aria-label="${this.escapeHtml(track.track_name || 'Track')} volume"
                                >
                                <span class="timeline-track-volume-value">${formatTimelineVolumePercent(trackVolume)}</span>
                            </label>
                            `}
                        </div>
                    </div>
                    <div class="timeline-track-lane-wrapper">
                        <div class="timeline-track-lane ${isSelectedTrack ? 'selected' : ''}" data-track-id="${this.escapeHtml(track.track_id)}" style="width:${widthPx}px">
                            <div class="timeline-playhead timeline-playhead-lane ${this.isTimelinePlaybackBoundToProject?.(project.project_id) ? 'is-visible' : ''}" style="left:${Math.max(0, safeScriptCanvasNumber(this.timelineState.timelinePlaybackCurrentTime, 0) * pixelsPerSecond)}px" aria-hidden="true"></div>
                            ${segmentMarkup || `
                                <div class="timeline-lane-empty">
                                    <div class="timeline-lane-empty-copy">
                                        <span>No clips on this track yet.</span>
                                    </div>
                                </div>
                            `}
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        const activeSelectedTrack = (project.tracks || []).find((track) => track.track_id === this.timelineState.selectedTimelineTrackId);
        const activeSelectedSegment = (activeSelectedTrack?.segments || []).find((segment) => segment.segment_id === this.timelineState.selectedTimelineSegmentId);
        const timelineGenerationStatus = this.getTimelineGenerationStatusText?.(project.project_id);
        const activeSelectedMediaKind = getTimelineSegmentMediaKind(activeSelectedTrack, activeSelectedSegment);
        const activeSelectedIsDialogue = activeSelectedMediaKind === 'dialogue';
        const activeSelectedInspectorMode = activeSelectedIsDialogue
            ? (this.getScriptCanvasSelectedInspectorMode?.() || 'audio')
            : 'audio';
        const activeSelectedMediaLabel = getTimelineSegmentMediaLabel(activeSelectedMediaKind);
        const activeSelectedMarkerBadge = activeSelectedSegment
            ? getScriptCanvasMarkerBadge(activeSelectedSegment, activeSelectedMediaKind)
            : null;
        const activeSelectedActionNoun = getTimelineSegmentActionNoun(activeSelectedMediaKind);
        const activeSelectedTitle = getTimelineSegmentSelectedTitle(activeSelectedMediaKind);
        const activeSelectedTextLabel = getTimelineSegmentTextLabel(activeSelectedMediaKind);
        const activeSelectedPerformanceDirection = activeSelectedIsDialogue
            ? this.resolveTimelinePerformanceDirectionClient?.(project, activeSelectedSegment)
            : null;
        const activeEmotionMode = activeSelectedIsDialogue
            ? (activeSelectedPerformanceDirection?.emotion_control_method || activeSelectedSegment?.emotion_control_method || 'from_speaker')
            : 'from_speaker';
        const activeEmotionVectors = activeSelectedIsDialogue
            ? normalizeScriptCanvasEmotionVector(activeSelectedPerformanceDirection?.emotion_vectors || activeSelectedSegment?.emotion_vectors || [])
            : [];
        const activeDialogueEngine = this.getDialogueEngineControlCopy?.() || { label: 'IndexTTS2', model: 'IndexTeam/IndexTTS-2', capabilities: [] };
        const timelineGenerationState = this.getTimelineGenerationState?.(project.project_id);
        const activeSelectedSegmentGenerating = activeSelectedSegment
            ? this.isTimelineSegmentGenerating?.(activeSelectedTrack?.track_id, activeSelectedSegment.segment_id, project.project_id)
            : false;
        const timelineGenerationCurrent = Math.max(1, Math.round(safeScriptCanvasNumber(timelineGenerationState?.currentIndex, 1)));
        const timelineGenerationTotal = Math.max(timelineGenerationCurrent, Math.round(safeScriptCanvasNumber(timelineGenerationState?.total, timelineGenerationCurrent)));
        const timelineGenerationProgress = timelineGenerationState && timelineGenerationTotal
            ? Math.max(4, Math.min(100, Math.round((timelineGenerationCurrent / timelineGenerationTotal) * 100)))
            : 0;
        const timelineGenerationDetail = String(timelineGenerationState?.detail || '').trim();
        const timelineGenerationProgressMarkup = timelineGenerationState ? `
            <div class="script-canvas-timeline-progress" aria-hidden="true">
                <span style="width:${timelineGenerationProgress}%"></span>
            </div>
        ` : '';
        const activeSelectedSegmentLocked = Boolean(activeSelectedSegment?.locked);
        const activeSelectedTrackLocked = activeSelectedTrack
            ? Boolean(this.isTimelineTrackLocked?.(activeSelectedTrack.track_id))
            : false;
        const activeSelectedQualitySummary = activeSelectedSegment && activeSelectedIsDialogue
            ? this.getScriptCanvasSegmentQualitySummary?.(
                activeSelectedTrack?.track_id,
                activeSelectedSegment.segment_id,
                activeSelectedSegment,
                project.project_id,
            )
            : null;
        const activeSelectedAssetLabel = activeSelectedSegment?.asset_filename
            || activeSelectedSegment?.audio_filename
            || '';
        const activeSelectedVolume = Math.max(0, Math.min(2, safeScriptCanvasNumber(activeSelectedSegment?.volume, 1)));
        const activeSelectedSpacing = activeSelectedSegment
            ? this.getTimelineSelectedSegmentSpacingContext?.(activeSelectedTrack?.track_id, activeSelectedSegment.segment_id)
            : null;
        const selectedEditorDock = normalizeScriptCanvasSelectedEditorDock(this.scriptCanvasState.scriptCanvasSelectedEditorDock || 'inline');
        const selectedEditorDockLabel = {
            inline: 'Bottom',
            left: 'Float Left',
            right: 'Float Right',
        }[selectedEditorDock] || 'Bottom';
        const activeSelectedRegenerateLabel = activeSelectedIsDialogue
            ? (activeSelectedSegment?.audio_filename ? 'Generate New Directed Take' : 'Generate Directed Take')
            : activeSelectedSegment?.audio_filename
                ? `Regenerate ${activeSelectedActionNoun}`
                : `Generate ${activeSelectedActionNoun}`;
        const activeSelectedLockLabel = activeSelectedIsDialogue
            ? (activeSelectedSegmentLocked ? 'Unlock Take' : 'Lock Take')
            : (activeSelectedSegmentLocked ? `Unlock ${activeSelectedActionNoun}` : `Lock ${activeSelectedActionNoun}`);
        const activeSelectedEditDisabled = activeSelectedTrackLocked || activeSelectedSegmentLocked || activeSelectedSegmentGenerating;
        const activeSelectedLockedMessage = activeSelectedTrackLocked
            ? 'Lane is locked. Unlock the lane before editing, moving, or regenerating this clip.'
            : activeSelectedIsDialogue
            ? (activeSelectedSegmentLocked
                ? 'Take is locked and protected from bulk regeneration.'
                : 'Take is unlocked and can be regenerated from the canvas.')
            : (activeSelectedSegmentLocked
                ? `${activeSelectedMediaLabel} ${activeSelectedActionNoun.toLowerCase()} is locked and protected from regeneration.`
                : `${activeSelectedMediaLabel} ${activeSelectedActionNoun.toLowerCase()} can be regenerated from its prompt.`);
        const selectedSoundDetailsMarkup = activeSelectedSegment && !activeSelectedIsDialogue ? `
                    <div class="script-canvas-selected-line-grid">
                        <label class="script-canvas-selected-line-field">
                            <span>Clip type</span>
                            <input type="text" value="${this.escapeHtml(activeSelectedMediaLabel)}" readonly>
                        </label>
                        <label class="script-canvas-selected-line-field">
                            <span>Source asset</span>
                            <input type="text" value="${this.escapeHtml(activeSelectedAssetLabel || 'Generate from prompt')}" readonly>
                        </label>
                        <label class="script-canvas-selected-line-field">
                            <span>Loop policy</span>
                            <input type="text" value="${this.escapeHtml(activeSelectedMediaKind === 'ambience' || activeSelectedMediaKind === 'music' ? 'Loops to fit the requested bed' : 'One-shot cue')}" readonly>
                        </label>
                        <label class="script-canvas-selected-line-field">
                            <span>Export fade</span>
                            <input type="text" value="Uses timeline export fade settings" readonly>
                        </label>
                    </div>
        ` : '';
        const selectedEmotionMarkup = activeSelectedSegment && activeSelectedIsDialogue ? `
                    <div class="timeline-performance-engine-note" data-dialogue-engine="${this.escapeHtml(activeDialogueEngine.providerId || 'indextts2')}">
                        <strong>${this.escapeHtml(activeDialogueEngine.label)}</strong> &middot; ${this.escapeHtml(activeDialogueEngine.model)}<br>
                        ${this.escapeHtml(activeDialogueEngine.directionHelp || '')}
                    </div>
                    <label class="script-canvas-selected-line-field script-canvas-selected-line-field-wide" id="script-canvas-selected-emotion-reference-field" for="script-canvas-selected-emotion-reference">
                        <span>Emotion reference</span>
                        <select id="script-canvas-selected-emotion-reference">
                            ${this.getTimelineEmotionReferenceOptionsHtml?.(activeSelectedPerformanceDirection?.emotion_reference_filename || activeSelectedSegment.emotion_reference_filename || '') || ''}
                        </select>
                        <small>IndexTTS2 can use a separate prepared recording for emotional delivery while keeping the assigned voice identity.</small>
                    </label>
                    <label class="script-canvas-selected-line-field script-canvas-selected-line-field-wide" id="script-canvas-selected-emotion-text-field" for="script-canvas-selected-emotion-text">
                        <span>Emotional direction</span>
                        <input id="script-canvas-selected-emotion-text" type="text" value="${this.escapeHtml(activeSelectedPerformanceDirection?.emotion_text || activeSelectedSegment.emotion_text || '')}" placeholder="quietly nervous, relieved, restrained">
                    </label>
                    <div class="script-canvas-selected-emotion-vectors" id="script-canvas-selected-emotion-vectors">
                        <span class="script-canvas-selected-line-label">Manual emotion sliders</span>
                        ${this.getScriptCanvasTimelineEmotionVectorRows(activeEmotionVectors)}
                    </div>
        ` : '';
        const selectedPauseMarkup = activeSelectedSpacing ? `
                    <div class="script-canvas-selected-pause-controls">
                        <div class="script-canvas-selected-line-grid">
                            <label class="script-canvas-selected-line-field" for="script-canvas-selected-pause-before">
                                <span>Pause before</span>
                                <input id="script-canvas-selected-pause-before" type="number" min="0" step="0.01" value="${safeScriptCanvasNumber(activeSelectedSpacing.gapBefore, 0).toFixed(2)}">
                            </label>
                            <label class="script-canvas-selected-line-field" for="script-canvas-selected-pause-after">
                                <span>Pause after</span>
                                <input id="script-canvas-selected-pause-after" type="number" min="0" step="0.01" value="${safeScriptCanvasNumber(activeSelectedSpacing.gapAfter, 0).toFixed(2)}" ${activeSelectedSpacing.next ? '' : 'disabled'}>
                            </label>
                        </div>
                        <small>${this.escapeHtml(activeSelectedSpacing.next ? 'Saving pause after shifts the following clips so the conversation spacing changes cleanly.' : 'No following clip is available for pause after.')}</small>
                        <div class="script-canvas-selected-pause-quick-actions" aria-label="Quick pause controls">
                            <button type="button" class="btn btn-secondary btn-small" data-script-canvas-pause-nudge="before" data-delta="0.25">+0.25s before</button>
                            <button type="button" class="btn btn-secondary btn-small" data-script-canvas-pause-nudge="before" data-delta="0.5">+0.5s before</button>
                            <button type="button" class="btn btn-secondary btn-small" data-script-canvas-pause-nudge="after" data-delta="0.25" ${activeSelectedSpacing.next ? '' : 'disabled'}>+0.25s after</button>
                            <button type="button" class="btn btn-secondary btn-small" data-script-canvas-pause-nudge="after" data-delta="0.5" ${activeSelectedSpacing.next ? '' : 'disabled'}>+0.5s after</button>
                        </div>
                    </div>
        ` : '';
        const selectedPerformanceMarkup = activeSelectedSegment && activeSelectedIsDialogue
            ? (this.buildTimelinePerformanceDirectionMarkup?.({
                prefix: 'script-canvas-selected',
                project,
                segment: activeSelectedSegment,
                spacingContext: activeSelectedSpacing,
            }) || '')
            : '';
        const selectedShiftMarkup = activeSelectedSpacing?.followingEntries?.length ? `
                    <div class="script-canvas-selected-pause-controls">
                        <span class="script-canvas-selected-line-label">Move later clips</span>
                        <small>Push or pull every clip after this one. Useful when a manual edit creates a big gap.</small>
                        <div class="script-canvas-selected-pause-quick-actions" aria-label="Move later timeline clips">
                            <button type="button" class="btn btn-secondary btn-small" data-script-canvas-shift-later="-1">
                                <i class="fas fa-arrow-left"></i> Pull later left 1s
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" data-script-canvas-shift-later="-0.25">
                                <i class="fas fa-arrow-left"></i> Left 0.25s
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" data-script-canvas-shift-later="0.25">
                                Right 0.25s <i class="fas fa-arrow-right"></i>
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" data-script-canvas-shift-later="1">
                                Push later right 1s <i class="fas fa-arrow-right"></i>
                            </button>
                        </div>
                        <div class="script-canvas-selected-pause-quick-actions">
                            <input id="script-canvas-shift-following-amount" type="number" step="0.05" value="0.25" aria-label="Seconds to move later clips">
                            <button type="button" class="btn btn-secondary btn-small" id="script-canvas-shift-following-apply-btn">
                                <i class="fas fa-arrows-left-right"></i> Move by Amount
                            </button>
                        </div>
                    </div>
        ` : '';
        const selectedClipRepairMarkup = activeSelectedSegment ? `
                    <div class="script-canvas-selected-clip-repair">
                        <div class="script-canvas-selected-clip-repair-copy">
                            <span class="script-canvas-selected-line-label">Timeline clip tools</span>
                            <small>Add timeline-only clips beside this one, or remove this placement while keeping the Script Canvas source line.</small>
                        </div>
                        <label class="script-canvas-selected-line-field script-canvas-selected-add-type" for="script-canvas-selected-add-clip-type">
                            <span>Add clip type</span>
                            <select id="script-canvas-selected-add-clip-type">
                                ${['dialogue', 'sfx', 'ambience', 'music', 'title', 'caption'].map((kind) => `
                                    <option value="${this.escapeHtml(kind)}" ${kind === activeSelectedMediaKind ? 'selected' : ''}>
                                        ${this.escapeHtml(getTimelineSegmentMediaLabel(kind))}
                                    </option>
                                `).join('')}
                            </select>
                        </label>
                        <div class="script-canvas-selected-clip-repair-actions">
                            <button type="button" class="btn btn-secondary btn-small" id="script-canvas-add-clip-before-btn" ${activeSelectedEditDisabled ? 'disabled' : ''}>
                                <i class="fas fa-arrow-up"></i> Add Before
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" id="script-canvas-add-clip-after-btn" ${activeSelectedEditDisabled ? 'disabled' : ''}>
                                <i class="fas fa-arrow-down"></i> Add After
                            </button>
                            <button type="button" class="btn btn-secondary btn-small script-canvas-danger-action" id="script-canvas-delete-selected-clip-btn" ${activeSelectedEditDisabled ? 'disabled' : ''}>
                                <i class="fas fa-trash"></i> Delete Clip
                            </button>
                            <button type="button" class="btn btn-secondary btn-small script-canvas-danger-action" data-timeline-command="rippleDelete" ${activeSelectedEditDisabled ? 'disabled' : ''}>
                                <i class="fas fa-compress-arrows-alt"></i> Delete + Close Lane Gap
                            </button>
                        </div>
                    </div>
        ` : '';
        const selectedEditorDockMarkup = `
                    <div class="script-canvas-selected-dock-actions" aria-label="Selected editor position">
                        <span class="script-canvas-selected-line-label">Editor position</span>
                        ${[
                            ['inline', 'Bottom', 'fa-down-left-and-up-right-to-center'],
                            ['left', 'Float Left', 'fa-left-long'],
                            ['right', 'Float Right', 'fa-right-long'],
                        ].map(([dock, label, icon]) => `
                            <button
                                type="button"
                                class="btn btn-secondary btn-small ${dock === selectedEditorDock ? 'is-active' : ''}"
                                data-script-canvas-selected-editor-dock="${this.escapeHtml(dock)}"
                                aria-pressed="${dock === selectedEditorDock ? 'true' : 'false'}"
                                title="${this.escapeHtml(`Move selected-line editor to ${label.toLowerCase()}`)}"
                            >
                                <i class="fas ${this.escapeHtml(icon)}"></i> ${this.escapeHtml(label)}
                            </button>
                        `).join('')}
                    </div>
        `;
        const selectedTakeHistoryMarkup = activeSelectedSegment && activeSelectedIsDialogue
            ? (this.buildTimelineTakeHistoryMarkup?.(activeSelectedTrack, activeSelectedSegment) || '')
            : '';
        const activeSelectedVisualIsVideo = String(activeSelectedSegment?.visual_media_type || 'image').toLowerCase() === 'video';
        const activeSelectedVisualHasMedia = Boolean(activeSelectedSegment?.visual_filename);
        const activeSelectedVisualIsPlaceholder = !activeSelectedVisualHasMedia;
        const activeSelectedVisualUrl = !activeSelectedVisualHasMedia
            ? ''
            : activeSelectedVisualIsVideo
                ? `/api/visuals/video/assets/${encodeURIComponent(activeSelectedSegment.visual_filename)}`
                : `/api/visuals/assets/${activeSelectedSegment.visual_filename.startsWith('visual-import-') ? 'imported' : 'generated'}/${encodeURIComponent(activeSelectedSegment.visual_filename)}`;
        const selectedVisualControlPrefix = 'script-canvas-selected-visual';
        const selectedVisualMarkup = activeSelectedSegment && activeSelectedMediaKind === 'visual' ? `
            <div class="timeline-selected-card script-canvas-selected-timeline-card script-canvas-selected-visual-summary">
                <div class="timeline-selected-visual-preview">
                    ${activeSelectedVisualIsPlaceholder
                        ? `<div class="timeline-selected-visual-placeholder">
                            <i class="fas fa-clapperboard"></i>
                            <strong>Planned visual shot</strong>
                            <span>Generate or import media when the shot direction is ready.</span>
                        </div>`
                        : activeSelectedVisualIsVideo
                        ? `<video src="${this.escapeHtml(activeSelectedVisualUrl)}" controls muted data-timeline-visual-preview="${selectedVisualControlPrefix}" style="${this.escapeHtml(this.getTimelineVisualPreviewStyle?.(activeSelectedSegment) || '')}" aria-label="Selected animated timeline shot"></video>`
                        : `<img src="${this.escapeHtml(activeSelectedVisualUrl)}" data-timeline-visual-preview="${selectedVisualControlPrefix}" style="${this.escapeHtml(this.getTimelineVisualPreviewStyle?.(activeSelectedSegment) || '')}" alt="Selected visual shot">`}
                </div>
                <div class="script-canvas-selected-line-editor">
                    <div class="timeline-selected-title">${activeSelectedVisualIsPlaceholder ? 'Planned visual shot' : `Selected ${activeSelectedVisualIsVideo ? 'animated' : 'visual'} shot`}</div>
                    <div class="timeline-selected-meta">${this.escapeHtml(activeSelectedTrack.track_name || 'Visual Shots')} | ${(Number(activeSelectedSegment.start_time) || 0).toFixed(2)}s | ${(Number(activeSelectedSegment.duration) || 0).toFixed(2)}s</div>
                    <p class="timeline-selected-meta">${this.escapeHtml(activeSelectedSegment.text || 'Visual shot')}</p>
                    ${activeSelectedVisualHasMedia
                        ? (this.buildTimelineVisualEditingControls?.(activeSelectedSegment, selectedVisualControlPrefix, { isVideo: activeSelectedVisualIsVideo }) || '')
                        : ''}
                    <div class="script-canvas-selected-line-actions">
                        ${activeSelectedVisualHasMedia
                            ? '<button type="button" class="btn btn-primary btn-small" id="script-canvas-save-selected-visual-framing-btn"><i class="fas fa-crop-simple"></i> Save Framing</button>'
                            : ''}
                        ${activeSelectedSegment.visual_provenance?.source_timeline_segment_id
                            ? '<button type="button" class="btn btn-secondary btn-small" id="script-canvas-open-source-shot-plan-btn"><i class="fas fa-clapperboard"></i> Edit Shot Plan</button>'
                            : '<button type="button" class="btn btn-secondary btn-small" id="script-canvas-edit-selected-visual-btn"><i class="fas fa-images"></i> Open Visual Library</button>'}
                        <button type="button" class="btn btn-secondary btn-small script-canvas-danger-action" id="script-canvas-delete-selected-clip-btn"><i class="fas fa-trash"></i> Delete Shot</button>
                        <button type="button" class="btn btn-secondary btn-small script-canvas-danger-action" data-timeline-command="rippleDelete"><i class="fas fa-compress-arrows-alt"></i> Delete + Close Lane Gap</button>
                    </div>
                </div>
            </div>
        ` : '';
        const selectedTextOverlayControlPrefix = 'script-canvas-selected-text-overlay';
        const selectedTextOverlayMarkup = activeSelectedSegment && ['title', 'caption'].includes(activeSelectedMediaKind) ? `
            <div class="timeline-selected-card script-canvas-selected-timeline-card script-canvas-selected-text-overlay-summary dock-${this.escapeHtml(selectedEditorDock)}" data-selected-editor-dock="${this.escapeHtml(selectedEditorDock)}">
                <div class="timeline-selected-copy">
                    <div class="timeline-selected-title">${this.escapeHtml(activeSelectedTitle)}</div>
                    <div class="timeline-selected-meta">${this.escapeHtml(activeSelectedTrack.track_name || activeSelectedMediaLabel)} | ${(Number(activeSelectedSegment.start_time) || 0).toFixed(2)}s start | ${(Number(activeSelectedSegment.duration) || 0).toFixed(2)}s duration</div>
                    <div class="timeline-selected-meta">This text is burned into the exported film and does not need audio.</div>
                    ${selectedEditorDockMarkup}
                </div>
                ${this.buildTimelineTextOverlayEditorMarkup?.(activeSelectedTrack, activeSelectedSegment, selectedTextOverlayControlPrefix) || ''}
                ${selectedClipRepairMarkup}
                <div class="script-canvas-selected-line-actions">
                    <button type="button" class="btn btn-primary btn-small" id="script-canvas-save-selected-text-overlay-btn" ${activeSelectedEditDisabled ? 'disabled' : ''}>
                        <i class="fas fa-floppy-disk"></i> Save ${this.escapeHtml(activeSelectedActionNoun)}
                    </button>
                    <button type="button" class="btn btn-secondary btn-small" data-timeline-command="duplicate" ${activeSelectedTrackLocked ? 'disabled' : ''}>
                        <i class="fas fa-clone"></i> Duplicate ${this.escapeHtml(activeSelectedActionNoun)}
                    </button>
                    <button type="button" class="btn btn-secondary btn-small script-canvas-danger-action" id="script-canvas-delete-selected-text-overlay-btn" ${activeSelectedEditDisabled ? 'disabled' : ''}>
                        <i class="fas fa-trash"></i> Delete ${this.escapeHtml(activeSelectedActionNoun)}
                    </button>
                </div>
            </div>
        ` : '';
        const selectedInspectorTabsMarkup = activeSelectedSegment && activeSelectedIsDialogue
            ? (this.buildScriptCanvasSelectedInspectorTabsMarkup?.(activeSelectedInspectorMode) || '')
            : '';
        const selectedVisualPlanningMarkup = activeSelectedSegment && activeSelectedIsDialogue && activeSelectedInspectorMode === 'visual'
            ? (this.buildScriptCanvasVisualPlanningMarkup?.({ project, track: activeSelectedTrack, segment: activeSelectedSegment }) || '')
            : '';
        const selectedSoundPlanningMarkup = activeSelectedSegment && activeSelectedIsDialogue && activeSelectedInspectorMode === 'sfx'
            ? (this.buildScriptCanvasSoundDesignMarkup?.({ project, track: activeSelectedTrack, segment: activeSelectedSegment }) || '')
            : '';
        const selectedAudioEditorMarkup = `
                <div class="script-canvas-selected-line-editor">
                    <label class="script-canvas-selected-line-field script-canvas-selected-line-field-wide" for="script-canvas-selected-line-text">
                        <span>${this.escapeHtml(activeSelectedTextLabel)}</span>
                        <textarea id="script-canvas-selected-line-text" rows="3">${this.escapeHtml(activeSelectedSegment?.text || '')}</textarea>
                    </label>
                    <div class="script-canvas-selected-line-grid">
                        <label class="script-canvas-selected-line-field" for="script-canvas-selected-start-time">
                            <span>Start</span>
                            <input id="script-canvas-selected-start-time" type="number" min="0" step="0.01" value="${(Number(activeSelectedSegment?.start_time) || 0).toFixed(2)}">
                        </label>
                        <label class="script-canvas-selected-line-field" for="script-canvas-selected-duration">
                            <span>Duration</span>
                            <input id="script-canvas-selected-duration" type="number" min="0.1" step="0.01" value="${(Number(activeSelectedSegment?.duration) || 2).toFixed(2)}">
                        </label>
                        <label class="script-canvas-selected-line-field script-canvas-volume-field" for="script-canvas-selected-volume">
                            <span>Clip volume</span>
                            <div class="script-canvas-volume-slider-row">
                                <input id="script-canvas-selected-volume" type="range" min="0" max="150" step="5" value="${Math.round(activeSelectedVolume * 100)}">
                                <strong id="script-canvas-selected-volume-value">${formatTimelineVolumePercent(activeSelectedVolume)}</strong>
                            </div>
                        </label>
                        ${activeSelectedIsDialogue ? `
                            <label class="script-canvas-selected-line-field" for="script-canvas-selected-emotion-weight">
                                <span>Performance intensity</span>
                                <input id="script-canvas-selected-emotion-weight" type="number" min="0" max="2" step="0.1" value="${safeScriptCanvasNumber(activeSelectedPerformanceDirection?.emotion_weight, activeSelectedSegment?.emotion_weight ?? 1).toFixed(1)}">
                            </label>
                            <label class="script-canvas-selected-line-field" for="script-canvas-selected-emotion-mode">
                                <span>Direction method</span>
                                <select id="script-canvas-selected-emotion-mode">
                                    ${this.getScriptCanvasTimelineEmotionOptionsHtml(activeEmotionMode)}
                                </select>
                            </label>
                        ` : ''}
                    </div>
                    ${selectedSoundDetailsMarkup}
                    ${selectedPauseMarkup}
                    ${selectedPerformanceMarkup}
                    ${selectedShiftMarkup}
                    ${selectedClipRepairMarkup}
                    ${selectedEmotionMarkup}
                    <div class="script-canvas-selected-line-actions">
                        <button type="button" class="btn btn-primary btn-small" id="script-canvas-save-selected-line-btn" ${activeSelectedTrackLocked || activeSelectedSegmentGenerating ? 'disabled' : ''}>
                            <i class="fas fa-floppy-disk"></i> Save ${this.escapeHtml(activeSelectedActionNoun)}
                        </button>
                        <button type="button" class="btn btn-secondary btn-small" id="script-canvas-regenerate-selected-line-btn" ${activeSelectedSegmentLocked || activeSelectedTrackLocked || activeSelectedSegmentGenerating ? 'disabled' : ''}>
                            <i class="fas ${activeSelectedSegmentGenerating ? 'fa-spinner fa-spin' : 'fa-rotate'}"></i> ${this.escapeHtml(activeSelectedSegmentGenerating ? 'Regenerating...' : activeSelectedRegenerateLabel)}
                        </button>
                        <button type="button" class="btn btn-secondary btn-small" id="script-canvas-lock-selected-line-btn">
                            <i class="fas ${activeSelectedSegmentLocked ? 'fa-lock-open' : 'fa-lock'}"></i> ${this.escapeHtml(activeSelectedLockLabel)}
                        </button>
                        <button type="button" class="btn btn-secondary btn-small" id="script-canvas-play-selected-clip-btn" ${activeSelectedSegment?.audio_filename ? '' : 'disabled'}>
                            <i class="fas fa-play"></i> Play ${this.escapeHtml(activeSelectedActionNoun)}
                        </button>
                        <button type="button" class="btn btn-secondary btn-small" id="script-canvas-split-selected-clip-btn" ${activeSelectedEditDisabled ? 'disabled' : ''}>
                            <i class="fas fa-scissors"></i> Split Clip
                        </button>
                        <button type="button" class="btn btn-secondary btn-small" data-timeline-command="duplicate" ${activeSelectedTrackLocked ? 'disabled' : ''}>
                            <i class="fas fa-clone"></i> Duplicate Clip
                        </button>
                        <button type="button" class="btn btn-secondary btn-small" id="script-canvas-join-next-clip-btn" ${activeSelectedEditDisabled ? 'disabled' : ''}>
                            <i class="fas fa-link"></i> Join Next
                        </button>
                    </div>
                </div>
                ${selectedTakeHistoryMarkup}
        `;
        const selectedMarkup = activeSelectedSegment && !['visual', 'title', 'caption'].includes(activeSelectedMediaKind) ? `
            <div class="timeline-selected-card script-canvas-selected-timeline-card dock-${this.escapeHtml(selectedEditorDock)}" data-selected-editor-dock="${this.escapeHtml(selectedEditorDock)}">
                ${selectedInspectorTabsMarkup}
                <div class="timeline-selected-copy">
                    <div class="timeline-selected-title">${this.escapeHtml(activeSelectedTitle)}</div>
                    <div class="timeline-selected-meta">Editor position: ${this.escapeHtml(selectedEditorDockLabel)}</div>
                    <div class="timeline-selected-meta">
                        ${this.escapeHtml(activeSelectedMediaLabel)} | ${this.escapeHtml(activeSelectedTrack.track_name || 'Track')} | ${(Number(activeSelectedSegment.start_time) || 0).toFixed(2).replace(/\.?0+$/, '')}s start | ${(Number(activeSelectedSegment.duration) || 0).toFixed(2).replace(/\.?0+$/, '')}s duration
                    </div>
                    <div class="timeline-selected-meta">
                        ${activeSelectedSegmentGenerating
                            ? 'Generating audio for this clip now.'
                            : activeSelectedSegment.audio_filename
                                ? `Audio ready: ${this.escapeHtml(activeSelectedSegment.audio_filename)}`
                                : 'Audio has not been generated for this clip yet.'}
                    </div>
                    ${activeSelectedMarkerBadge ? `
                        <div class="timeline-selected-meta">
                            Script source: ${this.escapeHtml(activeSelectedMarkerBadge.label)}
                        </div>
                    ` : ''}
                    ${activeSelectedQualitySummary ? `
                        <div class="timeline-selected-meta">
                            Audio judge: ${this.escapeHtml(activeSelectedQualitySummary.label)}${activeSelectedQualitySummary.scoreLabel ? ` (${this.escapeHtml(activeSelectedQualitySummary.scoreLabel)})` : ''}
                        </div>
                    ` : ''}
                    <div class="timeline-selected-meta">
                        ${this.escapeHtml(activeSelectedLockedMessage)}
                    </div>
                    ${selectedEditorDockMarkup}
                </div>
                ${activeSelectedInspectorMode === 'visual'
                    ? selectedVisualPlanningMarkup
                    : activeSelectedInspectorMode === 'sfx'
                        ? selectedSoundPlanningMarkup
                        : selectedAudioEditorMarkup}
            </div>
        ` : '';
        const timelineWarningItems = [
            timelineHealth.overlaps ? `<span class="script-canvas-timeline-warning-item"><i class="fas fa-triangle-exclamation"></i> ${timelineHealth.overlaps} overlap${timelineHealth.overlaps === 1 ? '' : 's'}</span>` : '',
            timelineHealth.missingAudio ? `<span class="script-canvas-timeline-warning-item"><i class="fas fa-volume-xmark"></i> ${timelineHealth.missingAudio} missing audio</span>` : '',
            timelineHealth.staleOrReview ? `<span class="script-canvas-timeline-warning-item"><i class="fas fa-rotate"></i> ${timelineHealth.staleOrReview} review/regenerate</span>` : '',
            timelineHealth.shortBeds ? `<span class="script-canvas-timeline-warning-item"><i class="fas fa-cloud-rain"></i> ${timelineHealth.shortBeds} bed may be short</span>` : '',
            timelineHealth.solo ? `<span class="script-canvas-timeline-warning-item info"><i class="fas fa-headphones"></i> ${timelineHealth.solo} lane soloed</span>` : '',
            timelineHealth.muted ? `<span class="script-canvas-timeline-warning-item info"><i class="fas fa-volume-xmark"></i> ${timelineHealth.muted} lane muted</span>` : '',
        ].filter(Boolean).join('');
        const timelineWarningsMarkup = timelineWarningItems ? `
            <div class="script-canvas-timeline-warnings" aria-label="Timeline warnings">
                ${timelineWarningItems}
            </div>
        ` : '';

        summary.textContent = `${trackCount} track${trackCount === 1 ? '' : 's'} | ${segmentCount} clip${segmentCount === 1 ? '' : 's'} | ${(project.total_duration || 0).toFixed(1)}s`;
        content.innerHTML = `
            <div class="timeline-editor-shell script-canvas-timeline-editor-shell">
                <div class="timeline-scroll-container script-canvas-timeline-scroll" style="--timeline-lane-width:${widthPx}px">
                    <div class="timeline-editor-toolbar script-canvas-timeline-toolbar">
                        <div class="timeline-editor-toolbar-copy">
                            <span class="timeline-editor-toolbar-title">Edit On The Canvas</span>
                            <span class="timeline-editor-toolbar-subtitle">Placed clips stay on the timeline here. Double-click a clip to play it if audio exists or generate it if it does not.</span>
                        </div>
                        <div class="timeline-editor-toolbar-actions">
                            <button type="button" class="btn btn-secondary btn-small" data-timeline-command="undo" title="Nothing to undo yet" disabled>
                                <i class="fas fa-rotate-left"></i> Undo
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" data-timeline-command="redo" title="Nothing to redo yet" disabled>
                                <i class="fas fa-rotate-right"></i> Redo
                            </button>
                            <div class="timeline-inline-playback">
                                <span class="timeline-inline-playback-status" id="script-canvas-timeline-playback-status">${this.escapeHtml(playbackStatusText)}</span>
                                <div class="timeline-inline-playback-actions">
                                    <button type="button" class="btn btn-secondary btn-small" id="script-canvas-play-timeline-btn" ${segmentCount && !missingAudioCount ? '' : 'disabled'}>
                                        <i class="fas ${playbackToggleIcon}"></i> ${this.escapeHtml(playbackToggleLabel)}
                                    </button>
                                    <button type="button" class="btn btn-secondary btn-small" id="script-canvas-stop-timeline-btn" ${playbackStopDisabled ? 'disabled' : ''}>
                                        <i class="fas fa-stop"></i> Stop
                                    </button>
                                </div>
                            </div>
                            <button type="button" class="btn btn-secondary btn-small" id="script-canvas-generate-missing-audio-btn" ${missingAudioCount ? '' : 'disabled'}>
                                <i class="fas fa-microphone-lines"></i> Generate Missing
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" id="script-canvas-export-timeline-btn" ${segmentCount ? '' : 'disabled'}>
                                <i class="fas fa-file-export"></i> Export Mix
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" id="script-canvas-export-package-btn" ${segmentCount ? '' : 'disabled'}>
                                <i class="fas fa-box-archive"></i> Export Package
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" id="script-canvas-export-film-btn" ${hasVisualMedia ? '' : 'disabled'}>
                                <i class="fas fa-file-video"></i> Export Film
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" id="script-canvas-download-timeline-btn" ${segmentCount ? '' : 'disabled'}>
                                <i class="fas fa-download"></i> Download Mix
                            </button>
                            <button type="button" class="btn btn-primary btn-small" id="script-canvas-timeline-visuals-btn">
                                <i class="fas fa-clapperboard"></i> Plan Visuals
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" id="script-canvas-build-captions-btn" ${segmentCount ? '' : 'disabled'}>
                                <i class="fas fa-closed-captioning"></i> Build Captions
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" id="script-canvas-timeline-zoom-fit-btn" ${segmentCount ? '' : 'disabled'}>
                                <i class="fas fa-arrows-left-right-to-line"></i> Zoom Fit
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" id="script-canvas-timeline-jump-selected-btn" ${activeSelectedSegment ? '' : 'disabled'}>
                                <i class="fas fa-crosshairs"></i> Jump Selected
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" id="script-canvas-balance-dialogue-btn" ${segmentCount ? '' : 'disabled'}>
                                <i class="fas fa-sliders"></i> Balance Dialogue
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" id="script-canvas-normalize-dialogue-btn" ${segmentCount ? '' : 'disabled'}>
                                <i class="fas fa-wave-square"></i> Normalize Dialogue
                            </button>
                            <button type="button" class="btn btn-secondary btn-small" id="script-canvas-quiet-beds-btn" ${segmentCount ? '' : 'disabled'}>
                                <i class="fas fa-volume-low"></i> Quiet Beds
                            </button>
                        </div>
                    </div>
                    <div class="script-canvas-timeline-status ${timelineGenerationState ? 'is-busy' : ''}" aria-live="polite">
                    <strong>${this.escapeHtml(project.project_name || 'Timeline Project')}</strong>
                    <span>${this.escapeHtml(
                        chapterSyncState?.message
                            || timelineGenerationStatus
                            || (missingAudioCount ? `${missingAudioCount} clip${missingAudioCount === 1 ? '' : 's'} still need audio` : 'All generated clips have audio')
                    )}${timelineGenerationDetail ? `<small>${this.escapeHtml(timelineGenerationDetail)}</small>` : ''}</span>
                    ${timelineGenerationProgressMarkup}
                    </div>
                    ${timelineWarningsMarkup}
                    <div class="timeline-ruler-row">
                        <div class="timeline-ruler-spacer"></div>
                        <div class="timeline-ruler" style="width:${widthPx}px" title="Click to seek the timeline preview">
                            ${rulerMarks.join('')}
                            <div class="timeline-playhead ${this.isTimelinePlaybackBoundToProject?.(project.project_id) ? 'is-visible' : ''}" style="left:${Math.max(0, safeScriptCanvasNumber(this.timelineState.timelinePlaybackCurrentTime, 0) * pixelsPerSecond)}px" aria-hidden="true"></div>
                        </div>
                    </div>
                    <div class="timeline-track-list">
                        ${trackMarkup}
                    </div>
                </div>
            </div>
                    ${selectedVisualMarkup || selectedTextOverlayMarkup || selectedMarkup}
        `;

        content.querySelectorAll('.script-canvas-timeline-segment').forEach((button) => {
            button.addEventListener('click', () => {
                if (this.suppressTimelineSegmentClick) {
                    this.suppressTimelineSegmentClick = false;
                    return;
                }
                if (button.closest('.script-canvas-timeline-track-row.is-collapsed')) {
                    this.timelineState.selectedTimelineTrackId = button.dataset.trackId;
                    this.timelineState.selectedTimelineSegmentId = button.dataset.segmentId;
                    this.toggleTimelineTrackCollapsed?.(button.dataset.trackId);
                    window.requestAnimationFrame(() => {
                        this.selectScriptCanvasSourceForTimelineSegment?.(button.dataset.trackId, button.dataset.segmentId, {
                            revealTimeline: false,
                            revealCanvas: true,
                            notifyOnFailure: true,
                        });
                    });
                    return;
                }
                this.selectScriptCanvasSourceForTimelineSegment?.(button.dataset.trackId, button.dataset.segmentId, {
                    revealTimeline: false,
                    revealCanvas: true,
                    notifyOnFailure: true,
                });
            });

            button.addEventListener('pointerdown', (event) => {
                if (event.button !== 0) {
                    return;
                }
                if (event.target.closest('.timeline-segment-trim-handle')) {
                    return;
                }
                if (button.closest('.script-canvas-timeline-track-row.is-collapsed')) {
                    return;
                }
                if (this.isTimelineTrackLocked?.(button.dataset.trackId)) {
                    event.preventDefault();
                    this.showNotification?.('Timeline Track Locked', 'Unlock this lane before dragging or trimming its clips.', 'warning');
                    return;
                }
                this.beginTimelineSegmentDrag?.(event);
            });

            button.querySelectorAll('.timeline-segment-trim-handle').forEach((handle) => {
                handle.addEventListener('pointerdown', (event) => {
                    event.stopPropagation();
                    if (this.isTimelineTrackLocked?.(button.dataset.trackId)) {
                        event.preventDefault();
                        this.showNotification?.('Timeline Track Locked', 'Unlock this lane before trimming its clips.', 'warning');
                        return;
                    }
                    this.beginTimelineSegmentTrim?.(event, handle.dataset.trimEdge);
                });
            });

            button.addEventListener('dblclick', () => {
                this.timelineState.selectedTimelineTrackId = button.dataset.trackId;
                this.timelineState.selectedTimelineSegmentId = button.dataset.segmentId;
                const selectedTrack = this.findTimelineTrack?.(button.dataset.trackId);
                const segment = this.findTimelineSegment?.(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
                const selectedMediaKind = getTimelineSegmentMediaKind(selectedTrack, segment);
                if (selectedMediaKind === 'visual') {
                    if (segment?.visual_provenance?.source_timeline_segment_id) {
                        this.openScriptCanvasSourceVisualPlanForPlaceholder?.(segment);
                    } else {
                        this.openVisualStoryboard?.();
                    }
                    return;
                }
                if (selectedMediaKind === 'title' || selectedMediaKind === 'caption') {
                    this.renderScriptCanvasTimelineSummary?.();
                    return;
                }
                if (segment?.audio_filename) {
                    this.playTimelineSegment?.(button.dataset.trackId, button.dataset.segmentId);
                } else {
                    this.generateSelectedTimelineSegmentAudio?.();
                }
            });
        });

        content.querySelectorAll('.timeline-track-header, .timeline-track-lane').forEach((element) => {
            element.addEventListener('click', (event) => {
                if (
                    event.target.closest('.script-canvas-timeline-segment')
                    || event.target.closest('.timeline-track-volume-control')
                    || event.target.closest('.script-canvas-track-action')
                ) {
                    return;
                }

                const trackId = event.currentTarget.dataset.trackId;
                if (!trackId) {
                    return;
                }

                if (event.currentTarget.closest('.script-canvas-timeline-track-row.is-collapsed')) {
                    this.toggleTimelineTrackCollapsed?.(trackId);
                    return;
                }

                this.timelineState.selectedTimelineTrackId = trackId;
                if (!this.findTimelineSegment?.(trackId, this.timelineState.selectedTimelineSegmentId)) {
                    this.timelineState.selectedTimelineSegmentId = null;
                }
                this.renderScriptCanvasTimelineSummary();
                this.renderTimelineProject?.();
            });
        });
        content.querySelectorAll('.timeline-track-toggle').forEach((button) => {
            button.addEventListener('click', async (event) => {
                event.preventDefault();
                event.stopPropagation();
                const trackId = button.dataset.trackId;
                if (!trackId) {
                    return;
                }
                if (button.dataset.action === 'solo') {
                    await this.toggleTimelineTrackSolo?.(trackId);
                } else {
                    await this.toggleTimelineTrackMute?.(trackId);
                }
                this.timelineState.timelineExportDirty = true;
                this.renderScriptCanvasTimelineSummary?.();
            });
        });
        content.querySelectorAll('.timeline-track-collapse').forEach((button) => {
            button.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                this.toggleTimelineTrackCollapsed?.(button.dataset.trackId);
            });
        });
        content.querySelectorAll('.timeline-track-lock').forEach((button) => {
            button.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                this.toggleTimelineTrackLocked?.(button.dataset.trackId);
            });
        });
        content.querySelectorAll('.timeline-track-volume').forEach((input) => {
            input.addEventListener('click', (event) => event.stopPropagation());
            input.addEventListener('pointerdown', (event) => event.stopPropagation());
            input.addEventListener('input', () => {
                const label = input.closest('.timeline-track-volume-control')?.querySelector('.timeline-track-volume-value');
                if (label) {
                    label.textContent = formatTimelineVolumePercent(safeScriptCanvasNumber(input.value, 100) / 100);
                }
            });
            input.addEventListener('change', async () => {
                const trackId = input.dataset.trackId;
                if (!trackId) {
                    return;
                }
                await this.updateTimelineTrackVolume?.(trackId, safeScriptCanvasNumber(input.value, 100) / 100);
                this.timelineState.timelineExportDirty = true;
            });
        });

        document.getElementById('script-canvas-generate-missing-audio-btn')?.addEventListener('click', () => {
            this.generateMissingTimelineAudio?.();
        });
        document.getElementById('script-canvas-export-timeline-btn')?.addEventListener('click', () => {
            this.exportCurrentTimeline?.();
        });
        document.getElementById('script-canvas-export-package-btn')?.addEventListener('click', () => {
            this.openTimelineExportPackageModal?.();
        });
        content.querySelectorAll('.timeline-track-order').forEach((button) => {
            button.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                this.moveTimelineTrack?.(button.dataset.trackId, button.dataset.direction);
            });
        });
        content.querySelectorAll('.timeline-track-delete').forEach((button) => {
            button.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                this.deleteTimelineTrack?.(button.dataset.trackId);
            });
        });
        document.getElementById('script-canvas-export-film-btn')?.addEventListener('click', () => {
            this.exportStoryboardVideo?.();
        });
        document.getElementById('script-canvas-download-timeline-btn')?.addEventListener('click', () => {
            this.downloadTimelineExport?.();
        });
        document.getElementById('script-canvas-play-timeline-btn')?.addEventListener('click', () => {
            this.playTimelineExport?.();
        });
        document.getElementById('script-canvas-stop-timeline-btn')?.addEventListener('click', () => {
            this.stopTimelinePlayback?.();
        });
        document.getElementById('script-canvas-timeline-zoom-fit-btn')?.addEventListener('click', () => {
            this.fitTimelineZoomToProject?.();
        });
        document.getElementById('script-canvas-timeline-visuals-btn')?.addEventListener('click', () => {
            this.planScriptCanvasActiveSceneVisuals?.().catch((error) => {
                console.error('Failed to plan Script Canvas visuals:', error);
            });
        });
        document.getElementById('script-canvas-build-captions-btn')?.addEventListener('click', () => {
            this.createTimelineCaptionsFromDialogue?.();
        });
        document.getElementById('script-canvas-edit-selected-visual-btn')?.addEventListener('click', () => {
            this.openVisualStoryboard?.();
        });
        if (activeSelectedVisualHasMedia) {
            this.bindTimelineVisualEditingControls?.(selectedVisualControlPrefix, activeSelectedSegment);
            document.getElementById('script-canvas-save-selected-visual-framing-btn')?.addEventListener('click', () => {
                this.saveTimelineSelectedVisualSegment?.({ controlPrefix: selectedVisualControlPrefix });
            });
        }
        if (activeSelectedSegment && ['title', 'caption'].includes(activeSelectedMediaKind)) {
            this.bindTimelineTextOverlayEditingControls?.(selectedTextOverlayControlPrefix, activeSelectedSegment);
            document.getElementById('script-canvas-save-selected-text-overlay-btn')?.addEventListener('click', () => {
                this.saveTimelineSelectedTextOverlay?.({ controlPrefix: selectedTextOverlayControlPrefix });
            });
            document.getElementById('script-canvas-delete-selected-text-overlay-btn')?.addEventListener('click', () => {
                this.deleteScriptCanvasSelectedTimelineSegment?.();
            });
        }
        this.bindScriptCanvasSelectedInspectorEvents?.(content, {
            track: activeSelectedTrack,
            segment: activeSelectedSegment,
        });
        document.getElementById('script-canvas-timeline-jump-selected-btn')?.addEventListener('click', () => {
            if (this.timelineState.selectedTimelineTrackId && this.timelineState.selectedTimelineSegmentId) {
                this.revealTimelineSegmentInView?.(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId, { behavior: 'smooth' });
            }
        });
        document.getElementById('script-canvas-balance-dialogue-btn')?.addEventListener('click', () => {
            this.applyTimelineTrackMixPreset?.('balance-dialogue');
        });
        document.getElementById('script-canvas-normalize-dialogue-btn')?.addEventListener('click', () => {
            this.applyTimelineTrackMixPreset?.('normalize-dialogue');
        });
        document.getElementById('script-canvas-quiet-beds-btn')?.addEventListener('click', () => {
            this.applyTimelineTrackMixPreset?.('quiet-beds');
        });
        content.querySelectorAll('.timeline-ruler').forEach((ruler) => {
            ruler.addEventListener('click', (event) => {
                this.handleTimelineRulerSeek?.(event);
            });
        });
        document.getElementById('script-canvas-save-selected-line-btn')?.addEventListener('click', () => {
            this.saveScriptCanvasSelectedTimelineSegment?.({ regenerate: false });
        });
        document.getElementById('script-canvas-regenerate-selected-line-btn')?.addEventListener('click', () => {
            this.saveScriptCanvasSelectedTimelineSegment?.({ regenerate: true });
        });
        document.getElementById('script-canvas-lock-selected-line-btn')?.addEventListener('click', () => {
            if (activeSelectedTrack?.track_id && activeSelectedSegment?.segment_id) {
                this.toggleScriptCanvasLineTakeLock?.(activeSelectedTrack.track_id, activeSelectedSegment.segment_id);
            }
        });
        if (activeSelectedTrack && activeSelectedSegment && activeSelectedIsDialogue) {
            this.bindTimelineTakeHistoryEvents?.(
                activeSelectedTrack,
                activeSelectedSegment,
                content.querySelector('.script-canvas-selected-timeline-card'),
            );
        }
        document.getElementById('script-canvas-play-selected-clip-btn')?.addEventListener('click', () => {
            this.playTimelineSegment?.(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
        });
        document.getElementById('script-canvas-split-selected-clip-btn')?.addEventListener('click', () => {
            this.splitSelectedTimelineSegment?.();
        });
        document.getElementById('script-canvas-join-next-clip-btn')?.addEventListener('click', () => {
            this.joinScriptCanvasSelectedWithNextTimelineSegment?.().catch((error) => {
                console.error('Failed to join selected Script Canvas clip:', error);
            });
        });
        document.getElementById('script-canvas-add-clip-before-btn')?.addEventListener('click', () => {
            this.addScriptCanvasManualTimelineClip?.('before')?.catch((error) => {
                console.error('Failed to add Script Canvas clip before selection:', error);
            });
        });
        document.getElementById('script-canvas-add-clip-after-btn')?.addEventListener('click', () => {
            this.addScriptCanvasManualTimelineClip?.('after')?.catch((error) => {
                console.error('Failed to add Script Canvas clip after selection:', error);
            });
        });
        document.getElementById('script-canvas-delete-selected-clip-btn')?.addEventListener('click', () => {
            this.deleteScriptCanvasSelectedTimelineSegment?.()?.catch((error) => {
                console.error('Failed to delete selected Script Canvas timeline clip:', error);
            });
        });
        content.querySelectorAll('[data-script-canvas-selected-editor-dock]').forEach((button) => {
            button.addEventListener('click', () => {
                this.setScriptCanvasSelectedEditorDock?.(button.dataset.scriptCanvasSelectedEditorDock || 'inline');
            });
        });
        content.querySelectorAll('[data-script-canvas-pause-nudge]').forEach((button) => {
            button.addEventListener('click', () => {
                this.adjustScriptCanvasSelectedPause?.(
                    button.dataset.scriptCanvasPauseNudge || 'before',
                    safeScriptCanvasNumber(button.dataset.delta, 0),
                ).catch((error) => {
                    console.error('Failed to adjust selected Script Canvas pause:', error);
                });
            });
        });
        content.querySelectorAll('[data-script-canvas-shift-later]').forEach((button) => {
            button.addEventListener('click', () => {
                this.shiftScriptCanvasFollowingClipsFromSelected?.(
                    safeScriptCanvasNumber(button.dataset.scriptCanvasShiftLater, 0),
                ).catch((error) => {
                    console.error('Failed to shift later Script Canvas clips:', error);
                });
            });
        });
        document.getElementById('script-canvas-shift-following-apply-btn')?.addEventListener('click', () => {
            this.shiftScriptCanvasFollowingClipsFromSelected?.(
                safeScriptCanvasNumber(document.getElementById('script-canvas-shift-following-amount')?.value, 0),
            ).catch((error) => {
                console.error('Failed to shift later Script Canvas clips by custom amount:', error);
            });
        });
        const clipVolumeInput = document.getElementById('script-canvas-selected-volume');
        const clipVolumeValue = document.getElementById('script-canvas-selected-volume-value');
        clipVolumeInput?.addEventListener('input', () => {
            if (clipVolumeValue) {
                clipVolumeValue.textContent = formatTimelineVolumePercent(safeScriptCanvasNumber(clipVolumeInput.value, 100) / 100);
            }
        });
        if (activeSelectedIsDialogue) {
            this.bindTimelinePerformanceDirectionControls?.('script-canvas-selected');
            document.getElementById('script-canvas-selected-emotion-mode')?.addEventListener('change', () => {
                this.syncScriptCanvasSelectedEmotionEditor?.(content);
            });
            content.querySelectorAll('#script-canvas-selected-emotion-vectors [data-emotion-vector-index]').forEach((input) => {
                input.addEventListener('input', () => {
                    this.updateScriptCanvasEmotionVectorSliderSummary?.(content, input);
                });
            });
            this.syncScriptCanvasSelectedEmotionEditor?.(content);
        }
        this.updateTimelinePlaybackControls?.();
        this.updateTimelineHistoryControls?.();
        this.syncTimelinePlaybackVisuals?.({ autoScroll: false });
        return;
    }

    if (savedProjectCount) {
        summary.textContent = `${savedProjectCount} saved timeline project${savedProjectCount === 1 ? '' : 's'}`;
    } else {
        summary.textContent = 'No timeline loaded';
    }

    content.innerHTML = `
        <div class="empty-state compact-empty-state">
            <i class="fas fa-wave-square"></i>
            <p>Place lines on the timeline or load a timeline project to preview the real arrangement here.</p>
        </div>
    `;
};
