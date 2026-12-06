import { ensureTimelineState, formatTimelineVolumePercent, getTimelineSegmentMediaKind, getTimelineTrackMediaKind, safeTimelineNumber } from './timelineEditorShared.js';

IndexTTSApp.prototype.generateSelectedTimelineSegmentAudio = async function() {
    ensureTimelineState(this);
    if (!this.timelineState.currentTimelineProjectId || !this.timelineState.selectedTimelineTrackId || !this.timelineState.selectedTimelineSegmentId) {
        this.showNotification('Warning', 'Select a segment first', 'warning');
        return;
    }

    const projectId = this.timelineState.currentTimelineProjectId;
    const trackId = this.timelineState.selectedTimelineTrackId;
    const segmentId = this.timelineState.selectedTimelineSegmentId;
    const selectedTrack = this.findTimelineTrack?.(trackId);
    const selectedSegment = this.findTimelineSegment?.(trackId, segmentId);
    const selectedMediaKind = getTimelineSegmentMediaKind(selectedTrack, selectedSegment);
    if (selectedMediaKind === 'visual') {
        this.openVisualStoryboard?.();
        this.showNotification('Visual shot selected', 'Use Visual Storyboard to replace the image or change its motion.', 'info');
        return;
    }
    if (selectedMediaKind === 'title' || selectedMediaKind === 'caption') {
        this.showNotification('Text overlay selected', 'Edit its text, timing, and film styling in the selected clip panel.', 'info');
        return;
    }
    const operationId = 'timeline-selected-audio-operation';

    try {
        this.setTimelineGenerationState?.({
            projectId,
            trackId,
            segmentId,
            currentIndex: 1,
            total: 1,
            phaseLabel: 'Generating',
            message: 'Generating audio for the selected timeline segment.',
        });
        this.showOperationStatus?.(
            operationId,
            'Generating selected segment',
            'The voice model is rendering this clip now.',
            { progress: 55 },
        );
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.revealTimelineSegmentInView?.(trackId, segmentId, { behavior: 'smooth' });

        await this.apiRequest(`/timeline/${projectId}/tracks/${trackId}/segments/${segmentId}/generate`, {
            method: 'POST',
        });
        await this.loadTimelineProject(projectId);
        await this.fetchScriptCanvasSegmentQualityReport?.(trackId, segmentId, {
            projectId,
            force: true,
            silent: true,
        });
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                operationId,
                'Segment audio generated',
                'The timeline is refreshed and the fresh clip is selected.',
                { progress: 100 },
            );
        } else {
            this.showNotification('Success', 'Segment audio generated', 'success');
        }
    } catch (error) {
        console.error('Failed to generate selected segment audio:', error);
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                operationId,
                'Selected segment failed',
                error.message,
                { type: 'error', durationMs: 7000 },
            );
        } else {
            this.showNotification('Error', error.message, 'error');
        }
    } finally {
        this.setTimelineGenerationState?.(null);
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderScriptCanvasLinePreview?.();
    }
};

IndexTTSApp.prototype.generateMissingTimelineAudio = async function() {
    ensureTimelineState(this);
    if (!this.timelineState.currentTimelineProjectId || !this.timelineState.currentTimelineProject) {
        this.showNotification('Warning', 'Load a timeline project first', 'warning');
        return;
    }

    const hasScriptCanvasManagedSegments = (this.timelineState.currentTimelineProject.tracks || []).some((track) => (
        (track.segments || []).some((segment) => {
            const segmentType = String(segment?.segment_type || track?.track_type || '').toLowerCase();
            return segmentType === 'sfx'
                || segmentType === 'music'
                || Boolean(segment?.script_canvas_scene_id)
                || Boolean(segment?.script_canvas_line_id);
        })
    ));

    if (
        hasScriptCanvasManagedSegments
        && typeof this.generateScriptCanvasTimelineAudio === 'function'
    ) {
        return this.generateScriptCanvasTimelineAudio();
    }

    const missingSegments = [];
    (this.timelineState.currentTimelineProject.tracks || []).forEach((track) => {
        (track.segments || []).forEach((segment) => {
            if (!['visual', 'title', 'caption'].includes(getTimelineSegmentMediaKind(track, segment)) && !segment.audio_filename) {
                missingSegments.push({
                    trackId: track.track_id,
                    segmentId: segment.segment_id,
                    startTime: safeTimelineNumber(segment.start_time, 0),
                });
            }
        });
    });

    if (!missingSegments.length) {
        this.showNotification('Success', 'All segments already have audio', 'success');
        return;
    }

    missingSegments.sort((left, right) => left.startTime - right.startTime);
    const operationId = 'timeline-missing-audio-operation';

    try {
        for (const [index, segment] of missingSegments.entries()) {
            this.timelineState.selectedTimelineTrackId = segment.trackId;
            this.timelineState.selectedTimelineSegmentId = segment.segmentId;
            this.setTimelineGenerationState?.({
                projectId: this.timelineState.currentTimelineProjectId,
                trackId: segment.trackId,
                segmentId: segment.segmentId,
                currentIndex: index + 1,
                total: missingSegments.length,
                phaseLabel: 'Generating',
            });
            this.showOperationStatus?.(
                operationId,
                'Generating missing timeline audio',
                `Rendering clip ${index + 1} of ${missingSegments.length}.`,
                { progress: Math.round(((index + 1) / missingSegments.length) * 92) },
            );
            this.renderTimelineProject?.();
            this.renderScriptCanvasTimelineSummary?.();
            this.revealTimelineSegmentInView?.(segment.trackId, segment.segmentId, {
                behavior: index === 0 ? 'smooth' : 'auto',
            });

            const response = await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${segment.trackId}/segments/${segment.segmentId}/generate`, {
                method: 'POST',
            });
            if (response?.segment) {
                this.replaceTimelineSegmentInCurrentProject?.(segment.trackId, segment.segmentId, response.segment);
                await this.fetchScriptCanvasSegmentQualityReport?.(segment.trackId, segment.segmentId, {
                    projectId: this.timelineState.currentTimelineProjectId,
                    force: true,
                    silent: true,
                });
                this.renderTimelineProject?.();
                this.renderScriptCanvasTimelineSummary?.();
            }
        }

        await this.loadTimelineProject(this.timelineState.currentTimelineProjectId);
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                operationId,
                'Timeline audio generated',
                `Generated audio for ${missingSegments.length} segment${missingSegments.length === 1 ? '' : 's'}.`,
                { progress: 100 },
            );
        } else {
            this.showNotification('Success', `Generated audio for ${missingSegments.length} segment${missingSegments.length === 1 ? '' : 's'}`, 'success');
        }
    } catch (error) {
        console.error('Failed to generate missing timeline audio:', error);
        if (this.finishOperationStatus) {
            this.finishOperationStatus(
                operationId,
                'Missing audio failed',
                error.message,
                { type: 'error', durationMs: 7000 },
            );
        } else {
            this.showNotification('Error', error.message, 'error');
        }
    } finally {
        this.setTimelineGenerationState?.(null);
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderScriptCanvasLinePreview?.();
    }
};
