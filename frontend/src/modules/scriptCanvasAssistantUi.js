// Script Canvas assistant chat shell and request controls.

IndexTTSApp.prototype.getScriptCanvasSelectedCast = function() {
    return Array.from(document.querySelectorAll('#script-canvas-cast-list input[type="checkbox"]:checked'))
        .map((input) => input.value)
        .filter(Boolean);
};

IndexTTSApp.prototype.captureScriptCanvasSelection = function() {
    const editor = document.getElementById('script-canvas-editor');
    if (!editor) {
        return { selectionStart: 0, selectionEnd: 0, selectionText: '' };
    }

    const selectionStart = Number(editor.selectionStart || 0);
    const selectionEnd = Number(editor.selectionEnd || 0);
    const selectionText = selectionEnd > selectionStart ? editor.value.slice(selectionStart, selectionEnd) : '';
    return { selectionStart, selectionEnd, selectionText };
};

IndexTTSApp.prototype.updateScriptCanvasSelectionStatus = function() {
    const status = document.getElementById('script-canvas-selection-status');
    if (!status) return;

    const { selectionText } = this.captureScriptCanvasSelection();
    this.syncActiveScriptCanvasChapterContent({ render: true });

    if (!selectionText.trim()) {
        status.textContent = this.isScriptCanvasAiThreadEnabled?.() !== false
            ? 'Highlight part of the script to ask the experimental AI Thread for a targeted rewrite.'
            : 'Edit speaker lines directly, then use the next-action strip to place, generate, judge, and export.';
        return;
    }

    const lineCount = selectionText.split(/\r?\n/).filter((line) => line.trim()).length || 1;
    const charCount = selectionText.length;
    status.textContent = `Selected ${lineCount} line${lineCount === 1 ? '' : 's'} and ${charCount} character${charCount === 1 ? '' : 's'}.`;
};

IndexTTSApp.prototype.renderScriptCanvasChatMessages = function() {
    const container = document.getElementById('script-canvas-chat-messages');
    if (!container) return;

    container.innerHTML = '';

    if (this.isScriptCanvasAiThreadEnabled?.() === false) {
        return;
    }

    if (!Array.isArray(this.scriptCanvasState.scriptCanvasChatMessages) || !this.scriptCanvasState.scriptCanvasChatMessages.length) {
        const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || null;
        container.innerHTML = `
            <div class="empty-state compact-empty-state">
                <i class="fas fa-comments"></i>
                <p>${descriptor?.starterEmpty || 'Tell the assistant what you want. It will plan, draft, rewrite, and offer the next choices here.'}</p>
                <div class="script-canvas-message-options script-canvas-starter-options"></div>
            </div>
        `;
        this.renderScriptCanvasQuickChoiceButtons(
            container.querySelector('.script-canvas-starter-options'),
            this.getScriptCanvasStarterChoices(),
        );
        return;
    }

    this.scriptCanvasState.scriptCanvasChatMessages.forEach((message) => {
        const item = document.createElement('div');
        item.className = `script-canvas-message ${message.role || 'assistant'}`;
        item.innerHTML = `
            <div class="script-canvas-message-role">${message.role === 'user' ? 'You' : 'Assistant'}</div>
            <div class="script-canvas-message-text"></div>
            <div class="script-canvas-message-options"></div>
        `;
        const textContainer = item.querySelector('.script-canvas-message-text');
        if (textContainer) {
            textContainer.textContent = message.content || '';
        }
        const optionsContainer = item.querySelector('.script-canvas-message-options');
        this.renderScriptCanvasQuickChoiceButtons(optionsContainer, message.options);
        container.appendChild(item);
    });

    container.scrollTop = container.scrollHeight;
};

IndexTTSApp.prototype.getScriptCanvasStarterChoices = function() {
    const mode = this.getScriptCanvasCreativeMode?.() || 'script';
    if (mode === 'audiobook') {
        return [
            {
                label: 'Build Audiobook Brief',
                action: 'clarify-script-brief',
                prompt: 'Help me build an audiobook brief before drafting pages.',
            },
            {
                label: 'Draft From Story Notes',
                action: 'focus-prompt',
                prompt: 'Draft an audiobook page from this story idea: ',
            },
            {
                label: 'Upload Book',
                action: 'open-book-import',
            },
            {
                label: 'Rewrite Selected Narration',
                action: 'focus-prompt',
                prompt: 'Rewrite the selected narration so it has better audiobook pacing: ',
            },
        ];
    }
    if (mode === 'speech') {
        return [
            {
                label: 'Build Speech Brief',
                action: 'clarify-script-brief',
                prompt: 'Help me build a speech brief before drafting sections.',
            },
            {
                label: 'Draft From Speech Goal',
                action: 'focus-prompt',
                prompt: 'Draft a speech section from this goal: ',
            },
            {
                label: 'Rewrite Selected Beat',
                action: 'focus-prompt',
                prompt: 'Rewrite the selected speech beat so it sounds more natural aloud: ',
            },
        ];
    }
    return [
        {
            label: 'Build A Brief',
            action: 'clarify-script-brief',
            prompt: 'Help me build a script brief before drafting.',
        },
        {
            label: 'Draft From My Prompt',
            action: 'focus-prompt',
            prompt: 'Draft a script from this idea: ',
        },
        {
            label: 'Rewrite Selected Text',
            action: 'focus-prompt',
            prompt: 'Rewrite the selected section so it sounds more natural for TTS: ',
        },
    ];
};

IndexTTSApp.prototype.getScriptCanvasQuickChoiceState = function() {
    const editorText = document.getElementById('script-canvas-editor')?.value || '';
    const combinedText = typeof this.getScriptCanvasCombinedText === 'function'
        ? this.getScriptCanvasCombinedText()
        : editorText;
    const scriptText = `${combinedText}\n${editorText}`;
    const chapters = typeof this.normalizeScriptCanvasChapters === 'function'
        ? this.normalizeScriptCanvasChapters()
        : [];
    const activeChapter = this.getSelectedScriptCanvasChapter?.();
    const activeScene = this.getSelectedScriptCanvasScene?.(activeChapter);
    const hasTimelineSegments = Object.values(this.timelineState.currentTimelineProject?.tracks || {})
        .some((track) => Array.isArray(track?.segments) && track.segments.length > 0);
    const scenes = chapters.flatMap((chapter) => Array.isArray(chapter?.scenes) ? chapter.scenes : []);
    const timelineSyncKind = String(activeScene?.timelineSyncState?.kind || activeChapter?.timelineSyncState?.kind || '');
    const hasProposedCharacterProfiles = Array.isArray(this.scriptCanvasState.scriptCanvasProposedCharacterProfiles)
        && this.scriptCanvasState.scriptCanvasProposedCharacterProfiles.length > 0;

    return {
        hasScript: /^\s*[^:\n]{1,60}:\s*\S/m.test(scriptText),
        hasOutline: scenes.length > 0,
        hasUndraftedScenes: scenes.some((scene) => !String(scene?.content || '').trim()),
        hasDraftedScenes: scenes.some((scene) => String(scene?.content || '').trim()),
        hasTimeline: Boolean(activeScene?.timelineProjectId || this.timelineState.currentTimelineProjectId || hasTimelineSegments),
        hasTimelineNeedsRebuild: timelineSyncKind === 'needs-rebuild',
        hasPendingRewrite: Boolean(this.scriptCanvasState.scriptCanvasPendingRewrite),
        hasProposedCharacterProfiles,
    };
};

IndexTTSApp.prototype.shouldShowScriptCanvasQuickChoice = function(option = {}, state = null) {
    const action = option.action || '';
    const quickChoiceState = state || this.getScriptCanvasQuickChoiceState();

    if (!action) {
        return Boolean(option.prompt || option.label);
    }

    if (['focus-prompt', 'plan-episode', 'open-settings', 'open-sfx-studio', 'clarify-script-brief', 'answer-brief-question', 'plan-from-brief', 'draft-from-brief', 'draft-active-scene-from-brief'].includes(action)) {
        return true;
    }
    if (action === 'suggest-sfx-markers') {
        return quickChoiceState.hasScript || quickChoiceState.hasDraftedScenes;
    }
    if (action === 'apply-sfx-markers' || action === 'discard-sfx-markers') {
        return Boolean(this.scriptCanvasState.scriptCanvasPendingSfxPass);
    }
    if (action === 'draft-planned-scenes') {
        return quickChoiceState.hasOutline && quickChoiceState.hasUndraftedScenes;
    }
    if (action === 'draft-active-scene') {
        return quickChoiceState.hasScript || quickChoiceState.hasOutline;
    }
    if (action === 'save-proposed-character-profiles' || action === 'save-proposed-character-profile') {
        return quickChoiceState.hasProposedCharacterProfiles;
    }
    if (action === 'build-episode-timeline') {
        return quickChoiceState.hasScript || quickChoiceState.hasDraftedScenes;
    }
    if (action === 'place-timeline') {
        return quickChoiceState.hasScript && (!quickChoiceState.hasTimeline || quickChoiceState.hasTimelineNeedsRebuild);
    }
    if (action === 'detect-emotions') {
        return quickChoiceState.hasScript && quickChoiceState.hasTimeline;
    }
    if (action === 'detect-timeline-emotions') {
        return quickChoiceState.hasTimeline;
    }
    if (['generate-audio', 'judge-audio', 'regenerate-unlocked', 'open-timeline'].includes(action)) {
        return quickChoiceState.hasTimeline;
    }
    if (action === 'apply-rewrite' || action === 'discard-rewrite') {
        return quickChoiceState.hasPendingRewrite;
    }
    if (action === 'noop') {
        return false;
    }

    return true;
};

IndexTTSApp.prototype.getVisibleScriptCanvasQuickChoices = function(options = []) {
    if (!Array.isArray(options)) {
        return [];
    }
    const state = this.getScriptCanvasQuickChoiceState();
    const visible = options
        .filter((option) => this.shouldShowScriptCanvasQuickChoice(option, state));
    const limit = visible.some((option) => option.kind === 'character' || option.kind === 'character-profile') ? 9 : 3;
    return visible.slice(0, limit);
};

IndexTTSApp.prototype.renderScriptCanvasQuickChoiceButtons = function(container, options = []) {
    if (!container || !Array.isArray(options) || !options.length) {
        return;
    }

    const visibleOptions = this.getVisibleScriptCanvasQuickChoices(options);
    if (!visibleOptions.length) {
        container.hidden = true;
        return;
    }
    container.hidden = false;

    visibleOptions.forEach((option) => {
        if (option.kind === 'character' || option.kind === 'character-profile') {
            const card = document.createElement('div');
            card.className = 'script-canvas-character-choice';
            const label = option.scriptLabel || option.label || 'Character';
            const filename = option.speakerFilename || option.voiceFilename || '';
            const aliases = Array.isArray(option.roleAliases) ? option.roleAliases.filter(Boolean).slice(0, 3) : [];
            const isProposal = option.kind === 'character-profile';
            card.innerHTML = `
                <div class="script-canvas-character-choice-main">
                    <strong></strong>
                    <span></span>
                    <small></small>
                </div>
                <div class="script-canvas-character-choice-actions">
                    <button type="button" class="script-canvas-character-preview"><i class="fas fa-play"></i> Play</button>
                    <button type="button" class="script-canvas-character-select"><i class="fas fa-plus"></i> Select</button>
                </div>
            `;
            card.querySelector('strong').textContent = label;
            card.querySelector('span').textContent = option.description || filename || (isProposal ? 'AI-suggested character profile' : 'Local character voice');
            card.querySelector('small').textContent = aliases.length ? `Aliases: ${aliases.join(', ')}` : (isProposal ? 'Save this as a reusable character.' : 'Adds this exact speaker label to the brief.');
            const previewButton = card.querySelector('.script-canvas-character-preview');
            previewButton.disabled = !filename;
            previewButton.addEventListener('click', (event) => {
                event.stopPropagation();
                this.playSpeakerByName?.(filename).catch((error) => {
                    console.error('Failed to play character preview:', error);
                    this.showNotification?.('Error', 'Could not play that character voice.', 'error');
                });
            });
            const selectButton = card.querySelector('.script-canvas-character-select');
            selectButton.innerHTML = isProposal ? '<i class="fas fa-save"></i> Save' : '<i class="fas fa-plus"></i> Select';
            selectButton.addEventListener('click', () => {
                this.handleScriptCanvasQuickChoice(option).catch((error) => {
                    console.error('Failed to select Script Canvas character choice:', error);
                });
            });
            container.appendChild(card);
            return;
        }

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'script-canvas-quick-choice';
        button.textContent = option.label || option.prompt || 'Use';
        button.addEventListener('click', () => {
            this.handleScriptCanvasQuickChoice(option).catch((error) => {
                console.error('Failed to handle Script Canvas quick choice:', error);
            });
        });
        container.appendChild(button);
    });
};

IndexTTSApp.prototype.appendScriptCanvasChatMessage = function(role, content, options = []) {
    const cleaned = String(content || '').trim();
    if (!cleaned) return;

    this.scriptCanvasState.scriptCanvasChatMessages = Array.isArray(this.scriptCanvasState.scriptCanvasChatMessages) ? this.scriptCanvasState.scriptCanvasChatMessages : [];
    const resolvedOptions = Array.isArray(options) ? options : [];
    const questionOptions = !resolvedOptions.length
        && role === 'assistant'
        && /\?\s*$|\b(would you|do you want|should i|shall i)\b/i.test(cleaned)
        ? [
            { label: 'Yes', prompt: 'Yes, please proceed.' },
            { label: 'No', prompt: 'No, do not proceed yet.' },
            { label: 'Change It', prompt: 'Please change it first. Here is what I want different: ' },
        ]
        : [];
    this.scriptCanvasState.scriptCanvasChatMessages.push({
        role,
        content: cleaned,
        options: resolvedOptions.length ? resolvedOptions : questionOptions,
    });
    this.renderScriptCanvasChatMessages();
};

IndexTTSApp.prototype.startScriptCanvasAssistantRequest = function(activity = 'chat') {
    if (this.scriptCanvasState.scriptCanvasAbortController) {
        this.scriptCanvasState.scriptCanvasAbortController.abort();
    }
    this.clearScriptAssistantIdleUnloadTimer?.();
    this.scriptCanvasState.scriptCanvasAbortController = new AbortController();
    this.setScriptCanvasBusyState(true, activity);
    return this.scriptCanvasState.scriptCanvasAbortController.signal;
};

IndexTTSApp.prototype.finishScriptCanvasAssistantRequest = function(controller) {
    if (!controller || this.scriptCanvasState.scriptCanvasAbortController === controller) {
        this.scriptCanvasState.scriptCanvasAbortController = null;
        this.setScriptCanvasBusyState(false);
        const selectedModelId = this.getScriptAssistantSelectedModelId?.() || '';
        if (
            selectedModelId
            && this.isScriptAssistantAutoLoadedModel?.(selectedModelId)
            && this.isScriptAssistantIdleUnloadEnabled?.()
        ) {
            this.scheduleScriptAssistantIdleUnload?.({ modelId: selectedModelId });
        }
    }
};

IndexTTSApp.prototype.stopScriptCanvasAssistantRequest = function() {
    if (!this.scriptCanvasState.scriptCanvasAbortController) {
        return;
    }
    this.scriptCanvasState.scriptCanvasAbortController.abort();
    this.scriptCanvasState.scriptCanvasAbortController = null;
    this.setScriptCanvasBusyState(false);
    const selectedModelId = this.getScriptAssistantSelectedModelId?.() || '';
    if (
        selectedModelId
        && this.isScriptAssistantAutoLoadedModel?.(selectedModelId)
        && this.isScriptAssistantIdleUnloadEnabled?.()
    ) {
        this.scheduleScriptAssistantIdleUnload?.({ modelId: selectedModelId });
    }
    this.appendScriptCanvasChatMessage('assistant', 'Stopped the current Script Canvas request.', [
        { label: 'Try Again', prompt: document.getElementById('script-canvas-user-prompt')?.value || this.scriptCanvasState.scriptCanvasLastSubmittedPrompt || '' },
        { label: 'Plan Episode', action: 'plan-episode' },
    ]);
};
