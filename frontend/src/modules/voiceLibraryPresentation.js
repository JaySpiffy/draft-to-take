import { ensureVoiceLibrarySpeakerPrepState, ensureVoiceLibraryState } from './voiceLibraryShared.js?v=2026-12-06-quality-polish-216';

IndexTTSApp.prototype.populateSpeakerSelects = function() {
    ensureVoiceLibraryState(this);
    // Populate speaker select in emotion reference section
    const referenceSelect = document.getElementById('emotion-reference-file');
    if (referenceSelect) {
        referenceSelect.innerHTML = '<option value="">Select reference audio...</option>';
        this.voiceLibraryState.speakers.forEach(speaker => {
            const option = document.createElement('option');
            option.value = speaker.filename;
            option.textContent = this.getSpeakerScriptLabel(speaker);
            referenceSelect.appendChild(option);
        });
    }
};

IndexTTSApp.prototype.getSpeakerScriptLabel = function(speaker) {
    return speaker?.name || String(speaker?.filename || '').replace(/\.(wav|mp3|ogg|flac|m4a)$/i, '');
};

IndexTTSApp.prototype.getCharacterProfileScriptLabel = function(character) {
    return String(
        character?.script_label
        || character?.scriptLabel
        || character?.name
        || character?.id
        || ''
    ).trim();
};

IndexTTSApp.prototype.normalizeCharacterProfileAliases = function(value) {
    if (Array.isArray(value)) {
        return value.map((item) => String(item || '').trim()).filter(Boolean);
    }
    return String(value || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
};

IndexTTSApp.prototype.getCharacterProfileVoiceFilename = function(character) {
    return String(character?.voice_filename || character?.voiceFilename || '').trim();
};

IndexTTSApp.prototype.getCharacterProfileVoice = function(character) {
    const voiceFilename = this.getCharacterProfileVoiceFilename(character);
    return (this.voiceLibraryState.speakers || []).find((speaker) => speaker.filename === voiceFilename) || null;
};

IndexTTSApp.prototype.buildDefaultCharacterProfileForSpeaker = function(speaker) {
    const label = this.getSpeakerScriptLabel(speaker);
    return {
        script_label: label,
        voice_filename: speaker?.filename || '',
        role_aliases: label ? [label] : [],
        speaking_style: 'Natural and clear; follow the character role chosen for the project.',
        rhythm: 'Use short to medium lines with natural sentence breaks.',
        example_lines: [],
        catchphrases: '',
        avoid_wording: '',
        comedy_function: '',
        emotional_range: '',
        relationship_notes: '',
        scene_role: '',
        best_use: 'General dialogue, narration, or character roles selected by the writer.',
    };
};

IndexTTSApp.prototype.formatCharacterProfileAliases = function(character) {
    return this.normalizeCharacterProfileAliases(character?.role_aliases || character?.roleAliases).join(', ');
};

IndexTTSApp.prototype.normalizeCharacterExampleLines = function(value) {
    const rawLines = Array.isArray(value)
        ? value
        : String(value || '').split(/\r?\n/);
    const seen = new Set();
    const lines = [];
    rawLines.forEach((line) => {
        const cleaned = String(line || '').replace(/^[-*]\s*/, '').trim();
        const key = cleaned.toLowerCase();
        if (cleaned && !seen.has(key)) {
            seen.add(key);
            lines.push(cleaned);
        }
    });
    return lines.slice(0, 6);
};

IndexTTSApp.prototype.formatCharacterExampleLines = function(character) {
    return this.normalizeCharacterExampleLines(character?.example_lines || character?.exampleLines).join('\n');
};

IndexTTSApp.prototype.formatSpeakerSize = function(speaker) {
    const sizeKb = Number(speaker?.size_kb);
    if (!Number.isFinite(sizeKb) || sizeKb <= 0) {
        return '';
    }

    if (sizeKb >= 1024) {
        return `${(sizeKb / 1024).toFixed(1)} MB`;
    }

    return `${Math.round(sizeKb)} KB`;
};

IndexTTSApp.prototype.getSpeakerVoiceOrigin = function(speaker = {}) {
    const filename = String(speaker?.filename || speaker?.name || '').trim();
    const rawOrigin = String(
        speaker?.voice_origin
        || speaker?.voiceOrigin
        || speaker?.origin
        || speaker?.source_type
        || speaker?.sourceType
        || speaker?.engine
        || ''
    ).toLowerCase();

    if (!filename && !rawOrigin) {
        return {
            code: 'missing',
            type: 'missing',
            label: 'Missing Voice',
            description: 'No linked voice file found.',
            iconClass: 'fa-triangle-exclamation',
        };
    }

    const filenameKey = filename.toLowerCase();
    const isSynthetic = /ai[_ -]?synth|synthetic|omnivoice/.test(rawOrigin)
        || /(^|[_\-.])synth($|[_\-.])/.test(filenameKey)
        || filenameKey.includes('synthetic')
        || filenameKey.includes('omnivoice');

    if (isSynthetic) {
        return {
            code: 'ai_synth',
            type: 'ai-synth',
            label: speaker?.voice_origin_label || speaker?.voiceOriginLabel || 'AI Synth',
            description: 'AI-synthesized voice asset. Link it to one or more characters.',
            iconClass: 'fa-wand-magic-sparkles',
        };
    }

    return {
        code: 'audio_clone',
        type: 'audio-clone',
        label: speaker?.voice_origin_label || speaker?.voiceOriginLabel || 'Audio Clone',
        description: 'Cloned or prepared from source audio. Link it to one or more characters.',
        iconClass: 'fa-microphone-lines',
    };
};

IndexTTSApp.prototype.renderVoiceOriginBadge = function(origin, options = {}) {
    const resolved = origin || this.getSpeakerVoiceOrigin();
    const compactClass = options.compact ? ' compact' : '';
    const title = resolved.description || resolved.label || 'Voice origin';
    const iconMarkup = options.includeIcon === false ? '' : `<i class="fas ${this.escapeHtml(resolved.iconClass)}"></i>`;
    return `
        <span class="voice-origin-badge voice-origin-${this.escapeHtml(resolved.type)}${compactClass}" title="${this.escapeHtml(title)}">
            ${iconMarkup}
            <span>${this.escapeHtml(resolved.label)}</span>
        </span>
    `;
};

IndexTTSApp.prototype.formatAssetLibraryDate = function(item = {}) {
    const rawTime = item.created_at
        || item.createdAt
        || item.modified_at
        || item.modifiedAt
        || item.asset_library_item?.created_time
        || item.asset_library_item?.modified_time
        || item.created_time
        || item.modified_time
        || '';
    let timestamp = 0;
    if (typeof rawTime === 'number') {
        timestamp = rawTime > 9999999999 ? rawTime : rawTime * 1000;
    } else {
        timestamp = Date.parse(rawTime);
    }
    if (!Number.isFinite(timestamp) || timestamp <= 0) {
        return 'Local asset';
    }
    return new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }).format(new Date(timestamp));
};

IndexTTSApp.prototype.getAssetLibraryBadgeClass = function(label = '') {
    const key = String(label || '').toLowerCase();
    if (key.includes('synth') || key.includes('generated')) {
        return 'ai-synth';
    }
    if (key.includes('clone') || key.includes('uploaded')) {
        return 'audio-clone';
    }
    if (key.includes('missing') || key.includes('review') || key.includes('needs')) {
        return 'warning';
    }
    if (key.includes('locked')) {
        return 'locked';
    }
    if (key.includes('favorite')) {
        return 'favorite';
    }
    if (key.includes('linked')) {
        return 'linked';
    }
    return 'neutral';
};

IndexTTSApp.prototype.renderAssetLibraryBadges = function(item = {}, options = {}) {
    const excluded = new Set((options.excludeLabels || [])
        .filter(Boolean)
        .map((label) => String(label).toLowerCase()));
    const badges = [
        ...(Array.isArray(item.asset_library_badges) ? item.asset_library_badges : []),
        ...(Array.isArray(item.badges) ? item.badges : []),
    ];
    if (item.favorite) {
        badges.push('Favorite');
    }
    if (item.locked) {
        badges.push('Locked');
    }
    if (item.missing_dependency) {
        badges.push('Missing Voice');
    }
    if (item.asset_library_review_status) {
        badges.push(item.asset_library_review_status);
    }

    const seen = new Set();
    const cleanBadges = badges
        .map((badge) => String(badge || '').trim())
        .filter((badge) => {
            const key = badge.toLowerCase();
            if (!badge || seen.has(key) || excluded.has(key)) {
                return false;
            }
            seen.add(key);
            return true;
        })
        .slice(0, Number(options.max || 4));

    if (!cleanBadges.length) {
        return '';
    }
    return `
        <div class="asset-library-badges" aria-label="Asset metadata">
            ${cleanBadges.map((badge) => `
                <span class="asset-library-badge ${this.escapeHtml(this.getAssetLibraryBadgeClass(badge))}">
                    ${this.escapeHtml(badge)}
                </span>
            `).join('')}
        </div>
    `;
};

IndexTTSApp.prototype.renderAssetLibraryTags = function(item = {}, options = {}) {
    const tags = (Array.isArray(item.asset_library_tags) ? item.asset_library_tags : item.tags || [])
        .map((tag) => String(tag || '').trim())
        .filter(Boolean)
        .slice(0, Number(options.max || 3));
    if (!tags.length) {
        return '';
    }
    return `
        <div class="asset-library-tags" aria-label="Asset tags">
            ${tags.map((tag) => `<span class="asset-library-tag">${this.escapeHtml(tag)}</span>`).join('')}
        </div>
    `;
};

IndexTTSApp.prototype.renderVoiceAssetBrowserTableHeader = function(kind = 'voices') {
    const firstColumn = {
        characters: 'Character',
        sources: 'Source clip',
        voices: 'Voice asset',
    }[kind] || 'Asset';
    const secondColumn = kind === 'characters' ? 'Linked voice' : 'Origin';
    const thirdColumn = kind === 'sources' ? 'Readiness' : 'Status';
    return `
        <div class="asset-browser-table-head" aria-hidden="true">
            <span>Select</span>
            <span>${this.escapeHtml(firstColumn)}</span>
            <span>${this.escapeHtml(secondColumn)}</span>
            <span>${this.escapeHtml(thirdColumn)}</span>
            <span>Actions</span>
        </div>
    `;
};

IndexTTSApp.prototype.renderAvailableVoices = function() {
    ensureVoiceLibraryState(this);
    this.renderSpeakerCollectionList('available-voices-list', 'available-voices-count', {
        emptyMarkup: `
            <div class="empty-state">
                <i class="fas fa-microphone-slash"></i>
                <p>No voices loaded yet.</p>
                <p class="empty-state-detail">This app does not ship with bundled voice clones. Add your own prepared WAV files to <code>shared/audio/speakers</code> or create them in <strong>Speaker Prep</strong>.</p>
            </div>
        `,
    });
    this.refreshStudioShell();
};

IndexTTSApp.prototype.renderSpeakerCollectionList = function(containerId, countId = '', options = {}) {
    ensureVoiceLibraryState(this);
    const container = document.getElementById(containerId);
    if (!container) {
        return;
    }

    const countElement = countId ? document.getElementById(countId) : null;
    const voiceTotal = Array.isArray(this.voiceLibraryState.speakers) ? this.voiceLibraryState.speakers.length : 0;

    if (countElement) {
        countElement.textContent = `${voiceTotal} voice${voiceTotal === 1 ? '' : 's'}`;
    }

    container.innerHTML = '';

    if (!voiceTotal) {
        container.innerHTML = options.emptyMarkup || `
            <div class="empty-state compact-empty-state">
                <i class="fas fa-microphone-slash"></i>
                <p>No voices loaded yet.</p>
            </div>
        `;
        return;
    }

    this.voiceLibraryState.speakers.forEach((speaker) => {
        const origin = this.getSpeakerVoiceOrigin(speaker);
        const speakerItem = document.createElement('div');
        speakerItem.className = 'speaker-item voice-card';
        speakerItem.dataset.voiceOrigin = origin.code;

        const speakerInfo = document.createElement('div');
        speakerInfo.className = 'speaker-info';

        const icon = document.createElement('i');
        icon.className = `fas ${origin.iconClass} voice-origin-icon voice-origin-${origin.type}`;
        icon.title = origin.label;

        const speakerText = document.createElement('div');
        speakerText.className = 'voice-card-text';

        const speakerName = document.createElement('div');
        speakerName.className = 'speaker-name';
        speakerName.textContent = this.getSpeakerScriptLabel(speaker);

        const speakerLabel = document.createElement('div');
        speakerLabel.className = 'voice-script-label';
        speakerLabel.textContent = options.showScriptLabel === false
            ? (options.secondaryLabel || speaker.filename || 'Local voice')
            : `Use in script: ${speakerName.textContent}:`;

        const speakerMeta = document.createElement('div');
        speakerMeta.className = 'speaker-size';
        const speakerDetails = [speaker.filename].filter(Boolean);
        const formattedSize = this.formatSpeakerSize(speaker);
        if (formattedSize) {
            speakerDetails.push(formattedSize);
        }
        speakerMeta.innerHTML = `${this.escapeHtml(speakerDetails.join(' | '))}${this.renderVoiceOriginBadge(origin, { compact: true })}`;

        speakerText.appendChild(speakerName);
        speakerText.appendChild(speakerLabel);
        speakerText.appendChild(speakerMeta);
        speakerInfo.appendChild(icon);
        speakerInfo.appendChild(speakerText);
        speakerItem.appendChild(speakerInfo);
        container.appendChild(speakerItem);
    });
};

IndexTTSApp.prototype.renderVoiceLibraryShelf = function() {
    ensureVoiceLibraryState(this);
    ensureVoiceLibrarySpeakerPrepState(this);
    const characterCount = Array.isArray(this.voiceLibraryState.characterProfiles) ? this.voiceLibraryState.characterProfiles.length : 0;
    const speakerCount = Array.isArray(this.voiceLibraryState.speakers) ? this.voiceLibraryState.speakers.length : 0;
    const sourceCount = Array.isArray(this.speakerPrepState.sourceClips) ? this.speakerPrepState.sourceClips.length : 0;
    const characterCountElement = document.getElementById('character-profile-count');
    const speakerCountElement = document.getElementById('voice-library-count');
    const sourceCountElement = document.getElementById('voice-source-count');
    const searchInput = document.getElementById('voice-library-search');
    const characterSearchInput = document.getElementById('character-library-search');
    const mode = this.voiceLibraryState.voiceLibraryMode || 'home';
    const characterMode = this.voiceLibraryState.characterLibraryMode || 'home';
    const voicesPage = document.getElementById('voices-page');
    const charactersPage = document.getElementById('characters-page');
    const activeShellSelector = this.layoutState.currentPage === 'characters' ? '.character-library-shell' : '.voice-library-shell';
    const voiceLibraryShell = document.querySelector(activeShellSelector);
    const filteredCharacters = this.getFilteredVoiceLibraryCharacters();
    const filteredSpeakers = this.getFilteredVoiceLibrarySpeakers();
    const filteredSourceClips = this.getFilteredVoiceLibrarySourceClips();
    const selection = this.layoutState.currentPage === 'characters'
        ? (characterMode === 'library' ? this.resolveVoiceLibrarySelection(filteredCharacters, [], []) : null)
        : this.resolveVoiceLibrarySelection([], filteredSpeakers, filteredSourceClips);

    if (characterCountElement) {
        characterCountElement.textContent = `${characterCount} character${characterCount === 1 ? '' : 's'}`;
    }
    if (speakerCountElement) {
        speakerCountElement.textContent = `${speakerCount} voice${speakerCount === 1 ? '' : 's'}`;
    }
    if (sourceCountElement) {
        sourceCountElement.textContent = `${sourceCount} clip${sourceCount === 1 ? '' : 's'}`;
    }
    if (searchInput && searchInput.value !== this.voiceLibraryState.voiceLibrarySearch) {
        searchInput.value = this.voiceLibraryState.voiceLibrarySearch || '';
    }
    if (characterSearchInput && characterSearchInput.value !== this.voiceLibraryState.characterLibrarySearch) {
        characterSearchInput.value = this.voiceLibraryState.characterLibrarySearch || '';
    }
    if (voicesPage) {
        voicesPage.dataset.voiceLibraryMode = mode;
    }
    if (charactersPage) {
        charactersPage.dataset.characterLibraryMode = characterMode;
    }
    if (voiceLibraryShell) {
        voiceLibraryShell.dataset.voiceLibraryMode = mode;
        voiceLibraryShell.dataset.characterLibraryMode = characterMode;
        voiceLibraryShell.dataset.hasSelection = selection ? 'true' : 'false';
    }

    voicesPage?.querySelectorAll('[data-voice-library-tab]').forEach((button) => {
        const isActive = button.dataset.voiceLibraryTab === mode;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });

    voicesPage?.querySelectorAll('[data-voice-library-panel]').forEach((panel) => {
        panel.classList.toggle('active', panel.dataset.voiceLibraryPanel === mode);
    });

    charactersPage?.querySelectorAll('[data-character-library-tab]').forEach((button) => {
        const isActive = button.dataset.characterLibraryTab === characterMode;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });

    charactersPage?.querySelectorAll('[data-character-library-panel]').forEach((panel) => {
        panel.classList.toggle('active', panel.dataset.characterLibraryPanel === characterMode);
    });

    this.renderVoiceLibraryCharacterList(filteredCharacters);
    this.renderVoiceLibrarySpeakerList(filteredSpeakers);
    this.renderVoiceLibrarySourceClipList(filteredSourceClips);
    this.renderCreateCharacterVoiceSelect();
    this.updateSyntheticVoicePromptPreview();
    this.updateSyntheticVoiceStatusUi();
    this.renderStarterVoicePackPrompt?.();
    this.renderVoiceLibraryInspector(selection);
};
