const APP_UPDATE_TERMINAL_STATES = new Set(['completed', 'failed', 'cancelled']);

IndexTTSApp.prototype.renderAppUpdateManager = function() {
    const snapshot = this.settingsState.appUpdateSnapshot || {};
    const job = this.settingsState.appUpdateJob || snapshot.active_job || null;
    const busy = Boolean(job && !APP_UPDATE_TERMINAL_STATES.has(job.state));
    const version = document.getElementById('app-update-version');
    const status = document.getElementById('app-update-status');
    const checkButton = document.getElementById('app-update-check-btn');
    const downloadButton = document.getElementById('app-update-download-btn');
    const cancelButton = document.getElementById('app-update-cancel-btn');
    const installButton = document.getElementById('app-update-install-btn');
    const progressTrack = document.getElementById('app-update-progress');
    const progressBar = document.getElementById('app-update-progress-bar');
    const progressDetail = document.getElementById('app-update-progress-detail');

    if (version) {
        version.textContent = snapshot.current_version
            ? `Current version ${snapshot.current_version}`
            : 'Current version';
    }
    if (status) {
        const checkedMessage = snapshot.update_available
            ? `Version ${snapshot.version} is available. The installer will be verified before it can run.`
            : (snapshot.checked_at ? 'You are using the newest verified build on this channel.' : '');
        status.textContent = this.settingsState.appUpdateLoading
            ? 'Checking the verified update channel...'
            : (snapshot.message || checkedMessage || 'Update status has not been checked yet.');
    }
    if (checkButton) {
        checkButton.disabled = !snapshot.available || busy || this.settingsState.appUpdateLoading;
    }
    if (downloadButton) {
        downloadButton.hidden = !snapshot.update_available || busy || job?.state === 'completed';
    }
    if (cancelButton) {
        cancelButton.hidden = !busy;
    }
    if (installButton) {
        installButton.hidden = job?.state !== 'completed' || !job?.path;
    }

    const percent = Math.max(0, Math.min(100, Number(job?.percent) || 0));
    if (progressTrack && progressBar) {
        progressTrack.hidden = !job;
        progressBar.style.width = `${percent}%`;
        progressTrack.setAttribute('aria-valuenow', String(percent));
    }
    if (progressDetail) {
        const downloaded = this.formatModelPackBytes?.(job?.downloaded_bytes) || '';
        const total = this.formatModelPackBytes?.(job?.total_bytes) || '';
        progressDetail.textContent = job
            ? [job.stage, downloaded && total ? `${downloaded} of ${total}` : '', job.error || '']
                .filter(Boolean)
                .join(' - ')
            : '';
    }
};

IndexTTSApp.prototype.refreshAppUpdateStatus = async function(options = {}) {
    const { check = false, notify = false } = options;
    this.settingsState.appUpdateLoading = true;
    this.renderAppUpdateManager();
    try {
        const snapshot = check
            ? await this.checkForAppUpdate()
            : await this.fetchAppUpdateStatus({ suppressErrorNotification: true, suppressErrorLog: true });
        this.settingsState.appUpdateSnapshot = snapshot;
        this.settingsState.appUpdateJob = snapshot.active_job || this.settingsState.appUpdateJob;
        this.renderAppUpdateManager();
        if (notify) {
            this.showNotification(
                snapshot.update_available ? 'Update available' : 'App is up to date',
                snapshot.message || (snapshot.update_available
                    ? `Version ${snapshot.version} is ready to download.`
                    : 'No newer verified build is available.'),
                snapshot.update_available ? 'info' : 'success',
            );
        }
        return snapshot;
    } finally {
        this.settingsState.appUpdateLoading = false;
        this.renderAppUpdateManager();
    }
};

IndexTTSApp.prototype.downloadVerifiedAppUpdate = async function() {
    const job = await this.startAppUpdateDownload();
    this.settingsState.appUpdateJob = job;
    this.renderAppUpdateManager();
    this.pollAppUpdateJob(job.id, true);
    return job;
};

IndexTTSApp.prototype.pollAppUpdateJob = function(jobId, immediate = false) {
    if (this.settingsState.appUpdatePollTimer) {
        window.clearTimeout(this.settingsState.appUpdatePollTimer);
    }
    const poll = async () => {
        try {
            const job = await this.fetchAppUpdateJob(jobId, {
                suppressErrorNotification: true,
                suppressErrorLog: true,
            });
            this.settingsState.appUpdateJob = job;
            this.renderAppUpdateManager();
            if (job && !APP_UPDATE_TERMINAL_STATES.has(job.state)) {
                this.settingsState.appUpdatePollTimer = window.setTimeout(poll, 1000);
                return;
            }
            this.settingsState.appUpdatePollTimer = null;
            this.showNotification(
                job?.state === 'completed' ? 'Update verified' : 'Update download stopped',
                job?.state === 'completed'
                    ? 'The installer passed its size and SHA-256 checks and is ready to run.'
                    : (job?.error || job?.stage || 'The update was not installed.'),
                job?.state === 'completed' ? 'success' : 'error',
            );
        } catch (error) {
            this.settingsState.appUpdatePollTimer = window.setTimeout(poll, 3000);
        }
    };
    this.settingsState.appUpdatePollTimer = window.setTimeout(poll, immediate ? 0 : 1000);
};

IndexTTSApp.prototype.cancelActiveAppUpdate = async function() {
    const jobId = this.settingsState.appUpdateJob?.id;
    if (!jobId) return null;
    const job = await this.cancelAppUpdateDownload(jobId);
    this.settingsState.appUpdateJob = job;
    this.renderAppUpdateManager();
    return job;
};

IndexTTSApp.prototype.launchVerifiedAppUpdate = async function() {
    const jobId = this.settingsState.appUpdateJob?.id;
    if (!jobId) return null;
    const result = await this.installVerifiedAppUpdate(jobId);
    this.showNotification(
        'Installer opened',
        'Close Draft to Take when the installer asks. Your projects, models, and generated audio are kept.',
        'info',
    );
    return result;
};
