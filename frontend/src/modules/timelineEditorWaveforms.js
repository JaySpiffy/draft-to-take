IndexTTSApp.prototype.getTimelineWaveformCacheKey = function(trackId, segmentId) {
    return `${this.timelineState.currentTimelineProjectId || 'timeline'}:${trackId || 'track'}:${segmentId || 'segment'}`;
};

IndexTTSApp.prototype.loadTimelineSegmentWaveform = async function(trackId, segmentId, options = {}) {
    if (!this.timelineState.currentTimelineProjectId || !trackId || !segmentId) {
        return;
    }

    const cacheKey = this.getTimelineWaveformCacheKey(trackId, segmentId);
    const existing = this.timelineState.timelineWaveformCache?.[cacheKey];
    if (existing?.loading && !options.force) {
        return;
    }

    this.timelineState.timelineWaveformCache = this.timelineState.timelineWaveformCache || {};
    this.timelineState.timelineWaveformCache[cacheKey] = { loading: true };

    try {
        const waveform = await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${trackId}/segments/${segmentId}/waveform?bars=72`, {
            suppressErrorNotification: true,
        });
        this.timelineState.timelineWaveformCache[cacheKey] = waveform;
    } catch (error) {
        this.timelineState.timelineWaveformCache[cacheKey] = {
            error: error.message || 'Waveform preview unavailable',
        };
    }

    if (this.timelineState.selectedTimelineTrackId === trackId && this.timelineState.selectedTimelineSegmentId === segmentId) {
        this.renderTimelineSelectedSegmentPanel();
    }
};
