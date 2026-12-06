export function escapeTimelineHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function safeTimelineNumber(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

export function buildCompleteTimelineTrackTimingPayload(track, timingUpdates = []) {
    const segments = Array.isArray(track?.segments) ? track.segments : [];
    if (!segments.length) {
        return [];
    }

    const startTimesById = new Map(
        (Array.isArray(timingUpdates) ? timingUpdates : [])
            .filter((item) => String(item?.segment_id || '').trim())
            .map((item) => [
                String(item.segment_id).trim(),
                Math.max(0, safeTimelineNumber(item.start_time, 0)),
            ]),
    );

    return segments.map((segment) => ({
        segment_id: String(segment.segment_id || '').trim(),
        start_time: startTimesById.has(String(segment.segment_id || '').trim())
            ? startTimesById.get(String(segment.segment_id || '').trim())
            : Math.max(0, safeTimelineNumber(segment.start_time, 0)),
    }));
}

export const TIMELINE_STATE_DEFAULTS = {
    timelineProjects: [],
    currentTimelineProjectId: null,
    currentTimelineProject: null,
    selectedTimelineTrackId: null,
    selectedTimelineSegmentId: null,
    timelineDragState: null,
    currentTimelineExportFilename: null,
    timelineExportDirty: true,
    timelineWaveformCache: {},
    timelineTrackUiState: {},
    timelinePlaybackAudio: null,
    timelinePlaybackProjectId: null,
    timelinePlaybackCurrentTime: 0,
    timelinePlaybackDuration: 0,
    timelinePlaybackIsPlaying: false,
    timelinePlaybackAnimationFrame: null,
    timelinePlaybackExportStamp: 0,
    timelinePlaybackActiveSegmentIds: new Set(),
    timelinePlaybackLastStatusText: '',
    timelineGenerationState: null,
    currentTimelineExportStamp: 0,
    currentTimelineExportLeadingTrimMs: 0,
    currentTimelineExportTrailingTrimMs: 0,
    timelinePixelsPerSecond: 140,
    timelineUndoStack: [],
    timelineRedoStack: [],
    timelineHistoryBusy: false,
    timelineHistoryProjectId: '',
    timelineTakeComparisonSelections: {},
    timelineEngineComparisonState: null,
    visualAssets: [],
    selectedVisualAssetId: '',
    visualStoryboardBusy: false,
    visualStoryboardAnimationBusy: false,
    visualStoryboardStatus: '',
    currentTimelineVideoFilename: '',
};

const TIMELINE_STATE_KEYS = Object.keys(TIMELINE_STATE_DEFAULTS);

function cloneTimelineStateDefault(value) {
    if (Array.isArray(value)) {
        return [];
    }
    if (value instanceof Set) {
        return new Set();
    }
    if (value && typeof value === 'object') {
        return { ...value };
    }
    return value;
}

export function ensureTimelineState(app) {
    if (!app) {
        return {};
    }
    if (!app.timelineState || typeof app.timelineState !== 'object') {
        app.timelineState = {};
    }
    TIMELINE_STATE_KEYS.forEach((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(app, key);
        const hasOwnDataValue = descriptor
            && !descriptor.get
            && Object.prototype.hasOwnProperty.call(app, key)
            && typeof app[key] !== 'undefined';
        if (typeof app.timelineState[key] === 'undefined') {
            app.timelineState[key] = hasOwnDataValue
                ? app[key]
                : cloneTimelineStateDefault(TIMELINE_STATE_DEFAULTS[key]);
        }
        if (descriptor?.get && descriptor?.set) {
            return;
        }
        Object.defineProperty(app, key, {
            configurable: true,
            enumerable: true,
            get() {
                return this.timelineState?.[key];
            },
            set(value) {
                if (!this.timelineState || typeof this.timelineState !== 'object') {
                    this.timelineState = {};
                }
                this.timelineState[key] = value;
            },
        });
    });
    return app.timelineState;
}

if (typeof IndexTTSApp !== 'undefined' && typeof IndexTTSApp.prototype.ensureTimelineState !== 'function') {
    IndexTTSApp.prototype.ensureTimelineState = function() {
        return ensureTimelineState(this);
    };
}

export const TIMELINE_EMOTION_VECTOR_MAX_SUM = 1.5;
export const TIMELINE_EMOTION_VECTOR_MAX_VALUE = 0.5;
export const TIMELINE_EMOTION_VECTOR_CONTROLS = [
    { key: 'happy', label: 'Joy', index: 0 },
    { key: 'angry', label: 'Anger', index: 1 },
    { key: 'sad', label: 'Sadness', index: 2 },
    { key: 'afraid', label: 'Fear', index: 3 },
    { key: 'disgusted', label: 'Disgust', index: 4 },
    { key: 'melancholic', label: 'Low Mood', index: 5 },
    { key: 'surprised', label: 'Surprise', index: 6 },
    { key: 'calm', label: 'Calm', index: 7 },
];

export function clampTimelineEmotionVectorValue(value) {
    const numericValue = safeTimelineNumber(value, 0);
    return Math.max(0, Math.min(TIMELINE_EMOTION_VECTOR_MAX_VALUE, numericValue));
}

export function formatTimelineEmotionVectorValue(value) {
    return clampTimelineEmotionVectorValue(value)
        .toFixed(2)
        .replace(/\.?0+$/, '');
}

export function getTimelineEmotionVectorSum(values = []) {
    return Array.from({ length: 8 }, (_, index) => Math.abs(safeTimelineNumber(values[index], 0)))
        .reduce((total, value) => total + value, 0);
}

export function isTimelineEmotionVectorSumValid(values = []) {
    return getTimelineEmotionVectorSum(values) <= TIMELINE_EMOTION_VECTOR_MAX_SUM + Number.EPSILON;
}

export function getTimelineEmotionVectorBudgetForIndex(values = [], activeIndex = 0) {
    const index = Number(activeIndex);
    if (!Number.isInteger(index) || index < 0 || index >= 8) {
        return 0;
    }

    const otherTotal = Array.from({ length: 8 }, (_, vectorIndex) => (
        vectorIndex === index ? 0 : Math.abs(clampTimelineEmotionVectorValue(values[vectorIndex]))
    )).reduce((total, value) => total + value, 0);

    const available = Math.max(
        0,
        Math.min(TIMELINE_EMOTION_VECTOR_MAX_VALUE, TIMELINE_EMOTION_VECTOR_MAX_SUM - otherTotal),
    );
    return Math.round(available * 100) / 100;
}

export function clampTimelineEmotionVectorValueForBudget(values = [], activeIndex = 0, nextValue = 0) {
    const availableBudget = getTimelineEmotionVectorBudgetForIndex(values, activeIndex);
    return Math.min(clampTimelineEmotionVectorValue(nextValue), availableBudget);
}

export function normalizeTimelineEmotionVector(values = []) {
    const vector = Array.from({ length: 8 }, (_, index) => clampTimelineEmotionVectorValue(values[index]));
    const absoluteSum = vector.reduce((total, value) => total + Math.abs(value), 0);
    if (absoluteSum > TIMELINE_EMOTION_VECTOR_MAX_SUM) {
        return vector.map((value) => (value / absoluteSum) * TIMELINE_EMOTION_VECTOR_MAX_SUM);
    }
    return vector;
}

export function formatTimelineVolumePercent(volume) {
    return `${Math.round(safeTimelineNumber(volume, 1) * 100)}%`;
}

export function formatTimelineSeconds(value, digits = 2) {
    const numeric = safeTimelineNumber(value, 0);
    return numeric.toFixed(digits).replace(/\.?0+$/, '');
}

export function buildTimelineSegmentMeta(startTime, duration, emotionLabel = '') {
    const parts = [
        `${formatTimelineSeconds(startTime)}s`,
        `${formatTimelineSeconds(duration)}s`,
    ];
    if (emotionLabel) {
        parts.push(String(emotionLabel));
    }
    return parts.join(' | ');
}

export function getTimelineSegmentMediaKind(track = null, segment = null) {
    const segmentType = String(segment?.segment_type || '').toLowerCase();
    const trackType = String(track?.track_type || '').toLowerCase();
    const assetCategory = String(segment?.asset_category || '').toLowerCase();
    const markerKind = String(segment?.script_canvas_marker_kind || '').toLowerCase();
    const trackName = String(track?.track_name || '').toLowerCase();

    if (segmentType === 'title' || trackType === 'title') {
        return 'title';
    }
    if (segmentType === 'caption' || trackType === 'caption') {
        return 'caption';
    }

    if (segmentType === 'visual' || trackType === 'visual' || segment?.visual_filename) {
        return 'visual';
    }

    if (segmentType === 'music' || trackType === 'music' || assetCategory === 'music') {
        return 'music';
    }
    if (
        segmentType === 'ambience'
        || trackType === 'ambience'
        || assetCategory === 'ambience'
        || markerKind === 'ambience'
        || markerKind === 'ambient'
        || markerKind === 'background'
        || markerKind === 'bg'
        || trackName.includes('ambience')
        || trackName.includes('ambient')
        || trackName.includes('background')
    ) {
        return 'ambience';
    }
    if (segmentType === 'sfx' || trackType === 'sfx' || assetCategory === 'sfx') {
        return 'sfx';
    }
    return 'dialogue';
}

export function getTimelineTrackMediaKind(track = null) {
    const firstSegment = Array.isArray(track?.segments) ? track.segments[0] : null;
    return getTimelineSegmentMediaKind(track, firstSegment);
}

export function getTimelineTrackDisplayOrder(track = null) {
    const kind = getTimelineTrackMediaKind(track);
    if (kind === 'title') {
        return -20;
    }
    if (kind === 'caption') {
        return -19;
    }
    if (kind === 'visual') {
        return -10;
    }
    if (kind === 'ambience') {
        return 10;
    }
    if (kind === 'music') {
        return 11;
    }
    if (kind === 'sfx') {
        return 12;
    }
    return 0;
}

export function sortTimelineTracksForDisplay(tracks = []) {
    return [...(Array.isArray(tracks) ? tracks : [])];
}

export function getTimelineSegmentMediaLabel(kind = 'dialogue') {
    const normalizedKind = String(kind || 'dialogue').toLowerCase();
    if (normalizedKind === 'title') {
        return 'Title';
    }
    if (normalizedKind === 'caption') {
        return 'Caption';
    }
    if (normalizedKind === 'visual') {
        return 'Visual';
    }
    if (normalizedKind === 'ambience') {
        return 'Ambience';
    }
    if (normalizedKind === 'music') {
        return 'Music';
    }
    if (normalizedKind === 'sfx') {
        return 'SFX';
    }
    return 'Dialogue';
}

export function getTimelineSegmentSelectedTitle(kind = 'dialogue') {
    const normalizedKind = String(kind || 'dialogue').toLowerCase();
    if (normalizedKind === 'title') {
        return 'Selected title';
    }
    if (normalizedKind === 'caption') {
        return 'Selected caption';
    }
    if (normalizedKind === 'visual') {
        return 'Selected visual shot';
    }
    if (normalizedKind === 'ambience') {
        return 'Selected ambience bed';
    }
    if (normalizedKind === 'music') {
        return 'Selected music bed';
    }
    if (normalizedKind === 'sfx') {
        return 'Selected SFX cue';
    }
    return 'Selected line';
}

export function getTimelineSegmentTextLabel(kind = 'dialogue') {
    const normalizedKind = String(kind || 'dialogue').toLowerCase();
    if (normalizedKind === 'title') {
        return 'Title text';
    }
    if (normalizedKind === 'caption') {
        return 'Caption text';
    }
    if (normalizedKind === 'visual') {
        return 'Shot description';
    }
    if (normalizedKind === 'ambience') {
        return 'Ambience prompt';
    }
    if (normalizedKind === 'music') {
        return 'Music prompt';
    }
    if (normalizedKind === 'sfx') {
        return 'SFX prompt';
    }
    return 'Line text';
}

export function getTimelineSegmentActionNoun(kind = 'dialogue') {
    const normalizedKind = String(kind || 'dialogue').toLowerCase();
    if (normalizedKind === 'title') {
        return 'Title';
    }
    if (normalizedKind === 'caption') {
        return 'Caption';
    }
    if (normalizedKind === 'visual') {
        return 'Shot';
    }
    if (normalizedKind === 'ambience' || normalizedKind === 'music') {
        return 'Bed';
    }
    if (normalizedKind === 'sfx') {
        return 'Cue';
    }
    return 'Line';
}

export function buildTimelineWaveformBars(peaks) {
    if (!Array.isArray(peaks) || !peaks.length) {
        return `
            <div class="timeline-waveform-empty">
                <i class="fas fa-wave-square"></i>
                <span>No waveform preview yet.</span>
            </div>
        `;
    }

    return peaks.map((peak) => {
        const clamped = Math.max(0.04, Math.min(1, safeTimelineNumber(peak, 0)));
        return `<span class="timeline-waveform-bar" style="height:${Math.round(clamped * 100)}%"></span>`;
    }).join('');
}
