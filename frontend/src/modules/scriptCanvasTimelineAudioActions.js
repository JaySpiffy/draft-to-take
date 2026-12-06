// Script Canvas timeline audio generation, judging, and retry actions.

import {
    normalizeScriptCanvasEmotionVector,
    safeScriptCanvasNumber,
} from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';
import { ensureTimelineState } from './timelineEditorShared.js';

const hasScriptCanvasEmotionVectors = (segment) => {
    const vectors = normalizeScriptCanvasEmotionVector(segment?.emotion_vectors || []);
    const vectorSum = vectors.reduce((sum, value) => sum + Math.abs(value), 0);
    return (segment?.emotion_control_method || '') === 'from_vectors'
        && vectors.length === 8
        && vectorSum > 0;
};

const getScriptCanvasTimelineSegmentType = (track, segment) => {
    const rawType = String(segment?.segment_type || track?.track_type || 'dialogue').toLowerCase();
    if (rawType === 'ambience') {
        return 'sfx';
    }
    return rawType === 'sfx' || rawType === 'music' ? rawType : 'dialogue';
};

const getScriptCanvasTimelineSoundCategory = (track, segment) => {
    const assetCategory = String(segment?.asset_category || '').toLowerCase();
    const markerKind = String(segment?.script_canvas_marker_kind || '').toLowerCase();
    if (assetCategory === 'music' || assetCategory === 'ambience' || assetCategory === 'sfx') {
        return assetCategory;
    }
    if (markerKind === 'ambience' || markerKind === 'ambient' || markerKind === 'background' || markerKind === 'bg') {
        return 'ambience';
    }
    return getScriptCanvasTimelineSegmentType(track, segment) === 'music' ? 'music' : 'sfx';
};

const isScriptCanvasTimelineSoundSegment = (track, segment) => (
    getScriptCanvasTimelineSegmentType(track, segment) !== 'dialogue'
);

const isScriptCanvasTimelineLoopableBed = (soundSegment = {}) => {
    const segment = soundSegment?.segment || soundSegment || {};
    const markerKind = String(segment?.script_canvas_marker_kind || '').toLowerCase();
    const assetCategory = getScriptCanvasTimelineSoundCategory(null, segment);
    const trackLabel = String(soundSegment?.speakerLabel || soundSegment?.trackName || '').toLowerCase();
    const segmentType = getScriptCanvasTimelineSegmentType(null, segment);
    return segmentType === 'music'
        || assetCategory === 'ambience'
        || markerKind === 'ambience'
        || trackLabel.includes('ambience')
        || trackLabel.includes('ambient')
        || trackLabel.includes('background');
};

const getScriptCanvasSoundGenerationDuration = (soundSegment, category) => {
    const segment = soundSegment?.segment || {};
    const requestedDuration = Math.max(
        0.2,
        Number(segment.duration || soundSegment?.duration || (category === 'music' ? 12 : 1.5)),
    );
    if (category === 'music') {
        return Math.min(30, requestedDuration);
    }
    if (isScriptCanvasTimelineLoopableBed(soundSegment)) {
        return Math.min(12, requestedDuration);
    }
    return Math.min(30, requestedDuration);
};

const buildScriptCanvasSoundOutputName = (segment, category, index, generationToken = '') => {
    const freshToken = String(generationToken || segment?.script_canvas_sound_generation_token || '').trim();
    const seed = [
        'script',
        category || 'sfx',
        segment?.script_canvas_scene_id || 'scene',
        segment?.script_canvas_line_index ?? index,
        segment?.segment_id || index,
        freshToken,
    ].filter(Boolean).join('_');
    const slug = seed
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 80);
    return slug || `script_${category || 'sfx'}_${index + 1}`;
};

const collectScriptCanvasExcludedSoundFilenames = (item = {}) => {
    const segment = item.segment || {};
    return [
        item.previousAssetFilename,
        item.previousAudioFilename,
        ...(Array.isArray(item.previousAssetFilenames) ? item.previousAssetFilenames : []),
        segment.previous_asset_filename,
        segment.previous_audio_filename,
        ...(Array.isArray(segment.previous_asset_filenames) ? segment.previous_asset_filenames : []),
    ]
        .filter(Boolean)
        .map((filename) => String(filename).trim())
        .filter(Boolean);
};

const SCRIPT_CANVAS_SOUND_STATE_KEYS = ['sfxAssets', 'ambienceAssets', 'musicAssets', 'sfxTakes', 'sfxStatus'];

const defineScriptCanvasSoundStateAliases = (app) => {
    if (!app || !app.sfxState || typeof app.sfxState !== 'object') {
        return;
    }
    if (typeof app.defineStateAliases === 'function') {
        app.defineStateAliases('sfxState', SCRIPT_CANVAS_SOUND_STATE_KEYS);
        return;
    }
    SCRIPT_CANVAS_SOUND_STATE_KEYS.forEach((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(app, key);
        if (descriptor?.get && descriptor?.set) {
            return;
        }
        if (Object.prototype.hasOwnProperty.call(app, key)) {
            app.sfxState[key] = app[key];
        }
        Object.defineProperty(app, key, {
            configurable: true,
            enumerable: true,
            get() {
                return this.sfxState?.[key];
            },
            set(value) {
                if (!this.sfxState || typeof this.sfxState !== 'object') {
                    this.sfxState = {};
                }
                this.sfxState[key] = value;
            },
        });
    });
};

const ensureScriptCanvasSoundState = (app) => {
    if (!app) {
        return {};
    }
    if (!app.sfxState || typeof app.sfxState !== 'object') {
        app.sfxState = {};
    }
    SCRIPT_CANVAS_SOUND_STATE_KEYS.forEach((key) => {
        if (typeof app.sfxState[key] !== 'undefined') {
            return;
        }
        if (Object.prototype.hasOwnProperty.call(app, key)) {
            app.sfxState[key] = app[key];
            return;
        }
        app.sfxState[key] = key === 'sfxStatus' ? null : [];
    });
    defineScriptCanvasSoundStateAliases(app);
    return app.sfxState;
};

const getScriptCanvasSoundAssetList = (app, category = '') => {
    const sfxState = ensureScriptCanvasSoundState(app);
    const assets = [
        ...(Array.isArray(sfxState.sfxAssets) ? sfxState.sfxAssets : []),
        ...(Array.isArray(sfxState.ambienceAssets) ? sfxState.ambienceAssets : []),
        ...(Array.isArray(sfxState.musicAssets) ? sfxState.musicAssets : []),
        ...(Array.isArray(sfxState.sfxTakes) ? sfxState.sfxTakes : []),
    ];
    const normalizedCategory = String(category || '').toLowerCase();
    if (!normalizedCategory) {
        return assets;
    }
    return assets.filter((asset) => String(asset?.category || '').toLowerCase() === normalizedCategory);
};

const getScriptCanvasSoundResponseAssets = (response) => {
    if (Array.isArray(response?.assets)) {
        return response.assets;
    }
    if (Array.isArray(response?.details?.assets)) {
        return response.details.assets;
    }
    return [];
};

const getScriptCanvasSoundBatchSize = (category) => (
    String(category || '').toLowerCase() === 'music' ? 4 : String(category || '').toLowerCase() === 'ambience' ? 12 : 24
);

const buildScriptCanvasSoundBatches = (batchItems = []) => {
    const buckets = {
        sfx: [],
        ambience: [],
        music: [],
    };
    batchItems.forEach((item) => {
        const rawCategory = String(item?.payload?.category || 'sfx').toLowerCase();
        const category = rawCategory === 'music' || rawCategory === 'ambience' ? rawCategory : 'sfx';
        buckets[category].push(item);
    });

    return ['sfx', 'ambience', 'music'].flatMap((category) => {
        const chunkSize = getScriptCanvasSoundBatchSize(category);
        const categoryItems = buckets[category];
        const chunks = [];
        for (let index = 0; index < categoryItems.length; index += chunkSize) {
            chunks.push({
                category,
                items: categoryItems.slice(index, index + chunkSize),
            });
        }
        return chunks;
    });
};

const findScriptCanvasGeneratedSoundAsset = (app, item, responseAssets = [], usedFilenames = new Set()) => {
    const payload = item?.payload || {};
    const expectedName = String(payload.output_name || '').toLowerCase();
    const category = String(payload.category || 'sfx').toLowerCase();
    const expectedPrompt = String(payload.prompt || '').trim().toLowerCase();
    const excludedFilenames = new Set(
        collectScriptCanvasExcludedSoundFilenames(item?.soundSegment || item)
            .map((filename) => filename.toLowerCase()),
    );
    const candidates = [
        ...responseAssets,
        ...getScriptCanvasSoundAssetList(app, category),
    ].filter((asset) => {
        const filename = String(asset?.filename || '');
        const filenameKey = filename.toLowerCase();
        return filename
            && !usedFilenames.has(filename)
            && !usedFilenames.has(filenameKey)
            && !excludedFilenames.has(filenameKey)
            && String(asset?.category || category).toLowerCase() === category;
    });

    return candidates.find((asset) => {
        const filenameBase = String(asset.filename || '')
            .toLowerCase()
            .replace(/\.[a-z0-9]+$/, '');
        return expectedName
            && (
                filenameBase.startsWith(expectedName)
                || (filenameBase.length >= 32 && expectedName.startsWith(filenameBase))
            );
    }) || candidates.find((asset) => (
        expectedName && String(asset.output_name || '').toLowerCase() === expectedName
    )) || candidates.find((asset) => (
        expectedPrompt && String(asset.prompt || '').trim().toLowerCase() === expectedPrompt
    )) || null;
};

const collectScriptCanvasTimelineAudioSegments = (project) => {
    const orderedSegments = [];
    const missingDialogueSegments = [];
    const soundSegmentsNeedingAssets = [];
    const soundSegmentsNeedingAttachment = [];
    const vectorlessDialogueSegments = [];

    (project?.tracks || []).forEach((track) => {
        (track.segments || []).forEach((segment) => {
            const rawSegmentType = String(segment?.segment_type || track?.track_type || 'dialogue').toLowerCase();
            if (rawSegmentType === 'visual' || rawSegmentType === 'title' || rawSegmentType === 'caption') {
                return;
            }
            const segmentType = getScriptCanvasTimelineSegmentType(track, segment);
            const orderedSegment = {
                trackId: track.track_id,
                segmentId: segment.segment_id,
                speakerLabel: track.track_name || track.name || track.track_id,
                text: segment.text || '',
                startTime: Number(segment.start_time || 0),
                duration: Number(segment.duration || 0),
                segmentType,
                segment,
            };
            orderedSegments.push(orderedSegment);
            if (isScriptCanvasTimelineSoundSegment(track, segment)) {
                if (!segment.audio_filename && segment.asset_filename) {
                    soundSegmentsNeedingAttachment.push(orderedSegment);
                } else if (!segment.audio_filename) {
                    soundSegmentsNeedingAssets.push(orderedSegment);
                }
                return;
            }
            if (!segment.audio_filename) {
                missingDialogueSegments.push(orderedSegment);
            }
            if (!hasScriptCanvasEmotionVectors(segment)) {
                vectorlessDialogueSegments.push(orderedSegment);
            }
        });
    });

    orderedSegments.sort((left, right) => left.startTime - right.startTime);
    missingDialogueSegments.sort((left, right) => left.startTime - right.startTime);
    soundSegmentsNeedingAssets.sort((left, right) => left.startTime - right.startTime);
    soundSegmentsNeedingAttachment.sort((left, right) => left.startTime - right.startTime);
    vectorlessDialogueSegments.sort((left, right) => left.startTime - right.startTime);

    return {
        orderedSegments,
        missingDialogueSegments,
        soundSegmentsNeedingAssets,
        soundSegmentsNeedingAttachment,
        vectorlessDialogueSegments,
    };
};

const getScriptCanvasTimelineSceneKey = (segment = {}) => {
    const chapterId = String(segment?.script_canvas_chapter_id || '').trim();
    const sceneId = String(segment?.script_canvas_scene_id || '').trim();
    return chapterId && sceneId ? `${chapterId}::${sceneId}` : '';
};

const hasScriptCanvasTimelineSoundCues = (orderedSegments = []) => (
    orderedSegments.some((item) => item?.segment && isScriptCanvasTimelineSoundSegment(null, item.segment))
);

const buildScriptCanvasGenerationFailureNotice = (error, fallbackMessage = 'Failed to generate audio for the active Script Canvas timeline') => {
    const message = String(error?.message || error || '').trim();
    if (/cuda|out of memory|vram|memory/i.test(message)) {
        return {
            title: 'Audio generation ran out of GPU memory',
            message: 'Close other GPU apps, generate a shorter scene, or retry after restarting the Docker stack.',
            detail: message,
        };
    }
    if (/model|checkpoint|download|hugging ?face|hf_token|not found/i.test(message)) {
        return {
            title: 'Audio model is not ready',
            message: 'Draft to Take could not find or finish loading a required model. Check the model download status, then retry.',
            detail: message,
        };
    }
    if (/backend is starting|temporarily unavailable|failed to fetch|networkerror|502|503|504/i.test(message)) {
        return {
            title: 'Backend is still getting ready',
            message: 'The local backend did not answer the generation request yet. Wait for the status light to settle, then retry.',
            detail: message,
        };
    }
    if (/speaker|voice|reference|wav/i.test(message)) {
        return {
            title: 'Voice setup needs attention',
            message: 'One or more script roles may be missing an assigned prepared voice or usable reference clip. Open Voice Workbench before retrying.',
            detail: message,
        };
    }
    return {
        title: 'Timeline audio failed',
        message: message || fallbackMessage,
        detail: message ? '' : fallbackMessage,
    };
};

IndexTTSApp.prototype.attachScriptCanvasSoundAssetToTimelineSegment = async function(projectId, soundSegment, asset = null) {
    const segment = soundSegment?.segment || {};
    const category = getScriptCanvasTimelineSoundCategory(null, segment);
    const filename = asset?.filename || segment.asset_filename || segment.audio_filename || '';
    if (!filename) {
        throw new Error(`No generated ${category.toUpperCase()} asset was returned for "${segment.sfx_prompt || segment.text || 'sound cue'}".`);
    }
    const requestedDuration = Math.max(0.2, Number(segment.duration || soundSegment.duration || 1.5));
    const assetDuration = Number(asset?.duration || 0);
    const shouldPreserveTimelineDuration = isScriptCanvasTimelineLoopableBed(soundSegment)
        && assetDuration > 0
        && requestedDuration > assetDuration;

    await this.apiRequest(`/timeline/${projectId}/tracks/${soundSegment.trackId}/segments/${soundSegment.segmentId}/properties`, {
        method: 'PUT',
        body: JSON.stringify({
            text: segment.text || asset?.prompt || segment.sfx_prompt || filename,
            duration: shouldPreserveTimelineDuration
                ? requestedDuration
                : Number(assetDuration || requestedDuration),
            asset_filename: filename,
            asset_category: asset?.category || category,
            sfx_prompt: asset?.prompt || segment.sfx_prompt || segment.text || '',
            take_index: asset?.take_index ?? segment.take_index ?? null,
            script_canvas_marker_kind: segment.script_canvas_marker_kind || (category === 'ambience' ? 'ambience' : category),
            audio_filename: null,
        }),
    });

    const attachResponse = await this.apiRequest(`/timeline/${projectId}/tracks/${soundSegment.trackId}/segments/${soundSegment.segmentId}/generate`, {
        method: 'POST',
    });
    if (attachResponse?.segment) {
        this.replaceTimelineSegmentInCurrentProject?.(soundSegment.trackId, soundSegment.segmentId, attachResponse.segment);
    }
    return attachResponse?.segment || null;
};

IndexTTSApp.prototype.generateScriptCanvasTimelineSoundAssets = async function(projectId, soundSegments = []) {
    const candidates = Array.isArray(soundSegments) ? soundSegments : [];
    const attachmentsOnly = candidates.filter((item) => item?.segment?.asset_filename && !item?.forceFreshAsset);
    const needsGeneration = candidates.filter((item) => !item?.segment?.asset_filename || item?.forceFreshAsset);
    const batchItems = needsGeneration.map((item, index) => {
        const segment = item.segment || {};
        const category = getScriptCanvasTimelineSoundCategory(null, segment);
        const prompt = String(segment.sfx_prompt || segment.text || '').trim();
        if (!prompt) {
            return null;
        }
        return {
            soundSegment: item,
            payload: {
                prompt,
                category,
                duration: getScriptCanvasSoundGenerationDuration(item, category),
                take_count: 1,
                output_name: buildScriptCanvasSoundOutputName(segment, category, index, item.generationToken),
            },
        };
    }).filter(Boolean);

    let generatedCount = 0;
    let attachedCount = 0;
    let skippedCount = needsGeneration.length - batchItems.length;

    for (const soundSegment of attachmentsOnly) {
        await this.attachScriptCanvasSoundAssetToTimelineSegment(projectId, soundSegment);
        attachedCount += 1;
    }

    if (batchItems.length) {
        const soundBatches = buildScriptCanvasSoundBatches(batchItems);
        const usedFilenames = new Set();
        for (const [batchIndex, batch] of soundBatches.entries()) {
            const readableBatchLabel = batch.category === 'music'
                ? 'music bed'
                : batch.category === 'ambience'
                    ? 'ambience bed'
                    : 'SFX cue';
            this.showNotification?.(
                'Generating sound cues',
                `Generating ${batch.items.length} ${readableBatchLabel}${batch.items.length === 1 ? '' : 's'} (${batchIndex + 1}/${soundBatches.length}).`,
                'info',
            );
            const firstSegment = batch.items[0]?.soundSegment;
            if (firstSegment?.trackId && firstSegment?.segmentId) {
                this.setTimelineGenerationState?.({
                    projectId,
                    trackId: firstSegment.trackId,
                    segmentId: firstSegment.segmentId,
                    currentIndex: attachedCount + 1,
                    total: needsGeneration.length + attachmentsOnly.length,
                });
                this.renderScriptCanvasTimelineSummary?.();
                this.renderTimelineProject?.();
            }

            let response = null;
            try {
                response = await this.requestSfxAssetBatch?.({
                    items: batch.items.map((item) => item.payload),
                    keep_model_loaded: false,
                });
            } catch (batchError) {
                console.warn('Script Canvas sound cue batch response failed; checking generated asset library:', batchError);
                this.showNotification?.(
                    'Checking generated assets',
                    'The sound cue request did not return cleanly, so Draft to Take is checking the library for files that were still created.',
                    'warning',
                );
            }
            let assets = getScriptCanvasSoundResponseAssets(response);
            if (assets.length < batch.items.length) {
                const refreshedAssets = await this.loadSfxAssets?.({ suppressNotifications: true });
                if (Array.isArray(refreshedAssets)) {
                    assets = [...assets, ...refreshedAssets];
                }
            }
            for (const item of batch.items) {
                const asset = findScriptCanvasGeneratedSoundAsset(this, item, assets, usedFilenames);
                if (!asset?.filename) {
                    skippedCount += 1;
                    continue;
                }
                try {
                    await this.attachScriptCanvasSoundAssetToTimelineSegment(projectId, item.soundSegment, asset);
                    usedFilenames.add(asset.filename);
                    usedFilenames.add(String(asset.filename).toLowerCase());
                    generatedCount += 1;
                    attachedCount += 1;
                } catch (attachError) {
                    skippedCount += 1;
                    console.warn('Failed to attach Script Canvas sound asset:', attachError);
                }
            }
            const sfxState = ensureScriptCanvasSoundState(this);
            sfxState.sfxStatus = response?.status || sfxState.sfxStatus;
            await this.loadSfxAssets?.({ suppressNotifications: true });
            await this.loadTimelineProject?.(projectId);
            this.renderScriptCanvasTimelineSummary?.();
            this.renderTimelineProject?.();
        }
    }

    return {
        generatedCount,
        attachedCount,
        skippedCount,
    };
};

IndexTTSApp.prototype.alignScriptCanvasTimelineSoundCues = async function(projectId) {
    ensureTimelineState(this);
    if (!projectId) {
        return null;
    }
    return this.apiRequest(`/timeline/${projectId}/align-sound-cues`, {
        method: 'POST',
        body: JSON.stringify({
            use_whisper: true,
            fallback_to_ratio: true,
        }),
    });
};

IndexTTSApp.prototype.reconcileScriptCanvasSceneAmbienceDurations = async function(projectId) {
    ensureTimelineState(this);
    if (!projectId || !this.timelineState.currentTimelineProject) {
        return { updatedCount: 0 };
    }

    const sceneExtents = new Map();
    const ambienceSegments = [];
    (this.timelineState.currentTimelineProject.tracks || []).forEach((track) => {
        (track.segments || []).forEach((segment) => {
            const sceneKey = getScriptCanvasTimelineSceneKey(segment);
            if (!sceneKey) {
                return;
            }
            const isSound = isScriptCanvasTimelineSoundSegment(track, segment);
            const category = getScriptCanvasTimelineSoundCategory(track, segment);
            if (!isSound) {
                const start = safeScriptCanvasNumber(segment.start_time, 0);
                const end = start + Math.max(0.1, safeScriptCanvasNumber(segment.duration, 0));
                const existing = sceneExtents.get(sceneKey) || { start, end };
                sceneExtents.set(sceneKey, {
                    start: Math.min(existing.start, start),
                    end: Math.max(existing.end, end),
                });
                return;
            }
            const durationMode = String(segment.script_canvas_marker_duration_mode || '').toLowerCase();
            if (category === 'ambience' && (durationMode === 'scene' || !durationMode)) {
                ambienceSegments.push({ track, segment, sceneKey });
            }
        });
    });

    let updatedCount = 0;
    for (const item of ambienceSegments) {
        const extent = sceneExtents.get(item.sceneKey);
        if (!extent) {
            continue;
        }
        const start = safeScriptCanvasNumber(item.segment.start_time, extent.start);
        const duration = Math.max(0.2, safeScriptCanvasNumber(item.segment.duration, 0.2));
        const desiredDuration = Math.max(0.2, Math.round((extent.end - start) * 100) / 100);
        if (Math.abs(duration - desiredDuration) <= 0.05) {
            continue;
        }
        await this.apiRequest(`/timeline/${projectId}/tracks/${item.track.track_id}/segments/${item.segment.segment_id}`, {
            method: 'PUT',
            body: JSON.stringify({
                start_time: start,
                duration: desiredDuration,
            }),
        });
        updatedCount += 1;
    }

    if (updatedCount) {
        await this.loadTimelineProject?.(projectId);
    }
    return { updatedCount };
};

IndexTTSApp.prototype.generateScriptCanvasTimelineAudio = async function(options = {}) {
    ensureTimelineState(this);
    const operationId = 'script-canvas-timeline-audio-operation';
    const skipEmotionDetection = Boolean(options.skipEmotionDetection || options.generateWithoutEmotionVectors);
    if (this.scriptCanvasState.scriptCanvasBusy) {
        this.showNotification(
            'Already working',
            'Finish the current Script Canvas operation before starting audio generation.',
            'info',
        );
        return;
    }
    this.setScriptCanvasBusyState(true, skipEmotionDetection ? 'generate-neutral-audio' : 'generate-audio');

    try {
        this.syncActiveScriptCanvasChapterContent?.({ render: true });
        if (this.scriptCanvasState.scriptCanvasTimelineSyncTimer) {
            window.clearTimeout(this.scriptCanvasState.scriptCanvasTimelineSyncTimer);
            this.scriptCanvasState.scriptCanvasTimelineSyncTimer = null;
        }
        await this.flushScriptCanvasTimelineSync?.();

        let activeChapter = this.getSelectedScriptCanvasChapter();
        let activeScene = this.getSelectedScriptCanvasScene(activeChapter);
        let targetProjectId = activeScene?.timelineProjectId || this.timelineState.currentTimelineProjectId || null;

        if (!targetProjectId) {
            this.showNotification('Warning', 'Place the active scene on the timeline first.', 'warning');
            return;
        }

        if (this.promptScriptCanvasMissingVoiceAssignments?.()) {
            return;
        }

        const autoRebuildResult = await this.rebuildScriptCanvasTimelineIfSafeForAutomation?.({
            reason: 'audio generation',
        });
        if (autoRebuildResult?.blocked) {
            return;
        }
        if (autoRebuildResult?.rebuilt) {
            activeChapter = this.getSelectedScriptCanvasChapter();
            activeScene = this.getSelectedScriptCanvasScene(activeChapter);
            targetProjectId = activeScene?.timelineProjectId || this.timelineState.currentTimelineProjectId || null;
            if (!targetProjectId) {
                this.showNotification('Warning', 'Place the active scene on the timeline first.', 'warning');
                return;
            }
        }

        if (activeScene?.timelineProjectId) {
            await this.syncScriptCanvasTimelineForActiveChapter?.();
        } else if (this.timelineState.currentTimelineProjectId !== targetProjectId) {
            await this.loadTimelineProject?.(targetProjectId);
        }

        if (!this.timelineState.currentTimelineProjectId || !this.timelineState.currentTimelineProject) {
            throw new Error('Load or place a Script Canvas timeline before generating audio.');
        }

        let projectId = this.timelineState.currentTimelineProjectId;
        let {
            orderedSegments,
            missingDialogueSegments,
            soundSegmentsNeedingAssets,
            soundSegmentsNeedingAttachment,
            vectorlessDialogueSegments,
        } = collectScriptCanvasTimelineAudioSegments(this.timelineState.currentTimelineProject);

        if (!orderedSegments.length) {
            this.showNotification('Warning', 'Place lines on the timeline before generating audio.', 'warning');
            return;
        }

        let pendingSoundCount = soundSegmentsNeedingAssets.length + soundSegmentsNeedingAttachment.length;
        if (!missingDialogueSegments.length && !pendingSoundCount) {
            this.showNotification('Success', 'All placed clips already have audio.', 'success');
            return;
        }

        this.showOperationStatus?.(
            operationId,
            skipEmotionDetection ? 'Generating neutral timeline audio' : 'Generating timeline audio',
            skipEmotionDetection
                ? 'Checking placed clips before generating with speaker-reference delivery.'
                : 'Checking the placed clips before the audio pass starts.',
            { progress: 8 },
        );

        const missingDialogueEmotionSegments = missingDialogueSegments.filter((item) => (
            !hasScriptCanvasEmotionVectors(item.segment)
        ));
        if (!skipEmotionDetection && missingDialogueEmotionSegments.length) {
            const emotionWarning = `${missingDialogueEmotionSegments.length} dialogue clip${missingDialogueEmotionSegments.length === 1 ? ' needs' : 's need'} emotion direction. Run Detect Active Scene Emotions, or choose Generate Neutral Audio.`;
            if (this.finishOperationStatus) {
                this.finishOperationStatus(
                    operationId,
                    'Choose emotion direction first',
                    emotionWarning,
                    { type: 'warning', durationMs: 7000 },
                );
            } else {
                this.showNotification('Choose emotion direction first', emotionWarning, 'warning');
            }
            return;
        }

        if (skipEmotionDetection && missingDialogueEmotionSegments.length) {
            this.showNotification(
                'Generating neutral delivery',
                `${missingDialogueEmotionSegments.length} dialogue clip${missingDialogueEmotionSegments.length === 1 ? '' : 's'} will skip emotion vectors and use speaker-reference delivery.`,
                'info',
            );
        }

        pendingSoundCount = soundSegmentsNeedingAssets.length + soundSegmentsNeedingAttachment.length;
        this.showOperationStatus?.(
            operationId,
            skipEmotionDetection ? 'Generating neutral audio' : 'Generating',
            pendingSoundCount
                ? 'Generating dialogue first, then batching SFX, ambience, and music cues at the end.'
                : skipEmotionDetection
                    ? 'Generating missing dialogue with speaker-reference delivery. Emotion vectors will not block this pass.'
                    : 'Generating audio for the active Script Canvas timeline with applied emotion vectors.',
            { progress: 28 },
        );

        const shouldReflowAfterGeneration = missingDialogueSegments.length
            && missingDialogueSegments.length === orderedSegments.filter((item) => item.segmentType === 'dialogue').length;
        const timelineReflowNotice = shouldReflowAfterGeneration
            ? 'Clip spacing may look crowded until the real voice durations are known. Draft to Take will reflow the timeline after this pass.'
            : 'Draft to Take is rendering the missing clips and will refresh the timeline as each one finishes.';
        const generatedDialogueSegments = [...missingDialogueSegments];
        const generatedDialogueCount = missingDialogueSegments.length;
        const neutralDialogueCount = skipEmotionDetection
            ? missingDialogueSegments.filter((segment) => !hasScriptCanvasEmotionVectors(segment.segment)).length
            : 0;

        for (const [index, segment] of missingDialogueSegments.entries()) {
            this.timelineState.selectedTimelineTrackId = segment.trackId;
            this.timelineState.selectedTimelineSegmentId = segment.segmentId;
            this.setTimelineGenerationState?.({
                projectId,
                trackId: segment.trackId,
                segmentId: segment.segmentId,
                currentIndex: index + 1,
                total: missingDialogueSegments.length + pendingSoundCount,
                phaseLabel: 'Generating',
                detail: pendingSoundCount
                    ? `${timelineReflowNotice} Dialogue renders first; sound cues are generated after the voice pass.`
                    : timelineReflowNotice,
            });
            this.showOperationStatus?.(
                operationId,
                'Generating dialogue audio',
                `Rendering dialogue clip ${index + 1} of ${missingDialogueSegments.length}.`,
                {
                    progress: Math.min(78, Math.round(((index + 1) / Math.max(1, missingDialogueSegments.length + pendingSoundCount)) * 82)),
                    detail: segment.text,
                },
            );
            this.renderScriptCanvasTimelineSummary?.();
            this.renderTimelineProject?.();
            this.revealScriptCanvasTimeline({ behavior: index === 0 ? 'smooth' : 'auto', block: 'nearest' });
            this.revealTimelineSegmentInView?.(segment.trackId, segment.segmentId, {
                behavior: index === 0 ? 'smooth' : 'auto',
            });

            const response = await this.apiRequest(`/timeline/${projectId}/tracks/${segment.trackId}/segments/${segment.segmentId}/generate`, {
                method: 'POST',
            });
            if (response?.segment) {
                this.replaceTimelineSegmentInCurrentProject?.(segment.trackId, segment.segmentId, response.segment);
                await this.fetchScriptCanvasSegmentQualityReport?.(segment.trackId, segment.segmentId, {
                    projectId,
                    force: true,
                    silent: true,
                });
                this.renderScriptCanvasLinePreview?.();
                this.renderScriptCanvasTimelineSummary?.();
                this.renderTimelineProject?.();
            }
        }

        await this.loadTimelineProject(projectId);

        if (shouldReflowAfterGeneration) {
            this.showOperationStatus?.(
                operationId,
                'Reflowing generated timeline',
                'Updating clip positions from the real generated audio durations.',
                { progress: 82 },
            );
            orderedSegments.forEach((segment) => {
                const refreshedSegment = this.findTimelineSegment?.(segment.trackId, segment.segmentId);
                if (refreshedSegment) {
                    segment.duration = Number(refreshedSegment.duration || segment.duration || 0);
                    segment.startTime = Number(refreshedSegment.start_time || segment.startTime || 0);
                }
            });
            await this.reflowScriptCanvasGeneratedTimeline?.(
                projectId,
                orderedSegments,
                this.getScriptCanvasGeneratedTimelineGapSeconds?.() ?? 0,
            );
            await this.loadTimelineProject(projectId);
        }

        ({
            orderedSegments,
            missingDialogueSegments,
            soundSegmentsNeedingAssets,
            soundSegmentsNeedingAttachment,
            vectorlessDialogueSegments,
        } = collectScriptCanvasTimelineAudioSegments(this.timelineState.currentTimelineProject));
        pendingSoundCount = soundSegmentsNeedingAssets.length + soundSegmentsNeedingAttachment.length;

        if (pendingSoundCount) {
            this.showOperationStatus?.(
                operationId,
                'Preparing sound cues',
                missingDialogueSegments.length
                    ? 'Dialogue is rendered. Releasing the voice model before loading the sound-design model.'
                    : 'Releasing the voice model before loading the sound-design model.',
                { progress: 84 },
            );
            try {
                await this.unloadTtsRuntimeRequest?.();
            } catch (unloadError) {
                console.warn('Failed to unload TTS runtime before sound cue generation:', unloadError);
            }
        }

        let soundAlignmentResult = null;
        const shouldAlignSoundCues = pendingSoundCount > 0
            || (generatedDialogueCount > 0 && hasScriptCanvasTimelineSoundCues(orderedSegments));
        if (shouldAlignSoundCues) {
            this.showOperationStatus?.(
                operationId,
                'Aligning cues',
                'Checking generated dialogue with Whisper so sound markers land closer to the spoken words.',
                { progress: 88 },
            );
            try {
                soundAlignmentResult = await this.alignScriptCanvasTimelineSoundCues?.(projectId);
                await this.loadTimelineProject(projectId);
                ({
                    orderedSegments,
                    missingDialogueSegments,
                    soundSegmentsNeedingAssets,
                    soundSegmentsNeedingAttachment,
                    vectorlessDialogueSegments,
                } = collectScriptCanvasTimelineAudioSegments(this.timelineState.currentTimelineProject));
                pendingSoundCount = soundSegmentsNeedingAssets.length + soundSegmentsNeedingAttachment.length;
            } catch (alignmentError) {
                console.warn('Failed to align Script Canvas sound cues:', alignmentError);
                this.showNotification(
                    'Cue alignment skipped',
                    'Sound cues will still generate using the marker estimate because Whisper alignment could not complete.',
                    'warning',
                );
            }
        }

        const ambienceReconcileResult = await this.reconcileScriptCanvasSceneAmbienceDurations?.(projectId);
        if (ambienceReconcileResult?.updatedCount) {
            ({
                orderedSegments,
                missingDialogueSegments,
                soundSegmentsNeedingAssets,
                soundSegmentsNeedingAttachment,
                vectorlessDialogueSegments,
            } = collectScriptCanvasTimelineAudioSegments(this.timelineState.currentTimelineProject));
            pendingSoundCount = soundSegmentsNeedingAssets.length + soundSegmentsNeedingAttachment.length;
        }

        const soundResult = pendingSoundCount
            ? await this.generateScriptCanvasTimelineSoundAssets(projectId, [
                ...soundSegmentsNeedingAttachment,
                ...soundSegmentsNeedingAssets,
            ])
            : { generatedCount: 0, attachedCount: 0, skippedCount: 0 };

        if (pendingSoundCount) {
            await this.loadTimelineProject(projectId);
        }

        this.setTimelineGenerationState?.(null);

        if (generatedDialogueSegments.length) {
            const finalSegment = generatedDialogueSegments[generatedDialogueSegments.length - 1];
            this.timelineState.selectedTimelineTrackId = finalSegment.trackId;
            this.timelineState.selectedTimelineSegmentId = finalSegment.segmentId;
        } else if (orderedSegments.length) {
            this.timelineState.selectedTimelineTrackId = orderedSegments[0].trackId;
            this.timelineState.selectedTimelineSegmentId = orderedSegments[0].segmentId;
        }
        this.timelineState.timelineExportDirty = true;
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
        this.revealScriptCanvasTimeline({ behavior: 'smooth', block: 'start' });
        this.revealTimelineSegmentInView?.(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId, { behavior: 'smooth' });
        const successParts = [];
        if (generatedDialogueCount) {
            successParts.push(
                `Generated dialogue audio for ${generatedDialogueCount} clip${generatedDialogueCount === 1 ? '' : 's'} on the active Script Canvas timeline.`,
            );
        }
        if (neutralDialogueCount) {
            successParts.push(
                `Used speaker-reference delivery without emotion vectors for ${neutralDialogueCount} clip${neutralDialogueCount === 1 ? '' : 's'}.`,
            );
        }
        if (soundResult.attachedCount) {
            successParts.push(
                `Batched and attached ${soundResult.attachedCount} sound cue${soundResult.attachedCount === 1 ? '' : 's'} after the dialogue pass.`,
            );
        }
        const alignedCueCount = Number(soundAlignmentResult?.details?.aligned_count || 0);
        if (alignedCueCount) {
            successParts.push(
                `Whisper-aligned ${alignedCueCount} sound cue${alignedCueCount === 1 ? '' : 's'} to the generated dialogue timing first.`,
            );
        }
        if (!successParts.length) {
            successParts.push('Timeline audio is already up to date.');
        }
        const skippedSoundMessage = soundResult.skippedCount
            ? ` ${soundResult.skippedCount} sound cue${soundResult.skippedCount === 1 ? '' : 's'} could not be generated.`
            : '';
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                operationId,
                'Timeline audio complete',
                `${successParts.join(' ')}${skippedSoundMessage}`,
                { progress: 100 },
            );
        } else {
            this.showNotification(
                'Success',
                `${successParts.join(' ')}${skippedSoundMessage}`,
                'success',
            );
        }
    } catch (error) {
        this.setTimelineGenerationState?.(null);
        console.error('Failed to generate Script Canvas timeline audio:', error);
        const failureNotice = buildScriptCanvasGenerationFailureNotice(error);
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                operationId,
                failureNotice.title,
                failureNotice.message,
                { type: 'error', durationMs: 12000, detail: failureNotice.detail },
            );
        } else {
            this.showNotification(failureNotice.title, failureNotice.message, 'error', { detail: failureNotice.detail });
        }
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
    } finally {
        this.setScriptCanvasBusyState(false);
    }
};

IndexTTSApp.prototype.judgeScriptCanvasTimelineAudio = async function({ force = false } = {}) {
    ensureTimelineState(this);
    const activeChapter = this.getSelectedScriptCanvasChapter();
    const activeScene = this.getSelectedScriptCanvasScene(activeChapter);
    const targetProjectId = activeScene?.timelineProjectId || this.timelineState.currentTimelineProjectId || null;

    if (!targetProjectId) {
        this.showNotification('Warning', 'Place the active scene on the timeline first.', 'warning');
        return;
    }

    this.setScriptCanvasBusyState(true, 'judge-audio');
    this.showNotification('Judging takes', 'The audio judge is checking placed Script Canvas audio.', 'info');

    try {
        if (activeScene?.timelineProjectId) {
            await this.syncScriptCanvasTimelineForActiveChapter?.();
        } else if (this.timelineState.currentTimelineProjectId !== targetProjectId) {
            await this.loadTimelineProject?.(targetProjectId);
        }

        if (!this.timelineState.currentTimelineProjectId || !this.timelineState.currentTimelineProject) {
            throw new Error('Load or place a Script Canvas timeline before judging takes.');
        }

        const projectId = this.timelineState.currentTimelineProjectId;
        const orderedEntries = this.getScriptCanvasOrderedTimelineEntries(this.timelineState.currentTimelineProject)
            .sort((left, right) => safeScriptCanvasNumber(left.segment?.start_time, 0) - safeScriptCanvasNumber(right.segment?.start_time, 0));

        if (!orderedEntries.length) {
            this.showNotification('Warning', 'There are no placed Script Canvas takes to judge yet.', 'warning');
            return;
        }

        let checkedCount = 0;
        let skippedAlreadyJudgedCount = 0;
        let missingAudioCount = 0;
        const verdictCounts = {
            pass: 0,
            review: 0,
            regenerate: 0,
            pending: 0,
            missing: 0,
        };

        for (const entry of orderedEntries) {
            const trackId = entry.track?.track_id || '';
            const segmentId = entry.segment?.segment_id || '';
            if (!trackId || !segmentId) {
                continue;
            }

            if (!entry.segment?.audio_filename) {
                missingAudioCount += 1;
                verdictCounts.missing += 1;
                continue;
            }

            const existingSummary = this.getScriptCanvasSegmentQualitySummary?.(trackId, segmentId, entry.segment, projectId);
            if (!force && existingSummary && !['pending', 'missing'].includes(existingSummary.verdict)) {
                skippedAlreadyJudgedCount += 1;
                verdictCounts[existingSummary.verdict] = (verdictCounts[existingSummary.verdict] || 0) + 1;
                continue;
            }

            await this.fetchScriptCanvasSegmentQualityReport?.(trackId, segmentId, {
                projectId,
                force,
                silent: true,
            });
            checkedCount += 1;

            const judgedSummary = this.getScriptCanvasSegmentQualitySummary?.(trackId, segmentId, entry.segment, projectId);
            const verdict = judgedSummary?.verdict || 'pending';
            verdictCounts[verdict] = (verdictCounts[verdict] || 0) + 1;
        }

        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
        this.revealScriptCanvasTimeline({ behavior: 'smooth', block: 'nearest' });

        const flaggedCount = verdictCounts.review + verdictCounts.regenerate;
        const missingMessage = missingAudioCount
            ? ` ${missingAudioCount} take${missingAudioCount === 1 ? ' is' : 's are'} still missing audio.`
            : '';
        const skippedMessage = skippedAlreadyJudgedCount && !checkedCount
            ? ' Existing judge results were already available.'
            : '';
        const statusMessage = flaggedCount
            ? `${flaggedCount} unlocked or review-worthy take${flaggedCount === 1 ? '' : 's'} may need attention.`
            : 'No judged takes were flagged for regeneration.';

        this.showNotification(
            flaggedCount ? 'Review takes' : 'Judging complete',
            `Checked ${checkedCount} take${checkedCount === 1 ? '' : 's'}; ${verdictCounts.pass} passed, ${verdictCounts.review} need review, ${verdictCounts.regenerate} should retry.${missingMessage}${skippedMessage} ${statusMessage}`,
            flaggedCount ? 'warning' : 'success',
        );
    } catch (error) {
        console.error('Failed to judge Script Canvas takes:', error);
        this.showNotification('Error', error.message || 'Failed to judge Script Canvas takes', 'error');
    } finally {
        this.setScriptCanvasBusyState(false);
    }
};

IndexTTSApp.prototype.regenerateUnlockedScriptCanvasTimelineAudio = async function() {
    ensureTimelineState(this);
    const activeChapter = this.getSelectedScriptCanvasChapter();
    const activeScene = this.getSelectedScriptCanvasScene(activeChapter);
    const targetProjectId = activeScene?.timelineProjectId || this.timelineState.currentTimelineProjectId || null;
    const operationId = 'script-canvas-retry-takes-operation';

    if (!targetProjectId) {
        this.showNotification('Warning', 'Place the active scene on the timeline first.', 'warning');
        return;
    }

    this.setScriptCanvasBusyState(true, 'regenerate-unlocked');
    this.showOperationStatus?.(
        operationId,
        'Checking takes',
        'The audio judge is finding unlocked takes that need another pass.',
        { progress: 8 },
    );

    try {
        if (activeScene?.timelineProjectId) {
            await this.syncScriptCanvasTimelineForActiveChapter?.();
        } else if (this.timelineState.currentTimelineProjectId !== targetProjectId) {
            await this.loadTimelineProject?.(targetProjectId);
        }

        if (!this.timelineState.currentTimelineProjectId || !this.timelineState.currentTimelineProject) {
            throw new Error('Load or place a Script Canvas timeline before regenerating takes.');
        }

        const projectId = this.timelineState.currentTimelineProjectId;
        const orderedEntries = this.getScriptCanvasOrderedTimelineEntries(this.timelineState.currentTimelineProject)
            .sort((left, right) => safeScriptCanvasNumber(left.segment?.start_time, 0) - safeScriptCanvasNumber(right.segment?.start_time, 0));
        const unlockedEntries = orderedEntries.filter((entry) => !entry.segment?.locked);
        const regenerationTargets = [];

        if (!unlockedEntries.length) {
            if (this.finishOperationStatus) {
                this.finishOperationStatus(
                    operationId,
                    'No takes regenerated',
                    'Every placed take is locked, so nothing was regenerated.',
                    { progress: 100 },
                );
            } else {
                this.showNotification('Success', 'Every placed take is locked, so nothing was regenerated.', 'success');
            }
            return;
        }

        for (const [checkIndex, entry] of unlockedEntries.entries()) {
            const trackId = entry.track?.track_id || '';
            const segmentId = entry.segment?.segment_id || '';
            if (!trackId || !segmentId) {
                continue;
            }
            this.timelineState.selectedTimelineTrackId = trackId;
            this.timelineState.selectedTimelineSegmentId = segmentId;
            this.setTimelineGenerationState?.({
                projectId,
                trackId,
                segmentId,
                currentIndex: checkIndex + 1,
                total: unlockedEntries.length,
                phaseLabel: 'Checking',
                message: `Checking unlocked take ${checkIndex + 1} of ${unlockedEntries.length}.`,
                detail: entry.segment?.text || '',
            });
            this.showOperationStatus?.(
                operationId,
                'Checking takes',
                `Checking unlocked take ${checkIndex + 1} of ${unlockedEntries.length}.`,
                {
                    progress: Math.min(45, 10 + Math.round(((checkIndex + 1) / unlockedEntries.length) * 35)),
                    detail: entry.segment?.text || '',
                },
            );
            this.renderScriptCanvasLinePreview?.();
            this.renderScriptCanvasTimelineSummary?.();
            this.renderTimelineProject?.();

            if (!entry.segment?.audio_filename) {
                regenerationTargets.push({
                    trackId,
                    segmentId,
                    startTime: safeScriptCanvasNumber(entry.segment?.start_time, 0),
                    reason: 'missing-audio',
                });
                continue;
            }

            await this.fetchScriptCanvasSegmentQualityReport?.(trackId, segmentId, {
                projectId,
                silent: true,
            });
            const qualitySummary = this.getScriptCanvasSegmentQualitySummary?.(trackId, segmentId, entry.segment, projectId);
            if (qualitySummary?.shouldRegenerate) {
                regenerationTargets.push({
                    trackId,
                    segmentId,
                    startTime: safeScriptCanvasNumber(entry.segment?.start_time, 0),
                    reason: qualitySummary.verdict,
                });
            }
        }

        if (!regenerationTargets.length) {
            if (this.finishOperationStatus) {
                this.finishOperationStatus(
                    operationId,
                    'No weak takes found',
                    'No bad unlocked takes found. Locked and passing takes were left alone.',
                    { progress: 100 },
                );
            } else {
                this.showNotification('Success', 'No bad unlocked takes found. Locked and passing takes were left alone.', 'success');
            }
            this.renderScriptCanvasLinePreview?.();
            this.renderScriptCanvasTimelineSummary?.();
            this.renderTimelineProject?.();
            return;
        }

        this.showOperationStatus?.(
            operationId,
            'Regenerating',
            `Regenerating ${regenerationTargets.length} unlocked take${regenerationTargets.length === 1 ? '' : 's'} flagged by the judge.`,
            { progress: 48 },
        );

        for (const [index, segment] of regenerationTargets.entries()) {
            this.timelineState.selectedTimelineTrackId = segment.trackId;
            this.timelineState.selectedTimelineSegmentId = segment.segmentId;
            this.setTimelineGenerationState?.({
                projectId,
                trackId: segment.trackId,
                segmentId: segment.segmentId,
                currentIndex: index + 1,
                total: regenerationTargets.length,
                phaseLabel: 'Regenerating',
                detail: `Reason: ${segment.reason || 'needs another pass'}.`,
            });
            this.showOperationStatus?.(
                operationId,
                'Regenerating takes',
                `Rendering fresh take ${index + 1} of ${regenerationTargets.length}.`,
                {
                    progress: 50 + Math.round(((index + 1) / regenerationTargets.length) * 40),
                    detail: `Reason: ${segment.reason || 'needs another pass'}.`,
                },
            );
            this.renderScriptCanvasLinePreview?.();
            this.renderScriptCanvasTimelineSummary?.();
            this.renderTimelineProject?.();
            this.revealTimelineSegmentInView?.(segment.trackId, segment.segmentId, {
                behavior: index === 0 ? 'smooth' : 'auto',
            });

            const response = await this.apiRequest(`/timeline/${projectId}/tracks/${segment.trackId}/segments/${segment.segmentId}/generate`, {
                method: 'POST',
            });
            if (response?.segment) {
                this.replaceTimelineSegmentInCurrentProject?.(segment.trackId, segment.segmentId, response.segment);
                await this.fetchScriptCanvasSegmentQualityReport?.(segment.trackId, segment.segmentId, {
                    projectId,
                    force: true,
                    silent: true,
                });
            }
        }

        await this.loadTimelineProject(projectId);
        const finalSegment = regenerationTargets[regenerationTargets.length - 1];
        this.timelineState.selectedTimelineTrackId = finalSegment.trackId;
        this.timelineState.selectedTimelineSegmentId = finalSegment.segmentId;
        this.timelineState.timelineExportDirty = true;
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                operationId,
                'Retry pass complete',
                `Regenerated ${regenerationTargets.length} bad unlocked take${regenerationTargets.length === 1 ? '' : 's'}. Locked and passing takes were preserved.`,
                { progress: 100 },
            );
        } else {
            this.showNotification(
                'Success',
                `Regenerated ${regenerationTargets.length} bad unlocked take${regenerationTargets.length === 1 ? '' : 's'}. Locked and passing takes were preserved.`,
                'success',
            );
        }
    } catch (error) {
            console.error('Failed to retry weak Script Canvas takes:', error);
            if (this.finishOperationStatus) {
                this.finishOperationStatus(
                    operationId,
                    'Retry pass failed',
                    error.message || 'Failed to retry weak takes',
                    { type: 'error', durationMs: 7000 },
                );
            } else {
                this.showNotification('Error', error.message || 'Failed to retry weak takes', 'error');
            }
    } finally {
        this.setTimelineGenerationState?.(null);
        this.setScriptCanvasBusyState(false);
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
    }
};
