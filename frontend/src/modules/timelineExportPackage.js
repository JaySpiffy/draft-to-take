const TERMINAL_TIMELINE_EXPORT_PACKAGE_STATES = new Set(['completed', 'failed', 'cancelled']);

function packageEscape(app, value) {
    return typeof app.escapeHtml === 'function'
        ? app.escapeHtml(String(value ?? ''))
        : String(value ?? '').replace(/[&<>"']/g, (character) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;',
        }[character]));
}

function packageNumber(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function packageCheckbox(id, fallback = true) {
    return document.getElementById(id)?.checked ?? fallback;
}

IndexTTSApp.prototype.getTimelineExportPackageRequest = function() {
    const project = this.timelineState.currentTimelineProject || {};
    return {
        project_id: this.timelineState.currentTimelineProjectId,
        package_name: document.getElementById('timeline-export-package-name')?.value?.trim()
            || project.project_name
            || 'draft-to-take-export',
        audio_format: document.getElementById('timeline-export-package-format')?.value || 'wav',
        output_bitrate_kbps: 192,
        sample_rate: Math.round(packageNumber(document.getElementById('timeline-export-package-sample-rate')?.value, 48000)),
        bit_depth: Math.round(packageNumber(document.getElementById('timeline-export-package-bit-depth')?.value, 24)),
        channels: Math.round(packageNumber(document.getElementById('timeline-export-package-channels')?.value, 2)),
        include_full_mix: packageCheckbox('timeline-export-package-full-mix'),
        include_dialogue_stem: packageCheckbox('timeline-export-package-dialogue-stem'),
        include_sfx_stem: packageCheckbox('timeline-export-package-sfx-stem'),
        include_ambience_stem: packageCheckbox('timeline-export-package-ambience-stem'),
        include_music_stem: packageCheckbox('timeline-export-package-music-stem'),
        include_chapter_exports: packageCheckbox('timeline-export-package-chapters'),
        include_scene_exports: packageCheckbox('timeline-export-package-scenes'),
        include_take_sheet: packageCheckbox('timeline-export-package-take-sheet'),
        include_cue_sheet: packageCheckbox('timeline-export-package-cue-sheet'),
        include_transcript: packageCheckbox('timeline-export-package-transcript'),
        include_project_manifest: packageCheckbox('timeline-export-package-project-manifest'),
        ...this.getTimelineExportSettings?.(),
    };
};

IndexTTSApp.prototype.invalidateTimelineExportPackagePreflight = function() {
    if (this.timelineState.timelineExportPackageBusy) {
        return;
    }
    this.timelineState.timelineExportPackagePreflight = null;
    this.renderTimelineExportPackageStatus?.();
};

IndexTTSApp.prototype.openTimelineExportPackageModal = function() {
    if (!this.timelineState.currentTimelineProjectId) {
        this.showNotification?.('Load A Timeline', 'Load or place a timeline before building an export package.', 'warning');
        return;
    }
    const modal = document.getElementById('timeline-export-package-modal');
    if (!modal) {
        this.showNotification?.('Export Package', 'The professional export workspace is not available on this screen.', 'warning');
        return;
    }
    if (
        this.timelineState.timelineExportPackageJob
        && this.timelineState.timelineExportPackageJob.project_id !== this.timelineState.currentTimelineProjectId
    ) {
        this.timelineState.timelineExportPackageJob = null;
        this.timelineState.timelineExportPackagePreflight = null;
        if (this.timelineState.timelineExportPackagePollTimer) {
            window.clearTimeout(this.timelineState.timelineExportPackagePollTimer);
            this.timelineState.timelineExportPackagePollTimer = null;
        }
    }
    const nameInput = document.getElementById('timeline-export-package-name');
    if (nameInput && (!nameInput.value || nameInput.dataset.projectId !== this.timelineState.currentTimelineProjectId)) {
        nameInput.value = this.timelineState.currentTimelineProject?.project_name || 'draft-to-take-export';
        nameInput.dataset.projectId = this.timelineState.currentTimelineProjectId;
    }
    modal.classList.add('show');
    modal.setAttribute('aria-hidden', 'false');
    this.renderTimelineExportPackageStatus?.();
    if (this.timelineState.timelineExportPackageJob && !TERMINAL_TIMELINE_EXPORT_PACKAGE_STATES.has(this.timelineState.timelineExportPackageJob.state)) {
        this.pollTimelineExportPackageJob?.(this.timelineState.timelineExportPackageJob.id);
    } else if (!this.timelineState.timelineExportPackagePreflight) {
        this.preflightTimelineExportPackage?.();
    }
};

IndexTTSApp.prototype.closeTimelineExportPackageModal = function() {
    const modal = document.getElementById('timeline-export-package-modal');
    modal?.classList.remove('show');
    modal?.setAttribute('aria-hidden', 'true');
};

IndexTTSApp.prototype.preflightTimelineExportPackage = async function() {
    if (!this.timelineState.currentTimelineProjectId || this.timelineState.timelineExportPackageBusy) {
        return null;
    }
    this.timelineState.timelineExportPackageBusy = true;
    this.timelineState.timelineExportPackagePreflight = null;
    this.renderTimelineExportPackageStatus?.({ stage: 'Checking every selected output and source file...' });
    try {
        const response = await this.apiRequest(
            `/timeline/${encodeURIComponent(this.timelineState.currentTimelineProjectId)}/export-package/preflight`,
            {
                method: 'POST',
                body: JSON.stringify(this.getTimelineExportPackageRequest()),
            },
        );
        this.timelineState.timelineExportPackagePreflight = response.details || null;
        return this.timelineState.timelineExportPackagePreflight;
    } catch (error) {
        const details = error?.details?.detail?.details || error?.details?.details || null;
        this.timelineState.timelineExportPackagePreflight = details || {
            ready: false,
            errors: [{ message: error.message || 'Preflight failed.' }],
            warnings: [],
            planned_files: [],
            counts: {},
        };
        return this.timelineState.timelineExportPackagePreflight;
    } finally {
        this.timelineState.timelineExportPackageBusy = false;
        this.renderTimelineExportPackageStatus?.();
    }
};

IndexTTSApp.prototype.startTimelineExportPackage = async function() {
    if (!this.timelineState.currentTimelineProjectId || this.timelineState.timelineExportPackageBusy) {
        return;
    }
    let preflight = this.timelineState.timelineExportPackagePreflight;
    if (!preflight?.ready) {
        preflight = await this.preflightTimelineExportPackage();
    }
    if (!preflight?.ready) {
        this.showNotification?.('Package Needs Attention', 'Resolve the preflight errors before building the package.', 'warning');
        return;
    }
    this.timelineState.timelineExportPackageBusy = true;
    this.renderTimelineExportPackageStatus?.({ stage: 'Starting the export package...' });
    try {
        const response = await this.apiRequest(
            `/timeline/${encodeURIComponent(this.timelineState.currentTimelineProjectId)}/export-package`,
            {
                method: 'POST',
                body: JSON.stringify(this.getTimelineExportPackageRequest()),
            },
        );
        this.timelineState.timelineExportPackageJob = response.details?.job || null;
        this.timelineState.timelineExportPackagePreflight = response.details?.preflight || preflight;
        this.renderTimelineExportPackageStatus?.();
        if (this.timelineState.timelineExportPackageJob?.id) {
            this.pollTimelineExportPackageJob(this.timelineState.timelineExportPackageJob.id);
        }
    } catch (error) {
        this.showNotification?.('Export Package Failed', error.message || 'The package could not be started.', 'error');
    } finally {
        this.timelineState.timelineExportPackageBusy = false;
        this.renderTimelineExportPackageStatus?.();
    }
};

IndexTTSApp.prototype.pollTimelineExportPackageJob = function(jobId) {
    if (!jobId || !this.timelineState.currentTimelineProjectId) {
        return;
    }
    if (this.timelineState.timelineExportPackagePollTimer) {
        window.clearTimeout(this.timelineState.timelineExportPackagePollTimer);
        this.timelineState.timelineExportPackagePollTimer = null;
    }
    const poll = async () => {
        try {
            const response = await this.apiRequest(
                `/timeline/${encodeURIComponent(this.timelineState.currentTimelineProjectId)}/export-package/jobs/${encodeURIComponent(jobId)}`,
                { suppressErrorNotification: true },
            );
            const previousState = this.timelineState.timelineExportPackageJob?.state;
            this.timelineState.timelineExportPackageJob = response.details?.job || this.timelineState.timelineExportPackageJob;
            this.renderTimelineExportPackageStatus?.();
            const state = this.timelineState.timelineExportPackageJob?.state;
            if (TERMINAL_TIMELINE_EXPORT_PACKAGE_STATES.has(state)) {
                if (state !== previousState) {
                    if (state === 'completed') {
                        this.showNotification?.('Export Package Ready', 'The professional handoff ZIP is ready to download.', 'success');
                    } else if (state === 'failed') {
                        this.showNotification?.('Export Package Failed', 'Review the failed files in the export workspace.', 'error');
                    } else {
                        this.showNotification?.('Export Cancelled', 'No incomplete package was kept.', 'info');
                    }
                }
                return;
            }
            this.timelineState.timelineExportPackagePollTimer = window.setTimeout(poll, 750);
        } catch (error) {
            this.timelineState.timelineExportPackageJob = {
                ...(this.timelineState.timelineExportPackageJob || {}),
                state: 'failed',
                stage: 'Could not read export progress',
                error: error.message || 'Status request failed.',
            };
            this.renderTimelineExportPackageStatus?.();
        }
    };
    poll();
};

IndexTTSApp.prototype.cancelTimelineExportPackage = async function() {
    const job = this.timelineState.timelineExportPackageJob;
    if (!job?.id || TERMINAL_TIMELINE_EXPORT_PACKAGE_STATES.has(job.state)) {
        return;
    }
    try {
        const response = await this.apiRequest(
            `/timeline/${encodeURIComponent(this.timelineState.currentTimelineProjectId)}/export-package/jobs/${encodeURIComponent(job.id)}/cancel`,
            { method: 'POST', body: '{}' },
        );
        this.timelineState.timelineExportPackageJob = response.details?.job || job;
        this.renderTimelineExportPackageStatus?.();
    } catch (error) {
        this.showNotification?.('Could Not Cancel', error.message || 'The export package could not be cancelled.', 'error');
    }
};

IndexTTSApp.prototype.downloadTimelineExportPackage = function() {
    const job = this.timelineState.timelineExportPackageJob;
    if (!job?.id || !job.zip_filename) {
        this.showNotification?.('Package Not Ready', 'Finish the export package before downloading it.', 'warning');
        return;
    }
    this.startBrowserFileDownload?.(
        `/timeline/${encodeURIComponent(this.timelineState.currentTimelineProjectId)}/export-package/jobs/${encodeURIComponent(job.id)}/download`,
    );
};

IndexTTSApp.prototype.renderTimelineExportPackageStatus = function(options = {}) {
    const container = document.getElementById('timeline-export-package-status-content');
    if (!container) {
        return;
    }
    const preflight = this.timelineState.timelineExportPackagePreflight;
    const job = this.timelineState.timelineExportPackageJob;
    const busy = this.timelineState.timelineExportPackageBusy;
    const stage = options.stage || job?.stage || (busy ? 'Checking package...' : '');
    const errors = preflight?.errors || [];
    const warnings = [...(preflight?.warnings || []), ...(job?.warnings || [])]
        .filter((item, index, items) => items.findIndex((candidate) => candidate.code === item.code && candidate.message === item.message) === index);
    const failedFiles = job?.failed_files || [];
    const plannedFiles = preflight?.planned_files || [];
    const counts = preflight?.counts || {};
    const state = job?.state || '';
    const running = Boolean(job && !TERMINAL_TIMELINE_EXPORT_PACKAGE_STATES.has(state));
    const percent = Math.max(0, Math.min(100, packageNumber(job?.percent, 0)));
    const stateClass = state === 'completed' ? 'is-ready' : state === 'failed' ? 'has-errors' : state === 'cancelled' ? 'is-cancelled' : '';

    if (!preflight && !job && !busy) {
        container.innerHTML = `
            <div class="empty-state compact-empty-state">
                <i class="fas fa-clipboard-check"></i>
                <p>Run preflight to check media, takes, and package contents.</p>
            </div>`;
    } else {
        const summaryMarkup = preflight ? `
            <div class="timeline-export-package-summary ${preflight.ready ? 'is-ready' : 'has-errors'}">
                <i class="fas ${preflight.ready ? 'fa-circle-check' : 'fa-triangle-exclamation'}"></i>
                <div>
                    <strong>${preflight.ready ? 'Ready to build' : 'Package needs attention'}</strong>
                    <span>${packageEscape(this, `${counts.placements || 0} clips, ${plannedFiles.length} planned files, ${packageNumber(preflight.duration_seconds, 0).toFixed(1)} seconds`)}</span>
                </div>
            </div>` : '';
        const progressMarkup = job || busy ? `
            <div class="timeline-export-package-progress ${stateClass}">
                <div class="timeline-export-package-progress-copy">
                    <strong>${packageEscape(this, stage || 'Preparing package')}</strong>
                    <span>${job ? `${job.completed_files || 0} of ${job.total_files || 0} files` : 'Please wait'}</span>
                </div>
                <div class="timeline-export-package-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}">
                    <span style="width:${percent}%"></span>
                </div>
                ${job?.current_file ? `<small>${packageEscape(this, job.current_file)}</small>` : ''}
                ${job?.error ? `<p class="timeline-export-package-error-copy">${packageEscape(this, job.error)}</p>` : ''}
            </div>` : '';
        const issueMarkup = [...errors, ...failedFiles].length ? `
            <div class="timeline-export-package-issues has-errors">
                <strong>Fix before delivery</strong>
                <ul>${[...errors, ...failedFiles].map((item) => `<li>${packageEscape(this, item.message || item.error || item.relative_path || 'Export failed')}</li>`).join('')}</ul>
            </div>` : '';
        const warningMarkup = warnings.length ? `
            <div class="timeline-export-package-issues has-warnings">
                <strong>Review notes</strong>
                <ul>${warnings.map((item) => `<li>${packageEscape(this, item.message || item.code || 'Review this item')}</li>`).join('')}</ul>
            </div>` : '';
        const filesMarkup = plannedFiles.length ? `
            <div class="timeline-export-package-file-plan">
                <strong>Package plan</strong>
                <ul>${plannedFiles.slice(0, 8).map((file) => `<li><i class="fas fa-file"></i>${packageEscape(this, file)}</li>`).join('')}</ul>
                ${plannedFiles.length > 8 ? `<small>+ ${plannedFiles.length - 8} more files</small>` : ''}
            </div>` : '';
        container.innerHTML = `${summaryMarkup}${progressMarkup}${issueMarkup}${warningMarkup}${filesMarkup}`;
    }

    const buildButton = document.getElementById('timeline-export-package-build-btn');
    const preflightButton = document.getElementById('timeline-export-package-preflight-btn');
    const cancelButton = document.getElementById('timeline-export-package-cancel-btn');
    const downloadButton = document.getElementById('timeline-export-package-download-btn');
    const footerStatus = document.getElementById('timeline-export-package-footer-status');
    if (buildButton) {
        buildButton.disabled = busy || running || !preflight?.ready;
    }
    if (preflightButton) {
        preflightButton.disabled = busy || running;
        preflightButton.innerHTML = busy && !job
            ? '<i class="fas fa-spinner fa-spin"></i> Checking...'
            : '<i class="fas fa-clipboard-check"></i> Run Preflight';
    }
    if (cancelButton) {
        cancelButton.hidden = !running;
        cancelButton.disabled = state === 'cancelling';
    }
    if (downloadButton) {
        downloadButton.hidden = !job?.zip_filename;
        downloadButton.textContent = job?.partial_package_available ? 'Download Partial ZIP' : 'Download ZIP';
    }
    if (footerStatus) {
        footerStatus.textContent = running
            ? 'You can close this window; the package continues in the background.'
            : state === 'completed'
                ? `${job.zip_filename || 'Package'} is ready.`
                : preflight?.ready
                    ? 'Preflight passed. Build the package when you are ready.'
                    : 'Preflight checks every selected file before rendering.';
    }
};

IndexTTSApp.prototype.setupTimelineExportPackageEvents = function() {
    const modal = document.getElementById('timeline-export-package-modal');
    if (!modal || modal.dataset.eventsBound === 'true') {
        return;
    }
    modal.dataset.eventsBound = 'true';
    document.getElementById('close-timeline-export-package-modal')?.addEventListener('click', () => this.closeTimelineExportPackageModal());
    document.getElementById('timeline-export-package-preflight-btn')?.addEventListener('click', () => this.preflightTimelineExportPackage());
    document.getElementById('timeline-export-package-build-btn')?.addEventListener('click', () => this.startTimelineExportPackage());
    document.getElementById('timeline-export-package-cancel-btn')?.addEventListener('click', () => this.cancelTimelineExportPackage());
    document.getElementById('timeline-export-package-download-btn')?.addEventListener('click', () => this.downloadTimelineExportPackage());
    document.getElementById('timeline-export-package-form')?.addEventListener('change', () => this.invalidateTimelineExportPackagePreflight());
    document.getElementById('timeline-export-package-name')?.addEventListener('input', () => this.invalidateTimelineExportPackagePreflight());
    modal.addEventListener('click', (event) => {
        if (event.target === modal) {
            this.closeTimelineExportPackageModal();
        }
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && modal.classList.contains('show')) {
            this.closeTimelineExportPackageModal();
        }
    });
};
