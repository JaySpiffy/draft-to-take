import './timelineExport.js';
import './timelineExportPackage.js';
import './timelinePlayback.js';
import './timelineProjects.js';
import './timelineSegmentInteractions.js';
import './timelineEditorProjectUi.js';
import './timelineEditorTiming.js';
import './timelineEditorRenderer.js';
import './timelineEditorWaveforms.js';
import './timelineEditorSelectedSegment.js';
import './timelineHistory.js';
import './timelineVisuals.js?v=2026-12-06-quality-polish-216';
import './timelineTextOverlays.js?v=2026-12-06-quality-polish-216';
import './timelineEditorActions.js?v=2026-12-06-quality-polish-216';

IndexTTSApp.prototype.setupTimelineEditorEvents = function() {
    const bindClick = (id, handler) => {
        const element = document.getElementById(id);
        if (element) {
            element.addEventListener('click', handler);
        }
    };

    bindClick('timeline-import-conversation-btn', () => this.importSelectedConversationToTimeline());
    bindClick('timeline-create-blank-btn', () => this.createBlankTimelineProject());
    bindClick('timeline-refresh-projects-btn', () => this.loadTimelineProjects());
    bindClick('timeline-load-project-btn', () => this.loadSelectedTimelineProject());
    bindClick('timeline-delete-project-btn', () => this.deleteSelectedTimelineProject());
    bindClick('timeline-add-track-btn', () => this.addTimelineTrack());
    bindClick('timeline-inline-add-segment-btn', () => this.createInlineTimelineSegment());
    bindClick('timeline-inline-add-track-segment-btn', () => this.createInlineTimelineSegment({ createTrackFirst: true }));
    bindClick('timeline-add-segment-btn', () => this.openCreateTimelineSegmentModal());
    bindClick('timeline-generate-selected-btn', () => this.generateSelectedTimelineSegmentAudio());
    bindClick('timeline-generate-missing-btn', () => this.generateMissingTimelineAudio());
    bindClick('timeline-export-btn', () => this.exportCurrentTimeline());
    bindClick('timeline-export-package-btn', () => this.openTimelineExportPackageModal());
    bindClick('timeline-play-export-btn', () => this.playTimelineExport());
    bindClick('timeline-download-export-btn', () => this.downloadTimelineExport());
    bindClick('timeline-popout-btn', () => this.openTimelinePopoutWindow());

    bindClick('close-line-editor', () => this.closeCreateTimelineSegmentModal());
    bindClick('cancel-line-editor', () => this.closeCreateTimelineSegmentModal());
    bindClick('create-line-segment', () => this.createTimelineSegment());

    bindClick('close-edit-segment-modal', () => this.closeEditTimelineSegmentModal());
    bindClick('cancel-edit-segment-btn', () => this.closeEditTimelineSegmentModal());
    bindClick('save-edit-segment-btn', () => this.saveEditedTimelineSegment());

    const duckAmountInput = document.getElementById('timeline-duck-amount');
    const duckFadeInput = document.getElementById('timeline-duck-fade-ms');
    const targetLevelInput = document.getElementById('timeline-target-level-dbfs');
    const peakLimitInput = document.getElementById('timeline-peak-limit-dbfs');
    const fadeInInput = document.getElementById('timeline-fade-in-ms');
    const fadeOutInput = document.getElementById('timeline-fade-out-ms');
    const outputFormatInput = document.getElementById('timeline-output-format');
    const timelineTrackSpeaker = document.getElementById('timeline-track-speaker');
    const timelineTrackType = document.getElementById('timeline-track-type');
    const timelineInlineSegmentTrack = document.getElementById('timeline-inline-segment-track');
    const timelineInlineAutoplace = document.getElementById('timeline-inline-segment-autoplace');
    const refreshDuckingSummary = () => this.updateTimelineDuckingLabels();
    duckAmountInput?.addEventListener('input', refreshDuckingSummary);
    duckFadeInput?.addEventListener('input', refreshDuckingSummary);
    targetLevelInput?.addEventListener('input', refreshDuckingSummary);
    peakLimitInput?.addEventListener('input', refreshDuckingSummary);
    fadeInInput?.addEventListener('input', refreshDuckingSummary);
    fadeOutInput?.addEventListener('input', refreshDuckingSummary);
    outputFormatInput?.addEventListener('change', refreshDuckingSummary);
    timelineTrackSpeaker?.addEventListener('change', () => this.maybeSuggestTimelineTrackName());
    timelineTrackType?.addEventListener('change', () => {
        if (timelineTrackSpeaker) {
            const mediaType = timelineTrackType.value || 'dialogue';
            timelineTrackSpeaker.disabled = mediaType !== 'dialogue';
            if (mediaType !== 'dialogue') {
                timelineTrackSpeaker.value = '';
            }
        }
        this.maybeSuggestTimelineTrackName();
    });
    timelineInlineSegmentTrack?.addEventListener('change', () => this.updateTimelineStandaloneBuilder());
    timelineInlineAutoplace?.addEventListener('change', () => this.updateTimelineStandaloneBuilder());

    this.renderTimelineSpeakerOptions();
    this.renderTimelineProjectOptions();
    this.renderTimelineProject();
    this.updateTimelineDuckingLabels();
    this.setupTimelineExportPackageEvents?.();
    this.setupVisualStoryboardEvents?.();
};
