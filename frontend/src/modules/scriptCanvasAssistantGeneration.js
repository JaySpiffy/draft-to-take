import { createScriptCanvasCollectionId } from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';
import { SCRIPT_CANVAS_CREATIVE_MODES } from './scriptCanvasAssistantShared.js';

IndexTTSApp.prototype.renderScriptCanvasPendingRewrite = function() {
    const container = document.getElementById('script-canvas-pending-rewrite');
    const original = document.getElementById('script-canvas-pending-original');
    const suggested = document.getElementById('script-canvas-pending-suggested');
    if (!container || !original || !suggested) return;

    if (!this.scriptCanvasState.scriptCanvasPendingRewrite) {
        container.hidden = true;
        original.textContent = '';
        suggested.textContent = '';
        return;
    }

    container.hidden = false;
    original.textContent = this.scriptCanvasState.scriptCanvasPendingRewrite.originalText || '';
    suggested.textContent = this.scriptCanvasState.scriptCanvasPendingRewrite.replacementText || '';
};

IndexTTSApp.prototype.clearScriptCanvasPromptField = function({ focus = true } = {}) {
    const promptField = document.getElementById('script-canvas-user-prompt');
    if (!promptField) {
        return;
    }
    promptField.value = '';
    if (focus) {
        promptField.focus();
    }
};

IndexTTSApp.prototype.generateScriptCanvasDraft = async function(options = {}) {
    const promptField = document.getElementById('script-canvas-user-prompt');
    const editor = document.getElementById('script-canvas-editor');
    if (!promptField || !editor) return;

    const userPrompt = typeof options.userPrompt === 'string'
        ? options.userPrompt.trim()
        : promptField.value.trim();
    const briefPrompt = Object.keys(this.scriptCanvasState.scriptCanvasBrief || {}).length
        ? this.buildScriptCanvasPromptFromBrief?.()
        : '';
    const effectivePrompt = userPrompt || briefPrompt || this.buildScriptCanvasAutoPrompt();
    const promptSummary = userPrompt
        || `Generate lines for ${this.getSelectedScriptCanvasScene()?.title || 'the active scene'} using best defaults.`;

    this.scriptCanvasState.scriptCanvasLastSubmittedPrompt = userPrompt || effectivePrompt;
    this.clearScriptCanvasPromptField({ focus: false });
    this.appendScriptCanvasChatMessage('user', promptSummary);
    await this.ensureScriptAssistantReady();
    const signal = this.startScriptCanvasAssistantRequest('draft');
    const controller = this.scriptCanvasState.scriptCanvasAbortController;

    try {
        const details = await this.requestScriptCanvasDraft({
            user_prompt: effectivePrompt,
            current_script: editor.value || '',
            ...this.collectScriptCanvasRequestContext(),
        }, { signal });
        this.trackScriptAssistantRuntimeFromResult?.(details);

        if (!this.getSelectedScriptCanvasChapter()) {
            const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || SCRIPT_CANVAS_CREATIVE_MODES.script;
            this.scriptCanvasState.scriptCanvasChapters = [{
                id: createScriptCanvasCollectionId('script-chapter'),
                title: `${descriptor.chapterNoun} 1`,
                scenes: [{
                    id: createScriptCanvasCollectionId('script-scene'),
                    title: `${descriptor.sceneNoun} 1`,
                    content: '',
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
        }

        editor.value = details.script_text || '';
        this.syncActiveScriptCanvasChapterContent({ render: true });
        this.scriptCanvasState.scriptCanvasPendingRewrite = null;
        this.renderScriptCanvasPendingRewrite();
        this.updateScriptCanvasSelectionStatus();
        this.appendScriptCanvasChatMessage(
            'assistant',
            `Draft ready. ${details.line_count || 0} lines written with ${details.model || 'the selected model'}.`,
            [
                { label: 'Place Active Scene', action: 'place-timeline' },
                { label: 'Suggest SFX', action: 'suggest-sfx-markers' },
                { label: 'Change It', prompt: 'Please revise this draft. Make the weakest parts stronger while keeping the same speaker labels.' },
                { label: 'Add Direction', action: 'focus-prompt', prompt: 'Before production, I want to refine this direction: ' },
            ],
        );
        this.scheduleDraftSessionPersist();
        await this.autosaveScriptCanvasProject?.({
            prompt: effectivePrompt,
            scriptText: details.script_text || '',
            reason: 'Autosaved AI draft',
        });
        this.showNotification('Success', 'Script draft added to the canvas', 'success');
    } catch (error) {
        if (error?.name !== 'AbortError') {
            this.appendScriptCanvasChatMessage('assistant', error.message || 'The script assistant could not complete the draft.', [
                { label: 'Try Again', prompt: effectivePrompt },
                { label: 'Open Settings', action: 'open-settings' },
            ]);
            throw error;
        }
    } finally {
        if (typeof this.refreshScriptAssistantModels === 'function') {
            this.refreshScriptAssistantModels({ suppressNotifications: true }).catch((error) => {
                console.error('Failed to refresh script assistant models after draft generation:', error);
            });
        }
        this.finishScriptCanvasAssistantRequest(controller);
    }
};

IndexTTSApp.prototype.rewriteScriptCanvasSelection = async function(options = {}) {
    const promptField = document.getElementById('script-canvas-user-prompt');
    const editor = document.getElementById('script-canvas-editor');
    if (!promptField || !editor) return;

    const instruction = typeof options.instruction === 'string'
        ? options.instruction.trim()
        : promptField.value.trim();
    if (!instruction) {
        this.showNotification('Warning', 'Write what you want changed in the selected section.', 'warning');
        return;
    }

    const { selectionStart, selectionEnd, selectionText } = this.captureScriptCanvasSelection();
    if (!selectionText.trim()) {
        this.showNotification('Warning', 'Highlight the part of the script you want rewritten.', 'warning');
        return;
    }

    this.scriptCanvasState.scriptCanvasLastSubmittedPrompt = instruction;
    this.clearScriptCanvasPromptField({ focus: false });
    this.appendScriptCanvasChatMessage('user', instruction);
    await this.ensureScriptAssistantReady();
    const signal = this.startScriptCanvasAssistantRequest('rewrite');
    const controller = this.scriptCanvasState.scriptCanvasAbortController;

    try {
        const details = await this.requestScriptCanvasRewrite({
            instruction,
            script_text: editor.value,
            selection_text: selectionText,
            selection_start: selectionStart,
            selection_end: selectionEnd,
            preserve_speaker_labels: true,
            ...this.collectScriptCanvasRequestContext(),
        }, { signal });
        this.trackScriptAssistantRuntimeFromResult?.(details);

        this.scriptCanvasState.scriptCanvasPendingRewrite = {
            selectionStart,
            selectionEnd,
            originalText: selectionText,
            replacementText: details.replacement_text || '',
        };
        this.renderScriptCanvasPendingRewrite();
        this.appendScriptCanvasChatMessage(
            'assistant',
            `Rewrite ready. Review the suggestion on the right, then apply it if it feels right.`,
            [
                { label: 'Apply Rewrite', action: 'apply-rewrite' },
                { label: 'Discard', action: 'discard-rewrite' },
                { label: 'Change It Again', prompt: 'Please rewrite the selected part again, but make it more natural and easier for TTS.' },
            ],
        );
        this.scheduleDraftSessionPersist();
        this.showNotification('Success', 'Targeted rewrite suggestion ready', 'success');
    } catch (error) {
        if (error?.name !== 'AbortError') {
            this.appendScriptCanvasChatMessage('assistant', error.message || 'The script assistant could not complete the rewrite.', [
                { label: 'Try Again', prompt: instruction },
                { label: 'Open Settings', action: 'open-settings' },
            ]);
            throw error;
        }
    } finally {
        if (typeof this.refreshScriptAssistantModels === 'function') {
            this.refreshScriptAssistantModels({ suppressNotifications: true }).catch((error) => {
                console.error('Failed to refresh script assistant models after rewrite:', error);
            });
        }
        this.finishScriptCanvasAssistantRequest(controller);
    }
};

IndexTTSApp.prototype.getScriptCanvasRewriteScope = function() {
    const selectedScope = document.getElementById('script-canvas-rewrite-scope')?.value || 'auto';
    return ['auto', 'selected-text', 'active-scene', 'named-scene', 'whole-episode'].includes(selectedScope)
        ? selectedScope
        : 'auto';
};

IndexTTSApp.prototype.isScriptCanvasRevisionPrompt = function(prompt = '') {
    return /\b(rewrite|revise|change|adjust|fix|add|remove|expand|shorten|more lines|ending|final scene|make it|make the|clearer|funnier|stronger)\b/i.test(String(prompt || ''));
};

IndexTTSApp.prototype.getScriptCanvasSceneTargetsForInstruction = function(instruction = '', scope = this.getScriptCanvasRewriteScope?.() || 'auto') {
    const entries = this.getScriptCanvasFlatSceneEntries?.() || [];
    if (!entries.length) {
        return [];
    }

    const selectedChapter = this.getSelectedScriptCanvasChapter?.();
    const selectedScene = this.getSelectedScriptCanvasScene?.(selectedChapter);
    const activeEntry = entries.find((entry) => entry.chapter.id === selectedChapter?.id && entry.scene.id === selectedScene?.id)
        || entries.find((entry) => String(entry.scene?.content || '').trim())
        || entries[0];
    const draftedEntries = entries.filter((entry) => String(entry.scene?.content || '').trim());
    const targets = [];
    const addTarget = (entry) => {
        if (!entry) return;
        if (!targets.some((target) => target.chapter.id === entry.chapter.id && target.scene.id === entry.scene.id)) {
            targets.push(entry);
        }
    };

    if (scope === 'active-scene') {
        addTarget(activeEntry);
        return targets;
    }

    if (scope === 'whole-episode') {
        return draftedEntries.length ? draftedEntries : entries;
    }

    const normalizedInstruction = String(instruction || '');
    const chapterScenePattern = /chapter\s*(\d+)[^\n.]{0,100}?scene\s*(\d+)/gi;
    let match = chapterScenePattern.exec(normalizedInstruction);
    while (match) {
        const chapterNumber = Number.parseInt(match[1], 10);
        const sceneNumber = Number.parseInt(match[2], 10);
        addTarget(entries.find((entry) => (
            entry.chapterIndex === chapterNumber - 1
            && entry.sceneIndex === sceneNumber - 1
        )));
        match = chapterScenePattern.exec(normalizedInstruction);
    }

    if (scope === 'named-scene' && !targets.length) {
        const sceneOnlyMatch = normalizedInstruction.match(/\bscene\s*(\d+)\b/i);
        if (sceneOnlyMatch && activeEntry) {
            const sceneNumber = Number.parseInt(sceneOnlyMatch[1], 10);
            addTarget(entries.find((entry) => (
                entry.chapter.id === activeEntry.chapter.id
                && entry.sceneIndex === sceneNumber - 1
            )));
        }
    }

    if (/\b(final scene|ending|epilogue|last scene)\b/i.test(normalizedInstruction)) {
        addTarget(entries[entries.length - 1]);
    }

    if (targets.length) {
        return targets;
    }

    if (scope === 'named-scene') {
        return [];
    }

    if (/\b(whole episode|full episode|all scenes|every scene)\b/i.test(normalizedInstruction)) {
        return draftedEntries.length ? draftedEntries : entries;
    }

    addTarget(activeEntry);
    return targets;
};

IndexTTSApp.prototype.reviseScriptCanvasScenesFromPrompt = async function(options = {}) {
    const promptField = document.getElementById('script-canvas-user-prompt');
    const editor = document.getElementById('script-canvas-editor');
    if (!promptField || !editor) return;

    const instruction = typeof options.instruction === 'string'
        ? options.instruction.trim()
        : promptField.value.trim();
    if (!instruction) {
        this.showNotification('Warning', 'Write what you want changed first.', 'warning');
        return;
    }

    const scope = options.scope || this.getScriptCanvasRewriteScope?.() || 'auto';
    const targets = this.getScriptCanvasSceneTargetsForInstruction?.(instruction, scope) || [];
    if (!targets.length) {
        this.showNotification('Warning', 'Choose a rewrite scope or name a scene, for example Chapter 2 Scene 2.', 'warning');
        return;
    }

    const originalChapterId = this.scriptCanvasState.selectedScriptCanvasChapterId;
    const originalSceneId = this.scriptCanvasState.selectedScriptCanvasSceneId;

    this.scriptCanvasState.scriptCanvasLastSubmittedPrompt = instruction;
    this.clearScriptCanvasPromptField({ focus: false });
    this.appendScriptCanvasChatMessage('user', instruction);
    await this.ensureScriptAssistantReady();
    const signal = this.startScriptCanvasAssistantRequest('rewrite');
    const controller = this.scriptCanvasState.scriptCanvasAbortController;

    try {
        const revisedScenes = [];
        for (const target of targets) {
            if (signal.aborted) {
                throw new DOMException('Script Canvas request stopped', 'AbortError');
            }
            this.scriptCanvasState.selectedScriptCanvasChapterId = target.chapter.id;
            this.scriptCanvasState.selectedScriptCanvasSceneId = target.scene.id;
            this.loadSelectedScriptCanvasChapterIntoEditor({ focusEditor: false });
            const scenePrompt = [
                `Revise only Chapter ${target.chapterIndex + 1}, Scene ${target.sceneIndex + 1}: "${target.scene.title || `Scene ${target.sceneIndex + 1}`}".`,
                `User change request: ${instruction}`,
                'Preserve the episode structure and all other scenes.',
                'Return the complete revised scene only, in exact Speaker: line format.',
                'Keep lines short, natural, and under 18 words where possible.',
            ].join(' ');
            const details = await this.requestScriptCanvasDraft({
                user_prompt: scenePrompt,
                current_script: target.scene.content || '',
                ...this.collectScriptCanvasRequestContext(),
                current_chapter_title: target.chapter.title || '',
                current_scene_title: target.scene.title || '',
                scene_position: `Chapter ${target.chapterIndex + 1}, Scene ${target.sceneIndex + 1}`,
            }, { signal });
            this.trackScriptAssistantRuntimeFromResult?.(details);
            const revisedText = details.script_text || details.scriptText || details.text || '';
            if (!revisedText.trim()) {
                continue;
            }
            this.setScriptCanvasSceneContent(target.chapter.id, target.scene.id, revisedText);
            revisedScenes.push({
                title: `${target.chapter.title || `Chapter ${target.chapterIndex + 1}`} / ${target.scene.title || `Scene ${target.sceneIndex + 1}`}`,
                lineCount: details.line_count || this.parseScriptCanvasSpeakerLines(revisedText).length,
            });
        }

        this.scriptCanvasState.selectedScriptCanvasChapterId = this.scriptCanvasState.scriptCanvasChapters.some((chapter) => chapter.id === originalChapterId)
            ? originalChapterId
            : (this.scriptCanvasState.scriptCanvasChapters[0]?.id || null);
        const selectedChapter = this.getSelectedScriptCanvasChapter?.();
        this.scriptCanvasState.selectedScriptCanvasSceneId = selectedChapter?.scenes?.some((scene) => scene.id === originalSceneId)
            ? originalSceneId
            : (selectedChapter?.selectedSceneId || selectedChapter?.scenes?.[0]?.id || null);
        this.loadSelectedScriptCanvasChapterIntoEditor({ focusEditor: false });
        this.renderScriptCanvasChapterList?.();
        this.renderScriptCanvasLinePreview?.();
        this.scriptCanvasState.scriptCanvasPendingRewrite = null;
        this.renderScriptCanvasPendingRewrite?.();
        this.scheduleDraftSessionPersist?.();
        await this.autosaveScriptCanvasProject?.({
            outline: this.scriptCanvasState.scriptCanvasEpisodeOutline,
            prompt: instruction,
            scriptText: this.getScriptCanvasCombinedText?.() || '',
            reason: 'Autosaved scoped Script Canvas rewrite',
        });

        const summary = revisedScenes.length
            ? revisedScenes.map((scene) => `${scene.title} (${scene.lineCount} lines)`).join('; ')
            : 'No scenes returned revised text.';
        this.appendScriptCanvasChatMessage(
            'assistant',
            `Scoped rewrite complete: ${summary}`,
            [
                { label: 'Build Full Episode Timeline', action: 'build-episode-timeline' },
                { label: 'Detect Active Scene Emotions', action: 'detect-emotions' },
                { label: 'Change Another Scene', action: 'focus-prompt', prompt: 'Change Chapter __ Scene __ like this: ' },
            ],
        );
        this.showNotification('Success', `Revised ${revisedScenes.length || targets.length} scene${(revisedScenes.length || targets.length) === 1 ? '' : 's'} without replacing the whole episode.`, 'success');
    } catch (error) {
        if (error?.name !== 'AbortError') {
            this.appendScriptCanvasChatMessage('assistant', error.message || 'The scoped rewrite could not be completed.', [
                { label: 'Try Again', prompt: instruction },
                { label: 'Rewrite Selected Text', action: 'focus-prompt', prompt: 'Rewrite the selected section: ' },
            ]);
            throw error;
        }
    } finally {
        if (typeof this.refreshScriptAssistantModels === 'function') {
            this.refreshScriptAssistantModels({ suppressNotifications: true }).catch((error) => {
                console.error('Failed to refresh script assistant models after scoped rewrite:', error);
            });
        }
        this.finishScriptCanvasAssistantRequest(controller);
    }
};

IndexTTSApp.prototype.suggestScriptCanvasSfxMarkers = async function(options = {}) {
    const editor = document.getElementById('script-canvas-editor');
    const promptField = document.getElementById('script-canvas-user-prompt');
    if (!editor) {
        return;
    }

    this.syncActiveScriptCanvasChapterContent?.({ render: true });
    const scriptText = String(editor.value || '').trim();
    if (!scriptText) {
        this.showNotification?.('Warning', 'Draft or write a scene before asking for SFX markers.', 'warning');
        return;
    }

    const instruction = String(
        options.instruction
        || options.userPrompt
        || promptField?.value?.trim()
        || 'Suggest sparse SFX, ambience, and music cue markers for this scene. Use ambience for scene-wide beds and let me approve them before generation.',
    ).trim();

    this.scriptCanvasState.scriptCanvasLastSubmittedPrompt = instruction;
    this.clearScriptCanvasPromptField({ focus: false });
    this.appendScriptCanvasChatMessage('user', instruction);
    await this.ensureScriptAssistantReady();
    const signal = this.startScriptCanvasAssistantRequest('sfx');
    const controller = this.scriptCanvasState.scriptCanvasAbortController;

    try {
        const details = await this.requestScriptCanvasSoundDesign({
            current_script: scriptText,
            user_prompt: instruction,
            ...this.collectScriptCanvasRequestContext(),
        }, { signal });
        this.trackScriptAssistantRuntimeFromResult?.(details);

        const suggestedText = details.script_text || details.scriptText || '';
        const cueCount = Number(details.cue_count || details.cueCount || 0);
        if (!suggestedText.trim()) {
            throw new Error('The script assistant did not return usable SFX markers.');
        }

        this.scriptCanvasState.scriptCanvasPendingSfxPass = {
            originalText: scriptText,
            replacementText: suggestedText,
            cues: Array.isArray(details.cues) ? details.cues : [],
            cueCount,
        };
        this.appendScriptCanvasChatMessage(
            'assistant',
            `Sound-design pass ready with ${cueCount} cue${cueCount === 1 ? '' : 's'} across SFX, ambience, and music. Review them in the script, then apply before placing the timeline.`,
            [
                { label: 'Apply Sound Markers', action: 'apply-sfx-markers' },
                { label: 'Change Suggestions', action: 'focus-prompt', prompt: 'Change the sound markers like this: ' },
                { label: 'Discard', action: 'discard-sfx-markers' },
            ],
        );
        this.showNotification?.('Success', `Suggested ${cueCount} sound cue${cueCount === 1 ? '' : 's'} for review.`, 'success');
    } catch (error) {
        if (error?.name !== 'AbortError') {
            this.appendScriptCanvasChatMessage('assistant', error.message || 'The sound-design pass could not complete.', [
                { label: 'Try Again', action: 'suggest-sfx-markers', prompt: instruction },
                { label: 'Open SFX Studio', action: 'open-sfx-studio' },
            ]);
            throw error;
        }
    } finally {
        if (typeof this.refreshScriptAssistantModels === 'function') {
            this.refreshScriptAssistantModels({ suppressNotifications: true }).catch((error) => {
                console.error('Failed to refresh script assistant models after SFX marker pass:', error);
            });
        }
        this.finishScriptCanvasAssistantRequest(controller);
    }
};

IndexTTSApp.prototype.applyPendingScriptCanvasSfxMarkers = function() {
    const editor = document.getElementById('script-canvas-editor');
    if (!editor || !this.scriptCanvasState.scriptCanvasPendingSfxPass) {
        return;
    }

    const { originalText, replacementText, cueCount } = this.scriptCanvasState.scriptCanvasPendingSfxPass;
    if (editor.value.trim() !== String(originalText || '').trim()) {
        this.scriptCanvasState.scriptCanvasPendingSfxPass = null;
        this.showNotification?.('Warning', 'The scene changed before sound markers were applied, so the suggestion was cleared.', 'warning');
        return;
    }

    editor.value = replacementText || '';
    this.scriptCanvasState.scriptCanvasPendingSfxPass = null;
    this.syncActiveScriptCanvasChapterContent?.({ render: true });
    this.renderScriptCanvasLinePreview?.();
    this.updateScriptCanvasSelectionStatus?.();
    this.scheduleDraftSessionPersist?.();
    this.appendScriptCanvasChatMessage('assistant', `Applied ${cueCount || 0} sound cue marker${cueCount === 1 ? '' : 's'} to the active scene. Place the timeline next to create cue placeholders.`, [
        { label: 'Place Active Scene', action: 'place-timeline' },
        { label: 'Open SFX Studio', action: 'open-sfx-studio' },
        { label: 'Change Script', action: 'focus-prompt', prompt: 'Adjust the marked scene like this: ' },
    ]);
    this.showNotification?.('Success', 'Sound markers applied to the active scene.', 'success');
};

IndexTTSApp.prototype.discardPendingScriptCanvasSfxMarkers = function() {
    this.scriptCanvasState.scriptCanvasPendingSfxPass = null;
    this.appendScriptCanvasChatMessage('assistant', 'Discarded the pending sound marker pass.', [
        { label: 'Suggest Sound Cues Again', action: 'suggest-sfx-markers' },
        { label: 'Open SFX Studio', action: 'open-sfx-studio' },
    ]);
};

IndexTTSApp.prototype.sendScriptCanvasChatMessage = async function() {
    const promptField = document.getElementById('script-canvas-user-prompt');
    const prompt = promptField?.value?.trim() || '';
    if (!prompt) {
        this.showNotification('Warning', 'Type a message for the Script Canvas assistant first.', 'warning');
        return;
    }

    const { selectionText } = this.captureScriptCanvasSelection();
    if (selectionText.trim()) {
        await this.rewriteScriptCanvasSelection({ instruction: prompt });
        return;
    }

    if (this.scriptCanvasState.scriptCanvasBriefQuestion) {
        await this.clarifyScriptCanvasBrief({ userPrompt: prompt });
        return;
    }

    if (this.shouldPlanScriptCanvasEpisodePrompt?.(prompt)) {
        await this.planScriptCanvasEpisode({ userPrompt: prompt });
        return;
    }

    if (this.shouldStartScriptCanvasBriefBuilder?.(prompt)) {
        await this.clarifyScriptCanvasBrief({ userPrompt: prompt });
        return;
    }

    if (this.isScriptCanvasRevisionPrompt?.(prompt) && this.getScriptCanvasFlatSceneEntries?.().some((entry) => String(entry.scene?.content || '').trim())) {
        await this.reviseScriptCanvasScenesFromPrompt({ instruction: prompt });
        return;
    }

    await this.generateScriptCanvasDraft({ userPrompt: prompt });
};

IndexTTSApp.prototype.planScriptCanvasEpisode = async function(options = {}) {
    const promptField = document.getElementById('script-canvas-user-prompt');
    const editor = document.getElementById('script-canvas-editor');
    if (!promptField || !editor) return;

    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || SCRIPT_CANVAS_CREATIVE_MODES.script;
    const briefPrompt = Object.keys(this.scriptCanvasState.scriptCanvasBrief || {}).length
        ? this.buildScriptCanvasPromptFromBrief?.()
        : '';
    const userPrompt = (typeof options.userPrompt === 'string' ? options.userPrompt.trim() : promptField.value.trim())
        || briefPrompt
        || `Plan a ${descriptor.title} project with clear ${descriptor.chapterNoun.toLowerCase()} and ${descriptor.sceneNoun.toLowerCase()} beats.`;
    this.scriptCanvasState.scriptCanvasLastSubmittedPrompt = userPrompt;
    this.rememberScriptCanvasEpisodeTargets?.(userPrompt);
    this.clearScriptCanvasPromptField({ focus: false });
    this.appendScriptCanvasChatMessage('user', userPrompt);
    await this.ensureScriptAssistantReady();
    const signal = this.startScriptCanvasAssistantRequest('outline');
    const controller = this.scriptCanvasState.scriptCanvasAbortController;

    try {
        const details = await this.requestScriptCanvasOutline({
            user_prompt: userPrompt,
            current_script: this.getScriptCanvasCombinedText(),
            ...this.collectScriptCanvasRequestContext(),
        }, { signal });
        this.trackScriptAssistantRuntimeFromResult?.(details);
        this.applyScriptCanvasOutline(details.outline || {});
        const proposedProfiles = this.normalizeScriptCanvasProposedCharacterProfiles?.(
            details.proposed_character_profiles
                || details.proposedCharacterProfiles
                || details.outline?.proposed_character_profiles
                || details.outline?.proposedCharacterProfiles
                || [],
        ) || [];
        if (proposedProfiles.length) {
            this.scriptCanvasState.scriptCanvasProposedCharacterProfiles = proposedProfiles;
        }
        const profileOptions = this.buildScriptCanvasCharacterProfileOptions?.(this.scriptCanvasState.scriptCanvasProposedCharacterProfiles || []) || [];
        const assistantText = `${descriptor.plannedReadyText} ${details.chapter_count || 0} ${(details.chapter_count === 1 ? descriptor.chapterNoun : descriptor.chapterPlural).toLowerCase()} and ${details.scene_count || 0} ${(details.scene_count === 1 ? descriptor.sceneNoun : descriptor.scenePlural).toLowerCase()} are now in the canvas.`
            + (profileOptions.length ? ` I also suggested ${profileOptions.length} character profile${profileOptions.length === 1 ? '' : 's'} you can save before drafting.` : '');
        this.appendScriptCanvasChatMessage(
            'assistant',
            assistantText,
            [
                ...(profileOptions.length ? [{ label: 'Save All Profiles', action: 'save-proposed-character-profiles' }] : []),
                { label: `Draft Planned ${descriptor.scenePlural}`, action: 'draft-planned-scenes' },
                { label: 'Plan SFX Later', action: 'focus-prompt', prompt: 'After drafting, remind me to add SFX markers for: ' },
                { label: 'Refine Plan', prompt: `Please adjust the plan. Keep the same ${descriptor.chapterNoun.toLowerCase()} and ${descriptor.sceneNoun.toLowerCase()} count, but improve the structure.` },
                { label: 'Add Direction', action: 'focus-prompt', prompt: `Before drafting the ${descriptor.scenePlural.toLowerCase()}, I want to refine this direction: ` },
                ...profileOptions,
            ],
        );
        await this.autosaveScriptCanvasProject?.({
            outline: details.outline || {},
            prompt: userPrompt,
            reason: 'Autosaved AI episode plan',
        });
        this.showNotification('Success', 'Episode plan added to Script Canvas', 'success');
    } catch (error) {
        if (error?.name !== 'AbortError') {
            this.appendScriptCanvasChatMessage('assistant', error.message || 'The script assistant could not plan the episode.', [
                { label: 'Try Again', prompt: userPrompt },
                { label: 'Open Settings', action: 'open-settings' },
            ]);
            throw error;
        }
    } finally {
        if (typeof this.refreshScriptAssistantModels === 'function') {
            this.refreshScriptAssistantModels({ suppressNotifications: true }).catch((error) => {
                console.error('Failed to refresh script assistant models after outline generation:', error);
            });
        }
        this.finishScriptCanvasAssistantRequest(controller);
    }
};
