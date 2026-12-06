export function safeScriptCanvasNumber(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

export const SCRIPT_CANVAS_EMOTION_VECTOR_MAX_SUM = 1.5;
export const SCRIPT_CANVAS_EMOTION_VECTOR_MAX_VALUE = 0.5;
export const SCRIPT_CANVAS_EMOTION_KEYS = ['happy', 'angry', 'sad', 'afraid', 'disgusted', 'melancholic', 'surprised', 'calm'];
export const SCRIPT_CANVAS_EMOTION_VECTOR_CONTROLS = [
    { key: 'happy', label: 'Joy', index: 0 },
    { key: 'angry', label: 'Anger', index: 1 },
    { key: 'sad', label: 'Sadness', index: 2 },
    { key: 'afraid', label: 'Fear', index: 3 },
    { key: 'disgusted', label: 'Disgust', index: 4 },
    { key: 'melancholic', label: 'Low Mood', index: 5 },
    { key: 'surprised', label: 'Surprise', index: 6 },
    { key: 'calm', label: 'Calm', index: 7 },
];
export const SCRIPT_CANVAS_AUTO_DETECTED_EMOTION_WEIGHT = 0.45;
export const SCRIPT_CANVAS_PACING_TARGET_WORDS = 14;
export const SCRIPT_CANVAS_PACING_MAX_WORDS = 18;
export const SCRIPT_CANVAS_MIN_SCENE_LINE_COUNT = 4;
export const SCRIPT_CANVAS_MAX_SCENE_LINE_COUNT = 18;
export const SCRIPT_CANVAS_TARGET_SECONDS_PER_LINE = 4.2;
export const SCRIPT_CANVAS_SOUND_MARKER_MAX_DURATION = 12;
export const SCRIPT_CANVAS_AMBIENCE_MARKER_MAX_DURATION = 300;
const SCRIPT_CANVAS_STATE_BACKING_KEY = '__draftToTakeScriptCanvasState';
export const SCRIPT_CANVAS_STATE_KEYS = [
    'parsedScript',
    'conversationScript',
    'pendingScriptCanvasTimelineSync',
    'scriptCanvasAbortController',
    'scriptCanvasAudioQualityReports',
    'scriptCanvasAutoDetectedEmotionWeightDefault',
    'scriptCanvasBookImportEventsBound',
    'scriptCanvasBookImportState',
    'scriptCanvasBrief',
    'scriptCanvasBriefQuestion',
    'scriptCanvasBusy',
    'scriptCanvasBusyActivity',
    'scriptCanvasCastFilter',
    'scriptCanvasChapters',
    'scriptCanvasChatMessages',
    'scriptCanvasCollapsedPanel',
    'scriptCanvasCornerMenuOpen',
    'scriptCanvasCreativeMode',
    'scriptCanvasEpisodeOutline',
    'scriptCanvasEpisodeTargets',
    'scriptCanvasGenerationPreset',
    'scriptCanvasImportVoicePrompt',
    'scriptCanvasLastSubmittedPrompt',
    'scriptCanvasLinePreviewVisibleLimit',
    'scriptCanvasPendingRewrite',
    'scriptCanvasPendingSfxPass',
    'scriptCanvasPendingVoiceAssignmentLabel',
    'scriptCanvasProposedCharacterProfiles',
    'scriptCanvasResizeState',
    'scriptCanvasSelectedCast',
    'scriptCanvasSelectedEditorDock',
    'scriptCanvasSettingsModalOpen',
    'scriptCanvasSourceEditorHeight',
    'scriptCanvasSourceEditorResizeState',
    'scriptCanvasSplit',
    'scriptCanvasTakeFilter',
    'scriptCanvasTimelineExpanded',
    'scriptCanvasTimelineGapSeconds',
    'scriptCanvasTimelineHeight',
    'scriptCanvasTimelineResizeState',
    'scriptCanvasTimelineSyncInFlight',
    'scriptCanvasTimelineSyncNoticeKey',
    'scriptCanvasTimelineSyncTimer',
    'scriptCanvasVoiceAssignmentAttributeFilters',
    'scriptCanvasVoiceAssignmentFilter',
    'scriptCanvasVoiceAssignmentModalOpen',
    'scriptCanvasVoiceAssignmentRole',
    'scriptCanvasVoiceAssignments',
    'scriptCanvasVoiceAssignmentSearch',
    'scriptCanvasVoiceAssignmentSort',
    'scriptCanvasVoiceAssignmentView',
    'scriptCanvasVoiceAssignmentVisibleLimit',
    'scriptCanvasVoiceBrowserLibraryRequested',
    'selectedScriptCanvasChapterId',
    'selectedScriptCanvasSceneId',
];

const getScriptCanvasLocalStorageItem = (key, fallback = null) => {
    try {
        return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : fallback;
    } catch {
        return fallback;
    }
};

function readScriptCanvasVoiceAssignmentAttributeFilters() {
    try {
        return JSON.parse(getScriptCanvasLocalStorageItem('draftToTakeScriptCanvasVoiceAssignmentAttributeFilters', '{}') || '{}');
    } catch {
        return {};
    }
}

export function createScriptCanvasStateDefaults() {
    const savedVoiceAssignmentView = getScriptCanvasLocalStorageItem('draftToTakeScriptCanvasVoiceAssignmentView');
    const savedScriptCanvasSplitRaw = getScriptCanvasLocalStorageItem('indexttsScriptCanvasSplit');
    const savedScriptCanvasSplit = savedScriptCanvasSplitRaw === null ? Number.NaN : Number(savedScriptCanvasSplitRaw);
    const savedScriptCanvasCollapsedPanel = getScriptCanvasLocalStorageItem('indexttsScriptCanvasCollapsedPanel');
    const savedScriptCanvasTimelineHeightRaw = getScriptCanvasLocalStorageItem('indexttsScriptCanvasTimelineHeight');
    const savedScriptCanvasTimelineHeight = savedScriptCanvasTimelineHeightRaw === null ? Number.NaN : Number(savedScriptCanvasTimelineHeightRaw);
    const savedScriptCanvasTimelineGapRaw = getScriptCanvasLocalStorageItem('indexttsScriptCanvasTimelineGapSeconds');
    const savedScriptCanvasTimelineGap = savedScriptCanvasTimelineGapRaw === null ? Number.NaN : Number(savedScriptCanvasTimelineGapRaw);
    const savedScriptCanvasSelectedEditorDock = getScriptCanvasLocalStorageItem('indexttsScriptCanvasSelectedEditorDock');
    const savedScriptCanvasSourceEditorHeightRaw = getScriptCanvasLocalStorageItem('indexttsScriptCanvasSourceEditorHeight');
    const savedScriptCanvasSourceEditorHeight = savedScriptCanvasSourceEditorHeightRaw === null ? Number.NaN : Number(savedScriptCanvasSourceEditorHeightRaw);

    return {
        parsedScript: null,
        conversationScript: [],
        pendingScriptCanvasTimelineSync: null,
        scriptCanvasAbortController: null,
        scriptCanvasAudioQualityReports: new Map(),
        scriptCanvasAutoDetectedEmotionWeightDefault: SCRIPT_CANVAS_AUTO_DETECTED_EMOTION_WEIGHT,
        scriptCanvasBookImportEventsBound: false,
        scriptCanvasBookImportState: {},
        scriptCanvasBrief: {},
        scriptCanvasBriefQuestion: null,
        scriptCanvasBusy: false,
        scriptCanvasBusyActivity: '',
        scriptCanvasCastFilter: 'all',
        scriptCanvasChapters: [],
        scriptCanvasChatMessages: [],
        scriptCanvasCollapsedPanel: ['chat', 'editor'].includes(savedScriptCanvasCollapsedPanel)
            ? savedScriptCanvasCollapsedPanel
            : '',
        scriptCanvasCornerMenuOpen: false,
        scriptCanvasCreativeMode: getScriptCanvasLocalStorageItem('draftToTakeScriptCanvasCreativeMode') || 'script',
        scriptCanvasEpisodeOutline: null,
        scriptCanvasEpisodeTargets: {},
        scriptCanvasGenerationPreset: getScriptCanvasLocalStorageItem('indexttsScriptCanvasGenerationPreset') || 'balanced',
        scriptCanvasImportVoicePrompt: null,
        scriptCanvasLastSubmittedPrompt: '',
        scriptCanvasLinePreviewVisibleLimit: 80,
        scriptCanvasPendingRewrite: null,
        scriptCanvasPendingSfxPass: null,
        scriptCanvasPendingVoiceAssignmentLabel: '',
        scriptCanvasProposedCharacterProfiles: [],
        scriptCanvasResizeState: null,
        scriptCanvasSelectedCast: [],
        scriptCanvasSelectedEditorDock: ['inline', 'left', 'right'].includes(savedScriptCanvasSelectedEditorDock)
            ? savedScriptCanvasSelectedEditorDock
            : 'inline',
        scriptCanvasSettingsModalOpen: false,
        scriptCanvasSourceEditorHeight: Number.isFinite(savedScriptCanvasSourceEditorHeight) ? savedScriptCanvasSourceEditorHeight : 112,
        scriptCanvasSourceEditorResizeState: null,
        scriptCanvasSplit: Number.isFinite(savedScriptCanvasSplit) ? savedScriptCanvasSplit : 0.38,
        scriptCanvasTakeFilter: getScriptCanvasLocalStorageItem('indexttsScriptCanvasTakeFilter') || 'all',
        scriptCanvasTimelineExpanded: getScriptCanvasLocalStorageItem('indexttsScriptCanvasTimelineExpanded') === 'true',
        scriptCanvasTimelineGapSeconds: Number.isFinite(savedScriptCanvasTimelineGap)
            ? Math.max(0, Math.min(0.5, savedScriptCanvasTimelineGap))
            : 0.04,
        scriptCanvasTimelineHeight: Number.isFinite(savedScriptCanvasTimelineHeight) ? savedScriptCanvasTimelineHeight : 320,
        scriptCanvasTimelineResizeState: null,
        scriptCanvasTimelineSyncInFlight: false,
        scriptCanvasTimelineSyncNoticeKey: '',
        scriptCanvasTimelineSyncTimer: null,
        scriptCanvasVoiceAssignmentAttributeFilters: {
            gender: 'all',
            age: 'all',
            pitch: 'all',
            accent: 'all',
            ...readScriptCanvasVoiceAssignmentAttributeFilters(),
        },
        scriptCanvasVoiceAssignmentFilter: 'all',
        scriptCanvasVoiceAssignmentModalOpen: false,
        scriptCanvasVoiceAssignmentRole: '',
        scriptCanvasVoiceAssignments: {},
        scriptCanvasVoiceAssignmentSearch: '',
        scriptCanvasVoiceAssignmentSort: 'name',
        scriptCanvasVoiceAssignmentView: ['list', 'grid'].includes(savedVoiceAssignmentView)
            ? savedVoiceAssignmentView
            : 'list',
        scriptCanvasVoiceAssignmentVisibleLimit: 60,
        scriptCanvasVoiceBrowserLibraryRequested: false,
        selectedScriptCanvasChapterId: null,
        selectedScriptCanvasSceneId: null,
    };
}

export function ensureScriptCanvasState(app) {
    if (!app || typeof app !== 'object') {
        return createScriptCanvasStateDefaults();
    }

    const ownDescriptor = Object.getOwnPropertyDescriptor(app, 'scriptCanvasState');
    const currentState = ownDescriptor && Object.prototype.hasOwnProperty.call(ownDescriptor, 'value')
        ? ownDescriptor.value
        : app[SCRIPT_CANVAS_STATE_BACKING_KEY];
    const defaults = createScriptCanvasStateDefaults();
    const nextState = currentState && typeof currentState === 'object'
        ? currentState
        : {};

    Object.entries(defaults).forEach(([key, value]) => {
        if (typeof nextState[key] === 'undefined') {
            if (value instanceof Map) {
                nextState[key] = new Map();
            } else if (Array.isArray(value)) {
                nextState[key] = value.slice();
            } else if (value && typeof value === 'object') {
                nextState[key] = { ...value };
            } else {
                nextState[key] = value;
            }
        }
    });

    if (ownDescriptor && Object.prototype.hasOwnProperty.call(ownDescriptor, 'value')) {
        app.scriptCanvasState = nextState;
    } else {
        Object.defineProperty(app, SCRIPT_CANVAS_STATE_BACKING_KEY, {
            configurable: true,
            enumerable: false,
            writable: true,
            value: nextState,
        });
    }

    return nextState;
}

function installScriptCanvasStatePrototypeAliases() {
    if (typeof IndexTTSApp === 'undefined' || !IndexTTSApp?.prototype) {
        return;
    }

    const prototype = IndexTTSApp.prototype;
    if (!Object.prototype.hasOwnProperty.call(prototype, 'scriptCanvasState')) {
        Object.defineProperty(prototype, 'scriptCanvasState', {
            configurable: true,
            enumerable: false,
            get() {
                return ensureScriptCanvasState(this);
            },
            set(value) {
                Object.defineProperty(this, SCRIPT_CANVAS_STATE_BACKING_KEY, {
                    configurable: true,
                    enumerable: false,
                    writable: true,
                    value: value && typeof value === 'object' ? value : {},
                });
                ensureScriptCanvasState(this);
            },
        });
    }

    SCRIPT_CANVAS_STATE_KEYS.forEach((propertyName) => {
        if (Object.prototype.hasOwnProperty.call(prototype, propertyName)) {
            return;
        }
        Object.defineProperty(prototype, propertyName, {
            configurable: true,
            enumerable: false,
            get() {
                return ensureScriptCanvasState(this)[propertyName];
            },
            set(value) {
                ensureScriptCanvasState(this)[propertyName] = value;
            },
        });
    });
}

installScriptCanvasStatePrototypeAliases();
const SCRIPT_CANVAS_INLINE_EMOTION_ALIASES = new Map([
    ['joy', 'happy'],
    ['happy', 'happy'],
    ['happiness', 'happy'],
    ['anger', 'angry'],
    ['angry', 'angry'],
    ['sadness', 'sad'],
    ['sad', 'sad'],
    ['fear', 'afraid'],
    ['afraid', 'afraid'],
    ['fearful', 'afraid'],
    ['disgust', 'disgusted'],
    ['disgusted', 'disgusted'],
    ['lowmood', 'melancholic'],
    ['melancholic', 'melancholic'],
    ['melancholy', 'melancholic'],
    ['surprise', 'surprised'],
    ['surprised', 'surprised'],
    ['calm', 'calm'],
    ['calmness', 'calm'],
]);

export function normalizeScriptCanvasEmotionVector(values = []) {
    const vector = Array.from({ length: 8 }, (_, index) => clampScriptCanvasEmotionVectorValue(values[index]));
    const absoluteSum = vector.reduce((total, value) => total + Math.abs(value), 0);
    if (absoluteSum > SCRIPT_CANVAS_EMOTION_VECTOR_MAX_SUM) {
        return vector.map((value) => (value / absoluteSum) * SCRIPT_CANVAS_EMOTION_VECTOR_MAX_SUM);
    }
    return vector;
}

export function clampScriptCanvasEmotionVectorValue(value) {
    const numericValue = safeScriptCanvasNumber(value, 0);
    return Math.max(0, Math.min(SCRIPT_CANVAS_EMOTION_VECTOR_MAX_VALUE, numericValue));
}

export function formatScriptCanvasEmotionVectorValue(value) {
    return clampScriptCanvasEmotionVectorValue(value)
        .toFixed(2)
        .replace(/\.?0+$/, '');
}

export function getScriptCanvasEmotionVectorSum(values = []) {
    return Array.from({ length: 8 }, (_, index) => Math.abs(safeScriptCanvasNumber(values[index], 0)))
        .reduce((total, value) => total + value, 0);
}

export function isScriptCanvasEmotionVectorSumValid(values = []) {
    return getScriptCanvasEmotionVectorSum(values) <= SCRIPT_CANVAS_EMOTION_VECTOR_MAX_SUM + Number.EPSILON;
}

export function getScriptCanvasEmotionVectorBudgetForIndex(values = [], activeIndex = 0) {
    const index = Number(activeIndex);
    if (!Number.isInteger(index) || index < 0 || index >= 8) {
        return 0;
    }

    const otherTotal = Array.from({ length: 8 }, (_, vectorIndex) => (
        vectorIndex === index ? 0 : Math.abs(clampScriptCanvasEmotionVectorValue(values[vectorIndex]))
    )).reduce((total, value) => total + value, 0);

    const available = Math.max(
        0,
        Math.min(SCRIPT_CANVAS_EMOTION_VECTOR_MAX_VALUE, SCRIPT_CANVAS_EMOTION_VECTOR_MAX_SUM - otherTotal),
    );
    return Math.round(available * 100) / 100;
}

export function clampScriptCanvasEmotionVectorValueForBudget(values = [], activeIndex = 0, nextValue = 0) {
    const availableBudget = getScriptCanvasEmotionVectorBudgetForIndex(values, activeIndex);
    return Math.min(clampScriptCanvasEmotionVectorValue(nextValue), availableBudget);
}

export function normalizeScriptCanvasAutoDetectedEmotionWeightValue(
    value,
    fallback = SCRIPT_CANVAS_AUTO_DETECTED_EMOTION_WEIGHT,
) {
    const clampedValue = Math.max(0, Math.min(1, safeScriptCanvasNumber(value, fallback)));
    return Math.round(clampedValue * 100) / 100;
}

export function formatScriptCanvasAutoDetectedEmotionWeightValue(value) {
    return normalizeScriptCanvasAutoDetectedEmotionWeightValue(value)
        .toFixed(2)
        .replace(/\.00$/, '')
        .replace(/(\.\d)0$/, '$1');
}

export function normalizeScriptCanvasEmotionSource(value = '', autoDetected = null) {
    const source = String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '');
    if (source) {
        return source;
    }
    return autoDetected === false ? 'manual' : 'qwen';
}

export function isScriptCanvasAuthoredEmotionSource(value = '') {
    const source = normalizeScriptCanvasEmotionSource(value, true);
    return [
        'inline',
        'markdown',
        'markdown-default',
        'manual',
        'user',
        'imported',
    ].includes(source);
}

export function isScriptCanvasAuthoredEmotionEntry(entry = null) {
    if (!entry || typeof entry !== 'object') {
        return false;
    }
    return entry.autoDetected === false
        || entry.script_canvas_emotion_auto_detected === false
        || isScriptCanvasAuthoredEmotionSource(entry.source || entry.script_canvas_emotion_source || '');
}

export function getScriptCanvasEmotionWeightForEntry(
    entry = null,
    autoDetectedWeight = SCRIPT_CANVAS_AUTO_DETECTED_EMOTION_WEIGHT,
) {
    if (!entry) {
        return normalizeScriptCanvasAutoDetectedEmotionWeightValue(autoDetectedWeight);
    }
    return isScriptCanvasAuthoredEmotionEntry(entry)
        ? 1
        : normalizeScriptCanvasAutoDetectedEmotionWeightValue(autoDetectedWeight);
}

export function buildScriptCanvasEmotionSegmentMetadata(entry = null, autoDetectedWeight = SCRIPT_CANVAS_AUTO_DETECTED_EMOTION_WEIGHT) {
    if (!entry || typeof entry !== 'object') {
        return {};
    }
    const authored = isScriptCanvasAuthoredEmotionEntry(entry);
    const source = normalizeScriptCanvasEmotionSource(
        entry.source || entry.script_canvas_emotion_source || '',
        authored ? false : true,
    );
    const emotionLabel = String(
        entry.emotionLabel
        || entry.emotion_label
        || entry.script_canvas_emotion_label
        || '',
    ).trim();
    return {
        emotion_weight: getScriptCanvasEmotionWeightForEntry(entry, autoDetectedWeight),
        script_canvas_emotion_source: source,
        script_canvas_emotion_label: emotionLabel,
        script_canvas_emotion_auto_detected: !authored,
    };
}

export function hasScriptCanvasTimelineEmotionVectors(segment = null) {
    const vectors = normalizeScriptCanvasEmotionVector(segment?.emotion_vectors || []);
    const vectorSum = vectors.reduce((sum, value) => sum + Math.abs(value), 0);
    return (segment?.emotion_control_method || '') === 'from_vectors'
        && vectors.length === SCRIPT_CANVAS_EMOTION_KEYS.length
        && vectorSum > 0;
}

export function normalizeScriptCanvasLineMatchText(value) {
    return String(value || '')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizeScriptCanvasInlineEmotionKey(key = '') {
    const compactKey = String(key || '')
        .toLowerCase()
        .replace(/[^a-z]/g, '');
    return SCRIPT_CANVAS_INLINE_EMOTION_ALIASES.get(compactKey) || '';
}

function getScriptCanvasInlineEmotionMarkerPatterns() {
    return [
        /<!--\s*(?:emo|emotion|emotions)\s*:\s*([\s\S]*?)\s*-->/gi,
        /\[\[\s*(?:EMO|EMOTION|EMOTIONS)\s*:\s*([\s\S]*?)\s*\]\]/gi,
    ];
}

export function parseScriptCanvasInlineEmotionVector(payload = '') {
    const rawVector = Array.from({ length: SCRIPT_CANVAS_EMOTION_KEYS.length }, () => 0);
    const seenKeys = new Set();
    const pairPattern = /([A-Za-z][A-Za-z_\-\s]{0,28}?)\s*(?:=|:)\s*(-?(?:\d+(?:\.\d+)?|\.\d+))/g;
    let match = pairPattern.exec(String(payload || ''));

    while (match) {
        const emotionKey = normalizeScriptCanvasInlineEmotionKey(match[1]);
        if (emotionKey) {
            const vectorIndex = SCRIPT_CANVAS_EMOTION_KEYS.indexOf(emotionKey);
            if (vectorIndex >= 0) {
                rawVector[vectorIndex] = safeScriptCanvasNumber(match[2], 0);
                seenKeys.add(emotionKey);
            }
        }
        match = pairPattern.exec(String(payload || ''));
    }

    return seenKeys.size ? normalizeScriptCanvasEmotionVector(rawVector) : null;
}

export function extractScriptCanvasInlineEmotionAnnotations(text = '') {
    let cleanText = String(text || '');
    const payloads = [];

    getScriptCanvasInlineEmotionMarkerPatterns().forEach((pattern) => {
        cleanText = cleanText.replace(pattern, (_match, payload) => {
            const trimmedPayload = String(payload || '').trim();
            if (trimmedPayload) {
                payloads.push(trimmedPayload);
            }
            return ' ';
        });
    });

    const emotionVectors = payloads
        .map((payload) => parseScriptCanvasInlineEmotionVector(payload))
        .filter(Boolean)
        .pop() || null;
    const emotionDict = emotionVectors ? buildScriptCanvasEmotionDict(null, emotionVectors) : null;

    return {
        text: cleanText.replace(/\s+/g, ' ').trim(),
        payloads,
        emotionVectors,
        emotionDict,
        emotionLabel: emotionVectors ? getScriptCanvasDominantEmotionLabel(emotionDict, emotionVectors) : '',
    };
}

export function escapeScriptCanvasHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function countScriptCanvasSpokenWords(value) {
    const matches = String(value || '').match(/[A-Za-z0-9]+(?:'[A-Za-z0-9]+)?/g);
    return matches ? matches.length : 0;
}

export function getScriptCanvasSoundMarkerPattern() {
    return /\[\[\s*(SFX|MUSIC|AMBIENCE|AMBIANCE|AMBIENT|BACKGROUND(?:\s+(?:AMBIENCE|AMBIANCE|BED))?|BG)\s*:\s*([^\]|]{2,180}?)(?:\s*\|\s*([^\]]{1,80}))?\s*\]\]/gi;
}

export function normalizeScriptCanvasSoundMarkerKind(value = '') {
    const normalizedValue = String(value || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (['ambience', 'ambiance', 'ambient', 'background', 'backgroundambience', 'backgroundambiance', 'backgroundbed', 'bg'].includes(normalizedValue)) {
        return 'ambience';
    }
    return normalizedValue === 'music' ? 'music' : 'sfx';
}

function parseScriptCanvasSoundMarkerDurationOption(value = '', kind = 'sfx') {
    const option = String(value || '').trim();
    const normalizedOption = option.toLowerCase();
    const normalizedKind = normalizeScriptCanvasSoundMarkerKind(kind);

    if (!option) {
        return {
            durationValue: undefined,
            hasExplicitDuration: false,
            durationMode: normalizedKind === 'ambience' ? 'scene' : 'fixed',
        };
    }

    if (
        normalizedKind === 'ambience'
        && /^(?:scene|full[-\s]?scene|scene[-\s]?wide|bed|background|loop|looped)$/i.test(normalizedOption)
    ) {
        return {
            durationValue: null,
            hasExplicitDuration: false,
            durationMode: 'scene',
        };
    }

    const durationMatch = normalizedOption.match(/(?:^|\b)(?:duration|dur|length)\s*=\s*(\d+(?:\.\d+)?)/)
        || normalizedOption.match(/^(\d+(?:\.\d+)?)\s*s?(?:ec(?:ond)?s?)?$/);

    if (durationMatch) {
        return {
            durationValue: durationMatch[1],
            hasExplicitDuration: true,
            durationMode: 'fixed',
        };
    }

    return {
        durationValue: undefined,
        hasExplicitDuration: false,
        durationMode: normalizedKind === 'ambience' ? 'scene' : 'fixed',
    };
}

export function getScriptCanvasSoundMarkerMaxDuration(kind = 'sfx') {
    return normalizeScriptCanvasSoundMarkerKind(kind) === 'ambience'
        ? SCRIPT_CANVAS_AMBIENCE_MARKER_MAX_DURATION
        : SCRIPT_CANVAS_SOUND_MARKER_MAX_DURATION;
}

export function normalizeScriptCanvasSoundMarkerDuration(value, fallback = 1.5, kind = 'sfx') {
    if ((value === undefined || value === null || String(value).trim() === '') && fallback === null) {
        return null;
    }
    const numericValue = safeScriptCanvasNumber(value, fallback);
    const clampedValue = Math.max(0.2, Math.min(getScriptCanvasSoundMarkerMaxDuration(kind), numericValue));
    return Math.round(clampedValue * 100) / 100;
}

export function normalizeScriptCanvasSoundMarkerPrompt(value = '') {
    return String(value || '')
        .replace(/\s+/g, ' ')
        .replace(/^[\s:|,.-]+|[\s:|,.-]+$/g, '')
        .trim()
        .slice(0, 180);
}

export function getScriptCanvasSoundMarkerAnchor(source = '', markerIndex = 0) {
    const safeSource = String(source || '');
    const safeMarkerIndex = Math.max(0, Math.min(safeSource.length, Number(markerIndex) || 0));
    const prefix = stripScriptCanvasSoundMarkers(safeSource.slice(0, safeMarkerIndex));
    const suffix = stripScriptCanvasSoundMarkers(safeSource.slice(safeMarkerIndex));
    const prefixWords = prefix.match(/[A-Za-z0-9]+(?:'[A-Za-z0-9]+)?/g) || [];
    const suffixWords = suffix.match(/[A-Za-z0-9]+(?:'[A-Za-z0-9]+)?/g) || [];
    return {
        wordIndex: prefixWords.length,
        anchorText: [...prefixWords.slice(-4), ...suffixWords.slice(0, 4)].join(' ').slice(0, 160),
    };
}

export function extractScriptCanvasSoundMarkersFromText(text = '') {
    const source = String(text || '');
    const markers = [];
    const pattern = getScriptCanvasSoundMarkerPattern();
    let match = pattern.exec(source);

    while (match) {
        const prompt = normalizeScriptCanvasSoundMarkerPrompt(match[2]);
        if (prompt) {
            const kind = normalizeScriptCanvasSoundMarkerKind(match[1]);
            const durationOption = parseScriptCanvasSoundMarkerDurationOption(match[3], kind);
            const anchor = getScriptCanvasSoundMarkerAnchor(source, match.index);
            markers.push({
                kind,
                prompt,
                duration: normalizeScriptCanvasSoundMarkerDuration(
                    durationOption.durationValue,
                    kind === 'ambience' ? null : kind === 'music' ? 12 : 1.5,
                    kind,
                ),
                durationMode: kind === 'ambience' && !durationOption.hasExplicitDuration
                    ? 'scene'
                    : durationOption.durationMode,
                raw: match[0],
                index: match.index,
                wordIndex: anchor.wordIndex,
                anchorText: anchor.anchorText,
            });
        }
        match = pattern.exec(source);
    }

    return markers;
}

export function stripScriptCanvasSoundMarkers(text = '') {
    return String(text || '')
        .replace(getScriptCanvasSoundMarkerPattern(), ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function extractScriptCanvasEpisodeTargets(text = '') {
    const source = String(text || '').replace(/\s+/g, ' ').trim();
    if (!source) {
        return {};
    }

    const durationMatch = source.match(/\b(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|min)\b/i);
    const chapterMatch = source.match(/\b(\d+)\s*(?:chapters?|chaters?|chatpters?)\b/i);
    const scenesPerChapterMatch = source.match(/\b(\d+)\s*(?:scenes?|sceans?)\s*(?:per|each)\s*(?:chapter|chater|chatpter)\b/i)
        || source.match(/\b(?:chapter|chater|chatpter)\s*(?:has|with|containing)?\s*(\d+)\s*(?:scenes?|sceans?)\b/i);
    const totalScenesMatch = source.match(/\b(\d+)\s+total\s+(?:scenes?|sceans?)\b/i)
        || source.match(/\b(?:total|overall)\s+(?:of\s+)?(\d+)\s*(?:scenes?|sceans?)\b/i)
        || source.match(/\bwith\s+(\d+)\s*(?:scenes?|sceans?)\b/i);
    const lineRangeMatch = source.match(/\b(\d+)\s*[-–]\s*(\d+)\s*(?:short\s*)?(?:production\s*)?lines?\b/i);
    const lineCountMatch = source.match(/\b(?:around|about|roughly)?\s*(\d+)\s*(?:short\s*)?(?:production\s*)?lines?\b/i);

    const targetDurationMinutes = durationMatch ? Number(durationMatch[1]) : null;
    const chapterCount = chapterMatch ? Number.parseInt(chapterMatch[1], 10) : null;
    const scenesPerChapter = scenesPerChapterMatch ? Number.parseInt(scenesPerChapterMatch[1], 10) : null;
    const totalSceneCount = chapterCount && scenesPerChapter
        ? chapterCount * scenesPerChapter
        : (totalScenesMatch ? Number.parseInt(totalScenesMatch[1], 10) : null);
    const minLinesPerScene = lineRangeMatch ? Number.parseInt(lineRangeMatch[1], 10) : null;
    const maxLinesPerScene = lineRangeMatch ? Number.parseInt(lineRangeMatch[2], 10) : null;
    const targetLineCount = lineCountMatch ? Number.parseInt(lineCountMatch[1], 10) : null;

    return {
        targetDurationMinutes: Number.isFinite(targetDurationMinutes) ? targetDurationMinutes : null,
        chapterCount: Number.isFinite(chapterCount) ? chapterCount : null,
        scenesPerChapter: Number.isFinite(scenesPerChapter) ? scenesPerChapter : null,
        totalSceneCount: Number.isFinite(totalSceneCount) ? totalSceneCount : null,
        minLinesPerScene: Number.isFinite(minLinesPerScene) ? minLinesPerScene : null,
        maxLinesPerScene: Number.isFinite(maxLinesPerScene) ? maxLinesPerScene : null,
        targetLineCount: Number.isFinite(targetLineCount) ? targetLineCount : null,
    };
}

export function mergeScriptCanvasEpisodeTargets(...targets) {
    return targets.reduce((merged, target) => {
        if (!target || typeof target !== 'object') {
            return merged;
        }
        Object.entries(target).forEach(([key, value]) => {
            if (value !== null && value !== undefined && value !== '') {
                merged[key] = value;
            }
        });
        return merged;
    }, {});
}

export function analyzeScriptCanvasLineQuality({
    rawText = '',
    parsedLines = [],
    sceneTitle = '',
    minSceneLines = SCRIPT_CANVAS_MIN_SCENE_LINE_COUNT,
    maxSceneLines = SCRIPT_CANVAS_MAX_SCENE_LINE_COUNT,
    maxWords = SCRIPT_CANVAS_PACING_MAX_WORDS,
} = {}) {
    const rawLines = String(rawText || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
    const malformedRawLines = rawLines.filter((line) => !/^[^:\n]{1,80}:\s*\S/.test(line));
    const longLines = parsedLines
        .map((line, index) => ({
            index,
            speakerLabel: line.speakerLabel || '',
            text: line.text || '',
            wordCount: countScriptCanvasSpokenWords(line.text || ''),
        }))
        .filter((line) => line.wordCount > maxWords);
    const suspiciousFragments = [];
    const stageDirections = parsedLines
        .map((line, index) => ({
            index,
            speakerLabel: line.speakerLabel || '',
            text: stripScriptCanvasSoundMarkers(line.text || ''),
        }))
        .filter((line) => /(?:\([^)]{1,120}\)|\[[^\]]{1,120}\]|\*[^*\n]{1,120}\*)/.test(line.text));
    const warnings = [];
    const blockingIssues = [];
    const label = sceneTitle ? `${sceneTitle}: ` : '';

    if (malformedRawLines.length) {
        blockingIssues.push(`${label}${malformedRawLines.length} raw line${malformedRawLines.length === 1 ? '' : 's'} are missing Speaker: text format.`);
    }
    if (longLines.length) {
        warnings.push(`${label}${longLines.length} line${longLines.length === 1 ? '' : 's'} exceed ${maxWords} words and will be split for TTS pacing.`);
    }
    if (stageDirections.length) {
        warnings.push(`${label}${stageDirections.length} line${stageDirections.length === 1 ? '' : 's'} include stage directions that will be cleaned before TTS.`);
    }
    if (parsedLines.length && parsedLines.length < minSceneLines) {
        warnings.push(`${label}scene is very short (${parsedLines.length} line${parsedLines.length === 1 ? '' : 's'}).`);
    }
    if (parsedLines.length > maxSceneLines) {
        warnings.push(`${label}scene is long (${parsedLines.length} lines); consider splitting into another scene.`);
    }

    return {
        lineCount: parsedLines.length,
        rawLineCount: rawLines.length,
        malformedRawLines,
        longLines,
        suspiciousFragments,
        stageDirections,
        warnings,
        blockingIssues,
        ok: !blockingIssues.length,
    };
}

export function summarizeScriptCanvasLineQuality(report = {}) {
    const issues = [
        ...(Array.isArray(report.blockingIssues) ? report.blockingIssues : []),
        ...(Array.isArray(report.warnings) ? report.warnings : []),
    ];
    return issues.join(' ');
}

export function getScriptCanvasStableNumber(value) {
    return Array.from(String(value || '')).reduce((hash, character) => (
        ((hash * 31) + character.charCodeAt(0)) >>> 0
    ), 0);
}

export function splitScriptCanvasTextByWordLimit(text, maxWords = SCRIPT_CANVAS_PACING_MAX_WORDS) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (words.length <= maxWords) {
        return words.length ? [words.join(' ')] : [];
    }

    const chunks = [];
    for (let index = 0; index < words.length; index += maxWords) {
        chunks.push(words.slice(index, index + maxWords).join(' '));
    }
    return chunks;
}

export function cleanScriptCanvasDialogueForTts(text) {
    let cleaned = stripScriptCanvasSoundMarkers(text).replace(/\s+/g, ' ').trim();
    const quotePairs = [
        ['"', '"'],
        ["'", "'"],
        ['“', '”'],
        ['‘', '’'],
    ];

    let changed = true;
    while (changed && cleaned.length >= 2) {
        changed = false;
        quotePairs.forEach(([opener, closer]) => {
            if (cleaned.startsWith(opener) && cleaned.endsWith(closer)) {
                cleaned = cleaned.slice(opener.length, cleaned.length - closer.length).trim();
                changed = true;
            }
        });
    }

    cleaned = cleaned
        .replace(/(?:\([^)]{1,120}\)|\[[^\]]{1,120}\]|\*[^*\n]{1,120}\*)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\s+([,.!?;:])/g, '$1')
        .replace(/\s*[—-]\s*([.!?])/g, '$1')
        .trim();

    changed = true;
    while (changed && cleaned.length >= 2) {
        changed = false;
        quotePairs.forEach(([opener, closer]) => {
            if (cleaned.startsWith(opener) && cleaned.endsWith(closer)) {
                cleaned = cleaned.slice(opener.length, cleaned.length - closer.length).trim();
                changed = true;
            }
        });
    }

    return cleaned;
}

export function splitScriptCanvasDialogueForPacing(text) {
    const normalized = cleanScriptCanvasDialogueForTts(text);
    if (!normalized) {
        return [];
    }
    if (countScriptCanvasSpokenWords(normalized) <= SCRIPT_CANVAS_PACING_MAX_WORDS) {
        return [normalized];
    }

    const primaryParts = normalized
        .split(/(?<=[.!?;:])\s+/)
        .map((part) => part.trim())
        .filter(Boolean);
    const punctuationParts = primaryParts.length > 1 ? primaryParts : [normalized];
    const chunks = [];

    punctuationParts.forEach((part) => {
        if (countScriptCanvasSpokenWords(part) <= SCRIPT_CANVAS_PACING_MAX_WORDS) {
            chunks.push(part);
            return;
        }

        const commaParts = part
            .split(/(?<=,)\s+/)
            .map((item) => item.trim())
            .filter(Boolean);
        const candidateParts = commaParts.length > 1 ? commaParts : [part];
        candidateParts.forEach((candidate) => {
            if (countScriptCanvasSpokenWords(candidate) <= SCRIPT_CANVAS_PACING_MAX_WORDS) {
                chunks.push(candidate);
            } else {
                chunks.push(...splitScriptCanvasTextByWordLimit(candidate, SCRIPT_CANVAS_PACING_TARGET_WORDS));
            }
        });
    });

    return chunks.filter(Boolean);
}

export function formatScriptCanvasSpeakerLines(lines = []) {
    return lines
        .map((line) => `${line.speakerLabel}: ${line.text}`.trim())
        .filter(Boolean)
        .join('\n');
}

export function buildScriptCanvasCombinedSceneContent(scenes = []) {
    return (Array.isArray(scenes) ? scenes : [])
        .map((scene) => String(scene?.content || '').trim())
        .filter(Boolean)
        .join('\n\n');
}

export function buildScriptCanvasEmotionDict(source = null, emotionVectors = []) {
    const normalizedVectors = normalizeScriptCanvasEmotionVector(emotionVectors);
    const rawSource = source && typeof source === 'object' ? source : {};
    return SCRIPT_CANVAS_EMOTION_KEYS.reduce((result, key, index) => {
        result[key] = safeScriptCanvasNumber(rawSource[key], normalizedVectors[index] ?? 0);
        return result;
    }, {});
}

export function getScriptCanvasDominantEmotionLabel(source = null, emotionVectors = []) {
    const emotionDict = buildScriptCanvasEmotionDict(source, emotionVectors);
    let bestKey = 'calm';
    let bestValue = safeScriptCanvasNumber(emotionDict[bestKey], 0);

    SCRIPT_CANVAS_EMOTION_KEYS.forEach((key) => {
        const value = safeScriptCanvasNumber(emotionDict[key], 0);
        if (value > bestValue) {
            bestKey = key;
            bestValue = value;
        }
    });

    return bestKey;
}

export function normalizeScriptCanvasTimelineSyncStateValue(state = null) {
    if (!state || typeof state !== 'object') {
        return null;
    }

    const kind = String(state.kind || '').trim();
    const message = String(state.message || '').trim();
    if (!kind || !message) {
        return null;
    }

    return { kind, message };
}

export function createScriptCanvasCollectionId(prefix) {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
