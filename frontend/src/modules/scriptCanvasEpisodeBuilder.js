// Script Canvas multi-scene drafting and episode timeline building.

import {
    analyzeScriptCanvasLineQuality,
    buildScriptCanvasEmotionSegmentMetadata,
    countScriptCanvasSpokenWords,
    extractScriptCanvasEpisodeTargets,
    formatScriptCanvasSpeakerLines,
    getScriptCanvasEmotionWeightForEntry,
    mergeScriptCanvasEpisodeTargets,
    normalizeScriptCanvasAutoDetectedEmotionWeightValue,
    normalizeScriptCanvasEmotionVector,
    safeScriptCanvasNumber,
    summarizeScriptCanvasLineQuality,
    SCRIPT_CANVAS_TARGET_SECONDS_PER_LINE,
} from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';

IndexTTSApp.prototype.getScriptCanvasFlatSceneEntries = function() {
    const chapters = this.normalizeScriptCanvasChapters();
    const entries = [];
    chapters.forEach((chapter, chapterIndex) => {
        (chapter.scenes || []).forEach((scene, sceneIndex) => {
            entries.push({ chapter, scene, chapterIndex, sceneIndex });
        });
    });
    return entries;
};

IndexTTSApp.prototype.rememberScriptCanvasEpisodeTargets = function(sourceText = '', extraTargets = {}) {
    const extracted = extractScriptCanvasEpisodeTargets(sourceText);
    this.scriptCanvasState.scriptCanvasEpisodeTargets = mergeScriptCanvasEpisodeTargets(
        this.scriptCanvasState.scriptCanvasEpisodeTargets || {},
        extracted,
        extraTargets,
    );
    return this.scriptCanvasState.scriptCanvasEpisodeTargets;
};

IndexTTSApp.prototype.getScriptCanvasEpisodeTargetHints = function(sourceText = '') {
    const brief = this.scriptCanvasState.scriptCanvasBrief && typeof this.scriptCanvasState.scriptCanvasBrief === 'object'
        ? this.scriptCanvasState.scriptCanvasBrief
        : {};
    const briefText = [
        brief.original_request,
        brief.user_request,
        brief.target_length,
        brief.structure,
        brief.tone,
    ].filter(Boolean).join(' ');
    return mergeScriptCanvasEpisodeTargets(
        extractScriptCanvasEpisodeTargets(briefText),
        this.scriptCanvasState.scriptCanvasEpisodeTargets || {},
        extractScriptCanvasEpisodeTargets(sourceText || this.scriptCanvasState.scriptCanvasLastSubmittedPrompt || ''),
    );
};

IndexTTSApp.prototype.getScriptCanvasSceneQualityReport = function(entry = {}) {
    const scene = entry.scene || entry;
    const parsedLines = this.parseScriptCanvasSpeakerLines(scene?.content || '');
    return analyzeScriptCanvasLineQuality({
        rawText: scene?.content || '',
        parsedLines,
        sceneTitle: scene?.title || '',
    });
};

IndexTTSApp.prototype.getScriptCanvasEpisodeCompletenessReport = function(options = {}) {
    const targets = this.getScriptCanvasEpisodeTargetHints?.(options.sourceText || '') || {};
    const entries = this.getScriptCanvasFlatSceneEntries();
    const chapters = this.normalizeScriptCanvasChapters();
    const draftedEntries = entries.filter((entry) => String(entry.scene?.content || '').trim());
    const undraftedEntries = entries.filter((entry) => !String(entry.scene?.content || '').trim());
    const sceneReports = entries.map((entry) => ({
        ...entry,
        quality: this.getScriptCanvasSceneQualityReport(entry),
    }));
    const draftedSceneReports = sceneReports.filter((entry) => String(entry.scene?.content || '').trim());
    const totalLineCount = draftedSceneReports.reduce((total, entry) => total + entry.quality.lineCount, 0);
    const estimatedDurationSeconds = draftedSceneReports.reduce((total, entry) => {
        const parsedLines = this.parseScriptCanvasSpeakerLines(entry.scene?.content || '');
        return total + parsedLines.reduce((lineTotal, line) => (
            lineTotal + (this.estimateScriptCanvasLineDuration?.(line.text) || Math.max(1.5, countScriptCanvasSpokenWords(line.text) / 2.75))
        ), 0);
    }, 0);
    const warnings = [];
    const blockingIssues = [];
    const expectedSceneCount = targets.totalSceneCount
        || (targets.chapterCount && targets.scenesPerChapter ? targets.chapterCount * targets.scenesPerChapter : null);

    if (targets.chapterCount && chapters.length !== targets.chapterCount) {
        warnings.push(`Requested ${targets.chapterCount} chapter${targets.chapterCount === 1 ? '' : 's'}, but the outline has ${chapters.length}.`);
        if (options.requireAllScenes && chapters.length < targets.chapterCount) {
            blockingIssues.push(`Missing ${targets.chapterCount - chapters.length} requested chapter${targets.chapterCount - chapters.length === 1 ? '' : 's'} before the full episode timeline can be built.`);
        }
    }
    if (expectedSceneCount && entries.length !== expectedSceneCount) {
        warnings.push(`Requested ${expectedSceneCount} scene${expectedSceneCount === 1 ? '' : 's'}, but the outline has ${entries.length}.`);
        if (options.requireAllScenes && entries.length < expectedSceneCount) {
            blockingIssues.push(`Missing ${expectedSceneCount - entries.length} requested scene${expectedSceneCount - entries.length === 1 ? '' : 's'} before the full episode timeline can be built.`);
        }
    }
    if (undraftedEntries.length) {
        const names = undraftedEntries.slice(0, 4).map((entry) => entry.scene?.title || `Scene ${entry.sceneIndex + 1}`).join(', ');
        blockingIssues.push(`${undraftedEntries.length} planned scene${undraftedEntries.length === 1 ? '' : 's'} still need draft text${names ? `: ${names}` : ''}.`);
    }

    draftedSceneReports.forEach((entry) => {
        entry.quality.blockingIssues.forEach((issue) => blockingIssues.push(issue));
        entry.quality.warnings.forEach((warning) => warnings.push(warning));
    });

    if (targets.targetLineCount && totalLineCount < Math.ceil(targets.targetLineCount * 0.8)) {
        warnings.push(`Requested about ${targets.targetLineCount} lines, but drafted scenes currently have ${totalLineCount}.`);
    }

    if (targets.targetDurationMinutes) {
        const targetSeconds = targets.targetDurationMinutes * 60;
        const minimumUsefulSeconds = targetSeconds * 0.7;
        if (estimatedDurationSeconds < minimumUsefulSeconds) {
            const suggestedLines = Math.ceil((minimumUsefulSeconds - estimatedDurationSeconds) / SCRIPT_CANVAS_TARGET_SECONDS_PER_LINE);
            warnings.push(`Target is ${targets.targetDurationMinutes} minutes, but current drafted speech estimates around ${Math.round(estimatedDurationSeconds)} seconds. Add about ${suggestedLines} more short lines.`);
        }
    }

    return {
        targets,
        chapterCount: chapters.length,
        sceneCount: entries.length,
        missingSceneCount: expectedSceneCount ? Math.max(0, expectedSceneCount - entries.length) : 0,
        draftedSceneCount: draftedEntries.length,
        undraftedSceneCount: undraftedEntries.length,
        totalLineCount,
        estimatedDurationSeconds,
        warnings,
        blockingIssues,
        ok: !blockingIssues.length,
    };
};

IndexTTSApp.prototype.notifyScriptCanvasEpisodeCompletenessReport = function(report = {}, options = {}) {
    const issues = [
        ...(Array.isArray(report.blockingIssues) ? report.blockingIssues : []),
        ...(Array.isArray(report.warnings) ? report.warnings : []),
    ];
    if (!issues.length) {
        return;
    }
    const summary = issues.slice(0, 4).join(' ');
    const title = report.blockingIssues?.length ? 'Episode needs attention' : 'Episode check';
    const level = report.blockingIssues?.length ? 'warning' : 'info';
    this.showNotification?.(title, summary, level);
    if (options.appendChat !== false) {
        this.appendScriptCanvasChatMessage?.(
            'assistant',
            `Episode check: ${summary}`,
            [
                { label: 'Draft Missing Scenes', action: 'draft-planned-scenes' },
                { label: 'Add More Lines', action: 'focus-prompt', prompt: 'Add more short lines to the drafted episode while preserving chapters and scenes: ' },
            ],
        );
    }
};

IndexTTSApp.prototype.setScriptCanvasSceneContent = function(chapterId, sceneId, content) {
    this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters().map((chapter) => {
        if (chapter.id !== chapterId) {
            return chapter;
        }
        return {
            ...chapter,
            scenes: (chapter.scenes || []).map((scene) => (
                scene.id === sceneId
                    ? {
                        ...scene,
                        content: String(content || ''),
                        timelineProjectId: null,
                        timelineSyncState: null,
                    }
                    : scene
            )),
            selectedSceneId: sceneId,
        };
    });
};

IndexTTSApp.prototype.buildScriptCanvasSceneDraftPrompt = function(entry, totalScenes) {
    const chapterTitle = entry.chapter?.title || `Chapter ${entry.chapterIndex + 1}`;
    const sceneTitle = entry.scene?.title || `Scene ${entry.sceneIndex + 1}`;
    const promptParts = [
        `Draft Chapter ${entry.chapterIndex + 1}, Scene ${entry.sceneIndex + 1} of ${totalScenes}: "${sceneTitle}".`,
        `Chapter: ${chapterTitle}.`,
    ];
    if (entry.chapter?.summary) {
        promptParts.push(`Chapter arc: ${entry.chapter.summary}.`);
    }
    if (entry.scene?.summary) {
        promptParts.push(`Scene beat: ${entry.scene.summary}.`);
    }
    if (entry.scene?.narratorSetup) {
        promptParts.push(`Open or frame the scene with this narrator beat if a suitable narrator label is available: ${entry.scene.narratorSetup}.`);
    }
    if (entry.scene?.targetLength) {
        promptParts.push(`Target scene length: ${entry.scene.targetLength}.`);
    }
    promptParts.push('Return only short speakable Speaker: line dialogue for this one scene.');
    return promptParts.join(' ');
};

IndexTTSApp.prototype.draftPlannedScriptCanvasScenes = async function() {
    const entries = this.getScriptCanvasFlatSceneEntries();
    if (!entries.length) {
        this.showNotification('Warning', 'Plan an episode or add scenes before drafting planned scenes.', 'warning');
        return;
    }

    await this.ensureScriptAssistantReady();
    const signal = this.startScriptCanvasAssistantRequest('draft-scenes');
    const controller = this.scriptCanvasState.scriptCanvasAbortController;
    const scenesToDraft = entries.filter((entry) => !(entry.scene?.content || '').trim());

    if (!scenesToDraft.length) {
        this.appendScriptCanvasChatMessage('assistant', 'All planned scenes already have draft text.', [
            { label: 'Build Full Episode Timeline', action: 'build-episode-timeline' },
            { label: 'Redraft Active Scene', action: 'draft-active-scene' },
        ]);
        this.finishScriptCanvasAssistantRequest(controller);
        return;
    }

    try {
        this.appendScriptCanvasChatMessage('user', `Draft ${scenesToDraft.length} planned scene${scenesToDraft.length === 1 ? '' : 's'} from the episode outline.`);
        for (const entry of scenesToDraft) {
            if (signal.aborted) {
                throw new DOMException('Script Canvas request stopped', 'AbortError');
            }
            this.scriptCanvasState.selectedScriptCanvasChapterId = entry.chapter.id;
            this.scriptCanvasState.selectedScriptCanvasSceneId = entry.scene.id;
            this.loadSelectedScriptCanvasChapterIntoEditor({ focusEditor: false });

            const details = await this.requestScriptCanvasDraft({
                user_prompt: this.buildScriptCanvasSceneDraftPrompt(entry, entries.length),
                current_script: entry.scene.content || '',
                ...this.collectScriptCanvasRequestContext(),
                current_chapter_title: entry.chapter.title || '',
                current_scene_title: entry.scene.title || '',
                target_length: entry.scene.targetLength || '',
                scene_position: `Chapter ${entry.chapterIndex + 1}, Scene ${entry.sceneIndex + 1}`,
            }, { signal });
            this.trackScriptAssistantRuntimeFromResult?.(details);

            const draftedText = details.script_text || details.scriptText || details.text || '';
            this.setScriptCanvasSceneContent(entry.chapter.id, entry.scene.id, draftedText);
            const editor = document.getElementById('script-canvas-editor');
            if (
                editor
                && this.scriptCanvasState.selectedScriptCanvasChapterId === entry.chapter.id
                && this.scriptCanvasState.selectedScriptCanvasSceneId === entry.scene.id
            ) {
                // Chat re-rendering reads quick-choice state, which syncs the active editor into the scene.
                editor.value = draftedText;
            }
            this.appendScriptCanvasChatMessage(
                'assistant',
                `${entry.chapter.title || `Chapter ${entry.chapterIndex + 1}`} / ${entry.scene.title || `Scene ${entry.sceneIndex + 1}`} drafted with ${details.line_count || 0} lines.`,
            );
        }

        this.loadSelectedScriptCanvasChapterIntoEditor({ focusEditor: false });
        this.renderScriptCanvasChapterList();
        this.renderScriptCanvasLinePreview?.();
        this.scheduleDraftSessionPersist();
        await this.autosaveScriptCanvasProject?.({
            outline: this.scriptCanvasState.scriptCanvasEpisodeOutline,
            prompt: this.scriptCanvasState.scriptCanvasChatMessages?.find?.((message) => message.role === 'user')?.content || '',
            scriptText: this.getScriptCanvasCombinedText?.() || '',
            reason: 'Autosaved AI drafted scenes',
        });
        this.appendScriptCanvasChatMessage('assistant', 'All planned scenes are drafted.', [
            { label: 'Build Full Episode Timeline', action: 'build-episode-timeline' },
            { label: 'Suggest Active Scene SFX', action: 'suggest-sfx-markers' },
            { label: 'Change A Scene', prompt: 'I want to change one scene. Help me rewrite the selected part.' },
            { label: 'Add Direction', action: 'focus-prompt', prompt: 'Before building the final timeline, I want to refine this direction: ' },
        ]);
        const completenessReport = this.getScriptCanvasEpisodeCompletenessReport?.() || null;
        if (completenessReport?.warnings?.length || completenessReport?.blockingIssues?.length) {
            this.notifyScriptCanvasEpisodeCompletenessReport?.(completenessReport);
        }
        this.showNotification('Success', 'Planned scenes drafted', 'success');
    } catch (error) {
        if (error?.name !== 'AbortError') {
            this.appendScriptCanvasChatMessage('assistant', error.message || 'The script assistant could not draft all planned scenes.', [
                { label: 'Try Remaining Scenes', action: 'draft-planned-scenes' },
                { label: 'Open Settings', action: 'open-settings' },
            ]);
            throw error;
        }
    } finally {
        if (typeof this.refreshScriptAssistantModels === 'function') {
            this.refreshScriptAssistantModels({ suppressNotifications: true }).catch((error) => {
                console.error('Failed to refresh script assistant models after drafting planned scenes:', error);
            });
        }
        this.finishScriptCanvasAssistantRequest(controller);
    }
};

IndexTTSApp.prototype.buildScriptCanvasEpisodeTimeline = async function() {
    this.syncActiveScriptCanvasChapterContent?.({ render: true });
    const originalChapterId = this.scriptCanvasState.selectedScriptCanvasChapterId;
    const originalSceneId = this.scriptCanvasState.selectedScriptCanvasSceneId;
    const entries = this.getScriptCanvasFlatSceneEntries().filter((entry) => (entry.scene?.content || '').trim());
    if (!entries.length) {
        this.showNotification('Warning', 'Draft at least one scene before building episode timelines.', 'warning');
        return;
    }

    const completenessReport = this.getScriptCanvasEpisodeCompletenessReport?.({ requireAllScenes: true }) || null;
    if (completenessReport && !completenessReport.ok) {
        this.notifyScriptCanvasEpisodeCompletenessReport?.(completenessReport);
        return;
    }
    if (completenessReport?.warnings?.length) {
        this.notifyScriptCanvasEpisodeCompletenessReport?.(completenessReport, { appendChat: false });
    }

    const missingLabels = new Set();
    const scenePlans = [];
    let totalSplitCount = 0;

    entries.forEach((entry) => {
        const originalLines = this.parseScriptCanvasSpeakerLines(entry.scene?.content || '');
        const parsedLines = this.normalizeScriptCanvasLinesForPacing(originalLines);
        if (!parsedLines.length) {
            return;
        }

        const resolvedLines = parsedLines.map((line) => ({
            ...line,
            voice: this.findScriptCanvasSpeakerByLabel(line.speakerLabel),
        }));
        resolvedLines
            .filter((line) => !line.voice)
            .forEach((line) => missingLabels.add(line.speakerLabel));

        const normalizedContent = formatScriptCanvasSpeakerLines(parsedLines);
        const sceneForMatching = {
            ...entry.scene,
            content: normalizedContent,
        };
        const autoDetectedEmotionWeight = normalizeScriptCanvasAutoDetectedEmotionWeightValue(
            entry.scene?.autoDetectedEmotionWeight,
            this.getScriptCanvasAutoDetectedEmotionWeightDefault(),
        );
        const matchedDetectedEmotions = this.getScriptCanvasMatchedDetectedEmotionsForSceneLines(
            parsedLines,
            sceneForMatching,
        );
        const detectedEmotionsByLine = parsedLines.map((line, lineIndex) => (
            line.detectedEmotion || matchedDetectedEmotions[lineIndex] || null
        ));
        const splitCount = Math.max(0, parsedLines.length - originalLines.length);
        totalSplitCount += splitCount;

        scenePlans.push({
            ...entry,
            parsedLines,
            resolvedLines,
            normalizedContent,
            splitCount,
            detectedEmotionsByLine,
            autoDetectedEmotionWeight,
        });
    });

    if (!scenePlans.length) {
        this.showNotification('Warning', 'Draft scenes in Speaker: line format before building the episode timeline.', 'warning');
        return;
    }

    if (missingLabels.size) {
        this.promptScriptCanvasMissingVoiceAssignments?.({ roleLabels: Array.from(missingLabels) });
        return;
    }

    this.setScriptCanvasBusyState(true, 'episode-timeline');
    this.clearActiveTimelineProjectState?.({ render: true });
    this.scriptCanvasState.scriptCanvasTimelineExpanded = true;
    this.applyScriptCanvasTimelineState?.();
    this.showNotification(
        'Building episode',
        `Placing ${scenePlans.length} scene${scenePlans.length === 1 ? '' : 's'} on one episode timeline.`,
        'info',
    );

    try {
        const projectResponse = await this.apiRequest('/timeline/create', {
            method: 'POST',
            body: JSON.stringify({
                project_name: `script-canvas-episode-${Date.now()}`,
                description: 'Full episode generated from Script Canvas chapters and scenes.',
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
        const voicePresetOverrideLabels = new Set();
        const generatedGapSeconds = this.getScriptCanvasGeneratedTimelineGapSeconds?.() ?? 0;
        const sceneGapSeconds = Math.max(0.45, generatedGapSeconds + 0.9);
        const chapterGapSeconds = Math.max(0.8, generatedGapSeconds + 1.35);
        let startTime = 0;
        let detectedEmotionCount = 0;
        let createdSoundCueCount = 0;

        for (const [scenePlanIndex, plan] of scenePlans.entries()) {
            const sceneStartTime = startTime;
            const sceneDuration = Math.max(
                0.2,
                this.estimateScriptCanvasTimelineSceneDuration?.(plan.resolvedLines, generatedGapSeconds) || 0,
            );
            for (let lineIndex = 0; lineIndex < plan.resolvedLines.length; lineIndex += 1) {
                const line = plan.resolvedLines[lineIndex];
                const detectedEmotion = plan.detectedEmotionsByLine[lineIndex];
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
                    || this.getScriptCanvasGenerationPresetSettings?.()
                    || {};
                if (lineGenerationSettings.voice_preset_override) {
                    voicePresetOverrideLabels.add(`${line.speakerLabel}: ${lineGenerationSettings.generation_preset}`);
                }

                const emotionMetadata = buildScriptCanvasEmotionSegmentMetadata(
                    detectedEmotion,
                    plan.autoDetectedEmotionWeight,
                );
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
                            ? getScriptCanvasEmotionWeightForEntry(detectedEmotion, plan.autoDetectedEmotionWeight)
                            : safeScriptCanvasNumber(lineGenerationSettings.emotion_weight, 1),
                        emotion_vectors: detectedEmotion ? normalizeScriptCanvasEmotionVector(detectedEmotion.emotionVectors || []) : [],
                        emotion_text: null,
                        ...emotionMetadata,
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
                        script_canvas_chapter_id: plan.chapter.id,
                        script_canvas_scene_id: plan.scene.id,
                        script_canvas_line_id: this.getScriptCanvasLineSourceId?.(plan.scene.id, lineIndex) || `${plan.scene.id}:line:${lineIndex}`,
                        script_canvas_chapter_title: plan.chapter.title || '',
                        script_canvas_scene_title: plan.scene.title || '',
                        script_canvas_chapter_index: plan.chapterIndex,
                        script_canvas_scene_index: plan.sceneIndex,
                        script_canvas_line_index: lineIndex,
                    }),
                });

                if (detectedEmotion) {
                    detectedEmotionCount += 1;
                }

                createdSegments.push({
                    trackId,
                    segmentId: segmentResponse.segment.segment_id,
                    chapterId: plan.chapter.id,
                    sceneId: plan.scene.id,
                    lineIndex,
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
                    chapterId: plan.chapter.id,
                    sceneId: plan.scene.id,
                    lineId: this.getScriptCanvasLineSourceId?.(plan.scene.id, lineIndex) || `${plan.scene.id}:line:${lineIndex}`,
                    chapterTitle: plan.chapter.title || '',
                    sceneTitle: plan.scene.title || '',
                    chapterIndex: plan.chapterIndex,
                    sceneIndex: plan.sceneIndex,
                    lineIndex,
                }) || [];
                createdSoundCueCount += soundSegments.length;

                const hasNextLineInScene = lineIndex < plan.resolvedLines.length - 1;
                const nextPlan = scenePlans[scenePlanIndex + 1] || null;
                const gapSeconds = hasNextLineInScene
                    ? (this.getScriptCanvasGeneratedLineGapSeconds?.(
                        line,
                        plan.resolvedLines[lineIndex + 1] || null,
                        generatedGapSeconds,
                    ) ?? generatedGapSeconds)
                    : nextPlan
                        ? (nextPlan.chapter.id === plan.chapter.id ? sceneGapSeconds : chapterGapSeconds)
                        : 0;
                const nextStartTime = startTime + duration + gapSeconds;
                startTime = this.ceilTimelineValue
                    ? this.ceilTimelineValue(nextStartTime)
                    : Math.ceil(nextStartTime * 100) / 100;
            }

            if (plan.splitCount) {
                this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters().map((chapter) => (
                    chapter.id === plan.chapter.id
                        ? {
                            ...chapter,
                            scenes: (chapter.scenes || []).map((scene) => (
                                scene.id === plan.scene.id
                                    ? {
                                        ...scene,
                                        content: plan.normalizedContent,
                                    }
                                    : scene
                            )),
                        }
                        : chapter
                ));
            }
        }

        const scenePlanById = new Map(scenePlans.map((plan) => [plan.scene.id, plan]));
        this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters().map((chapter) => {
            const nextScenes = (chapter.scenes || []).map((scene) => {
                const plan = scenePlanById.get(scene.id);
                if (!plan) {
                    return scene;
                }
                return {
                    ...scene,
                    content: plan.normalizedContent,
                    timelineProjectId: projectId,
                    timelineSyncState: null,
                };
            });
            const selectedSceneId = chapter.id === originalChapterId
                ? (nextScenes.some((scene) => scene.id === originalSceneId) ? originalSceneId : nextScenes[0]?.id)
                : chapter.selectedSceneId;
            const selectedScene = nextScenes.find((scene) => scene.id === selectedSceneId) || nextScenes[0] || null;
            return {
                ...chapter,
                scenes: nextScenes,
                selectedSceneId,
                timelineProjectId: selectedScene?.timelineProjectId || chapter.timelineProjectId,
                timelineSyncState: selectedScene?.timelineSyncState || null,
            };
        });

        this.scriptCanvasState.selectedScriptCanvasChapterId = this.scriptCanvasState.scriptCanvasChapters.some((chapter) => chapter.id === originalChapterId)
            ? originalChapterId
            : scenePlans[0].chapter.id;
        const selectedChapter = this.scriptCanvasState.scriptCanvasChapters.find((chapter) => chapter.id === this.scriptCanvasState.selectedScriptCanvasChapterId);
        this.scriptCanvasState.selectedScriptCanvasSceneId = selectedChapter?.scenes?.some((scene) => scene.id === originalSceneId)
            ? originalSceneId
            : (selectedChapter?.selectedSceneId || selectedChapter?.scenes?.[0]?.id || scenePlans[0].scene.id);

        await this.loadTimelineProjects?.();
        await this.loadTimelineProject(projectId);
        if (createdSegments.length) {
            this.timelineState.selectedTimelineTrackId = createdSegments[0].trackId;
            this.timelineState.selectedTimelineSegmentId = createdSegments[0].segmentId;
        }

        this.scriptCanvasState.scriptCanvasTimelineExpanded = true;
        this.applyScriptCanvasTimelineState?.();
        this.loadSelectedScriptCanvasChapterIntoEditor({ focusEditor: false });
        this.renderScriptCanvasChapterList();
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
        this.revealScriptCanvasTimeline({ behavior: 'smooth', block: 'start' });
        this.timelineState.timelineExportDirty = true;
        this.scheduleDraftSessionPersist();
        const splitMessage = totalSplitCount
            ? ` Split ${totalSplitCount} long turn${totalSplitCount === 1 ? '' : 's'} into breath-safe clips.`
            : '';
        const emotionMessage = detectedEmotionCount
            ? ` Detected emotion vectors were applied to ${detectedEmotionCount} clip${detectedEmotionCount === 1 ? '' : 's'}.`
            : '';
        const soundCueMessage = createdSoundCueCount
            ? ` ${createdSoundCueCount} sound cue placeholder${createdSoundCueCount === 1 ? '' : 's'} were placed from script markers.`
            : '';
        const voicePresetOverrideNote = voicePresetOverrideLabels.size
            ? ` Voice preset override used for ${Array.from(voicePresetOverrideLabels).join(', ')}.`
            : '';
        this.appendScriptCanvasChatMessage('assistant', `Built one episode timeline for ${scenePlans.length} drafted scene${scenePlans.length === 1 ? '' : 's'} with ${createdSegments.length} dialogue clip${createdSegments.length === 1 ? '' : 's'} and ${createdSoundCueCount} sound cue${createdSoundCueCount === 1 ? '' : 's'}.`, [
            { label: 'Generate Audio', action: 'generate-audio' },
            { label: 'Open SFX Studio', action: 'open-sfx-studio' },
            { label: 'Open Timeline', action: 'open-timeline' },
        ]);
        this.showNotification(
            'Success',
            `Episode timeline built with ${createdSegments.length} clip${createdSegments.length === 1 ? '' : 's'} across ${scenePlans.length} scene${scenePlans.length === 1 ? '' : 's'}.${splitMessage}${emotionMessage}${soundCueMessage}${voicePresetOverrideNote}`,
            'success',
        );
    } catch (error) {
        console.error('Failed to build episode timeline:', error);
        this.showNotification('Error', error.message || 'Failed to build the episode timeline', 'error');
    } finally {
        this.setScriptCanvasBusyState(false);
    }
};
