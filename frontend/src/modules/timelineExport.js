function safeTimelineNumber(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function formatTimelineDb(value) {
    return `${safeTimelineNumber(value, 0).toFixed(1)} dB`;
}

IndexTTSApp.prototype.getTimelineExportSettings = function() {
    return {
        format: document.getElementById('timeline-output-format')?.value || 'wav',
        output_bitrate_kbps: Math.round(safeTimelineNumber(document.getElementById('timeline-output-bitrate')?.value, 192)),
        duck_overlaps: document.getElementById('timeline-duck-overlaps')?.checked ?? true,
        duck_amount_db: safeTimelineNumber(document.getElementById('timeline-duck-amount')?.value, 6),
        duck_fade_ms: Math.max(0, Math.round(safeTimelineNumber(document.getElementById('timeline-duck-fade-ms')?.value, 120))),
        normalize_segments: document.getElementById('timeline-normalize-segments')?.checked ?? true,
        target_level_dbfs: safeTimelineNumber(document.getElementById('timeline-target-level-dbfs')?.value, -19),
        peak_limit_dbfs: safeTimelineNumber(document.getElementById('timeline-peak-limit-dbfs')?.value, -1),
        normalize_final_mix: document.getElementById('timeline-normalize-final-mix')?.checked ?? true,
        trim_leading_silence: document.getElementById('timeline-trim-leading-silence')?.checked ?? true,
        trim_trailing_silence: document.getElementById('timeline-trim-trailing-silence')?.checked ?? true,
        fade_in_ms: Math.max(0, Math.round(safeTimelineNumber(document.getElementById('timeline-fade-in-ms')?.value, 0))),
        fade_out_ms: Math.max(0, Math.round(safeTimelineNumber(document.getElementById('timeline-fade-out-ms')?.value, 60))),
    };
};

IndexTTSApp.prototype.updateTimelineDuckingLabels = function() {
    const amountInput = document.getElementById('timeline-duck-amount');
    const amountLabel = document.getElementById('timeline-duck-amount-value');
    const fadeInput = document.getElementById('timeline-duck-fade-ms');
    const fadeLabel = document.getElementById('timeline-duck-fade-value');
    const targetInput = document.getElementById('timeline-target-level-dbfs');
    const targetLabel = document.getElementById('timeline-target-level-dbfs-value');
    const peakInput = document.getElementById('timeline-peak-limit-dbfs');
    const peakLabel = document.getElementById('timeline-peak-limit-dbfs-value');
    const fadeInInput = document.getElementById('timeline-fade-in-ms');
    const fadeInLabel = document.getElementById('timeline-fade-in-value');
    const fadeOutInput = document.getElementById('timeline-fade-out-ms');
    const fadeOutLabel = document.getElementById('timeline-fade-out-value');
    const outputFormatInput = document.getElementById('timeline-output-format');
    const outputBitrateInput = document.getElementById('timeline-output-bitrate');
    const isMp3 = (outputFormatInput?.value || 'wav') === 'mp3';

    if (amountInput && amountLabel) {
        amountLabel.textContent = formatTimelineDb(amountInput.value);
    }
    if (fadeInput && fadeLabel) {
        fadeLabel.textContent = `${Math.round(safeTimelineNumber(fadeInput.value, 120))} ms`;
    }
    if (targetInput && targetLabel) {
        targetLabel.textContent = `${safeTimelineNumber(targetInput.value, -19).toFixed(1)} dBFS`;
    }
    if (peakInput && peakLabel) {
        peakLabel.textContent = `${safeTimelineNumber(peakInput.value, -1).toFixed(1)} dBFS`;
    }
    if (fadeInInput && fadeInLabel) {
        fadeInLabel.textContent = `${Math.round(safeTimelineNumber(fadeInInput.value, 0))} ms`;
    }
    if (fadeOutInput && fadeOutLabel) {
        fadeOutLabel.textContent = `${Math.round(safeTimelineNumber(fadeOutInput.value, 60))} ms`;
    }
    if (outputBitrateInput) {
        outputBitrateInput.disabled = !isMp3;
        outputBitrateInput.title = isMp3 ? 'MP3 export bitrate' : 'Bitrate only applies to MP3 exports';
    }
};

IndexTTSApp.prototype.ensureTimelineExportReady = async function() {
    if (!this.timelineState.currentTimelineProjectId) {
        throw new Error('No timeline project loaded');
    }

    if (!this.timelineState.currentTimelineExportFilename || this.timelineState.timelineExportDirty) {
        return this.exportCurrentTimeline({ suppressSuccessNotification: true });
    }

    return {
        output_filename: this.timelineState.currentTimelineExportFilename,
        filename: this.timelineState.currentTimelineExportFilename,
        project_id: this.timelineState.currentTimelineProjectId,
    };
};

IndexTTSApp.prototype.markTimelineExportDirty = function() {
    this.timelineState.timelineExportDirty = true;
    this.timelineState.currentTimelineExportFilename = null;
    this.timelineState.currentTimelineExportLeadingTrimMs = 0;
    this.timelineState.currentTimelineExportTrailingTrimMs = 0;
};

IndexTTSApp.prototype.exportCurrentTimeline = async function(options = {}) {
    if (!this.timelineState.currentTimelineProjectId) {
        this.showNotification('Warning', 'Load a timeline project first', 'warning');
        return;
    }

    const outputBaseName = `timeline_${this.timelineState.currentTimelineProjectId}_exported`;
    const exportSettings = this.getTimelineExportSettings();

    try {
        const response = await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/export`, {
            method: 'POST',
            body: JSON.stringify({
                project_id: this.timelineState.currentTimelineProjectId,
                output_filename: outputBaseName,
                format: exportSettings.format,
                output_bitrate_kbps: exportSettings.output_bitrate_kbps,
                sample_rate: 22050,
                duck_overlaps: exportSettings.duck_overlaps,
                duck_amount_db: exportSettings.duck_amount_db,
                duck_fade_ms: exportSettings.duck_fade_ms,
                normalize_segments: exportSettings.normalize_segments,
                target_level_dbfs: exportSettings.target_level_dbfs,
                peak_limit_dbfs: exportSettings.peak_limit_dbfs,
                normalize_final_mix: exportSettings.normalize_final_mix,
                trim_leading_silence: exportSettings.trim_leading_silence,
                trim_trailing_silence: exportSettings.trim_trailing_silence,
                fade_in_ms: exportSettings.fade_in_ms,
                fade_out_ms: exportSettings.fade_out_ms,
            }),
        });

        this.timelineState.currentTimelineExportFilename = response.output_filename;
        this.timelineState.currentTimelineExportStamp = Date.now();
        this.timelineState.currentTimelineExportLeadingTrimMs = Math.max(
            0,
            Math.round(safeTimelineNumber(response.details?.finishing?.silence_trim?.leading_trim_ms, 0)),
        );
        this.timelineState.currentTimelineExportTrailingTrimMs = Math.max(
            0,
            Math.round(safeTimelineNumber(response.details?.finishing?.silence_trim?.trailing_trim_ms, 0)),
        );
        this.timelineState.timelineExportDirty = false;

        if (!options.suppressSuccessNotification) {
            this.showNotification('Success', `Timeline exported in ${response.export_time_seconds || 0}s`, 'success');
        }

        return response;
    } catch (error) {
        console.error('Failed to export timeline:', error);
        this.showNotification('Error', error.message, 'error');
        throw error;
    }
};

IndexTTSApp.prototype.playTimelineExport = async function() {
    if (!this.timelineState.currentTimelineProjectId) {
        this.showNotification('Warning', 'Load a timeline project first', 'warning');
        return;
    }

    try {
        const playbackAudio = await this.ensureTimelinePlaybackAudio();

        if (!playbackAudio.paused && !playbackAudio.ended) {
            playbackAudio.pause();
            return;
        }

        if (playbackAudio.ended) {
            playbackAudio.currentTime = 0;
        }

        await playbackAudio.play();
    } catch (error) {
        console.error('Failed to play timeline export:', error);
        this.showNotification('Error', 'Failed to play timeline export', 'error');
    }
};

IndexTTSApp.prototype.downloadTimelineExport = async function() {
    if (!this.timelineState.currentTimelineProjectId) {
        this.showNotification('Warning', 'Load a timeline project first', 'warning');
        return;
    }

    try {
        await this.ensureTimelineExportReady();
        this.startBrowserFileDownload?.(`/timeline/${this.timelineState.currentTimelineProjectId}/export/download`);
        this.showNotification('Success', 'Download started in your browser', 'success');
    } catch (error) {
        console.error('Failed to download timeline export:', error);
        this.showNotification('Error', error.message || 'Failed to download timeline export', 'error');
    }
};
