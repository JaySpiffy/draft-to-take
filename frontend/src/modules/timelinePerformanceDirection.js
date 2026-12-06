// Shared performance-direction controls for Script Canvas and standalone Timeline.

function escapePerformanceHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function safePerformanceNumber(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function mergeDirection(base, override) {
    const merged = { ...base };
    Object.entries(override || {}).forEach(([key, value]) => {
        if (value !== null && value !== undefined) merged[key] = value;
    });
    return merged;
}

function normalizeDirectionSource(value) {
    const source = String(value || '').toLowerCase();
    if (['manual', 'inline', 'authored', 'user'].includes(source)) return 'user';
    if (['qwen', 'detected', 'automatic', 'auto'].includes(source)) return 'qwen';
    return 'default';
}

IndexTTSApp.prototype.resolveTimelinePerformanceDirectionClient = function(project, segment) {
    let direction = {
        delivery_rate: 1,
        pause_before_seconds: 0,
        pause_after_seconds: 0,
        emphasis_phrases: [],
        delivery_notes: '',
        emotion_control_method: segment?.emotion_control_method || 'from_speaker',
        emotion_reference_filename: segment?.emotion_reference_filename || null,
        emotion_weight: safePerformanceNumber(segment?.emotion_weight, 1),
        emotion_vectors: Array.isArray(segment?.emotion_vectors) ? segment.emotion_vectors : [],
        emotion_text: segment?.emotion_text || '',
        source: 'default',
        authoritative: false,
        resolved_scope: 'default',
    };

    if (project?.performance_direction) {
        direction = mergeDirection(direction, project.performance_direction);
        direction.resolved_scope = 'project';
    }
    const sceneId = String(segment?.script_canvas_scene_id || '');
    const sceneDirection = sceneId ? project?.scene_performance_directions?.[sceneId] : null;
    if (sceneDirection) {
        direction = mergeDirection(direction, sceneDirection);
        direction.resolved_scope = 'scene';
    }

    const legacySource = normalizeDirectionSource(segment?.script_canvas_emotion_source);
    const legacyAuto = Boolean(segment?.script_canvas_emotion_auto_detected) || legacySource === 'qwen';
    if (!(legacyAuto && direction.authoritative) && (legacySource !== 'default' || segment?.emotion_vectors?.length || segment?.emotion_text)) {
        direction = mergeDirection(direction, {
            emotion_control_method: segment?.emotion_control_method || 'from_speaker',
            emotion_reference_filename: segment?.emotion_reference_filename || null,
            emotion_weight: safePerformanceNumber(segment?.emotion_weight, 1),
            emotion_vectors: Array.isArray(segment?.emotion_vectors) ? segment.emotion_vectors : [],
            emotion_text: segment?.emotion_text || '',
            source: legacySource,
            authoritative: legacySource === 'user',
        });
        direction.resolved_scope = 'line';
    }
    if (segment?.performance_direction) {
        const lineDirection = { ...segment.performance_direction };
        if (!(normalizeDirectionSource(lineDirection.source) === 'qwen' && direction.authoritative)) {
            direction = mergeDirection(direction, lineDirection);
        } else {
            const nonEmotionDirection = { ...lineDirection };
            ['emotion_control_method', 'emotion_reference_filename', 'emotion_weight', 'emotion_vectors', 'emotion_text', 'source', 'authoritative', 'updated_at']
                .forEach((key) => delete nonEmotionDirection[key]);
            direction = mergeDirection(direction, nonEmotionDirection);
        }
        direction.resolved_scope = 'line';
    }
    direction.source = normalizeDirectionSource(direction.source);
    direction.authoritative = Boolean(direction.authoritative || direction.source === 'user');
    return direction;
};

IndexTTSApp.prototype.buildTimelinePerformanceDirectionMarkup = function({
    prefix,
    project,
    segment,
    spacingContext,
} = {}) {
    const direction = this.resolveTimelinePerformanceDirectionClient(project, segment);
    const ratePercent = Math.round(safePerformanceNumber(direction.delivery_rate, 1) * 100);
    const emphasis = Array.isArray(direction.emphasis_phrases) ? direction.emphasis_phrases.join(', ') : '';
    const sourceLabel = direction.source === 'user'
        ? 'User direction'
        : direction.source === 'qwen'
            ? 'Qwen suggestion'
            : direction.resolved_scope === 'scene'
                ? 'Inherited from scene'
                : direction.resolved_scope === 'project'
                    ? 'Inherited from project'
                    : 'Voice default';
    const sourceClass = direction.source === 'user' ? 'is-user' : direction.source === 'qwen' ? 'is-qwen' : 'is-inherited';
    const sceneAvailable = Boolean(segment?.script_canvas_scene_id);
    const note = this.getTimelinePerformanceEngineNote?.(
        direction.emotion_control_method || segment?.emotion_control_method || 'from_speaker',
    ) || 'Performance direction is saved with the take.';
    return `
        <section class="timeline-performance-direction" data-performance-prefix="${escapePerformanceHtml(prefix)}">
            <div class="timeline-performance-direction-header">
                <div>
                    <span class="script-canvas-selected-line-label">Performance direction</span>
                    <strong>Direct the next take</strong>
                </div>
                <span class="timeline-performance-source ${sourceClass}">${escapePerformanceHtml(sourceLabel)}</span>
            </div>
            <div class="script-canvas-selected-line-grid timeline-performance-scope-grid">
                <label class="script-canvas-selected-line-field" for="${prefix}-performance-scope">
                    <span>Apply direction to</span>
                    <select id="${prefix}-performance-scope">
                        <option value="line">This line</option>
                        ${sceneAvailable ? '<option value="scene">This scene</option>' : ''}
                        <option value="project">Whole project</option>
                    </select>
                </label>
                <label class="script-canvas-selected-line-field" for="${prefix}-delivery-rate">
                    <span>Pacing</span>
                    <div class="script-canvas-volume-slider-row">
                        <input id="${prefix}-delivery-rate" type="range" min="85" max="115" step="1" value="${ratePercent}">
                        <strong id="${prefix}-delivery-rate-value">${ratePercent}%</strong>
                    </div>
                </label>
            </div>
            <label class="script-canvas-selected-line-field script-canvas-selected-line-field-wide" for="${prefix}-emphasis-phrases">
                <span>Emphasis phrases</span>
                <input id="${prefix}-emphasis-phrases" type="text" value="${escapePerformanceHtml(emphasis)}" placeholder="the signal, do not answer">
            </label>
            <label class="script-canvas-selected-line-field script-canvas-selected-line-field-wide" for="${prefix}-delivery-notes">
                <span>Delivery notes</span>
                <textarea id="${prefix}-delivery-notes" rows="2" placeholder="Restrained, close to the microphone, hold back until the final phrase.">${escapePerformanceHtml(direction.delivery_notes || '')}</textarea>
            </label>
            <p class="timeline-performance-engine-note" id="${prefix}-performance-engine-note">${escapePerformanceHtml(note)}</p>
            <small class="timeline-performance-scope-note" id="${prefix}-performance-scope-note">
                This line overrides inherited project and scene direction. User direction is protected from later Qwen detection.
            </small>
        </section>
    `;
};

IndexTTSApp.prototype.getTimelinePerformanceEngineNote = function(emotionMode = 'from_speaker') {
    const copy = this.getDialogueEngineControlCopy?.() || {
        label: 'IndexTTS2',
        directionHelp: 'IndexTTS2 receives text direction through its separate emotion-text channel. The spoken script is not changed.',
    };
    if (emotionMode === 'from_vectors' && copy.usesTranslatedVectors) {
        return `${copy.label} does not receive native IndexTTS2 vectors. Draft to Take translates the slider mix into a short performance instruction.`;
    }
    if (emotionMode === 'from_reference') {
        return `${copy.label} uses the chosen prepared voice as a separate emotion reference for this take.`;
    }
    if (emotionMode === 'from_text') {
        return copy.directionHelp;
    }
    return `Pacing is applied to audio. Notes and emphasis are saved with the take; choose Text direction to send them to ${copy.label}.`;
};

IndexTTSApp.prototype.getTimelineEmotionReferenceOptionsHtml = function(selectedFilename = '') {
    const selected = String(selectedFilename || '');
    const options = ['<option value="">Choose prepared voice...</option>'];
    (this.voiceLibraryState?.speakers || []).forEach((speaker) => {
        const filename = String(speaker?.filename || '');
        if (!filename) return;
        const label = this.getSpeakerScriptLabel?.(speaker) || filename;
        options.push(`<option value="${escapePerformanceHtml(filename)}"${filename === selected ? ' selected' : ''}>${escapePerformanceHtml(label)}</option>`);
    });
    return options.join('');
};

IndexTTSApp.prototype.collectTimelinePerformanceDirection = function({
    prefix,
    segment,
    spacingContext,
    effectiveDirection,
    emotionMode,
    emotionReferenceFilename,
    emotionText,
    emotionWeight,
    emotionVectors,
} = {}) {
    const emphasisPhrases = String(document.getElementById(`${prefix}-emphasis-phrases`)?.value || '')
        .split(/[,\n]/)
        .map((item) => item.trim())
        .filter((item, index, values) => item && values.indexOf(item) === index)
        .slice(0, 20);
    return {
        scope: document.getElementById(`${prefix}-performance-scope`)?.value || 'line',
        direction: {
            delivery_rate: Math.max(0.85, Math.min(1.15, safePerformanceNumber(
                document.getElementById(`${prefix}-delivery-rate`)?.value,
                100,
            ) / 100)),
            pause_before_seconds: Math.max(0, safePerformanceNumber(
                document.getElementById(`${prefix}-pause-before`)?.value,
                spacingContext?.gapBefore || 0,
            )),
            pause_after_seconds: Math.max(0, safePerformanceNumber(
                document.getElementById(`${prefix}-pause-after`)?.value,
                spacingContext?.gapAfter || 0,
            )),
            emphasis_phrases: emphasisPhrases,
            delivery_notes: String(document.getElementById(`${prefix}-delivery-notes`)?.value || '').trim() || null,
            emotion_control_method: emotionMode || effectiveDirection?.emotion_control_method || segment?.emotion_control_method || 'from_speaker',
            emotion_reference_filename: emotionMode === 'from_reference'
                ? (String(emotionReferenceFilename || '').trim() || null)
                : null,
            emotion_weight: safePerformanceNumber(emotionWeight, 1),
            emotion_vectors: Array.isArray(emotionVectors) ? emotionVectors : [],
            emotion_text: String(emotionText || '').trim() || null,
            source: 'user',
            authoritative: true,
        },
    };
};

IndexTTSApp.prototype.saveTimelinePerformanceDirectionScope = async function({
    projectId,
    track,
    segment,
    scope,
    direction,
} = {}) {
    if (!projectId || !scope || !direction) return null;
    const response = await this.apiRequest(`/timeline/${projectId}/performance-direction`, {
        method: 'PUT',
        body: JSON.stringify({
            scope,
            direction,
            scene_id: scope === 'scene' ? segment?.script_canvas_scene_id || null : null,
            track_id: scope === 'line' ? track?.track_id || null : null,
            segment_id: scope === 'line' ? segment?.segment_id || null : null,
        }),
    });
    return response?.details || null;
};

IndexTTSApp.prototype.bindTimelinePerformanceDirectionControls = function(prefix) {
    const rate = document.getElementById(`${prefix}-delivery-rate`);
    const rateValue = document.getElementById(`${prefix}-delivery-rate-value`);
    rate?.addEventListener('input', () => {
        if (rateValue) rateValue.textContent = `${Math.round(safePerformanceNumber(rate.value, 100))}%`;
    });
    const scope = document.getElementById(`${prefix}-performance-scope`);
    const scopeNote = document.getElementById(`${prefix}-performance-scope-note`);
    scope?.addEventListener('change', () => {
        if (!scopeNote) return;
        scopeNote.textContent = scope.value === 'project'
            ? 'Saved as the project default. Existing line-level user direction still wins.'
            : scope.value === 'scene'
                ? 'Saved for this scene. Existing line-level user direction still wins.'
                : 'This line overrides inherited project and scene direction. User direction is protected from later Qwen detection.';
    });
    const directionMethod = document.getElementById(`${prefix}-emotion-mode`);
    const engineNote = document.getElementById(`${prefix}-performance-engine-note`);
    const refreshEngineNote = () => {
        if (!engineNote) return;
        engineNote.textContent = this.getTimelinePerformanceEngineNote?.(directionMethod?.value || 'from_speaker')
            || 'Performance direction is saved with the take.';
    };
    directionMethod?.addEventListener('change', refreshEngineNote);
    refreshEngineNote();
};

IndexTTSApp.prototype.formatTimelineTakePerformanceDirection = function(take) {
    const direction = take?.performance_direction || {};
    if (!Object.keys(direction).length) return '';
    const bits = [`Pace ${Math.round(safePerformanceNumber(direction.delivery_rate, 1) * 100)}%`];
    bits.push(`Intensity ${safePerformanceNumber(direction.emotion_weight, 1).toFixed(1)}`);
    if (direction.source === 'user') bits.push('User directed');
    else if (direction.source === 'qwen') bits.push('Qwen suggested');
    if (direction.emphasis_phrases?.length) bits.push(`${direction.emphasis_phrases.length} emphasis cue${direction.emphasis_phrases.length === 1 ? '' : 's'}`);
    return bits.join(' | ');
};
