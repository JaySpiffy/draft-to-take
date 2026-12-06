// IndexTTS2 Speaker Prep Module

if (typeof IndexTTSApp === 'undefined') {
    console.error('IndexTTSApp is not defined! Speaker prep module could not attach.');
}

const SPEAKER_PREP_STATE_DEFAULTS = {
    sourceClips: [],
    selectedSourceClip: null,
    currentSourceClipDiagnostics: null,
    sourceClipDiagnosticsCache: {},
    lastSpeakerPrepResult: null,
};

const SPEAKER_PREP_STATE_ALIAS_PROPERTIES = Object.keys(SPEAKER_PREP_STATE_DEFAULTS);

const cloneSpeakerPrepStateDefault = (value) => {
    if (Array.isArray(value)) {
        return [];
    }
    if (value && typeof value === 'object') {
        return { ...value };
    }
    return value;
};

const defineSpeakerPrepStateAliases = (app) => {
    if (!app || !app.speakerPrepState || typeof app.speakerPrepState !== 'object') {
        return;
    }
    if (typeof app.defineStateAliases === 'function') {
        app.defineStateAliases('speakerPrepState', SPEAKER_PREP_STATE_ALIAS_PROPERTIES);
        return;
    }
    SPEAKER_PREP_STATE_ALIAS_PROPERTIES.forEach((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(app, key);
        if (descriptor?.get && descriptor?.set) {
            return;
        }
        if (Object.prototype.hasOwnProperty.call(app, key)) {
            app.speakerPrepState[key] = app[key];
        }
        Object.defineProperty(app, key, {
            configurable: true,
            enumerable: true,
            get() {
                return this.speakerPrepState?.[key];
            },
            set(value) {
                if (!this.speakerPrepState || typeof this.speakerPrepState !== 'object') {
                    this.speakerPrepState = {};
                }
                this.speakerPrepState[key] = value;
            },
        });
    });
};

const ensureSpeakerPrepState = (app) => {
    if (!app) {
        return {};
    }
    if (!app.speakerPrepState || typeof app.speakerPrepState !== 'object') {
        app.speakerPrepState = {};
    }
    SPEAKER_PREP_STATE_ALIAS_PROPERTIES.forEach((key) => {
        if (typeof app.speakerPrepState[key] !== 'undefined') {
            return;
        }
        if (Object.prototype.hasOwnProperty.call(app, key)) {
            app.speakerPrepState[key] = app[key];
            return;
        }
        app.speakerPrepState[key] = cloneSpeakerPrepStateDefault(SPEAKER_PREP_STATE_DEFAULTS[key]);
    });
    defineSpeakerPrepStateAliases(app);
    return app.speakerPrepState;
};

IndexTTSApp.prototype.setupSpeakerPrepEvents = function() {
    const bindings = [
        ['speaker-prep-upload-btn', () => this.uploadSourceClip()],
        ['speaker-prep-refresh-btn', () => this.loadSourceClips(false)],
        ['speaker-prep-diagnose-btn', () => this.runSourceClipDiagnostics()],
        ['speaker-prep-process-btn', () => this.prepareSelectedSourceClip()],
        ['speaker-prep-create-speaker-btn', () => this.prepareSelectedSourceClip('speakers')],
        ['speaker-prep-play-source-btn', () => this.playSelectedSourceClip()],
        ['speaker-prep-delete-source-btn', () => this.deleteSelectedSourceClip()],
        ['speaker-prep-apply-recommended-btn', () => this.applyRecommendedSpeakerPrep()],
        ['speaker-prep-apply-trim-btn', () => this.applyRecommendedSpeakerPrep('trim')],
        ['speaker-prep-reset-prep-btn', () => this.resetSpeakerPrepControls()],
        ['speaker-prep-play-output-btn', () => this.playLastPreparedOutput()],
        ['speaker-prep-load-output-btn', () => this.loadLastPreparedOutputAsSource()],
    ];

    bindings.forEach(([id, handler]) => {
        const element = document.getElementById(id);
        if (element) {
            element.addEventListener('click', handler);
        }
    });

    ['speaker-prep-target-peak', 'speaker-prep-noise-strength'].forEach((id) => {
        const input = document.getElementById(id);
        if (input) {
            input.addEventListener('input', () => {
                this.updateSpeakerPrepLabels();
            });
        }
    });

    this.updateSpeakerPrepLabels();
};

IndexTTSApp.prototype.updateSpeakerPrepLabels = function() {
    const targetPeak = document.getElementById('speaker-prep-target-peak');
    const targetPeakValue = document.getElementById('speaker-prep-target-peak-value');
    if (targetPeak && targetPeakValue) {
        targetPeakValue.textContent = `${Number(targetPeak.value).toFixed(1)} dBFS`;
    }

    const noiseStrength = document.getElementById('speaker-prep-noise-strength');
    const noiseStrengthValue = document.getElementById('speaker-prep-noise-strength-value');
    if (noiseStrength && noiseStrengthValue) {
        noiseStrengthValue.textContent = Number(noiseStrength.value).toFixed(2);
    }
};

IndexTTSApp.prototype.setSpeakerPrepStatus = function(message, type = 'info') {
    const element = document.getElementById('speaker-prep-status');
    if (!element) {
        return;
    }
    element.textContent = message;
    element.dataset.state = type;
};

IndexTTSApp.prototype.buildSpeakerPrepOutputName = function(filename) {
    const stem = String(filename || '')
        .replace(/\.[^.]+$/, '')
        .trim();
    if (!stem) {
        return '';
    }
    return `${stem}_ready`;
};

IndexTTSApp.prototype.maybeAutofillSpeakerPrepOutputName = function(filename) {
    const outputName = document.getElementById('speaker-prep-output-name');
    if (!outputName) {
        return;
    }

    const suggestedName = this.buildSpeakerPrepOutputName(filename);
    const previousStem = outputName.dataset.autofillStem || '';
    const previousSuggestedName = previousStem ? this.buildSpeakerPrepOutputName(previousStem) : '';
    const currentValue = outputName.value.trim();

    if (!currentValue || currentValue === previousSuggestedName) {
        outputName.value = suggestedName;
    }

    outputName.dataset.autofillStem = filename || '';
};

IndexTTSApp.prototype.getCachedSourceClipDiagnostics = function(filename) {
    ensureSpeakerPrepState(this);
    if (!filename) {
        return null;
    }
    return this.speakerPrepState.sourceClipDiagnosticsCache?.[filename] || null;
};

IndexTTSApp.prototype.formatSourceClipDuration = function(seconds) {
    const numericSeconds = Number(seconds);
    if (!Number.isFinite(numericSeconds) || numericSeconds <= 0) {
        return null;
    }
    return `${numericSeconds.toFixed(1)}s`;
};

IndexTTSApp.prototype.buildSourceClipBadges = function(diagnostics) {
    if (!diagnostics) {
        return [];
    }

    const badges = [{
        label: `${String(diagnostics.clone_readiness_label || 'unknown').toUpperCase()} ${diagnostics.clone_readiness_score || 0}`,
        readiness: diagnostics.clone_readiness_label || 'unknown'
    }];

    const durationLabel = this.formatSourceClipDuration(diagnostics.duration_seconds);
    if (durationLabel) {
        badges.push({ label: durationLabel });
    }

    if (diagnostics.channels) {
        badges.push({ label: diagnostics.channels === 1 ? 'mono' : 'stereo' });
    }

    return badges;
};

IndexTTSApp.prototype.describeSuggestedPrep = function(suggestion) {
    if (!suggestion) {
        return 'No suggested prep yet.';
    }

    const parts = [];
    const startTime = Number(suggestion.start_time || 0);
    const endTime = suggestion.end_time == null ? null : Number(suggestion.end_time);

    if (startTime > 0 || endTime != null) {
        if (endTime != null) {
            parts.push(`trim to ${startTime.toFixed(1)}s -> ${endTime.toFixed(1)}s`);
        } else if (startTime > 0) {
            parts.push(`trim the start to ${startTime.toFixed(1)}s`);
        }
    }

    if (suggestion.convert_to_mono) {
        parts.push('convert to mono');
    }
    if (suggestion.normalize_audio) {
        parts.push(`normalize toward ${Number(suggestion.target_peak_dbfs || -1).toFixed(1)} dBFS`);
    }
    if (suggestion.use_noise_reduction) {
        const cleanupBackend = suggestion.noise_reduction_backend === 'deepfilter'
            ? 'DeepFilterNet cleanup'
            : 'classic cleanup';
        parts.push(`try light ${cleanupBackend}`);
    }
    if (suggestion.use_vocal_separation) {
        parts.push('try vocal isolation');
    }

    const reasons = Array.isArray(suggestion.reasons) && suggestion.reasons.length
        ? ` ${suggestion.reasons.join(' ')}`
        : '';

    if (!parts.length) {
        return `This clip already looks close to ready.${reasons}`;
    }

    return `Suggested prep: ${parts.join(', ')}.${reasons}`;
};

IndexTTSApp.prototype.resetSpeakerPrepControls = function() {
    ensureSpeakerPrepState(this);
    const defaults = {
        'speaker-prep-start-time': '0',
        'speaker-prep-end-time': '',
        'speaker-prep-target-peak': '-1',
        'speaker-prep-noise-strength': '0.35',
    };

    Object.entries(defaults).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element) {
            element.value = value;
        }
    });

    const toggles = {
        'speaker-prep-convert-mono': true,
        'speaker-prep-normalize': true,
        'speaker-prep-noise-reduction': false,
        'speaker-prep-vocal-separation': false,
    };

    Object.entries(toggles).forEach(([id, checked]) => {
        const element = document.getElementById(id);
        if (element) {
            element.checked = checked;
        }
    });

    const noiseBackend = document.getElementById('speaker-prep-noise-backend');
    if (noiseBackend) {
        noiseBackend.value = 'deepfilter';
    }

    this.maybeAutofillSpeakerPrepOutputName(this.speakerPrepState.selectedSourceClip);
    this.updateSpeakerPrepLabels();
    this.setSpeakerPrepStatus('Prep controls reset to the safest defaults.', 'info');
};

IndexTTSApp.prototype.applyRecommendedSpeakerPrep = function(mode = 'all') {
    ensureSpeakerPrepState(this);
    const suggestion = this.speakerPrepState.currentSourceClipDiagnostics?.suggested_prep;
    if (!suggestion) {
        this.showNotification('Warning', 'Run diagnostics first so the app can suggest a prep recipe', 'warning');
        return;
    }

    const startField = document.getElementById('speaker-prep-start-time');
    const endField = document.getElementById('speaker-prep-end-time');
    if (startField) {
        startField.value = Number(suggestion.start_time || 0).toFixed(2).replace(/\.00$/, '');
    }
    if (endField) {
        endField.value = suggestion.end_time == null ? '' : Number(suggestion.end_time).toFixed(2).replace(/\.00$/, '');
    }

    if (mode !== 'trim') {
        const convertMono = document.getElementById('speaker-prep-convert-mono');
        const normalizeAudio = document.getElementById('speaker-prep-normalize');
        const targetPeak = document.getElementById('speaker-prep-target-peak');
        const noiseReduction = document.getElementById('speaker-prep-noise-reduction');
        const noiseBackend = document.getElementById('speaker-prep-noise-backend');
        const vocalSeparation = document.getElementById('speaker-prep-vocal-separation');

        if (convertMono) convertMono.checked = Boolean(suggestion.convert_to_mono);
        if (normalizeAudio) normalizeAudio.checked = Boolean(suggestion.normalize_audio);
        if (targetPeak) targetPeak.value = String(Number(suggestion.target_peak_dbfs ?? -1));
        if (noiseReduction) noiseReduction.checked = Boolean(suggestion.use_noise_reduction);
        if (noiseBackend) noiseBackend.value = suggestion.noise_reduction_backend || 'deepfilter';
        if (vocalSeparation) vocalSeparation.checked = Boolean(suggestion.use_vocal_separation);
    }

    this.maybeAutofillSpeakerPrepOutputName(this.speakerPrepState.selectedSourceClip);
    this.updateSpeakerPrepLabels();
    this.setSpeakerPrepStatus(
        mode === 'trim'
            ? `Applied the suggested trim window for ${this.speakerPrepState.selectedSourceClip}.`
            : `Applied the recommended prep recipe for ${this.speakerPrepState.selectedSourceClip}.`,
        'success'
    );
};

IndexTTSApp.prototype.loadSourceClips = async function(suppressNotifications = true) {
    ensureSpeakerPrepState(this);
    try {
        const response = await this.apiRequest('/speakers-tools/list-source-clips', {
            suppressErrorNotification: suppressNotifications
        });
        this.speakerPrepState.sourceClips = response.details?.files || [];
        if (typeof this.fetchCompleteAssetLibrary === 'function' && typeof this.applySourceClipAssetLibraryItems === 'function') {
            try {
                const assetResponse = await this.fetchCompleteAssetLibrary('source-clips', {
                    limit: 200,
                    suppressErrorNotification: true,
                    suppressErrorLog: true,
                });
                this.applySourceClipAssetLibraryItems(this.getAssetLibraryItemsFromResponse(assetResponse));
            } catch (assetError) {
                console.warn('Shared source clip asset library metadata unavailable; using source clip list only.', assetError);
            }
        }

        const availableFilenames = new Set(this.speakerPrepState.sourceClips.map((clip) => clip.filename));
        Object.keys(this.speakerPrepState.sourceClipDiagnosticsCache || {}).forEach((filename) => {
            if (!availableFilenames.has(filename)) {
                delete this.speakerPrepState.sourceClipDiagnosticsCache[filename];
            }
        });

        if (this.speakerPrepState.selectedSourceClip && !availableFilenames.has(this.speakerPrepState.selectedSourceClip)) {
            this.speakerPrepState.selectedSourceClip = null;
            this.speakerPrepState.currentSourceClipDiagnostics = null;
        }

        if (!this.speakerPrepState.selectedSourceClip && this.speakerPrepState.sourceClips.length) {
            this.speakerPrepState.selectedSourceClip = this.speakerPrepState.sourceClips[0].filename;
        }

        this.renderSourceClipList();
        if (typeof this.renderVoiceLibraryShelf === 'function') {
            this.renderVoiceLibraryShelf();
        }

        if (!this.speakerPrepState.selectedSourceClip) {
            this.speakerPrepState.currentSourceClipDiagnostics = null;
            this.speakerPrepState.lastSpeakerPrepResult = null;
            this.resetSpeakerPrepDiagnostics();
            this.updateSelectedSourceClipUi();
            return;
        }

        this.maybeAutofillSpeakerPrepOutputName(this.speakerPrepState.selectedSourceClip);
        const cachedDiagnostics = this.getCachedSourceClipDiagnostics(this.speakerPrepState.selectedSourceClip);
        if (cachedDiagnostics) {
            this.speakerPrepState.currentSourceClipDiagnostics = cachedDiagnostics;
            this.renderSourceClipDiagnostics(cachedDiagnostics);
        } else {
            this.speakerPrepState.currentSourceClipDiagnostics = null;
            this.resetSpeakerPrepDiagnostics();
        }

        this.updateSelectedSourceClipUi();
        if (!cachedDiagnostics) {
            this.runSourceClipDiagnostics(this.speakerPrepState.selectedSourceClip, true).catch((error) => {
                if (!this.isSilentBackgroundError?.(error)) {
                    console.warn('Failed to auto-run source clip diagnostics:', error);
                }
            });
        }
    } catch (error) {
        console.error('Failed to load source clips:', error);
        this.speakerPrepState.sourceClips = [];
        this.speakerPrepState.selectedSourceClip = null;
        this.speakerPrepState.currentSourceClipDiagnostics = null;
        this.renderSourceClipList();
        if (typeof this.renderVoiceLibraryShelf === 'function') {
            this.renderVoiceLibraryShelf();
        }
        this.resetSpeakerPrepDiagnostics();
        this.updateSelectedSourceClipUi();
        if (!suppressNotifications) {
            this.showNotification('Error', 'Failed to load source clips', 'error');
        }
    }
};

IndexTTSApp.prototype.renderSourceClipList = function() {
    ensureSpeakerPrepState(this);
    const container = document.getElementById('speaker-prep-source-list');
    const countBadge = document.getElementById('speaker-prep-count');
    if (!container || !countBadge) {
        return;
    }

    const total = this.speakerPrepState.sourceClips.length;
    countBadge.textContent = `${total} clip${total === 1 ? '' : 's'}`;
    container.innerHTML = '';

      if (!total) {
          container.innerHTML = `
             <div class="empty-state">
                  <i class="fas fa-file-audio"></i>
                  <p>No source clips yet.</p>
                  <p class="empty-state-detail">Upload your own source audio here. Source clips are local-only and are not meant to be bundled with releases.</p>
              </div>
          `;
          return;
      }

    this.speakerPrepState.sourceClips.forEach((clip) => {
        const diagnostics = this.getCachedSourceClipDiagnostics(clip.filename);
        const item = document.createElement('div');
        item.className = 'speaker-item voice-card source-clip-card';
        if (this.speakerPrepState.selectedSourceClip === clip.filename) {
            item.classList.add('selected');
        }

        const badgeMarkup = this.buildSourceClipBadges(diagnostics)
            .map((badge) => `
                <span class="source-clip-badge" ${badge.readiness ? `data-readiness="${this.escapeHtml(badge.readiness)}"` : ''}>
                    ${this.escapeHtml(badge.label)}
                </span>
            `)
            .join('');

        const details = [this.formatSpeakerSize(clip), clip.content_type || 'audio file']
            .filter(Boolean)
            .join(' | ');

        item.innerHTML = `
            <div class="speaker-info">
                <i class="fas fa-file-waveform"></i>
                <div class="voice-card-text">
                    <div class="speaker-name">${this.escapeHtml(clip.filename)}</div>
                    <div class="voice-script-label">${diagnostics ? this.escapeHtml(this.describeSuggestedPrep(diagnostics.suggested_prep)) : 'Ready for diagnostics and cleanup'}</div>
                    <div class="speaker-size">${this.escapeHtml(details)}</div>
                    ${badgeMarkup ? `<div class="source-clip-summary">${badgeMarkup}</div>` : ''}
                </div>
            </div>
            <div class="source-clip-actions">
                <button class="btn btn-secondary btn-small" data-action="select">Select</button>
                <button class="btn btn-secondary btn-small" data-action="play">Play</button>
                <button class="btn btn-secondary btn-small" data-action="diagnose">Diagnose</button>
            </div>
        `;

        item.addEventListener('click', (event) => {
            if (event.target instanceof HTMLElement && event.target.closest('button')) {
                return;
            }
            this.selectSourceClip(clip.filename);
        });

        item.querySelector('[data-action="select"]').addEventListener('click', () => {
            this.selectSourceClip(clip.filename);
        });
        item.querySelector('[data-action="play"]').addEventListener('click', () => {
            this.playSourceClipByName(clip.filename);
        });
        item.querySelector('[data-action="diagnose"]').addEventListener('click', () => {
            this.selectSourceClip(clip.filename);
            this.runSourceClipDiagnostics(clip.filename);
        });

        container.appendChild(item);
    });
};

IndexTTSApp.prototype.selectSourceClip = function(filename, options = {}) {
    ensureSpeakerPrepState(this);
    this.speakerPrepState.selectedSourceClip = filename;
    this.speakerPrepState.currentSourceClipDiagnostics = this.getCachedSourceClipDiagnostics(filename);
    this.maybeAutofillSpeakerPrepOutputName(filename);

    const result = document.getElementById('speaker-prep-result');
    const resultActions = document.getElementById('speaker-prep-result-actions');
    if (!options.preserveResult) {
        this.speakerPrepState.lastSpeakerPrepResult = null;
    }
    if (result && !options.preserveResult) {
        result.textContent = 'No prep run yet.';
    }
    if (resultActions && !options.preserveResult) {
        resultActions.style.display = 'none';
    }

    if (this.speakerPrepState.currentSourceClipDiagnostics) {
        this.renderSourceClipDiagnostics(this.speakerPrepState.currentSourceClipDiagnostics);
    } else if (!options.preserveResult) {
        this.resetSpeakerPrepDiagnostics();
    }

    this.renderSourceClipList();
    if (typeof this.renderVoiceLibraryShelf === 'function') {
    this.renderVoiceLibraryShelf();
    }
    this.updateSelectedSourceClipUi();
    this.runSourceClipDiagnostics(filename, true).catch((error) => {
        if (!this.isSilentBackgroundError?.(error)) {
            console.warn('Automatic diagnostics failed:', error);
        }
    });
};

IndexTTSApp.prototype.updateSelectedSourceClipUi = function() {
    ensureSpeakerPrepState(this);
    const info = document.getElementById('speaker-prep-selected-info');
    if (!info) {
        return;
    }
    if (!this.speakerPrepState.selectedSourceClip) {
        info.textContent = 'Select a source clip to view cloning readiness, silence, loudness, and cleanup suggestions.';
        return;
    }

    const diagnostics = this.getCachedSourceClipDiagnostics(this.speakerPrepState.selectedSourceClip);
    if (!diagnostics) {
        info.textContent = `Selected clip: ${this.speakerPrepState.selectedSourceClip}`;
        return;
    }

    const parts = [
        `<strong>${this.escapeHtml(this.speakerPrepState.selectedSourceClip)}</strong>`,
        `${this.escapeHtml(String(diagnostics.clone_readiness_label || 'unknown').toUpperCase())} ${this.escapeHtml(diagnostics.clone_readiness_score || 0)}`,
    ];

    const durationLabel = this.formatSourceClipDuration(diagnostics.duration_seconds);
    if (durationLabel) {
        parts.push(this.escapeHtml(durationLabel));
    }
    if (diagnostics.channels) {
        parts.push(diagnostics.channels === 1 ? 'mono' : 'stereo');
    }
    if (diagnostics.level_dbfs != null) {
        parts.push(`${Number(diagnostics.level_dbfs).toFixed(1)} dBFS`);
    }

    info.innerHTML = parts.join(' &bull; ');
};

IndexTTSApp.prototype.resetSpeakerPrepDiagnostics = function() {
    const diagnostics = document.getElementById('speaker-prep-diagnostics');
    const emptyState = document.getElementById('speaker-prep-diagnostics-empty');
    const recipeSummary = document.getElementById('speaker-prep-recipe-summary');
    const result = document.getElementById('speaker-prep-result');
    const resultActions = document.getElementById('speaker-prep-result-actions');

    if (diagnostics) diagnostics.style.display = 'none';
    if (emptyState) emptyState.style.display = 'block';
    if (recipeSummary) recipeSummary.textContent = '';
    if (result && !result.textContent.trim()) {
        result.textContent = 'No prep run yet.';
    }
    if (resultActions && !this.speakerPrepState.lastSpeakerPrepResult) {
        resultActions.style.display = 'none';
    }
};

IndexTTSApp.prototype.runSourceClipDiagnostics = async function(filename = null, suppressNotification = false) {
    ensureSpeakerPrepState(this);
    const targetFilename = filename || this.speakerPrepState.selectedSourceClip;
    if (!targetFilename) {
        this.showNotification('Error', 'Select a source clip first', 'error');
        return;
    }

    try {
        this.setSpeakerPrepStatus(`Checking ${targetFilename}...`);
        const response = await this.apiRequest(`/speakers-tools/source-clip-diagnostics/${encodeURIComponent(targetFilename)}`, {
            suppressErrorNotification: suppressNotification,
            suppressErrorLog: suppressNotification,
        });
        this.speakerPrepState.currentSourceClipDiagnostics = response.details?.diagnostics || null;
        this.speakerPrepState.sourceClipDiagnosticsCache[targetFilename] = this.speakerPrepState.currentSourceClipDiagnostics;
        this.renderSourceClipDiagnostics(this.speakerPrepState.currentSourceClipDiagnostics);
        this.renderSourceClipList();
        if (typeof this.renderVoiceLibraryShelf === 'function') {
            this.renderVoiceLibraryShelf();
        }
        this.updateSelectedSourceClipUi();
        this.setSpeakerPrepStatus(`Diagnostics ready for ${targetFilename}`, 'success');
    } catch (error) {
        if (!suppressNotification && !this.isSilentBackgroundError?.(error)) {
            console.error('Failed to run source clip diagnostics:', error);
        }
        if (!suppressNotification) {
            this.showNotification('Error', 'Failed to analyze source clip', 'error');
        }
        throw error;
    }
};

IndexTTSApp.prototype.renderSourceClipDiagnostics = function(diagnostics) {
    const diagnosticsEl = document.getElementById('speaker-prep-diagnostics');
    const emptyState = document.getElementById('speaker-prep-diagnostics-empty');
    const badge = document.getElementById('speaker-prep-score-badge');
    const copy = document.getElementById('speaker-prep-score-copy');
    const grid = document.getElementById('speaker-prep-metrics-grid');
    const recipeSummary = document.getElementById('speaker-prep-recipe-summary');
    const recommendations = document.getElementById('speaker-prep-recommendations-list');

    if (!diagnosticsEl || !emptyState || !badge || !copy || !grid || !recipeSummary || !recommendations) {
        return;
    }

    if (!diagnostics) {
        diagnosticsEl.style.display = 'none';
        emptyState.style.display = 'block';
        recipeSummary.textContent = '';
        return;
    }

    diagnosticsEl.style.display = 'block';
    emptyState.style.display = 'none';

    badge.textContent = `${String(diagnostics.clone_readiness_label || 'unknown').toUpperCase()} ${diagnostics.clone_readiness_score || 0}/100`;
    badge.dataset.readiness = diagnostics.clone_readiness_label || 'unknown';
    const gateLabel = diagnostics.quality_gate?.label || 'Review needed';
    copy.textContent = `${gateLabel}. ${diagnostics.recommended_action_summary || ''}`.trim();

    recipeSummary.innerHTML = `
        <strong>${this.escapeHtml(gateLabel)}:</strong> ${this.escapeHtml(this.describeSuggestedPrep(diagnostics.suggested_prep))}
    `;

    const metricItems = [
        ['Gate', gateLabel],
        ['Perceptual', `${diagnostics.score_breakdown?.perceptual_quality ?? 'n/a'}/100`],
        ['Acoustic', `${diagnostics.score_breakdown?.acoustic_clarity ?? 'n/a'}/100`],
        ['Structural', `${diagnostics.score_breakdown?.structural_integrity ?? 'n/a'}/100`],
        ['Format', `${diagnostics.score_breakdown?.format_and_dynamics ?? 'n/a'}/100`],
        ['Duration', `${diagnostics.duration_seconds}s`],
        ['Active Speech', `${diagnostics.active_speech_seconds ?? diagnostics.duration_seconds}s`],
        ['Channels', String(diagnostics.channels)],
        ['Sample Rate', `${diagnostics.sample_rate_hz} Hz`],
        ['Source Type', diagnostics.is_lossy_source ? 'lossy' : 'lossless / wav-like'],
        ['Level', diagnostics.level_dbfs == null ? 'n/a' : `${diagnostics.level_dbfs.toFixed(1)} dBFS`],
        ['Peak', diagnostics.peak_dbfs == null ? 'n/a' : `${diagnostics.peak_dbfs.toFixed(1)} dBFS`],
        ['Silence', `${diagnostics.silence_percent}%`],
        ['Leading Silence', `${diagnostics.leading_silence_ms} ms`],
        ['Trailing Silence', `${diagnostics.trailing_silence_ms} ms`],
    ];

    grid.innerHTML = metricItems.map(([label, value]) => `
        <div class="speaker-prep-metric-card">
            <div class="speaker-prep-metric-label">${this.escapeHtml(label)}</div>
            <div class="speaker-prep-metric-value">${this.escapeHtml(value)}</div>
        </div>
    `).join('');

    const combinedRecommendations = [
        ...(diagnostics.hard_fail_reasons || []).map((item) => `Hard fail: ${item}`),
        ...(diagnostics.repairable_issues || []).map((item) => `Repairable: ${item}`),
        ...(diagnostics.warnings || []).map((item) => `Warning: ${item}`),
        ...(diagnostics.recommendations || []),
    ];
    recommendations.innerHTML = combinedRecommendations
        .map((item) => `<li>${this.escapeHtml(item)}</li>`)
        .join('');
};

IndexTTSApp.prototype.uploadSourceClip = async function() {
    const fileInput = document.getElementById('speaker-prep-upload-file');
    const nameInput = document.getElementById('speaker-prep-upload-name');
    const file = fileInput?.files?.[0];

    if (!file) {
        this.showNotification('Error', 'Pick an audio file first', 'error');
        return;
    }

    const formData = new FormData();
    formData.append('file', file);
    if (nameInput?.value?.trim()) {
        formData.append('output_name', nameInput.value.trim());
    }

    try {
        this.setSpeakerPrepStatus(`Uploading ${file.name}...`);
        const response = await fetch(`${this.apiBaseUrl}/speakers-tools/upload-source-clip`, {
            method: 'POST',
            body: formData
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.detail || data.message || 'Upload failed');
        }

        const uploadedFilename = data.details?.filename || file.name;
        this.showNotification('Success', `Uploaded ${uploadedFilename}`, 'success');
        this.setSpeakerPrepStatus(`Uploaded ${uploadedFilename}`, 'success');
        if (fileInput) fileInput.value = '';
        if (nameInput) nameInput.value = '';
        await this.loadSourceClips();
        this.selectSourceClip(uploadedFilename);
    } catch (error) {
        console.error('Failed to upload source clip:', error);
        this.showNotification('Error', error.message || 'Failed to upload source clip', 'error');
        this.setSpeakerPrepStatus('Upload failed', 'error');
    }
};

IndexTTSApp.prototype.playSourceClipByName = async function(filename) {
    if (!filename) {
        return;
    }
    const audioUrl = `${this.apiBaseUrl}/files/download/source_clips/${encodeURIComponent(filename)}`;
    await this.playVersionAudio(`source_clips/${filename}`, audioUrl);
};

IndexTTSApp.prototype.playSelectedSourceClip = async function() {
    ensureSpeakerPrepState(this);
    if (!this.speakerPrepState.selectedSourceClip) {
        this.showNotification('Error', 'Select a source clip first', 'error');
        return;
    }
    await this.playSourceClipByName(this.speakerPrepState.selectedSourceClip);
};

IndexTTSApp.prototype.deleteSelectedSourceClip = async function() {
    ensureSpeakerPrepState(this);
    if (!this.speakerPrepState.selectedSourceClip) {
        this.showNotification('Error', 'Select a source clip first', 'error');
        return;
    }

    const target = this.speakerPrepState.selectedSourceClip;
    if (!window.confirm(`Delete source clip ${target}?`)) {
        return;
    }

    try {
        await this.apiRequest(`/files/source_clips/${encodeURIComponent(target)}`, {
            method: 'DELETE'
        });
        this.showNotification('Success', `Deleted ${target}`, 'success');
        this.speakerPrepState.selectedSourceClip = null;
        this.speakerPrepState.currentSourceClipDiagnostics = null;
        delete this.speakerPrepState.sourceClipDiagnosticsCache[target];
        this.speakerPrepState.lastSpeakerPrepResult = null;
        await this.loadSourceClips();
    } catch (error) {
        console.error('Failed to delete source clip:', error);
        this.showNotification('Error', 'Failed to delete source clip', 'error');
    }
};

IndexTTSApp.prototype.getSpeakerPrepRequestBody = function(forcedCategory = null) {
    ensureSpeakerPrepState(this);
    const targetCategory = forcedCategory || document.getElementById('speaker-prep-target-category')?.value || 'speakers';
    const endTimeRaw = document.getElementById('speaker-prep-end-time')?.value?.trim();

    return {
        source_filename: this.speakerPrepState.selectedSourceClip,
        output_name: document.getElementById('speaker-prep-output-name')?.value?.trim() || this.buildSpeakerPrepOutputName(this.speakerPrepState.selectedSourceClip),
        target_category: targetCategory,
        start_time: Number(document.getElementById('speaker-prep-start-time')?.value || 0),
        end_time: endTimeRaw ? Number(endTimeRaw) : null,
        convert_to_mono: Boolean(document.getElementById('speaker-prep-convert-mono')?.checked),
        normalize_audio: Boolean(document.getElementById('speaker-prep-normalize')?.checked),
        target_peak_dbfs: Number(document.getElementById('speaker-prep-target-peak')?.value || -1),
        use_noise_reduction: Boolean(document.getElementById('speaker-prep-noise-reduction')?.checked),
        noise_reduction_backend: document.getElementById('speaker-prep-noise-backend')?.value || 'deepfilter',
        noise_reduction_strength: Number(document.getElementById('speaker-prep-noise-strength')?.value || 0.35),
        use_vocal_separation: Boolean(document.getElementById('speaker-prep-vocal-separation')?.checked),
    };
};

IndexTTSApp.prototype.prepareSelectedSourceClip = async function(forcedCategory = null) {
    ensureSpeakerPrepState(this);
    if (!this.speakerPrepState.selectedSourceClip) {
        this.showNotification('Error', 'Select a source clip first', 'error');
        return;
    }

    const requestBody = this.getSpeakerPrepRequestBody(forcedCategory);
    const targetLabel = requestBody.target_category === 'speakers' ? 'speaker file' : 'prepared source clip';

    try {
        this.setSpeakerPrepStatus(`Preparing ${this.speakerPrepState.selectedSourceClip}...`);
        const response = await this.apiRequest('/speakers-tools/prepare-source-clip', {
            method: 'POST',
            body: JSON.stringify(requestBody)
        });

        const details = response.details || {};
        this.speakerPrepState.lastSpeakerPrepResult = details;
        this.renderSpeakerPrepResult(details);
        this.showNotification('Success', `Created ${details.output_filename}`, 'success');
        this.setSpeakerPrepStatus(`Built ${targetLabel}: ${details.output_filename}`, 'success');

        await this.loadSourceClips();
        if (requestBody.target_category === 'speakers') {
            await this.loadSpeakers();
        } else if (details.output_filename) {
            this.selectSourceClip(details.output_filename, { preserveResult: true });
        }
    } catch (error) {
        console.error('Failed to prepare source clip:', error);
        this.showNotification('Error', error.message || 'Failed to prepare source clip', 'error');
        this.setSpeakerPrepStatus('Speaker prep failed', 'error');
    }
};

IndexTTSApp.prototype.renderSpeakerPrepResult = function(details) {
    ensureSpeakerPrepState(this);
    const result = document.getElementById('speaker-prep-result');
    const resultActions = document.getElementById('speaker-prep-result-actions');
    const loadOutputBtn = document.getElementById('speaker-prep-load-output-btn');
    if (!result) {
        return;
    }

    const before = details.before || {};
    const after = details.after || {};
    const notes = details.processing_notes || [];
    const beforeScore = Number(before.clone_readiness_score || 0);
    const afterScore = Number(after.clone_readiness_score || 0);
    const scoreDelta = afterScore - beforeScore;

    result.innerHTML = `
        <div><strong>Output:</strong> ${this.escapeHtml(details.output_filename || 'unknown')} <span class="speaker-prep-result-improvement">${scoreDelta >= 0 ? '+' : ''}${scoreDelta} score</span></div>
        <div class="speaker-prep-result-grid">
            <div class="speaker-prep-result-card">
                <strong>Saved To</strong>
                <div>${this.escapeHtml(details.target_category || 'unknown')}</div>
            </div>
            <div class="speaker-prep-result-card">
                <strong>Before</strong>
                <div>${this.escapeHtml(String(before.clone_readiness_label || 'n/a').toUpperCase())} ${this.escapeHtml(before.clone_readiness_score || 'n/a')}</div>
            </div>
            <div class="speaker-prep-result-card">
                <strong>After</strong>
                <div>${this.escapeHtml(String(after.clone_readiness_label || 'n/a').toUpperCase())} ${this.escapeHtml(after.clone_readiness_score || 'n/a')}</div>
            </div>
            <div class="speaker-prep-result-card">
                <strong>Trimmed Duration</strong>
                <div>${this.escapeHtml(after.duration_seconds || 'n/a')}s</div>
            </div>
        </div>
        <div><strong>Notes:</strong> ${notes.length ? this.escapeHtml(notes.join(' ')) : 'No extra processing notes.'}</div>
    `;

    if (resultActions) {
        resultActions.style.display = 'flex';
    }
    if (loadOutputBtn) {
        loadOutputBtn.style.display = details.target_category === 'source_clips' ? 'inline-flex' : 'none';
    }
};

IndexTTSApp.prototype.playLastPreparedOutput = async function() {
    ensureSpeakerPrepState(this);
    const details = this.speakerPrepState.lastSpeakerPrepResult;
    if (!details?.output_filename || !details?.target_category) {
        this.showNotification('Warning', 'Prepare a clip first', 'warning');
        return;
    }

    const category = details.target_category === 'speakers' ? 'speakers' : 'source_clips';
    const audioUrl = `${this.apiBaseUrl}/files/download/${category}/${encodeURIComponent(details.output_filename)}`;
    await this.playVersionAudio(`${category}/${details.output_filename}`, audioUrl);
};

IndexTTSApp.prototype.loadLastPreparedOutputAsSource = async function() {
    ensureSpeakerPrepState(this);
    const details = this.speakerPrepState.lastSpeakerPrepResult;
    if (!details?.output_filename || details.target_category !== 'source_clips') {
        this.showNotification('Warning', 'The latest prep output is not in Source Clips', 'warning');
        return;
    }

    await this.loadSourceClips();
    this.selectSourceClip(details.output_filename, { preserveResult: true });
    this.showNotification('Success', `Loaded ${details.output_filename} as the active source clip`, 'success');
};
