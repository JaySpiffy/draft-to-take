// Script Canvas timeline spacing, reflow, and selected-clip edit helpers.

import {
    buildScriptCanvasEmotionDict,
    buildScriptCanvasEmotionSegmentMetadata,
    SCRIPT_CANVAS_EMOTION_VECTOR_CONTROLS,
    SCRIPT_CANVAS_EMOTION_VECTOR_MAX_SUM,
    SCRIPT_CANVAS_EMOTION_VECTOR_MAX_VALUE,
    clampScriptCanvasEmotionVectorValue,
    clampScriptCanvasEmotionVectorValueForBudget,
    formatScriptCanvasEmotionVectorValue,
    getScriptCanvasDominantEmotionLabel,
    getScriptCanvasEmotionVectorSum,
    getScriptCanvasStableNumber,
    getScriptCanvasSoundMarkerPattern,
    isScriptCanvasEmotionVectorSumValid,
    normalizeScriptCanvasEmotionVector,
    safeScriptCanvasNumber,
    stripScriptCanvasSoundMarkers,
} from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';
import {
    buildCompleteTimelineTrackTimingPayload,
    ensureTimelineState,
    getTimelineSegmentActionNoun,
    getTimelineSegmentMediaKind,
    getTimelineSegmentMediaLabel,
} from './timelineEditorShared.js';

IndexTTSApp.prototype.getScriptCanvasGeneratedTimelineGapSeconds = function() {
    // A small breath gap keeps generated dialogue from feeling clipped together.
    return 0.12;
};

IndexTTSApp.prototype.getScriptCanvasGeneratedLineGapSeconds = function(currentLine = null, nextLine = null, fallbackGapSeconds = null, options = {}) {
    const mode = String(options.mode || 'natural').toLowerCase();
    const defaultGap = this.getScriptCanvasGeneratedTimelineGapSeconds?.() ?? 0.12;
    const baseGap = fallbackGapSeconds === null || fallbackGapSeconds === undefined
        ? defaultGap
        : safeScriptCanvasNumber(fallbackGapSeconds, defaultGap);
    const text = String(currentLine?.text || '').trim();
    const currentSpeaker = String(currentLine?.speakerLabel || currentLine?.trackId || '').trim();
    const nextSpeaker = String(nextLine?.speakerLabel || nextLine?.trackId || '').trim();
    const sameSpeakerContinuation = Boolean(currentSpeaker && nextSpeaker && currentSpeaker === nextSpeaker);
    const jitter = ((getScriptCanvasStableNumber(`${currentSpeaker}:${text}`) % 5) - 2) * 0.01;
    let gap = baseGap + (mode === 'aggressive' ? 0 : jitter);

    if (mode === 'custom') {
        let customGap = Math.max(0, safeScriptCanvasNumber(baseGap, defaultGap));
        if (/[?!]$/.test(text)) {
            customGap += Math.max(0, safeScriptCanvasNumber(options.questionGapSeconds, options.periodGapSeconds || 0));
        } else if (/\.$/.test(text)) {
            customGap += Math.max(0, safeScriptCanvasNumber(options.periodGapSeconds, 0));
        } else if (/[,;:]$/.test(text)) {
            customGap += Math.max(0, safeScriptCanvasNumber(options.commaGapSeconds, 0));
        }
        if (sameSpeakerContinuation) {
            customGap += Math.max(0, safeScriptCanvasNumber(options.sameSpeakerGapSeconds, 0));
        }
        const minGap = Math.max(0, safeScriptCanvasNumber(options.minGapSeconds, 0));
        const maxGap = Math.max(minGap, safeScriptCanvasNumber(options.maxGapSeconds, 0.75));
        return Math.max(minGap, Math.min(maxGap, Math.round(customGap * 100) / 100));
    }

    if (mode === 'aggressive') {
        if (/[?!]$/.test(text)) {
            gap += 0.1;
        } else if (/\.$/.test(text)) {
            gap += 0.08;
        } else if (/[,;:]$/.test(text)) {
            gap += 0.01;
        }
        if (sameSpeakerContinuation) {
            gap += 0.02;
        }
        return Math.max(0.03, Math.min(0.18, Math.round(gap * 100) / 100));
    }

    if (mode === 'tight') {
        if (/[?!]$/.test(text)) {
            gap += 0.06;
        } else if (/\.$/.test(text)) {
            gap += 0.04;
        } else if (/[,;:]$/.test(text)) {
            gap += 0.01;
        }
        if (sameSpeakerContinuation) {
            gap += 0.02;
        }
        return Math.max(0.05, Math.min(0.24, Math.round(gap * 100) / 100));
    }

    if (/[?!]$/.test(text)) {
        gap += 0.08;
    } else if (/\.$/.test(text)) {
        gap += 0.05;
    } else if (/[,;:]$/.test(text)) {
        gap += 0.03;
    }

    if (sameSpeakerContinuation) {
        gap += 0.04;
    }

    return Math.max(0.08, Math.min(0.32, Math.round(gap * 100) / 100));
};

IndexTTSApp.prototype.reflowScriptCanvasGeneratedTimeline = async function(projectId, orderedSegments, gapSeconds = null, options = {}) {
    ensureTimelineState(this);
    if (!projectId || !Array.isArray(orderedSegments) || !orderedSegments.length) {
        return;
    }

    const getSegmentMediaType = (orderedSegment = {}) => {
        const rawType = String(
            orderedSegment.segmentType
            || orderedSegment.segment?.segment_type
            || orderedSegment.track?.track_type
            || 'dialogue',
        ).toLowerCase();
        return rawType === 'sfx' || rawType === 'music' ? rawType : 'dialogue';
    };
    const normalizedGapSeconds = Math.max(
        0,
        safeScriptCanvasNumber(gapSeconds, this.getScriptCanvasGeneratedTimelineGapSeconds?.() ?? 0),
    );
    const liveSegments = new Map();
    (this.timelineState.currentTimelineProject?.tracks || []).forEach((track) => {
        (track.segments || []).forEach((segment) => {
            const startTime = Number(segment.start_time || 0);
            const duration = Number(segment.duration || 0);
            liveSegments.set(segment.segment_id, {
                trackId: track.track_id,
                speakerLabel: track.track_name || track.name || track.track_id,
                text: segment.text || '',
                startTime,
                duration,
                segmentType: String(segment.segment_type || track.track_type || 'dialogue').toLowerCase(),
                lineId: segment.script_canvas_line_id || '',
            });
        });
    });

    const dialogueSegments = orderedSegments.filter((orderedSegment) => getSegmentMediaType(orderedSegment) === 'dialogue');
    const soundSegments = orderedSegments.filter((orderedSegment) => getSegmentMediaType(orderedSegment) !== 'dialogue');
    const plannedSegments = [];
    const lineStartDeltaById = new Map();
    let cursor = this.snapTimelineValue ? this.snapTimelineValue(0) : 0;

    for (let index = 0; index < dialogueSegments.length; index += 1) {
        const orderedSegment = dialogueSegments[index];
        const liveSegment = liveSegments.get(orderedSegment.segmentId);
        if (liveSegment) {
            orderedSegment.duration = liveSegment.duration || orderedSegment.duration;
            orderedSegment.startTime = liveSegment.startTime;
            orderedSegment.text = liveSegment.text || orderedSegment.text || '';
            orderedSegment.speakerLabel = liveSegment.speakerLabel || orderedSegment.speakerLabel || liveSegment.trackId;
            orderedSegment.segmentType = liveSegment.segmentType || orderedSegment.segmentType || 'dialogue';
            orderedSegment.lineId = liveSegment.lineId || orderedSegment.lineId || orderedSegment.segment?.script_canvas_line_id || '';
        }

        const desiredStartTime = index === 0
            ? (this.snapTimelineValue ? this.snapTimelineValue(0) : 0)
            : cursor;
        const currentStartTime = Number(orderedSegment.startTime || 0);
        plannedSegments.push({
            orderedSegment,
            currentStartTime,
            desiredStartTime,
        });
        const lineId = orderedSegment.lineId || orderedSegment.segment?.script_canvas_line_id || '';
        if (lineId) {
            lineStartDeltaById.set(lineId, desiredStartTime - currentStartTime);
        }
        const nextOrderedSegment = dialogueSegments[index + 1] || null;
        const lineGapSeconds = this.getScriptCanvasGeneratedLineGapSeconds?.(
            orderedSegment,
            nextOrderedSegment,
            normalizedGapSeconds,
            options,
        ) ?? normalizedGapSeconds;
        cursor = this.ceilTimelineValue
            ? this.ceilTimelineValue(desiredStartTime + Number(orderedSegment.duration || 0) + lineGapSeconds)
            : Math.ceil((desiredStartTime + Number(orderedSegment.duration || 0) + lineGapSeconds) * 100) / 100;
    }

    soundSegments.forEach((orderedSegment) => {
        const liveSegment = liveSegments.get(orderedSegment.segmentId);
        if (liveSegment) {
            orderedSegment.duration = liveSegment.duration || orderedSegment.duration;
            orderedSegment.startTime = liveSegment.startTime;
            orderedSegment.text = liveSegment.text || orderedSegment.text || '';
            orderedSegment.segmentType = liveSegment.segmentType || orderedSegment.segmentType || 'sfx';
            orderedSegment.lineId = liveSegment.lineId || orderedSegment.lineId || orderedSegment.segment?.script_canvas_line_id || '';
        }

        const currentStartTime = Number(orderedSegment.startTime || 0);
        const lineId = orderedSegment.lineId || orderedSegment.segment?.script_canvas_line_id || '';
        const lineDelta = lineId && lineStartDeltaById.has(lineId)
            ? safeScriptCanvasNumber(lineStartDeltaById.get(lineId), 0)
            : 0;
        plannedSegments.push({
            orderedSegment,
            currentStartTime,
            desiredStartTime: this.snapTimelineValue
                ? this.snapTimelineValue(currentStartTime + lineDelta)
                : Math.round((currentStartTime + lineDelta) * 100) / 100,
        });
    });

    const segmentsNeedingUpdate = plannedSegments.filter(({ currentStartTime, desiredStartTime }) => (
        Math.abs(currentStartTime - desiredStartTime) > 0.01
    ));

    if (!segmentsNeedingUpdate.length) {
        plannedSegments.forEach(({ orderedSegment, desiredStartTime }) => {
            orderedSegment.startTime = desiredStartTime;
        });
        return;
    }

    let movedAnySegment = false;
    const affectedTrackIds = new Set(
        segmentsNeedingUpdate.map(({ orderedSegment }) => orderedSegment.trackId).filter(Boolean),
    );

    for (const trackId of affectedTrackIds) {
        const orderedTrackSegments = plannedSegments
            .filter(({ orderedSegment }) => orderedSegment.trackId === trackId)
            .sort((left, right) => left.desiredStartTime - right.desiredStartTime);

        await this.apiRequest(`/timeline/${projectId}/tracks/${trackId}/segments/bulk-timing`, {
            method: 'POST',
            body: JSON.stringify({
                segments: orderedTrackSegments.map(({ orderedSegment, desiredStartTime }) => ({
                    segment_id: orderedSegment.segmentId,
                    start_time: desiredStartTime,
                })),
            }),
        });

        orderedTrackSegments.forEach(({ orderedSegment, desiredStartTime }) => {
            orderedSegment.startTime = desiredStartTime;
        });
        movedAnySegment = true;
    }

    if (movedAnySegment) {
        await this.loadTimelineProject(projectId);
    }
};

IndexTTSApp.prototype.tightenScriptCanvasTimelineSpacing = async function(options = {}) {
    ensureTimelineState(this);
    const projectId = String(
        options.projectId
        || this.timelineState.currentTimelineProject?.project_id
        || this.timelineState.currentTimelineProjectId
        || '',
    ).trim();
    const operationId = 'script-canvas-tighten-timeline';
    let historyEntry = null;

    if (!projectId) {
        this.showNotification?.('Timeline Needed', 'Place or load a timeline before tightening gaps.', 'warning');
        return;
    }

    try {
        this.setScriptCanvasBusyState?.(true, 'tighten-timeline');
        const mode = String(options.mode || 'natural').toLowerCase();
        const modeLabels = {
            natural: 'Tightening timeline gaps',
            tight: 'Tightening timeline gaps',
            aggressive: 'Tightening timeline gaps more',
            custom: options.label || 'Applying timeline gap slider',
        };
        const baseGapByMode = {
            natural: this.getScriptCanvasGeneratedTimelineGapSeconds?.() ?? 0.12,
            tight: 0.08,
            aggressive: 0.04,
            custom: Math.max(0, safeScriptCanvasNumber(options.baseGapSeconds, this.scriptCanvasState.scriptCanvasTimelineGapSeconds ?? 0.04)),
        };
        this.showOperationStatus?.(
            operationId,
            modeLabels[mode] || modeLabels.natural,
            'Refreshing the current timeline before rebuilding clip spacing.',
            { progress: 18 },
        );

        if (!this.timelineState.currentTimelineProject || this.timelineState.currentTimelineProject.project_id !== projectId) {
            await this.loadTimelineProject?.(projectId);
        }

        const orderedEntries = this.getScriptCanvasOrderedTimelineEntries?.(this.timelineState.currentTimelineProject) || [];
        const orderedSegments = orderedEntries.map(({ track, segment }) => ({
            track,
            segment,
            trackId: track?.track_id || '',
            segmentId: segment?.segment_id || '',
            speakerLabel: track?.track_name || track?.name || track?.track_id || '',
            text: segment?.text || '',
            startTime: safeScriptCanvasNumber(segment?.start_time, 0),
            duration: safeScriptCanvasNumber(segment?.duration, 0),
            segmentType: String(segment?.segment_type || track?.track_type || 'dialogue').toLowerCase(),
            lineId: segment?.script_canvas_line_id || '',
        })).filter((entry) => entry.trackId && entry.segmentId);

        if (!orderedSegments.length) {
            this.finishOperationStatus?.(
                operationId,
                'Nothing to tighten',
                'The current timeline has no clips yet.',
                { type: 'warning', durationMs: 5000 },
            );
            this.showNotification?.('Timeline Empty', 'Place the active scene before tightening gaps.', 'warning');
            return;
        }

        this.showOperationStatus?.(
            operationId,
            modeLabels[mode] || modeLabels.natural,
            mode === 'aggressive'
                ? 'Closing large gaps while preserving stronger pauses after sentence endings.'
                : mode === 'custom'
                    ? 'Rebuilding spacing with the selected gap profile.'
                : 'Rebuilding spacing from clip durations while preserving line order.',
            { progress: 52 },
        );
        historyEntry = this.captureTimelineHistory?.('Adjust timeline spacing');
        await this.reflowScriptCanvasGeneratedTimeline(
            projectId,
            orderedSegments,
            baseGapByMode[mode] ?? baseGapByMode.natural,
            {
                mode,
                periodGapSeconds: options.periodGapSeconds,
                questionGapSeconds: options.questionGapSeconds,
                commaGapSeconds: options.commaGapSeconds,
                sameSpeakerGapSeconds: options.sameSpeakerGapSeconds,
                minGapSeconds: options.minGapSeconds,
                maxGapSeconds: options.maxGapSeconds,
            },
        );

        this.showOperationStatus?.(
            operationId,
            'Tightening timeline gaps',
            'Refreshing beds and timeline controls.',
            { progress: 82 },
        );
        await this.loadTimelineProject?.(projectId);
        const ambienceResult = await this.reconcileScriptCanvasSceneAmbienceDurations?.(projectId);
        if (ambienceResult?.updatedCount) {
            await this.loadTimelineProject?.(projectId);
        }

        this.timelineState.timelineExportDirty = true;
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
        this.finishOperationStatus?.(
            operationId,
            'Timeline gaps tightened',
            mode === 'aggressive'
                ? 'Clip order was preserved and large gaps were tightened more firmly.'
                : mode === 'custom'
                    ? 'Clip order was preserved and spacing now follows the selected gap profile.'
                : 'Clip order was preserved and spacing now follows the current audio durations.',
            { progress: 100 },
        );
        if (!this.finishOperationStatus) {
            this.showNotification?.('Timeline Updated', 'Timeline gaps were tightened from the current audio durations.', 'success');
        }
    } catch (error) {
        this.removeTimelineHistoryEntry?.(historyEntry);
        console.error('Failed to tighten Script Canvas timeline spacing:', error);
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                operationId,
                'Timeline tighten failed',
                error.message || 'Could not tighten the timeline gaps.',
                { type: 'error', durationMs: 7000 },
            );
        } else {
            this.showNotification?.('Timeline Error', error.message || 'Could not tighten the timeline gaps.', 'error');
        }
    } finally {
        this.setScriptCanvasBusyState?.(false);
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
    }
};

IndexTTSApp.prototype.getScriptCanvasTimelineGapControlValue = function() {
    const input = document.getElementById('script-canvas-gap-size-input');
    const sourceValue = input?.value ?? this.scriptCanvasState.scriptCanvasTimelineGapSeconds ?? 0.04;
    return Math.max(0, Math.min(0.5, safeScriptCanvasNumber(sourceValue, 0.04)));
};

IndexTTSApp.prototype.syncScriptCanvasTimelineGapControl = function() {
    const input = document.getElementById('script-canvas-gap-size-input');
    const output = document.getElementById('script-canvas-gap-size-output');
    const value = this.getScriptCanvasTimelineGapControlValue();
    this.scriptCanvasState.scriptCanvasTimelineGapSeconds = value;
    if (input && Math.abs(safeScriptCanvasNumber(input.value, value) - value) > 0.004) {
        input.value = value.toFixed(2);
    }
    if (output) {
        output.textContent = `${value.toFixed(2).replace(/\.?0+$/, '')}s`;
    }
};

IndexTTSApp.prototype.applyScriptCanvasTimelineGapProfile = async function(profile = 'flat') {
    ensureTimelineState(this);
    const baseGapSeconds = this.getScriptCanvasTimelineGapControlValue();
    this.scriptCanvasState.scriptCanvasTimelineGapSeconds = baseGapSeconds;
    try {
        localStorage.setItem('indexttsScriptCanvasTimelineGapSeconds', String(baseGapSeconds));
    } catch (error) {
        console.warn('Failed to persist Script Canvas timeline gap size:', error);
    }

    const normalizedProfile = String(profile || 'flat').toLowerCase();
    const profileOptions = {
        flat: {
            label: 'Applying flat timeline gaps',
            periodGapSeconds: 0,
            questionGapSeconds: 0,
            commaGapSeconds: 0,
            sameSpeakerGapSeconds: 0,
        },
        period: {
            label: 'Applying sentence-end pauses',
            periodGapSeconds: 0.12,
            questionGapSeconds: 0.14,
            commaGapSeconds: 0,
            sameSpeakerGapSeconds: 0,
        },
        comma: {
            label: 'Applying punctuation-aware pauses',
            periodGapSeconds: 0.12,
            questionGapSeconds: 0.14,
            commaGapSeconds: 0.04,
            sameSpeakerGapSeconds: 0,
        },
    }[normalizedProfile] || {};

    await this.tightenScriptCanvasTimelineSpacing?.({
        mode: 'custom',
        baseGapSeconds,
        minGapSeconds: 0,
        maxGapSeconds: 0.75,
        ...profileOptions,
    });
};

IndexTTSApp.prototype.adjustScriptCanvasSelectedPause = async function(edge = '', deltaSeconds = 0) {
    const normalizedEdge = String(edge || '').toLowerCase();
    const inputId = normalizedEdge === 'after'
        ? 'script-canvas-selected-pause-after'
        : 'script-canvas-selected-pause-before';
    const input = document.getElementById(inputId);
    if (!input || input.disabled) {
        return;
    }

    const currentValue = Math.max(0, safeScriptCanvasNumber(input.value, 0));
    const delta = safeScriptCanvasNumber(deltaSeconds, 0);
    input.value = Math.max(0, currentValue + delta).toFixed(2);
    await this.saveScriptCanvasSelectedTimelineSegment?.({ regenerate: false });
};

IndexTTSApp.prototype.shiftScriptCanvasFollowingClipsFromSelected = async function(deltaSeconds = 0) {
    ensureTimelineState(this);
    const projectId = String(this.timelineState.currentTimelineProject?.project_id || this.timelineState.currentTimelineProjectId || '').trim();
    const trackId = String(this.timelineState.selectedTimelineTrackId || '').trim();
    const segmentId = String(this.timelineState.selectedTimelineSegmentId || '').trim();
    const requestedDelta = safeScriptCanvasNumber(deltaSeconds, 0);
    const operationId = 'script-canvas-shift-later-clips';

    if (!projectId || !trackId || !segmentId) {
        this.showNotification?.('Select A Clip', 'Pick a timeline clip before moving later clips.', 'warning');
        return;
    }
    if (Math.abs(requestedDelta) <= 0.004) {
        return;
    }

    const context = this.getTimelineSelectedSegmentSpacingContext?.(trackId, segmentId);
    if (!context?.followingEntries?.length) {
        this.showNotification?.('No Later Clips', 'There are no clips after the selected clip to move.', 'info');
        return;
    }

    const historyEntry = this.captureTimelineHistory?.('Move later timeline clips');
    try {
        const directionLabel = requestedDelta > 0 ? 'right' : 'left';
        this.showOperationStatus?.(
            operationId,
            'Moving later clips',
            `Shifting every clip after the selected one ${directionLabel}.`,
            { progress: 30 },
        );
        const shiftedCount = await this.shiftTimelineSegmentsAfterSelected?.(
            projectId,
            trackId,
            segmentId,
            requestedDelta,
            { minGapSeconds: 0.03 },
        );

        if (!shiftedCount) {
            this.finishOperationStatus?.(
                operationId,
                'No clips moved',
                'No later clips needed to move from the selected position.',
                { type: 'info', durationMs: 5000 },
            );
            return;
        }

        this.showOperationStatus?.(
            operationId,
            'Moving later clips',
            'Refreshing the timeline with the shifted clip positions.',
            { progress: 78 },
        );
        await this.loadTimelineProject?.(projectId);
        this.timelineState.selectedTimelineTrackId = trackId;
        this.timelineState.selectedTimelineSegmentId = segmentId;
        this.timelineState.timelineExportDirty = true;
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
        this.finishOperationStatus?.(
            operationId,
            'Later clips moved',
            `Shifted ${shiftedCount} later clip${shiftedCount === 1 ? '' : 's'} without changing the selected clip.`,
            { progress: 100 },
        );
        if (!this.finishOperationStatus) {
            this.showNotification?.('Timeline Updated', `Shifted ${shiftedCount} later clip${shiftedCount === 1 ? '' : 's'}.`, 'success');
        }
    } catch (error) {
        this.removeTimelineHistoryEntry?.(historyEntry);
        console.error('Failed to shift Script Canvas later clips:', error);
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                operationId,
                'Move later clips failed',
                error.message || 'Could not move later timeline clips.',
                { type: 'error', durationMs: 7000 },
            );
        } else {
            this.showNotification?.('Timeline Error', error.message || 'Could not move later timeline clips.', 'error');
        }
    }
};

IndexTTSApp.prototype.shiftTimelineSegmentsAtOrAfterSelected = async function(projectId, trackId, segmentId, deltaSeconds = 0) {
    ensureTimelineState(this);
    const delta = safeScriptCanvasNumber(deltaSeconds, 0);
    if (!projectId || Math.abs(delta) <= 0.004) {
        return 0;
    }

    const context = this.getTimelineSelectedSegmentSpacingContext?.(trackId, segmentId);
    if (!context?.selected) {
        return 0;
    }

    const entriesToShift = [context.selected, ...(context.followingEntries || [])];
    const lockedTrackNames = entriesToShift
        .filter((entry) => this.isTimelineTrackLocked?.(entry.trackId))
        .map((entry) => entry.track?.track_name || entry.trackId)
        .filter(Boolean);
    if (lockedTrackNames.length) {
        const uniqueNames = [...new Set(lockedTrackNames)].slice(0, 3).join(', ');
        this.showNotification?.(
            'Timeline Track Locked',
            `Unlock ${uniqueNames} before inserting a clip before the selected one.`,
            'warning',
        );
        return 0;
    }

    const updatesByTrack = new Map();
    entriesToShift.forEach((entry) => {
        const nextStart = this.snapTimelineValue
            ? this.snapTimelineValue(entry.startTime + delta)
            : Math.max(0, Math.round((entry.startTime + delta) * 100) / 100);
        if (!updatesByTrack.has(entry.trackId)) {
            updatesByTrack.set(entry.trackId, []);
        }
        updatesByTrack.get(entry.trackId).push({
            segment_id: entry.segmentId,
            start_time: Math.max(0, nextStart),
        });
    });

    let shiftedCount = 0;
    for (const [targetTrackId, segments] of updatesByTrack.entries()) {
        if (!segments.length) {
            continue;
        }
        const targetTrack = this.findTimelineTrack?.(targetTrackId)
            || this.timelineState.currentTimelineProject?.tracks?.find((track) => track.track_id === targetTrackId);
        const completeTimingPayload = buildCompleteTimelineTrackTimingPayload(targetTrack, segments);
        if (!completeTimingPayload.length) {
            throw new Error(`Could not build a complete timing update for track ${targetTrackId}.`);
        }
        await this.apiRequest(`/timeline/${projectId}/tracks/${targetTrackId}/segments/bulk-timing`, {
            method: 'POST',
            body: JSON.stringify({ segments: completeTimingPayload }),
        });
        shiftedCount += segments.length;
    }

    return shiftedCount;
};

IndexTTSApp.prototype.getScriptCanvasSelectedAddClipKind = function() {
    const value = String(document.getElementById('script-canvas-selected-add-clip-type')?.value || '').toLowerCase();
    return ['dialogue', 'sfx', 'ambience', 'music', 'title', 'caption'].includes(value) ? value : 'dialogue';
};

IndexTTSApp.prototype.getScriptCanvasManualClipDefaults = function(kind = 'dialogue') {
    const normalizedKind = String(kind || 'dialogue').toLowerCase();
    if (normalizedKind === 'sfx') {
        return {
            duration: 1.5,
            text: 'new sound effect cue',
            prompt: 'SFX prompt',
        };
    }
    if (normalizedKind === 'ambience') {
        return {
            duration: 8,
            text: 'scene ambience bed, no voices',
            prompt: 'Ambience prompt',
        };
    }
    if (normalizedKind === 'music') {
        return {
            duration: 12,
            text: 'music bed, no vocals',
            prompt: 'Music prompt',
        };
    }
    if (normalizedKind === 'title') {
        return {
            duration: 4,
            text: 'Chapter One',
            prompt: 'Title text',
        };
    }
    if (normalizedKind === 'caption') {
        return {
            duration: 3,
            text: 'Caption text',
            prompt: 'Caption text',
        };
    }
    return {
        duration: 2,
        text: 'New line.',
        prompt: 'Dialogue text',
    };
};

IndexTTSApp.prototype.findScriptCanvasTimelineTrackForClipKind = function(kind = 'dialogue', selectedTrack = null) {
    ensureTimelineState(this);
    const normalizedKind = String(kind || 'dialogue').toLowerCase();
    if (selectedTrack && getTimelineSegmentMediaKind(selectedTrack, selectedTrack.segments?.[0]) === normalizedKind) {
        return selectedTrack;
    }
    return (this.timelineState.currentTimelineProject?.tracks || []).find((track) => (
        getTimelineSegmentMediaKind(track, track.segments?.[0]) === normalizedKind
    )) || null;
};

IndexTTSApp.prototype.getOrCreateScriptCanvasTimelineTrackForClipKind = async function(kind = 'dialogue', selectedTrack = null) {
    ensureTimelineState(this);
    const normalizedKind = ['dialogue', 'sfx', 'ambience', 'music', 'title', 'caption'].includes(String(kind || '').toLowerCase())
        ? String(kind || '').toLowerCase()
        : 'dialogue';
    const existingTrack = this.findScriptCanvasTimelineTrackForClipKind?.(normalizedKind, selectedTrack);
    if (existingTrack) {
        if (this.isTimelineTrackLocked?.(existingTrack.track_id)) {
            throw new Error(`Unlock ${existingTrack.track_name || getTimelineSegmentMediaLabel(normalizedKind)} before adding a clip.`);
        }
        return existingTrack;
    }

    const projectId = String(this.timelineState.currentTimelineProject?.project_id || this.timelineState.currentTimelineProjectId || '').trim();
    if (!projectId) {
        throw new Error('Load a timeline before adding clips.');
    }

    const label = getTimelineSegmentMediaLabel(normalizedKind);
    const response = await this.apiRequest(`/timeline/${projectId}/tracks`, {
        method: 'POST',
        body: JSON.stringify({
            track_name: normalizedKind === 'dialogue' ? 'Dialogue' : label,
            speaker_filename: '',
            track_type: normalizedKind,
        }),
    });
    return response.track;
};

IndexTTSApp.prototype.addScriptCanvasManualTimelineClip = async function(position = 'after') {
    ensureTimelineState(this);
    const projectId = String(this.timelineState.currentTimelineProject?.project_id || this.timelineState.currentTimelineProjectId || '').trim();
    const selectedTrack = this.findTimelineTrack?.(this.timelineState.selectedTimelineTrackId);
    const selectedSegment = this.findTimelineSegment?.(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
    const normalizedPosition = String(position || 'after').toLowerCase() === 'before' ? 'before' : 'after';
    const operationId = 'script-canvas-add-manual-clip';

    if (!projectId || !selectedTrack || !selectedSegment) {
        this.showNotification?.('Select A Clip', 'Pick a timeline clip before adding a new one beside it.', 'warning');
        return;
    }

    const kind = this.getScriptCanvasSelectedAddClipKind();
    const defaults = this.getScriptCanvasManualClipDefaults(kind);
    const label = getTimelineSegmentMediaLabel(kind);
    const actionNoun = getTimelineSegmentActionNoun(kind).toLowerCase();
    const promptText = typeof window !== 'undefined'
        ? window.prompt(`${defaults.prompt} for the new ${label} ${actionNoun}:`, defaults.text)
        : defaults.text;
    if (promptText === null) {
        return;
    }

    const text = String(promptText || '').trim();
    if (!text) {
        this.showNotification?.('Clip Needs Text', `Enter text or a prompt before adding a ${label} ${actionNoun}.`, 'warning');
        return;
    }

    const selectedStart = safeScriptCanvasNumber(selectedSegment.start_time, 0);
    const selectedDuration = Math.max(0.1, safeScriptCanvasNumber(selectedSegment.duration, defaults.duration));
    const selectedEnd = selectedStart + selectedDuration;
    const duration = Math.max(0.1, safeScriptCanvasNumber(defaults.duration, 2));
    const gap = Math.max(0, safeScriptCanvasNumber(this.scriptCanvasState.scriptCanvasTimelineGapSeconds, 0.04));
    const shouldRippleDialogue = kind === 'dialogue';
    const isTextOverlay = kind === 'title' || kind === 'caption';
    const insertDelta = duration + gap;
    const startTime = normalizedPosition === 'before'
        ? selectedStart
        : (kind === 'dialogue' ? selectedEnd + gap : selectedEnd);

    const historyEntry = this.captureTimelineHistory?.(normalizedPosition === 'before' ? 'Add clip before selection' : 'Add clip after selection');
    try {
        this.setScriptCanvasBusyState?.(true, 'add-manual-clip');
        this.showOperationStatus?.(
            operationId,
            `Adding ${label} ${actionNoun}`,
            normalizedPosition === 'before'
                ? 'Making room before the selected clip.'
                : 'Adding a new timeline-only clip after the selected clip.',
            { progress: 20 },
        );

        if (shouldRippleDialogue) {
            if (normalizedPosition === 'before') {
                const shiftedCount = await this.shiftTimelineSegmentsAtOrAfterSelected?.(
                    projectId,
                    selectedTrack.track_id,
                    selectedSegment.segment_id,
                    insertDelta,
                );
                if (!shiftedCount) {
                    throw new Error('Could not make room before the selected clip. Unlock the timeline lanes and try again.');
                }
            } else {
                const hasFollowingClips = Boolean(
                    this.getTimelineSelectedSegmentSpacingContext?.(selectedTrack.track_id, selectedSegment.segment_id)?.followingEntries?.length,
                );
                const shiftedCount = await this.shiftTimelineSegmentsAfterSelected?.(
                    projectId,
                    selectedTrack.track_id,
                    selectedSegment.segment_id,
                    insertDelta,
                    { minGapSeconds: 0 },
                );
                if (hasFollowingClips && !shiftedCount) {
                    throw new Error('Could not move later clips to make room. Unlock the timeline lanes and try again.');
                }
            }
        }

        this.showOperationStatus?.(
            operationId,
            `Adding ${label} ${actionNoun}`,
            'Choosing the right lane and creating the new timeline-only clip.',
            { progress: 55 },
        );
        if (shouldRippleDialogue) {
            await this.loadTimelineProject?.(projectId);
        }
        const freshSelectedTrack = this.findTimelineTrack?.(selectedTrack.track_id) || selectedTrack;
        const targetTrack = await this.getOrCreateScriptCanvasTimelineTrackForClipKind?.(kind, freshSelectedTrack);
        const response = await this.apiRequest(`/timeline/${projectId}/tracks/${targetTrack.track_id}/segments`, {
            method: 'POST',
            body: JSON.stringify({
                track_id: targetTrack.track_id,
                text,
                start_time: Math.max(0, this.snapTimelineValue ? this.snapTimelineValue(startTime) : Math.round(startTime * 100) / 100),
                duration,
                volume: kind === 'dialogue' ? 1 : safeScriptCanvasNumber(targetTrack.volume, 1),
                segment_type: kind,
                asset_category: ['sfx', 'ambience', 'music'].includes(kind) ? kind : null,
                sfx_prompt: ['sfx', 'ambience', 'music'].includes(kind) ? text : null,
                text_overlay_position: isTextOverlay ? (kind === 'title' ? 'center' : 'bottom') : undefined,
                text_overlay_alignment: isTextOverlay ? 'center' : undefined,
                text_overlay_font_size: isTextOverlay ? (kind === 'title' ? 72 : 44) : undefined,
                text_overlay_text_color: isTextOverlay ? '#FFFFFF' : undefined,
                text_overlay_background_color: isTextOverlay ? '#000000' : undefined,
                text_overlay_background_opacity: isTextOverlay ? (kind === 'title' ? 0.45 : 0.65) : undefined,
                emotion_control_method: 'from_speaker',
                emotion_vectors: [],
                emotion_text: null,
                script_canvas_chapter_id: selectedSegment.script_canvas_chapter_id || null,
                script_canvas_scene_id: selectedSegment.script_canvas_scene_id || null,
                script_canvas_chapter_title: selectedSegment.script_canvas_chapter_title || null,
                script_canvas_scene_title: selectedSegment.script_canvas_scene_title || null,
                script_canvas_marker_kind: ['sfx', 'ambience', 'music'].includes(kind) ? kind : null,
                script_canvas_marker_duration_mode: kind === 'ambience' ? 'scene' : 'fixed',
                use_random_sampling: document.getElementById('use-random-sampling')?.checked || false,
            }),
        });

        await this.loadTimelineProject?.(projectId);
        this.timelineState.selectedTimelineTrackId = response.segment?.track_id || targetTrack.track_id;
        this.timelineState.selectedTimelineSegmentId = response.segment?.segment_id || response.segment_id || null;
        this.timelineState.timelineExportDirty = true;
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
        this.finishOperationStatus?.(
            operationId,
            `${label} ${actionNoun} added`,
            shouldRippleDialogue
                ? 'The new clip is timeline-only and later dialogue was moved to make room.'
                : isTextOverlay
                    ? 'The new text overlay is timeline-only and can overlap dialogue and visuals.'
                    : 'The new sound clip is timeline-only and can overlap dialogue.',
            { progress: 100 },
        );
        if (!this.finishOperationStatus) {
            this.showNotification?.('Timeline Updated', `${label} ${actionNoun} added.`, 'success');
        }
    } catch (error) {
        this.removeTimelineHistoryEntry?.(historyEntry);
        console.error('Failed to add Script Canvas timeline clip:', error);
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                operationId,
                `Add ${label} ${actionNoun} failed`,
                error.message || 'Could not add the timeline clip.',
                { type: 'error', durationMs: 7000 },
            );
        } else {
            this.showNotification?.('Timeline Error', error.message || 'Could not add the timeline clip.', 'error');
        }
    } finally {
        this.setScriptCanvasBusyState?.(false);
    }
};

IndexTTSApp.prototype.deleteScriptCanvasSelectedTimelineSegment = async function() {
    ensureTimelineState(this);
    const projectId = String(this.timelineState.currentTimelineProject?.project_id || this.timelineState.currentTimelineProjectId || '').trim();
    const trackId = String(this.timelineState.selectedTimelineTrackId || '').trim();
    const segmentId = String(this.timelineState.selectedTimelineSegmentId || '').trim();
    const track = this.findTimelineTrack?.(trackId);
    const segment = this.findTimelineSegment?.(trackId, segmentId);
    const operationId = 'script-canvas-delete-selected-clip';

    if (!projectId || !track || !segment) {
        this.showNotification?.('Select A Clip', 'Pick a timeline clip before removing it.', 'warning');
        return;
    }
    if (this.isTimelineTrackLocked?.(trackId)) {
        this.showNotification?.('Timeline Track Locked', 'Unlock this lane before removing clips.', 'warning');
        return;
    }
    if (segment.locked) {
        this.showNotification?.('Clip Locked', 'Unlock this clip before removing it from the timeline.', 'warning');
        return;
    }

    const mediaKind = getTimelineSegmentMediaKind(track, segment);
    const label = getTimelineSegmentMediaLabel(mediaKind);
    const actionNoun = getTimelineSegmentActionNoun(mediaKind).toLowerCase();
    const hasGeneratedAsset = Boolean(segment.audio_filename || segment.asset_filename);
    const confirmMessage = [
        `Remove this ${label} ${actionNoun} from the timeline?`,
        hasGeneratedAsset
            ? 'It has generated audio/assets; this removes the timeline placement but does not delete the Script Canvas source line or your shared asset files.'
            : 'This removes the timeline placement but does not delete the Script Canvas source line.',
        'The line will show as not placed if it came from the script.',
    ].join('\n\n');

    if (typeof window !== 'undefined' && !window.confirm(confirmMessage)) {
        return;
    }

    const historyEntry = this.captureTimelineHistory?.('Delete selected timeline clip');
    try {
        this.setScriptCanvasBusyState?.(true, 'delete-selected-clip');
        this.showOperationStatus?.(
            operationId,
            `Removing ${label} ${actionNoun}`,
            'Removing only the timeline placement. Script source text is kept.',
            { progress: 45 },
        );
        await this.apiRequest(`/timeline/${projectId}/tracks/${trackId}/segments/${segmentId}`, {
            method: 'DELETE',
        });
        await this.loadTimelineProject?.(projectId);

        const remainingSegments = (this.findTimelineTrack?.(trackId)?.segments || [])
            .slice()
            .sort((left, right) => safeScriptCanvasNumber(left.start_time, 0) - safeScriptCanvasNumber(right.start_time, 0));
        this.timelineState.selectedTimelineTrackId = trackId;
        this.timelineState.selectedTimelineSegmentId = remainingSegments[0]?.segment_id || null;
        this.timelineState.timelineExportDirty = true;
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
        this.finishOperationStatus?.(
            operationId,
            `${label} ${actionNoun} removed`,
            'Timeline placement removed. Script/source text was kept.',
            { progress: 100 },
        );
        if (!this.finishOperationStatus) {
            this.showNotification?.('Timeline Updated', 'Clip removed from the timeline. Script/source text was kept.', 'success');
        }
    } catch (error) {
        this.removeTimelineHistoryEntry?.(historyEntry);
        console.error('Failed to remove Script Canvas timeline clip:', error);
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                operationId,
                `Remove ${label} ${actionNoun} failed`,
                error.message || 'Could not remove the selected timeline clip.',
                { type: 'error', durationMs: 7000 },
            );
        } else {
            this.showNotification?.('Timeline Error', error.message || 'Could not remove the selected clip.', 'error');
        }
    } finally {
        this.setScriptCanvasBusyState?.(false);
    }
};

IndexTTSApp.prototype.joinScriptCanvasSelectedWithNextTimelineSegment = async function() {
    ensureTimelineState(this);
    const projectId = String(this.timelineState.currentTimelineProject?.project_id || this.timelineState.currentTimelineProjectId || '').trim();
    const trackId = String(this.timelineState.selectedTimelineTrackId || '').trim();
    const segmentId = String(this.timelineState.selectedTimelineSegmentId || '').trim();
    const track = this.findTimelineTrack?.(trackId);
    const segment = this.findTimelineSegment?.(trackId, segmentId);
    const operationId = 'script-canvas-join-next-clip';

    if (!projectId || !track || !segment) {
        this.showNotification?.('Select A Clip', 'Pick a timeline clip before joining it with the next clip.', 'warning');
        return;
    }
    if (this.isTimelineTrackLocked?.(trackId)) {
        this.showNotification?.('Timeline Track Locked', 'Unlock this lane before joining clips.', 'warning');
        return;
    }
    if (segment.locked) {
        this.showNotification?.('Clip Locked', 'Unlock this clip before joining it with the next one.', 'warning');
        return;
    }

    const orderedSegments = [...(track.segments || [])].sort((left, right) => (
        safeScriptCanvasNumber(left.start_time, 0) - safeScriptCanvasNumber(right.start_time, 0)
    ));
    const currentIndex = orderedSegments.findIndex((item) => item.segment_id === segmentId);
    const nextSegment = currentIndex >= 0 ? orderedSegments[currentIndex + 1] : null;
    if (!nextSegment) {
        this.showNotification?.('No Next Clip', 'There is no later clip on this lane to join.', 'info');
        return;
    }
    if (nextSegment.locked) {
        this.showNotification?.('Next Clip Locked', 'Unlock the next clip before joining it.', 'warning');
        return;
    }

    const mediaKind = getTimelineSegmentMediaKind(track, segment);
    const nextMediaKind = getTimelineSegmentMediaKind(track, nextSegment);
    if (mediaKind !== nextMediaKind) {
        this.showNotification?.('Clip Types Differ', 'Only clips of the same type can be joined safely.', 'warning');
        return;
    }

    const currentStart = safeScriptCanvasNumber(segment.start_time, 0);
    const nextStart = safeScriptCanvasNumber(nextSegment.start_time, currentStart);
    const nextEnd = nextStart + Math.max(0.1, safeScriptCanvasNumber(nextSegment.duration, 0.1));
    const mergedDuration = Math.max(0.1, Math.round((nextEnd - currentStart) * 100) / 100);
    const mergedText = `${String(segment.text || '').trim()} ${String(nextSegment.text || '').trim()}`
        .replace(/\s+/g, ' ')
        .trim();
    const actionNoun = getTimelineSegmentActionNoun(mediaKind).toLowerCase();

    if (!mergedText) {
        this.showNotification?.('Join Failed', 'The selected clips do not contain text or a prompt to join.', 'warning');
        return;
    }
    if (
        (segment.audio_filename || nextSegment.audio_filename)
        && typeof window !== 'undefined'
        && !window.confirm(`Join this ${actionNoun} with the next clip? Existing generated audio for both clips will be cleared.`)
    ) {
        return;
    }

    const historyEntry = this.captureTimelineHistory?.('Join timeline clips');
    try {
        this.showOperationStatus?.(
            operationId,
            'Joining timeline clips',
            `Combining the selected ${actionNoun} with the next clip on the same lane.`,
            { progress: 25 },
        );

        await this.apiRequest(`/timeline/${projectId}/tracks/${trackId}/segments/${segmentId}`, {
            method: 'PUT',
            body: JSON.stringify({
                start_time: currentStart,
                duration: mergedDuration,
            }),
        });

        const propertiesPayload = {
            text: mergedText,
            duration: mergedDuration,
            audio_filename: null,
            locked: false,
        };
        if (mediaKind !== 'dialogue') {
            Object.assign(propertiesPayload, {
                asset_filename: null,
                asset_category: mediaKind,
                sfx_prompt: mergedText,
            });
        }

        this.showOperationStatus?.(
            operationId,
            'Joining timeline clips',
            'Saving the combined text and clearing stale generated audio.',
            { progress: 55 },
        );
        await this.apiRequest(`/timeline/${projectId}/tracks/${trackId}/segments/${segmentId}/properties`, {
            method: 'PUT',
            body: JSON.stringify(propertiesPayload),
        });

        this.showOperationStatus?.(
            operationId,
            'Joining timeline clips',
            'Removing the now-merged next clip and refreshing the timeline.',
            { progress: 78 },
        );
        await this.apiRequest(`/timeline/${projectId}/tracks/${trackId}/segments/${nextSegment.segment_id}`, {
            method: 'DELETE',
        });

        await this.loadTimelineProject?.(projectId);
        this.timelineState.selectedTimelineTrackId = trackId;
        this.timelineState.selectedTimelineSegmentId = segmentId;
        this.timelineState.timelineExportDirty = true;
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
        this.finishOperationStatus?.(
            operationId,
            'Clips joined',
            `Joined the selected ${actionNoun} with the next clip. Regenerate it when you are ready.`,
            { progress: 100 },
        );
        if (!this.finishOperationStatus) {
            this.showNotification?.('Timeline Updated', 'Clips joined. Regenerate the combined take when you are ready.', 'success');
        }
    } catch (error) {
        this.removeTimelineHistoryEntry?.(historyEntry);
        console.error('Failed to join selected Script Canvas clip:', error);
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                operationId,
                'Join clips failed',
                error.message || 'Could not join the selected timeline clips.',
                { type: 'error', durationMs: 7000 },
            );
        } else {
            this.showNotification?.('Timeline Error', error.message || 'Could not join the selected clips.', 'error');
        }
    }
};
