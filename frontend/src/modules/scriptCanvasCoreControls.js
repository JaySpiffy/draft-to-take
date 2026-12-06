import { SCRIPT_CANVAS_VOICE_GENERATION_PRESET_OVERRIDES } from './scriptCanvasVoiceShared.js';

IndexTTSApp.prototype.getScriptCanvasGenerationPresetName = function() {
    const select = document.getElementById('script-canvas-generation-preset');
    const presets = typeof this.getGenerationPresets === 'function' ? this.getGenerationPresets() : {};
    const candidate = select?.value || this.scriptCanvasState.scriptCanvasGenerationPreset || 'balanced';
    return presets[candidate] ? candidate : 'balanced';
};

IndexTTSApp.prototype.getScriptCanvasGenerationPresetSettings = function() {
    if (typeof this.dialogueEngineSupports === 'function' && !this.dialogueEngineSupports('sampling_controls')) {
        return { generation_preset: 'model_default' };
    }
    const presets = typeof this.getGenerationPresets === 'function' ? this.getGenerationPresets() : {};
    const presetName = this.getScriptCanvasGenerationPresetName();
    return {
        generation_preset: presetName,
        ...(presets[presetName]?.settings || {}),
    };
};

IndexTTSApp.prototype.getScriptCanvasGenerationPresetSettingsForVoice = function(voiceFilename) {
    if (typeof this.dialogueEngineSupports === 'function' && !this.dialogueEngineSupports('sampling_controls')) {
        return { generation_preset: 'model_default', voice_preset_override: false };
    }
    const presets = typeof this.getGenerationPresets === 'function' ? this.getGenerationPresets() : {};
    const basePresetName = this.getScriptCanvasGenerationPresetName();
    const overridePresetName = SCRIPT_CANVAS_VOICE_GENERATION_PRESET_OVERRIDES[String(voiceFilename || '')];
    const presetName = basePresetName === 'balanced' && presets[overridePresetName]
        ? overridePresetName
        : basePresetName;

    return {
        generation_preset: presetName,
        voice_preset_override: presetName !== basePresetName,
        voice_preset_override_base: basePresetName,
        ...(presets[presetName]?.settings || {}),
    };
};

IndexTTSApp.prototype.updateScriptCanvasGenerationPresetUi = function(presetName = this.getScriptCanvasGenerationPresetName()) {
    const presets = typeof this.getGenerationPresets === 'function' ? this.getGenerationPresets() : {};
    const resolvedPresetName = presets[presetName] ? presetName : 'balanced';
    const select = document.getElementById('script-canvas-generation-preset');
    const help = document.getElementById('script-canvas-generation-preset-help');
    const field = select?.closest('.script-canvas-generation-field');
    const engine = this.getDialogueEngineControlCopy?.() || { label: 'IndexTTS2' };
    const supportsSampling = this.dialogueEngineSupports?.('sampling_controls') !== false;

    this.scriptCanvasState.scriptCanvasGenerationPreset = resolvedPresetName;
    try {
        localStorage.setItem('indexttsScriptCanvasGenerationPreset', resolvedPresetName);
    } catch (error) {
        console.warn('Failed to persist Script Canvas generation preset:', error);
    }

    if (select) {
        select.value = resolvedPresetName;
        select.disabled = !supportsSampling || Boolean(this.scriptCanvasState.scriptCanvasBusy);
    }
    if (field) {
        field.hidden = !supportsSampling;
    }
    if (help) {
        help.textContent = supportsSampling
            ? (presets[resolvedPresetName]?.helpText || 'Balanced uses the normal IndexTTS2 defaults.')
            : `${engine.label} manages its own decoding settings; IndexTTS2 quality presets do not apply.`;
    }
};

IndexTTSApp.prototype.updateScriptCanvasCommandGuidance = function(action = '') {
    const normalizedAction = String(action || '').trim();
    const actionToElementId = {
        'place-timeline': 'script-canvas-generate-lines-btn',
        'detect-emotions': 'script-canvas-detect-emotions-btn',
        'generate-audio': 'script-canvas-generate-audio-btn',
        'generate-neutral-audio': 'script-canvas-generate-neutral-audio-btn',
        'judge-takes': 'script-canvas-judge-audio-btn',
        'retry-takes': 'script-canvas-regenerate-unlocked-btn',
        'tighten-timeline': 'script-canvas-tighten-timeline-btn',
        'full-episode': 'script-canvas-build-episode-timeline-btn',
        'import-md': 'script-canvas-import-md-btn',
    };
    const commandBar = document.querySelector('.script-canvas-command-bar');
    const guidedId = actionToElementId[normalizedAction] || '';

    if (commandBar) {
        commandBar.dataset.nextCommand = normalizedAction || '';
    }

    [
        'script-canvas-generate-lines-btn',
        'script-canvas-detect-emotions-btn',
        'script-canvas-generate-audio-btn',
        'script-canvas-generate-neutral-audio-btn',
        'script-canvas-judge-audio-btn',
        'script-canvas-regenerate-unlocked-btn',
        'script-canvas-tighten-timeline-btn',
        'script-canvas-build-episode-timeline-btn',
        'script-canvas-import-md-btn',
    ].forEach((id) => {
        document.getElementById(id)?.classList.remove('is-guided-next');
    });

    if (!guidedId) {
        return;
    }

    const guidedButton = document.getElementById(guidedId);
    guidedButton?.classList.add('is-guided-next');
};


IndexTTSApp.prototype.ensureScriptAssistantReady = async function() {
    await this.loadScriptAssistantSettings();
    const settings = this.getEffectiveScriptAssistantSettings?.()
        || this.settingsState.scriptAssistantSettings;
    if (!settings?.model) {
        throw new Error('Choose a Script AI model in Model Manager before using Script Canvas.');
    }
    return settings;
};

IndexTTSApp.prototype.setScriptCanvasBusyState = function(isBusy, activity = '') {
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || { planLabel: 'Plan Episode', sceneNoun: 'Scene', scenePlural: 'Scenes' };
    this.scriptCanvasState.scriptCanvasBusy = Boolean(isBusy);
    this.scriptCanvasState.scriptCanvasBusyActivity = this.scriptCanvasState.scriptCanvasBusy ? String(activity || '') : '';
    [
        'script-canvas-generate-btn',
        'script-canvas-send-btn',
        'script-canvas-plan-episode-btn',
        'script-canvas-draft-scenes-btn',
        'script-canvas-build-episode-timeline-btn',
        'script-canvas-generate-lines-btn',
        'script-canvas-detect-emotions-btn',
        'script-canvas-detect-timeline-emotions-btn',
        'script-canvas-generate-audio-btn',
        'script-canvas-generate-neutral-audio-btn',
        'script-canvas-judge-audio-btn',
        'script-canvas-regenerate-unlocked-btn',
        'script-canvas-tighten-timeline-btn',
        'script-canvas-tighten-tight-btn',
        'script-canvas-tighten-more-btn',
        'script-canvas-import-md-btn',
        'script-canvas-upload-book-btn',
        'script-canvas-book-import-btn',
        'script-canvas-book-draft-current-btn',
        'script-canvas-book-draft-missing-btn',
        'script-canvas-generation-preset',
        'script-canvas-rewrite-btn',
        'script-canvas-clear-chat-btn',
        'script-canvas-copy-btn',
        'script-canvas-apply-rewrite-btn',
        'script-canvas-discard-rewrite-btn',
        'script-canvas-rewrite-scope',
        'script-canvas-auto-emotion-weight',
    ].forEach((id) => {
        const element = document.getElementById(id);
        if (element) {
            element.disabled = this.scriptCanvasState.scriptCanvasBusy;
        }
    });

    const stopButton = document.getElementById('script-canvas-stop-btn');
    if (stopButton) {
        stopButton.disabled = !this.scriptCanvasState.scriptCanvasBusy;
    }

    const busyActivity = this.scriptCanvasState.scriptCanvasBusy ? this.scriptCanvasState.scriptCanvasBusyActivity : '';
    const sendButton = document.getElementById('script-canvas-send-btn');
    if (sendButton) {
        sendButton.innerHTML = ['chat', 'draft', 'rewrite', 'outline', 'draft-scenes', 'book-draft', 'book-draft-missing', 'sfx'].includes(busyActivity)
            ? '<i class="fas fa-spinner fa-spin"></i> Sending...'
            : '<i class="fas fa-paper-plane"></i> Send';
    }
    const draftButton = document.getElementById('script-canvas-generate-btn');
    if (draftButton) {
        draftButton.innerHTML = busyActivity === 'draft'
            ? '<i class="fas fa-spinner fa-spin"></i> Drafting...'
            : '<i class="fas fa-wand-magic-sparkles"></i> Draft Full Script';
    }

    const generateLinesButton = document.getElementById('script-canvas-generate-lines-btn');
    if (generateLinesButton) {
        generateLinesButton.innerHTML = busyActivity === 'place-timeline'
            ? '<i class="fas fa-spinner fa-spin"></i> Placing...'
            : `<i class="fas fa-grip-lines"></i> Place ${descriptor.activeUnitLabel}`;
    }

    const detectEmotionsButton = document.getElementById('script-canvas-detect-emotions-btn');
    if (detectEmotionsButton) {
        detectEmotionsButton.innerHTML = busyActivity === 'detect-emotions'
            ? '<i class="fas fa-spinner fa-spin"></i> Detecting...'
            : `<i class="fas fa-brain"></i> Detect ${descriptor.activeUnitLabel} Emotions`;
    }

    const generateAudioButton = document.getElementById('script-canvas-generate-audio-btn');
    if (generateAudioButton) {
        generateAudioButton.innerHTML = busyActivity === 'generate-audio'
            ? '<i class="fas fa-spinner fa-spin"></i> Generating Audio...'
            : '<i class="fas fa-wave-square"></i> Generate Audio';
    }

    const generateNeutralAudioButton = document.getElementById('script-canvas-generate-neutral-audio-btn');
    if (generateNeutralAudioButton) {
        generateNeutralAudioButton.innerHTML = busyActivity === 'generate-neutral-audio'
            ? '<i class="fas fa-spinner fa-spin"></i> Generating Neutral...'
            : '<i class="fas fa-volume-low"></i> Generate Neutral Audio';
    }

    const judgeAudioButton = document.getElementById('script-canvas-judge-audio-btn');
    if (judgeAudioButton) {
        judgeAudioButton.innerHTML = busyActivity === 'judge-audio'
            ? '<i class="fas fa-spinner fa-spin"></i> Judging...'
            : '<i class="fas fa-stethoscope"></i> Judge Takes';
    }

    const planButton = document.getElementById('script-canvas-plan-episode-btn');
    if (planButton) {
        planButton.innerHTML = busyActivity === 'outline'
            ? '<i class="fas fa-spinner fa-spin"></i> Planning...'
            : `<i class="fas fa-list-check"></i> ${descriptor.planLabel}`;
    }

    const draftScenesButton = document.getElementById('script-canvas-draft-scenes-btn');
    if (draftScenesButton) {
        draftScenesButton.innerHTML = ['draft-scenes', 'book-draft-missing'].includes(busyActivity)
            ? `<i class="fas fa-spinner fa-spin"></i> Drafting ${descriptor.scenePlural}...`
            : `<i class="fas fa-layer-group"></i> Draft Planned ${descriptor.scenePlural}`;
    }

    const bookDraftCurrentButton = document.getElementById('script-canvas-book-draft-current-btn');
    if (bookDraftCurrentButton) {
        bookDraftCurrentButton.innerHTML = busyActivity === 'book-draft'
            ? '<i class="fas fa-spinner fa-spin"></i> Drafting...'
            : '<i class="fas fa-wand-magic-sparkles"></i> Draft Current Page';
    }

    const bookDraftMissingButton = document.getElementById('script-canvas-book-draft-missing-btn');
    if (bookDraftMissingButton) {
        bookDraftMissingButton.innerHTML = busyActivity === 'book-draft-missing'
            ? '<i class="fas fa-spinner fa-spin"></i> Drafting Pages...'
            : '<i class="fas fa-layer-group"></i> Draft Missing Pages';
    }

    const buildEpisodeTimelineButton = document.getElementById('script-canvas-build-episode-timeline-btn');
    if (buildEpisodeTimelineButton) {
        buildEpisodeTimelineButton.innerHTML = busyActivity === 'episode-timeline'
            ? '<i class="fas fa-spinner fa-spin"></i> Building...'
            : `<i class="fas fa-timeline"></i> ${descriptor.projectTimelineLabel}`;
    }

    const regenerateUnlockedButton = document.getElementById('script-canvas-regenerate-unlocked-btn');
    if (regenerateUnlockedButton) {
        regenerateUnlockedButton.innerHTML = busyActivity === 'regenerate-unlocked'
            ? '<i class="fas fa-spinner fa-spin"></i> Regenerating...'
            : '<i class="fas fa-rotate"></i> Retry Bad Takes';
    }

    const tightenTimelineButton = document.getElementById('script-canvas-tighten-timeline-btn');
    if (tightenTimelineButton) {
        tightenTimelineButton.innerHTML = busyActivity === 'tighten-timeline'
            ? '<i class="fas fa-spinner fa-spin"></i> Tightening...'
            : '<i class="fas fa-compress-arrows-alt"></i> Tighten Gaps';
    }

    const tightenTightButton = document.getElementById('script-canvas-tighten-tight-btn');
    if (tightenTightButton) {
        tightenTightButton.innerHTML = busyActivity === 'tighten-timeline'
            ? '<i class="fas fa-spinner fa-spin"></i> Tightening...'
            : '<i class="fas fa-minimize"></i> Tighter Gaps';
    }

    const tightenMoreButton = document.getElementById('script-canvas-tighten-more-btn');
    if (tightenMoreButton) {
        tightenMoreButton.innerHTML = busyActivity === 'tighten-timeline'
            ? '<i class="fas fa-spinner fa-spin"></i> Tightening...'
            : '<i class="fas fa-down-left-and-up-right-to-center"></i> Tighten More';
    }

    const rewriteButton = document.getElementById('script-canvas-rewrite-btn');
    if (rewriteButton) {
        rewriteButton.innerHTML = busyActivity === 'rewrite'
            ? '<i class="fas fa-spinner fa-spin"></i> Rewriting...'
            : '<i class="fas fa-highlighter"></i> Rewrite Selection';
    }
};

IndexTTSApp.prototype.revealScriptCanvasTimeline = function(options = {}) {
    const shell = document.getElementById('script-canvas-timeline-shell');
    if (!shell) {
        return;
    }

    const behavior = options.behavior || 'smooth';
    const block = options.block || 'start';

    shell.scrollIntoView({
        behavior,
        block,
        inline: 'nearest',
    });
};
