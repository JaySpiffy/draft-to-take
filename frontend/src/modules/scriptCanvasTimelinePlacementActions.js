// Script Canvas timeline placement and emotion application actions.

import {
    SCRIPT_CANVAS_AUTO_DETECTED_EMOTION_WEIGHT,
    analyzeScriptCanvasLineQuality,
    buildScriptCanvasEmotionSegmentMetadata,
    createScriptCanvasCollectionId,
    getScriptCanvasEmotionWeightForEntry,
    hasScriptCanvasTimelineEmotionVectors,
    normalizeScriptCanvasEmotionVector,
    normalizeScriptCanvasLineMatchText,
    normalizeScriptCanvasSoundMarkerDuration,
    normalizeScriptCanvasSoundMarkerKind,
    normalizeScriptCanvasSoundMarkerPrompt,
    safeScriptCanvasNumber,
    summarizeScriptCanvasLineQuality,
} from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';
import { ensureTimelineState } from './timelineEditorShared.js';

const SCRIPT_CANVAS_QWEN_EMOTION_WEIGHT = SCRIPT_CANVAS_AUTO_DETECTED_EMOTION_WEIGHT;

function isScriptCanvasDialogueTimelineEntry(entry = {}) {
    const segmentType = String(
        entry.segment?.segment_type
        || entry.track?.track_type
        || 'dialogue',
    ).toLowerCase();
    return segmentType === 'dialogue';
}

const getScriptCanvasTimelineAssetCategoryForKind = (kind) => {
    const normalizedKind = normalizeScriptCanvasSoundMarkerKind(kind);
    if (normalizedKind === 'music' || normalizedKind === 'ambience') {
        return normalizedKind;
    }
    return 'sfx';
};

const getScriptCanvasTimelineTrackTypeForAssetKind = (kind) => (
    getScriptCanvasTimelineAssetCategoryForKind(kind) === 'music' ? 'music' : 'sfx'
);

const getScriptCanvasTimelineAssetTrackNameForKind = (kind) => {
    const normalizedKind = normalizeScriptCanvasSoundMarkerKind(kind);
    if (normalizedKind === 'music') {
        return 'Music';
    }
    if (normalizedKind === 'ambience') {
        return 'Ambience';
    }
    return 'SFX';
};

IndexTTSApp.prototype.ensureScriptCanvasTimelineAssetTrack = async function(projectId, trackIdsByKind, markerKind = 'sfx') {
    const kind = normalizeScriptCanvasSoundMarkerKind(markerKind);
    if (trackIdsByKind.has(kind)) {
        return trackIdsByKind.get(kind);
    }
    const assetCategory = getScriptCanvasTimelineAssetCategoryForKind(kind);
    const trackType = getScriptCanvasTimelineTrackTypeForAssetKind(kind);

    const trackResponse = await this.apiRequest(`/timeline/${projectId}/tracks`, {
        method: 'POST',
        body: JSON.stringify({
            track_name: getScriptCanvasTimelineAssetTrackNameForKind(kind),
            track_type: trackType,
        }),
    });
    const trackId = trackResponse.track.track_id;
    trackIdsByKind.set(kind, trackId);
    return trackId;
};

IndexTTSApp.prototype.estimateScriptCanvasTimelineSceneDuration = function(lines = [], fallbackGapSeconds = 0) {
    const safeLines = Array.isArray(lines) ? lines : [];
    return safeLines.reduce((total, line, index) => {
        const duration = Math.max(
            0.2,
            this.estimateScriptCanvasLineDuration?.(line?.text || '') || safeScriptCanvasNumber(line?.duration, 1.5),
        );
        const gapSeconds = index < safeLines.length - 1
            ? (this.getScriptCanvasGeneratedLineGapSeconds?.(
                line,
                safeLines[index + 1] || null,
                fallbackGapSeconds,
            ) ?? fallbackGapSeconds)
            : 0;
        return total + duration + Math.max(0, safeScriptCanvasNumber(gapSeconds, 0));
    }, 0);
};

IndexTTSApp.prototype.addScriptCanvasSoundMarkerTimelineSegments = async function(options = {}) {
    const markers = Array.isArray(options.markers) ? options.markers : [];
    if (!markers.length || !options.projectId || !options.trackIdsByKind) {
        return [];
    }

    const lineStartTime = safeScriptCanvasNumber(options.lineStartTime, 0);
    const lineDuration = Math.max(0.2, safeScriptCanvasNumber(options.lineDuration, 1.5));
    const sceneStartTime = safeScriptCanvasNumber(options.sceneStartTime, lineStartTime);
    const sceneDuration = Math.max(lineDuration, safeScriptCanvasNumber(options.sceneDuration, lineDuration));
    const addedSegments = [];

    for (const [markerIndex, marker] of markers.entries()) {
        const kind = normalizeScriptCanvasSoundMarkerKind(marker?.kind);
        const assetCategory = getScriptCanvasTimelineAssetCategoryForKind(kind);
        const trackType = getScriptCanvasTimelineTrackTypeForAssetKind(kind);
        const prompt = normalizeScriptCanvasSoundMarkerPrompt(marker?.prompt);
        if (!prompt) {
            continue;
        }
        const markerDuration = normalizeScriptCanvasSoundMarkerDuration(
            marker?.duration,
            kind === 'ambience' ? null : kind === 'music' ? 12 : 1.5,
            kind,
        );
        const duration = kind === 'ambience'
            ? Math.max(0.2, markerDuration ?? sceneDuration)
            : markerDuration;
        const trackId = await this.ensureScriptCanvasTimelineAssetTrack(options.projectId, options.trackIdsByKind, kind);
        const cueOffset = lineDuration * ((markerIndex + 1) / (markers.length + 1));
        const rawStart = kind === 'ambience'
            ? sceneStartTime
            : lineStartTime + Math.max(0, cueOffset - Math.min(duration * 0.25, 0.45));
        const snappedStart = this.snapTimelineValue ? this.snapTimelineValue(rawStart) : Math.round(rawStart * 100) / 100;
        const response = await this.apiRequest(`/timeline/${options.projectId}/tracks/${trackId}/segments`, {
            method: 'POST',
            body: JSON.stringify({
                track_id: trackId,
                text: prompt,
                start_time: snappedStart,
                duration,
                segment_type: trackType,
                asset_category: assetCategory,
                sfx_prompt: prompt,
                take_index: null,
                script_canvas_chapter_id: options.chapterId || '',
                script_canvas_scene_id: options.sceneId || '',
                script_canvas_line_id: options.lineId || '',
                script_canvas_chapter_title: options.chapterTitle || '',
                script_canvas_scene_title: options.sceneTitle || '',
                script_canvas_chapter_index: options.chapterIndex ?? null,
                script_canvas_scene_index: options.sceneIndex ?? null,
                script_canvas_line_index: options.lineIndex ?? null,
                script_canvas_marker_index: markerIndex,
                script_canvas_marker_char_index: marker?.index ?? null,
                script_canvas_marker_word_index: marker?.wordIndex ?? null,
                script_canvas_marker_anchor_text: marker?.anchorText || '',
                script_canvas_marker_kind: kind,
                script_canvas_marker_duration_mode: marker?.durationMode || (kind === 'ambience' && markerDuration === null ? 'scene' : 'fixed'),
            }),
        });
        addedSegments.push({
            trackId,
            segmentId: response.segment.segment_id,
            marker,
            startTime: Number(response.segment.start_time || snappedStart),
            duration: Number(response.segment.duration || duration),
        });
    }

    return addedSegments;
};

IndexTTSApp.prototype.applyScriptCanvasDetectedEmotionsToTimeline = async function(
    projectId,
    parsedLines = [],
    detectedEntries = [],
    options = {},
) {
    ensureTimelineState(this);
    if (!projectId) {
        return {
            matchedCount: 0,
            updatedCount: 0,
            skippedCount: 0,
            preservedCount: 0,
            resetAudioCount: 0,
        };
    }

    if (this.timelineState.currentTimelineProjectId !== projectId) {
        await this.loadTimelineProject(projectId);
    }

    const orderedSegments = this.getScriptCanvasOrderedTimelineEntries(this.timelineState.currentTimelineProject, {
        chapterId: options.chapterId,
        sceneId: options.sceneId,
    }).filter(isScriptCanvasDialogueTimelineEntry);

    const entriesByLineId = new Map();
    const entriesByLineIndex = new Map();
    orderedSegments.forEach((entry, fallbackIndex) => {
        const source = this.getScriptCanvasSegmentSource?.(entry.segment);
        const lineId = String(source?.lineId || '').trim();
        const lineIndex = Number.isInteger(source?.lineIndex) ? source.lineIndex : fallbackIndex;
        if (lineId && !entriesByLineId.has(lineId)) {
            entriesByLineId.set(lineId, entry);
        }
        if (Number.isInteger(lineIndex) && lineIndex >= 0 && !entriesByLineIndex.has(lineIndex)) {
            entriesByLineIndex.set(lineIndex, entry);
        }
    });

    const usedSegmentIds = new Set();
    const totalItems = parsedLines.length;
    let matchedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let preservedCount = 0;
    let resetAudioCount = 0;
    const qwenEmotionWeight = SCRIPT_CANVAS_QWEN_EMOTION_WEIGHT;
    const preserveExistingTimelineVectors = options.forceOverwriteTimelineVectors !== true;
    const replaceAutoDetectedTimelineVectors = options.replaceAutoDetectedTimelineVectors === true;

    for (let index = 0; index < totalItems; index += 1) {
        const line = parsedLines[index];
        const detectedEntry = detectedEntries[index];
        const expectedLineId = this.getScriptCanvasLineSourceId?.(options.sceneId || '', index) || '';
        const timelineEntry = (
            (expectedLineId && entriesByLineId.get(expectedLineId))
            || entriesByLineIndex.get(index)
            || orderedSegments[index]
            || null
        );

        if (!line || !detectedEntry || !timelineEntry) {
            if (timelineEntry?.segment?.segment_id) {
                usedSegmentIds.add(timelineEntry.segment.segment_id);
            }
            if (line || timelineEntry) {
                skippedCount += 1;
            }
            continue;
        }

        if (usedSegmentIds.has(timelineEntry.segment?.segment_id)) {
            skippedCount += 1;
            continue;
        }
        usedSegmentIds.add(timelineEntry.segment.segment_id);

        const trackLabel = timelineEntry.track.track_name
            || this.getTimelineSpeakerDisplayName?.(timelineEntry.track.speaker_filename)
            || timelineEntry.track.speaker_filename
            || '';
        const normalizedLineText = normalizeScriptCanvasLineMatchText(line.text);
        const speakerMatches = this.normalizeScriptCanvasSpeakerKey(trackLabel) === this.normalizeScriptCanvasSpeakerKey(line.speakerLabel);
        const textMatches = normalizeScriptCanvasLineMatchText(detectedEntry.text) === normalizedLineText
            && normalizeScriptCanvasLineMatchText(timelineEntry.segment.text) === normalizedLineText;

        if (!speakerMatches || !textMatches) {
            skippedCount += 1;
            continue;
        }

        matchedCount += 1;

        const nextVectors = normalizeScriptCanvasEmotionVector(detectedEntry.emotionVectors || []);
        const currentVectors = normalizeScriptCanvasEmotionVector(timelineEntry.segment.emotion_vectors || []);
        const hasCurrentVectors = hasScriptCanvasTimelineEmotionVectors(timelineEntry.segment);

        const currentVectorsAreAutoDetected = timelineEntry.segment.script_canvas_emotion_auto_detected === true
            || String(timelineEntry.segment.script_canvas_emotion_source || '').toLowerCase() === 'qwen';
        const shouldReplaceCurrentVectors = replaceAutoDetectedTimelineVectors && currentVectorsAreAutoDetected;
        if (preserveExistingTimelineVectors && hasCurrentVectors && !shouldReplaceCurrentVectors) {
            preservedCount += 1;
            continue;
        }

        const nextEmotionWeight = getScriptCanvasEmotionWeightForEntry(detectedEntry, qwenEmotionWeight);
        const emotionMetadata = buildScriptCanvasEmotionSegmentMetadata(detectedEntry, qwenEmotionWeight);
        const propertiesChanged = (timelineEntry.segment.emotion_control_method || 'from_speaker') !== 'from_vectors'
            || JSON.stringify(currentVectors) !== JSON.stringify(nextVectors)
            || safeScriptCanvasNumber(
                timelineEntry.segment.emotion_weight,
                nextEmotionWeight,
            ) !== nextEmotionWeight
            || Boolean(timelineEntry.segment.emotion_text);

        if (!propertiesChanged) {
            continue;
        }

        if (timelineEntry.segment.audio_filename) {
            resetAudioCount += 1;
        }

        await this.apiRequest(`/timeline/${projectId}/tracks/${timelineEntry.track.track_id}/segments/${timelineEntry.segment.segment_id}/properties`, {
            method: 'PUT',
            body: JSON.stringify({
                text: timelineEntry.segment.text || line.text,
                duration: safeScriptCanvasNumber(
                    timelineEntry.segment.duration,
                    this.estimateScriptCanvasLineDuration(line.text),
                ),
                emotion_control_method: 'from_vectors',
                emotion_text: null,
                emotion_vectors: nextVectors,
                emotion_weight: nextEmotionWeight,
                performance_direction: {
                    emotion_control_method: 'from_vectors',
                    emotion_weight: nextEmotionWeight,
                    emotion_vectors: nextVectors,
                    emotion_text: null,
                    source: 'qwen',
                    authoritative: false,
                },
                audio_filename: null,
                locked: false,
                ...emotionMetadata,
            }),
        });

        updatedCount += 1;
    }

    orderedSegments.forEach((entry) => {
        if (entry.segment?.segment_id && !usedSegmentIds.has(entry.segment.segment_id)) {
            skippedCount += 1;
        }
    });

    if (updatedCount) {
        await this.loadTimelineProject(projectId);
        this.timelineState.timelineExportDirty = true;
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
    }

    return {
        matchedCount,
        updatedCount,
        skippedCount,
        preservedCount,
        resetAudioCount,
    };
};

IndexTTSApp.prototype.detectScriptCanvasChapterEmotions = async function(options = {}) {
    const editor = document.getElementById('script-canvas-editor');
    if (!editor) {
        return;
    }

    const previousBusyActivity = this.scriptCanvasState.scriptCanvasBusyActivity || '';
    const restorePreviousBusyActivity = Boolean(options.preserveBusyState && this.scriptCanvasState.scriptCanvasBusy && previousBusyActivity);
    if (this.scriptCanvasState.scriptCanvasBusy && !options.preserveBusyState) {
        this.showNotification(
            'Already working',
            'Finish the current Script Canvas operation before starting another one.',
            'info',
        );
        return;
    }
    if (!options.preserveBusyState) {
        this.setScriptCanvasBusyState(true, 'detect-emotions');
    }

    try {
        this.syncActiveScriptCanvasChapterContent({ render: true });
        if (this.scriptCanvasState.scriptCanvasTimelineSyncTimer) {
            window.clearTimeout(this.scriptCanvasState.scriptCanvasTimelineSyncTimer);
            this.scriptCanvasState.scriptCanvasTimelineSyncTimer = null;
        }
        await this.flushScriptCanvasTimelineSync?.();
        let activeChapter = this.getSelectedScriptCanvasChapter();
        let activeScene = this.getSelectedScriptCanvasScene(activeChapter);
        if (!activeScene && (editor.value || '').trim()) {
            this.scriptCanvasState.scriptCanvasChapters = [{
                id: createScriptCanvasCollectionId('script-chapter'),
                title: 'Chapter 1',
                scenes: [{
                    id: createScriptCanvasCollectionId('script-scene'),
                    title: 'Scene 1',
                    content: editor.value || '',
                    autoDetectedEmotionWeight: this.getScriptCanvasAutoDetectedEmotionWeightDefault(),
                    timelineProjectId: null,
                    detectedEmotions: [],
                    timelineSyncState: null,
                }],
            }];
        this.scriptCanvasState.selectedScriptCanvasChapterId = this.scriptCanvasState.scriptCanvasChapters[0].id;
        this.scriptCanvasState.selectedScriptCanvasSceneId = this.scriptCanvasState.scriptCanvasChapters[0].scenes[0].id;
        this.syncScriptCanvasStructureTitleInputs?.({
            chapter: this.scriptCanvasState.scriptCanvasChapters[0],
            scene: this.scriptCanvasState.scriptCanvasChapters[0].scenes[0],
        });
        this.renderScriptCanvasChapterList?.();
        activeChapter = this.getSelectedScriptCanvasChapter();
        activeScene = this.getSelectedScriptCanvasScene(activeChapter);
    }

    const autoRebuildResult = await this.rebuildScriptCanvasTimelineIfSafeForAutomation?.({
        reason: 'emotion detection',
    });
    if (autoRebuildResult?.blocked) {
        return;
    }
    if (autoRebuildResult?.rebuilt) {
        activeChapter = this.getSelectedScriptCanvasChapter();
        activeScene = this.getSelectedScriptCanvasScene(activeChapter);
    }

    const pacingNormalization = this.normalizeScriptCanvasEditorForPacing(editor);
    const parsedLines = pacingNormalization.parsedLines;
    if (!parsedLines.length) {
        this.showNotification('Warning', 'Write lines in Speaker: text format before detecting emotions.', 'warning');
        return;
    }

        this.showOperationStatus?.(
            'script-canvas-emotion-detection-operation',
            'Detecting active scene emotions',
            `Qwen is detecting emotion vectors for ${parsedLines.length} line${parsedLines.length === 1 ? '' : 's'}.`,
            { progress: 12 },
        );
        this.showNotification(
            'Analyzing',
            `Qwen is detecting emotion vectors for ${parsedLines.length} line${parsedLines.length === 1 ? '' : 's'} in the active scene.`,
            'info',
        );

        const emotionResults = await this.detectEmotionsForScript(parsedLines);
        this.showOperationStatus?.(
            'script-canvas-emotion-detection-operation',
            'Saving emotion vectors',
            'Matching detected vectors back to Script Canvas lines and linked timeline clips.',
            { progress: 72 },
        );
        const detectedEntries = parsedLines
            .map((line, index) => this.normalizeScriptCanvasEmotionDetectionResult(emotionResults[index], line))
            .filter(Boolean);

        if (!detectedEntries.length) {
            throw new Error('Emotion detection did not return any usable vectors.');
        }

        const storedEntries = activeChapter?.id
            ? this.setScriptCanvasChapterDetectedEmotions(activeChapter.id, detectedEntries, { persist: false })
            : this.normalizeScriptCanvasDetectedEmotionEntries(detectedEntries);
        const chapterForMatching = activeChapter
            ? {
                ...activeChapter,
                scenes: (activeChapter.scenes || []).map((scene) => (
                    scene.id === activeScene?.id
                        ? {
                            ...scene,
                            detectedEmotions: storedEntries,
                        }
                        : scene
                )),
                selectedSceneId: activeScene?.id || activeChapter.selectedSceneId,
            }
            : { detectedEmotions: storedEntries };
        const matchedEntries = this.getScriptCanvasMatchedDetectedEmotionsForLines(parsedLines, chapterForMatching);
        const detectedCount = matchedEntries.filter(Boolean).length;
        const pacingSplitMessage = pacingNormalization.splitCount
            ? ` Split ${pacingNormalization.splitCount} long turn${pacingNormalization.splitCount === 1 ? '' : 's'} before detection so the vectors match breath-safe clips.`
            : '';

        let timelineResult = null;
        let timelineFallbackMessage = '';
        if (activeScene?.timelineProjectId) {
            try {
                timelineResult = await this.applyScriptCanvasDetectedEmotionsToTimeline(
                    activeScene.timelineProjectId,
                    parsedLines,
                    matchedEntries,
                    {
                        chapterId: activeChapter?.id || '',
                        sceneId: activeScene?.id || '',
                        onlyMissingTimelineVectors: Boolean(options.onlyMissingTimelineVectors),
                        replaceAutoDetectedTimelineVectors: !options.onlyMissingTimelineVectors,
                    },
                );
            } catch (timelineError) {
                console.error('Failed to apply detected emotions to the Script Canvas timeline:', timelineError);
                this.clearScriptCanvasTimelineReference(activeScene.timelineProjectId);
                timelineFallbackMessage = ' The linked timeline could not be refreshed, so the detected results were saved on the scene only.';
            }
        }

        this.scheduleDraftSessionPersist?.();

        if (!activeScene?.timelineProjectId || timelineFallbackMessage) {
            this.finishOperationStatus?.(
                'script-canvas-emotion-detection-operation',
                'Active scene emotions detected',
                `Saved emotion vectors for ${detectedCount || storedEntries.length} line${(detectedCount || storedEntries.length) === 1 ? '' : 's'}.`,
                { progress: 100 },
            );
            this.showNotification(
                'Success',
                    `Qwen detected emotion vectors for ${detectedCount || storedEntries.length} line${(detectedCount || storedEntries.length) === 1 ? '' : 's'}.${pacingSplitMessage} Place Active Scene will use them for the active scene.${timelineFallbackMessage}`,
                'success',
            );
            this.appendScriptCanvasChatMessage?.(
                'assistant',
                `Detected emotions for ${detectedCount || storedEntries.length} line${(detectedCount || storedEntries.length) === 1 ? '' : 's'}. Place the scene on the timeline next so those vectors can be attached to clips.`,
                [
                    { label: 'Place Active Scene', action: 'place-timeline' },
                    { label: 'Change Script', action: 'focus-prompt', prompt: 'Before placing the timeline, change this in the script: ' },
                ],
            );
            return;
        }

        if (timelineResult?.matchedCount) {
            const skippedMessage = timelineResult.skippedCount
                ? ` ${timelineResult.skippedCount} clip${timelineResult.skippedCount === 1 ? ' was' : 's were'} skipped because the timeline no longer matches the scene text.`
                : '';
            const preservedMessage = timelineResult.preservedCount
                ? ` ${timelineResult.preservedCount} clip${timelineResult.preservedCount === 1 ? ' already has' : 's already have'} emotion vectors and ${timelineResult.preservedCount === 1 ? 'was' : 'were'} left alone.`
                : '';
            const audioMessage = timelineResult.resetAudioCount
                ? ` ${timelineResult.resetAudioCount} clip${timelineResult.resetAudioCount === 1 ? '' : 's'} now need${timelineResult.resetAudioCount === 1 ? 's' : ''} regeneration.`
                : '';
            this.finishOperationStatus?.(
                'script-canvas-emotion-detection-operation',
                'Timeline emotions updated',
                `Updated ${timelineResult.updatedCount} timeline clip${timelineResult.updatedCount === 1 ? '' : 's'} with detected emotion vectors.`,
                { progress: 100 },
            );
            this.showNotification(
                'Success',
                `Qwen detected emotion vectors for ${detectedCount} line${detectedCount === 1 ? '' : 's'} and updated ${timelineResult.updatedCount} timeline clip${timelineResult.updatedCount === 1 ? '' : 's'}.${pacingSplitMessage}${skippedMessage}${preservedMessage}${audioMessage}`,
                'success',
            );
            this.appendScriptCanvasChatMessage?.(
                'assistant',
                `Emotions applied to ${timelineResult.updatedCount} timeline clip${timelineResult.updatedCount === 1 ? '' : 's'}.${preservedMessage} Generate audio when you are ready.`,
                [
                    { label: 'Generate Audio', action: 'generate-audio' },
                    { label: 'Open Timeline', action: 'open-timeline' },
                ],
            );
            return;
        }

        this.finishOperationStatus?.(
            'script-canvas-emotion-detection-operation',
            'Emotions detected',
            'The linked timeline no longer matches the active scene, so the vectors were saved on the scene.',
            { progress: 100 },
        );
        this.showNotification(
            'Success',
            `Qwen detected emotion vectors for ${detectedCount || storedEntries.length} line${(detectedCount || storedEntries.length) === 1 ? '' : 's'}.${pacingSplitMessage} The linked timeline was left unchanged because its clips no longer match the active scene text.`,
            'success',
        );
        this.appendScriptCanvasChatMessage?.(
            'assistant',
            `Detected emotions, but the linked timeline no longer matches the scene text. Place Active Scene again to rebuild matching clips.`,
            [
                { label: 'Place Active Scene', action: 'place-timeline' },
                { label: 'Open Timeline', action: 'open-timeline' },
            ],
        );
    } catch (error) {
        console.error('Failed to detect Script Canvas emotions:', error);
        this.finishOperationStatus?.(
            'script-canvas-emotion-detection-operation',
            'Emotion detection failed',
            error.message || 'Failed to detect emotions for the active scene',
            { type: 'error', durationMs: 7000 },
        );
        this.showNotification('Error', error.message || 'Failed to detect emotions for the active scene', 'error');
    } finally {
        if (restorePreviousBusyActivity) {
            this.setScriptCanvasBusyState(true, previousBusyActivity);
        } else {
            this.setScriptCanvasBusyState(false);
        }
    }
};

IndexTTSApp.prototype.detectScriptCanvasTimelineEmotions = async function(options = {}) {
    ensureTimelineState(this);
    let projectId = options.projectId || this.timelineState.currentTimelineProjectId;
    if (!projectId) {
        this.showNotification('Warning', 'Build or load a timeline before detecting timeline emotions.', 'warning');
        return;
    }

    const previousBusyActivity = this.scriptCanvasState.scriptCanvasBusyActivity || '';
    const restorePreviousBusyActivity = Boolean(options.preserveBusyState && this.scriptCanvasState.scriptCanvasBusy && previousBusyActivity);
    if (this.scriptCanvasState.scriptCanvasBusy && !options.preserveBusyState) {
        this.showNotification(
            'Already working',
            'Finish the current Script Canvas operation before starting another one.',
            'info',
        );
        return;
    }
    if (!options.preserveBusyState) {
        this.setScriptCanvasBusyState(true, 'detect-timeline-emotions');
    }

    try {
        this.syncActiveScriptCanvasChapterContent?.({ render: true });
        if (this.scriptCanvasState.scriptCanvasTimelineSyncTimer) {
            window.clearTimeout(this.scriptCanvasState.scriptCanvasTimelineSyncTimer);
            this.scriptCanvasState.scriptCanvasTimelineSyncTimer = null;
        }
        await this.flushScriptCanvasTimelineSync?.();
        const autoRebuildResult = await this.rebuildScriptCanvasTimelineIfSafeForAutomation?.({
            reason: 'emotion detection',
        });
        if (autoRebuildResult?.blocked) {
            return;
        }
        if (autoRebuildResult?.rebuilt) {
            projectId = options.projectId || this.timelineState.currentTimelineProjectId;
        }
        const originalChapterId = this.scriptCanvasState.selectedScriptCanvasChapterId;
        const originalSceneId = this.scriptCanvasState.selectedScriptCanvasSceneId;
        const entries = (this.getScriptCanvasFlatSceneEntries?.() || [])
            .filter((entry) => (
                String(entry.scene?.content || '').trim()
                && entry.scene?.timelineProjectId === projectId
            ));

        if (!entries.length) {
            this.showNotification('Warning', 'No Script Canvas scenes are linked to the loaded timeline yet.', 'warning');
            return;
        }

        const onlyMissingTimelineVectors = Boolean(options.onlyMissingTimelineVectors);
        this.showOperationStatus?.(
            'script-canvas-timeline-emotion-operation',
            onlyMissingTimelineVectors ? 'Preparing missing timeline emotions' : 'Detecting timeline emotions',
            onlyMissingTimelineVectors
                ? `Qwen is filling missing emotion vectors across ${entries.length} linked scene${entries.length === 1 ? '' : 's'}.`
                : `Qwen is detecting emotion vectors across ${entries.length} linked scene${entries.length === 1 ? '' : 's'}.`,
            { progress: 10 },
        );
        this.showNotification(
            onlyMissingTimelineVectors ? 'Preparing emotions' : 'Analyzing timeline',
            onlyMissingTimelineVectors
                ? `Qwen is filling missing emotion vectors for ${entries.length} linked scene${entries.length === 1 ? '' : 's'}. Existing vectors stay untouched.`
                : `Qwen is detecting emotion vectors for ${entries.length} linked scene${entries.length === 1 ? '' : 's'}.`,
            'info',
        );

        let detectedLineCount = 0;
        let updatedClipCount = 0;
        let preservedClipCount = 0;
        let skippedClipCount = 0;

        for (const [entryIndex, entry] of entries.entries()) {
            const parsedLines = this.parseScriptCanvasSpeakerLines(entry.scene?.content || '');
            if (!parsedLines.length) {
                continue;
            }

            this.showOperationStatus?.(
                'script-canvas-timeline-emotion-operation',
                onlyMissingTimelineVectors ? 'Preparing missing timeline emotions' : 'Detecting timeline emotions',
                `Checking ${entry.scene?.title || `scene ${entryIndex + 1}`} (${entryIndex + 1} of ${entries.length}).`,
                { progress: Math.min(90, 12 + Math.round((entryIndex / Math.max(1, entries.length)) * 72)) },
            );

            const qualityReport = analyzeScriptCanvasLineQuality({
                rawText: entry.scene?.content || '',
                parsedLines,
                sceneTitle: entry.scene?.title || '',
            });
            if (!qualityReport.ok) {
                throw new Error(summarizeScriptCanvasLineQuality(qualityReport) || 'Fix line-quality issues before detecting timeline emotions.');
            }

            this.scriptCanvasState.selectedScriptCanvasChapterId = entry.chapter.id;
            this.scriptCanvasState.selectedScriptCanvasSceneId = entry.scene.id;
            const emotionResults = await this.detectEmotionsForScript(parsedLines);
            const detectedEntries = parsedLines
                .map((line, index) => this.normalizeScriptCanvasEmotionDetectionResult(emotionResults[index], line))
                .filter(Boolean);
            if (!detectedEntries.length) {
                continue;
            }
            const storedEntries = this.setScriptCanvasChapterDetectedEmotions(entry.chapter.id, detectedEntries, { persist: false });
            const sceneForMatching = {
                ...entry.scene,
                detectedEmotions: storedEntries,
            };
            const matchedEntries = this.getScriptCanvasMatchedDetectedEmotionsForSceneLines(parsedLines, sceneForMatching);
            detectedLineCount += matchedEntries.filter(Boolean).length;
            const timelineResult = await this.applyScriptCanvasDetectedEmotionsToTimeline(
                projectId,
                parsedLines,
                matchedEntries,
                {
                    chapterId: entry.chapter.id,
                    sceneId: entry.scene.id,
                    onlyMissingTimelineVectors,
                    replaceAutoDetectedTimelineVectors: !onlyMissingTimelineVectors,
                },
            );
            updatedClipCount += timelineResult.updatedCount || 0;
            preservedClipCount += timelineResult.preservedCount || 0;
            skippedClipCount += timelineResult.skippedCount || 0;
        }

        this.scriptCanvasState.selectedScriptCanvasChapterId = this.scriptCanvasState.scriptCanvasChapters.some((chapter) => chapter.id === originalChapterId)
            ? originalChapterId
            : (this.scriptCanvasState.scriptCanvasChapters[0]?.id || null);
        const selectedChapter = this.getSelectedScriptCanvasChapter?.();
        this.scriptCanvasState.selectedScriptCanvasSceneId = selectedChapter?.scenes?.some((scene) => scene.id === originalSceneId)
            ? originalSceneId
            : (selectedChapter?.selectedSceneId || selectedChapter?.scenes?.[0]?.id || null);
        this.loadSelectedScriptCanvasChapterIntoEditor?.({ focusEditor: false });
        this.renderScriptCanvasChapterList?.();
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
        this.scheduleDraftSessionPersist?.();

        const preservedMessage = preservedClipCount
            ? ` ${preservedClipCount} clip${preservedClipCount === 1 ? '' : 's'} already had vectors and were left alone.`
            : '';
        const skippedMessage = skippedClipCount
            ? ` ${skippedClipCount} clip${skippedClipCount === 1 ? '' : 's'} did not match scene text.`
            : '';
        this.showNotification(
            'Success',
            `${onlyMissingTimelineVectors ? 'Missing timeline emotions filled' : 'Timeline emotions detected'} for ${detectedLineCount} line${detectedLineCount === 1 ? '' : 's'} and applied to ${updatedClipCount} clip${updatedClipCount === 1 ? '' : 's'}.${preservedMessage}${skippedMessage}`,
            'success',
        );
        this.finishOperationStatus?.(
            'script-canvas-timeline-emotion-operation',
            onlyMissingTimelineVectors ? 'Missing timeline emotions filled' : 'Timeline emotions detected',
            `${updatedClipCount} clip${updatedClipCount === 1 ? '' : 's'} updated.${preservedMessage}${skippedMessage}`,
            { progress: 100 },
        );
        this.appendScriptCanvasChatMessage?.(
            'assistant',
            `Timeline emotion pass complete: ${updatedClipCount} clip${updatedClipCount === 1 ? '' : 's'} updated.${preservedMessage}${skippedMessage}`,
            [
                { label: 'Generate Audio', action: 'generate-audio' },
                { label: 'Open Timeline', action: 'open-timeline' },
            ],
        );
    } catch (error) {
        console.error('Failed to detect Script Canvas timeline emotions:', error);
        this.finishOperationStatus?.(
            'script-canvas-timeline-emotion-operation',
            'Timeline emotion detection failed',
            error.message || 'Failed to detect timeline emotions',
            { type: 'error', durationMs: 7000 },
        );
        this.showNotification('Error', error.message || 'Failed to detect timeline emotions', 'error');
    } finally {
        if (restorePreviousBusyActivity) {
            this.setScriptCanvasBusyState(true, previousBusyActivity);
        } else {
            this.setScriptCanvasBusyState(false);
        }
    }
};

IndexTTSApp.prototype.buildScriptCanvasTimelineProjectName = function() {
    const activeChapter = this.getSelectedScriptCanvasChapter();
    const activeScene = this.getSelectedScriptCanvasScene(activeChapter);
    const title = document.getElementById('script-canvas-title')?.value?.trim()
        || activeScene?.title
        || activeChapter?.title
        || 'script-canvas-scene';
    const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 42) || 'script-canvas-scene';

    return `${slug}-${Date.now()}`;
};

IndexTTSApp.prototype.generateScriptCanvasTimelineFromCanvas = async function() {
    ensureTimelineState(this);
    const editor = document.getElementById('script-canvas-editor');
    if (!editor) {
        return;
    }

    if (this.scriptCanvasState.scriptCanvasTimelineSyncTimer) {
        window.clearTimeout(this.scriptCanvasState.scriptCanvasTimelineSyncTimer);
        this.scriptCanvasState.scriptCanvasTimelineSyncTimer = null;
    }
    this.scriptCanvasState.pendingScriptCanvasTimelineSync = null;

    this.syncActiveScriptCanvasChapterContent({ render: true });
    let activeChapter = this.getSelectedScriptCanvasChapter();
    let activeScene = this.getSelectedScriptCanvasScene(activeChapter);
        if (!activeScene && (editor.value || '').trim()) {
        this.scriptCanvasState.scriptCanvasChapters = [{
            id: createScriptCanvasCollectionId('script-chapter'),
            title: 'Chapter 1',
            scenes: [{
                id: createScriptCanvasCollectionId('script-scene'),
                title: 'Scene 1',
                content: editor.value || '',
                autoDetectedEmotionWeight: this.getScriptCanvasAutoDetectedEmotionWeightDefault(),
                timelineProjectId: null,
                detectedEmotions: [],
                timelineSyncState: null,
            }],
        }];
        this.scriptCanvasState.selectedScriptCanvasChapterId = this.scriptCanvasState.scriptCanvasChapters[0].id;
        this.scriptCanvasState.selectedScriptCanvasSceneId = this.scriptCanvasState.scriptCanvasChapters[0].scenes[0].id;
        this.syncScriptCanvasStructureTitleInputs?.({
            chapter: this.scriptCanvasState.scriptCanvasChapters[0],
            scene: this.scriptCanvasState.scriptCanvasChapters[0].scenes[0],
        });
        this.renderScriptCanvasChapterList?.();
        activeChapter = this.getSelectedScriptCanvasChapter();
        activeScene = this.getSelectedScriptCanvasScene(activeChapter);
    }
    const activeChapterId = activeChapter?.id || null;
    const activeSceneId = activeScene?.id || null;
    const previousTimelineProjectId = activeScene?.timelineProjectId || null;
    const pacingNormalization = this.normalizeScriptCanvasEditorForPacing(editor);
    const parsedLines = pacingNormalization.parsedLines;
    const pacingSplitCount = pacingNormalization.splitCount;
    const detectedEmotionsByLine = this.getScriptCanvasMatchedDetectedEmotionsForLines(parsedLines, activeChapter);
    const generationSettings = this.getScriptCanvasGenerationPresetSettings?.() || {};
    const voicePresetOverrideLabels = new Set();

    if (!parsedLines.length) {
        this.showNotification('Warning', 'Write lines in Speaker: text format before placing them on the timeline.', 'warning');
        return;
    }

    const qualityReport = analyzeScriptCanvasLineQuality({
        rawText: editor.value || '',
        parsedLines,
        sceneTitle: activeScene?.title || 'Active scene',
    });
    if (!qualityReport.ok) {
        const issueSummary = summarizeScriptCanvasLineQuality(qualityReport);
        this.showNotification('Warning', issueSummary || 'Fix the line-quality issues before placing the active scene.', 'warning');
        this.appendScriptCanvasChatMessage?.(
            'assistant',
            `Line-quality check stopped active-scene placement: ${issueSummary}`,
            [
                { label: 'Change Script', action: 'focus-prompt', prompt: 'Fix these line-quality issues while preserving the scene: ' },
            ],
        );
        return;
    }
    if (qualityReport.warnings.length) {
        this.showNotification('Info', summarizeScriptCanvasLineQuality(qualityReport), 'info');
    }

    const resolvedLines = parsedLines.map((line) => ({
        ...line,
        voice: this.findScriptCanvasSpeakerByLabel(line.speakerLabel),
    }));
    const missingLabels = [...new Set(
        resolvedLines
            .filter((line) => !line.voice)
            .map((line) => line.speakerLabel),
    )];

    if (missingLabels.length) {
        this.promptScriptCanvasMissingVoiceAssignments?.({ roleLabels: missingLabels });
        return;
    }

    this.setScriptCanvasBusyState(true, 'place-timeline');
    this.clearActiveTimelineProjectState?.({ render: true });
    this.scriptCanvasState.scriptCanvasTimelineExpanded = true;
    this.applyScriptCanvasTimelineState?.();
    this.showNotification(
        'Placing',
        `Placing ${parsedLines.length} line${parsedLines.length === 1 ? '' : 's'} on the timeline for the active scene.`,
        'info',
    );

    try {
        const projectResponse = await this.apiRequest('/timeline/create', {
            method: 'POST',
            body: JSON.stringify({
                project_name: this.buildScriptCanvasTimelineProjectName(),
                description: 'Generated from Script Canvas.',
                production_language: 'en',
                dialogue_engine_selection: this.getEffectiveDialogueEngineSelection?.()
                    || { provider_id: 'indextts2' },
                pronunciation_entries: this.getProjectPronunciationEntriesForSave?.() || [],
            }),
        });

        const projectId = projectResponse.project.project_id;
        const tracksBySpeaker = new Map();
        const soundTracksByKind = new Map();
        const soundTrackEndTimes = new Map();
        const createdSegments = [];
        let createdSoundCueCount = 0;
        const generatedGapSeconds = this.getScriptCanvasGeneratedTimelineGapSeconds?.() ?? 0;
        const sceneStartTime = 0;
        const sceneDuration = Math.max(
            0.2,
            this.estimateScriptCanvasTimelineSceneDuration?.(resolvedLines, generatedGapSeconds) || 0,
        );
        let startTime = 0;

        let detectedEmotionCount = 0;

        for (let index = 0; index < resolvedLines.length; index += 1) {
            const line = resolvedLines[index];
            const detectedEmotion = line.detectedEmotion || detectedEmotionsByLine[index] || null;
            const trackKey = line.voice.filename;
            if (!tracksBySpeaker.has(trackKey)) {
                const trackResponse = await this.apiRequest(`/timeline/${projectId}/tracks`, {
                    method: 'POST',
                    body: JSON.stringify({
                        track_name: line.speakerLabel,
                        speaker_filename: line.voice.filename,
                    }),
                });
                tracksBySpeaker.set(trackKey, trackResponse.track.track_id);
            }

            const trackId = tracksBySpeaker.get(trackKey);
            const duration = this.estimateScriptCanvasLineDuration(line.text);
            const lineGenerationSettings = this.getScriptCanvasGenerationPresetSettingsForVoice?.(line.voice.filename)
                || generationSettings;
            const emotionMetadata = buildScriptCanvasEmotionSegmentMetadata(
                detectedEmotion,
                SCRIPT_CANVAS_QWEN_EMOTION_WEIGHT,
            );
            if (lineGenerationSettings.voice_preset_override) {
                voicePresetOverrideLabels.add(`${line.speakerLabel}: ${lineGenerationSettings.generation_preset}`);
            }
            const segmentResponse = await this.apiRequest(`/timeline/${projectId}/tracks/${trackId}/segments`, {
                method: 'POST',
                body: JSON.stringify({
                    track_id: trackId,
                    text: line.text,
                    start_time: this.snapTimelineValue ? this.snapTimelineValue(startTime) : Math.round(startTime * 100) / 100,
                    duration,
                    emotion_control_method: detectedEmotion ? 'from_vectors' : 'from_speaker',
                    emotion_reference_filename: null,
                    emotion_weight: detectedEmotion
                        ? getScriptCanvasEmotionWeightForEntry(detectedEmotion, SCRIPT_CANVAS_QWEN_EMOTION_WEIGHT)
                        : safeScriptCanvasNumber(lineGenerationSettings.emotion_weight, 1),
                    emotion_vectors: detectedEmotion ? normalizeScriptCanvasEmotionVector(detectedEmotion.emotionVectors || []) : [],
                    emotion_text: null,
                    ...emotionMetadata,
                    performance_direction: {
                        emotion_control_method: detectedEmotion ? 'from_vectors' : 'from_speaker',
                        emotion_weight: detectedEmotion
                            ? getScriptCanvasEmotionWeightForEntry(detectedEmotion, SCRIPT_CANVAS_QWEN_EMOTION_WEIGHT)
                            : safeScriptCanvasNumber(lineGenerationSettings.emotion_weight, 1),
                        emotion_vectors: detectedEmotion ? normalizeScriptCanvasEmotionVector(detectedEmotion.emotionVectors || []) : [],
                        emotion_text: null,
                        source: detectedEmotion ? 'qwen' : 'default',
                        authoritative: false,
                    },
                    use_random_sampling: Boolean(lineGenerationSettings.use_random_sampling),
                    do_sample: lineGenerationSettings.do_sample !== false,
                    top_p: safeScriptCanvasNumber(lineGenerationSettings.top_p, 0.8),
                    top_k: Math.max(0, Math.round(safeScriptCanvasNumber(lineGenerationSettings.top_k, 30))),
                    temperature: safeScriptCanvasNumber(lineGenerationSettings.temperature, 0.8),
                    length_penalty: safeScriptCanvasNumber(lineGenerationSettings.length_penalty, 0),
                    num_beams: Math.max(1, Math.round(safeScriptCanvasNumber(lineGenerationSettings.num_beams, 3))),
                    repetition_penalty: safeScriptCanvasNumber(lineGenerationSettings.repetition_penalty, 10),
                    max_mel_tokens: Math.max(100, Math.round(safeScriptCanvasNumber(lineGenerationSettings.max_mel_tokens, 1500))),
                    max_text_tokens_per_segment: Math.max(1, Math.round(safeScriptCanvasNumber(lineGenerationSettings.max_text_tokens_per_segment, 120))),
                    script_canvas_chapter_id: activeChapterId,
                    script_canvas_scene_id: activeSceneId,
                    script_canvas_line_id: this.getScriptCanvasLineSourceId?.(activeSceneId, index) || `${activeSceneId || 'scene'}:line:${index}`,
                    script_canvas_chapter_title: activeChapter?.title || '',
                    script_canvas_scene_title: activeScene?.title || '',
                    script_canvas_chapter_index: Math.max(0, this.normalizeScriptCanvasChapters().findIndex((chapter) => chapter.id === activeChapterId)),
                    script_canvas_scene_index: Math.max(0, (activeChapter?.scenes || []).findIndex((scene) => scene.id === activeSceneId)),
                    script_canvas_line_index: index,
                }),
            });

            if (detectedEmotion) {
                detectedEmotionCount += 1;
            }

            createdSegments.push({
                trackId,
                segmentId: segmentResponse.segment.segment_id,
                speakerLabel: line.speakerLabel,
                text: line.text,
                startTime: Number(segmentResponse.segment.start_time || 0),
                duration: Number(segmentResponse.segment.duration || duration),
            });
            const soundSegments = await this.addScriptCanvasSoundMarkerTimelineSegments?.({
                projectId,
                trackIdsByKind: soundTracksByKind,
                trackEndTimes: soundTrackEndTimes,
                markers: line.soundMarkers,
                lineStartTime: startTime,
                lineDuration: duration,
                sceneStartTime,
                sceneDuration,
                chapterId: activeChapterId,
                sceneId: activeSceneId,
                lineId: this.getScriptCanvasLineSourceId?.(activeSceneId, index) || `${activeSceneId || 'scene'}:line:${index}`,
                chapterTitle: activeChapter?.title || '',
                sceneTitle: activeScene?.title || '',
                chapterIndex: Math.max(0, this.normalizeScriptCanvasChapters().findIndex((chapter) => chapter.id === activeChapterId)),
                sceneIndex: Math.max(0, (activeChapter?.scenes || []).findIndex((scene) => scene.id === activeSceneId)),
                lineIndex: index,
            }) || [];
            createdSoundCueCount += soundSegments.length;
            const lineGapSeconds = this.getScriptCanvasGeneratedLineGapSeconds?.(
                line,
                resolvedLines[index + 1] || null,
                generatedGapSeconds,
            ) ?? generatedGapSeconds;
            const nextStartTime = startTime + duration + lineGapSeconds;
            startTime = this.ceilTimelineValue
                ? this.ceilTimelineValue(nextStartTime)
                : Math.ceil(nextStartTime * 100) / 100;
        }

        await this.loadTimelineProjects?.();
        await this.loadTimelineProject(projectId);
        if (activeChapterId && activeSceneId) {
            this.setScriptCanvasSceneTimelineProjectId?.(activeChapterId, activeSceneId, projectId, { persist: false });
            this.setScriptCanvasChapterTimelineSyncState?.(activeChapterId, null);
        }

        if (createdSegments.length) {
            this.timelineState.selectedTimelineTrackId = createdSegments[0].trackId;
            this.timelineState.selectedTimelineSegmentId = createdSegments[0].segmentId;
        }

        this.scriptCanvasState.scriptCanvasTimelineExpanded = true;
        this.applyScriptCanvasTimelineState?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
        this.revealScriptCanvasTimeline({ behavior: 'smooth', block: 'start' });
        this.timelineState.timelineExportDirty = true;
        this.scheduleDraftSessionPersist?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
        this.revealScriptCanvasTimeline({ behavior: 'smooth', block: 'start' });
        const voicePresetOverrideNote = voicePresetOverrideLabels.size
            ? ` Voice preset override used for ${Array.from(voicePresetOverrideLabels).join(', ')}.`
            : '';
        const pacingSplitNote = pacingSplitCount
            ? ` Split ${pacingSplitCount} long turn${pacingSplitCount === 1 ? '' : 's'} into breath-safe clips.`
            : '';
        const soundCueNote = createdSoundCueCount
            ? ` Added ${createdSoundCueCount} approved sound cue placeholder${createdSoundCueCount === 1 ? '' : 's'} from script markers.`
            : '';
        this.showNotification(
            'Success',
            detectedEmotionCount
                ? `Placed ${createdSegments.length} line${createdSegments.length === 1 ? '' : 's'} on the timeline. Qwen emotion vectors were applied to ${detectedEmotionCount} clip${detectedEmotionCount === 1 ? '' : 's'}.${pacingSplitNote}${soundCueNote}${voicePresetOverrideNote} Generate Audio when you are ready.`
                : `Placed ${createdSegments.length} line${createdSegments.length === 1 ? '' : 's'} on the timeline.${pacingSplitNote}${soundCueNote}${voicePresetOverrideNote} Generate Audio when you are ready.`,
            'success',
        );
        this.appendScriptCanvasChatMessage?.(
            'assistant',
            detectedEmotionCount
                ? `Timeline placed with ${createdSegments.length} dialogue clip${createdSegments.length === 1 ? '' : 's'}, ${detectedEmotionCount} Qwen emotion vector${detectedEmotionCount === 1 ? '' : 's'}, and ${createdSoundCueCount} sound cue${createdSoundCueCount === 1 ? '' : 's'}.`
                : `Timeline placed with ${createdSegments.length} dialogue clip${createdSegments.length === 1 ? '' : 's'} and ${createdSoundCueCount} sound cue${createdSoundCueCount === 1 ? '' : 's'}. Use Detect Active Scene Emotions next if you want Qwen to set IndexTTS2 delivery before audio generation.`,
            [
                { label: 'Detect Active Scene Emotions', action: 'detect-emotions' },
                { label: 'Generate Audio', action: 'generate-audio' },
                { label: 'Open SFX Studio', action: 'open-sfx-studio' },
                { label: 'Open Timeline', action: 'open-timeline' },
            ],
        );
    } catch (error) {
        console.error('Failed to place Script Canvas lines on the timeline:', error);
        if (activeChapterId && previousTimelineProjectId) {
            this.syncScriptCanvasTimelineForActiveChapter?.().catch((restoreError) => {
                console.error('Failed to restore Script Canvas timeline after placement error:', restoreError);
            });
        }
        this.showNotification('Error', error.message || 'Failed to place Script Canvas lines on the timeline', 'error');
    } finally {
        this.setScriptCanvasBusyState(false);
    }
};
