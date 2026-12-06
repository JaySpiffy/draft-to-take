import { ensureVoiceLibraryState } from './voiceLibraryShared.js?v=2026-12-06-quality-polish-216';

IndexTTSApp.prototype.addCharacterToScriptCanvasCast = function(profileId = '') {
    const character = (this.voiceLibraryState.characterProfiles || []).find((item) => item.id === profileId);
    const label = this.getCharacterProfileScriptLabel(character);
    if (!label) {
        return;
    }

    const selected = new Set(this.scriptCanvasState.scriptCanvasSelectedCast || []);
    selected.add(label);
    if (typeof this.setScriptCanvasSelectedCastLabels === 'function') {
        this.setScriptCanvasSelectedCastLabels(Array.from(selected));
        return;
    }
    this.scriptCanvasState.scriptCanvasSelectedCast = Array.from(selected);
    this.renderScriptCanvasCastOptions?.();
};

IndexTTSApp.prototype.getHomeVoicePreviewMode = function() {
    const validModes = ['recent', 'ai_synth', 'audio_clone'];
    return validModes.includes(this.homeVoicePreviewMode) ? this.homeVoicePreviewMode : 'recent';
};

IndexTTSApp.prototype.setHomeVoicePreviewMode = function(mode = 'recent') {
    const validModes = ['recent', 'ai_synth', 'audio_clone'];
    this.homeVoicePreviewMode = validModes.includes(mode) ? mode : 'recent';
    this.renderHomeVoicePreview?.();
};

IndexTTSApp.prototype.getSpeakerRecencyTimestamp = function(speaker = {}) {
    const candidates = [
        speaker.created_time,
        speaker.createdTime,
        speaker.modified_time,
        speaker.modifiedTime,
    ];
    for (const candidate of candidates) {
        const timestamp = Number(candidate);
        if (Number.isFinite(timestamp) && timestamp > 0) {
            return timestamp;
        }
    }
    return 0;
};

IndexTTSApp.prototype.renderHomeVoicePreview = function() {
    ensureVoiceLibraryState(this);
    const containers = [
        document.getElementById('home-voices-preview'),
        document.getElementById('studio-voices-preview'),
    ].filter(Boolean);

    if (!containers.length) {
        return;
    }

    this.renderStarterVoicePackPrompt?.();

    const speakers = Array.isArray(this.voiceLibraryState.speakers) ? this.voiceLibraryState.speakers : [];
    const activeMode = this.getHomeVoicePreviewMode();
    const voiceModes = [
        {
            code: 'recent',
            title: 'Recently Added',
            empty: 'No voices yet.',
            iconClass: 'fa-clock-rotate-left',
            getSpeakers: () => [...speakers].sort((a, b) => {
                const recencyDiff = this.getSpeakerRecencyTimestamp(b) - this.getSpeakerRecencyTimestamp(a);
                if (recencyDiff) {
                    return recencyDiff;
                }
                return String(a.filename || '').localeCompare(String(b.filename || ''));
            }),
        },
        {
            code: 'ai_synth',
            title: 'Top Synth Voices',
            empty: 'No AI synth voices yet.',
            iconClass: 'fa-wand-magic-sparkles',
            getSpeakers: () => speakers.filter((speaker) => this.getSpeakerVoiceOrigin(speaker).code === 'ai_synth'),
        },
        {
            code: 'audio_clone',
            title: 'Top Cloned Voices',
            empty: 'No cloned voices yet.',
            iconClass: 'fa-microphone-lines',
            getSpeakers: () => speakers.filter((speaker) => this.getSpeakerVoiceOrigin(speaker).code === 'audio_clone'),
        },
    ];

    containers.forEach((container) => {
        container.innerHTML = '';

        if (!speakers.length) {
            container.innerHTML = `
                <div class="empty-state compact-empty-state">
                    <i class="fas fa-wave-square"></i>
                    <p>No local voices yet.</p>
                    <p class="empty-state-detail">Create a synthetic voice or prepare a source clip, then assign it to a Script Canvas role in Voice Workbench.</p>
                </div>
            `;
            return;
        }

        const tabs = document.createElement('div');
        tabs.className = 'home-voice-preview-tabs';
        tabs.setAttribute('role', 'tablist');
        tabs.setAttribute('aria-label', 'Home voice preview filters');

        voiceModes.forEach((mode) => {
            const count = mode.code === 'recent'
                ? speakers.length
                : speakers.filter((speaker) => this.getSpeakerVoiceOrigin(speaker).code === mode.code).length;
            const tab = document.createElement('button');
            tab.type = 'button';
            tab.className = `home-voice-preview-tab${activeMode === mode.code ? ' active' : ''}`;
            tab.dataset.homeVoicePreviewMode = mode.code;
            tab.setAttribute('role', 'tab');
            tab.setAttribute('aria-selected', activeMode === mode.code ? 'true' : 'false');
            tab.innerHTML = `
                <i class="fas ${this.escapeHtml(mode.iconClass)}"></i>
                <span>${this.escapeHtml(mode.title)}</span>
                <small>${count}</small>
            `;
            tabs.appendChild(tab);
        });

        const selectedMode = voiceModes.find((mode) => mode.code === activeMode) || voiceModes[0];
        const selectedSpeakers = selectedMode.getSpeakers().slice(0, 5);
        const panel = document.createElement('section');
        panel.className = 'home-voice-preview-panel';
        panel.setAttribute('aria-label', selectedMode.title);
        panel.innerHTML = `
            <div class="home-voice-group-heading">
                <span><i class="fas ${this.escapeHtml(selectedMode.iconClass)}"></i></span>
                <strong>${this.escapeHtml(selectedMode.title)}</strong>
            </div>
        `;

        if (!selectedSpeakers.length) {
            const empty = document.createElement('div');
            empty.className = 'empty-state compact-empty-state home-voice-empty';
            empty.innerHTML = `
                <p>${this.escapeHtml(selectedMode.empty)}</p>
                <p class="empty-state-detail">Use Voice Studio to create one, or switch the preview tab.</p>
            `;
            panel.appendChild(empty);
        } else {
            const list = document.createElement('div');
            list.className = 'home-voice-preview-list';
            selectedSpeakers.forEach((speaker) => {
                const origin = this.getSpeakerVoiceOrigin(speaker);
                const row = document.createElement('button');
                row.type = 'button';
                row.className = 'page-list-item home-voice-preview-row';
                row.dataset.voiceLibraryAction = 'open-my-voices';
                row.dataset.voiceOrigin = origin.code;
                row.dataset.speakerFilename = speaker.filename || '';

                row.innerHTML = `
                    <span class="home-voice-preview-copy">
                        <span class="page-list-item-title">${this.escapeHtml(this.getSpeakerScriptLabel(speaker))}</span>
                        <span class="page-list-item-copy">${this.escapeHtml(speaker.filename || 'Local voice')}</span>
                    </span>
                    ${this.renderVoiceOriginBadge(origin, { compact: true, includeIcon: true })}
                `;
                list.appendChild(row);
            });
            panel.appendChild(list);
        }

        container.appendChild(tabs);
        container.appendChild(panel);
    });
};

// Speaker Upload
IndexTTSApp.prototype.uploadSpeaker = async function() {
    const fileInput = document.getElementById('speaker-file-input');
    const file = fileInput.files[0];

    if (!file) {
        this.showNotification('Error', 'Please select a file', 'error');
        return;
    }

    const formData = new FormData();
    formData.append('file', file);

    try {
        const response = await fetch(`${this.apiBaseUrl}/speakers/upload`, {
            method: 'POST',
            body: formData
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.detail || data.message || 'Upload failed');
        }

        this.showNotification('Success', 'Speaker uploaded successfully', 'success');
        this.loadSpeakers();
        fileInput.value = '';

    } catch (error) {
        console.error('Upload failed:', error);
        this.showNotification('Error', error.message, 'error');
    }
};
