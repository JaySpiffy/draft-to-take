// Script Canvas selected-clip emotion and editor persistence helpers.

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
    ensureTimelineState,
    getTimelineSegmentActionNoun,
    getTimelineSegmentMediaKind,
    getTimelineSegmentMediaLabel,
} from './timelineEditorShared.js';

IndexTTSApp.prototype.getScriptCanvasTimelineEmotionOptionsHtml = function(selectedMode = 'from_speaker') {
    const descriptor = this.getDialogueEngineControlCopy?.() || { label: 'IndexTTS2', capabilities: ['emotion_reference', 'emotion_text', 'emotion_vectors'] };
    const modes = [['from_speaker', 'Use voice default']];
    if (descriptor.capabilities.includes('emotion_reference')) modes.push(['from_reference', 'Use emotion reference']);
    if (descriptor.capabilities.includes('emotion_text')) modes.push(['from_text', 'Text direction']);
    if (descriptor.capabilities.includes('emotion_vectors')) modes.push(['from_vectors', descriptor.usesTranslatedVectors ? 'Emotion sliders (translated)' : 'Manual emotion sliders']);
    if (!modes.some(([value]) => value === selectedMode)) {
        modes.push([selectedMode, `${selectedMode === 'from_reference' ? 'Emotion reference' : 'Saved direction'} (unsupported by ${descriptor.label})`, true]);
    }
    return modes.map(([value, label, disabled = false]) => (
        `<option value="${value}"${value === selectedMode ? ' selected' : ''}${disabled ? ' disabled' : ''}>${this.escapeHtml(label)}</option>`
    )).join('');
};

IndexTTSApp.prototype.getScriptCanvasTimelineEmotionVectorRows = function(vector = []) {
    const normalizedVector = normalizeScriptCanvasEmotionVector(vector);
    const total = getScriptCanvasEmotionVectorSum(normalizedVector);
    const totalLabel = total.toFixed(2).replace(/\.?0+$/, '');
    const maxLabel = SCRIPT_CANVAS_EMOTION_VECTOR_MAX_SUM.toFixed(1);
    const sliderRows = SCRIPT_CANVAS_EMOTION_VECTOR_CONTROLS.map(({ label, index }) => {
        const value = clampScriptCanvasEmotionVectorValue(normalizedVector[index]);
        const formattedValue = formatScriptCanvasEmotionVectorValue(value);
        return `
            <label class="script-canvas-emotion-slider">
                <span>${this.escapeHtml(label)}</span>
                <input
                    type="range"
                    min="0"
                    max="${SCRIPT_CANVAS_EMOTION_VECTOR_MAX_VALUE}"
                    step="0.05"
                    value="${formattedValue}"
                    data-emotion-vector-index="${index}"
                    aria-label="${this.escapeHtml(label)} emotion amount"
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
            <span>${this.escapeHtml(descriptor.vectorTitle)}</span>
            <strong data-emotion-vector-total class="${total > SCRIPT_CANVAS_EMOTION_VECTOR_MAX_SUM ? 'is-over-limit' : ''}">
                ${totalLabel}/${maxLabel}
            </strong>
            <small>${this.escapeHtml(descriptor.vectorHelp)}</small>
            <small data-emotion-vector-message ${total >= SCRIPT_CANVAS_EMOTION_VECTOR_MAX_SUM ? '' : 'hidden'}>
                Budget maxed. Lower one emotion before raising another.
            </small>
        </div>
        ${sliderRows}
    `;
};

IndexTTSApp.prototype.collectScriptCanvasTimelineEmotionVectors = function() {
    const vector = Array(8).fill(0);
    document.querySelectorAll('#script-canvas-selected-emotion-vectors [data-emotion-vector-index]').forEach((input) => {
        const index = Number(input.dataset.emotionVectorIndex);
        if (Number.isInteger(index) && index >= 0 && index < vector.length) {
            vector[index] = clampScriptCanvasEmotionVectorValue(input.value);
        }
    });
    return vector;
};

IndexTTSApp.prototype.enforceScriptCanvasEmotionVectorBudget = function(panel, activeInput = null) {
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
            vector[inputIndex] = clampScriptCanvasEmotionVectorValue(input.value);
        }
    });

    const requestedValue = clampScriptCanvasEmotionVectorValue(activeInput.value);
    const cappedValue = clampScriptCanvasEmotionVectorValueForBudget(vector, index, requestedValue);
    const capped = cappedValue < requestedValue - 0.0001;
    if (capped) {
        activeInput.value = formatScriptCanvasEmotionVectorValue(cappedValue);
    }
    return capped;
};

IndexTTSApp.prototype.updateScriptCanvasEmotionVectorSliderSummary = function(root = document, activeInput = null) {
    const panel = root.querySelector?.('#script-canvas-selected-emotion-vectors') || document.getElementById('script-canvas-selected-emotion-vectors');
    if (!panel) {
        return;
    }

    const capped = this.enforceScriptCanvasEmotionVectorBudget?.(panel, activeInput) || false;
    const vector = Array(8).fill(0);
    panel.querySelectorAll('[data-emotion-vector-index]').forEach((input) => {
        const index = Number(input.dataset.emotionVectorIndex);
        if (Number.isInteger(index) && index >= 0 && index < vector.length) {
            vector[index] = clampScriptCanvasEmotionVectorValue(input.value);
        }
        const valueLabel = input.closest('.script-canvas-emotion-slider')?.querySelector('strong');
        if (valueLabel) {
            valueLabel.textContent = formatScriptCanvasEmotionVectorValue(input.value);
        }
    });

    const total = getScriptCanvasEmotionVectorSum(vector);
    const totalLabel = panel.querySelector('[data-emotion-vector-total]');
    if (totalLabel) {
        totalLabel.textContent = `${total.toFixed(2).replace(/\.?0+$/, '')}/${SCRIPT_CANVAS_EMOTION_VECTOR_MAX_SUM.toFixed(1)}`;
        totalLabel.classList.toggle('is-over-limit', total > SCRIPT_CANVAS_EMOTION_VECTOR_MAX_SUM);
    }
    const message = panel.querySelector('[data-emotion-vector-message]');
    if (message) {
        const maxed = total >= SCRIPT_CANVAS_EMOTION_VECTOR_MAX_SUM - 0.0001;
        message.hidden = !(capped || maxed);
        message.textContent = capped
            ? 'Emotion budget maxed or this emotion hit 0.5. Lower another emotion before raising this one.'
            : 'Budget maxed. Lower one emotion before raising another.';
    }
};

IndexTTSApp.prototype.syncScriptCanvasSelectedEmotionEditor = function(root = document) {
    const mode = document.getElementById('script-canvas-selected-emotion-mode')?.value || 'from_speaker';
    const promptField = document.getElementById('script-canvas-selected-emotion-text-field');
    const promptInput = document.getElementById('script-canvas-selected-emotion-text');
    const referenceField = document.getElementById('script-canvas-selected-emotion-reference-field');
    const referenceInput = document.getElementById('script-canvas-selected-emotion-reference');
    const vectorPanel = root.querySelector?.('#script-canvas-selected-emotion-vectors') || document.getElementById('script-canvas-selected-emotion-vectors');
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

IndexTTSApp.prototype.getScriptCanvasEditorLineBlocks = function(editorValue = '') {
    const blocks = [];
    const lines = String(editorValue || '').split(/\r?\n/);
    let activeBlock = null;

    lines.forEach((rawLine, index) => {
        const speakerMatch = String(rawLine || '').trim().match(/^([^:\n]{1,80}):\s*(.*)$/);
        if (speakerMatch) {
            activeBlock = {
                startIndex: index,
                endIndex: index,
                speakerLabel: speakerMatch[1].trim(),
                text: String(speakerMatch[2] || '').replace(/\s+/g, ' ').trim(),
            };
            blocks.push(activeBlock);
            return;
        }

        if (activeBlock && String(rawLine || '').trim()) {
            activeBlock.endIndex = index;
            activeBlock.text = `${activeBlock.text} ${String(rawLine || '').trim()}`.replace(/\s+/g, ' ').trim();
        }
    });

    return { lines, blocks };
};

function normalizeScriptCanvasEditorDialogueForMatch(value = '') {
    return stripScriptCanvasSoundMarkers(String(value || '')).replace(/\s+/g, ' ').trim();
}

function preserveScriptCanvasSoundMarkers(previousText = '', nextText = '') {
    const markers = String(previousText || '').match(getScriptCanvasSoundMarkerPattern()) || [];
    if (!markers.length) {
        return nextText;
    }
    const cleanedNext = String(nextText || '').trim();
    return `${cleanedNext} ${markers.join(' ')}`.replace(/\s+/g, ' ').trim();
}

IndexTTSApp.prototype.syncScriptCanvasEditorLineFromTimelineSegment = function(track, previousText, nextText, segment = null) {
    const editor = document.getElementById('script-canvas-editor');
    if (!editor || !track || !nextText || previousText === nextText) {
        return;
    }

    const speakerLabel = track.track_name || this.getTimelineSpeakerDisplayName?.(track.speaker_filename) || track.speaker_filename || '';
    if (!speakerLabel) {
        return;
    }

    const previousNormalized = normalizeScriptCanvasEditorDialogueForMatch(previousText);
    const { lines, blocks } = this.getScriptCanvasEditorLineBlocks?.(editor.value || '') || { lines: [], blocks: [] };
    const normalizedSpeaker = this.normalizeScriptCanvasSpeakerKey?.(speakerLabel) || speakerLabel.toLowerCase();
    const source = this.getScriptCanvasSegmentSource?.(segment);
    const sourceIndex = Number.isInteger(source?.lineIndex) && source.lineIndex >= 0
        ? source.lineIndex
        : null;
    const hasStableSource = Boolean(source?.lineId) || Number.isInteger(sourceIndex);
    const blockMatchesSelectedSegment = (block) => {
        if (!block) {
            return false;
        }
        const blockSpeaker = this.normalizeScriptCanvasSpeakerKey?.(block.speakerLabel) || block.speakerLabel.toLowerCase();
        return blockSpeaker === normalizedSpeaker
            && normalizeScriptCanvasEditorDialogueForMatch(block.text || '') === previousNormalized;
    };
    const indexedBlock = Number.isInteger(sourceIndex) && sourceIndex >= 0
        ? blocks[sourceIndex]
        : null;
    let targetBlock = null;
    if (blockMatchesSelectedSegment(indexedBlock)) {
        targetBlock = indexedBlock;
    } else if (!hasStableSource) {
        targetBlock = blocks.find(blockMatchesSelectedSegment);
    }

    if (!targetBlock) {
        this.showNotification?.(
            'Timeline Needs Rebuild',
            'The selected timeline clip no longer matches a single editor line. Use Place Active Scene to rebuild before syncing this edit.',
            'warning',
        );
        return;
    }

    const nextLines = [
        ...lines.slice(0, targetBlock.startIndex),
        `${targetBlock.speakerLabel || speakerLabel}: ${preserveScriptCanvasSoundMarkers(targetBlock.text, nextText)}`,
        ...lines.slice(targetBlock.endIndex + 1),
    ];

    editor.value = nextLines.join('\n');
    this.syncActiveScriptCanvasChapterContent({ render: true, scheduleTimelineSync: false });
    this.scheduleDraftSessionPersist?.();
};

IndexTTSApp.prototype.saveScriptCanvasSelectedTimelineSegment = async function({ regenerate = false } = {}) {
    ensureTimelineState(this);
    const track = this.findTimelineTrack?.(this.timelineState.selectedTimelineTrackId);
    const segment = this.findTimelineSegment?.(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
    if (!this.timelineState.currentTimelineProjectId || !track || !segment) {
        this.showNotification('Warning', 'Select a timeline clip first', 'warning');
        return;
    }

    const mediaKind = getTimelineSegmentMediaKind(track, segment);
    const isDialogueSegment = mediaKind === 'dialogue';
    const actionNoun = getTimelineSegmentActionNoun(mediaKind).toLowerCase();
    if (this.isTimelineTrackLocked?.(track.track_id)) {
        this.showNotification('Timeline Track Locked', 'Unlock this lane before editing or regenerating its clips.', 'warning');
        return;
    }
    const text = (document.getElementById('script-canvas-selected-line-text')?.value || '').trim();
    let startTime = this.snapTimelineValue
        ? this.snapTimelineValue(document.getElementById('script-canvas-selected-start-time')?.value || segment.start_time || 0)
        : Math.max(0, safeScriptCanvasNumber(document.getElementById('script-canvas-selected-start-time')?.value, segment.start_time || 0));
    const duration = Math.max(0.1, safeScriptCanvasNumber(document.getElementById('script-canvas-selected-duration')?.value, segment.duration || 2));
    const spacingContext = this.getTimelineSelectedSegmentSpacingContext?.(track.track_id, segment.segment_id) || null;
    const pauseBeforeInput = document.getElementById('script-canvas-selected-pause-before');
    const pauseAfterInput = document.getElementById('script-canvas-selected-pause-after');
    const requestedPauseBefore = pauseBeforeInput
        ? Math.max(0, safeScriptCanvasNumber(pauseBeforeInput.value, spacingContext?.gapBefore || 0))
        : null;
    const requestedPauseAfter = pauseAfterInput && spacingContext?.next
        ? Math.max(0, safeScriptCanvasNumber(pauseAfterInput.value, spacingContext.gapAfter || 0))
        : null;
    if (requestedPauseBefore !== null && spacingContext) {
        const anchoredStartTime = this.snapTimelineValue
            ? this.snapTimelineValue(spacingContext.previousEndTime + requestedPauseBefore)
            : Math.max(0, Math.round((spacingContext.previousEndTime + requestedPauseBefore) * 100) / 100);
        if (Math.abs(anchoredStartTime - startTime) > 0.004) {
            startTime = anchoredStartTime;
        }
    }
    const volume = Math.max(0, Math.min(2, safeScriptCanvasNumber(
        document.getElementById('script-canvas-selected-volume')?.value,
        safeScriptCanvasNumber(segment.volume, 1) * 100,
    ) / 100));
    const effectivePerformance = isDialogueSegment
        ? this.resolveTimelinePerformanceDirectionClient?.(this.timelineState.currentTimelineProject, segment)
        : null;
    const emotionMode = isDialogueSegment
        ? (document.getElementById('script-canvas-selected-emotion-mode')?.value || effectivePerformance?.emotion_control_method || 'from_speaker')
        : (segment.emotion_control_method || 'from_speaker');
    const emotionText = isDialogueSegment
        ? (document.getElementById('script-canvas-selected-emotion-text')?.value || '').trim()
        : (segment.emotion_text || '');
    const emotionReferenceFilename = isDialogueSegment && emotionMode === 'from_reference'
        ? String(document.getElementById('script-canvas-selected-emotion-reference')?.value || '').trim()
        : '';
    const emotionWeight = isDialogueSegment
        ? Math.max(0, Math.min(2, safeScriptCanvasNumber(document.getElementById('script-canvas-selected-emotion-weight')?.value, effectivePerformance?.emotion_weight ?? segment.emotion_weight ?? 1)))
        : safeScriptCanvasNumber(segment.emotion_weight, 1);
    const emotionVectors = isDialogueSegment && emotionMode === 'from_vectors'
        ? this.collectScriptCanvasTimelineEmotionVectors()
        : normalizeScriptCanvasEmotionVector(effectivePerformance?.emotion_vectors || segment.emotion_vectors || []);
    const performanceSelection = isDialogueSegment
        ? this.collectTimelinePerformanceDirection?.({
            prefix: 'script-canvas-selected',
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
    if (isDialogueSegment && emotionMode === 'from_vectors' && !isScriptCanvasEmotionVectorSumValid(emotionVectors)) {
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
        || (emotionMode === 'from_vectors' && JSON.stringify(emotionVectors) !== JSON.stringify(normalizeScriptCanvasEmotionVector(effectivePerformance?.emotion_vectors || segment.emotion_vectors || [])))
        || emotionWeight !== safeScriptCanvasNumber(effectivePerformance?.emotion_weight, segment.emotion_weight ?? 1)
    );
    const performanceEngineChanged = Boolean(performanceSelection && (
        safeScriptCanvasNumber(performanceSelection.direction.delivery_rate, 1) !== safeScriptCanvasNumber(effectivePerformance?.delivery_rate, 1)
        || (emotionMode === 'from_text' && (
            String(performanceSelection.direction.delivery_notes || '') !== String(effectivePerformance?.delivery_notes || '')
            || JSON.stringify(performanceSelection.direction.emphasis_phrases || []) !== JSON.stringify(effectivePerformance?.emphasis_phrases || [])
        ))
    ));
    const resetAudio = regenerate || textChanged || emotionChanged || performanceEngineChanged;
    const previousSoundFilenames = !isDialogueSegment
        ? [segment.asset_filename, segment.audio_filename].filter(Boolean)
        : [];
    const soundGenerationToken = regenerate && !isDialogueSegment
        ? `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
        : '';
    const snapTimelineValue = (value) => (
        this.snapTimelineValue
            ? this.snapTimelineValue(value)
            : Math.max(0, Math.round(safeScriptCanvasNumber(value, 0) * 100) / 100)
    );
    const pauseAfterDelta = requestedPauseAfter !== null && spacingContext?.next
        ? snapTimelineValue(startTime + duration + requestedPauseAfter) - spacingContext.next.startTime
        : 0;
    const pauseAfterChanged = Math.abs(pauseAfterDelta) > 0.004;
    const operationId = 'script-canvas-selected-clip-operation';
    const projectId = this.timelineState.currentTimelineProjectId;
    const operationDetail = isDialogueSegment
        ? `Direction: ${performanceSelection?.scope || 'line'} at ${Math.round(safeScriptCanvasNumber(performanceSelection?.direction?.delivery_rate, 1) * 100)}% pace. Emotion mode: ${emotionMode}${emotionMode === 'from_text' && emotionText ? ` (${emotionText})` : ''}.`
        : `${mediaKind.toUpperCase()} prompt will be ${regenerate ? 'rendered again' : 'saved'}.`;

    const historyEntry = this.captureTimelineHistory?.(regenerate ? `Regenerate selected ${actionNoun}` : `Edit selected ${actionNoun}`);
    try {
        this.setScriptCanvasBusyState?.(true, regenerate ? 'regenerate-selected' : 'save-selected');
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
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();

        if (
            safeScriptCanvasNumber(segment.start_time, 0) !== startTime
            || safeScriptCanvasNumber(segment.duration, 2) !== duration
        ) {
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
            locked: resetAudio ? false : Boolean(segment.locked),
        };
        if (isDialogueSegment && performanceSelection?.scope === 'line') {
            const manualEmotionDict = buildScriptCanvasEmotionDict(null, emotionVectors);
            const emotionMetadata = emotionMode === 'from_vectors'
                ? buildScriptCanvasEmotionSegmentMetadata({
                    emotionVectors,
                    emotionLabel: getScriptCanvasDominantEmotionLabel(manualEmotionDict, emotionVectors),
                    autoDetected: false,
                    source: 'manual',
                }, 1)
                : {
                    script_canvas_emotion_source: null,
                    script_canvas_emotion_label: null,
                    script_canvas_emotion_auto_detected: null,
                };
            Object.assign(propertiesPayload, {
                emotion_control_method: emotionMode,
                emotion_reference_filename: emotionMode === 'from_reference' ? emotionReferenceFilename : null,
                emotion_text: emotionMode === 'from_text' ? (emotionText || 'calm') : null,
                emotion_vectors: emotionMode === 'from_vectors' ? emotionVectors : [],
                emotion_weight: emotionWeight,
                performance_direction: performanceSelection.direction,
                ...emotionMetadata,
            });
        } else if (!isDialogueSegment) {
            Object.assign(propertiesPayload, {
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

        if (textChanged && isDialogueSegment) {
            this.syncScriptCanvasEditorLineFromTimelineSegment(track, segment.text || '', text, segment);
        }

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
            this.renderScriptCanvasTimelineSummary?.();
            this.renderTimelineProject?.();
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
        this.timelineState.timelineExportDirty = true;
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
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
        console.error('Failed to update Script Canvas line:', error);
        await this.loadTimelineProject?.(this.timelineState.currentTimelineProjectId);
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
        this.setScriptCanvasBusyState?.(false);
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
    }
};
