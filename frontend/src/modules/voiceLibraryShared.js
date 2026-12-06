// Extends IndexTTSApp from core.js. Loaded by app.js before app initialization.

export const VOICE_LIBRARY_SORTS = [
    { id: 'name', label: 'Name' },
    { id: 'newest', label: 'Newest' },
    { id: 'recently-used', label: 'Recently used' },
    { id: 'size', label: 'Size' },
];

export const VOICE_LIBRARY_FILTERS = [
    { id: 'all', label: 'All voices' },
    { id: 'ai_synth', label: 'AI Synth' },
    { id: 'audio_clone', label: 'Audio Clone' },
    { id: 'favorites', label: 'Favorites' },
    { id: 'locked', label: 'Locked' },
    { id: 'needs-review', label: 'Needs review' },
    { id: 'unused', label: 'Unused' },
];

export const CHARACTER_LIBRARY_FILTERS = [
    { id: 'all', label: 'All characters' },
    { id: 'linked', label: 'Linked' },
    { id: 'missing_voice', label: 'Missing voice' },
    { id: 'ai_synth', label: 'AI Synth voice' },
    { id: 'audio_clone', label: 'Audio Clone voice' },
    { id: 'favorites', label: 'Favorites' },
    { id: 'locked', label: 'Locked' },
    { id: 'needs-review', label: 'Needs review' },
    { id: 'unused', label: 'Unused' },
];

export const SOURCE_CLIP_LIBRARY_FILTERS = [
    { id: 'all', label: 'All clips' },
    { id: 'ready', label: 'Ready' },
    { id: 'needs_review', label: 'Needs review' },
    { id: 'favorites', label: 'Favorites' },
    { id: 'locked', label: 'Locked' },
    { id: 'unused', label: 'Unused' },
];

export const VOICE_LIBRARY_VIEW_OPTIONS = [
    { id: 'compact', label: 'Compact' },
    { id: 'comfortable', label: 'Roomy' },
    { id: 'grid', label: 'Grid' },
];

const safeVoiceLibraryLocalStorageGet = (key) => {
    try {
        return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch {
        return null;
    }
};

const createVoiceLibraryStateDefaults = () => ({
    speakers: [],
    characterProfiles: [],
    syntheticVoiceStatus: null,
    syntheticVoiceBusy: false,
    syntheticVoiceBaselineBusy: false,
    starterVoicePackBusy: false,
    starterVoicePackProgress: null,
    starterVoicePackDismissed: safeVoiceLibraryLocalStorageGet('draftToTakeStarterVoicePackDismissed') === 'true',
    speakersLoading: false,
    speakersLoadError: '',
    assetLibrarySelectedIds: {},
    voiceLibraryMode: 'home',
    characterLibraryMode: 'home',
    voiceLibrarySearch: '',
    characterLibrarySearch: '',
    voiceLibraryFilter: 'all',
    voiceLibraryAttributeFilters: {
        gender: 'all',
        age: 'all',
        pitch: 'all',
        accent: 'all',
    },
    characterLibraryFilter: 'all',
    voiceSourceClipFilter: 'all',
    voiceLibrarySort: 'name',
    characterLibrarySort: 'name',
    voiceSourceClipSort: 'newest',
    voiceLibraryView: 'compact',
    characterLibraryView: 'compact',
    voiceSourceClipView: 'compact',
    voiceLibraryVisibleLimit: 80,
    characterLibraryVisibleLimit: 80,
    voiceSourceClipVisibleLimit: 80,
    selectedVoiceLibraryItem: null,
});

const VOICE_LIBRARY_STATE_KEYS = Object.keys(createVoiceLibraryStateDefaults());

const cloneVoiceLibraryStateDefault = (value) => {
    if (Array.isArray(value)) {
        return [];
    }
    if (value instanceof Set) {
        return new Set();
    }
    if (value instanceof Map) {
        return new Map();
    }
    if (value && typeof value === 'object') {
        return { ...value };
    }
    return value;
};

export const ensureVoiceLibraryState = (app) => {
    if (!app) {
        return {};
    }
    if (!app.voiceLibraryState || typeof app.voiceLibraryState !== 'object') {
        app.voiceLibraryState = {};
    }
    const defaults = createVoiceLibraryStateDefaults();
    VOICE_LIBRARY_STATE_KEYS.forEach((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(app, key);
        const hasOwnDataValue = descriptor
            && !descriptor.get
            && Object.prototype.hasOwnProperty.call(app, key)
            && typeof app[key] !== 'undefined';
        if (typeof app.voiceLibraryState[key] === 'undefined') {
            app.voiceLibraryState[key] = hasOwnDataValue
                ? app[key]
                : cloneVoiceLibraryStateDefault(defaults[key]);
        }
        if (descriptor?.get && descriptor?.set) {
            return;
        }
        Object.defineProperty(app, key, {
            configurable: true,
            enumerable: true,
            get() {
                return this.voiceLibraryState?.[key];
            },
            set(value) {
                if (!this.voiceLibraryState || typeof this.voiceLibraryState !== 'object') {
                    this.voiceLibraryState = {};
                }
                this.voiceLibraryState[key] = value;
            },
        });
    });
    return app.voiceLibraryState;
};

IndexTTSApp.prototype.ensureVoiceLibraryState = function() {
    return ensureVoiceLibraryState(this);
};

const VOICE_LIBRARY_SPEAKER_PREP_DEFAULTS = {
    sourceClips: [],
    selectedSourceClip: null,
    currentSourceClipDiagnostics: null,
    sourceClipDiagnosticsCache: {},
    lastSpeakerPrepResult: null,
};

const VOICE_LIBRARY_SPEAKER_PREP_KEYS = Object.keys(VOICE_LIBRARY_SPEAKER_PREP_DEFAULTS);

const cloneVoiceLibrarySpeakerPrepDefault = (value) => {
    if (Array.isArray(value)) {
        return [];
    }
    if (value && typeof value === 'object') {
        return { ...value };
    }
    return value;
};

export const ensureVoiceLibrarySpeakerPrepState = (app) => {
    if (!app) {
        return {};
    }
    if (!app.speakerPrepState || typeof app.speakerPrepState !== 'object') {
        app.speakerPrepState = {};
    }
    VOICE_LIBRARY_SPEAKER_PREP_KEYS.forEach((key) => {
        if (typeof app.speakerPrepState[key] === 'undefined') {
            app.speakerPrepState[key] = Object.prototype.hasOwnProperty.call(app, key)
                ? app[key]
                : cloneVoiceLibrarySpeakerPrepDefault(VOICE_LIBRARY_SPEAKER_PREP_DEFAULTS[key]);
        }
        const descriptor = Object.getOwnPropertyDescriptor(app, key);
        if (descriptor?.get && descriptor?.set) {
            return;
        }
        Object.defineProperty(app, key, {
            configurable: true,
            enumerable: true,
            get() {
                return this.speakerPrepState?.[key];
            },
            set(value) {
                if (!this.speakerPrepState || typeof this.speakerPrepState !== 'object') {
                    this.speakerPrepState = {};
                }
                this.speakerPrepState[key] = value;
            },
        });
    });
    return app.speakerPrepState;
};

export const VOICE_ATTRIBUTE_FILTER_OPTIONS = {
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
};

export const STARTER_VOICE_PACK_STORAGE_KEY = 'draftToTakeStarterVoicePackDismissed';

export const STARTER_VOICE_PACK_RECIPES = [
    {
        label: 'Neutral Narrator',
        output_name: 'starter_neutral_narrator',
        voice_prompt: 'female, middle-aged, moderate pitch, british accent',
        sample_text: 'This is the neutral narrator voice for Draft to Take.',
    },
    {
        label: 'Warm Female Adult',
        output_name: 'starter_warm_female_adult',
        voice_prompt: 'female, young adult, moderate pitch, american accent',
        sample_text: 'This is a warm female adult voice for character dialogue.',
    },
    {
        label: 'Warm Male Adult',
        output_name: 'starter_warm_male_adult',
        voice_prompt: 'male, middle-aged, low pitch, american accent',
        sample_text: 'This is a warm male adult voice for character dialogue.',
    },
    {
        label: 'Young Female',
        output_name: 'starter_young_female',
        voice_prompt: 'female, teenager, high pitch, canadian accent',
        sample_text: 'This is a young female voice for lighter dialogue moments.',
    },
    {
        label: 'Young Male',
        output_name: 'starter_young_male',
        voice_prompt: 'male, teenager, moderate pitch, australian accent',
        sample_text: 'This is a young male voice for energetic dialogue moments.',
    },
    {
        label: 'Elderly Storyteller',
        output_name: 'starter_elderly_storyteller',
        voice_prompt: 'male, elderly, low pitch, british accent',
        sample_text: 'This is an elderly storyteller voice for slower narration.',
    },
];

const ASSET_LIBRARY_BULK_CHUNK_SIZE = 500;

const SYNTHETIC_VOICE_PRESETS = [
    {
        id: 'young-adult-male-very-low',
        label: 'Young adult male very low pitch',
        gender: 'male',
        age: 'young adult',
        pitch: 'very low pitch',
    },
    {
        id: 'young-adult-male-low',
        label: 'Young adult male low pitch',
        gender: 'male',
        age: 'young adult',
        pitch: 'low pitch',
    },
    {
        id: 'young-adult-male-moderate',
        label: 'Young adult male moderate pitch',
        gender: 'male',
        age: 'young adult',
        pitch: 'moderate pitch',
    },
    {
        id: 'middle-aged-male-low',
        label: 'Middle-aged male low pitch',
        gender: 'male',
        age: 'middle-aged',
        pitch: 'low pitch',
    },
    {
        id: 'middle-aged-male-moderate',
        label: 'Middle-aged male moderate pitch',
        gender: 'male',
        age: 'middle-aged',
        pitch: 'moderate pitch',
    },
    {
        id: 'elderly-male-low',
        label: 'Elderly male low pitch',
        gender: 'male',
        age: 'elderly',
        pitch: 'low pitch',
    },
    {
        id: 'teenager-female-high',
        label: 'Teenager female high pitch',
        gender: 'female',
        age: 'teenager',
        pitch: 'high pitch',
    },
    {
        id: 'young-adult-female-low',
        label: 'Young adult female low pitch',
        gender: 'female',
        age: 'young adult',
        pitch: 'low pitch',
    },
    {
        id: 'young-adult-female-moderate',
        label: 'Young adult female moderate pitch',
        gender: 'female',
        age: 'young adult',
        pitch: 'moderate pitch',
    },
    {
        id: 'young-adult-female-high',
        label: 'Young adult female high pitch',
        gender: 'female',
        age: 'young adult',
        pitch: 'high pitch',
    },
    {
        id: 'middle-aged-female-low',
        label: 'Middle-aged female low pitch',
        gender: 'female',
        age: 'middle-aged',
        pitch: 'low pitch',
    },
    {
        id: 'middle-aged-female-moderate',
        label: 'Middle-aged female moderate pitch',
        gender: 'female',
        age: 'middle-aged',
        pitch: 'moderate pitch',
    },
    {
        id: 'elderly-female-low',
        label: 'Elderly female low pitch',
        gender: 'female',
        age: 'elderly',
        pitch: 'low pitch',
    },
];

export function chunkAssetLibraryIds(ids = [], size = ASSET_LIBRARY_BULK_CHUNK_SIZE) {
    const chunks = [];
    for (let index = 0; index < ids.length; index += size) {
        chunks.push(ids.slice(index, index + size));
    }
    return chunks;
}

export function normalizeLibraryFilterForState(value = 'all', filters = []) {
    const raw = String(value || 'all').trim() || 'all';
    const candidates = [raw, raw.replace(/-/g, '_'), raw.replace(/_/g, '-')];
    return candidates.find((candidate) => filters.some((filter) => filter.id === candidate)) || 'all';
}

export function getSyntheticVoicePresetById(presetId = '') {
    return SYNTHETIC_VOICE_PRESETS.find((preset) => preset.id === presetId) || null;
}

export function formatSyntheticVoiceNamePart(value = '') {
    return String(value || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
        .join(' ');
}

export function slugifySyntheticVoiceAssetName(value = '') {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        || 'reusable_voice';
}

export function getVoiceLibraryTimestamp(item = {}) {
    const numericTimestamp = Number(item.created_time || item.createdTime || item.mtime_epoch || 0);
    if (Number.isFinite(numericTimestamp) && numericTimestamp > 0) {
        return numericTimestamp * 1000;
    }
    const timestamp = item.created_at
        || item.createdAt
        || item.updated_at
        || item.updatedAt
        || item.modified_at
        || item.modifiedAt
        || item.mtime
        || item.last_modified
        || item.lastModified;
    const parsed = Date.parse(timestamp);
    return Number.isFinite(parsed) ? parsed : 0;
}

export function normalizeVoiceAttributeValue(value = '') {
    return String(value || '')
        .toLowerCase()
        .replace(/[_-]+/g, ' ')
        .replace(/[^a-z0-9\s]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function findVoiceAttributeInText(text = '', options = []) {
    const haystack = ` ${normalizeVoiceAttributeValue(text)} `;
    const candidates = options
        .map((option) => option.id)
        .filter((id) => id && id !== 'all' && id !== 'unknown')
        .sort((left, right) => right.length - left.length);
    return candidates.find((id) => haystack.includes(` ${normalizeVoiceAttributeValue(id)} `)) || 'unknown';
}

export function getVoiceAttributeOptionLabel(kind = '', value = '') {
    const normalized = normalizeVoiceAttributeValue(value);
    const options = VOICE_ATTRIBUTE_FILTER_OPTIONS[kind] || [];
    const match = options.find((option) => normalizeVoiceAttributeValue(option.id) === normalized);
    return match?.label || value || '';
}
