// Local audio conversion workspace.

function formatAudioToolSize(bytes) {
    const value = Number(bytes || 0);
    if (!Number.isFinite(value) || value <= 0) {
        return '0 KB';
    }
    if (value >= 1024 * 1024) {
        return `${(value / (1024 * 1024)).toFixed(1)} MB`;
    }
    return `${Math.max(1, Math.round(value / 1024))} KB`;
}

function getAudioToolFileSummary(files = []) {
    const count = files.length;
    if (!count) {
        return 'No files selected yet.';
    }
    const totalBytes = files.reduce((sum, file) => sum + Number(file.size || 0), 0);
    return `${count} file${count === 1 ? '' : 's'} selected | ${formatAudioToolSize(totalBytes)}`;
}

const AUDIO_TOOLS_STATE_DEFAULTS = {
    audioToolFiles: [],
    audioToolResults: [],
    audioToolJob: null,
    audioToolBusy: false,
    audioToolFormats: null,
    activeAudioToolsView: 'transcribe',
};

const AUDIO_TOOLS_STATE_KEYS = Object.keys(AUDIO_TOOLS_STATE_DEFAULTS);

const cloneAudioToolsStateDefault = (value) => {
    if (Array.isArray(value)) {
        return [];
    }
    if (value && typeof value === 'object') {
        return { ...value };
    }
    return value;
};

const ensureAudioToolsState = (app) => {
    if (!app) {
        return {};
    }
    if (!app.audioToolsState || typeof app.audioToolsState !== 'object') {
        app.audioToolsState = {};
    }
    AUDIO_TOOLS_STATE_KEYS.forEach((key) => {
        if (typeof app.audioToolsState[key] === 'undefined') {
            app.audioToolsState[key] = Object.prototype.hasOwnProperty.call(app, key)
                ? app[key]
                : cloneAudioToolsStateDefault(AUDIO_TOOLS_STATE_DEFAULTS[key]);
        }
        const descriptor = Object.getOwnPropertyDescriptor(app, key);
        if (descriptor?.get && descriptor?.set) {
            return;
        }
        Object.defineProperty(app, key, {
            configurable: true,
            enumerable: true,
            get() {
                return this.audioToolsState?.[key];
            },
            set(value) {
                if (!this.audioToolsState || typeof this.audioToolsState !== 'object') {
                    this.audioToolsState = {};
                }
                this.audioToolsState[key] = value;
            },
        });
    });
    return app.audioToolsState;
};

IndexTTSApp.prototype.renderAudioToolsPage = function() {
    const audioToolsState = ensureAudioToolsState(this);
    const page = document.getElementById('audio-tools-page');
    if (!page) {
        return;
    }

    const files = Array.isArray(audioToolsState.audioToolFiles) ? audioToolsState.audioToolFiles : [];
    const results = Array.isArray(audioToolsState.audioToolResults) ? audioToolsState.audioToolResults : [];
    const fileSummary = document.getElementById('audio-tools-file-summary');
    const selectedList = document.getElementById('audio-tools-selected-list');
    const resultsList = document.getElementById('audio-tools-results-list');
    const status = document.getElementById('audio-tools-status');
    const convertButton = document.getElementById('audio-tools-convert-btn');
    const zipButton = document.getElementById('audio-tools-download-zip-btn');
    const formatCount = document.getElementById('audio-tools-format-count');

    if (formatCount) {
        const outputFormats = audioToolsState.audioToolFormats?.output_formats;
        formatCount.textContent = Array.isArray(outputFormats)
            ? `${outputFormats.length} formats`
            : '9 formats';
    }

    if (fileSummary) {
        fileSummary.textContent = getAudioToolFileSummary(files);
    }

    if (selectedList) {
        selectedList.innerHTML = files.length
            ? files.map((file) => `
                <div class="audio-tools-file-row">
                    <i class="fas fa-file-audio"></i>
                    <strong>${this.escapeHtml(file.name || 'audio file')}</strong>
                    <span>${formatAudioToolSize(file.size)}</span>
                </div>
            `).join('')
            : `
                <div class="empty-state compact-empty-state">
                    <i class="fas fa-file-audio"></i>
                    <p>Select one or more audio files to begin.</p>
                </div>
            `;
    }

    if (resultsList) {
        resultsList.innerHTML = results.length
            ? results.map((result) => `
                <article class="audio-tools-result-row">
                    <div class="audio-tools-result-icon">
                        <i class="fas fa-file-export"></i>
                    </div>
                    <div class="audio-tools-result-copy">
                        <strong>${this.escapeHtml(result.filename || 'converted-audio')}</strong>
                        <span>${this.escapeHtml(result.original_filename || 'source')} -> ${this.escapeHtml(String(result.target_format || '').toUpperCase())} | ${formatAudioToolSize(result.size_bytes)}</span>
                    </div>
                    <button
                        class="btn btn-primary btn-small"
                        type="button"
                        data-audio-tool-action="download-output"
                        data-audio-tool-job="${this.escapeHtml(audioToolsState.audioToolJob?.job_id || '')}"
                        data-audio-tool-filename="${this.escapeHtml(result.filename || '')}"
                    >
                        <i class="fas fa-download"></i> Download
                    </button>
                </article>
            `).join('')
            : `
                <div class="empty-state compact-empty-state">
                    <i class="fas fa-file-export"></i>
                    <p>No conversions yet.</p>
                </div>
            `;
    }

    if (status) {
        if (audioToolsState.audioToolBusy) {
            status.textContent = 'Converting files locally with ffmpeg...';
        } else if (results.length) {
            status.textContent = `${results.length} converted file${results.length === 1 ? '' : 's'} ready to download.`;
        } else {
            status.textContent = 'Converted files will appear below.';
        }
    }

    if (convertButton) {
        convertButton.disabled = audioToolsState.audioToolBusy || !files.length;
        convertButton.innerHTML = audioToolsState.audioToolBusy
            ? '<i class="fas fa-spinner fa-spin"></i> Converting...'
            : '<i class="fas fa-arrows-rotate"></i> Convert Files';
    }

    if (zipButton) {
        zipButton.disabled = audioToolsState.audioToolBusy || !audioToolsState.audioToolJob?.job_id || !results.length;
    }

    this.refreshStudioShell?.();
    this.renderTranscriptionWorkspace?.();
};

IndexTTSApp.prototype.loadAudioToolFormats = async function(options = {}) {
    const audioToolsState = ensureAudioToolsState(this);
    try {
        const response = await this.apiRequest('/audio-tools/formats', {
            suppressErrorNotification: true,
        });
        audioToolsState.audioToolFormats = response.details || null;
        this.renderAudioToolsPage?.();
        return audioToolsState.audioToolFormats;
    } catch (error) {
        console.warn('Failed to load audio tool formats:', error);
        if (!options.suppressNotifications) {
            this.showNotification?.('Warning', 'Audio conversion options are using local defaults.', 'warning');
        }
        return null;
    }
};

IndexTTSApp.prototype.setAudioToolFiles = function(fileList) {
    const audioToolsState = ensureAudioToolsState(this);
    audioToolsState.audioToolFiles = Array.from(fileList || []);
    audioToolsState.audioToolResults = [];
    audioToolsState.audioToolJob = null;
    this.renderAudioToolsPage?.();
};

IndexTTSApp.prototype.resetAudioTools = function() {
    const audioToolsState = ensureAudioToolsState(this);
    audioToolsState.audioToolFiles = [];
    audioToolsState.audioToolResults = [];
    audioToolsState.audioToolJob = null;
    const input = document.getElementById('audio-tools-file-input');
    if (input) {
        input.value = '';
    }
    this.renderAudioToolsPage?.();
};

IndexTTSApp.prototype.convertAudioToolFiles = async function() {
    const audioToolsState = ensureAudioToolsState(this);
    const files = Array.isArray(audioToolsState.audioToolFiles) ? audioToolsState.audioToolFiles : [];
    if (!files.length) {
        this.showNotification?.('Warning', 'Choose one or more audio files first.', 'warning');
        return;
    }

    const formData = new FormData();
    files.forEach((file) => formData.append('files', file, file.name || 'audio-file'));
    formData.append('target_format', document.getElementById('audio-tools-format-select')?.value || 'mp3');
    formData.append('quality', document.getElementById('audio-tools-quality-select')?.value || 'balanced');
    formData.append('channels', document.getElementById('audio-tools-channels-select')?.value || 'auto');
    formData.append('sample_rate', document.getElementById('audio-tools-sample-rate-select')?.value || 'auto');
    formData.append('normalize', document.getElementById('audio-tools-normalize-check')?.checked ? 'true' : 'false');

    audioToolsState.audioToolBusy = true;
    this.renderAudioToolsPage?.();

    try {
        const response = await fetch(`${this.apiBaseUrl}/audio-tools/convert`, {
            method: 'POST',
            body: formData,
            cache: 'no-store',
        });
        const rawText = await response.text();
        let data = {};
        try {
            data = rawText ? JSON.parse(rawText) : {};
        } catch (error) {
            throw new Error(rawText || 'Audio conversion returned an unreadable response.');
        }

        if (!response.ok || data.success === false) {
            throw new Error(data.message || data.detail || data.error || `Audio conversion failed (${response.status})`);
        }

        audioToolsState.audioToolJob = data.details || null;
        audioToolsState.audioToolResults = Array.isArray(audioToolsState.audioToolJob?.outputs) ? audioToolsState.audioToolJob.outputs : [];
        const failures = Array.isArray(audioToolsState.audioToolJob?.failures) ? audioToolsState.audioToolJob.failures : [];
        const warningText = failures.length ? ` ${failures.length} file${failures.length === 1 ? '' : 's'} need attention.` : '';
        this.showNotification?.('Converted', `${data.message || 'Audio conversion complete.'}${warningText}`, failures.length ? 'warning' : 'success');
    } catch (error) {
        console.error('Failed to convert audio files:', error);
        this.showNotification?.('Error', error.message || 'Failed to convert audio files.', 'error');
    } finally {
        audioToolsState.audioToolBusy = false;
        this.renderAudioToolsPage?.();
    }
};

IndexTTSApp.prototype.downloadAudioToolOutput = async function(jobId, filename) {
    if (!jobId || !filename) {
        this.showNotification?.('Warning', 'Converted file details are missing.', 'warning');
        return;
    }
    try {
        await this.downloadFileFromApi(
            `/audio-tools/download/${encodeURIComponent(jobId)}/${encodeURIComponent(filename)}`,
            filename,
        );
    } catch (error) {
        this.showNotification?.('Error', error.message || 'Failed to download converted file.', 'error');
    }
};

IndexTTSApp.prototype.downloadAudioToolZip = async function() {
    const audioToolsState = ensureAudioToolsState(this);
    const jobId = audioToolsState.audioToolJob?.job_id;
    if (!jobId) {
        this.showNotification?.('Warning', 'Convert files before downloading a zip.', 'warning');
        return;
    }
    try {
        await this.downloadFileFromApi(
            `/audio-tools/download-zip/${encodeURIComponent(jobId)}`,
            `draft-to-take-audio-conversions-${jobId}.zip`,
        );
    } catch (error) {
        this.showNotification?.('Error', error.message || 'Failed to download conversion zip.', 'error');
    }
};

IndexTTSApp.prototype.setAudioToolsView = function(view = 'transcribe') {
    const audioToolsState = ensureAudioToolsState(this);
    const normalized = view === 'converter' ? 'converter' : 'transcribe';
    audioToolsState.activeAudioToolsView = normalized;
    if (typeof document === 'undefined') {
        return normalized;
    }
    const page = document.getElementById('audio-tools-page');
    if (page) {
        page.dataset.audioToolsActiveView = normalized;
    }
    document.querySelectorAll('[data-audio-tools-tab]').forEach((tab) => {
        const active = tab.dataset.audioToolsTab === normalized;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('[data-audio-tools-panel]').forEach((panel) => {
        const active = panel.dataset.audioToolsPanel === normalized;
        panel.classList.toggle('active', active);
        panel.hidden = !active;
    });
    return normalized;
};

IndexTTSApp.prototype.setupAudioToolsEvents = function() {
    if (this.audioToolsEventsBound) {
        return;
    }
    this.audioToolsEventsBound = true;
    this.setupTranscriptionWorkspaceEvents?.();

    document.addEventListener('change', (event) => {
        if (event.target?.id === 'audio-tools-file-input') {
            this.setAudioToolFiles(event.target.files);
        }
    });

    document.addEventListener('click', (event) => {
        const tab = event.target.closest('[data-audio-tools-tab]');
        if (tab) {
            event.preventDefault();
            this.setAudioToolsView?.(tab.dataset.audioToolsTab || 'transcribe');
            return;
        }
        const action = event.target.closest('[data-audio-tool-action]');
        if (!action) {
            return;
        }
        event.preventDefault();
        const actionName = action.dataset.audioToolAction;
        if (actionName === 'convert') {
            this.convertAudioToolFiles();
        } else if (actionName === 'reset') {
            this.resetAudioTools();
        } else if (actionName === 'download-output') {
            this.downloadAudioToolOutput(action.dataset.audioToolJob, action.dataset.audioToolFilename);
        } else if (actionName === 'download-zip') {
            this.downloadAudioToolZip();
        }
    });
};
