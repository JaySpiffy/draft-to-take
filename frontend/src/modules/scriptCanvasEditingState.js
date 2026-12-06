import {
    cleanScriptCanvasDialogueForTts,
    countScriptCanvasSpokenWords,
    createScriptCanvasCollectionId,
    buildScriptCanvasEmotionDict,
    extractScriptCanvasInlineEmotionAnnotations,
    extractScriptCanvasSoundMarkersFromText,
    formatScriptCanvasSpeakerLines,
    getScriptCanvasDominantEmotionLabel,
    normalizeScriptCanvasAutoDetectedEmotionWeightValue,
    normalizeScriptCanvasEmotionVector,
    normalizeScriptCanvasLineMatchText,
    normalizeScriptCanvasTimelineSyncStateValue,
    splitScriptCanvasDialogueForPacing,
} from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';

IndexTTSApp.prototype.parseScriptCanvasSpeakerLines = function(scriptText) {
    const parsedLines = [];
    let activeLine = null;
    let pendingSoundMarkers = [];

    const attachSoundMarkers = (markers = []) => {
        const normalizedMarkers = (Array.isArray(markers) ? markers : []).filter(Boolean);
        if (!normalizedMarkers.length) {
            return;
        }
        if (activeLine && parsedLines.includes(activeLine)) {
            activeLine.soundMarkers = [
                ...(Array.isArray(activeLine.soundMarkers) ? activeLine.soundMarkers : []),
                ...normalizedMarkers,
            ];
            return;
        }
        pendingSoundMarkers = [
            ...pendingSoundMarkers,
            ...normalizedMarkers,
        ];
    };

    String(scriptText || '').split(/\r?\n/).forEach((rawLine) => {
        const line = rawLine.trim();
        if (!line) {
            return;
        }

        const speakerMatch = line.match(/^([^:\n]{1,80}):\s*(.*)$/);
        if (speakerMatch) {
            const speakerLabel = speakerMatch[1].trim();
            const inlineEmotion = extractScriptCanvasInlineEmotionAnnotations(speakerMatch[2]);
            if (this.isScriptCanvasSoundCueSpeakerLabel?.(speakerLabel)) {
                attachSoundMarkers(this.extractScriptCanvasSoundCueLineMarkers?.(speakerLabel, inlineEmotion.text));
                return;
            }

            const soundMarkers = extractScriptCanvasSoundMarkersFromText(inlineEmotion.text);
            const cleanedText = cleanScriptCanvasDialogueForTts(inlineEmotion.text);
            activeLine = {
                speakerLabel,
                text: cleanedText,
                soundMarkers: [
                    ...pendingSoundMarkers,
                    ...soundMarkers,
                ],
            };
            pendingSoundMarkers = [];
            if (inlineEmotion.emotionVectors) {
                activeLine.detectedEmotion = {
                    speakerLabel: activeLine.speakerLabel,
                    text: normalizeScriptCanvasLineMatchText(cleanedText),
                    emotionVectors: inlineEmotion.emotionVectors,
                    emotionDict: inlineEmotion.emotionDict,
                    emotionLabel: inlineEmotion.emotionLabel,
                    autoDetected: false,
                    source: 'inline',
                };
            }
            if (activeLine.text) {
                parsedLines.push(activeLine);
            }
            return;
        }

        if (activeLine && parsedLines.includes(activeLine)) {
            const inlineEmotion = extractScriptCanvasInlineEmotionAnnotations(line);
            activeLine.soundMarkers = [
                ...(Array.isArray(activeLine.soundMarkers) ? activeLine.soundMarkers : []),
                ...extractScriptCanvasSoundMarkersFromText(inlineEmotion.text),
            ];
            activeLine.text = cleanScriptCanvasDialogueForTts(`${activeLine.text} ${inlineEmotion.text}`);
            if (inlineEmotion.emotionVectors) {
                activeLine.detectedEmotion = {
                    speakerLabel: activeLine.speakerLabel,
                    text: normalizeScriptCanvasLineMatchText(activeLine.text),
                    emotionVectors: inlineEmotion.emotionVectors,
                    emotionDict: inlineEmotion.emotionDict,
                    emotionLabel: inlineEmotion.emotionLabel,
                    autoDetected: false,
                    source: 'inline',
                };
            } else if (activeLine.detectedEmotion) {
                activeLine.detectedEmotion.text = normalizeScriptCanvasLineMatchText(activeLine.text);
            }
        }
    });

    return parsedLines.filter((line) => line.speakerLabel && line.text);
};

IndexTTSApp.prototype.normalizeScriptCanvasLinesForPacing = function(lines = []) {
    const normalizedLines = [];
    (Array.isArray(lines) ? lines : []).forEach((line) => {
        const speakerLabel = String(line?.speakerLabel || '').trim();
        const chunks = splitScriptCanvasDialogueForPacing(line?.text);
        chunks.forEach((text, chunkIndex) => {
            if (speakerLabel && text) {
                normalizedLines.push({
                    ...line,
                    speakerLabel,
                    text,
                    detectedEmotion: line?.detectedEmotion
                        ? {
                            ...line.detectedEmotion,
                            speakerLabel,
                            text: normalizeScriptCanvasLineMatchText(text),
                        }
                        : null,
                    soundMarkers: chunkIndex === 0 && Array.isArray(line?.soundMarkers)
                        ? line.soundMarkers
                        : [],
                });
            }
        });
    });
    return normalizedLines;
};

IndexTTSApp.prototype.normalizeScriptCanvasEditorForPacing = function(editor) {
    const originalLines = this.parseScriptCanvasSpeakerLines(editor?.value || '');
    const parsedLines = this.normalizeScriptCanvasLinesForPacing(originalLines);
    const splitCount = Math.max(0, parsedLines.length - originalLines.length);
    if (splitCount && editor && parsedLines.length) {
        editor.value = formatScriptCanvasSpeakerLines(parsedLines);
        this.syncActiveScriptCanvasChapterContent?.({ render: false });
        this.renderScriptCanvasLinePreview?.();
    }
    return {
        parsedLines,
        splitCount,
        originalLineCount: originalLines.length,
    };
};

IndexTTSApp.prototype.normalizeScriptCanvasEmotionDetectionResult = function(result, line = {}) {
    if (!result || typeof result !== 'object') {
        return null;
    }

    const details = result.details && typeof result.details === 'object'
        ? result.details
        : result;
    const emotionVectorsSource = Array.isArray(details.emotion_vectors)
        ? details.emotion_vectors
        : (Array.isArray(result.emotion_vectors) ? result.emotion_vectors : []);

    if (!emotionVectorsSource.length) {
        return null;
    }

    const emotionVectors = normalizeScriptCanvasEmotionVector(emotionVectorsSource);
    const emotionDict = buildScriptCanvasEmotionDict(details.emotion_dict || result.emotion_dict, emotionVectors);
    const emotionLabel = String(
        details.emotion_label
        || result.emotion_label
        || getScriptCanvasDominantEmotionLabel(emotionDict, emotionVectors),
    ).trim() || 'calm';

    return {
        speakerLabel: String(line?.speakerLabel || '').trim(),
        text: normalizeScriptCanvasLineMatchText(details.text || result.text || line?.text),
        emotionVectors,
        emotionDict,
        emotionLabel,
        autoDetected: true,
        source: 'qwen',
    };
};

IndexTTSApp.prototype.estimateScriptCanvasLineDuration = function(text) {
    const normalizedText = String(text || '');
    const wordCount = countScriptCanvasSpokenWords(normalizedText);
    const punctuationPause = Math.min(0.7, (normalizedText.match(/[,;:]/g) || []).length * 0.08)
        + Math.min(0.8, (normalizedText.match(/[.!?]/g) || []).length * 0.12);
    return Math.max(1.5, Math.min(8.0, Math.round(((wordCount / 2.75) + punctuationPause) * 10) / 10));
};

IndexTTSApp.prototype.handleScriptCanvasQuickChoice = async function(option = {}) {
    const action = option.action || '';
    const promptField = document.getElementById('script-canvas-user-prompt');

    if (option.prompt && promptField) {
        promptField.value = option.prompt;
        promptField.focus();
        if (!action) {
            await this.sendScriptCanvasChatMessage();
            return;
        }
    }

    if (action === 'focus-prompt') {
        promptField?.focus();
        return;
    }

    if (action === 'clarify-script-brief') {
        await this.clarifyScriptCanvasBrief({
            userPrompt: promptField?.value?.trim() || option.prompt || 'Continue building the Script Canvas brief.',
        });
    } else if (action === 'answer-brief-question') {
        await this.clarifyScriptCanvasBrief({
            userPrompt: option.label || 'Use this option.',
            userLabel: option.label || 'Use this option.',
            briefPatch: option.briefPatch || option.brief_patch || {},
        });
    } else if (action === 'plan-from-brief') {
        await this.planScriptCanvasEpisode({
            userPrompt: this.buildScriptCanvasPromptFromBrief?.() || '',
        });
    } else if (action === 'draft-active-scene-from-brief') {
        await this.generateScriptCanvasDraft({
            userPrompt: this.buildScriptCanvasPromptFromBrief?.() || '',
        });
    } else if (action === 'draft-from-brief') {
        const briefPrompt = this.buildScriptCanvasPromptFromBrief?.() || '';
        if (this.shouldPlanScriptCanvasEpisodePrompt?.(briefPrompt)) {
            await this.planScriptCanvasEpisode({ userPrompt: briefPrompt });
        } else {
            await this.generateScriptCanvasDraft({ userPrompt: briefPrompt });
        }
    } else if (action === 'plan-episode') {
        await this.planScriptCanvasEpisode();
    } else if (action === 'draft-planned-scenes') {
        await this.draftPlannedScriptCanvasScenes();
    } else if (action === 'draft-active-scene') {
        await this.generateScriptCanvasDraft();
    } else if (action === 'open-book-import') {
        this.openScriptCanvasBookImportPanel?.();
    } else if (action === 'upload-book-file') {
        this.openScriptCanvasBookUploadPicker?.();
    } else if (action === 'focus-book-import') {
        this.focusScriptCanvasBookImportPanel?.();
    } else if (action === 'import-book-pages') {
        this.importScriptCanvasBookText?.();
    } else if (action === 'draft-current-book-page') {
        await this.draftCurrentScriptCanvasBookPage?.();
    } else if (action === 'draft-next-book-page') {
        await this.draftNextScriptCanvasBookPage?.();
    } else if (action === 'draft-missing-book-pages') {
        await this.draftMissingScriptCanvasBookPages?.();
    } else if (action === 'suggest-sfx-markers') {
        await this.suggestScriptCanvasSfxMarkers?.();
    } else if (action === 'save-proposed-character-profile') {
        await this.saveScriptCanvasProposedCharacterProfiles?.({ profile: option.profile });
    } else if (action === 'save-proposed-character-profiles') {
        await this.saveScriptCanvasProposedCharacterProfiles?.();
    } else if (action === 'build-episode-timeline') {
        await this.buildScriptCanvasEpisodeTimeline();
    } else if (action === 'assign-voices' || action === 'use-existing-voice' || action === 'open-voices') {
        const readiness = this.getScriptCanvasVoiceReadiness?.() || {};
        this.switchPage?.('studio', { targetTab: 'script-canvas' });
        this.setStudioToolMode?.('voices');
        this.openScriptCanvasVoiceAssignmentModal?.((readiness.missingLabels || [])[0] || '');
    } else if (action === 'open-timeline') {
        this.scriptCanvasState.scriptCanvasTimelineExpanded = true;
        this.applyScriptCanvasTimelineState?.();
        this.revealScriptCanvasTimeline?.({ behavior: 'smooth', block: 'start' });
    } else if (action === 'place-timeline') {
        await this.generateScriptCanvasTimelineFromCanvas();
    } else if (action === 'detect-emotions') {
        await this.detectScriptCanvasChapterEmotions();
    } else if (action === 'detect-timeline-emotions') {
        await this.detectScriptCanvasTimelineEmotions({ onlyMissingTimelineVectors: true });
    } else if (action === 'generate-audio') {
        await this.generateScriptCanvasTimelineAudio();
    } else if (action === 'generate-neutral-audio') {
        await this.generateScriptCanvasTimelineAudio({ skipEmotionDetection: true });
    } else if (action === 'judge-audio') {
        await this.judgeScriptCanvasTimelineAudio();
    } else if (action === 'regenerate-unlocked') {
        await this.regenerateUnlockedScriptCanvasTimelineAudio();
    } else if (action === 'tighten-timeline') {
        await this.tightenScriptCanvasTimelineSpacing?.();
    } else if (action === 'apply-rewrite') {
        this.applyPendingScriptCanvasRewrite();
    } else if (action === 'discard-rewrite') {
        this.discardPendingScriptCanvasRewrite();
    } else if (action === 'apply-sfx-markers') {
        this.applyPendingScriptCanvasSfxMarkers?.();
    } else if (action === 'discard-sfx-markers') {
        this.discardPendingScriptCanvasSfxMarkers?.();
    } else if (action === 'open-sfx-studio') {
        this.switchPage?.('sfx', { mode: this.sfxState.sfxLibraryMode || 'home' });
    } else if (action === 'open-settings') {
        this.openScriptCanvasSettingsModal?.();
    }
};

IndexTTSApp.prototype.applyPendingScriptCanvasRewrite = function() {
    const editor = document.getElementById('script-canvas-editor');
    if (!editor || !this.scriptCanvasState.scriptCanvasPendingRewrite) return;

    const { selectionStart, selectionEnd, originalText, replacementText } = this.scriptCanvasState.scriptCanvasPendingRewrite;
    const currentSelectedText = editor.value.slice(selectionStart, selectionEnd);
    if (currentSelectedText !== originalText) {
        this.scriptCanvasState.scriptCanvasPendingRewrite = null;
        this.renderScriptCanvasPendingRewrite();
        this.showNotification('Warning', 'The canvas changed before the rewrite was applied, so the preview was cleared.', 'warning');
        return;
    }

    editor.value = `${editor.value.slice(0, selectionStart)}${replacementText}${editor.value.slice(selectionEnd)}`;
    const nextCursor = selectionStart + replacementText.length;
    editor.focus();
    editor.setSelectionRange(selectionStart, nextCursor);
    this.scriptCanvasState.scriptCanvasPendingRewrite = null;
    this.renderScriptCanvasPendingRewrite();
    this.updateScriptCanvasSelectionStatus();
    this.scheduleDraftSessionPersist();
    this.autosaveScriptCanvasProject?.({
        scriptText: this.getScriptCanvasCombinedText?.() || editor.value,
        reason: 'Autosaved applied rewrite',
    }).catch((error) => {
        console.warn('Failed to autosave applied Script Canvas rewrite:', error);
    });
    this.showNotification('Success', 'Applied the rewrite to the canvas', 'success');
};

IndexTTSApp.prototype.discardPendingScriptCanvasRewrite = function() {
    this.scriptCanvasState.scriptCanvasPendingRewrite = null;
    this.renderScriptCanvasPendingRewrite();
    this.scheduleDraftSessionPersist();
};

IndexTTSApp.prototype.clearScriptCanvasChat = function() {
    this.scriptCanvasState.scriptCanvasChatMessages = [];
    this.scriptCanvasState.scriptCanvasBrief = {};
    this.scriptCanvasState.scriptCanvasBriefQuestion = null;
    this.renderScriptCanvasChatMessages();
    this.scheduleDraftSessionPersist();
};

IndexTTSApp.prototype.copyScriptCanvasToClipboard = async function() {
    const content = this.getScriptCanvasCombinedText();
    if (!content.trim()) {
        this.showNotification('Warning', 'There is no script in the canvas yet.', 'warning');
        return;
    }

    try {
        await navigator.clipboard.writeText(content);
        this.showNotification('Success', 'Copied the script canvas text', 'success');
    } catch (error) {
        console.error('Failed to copy script canvas text:', error);
        this.showNotification('Error', 'Failed to copy script canvas text', 'error');
    }
};

IndexTTSApp.prototype.getScriptCanvasCombinedText = function() {
    this.syncActiveScriptCanvasChapterContent();

    const chapters = this.normalizeScriptCanvasChapters();
    if (!chapters.length) {
        return document.getElementById('script-canvas-editor')?.value || '';
    }

    return chapters
        .map((chapter) => this.getScriptCanvasChapterCombinedText(chapter).trim())
        .filter(Boolean)
        .join('\n\n');
};

IndexTTSApp.prototype.captureScriptCanvasState = function() {
    this.syncActiveScriptCanvasChapterContent();

    return {
        creativeMode: this.getScriptCanvasCreativeMode?.() || this.scriptCanvasState.scriptCanvasCreativeMode || 'script',
        title: document.getElementById('script-canvas-title')?.value?.trim() || '',
        scriptText: document.getElementById('script-canvas-editor')?.value || '',
        tone: document.getElementById('script-canvas-tone')?.value?.trim() || '',
        generationPreset: this.getScriptCanvasGenerationPresetName(),
        autoDetectedEmotionWeightDefault: this.getScriptCanvasAutoDetectedEmotionWeightDefault(),
        selectedCast: this.getScriptCanvasSelectedCast(),
        voiceAssignments: this.cloneProjectState(this.getScriptCanvasVoiceAssignments?.() || {}),
        chatMessages: Array.isArray(this.scriptCanvasState.scriptCanvasChatMessages) ? this.cloneProjectState(this.scriptCanvasState.scriptCanvasChatMessages) : [],
        brief: this.scriptCanvasState.scriptCanvasBrief && typeof this.scriptCanvasState.scriptCanvasBrief === 'object' ? this.cloneProjectState(this.scriptCanvasState.scriptCanvasBrief) : {},
        briefQuestion: this.scriptCanvasState.scriptCanvasBriefQuestion && typeof this.scriptCanvasState.scriptCanvasBriefQuestion === 'object'
            ? this.cloneProjectState(this.scriptCanvasState.scriptCanvasBriefQuestion)
            : null,
        proposedCharacterProfiles: Array.isArray(this.scriptCanvasState.scriptCanvasProposedCharacterProfiles)
            ? this.cloneProjectState(this.scriptCanvasState.scriptCanvasProposedCharacterProfiles)
            : [],
        episodeOutline: this.scriptCanvasState.scriptCanvasEpisodeOutline ? this.cloneProjectState(this.scriptCanvasState.scriptCanvasEpisodeOutline) : null,
        bookImportState: this.scriptCanvasState.scriptCanvasBookImportState && typeof this.scriptCanvasState.scriptCanvasBookImportState === 'object'
            ? this.cloneProjectState(this.scriptCanvasState.scriptCanvasBookImportState)
            : {},
        chapters: Array.isArray(this.scriptCanvasState.scriptCanvasChapters)
            ? this.scriptCanvasState.scriptCanvasChapters.map((chapter) => ({
                id: chapter.id,
                title: chapter.title,
                summary: chapter.summary || '',
                content: this.getScriptCanvasChapterCombinedText(chapter),
                autoDetectedEmotionWeight: this.getScriptCanvasChapterAutoDetectedEmotionWeight(chapter),
                timelineProjectId: this.getSelectedScriptCanvasScene(chapter)?.timelineProjectId || null,
                detectedEmotions: Array.isArray(this.getSelectedScriptCanvasScene(chapter)?.detectedEmotions)
                    ? this.cloneProjectState(this.getSelectedScriptCanvasScene(chapter).detectedEmotions)
                    : [],
                timelineSyncState: normalizeScriptCanvasTimelineSyncStateValue(
                    this.getSelectedScriptCanvasScene(chapter)?.timelineSyncState,
                ),
                selectedSceneId: chapter.selectedSceneId || this.getSelectedScriptCanvasScene(chapter)?.id || '',
                scenes: Array.isArray(chapter.scenes)
                    ? chapter.scenes.map((scene) => ({
                        id: scene.id,
                        title: scene.title,
                        content: scene.content || '',
                        summary: scene.summary || '',
                        narratorSetup: scene.narratorSetup || '',
                        targetLength: scene.targetLength || '',
                        sourceText: scene.sourceText || '',
                        sourceWordCount: Number(scene.sourceWordCount || 0),
                        sourcePageNumber: Number(scene.sourcePageNumber || 0),
                        bookImportId: scene.bookImportId || '',
                        bookImportMode: scene.bookImportMode || '',
                        narratorLabel: scene.narratorLabel || '',
                        draftStatus: scene.draftStatus || '',
                        autoDetectedEmotionWeight: normalizeScriptCanvasAutoDetectedEmotionWeightValue(
                            scene.autoDetectedEmotionWeight,
                            this.getScriptCanvasAutoDetectedEmotionWeightDefault(),
                        ),
                        timelineProjectId: scene.timelineProjectId || null,
                        detectedEmotions: Array.isArray(scene.detectedEmotions) ? this.cloneProjectState(scene.detectedEmotions) : [],
                        timelineSyncState: normalizeScriptCanvasTimelineSyncStateValue(scene.timelineSyncState),
                    }))
                    : [],
            }))
            : [],
        selectedChapterId: this.scriptCanvasState.selectedScriptCanvasChapterId || '',
        selectedSceneId: this.scriptCanvasState.selectedScriptCanvasSceneId || '',
    };
};

IndexTTSApp.prototype.applyScriptCanvasState = function(state = {}) {
    const titleInput = document.getElementById('script-canvas-title');
    const editor = document.getElementById('script-canvas-editor');
    const toneInput = document.getElementById('script-canvas-tone');

    const restoredMode = state.creativeMode
        || state.workflow_mode
        || state.use_case
        || state.brief?.workflow_mode
        || state.brief?.use_case
        || this.scriptCanvasState.scriptCanvasCreativeMode
        || 'script';
    this.setScriptCanvasCreativeMode?.(restoredMode, { render: false, persist: true });

    if (titleInput) titleInput.value = state.title || '';
    if (editor) editor.value = state.scriptText || '';
    if (toneInput) toneInput.value = state.tone || '';
    if (state.generationPreset || state.generation_preset) {
        this.updateScriptCanvasGenerationPresetUi?.(state.generationPreset || state.generation_preset);
    } else {
        this.updateScriptCanvasGenerationPresetUi?.(this.scriptCanvasState.scriptCanvasGenerationPreset);
    }

    this.scriptCanvasState.scriptCanvasAutoDetectedEmotionWeightDefault = normalizeScriptCanvasAutoDetectedEmotionWeightValue(
        state.autoDetectedEmotionWeightDefault,
    );
    this.scriptCanvasState.scriptCanvasSelectedCast = Array.isArray(state.selectedCast) ? state.selectedCast.slice() : [];
    this.scriptCanvasState.scriptCanvasVoiceAssignments = this.normalizeScriptCanvasVoiceAssignments?.(
        state.voiceAssignments || state.voice_assignments || {},
    ) || {};
    this.scriptCanvasState.scriptCanvasPendingVoiceAssignmentLabel = '';
    this.scriptCanvasState.scriptCanvasChatMessages = Array.isArray(state.chatMessages) ? this.cloneProjectState(state.chatMessages) : [];
    this.scriptCanvasState.scriptCanvasBrief = state.brief && typeof state.brief === 'object' ? this.cloneProjectState(state.brief) : {};
    this.scriptCanvasState.scriptCanvasBriefQuestion = state.briefQuestion && typeof state.briefQuestion === 'object'
        ? this.cloneProjectState(state.briefQuestion)
        : null;
    this.scriptCanvasState.scriptCanvasProposedCharacterProfiles = Array.isArray(state.proposedCharacterProfiles)
        ? this.cloneProjectState(state.proposedCharacterProfiles)
        : [];
    this.scriptCanvasState.scriptCanvasEpisodeOutline = state.episodeOutline && typeof state.episodeOutline === 'object'
        ? this.cloneProjectState(state.episodeOutline)
        : null;
    this.scriptCanvasState.scriptCanvasChapters = Array.isArray(state.chapters)
        ? state.chapters.map((chapter, chapterIndex) => ({
            id: chapter.id,
            title: chapter.title,
            summary: chapter.summary || '',
            selectedSceneId: chapter.selectedSceneId || '',
            scenes: this.normalizeScriptCanvasScenes(chapter, chapterIndex),
        }))
        : [];
    if (!this.scriptCanvasState.scriptCanvasChapters.length && (state.scriptText || '').trim()) {
        const restoredSceneTitle = String(state.title || '').trim() || 'Scene 1';
        this.scriptCanvasState.scriptCanvasChapters = [{
            id: `script-chapter-restored-${Date.now()}`,
            title: 'Chapter 1',
            scenes: [{
                id: createScriptCanvasCollectionId('script-scene'),
                title: restoredSceneTitle,
                content: state.scriptText || '',
                autoDetectedEmotionWeight: this.getScriptCanvasAutoDetectedEmotionWeightDefault(),
                timelineProjectId: null,
                detectedEmotions: [],
                timelineSyncState: null,
            }],
        }];
    }
    this.scriptCanvasState.selectedScriptCanvasChapterId = state.selectedChapterId || this.scriptCanvasState.scriptCanvasChapters[0]?.id || null;
    this.scriptCanvasState.selectedScriptCanvasSceneId = state.selectedSceneId || this.scriptCanvasState.scriptCanvasChapters[0]?.selectedSceneId || this.scriptCanvasState.scriptCanvasChapters[0]?.scenes?.[0]?.id || null;
    this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters(this.scriptCanvasState.scriptCanvasChapters);
    this.scriptCanvasState.scriptCanvasBookImportState = state.bookImportState && typeof state.bookImportState === 'object'
        ? this.cloneProjectState(state.bookImportState)
        : (this.scriptCanvasState.scriptCanvasBookImportState || {});
    this.scriptCanvasState.scriptCanvasPendingRewrite = null;
    this.loadSelectedScriptCanvasChapterIntoEditor({ focusEditor: false });
    this.applyScriptCanvasCreativeModeUi?.();
    this.renderScriptCanvasCastOptions();
    this.renderScriptCanvasChatMessages();
    this.renderScriptCanvasChapterList();
    this.renderScriptCanvasPendingRewrite();
    this.renderScriptCanvasLinePreview();
    this.updateScriptCanvasSelectionStatus();
    this.syncScriptCanvasTimelineForActiveChapter?.().catch((error) => {
        console.error('Failed to sync Script Canvas timeline from restored state:', error);
    });
};
