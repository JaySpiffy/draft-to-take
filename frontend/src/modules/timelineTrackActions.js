import { ensureTimelineState, formatTimelineVolumePercent, getTimelineTrackMediaKind, safeTimelineNumber } from './timelineEditorShared.js';

IndexTTSApp.prototype.toggleTimelineTrackMute = async function(trackId) {
    ensureTimelineState(this);
    if (!this.timelineState.currentTimelineProjectId || !trackId) {
        return;
    }

    try {
        const mutation = () => this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${trackId}/mute`, { method: 'PUT' });
        if (this.runTimelineHistoryMutation) {
            await this.runTimelineHistoryMutation('Toggle timeline lane mute', mutation);
        } else {
            await mutation();
        }
        await this.loadTimelineProject(this.timelineState.currentTimelineProjectId);
    } catch (error) {
        console.error('Failed to toggle track mute:', error);
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.toggleTimelineTrackSolo = async function(trackId) {
    ensureTimelineState(this);
    if (!this.timelineState.currentTimelineProjectId || !trackId) {
        return;
    }

    try {
        const mutation = () => this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${trackId}/solo`, { method: 'PUT' });
        if (this.runTimelineHistoryMutation) {
            await this.runTimelineHistoryMutation('Toggle timeline lane solo', mutation);
        } else {
            await mutation();
        }
        await this.loadTimelineProject(this.timelineState.currentTimelineProjectId);
    } catch (error) {
        console.error('Failed to toggle track solo:', error);
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.updateTimelineTrackVolume = async function(trackId, volume) {
    ensureTimelineState(this);
    if (!this.timelineState.currentTimelineProjectId || !trackId) {
        return;
    }

    const nextVolume = Math.max(0, Math.min(2, safeTimelineNumber(volume, 1)));
    try {
        const mutation = () => this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${trackId}/volume`, {
            method: 'PUT',
            body: JSON.stringify({ volume: nextVolume }),
        });
        if (this.runTimelineHistoryMutation) {
            await this.runTimelineHistoryMutation('Change timeline lane level', mutation);
        } else {
            await mutation();
        }
        await this.loadTimelineProject(this.timelineState.currentTimelineProjectId);
        this.showNotification('Success', `Track level set to ${formatTimelineVolumePercent(nextVolume)}`, 'success');
    } catch (error) {
        console.error('Failed to update timeline track volume:', error);
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.applyTimelineTrackMixPreset = async function(preset = 'quiet-beds') {
    ensureTimelineState(this);
    if (!this.timelineState.currentTimelineProjectId || !this.timelineState.currentTimelineProject?.tracks?.length) {
        this.showNotification('Warning', 'Load a timeline project before applying mix helpers.', 'warning');
        return;
    }

    const presetVolumes = {
        'balance-dialogue': {
            dialogue: 1,
            sfx: 0.82,
            music: 0.36,
            ambience: 0.3,
        },
        'quiet-beds': {
            dialogue: 1,
            sfx: 0.72,
            music: 0.24,
            ambience: 0.22,
        },
        'normalize-dialogue': {
            dialogue: 1,
        },
    };
    const selectedPreset = presetVolumes[preset] || presetVolumes['quiet-beds'];
    const updates = (this.timelineState.currentTimelineProject.tracks || [])
        .map((track) => {
            const kind = getTimelineTrackMediaKind(track);
            if (!Object.prototype.hasOwnProperty.call(selectedPreset, kind)) {
                return null;
            }
            const nextVolume = selectedPreset[kind];
            const currentVolume = safeTimelineNumber(track.volume, 1);
            if (Math.abs(currentVolume - nextVolume) < 0.005) {
                return null;
            }
            return { trackId: track.track_id, volume: nextVolume };
        })
        .filter(Boolean);

    if (!updates.length) {
        this.showNotification('Timeline Mix', 'The current track levels already match that helper.', 'info');
        return;
    }

    try {
        const mutation = () => Promise.all(updates.map((update) => this.apiRequest(
            `/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${update.trackId}/volume`,
            {
                method: 'PUT',
                body: JSON.stringify({ volume: update.volume }),
            },
        )));
        if (this.runTimelineHistoryMutation) {
            await this.runTimelineHistoryMutation('Apply timeline mix helper', mutation);
        } else {
            await mutation();
        }
        await this.loadTimelineProject(this.timelineState.currentTimelineProjectId);
        this.timelineState.timelineExportDirty = true;
        const label = preset === 'balance-dialogue'
            ? 'Balanced dialogue against beds'
            : preset === 'normalize-dialogue'
                ? 'Dialogue tracks normalized'
                : 'Music and ambience tucked under voices';
        this.showNotification('Timeline Mix', label, 'success');
    } catch (error) {
        console.error('Failed to apply timeline mix preset:', error);
        this.showNotification('Error', error.message || 'Failed to apply mix helper', 'error');
    }
};

IndexTTSApp.prototype.populateTimelineTrackSelect = function(selectElement, selectedTrackId) {
    ensureTimelineState(this);
    if (!selectElement) {
        return;
    }

    selectElement.innerHTML = '<option value="">Select track...</option>';
    (this.timelineState.currentTimelineProject?.tracks || []).forEach((track) => {
        const option = document.createElement('option');
        option.value = track.track_id;
        const trackType = String(track.track_type || 'dialogue').toUpperCase();
        const speakerLabel = track.speaker_filename ? `, ${track.speaker_filename}` : '';
        option.textContent = `${track.track_name} (${trackType}${speakerLabel})`;
        selectElement.appendChild(option);
    });

    if (selectedTrackId) {
        selectElement.value = selectedTrackId;
    }
};

IndexTTSApp.prototype.createTimelineTrackInternal = async function(options = {}) {
    ensureTimelineState(this);
    if (!this.timelineState.currentTimelineProjectId) {
        throw new Error('Load or create a timeline project first');
    }

    const trackNameInput = document.getElementById('timeline-track-name');
    const trackSpeakerSelect = document.getElementById('timeline-track-speaker');
    const trackTypeSelect = document.getElementById('timeline-track-type');
    const requestedTrackName = (options.trackName ?? trackNameInput?.value ?? '').trim();
    const speakerFilename = options.speakerFilename ?? trackSpeakerSelect?.value ?? '';
    const trackType = options.trackType ?? trackTypeSelect?.value ?? 'dialogue';
    const trackName = requestedTrackName || this.buildSuggestedTimelineTrackName(speakerFilename, trackType);

    if (!trackName) {
        throw new Error('Enter a track name first');
    }

    if (trackType === 'dialogue' && !speakerFilename) {
        throw new Error('Choose a speaker for the new track');
    }

    const response = await this.runTimelineHistoryMutation?.('Add timeline track', () => this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks`, {
        method: 'POST',
        body: JSON.stringify({
            track_name: trackName,
            speaker_filename: speakerFilename,
            track_type: trackType,
        }),
    })) || await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks`, {
        method: 'POST',
        body: JSON.stringify({
            track_name: trackName,
            speaker_filename: speakerFilename,
            track_type: trackType,
        }),
    });

    this.timelineState.selectedTimelineTrackId = response.track.track_id;
    await this.loadTimelineProject(this.timelineState.currentTimelineProjectId);

    if (!options.preserveTrackInputs) {
        if (trackNameInput) {
            trackNameInput.value = '';
            trackNameInput.dataset.suggestedName = '';
        }
        if (trackSpeakerSelect) {
            trackSpeakerSelect.value = '';
        }
        if (trackTypeSelect) {
            trackTypeSelect.value = 'dialogue';
        }
    }

    this.updateTimelineStandaloneBuilder();
    return response.track;
};

IndexTTSApp.prototype.addTimelineTrack = async function() {
    ensureTimelineState(this);
    try {
        const track = await this.createTimelineTrackInternal();
        this.showNotification('Success', `Added track ${track.track_name}`, 'success');
    } catch (error) {
        console.error('Failed to add timeline track:', error);
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.moveTimelineTrack = async function(trackId, direction = 'up') {
    ensureTimelineState(this);
    const projectId = String(this.timelineState.currentTimelineProjectId || '').trim();
    const normalizedDirection = String(direction || '').toLowerCase() === 'down' ? 'down' : 'up';
    if (!projectId || !trackId) {
        return false;
    }
    try {
        const mutation = () => this.apiRequest(`/timeline/${projectId}/tracks/${trackId}/position`, {
            method: 'PUT',
            body: JSON.stringify({ direction: normalizedDirection }),
        });
        if (this.runTimelineHistoryMutation) {
            await this.runTimelineHistoryMutation(`Move timeline lane ${normalizedDirection}`, mutation);
        } else {
            await mutation();
        }
        await this.loadTimelineProject(projectId);
        this.timelineState.selectedTimelineTrackId = trackId;
        this.timelineState.timelineExportDirty = true;
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.showNotification?.('Lane Reordered', `Moved the lane ${normalizedDirection}.`, 'success');
        return true;
    } catch (error) {
        console.error('Failed to reorder timeline lane:', error);
        this.showNotification?.('Lane Move Failed', error.message || 'Could not reorder the timeline lane.', 'error');
        return false;
    }
};

IndexTTSApp.prototype.deleteTimelineTrack = async function(trackId) {
    ensureTimelineState(this);
    const projectId = String(this.timelineState.currentTimelineProjectId || '').trim();
    const tracks = this.timelineState.currentTimelineProject?.tracks || [];
    const trackIndex = tracks.findIndex((item) => item.track_id === trackId);
    const track = trackIndex >= 0 ? tracks[trackIndex] : null;
    if (!projectId || !track) {
        return false;
    }
    if (this.isTimelineTrackLocked?.(trackId)) {
        this.showNotification?.('Lane Locked', 'Unlock this lane before removing it.', 'warning');
        return false;
    }
    const segmentCount = track.segments?.length || 0;
    const message = [
        `Remove lane "${track.track_name || 'Untitled Lane'}"?`,
        segmentCount
            ? `This removes ${segmentCount} timeline clip${segmentCount === 1 ? '' : 's'} from the project, but keeps shared media files.`
            : 'This lane is empty.',
        'You can undo this timeline edit.',
    ].join('\n\n');
    if (typeof window !== 'undefined' && !window.confirm(message)) {
        return false;
    }
    try {
        const mutation = () => this.apiRequest(`/timeline/${projectId}/tracks/${trackId}`, { method: 'DELETE' });
        if (this.runTimelineHistoryMutation) {
            await this.runTimelineHistoryMutation('Remove timeline lane', mutation);
        } else {
            await mutation();
        }
        const nextTrackId = tracks[trackIndex + 1]?.track_id || tracks[trackIndex - 1]?.track_id || null;
        const uiKey = this.getTimelineTrackUiKey?.(trackId);
        if (uiKey && this.timelineState.timelineTrackUiState) {
            delete this.timelineState.timelineTrackUiState[uiKey];
            this.persistTimelineTrackUiState?.();
        }
        await this.loadTimelineProject(projectId);
        this.timelineState.selectedTimelineTrackId = nextTrackId;
        this.timelineState.selectedTimelineSegmentId = null;
        this.timelineState.timelineExportDirty = true;
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.showNotification?.('Lane Removed', 'The timeline lane was removed. Shared media files were kept.', 'success');
        return true;
    } catch (error) {
        console.error('Failed to remove timeline lane:', error);
        this.showNotification?.('Lane Remove Failed', error.message || 'Could not remove the timeline lane.', 'error');
        return false;
    }
};
