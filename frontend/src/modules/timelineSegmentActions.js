import { ensureTimelineState, formatTimelineVolumePercent, getTimelineTrackMediaKind, safeTimelineNumber } from './timelineEditorShared.js';

IndexTTSApp.prototype.openCreateTimelineSegmentModal = function(defaultTrackId = null, defaultStartTime = null) {
    ensureTimelineState(this);
    if (!this.timelineState.currentTimelineProjectId || !this.timelineState.currentTimelineProject) {
        this.showNotification('Warning', 'Load or create a timeline project first', 'warning');
        return;
    }

    const modal = document.getElementById('line-editor-modal');
    const trackSelect = document.getElementById('line-speaker-select');
    const textInput = document.getElementById('line-text-input');
    const emotionSelect = document.getElementById('line-emotion-select');
    const startInput = document.getElementById('line-start-time-input');
    const durationInput = document.getElementById('line-duration-input');

    const preferredTrackId = defaultTrackId || this.timelineState.selectedTimelineTrackId || this.timelineState.currentTimelineProject.tracks?.[0]?.track_id || '';
    this.populateTimelineTrackSelect(trackSelect, preferredTrackId);

    if (textInput) {
        textInput.value = '';
    }
    if (emotionSelect) {
        emotionSelect.value = 'neutral';
    }
    if (startInput) {
        startInput.value = defaultStartTime ?? this.getTimelineRecommendedStartTime(preferredTrackId);
    }
    if (durationInput) {
        durationInput.value = '2.0';
    }

    modal?.classList.add('show');
};

IndexTTSApp.prototype.closeCreateTimelineSegmentModal = function() {
    ensureTimelineState(this);
    document.getElementById('line-editor-modal')?.classList.remove('show');
};

IndexTTSApp.prototype.createTimelineSegmentRequest = async function(options = {}) {
    ensureTimelineState(this);
    if (!this.timelineState.currentTimelineProjectId) {
        throw new Error('No timeline project loaded');
    }

    const trackId = options.trackId || '';
    const text = String(options.text || '').trim();
    const emotion = options.emotion || 'neutral';
    const startTime = this.snapTimelineValue(options.startTime || 0);
    const duration = Math.max(0.1, safeTimelineNumber(options.duration, 2.0));
    const track = this.findTimelineTrack?.(trackId);
    const mediaKind = getTimelineTrackMediaKind(track);
    const isTextOverlay = mediaKind === 'title' || mediaKind === 'caption';

    if (!trackId) {
        throw new Error('Choose a timeline track first');
    }

    if (!text) {
        throw new Error('Enter text for the new segment');
    }

    const response = await this.runTimelineHistoryMutation?.('Add timeline segment', () => this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${trackId}/segments`, {
        method: 'POST',
        body: JSON.stringify({
            track_id: trackId,
            text,
            start_time: startTime,
            duration,
            segment_type: mediaKind,
            asset_category: ['sfx', 'ambience', 'music'].includes(mediaKind) ? mediaKind : null,
            sfx_prompt: ['sfx', 'ambience', 'music'].includes(mediaKind) ? text : null,
            text_overlay_position: isTextOverlay ? (mediaKind === 'title' ? 'center' : 'bottom') : undefined,
            text_overlay_alignment: isTextOverlay ? 'center' : undefined,
            text_overlay_font_size: isTextOverlay ? (mediaKind === 'title' ? 72 : 44) : undefined,
            text_overlay_background_opacity: isTextOverlay ? (mediaKind === 'title' ? 0.45 : 0.65) : undefined,
            emotion_control_method: emotion === 'neutral' ? 'from_speaker' : 'from_text',
            emotion_text: emotion === 'neutral' ? null : emotion,
            use_random_sampling: document.getElementById('use-random-sampling')?.checked || false,
            do_sample: document.getElementById('do-sample')?.checked ?? true,
            top_p: safeTimelineNumber(document.getElementById('top-p')?.value, 0.8),
            top_k: safeTimelineNumber(document.getElementById('top-k')?.value, 30),
            temperature: safeTimelineNumber(document.getElementById('temperature')?.value, 0.8),
            length_penalty: safeTimelineNumber(document.getElementById('length-penalty')?.value, 0),
            num_beams: safeTimelineNumber(document.getElementById('num-beams')?.value, 3),
            repetition_penalty: safeTimelineNumber(document.getElementById('repetition-penalty')?.value, 10),
            max_mel_tokens: safeTimelineNumber(document.getElementById('max-mel-tokens')?.value, 1500),
            max_text_tokens_per_segment: safeTimelineNumber(document.getElementById('max-text-tokens')?.value, 120),
        }),
    })) || await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${trackId}/segments`, {
        method: 'POST',
        body: JSON.stringify({
            track_id: trackId,
            text,
            start_time: startTime,
            duration,
            segment_type: mediaKind,
            asset_category: ['sfx', 'ambience', 'music'].includes(mediaKind) ? mediaKind : null,
            sfx_prompt: ['sfx', 'ambience', 'music'].includes(mediaKind) ? text : null,
            text_overlay_position: isTextOverlay ? (mediaKind === 'title' ? 'center' : 'bottom') : undefined,
            text_overlay_alignment: isTextOverlay ? 'center' : undefined,
            text_overlay_font_size: isTextOverlay ? (mediaKind === 'title' ? 72 : 44) : undefined,
            text_overlay_background_opacity: isTextOverlay ? (mediaKind === 'title' ? 0.45 : 0.65) : undefined,
            emotion_control_method: emotion === 'neutral' ? 'from_speaker' : 'from_text',
            emotion_text: emotion === 'neutral' ? null : emotion,
            use_random_sampling: document.getElementById('use-random-sampling')?.checked || false,
            do_sample: document.getElementById('do-sample')?.checked ?? true,
            top_p: safeTimelineNumber(document.getElementById('top-p')?.value, 0.8),
            top_k: safeTimelineNumber(document.getElementById('top-k')?.value, 30),
            temperature: safeTimelineNumber(document.getElementById('temperature')?.value, 0.8),
            length_penalty: safeTimelineNumber(document.getElementById('length-penalty')?.value, 0),
            num_beams: safeTimelineNumber(document.getElementById('num-beams')?.value, 3),
            repetition_penalty: safeTimelineNumber(document.getElementById('repetition-penalty')?.value, 10),
            max_mel_tokens: safeTimelineNumber(document.getElementById('max-mel-tokens')?.value, 1500),
            max_text_tokens_per_segment: safeTimelineNumber(document.getElementById('max-text-tokens')?.value, 120),
        }),
    });

    this.timelineState.selectedTimelineTrackId = trackId;
    this.timelineState.selectedTimelineSegmentId = response.segment.segment_id;
    await this.loadTimelineProject(this.timelineState.currentTimelineProjectId);
    this.updateTimelineStandaloneBuilder();
    return response.segment;
};

IndexTTSApp.prototype.createInlineTimelineSegment = async function(options = {}) {
    ensureTimelineState(this);
    try {
        if (!this.timelineState.currentTimelineProjectId) {
            throw new Error('Create or load a timeline project first');
        }

        let trackId = document.getElementById('timeline-inline-segment-track')?.value || '';
        const textInput = document.getElementById('timeline-inline-segment-text');
        const text = textInput?.value || '';
        const emotion = document.getElementById('timeline-inline-segment-emotion')?.value || 'neutral';
        const autoPlace = document.getElementById('timeline-inline-segment-autoplace')?.checked ?? true;
        const manualStart = document.getElementById('timeline-inline-segment-start-time')?.value || 0;
        const duration = document.getElementById('timeline-inline-segment-duration')?.value || 2.0;

        if (options.createTrackFirst) {
            const track = await this.createTimelineTrackInternal();
            trackId = track.track_id;
            const trackSelect = document.getElementById('timeline-inline-segment-track');
            if (trackSelect) {
                trackSelect.value = track.track_id;
            }
        }

        const startTime = autoPlace ? this.getTimelineRecommendedStartTime(trackId) : manualStart;
        await this.createTimelineSegmentRequest({
            trackId,
            text,
            emotion,
            startTime,
            duration,
        });

        if (textInput) {
            textInput.value = '';
        }
        this.showNotification('Success', 'Timeline segment created', 'success');
    } catch (error) {
        console.error('Failed to create inline timeline segment:', error);
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.createTimelineSegment = async function() {
    ensureTimelineState(this);
    try {
        await this.createTimelineSegmentRequest({
            trackId: document.getElementById('line-speaker-select')?.value || '',
            text: document.getElementById('line-text-input')?.value || '',
            emotion: document.getElementById('line-emotion-select')?.value || 'neutral',
            startTime: document.getElementById('line-start-time-input')?.value || 0,
            duration: document.getElementById('line-duration-input')?.value || 2.0,
        });

        this.closeCreateTimelineSegmentModal();
        this.showNotification('Success', 'Timeline segment created', 'success');
    } catch (error) {
        console.error('Failed to create timeline segment:', error);
        this.showNotification('Error', error.message, 'error');
    }
};

IndexTTSApp.prototype.openEditTimelineSegmentModal = function() {
    ensureTimelineState(this);
    const track = this.findTimelineTrack(this.timelineState.selectedTimelineTrackId);
    const segment = this.findTimelineSegment(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
    if (!track || !segment) {
        this.showNotification('Warning', 'Select a segment first', 'warning');
        return;
    }

    this.populateTimelineTrackSelect(document.getElementById('edit-segment-track'), track.track_id);
    document.getElementById('edit-segment-text').value = segment.text || '';
    document.getElementById('edit-segment-start-time').value = this.snapTimelineValue(segment.start_time || 0).toFixed(2);
    document.getElementById('edit-segment-duration').value = Math.max(0.1, safeTimelineNumber(segment.duration, 2.0)).toFixed(2);
    document.getElementById('edit-segment-emotion').value = segment.emotion_text || 'neutral';
    document.getElementById('edit-segment-regenerate-audio').checked = false;
    document.getElementById('edit-segment-modal')?.classList.add('show');
};

IndexTTSApp.prototype.closeEditTimelineSegmentModal = function() {
    ensureTimelineState(this);
    document.getElementById('edit-segment-modal')?.classList.remove('show');
};

IndexTTSApp.prototype.saveEditedTimelineSegment = async function() {
    ensureTimelineState(this);
    const originalTrackId = this.timelineState.selectedTimelineTrackId;
    const originalSegmentId = this.timelineState.selectedTimelineSegmentId;
    const originalTrack = this.findTimelineTrack(originalTrackId);
    const originalSegment = this.findTimelineSegment(originalTrackId, originalSegmentId);

    if (!this.timelineState.currentTimelineProjectId || !originalTrack || !originalSegment) {
        this.showNotification('Warning', 'Select a segment first', 'warning');
        return;
    }

    const targetTrackId = document.getElementById('edit-segment-track')?.value || originalTrackId;
    const text = (document.getElementById('edit-segment-text')?.value || '').trim();
    const startTime = this.snapTimelineValue(document.getElementById('edit-segment-start-time')?.value || originalSegment.start_time || 0);
    const duration = Math.max(0.1, safeTimelineNumber(document.getElementById('edit-segment-duration')?.value, originalSegment.duration || 2.0));
    const emotion = document.getElementById('edit-segment-emotion')?.value || 'neutral';
    const regenerateAudio = document.getElementById('edit-segment-regenerate-audio')?.checked || false;

    if (!text) {
        this.showNotification('Warning', 'Segment text cannot be empty', 'warning');
        return;
    }

    const historyEntry = this.captureTimelineHistory?.('Edit timeline segment');
    try {
        let activeTrackId = originalTrackId;

        if (targetTrackId !== originalTrackId) {
            await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${originalTrackId}/segments/${originalSegmentId}/move`, {
                method: 'PUT',
                body: JSON.stringify({
                    target_track_id: targetTrackId,
                    new_start_time: startTime,
                }),
            });
            activeTrackId = targetTrackId;
        } else if (
            this.snapTimelineValue(originalSegment.start_time || 0) !== startTime
            || safeTimelineNumber(originalSegment.duration, 2.0) !== duration
        ) {
            await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${originalTrackId}/segments/${originalSegmentId}`, {
                method: 'PUT',
                body: JSON.stringify({
                    start_time: startTime,
                    duration,
                }),
            });
        }

        await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${activeTrackId}/segments/${originalSegmentId}/properties`, {
            method: 'PUT',
            body: JSON.stringify({
                text,
                duration,
                emotion_control_method: emotion === 'neutral' ? 'from_speaker' : 'from_text',
                emotion_text: emotion === 'neutral' ? null : emotion,
                audio_filename: regenerateAudio ? null : originalSegment.audio_filename,
            }),
        });

        if (regenerateAudio) {
            await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${activeTrackId}/segments/${originalSegmentId}/generate`, {
                method: 'POST',
            });
        }

        this.closeEditTimelineSegmentModal();
        await this.loadTimelineProject(this.timelineState.currentTimelineProjectId);
        this.timelineState.selectedTimelineTrackId = activeTrackId;
        this.timelineState.selectedTimelineSegmentId = originalSegmentId;
        this.renderTimelineProject();
        this.showNotification('Success', 'Segment updated', 'success');
    } catch (error) {
        this.removeTimelineHistoryEntry?.(historyEntry);
        console.error('Failed to save edited timeline segment:', error);
        this.showNotification('Error', error.message, 'error');
    }
};
