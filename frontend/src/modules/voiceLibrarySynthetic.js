import {
    ensureVoiceLibrarySpeakerPrepState,
    ensureVoiceLibraryState,
    formatSyntheticVoiceNamePart,
    getSyntheticVoicePresetById,
    slugifySyntheticVoiceAssetName,
} from './voiceLibraryShared.js?v=2026-12-06-quality-polish-216';

IndexTTSApp.prototype.startCharacterProfileFromSpeaker = function(filename = '') {
    const speaker = (this.voiceLibraryState.speakers || []).find((item) => item.filename === filename);
    if (!speaker) {
        this.showNotification('Error', 'Choose a prepared voice before creating a character.', 'error');
        return;
    }

    const defaults = this.buildDefaultCharacterProfileForSpeaker(speaker);
    this.pendingCharacterVoiceFilename = speaker.filename;
    if (this.layoutState.currentPage !== 'characters') {
        this.switchPage?.('characters', { characterLibraryMode: 'create-character' });
    } else {
        this.voiceLibraryState.characterLibraryMode = 'create-character';
        this.renderVoiceLibraryShelf();
    }
    window.requestAnimationFrame(() => {
        const setValue = (id, value) => {
            const element = document.getElementById(id);
            if (element) {
                element.value = value || '';
            }
        };
        setValue('new-character-script-label', defaults.script_label);
        setValue('new-character-voice-filename', defaults.voice_filename);
        setValue('new-character-role-aliases', this.formatCharacterProfileAliases(defaults));
        setValue('new-character-speaking-style', defaults.speaking_style);
        setValue('new-character-rhythm', defaults.rhythm);
        setValue('new-character-example-lines', this.formatCharacterExampleLines(defaults));
        setValue('new-character-catchphrases', defaults.catchphrases);
        setValue('new-character-avoid-wording', defaults.avoid_wording);
        setValue('new-character-comedy-function', defaults.comedy_function);
        setValue('new-character-emotional-range', defaults.emotional_range);
        setValue('new-character-relationship-notes', defaults.relationship_notes);
        setValue('new-character-scene-role', defaults.scene_role);
        setValue('new-character-best-use', defaults.best_use);
        document.getElementById('new-character-script-label')?.focus({ preventScroll: true });
    });
};

IndexTTSApp.prototype.clearNewCharacterBuilder = function() {
    [
        'new-character-script-label',
        'new-character-role-aliases',
        'new-character-speaking-style',
        'new-character-rhythm',
        'new-character-example-lines',
        'new-character-catchphrases',
        'new-character-avoid-wording',
        'new-character-comedy-function',
        'new-character-emotional-range',
        'new-character-relationship-notes',
        'new-character-scene-role',
        'new-character-best-use',
    ].forEach((id) => {
        const element = document.getElementById(id);
        if (element) {
            element.value = '';
        }
    });
    this.pendingCharacterVoiceFilename = '';
    this.renderCreateCharacterVoiceSelect();
};

IndexTTSApp.prototype.collectNewCharacterProfileFormPayload = function() {
    const getValue = (id) => String(document.getElementById(id)?.value || '').trim();
    return {
        script_label: getValue('new-character-script-label'),
        voice_filename: getValue('new-character-voice-filename'),
        role_aliases: this.normalizeCharacterProfileAliases(getValue('new-character-role-aliases')),
        speaking_style: getValue('new-character-speaking-style'),
        rhythm: getValue('new-character-rhythm'),
        example_lines: this.normalizeCharacterExampleLines(getValue('new-character-example-lines')),
        catchphrases: getValue('new-character-catchphrases'),
        avoid_wording: getValue('new-character-avoid-wording'),
        comedy_function: getValue('new-character-comedy-function'),
        emotional_range: getValue('new-character-emotional-range'),
        relationship_notes: getValue('new-character-relationship-notes'),
        scene_role: getValue('new-character-scene-role'),
        best_use: getValue('new-character-best-use'),
    };
};

IndexTTSApp.prototype.saveNewCharacterFromBuilder = async function() {
    const payload = this.collectNewCharacterProfileFormPayload();
    if (!payload.script_label || !payload.voice_filename) {
        this.showNotification('Warning', 'Characters need a label and linked voice.', 'warning');
        return null;
    }

    const response = await this.apiRequest('/characters/', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
    const character = response.character || null;
    await this.loadCharacterProfiles({ render: false });
    if (this.layoutState.currentPage !== 'characters') {
        this.switchPage?.('characters', { characterLibraryMode: 'library' });
    } else {
        this.voiceLibraryState.characterLibraryMode = 'library';
    }
    if (character?.id) {
        this.selectVoiceLibraryItem('character', character.id);
    } else {
        this.renderVoiceLibraryShelf();
    }
    this.clearNewCharacterBuilder();
    this.renderScriptCanvasCastOptions?.();
    this.showNotification('Success', `Created character ${payload.script_label}.`, 'success');
    return character;
};

IndexTTSApp.prototype.collectCharacterProfileFormPayload = function() {
    const getValue = (id) => String(document.getElementById(id)?.value || '').trim();
    return {
        script_label: getValue('character-profile-script-label'),
        voice_filename: getValue('character-profile-voice-filename'),
        role_aliases: this.normalizeCharacterProfileAliases(getValue('character-profile-role-aliases')),
        speaking_style: getValue('character-profile-speaking-style'),
        rhythm: getValue('character-profile-rhythm'),
        example_lines: this.normalizeCharacterExampleLines(getValue('character-profile-example-lines')),
        catchphrases: getValue('character-profile-catchphrases'),
        avoid_wording: getValue('character-profile-avoid-wording'),
        comedy_function: getValue('character-profile-comedy-function'),
        emotional_range: getValue('character-profile-emotional-range'),
        relationship_notes: getValue('character-profile-relationship-notes'),
        scene_role: getValue('character-profile-scene-role'),
        best_use: getValue('character-profile-best-use'),
    };
};

IndexTTSApp.prototype.buildSyntheticVoicePromptFromControls = function() {
    const ids = [
        'synthetic-character-gender',
        'synthetic-character-age',
        'synthetic-character-pitch',
        'synthetic-character-style',
        'synthetic-character-english-accent',
    ];
    return ids
        .map((id) => String(document.getElementById(id)?.value || '').trim())
        .filter(Boolean)
        .filter((value) => value.toLowerCase() !== 'child')
        .join(', ');
};

IndexTTSApp.prototype.getSyntheticVoiceDesignSelection = function() {
    const getValue = (id) => String(document.getElementById(id)?.value || '').trim();
    return {
        gender: getValue('synthetic-character-gender'),
        age: getValue('synthetic-character-age'),
        pitch: getValue('synthetic-character-pitch'),
        style: getValue('synthetic-character-style'),
        accent: getValue('synthetic-character-english-accent'),
    };
};

IndexTTSApp.prototype.buildSyntheticVoiceAutoLabel = function(selection = null) {
    const parts = selection || this.getSyntheticVoiceDesignSelection();
    const orderedParts = [
        parts.age,
        parts.gender,
        parts.pitch,
        parts.style,
        parts.accent,
    ].filter(Boolean);
    return orderedParts.length
        ? orderedParts.map(formatSyntheticVoiceNamePart).join(' ')
        : 'Reusable Voice';
};

IndexTTSApp.prototype.updateSyntheticVoiceAutoName = function(options = {}) {
    const labelInput = document.getElementById('synthetic-character-label');
    const outputInput = document.getElementById('synthetic-character-output-name');
    if (!labelInput || !outputInput) {
        return;
    }

    const autoName = document.getElementById('synthetic-character-auto-name');
    const shouldAutoName = Boolean(options.force || !autoName || autoName.checked);
    if (!shouldAutoName) {
        return;
    }

    const label = this.buildSyntheticVoiceAutoLabel();
    labelInput.value = label;
    outputInput.value = slugifySyntheticVoiceAssetName(label);
};

IndexTTSApp.prototype.setSyntheticVoiceControlValue = function(id, value = '') {
    const element = document.getElementById(id);
    if (element) {
        element.value = value;
    }
};

IndexTTSApp.prototype.applySyntheticVoicePreset = function(presetId = '') {
    const preset = getSyntheticVoicePresetById(presetId);
    if (!preset) {
        return;
    }

    this.setSyntheticVoiceControlValue('synthetic-character-gender', preset.gender || '');
    this.setSyntheticVoiceControlValue('synthetic-character-age', preset.age || '');
    this.setSyntheticVoiceControlValue('synthetic-character-pitch', preset.pitch || '');
    this.setSyntheticVoiceControlValue('synthetic-character-style', preset.style || '');
    this.setSyntheticVoiceControlValue('synthetic-character-english-accent', preset.accent || '');
    this.updateSyntheticVoicePromptPreview();
    this.updateSyntheticVoiceAutoName({ force: true });
};

IndexTTSApp.prototype.updateSyntheticVoicePromptPreview = function() {
    const voicePrompt = this.buildSyntheticVoicePromptFromControls();
    const hiddenPrompt = document.getElementById('synthetic-character-voice-prompt');
    const preview = document.getElementById('synthetic-character-voice-prompt-preview');
    const fallbackText = 'Choose at least one voice design option';

    if (hiddenPrompt) {
        hiddenPrompt.value = voicePrompt;
    }
    if (preview) {
        preview.textContent = voicePrompt || fallbackText;
        preview.classList.toggle('is-empty', !voicePrompt);
    }

    this.updateSyntheticVoiceAutoName?.();
    return voicePrompt;
};

IndexTTSApp.prototype.collectSyntheticCharacterVoicePayload = function() {
    const getValue = (id) => String(document.getElementById(id)?.value || '').trim();
    const getNumber = (id, fallback = null) => {
        const raw = getValue(id);
        if (!raw) {
            return fallback;
        }
        const value = Number(raw);
        return Number.isFinite(value) ? value : fallback;
    };
    const getChecked = (id, fallback = false) => {
        const element = document.getElementById(id);
        return element ? Boolean(element.checked) : fallback;
    };
    const voicePrompt = this.updateSyntheticVoicePromptPreview();
    const scriptLabel = getValue('synthetic-character-label');
    const duration = getNumber('synthetic-character-duration', null);
    const providerSelection = this.getVoiceDesignerRequestProviderSelection?.();
    return {
        script_label: scriptLabel,
        output_name: getValue('synthetic-character-output-name') || scriptLabel,
        voice_prompt: voicePrompt,
        sample_text: getValue('synthetic-character-sample-text'),
        speaking_style: voicePrompt ? `Synthetic voice design: ${voicePrompt}` : '',
        rhythm: 'Use natural pacing and split long thoughts into speakable lines.',
        example_lines: [],
        catchphrases: '',
        avoid_wording: '',
        comedy_function: '',
        emotional_range: '',
        relationship_notes: '',
        scene_role: 'Reusable synthetic voice for Script Canvas speaker labels.',
        best_use: 'Synthetic voice created from the Voice Studio page.',
        language: getValue('synthetic-character-language') || 'English',
        num_step: getNumber('synthetic-character-num-step', 32),
        guidance_scale: getNumber('synthetic-character-guidance-scale', 2.0),
        denoise: getChecked('synthetic-character-denoise', true),
        speed: getNumber('synthetic-character-speed', 1.0),
        ...(duration ? { duration } : {}),
        preprocess_prompt: getChecked('synthetic-character-preprocess-prompt', true),
        postprocess_output: getChecked('synthetic-character-postprocess-output', true),
        keep_model_loaded: false,
        ...(providerSelection ? { provider_selection: providerSelection } : {}),
    };
};

IndexTTSApp.prototype.setSyntheticVoiceBusyState = function(isBusy) {
    ensureVoiceLibraryState(this);
    this.voiceLibraryState.syntheticVoiceBusy = Boolean(isBusy);
    const generateBtn = document.getElementById('synthetic-character-generate-btn');
    if (generateBtn) {
        generateBtn.innerHTML = this.voiceLibraryState.syntheticVoiceBusy
            ? '<i class="fas fa-spinner fa-spin"></i> Generating...'
            : '<i class="fas fa-wand-magic-sparkles"></i> Generate Voice';
    }
    this.updateSyntheticVoiceStatusUi();
};

IndexTTSApp.prototype.getSyntheticVoiceBaselineLimit = function() {
    const input = document.getElementById('synthetic-baseline-limit');
    const value = Number.parseInt(input?.value || '', 10);
    return Number.isFinite(value) && value > 0 ? value : null;
};

IndexTTSApp.prototype.setSyntheticVoiceBaselineBusyState = function(isBusy) {
    ensureVoiceLibraryState(this);
    this.voiceLibraryState.syntheticVoiceBaselineBusy = Boolean(isBusy);
    this.updateSyntheticVoiceStatusUi();
};

IndexTTSApp.prototype.updateSyntheticVoiceBaselineStatusUi = function() {
    ensureVoiceLibraryState(this);
    const statusElement = document.getElementById('synthetic-baseline-status');
    if (!statusElement) {
        return;
    }

    const job = this.syntheticVoiceBaselineJob || {};
    const total = Number(job.total_count || job.totalSelected || 0);
    const processed = Number(job.processed_count || job.processedCount || 0);
    const generated = Number(job.generated_count || job.generatedCount || 0);
    const skipped = Number(job.skipped_existing || job.skippedExisting || 0);
    const failed = Number(job.failed_count || job.failedCount || 0);
    const status = String(job.status || '').replace(/_/g, ' ');
    const currentLabel = String(job.current_label || job.currentLabel || '').trim();

    if (!job.job_id && !this.voiceLibraryState.syntheticVoiceBaselineBusy) {
        statusElement.innerHTML = 'Ready to build a baseline library. Large batches can run for a long time; keep Docker running.';
        return;
    }

    const progress = total ? Math.min(100, Math.round((processed / total) * 100)) : 0;
    const isRunning = ['queued', 'running'].includes(String(job.status || ''));
    const statusLabel = status || (this.voiceLibraryState.syntheticVoiceBaselineBusy ? 'starting' : 'ready');
    statusElement.innerHTML = `
        <div class="voice-library-baseline-progress-row">
            <strong>${this.escapeHtml(statusLabel)}</strong>
            <span>${processed}/${total || '?'} processed</span>
            <span>${generated} generated</span>
            <span>${skipped} skipped</span>
            ${failed ? `<span class="voice-library-baseline-error">${failed} failed</span>` : ''}
        </div>
        <div class="voice-library-baseline-progress" aria-hidden="true">
            <span style="width: ${progress}%"></span>
        </div>
        ${currentLabel && isRunning ? `<small>Now working on ${this.escapeHtml(currentLabel)}</small>` : ''}
        ${job.last_error ? `<small class="voice-library-baseline-error">${this.escapeHtml(job.last_error)}</small>` : ''}
    `;
};

IndexTTSApp.prototype.pollSyntheticVoiceBaselineJob = async function(jobId) {
    if (!jobId) {
        return;
    }

    window.clearTimeout(this.syntheticVoiceBaselinePollTimer);
    try {
        const response = await this.apiRequest(`/characters/synthetic-voice/baseline/jobs/${encodeURIComponent(jobId)}`, {
            suppressErrorNotification: true,
            suppressErrorLog: true,
        });
        this.syntheticVoiceBaselineJob = response.details || {};
        this.updateSyntheticVoiceBaselineStatusUi();
        const status = String(this.syntheticVoiceBaselineJob.status || '');
        if (status === 'queued' || status === 'running') {
            this.syntheticVoiceBaselinePollTimer = window.setTimeout(() => {
                this.pollSyntheticVoiceBaselineJob(jobId);
            }, 3000);
            return;
        }

        this.setSyntheticVoiceBaselineBusyState(false);
        await this.loadSpeakers({ includeSyntheticStatus: true });
        if (status === 'completed') {
            this.showNotification('Success', 'Synthetic voice baseline batch finished.', 'success');
        } else if (status === 'completed_with_errors') {
            this.showNotification('Warning', 'Synthetic voice baseline finished with some failed voices.', 'warning');
        } else if (status === 'failed') {
            this.showNotification('Error', 'Synthetic voice baseline batch failed.', 'error');
        }
    } catch (error) {
        console.error('Failed to poll synthetic voice baseline job:', error);
        this.setSyntheticVoiceBaselineBusyState(false);
        this.showNotification('Error', 'Could not read synthetic voice baseline progress.', 'error');
    }
};

IndexTTSApp.prototype.startSyntheticVoiceBaseline = async function(takesPerCombo = 1) {
    ensureVoiceLibraryState(this);
    const takes = takesPerCombo === 3 ? 3 : 1;
    const limit = this.getSyntheticVoiceBaselineLimit();
    const planParams = new URLSearchParams({ takes_per_combo: String(takes) });
    if (limit) {
        planParams.set('limit', String(limit));
    }

    const planResponse = await this.apiRequest(`/characters/synthetic-voice/baseline/plan?${planParams.toString()}`);
    const plan = planResponse.details || {};
    const total = Number(plan.total_selected || plan.totalSelected || 0);
    const fullTotal = Number(plan.full_ui_voice_count || plan.fullUiVoiceCount || total);
    const limitNote = limit ? `Test limit is on, so this run will make ${total} voice file${total === 1 ? '' : 's'}.` : '';
    const confirmMessage = [
        `Generate ${takes} set${takes === 1 ? '' : 's'} of the synthetic voice baseline?`,
        `This is ${limit ? total : fullTotal} voice file${(limit ? total : fullTotal) === 1 ? '' : 's'} from ${plan.selected_recipe_count || 0} recipe${Number(plan.selected_recipe_count || 0) === 1 ? '' : 's'}.`,
        'Draft to Take will keep OmniVoice loaded during the batch, then unload it when finished.',
        limitNote,
    ].filter(Boolean).join('\n');

    if (typeof window !== 'undefined' && !window.confirm(confirmMessage)) {
        return;
    }

    this.setSyntheticVoiceBaselineBusyState(true);
    this.syntheticVoiceBaselineJob = {
        status: 'starting',
        total_count: total,
        processed_count: 0,
        generated_count: 0,
        skipped_existing: 0,
        failed_count: 0,
    };
    this.updateSyntheticVoiceBaselineStatusUi();

    try {
        const response = await this.apiRequest('/characters/synthetic-voice/baseline/start', {
            method: 'POST',
            body: JSON.stringify({
                takes_per_combo: takes,
                ...(limit ? { limit } : {}),
                skip_existing: true,
                sample_text: document.getElementById('synthetic-character-sample-text')?.value
                    || 'This is a reusable Draft to Take voice. Keep the delivery clear, steady, and natural for script production.',
            }),
        });
        this.syntheticVoiceBaselineJob = response.details || {};
        this.showNotification(
            'Synthetic Voice Batch',
            `Started ${takes} set${takes === 1 ? '' : 's'} (${Number(this.syntheticVoiceBaselineJob.total_count || total)} voices).`,
            'info',
        );
        this.updateSyntheticVoiceBaselineStatusUi();
        this.pollSyntheticVoiceBaselineJob(this.syntheticVoiceBaselineJob.job_id);
    } catch (error) {
        this.setSyntheticVoiceBaselineBusyState(false);
        throw error;
    }
};

IndexTTSApp.prototype.generateSyntheticCharacterVoice = async function() {
    const payload = this.collectSyntheticCharacterVoicePayload();
    if (!payload.script_label || !payload.voice_prompt || !payload.sample_text) {
        this.showNotification('Warning', 'Synthetic voices need a voice name, voice design, and audition text.', 'warning');
        return null;
    }

    this.setSyntheticVoiceBusyState(true);
    try {
        const response = await this.apiRequest('/characters/synthetic-voice/speaker', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
        const speakerInfo = response.speaker_info || response.speakerInfo || null;
        await this.loadSpeakers();
        this.voiceLibraryState.voiceLibraryMode = 'my-voices';
        if (speakerInfo?.filename) {
            this.selectVoiceLibraryItem('speaker', speakerInfo.filename);
        } else {
            this.renderVoiceLibraryShelf();
        }
        this.showNotification('Success', `Created reusable voice ${payload.output_name || payload.script_label}.`, 'success');
        return response;
    } finally {
        this.setSyntheticVoiceBusyState(false);
    }
};

IndexTTSApp.prototype.unloadSyntheticVoiceModel = async function() {
    const query = this.getVoiceDesignerSelectionQuery?.();
    const endpoint = query
        ? `/characters/synthetic-voice/unload?${query}`
        : '/characters/synthetic-voice/unload';
    const response = await this.apiRequest(endpoint, {
        method: 'POST',
    });
    this.voiceLibraryState.syntheticVoiceStatus = {
        ...(this.voiceLibraryState.syntheticVoiceStatus || {}),
        ...(response.details || {}),
        model_loaded: false,
    };
    this.updateSyntheticVoiceStatusUi();
    const providerLabel = this.voiceLibraryState.syntheticVoiceStatus?.label || 'Voice Designer';
    this.showNotification('Success', `${providerLabel} unloaded.`, 'success');
    return response;
};

IndexTTSApp.prototype.saveCharacterProfileFromInspector = async function(profileId = '') {
    const payload = this.collectCharacterProfileFormPayload();
    if (!payload.script_label || !payload.voice_filename) {
        this.showNotification('Warning', 'Characters need a label and linked voice.', 'warning');
        return null;
    }

    const endpoint = profileId
        ? `/characters/${encodeURIComponent(profileId)}`
        : '/characters/';
    const response = await this.apiRequest(endpoint, {
        method: profileId ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
    });
    const character = response.character || null;
    await this.loadCharacterProfiles({ render: false });
    if (this.layoutState.currentPage !== 'characters') {
        this.switchPage?.('characters');
    }
    if (character?.id) {
        this.selectVoiceLibraryItem('character', character.id);
    } else {
        this.renderVoiceLibraryShelf();
    }
    this.renderScriptCanvasCastOptions?.();
    this.showNotification('Success', 'Character saved.', 'success');
    return character;
};

IndexTTSApp.prototype.deleteCharacterProfile = async function(profileId = '') {
    ensureVoiceLibraryState(this);
    if (!profileId) {
        return;
    }
    const character = (this.voiceLibraryState.characterProfiles || []).find((item) => item.id === profileId);
    const label = this.getCharacterProfileScriptLabel(character) || profileId;
    if (typeof window !== 'undefined' && !window.confirm(`Delete character "${label}"?`)) {
        return;
    }

    await this.apiRequest(`/characters/${encodeURIComponent(profileId)}`, { method: 'DELETE' });
    this.voiceLibraryState.characterProfiles = (this.voiceLibraryState.characterProfiles || []).filter((item) => item.id !== profileId);
    this.scriptCanvasState.scriptCanvasSelectedCast = (this.scriptCanvasState.scriptCanvasSelectedCast || []).filter((item) => item !== label);
    this.voiceLibraryState.selectedVoiceLibraryItem = null;
    this.renderVoiceLibraryShelf();
    this.renderScriptCanvasCastOptions?.();
    this.showNotification('Success', `Deleted character ${label}.`, 'success');
};

IndexTTSApp.prototype.deleteSpeakerFromVoiceLibrary = async function(filename = '') {
    ensureVoiceLibraryState(this);
    const target = String(filename || '').trim();
    if (!target) {
        return;
    }

    const speaker = (this.voiceLibraryState.speakers || []).find((item) => item.filename === target);
    const label = this.getSpeakerScriptLabel(speaker || { filename: target }) || target;
    const linkedCharacters = Array.isArray(speaker?.asset_library_item?.raw?.linked_characters)
        ? speaker.asset_library_item.raw.linked_characters
        : [];
    const linkedWarning = linkedCharacters.length
        ? `\n\nThis voice is linked to ${linkedCharacters.length} character${linkedCharacters.length === 1 ? '' : 's'}. Those character profiles will remain but will need a new voice.`
        : '';
    if (
        typeof window !== 'undefined'
        && !window.confirm(`Delete prepared voice "${label}" (${target})?${linkedWarning}`)
    ) {
        return;
    }

    await this.apiRequest(`/speakers/${encodeURIComponent(target)}`, { method: 'DELETE' });
    this.voiceLibraryState.speakers = (this.voiceLibraryState.speakers || []).filter((item) => item.filename !== target);
    this.voiceLibraryState.selectedVoiceLibraryItem = null;
    this.pendingCharacterVoiceFilename = this.pendingCharacterVoiceFilename === target
        ? ''
        : this.pendingCharacterVoiceFilename;
    await this.loadSpeakers({
        includeCharacterProfiles: true,
        includeSyntheticStatus: false,
    });
    this.showNotification('Success', `Deleted voice ${label}.`, 'success');
};

IndexTTSApp.prototype.deleteSourceClipFromVoiceLibrary = async function(filename = '') {
    ensureVoiceLibraryState(this);
    ensureVoiceLibrarySpeakerPrepState(this);
    const target = String(filename || '').trim();
    if (!target) {
        return;
    }

    if (typeof window !== 'undefined' && !window.confirm(`Delete source clip "${target}"?`)) {
        return;
    }

    await this.apiRequest(`/files/source_clips/${encodeURIComponent(target)}`, { method: 'DELETE' });
    this.speakerPrepState.sourceClips = (this.speakerPrepState.sourceClips || []).filter((item) => item.filename !== target);
    if (this.speakerPrepState.selectedSourceClip === target) {
        this.speakerPrepState.selectedSourceClip = null;
        this.speakerPrepState.currentSourceClipDiagnostics = null;
        this.speakerPrepState.lastSpeakerPrepResult = null;
    }
    if (this.voiceLibraryState.selectedVoiceLibraryItem?.type === 'source' && this.voiceLibraryState.selectedVoiceLibraryItem.id === target) {
        this.voiceLibraryState.selectedVoiceLibraryItem = null;
    }
    if (this.speakerPrepState.sourceClipDiagnosticsCache) {
        delete this.speakerPrepState.sourceClipDiagnosticsCache[target];
    }
    await this.loadSourceClips?.();
    this.showNotification('Success', `Deleted source clip ${target}.`, 'success');
};
