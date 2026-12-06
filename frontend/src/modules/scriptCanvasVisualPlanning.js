import { getTimelineSegmentMediaKind } from './timelineEditorShared.js';

const SCRIPT_CANVAS_INSPECTOR_MODES = Object.freeze([
    { id: 'audio', label: 'Audio', icon: 'fa-wave-square' },
    { id: 'visual', label: 'Visual', icon: 'fa-clapperboard' },
    { id: 'sfx', label: 'SFX', icon: 'fa-bolt' },
]);

const SHOT_FRAMING_OPTIONS = Object.freeze([
    'Establishing',
    'Wide',
    'Medium',
    'Close-up',
    'Extreme close-up',
    'Over-the-shoulder',
    'Insert',
]);

const SHOT_MOVEMENT_OPTIONS = Object.freeze([
    'Static',
    'Push in',
    'Pull out',
    'Pan left',
    'Pan right',
    'Tilt up',
    'Tilt down',
    'Tracking',
    'Handheld',
]);

const SCRIPT_CANVAS_VIDEO_PROFILES = Object.freeze({
    'wan2.2-ti2v-5b': Object.freeze({
        id: 'wan2.2-ti2v-5b',
        label: 'Wan2.2 TI2V 5B quality',
        description: 'Reviewed 1280 x 704 quality motion. Each take is a unique shot up to 5 seconds.',
        maxDuration: 5,
        steps: 20,
        conditioningStrength: 1,
        supportsConditioningStrength: false,
    }),
    'ltx-video-2b-0.9.5': Object.freeze({
        id: 'ltx-video-2b-0.9.5',
        label: 'LTX-Video 2B fast preview',
        description: 'Faster 768 x 512 blocking preview up to 8 seconds. Replace it before final delivery.',
        maxDuration: 8,
        steps: 30,
        conditioningStrength: 0.85,
        supportsConditioningStrength: true,
    }),
});

const cloneVisualPlanningValue = (value) => {
    if (typeof structuredClone === 'function') {
        return structuredClone(value);
    }
    return JSON.parse(JSON.stringify(value));
};

const createVisualPlanningId = (prefix) => {
    const suffix = globalThis.crypto?.randomUUID
        ? globalThis.crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    return `${prefix}-${suffix}`.toLowerCase();
};

const normalizeRoleKey = (value) => String(value || '')
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ');

const safeNumber = (value, fallback = 0) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};

const selectedValues = (id) => Array.from(document.getElementById(id)?.selectedOptions || [])
    .map((option) => String(option.value || '').trim())
    .filter(Boolean);

const isDialogueTimelineSegment = (track, segment) => (
    getTimelineSegmentMediaKind(track, segment) === 'dialogue'
);

IndexTTSApp.prototype.getScriptCanvasSelectedInspectorMode = function() {
    const mode = String(this.scriptCanvasState?.scriptCanvasSelectedInspectorMode || 'audio').toLowerCase();
    return SCRIPT_CANVAS_INSPECTOR_MODES.some((item) => item.id === mode) ? mode : 'audio';
};

IndexTTSApp.prototype.setScriptCanvasSelectedInspectorMode = function(mode = 'audio', { render = true } = {}) {
    const normalized = SCRIPT_CANVAS_INSPECTOR_MODES.some((item) => item.id === mode) ? mode : 'audio';
    this.scriptCanvasState.scriptCanvasSelectedInspectorMode = normalized;
    try {
        window.localStorage?.setItem('indexttsScriptCanvasSelectedInspectorMode', normalized);
    } catch (error) {
        console.warn('Failed to persist selected Script Canvas inspector mode:', error);
    }
    if (render) {
        this.renderScriptCanvasTimelineSummary?.();
    }
};

IndexTTSApp.prototype.buildScriptCanvasSelectedInspectorTabsMarkup = function(activeMode = 'audio') {
    return `
        <div class="script-canvas-selected-mode-bar">
            <div class="script-canvas-selected-mode-tabs" role="tablist" aria-label="Selected line production controls">
                ${SCRIPT_CANVAS_INSPECTOR_MODES.map((item) => `
                    <button
                        type="button"
                        class="script-canvas-selected-mode-tab ${item.id === activeMode ? 'active' : ''}"
                        data-script-canvas-inspector-mode="${this.escapeHtml(item.id)}"
                        role="tab"
                        aria-selected="${item.id === activeMode ? 'true' : 'false'}"
                    >
                        <i class="fas ${this.escapeHtml(item.icon)}"></i> ${this.escapeHtml(item.label)}
                    </button>
                `).join('')}
            </div>
            <span class="script-canvas-selected-mode-context">Selected script line</span>
        </div>
    `;
};

IndexTTSApp.prototype.getScriptCanvasPlanningStudioState = function(project = null) {
    const activeProject = project || this.timelineState?.currentTimelineProject || {};
    const embedded = activeProject.production_studio;
    const current = this.productionStudioState?.productionStudio;
    const source = embedded && typeof embedded === 'object' ? embedded : current || {};
    return typeof this.normalizeProductionStudioPayload === 'function'
        ? this.normalizeProductionStudioPayload(source)
        : cloneVisualPlanningValue(source);
};

IndexTTSApp.prototype.getScriptCanvasVisualPlanningContext = function(track, segment, project = null, productionStudio = null) {
    const activeProject = project || this.timelineState?.currentTimelineProject || {};
    const studio = productionStudio || this.getScriptCanvasPlanningStudioState(activeProject);
    const sourceSegmentId = String(segment?.segment_id || '');
    const sourceLineId = String(segment?.script_canvas_line_id || '');
    const shot = (studio.shots || []).find((candidate) => (
        (candidate.timeline_segment_ids || []).includes(sourceSegmentId)
        || (sourceLineId && (candidate.script_canvas_line_ids || []).includes(sourceLineId))
    )) || null;
    const placeholder = (activeProject.tracks || [])
        .filter((candidateTrack) => String(candidateTrack.track_type || '').toLowerCase() === 'visual')
        .flatMap((candidateTrack) => (candidateTrack.segments || []).map((candidateSegment) => ({
            track: candidateTrack,
            segment: candidateSegment,
        })))
        .find(({ segment: candidateSegment }) => (
            String(candidateSegment.visual_provenance?.source_timeline_segment_id || '') === sourceSegmentId
            || (shot?.shot_id && String(candidateSegment.visual_provenance?.production_studio_shot_id || '') === shot.shot_id)
        )) || null;
    const roleLabel = String(track?.track_name || 'Narrator').trim() || 'Narrator';
    const casting = (studio.role_castings || []).find((candidate) => (
        normalizeRoleKey(candidate.role_label) === normalizeRoleKey(roleLabel)
    )) || null;
    const assignedActorId = shot?.role_actor_assignments?.[roleLabel]
        || casting?.visual_actor_id
        || '';
    return {
        project: activeProject,
        studio,
        shot,
        placeholder,
        roleLabel,
        assignedActorId,
    };
};

IndexTTSApp.prototype.buildScriptCanvasPlanningElementOptions = function(
    studio,
    elementType,
    selectedIds = [],
    emptyLabel = 'None selected',
) {
    const selected = new Set((selectedIds || []).map(String));
    const elements = (studio?.elements || [])
        .filter((element) => element.element_type === elementType)
        .sort((left, right) => String(left.name || '').localeCompare(String(right.name || '')));
    return [
        `<option value="">${this.escapeHtml(emptyLabel)}</option>`,
        ...elements.map((element) => `
            <option value="${this.escapeHtml(element.element_id)}"${selected.has(String(element.element_id)) ? ' selected' : ''}>
                ${this.escapeHtml(element.name || `Unnamed ${elementType}`)}${element.approved ? ' - approved' : ''}
            </option>
        `),
    ].join('');
};

IndexTTSApp.prototype.buildScriptCanvasPlanningMultiElementOptions = function(studio, groups, selectedIds = []) {
    const selected = new Set((selectedIds || []).map(String));
    return groups.map(({ type, label }) => {
        const elements = (studio?.elements || [])
            .filter((element) => element.element_type === type)
            .sort((left, right) => String(left.name || '').localeCompare(String(right.name || '')));
        if (!elements.length) return '';
        return `
            <optgroup label="${this.escapeHtml(label)}">
                ${elements.map((element) => `
                    <option value="${this.escapeHtml(element.element_id)}"${selected.has(String(element.element_id)) ? ' selected' : ''}>
                        ${this.escapeHtml(element.name || `Unnamed ${type}`)}${element.approved ? ' - approved' : ''}
                    </option>
                `).join('')}
            </optgroup>
        `;
    }).join('');
};

IndexTTSApp.prototype.buildScriptCanvasShotDirectionOptions = function(options, currentValue = '') {
    const normalizedCurrent = String(currentValue || '').trim();
    const includesCurrent = options.some((item) => item.toLowerCase() === normalizedCurrent.toLowerCase());
    return [
        '<option value="">Choose later</option>',
        ...(normalizedCurrent && !includesCurrent
            ? [`<option value="${this.escapeHtml(normalizedCurrent)}" selected>${this.escapeHtml(normalizedCurrent)}</option>`]
            : []),
        ...options.map((item) => `<option value="${this.escapeHtml(item)}"${item.toLowerCase() === normalizedCurrent.toLowerCase() ? ' selected' : ''}>${this.escapeHtml(item)}</option>`),
    ].join('');
};

IndexTTSApp.prototype.getScriptCanvasShotReferenceContext = function(studio, shot) {
    const elementIds = [...new Set([
        ...Object.values(shot?.role_actor_assignments || {}),
        ...(shot?.location_ids || []),
        ...(shot?.wardrobe_ids || []),
        ...(shot?.prop_ids || []),
        ...(shot?.vehicle_ids || []),
        ...(shot?.object_ids || []),
        ...(shot?.style_ids || []),
        ...(studio?.visual_bible?.style_element_id ? [studio.visual_bible.style_element_id] : []),
    ].filter(Boolean).map(String))];
    const elementsById = new Map((studio?.elements || []).map((element) => [String(element.element_id), element]));
    const packsById = new Map((studio?.reference_packs || []).map((pack) => [String(pack.reference_pack_id), pack]));
    const approvedReferences = [];
    const referenceGroups = [];
    const missingElements = [];

    elementIds.forEach((elementId) => {
        const element = elementsById.get(elementId);
        const pack = element?.reference_pack_id ? packsById.get(String(element.reference_pack_id)) : null;
        const references = element?.approved && pack?.approved
            ? (pack.references || []).filter((reference) => reference.approved && reference.content_hash)
            : [];
        if (!references.length) {
            missingElements.push(element?.name || elementId);
            return;
        }
        const rankedReferences = references
            .slice()
            .sort((left, right) => Number(Boolean(right.locked)) - Number(Boolean(left.locked)))
            .map((reference) => ({
                ...reference,
                element_id: elementId,
                element_name: element.name,
            }));
        referenceGroups.push(rankedReferences);
        approvedReferences.push(...rankedReferences);
    });

    const selectedReferences = [];
    for (let referenceIndex = 0; selectedReferences.length < 3; referenceIndex += 1) {
        let addedAtThisDepth = false;
        referenceGroups.forEach((group) => {
            if (selectedReferences.length >= 3 || !group[referenceIndex]) return;
            selectedReferences.push(group[referenceIndex]);
            addedAtThisDepth = true;
        });
        if (!addedAtThisDepth) break;
    }

    return {
        elementIds,
        approvedReferences,
        selectedReferences,
        missingElements,
        overflowCount: Math.max(0, approvedReferences.length - selectedReferences.length),
    };
};

IndexTTSApp.prototype.getScriptCanvasVisualTakeUrl = function(take = {}) {
    const filename = String(take.asset_filename || '');
    if (String(take.media_type || '').toLowerCase() === 'video') {
        return `/api/visuals/video/assets/${encodeURIComponent(filename)}`;
    }
    const kind = filename.startsWith('visual-import-') ? 'imported' : 'generated';
    return `/api/visuals/assets/${kind}/${encodeURIComponent(filename)}`;
};

IndexTTSApp.prototype.getScriptCanvasVideoProfile = function(modelId = '') {
    const normalized = String(
        modelId
        || this.scriptCanvasState?.scriptCanvasVideoProfileId
        || 'wan2.2-ti2v-5b',
    );
    return SCRIPT_CANVAS_VIDEO_PROFILES[normalized] || SCRIPT_CANVAS_VIDEO_PROFILES['wan2.2-ti2v-5b'];
};

IndexTTSApp.prototype.getScriptCanvasApprovedStoryboardTake = function(studio, shot) {
    const takesById = new Map((studio?.visual_takes || []).map((take) => [String(take.take_id), take]));
    const active = takesById.get(String(shot?.approved_take_id || ''));
    if (active?.media_type === 'image' && active.review_state === 'approved') return active;
    return [...(shot?.take_ids || [])]
        .reverse()
        .map((takeId) => takesById.get(String(takeId)))
        .find((take) => take?.media_type === 'image' && take.review_state === 'approved') || null;
};

IndexTTSApp.prototype.buildScriptCanvasVisualTakeMediaMarkup = function(take, label = 'Visual take') {
    const url = this.escapeHtml(this.getScriptCanvasVisualTakeUrl(take));
    if (String(take?.media_type || '').toLowerCase() === 'video') {
        return `<video src="${url}" controls muted preload="metadata" aria-label="${this.escapeHtml(label)}"></video>`;
    }
    return `<img src="${url}" alt="${this.escapeHtml(label)}">`;
};

IndexTTSApp.prototype.buildScriptCanvasVisualTakeComparisonMarkup = function(studio, shot, takes) {
    const compareTakeId = String(this.scriptCanvasState?.scriptCanvasVisualCompareTakeId || '');
    const compareTake = takes.find((take) => String(take.take_id) === compareTakeId);
    if (!compareTake) return '';
    const activeTake = takes.find((take) => String(take.take_id) === String(shot?.approved_take_id || ''))
        || takes.find((take) => take.take_id !== compareTake.take_id && take.review_state !== 'rejected')
        || null;
    if (!activeTake || activeTake.take_id === compareTake.take_id) return '';
    const comparisonItems = [
        { take: activeTake, label: 'Current timeline take' },
        { take: compareTake, label: 'Comparison take' },
    ];
    return `
        <section class="script-canvas-visual-compare" aria-label="Visual take comparison">
            <div class="script-canvas-visual-compare-heading">
                <div>
                    <span class="script-canvas-selected-line-label">A/B comparison</span>
                    <strong>Review both takes before choosing the timeline version.</strong>
                </div>
                <button type="button" class="btn btn-small btn-secondary" data-script-canvas-visual-take-action="compare" data-take-id="${this.escapeHtml(compareTake.take_id)}">
                    <i class="fas fa-xmark"></i> Close Compare
                </button>
            </div>
            <div class="script-canvas-visual-compare-grid">
                ${comparisonItems.map(({ take, label }) => `
                    <figure>
                        ${this.buildScriptCanvasVisualTakeMediaMarkup(take, label)}
                        <figcaption>
                            <strong>${this.escapeHtml(label)}</strong>
                            <small>${this.escapeHtml(take.model_id || 'Visual model')} &middot; ${this.escapeHtml(take.media_type || 'image')}</small>
                        </figcaption>
                    </figure>
                `).join('')}
            </div>
        </section>
    `;
};

IndexTTSApp.prototype.buildScriptCanvasVisualTakesMarkup = function(studio, shot) {
    const takesById = new Map((studio?.visual_takes || []).map((take) => [String(take.take_id), take]));
    const takes = (shot?.take_ids || []).map((takeId) => takesById.get(String(takeId))).filter(Boolean).reverse();
    if (!takes.length) {
        return '<div class="script-canvas-visual-takes-empty">No visual takes yet. Generate a storyboard after approving the shot references.</div>';
    }
    return `
        <div class="script-canvas-visual-takes" aria-label="Visual takes">
            ${takes.map((take, index) => {
                const approved = take.review_state === 'approved';
                const active = shot.approved_take_id === take.take_id && approved;
                const isVideo = take.media_type === 'video';
                const sourceTake = isVideo ? takesById.get(String(take.source_take_id || '')) : null;
                return `
                    <article class="script-canvas-visual-take ${approved ? 'is-approved' : ''} ${active ? 'is-active' : ''} ${take.review_state === 'rejected' ? 'is-rejected' : ''}">
                        ${this.buildScriptCanvasVisualTakeMediaMarkup(take, `${isVideo ? 'Motion' : 'Storyboard'} take ${takes.length - index}`)}
                        <div>
                            <strong>${isVideo ? 'Motion' : 'Storyboard'} take ${takes.length - index}</strong>
                            <small>${this.escapeHtml(take.model_id || 'Visual model')} &middot; ${this.escapeHtml(take.review_state || 'draft')}${active ? ' &middot; on timeline' : ''}</small>
                            ${isVideo && sourceTake ? `<small>From ${this.escapeHtml(sourceTake.model_id || 'approved storyboard')}</small>` : ''}
                            ${isVideo ? `<small>${safeNumber(take.duration, 0).toFixed(1)} seconds of unique motion</small>` : ''}
                        </div>
                        <div class="script-canvas-visual-take-actions">
                            <button type="button" class="btn btn-small ${active ? 'btn-primary' : 'btn-secondary'}" data-script-canvas-visual-take-action="approve" data-take-id="${this.escapeHtml(take.take_id)}"${take.review_state === 'rejected' ? ' disabled' : ''}>
                                <i class="fas fa-check"></i> ${active ? 'On Timeline' : isVideo ? 'Approve & Use' : 'Approve Storyboard'}
                            </button>
                            <button type="button" class="btn btn-small btn-secondary" data-script-canvas-visual-take-action="compare" data-take-id="${this.escapeHtml(take.take_id)}"${takes.length < 2 ? ' disabled' : ''}>
                                <i class="fas fa-code-compare"></i> Compare
                            </button>
                            <button type="button" class="btn btn-small btn-secondary" data-script-canvas-visual-take-action="reject" data-take-id="${this.escapeHtml(take.take_id)}"${active ? ' disabled' : ''}>
                                <i class="fas fa-xmark"></i> ${take.review_state === 'rejected' ? 'Rejected' : 'Reject'}
                            </button>
                        </div>
                    </article>
                `;
            }).join('')}
        </div>
        ${this.buildScriptCanvasVisualTakeComparisonMarkup(studio, shot, takes)}
    `;
};

IndexTTSApp.prototype.getScriptCanvasContinuityReview = function(studio, shot) {
    const takeId = String(shot?.approved_take_id || '');
    if (!takeId) return null;
    return [...(studio?.continuity_reviews || [])]
        .reverse()
        .find((review) => String(review.shot_id) === String(shot?.shot_id) && String(review.take_id) === takeId)
        || null;
};

IndexTTSApp.prototype.buildScriptCanvasContinuityReviewMarkup = function(studio, shot) {
    const takesById = new Map((studio?.visual_takes || []).map((take) => [String(take.take_id), take]));
    const activeTake = takesById.get(String(shot?.approved_take_id || '')) || null;
    const review = this.getScriptCanvasContinuityReview(studio, shot);
    const busy = Boolean(this.scriptCanvasState?.scriptCanvasVisualPlanningBusy);
    const status = String(review?.status || shot?.continuity_status || 'pending');
    const statusPresentation = {
        pending: { label: 'Not reviewed', icon: 'fa-circle', tone: 'pending' },
        needs_review: { label: 'Editor review needed', icon: 'fa-magnifying-glass', tone: 'warning' },
        passed: { label: 'Passed by editor', icon: 'fa-check', tone: 'passed' },
        overridden: { label: 'Accepted with note', icon: 'fa-shield-halved', tone: 'overridden' },
    }[status] || { label: 'Not reviewed', icon: 'fa-circle', tone: 'pending' };
    const categories = review?.evidence?.categories || {};
    const scoring = review?.evidence?.scoring || {};
    const localScorerRan = String(review?.scorer_kind || '') === 'local_model';
    const scorerLabel = localScorerRan ? 'DINOv2 Base visual similarity' : 'Reference evidence only';
    const categoryOrder = [
        ['actor_identity', 'Actor identity'],
        ['wardrobe_colour', 'Wardrobe and colour'],
        ['object', 'Objects and vehicles'],
        ['location', 'Location'],
        ['style', 'Visual style'],
        ['adjacent_shot', 'Adjacent shots'],
    ];
    const warningFindings = (review?.findings || []).filter((finding) => finding.severity === 'warning');
    const guidance = Array.isArray(review?.regeneration_guidance) ? review.regeneration_guidance : [];
    return `
        <section class="script-canvas-continuity-review" aria-label="Continuity review">
            <div class="script-canvas-continuity-heading">
                <div>
                    <span class="script-canvas-selected-line-label">Continuity review</span>
                    <strong>${activeTake ? 'Compare the approved take with trusted production evidence.' : 'Approve a visual take before checking continuity.'}</strong>
                    <small>${this.escapeHtml(scorerLabel)}. Similarity is a drift screen, not face recognition or automatic approval. Your editor decision is authoritative.</small>
                </div>
                <span class="script-canvas-continuity-status ${this.escapeHtml(statusPresentation.tone)}">
                    <i class="fas ${this.escapeHtml(statusPresentation.icon)}"></i> ${this.escapeHtml(statusPresentation.label)}
                </span>
            </div>
            ${review ? `
                <div class="script-canvas-continuity-evidence">
                    ${categoryOrder.map(([categoryId, fallbackLabel]) => {
                        const item = categories[categoryId] || {};
                        const scoreResult = scoring[categoryId] || {};
                        const score = Number(scoreResult.score);
                        const minimum = Number(scoreResult.minimum_frame_score);
                        const scored = scoreResult.status === 'scored' && Number.isFinite(score);
                        const driftFlag = Boolean(scoreResult.drift_flag);
                        const elementNames = Array.isArray(item.element_names) ? item.element_names : [];
                        const adjacentTakes = Array.isArray(item.takes) ? item.takes : [];
                        const evidenceLabel = elementNames.length
                            ? elementNames.join(', ')
                            : adjacentTakes.length
                                ? adjacentTakes.map((candidate) => candidate.take_id).join(', ')
                                : item.coverage === 'not_applicable' ? 'Not assigned' : 'No approved comparison yet';
                        const ready = item.coverage === 'ready';
                        const missing = item.coverage === 'missing_references';
                        return `
                            <article class="script-canvas-continuity-evidence-row ${missing || driftFlag ? 'is-warning' : ''}">
                                <div>
                                    <strong>${this.escapeHtml(item.label || fallbackLabel)}</strong>
                                    <small>${this.escapeHtml(evidenceLabel)}</small>
                                </div>
                                <span class="${scored && !driftFlag ? 'is-ready' : missing || driftFlag ? 'is-warning' : ''}">
                                    ${scored
                                        ? `${Math.round(score * 100)}% visual similarity`
                                        : ready
                                            ? `${Number(item.reference_ids?.length || adjacentTakes.length || 0)} evidence item${Number(item.reference_ids?.length || adjacentTakes.length || 0) === 1 ? '' : 's'}`
                                            : missing ? 'References missing' : 'Not applicable'}
                                </span>
                                <small>${scored
                                    ? `${driftFlag ? 'Review suggested' : 'Screen complete'}${Number.isFinite(minimum) ? ` · lowest frame ${Math.round(minimum * 100)}%` : ''}`
                                    : 'Not automatically scored'}</small>
                            </article>
                        `;
                    }).join('')}
                </div>
                ${warningFindings.length ? `
                    <div class="script-canvas-continuity-warning">
                        <i class="fas fa-triangle-exclamation"></i>
                        <div>
                            <strong>Reference coverage needs attention</strong>
                            ${warningFindings.map((finding) => `<small>${this.escapeHtml(finding.summary || finding.title || '')}</small>`).join('')}
                        </div>
                    </div>
                ` : ''}
                ${guidance.length ? `
                    <details class="script-canvas-continuity-guidance">
                        <summary>Targeted regeneration guidance</summary>
                        <ul>${guidance.map((item) => `<li>${this.escapeHtml(item)}</li>`).join('')}</ul>
                    </details>
                ` : ''}
                ${review.reviewer_decision ? `
                    <div class="script-canvas-continuity-decision-note">
                        <strong>Editor note</strong>
                        <span>${this.escapeHtml(review.reviewer_decision)}</span>
                    </div>
                ` : ''}
                <label class="script-canvas-selected-line-field">
                    <span>Editor note</span>
                    <textarea id="script-canvas-continuity-note" rows="2" placeholder="Describe the drift to fix, or why this take is acceptable.">${this.escapeHtml(review.reviewer_decision || '')}</textarea>
                    <small>A note is required for regeneration and overrides.</small>
                </label>
                <div class="script-canvas-continuity-actions">
                    <button type="button" class="btn btn-primary" data-script-canvas-continuity-decision="passed"${busy ? ' disabled' : ''}>
                        <i class="fas fa-check"></i> Mark Passed
                    </button>
                    <button type="button" class="btn btn-secondary" data-script-canvas-continuity-decision="needs_review"${busy ? ' disabled' : ''}>
                        <i class="fas fa-rotate"></i> Needs Regeneration
                    </button>
                    <button type="button" class="btn btn-secondary" data-script-canvas-continuity-decision="overridden"${busy ? ' disabled' : ''}>
                        <i class="fas fa-shield-halved"></i> Override &amp; Accept
                    </button>
                    <button type="button" class="btn btn-secondary" id="script-canvas-prepare-continuity-btn"${activeTake && !busy ? '' : ' disabled'}>
                        <i class="fas fa-arrows-rotate"></i> Run Local Check Again
                    </button>
                </div>
            ` : `
                <div class="script-canvas-continuity-empty">
                    <p>${activeTake
                        ? 'Run a traceable local similarity screen across actor appearance, wardrobe, objects, location, style, and nearby approved shots. First use downloads the pinned 347 MB DINOv2 model once.'
                        : 'Choose and approve the storyboard or motion take you want to use first.'}</p>
                    <button type="button" class="btn btn-primary" id="script-canvas-prepare-continuity-btn"${activeTake && !busy ? '' : ' disabled'}>
                        <i class="fas ${busy ? 'fa-spinner fa-spin' : 'fa-magnifying-glass'}"></i> Run Local Continuity Check
                    </button>
                </div>
            `}
        </section>
    `;
};

IndexTTSApp.prototype.buildScriptCanvasMotionGenerationMarkup = function(studio, shot, segment) {
    const profile = this.getScriptCanvasVideoProfile();
    const sourceTake = this.getScriptCanvasApprovedStoryboardTake(studio, shot);
    const shotDuration = Math.max(0.5, safeNumber(shot?.duration_hint, safeNumber(segment?.duration, 4)));
    const tooLong = shotDuration > profile.maxDuration + 0.001;
    const locked = Boolean(shot?.locked);
    const busy = Boolean(this.scriptCanvasState?.scriptCanvasVisualPlanningBusy);
    const hasMotionTake = (shot?.take_ids || []).some((takeId) => (
        (studio?.visual_takes || []).find((take) => take.take_id === takeId)?.media_type === 'video'
    ));
    const importedSource = String(sourceTake?.asset_filename || '').startsWith('visual-import-');
    const canGenerate = Boolean(sourceTake && !tooLong && !locked && !busy);
    const prompt = String(
        this.scriptCanvasState?.scriptCanvasMotionPrompt
        || [
            shot?.action || shot?.prompt || segment?.text || '',
            shot?.camera_movement ? `Camera movement: ${shot.camera_movement}.` : '',
            'Natural coherent movement. Preserve identity, wardrobe, objects, lighting, and composition.',
        ].filter(Boolean).join(' '),
    );
    const readinessMessage = locked
        ? 'Unlock this approved shot before generating another motion take.'
        : !sourceTake
            ? 'Approve a storyboard image first. Motion always starts from a reviewed project take.'
            : tooLong
                ? `${profile.label} supports up to ${profile.maxDuration} seconds, but this shot is ${shotDuration.toFixed(1)} seconds. Split or shorten the shot first.`
                : `${shotDuration.toFixed(1)} seconds will be generated once from the approved storyboard. Draft to Take will never loop or freeze it to fill time.`;
    return `
        <section class="script-canvas-motion-generation ${canGenerate ? 'is-ready' : ''}" aria-label="Motion generation">
            <div class="script-canvas-motion-generation-heading">
                <div>
                    <span class="script-canvas-selected-line-label">Motion take</span>
                    <strong>Animate the approved storyboard frame.</strong>
                    <small>${this.escapeHtml(readinessMessage)}</small>
                </div>
                <span class="script-canvas-visual-plan-status ${canGenerate ? 'ready' : 'missing'}">
                    <i class="fas ${canGenerate ? 'fa-check' : 'fa-circle-exclamation'}"></i>
                    ${canGenerate ? 'Ready to animate' : 'Needs attention'}
                </span>
            </div>
            <div class="script-canvas-motion-generation-grid">
                <label class="script-canvas-selected-line-field">
                    <span>Video profile</span>
                    <select id="script-canvas-video-profile"${busy || locked ? ' disabled' : ''}>
                        ${Object.values(SCRIPT_CANVAS_VIDEO_PROFILES).map((candidate) => `
                            <option value="${this.escapeHtml(candidate.id)}"${candidate.id === profile.id ? ' selected' : ''}>${this.escapeHtml(candidate.label)}</option>
                        `).join('')}
                    </select>
                    <small>${this.escapeHtml(profile.description)}</small>
                </label>
                ${profile.supportsConditioningStrength ? `
                    <label class="script-canvas-selected-line-field">
                        <span>Storyboard adherence</span>
                        <input id="script-canvas-video-conditioning" type="range" min="0.5" max="1" step="0.05" value="${safeNumber(this.scriptCanvasState?.scriptCanvasVideoConditioningStrength, profile.conditioningStrength)}"${busy || locked ? ' disabled' : ''}>
                        <small><span id="script-canvas-video-conditioning-value">${safeNumber(this.scriptCanvasState?.scriptCanvasVideoConditioningStrength, profile.conditioningStrength).toFixed(2)}</span> keeps the preview close to the approved frame.</small>
                    </label>
                ` : ''}
                <label class="script-canvas-selected-line-field script-canvas-selected-line-field-wide">
                    <span>Motion direction</span>
                    <textarea id="script-canvas-motion-prompt" rows="3"${busy || locked ? ' disabled' : ''}>${this.escapeHtml(prompt)}</textarea>
                    <small>Describe subject movement and camera movement. Do not repeat appearance details already locked by the storyboard.</small>
                </label>
                ${importedSource ? `
                    <label class="script-canvas-motion-rights-confirmation">
                        <input id="script-canvas-motion-source-rights" type="checkbox"${busy || locked ? ' disabled' : ''}>
                        <span>I own or am licensed to animate this imported storyboard image.</span>
                    </label>
                ` : ''}
            </div>
            <div class="script-canvas-motion-generation-actions">
                <button type="button" class="btn ${canGenerate ? 'btn-primary' : 'btn-secondary'}" id="script-canvas-generate-motion-take-btn"${canGenerate ? '' : ' disabled'}>
                    <i class="fas ${busy ? 'fa-spinner fa-spin' : 'fa-film'}"></i>
                    ${hasMotionTake ? 'Retry Motion Take' : 'Generate Motion Take'}
                </button>
                ${sourceTake ? `<small>Source: ${this.escapeHtml(sourceTake.model_id || 'approved storyboard')} &middot; ${this.escapeHtml(sourceTake.take_id)}</small>` : ''}
            </div>
        </section>
    `;
};

IndexTTSApp.prototype.buildScriptCanvasVisualPlanningMarkup = function({ project, track, segment }) {
    const context = this.getScriptCanvasVisualPlanningContext(track, segment, project);
    const { studio, shot, placeholder, roleLabel, assignedActorId } = context;
    const locked = Boolean(shot?.locked);
    const disabled = locked || this.scriptCanvasState?.scriptCanvasVisualPlanningBusy ? ' disabled' : '';
    const hasMedia = Boolean(placeholder?.segment?.visual_filename);
    const planStatus = hasMedia
        ? `${String(placeholder.segment.visual_media_type || 'image').toLowerCase() === 'video' ? 'Video' : 'Image'} ready on the visual timeline`
        : placeholder
            ? 'Planned on the visual timeline - media still needed'
            : 'Not planned on the visual timeline yet';
    const actorCount = (studio.elements || []).filter((element) => element.element_type === 'actor').length;
    const recurringElementCount = (studio.elements || []).filter((element) => element.element_type !== 'actor').length;
    const prompt = shot?.prompt || segment?.text || '';
    const action = shot?.action || segment?.text || '';
    const duration = Math.max(0.5, safeNumber(shot?.duration_hint, safeNumber(segment?.duration, 4)));
    const propAndObjectIds = [...new Set([...(shot?.prop_ids || []), ...(shot?.object_ids || [])])];
    const references = this.getScriptCanvasShotReferenceContext(studio, shot);
    const visualSelection = this.getEffectiveImageGenerationSelection?.() || {};
    const storyboardProfileSelected = visualSelection.model === 'qwen-image-edit-2511';
    const canGenerate = Boolean(
        shot
        && storyboardProfileSelected
        && references.selectedReferences.length
        && !locked
        && !this.scriptCanvasState?.scriptCanvasVisualPlanningBusy
    );

    return `
        <div class="script-canvas-visual-plan" data-shot-id="${this.escapeHtml(shot?.shot_id || '')}">
            <div class="script-canvas-visual-plan-heading">
                <div>
                    <span class="script-canvas-selected-line-label">Visual shot for ${this.escapeHtml(roleLabel)}</span>
                    <strong>${this.escapeHtml(planStatus)}</strong>
                    <small>${actorCount} visual actor${actorCount === 1 ? '' : 's'} and ${recurringElementCount} world element${recurringElementCount === 1 ? '' : 's'} available in this project.</small>
                </div>
                <span class="script-canvas-visual-plan-status ${hasMedia ? 'ready' : placeholder ? 'planned' : 'missing'}">
                    <i class="fas ${hasMedia ? 'fa-check' : placeholder ? 'fa-clapperboard' : 'fa-circle-plus'}"></i>
                    ${hasMedia ? 'Media ready' : placeholder ? 'Planned' : 'Needs plan'}
                </span>
            </div>
            ${locked ? '<div class="script-canvas-visual-plan-lock"><i class="fas fa-lock"></i> This shot plan is locked in Cast & World.</div>' : ''}
            <div class="script-canvas-visual-plan-grid">
                <label class="script-canvas-selected-line-field">
                    <span>Visual actor</span>
                    <select id="script-canvas-shot-actor"${disabled}>
                        ${this.buildScriptCanvasPlanningElementOptions(studio, 'actor', [assignedActorId], 'No actor assigned')}
                    </select>
                    <small>The script role remains ${this.escapeHtml(roleLabel)}.</small>
                </label>
                <label class="script-canvas-selected-line-field">
                    <span>Location</span>
                    <select id="script-canvas-shot-location"${disabled}>
                        ${this.buildScriptCanvasPlanningElementOptions(studio, 'location', shot?.location_ids || [], 'No location assigned')}
                    </select>
                </label>
                <label class="script-canvas-selected-line-field">
                    <span>Wardrobe</span>
                    <select id="script-canvas-shot-wardrobe" multiple size="3"${disabled}>
                        ${this.buildScriptCanvasPlanningElementOptions(studio, 'wardrobe', shot?.wardrobe_ids || [], 'No wardrobe assigned')}
                    </select>
                </label>
                <label class="script-canvas-selected-line-field">
                    <span>Props and objects</span>
                    <select id="script-canvas-shot-objects" multiple size="3"${disabled}>
                        ${this.buildScriptCanvasPlanningMultiElementOptions(studio, [
                            { type: 'prop', label: 'Props' },
                            { type: 'object', label: 'Objects' },
                        ], propAndObjectIds)}
                    </select>
                </label>
                <label class="script-canvas-selected-line-field">
                    <span>Framing</span>
                    <select id="script-canvas-shot-framing"${disabled}>
                        ${this.buildScriptCanvasShotDirectionOptions(SHOT_FRAMING_OPTIONS, shot?.framing || '')}
                    </select>
                </label>
                <label class="script-canvas-selected-line-field">
                    <span>Camera movement</span>
                    <select id="script-canvas-shot-movement"${disabled}>
                        ${this.buildScriptCanvasShotDirectionOptions(SHOT_MOVEMENT_OPTIONS, shot?.camera_movement || '')}
                    </select>
                </label>
                <label class="script-canvas-selected-line-field">
                    <span>Shot duration</span>
                    <input id="script-canvas-shot-duration" type="number" min="0.5" step="0.1" value="${duration.toFixed(1)}"${disabled}>
                    <small>Starts aligned with the selected dialogue clip.</small>
                </label>
                <label class="script-canvas-selected-line-field script-canvas-selected-line-field-wide">
                    <span>On-screen action</span>
                    <textarea id="script-canvas-shot-action" rows="2"${disabled}>${this.escapeHtml(action)}</textarea>
                </label>
                <label class="script-canvas-selected-line-field script-canvas-selected-line-field-wide">
                    <span>Visual prompt</span>
                    <textarea id="script-canvas-shot-prompt" rows="3"${disabled}>${this.escapeHtml(prompt)}</textarea>
                </label>
                <label class="script-canvas-selected-line-field script-canvas-selected-line-field-wide">
                    <span>Always avoid in this shot</span>
                    <textarea id="script-canvas-shot-negative" rows="2" placeholder="identity drift, changing wardrobe, repeated frames"${disabled}>${this.escapeHtml(shot?.negative_prompt || '')}</textarea>
                </label>
            </div>
            ${shot ? `
                <section class="script-canvas-storyboard-generation" aria-label="Storyboard generation">
                    <div class="script-canvas-storyboard-readiness ${canGenerate ? 'is-ready' : ''}">
                        <div>
                            <span class="script-canvas-selected-line-label">Storyboard engine</span>
                            <strong>${storyboardProfileSelected ? 'Qwen Image Edit 2511' : 'Choose Qwen Image Edit 2511 in Model Manager'}</strong>
                            <small>${references.selectedReferences.length
                                ? `${references.selectedReferences.length} approved reference${references.selectedReferences.length === 1 ? '' : 's'} ready${references.overflowCount ? `; ${references.overflowCount} extra not sent` : ''}.`
                                : 'Approve at least one Cast & World identity and its reference pack before generation.'}</small>
                            ${references.missingElements.length ? `<small class="script-canvas-storyboard-warning">Missing approved references: ${this.escapeHtml(references.missingElements.join(', '))}</small>` : ''}
                        </div>
                        <button type="button" class="btn ${canGenerate ? 'btn-primary' : 'btn-secondary'}" id="script-canvas-generate-storyboard-take-btn"${canGenerate ? '' : ' disabled'}>
                            <i class="fas ${this.scriptCanvasState?.scriptCanvasVisualPlanningBusy ? 'fa-spinner fa-spin' : 'fa-wand-magic-sparkles'}"></i>
                            Generate Storyboard Take
                        </button>
                        ${!storyboardProfileSelected ? `
                            <button type="button" class="btn btn-primary" id="script-canvas-open-visual-models-btn">
                                <i class="fas fa-cubes"></i> Open Visual Models
                            </button>
                        ` : ''}
                    </div>
                    ${this.buildScriptCanvasVisualTakesMarkup(studio, shot)}
                    ${this.buildScriptCanvasMotionGenerationMarkup(studio, shot, segment)}
                    ${this.buildScriptCanvasContinuityReviewMarkup(studio, shot)}
                    ${shot.approved_take_id ? `
                        <button type="button" class="btn btn-small btn-secondary" id="script-canvas-lock-visual-shot-btn">
                            <i class="fas ${locked ? 'fa-lock-open' : 'fa-lock'}"></i> ${locked ? 'Unlock Approved Shot' : 'Lock Approved Shot'}
                        </button>
                    ` : ''}
                </section>
            ` : ''}
            <div class="script-canvas-visual-plan-actions">
                <button type="button" class="btn btn-primary" id="script-canvas-save-shot-plan-btn"${disabled}>
                    <i class="fas ${this.scriptCanvasState?.scriptCanvasVisualPlanningBusy ? 'fa-spinner fa-spin' : 'fa-clapperboard'}"></i>
                    ${shot ? 'Update Shot Plan' : 'Create Shot Plan'}
                </button>
                <button type="button" class="btn btn-secondary" id="script-canvas-open-cast-world-btn">
                    <i class="fas fa-people-group"></i> Open Cast &amp; World
                </button>
            </div>
        </div>
    `;
};

IndexTTSApp.prototype.buildScriptCanvasSoundDesignMarkup = function({ track }) {
    return `
        <div class="script-canvas-sound-design-plan">
            <div class="script-canvas-visual-plan-heading">
                <div>
                    <span class="script-canvas-selected-line-label">Sound around ${this.escapeHtml(track?.track_name || 'this line')}</span>
                    <strong>Add cues without changing the script dialogue.</strong>
                    <small>New clips are placed on their matching SFX, ambience, or music lane and may overlap dialogue.</small>
                </div>
                <i class="fas fa-bolt script-canvas-sound-design-icon" aria-hidden="true"></i>
            </div>
            <label class="script-canvas-selected-line-field" for="script-canvas-selected-add-clip-type">
                <span>Sound clip type</span>
                <select id="script-canvas-selected-add-clip-type">
                    <option value="sfx">SFX</option>
                    <option value="ambience">Ambience</option>
                    <option value="music">Music</option>
                </select>
            </label>
            <div class="script-canvas-visual-plan-actions">
                <button type="button" class="btn btn-secondary" id="script-canvas-sound-before-btn">
                    <i class="fas fa-arrow-left"></i> Add Before
                </button>
                <button type="button" class="btn btn-primary" id="script-canvas-sound-after-btn">
                    <i class="fas fa-arrow-right"></i> Add After
                </button>
                <button type="button" class="btn btn-secondary" id="script-canvas-open-sfx-studio-btn">
                    <i class="fas fa-sliders"></i> Open SFX &amp; Music
                </button>
            </div>
        </div>
    `;
};

IndexTTSApp.prototype.ensureScriptCanvasPlanningStudioState = async function(projectId) {
    const activeProject = this.timelineState?.currentTimelineProject;
    if (!projectId || !activeProject) {
        throw new Error('Place or load a timeline before planning visuals.');
    }
    if (this.productionStudioState?.saving) {
        throw new Error('Cast & World is saving. Wait a moment, then plan the shot again.');
    }
    if (this.productionStudioState?.loadedProjectId !== projectId) {
        const embedded = activeProject.production_studio;
        const payload = embedded && typeof embedded === 'object'
            ? embedded
            : await this.getProductionStudioStateRequest(projectId, { suppressErrorNotification: true });
        this.productionStudioState.productionStudio = this.normalizeProductionStudioPayload(payload || {});
        this.productionStudioState.loadedProjectId = projectId;
    }
    return this.normalizeProductionStudioPayload(this.productionStudioState.productionStudio || {});
};

IndexTTSApp.prototype.findScriptCanvasVisualPlaceholder = function(project, sourceSegmentId, shotId = '') {
    return (project?.tracks || [])
        .filter((track) => String(track.track_type || '').toLowerCase() === 'visual')
        .flatMap((track) => (track.segments || []).map((segment) => ({ track, segment })))
        .find(({ segment }) => (
            String(segment.visual_provenance?.source_timeline_segment_id || '') === String(sourceSegmentId || '')
            || (shotId && String(segment.visual_provenance?.production_studio_shot_id || '') === String(shotId))
        )) || null;
};

IndexTTSApp.prototype.upsertScriptCanvasVisualPlan = async function({
    projectId,
    project,
    studio,
    visualTrack,
    sourceTrack,
    sourceSegment,
    values = null,
}) {
    const sourceSegmentId = String(sourceSegment.segment_id || '');
    const sourceLineId = String(sourceSegment.script_canvas_line_id || '');
    const roleLabel = String(sourceTrack.track_name || 'Narrator').trim() || 'Narrator';
    let shotIndex = (studio.shots || []).findIndex((candidate) => (
        (candidate.timeline_segment_ids || []).includes(sourceSegmentId)
        || (sourceLineId && (candidate.script_canvas_line_ids || []).includes(sourceLineId))
    ));
    let shot = shotIndex >= 0 ? cloneVisualPlanningValue(studio.shots[shotIndex]) : null;
    const casting = (studio.role_castings || []).find((candidate) => (
        normalizeRoleKey(candidate.role_label) === normalizeRoleKey(roleLabel)
    ));
    if (!shot) {
        shot = {
            shot_id: createVisualPlanningId('shot'),
            script_canvas_chapter_id: sourceSegment.script_canvas_chapter_id || null,
            script_canvas_scene_id: sourceSegment.script_canvas_scene_id || null,
            script_canvas_line_ids: sourceLineId ? [sourceLineId] : [],
            timeline_segment_ids: [sourceSegmentId],
            start_time_hint: Math.max(0, safeNumber(sourceSegment.start_time, 0)),
            duration_hint: Math.max(0.5, safeNumber(sourceSegment.duration, 4)),
            role_actor_assignments: casting?.visual_actor_id ? { [roleLabel]: casting.visual_actor_id } : {},
            location_ids: [],
            wardrobe_ids: [],
            prop_ids: [],
            vehicle_ids: [],
            object_ids: [],
            style_ids: [],
            framing: '',
            camera_movement: '',
            action: String(sourceSegment.text || ''),
            prompt: String(sourceSegment.text || ''),
            negative_prompt: '',
            provider_id: null,
            model_id: null,
            take_ids: [],
            approved_take_id: null,
            locked: false,
            continuity_status: 'pending',
        };
        studio.shots.push(shot);
        shotIndex = studio.shots.length - 1;
    }

    if (values && !shot.locked) {
        const assignments = { ...(shot.role_actor_assignments || {}) };
        if (values.actorId) assignments[roleLabel] = values.actorId;
        else delete assignments[roleLabel];
        shot = {
            ...shot,
            role_actor_assignments: assignments,
            location_ids: values.locationId ? [values.locationId] : [],
            wardrobe_ids: values.wardrobeIds,
            prop_ids: values.propIds,
            object_ids: values.objectIds,
            framing: values.framing,
            camera_movement: values.cameraMovement,
            action: values.action,
            prompt: values.prompt,
            negative_prompt: values.negativePrompt,
            duration_hint: values.duration,
        };
    }

    shot.start_time_hint = Math.max(0, safeNumber(sourceSegment.start_time, 0));
    shot.duration_hint = Math.max(0.5, safeNumber(values?.duration, safeNumber(shot.duration_hint, safeNumber(sourceSegment.duration, 4))));
    shot.script_canvas_chapter_id = sourceSegment.script_canvas_chapter_id || shot.script_canvas_chapter_id || null;
    shot.script_canvas_scene_id = sourceSegment.script_canvas_scene_id || shot.script_canvas_scene_id || null;
    shot.script_canvas_line_ids = [...new Set([
        ...(shot.script_canvas_line_ids || []),
        ...(sourceLineId ? [sourceLineId] : []),
    ])];

    let placeholder = this.findScriptCanvasVisualPlaceholder(project, sourceSegmentId, shot.shot_id);
    const provenance = {
        ...(placeholder?.segment?.visual_provenance || {}),
        production_studio_shot_id: shot.shot_id,
        source_timeline_segment_id: sourceSegmentId,
        planning_status: placeholder?.segment?.visual_filename ? 'media_ready' : 'planned',
    };
    const text = String(shot.prompt || shot.action || sourceSegment.text || 'Planned visual shot').trim() || 'Planned visual shot';

    if (placeholder) {
        await this.apiRequest(`/timeline/${encodeURIComponent(projectId)}/tracks/${encodeURIComponent(placeholder.track.track_id)}/segments/${encodeURIComponent(placeholder.segment.segment_id)}`, {
            method: 'PUT',
            body: JSON.stringify({
                start_time: shot.start_time_hint,
                duration: shot.duration_hint,
            }),
        });
        await this.apiRequest(`/timeline/${encodeURIComponent(projectId)}/tracks/${encodeURIComponent(placeholder.track.track_id)}/segments/${encodeURIComponent(placeholder.segment.segment_id)}/properties`, {
            method: 'PUT',
            body: JSON.stringify({
                text,
                visual_placeholder: !placeholder.segment.visual_filename,
                visual_provenance: provenance,
            }),
        });
    } else {
        const response = await this.apiRequest(`/timeline/${encodeURIComponent(projectId)}/tracks/${encodeURIComponent(visualTrack.track_id)}/segments`, {
            method: 'POST',
            body: JSON.stringify({
                track_id: visualTrack.track_id,
                text,
                start_time: shot.start_time_hint,
                duration: shot.duration_hint,
                segment_type: 'visual',
                visual_placeholder: true,
                visual_media_type: 'image',
                visual_motion: 'static',
                visual_fit: 'cover',
                visual_transition: 'crossfade',
                visual_fade_seconds: 0.35,
                visual_provenance: provenance,
                script_canvas_chapter_id: sourceSegment.script_canvas_chapter_id || null,
                script_canvas_scene_id: sourceSegment.script_canvas_scene_id || null,
                script_canvas_line_id: sourceLineId || null,
                script_canvas_chapter_title: sourceSegment.script_canvas_chapter_title || null,
                script_canvas_scene_title: sourceSegment.script_canvas_scene_title || null,
                script_canvas_chapter_index: sourceSegment.script_canvas_chapter_index ?? null,
                script_canvas_scene_index: sourceSegment.script_canvas_scene_index ?? null,
                script_canvas_line_index: sourceSegment.script_canvas_line_index ?? null,
            }),
        });
        placeholder = {
            track: visualTrack,
            segment: response.segment || { segment_id: response.segment_id },
        };
        visualTrack.segments = Array.isArray(visualTrack.segments) ? visualTrack.segments : [];
        if (response.segment) visualTrack.segments.push(response.segment);
    }

    const placeholderSegmentId = String(placeholder?.segment?.segment_id || '');
    shot.timeline_segment_ids = [...new Set([
        ...(shot.timeline_segment_ids || []),
        sourceSegmentId,
        ...(placeholderSegmentId ? [placeholderSegmentId] : []),
    ])];
    studio.shots[shotIndex] = shot;
    return { shot, placeholderSegmentId };
};

IndexTTSApp.prototype.readScriptCanvasVisualPlanForm = function(segment) {
    const propAndObjectIds = selectedValues('script-canvas-shot-objects');
    const studio = this.getScriptCanvasPlanningStudioState();
    const typeById = new Map((studio.elements || []).map((element) => [element.element_id, element.element_type]));
    return {
        actorId: String(document.getElementById('script-canvas-shot-actor')?.value || ''),
        locationId: String(document.getElementById('script-canvas-shot-location')?.value || ''),
        wardrobeIds: selectedValues('script-canvas-shot-wardrobe'),
        propIds: propAndObjectIds.filter((elementId) => typeById.get(elementId) === 'prop'),
        objectIds: propAndObjectIds.filter((elementId) => typeById.get(elementId) === 'object'),
        framing: String(document.getElementById('script-canvas-shot-framing')?.value || ''),
        cameraMovement: String(document.getElementById('script-canvas-shot-movement')?.value || ''),
        duration: Math.max(0.5, safeNumber(document.getElementById('script-canvas-shot-duration')?.value, safeNumber(segment?.duration, 4))),
        action: String(document.getElementById('script-canvas-shot-action')?.value || '').trim(),
        prompt: String(document.getElementById('script-canvas-shot-prompt')?.value || '').trim(),
        negativePrompt: String(document.getElementById('script-canvas-shot-negative')?.value || '').trim(),
    };
};

IndexTTSApp.prototype.saveScriptCanvasSelectedVisualPlan = async function(track, segment) {
    const project = this.timelineState?.currentTimelineProject;
    const projectId = String(project?.project_id || this.timelineState?.currentTimelineProjectId || '');
    if (!projectId || !track || !segment || !isDialogueTimelineSegment(track, segment)) {
        this.showNotification?.('Select A Dialogue Clip', 'Choose a placed dialogue line before planning its visual shot.', 'warning');
        return;
    }
    const values = this.readScriptCanvasVisualPlanForm(segment);
    if (!values.prompt && !values.action) {
        this.showNotification?.('Describe The Shot', 'Add an action or visual prompt before saving the shot plan.', 'warning');
        document.getElementById('script-canvas-shot-action')?.focus();
        return;
    }

    const selectedTrackId = track.track_id;
    const selectedSegmentId = segment.segment_id;
    this.scriptCanvasState.scriptCanvasVisualPlanningBusy = true;
    this.renderScriptCanvasTimelineSummary?.();
    try {
        const savePlan = async () => {
            const studio = await this.ensureScriptCanvasPlanningStudioState(projectId);
            const visualTrack = await this.ensureVisualTimelineTrack?.();
            if (!visualTrack?.track_id) throw new Error('Could not create the visual timeline lane.');
            await this.upsertScriptCanvasVisualPlan({
                projectId,
                project,
                studio,
                visualTrack,
                sourceTrack: track,
                sourceSegment: segment,
                values,
            });
            const saved = await this.saveProductionStudioState?.(studio, 'Shot plan saved to this production.');
            if (!saved) throw new Error('The shot plan was not saved.');
            await this.loadTimelineProject?.(projectId);
        };
        if (typeof this.runTimelineHistoryMutation === 'function') {
            await this.runTimelineHistoryMutation('Plan visual shot', savePlan);
        } else {
            await savePlan();
        }
        this.timelineState.selectedTimelineTrackId = selectedTrackId;
        this.timelineState.selectedTimelineSegmentId = selectedSegmentId;
        this.timelineState.timelineExportDirty = true;
        this.setScriptCanvasSelectedInspectorMode('visual', { render: false });
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.showNotification?.('Visual Shot Planned', 'The shot is aligned to this dialogue clip and remains editable before generation.', 'success');
    } catch (error) {
        console.error('Failed to save Script Canvas visual plan:', error);
        this.showNotification?.('Visual Plan Failed', error.message || 'Could not save this shot plan.', 'error');
        throw error;
    } finally {
        this.scriptCanvasState.scriptCanvasVisualPlanningBusy = false;
        this.renderScriptCanvasTimelineSummary?.();
    }
};

IndexTTSApp.prototype.getScriptCanvasActiveSceneDialogueSegments = function(project = null) {
    const activeProject = project || this.timelineState?.currentTimelineProject;
    const selectedTrack = this.findTimelineTrack?.(this.timelineState?.selectedTimelineTrackId);
    const selectedSegment = this.findTimelineSegment?.(
        this.timelineState?.selectedTimelineTrackId,
        this.timelineState?.selectedTimelineSegmentId,
    );
    const sceneId = String(
        selectedSegment?.script_canvas_scene_id
        || this.scriptCanvasState?.selectedScriptCanvasSceneId
        || '',
    );
    const rows = (activeProject?.tracks || [])
        .flatMap((track) => (track.segments || []).map((segment) => ({ track, segment })))
        .filter(({ track, segment }) => isDialogueTimelineSegment(track, segment));
    const sceneRows = sceneId
        ? rows.filter(({ segment }) => String(segment.script_canvas_scene_id || '') === sceneId)
        : rows;
    return sceneRows.sort((left, right) => (
        safeNumber(left.segment.start_time, 0) - safeNumber(right.segment.start_time, 0)
    ));
};

IndexTTSApp.prototype.planScriptCanvasActiveSceneVisuals = async function() {
    const project = this.timelineState?.currentTimelineProject;
    const projectId = String(project?.project_id || this.timelineState?.currentTimelineProjectId || '');
    const rows = this.getScriptCanvasActiveSceneDialogueSegments(project);
    if (!projectId || !rows.length) {
        this.showNotification?.('Place Dialogue First', 'Place the active scene on the timeline before planning visuals.', 'warning');
        return;
    }

    const previousSelection = {
        trackId: this.timelineState.selectedTimelineTrackId,
        segmentId: this.timelineState.selectedTimelineSegmentId,
    };
    this.scriptCanvasState.scriptCanvasVisualPlanningBusy = true;
    this.setScriptCanvasBusyState?.(true, 'plan-visuals');
    this.showOperationStatus?.(
        'script-canvas-plan-visuals',
        'Planning visual shots',
        `Creating ${rows.length} editable shot placeholder${rows.length === 1 ? '' : 's'} aligned to dialogue timing.`,
        { progress: 20 },
    );
    try {
        const planScene = async () => {
            const studio = await this.ensureScriptCanvasPlanningStudioState(projectId);
            const visualTrack = await this.ensureVisualTimelineTrack?.();
            if (!visualTrack?.track_id) throw new Error('Could not create the visual timeline lane.');
            for (let index = 0; index < rows.length; index += 1) {
                const row = rows[index];
                await this.upsertScriptCanvasVisualPlan({
                    projectId,
                    project,
                    studio,
                    visualTrack,
                    sourceTrack: row.track,
                    sourceSegment: row.segment,
                });
                this.showOperationStatus?.(
                    'script-canvas-plan-visuals',
                    'Planning visual shots',
                    `Aligned shot ${index + 1} of ${rows.length} to the script timeline.`,
                    { progress: 20 + Math.round(((index + 1) / rows.length) * 60) },
                );
            }
            const saved = await this.saveProductionStudioState?.(studio, `${rows.length} visual shot plan${rows.length === 1 ? '' : 's'} saved.`);
            if (!saved) throw new Error('The visual shot plans were not saved.');
            await this.loadTimelineProject?.(projectId);
        };
        if (typeof this.runTimelineHistoryMutation === 'function') {
            await this.runTimelineHistoryMutation('Plan active scene visuals', planScene);
        } else {
            await planScene();
        }
        this.timelineState.selectedTimelineTrackId = previousSelection.trackId;
        this.timelineState.selectedTimelineSegmentId = previousSelection.segmentId;
        this.timelineState.timelineExportDirty = true;
        this.setScriptCanvasSelectedInspectorMode('visual', { render: false });
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.finishOperationStatus?.(
            'script-canvas-plan-visuals',
            'Visual plan ready',
            `${rows.length} shot placeholder${rows.length === 1 ? '' : 's'} now follow the active scene timing.`,
            { progress: 100 },
        );
    } catch (error) {
        console.error('Failed to plan active Script Canvas visuals:', error);
        this.finishOperationStatus?.(
            'script-canvas-plan-visuals',
            'Visual planning failed',
            error.message || 'Could not build the visual plan.',
            { type: 'error', durationMs: 7000 },
        );
        throw error;
    } finally {
        this.scriptCanvasState.scriptCanvasVisualPlanningBusy = false;
        this.setScriptCanvasBusyState?.(false);
        this.renderScriptCanvasTimelineSummary?.();
    }
};

IndexTTSApp.prototype.getScriptCanvasStoryboardDimensions = function(studio = {}) {
    const aspectRatio = String(studio?.visual_bible?.aspect_ratio || '16:9').trim();
    if (aspectRatio === '9:16') return { width: 768, height: 1344 };
    if (aspectRatio === '1:1') return { width: 1024, height: 1024 };
    if (aspectRatio === '4:3') return { width: 1152, height: 864 };
    return { width: 1344, height: 768 };
};

IndexTTSApp.prototype.updateScriptCanvasVisualPlaceholderMedia = async function({
    projectId,
    placeholder,
    shot,
    take = null,
}) {
    if (!projectId || !placeholder?.track?.track_id || !placeholder?.segment?.segment_id) {
        throw new Error('The planned visual timeline clip could not be found.');
    }
    const generationProvenance = take?.generation_provenance || {};
    await this.apiRequest(`/timeline/${encodeURIComponent(projectId)}/tracks/${encodeURIComponent(placeholder.track.track_id)}/segments/${encodeURIComponent(placeholder.segment.segment_id)}/properties`, {
        method: 'PUT',
        body: JSON.stringify({
            visual_filename: take?.asset_filename || null,
            visual_placeholder: !take,
            visual_media_type: take?.media_type || 'image',
            visual_provenance: {
                ...(placeholder.segment.visual_provenance || {}),
                ...generationProvenance,
                production_studio_shot_id: shot.shot_id,
                production_studio_take_id: take?.take_id || null,
                source_timeline_segment_id: placeholder.segment.visual_provenance?.source_timeline_segment_id || null,
                planning_status: take ? (take.review_state === 'approved' ? 'approved' : 'take_generated') : 'planned',
            },
        }),
    });
};

IndexTTSApp.prototype.generateScriptCanvasStoryboardTake = async function(track, segment) {
    const project = this.timelineState?.currentTimelineProject;
    const projectId = String(project?.project_id || this.timelineState?.currentTimelineProjectId || '');
    const context = this.getScriptCanvasVisualPlanningContext(track, segment, project);
    const { shot, placeholder } = context;
    if (!projectId || !shot || !placeholder) {
        this.showNotification?.('Plan The Shot First', 'Save this visual shot plan before generating a storyboard take.', 'warning');
        return;
    }
    if (shot.locked) {
        this.showNotification?.('Shot Is Locked', 'Unlock the approved shot before generating another take.', 'warning');
        return;
    }
    const selection = this.getEffectiveImageGenerationSelection?.() || {};
    if (selection.model !== 'qwen-image-edit-2511') {
        this.showNotification?.('Choose The Storyboard Engine', 'Select Qwen Image Edit 2511 in Settings > Model Manager, test it, then assign it to this project.', 'warning');
        return;
    }
    const referenceContext = this.getScriptCanvasShotReferenceContext(context.studio, shot);
    if (!referenceContext.selectedReferences.length) {
        this.showNotification?.('Approve References First', 'Open Cast & World and approve at least one identity and its reference pack.', 'warning');
        return;
    }

    const selectedTrackId = track.track_id;
    const selectedSegmentId = segment.segment_id;
    const dimensions = this.getScriptCanvasStoryboardDimensions(context.studio);
    const promptParts = [
        shot.prompt || shot.action || segment.text,
        shot.framing ? `Framing: ${shot.framing}.` : '',
        shot.camera_movement ? `Camera intent: ${shot.camera_movement}.` : '',
        context.studio.visual_bible?.lighting ? `Lighting: ${context.studio.visual_bible.lighting}.` : '',
        context.studio.visual_bible?.camera_language ? `Visual language: ${context.studio.visual_bible.camera_language}.` : '',
        'Preserve the approved identities and recurring objects from the supplied reference images.',
    ].filter(Boolean);
    const negativePrompt = [
        context.studio.visual_bible?.negative_prompt,
        shot.negative_prompt,
    ].filter(Boolean).join(', ');

    this.scriptCanvasState.scriptCanvasVisualPlanningBusy = true;
    this.setScriptCanvasBusyState?.(true, 'generate-storyboard-take');
    this.showOperationStatus?.(
        'script-canvas-storyboard-take',
        'Generating storyboard take',
        `Sending ${referenceContext.selectedReferences.length} approved reference${referenceContext.selectedReferences.length === 1 ? '' : 's'} to local Qwen Image Edit.`,
        { progress: 15 },
    );
    this.renderScriptCanvasTimelineSummary?.();
    try {
        const result = await this.generateVisualAsset?.({
            selection,
            prompt: promptParts.join(' '),
            negative_prompt: negativePrompt,
            width: dimensions.width,
            height: dimensions.height,
            steps: 40,
            references: referenceContext.selectedReferences.map((reference) => ({
                reference_id: reference.reference_id,
                kind: reference.asset_kind,
                filename: reference.filename,
                content_hash: reference.content_hash,
            })),
        }, { suppressErrorNotification: true });
        this.showOperationStatus?.(
            'script-canvas-storyboard-take',
            'Saving storyboard take',
            'The image is ready. Recording its provider, model, seed, and reference hashes in this project.',
            { progress: 82 },
        );
        const nextStudio = this.normalizeProductionStudioPayload(context.studio);
        const nextShot = nextStudio.shots.find((candidate) => candidate.shot_id === shot.shot_id);
        if (!nextShot) throw new Error('The saved shot plan changed while generation was running.');
        const generation = result.generation_provenance || {};
        const take = {
            take_id: createVisualPlanningId('visual-take'),
            shot_id: nextShot.shot_id,
            asset_filename: result.filename,
            media_type: 'image',
            duration: Math.max(0.5, safeNumber(nextShot.duration_hint, safeNumber(segment.duration, 4))),
            source_frame_hashes: [],
            reference_hashes: [...(result.reference_hashes || [])],
            reference_ids: [...(result.reference_ids || [])],
            provider_id: generation.engine_id || selection.provider_id,
            model_id: result.model_id || selection.model,
            model_revision: result.model_revision || generation.model_revision || null,
            licence_provenance: {
                model_license: generation.model_license || '',
                commercial_status: generation.commercial_status || 'unknown',
                redistribution_status: generation.redistribution_status || 'unknown',
            },
            prompt: promptParts.join(' '),
            negative_prompt: negativePrompt,
            seed: result.generation_settings?.seed ?? null,
            generation_settings: cloneVisualPlanningValue(result.generation_settings || {}),
            generation_provenance: cloneVisualPlanningValue(generation),
            created_at: new Date().toISOString(),
            review_state: 'needs_review',
        };
        nextStudio.visual_takes.push(take);
        nextShot.take_ids = [...new Set([...(nextShot.take_ids || []), take.take_id])];
        nextShot.provider_id = selection.provider_id;
        nextShot.model_id = selection.model;
        nextShot.continuity_status = 'pending';
        await this.saveProductionStudioState?.(nextStudio, 'Storyboard take saved for review.');
        await this.updateScriptCanvasVisualPlaceholderMedia({ projectId, placeholder, shot: nextShot, take });
        await this.loadTimelineProject?.(projectId);
        this.timelineState.selectedTimelineTrackId = selectedTrackId;
        this.timelineState.selectedTimelineSegmentId = selectedSegmentId;
        this.setScriptCanvasSelectedInspectorMode('visual', { render: false });
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.finishOperationStatus?.(
            'script-canvas-storyboard-take',
            'Storyboard take ready for review',
            'Compare the new take, then approve or reject it. Export remains blocked until a planned shot has an approved take.',
            { progress: 100 },
        );
    } catch (error) {
        console.error('Failed to generate Script Canvas storyboard take:', error);
        this.finishOperationStatus?.(
            'script-canvas-storyboard-take',
            'Storyboard generation failed',
            error.message || 'The local storyboard provider could not generate this take.',
            { type: 'error', durationMs: 9000 },
        );
        throw error;
    } finally {
        this.scriptCanvasState.scriptCanvasVisualPlanningBusy = false;
        this.setScriptCanvasBusyState?.(false);
        this.renderScriptCanvasTimelineSummary?.();
    }
};

IndexTTSApp.prototype.generateScriptCanvasMotionTake = async function(track, segment) {
    const project = this.timelineState?.currentTimelineProject;
    const projectId = String(project?.project_id || this.timelineState?.currentTimelineProjectId || '');
    const context = this.getScriptCanvasVisualPlanningContext(track, segment, project);
    const { studio, shot } = context;
    const sourceTake = this.getScriptCanvasApprovedStoryboardTake(studio, shot);
    if (!projectId || !shot || !context.placeholder) {
        this.showNotification?.('Plan The Shot First', 'Save this visual shot plan before generating motion.', 'warning');
        return;
    }
    if (shot.locked) {
        this.showNotification?.('Shot Is Locked', 'Unlock the approved shot before generating another motion take.', 'warning');
        return;
    }
    if (!sourceTake) {
        this.showNotification?.('Approve A Storyboard First', 'Choose and approve an image take before generating motion.', 'warning');
        return;
    }

    const profile = this.getScriptCanvasVideoProfile(document.getElementById('script-canvas-video-profile')?.value);
    const duration = Math.max(0.5, safeNumber(shot.duration_hint, safeNumber(segment?.duration, 4)));
    if (duration > profile.maxDuration + 0.001) {
        this.showNotification?.(
            'Split Or Shorten This Shot',
            `${profile.label} supports up to ${profile.maxDuration} seconds. This shot is ${duration.toFixed(1)} seconds.`,
            'warning',
        );
        return;
    }
    const prompt = String(document.getElementById('script-canvas-motion-prompt')?.value || '').trim();
    if (!prompt) {
        this.showNotification?.('Describe The Motion', 'Describe the subject and camera movement for this take.', 'warning');
        document.getElementById('script-canvas-motion-prompt')?.focus();
        return;
    }
    const importedSource = String(sourceTake.asset_filename || '').startsWith('visual-import-');
    const confirmImportedSourceRights = Boolean(document.getElementById('script-canvas-motion-source-rights')?.checked);
    if (importedSource && !confirmImportedSourceRights) {
        this.showNotification?.('Confirm Image Rights', 'Confirm that you own or are licensed to animate this imported image.', 'warning');
        return;
    }

    const selectedTrackId = track.track_id;
    const selectedSegmentId = segment.segment_id;
    const conditioningStrength = safeNumber(
        document.getElementById('script-canvas-video-conditioning')?.value,
        profile.conditioningStrength,
    );
    this.scriptCanvasState.scriptCanvasVideoProfileId = profile.id;
    this.scriptCanvasState.scriptCanvasVideoConditioningStrength = conditioningStrength;
    this.scriptCanvasState.scriptCanvasMotionPrompt = prompt;
    this.scriptCanvasState.scriptCanvasVisualPlanningBusy = true;
    this.setScriptCanvasBusyState?.(true, 'generate-motion-take');
    this.showOperationStatus?.(
        'script-canvas-motion-take',
        'Generating unique motion take',
        `${profile.label} is animating ${duration.toFixed(1)} seconds from the approved storyboard. The result will be saved for review, not placed automatically.`,
        { progress: 10 },
    );
    this.renderScriptCanvasTimelineSummary?.();
    try {
        const result = await this.generateProductionStudioVideoTake?.(
            projectId,
            shot.shot_id,
            {
                source_take_id: sourceTake.take_id,
                selection: {
                    provider_id: 'comfyui-video-generation',
                    model: profile.id,
                },
                prompt,
                negative_prompt: String(shot.negative_prompt || studio.visual_bible?.negative_prompt || ''),
                steps: profile.steps,
                conditioning_strength: conditioningStrength,
                confirm_imported_source_rights: confirmImportedSourceRights,
            },
            { suppressErrorNotification: true },
        );
        this.showOperationStatus?.(
            'script-canvas-motion-take',
            'Saving motion take',
            'Recording the source storyboard, hashes, provider, model, settings, and seed in this production.',
            { progress: 88 },
        );
        this.productionStudioState.productionStudio = this.normalizeProductionStudioPayload(result.production_studio || studio);
        this.productionStudioState.loadedProjectId = projectId;
        await this.loadTimelineProject?.(projectId);
        this.timelineState.selectedTimelineTrackId = selectedTrackId;
        this.timelineState.selectedTimelineSegmentId = selectedSegmentId;
        this.scriptCanvasState.scriptCanvasVisualCompareTakeId = String(result.take?.take_id || '');
        this.setScriptCanvasSelectedInspectorMode('visual', { render: false });
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.finishOperationStatus?.(
            'script-canvas-motion-take',
            'Motion take ready for review',
            'Compare it with the current timeline take, then use Approve & Use when it is the version you want.',
            { progress: 100 },
        );
    } catch (error) {
        console.error('Failed to generate Script Canvas motion take:', error);
        this.finishOperationStatus?.(
            'script-canvas-motion-take',
            'Motion generation failed',
            error.message || 'The local video provider could not generate this take.',
            { type: 'error', durationMs: 10000 },
        );
        throw error;
    } finally {
        this.scriptCanvasState.scriptCanvasVisualPlanningBusy = false;
        this.setScriptCanvasBusyState?.(false);
        this.renderScriptCanvasTimelineSummary?.();
    }
};

IndexTTSApp.prototype.syncScriptCanvasContinuityState = function(projectId, productionStudio) {
    const normalized = this.normalizeProductionStudioPayload(productionStudio || {});
    if (this.productionStudioState) {
        this.productionStudioState.productionStudio = normalized;
        this.productionStudioState.loadedProjectId = projectId;
    }
    if (this.timelineState?.currentTimelineProject) {
        this.timelineState.currentTimelineProject.production_studio = cloneVisualPlanningValue(normalized);
        this.syncCurrentTimelineProjectListEntry?.();
    }
};

IndexTTSApp.prototype.prepareScriptCanvasContinuityReviewForTake = async function(track, segment) {
    const project = this.timelineState?.currentTimelineProject;
    const projectId = String(project?.project_id || this.timelineState?.currentTimelineProjectId || '');
    const context = this.getScriptCanvasVisualPlanningContext(track, segment, project);
    const takeId = String(context.shot?.approved_take_id || '');
    if (!projectId || !context.shot || !takeId || this.scriptCanvasState?.scriptCanvasVisualPlanningBusy) return;
    this.scriptCanvasState.scriptCanvasVisualPlanningBusy = true;
    this.setScriptCanvasBusyState?.(true, 'Running local continuity check...');
    this.showOperationStatus?.(
        'script-canvas-continuity-review',
        'Checking visual continuity locally',
        'DINOv2 is comparing representative frames with approved references and nearby takes. First use may download the pinned 347 MB model.',
        { progress: 18 },
    );
    this.renderScriptCanvasTimelineSummary?.();
    try {
        const result = await this.prepareProductionStudioContinuityReview(
            projectId,
            context.shot.shot_id,
            { take_id: takeId, scorer_id: 'dinov2-visual-similarity-v1' },
        );
        this.syncScriptCanvasContinuityState(projectId, result.production_studio || context.studio);
        this.finishOperationStatus?.(
            'script-canvas-continuity-review',
            'Local continuity screen ready',
            'Review the similarity evidence and references, then record your editor decision.',
            { progress: 100 },
        );
        this.showNotification?.(
            'Local Continuity Check Ready',
            'Similarity can flag possible drift, but it does not verify identity or approve the take for you.',
            'success',
        );
    } catch (error) {
        console.error('Failed to prepare continuity review:', error);
        this.finishOperationStatus?.(
            'script-canvas-continuity-review',
            'Continuity check failed',
            error.message || 'The pinned local scorer could not complete the review.',
            { type: 'error', durationMs: 10000 },
        );
        this.showNotification?.('Continuity Review Failed', error.message || 'The evidence record could not be prepared.', 'error');
        throw error;
    } finally {
        this.scriptCanvasState.scriptCanvasVisualPlanningBusy = false;
        this.setScriptCanvasBusyState?.(false);
        this.renderScriptCanvasTimelineSummary?.();
    }
};

IndexTTSApp.prototype.decideScriptCanvasContinuityReviewForTake = async function(track, segment, status) {
    const project = this.timelineState?.currentTimelineProject;
    const projectId = String(project?.project_id || this.timelineState?.currentTimelineProjectId || '');
    const context = this.getScriptCanvasVisualPlanningContext(track, segment, project);
    const review = this.getScriptCanvasContinuityReview(context.studio, context.shot);
    const note = String(document.getElementById('script-canvas-continuity-note')?.value || '').trim();
    if (!projectId || !context.shot || !review || this.scriptCanvasState?.scriptCanvasVisualPlanningBusy) return;
    if (['needs_review', 'overridden'].includes(status) && !note) {
        this.showNotification?.(
            'Add An Editor Note',
            status === 'needs_review'
                ? 'Describe what should change in the regenerated take.'
                : 'Explain why this continuity warning is acceptable.',
            'warning',
        );
        document.getElementById('script-canvas-continuity-note')?.focus();
        return;
    }
    this.scriptCanvasState.scriptCanvasVisualPlanningBusy = true;
    this.setScriptCanvasBusyState?.(true, 'Saving continuity decision...');
    try {
        const result = await this.decideProductionStudioContinuityReview(
            projectId,
            context.shot.shot_id,
            review.review_id,
            { status, reviewer_decision: note },
        );
        this.syncScriptCanvasContinuityState(projectId, result.production_studio || context.studio);
        this.showNotification?.(
            status === 'passed' ? 'Continuity Passed' : status === 'overridden' ? 'Continuity Accepted With Note' : 'Take Marked For Regeneration',
            result.message || 'The editor decision was saved with this take.',
            status === 'needs_review' ? 'warning' : 'success',
        );
    } catch (error) {
        console.error('Failed to save continuity decision:', error);
        this.showNotification?.('Continuity Decision Failed', error.message || 'The editor decision could not be saved.', 'error');
        throw error;
    } finally {
        this.scriptCanvasState.scriptCanvasVisualPlanningBusy = false;
        this.setScriptCanvasBusyState?.(false);
        this.renderScriptCanvasTimelineSummary?.();
    }
};

IndexTTSApp.prototype.reviewScriptCanvasVisualTake = async function(track, segment, takeId, action) {
    const project = this.timelineState?.currentTimelineProject;
    const projectId = String(project?.project_id || this.timelineState?.currentTimelineProjectId || '');
    const context = this.getScriptCanvasVisualPlanningContext(track, segment, project);
    if (action === 'compare') {
        this.scriptCanvasState.scriptCanvasVisualCompareTakeId = (
            String(this.scriptCanvasState?.scriptCanvasVisualCompareTakeId || '') === String(takeId || '')
                ? ''
                : String(takeId || '')
        );
        this.renderScriptCanvasTimelineSummary?.();
        return;
    }
    const nextStudio = this.normalizeProductionStudioPayload(context.studio);
    const shot = nextStudio.shots.find((candidate) => candidate.shot_id === context.shot?.shot_id);
    const take = nextStudio.visual_takes.find((candidate) => candidate.take_id === takeId && candidate.shot_id === shot?.shot_id);
    if (!projectId || !shot || !context.placeholder || (action !== 'toggle-lock' && !take)) return;

    if (action === 'approve') {
        nextStudio.visual_takes.forEach((candidate) => {
            if (
                candidate.shot_id === shot.shot_id
                && candidate.media_type === take.media_type
                && candidate.review_state === 'approved'
            ) {
                candidate.review_state = 'needs_review';
            }
        });
        take.review_state = 'approved';
        if (take.media_type === 'image') {
            nextStudio.visual_takes.forEach((candidate) => {
                if (
                    candidate.shot_id === shot.shot_id
                    && candidate.media_type === 'video'
                    && candidate.source_take_id !== take.take_id
                    && candidate.review_state === 'approved'
                ) {
                    candidate.review_state = 'needs_review';
                }
            });
        }
        shot.approved_take_id = take.take_id;
        shot.continuity_status = 'pending';
    } else if (action === 'reject') {
        take.review_state = 'rejected';
        if (shot.approved_take_id === take.take_id) shot.approved_take_id = null;
    } else if (action === 'toggle-lock') {
        if (!shot.approved_take_id && !shot.locked) {
            this.showNotification?.('Approve A Take First', 'Only an approved visual take can be locked.', 'warning');
            return;
        }
        shot.locked = !shot.locked;
    }

    const selectedTake = nextStudio.visual_takes.find((candidate) => candidate.take_id === shot.approved_take_id)
        || [...nextStudio.visual_takes].reverse().find((candidate) => (
            candidate.shot_id === shot.shot_id && candidate.media_type === 'video' && candidate.review_state === 'approved'
        ))
        || [...nextStudio.visual_takes].reverse().find((candidate) => (
            candidate.shot_id === shot.shot_id && candidate.media_type === 'image' && candidate.review_state === 'approved'
        ))
        || [...nextStudio.visual_takes].reverse().find((candidate) => (
            candidate.shot_id === shot.shot_id && candidate.media_type === 'image' && candidate.review_state !== 'rejected'
        ))
        || null;
    await this.saveProductionStudioState?.(nextStudio, action === 'approve'
        ? `${take.media_type === 'video' ? 'Motion' : 'Storyboard'} take approved and placed on the visual timeline.`
        : action === 'reject'
            ? 'Visual take retained in history and marked rejected.'
            : shot.locked ? 'Approved shot locked.' : 'Shot unlocked.');
    await this.updateScriptCanvasVisualPlaceholderMedia({
        projectId,
        placeholder: context.placeholder,
        shot,
        take: selectedTake,
    });
    await this.loadTimelineProject?.(projectId);
    this.timelineState.selectedTimelineTrackId = track.track_id;
    this.timelineState.selectedTimelineSegmentId = segment.segment_id;
    this.setScriptCanvasSelectedInspectorMode('visual', { render: false });
    this.renderTimelineProject?.();
    this.renderScriptCanvasTimelineSummary?.();
};

IndexTTSApp.prototype.openScriptCanvasSourceVisualPlanForPlaceholder = function(segment) {
    const sourceSegmentId = String(segment?.visual_provenance?.source_timeline_segment_id || '');
    if (!sourceSegmentId) {
        this.showNotification?.('Source Line Not Linked', 'This older visual clip is not linked to a Script Canvas line.', 'info');
        this.openVisualStoryboard?.();
        return;
    }
    const source = (this.timelineState?.currentTimelineProject?.tracks || [])
        .flatMap((track) => (track.segments || []).map((candidate) => ({ track, segment: candidate })))
        .find(({ segment: candidate }) => candidate.segment_id === sourceSegmentId);
    if (!source) {
        this.showNotification?.('Source Line Missing', 'The source dialogue clip is no longer on the timeline.', 'warning');
        return;
    }
    this.timelineState.selectedTimelineTrackId = source.track.track_id;
    this.timelineState.selectedTimelineSegmentId = source.segment.segment_id;
    this.setScriptCanvasSelectedInspectorMode('visual', { render: false });
    this.renderScriptCanvasTimelineSummary?.();
    this.revealTimelineSegmentInView?.(source.track.track_id, source.segment.segment_id, { behavior: 'smooth' });
};

IndexTTSApp.prototype.bindScriptCanvasSelectedInspectorEvents = function(root, { track, segment } = {}) {
    if (!root) return;
    root.querySelectorAll('[data-script-canvas-inspector-mode]').forEach((button) => {
        button.addEventListener('click', () => {
            this.setScriptCanvasSelectedInspectorMode(button.dataset.scriptCanvasInspectorMode || 'audio');
        });
    });
    root.querySelector('#script-canvas-save-shot-plan-btn')?.addEventListener('click', () => {
        this.saveScriptCanvasSelectedVisualPlan?.(track, segment).catch(() => {});
    });
    root.querySelector('#script-canvas-generate-storyboard-take-btn')?.addEventListener('click', () => {
        this.generateScriptCanvasStoryboardTake?.(track, segment).catch(() => {});
    });
    root.querySelector('#script-canvas-generate-motion-take-btn')?.addEventListener('click', () => {
        this.generateScriptCanvasMotionTake?.(track, segment).catch(() => {});
    });
    root.querySelector('#script-canvas-prepare-continuity-btn')?.addEventListener('click', () => {
        this.prepareScriptCanvasContinuityReviewForTake?.(track, segment).catch(() => {});
    });
    root.querySelectorAll('[data-script-canvas-continuity-decision]').forEach((button) => {
        button.addEventListener('click', () => {
            this.decideScriptCanvasContinuityReviewForTake?.(
                track,
                segment,
                button.dataset.scriptCanvasContinuityDecision || '',
            ).catch(() => {});
        });
    });
    root.querySelector('#script-canvas-video-profile')?.addEventListener('change', (event) => {
        this.scriptCanvasState.scriptCanvasMotionPrompt = String(
            root.querySelector('#script-canvas-motion-prompt')?.value || '',
        );
        const profile = this.getScriptCanvasVideoProfile(event.currentTarget.value);
        this.scriptCanvasState.scriptCanvasVideoProfileId = profile.id;
        this.scriptCanvasState.scriptCanvasVideoConditioningStrength = profile.conditioningStrength;
        this.renderScriptCanvasTimelineSummary?.();
    });
    root.querySelector('#script-canvas-video-conditioning')?.addEventListener('input', (event) => {
        const value = safeNumber(event.currentTarget.value, 0.85);
        this.scriptCanvasState.scriptCanvasVideoConditioningStrength = value;
        const output = root.querySelector('#script-canvas-video-conditioning-value');
        if (output) output.textContent = value.toFixed(2);
    });
    root.querySelector('#script-canvas-motion-prompt')?.addEventListener('input', (event) => {
        this.scriptCanvasState.scriptCanvasMotionPrompt = String(event.currentTarget.value || '');
    });
    root.querySelector('#script-canvas-open-visual-models-btn')?.addEventListener('click', () => {
        this.openScriptCanvasModelManager?.('visuals');
    });
    root.querySelectorAll('[data-script-canvas-visual-take-action]').forEach((button) => {
        button.addEventListener('click', () => {
            this.reviewScriptCanvasVisualTake?.(
                track,
                segment,
                button.dataset.takeId || '',
                button.dataset.scriptCanvasVisualTakeAction || '',
            ).catch((error) => console.error('Failed to review storyboard take:', error));
        });
    });
    root.querySelector('#script-canvas-lock-visual-shot-btn')?.addEventListener('click', () => {
        this.reviewScriptCanvasVisualTake?.(track, segment, '', 'toggle-lock')
            .catch((error) => console.error('Failed to change shot lock:', error));
    });
    root.querySelector('#script-canvas-open-cast-world-btn')?.addEventListener('click', () => {
        this.switchPage?.('cast-world');
    });
    root.querySelector('#script-canvas-sound-before-btn')?.addEventListener('click', () => {
        this.addScriptCanvasManualTimelineClip?.('before')?.catch((error) => console.error('Failed to add sound before line:', error));
    });
    root.querySelector('#script-canvas-sound-after-btn')?.addEventListener('click', () => {
        this.addScriptCanvasManualTimelineClip?.('after')?.catch((error) => console.error('Failed to add sound after line:', error));
    });
    root.querySelector('#script-canvas-open-sfx-studio-btn')?.addEventListener('click', () => {
        this.switchPage?.('sfx');
    });
    root.querySelector('#script-canvas-open-source-shot-plan-btn')?.addEventListener('click', () => {
        this.openScriptCanvasSourceVisualPlanForPlaceholder?.(segment);
    });
};
