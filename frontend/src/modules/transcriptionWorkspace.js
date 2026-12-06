const TERMINAL_TRANSCRIPTION_STATES = new Set([
    'completed',
    'completed_with_warnings',
    'failed',
    'cancelled',
]);

function transcriptionEscape(app, value) {
    return app.escapeHtml?.(String(value ?? '')) ?? String(value ?? '');
}

function formatTranscriptionTime(value) {
    const seconds = Math.max(0, Number(value) || 0);
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds - (minutes * 60);
    return `${minutes}:${remainder.toFixed(1).padStart(4, '0')}`;
}

function formatTranscriptionConfidence(value) {
    if (value === null || typeof value === 'undefined' || !Number.isFinite(Number(value))) {
        return 'Not reported';
    }
    return `${Math.round(Math.max(0, Math.min(1, Number(value))) * 100)}%`;
}

function formatTranscriptionFileSize(bytes) {
    const value = Math.max(0, Number(bytes) || 0);
    if (value >= 1024 ** 3) return `${(value / (1024 ** 3)).toFixed(2)} GB`;
    if (value >= 1024 ** 2) return `${(value / (1024 ** 2)).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(value / 1024))} KB`;
}

function formatTranscriptionUpdatedAt(value) {
    const date = new Date(value || 0);
    if (!Number.isFinite(date.getTime())) return 'Saved locally';
    return date.toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
}

function getEffectiveTranscriptionSegment(segment = {}) {
    const correction = segment.manual_correction || {};
    return {
        text: correction.text || segment.text || '',
        speakerId: correction.speaker_id || segment.speaker_id || 'unidentified',
    };
}

IndexTTSApp.prototype.syncTranscriptionProviderControls = function() {
    const capability = this.audioToolsState?.transcriptionCapability || {};
    const providerSelect = document.getElementById('transcription-provider');
    const diarizeCheck = document.getElementById('transcription-diarize-check');
    const diarizationSelect = document.getElementById('transcription-diarization-provider');
    const diarizationStatus = document.getElementById('transcription-diarization-provider-status');
    const languageSelect = document.getElementById('transcription-language');
    const taskSelect = document.getElementById('transcription-task');
    if (!providerSelect || !languageSelect || !taskSelect) return;
    const providers = Array.isArray(capability.providers) ? capability.providers : [];
    const provider = providers.find((item) => item.id === providerSelect.value);
    const multilingual = provider ? provider.multilingual !== false : providerSelect.value !== 'faster-whisper-small-en';
    const tasks = Array.isArray(provider?.tasks) ? provider.tasks : (multilingual ? ['transcribe', 'translate'] : ['transcribe']);
    Array.from(languageSelect.options).forEach((option) => {
        option.disabled = !multilingual && !['auto', 'en'].includes(option.value);
    });
    if (!multilingual && !['auto', 'en'].includes(languageSelect.value)) {
        languageSelect.value = 'en';
    }
    Array.from(taskSelect.options).forEach((option) => {
        option.disabled = !tasks.includes(option.value);
    });
    if (!tasks.includes(taskSelect.value)) taskSelect.value = tasks[0] || 'transcribe';

    const diarizationProviders = Array.isArray(capability.diarization_providers)
        ? capability.diarization_providers
        : [];
    if (diarizationSelect) {
        const diarizationEnabled = diarizeCheck?.checked !== false;
        Array.from(diarizationSelect.options).forEach((option) => {
            const item = diarizationProviders.find((candidate) => candidate.id === option.value);
            option.disabled = Boolean(item && item.available === false);
        });
        diarizationSelect.disabled = !diarizationEnabled;
        const selected = diarizationProviders.find((item) => item.id === diarizationSelect.value);
        if (diarizationStatus) {
            diarizationStatus.textContent = !diarizationEnabled
                ? 'Speaker identification is off; roles will be left unidentified for manual editing.'
                : selected?.message || (
                    diarizationSelect.value === 'pyannote-community-1'
                        ? 'Requires accepted Community-1 access and HF_TOKEN. Labels stay anonymous.'
                        : 'Fast editable baseline; review and name speakers yourself.'
                );
        }
    }
};

IndexTTSApp.prototype.renderTranscriptionWorkspace = function() {
    const state = this.audioToolsState || {};
    const capability = state.transcriptionCapability || {};
    const job = state.transcriptionJob;
    const result = state.transcriptionResult;
    const fileSummary = document.getElementById('transcription-file-summary');
    const capabilityStatus = document.getElementById('transcription-capability-status');
    const startButton = document.getElementById('transcription-start-btn');
    const cancelButton = document.getElementById('transcription-cancel-btn');
    const retryButton = document.getElementById('transcription-retry-btn');
    const sourceButton = document.getElementById('transcription-source-btn');
    const stage = document.getElementById('transcription-job-stage');
    const stateBadge = document.getElementById('transcription-job-state');
    const progress = document.getElementById('transcription-progress');
    const progressBar = document.getElementById('transcription-progress-bar');
    const detail = document.getElementById('transcription-job-detail');
    const warningList = document.getElementById('transcription-warning-list');
    const review = document.getElementById('transcription-review');
    const recentList = document.getElementById('transcription-recent-list');

    if (!fileSummary) {
        return;
    }
    this.syncTranscriptionProviderControls?.();

    const file = state.transcriptionFile;
    fileSummary.textContent = file
        ? `${file.name || 'recording'} | ${formatTranscriptionFileSize(file.size)}`
        : 'No recording selected yet.';
    if (capabilityStatus) {
        capabilityStatus.textContent = state.transcriptionBusy && !job
            ? 'Checking the local transcription runtime...'
            : (capability.message || 'Local transcription status has not been checked yet.');
    }

    const running = Boolean(job && !TERMINAL_TRANSCRIPTION_STATES.has(job.state));
    if (startButton) {
        startButton.disabled = state.transcriptionBusy || running || !file || capability.available === false;
        startButton.innerHTML = state.transcriptionBusy && !job
            ? '<i class="fas fa-spinner fa-spin"></i> Preparing...'
            : '<i class="fas fa-wave-square"></i> Transcribe Recording';
    }
    if (cancelButton) {
        cancelButton.hidden = !running;
        cancelButton.disabled = job?.state === 'cancelling';
    }
    if (retryButton) {
        retryButton.hidden = !job || !['failed', 'cancelled'].includes(job.state);
    }
    if (sourceButton) {
        sourceButton.hidden = !job?.id;
    }
    if (stage) {
        stage.textContent = job?.stage || 'Choose a recording to begin.';
    }
    if (stateBadge) {
        const labels = {
            queued: 'Queued',
            running: 'Working',
            cancelling: 'Cancelling',
            completed: 'Ready',
            completed_with_warnings: 'Review',
            failed: 'Failed',
            cancelled: 'Cancelled',
        };
        stateBadge.textContent = labels[job?.state] || 'Idle';
        stateBadge.className = `model-pack-state transcription-state-${job?.state || 'idle'}`;
    }
    const percent = Math.max(0, Math.min(100, Number(job?.percent) || 0));
    if (progress) {
        progress.setAttribute('aria-valuenow', String(percent));
    }
    if (progressBar) {
        progressBar.style.width = `${percent}%`;
    }
    if (detail) {
        const source = job?.source_filename ? `Source preserved: ${job.source_filename}.` : 'Source audio is preserved before model work begins.';
        detail.textContent = job?.error ? `${job.error} ${source}` : source;
    }
    if (warningList) {
        const warnings = Array.isArray(job?.warnings) ? job.warnings : [];
        warningList.innerHTML = warnings.map((warning) => `
            <div class="transcription-warning">
                <i class="fas fa-triangle-exclamation"></i>
                <span>${transcriptionEscape(this, warning.message || warning.detail || 'Review this transcription warning.')}</span>
            </div>
        `).join('');
    }

    if (review) {
        review.hidden = !result;
    }
    if (result) {
        this.renderTranscriptionReview?.();
    }

    if (recentList) {
        const labels = {
            queued: 'Queued',
            running: 'Working',
            cancelling: 'Cancelling',
            completed: 'Ready',
            completed_with_warnings: 'Review',
            failed: 'Failed',
            cancelled: 'Cancelled',
        };
        const recentJobs = Array.isArray(state.transcriptionRecentJobs)
            ? state.transcriptionRecentJobs
            : [];
        recentList.innerHTML = recentJobs.length
            ? recentJobs.map((recentJob) => `
                <article class="transcription-recent-job${recentJob.id === job?.id ? ' is-current' : ''}">
                    <span class="transcription-recent-copy">
                        <strong>${transcriptionEscape(this, recentJob.source_filename || 'Preserved recording')}</strong>
                        <span>${transcriptionEscape(this, labels[recentJob.state] || 'Saved')} | ${transcriptionEscape(this, formatTranscriptionUpdatedAt(recentJob.updated_at))}</span>
                    </span>
                    <button
                        class="btn btn-secondary btn-sm"
                        type="button"
                        data-transcription-action="open-job"
                        data-transcription-job-id="${transcriptionEscape(this, recentJob.id)}"
                    >
                        <i class="fas fa-folder-open"></i> Open
                    </button>
                </article>
            `).join('')
            : '<p class="audio-tools-hint">No preserved transcription jobs yet.</p>';
    }
};

IndexTTSApp.prototype.renderTranscriptionReview = function() {
    const result = this.audioToolsState?.transcriptionResult;
    const speakerMap = document.getElementById('transcription-speaker-map');
    const segmentList = document.getElementById('transcription-segment-list');
    if (!result || !speakerMap || !segmentList) {
        return;
    }
    const speakers = Array.isArray(result.speakers) ? result.speakers : [];
    const assignments = result.speaker_assignments || {};
    speakerMap.innerHTML = speakers.map((speaker) => {
        const assignment = assignments[speaker.id] || {};
        return `
            <label class="transcription-speaker-row">
                <span class="transcription-speaker-source">
                    <strong>${transcriptionEscape(this, speaker.label || speaker.id)}</strong>
                    <small>${Number(speaker.segment_count) || 0} segment${Number(speaker.segment_count) === 1 ? '' : 's'}</small>
                </span>
                <span class="transcription-speaker-arrow"><i class="fas fa-arrow-right"></i></span>
                <span class="transcription-speaker-role">
                    <span>Readable role in Script Canvas</span>
                    <input
                        type="text"
                        maxlength="80"
                        data-transcription-role="${transcriptionEscape(this, speaker.id)}"
                        value="${transcriptionEscape(this, assignment.role_label || speaker.label || 'Speaker')}"
                    >
                </span>
            </label>
        `;
    }).join('');

    const speakerOptions = speakers.map((speaker) => `
        <option value="${transcriptionEscape(this, speaker.id)}">${transcriptionEscape(this, speaker.label || speaker.id)}</option>
    `).join('');
    segmentList.innerHTML = (result.segments || []).map((segment, index) => {
        const effective = getEffectiveTranscriptionSegment(segment);
        return `
            <article class="transcription-segment-row" data-transcription-segment="${transcriptionEscape(this, segment.id)}">
                <div class="transcription-segment-time">
                    <strong>${index + 1}</strong>
                    <span>${formatTranscriptionTime(segment.start)} - ${formatTranscriptionTime(segment.end)}</span>
                </div>
                <label class="transcription-segment-speaker">
                    <span>Speaker</span>
                    <select data-transcription-segment-speaker>
                        ${speakerOptions.replace(`value="${transcriptionEscape(this, effective.speakerId)}"`, `value="${transcriptionEscape(this, effective.speakerId)}" selected`)}
                    </select>
                </label>
                <label class="transcription-segment-copy">
                    <span>Spoken words</span>
                    <textarea rows="2" data-transcription-segment-text>${transcriptionEscape(this, effective.text)}</textarea>
                </label>
                <div class="transcription-segment-evidence">
                    <span title="Transcription confidence">Words ${formatTranscriptionConfidence(segment.confidence)}</span>
                    <span title="Speaker-cluster confidence">Speaker ${formatTranscriptionConfidence(segment.speaker_confidence)}</span>
                </div>
            </article>
        `;
    }).join('');
};

IndexTTSApp.prototype.loadTranscriptionCapability = async function() {
    this.audioToolsState.transcriptionBusy = true;
    this.renderTranscriptionWorkspace?.();
    try {
        const response = await this.apiRequest('/transcription/capabilities', {
            suppressErrorNotification: true,
        });
        this.audioToolsState.transcriptionCapability = response.details || {};
    } catch (error) {
        this.audioToolsState.transcriptionCapability = {
            available: false,
            message: error.message || 'Local transcription is unavailable in this runtime.',
        };
    } finally {
        this.audioToolsState.transcriptionBusy = false;
        this.renderTranscriptionWorkspace?.();
    }
    await this.loadRecentTranscriptionJobs?.();
};

IndexTTSApp.prototype.loadRecentTranscriptionJobs = async function() {
    try {
        const response = await this.apiRequest('/transcription/jobs?limit=8', {
            suppressErrorNotification: true,
        });
        this.audioToolsState.transcriptionRecentJobs = response.details?.jobs || [];
    } catch (_error) {
        this.audioToolsState.transcriptionRecentJobs = [];
    }
    this.renderTranscriptionWorkspace?.();
    return this.audioToolsState.transcriptionRecentJobs;
};

IndexTTSApp.prototype.openLocalTranscriptionJob = async function(jobId) {
    if (!jobId) return;
    if (this.audioToolsState.transcriptionPollTimer) {
        clearTimeout(this.audioToolsState.transcriptionPollTimer);
        this.audioToolsState.transcriptionPollTimer = null;
    }
    const response = await this.apiRequest(`/transcription/jobs/${encodeURIComponent(jobId)}`);
    const job = response.details?.job || null;
    this.audioToolsState.transcriptionFile = null;
    this.audioToolsState.transcriptionJob = job;
    this.audioToolsState.transcriptionResult = null;
    const input = document.getElementById('transcription-file-input');
    if (input) input.value = '';
    if (job?.result_available) {
        await this.loadTranscriptionResult?.(jobId);
    } else {
        this.renderTranscriptionWorkspace?.();
    }
    if (job && !TERMINAL_TRANSCRIPTION_STATES.has(job.state)) {
        this.scheduleTranscriptionPoll?.(jobId, 300);
    }
};

IndexTTSApp.prototype.setTranscriptionFile = function(file) {
    this.audioToolsState.transcriptionFile = file || null;
    this.audioToolsState.transcriptionJob = null;
    this.audioToolsState.transcriptionResult = null;
    this.renderTranscriptionWorkspace?.();
};

IndexTTSApp.prototype.clearTranscriptionWorkspace = function() {
    if (this.audioToolsState.transcriptionPollTimer) {
        clearTimeout(this.audioToolsState.transcriptionPollTimer);
    }
    Object.assign(this.audioToolsState, {
        transcriptionFile: null,
        transcriptionJob: null,
        transcriptionResult: null,
        transcriptionBusy: false,
        transcriptionPollTimer: null,
    });
    const input = document.getElementById('transcription-file-input');
    if (input) input.value = '';
    this.renderTranscriptionWorkspace?.();
};

IndexTTSApp.prototype.startLocalTranscription = async function() {
    const file = this.audioToolsState.transcriptionFile;
    if (!file) {
        this.showNotification?.('Choose Audio', 'Choose one recording before starting transcription.', 'warning');
        return;
    }
    const diarize = document.getElementById('transcription-diarize-check')?.checked !== false;
    const diarizationProviderId = document.getElementById('transcription-diarization-provider')?.value
        || 'speechbrain-ecapa-baseline';
    const diarizationProvider = (this.audioToolsState.transcriptionCapability?.diarization_providers || [])
        .find((item) => item.id === diarizationProviderId);
    if (diarize && diarizationProvider?.available === false) {
        this.showNotification?.(
            'Speaker Identification Unavailable',
            diarizationProvider.message || 'Enable or repair the selected speaker-identification provider first.',
            'warning',
        );
        return;
    }
    const form = new FormData();
    form.append('file', file, file.name || 'recording.wav');
    form.append('diarize', diarize ? 'true' : 'false');
    form.append('diarization_provider_id', diarizationProviderId);
    const speakerCount = document.getElementById('transcription-speaker-count')?.value || '';
    if (speakerCount) form.append('speaker_count', speakerCount);
    form.append('device', document.getElementById('transcription-device')?.value || 'auto');
    form.append('provider_id', document.getElementById('transcription-provider')?.value || 'whisper-large-v3-turbo');
    form.append('language', document.getElementById('transcription-language')?.value || 'auto');
    form.append('task', document.getElementById('transcription-task')?.value || 'transcribe');
    this.audioToolsState.transcriptionBusy = true;
    this.audioToolsState.transcriptionResult = null;
    this.renderTranscriptionWorkspace?.();
    try {
        const response = await fetch(`${this.apiBaseUrl}/transcription/jobs`, {
            method: 'POST',
            body: form,
            cache: 'no-store',
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.success === false) {
            throw new Error(data.message || data.detail || `Transcription could not start (${response.status}).`);
        }
        this.audioToolsState.transcriptionJob = data.details?.job || null;
        await this.loadRecentTranscriptionJobs?.();
        this.showNotification?.('Transcription', 'Source preserved. Local transcription has started.', 'info');
        this.scheduleTranscriptionPoll?.(this.audioToolsState.transcriptionJob?.id);
    } catch (error) {
        this.showNotification?.('Transcription Error', error.message || 'Local transcription could not start.', 'error');
    } finally {
        this.audioToolsState.transcriptionBusy = false;
        this.renderTranscriptionWorkspace?.();
    }
};

IndexTTSApp.prototype.scheduleTranscriptionPoll = function(jobId, delay = 900) {
    if (!jobId) return;
    if (this.audioToolsState.transcriptionPollTimer) {
        clearTimeout(this.audioToolsState.transcriptionPollTimer);
    }
    this.audioToolsState.transcriptionPollTimer = setTimeout(() => {
        this.pollTranscriptionJob(jobId);
    }, delay);
};

IndexTTSApp.prototype.pollTranscriptionJob = async function(jobId) {
    try {
        const response = await this.apiRequest(`/transcription/jobs/${encodeURIComponent(jobId)}`, {
            suppressErrorNotification: true,
        });
        const job = response.details?.job || null;
        this.audioToolsState.transcriptionJob = job;
        this.renderTranscriptionWorkspace?.();
        if (job && !TERMINAL_TRANSCRIPTION_STATES.has(job.state)) {
            this.scheduleTranscriptionPoll(jobId);
            return;
        }
        this.audioToolsState.transcriptionPollTimer = null;
        if (job?.result_available) {
            await this.loadTranscriptionResult(jobId);
            this.showNotification?.(
                job.state === 'completed_with_warnings' ? 'Transcript Needs Review' : 'Transcript Ready',
                job.stage || 'Review the transcript and speaker roles before creating a draft.',
                job.state === 'completed_with_warnings' ? 'warning' : 'success',
            );
        } else if (job?.state === 'failed') {
            this.showNotification?.('Transcription Failed', job.error || 'The source was preserved for retry.', 'error');
        }
        await this.loadRecentTranscriptionJobs?.();
    } catch (error) {
        this.audioToolsState.transcriptionJob = {
            ...(this.audioToolsState.transcriptionJob || {}),
            state: 'failed',
            stage: 'Could not read transcription progress',
            error: error.message,
        };
        this.renderTranscriptionWorkspace?.();
    }
};

IndexTTSApp.prototype.loadTranscriptionResult = async function(jobId) {
    const response = await this.apiRequest(`/transcription/jobs/${encodeURIComponent(jobId)}/result`);
    this.audioToolsState.transcriptionResult = response.details?.result || null;
    this.renderTranscriptionWorkspace?.();
    return this.audioToolsState.transcriptionResult;
};

IndexTTSApp.prototype.cancelLocalTranscription = async function() {
    const jobId = this.audioToolsState.transcriptionJob?.id;
    if (!jobId) return;
    const response = await this.apiRequest(`/transcription/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' });
    this.audioToolsState.transcriptionJob = response.details?.job || this.audioToolsState.transcriptionJob;
    this.renderTranscriptionWorkspace?.();
    await this.loadRecentTranscriptionJobs?.();
    this.scheduleTranscriptionPoll?.(jobId, 300);
};

IndexTTSApp.prototype.retryLocalTranscription = async function() {
    const jobId = this.audioToolsState.transcriptionJob?.id;
    if (!jobId) return;
    const response = await this.apiRequest(`/transcription/jobs/${encodeURIComponent(jobId)}/retry`, { method: 'POST' });
    this.audioToolsState.transcriptionJob = response.details?.job || null;
    this.audioToolsState.transcriptionResult = null;
    this.renderTranscriptionWorkspace?.();
    await this.loadRecentTranscriptionJobs?.();
    this.scheduleTranscriptionPoll?.(jobId, 300);
};

IndexTTSApp.prototype.collectTranscriptionCorrections = function() {
    const speakerAssignments = {};
    document.querySelectorAll('[data-transcription-role]').forEach((input) => {
        speakerAssignments[input.dataset.transcriptionRole] = {
            role_label: input.value,
        };
    });
    const segments = Array.from(document.querySelectorAll('[data-transcription-segment]')).map((row) => ({
        id: row.dataset.transcriptionSegment,
        speaker_id: row.querySelector('[data-transcription-segment-speaker]')?.value || 'unidentified',
        text: row.querySelector('[data-transcription-segment-text]')?.value || '',
    }));
    return { speaker_assignments: speakerAssignments, segments };
};

IndexTTSApp.prototype.saveTranscriptionCorrections = async function(options = {}) {
    const jobId = this.audioToolsState.transcriptionJob?.id;
    if (!jobId) return null;
    const response = await this.apiRequest(`/transcription/jobs/${encodeURIComponent(jobId)}/result`, {
        method: 'PATCH',
        body: JSON.stringify(this.collectTranscriptionCorrections()),
    });
    this.audioToolsState.transcriptionResult = response.details?.result || null;
    this.renderTranscriptionWorkspace?.();
    if (!options.silent) {
        this.showNotification?.('Saved', 'Transcript corrections and readable roles were saved.', 'success');
    }
    return this.audioToolsState.transcriptionResult;
};

IndexTTSApp.prototype.createScriptCanvasDraftFromTranscription = async function() {
    const jobId = this.audioToolsState.transcriptionJob?.id;
    if (!jobId) return;
    await this.saveTranscriptionCorrections({ silent: true });
    const response = await this.apiRequest(`/transcription/jobs/${encodeURIComponent(jobId)}/script-draft`, {
        method: 'POST',
        body: JSON.stringify({}),
    });
    const draft = response.details?.draft;
    if (!draft?.script_text) {
        throw new Error('The transcription draft did not contain any editable lines.');
    }
    const started = this.startNewProject?.({ targetTab: 'script-canvas', creativeMode: 'script' });
    if (started === false) return;
    this.switchPage?.('studio', { targetTab: 'script-canvas' });
    await this.importScriptCanvasMarkdownText?.(
        `# ${draft.title}\n\n## Transcript\n\n${draft.script_text}`,
        { filename: `${draft.title}.md` },
    );
    this.showNotification?.(
        'Draft Created',
        'The transcription opened as a new editable Script Canvas draft. Assign prepared voices after reviewing it.',
        'success',
    );
};

IndexTTSApp.prototype.downloadTranscriptionSource = function() {
    const jobId = this.audioToolsState.transcriptionJob?.id;
    if (!jobId) return;
    const filename = this.audioToolsState.transcriptionJob?.source_filename || 'transcription-source';
    this.startBrowserFileDownload?.(`/transcription/jobs/${encodeURIComponent(jobId)}/source`, filename);
};

IndexTTSApp.prototype.setupTranscriptionWorkspaceEvents = function() {
    if (this.transcriptionWorkspaceEventsBound) return;
    this.transcriptionWorkspaceEventsBound = true;
    document.addEventListener('change', (event) => {
        if (event.target?.id === 'transcription-file-input') {
            this.setTranscriptionFile?.(event.target.files?.[0] || null);
        }
        if ([
            'transcription-provider',
            'transcription-diarize-check',
            'transcription-diarization-provider',
        ].includes(event.target?.id)) {
            this.syncTranscriptionProviderControls?.();
        }
    });
    document.addEventListener('click', async (event) => {
        const target = event.target.closest('[data-transcription-action]');
        if (!target) return;
        event.preventDefault();
        const action = target.dataset.transcriptionAction;
        try {
            if (action === 'start') await this.startLocalTranscription?.();
            if (action === 'cancel') await this.cancelLocalTranscription?.();
            if (action === 'retry') await this.retryLocalTranscription?.();
            if (action === 'clear') this.clearTranscriptionWorkspace?.();
            if (action === 'save-corrections') await this.saveTranscriptionCorrections?.();
            if (action === 'create-draft') await this.createScriptCanvasDraftFromTranscription?.();
            if (action === 'download-source') this.downloadTranscriptionSource?.();
            if (action === 'open-job') await this.openLocalTranscriptionJob?.(target.dataset.transcriptionJobId);
        } catch (error) {
            this.showNotification?.('Transcription Error', error.message || 'The transcription action failed.', 'error');
        }
    });
};
