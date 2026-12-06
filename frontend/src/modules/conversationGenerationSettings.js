IndexTTSApp.prototype.getDefaultGenerationSettings = function() {
    return {
        generation_preset: 'balanced',
        versions_per_line: 3,
        similarity_threshold: 0.6,
        auto_regen_attempts: 1,
        seed_strategy: 'fully_random',
        fixed_base_seed: 1234,
        scene_pacing_profile: 'balanced',
        scene_gap_ms: 140,
        respect_punctuation_pauses: true,
        speaker_pacing: [],
        emotion_weight: 1.0,
        use_random_sampling: false,
        max_text_tokens_per_segment: 120,
        do_sample: true,
        top_p: 0.8,
        top_k: 30,
        temperature: 0.8,
        length_penalty: 0.0,
        num_beams: 3,
        repetition_penalty: 10,
        max_mel_tokens: 1500
    };
};

IndexTTSApp.prototype.getSeedStrategyHelpText = function(seedStrategy) {
    const helpText = {
        fully_random: 'Every generated version gets a fresh unique seed. Highest variation, lowest reproducibility.',
        random_base_sequential: 'Picks a random base seed for this run, then offsets it by line and version so the run is reproducible after export.',
        fixed_base_sequential: 'Uses your fixed base seed and offsets it by line and version. Best when you want a run you can recreate later.',
        fixed_base_reused_list: 'Builds one sequential seed list from the fixed base seed and reuses that same list for every line.',
        random_base_reused_list: 'Builds one random-looking seed list from a random base seed and reuses it for every line in this run.'
    };

    return helpText[seedStrategy] || helpText.fully_random;
};

IndexTTSApp.prototype.updateSeedStrategyUi = function(seedStrategy) {
    const normalizedStrategy = seedStrategy || 'fully_random';
    const helpElement = document.getElementById('seed-strategy-help');
    const fixedSeedGroup = document.getElementById('fixed-base-seed-group');

    if (helpElement) {
        helpElement.textContent = this.getSeedStrategyHelpText(normalizedStrategy);
    }

    if (fixedSeedGroup) {
        const needsFixedSeed = normalizedStrategy === 'fixed_base_sequential' || normalizedStrategy === 'fixed_base_reused_list';
        fixedSeedGroup.style.display = needsFixedSeed ? 'block' : 'none';
    }
};

IndexTTSApp.prototype.getGenerationPresets = function() {
    return {
        clone_fidelity: {
            label: 'Clone Fidelity',
            helpText: 'Best when voice match matters more than expressiveness. Uses steadier decoding and lower emotion weight, but can sound more rigid on some voices.',
            settings: {
                generation_preset: 'clone_fidelity',
                emotion_weight: 0.7,
                use_random_sampling: false,
                max_text_tokens_per_segment: 180,
                do_sample: false,
                top_p: 0.75,
                top_k: 20,
                temperature: 0.7,
                length_penalty: 0.0,
                num_beams: 5,
                repetition_penalty: 7,
                max_mel_tokens: 2000
            }
        },
        balanced: {
            label: 'Balanced',
            helpText: 'Keeps the upstream-style defaults and works well as the normal starting point.',
            settings: {
                generation_preset: 'balanced',
                emotion_weight: 1.0,
                use_random_sampling: false,
                max_text_tokens_per_segment: 120,
                do_sample: true,
                top_p: 0.8,
                top_k: 30,
                temperature: 0.8,
                length_penalty: 0.0,
                num_beams: 3,
                repetition_penalty: 10,
                max_mel_tokens: 1500
            }
        },
        expressive: {
            label: 'Expressive',
            helpText: 'Useful when you want more dramatic delivery, but it can drift farther from the reference voice than Clone Fidelity.',
            settings: {
                generation_preset: 'expressive',
                emotion_weight: 1.0,
                use_random_sampling: false,
                max_text_tokens_per_segment: 120,
                do_sample: true,
                top_p: 0.9,
                top_k: 40,
                temperature: 0.9,
                length_penalty: 0.0,
                num_beams: 3,
                repetition_penalty: 9,
                max_mel_tokens: 1700
            }
        }
    };
};

IndexTTSApp.prototype.getScenePacingPresets = function() {
    return {
        relaxed: {
            label: 'Relaxed',
            default_gap_ms: 220,
            helpText: 'Leaves more air between lines. Good for reflective scenes and slower speakers.'
        },
        balanced: {
            label: 'Balanced',
            default_gap_ms: 140,
            helpText: 'A natural middle ground. Good default for most conversations.'
        },
        snappy: {
            label: 'Snappy',
            default_gap_ms: 75,
            helpText: 'Keeps exchanges moving. Good for comedy and fast back-and-forth scenes.'
        },
        tense: {
            label: 'Tense',
            default_gap_ms: 45,
            helpText: 'Compresses pauses for anxious scenes, interruptions, and arguments.'
        }
    };
};

IndexTTSApp.prototype.getDialoguePacingPresets = function() {
    return {
        natural: {
            label: 'Natural',
            helpText: 'Balanced scene rhythm with neutral speaker delivery. Best everyday starting point before fine-tuning any individual speaker.',
            scene_pacing_profile: 'balanced',
            scene_gap_ms: 140,
            respect_punctuation_pauses: true,
            speaker_delivery_rate: 1.0,
        },
        calm: {
            label: 'Calm',
            helpText: 'Adds more breathing room while keeping voice speed neutral. Good for softer scenes, narration, and thoughtful exchanges.',
            scene_pacing_profile: 'relaxed',
            scene_gap_ms: 220,
            respect_punctuation_pauses: true,
            speaker_delivery_rate: 1.0,
        },
        argument: {
            label: 'Argument',
            helpText: 'Tightens pauses without globally time-stretching voices. Good for heated exchanges where people keep stepping on each other.',
            scene_pacing_profile: 'tense',
            scene_gap_ms: 45,
            respect_punctuation_pauses: true,
            speaker_delivery_rate: 1.0,
        },
        panic: {
            label: 'Panic',
            helpText: 'Uses the tightest scene gaps but keeps voice speed natural. Use per-speaker sliders only when a specific voice needs it.',
            scene_pacing_profile: 'tense',
            scene_gap_ms: 25,
            respect_punctuation_pauses: true,
            speaker_delivery_rate: 1.0,
        },
    };
};

IndexTTSApp.prototype.getDialoguePacingPresetDefaultRate = function(presetName = null) {
    const presets = this.getDialoguePacingPresets();
    const resolvedPreset = presets[presetName || document.getElementById('dialogue-pacing-preset')?.value || 'natural'] || presets.natural;
    return Number(resolvedPreset.speaker_delivery_rate || 1.0);
};

IndexTTSApp.prototype.updateDialoguePacingPresetHelp = function(presetName) {
    const helpElement = document.getElementById('dialogue-pacing-preset-help');
    if (!helpElement) return;

    const presets = this.getDialoguePacingPresets();
    helpElement.textContent = (presets[presetName] || presets.natural).helpText;
};

IndexTTSApp.prototype.updateScenePacingUi = function(profileName, applyPresetGap = false) {
    const presets = this.getScenePacingPresets();
    const preset = presets[profileName] || presets.balanced;
    const helpElement = document.getElementById('scene-pacing-help');
    const gapInput = document.getElementById('scene-gap-ms');
    const gapValue = document.getElementById('scene-gap-ms-value');

    if (helpElement) {
        helpElement.textContent = preset.helpText;
    }

    if (gapInput && applyPresetGap) {
        gapInput.value = preset.default_gap_ms;
        gapInput.dispatchEvent(new Event('input', { bubbles: true }));
    }

    if (gapInput && gapValue) {
        gapValue.textContent = `${parseInt(gapInput.value || `${preset.default_gap_ms}`, 10)} ms`;
    }
};

IndexTTSApp.prototype.captureSpeakerPacingSettings = function() {
    const rows = Array.from(document.querySelectorAll('.speaker-pacing-row'));
    return rows.map((row) => {
        const speakerFilename = row.dataset.speakerFilename || '';
        const deliveryRate = parseFloat(row.querySelector('.speaker-pacing-slider')?.value || '1.0');
        return {
            speaker_filename: speakerFilename,
            delivery_rate: Number.isFinite(deliveryRate) ? deliveryRate : 1.0
        };
    });
};

IndexTTSApp.prototype.updateSpeakerPacingRowLabel = function(row) {
    if (!row) return;
    const slider = row.querySelector('.speaker-pacing-slider');
    const valueElement = row.querySelector('.speaker-pacing-value');
    if (!slider || !valueElement) return;

    const deliveryRate = parseFloat(slider.value || '1.0');
    let tone = 'Natural';
    if (deliveryRate < 0.97) tone = 'Slower';
    if (deliveryRate > 1.03) tone = 'Faster';
    valueElement.textContent = `${tone} (${deliveryRate.toFixed(2)}x)`;
};

IndexTTSApp.prototype.applySpeakerPacingDefaults = function(deliveryRate = 1.0) {
    const resolvedRate = Number.isFinite(Number(deliveryRate)) ? Number(deliveryRate) : 1.0;
    const rows = Array.from(document.querySelectorAll('.speaker-pacing-row'));
    rows.forEach((row) => {
        const slider = row.querySelector('.speaker-pacing-slider');
        if (!slider) return;
        slider.value = resolvedRate.toFixed(2);
        this.updateSpeakerPacingRowLabel(row);
    });
    this.settingsState.pendingSpeakerPacingSettings = this.captureSpeakerPacingSettings();
};

IndexTTSApp.prototype.applySpeakerPacingSettings = function(settingsList = []) {
    const normalizedSettings = Array.isArray(settingsList) ? settingsList : [];
    this.settingsState.pendingSpeakerPacingSettings = normalizedSettings;
    const fallbackRate = this.getDialoguePacingPresetDefaultRate();

    const rows = Array.from(document.querySelectorAll('.speaker-pacing-row'));
    if (!rows.length) {
        return;
    }

    const settingMap = {};
    normalizedSettings.forEach((entry) => {
        const speakerFilename = String(entry?.speaker_filename || '').trim();
        if (!speakerFilename) return;
        settingMap[speakerFilename.toLowerCase()] = parseFloat(entry.delivery_rate || '1.0');
        settingMap[speakerFilename.replace(/\.(wav|mp3|ogg|flac|m4a)$/i, '').toLowerCase()] = parseFloat(entry.delivery_rate || '1.0');
    });

    rows.forEach((row) => {
        const filename = String(row.dataset.speakerFilename || '').toLowerCase();
        const stem = filename.replace(/\.(wav|mp3|ogg|flac|m4a)$/i, '');
        const resolvedRate = settingMap[filename] ?? settingMap[stem] ?? fallbackRate;
        const slider = row.querySelector('.speaker-pacing-slider');
        if (slider) {
            slider.value = Number.isFinite(resolvedRate) ? resolvedRate : 1.0;
        }
        this.updateSpeakerPacingRowLabel(row);
    });
};

IndexTTSApp.prototype.applyDialoguePacingPreset = function(presetName, notify = false) {
    const presets = this.getDialoguePacingPresets();
    const preset = presets[presetName] || presets.natural;
    const presetSelect = document.getElementById('dialogue-pacing-preset');
    const scenePacingSelect = document.getElementById('scene-pacing-profile');
    const sceneGapInput = document.getElementById('scene-gap-ms');
    const punctuationInput = document.getElementById('respect-punctuation-pauses');

    if (presetSelect) {
        presetSelect.value = presetName in presets ? presetName : 'natural';
    }

    this.updateDialoguePacingPresetHelp(presetSelect?.value || 'natural');

    if (scenePacingSelect) {
        scenePacingSelect.value = preset.scene_pacing_profile;
    }
    if (sceneGapInput) {
        sceneGapInput.value = preset.scene_gap_ms;
    }
    if (punctuationInput) {
        punctuationInput.checked = Boolean(preset.respect_punctuation_pauses);
    }

    this.updateScenePacingUi(preset.scene_pacing_profile, false);

    if (document.querySelectorAll('.speaker-pacing-row').length) {
        this.applySpeakerPacingDefaults(preset.speaker_delivery_rate);
    } else {
        this.settingsState.pendingSpeakerPacingSettings = [];
    }

    if (notify && this.showNotification) {
        this.showNotification('Pacing Preset Applied', `${preset.label} pacing loaded`, 'info');
    }
};

IndexTTSApp.prototype.renderSpeakerPacingControls = function(lines = null) {
    const container = document.getElementById('speaker-pacing-list');
    if (!container) return;

    const sourceLines = Array.isArray(lines) ? lines : this.scriptCanvasState.conversationScript;
    const existingSettings = this.captureSpeakerPacingSettings();
    const presetDefaultRate = this.getDialoguePacingPresetDefaultRate();
    const preferredSettings = (this.settingsState.pendingSpeakerPacingSettings && this.settingsState.pendingSpeakerPacingSettings.length)
        ? this.settingsState.pendingSpeakerPacingSettings
        : existingSettings;

    const speakerMap = new Map();
    (sourceLines || []).forEach((line) => {
        const speakerFilename = line?.speaker_filename || line?.speaker || '';
        if (!speakerFilename) return;
        if (!speakerMap.has(speakerFilename)) {
            speakerMap.set(speakerFilename, {
                speaker_filename: speakerFilename,
                speaker_label: line?.speaker || speakerFilename.replace(/\.(wav|mp3|ogg|flac|m4a)$/i, '')
            });
        }
    });

    container.innerHTML = '';

    if (!speakerMap.size) {
        container.innerHTML = `
            <div class="empty-state compact-empty-state">
                <i class="fas fa-user-clock"></i>
                <p>Parse a script first to set speaker pacing.</p>
            </div>
        `;
        this.settingsState.pendingSpeakerPacingSettings = preferredSettings;
        return;
    }

    speakerMap.forEach((speakerInfo) => {
        const row = document.createElement('div');
        row.className = 'speaker-pacing-row';
        row.dataset.speakerFilename = speakerInfo.speaker_filename;
        row.innerHTML = `
            <div class="speaker-pacing-name">
                <strong>${speakerInfo.speaker_label}</strong>
                <span>${speakerInfo.speaker_filename}</span>
            </div>
            <div class="speaker-pacing-controls">
                <input
                    type="range"
                    class="speaker-pacing-slider"
                    min="0.85"
                    max="1.15"
                    step="0.01"
                    value="${presetDefaultRate.toFixed(2)}"
                >
                <span class="speaker-pacing-value">Natural (${presetDefaultRate.toFixed(2)}x)</span>
                <button type="button" class="btn btn-secondary btn-small speaker-pacing-reset">Reset</button>
            </div>
        `;

        const slider = row.querySelector('.speaker-pacing-slider');
        const resetButton = row.querySelector('.speaker-pacing-reset');
        if (slider) {
            slider.addEventListener('input', () => {
                this.updateSpeakerPacingRowLabel(row);
            });
        }
        if (resetButton) {
            resetButton.addEventListener('click', () => {
                if (slider) {
                    slider.value = this.getDialoguePacingPresetDefaultRate().toFixed(2);
                    this.updateSpeakerPacingRowLabel(row);
                }
            });
        }

        container.appendChild(row);
    });

    if (preferredSettings.length) {
        this.applySpeakerPacingSettings(preferredSettings);
    } else {
        this.applySpeakerPacingDefaults(presetDefaultRate);
    }
};

IndexTTSApp.prototype.updateGenerationPresetHelp = function(presetName) {
    const helpElement = document.getElementById('generation-preset-help');
    if (!helpElement) return;

    const presets = this.getGenerationPresets();
    helpElement.textContent = presets[presetName]?.helpText || presets.balanced.helpText;
};

IndexTTSApp.prototype.applyGenerationPreset = function(presetName, notify = false) {
    const presets = this.getGenerationPresets();
    const preset = presets[presetName] || presets.balanced;
    const presetSelect = document.getElementById('generation-preset');

    if (presetSelect) {
        presetSelect.value = preset.settings.generation_preset;
    }

    this.applyGenerationSettings(preset.settings);
    this.updateGenerationPresetHelp(preset.settings.generation_preset);

    if (notify && this.showNotification) {
        this.showNotification('Preset Applied', `${preset.label} preset loaded`, 'info');
    }
};

IndexTTSApp.prototype.captureGenerationSettings = function() {
    const fixedBaseSeed = parseInt(document.getElementById('fixed-base-seed')?.value || '1234', 10);

    return {
        generation_preset: document.getElementById('generation-preset')?.value || 'balanced',
        pacing_preset: document.getElementById('dialogue-pacing-preset')?.value || 'natural',
        versions_per_line: parseInt(document.getElementById('versions-per-line')?.value || '3', 10),
        similarity_threshold: parseFloat(document.getElementById('similarity-threshold')?.value || '0.6'),
        auto_regen_attempts: parseInt(document.getElementById('auto-regen-attempts')?.value || '1', 10),
        seed_strategy: document.getElementById('seed-strategy')?.value || 'fully_random',
        fixed_base_seed: Number.isFinite(fixedBaseSeed) ? fixedBaseSeed : 1234,
        scene_pacing_profile: document.getElementById('scene-pacing-profile')?.value || 'balanced',
        scene_gap_ms: parseInt(document.getElementById('scene-gap-ms')?.value || '140', 10),
        respect_punctuation_pauses: document.getElementById('respect-punctuation-pauses')?.checked ?? true,
        speaker_pacing: this.captureSpeakerPacingSettings(),
        emotion_weight: parseFloat(document.getElementById('emotion-weight')?.value || '1.0'),
        use_random_sampling: document.getElementById('use-random-sampling')?.checked || false,
        max_text_tokens_per_segment: parseInt(document.getElementById('max-text-tokens')?.value || '120', 10),
        do_sample: document.getElementById('do-sample')?.checked ?? true,
        top_p: parseFloat(document.getElementById('top-p')?.value || '0.8'),
        top_k: parseInt(document.getElementById('top-k')?.value || '30', 10),
        temperature: parseFloat(document.getElementById('temperature')?.value || '0.8'),
        length_penalty: parseFloat(document.getElementById('length-penalty')?.value || '0.0'),
        num_beams: parseInt(document.getElementById('num-beams')?.value || '3', 10),
        repetition_penalty: parseFloat(document.getElementById('repetition-penalty')?.value || '10'),
        max_mel_tokens: parseInt(document.getElementById('max-mel-tokens')?.value || '1500', 10)
    };
};

IndexTTSApp.prototype.applyGenerationSettings = function(settings = {}) {
    const presetSelect = document.getElementById('generation-preset');
    if (presetSelect) {
        presetSelect.value = settings.generation_preset || 'balanced';
    }
    const pacingPresetSelect = document.getElementById('dialogue-pacing-preset');
    const effectivePacingPreset = settings.pacing_preset || pacingPresetSelect?.value || 'natural';
    if (pacingPresetSelect) {
        pacingPresetSelect.value = effectivePacingPreset;
    }

    const assignments = [
        ['versions-per-line', settings.versions_per_line],
        ['similarity-threshold', settings.similarity_threshold],
        ['auto-regen-attempts', settings.auto_regen_attempts],
        ['fixed-base-seed', settings.fixed_base_seed],
        ['scene-gap-ms', settings.scene_gap_ms],
        ['emotion-weight', settings.emotion_weight],
        ['max-text-tokens', settings.max_text_tokens_per_segment],
        ['top-p', settings.top_p],
        ['top-k', settings.top_k],
        ['temperature', settings.temperature],
        ['length-penalty', settings.length_penalty],
        ['num-beams', settings.num_beams],
        ['repetition-penalty', settings.repetition_penalty],
        ['max-mel-tokens', settings.max_mel_tokens]
    ];

    assignments.forEach(([elementId, value]) => {
        if (value === undefined || value === null) return;
        const element = document.getElementById(elementId);
        if (!element) return;
        element.value = value;
        element.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const seedStrategySelect = document.getElementById('seed-strategy');
    const effectiveSeedStrategy = settings.seed_strategy || seedStrategySelect?.value || 'fully_random';
    if (seedStrategySelect) {
        seedStrategySelect.value = effectiveSeedStrategy;
    }

    const scenePacingSelect = document.getElementById('scene-pacing-profile');
    const effectiveScenePacing = settings.scene_pacing_profile || scenePacingSelect?.value || 'balanced';
    if (scenePacingSelect) {
        scenePacingSelect.value = effectiveScenePacing;
    }

    const doSample = document.getElementById('do-sample');
    if (doSample && settings.do_sample !== undefined) {
        doSample.checked = Boolean(settings.do_sample);
    }

    const useRandomSampling = document.getElementById('use-random-sampling');
    if (useRandomSampling && settings.use_random_sampling !== undefined) {
        useRandomSampling.checked = Boolean(settings.use_random_sampling);
    }

    const respectPunctuationPauses = document.getElementById('respect-punctuation-pauses');
    if (respectPunctuationPauses && settings.respect_punctuation_pauses !== undefined) {
        respectPunctuationPauses.checked = Boolean(settings.respect_punctuation_pauses);
    }

    this.updateGenerationPresetHelp(settings.generation_preset || 'balanced');
    this.updateSeedStrategyUi(effectiveSeedStrategy);
    this.updateDialoguePacingPresetHelp(effectivePacingPreset);
    this.updateScenePacingUi(effectiveScenePacing, false);
    this.settingsState.pendingSpeakerPacingSettings = Array.isArray(settings.speaker_pacing) ? settings.speaker_pacing : [];
    if (this.settingsState.pendingSpeakerPacingSettings.length) {
        this.applySpeakerPacingSettings(this.settingsState.pendingSpeakerPacingSettings);
    } else if (document.querySelectorAll('.speaker-pacing-row').length) {
        this.applySpeakerPacingDefaults(this.getDialoguePacingPresetDefaultRate(effectivePacingPreset));
    }
};
