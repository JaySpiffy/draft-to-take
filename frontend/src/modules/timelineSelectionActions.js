import { ensureTimelineState, formatTimelineVolumePercent, getTimelineTrackMediaKind, safeTimelineNumber } from './timelineEditorShared.js';

IndexTTSApp.prototype.deleteSelectedTimelineSegment = async function() {
    ensureTimelineState(this);
    if (!this.timelineState.currentTimelineProjectId || !this.timelineState.selectedTimelineTrackId || !this.timelineState.selectedTimelineSegmentId) {
        this.showNotification('Warning', 'Select a segment first', 'warning');
        return;
    }

    const segment = this.findTimelineSegment?.(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
    const hasGeneratedAudio = Boolean(segment?.audio_filename || segment?.asset_filename);
    const confirmMessage = hasGeneratedAudio
        ? 'Delete this timeline segment? It has generated audio. Undo can restore the timeline placement, but this action will remove it from the current mix.'
        : 'Delete this timeline segment? Undo can restore it if needed.';
    if (!window.confirm(confirmMessage)) {
        return;
    }

    try {
        await this.runTimelineHistoryMutation?.('Delete timeline segment', () => this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${this.timelineState.selectedTimelineTrackId}/segments/${this.timelineState.selectedTimelineSegmentId}`, {
            method: 'DELETE',
        })) || await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${this.timelineState.selectedTimelineTrackId}/segments/${this.timelineState.selectedTimelineSegmentId}`, {
            method: 'DELETE',
        });
        this.timelineState.selectedTimelineSegmentId = null;
        await this.loadTimelineProject(this.timelineState.currentTimelineProjectId);
        this.showNotification('Success', 'Segment deleted', 'success');
    } catch (error) {
        console.error('Failed to delete timeline segment:', error);
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.playTimelineSegment = async function(trackId, segmentId) {
    ensureTimelineState(this);
    const normalizedTrackId = String(trackId || '').trim();
    const normalizedSegmentId = String(segmentId || '').trim();
    const track = this.findTimelineTrack?.(normalizedTrackId);
    const segment = this.findTimelineSegment?.(normalizedTrackId, normalizedSegmentId);
    if (!this.timelineState.currentTimelineProjectId || !track || !segment) {
        this.showNotification('Warning', 'Select a segment first', 'warning');
        return;
    }

    if (!segment.audio_filename) {
        this.showNotification('Warning', 'Generate audio for this segment first', 'warning');
        return;
    }

    try {
        this.timelineState.selectedTimelineTrackId = normalizedTrackId;
        this.timelineState.selectedTimelineSegmentId = normalizedSegmentId;
        const modal = document.getElementById('audio-player-modal');
        const mediaPlayer = await this.initializeCustomMediaPlayer();
        const audioUrl = `${this.apiBaseUrl}/timeline/${this.timelineState.currentTimelineProjectId}/assets/audio/${segment.audio_filename}?v=${Date.now()}`;
        const lineData = {
            line_number: 0,
            speaker: track.track_name || segment.speaker_filename || track.speaker_filename || '',
            text: segment.text,
            versions: [
                {
                    version: 0,
                    audio_url: audioUrl,
                    audio_filename: segment.audio_filename,
                    quality_score: 0.8,
                    duration: segment.duration,
                    file_size: 0,
                },
            ],
        };

        await mediaPlayer.loadLine(lineData, { autoplay: true });
        modal.classList.add('show');
    } catch (error) {
        console.error('Failed to play timeline segment:', error);
        this.showNotification('Error', 'Failed to play timeline audio', 'error');
    }
};

IndexTTSApp.prototype.playSelectedTimelineSegment = async function() {
    ensureTimelineState(this);
    return this.playTimelineSegment?.(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
};

IndexTTSApp.prototype.splitSelectedTimelineSegment = async function() {
    ensureTimelineState(this);
    const track = this.findTimelineTrack(this.timelineState.selectedTimelineTrackId);
    const segment = this.findTimelineSegment(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
    if (!this.timelineState.currentTimelineProjectId || !track || !segment) {
        this.showNotification('Warning', 'Select a segment first', 'warning');
        return;
    }

    if (safeTimelineNumber(segment.duration, 0) < 0.5) {
        this.showNotification('Warning', 'This segment is too short to split cleanly', 'warning');
        return;
    }

    const suggestedOffset = Math.max(0.2, Math.min(safeTimelineNumber(segment.duration, 0) - 0.2, safeTimelineNumber(segment.duration, 0) / 2));
    const splitOffsetRaw = window.prompt(
        'Split this clip at how many seconds from its start? Tip: put a | divider in the clip text first if you want exact wording on both halves.',
        suggestedOffset.toFixed(1),
    );
    if (splitOffsetRaw === null) {
        return;
    }

    const splitOffset = safeTimelineNumber(splitOffsetRaw, suggestedOffset);
    try {
        const response = await this.runTimelineHistoryMutation?.('Split timeline segment', () => this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${track.track_id}/segments/${segment.segment_id}/split`, {
            method: 'POST',
            body: JSON.stringify({
                split_offset: splitOffset,
            }),
        })) || await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${track.track_id}/segments/${segment.segment_id}/split`, {
            method: 'POST',
            body: JSON.stringify({
                split_offset: splitOffset,
            }),
        });

        await this.loadTimelineProject(this.timelineState.currentTimelineProjectId);
        this.timelineState.selectedTimelineTrackId = track.track_id;
        this.timelineState.selectedTimelineSegmentId = response.new_segment.segment_id;
        this.timelineState.timelineExportDirty = true;
        this.renderTimelineProject();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderScriptCanvasLinePreview?.();
        this.showNotification('Success', 'Segment split. Regenerate audio for both halves when you are ready.', 'success');
    } catch (error) {
        console.error('Failed to split selected timeline segment:', error);
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.openTimelinePopoutWindow = function() {
    ensureTimelineState(this);
    this.showNotification?.(
        'Timeline lives in Script Canvas',
        'The old standalone timeline page has been retired. Use the embedded Script Canvas timeline instead.',
        'info',
    );
};
