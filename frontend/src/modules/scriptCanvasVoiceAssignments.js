import { extractScriptCanvasSoundMarkersFromText } from './scriptCanvasUtils.js?v=2026-12-06-powerhouse-220';
import { ensureTimelineState } from './timelineEditorShared.js';
import {
    SCRIPT_CANVAS_CAST_FAVORITE_STORAGE_KEY,
    SCRIPT_CANVAS_CAST_RECENT_STORAGE_KEY,
    SCRIPT_CANVAS_VOICE_ASSIGNMENT_ATTRIBUTE_FILTER_OPTIONS,
    SCRIPT_CANVAS_VOICE_ASSIGNMENT_INITIAL_LIMIT,
    SCRIPT_CANVAS_VOICE_ASSIGNMENT_LOAD_INCREMENT,
    SCRIPT_CANVAS_VOICE_ASSIGNMENT_VIEWS,
    ensureScriptCanvasVoiceLibraryState,
    findScriptCanvasVoiceAttributeInText,
    getScriptCanvasVoiceAttributeFilterLabel,
    normalizeScriptCanvasVoiceFilterValue,
} from './scriptCanvasVoiceShared.js';

export function matchesScriptCanvasVoiceSearch(searchText = '', query = '') {
    const tokens = String(query || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (!tokens.length) {
        return true;
    }
    const haystackTokens = String(searchText || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    return tokens.every((token) => haystackTokens.some((candidate) => candidate.startsWith(token)));
}

IndexTTSApp.prototype.getScriptCanvasStoredCastLabels = function(storageKey, fallbackProperty) {
    if (Array.isArray(this[fallbackProperty])) {
        return this[fallbackProperty].filter(Boolean);
    }

    try {
        const parsed = JSON.parse(localStorage.getItem(storageKey) || '[]');
        this[fallbackProperty] = Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch (error) {
        console.warn('Failed to load Script Canvas cast labels:', error);
        this[fallbackProperty] = [];
    }

    return this[fallbackProperty];
};

IndexTTSApp.prototype.setScriptCanvasStoredCastLabels = function(storageKey, fallbackProperty, labels = []) {
    const normalized = Array.from(new Set((Array.isArray(labels) ? labels : []).filter(Boolean))).slice(0, 40);
    this[fallbackProperty] = normalized;
    try {
        localStorage.setItem(storageKey, JSON.stringify(normalized));
    } catch (error) {
        console.warn('Failed to save Script Canvas cast labels:', error);
    }
    return normalized;
};

IndexTTSApp.prototype.getScriptCanvasRecentCastLabels = function() {
    return this.getScriptCanvasStoredCastLabels(
        SCRIPT_CANVAS_CAST_RECENT_STORAGE_KEY,
        'scriptCanvasRecentCastLabels',
    );
};

IndexTTSApp.prototype.rememberScriptCanvasRecentCast = function(label) {
    const normalizedLabel = String(label || '').trim();
    if (!normalizedLabel) {
        return [];
    }

    const labels = [
        normalizedLabel,
        ...this.getScriptCanvasRecentCastLabels().filter((item) => item !== normalizedLabel),
    ];
    return this.setScriptCanvasStoredCastLabels(
        SCRIPT_CANVAS_CAST_RECENT_STORAGE_KEY,
        'scriptCanvasRecentCastLabels',
        labels,
    );
};

IndexTTSApp.prototype.getScriptCanvasFavoriteCastLabels = function() {
    return this.getScriptCanvasStoredCastLabels(
        SCRIPT_CANVAS_CAST_FAVORITE_STORAGE_KEY,
        'scriptCanvasFavoriteCastLabels',
    );
};

IndexTTSApp.prototype.toggleScriptCanvasCastFavorite = function(label) {
    const normalizedLabel = String(label || '').trim();
    if (!normalizedLabel) {
        return [];
    }

    const favorites = new Set(this.getScriptCanvasFavoriteCastLabels());
    if (favorites.has(normalizedLabel)) {
        favorites.delete(normalizedLabel);
    } else {
        favorites.add(normalizedLabel);
    }

    return this.setScriptCanvasStoredCastLabels(
        SCRIPT_CANVAS_CAST_FAVORITE_STORAGE_KEY,
        'scriptCanvasFavoriteCastLabels',
        Array.from(favorites),
    );
};

IndexTTSApp.prototype.getScriptCanvasSoundCueKindForLabel = function(label = '') {
    const key = this.normalizeScriptCanvasSpeakerKey
        ? this.normalizeScriptCanvasSpeakerKey(label)
        : String(label || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!key) {
        return '';
    }

    const sfxLabels = new Set([
        'sfx',
        'fx',
        'foley',
        'sound',
        'sounds',
        'soundeffect',
        'soundeffects',
        'soundcue',
        'soundcues',
    ]);
    const ambienceLabels = new Set([
        'ambience',
        'ambiance',
        'ambient',
        'background',
        'backgroundambience',
        'backgroundambiance',
        'bg',
        'roomtone',
        'roomtones',
    ]);
    const musicLabels = new Set([
        'music',
        'score',
        'soundtrack',
        'musicbed',
        'bed',
        'beds',
        'underscore',
    ]);

    if (sfxLabels.has(key)) {
        return 'sfx';
    }
    if (ambienceLabels.has(key)) {
        return 'ambience';
    }
    if (musicLabels.has(key)) {
        return 'music';
    }
    return '';
};

IndexTTSApp.prototype.isScriptCanvasSoundCueSpeakerLabel = function(label = '') {
    return Boolean(this.getScriptCanvasSoundCueKindForLabel?.(label));
};

IndexTTSApp.prototype.extractScriptCanvasSoundCueLineMarkers = function(label = '', text = '') {
    const kind = this.getScriptCanvasSoundCueKindForLabel?.(label);
    const sourceText = String(text || '').trim();
    if (!kind || !sourceText) {
        return [];
    }

    const markerSource = /\[\[[\s\S]+?\]\]/.test(sourceText)
        ? sourceText
        : `[[${kind.toUpperCase()}: ${sourceText}]]`;
    return extractScriptCanvasSoundMarkersFromText(markerSource);
};

IndexTTSApp.prototype.getScriptCanvasEditorSpeakerLabels = function() {
    const editor = document.getElementById('script-canvas-editor');
    const labels = this.parseScriptCanvasSpeakerLines(editor?.value || '')
        .map((line) => String(line?.speakerLabel || '').trim())
        .filter((label) => label && !this.isScriptCanvasSoundCueSpeakerLabel?.(label));
    return Array.from(new Set(labels));
};

IndexTTSApp.prototype.getScriptCanvasSpeakerLabelsFromChapters = function(chapters = []) {
    const labels = [];
    const seen = new Set();
    const addLabel = (label = '') => {
        const trimmedLabel = String(label || '').trim();
        const key = this.normalizeScriptCanvasSpeakerKey(trimmedLabel);
        if (!trimmedLabel || !key || seen.has(key) || this.isScriptCanvasSoundCueSpeakerLabel?.(trimmedLabel)) {
            return;
        }
        seen.add(key);
        labels.push(trimmedLabel);
    };

    (Array.isArray(chapters) ? chapters : []).forEach((chapter) => {
        (Array.isArray(chapter?.scenes) ? chapter.scenes : []).forEach((scene) => {
            this.parseScriptCanvasSpeakerLines(scene?.content || '').forEach((line) => {
                addLabel(line?.speakerLabel);
            });
        });
    });

    return labels;
};

IndexTTSApp.prototype.getScriptCanvasVoiceReadiness = function(options = {}) {
    ensureScriptCanvasVoiceLibraryState(this);
    const providedLabels = Array.isArray(options.roleLabels)
        ? options.roleLabels
        : null;
    const chapterLabels = !providedLabels && Array.isArray(options.chapters)
        ? this.getScriptCanvasSpeakerLabelsFromChapters(options.chapters)
        : null;
    const sourceLabels = providedLabels || chapterLabels || this.getScriptCanvasEditorSpeakerLabels();
    const roleLabels = [];
    const seenLabels = new Set();
    (Array.isArray(sourceLabels) ? sourceLabels : []).forEach((label) => {
        const trimmedLabel = String(label || '').trim();
        const key = this.normalizeScriptCanvasSpeakerKey(trimmedLabel);
        if (!trimmedLabel || !key || seenLabels.has(key) || this.isScriptCanvasSoundCueSpeakerLabel?.(trimmedLabel)) {
            return;
        }
        seenLabels.add(key);
        roleLabels.push(trimmedLabel);
    });

    const roleRows = roleLabels.map((label) => {
        const key = this.normalizeScriptCanvasSpeakerKey(label);
        const assigned = this.getScriptCanvasAssignedVoiceForLabel(label);
        const directChoice = assigned ? null : this.findScriptCanvasSpeakerChoice(label);
        const status = assigned
            ? 'assigned'
            : directChoice
                ? 'matched'
                : 'missing';

        return {
            label,
            key,
            status,
            assigned,
            directChoice,
        };
    });
    const missingRows = roleRows.filter((row) => row.status === 'missing');
    const readyRows = roleRows.filter((row) => row.status === 'assigned' || row.status === 'matched');

    return {
        roleRows,
        roleLabels,
        missingRows,
        missingLabels: missingRows.map((row) => row.label),
        readyRows,
        readyLabels: readyRows.map((row) => row.label),
        missingCount: missingRows.length,
        readyCount: readyRows.length,
        totalCount: roleRows.length,
    };
};

IndexTTSApp.prototype.dismissScriptCanvasImportVoicePrompt = function() {
    if (!this.scriptCanvasState.scriptCanvasImportVoicePrompt) {
        return;
    }
    this.scriptCanvasState.scriptCanvasImportVoicePrompt = {
        ...this.scriptCanvasState.scriptCanvasImportVoicePrompt,
        dismissed: true,
    };
    this.renderScriptCanvasLinePreview?.();
};

IndexTTSApp.prototype.promptScriptCanvasMissingVoiceAssignments = function(options = {}) {
    ensureScriptCanvasVoiceLibraryState(this);
    const readiness = this.getScriptCanvasVoiceReadiness(options);
    if (!readiness.missingCount) {
        return false;
    }

    if (!Array.isArray(this.voiceLibraryState.speakers) || this.voiceLibraryState.speakers.length === 0) {
        this.voiceLibraryState.starterVoicePackDismissed = false;
        localStorage.removeItem('draftToTakeStarterVoicePackDismissed');
        this.showNotification?.(
            'Prepare a voice before generating',
            'Create a starter voice pack, import a voice, or prepare one source clip before generating Script Canvas audio.',
            'warning',
        );
        this.switchPage?.('voices', { voiceLibraryMode: 'home' });
        this.renderStarterVoicePackPrompt?.();
        return true;
    }

    const roleList = this.formatCompactList?.(readiness.roleLabels, 4)
        || readiness.roleLabels.slice(0, 4).join(', ');
    const missingList = this.formatCompactList?.(readiness.missingLabels, 4)
        || readiness.missingLabels.slice(0, 4).join(', ');
    const message = roleList
        ? `Your script roles can stay as ${roleList}. Pick prepared voices for ${missingList || 'the missing roles'} in the Voice Workbench.`
        : 'Pick prepared voices for the missing script roles in the Voice Workbench.';

    this.showNotification?.('Assign voices before generating', message, 'warning');
    this.openScriptCanvasVoiceAssignmentModal?.(readiness.missingLabels[0] || '');
    return true;
};

IndexTTSApp.prototype.getScriptCanvasCastChoiceSearchText = function(choice = {}) {
    const profile = choice.profile || choice.character || {};
    const speaker = choice.speaker || {};
    const origin = this.getScriptCanvasVoiceChoiceOrigin?.(choice);
    const attributes = this.getScriptCanvasVoiceChoiceAttributes?.(choice) || {};
    return [
        choice.label,
        choice.filename,
        speaker.name,
        speaker.voice_origin,
        speaker.voice_origin_label,
        speaker.voice_origin_engine,
        origin?.label,
        origin?.code,
        attributes.gender,
        attributes.age,
        attributes.pitch,
        attributes.accent,
        this.getScriptCanvasVoiceChoiceAttributeSummary?.(choice),
        ...(Array.isArray(speaker.asset_library_tags) ? speaker.asset_library_tags : []),
        ...(Array.isArray(speaker.asset_library_badges) ? speaker.asset_library_badges : []),
        profile.speaking_style,
        profile.speakingStyle,
        profile.rhythm,
        ...(Array.isArray(profile.example_lines) ? profile.example_lines : []),
        ...(Array.isArray(profile.exampleLines) ? profile.exampleLines : []),
        profile.catchphrases,
        profile.avoid_wording,
        profile.avoidWording,
        profile.comedy_function,
        profile.comedyFunction,
        profile.emotional_range,
        profile.emotionalRange,
        profile.relationship_notes,
        profile.relationshipNotes,
        profile.scene_role,
        profile.sceneRole,
        profile.best_use,
        profile.bestUse,
        ...(Array.isArray(profile.role_aliases) ? profile.role_aliases : []),
        ...(Array.isArray(profile.roleAliases) ? profile.roleAliases : []),
    ].filter(Boolean).join(' ').toLowerCase();
};

IndexTTSApp.prototype.getScriptCanvasCastSuggestions = function(choices = [], selected = new Set()) {
    const scriptLabels = this.getScriptCanvasEditorSpeakerLabels();
    const availableByKey = new Map(choices.map((choice) => [
        this.normalizeScriptCanvasSpeakerKey(choice.label),
        choice,
    ]));
    const suggestedKeys = new Set();
    const missingLabels = [];

    scriptLabels.forEach((label) => {
        const key = this.normalizeScriptCanvasSpeakerKey(label);
        if (this.getScriptCanvasAssignedVoiceForLabel?.(label)) {
            return;
        }
        const exactChoice = availableByKey.get(key);
        if (exactChoice) {
            if (!selected.has(exactChoice.label)) {
                suggestedKeys.add(key);
            }
            return;
        }
        missingLabels.push(label);
    });

    missingLabels.forEach((missingLabel) => {
        const missingKey = this.normalizeScriptCanvasSpeakerKey(missingLabel);
        choices.forEach((choice) => {
            if (selected.has(choice.label)) {
                return;
            }
            const choiceKey = this.normalizeScriptCanvasSpeakerKey(choice.label);
            const searchText = this.normalizeScriptCanvasSpeakerKey(this.getScriptCanvasCastChoiceSearchText(choice));
            if (choiceKey.includes(missingKey) || missingKey.includes(choiceKey) || searchText.includes(missingKey)) {
                suggestedKeys.add(choiceKey);
            }
        });
    });

    const suggested = choices.filter((choice) => suggestedKeys.has(this.normalizeScriptCanvasSpeakerKey(choice.label)));
    return { scriptLabels, missingLabels, suggested };
};

IndexTTSApp.prototype.normalizeScriptCanvasVoiceAssignments = function(assignments = {}) {
    if (!assignments || typeof assignments !== 'object' || Array.isArray(assignments)) {
        return {};
    }

    return Object.entries(assignments).reduce((normalized, [rawKey, rawValue]) => {
        const value = rawValue && typeof rawValue === 'object'
            ? rawValue
            : { filename: rawValue };
        const speakerLabel = String(
            value.speakerLabel
            || value.speaker_label
            || value.label
            || rawKey
            || ''
        ).trim();
        const filename = String(
            value.filename
            || value.voiceFilename
            || value.voice_filename
            || ''
        ).trim();
        const voiceLabel = String(value.voiceLabel || value.voice_label || '').trim();
        const key = this.normalizeScriptCanvasSpeakerKey(speakerLabel || rawKey);
        if (!key || !filename) {
            return normalized;
        }
        normalized[key] = {
            speakerLabel: speakerLabel || rawKey,
            filename,
            voiceLabel,
        };
        return normalized;
    }, {});
};

IndexTTSApp.prototype.getScriptCanvasVoiceAssignments = function() {
    this.scriptCanvasState.scriptCanvasVoiceAssignments = this.normalizeScriptCanvasVoiceAssignments(this.scriptCanvasState.scriptCanvasVoiceAssignments || {});
    return this.scriptCanvasState.scriptCanvasVoiceAssignments;
};

IndexTTSApp.prototype.findScriptCanvasSpeakerChoice = function(identifier = '') {
    const rawIdentifier = String(identifier || '').trim();
    const targetKey = this.normalizeScriptCanvasSpeakerKey(rawIdentifier);
    if (!targetKey) {
        return null;
    }
    return this.getScriptCanvasSpeakerChoices().find((choice) => {
        const labelKey = this.normalizeScriptCanvasSpeakerKey(choice.label);
        const filenameKey = this.normalizeScriptCanvasSpeakerKey(choice.filename);
        return choice.filename === rawIdentifier || labelKey === targetKey || filenameKey === targetKey;
    }) || null;
};

IndexTTSApp.prototype.getScriptCanvasAssignedVoiceForLabel = function(label = '') {
    const speakerLabel = String(label || '').trim();
    const targetKey = this.normalizeScriptCanvasSpeakerKey(speakerLabel);
    if (!targetKey) {
        return null;
    }
    const assignment = this.getScriptCanvasVoiceAssignments()[targetKey];
    if (!assignment?.filename) {
        return null;
    }
    const choice = this.findScriptCanvasSpeakerChoice(assignment.filename);
    return {
        ...(choice || {}),
        label: speakerLabel,
        filename: assignment.filename,
        assignedVoiceLabel: assignment.voiceLabel || choice?.label || assignment.filename,
        assignedSpeakerLabel: speakerLabel,
        assignment,
    };
};

IndexTTSApp.prototype.syncScriptCanvasVoiceAssignmentToTimeline = async function(speakerLabel = '', choice = {}) {
    ensureTimelineState(this);
    const label = String(speakerLabel || '').trim();
    const targetKey = this.normalizeScriptCanvasSpeakerKey(label);
    const filename = String(choice?.filename || '').trim();
    const projectId = String(this.timelineState.currentTimelineProjectId || this.timelineState.currentTimelineProject?.project_id || '').trim();
    if (!targetKey || !filename || !projectId || !this.timelineState.currentTimelineProject?.tracks?.length) {
        return { updatedCount: 0, lockedCount: 0 };
    }

    const activeChapter = this.getSelectedScriptCanvasChapter?.();
    const activeScene = this.getSelectedScriptCanvasScene?.(activeChapter);
    const editorText = document.getElementById('script-canvas-editor')?.value;
    const sourceSceneText = activeScene?.id === this.scriptCanvasState.selectedScriptCanvasSceneId
        ? (editorText ?? activeScene?.content ?? '')
        : (activeScene?.content || '');
    const activeSceneLines = this.parseScriptCanvasSpeakerLines?.(sourceSceneText) || [];
    const getLineLabel = (segment = {}) => {
        const source = this.getScriptCanvasSegmentSource?.(segment);
        if (
            source?.sceneId
            && activeScene?.id
            && source.sceneId === activeScene.id
            && Number.isInteger(source.lineIndex)
            && activeSceneLines[source.lineIndex]?.speakerLabel
        ) {
            return activeSceneLines[source.lineIndex].speakerLabel;
        }
        return '';
    };

    const updates = [];
    let lockedCount = 0;
    (this.timelineState.currentTimelineProject.tracks || []).forEach((track) => {
        const trackKind = String(track?.track_type || 'dialogue').toLowerCase();
        if (trackKind && trackKind !== 'dialogue') {
            return;
        }
        (track?.segments || []).forEach((segment) => {
            const segmentKind = String(segment?.segment_type || trackKind || 'dialogue').toLowerCase();
            if (segmentKind && segmentKind !== 'dialogue') {
                return;
            }
            const roleLabel = getLineLabel(segment) || track?.track_name || track?.name || '';
            if (this.normalizeScriptCanvasSpeakerKey(roleLabel) !== targetKey) {
                return;
            }
            if (segment?.locked) {
                lockedCount += 1;
                return;
            }
            const alreadyLinked = String(segment?.speaker_filename || '').trim() === filename;
            if (alreadyLinked && !segment?.audio_filename) {
                return;
            }
            updates.push({
                trackId: track.track_id,
                segmentId: segment.segment_id,
                body: {
                    speaker_filename: filename,
                    audio_filename: alreadyLinked ? segment.audio_filename || null : null,
                    quality_verdict: null,
                    quality_score: null,
                    quality_recommendations: [],
                    audio_health: null,
                    judge_report: null,
                    quality_reported_filename: null,
                },
            });
        });
    });

    if (!updates.length) {
        return { updatedCount: 0, lockedCount };
    }

    for (const update of updates) {
        const response = await this.apiRequest(
            `/timeline/${projectId}/tracks/${update.trackId}/segments/${update.segmentId}/properties`,
            {
                method: 'PUT',
                body: JSON.stringify(update.body),
            },
        );
        if (response?.segment) {
            this.replaceTimelineSegmentInCurrentProject?.(update.trackId, update.segmentId, response.segment);
        }
    }

    if (this.scriptCanvasState.scriptCanvasAudioQualityReports instanceof Map) {
        this.scriptCanvasState.scriptCanvasAudioQualityReports.clear();
    }
    await this.loadTimelineProject?.(projectId);
    this.timelineState.timelineExportDirty = true;
    this.renderScriptCanvasLinePreview?.();
    this.renderScriptCanvasTimelineSummary?.();
    this.renderTimelineProject?.();

    this.showNotification?.(
        'Timeline voices updated',
        `${updates.length} unlocked clip${updates.length === 1 ? '' : 's'} will regenerate with ${choice.label || filename}.${lockedCount ? ` ${lockedCount} locked take${lockedCount === 1 ? '' : 's'} kept the old voice.` : ''}`,
        'info',
    );
    return { updatedCount: updates.length, lockedCount };
};

IndexTTSApp.prototype.assignScriptCanvasVoiceToLabel = function(speakerLabel = '', voiceIdentifier = '') {
    const label = String(speakerLabel || '').trim();
    const choice = this.findScriptCanvasSpeakerChoice(voiceIdentifier);
    const key = this.normalizeScriptCanvasSpeakerKey(label);
    if (!label || !key || !choice?.filename) {
        this.showNotification?.('Warning', 'Choose a script label and a prepared voice first.', 'warning');
        return false;
    }

    const assignments = {
        ...this.getScriptCanvasVoiceAssignments(),
        [key]: {
            speakerLabel: label,
            filename: choice.filename,
            voiceLabel: choice.label,
        },
    };
    this.scriptCanvasState.scriptCanvasVoiceAssignments = assignments;
    this.scriptCanvasState.scriptCanvasPendingVoiceAssignmentLabel = '';
    this.rememberScriptCanvasRecentCast?.(choice.label);
    this.scheduleDraftSessionPersist?.();
    this.renderScriptCanvasCastOptions?.();
    this.renderScriptCanvasLinePreview?.();
    this.renderScriptCanvasBookNarratorVoicePicker?.();
    if (this.scriptCanvasState.scriptCanvasVoiceAssignmentModalOpen) {
        this.renderScriptCanvasVoiceAssignmentModal?.();
    }
    this.showNotification?.('Voice assigned', `${label} will use ${choice.label}.`, 'success');
    this.syncScriptCanvasVoiceAssignmentToTimeline?.(label, choice).catch((error) => {
        console.error('Failed to sync Script Canvas voice assignment to timeline:', error);
        this.showNotification?.(
            'Timeline voice sync failed',
            error.message || 'The assignment was saved, but existing placed clips could not be updated.',
            'warning',
        );
    });
    return true;
};

IndexTTSApp.prototype.clearScriptCanvasVoiceAssignment = function(speakerLabel = '') {
    const key = this.normalizeScriptCanvasSpeakerKey(speakerLabel);
    if (!key) {
        return false;
    }
    const assignments = { ...this.getScriptCanvasVoiceAssignments() };
    delete assignments[key];
    this.scriptCanvasState.scriptCanvasVoiceAssignments = assignments;
    if (this.normalizeScriptCanvasSpeakerKey(this.scriptCanvasState.scriptCanvasPendingVoiceAssignmentLabel) === key) {
        this.scriptCanvasState.scriptCanvasPendingVoiceAssignmentLabel = '';
    }
    this.scheduleDraftSessionPersist?.();
    this.renderScriptCanvasCastOptions?.();
    this.renderScriptCanvasLinePreview?.();
    this.renderScriptCanvasBookNarratorVoicePicker?.();
    if (this.scriptCanvasState.scriptCanvasVoiceAssignmentModalOpen) {
        this.renderScriptCanvasVoiceAssignmentModal?.();
    }
    return true;
};

IndexTTSApp.prototype.getScriptCanvasVoiceAssignmentRows = function() {
    const readiness = this.getScriptCanvasVoiceReadiness();
    const pinnedRole = this.scriptCanvasState.scriptCanvasVoiceAssignmentModalOpen
        ? String(this.scriptCanvasState.scriptCanvasVoiceAssignmentRole || '').trim()
        : '';
    const pinnedKey = this.normalizeScriptCanvasSpeakerKey(pinnedRole);
    if (!pinnedRole || readiness.roleRows.some((row) => row.key === pinnedKey)) {
        return readiness.roleRows;
    }
    return this.getScriptCanvasVoiceReadiness({
        roleLabels: [...readiness.roleLabels, pinnedRole],
    }).roleRows;
};

IndexTTSApp.prototype.getScriptCanvasVoiceAssignmentActiveRole = function(roleRows = []) {
    const activeKey = this.normalizeScriptCanvasSpeakerKey(this.scriptCanvasState.scriptCanvasVoiceAssignmentRole);
    return roleRows.find((row) => row.key === activeKey) || roleRows.find((row) => row.status === 'missing') || roleRows[0] || null;
};

IndexTTSApp.prototype.openScriptCanvasVoiceAssignmentModal = function(roleLabel = '') {
    const modal = document.getElementById('script-canvas-voice-assignment-modal');
    if (!modal) {
        this.showNotification?.('Voice Workbench', 'The voice assignment workspace is not available on this screen.', 'warning');
        return;
    }

    const roleRows = this.getScriptCanvasVoiceAssignmentRows();
    const requestedKey = this.normalizeScriptCanvasSpeakerKey(roleLabel || this.scriptCanvasState.scriptCanvasPendingVoiceAssignmentLabel || this.scriptCanvasState.scriptCanvasVoiceAssignmentRole);
    const requestedRole = requestedKey ? roleRows.find((row) => row.key === requestedKey) : null;
    const defaultRole = requestedRole || roleRows.find((row) => row.status === 'missing') || roleRows[0] || null;

    this.scriptCanvasState.scriptCanvasVoiceAssignmentRole = defaultRole?.label || roleLabel || '';
    this.scriptCanvasState.scriptCanvasPendingVoiceAssignmentLabel = this.scriptCanvasState.scriptCanvasVoiceAssignmentRole;
    this.scriptCanvasState.scriptCanvasVoiceAssignmentVisibleLimit = SCRIPT_CANVAS_VOICE_ASSIGNMENT_INITIAL_LIMIT;
    this.scriptCanvasState.scriptCanvasVoiceAssignmentModalOpen = true;
    modal.classList.add('show');
    modal.setAttribute('aria-hidden', 'false');
    this.renderScriptCanvasVoiceAssignmentModal({ focusSearch: true });
};

IndexTTSApp.prototype.closeScriptCanvasVoiceAssignmentModal = function() {
    const modal = document.getElementById('script-canvas-voice-assignment-modal');
    if (!modal) {
        return;
    }

    this.scriptCanvasState.scriptCanvasVoiceAssignmentModalOpen = false;
    this.scriptCanvasState.scriptCanvasPendingVoiceAssignmentLabel = '';
    modal.classList.remove('show');
    modal.setAttribute('aria-hidden', 'true');
};

IndexTTSApp.prototype.getScriptCanvasVoiceChoiceTimestamp = function(choice = {}) {
    if (typeof this.getSpeakerRecencyTimestamp === 'function') {
        const timestamp = this.getSpeakerRecencyTimestamp(choice.speaker || {});
        if (Number.isFinite(timestamp) && timestamp > 0) {
            return timestamp;
        }
    }

    const speaker = choice.speaker || {};
    const asset = speaker.asset_library_item || speaker.assetLibraryItem || {};
    const candidates = [
        speaker.created_time,
        speaker.createdTime,
        speaker.modified_time,
        speaker.modifiedTime,
        speaker.updated_at,
        speaker.updatedAt,
        asset.created_at,
        asset.createdAt,
        asset.updated_at,
        asset.updatedAt,
    ];

    return candidates.reduce((latest, value) => {
        if (!value) {
            return latest;
        }
        const timestamp = new Date(value).getTime();
        return Number.isFinite(timestamp) ? Math.max(latest, timestamp) : latest;
    }, 0);
};

IndexTTSApp.prototype.sortScriptCanvasVoiceAssignmentChoices = function(choices = []) {
    const sortMode = this.scriptCanvasState.scriptCanvasVoiceAssignmentSort || 'name';
    return [...choices].sort((choiceA, choiceB) => {
        if (sortMode === 'newest') {
            const recencyDelta = this.getScriptCanvasVoiceChoiceTimestamp(choiceB) - this.getScriptCanvasVoiceChoiceTimestamp(choiceA);
            if (recencyDelta) {
                return recencyDelta;
            }
        }
        if (sortMode === 'filename') {
            const filenameDelta = String(choiceA.filename || '').localeCompare(String(choiceB.filename || ''));
            if (filenameDelta) {
                return filenameDelta;
            }
        }
        return String(choiceA.label || '').localeCompare(String(choiceB.label || ''));
    });
};

IndexTTSApp.prototype.getScriptCanvasVoiceChoiceOrigin = function(choice = {}) {
    const speaker = choice.speaker || choice;
    return this.getSpeakerVoiceOrigin?.(speaker) || {
        code: 'audio_clone',
        type: 'audio-clone',
        label: 'Audio Clone',
        description: 'Cloned or prepared from source audio.',
        iconClass: 'fa-microphone-lines',
    };
};

IndexTTSApp.prototype.getScriptCanvasVoiceChoiceAttribute = function(choice = {}, kind = '') {
    const speaker = choice.speaker || choice;
    if (typeof this.getSpeakerVoiceAttribute === 'function') {
        return this.getSpeakerVoiceAttribute(speaker, kind);
    }
    const profile = choice.profile || choice.character || {};
    const metadata = speaker.voice_metadata || speaker.voiceMetadata || {};
    return findScriptCanvasVoiceAttributeInText([
        speaker.filename,
        speaker.name,
        choice.label,
        metadata.voice_prompt,
        metadata.prompt,
        profile.speaking_style,
        profile.speakingStyle,
    ].filter(Boolean).join(' '), SCRIPT_CANVAS_VOICE_ASSIGNMENT_ATTRIBUTE_FILTER_OPTIONS[kind] || []);
};

IndexTTSApp.prototype.getScriptCanvasVoiceChoiceAttributes = function(choice = {}) {
    return {
        gender: this.getScriptCanvasVoiceChoiceAttribute(choice, 'gender'),
        age: this.getScriptCanvasVoiceChoiceAttribute(choice, 'age'),
        pitch: this.getScriptCanvasVoiceChoiceAttribute(choice, 'pitch'),
        accent: this.getScriptCanvasVoiceChoiceAttribute(choice, 'accent'),
    };
};

IndexTTSApp.prototype.getScriptCanvasVoiceChoiceAttributeSummary = function(choice = {}) {
    const speaker = choice.speaker || choice;
    if (typeof this.formatSpeakerVoiceAttributeSummary === 'function') {
        return this.formatSpeakerVoiceAttributeSummary(speaker);
    }
    const parts = Object.entries(this.getScriptCanvasVoiceChoiceAttributes(choice))
        .filter(([, value]) => value && value !== 'unknown')
        .map(([kind, value]) => getScriptCanvasVoiceAttributeFilterLabel(kind, value));
    return parts.length ? parts.join(' | ') : 'Attributes not set';
};

IndexTTSApp.prototype.getScriptCanvasVoiceAssignmentAttributeFilters = function() {
    return {
        gender: 'all',
        age: 'all',
        pitch: 'all',
        accent: 'all',
        ...(this.scriptCanvasState.scriptCanvasVoiceAssignmentAttributeFilters || {}),
    };
};

IndexTTSApp.prototype.setScriptCanvasVoiceAssignmentAttributeFilter = function(kind = '', value = 'all') {
    const options = SCRIPT_CANVAS_VOICE_ASSIGNMENT_ATTRIBUTE_FILTER_OPTIONS[kind];
    if (!options) {
        return;
    }
    const normalizedValue = normalizeScriptCanvasVoiceFilterValue(value) || 'all';
    const isAllowed = options.some((option) => normalizeScriptCanvasVoiceFilterValue(option.id) === normalizedValue);
    this.scriptCanvasState.scriptCanvasVoiceAssignmentAttributeFilters = {
        ...this.getScriptCanvasVoiceAssignmentAttributeFilters(),
        [kind]: isAllowed ? normalizedValue : 'all',
    };
    localStorage.setItem(
        'draftToTakeScriptCanvasVoiceAssignmentAttributeFilters',
        JSON.stringify(this.scriptCanvasState.scriptCanvasVoiceAssignmentAttributeFilters),
    );
    this.scriptCanvasState.scriptCanvasVoiceAssignmentVisibleLimit = SCRIPT_CANVAS_VOICE_ASSIGNMENT_INITIAL_LIMIT;
    this.renderScriptCanvasVoiceAssignmentModal?.();
};

IndexTTSApp.prototype.clearScriptCanvasVoiceAssignmentFilters = function() {
    this.scriptCanvasState.scriptCanvasVoiceAssignmentFilter = 'all';
    this.scriptCanvasState.scriptCanvasVoiceAssignmentAttributeFilters = {
        gender: 'all',
        age: 'all',
        pitch: 'all',
        accent: 'all',
    };
    localStorage.setItem(
        'draftToTakeScriptCanvasVoiceAssignmentAttributeFilters',
        JSON.stringify(this.scriptCanvasState.scriptCanvasVoiceAssignmentAttributeFilters),
    );
    this.scriptCanvasState.scriptCanvasVoiceAssignmentVisibleLimit = SCRIPT_CANVAS_VOICE_ASSIGNMENT_INITIAL_LIMIT;
    this.renderScriptCanvasVoiceAssignmentModal?.();
};

IndexTTSApp.prototype.setScriptCanvasVoiceAssignmentView = function(viewMode = 'list') {
    const nextView = SCRIPT_CANVAS_VOICE_ASSIGNMENT_VIEWS.includes(viewMode) ? viewMode : 'list';
    this.scriptCanvasState.scriptCanvasVoiceAssignmentView = nextView;
    localStorage.setItem('draftToTakeScriptCanvasVoiceAssignmentView', nextView);
    this.renderScriptCanvasVoiceAssignmentModal?.();
};

IndexTTSApp.prototype.renderScriptCanvasVoiceAssignmentModal = function(options = {}) {
    ensureScriptCanvasVoiceLibraryState(this);
    const body = document.getElementById('script-canvas-voice-assignment-modal-body');
    if (!body) {
        return;
    }

    const roleRows = this.getScriptCanvasVoiceAssignmentRows();
    const activeRole = this.getScriptCanvasVoiceAssignmentActiveRole(roleRows);
    if (activeRole && activeRole.label !== this.scriptCanvasState.scriptCanvasVoiceAssignmentRole) {
        this.scriptCanvasState.scriptCanvasVoiceAssignmentRole = activeRole.label;
    }

    const query = String(this.scriptCanvasState.scriptCanvasVoiceAssignmentSearch || '').trim();
    const activeFilter = this.scriptCanvasState.scriptCanvasVoiceAssignmentFilter || 'all';
    const sortMode = this.scriptCanvasState.scriptCanvasVoiceAssignmentSort || 'name';
    const viewMode = SCRIPT_CANVAS_VOICE_ASSIGNMENT_VIEWS.includes(this.scriptCanvasState.scriptCanvasVoiceAssignmentView)
        ? this.scriptCanvasState.scriptCanvasVoiceAssignmentView
        : 'list';
    const activeAttributeFilters = this.getScriptCanvasVoiceAssignmentAttributeFilters();
    const hasActiveFilters = activeFilter !== 'all'
        || Object.values(activeAttributeFilters).some((value) => {
            const normalized = normalizeScriptCanvasVoiceFilterValue(value);
            return normalized && normalized !== 'all';
        });
    const choices = this.sortScriptCanvasVoiceAssignmentChoices(this.getScriptCanvasSpeakerChoices());
    const visibleLimit = Math.max(
        SCRIPT_CANVAS_VOICE_ASSIGNMENT_INITIAL_LIMIT,
        Number(this.scriptCanvasState.scriptCanvasVoiceAssignmentVisibleLimit || SCRIPT_CANVAS_VOICE_ASSIGNMENT_INITIAL_LIMIT),
    );
    const recentKeys = new Set(this.getScriptCanvasRecentCastLabels().map((label) => this.normalizeScriptCanvasSpeakerKey(label)));
    const favoriteKeys = new Set(this.getScriptCanvasFavoriteCastLabels().map((label) => this.normalizeScriptCanvasSpeakerKey(label)));
    const activeAssignment = activeRole?.assigned || activeRole?.directChoice || null;
    const activeAssignmentKey = this.normalizeScriptCanvasSpeakerKey(activeAssignment?.filename || activeAssignment?.label || '');
    const assignedCount = roleRows.filter((row) => row.status === 'assigned' || row.status === 'matched').length;
    const missingCount = roleRows.filter((row) => row.status === 'missing').length;
    const voicesLoading = Boolean(this.voiceLibraryState.speakersLoading);
    const voicesLoadError = String(this.voiceLibraryState.speakersLoadError || '').trim();

    const filteredChoices = choices.filter((choice) => {
        const choiceKey = this.normalizeScriptCanvasSpeakerKey(choice.label);
        const origin = this.getScriptCanvasVoiceChoiceOrigin(choice);
        if (activeFilter === 'recent' && !recentKeys.has(choiceKey)) {
            return false;
        }
        if (activeFilter === 'favorite' && !favoriteKeys.has(choiceKey)) {
            return false;
        }
        if ((activeFilter === 'ai_synth' || activeFilter === 'audio_clone') && origin.code !== activeFilter) {
            return false;
        }
        const attributes = this.getScriptCanvasVoiceChoiceAttributes(choice);
        const matchesAttributes = Object.entries(activeAttributeFilters).every(([kind, filterValue]) => {
            const normalizedFilter = normalizeScriptCanvasVoiceFilterValue(filterValue);
            if (!normalizedFilter || normalizedFilter === 'all') {
                return true;
            }
            return normalizeScriptCanvasVoiceFilterValue(attributes[kind] || 'unknown') === normalizedFilter;
        });
        if (!matchesAttributes) {
            return false;
        }
        if (!query) {
            return true;
        }
        return matchesScriptCanvasVoiceSearch(this.getScriptCanvasCastChoiceSearchText(choice), query);
    });
    const visibleChoices = filteredChoices.slice(0, visibleLimit);
    const remainingChoiceCount = Math.max(0, filteredChoices.length - visibleChoices.length);
    const hasMoreChoices = remainingChoiceCount > 0;

    const roleRowsHtml = roleRows.length
        ? roleRows.map((row) => {
            const isActive = activeRole?.key === row.key;
            const voiceChoice = row.assigned || row.directChoice || null;
            const voiceLabel = row.assigned
                ? row.assigned.assignedVoiceLabel
                : voiceChoice?.label || voiceChoice?.filename || '';
            const statusText = row.status === 'missing'
                ? 'Needs voice'
                : row.status === 'assigned'
                    ? 'Assigned'
                    : 'Matches by name';
            const statusIcon = row.status === 'missing'
                ? 'fa-triangle-exclamation'
                : row.status === 'assigned'
                    ? 'fa-link'
                    : 'fa-check';
            return `
                <article class="script-canvas-voice-role-row status-${this.escapeHtml(row.status)}${isActive ? ' active' : ''}" data-script-canvas-workbench-role="${this.escapeHtml(row.label)}">
                    <i class="fas ${statusIcon}" aria-hidden="true"></i>
                    <span>
                        <strong>${this.escapeHtml(row.label)}</strong>
                        <small>${voiceLabel ? `${this.escapeHtml(statusText)} -> ${this.escapeHtml(voiceLabel)}` : this.escapeHtml(statusText)}</small>
                    </span>
                    <div class="script-canvas-voice-role-actions">
                        ${voiceChoice?.filename ? `
                            <button type="button" class="script-canvas-voice-icon-btn" data-script-canvas-workbench-play="${this.escapeHtml(voiceChoice.filename)}" data-preview-audio-key="speakers/${this.escapeHtml(voiceChoice.filename)}" aria-label="${this.escapeHtml(`Play ${voiceLabel}`)}">
                                <i class="fas fa-play"></i>
                            </button>
                        ` : ''}
                        ${row.assigned ? `
                            <button type="button" class="script-canvas-voice-icon-btn" data-script-canvas-workbench-clear="${this.escapeHtml(row.label)}" aria-label="${this.escapeHtml(`Clear ${row.label}`)}">
                                <i class="fas fa-xmark"></i>
                            </button>
                        ` : ''}
                    </div>
                </article>
            `;
        }).join('')
        : `
            <div class="script-canvas-voice-empty-panel">
                <i class="fas fa-pen-line"></i>
                <strong>No script roles yet</strong>
                <span>Write lines like <code>Narrator: The rain started.</code>, then open this workbench again.</span>
            </div>
        `;

    const voiceRowsHtml = voicesLoading && !visibleChoices.length
        ? `
            <div class="script-canvas-voice-empty-panel is-loading">
                <i class="fas fa-spinner fa-spin"></i>
                <strong>Loading prepared voices</strong>
                <span>Draft to Take is reading the local voice library. Large libraries can take a moment on first open.</span>
            </div>
        `
        : visibleChoices.length
        ? visibleChoices.map((choice) => {
            const label = choice.label || choice.filename || 'Prepared voice';
            const filename = choice.filename || '';
            const initials = String(label || '?')
                .split(/[\s_-]+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((part) => part.charAt(0).toUpperCase())
                .join('') || '?';
            const isCurrent = activeAssignmentKey && activeAssignmentKey === this.normalizeScriptCanvasSpeakerKey(filename || label);
            const isFavorite = favoriteKeys.has(this.normalizeScriptCanvasSpeakerKey(label));
            const profile = choice.profile || choice.character || {};
            const style = profile.speaking_style || profile.speakingStyle || profile.rhythm || '';
            const origin = this.getScriptCanvasVoiceChoiceOrigin(choice);
            const attributeSummary = this.getScriptCanvasVoiceChoiceAttributeSummary(choice);
            return `
                <article class="script-canvas-voice-workbench-row${isCurrent ? ' is-current' : ''}" draggable="true" data-script-canvas-workbench-voice="${this.escapeHtml(filename || label)}">
                    <span class="script-canvas-cast-avatar">${this.escapeHtml(initials)}</span>
                    <span class="script-canvas-voice-workbench-copy">
                        <strong>${this.escapeHtml(label)}</strong>
                        <small>${filename ? this.escapeHtml(filename) : 'Prepared voice'}</small>
                        <span class="script-canvas-voice-workbench-origin">${this.escapeHtml(origin.label)}${attributeSummary ? ` | ${this.escapeHtml(attributeSummary)}` : ''}</span>
                        ${style ? `<em>${this.escapeHtml(style)}</em>` : ''}
                    </span>
                    <div class="script-canvas-voice-workbench-actions">
                        <button type="button" class="script-canvas-voice-icon-btn${isFavorite ? ' active' : ''}" data-script-canvas-workbench-favorite="${this.escapeHtml(label)}" aria-label="${this.escapeHtml(isFavorite ? `Remove ${label} from favorites` : `Favorite ${label}`)}">
                            <i class="fas fa-star"></i>
                        </button>
                        <button type="button" class="btn btn-secondary btn-small" data-script-canvas-workbench-play="${this.escapeHtml(filename)}" data-preview-audio-key="speakers/${this.escapeHtml(filename)}" ${filename ? '' : 'disabled'}>
                            <i class="fas fa-play"></i> Test
                        </button>
                        <button type="button" class="btn btn-primary btn-small" data-script-canvas-workbench-assign="${this.escapeHtml(filename || label)}" ${activeRole ? '' : 'disabled'}>
                            ${isCurrent ? '<i class="fas fa-check"></i> Assigned' : '<i class="fas fa-link"></i> Assign'}
                        </button>
                    </div>
                </article>
            `;
        }).join('') + (hasMoreChoices ? `
            <div class="script-canvas-voice-workbench-list-footer">
                <span>Showing ${visibleChoices.length} of ${filteredChoices.length}. Search or filter for faster matching.</span>
                <button type="button" class="btn btn-secondary btn-small" data-script-canvas-workbench-load-more>
                    <i class="fas fa-chevron-down"></i> Load ${Math.min(SCRIPT_CANVAS_VOICE_ASSIGNMENT_LOAD_INCREMENT, remainingChoiceCount)} more
                </button>
            </div>
        ` : '')
        : `
            <div class="script-canvas-voice-empty-panel">
                <i class="fas ${voicesLoadError ? 'fa-triangle-exclamation' : 'fa-magnifying-glass'}"></i>
                <strong>${this.escapeHtml(voicesLoadError ? 'Voice library did not load' : 'No voices found')}</strong>
                <span>${this.escapeHtml(voicesLoadError || 'Try a different search, switch filters, or create/import a voice in Voice Studio.')}</span>
            </div>
        `;

    const activeVoiceLabel = activeAssignment?.assignedVoiceLabel || activeAssignment?.label || activeAssignment?.filename || '';
    const attributeFilterMarkup = Object.entries(SCRIPT_CANVAS_VOICE_ASSIGNMENT_ATTRIBUTE_FILTER_OPTIONS).map(([kind, options]) => {
        const activeValue = normalizeScriptCanvasVoiceFilterValue(activeAttributeFilters[kind] || 'all') || 'all';
        const label = kind.charAt(0).toUpperCase() + kind.slice(1);
        return `
            <label for="script-canvas-voice-assignment-${this.escapeHtml(kind)}-filter">
                <span>${this.escapeHtml(label)}</span>
                <select id="script-canvas-voice-assignment-${this.escapeHtml(kind)}-filter" data-script-canvas-workbench-attribute-filter="${this.escapeHtml(kind)}">
                    ${options.map((option) => {
                        const optionValue = normalizeScriptCanvasVoiceFilterValue(option.id);
                        return `<option value="${this.escapeHtml(option.id)}" ${optionValue === activeValue ? 'selected' : ''}>${this.escapeHtml(option.label)}</option>`;
                    }).join('')}
                </select>
            </label>
        `;
    }).join('');
    body.innerHTML = `
        <div class="script-canvas-voice-workbench">
            <section class="script-canvas-voice-workbench-panel script-canvas-voice-workbench-roles">
                <div class="script-canvas-voice-workbench-summary">
                    <span><strong>${assignedCount}</strong> ready</span>
                    <span><strong>${missingCount}</strong> missing</span>
                    <span><strong>${roleRows.length}</strong> roles</span>
                </div>
                <div class="script-canvas-voice-workbench-panel-heading">
                    <h4>Script Roles</h4>
                    <p>Choose a role, then assign or drag a prepared voice onto it.</p>
                </div>
                <div class="script-canvas-voice-role-list">
                    ${roleRowsHtml}
                </div>
            </section>

            <section class="script-canvas-voice-workbench-panel script-canvas-voice-workbench-library">
                <div class="script-canvas-voice-workbench-toolbar">
                    <label class="studio-tool-search" for="script-canvas-voice-assignment-search">
                        <i class="fas fa-magnifying-glass"></i>
                        <input type="search" id="script-canvas-voice-assignment-search" placeholder="Search prepared voices" value="${this.escapeHtml(this.scriptCanvasState.scriptCanvasVoiceAssignmentSearch || '')}">
                    </label>
                    <div class="script-canvas-cast-filter-row" aria-label="Voice workbench filters">
                        <button class="script-canvas-cast-filter${activeFilter === 'all' ? ' active' : ''}" type="button" data-script-canvas-workbench-filter="all">All</button>
                        <button class="script-canvas-cast-filter${activeFilter === 'ai_synth' ? ' active' : ''}" type="button" data-script-canvas-workbench-filter="ai_synth">AI Synth</button>
                        <button class="script-canvas-cast-filter${activeFilter === 'audio_clone' ? ' active' : ''}" type="button" data-script-canvas-workbench-filter="audio_clone">Cloned</button>
                        <button class="script-canvas-cast-filter${activeFilter === 'recent' ? ' active' : ''}" type="button" data-script-canvas-workbench-filter="recent">Recent</button>
                        <button class="script-canvas-cast-filter${activeFilter === 'favorite' ? ' active' : ''}" type="button" data-script-canvas-workbench-filter="favorite">Favorites</button>
                    </div>
                    <label class="script-canvas-voice-workbench-sort" for="script-canvas-voice-assignment-sort">
                        <span>Sort</span>
                        <select id="script-canvas-voice-assignment-sort">
                            <option value="name" ${sortMode === 'name' ? 'selected' : ''}>Name</option>
                            <option value="newest" ${sortMode === 'newest' ? 'selected' : ''}>Newest</option>
                            <option value="filename" ${sortMode === 'filename' ? 'selected' : ''}>Filename</option>
                        </select>
                    </label>
                    <div class="script-canvas-voice-workbench-view-switch" aria-label="Voice workbench view">
                        <button type="button" class="${viewMode === 'list' ? 'active' : ''}" data-script-canvas-workbench-view-toggle="list" aria-pressed="${viewMode === 'list' ? 'true' : 'false'}">
                            <i class="fas fa-list"></i> List
                        </button>
                        <button type="button" class="${viewMode === 'grid' ? 'active' : ''}" data-script-canvas-workbench-view-toggle="grid" aria-pressed="${viewMode === 'grid' ? 'true' : 'false'}">
                            <i class="fas fa-grip"></i> Grid
                        </button>
                    </div>
                    <span class="script-canvas-voice-workbench-count">${voicesLoading && !visibleChoices.length ? 'Loading voices...' : `Showing ${visibleChoices.length} of ${filteredChoices.length} voices`}</span>
                    <div class="script-canvas-voice-workbench-attribute-bar">
                        ${attributeFilterMarkup}
                        <button type="button" class="btn btn-secondary btn-small" data-script-canvas-workbench-clear-filters ${hasActiveFilters ? '' : 'disabled'}>
                            Clear filters
                        </button>
                    </div>
                </div>
                <div class="script-canvas-voice-workbench-list" data-script-canvas-workbench-view="${this.escapeHtml(viewMode)}">
                    ${voiceRowsHtml}
                </div>
            </section>

            <aside class="script-canvas-voice-workbench-panel script-canvas-voice-workbench-detail">
                <div class="script-canvas-voice-workbench-panel-heading">
                    <h4>${activeRole ? this.escapeHtml(activeRole.label) : 'Select a role'}</h4>
                    <p>${activeRole ? 'This role will use the assigned prepared voice when audio is generated.' : 'Add speaker labels in Script Canvas to start assigning voices.'}</p>
                </div>
                <div class="script-canvas-voice-selected-card ${activeAssignment ? 'has-voice' : ''}">
                    <span>${activeAssignment ? 'Current voice' : 'No voice assigned'}</span>
                    <strong>${activeAssignment ? this.escapeHtml(activeVoiceLabel) : 'Pick a prepared voice'}</strong>
                    ${activeAssignment?.filename ? `<small>${this.escapeHtml(activeAssignment.filename)}</small>` : ''}
                    <div class="script-canvas-voice-selected-actions">
                        <button type="button" class="btn btn-secondary btn-small" data-script-canvas-workbench-play="${this.escapeHtml(activeAssignment?.filename || '')}" data-preview-audio-key="speakers/${this.escapeHtml(activeAssignment?.filename || '')}" ${activeAssignment?.filename ? '' : 'disabled'}>
                            <i class="fas fa-play"></i> Test voice
                        </button>
                        <button type="button" class="btn btn-secondary btn-small" data-script-canvas-workbench-clear="${this.escapeHtml(activeRole?.label || '')}" ${activeRole?.assigned ? '' : 'disabled'}>
                            Clear
                        </button>
                    </div>
                </div>
                <div class="script-canvas-voice-workbench-note">
                    <i class="fas fa-circle-info"></i>
                    <p>Script labels can stay readable, like <strong>Cinematic Voice A</strong>. The workbench maps that role to any prepared voice file.</p>
                </div>
                <button type="button" class="btn btn-secondary btn-small" data-script-canvas-workbench-open-voice-studio>
                    <i class="fas fa-wave-square"></i> Create or import voice
                </button>
            </aside>
        </div>
    `;

    this.bindScriptCanvasVoiceAssignmentModalEvents?.();
    this.scheduleSpeakerPreviewWarmup?.(visibleChoices, {
        limit: 8,
        maxBytes: 2 * 1024 * 1024,
        delayMs: 350,
    });

    if (options.focusSearch) {
        window.requestAnimationFrame(() => {
            const searchInput = document.getElementById('script-canvas-voice-assignment-search');
            if (searchInput) {
                const valueLength = searchInput.value.length;
                searchInput.focus({ preventScroll: true });
                searchInput.setSelectionRange?.(valueLength, valueLength);
            }
        });
    }
};

IndexTTSApp.prototype.bindScriptCanvasVoiceAssignmentModalEvents = function() {
    const body = document.getElementById('script-canvas-voice-assignment-modal-body');
    if (!body) {
        return;
    }

    const searchInput = body.querySelector('#script-canvas-voice-assignment-search');
    searchInput?.addEventListener('input', () => {
        this.scriptCanvasState.scriptCanvasVoiceAssignmentSearch = searchInput.value || '';
        this.scriptCanvasState.scriptCanvasVoiceAssignmentVisibleLimit = SCRIPT_CANVAS_VOICE_ASSIGNMENT_INITIAL_LIMIT;
        this.renderScriptCanvasVoiceAssignmentModal({ focusSearch: true });
    });

    const sortSelect = body.querySelector('#script-canvas-voice-assignment-sort');
    sortSelect?.addEventListener('change', () => {
        this.scriptCanvasState.scriptCanvasVoiceAssignmentSort = sortSelect.value || 'name';
        this.scriptCanvasState.scriptCanvasVoiceAssignmentVisibleLimit = SCRIPT_CANVAS_VOICE_ASSIGNMENT_INITIAL_LIMIT;
        this.renderScriptCanvasVoiceAssignmentModal();
    });

    body.querySelectorAll('[data-script-canvas-workbench-filter]').forEach((button) => {
        button.addEventListener('click', () => {
            this.scriptCanvasState.scriptCanvasVoiceAssignmentFilter = button.dataset.scriptCanvasWorkbenchFilter || 'all';
            this.scriptCanvasState.scriptCanvasVoiceAssignmentVisibleLimit = SCRIPT_CANVAS_VOICE_ASSIGNMENT_INITIAL_LIMIT;
            this.renderScriptCanvasVoiceAssignmentModal();
        });
    });

    body.querySelectorAll('[data-script-canvas-workbench-attribute-filter]').forEach((select) => {
        select.addEventListener('change', () => {
            this.setScriptCanvasVoiceAssignmentAttributeFilter?.(
                select.dataset.scriptCanvasWorkbenchAttributeFilter || '',
                select.value || 'all',
            );
        });
    });

    body.querySelector('[data-script-canvas-workbench-clear-filters]')?.addEventListener('click', () => {
        this.clearScriptCanvasVoiceAssignmentFilters?.();
    });

    body.querySelectorAll('[data-script-canvas-workbench-view-toggle]').forEach((button) => {
        button.addEventListener('click', () => {
            this.setScriptCanvasVoiceAssignmentView?.(button.dataset.scriptCanvasWorkbenchViewToggle || 'list');
        });
    });

    body.querySelector('[data-script-canvas-workbench-load-more]')?.addEventListener('click', () => {
        const list = body.querySelector('.script-canvas-voice-workbench-list');
        const previousScrollTop = list?.scrollTop || 0;
        this.scriptCanvasState.scriptCanvasVoiceAssignmentVisibleLimit = Math.max(
            SCRIPT_CANVAS_VOICE_ASSIGNMENT_INITIAL_LIMIT,
            Number(this.scriptCanvasState.scriptCanvasVoiceAssignmentVisibleLimit || SCRIPT_CANVAS_VOICE_ASSIGNMENT_INITIAL_LIMIT),
        ) + SCRIPT_CANVAS_VOICE_ASSIGNMENT_LOAD_INCREMENT;
        this.renderScriptCanvasVoiceAssignmentModal();
        window.requestAnimationFrame(() => {
            const nextList = document.querySelector('#script-canvas-voice-assignment-modal-body .script-canvas-voice-workbench-list');
            if (nextList) {
                nextList.scrollTop = previousScrollTop;
            }
        });
    });

    body.querySelectorAll('[data-script-canvas-workbench-role]').forEach((row) => {
        row.addEventListener('click', (event) => {
            if (event.target.closest('button')) {
                return;
            }
            this.scriptCanvasState.scriptCanvasVoiceAssignmentRole = row.dataset.scriptCanvasWorkbenchRole || '';
            this.scriptCanvasState.scriptCanvasPendingVoiceAssignmentLabel = this.scriptCanvasState.scriptCanvasVoiceAssignmentRole;
            this.renderScriptCanvasVoiceAssignmentModal();
        });
        row.addEventListener('dragover', (event) => {
            event.preventDefault();
            row.classList.add('is-drop-target');
            if (event.dataTransfer) {
                event.dataTransfer.dropEffect = 'copy';
            }
        });
        row.addEventListener('dragleave', () => row.classList.remove('is-drop-target'));
        row.addEventListener('drop', (event) => {
            event.preventDefault();
            row.classList.remove('is-drop-target');
            const voiceIdentifier = event.dataTransfer?.getData('text/x-drafttotake-voice-filename')
                || event.dataTransfer?.getData('text/x-drafttotake-voice-label')
                || event.dataTransfer?.getData('text/plain')
                || '';
            this.assignScriptCanvasVoiceToLabel?.(row.dataset.scriptCanvasWorkbenchRole || '', voiceIdentifier.replace(/:\s*$/, ''));
        });
    });

    body.querySelectorAll('[data-script-canvas-workbench-voice]').forEach((row) => {
        const voiceIdentifier = row.dataset.scriptCanvasWorkbenchVoice || '';
        row.addEventListener('dragstart', (event) => {
            event.dataTransfer?.setData('text/x-drafttotake-voice-filename', voiceIdentifier);
            event.dataTransfer?.setData('text/x-drafttotake-voice-label', voiceIdentifier);
            event.dataTransfer?.setData('text/plain', voiceIdentifier);
            if (event.dataTransfer) {
                event.dataTransfer.effectAllowed = 'copy';
            }
        });
        row.addEventListener('click', (event) => {
            if (event.target.closest('button')) {
                return;
            }
            if (!this.scriptCanvasState.scriptCanvasVoiceAssignmentRole) {
                this.showNotification?.('Pick a role', 'Select a script role before assigning a voice.', 'warning');
                return;
            }
            this.assignScriptCanvasVoiceToLabel?.(this.scriptCanvasState.scriptCanvasVoiceAssignmentRole, voiceIdentifier);
        });
    });

    body.querySelectorAll('[data-script-canvas-workbench-assign]').forEach((button) => {
        button.addEventListener('click', () => {
            if (!this.scriptCanvasState.scriptCanvasVoiceAssignmentRole) {
                this.showNotification?.('Pick a role', 'Select a script role before assigning a voice.', 'warning');
                return;
            }
            this.assignScriptCanvasVoiceToLabel?.(this.scriptCanvasState.scriptCanvasVoiceAssignmentRole, button.dataset.scriptCanvasWorkbenchAssign || '');
        });
    });

    body.querySelectorAll('[data-script-canvas-workbench-play]').forEach((button) => {
        button.addEventListener('click', () => {
            const filename = button.dataset.scriptCanvasWorkbenchPlay || '';
            if (!filename) {
                return;
            }
            this.playSpeakerByName?.(filename).catch((error) => {
                console.error('Failed to play voice from Script Canvas workbench:', error);
                this.showNotification?.('Error', error.message || 'Failed to play voice.', 'error');
            });
        });
    });

    body.querySelectorAll('[data-script-canvas-workbench-clear]').forEach((button) => {
        button.addEventListener('click', () => {
            const roleLabel = button.dataset.scriptCanvasWorkbenchClear || '';
            if (roleLabel) {
                this.clearScriptCanvasVoiceAssignment?.(roleLabel);
            }
        });
    });

    body.querySelectorAll('[data-script-canvas-workbench-favorite]').forEach((button) => {
        button.addEventListener('click', () => {
            this.toggleScriptCanvasCastFavorite?.(button.dataset.scriptCanvasWorkbenchFavorite || '');
            this.renderScriptCanvasVoiceAssignmentModal();
        });
    });

    body.querySelector('[data-script-canvas-workbench-open-voice-studio]')?.addEventListener('click', () => {
        this.closeScriptCanvasVoiceAssignmentModal?.();
        this.switchPage?.('voices', { voiceLibraryMode: 'home' });
    });
};
