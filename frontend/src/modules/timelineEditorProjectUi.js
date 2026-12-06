import { escapeTimelineHtml, safeTimelineNumber } from './timelineEditorShared.js';

IndexTTSApp.prototype.renderTimelineSpeakerOptions = function() {
    const select = document.getElementById('timeline-track-speaker');
    if (!select) {
        return;
    }

    const currentValue = select.value;
    select.innerHTML = '<option value="">Select a speaker...</option>';

    this.voiceLibraryState.speakers.forEach((speaker) => {
        const option = document.createElement('option');
        option.value = speaker.filename;
        option.textContent = speaker.name || speaker.filename;
        select.appendChild(option);
    });

    if (currentValue) {
        select.value = currentValue;
    }

    this.maybeSuggestTimelineTrackName();
};

IndexTTSApp.prototype.getTimelineSpeakerDisplayName = function(speakerFilename) {
    if (!speakerFilename) {
        return '';
    }

    const speaker = (this.voiceLibraryState.speakers || []).find((item) => item.filename === speakerFilename);
    return speaker?.name || String(speakerFilename).replace(/\.(wav|mp3)$/i, '');
};

IndexTTSApp.prototype.buildSuggestedTimelineTrackName = function(speakerFilename, trackType = 'dialogue') {
    if (trackType === 'sfx') {
        return this.buildUniqueTimelineTrackName('SFX');
    }
    if (trackType === 'music') {
        return this.buildUniqueTimelineTrackName('Music');
    }
    if (trackType === 'ambience') {
        return this.buildUniqueTimelineTrackName('Ambience');
    }
    if (trackType === 'visual') {
        return this.buildUniqueTimelineTrackName('Visual Shots');
    }
    if (trackType === 'title') {
        return this.buildUniqueTimelineTrackName('Titles');
    }
    if (trackType === 'caption') {
        return this.buildUniqueTimelineTrackName('Captions');
    }
    const baseName = this.getTimelineSpeakerDisplayName(speakerFilename);
    if (!baseName) {
        return '';
    }

    return this.buildUniqueTimelineTrackName(baseName);
};

IndexTTSApp.prototype.buildUniqueTimelineTrackName = function(baseName) {
    const existingNames = new Set(
        (this.timelineState.currentTimelineProject?.tracks || []).map((track) => String(track.track_name || '').trim().toLowerCase()).filter(Boolean)
    );

    if (!existingNames.has(baseName.trim().toLowerCase())) {
        return baseName;
    }

    let suffix = 2;
    while (existingNames.has(`${baseName} ${suffix}`.trim().toLowerCase())) {
        suffix += 1;
    }

    return `${baseName} ${suffix}`;
};

IndexTTSApp.prototype.maybeSuggestTimelineTrackName = function() {
    const trackNameInput = document.getElementById('timeline-track-name');
    const trackSpeakerSelect = document.getElementById('timeline-track-speaker');
    const trackTypeSelect = document.getElementById('timeline-track-type');
    if (!trackNameInput || !trackSpeakerSelect) {
        return;
    }

    const suggestion = this.buildSuggestedTimelineTrackName(trackSpeakerSelect.value, trackTypeSelect?.value || 'dialogue');
    const currentValue = (trackNameInput.value || '').trim();
    const previousSuggestion = trackNameInput.dataset.suggestedName || '';

    if (!currentValue || currentValue === previousSuggestion) {
        trackNameInput.value = suggestion;
        trackNameInput.dataset.suggestedName = suggestion;
    }
};

IndexTTSApp.prototype.renderTimelineProjectOptions = function() {
    const select = document.getElementById('timeline-project-select');
    if (!select) {
        return;
    }

    const selectedId = this.timelineState.currentTimelineProjectId || select.value;
    select.innerHTML = '<option value="">Select a timeline project...</option>';

    this.timelineState.timelineProjects.forEach((project) => {
        const option = document.createElement('option');
        option.value = project.project_id;
        option.textContent = `${project.project_name} (${project.track_count} tracks, ${project.segment_count} segments)`;
        select.appendChild(option);
    });

    if (selectedId) {
        select.value = selectedId;
    }

    this.updateTimelineStandaloneBuilder();
};

IndexTTSApp.prototype.syncCurrentTimelineProjectListEntry = function() {
    if (!this.timelineState.currentTimelineProjectId || !this.timelineState.currentTimelineProject) {
        return;
    }

    const trackCount = this.timelineState.currentTimelineProject.tracks?.length || 0;
    const segmentCount = (this.timelineState.currentTimelineProject.tracks || []).reduce(
        (total, track) => total + (track.segments?.length || 0),
        0
    );

    const currentEntry = {
        project_id: this.timelineState.currentTimelineProjectId,
        project_name: this.timelineState.currentTimelineProject.project_name || this.timelineState.currentTimelineProjectId,
        track_count: trackCount,
        segment_count: segmentCount,
        total_duration: this.timelineState.currentTimelineProject.total_duration || 0,
        updated_at: this.timelineState.currentTimelineProject.updated_at || new Date().toISOString(),
    };

    const existingIndex = (this.timelineState.timelineProjects || []).findIndex(
        (project) => project.project_id === this.timelineState.currentTimelineProjectId
    );

    if (existingIndex >= 0) {
        this.timelineState.timelineProjects[existingIndex] = {
            ...this.timelineState.timelineProjects[existingIndex],
            ...currentEntry,
        };
    } else {
        this.timelineState.timelineProjects = [currentEntry, ...(this.timelineState.timelineProjects || [])];
    }
};

IndexTTSApp.prototype.getTimelineRecommendedStartTime = function(trackId) {
    const selectedTrack = this.findTimelineTrack(trackId);
    if (!selectedTrack) {
        return this.ceilTimelineValue(this.timelineState.currentTimelineProject?.total_duration || 0);
    }

    const trackEnd = (selectedTrack.segments || []).reduce((latestEnd, segment) => {
        const segmentEnd = safeTimelineNumber(segment.start_time, 0) + safeTimelineNumber(segment.duration, 0);
        return Math.max(latestEnd, segmentEnd);
    }, 0);

    return this.ceilTimelineValue(trackEnd);
};

IndexTTSApp.prototype.getTimelineSpeakerOptionsHtml = function(selectedSpeaker = '') {
    const options = ['<option value="">Select a speaker...</option>'];

    (this.voiceLibraryState.speakers || []).forEach((speaker) => {
        const filename = speaker.filename || '';
        const selected = filename === selectedSpeaker ? ' selected' : '';
        options.push(
            `<option value="${escapeTimelineHtml(filename)}"${selected}>${escapeTimelineHtml(speaker.name || filename)}</option>`
        );
    });

    return options.join('');
};

IndexTTSApp.prototype.maybeSuggestTimelineEditorTrackName = function() {
    const nameInput = document.getElementById('timeline-editor-track-name');
    const speakerSelect = document.getElementById('timeline-editor-track-speaker');
    if (!nameInput || !speakerSelect) {
        return;
    }

    const suggestion = this.buildSuggestedTimelineTrackName(speakerSelect.value);
    const currentValue = (nameInput.value || '').trim();
    const previousSuggestion = nameInput.dataset.suggestedName || '';

    if (!currentValue || currentValue === previousSuggestion) {
        nameInput.value = suggestion;
        nameInput.dataset.suggestedName = suggestion;
    }
};

IndexTTSApp.prototype.focusTimelineEditorTrackCreator = function(options = {}) {
    const speakerSelect = document.getElementById('timeline-editor-track-speaker');
    const nameInput = document.getElementById('timeline-editor-track-name');
    const toolbar = document.getElementById('timeline-editor-toolbar');

    if (options.speakerFilename && speakerSelect) {
        speakerSelect.value = options.speakerFilename;
    }

    this.maybeSuggestTimelineEditorTrackName();

    toolbar?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (nameInput) {
        nameInput.focus();
        nameInput.select();
    }
};

IndexTTSApp.prototype.createTimelineTrackFromEditor = async function() {
    try {
        const track = await this.createTimelineTrackInternal({
            trackName: document.getElementById('timeline-editor-track-name')?.value || '',
            speakerFilename: document.getElementById('timeline-editor-track-speaker')?.value || '',
        });
        this.showNotification('Success', `Added track ${track.track_name}`, 'success');
        this.focusTimelineEditorTrackCreator();
    } catch (error) {
        console.error('Failed to add timeline track from editor:', error);
        this.showNotification('Error', error.message, 'error');
    }
};
