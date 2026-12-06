import {
    TIMELINE_EMOTION_VECTOR_CONTROLS,
    TIMELINE_EMOTION_VECTOR_MAX_SUM,
    TIMELINE_EMOTION_VECTOR_MAX_VALUE,
    buildTimelineWaveformBars,
    clampTimelineEmotionVectorValue,
    clampTimelineEmotionVectorValueForBudget,
    escapeTimelineHtml,
    formatTimelineEmotionVectorValue,
    formatTimelineSeconds,
    formatTimelineVolumePercent,
    getTimelineEmotionVectorSum,
    getTimelineSegmentActionNoun,
    getTimelineSegmentMediaKind,
    getTimelineSegmentMediaLabel,
    getTimelineSegmentSelectedTitle,
    getTimelineSegmentTextLabel,
    ensureTimelineState,
    isTimelineEmotionVectorSumValid,
    normalizeTimelineEmotionVector,
    safeTimelineNumber,
} from './timelineEditorShared.js';
import './timelinePerformanceDirection.js';

IndexTTSApp.prototype.getTimelineSelectedEmotionOptionsHtml = function(selectedMode = 'from_speaker') {
    const descriptor = this.getDialogueEngineControlCopy?.() || { label: 'IndexTTS2', capabilities: ['emotion_reference', 'emotion_text', 'emotion_vectors'] };
    const modes = [['from_speaker', 'Use voice default']];
    if (descriptor.capabilities.includes('emotion_reference')) modes.push(['from_reference', 'Use emotion reference']);
    if (descriptor.capabilities.includes('emotion_text')) modes.push(['from_text', 'Text direction']);
    if (descriptor.capabilities.includes('emotion_vectors')) modes.push(['from_vectors', descriptor.usesTranslatedVectors ? 'Emotion sliders (translated)' : 'Manual emotion sliders']);
    if (!modes.some(([value]) => value === selectedMode)) {
        modes.push([selectedMode, `${selectedMode === 'from_reference' ? 'Emotion reference' : 'Saved direction'} (unsupported by ${descriptor.label})`, true]);
    }
    return modes.map(([value, label, disabled = false]) => (
        `<option value="${value}"${value === selectedMode ? ' selected' : ''}${disabled ? ' disabled' : ''}>${escapeTimelineHtml(label)}</option>`
    )).join('');
};

IndexTTSApp.prototype.getTimelineSelectedEmotionVectorRows = function(vector = []) {
    const normalizedVector = normalizeTimelineEmotionVector(vector);
    const total = getTimelineEmotionVectorSum(normalizedVector);
    const totalLabel = total.toFixed(2).replace(/\.?0+$/, '');
    const maxLabel = TIMELINE_EMOTION_VECTOR_MAX_SUM.toFixed(1);
    const sliderRows = TIMELINE_EMOTION_VECTOR_CONTROLS.map(({ label, index }) => {
        const value = clampTimelineEmotionVectorValue(normalizedVector[index]);
        const formattedValue = formatTimelineEmotionVectorValue(value);
        return `
            <label class="script-canvas-emotion-slider">
                <span>${escapeTimelineHtml(label)}</span>
                <input
                    type="range"
                    min="0"
                    max="${TIMELINE_EMOTION_VECTOR_MAX_VALUE}"
                    step="0.05"
                    value="${formattedValue}"
                    data-emotion-vector-index="${index}"
                    aria-label="${escapeTimelineHtml(label)} emotion amount"
                >
                <strong>${formattedValue}</strong>
            </label>
        `;
    }).join('');

    const descriptor = this.getDialogueEngineControlCopy?.() || {
        vectorTitle: 'Native IndexTTS2 emotion vectors',
        vectorHelp: 'These eight values are sent directly to IndexTTS2 in its native vector order.',
    };
    return `
        <div class="script-canvas-emotion-vector-summary">
            <span>${escapeTimelineHtml(descriptor.vectorTitle)}</span>
            <strong data-emotion-vector-total class="${total > TIMELINE_EMOTION_VECTOR_MAX_SUM ? 'is-over-limit' : ''}">
                ${totalLabel}/${maxLabel}
            </strong>
            <small>${escapeTimelineHtml(descriptor.vectorHelp)}</small>
            <small data-emotion-vector-message ${total >= TIMELINE_EMOTION_VECTOR_MAX_SUM ? '' : 'hidden'}>
                Budget maxed. Lower one emotion before raising another.
            </small>
        </div>
        ${sliderRows}
    `;
};

IndexTTSApp.prototype.collectTimelineSelectedEmotionVectors = function() {
    const vector = Array(8).fill(0);
    document.querySelectorAll('#timeline-selected-emotion-vectors [data-emotion-vector-index]').forEach((input) => {
        const index = Number(input.dataset.emotionVectorIndex);
        if (Number.isInteger(index) && index >= 0 && index < vector.length) {
            vector[index] = clampTimelineEmotionVectorValue(input.value);
        }
    });
    return vector;
};

IndexTTSApp.prototype.enforceTimelineSelectedEmotionVectorBudget = function(panel, activeInput = null) {
    if (!panel || !activeInput) {
        return false;
    }

    const index = Number(activeInput.dataset.emotionVectorIndex);
    if (!Number.isInteger(index) || index < 0 || index >= 8) {
        return false;
    }

    const vector = Array(8).fill(0);
    panel.querySelectorAll('[data-emotion-vector-index]').forEach((input) => {
        const inputIndex = Number(input.dataset.emotionVectorIndex);
        if (Number.isInteger(inputIndex) && inputIndex >= 0 && inputIndex < vector.length) {
            vector[inputIndex] = clampTimelineEmotionVectorValue(input.value);
        }
    });

    const requestedValue = clampTimelineEmotionVectorValue(activeInput.value);
    const cappedValue = clampTimelineEmotionVectorValueForBudget(vector, index, requestedValue);
    const capped = cappedValue < requestedValue - 0.0001;
    if (capped) {
        activeInput.value = formatTimelineEmotionVectorValue(cappedValue);
    }
    return capped;
};

IndexTTSApp.prototype.updateTimelineSelectedEmotionVectorSliderSummary = function(root = document, activeInput = null) {
    const panel = root.querySelector?.('#timeline-selected-emotion-vectors') || document.getElementById('timeline-selected-emotion-vectors');
    if (!panel) {
        return;
    }

    const capped = this.enforceTimelineSelectedEmotionVectorBudget?.(panel, activeInput) || false;
    const vector = Array(8).fill(0);
    panel.querySelectorAll('[data-emotion-vector-index]').forEach((input) => {
        const index = Number(input.dataset.emotionVectorIndex);
        if (Number.isInteger(index) && index >= 0 && index < vector.length) {
            vector[index] = clampTimelineEmotionVectorValue(input.value);
        }
        const valueLabel = input.closest('.script-canvas-emotion-slider')?.querySelector('strong');
        if (valueLabel) {
            valueLabel.textContent = formatTimelineEmotionVectorValue(input.value);
        }
    });

    const total = getTimelineEmotionVectorSum(vector);
    const totalLabel = panel.querySelector('[data-emotion-vector-total]');
    if (totalLabel) {
        totalLabel.textContent = `${total.toFixed(2).replace(/\.?0+$/, '')}/${TIMELINE_EMOTION_VECTOR_MAX_SUM.toFixed(1)}`;
        totalLabel.classList.toggle('is-over-limit', total > TIMELINE_EMOTION_VECTOR_MAX_SUM);
    }
    const message = panel.querySelector('[data-emotion-vector-message]');
    if (message) {
        const maxed = total >= TIMELINE_EMOTION_VECTOR_MAX_SUM - 0.0001;
        message.hidden = !(capped || maxed);
        message.textContent = capped
            ? 'Emotion budget maxed or this emotion hit 0.5. Lower another emotion before raising this one.'
            : 'Budget maxed. Lower one emotion before raising another.';
    }
};

IndexTTSApp.prototype.syncTimelineSelectedEmotionEditor = function() {
    const mode = document.getElementById('timeline-selected-emotion-mode')?.value || 'from_speaker';
    const promptField = document.getElementById('timeline-selected-emotion-text-field');
    const promptInput = document.getElementById('timeline-selected-emotion-text');
    const referenceField = document.getElementById('timeline-selected-emotion-reference-field');
    const referenceInput = document.getElementById('timeline-selected-emotion-reference');
    const vectorPanel = document.getElementById('timeline-selected-emotion-vectors');

    const showPrompt = mode === 'from_text';
    const showReference = mode === 'from_reference';
    const showVectors = mode === 'from_vectors';

    if (promptField) {
        promptField.hidden = !showPrompt;
    }
    if (promptInput) {
        promptInput.disabled = !showPrompt;
    }
    if (referenceField) {
        referenceField.hidden = !showReference;
    }
    if (referenceInput) {
        referenceInput.disabled = !showReference;
    }
    if (vectorPanel) {
        vectorPanel.hidden = !showVectors;
        vectorPanel.querySelectorAll('input').forEach((input) => {
            input.disabled = !showVectors;
        });
    }
};

IndexTTSApp.prototype.getTimelineSelectedSegmentSpacingContext = function(trackId, segmentId, overrides = {}) {
    ensureTimelineState(this);
    const selectedTrackId = String(trackId || '').trim();
    const selectedSegmentId = String(segmentId || '').trim();
    const entries = [];

    (this.timelineState.currentTimelineProject?.tracks || []).forEach((track, trackIndex) => {
        (track.segments || []).forEach((segment) => {
            entries.push({
                track,
                segment,
                trackId: track.track_id,
                trackIndex,
                segmentId: segment.segment_id,
                startTime: safeTimelineNumber(segment.start_time, 0),
                duration: Math.max(0.1, safeTimelineNumber(segment.duration, 0.1)),
            });
        });
    });

    entries.sort((left, right) => (
        left.startTime - right.startTime
        || left.trackIndex - right.trackIndex
        || String(left.segmentId || '').localeCompare(String(right.segmentId || ''))
    ));

    const selectedIndex = entries.findIndex((entry) => (
        entry.trackId === selectedTrackId && entry.segmentId === selectedSegmentId
    ));
    if (selectedIndex < 0) {
        return null;
    }

    const selected = entries[selectedIndex];
    const selectedStartTime = Object.prototype.hasOwnProperty.call(overrides, 'startTime')
        ? safeTimelineNumber(overrides.startTime, selected.startTime)
        : selected.startTime;
    const selectedDuration = Object.prototype.hasOwnProperty.call(overrides, 'duration')
        ? Math.max(0.1, safeTimelineNumber(overrides.duration, selected.duration))
        : selected.duration;
    const previous = entries[selectedIndex - 1] || null;
    const next = entries[selectedIndex + 1] || null;
    const previousEndTime = previous ? previous.startTime + previous.duration : 0;
    const selectedEndTime = selectedStartTime + selectedDuration;

    return {
        entries,
        selected,
        selectedIndex,
        previous,
        next,
        followingEntries: entries.slice(selectedIndex + 1),
        previousEndTime,
        selectedEndTime,
        gapBefore: Math.max(0, selectedStartTime - previousEndTime),
        gapAfter: next ? Math.max(0, next.startTime - selectedEndTime) : 0,
    };
};

IndexTTSApp.prototype.shiftTimelineSegmentsAfterSelected = async function(projectId, trackId, segmentId, deltaSeconds = 0, options = {}) {
    ensureTimelineState(this);
    let delta = safeTimelineNumber(deltaSeconds, 0);
    if (!projectId || Math.abs(delta) <= 0.004) {
        return 0;
    }

    const context = this.getTimelineSelectedSegmentSpacingContext?.(trackId, segmentId);
    const followingEntries = context?.followingEntries || [];
    if (!followingEntries.length) {
        return 0;
    }
    const minGapSeconds = Math.max(0, safeTimelineNumber(options.minGapSeconds, 0));
    if (delta < 0 && minGapSeconds > 0) {
        const maxLeftShift = Math.max(0, safeTimelineNumber(context.gapAfter, 0) - minGapSeconds);
        const clampedDelta = Math.max(delta, -maxLeftShift);
        if (Math.abs(clampedDelta) <= 0.004) {
            this.showNotification?.(
                'No Gap To Close',
                'The next clip is already close to this one. Use Tighten More for a full timeline pass.',
                'info',
            );
            return 0;
        }
        delta = clampedDelta;
    }

    const lockedTrackNames = followingEntries
        .filter((entry) => this.isTimelineTrackLocked?.(entry.trackId))
        .map((entry) => entry.track?.track_name || entry.trackId)
        .filter(Boolean);
    if (lockedTrackNames.length) {
        const uniqueNames = [...new Set(lockedTrackNames)].slice(0, 3).join(', ');
        this.showNotification?.(
            'Timeline Track Locked',
            `Unlock ${uniqueNames} before changing pause after this clip.`,
            'warning',
        );
        return 0;
    }
    if (followingEntries.some((entry) => Boolean(entry.segment?.locked))) {
        this.showNotification?.(
            'Timeline Clip Locked',
            'Unlock the later clips before moving this part of the timeline.',
            'warning',
        );
        return 0;
    }

    const response = await this.apiRequest(`/timeline/${projectId}/ripple-shift`, {
        method: 'POST',
        body: JSON.stringify({
            anchor_track_id: trackId,
            anchor_segment_id: segmentId,
            delta_seconds: delta,
        }),
    });
    return Number(response?.details?.shifted_segment_count || 0);
};

IndexTTSApp.prototype.shiftSelectedTimelineFollowingClips = async function(deltaSeconds = 0) {
    ensureTimelineState(this);
    const projectId = String(this.timelineState.currentTimelineProjectId || '').trim();
    const trackId = String(this.timelineState.selectedTimelineTrackId || '').trim();
    const segmentId = String(this.timelineState.selectedTimelineSegmentId || '').trim();
    const delta = safeTimelineNumber(deltaSeconds, 0);
    if (!projectId || !trackId || !segmentId) {
        this.showNotification?.('Select A Clip', 'Pick a clip before moving the later timeline.', 'warning');
        return false;
    }
    if (Math.abs(delta) <= 0.004) {
        this.showNotification?.('Enter A Shift', 'Use a positive value to create space or a negative value to close it.', 'info');
        return false;
    }
    try {
        let shiftedCount = 0;
        await this.runTimelineHistoryMutation?.('Move later timeline clips', async () => {
            shiftedCount = await this.shiftTimelineSegmentsAfterSelected?.(projectId, trackId, segmentId, delta);
        });
        if (!shiftedCount) {
            return false;
        }
        await this.loadTimelineProject?.(projectId);
        this.timelineState.selectedTimelineTrackId = trackId;
        this.timelineState.selectedTimelineSegmentId = segmentId;
        this.timelineState.timelineExportDirty = true;
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.showNotification?.(
            'Later Clips Moved',
            `Shifted ${shiftedCount} later clip${shiftedCount === 1 ? '' : 's'} ${Math.abs(delta).toFixed(2)} seconds ${delta > 0 ? 'right' : 'left'}.`,
            'success',
        );
        return true;
    } catch (error) {
        console.error('Failed to move later timeline clips:', error);
        this.showNotification?.('Ripple Shift Failed', error.message || 'Could not move later timeline clips.', 'error');
        return false;
    }
};

IndexTTSApp.prototype.saveTimelineSelectedSegmentInline = async function({ regenerate = false } = {}) {
    ensureTimelineState(this);
    const track = this.findTimelineTrack(this.timelineState.selectedTimelineTrackId);
    const segment = this.findTimelineSegment(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
    if (!this.timelineState.currentTimelineProjectId || !track || !segment) {
        this.showNotification('Warning', 'Select a segment first', 'warning');
        return;
    }

    const mediaKind = getTimelineSegmentMediaKind(track, segment);
    if (mediaKind === 'visual') {
        await this.saveTimelineSelectedVisualSegment?.();
        return;
    }
    const isDialogueSegment = mediaKind === 'dialogue';
    const actionNoun = getTimelineSegmentActionNoun(mediaKind).toLowerCase();
    const text = (document.getElementById('timeline-selected-line-text')?.value || '').trim();
    let startTime = this.snapTimelineValue(document.getElementById('timeline-selected-start-time')?.value || segment.start_time || 0);
    const duration = Math.max(0.1, safeTimelineNumber(document.getElementById('timeline-selected-duration')?.value, segment.duration || 2));
    const spacingContext = this.getTimelineSelectedSegmentSpacingContext?.(track.track_id, segment.segment_id) || null;
    const pauseBeforeInput = document.getElementById('timeline-selected-pause-before');
    const pauseAfterInput = document.getElementById('timeline-selected-pause-after');
    const requestedPauseBefore = pauseBeforeInput
        ? Math.max(0, safeTimelineNumber(pauseBeforeInput.value, spacingContext?.gapBefore || 0))
        : null;
    const requestedPauseAfter = pauseAfterInput && spacingContext?.next
        ? Math.max(0, safeTimelineNumber(pauseAfterInput.value, spacingContext.gapAfter || 0))
        : null;
    if (requestedPauseBefore !== null && spacingContext) {
        const anchoredStartTime = this.snapTimelineValue(spacingContext.previousEndTime + requestedPauseBefore);
        if (Math.abs(anchoredStartTime - startTime) > 0.004) {
            startTime = anchoredStartTime;
        }
    }
    const volume = Math.max(0, Math.min(2, safeTimelineNumber(
        document.getElementById('timeline-selected-volume')?.value,
        safeTimelineNumber(segment.volume, 1) * 100,
    ) / 100));
    const effectivePerformance = isDialogueSegment
        ? this.resolveTimelinePerformanceDirectionClient?.(this.timelineState.currentTimelineProject, segment)
        : null;
    const emotionMode = isDialogueSegment
        ? (document.getElementById('timeline-selected-emotion-mode')?.value || effectivePerformance?.emotion_control_method || 'from_speaker')
        : (segment.emotion_control_method || 'from_speaker');
    const emotionText = isDialogueSegment
        ? (document.getElementById('timeline-selected-emotion-text')?.value || '').trim()
        : (segment.emotion_text || '');
    const emotionReferenceFilename = isDialogueSegment && emotionMode === 'from_reference'
        ? String(document.getElementById('timeline-selected-emotion-reference')?.value || '').trim()
        : '';
    const emotionWeight = isDialogueSegment
        ? Math.max(0, Math.min(2, safeTimelineNumber(document.getElementById('timeline-selected-emotion-weight')?.value, effectivePerformance?.emotion_weight ?? segment.emotion_weight ?? 1)))
        : safeTimelineNumber(segment.emotion_weight, 1);
    const emotionVectors = isDialogueSegment && emotionMode === 'from_vectors'
        ? this.collectTimelineSelectedEmotionVectors()
        : normalizeTimelineEmotionVector(effectivePerformance?.emotion_vectors || segment.emotion_vectors || []);
    const performanceSelection = isDialogueSegment
        ? this.collectTimelinePerformanceDirection?.({
            prefix: 'timeline-selected',
            segment,
            spacingContext,
            effectiveDirection: effectivePerformance,
            emotionMode,
            emotionReferenceFilename,
            emotionText,
            emotionWeight,
            emotionVectors,
        })
        : null;

    if (!text) {
        this.showNotification('Warning', `Selected ${actionNoun} prompt cannot be empty`, 'warning');
        return;
    }
    if (isDialogueSegment && emotionMode === 'from_vectors' && !isTimelineEmotionVectorSumValid(emotionVectors)) {
        this.showNotification('Warning', 'Each emotion can be at most 0.5 and the emotion vector sum cannot exceed 1.5. Adjust the sliders and retry.', 'warning');
        return;
    }
    if (isDialogueSegment && typeof this.dialogueEngineSupports === 'function' && !this.dialogueEngineSupports(emotionMode === 'from_reference' ? 'emotion_reference' : emotionMode === 'from_text' ? 'emotion_text' : emotionMode === 'from_vectors' ? 'emotion_vectors' : 'reference_audio')) {
        const engine = this.getDialogueEngineControlCopy?.() || { label: 'The selected dialogue engine' };
        this.showNotification('Direction not supported', `${engine.label} cannot use the saved ${emotionMode.replace('from_', '').replace('_', ' ')} control. Choose another direction method or engine.`, 'warning');
        return;
    }
    if (isDialogueSegment && emotionMode === 'from_reference' && !emotionReferenceFilename) {
        this.showNotification('Choose an emotion reference', 'Select a prepared voice recording to guide the emotion for this take.', 'warning');
        return;
    }

    const textChanged = text !== (segment.text || '');
    const emotionChanged = isDialogueSegment && (
        emotionMode !== (effectivePerformance?.emotion_control_method || segment.emotion_control_method || 'from_speaker')
        || (emotionMode === 'from_reference' && emotionReferenceFilename !== (effectivePerformance?.emotion_reference_filename || segment.emotion_reference_filename || ''))
        || (emotionMode === 'from_text' && emotionText !== (effectivePerformance?.emotion_text || segment.emotion_text || ''))
        || (emotionMode === 'from_vectors' && JSON.stringify(emotionVectors) !== JSON.stringify(normalizeTimelineEmotionVector(effectivePerformance?.emotion_vectors || segment.emotion_vectors || [])))
        || emotionWeight !== safeTimelineNumber(effectivePerformance?.emotion_weight, segment.emotion_weight ?? 1)
    );
    const performanceEngineChanged = Boolean(performanceSelection && (
        safeTimelineNumber(performanceSelection.direction.delivery_rate, 1) !== safeTimelineNumber(effectivePerformance?.delivery_rate, 1)
        || (emotionMode === 'from_text' && (
            String(performanceSelection.direction.delivery_notes || '') !== String(effectivePerformance?.delivery_notes || '')
            || JSON.stringify(performanceSelection.direction.emphasis_phrases || []) !== JSON.stringify(effectivePerformance?.emphasis_phrases || [])
        ))
    ));
    const timingChanged = this.snapTimelineValue(segment.start_time || 0) !== startTime
        || safeTimelineNumber(segment.duration, 2) !== duration;
    const pauseAfterDelta = requestedPauseAfter !== null && spacingContext?.next
        ? this.snapTimelineValue(startTime + duration + requestedPauseAfter) - spacingContext.next.startTime
        : 0;
    const pauseAfterChanged = Math.abs(pauseAfterDelta) > 0.004;
    const resetAudio = regenerate || textChanged || emotionChanged || performanceEngineChanged;
    const previousSoundFilenames = !isDialogueSegment
        ? [segment.asset_filename, segment.audio_filename].filter(Boolean)
        : [];
    const soundGenerationToken = regenerate && !isDialogueSegment
        ? `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
        : '';
    const operationId = 'timeline-selected-segment-operation';
    const projectId = this.timelineState.currentTimelineProjectId;
    const operationDetail = isDialogueSegment
        ? `Direction: ${performanceSelection?.scope || 'line'} at ${Math.round(safeTimelineNumber(performanceSelection?.direction?.delivery_rate, 1) * 100)}% pace. Emotion mode: ${emotionMode}${emotionMode === 'from_text' && emotionText ? ` (${emotionText})` : ''}.`
        : `${mediaKind.toUpperCase()} prompt will be ${regenerate ? 'rendered again' : 'saved'}.`;

    const historyEntry = this.captureTimelineHistory?.(regenerate ? `Regenerate selected ${actionNoun}` : `Edit selected ${actionNoun}`);
    try {
        this.setTimelineGenerationState?.({
            projectId,
            trackId: track.track_id,
            segmentId: segment.segment_id,
            currentIndex: 1,
            total: 1,
            phaseLabel: regenerate ? 'Preparing' : 'Saving',
            message: regenerate
                ? `Preparing fresh ${actionNoun} audio from the selected timeline settings.`
                : `Saving selected ${actionNoun} timeline settings.`,
            detail: operationDetail,
        });
        this.showOperationStatus?.(
            operationId,
            regenerate ? `Regenerating selected ${actionNoun}` : `Saving selected ${actionNoun}`,
            regenerate
                ? 'Saving the text, timing, and emotion settings before the audio pass starts.'
                : 'Saving the text, timing, pauses, volume, and emotion settings.',
            { progress: regenerate ? 12 : 35, detail: operationDetail },
        );
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();

        if (timingChanged) {
            this.showOperationStatus?.(
                operationId,
                regenerate ? `Regenerating selected ${actionNoun}` : `Saving selected ${actionNoun}`,
                'Updating the clip timing on the timeline.',
                { progress: regenerate ? 22 : 45, detail: operationDetail },
            );
            await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${track.track_id}/segments/${segment.segment_id}`, {
                method: 'PUT',
                body: JSON.stringify({
                    start_time: startTime,
                    duration,
                }),
            });
        }

        if (pauseAfterChanged) {
            this.showOperationStatus?.(
                operationId,
                regenerate ? `Regenerating selected ${actionNoun}` : `Saving selected ${actionNoun}`,
                'Adjusting the pause after this clip and shifting following clips.',
                { progress: regenerate ? 30 : 58, detail: operationDetail },
            );
            await this.shiftTimelineSegmentsAfterSelected?.(
                projectId,
                track.track_id,
                segment.segment_id,
                pauseAfterDelta,
            );
        }

        if (isDialogueSegment && performanceSelection) {
            this.showOperationStatus?.(
                operationId,
                regenerate ? `Regenerating selected ${actionNoun}` : `Saving selected ${actionNoun}`,
                `Saving ${performanceSelection.scope} performance direction.`,
                { progress: regenerate ? 34 : 62, detail: operationDetail },
            );
            await this.saveTimelinePerformanceDirectionScope?.({
                projectId,
                track,
                segment,
                scope: performanceSelection.scope,
                direction: performanceSelection.direction,
            });
        }

        const propertiesPayload = {
            text,
            duration,
            volume,
            audio_filename: resetAudio ? null : segment.audio_filename,
        };
        if (isDialogueSegment && performanceSelection?.scope === 'line') {
            Object.assign(propertiesPayload, {
                emotion_control_method: emotionMode,
                emotion_reference_filename: emotionMode === 'from_reference' ? emotionReferenceFilename : null,
                emotion_text: emotionMode === 'from_text' ? (emotionText || 'calm') : null,
                emotion_vectors: emotionMode === 'from_vectors' ? emotionVectors : [],
                emotion_weight: emotionWeight,
                script_canvas_emotion_source: emotionMode === 'from_vectors' ? 'manual' : null,
                script_canvas_emotion_label: null,
                script_canvas_emotion_auto_detected: emotionMode === 'from_vectors' ? false : null,
                performance_direction: performanceSelection.direction,
            });
        } else if (!isDialogueSegment) {
            Object.assign(propertiesPayload, {
                locked: resetAudio ? false : Boolean(segment.locked),
                asset_filename: resetAudio ? null : segment.asset_filename,
                asset_category: segment.asset_category || mediaKind,
                sfx_prompt: text,
            });
        }

        this.showOperationStatus?.(
            operationId,
            regenerate ? `Regenerating selected ${actionNoun}` : `Saving selected ${actionNoun}`,
            'Saving the selected clip properties.',
            { progress: regenerate ? 38 : 70, detail: operationDetail },
        );
        await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${track.track_id}/segments/${segment.segment_id}/properties`, {
            method: 'PUT',
            body: JSON.stringify(propertiesPayload),
        });

        if (regenerate && isDialogueSegment) {
            this.setTimelineGenerationState?.({
                projectId,
                trackId: track.track_id,
                segmentId: segment.segment_id,
                currentIndex: 1,
                total: 1,
                phaseLabel: 'Regenerating',
                message: `Generating new ${actionNoun} audio from the selected emotion settings.`,
                detail: operationDetail,
            });
            this.showOperationStatus?.(
                operationId,
                `Regenerating selected ${actionNoun}`,
                'The voice model is rendering a fresh take now.',
                { progress: 62, detail: operationDetail },
            );
            this.renderTimelineProject?.();
            this.renderScriptCanvasTimelineSummary?.();
            await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${track.track_id}/segments/${segment.segment_id}/generate`, {
                method: 'POST',
            });
            this.showOperationStatus?.(
                operationId,
                `Regenerating selected ${actionNoun}`,
                'Checking the fresh take and refreshing the timeline.',
                { progress: 86, detail: operationDetail },
            );
            await this.fetchScriptCanvasSegmentQualityReport?.(track.track_id, segment.segment_id, {
                projectId,
                force: true,
                silent: true,
            });
        } else if (regenerate && !isDialogueSegment) {
            this.showOperationStatus?.(
                operationId,
                `Regenerating selected ${actionNoun}`,
                'The sound-design model is rendering a fresh cue from the prompt.',
                { progress: 62, detail: operationDetail },
            );
            await this.generateScriptCanvasTimelineSoundAssets?.(this.timelineState.currentTimelineProjectId, [{
                trackId: track.track_id,
                segmentId: segment.segment_id,
                speakerLabel: track.track_name || track.track_id,
                text,
                startTime,
                duration,
                segmentType: mediaKind === 'music' ? 'music' : 'sfx',
                forceFreshAsset: true,
                generationToken: soundGenerationToken,
                previousAssetFilenames: previousSoundFilenames,
                segment: {
                    ...segment,
                    text,
                    duration,
                    asset_filename: null,
                    audio_filename: null,
                    asset_category: segment.asset_category || mediaKind,
                    sfx_prompt: text,
                    previous_asset_filename: segment.asset_filename || null,
                    previous_audio_filename: segment.audio_filename || null,
                    previous_asset_filenames: previousSoundFilenames,
                    script_canvas_sound_generation_token: soundGenerationToken,
                },
            }]);
        }

        this.showOperationStatus?.(
            operationId,
            regenerate ? `Regenerating selected ${actionNoun}` : `Saving selected ${actionNoun}`,
            'Refreshing the timeline view.',
            { progress: 94, detail: operationDetail },
        );
        await this.loadTimelineProject(this.timelineState.currentTimelineProjectId);
        this.timelineState.selectedTimelineTrackId = track.track_id;
        this.timelineState.selectedTimelineSegmentId = segment.segment_id;
        this.renderTimelineProject();
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                operationId,
                regenerate ? `Selected ${actionNoun} regenerated` : `Selected ${actionNoun} updated`,
                regenerate
                    ? 'The timeline is refreshed and the new take is selected.'
                    : 'The selected clip settings were saved.',
                { progress: 100 },
            );
        } else {
            this.showNotification('Success', regenerate ? `Selected ${actionNoun} regenerated` : `Selected ${actionNoun} updated`, 'success');
        }
    } catch (error) {
        this.removeTimelineHistoryEntry?.(historyEntry);
        console.error('Failed to update selected timeline line:', error);
        await this.loadTimelineProject(this.timelineState.currentTimelineProjectId);
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                operationId,
                `Selected ${actionNoun} failed`,
                error.message || `Failed to update selected ${actionNoun}`,
                { type: 'error', durationMs: 7000 },
            );
        } else {
            this.showNotification('Error', error.message || `Failed to update selected ${actionNoun}`, 'error');
        }
    } finally {
        this.setTimelineGenerationState?.(null);
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
    }
};

IndexTTSApp.prototype.renderTimelineSelectedSegmentPanel = function() {
    ensureTimelineState(this);
    const panel = document.getElementById('timeline-selected-panel');
    if (!panel) {
        return;
    }

    const track = this.findTimelineTrack(this.timelineState.selectedTimelineTrackId);
    const segment = this.findTimelineSegment(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);

    if (!track || !segment) {
        panel.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-arrow-pointer"></i>
                <p>Select a segment to edit, regenerate, play, or delete it.</p>
            </div>
        `;
        return;
    }

    const mediaKind = getTimelineSegmentMediaKind(track, segment);
    if (mediaKind === 'visual') {
        this.renderTimelineSelectedVisualSegmentPanel?.(panel, track, segment);
        return;
    }
    if (mediaKind === 'title' || mediaKind === 'caption') {
        this.renderTimelineSelectedTextOverlayPanel?.(panel, track, segment);
        return;
    }

    const cacheKey = this.getTimelineWaveformCacheKey(track.track_id, segment.segment_id);
    const waveformState = this.timelineState.timelineWaveformCache?.[cacheKey];
    let waveformMarkup = `
        <div class="timeline-waveform-empty">
            <i class="fas fa-wave-square"></i>
            <span>Generate audio to see the waveform preview.</span>
        </div>
    `;

    if (segment.audio_filename) {
        if (waveformState?.loading) {
            waveformMarkup = `
                <div class="timeline-waveform-empty">
                    <i class="fas fa-spinner fa-spin"></i>
                    <span>Loading waveform preview...</span>
                </div>
            `;
        } else if (waveformState?.peaks?.length) {
            waveformMarkup = `
                <div class="timeline-waveform-bars" aria-label="Waveform preview" style="grid-template-columns: repeat(${waveformState.peaks.length}, minmax(2px, 1fr));">
                    ${buildTimelineWaveformBars(waveformState.peaks)}
                </div>
            `;
        } else if (waveformState?.error) {
            waveformMarkup = `
                <div class="timeline-waveform-empty">
                    <i class="fas fa-triangle-exclamation"></i>
                    <span>${escapeTimelineHtml(waveformState.error)}</span>
                </div>
            `;
        } else {
            this.loadTimelineSegmentWaveform(track.track_id, segment.segment_id);
        }
    }

    const isDialogueSegment = mediaKind === 'dialogue';
    const mediaLabel = getTimelineSegmentMediaLabel(mediaKind);
    const selectedTitle = getTimelineSegmentSelectedTitle(mediaKind);
    const textLabel = getTimelineSegmentTextLabel(mediaKind);
    const actionNoun = getTimelineSegmentActionNoun(mediaKind);
    const activePerformanceDirection = isDialogueSegment
        ? this.resolveTimelinePerformanceDirectionClient?.(this.timelineState.currentTimelineProject, segment)
        : null;
    const activeEmotionMode = isDialogueSegment
        ? (activePerformanceDirection?.emotion_control_method || segment.emotion_control_method || 'from_speaker')
        : 'from_speaker';
    const activeEmotionVectors = isDialogueSegment
        ? normalizeTimelineEmotionVector(activePerformanceDirection?.emotion_vectors || segment.emotion_vectors || [])
        : [];
    const activeDialogueEngine = this.getDialogueEngineControlCopy?.() || { label: 'IndexTTS2', model: 'IndexTeam/IndexTTS-2', capabilities: [] };
    const activeSelectedSegmentGenerating = this.isTimelineSegmentGenerating?.(track.track_id, segment.segment_id, this.timelineState.currentTimelineProjectId);
    const regenerateLabel = isDialogueSegment
        ? (segment.audio_filename ? 'Generate New Directed Take' : 'Generate Directed Take')
        : segment.audio_filename ? `Regenerate ${actionNoun}` : `Generate ${actionNoun}`;
    const assetLabel = segment.asset_filename || segment.audio_filename || '';
    const selectedVolume = Math.max(0, Math.min(2, safeTimelineNumber(segment.volume, 1)));
    const spacingContext = this.getTimelineSelectedSegmentSpacingContext?.(track.track_id, segment.segment_id) || null;
    const selectedPauseMarkup = spacingContext ? `
                <div class="script-canvas-selected-pause-controls">
                    <div class="script-canvas-selected-line-grid">
                        <label class="script-canvas-selected-line-field" for="timeline-selected-pause-before">
                            <span>Pause before</span>
                            <input id="timeline-selected-pause-before" type="number" min="0" step="0.01" value="${spacingContext.gapBefore.toFixed(2)}">
                        </label>
                        <label class="script-canvas-selected-line-field" for="timeline-selected-pause-after">
                            <span>Pause after</span>
                            <input id="timeline-selected-pause-after" type="number" min="0" step="0.01" value="${spacingContext.gapAfter.toFixed(2)}" ${spacingContext.next ? '' : 'disabled'}>
                        </label>
                    </div>
                    <small>${spacingContext.next ? 'Saving pause after shifts the following clips so the conversation spacing changes cleanly.' : 'No following clip is available for pause after.'}</small>
                </div>
    ` : '';
    const selectedShiftMarkup = spacingContext?.followingEntries?.length ? `
                <div class="script-canvas-selected-pause-controls">
                    <span class="script-canvas-selected-line-label">Move everything after this clip</span>
                    <small>Use a positive value to create space or a negative value to close a large gap across every later lane.</small>
                    <div class="script-canvas-selected-pause-quick-actions">
                        <input id="timeline-selected-shift-following" type="number" step="0.05" value="0.25" aria-label="Seconds to move later clips">
                        <button type="button" class="btn btn-secondary btn-small" id="timeline-shift-following-btn">
                            <i class="fas fa-arrows-left-right"></i> Move Later Clips
                        </button>
                    </div>
                </div>
    ` : '';
    const selectedSoundDetailsMarkup = !isDialogueSegment ? `
                    <div class="script-canvas-selected-line-grid">
                        <label class="script-canvas-selected-line-field">
                            <span>Clip type</span>
                            <input type="text" value="${escapeTimelineHtml(mediaLabel)}" readonly>
                        </label>
                        <label class="script-canvas-selected-line-field">
                            <span>Source asset</span>
                            <input type="text" value="${escapeTimelineHtml(assetLabel || 'Generate from prompt')}" readonly>
                        </label>
                    </div>
    ` : '';
    const selectedEmotionMarkup = isDialogueSegment ? `
                <div class="timeline-performance-engine-note" data-dialogue-engine="${escapeTimelineHtml(activeDialogueEngine.providerId || 'indextts2')}">
                    <strong>${escapeTimelineHtml(activeDialogueEngine.label)}</strong> &middot; ${escapeTimelineHtml(activeDialogueEngine.model)}<br>
                    ${escapeTimelineHtml(activeDialogueEngine.directionHelp || '')}
                </div>
                <label class="script-canvas-selected-line-field script-canvas-selected-line-field-wide" id="timeline-selected-emotion-reference-field" for="timeline-selected-emotion-reference">
                    <span>Emotion reference</span>
                    <select id="timeline-selected-emotion-reference">
                        ${this.getTimelineEmotionReferenceOptionsHtml?.(activePerformanceDirection?.emotion_reference_filename || segment.emotion_reference_filename || '') || ''}
                    </select>
                    <small>IndexTTS2 can use a separate prepared recording for emotional delivery while keeping the assigned voice identity.</small>
                </label>
                <label class="script-canvas-selected-line-field script-canvas-selected-line-field-wide" id="timeline-selected-emotion-text-field" for="timeline-selected-emotion-text">
                    <span>Emotional direction</span>
                    <input id="timeline-selected-emotion-text" type="text" value="${escapeTimelineHtml(activePerformanceDirection?.emotion_text || segment.emotion_text || '')}" placeholder="quietly nervous, relieved, restrained">
                </label>
                <div class="script-canvas-selected-emotion-vectors" id="timeline-selected-emotion-vectors">
                    <span class="script-canvas-selected-line-label">Manual emotion sliders</span>
                    ${this.getTimelineSelectedEmotionVectorRows(activeEmotionVectors)}
                </div>
    ` : '';
    const selectedPerformanceMarkup = isDialogueSegment
        ? (this.buildTimelinePerformanceDirectionMarkup?.({
            prefix: 'timeline-selected',
            project: this.timelineState.currentTimelineProject,
            segment,
            spacingContext,
        }) || '')
        : '';
    const takeHistoryMarkup = isDialogueSegment
        ? (this.buildTimelineTakeHistoryMarkup?.(track, segment) || '')
        : '';

    panel.innerHTML = `
        <div class="timeline-selected-card script-canvas-selected-timeline-card">
            <div class="timeline-selected-copy">
                <div class="timeline-selected-title">${escapeTimelineHtml(selectedTitle)}</div>
                <div class="timeline-selected-meta">
                    ${escapeTimelineHtml(mediaLabel)} &bull; ${escapeTimelineHtml(track.track_name)} &bull; ${formatTimelineSeconds(segment.start_time)}s start &bull; ${formatTimelineSeconds(segment.duration)}s duration
                </div>
                <div class="timeline-selected-meta">
                    ${activeSelectedSegmentGenerating
                        ? 'Generating audio for this segment now.'
                        : segment.audio_filename
                            ? `Audio ready: ${escapeTimelineHtml(segment.audio_filename)}`
                            : 'Audio has not been generated for this segment yet.'}
                </div>
                <div class="timeline-waveform-panel">
                    <div class="timeline-waveform-header">
                        <span>Waveform Preview</span>
                        ${segment.audio_filename ? '<button type="button" class="btn btn-secondary btn-small" id="timeline-refresh-waveform-btn"><i class="fas fa-rotate"></i> Refresh Waveform</button>' : ''}
                    </div>
                    ${waveformMarkup}
                </div>
            </div>
            <div class="script-canvas-selected-line-editor">
                <label class="script-canvas-selected-line-field script-canvas-selected-line-field-wide" for="timeline-selected-line-text">
                    <span>${escapeTimelineHtml(textLabel)}</span>
                    <textarea id="timeline-selected-line-text" rows="3">${escapeTimelineHtml(segment.text || '')}</textarea>
                </label>
                <div class="script-canvas-selected-line-grid">
                    <label class="script-canvas-selected-line-field" for="timeline-selected-start-time">
                        <span>Start</span>
                        <input id="timeline-selected-start-time" type="number" min="0" step="0.01" value="${safeTimelineNumber(segment.start_time, 0).toFixed(2)}">
                    </label>
                    <label class="script-canvas-selected-line-field" for="timeline-selected-duration">
                        <span>Duration</span>
                        <input id="timeline-selected-duration" type="number" min="0.1" step="0.01" value="${Math.max(0.1, safeTimelineNumber(segment.duration, 2)).toFixed(2)}">
                    </label>
                    <label class="script-canvas-selected-line-field script-canvas-volume-field" for="timeline-selected-volume">
                        <span>Clip volume</span>
                        <div class="script-canvas-volume-slider-row">
                            <input id="timeline-selected-volume" type="range" min="0" max="150" step="5" value="${Math.round(selectedVolume * 100)}">
                            <strong id="timeline-selected-volume-value">${formatTimelineVolumePercent(selectedVolume)}</strong>
                        </div>
                    </label>
                    ${isDialogueSegment ? `
                        <label class="script-canvas-selected-line-field" for="timeline-selected-emotion-weight">
                            <span>Performance intensity</span>
                            <input id="timeline-selected-emotion-weight" type="number" min="0" max="2" step="0.1" value="${safeTimelineNumber(activePerformanceDirection?.emotion_weight, segment.emotion_weight ?? 1).toFixed(1)}">
                        </label>
                        <label class="script-canvas-selected-line-field" for="timeline-selected-emotion-mode">
                            <span>Direction method</span>
                            <select id="timeline-selected-emotion-mode">
                                ${this.getTimelineSelectedEmotionOptionsHtml(activeEmotionMode)}
                            </select>
                        </label>
                    ` : ''}
                </div>
                ${selectedSoundDetailsMarkup}
                ${selectedPauseMarkup}
                ${selectedShiftMarkup}
                ${selectedPerformanceMarkup}
                ${selectedEmotionMarkup}
                <div class="script-canvas-selected-line-actions">
                    <button type="button" class="btn btn-primary" id="timeline-save-selected-line-btn" ${activeSelectedSegmentGenerating ? 'disabled' : ''}>
                        <i class="fas fa-floppy-disk"></i> Save ${escapeTimelineHtml(actionNoun)}
                    </button>
                    <button type="button" class="btn btn-secondary" id="timeline-regenerate-selected-line-btn" ${activeSelectedSegmentGenerating ? 'disabled' : ''}>
                        <i class="fas ${activeSelectedSegmentGenerating ? 'fa-spinner fa-spin' : 'fa-rotate'}"></i> ${escapeTimelineHtml(activeSelectedSegmentGenerating ? 'Regenerating...' : regenerateLabel)}
                    </button>
                    <button type="button" class="btn btn-secondary" id="timeline-play-selected-btn" ${segment.audio_filename ? '' : 'disabled'}>
                        <i class="fas fa-play"></i> Play ${escapeTimelineHtml(actionNoun)}
                    </button>
                    <button type="button" class="btn btn-secondary" id="timeline-split-selected-btn">
                        <i class="fas fa-scissors"></i> Split Segment
                    </button>
                    <button type="button" class="btn btn-secondary" data-timeline-command="duplicate">
                        <i class="fas fa-clone"></i> Duplicate Segment
                    </button>
                    <button type="button" class="btn btn-secondary" data-timeline-command="joinNext">
                        <i class="fas fa-link"></i> Join Next
                    </button>
                    <button type="button" class="btn btn-secondary" data-timeline-command="rippleDelete">
                        <i class="fas fa-compress-arrows-alt"></i> Delete + Close Lane Gap
                    </button>
                    <button type="button" class="btn btn-secondary" id="timeline-delete-selected-btn">
                        <i class="fas fa-trash"></i> Delete Segment
                    </button>
                </div>
            </div>
            ${takeHistoryMarkup}
        </div>
    `;

    if (isDialogueSegment) {
        this.syncTimelineSelectedEmotionEditor();
        this.bindTimelinePerformanceDirectionControls?.('timeline-selected');
    }

    document.getElementById('timeline-save-selected-line-btn')?.addEventListener('click', () => this.saveTimelineSelectedSegmentInline({ regenerate: false }));
    document.getElementById('timeline-regenerate-selected-line-btn')?.addEventListener('click', () => this.saveTimelineSelectedSegmentInline({ regenerate: true }));
    document.getElementById('timeline-play-selected-btn')?.addEventListener('click', () => this.playSelectedTimelineSegment());
    document.getElementById('timeline-split-selected-btn')?.addEventListener('click', () => this.splitSelectedTimelineSegment());
    document.getElementById('timeline-refresh-waveform-btn')?.addEventListener('click', () => this.loadTimelineSegmentWaveform(track.track_id, segment.segment_id, { force: true }));
    document.getElementById('timeline-delete-selected-btn')?.addEventListener('click', () => this.deleteSelectedTimelineSegment());
    document.getElementById('timeline-shift-following-btn')?.addEventListener('click', () => {
        this.shiftSelectedTimelineFollowingClips?.(
            safeTimelineNumber(document.getElementById('timeline-selected-shift-following')?.value, 0),
        );
    });
    this.bindTimelineTakeHistoryEvents?.(track, segment);
    const clipVolumeInput = document.getElementById('timeline-selected-volume');
    const clipVolumeValue = document.getElementById('timeline-selected-volume-value');
    clipVolumeInput?.addEventListener('input', () => {
        if (clipVolumeValue) {
            clipVolumeValue.textContent = formatTimelineVolumePercent(safeTimelineNumber(clipVolumeInput.value, 100) / 100);
        }
    });
    if (isDialogueSegment) {
        document.getElementById('timeline-selected-emotion-mode')?.addEventListener('change', () => this.syncTimelineSelectedEmotionEditor());
        panel.querySelectorAll('#timeline-selected-emotion-vectors [data-emotion-vector-index]').forEach((input) => {
            input.addEventListener('input', () => {
                this.updateTimelineSelectedEmotionVectorSliderSummary?.(panel, input);
            });
        });
    }
};
