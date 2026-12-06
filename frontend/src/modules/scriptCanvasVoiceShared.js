export const SCRIPT_CANVAS_VOICE_GENERATION_PRESET_OVERRIDES = Object.freeze({
    // Human listening feedback preferred Clone Fidelity for this voice.
    'Pr.D.Trump.wav': 'clone_fidelity',
});

export const SCRIPT_CANVAS_CAST_FILTER_KEYWORDS = Object.freeze({
    narrator: ['narrator', 'narration', 'host', 'announcer', 'voiceover'],
    comedy: ['comedy', 'comic', 'funny', 'chaotic', 'deadpan', 'sarcastic', 'relief'],
    villain: ['villain', 'evil', 'antagonist', 'threat', 'menace', 'commander'],
    alien: ['alien', 'space', 'sci fi', 'sci-fi', 'robot', 'android', 'creature'],
    fast: ['fast', 'quick', 'rapid', 'energetic', 'bursts'],
    calm: ['calm', 'slow', 'soft', 'warm', 'steady', 'gentle', 'measured'],
});

export const SCRIPT_CANVAS_CAST_RECENT_STORAGE_KEY = 'draftToTakeScriptCanvasRecentCast';
export const SCRIPT_CANVAS_CAST_FAVORITE_STORAGE_KEY = 'draftToTakeScriptCanvasFavoriteCast';
export const SCRIPT_CANVAS_CAST_PREVIEW_LIMIT = 6;
export const SCRIPT_CANVAS_CAST_SEARCH_LIMIT = 30;
export const SCRIPT_CANVAS_VOICE_ASSIGNMENT_INITIAL_LIMIT = 60;
export const SCRIPT_CANVAS_VOICE_ASSIGNMENT_LOAD_INCREMENT = 60;
export const SCRIPT_CANVAS_VOICE_ASSIGNMENT_VIEWS = Object.freeze(['list', 'grid']);
export const SCRIPT_CANVAS_VOICE_ASSIGNMENT_ATTRIBUTE_FILTER_OPTIONS = Object.freeze({
    gender: [
        { id: 'all', label: 'Any gender' },
        { id: 'male', label: 'Male' },
        { id: 'female', label: 'Female' },
        { id: 'unknown', label: 'Unknown' },
    ],
    age: [
        { id: 'all', label: 'Any age' },
        { id: 'teenager', label: 'Teenager' },
        { id: 'young adult', label: 'Young adult' },
        { id: 'middle aged', label: 'Middle-aged' },
        { id: 'elderly', label: 'Elderly' },
        { id: 'unknown', label: 'Unknown' },
    ],
    pitch: [
        { id: 'all', label: 'Any pitch' },
        { id: 'very low pitch', label: 'Very low' },
        { id: 'low pitch', label: 'Low' },
        { id: 'moderate pitch', label: 'Moderate' },
        { id: 'high pitch', label: 'High' },
        { id: 'very high pitch', label: 'Very high' },
        { id: 'unknown', label: 'Unknown' },
    ],
    accent: [
        { id: 'all', label: 'Any accent' },
        { id: 'american accent', label: 'American' },
        { id: 'australian accent', label: 'Australian' },
        { id: 'british accent', label: 'British' },
        { id: 'canadian accent', label: 'Canadian' },
        { id: 'indian accent', label: 'Indian' },
        { id: 'unknown', label: 'Unknown' },
    ],
});

export function ensureScriptCanvasVoiceLibraryState(app) {
    if (!app) {
        return {};
    }
    if (
        typeof app.ensureVoiceLibraryState === 'function'
        && app.ensureVoiceLibraryState !== ensureScriptCanvasVoiceLibraryStateFallback
    ) {
        return app.ensureVoiceLibraryState();
    }
    if (!app.voiceLibraryState || typeof app.voiceLibraryState !== 'object') {
        app.voiceLibraryState = {
            speakers: Array.isArray(app.speakers) ? app.speakers : [],
            characterProfiles: Array.isArray(app.characterProfiles) ? app.characterProfiles : [],
            speakersLoading: Boolean(app.speakersLoading),
            speakersLoadError: String(app.speakersLoadError || ''),
            starterVoicePackDismissed: Boolean(app.starterVoicePackDismissed),
        };
    }
    if (!Array.isArray(app.voiceLibraryState.speakers)) {
        app.voiceLibraryState.speakers = [];
    }
    if (!Array.isArray(app.voiceLibraryState.characterProfiles)) {
        app.voiceLibraryState.characterProfiles = [];
    }
    return app.voiceLibraryState;
}

function ensureScriptCanvasVoiceLibraryStateFallback() {
    return ensureScriptCanvasVoiceLibraryState(this);
}

if (typeof IndexTTSApp.prototype.ensureVoiceLibraryState !== 'function') {
    IndexTTSApp.prototype.ensureVoiceLibraryState = ensureScriptCanvasVoiceLibraryStateFallback;
}

export function normalizeScriptCanvasVoiceFilterValue(value = '') {
    return String(value || '')
        .toLowerCase()
        .replace(/[_-]+/g, ' ')
        .replace(/[^a-z0-9\s]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function findScriptCanvasVoiceAttributeInText(text = '', options = []) {
    const haystack = ` ${normalizeScriptCanvasVoiceFilterValue(text)} `;
    const candidates = options
        .map((option) => option.id)
        .filter((id) => id && id !== 'all' && id !== 'unknown')
        .sort((left, right) => right.length - left.length);
    return candidates.find((id) => haystack.includes(` ${normalizeScriptCanvasVoiceFilterValue(id)} `)) || 'unknown';
}

export function getScriptCanvasVoiceAttributeFilterLabel(kind = '', value = '') {
    const normalized = normalizeScriptCanvasVoiceFilterValue(value);
    const options = SCRIPT_CANVAS_VOICE_ASSIGNMENT_ATTRIBUTE_FILTER_OPTIONS[kind] || [];
    return options.find((option) => normalizeScriptCanvasVoiceFilterValue(option.id) === normalized)?.label || value || '';
}
