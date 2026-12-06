const PRODUCTION_ELEMENT_TYPES = Object.freeze([
    { id: 'actor', label: 'Actors', singular: 'Actor', icon: 'fa-user' },
    { id: 'location', label: 'Locations', singular: 'Location', icon: 'fa-location-dot' },
    { id: 'wardrobe', label: 'Wardrobe', singular: 'Wardrobe', icon: 'fa-shirt' },
    { id: 'prop', label: 'Props', singular: 'Prop', icon: 'fa-toolbox' },
    { id: 'vehicle', label: 'Vehicles', singular: 'Vehicle', icon: 'fa-ship' },
    { id: 'object', label: 'Objects', singular: 'Object', icon: 'fa-cube' },
    { id: 'style', label: 'Styles', singular: 'Style', icon: 'fa-palette' },
]);

const PRODUCTION_OWNERSHIP_OPTIONS = Object.freeze([
    { id: 'owned', label: 'Owned by me' },
    { id: 'licensed', label: 'Licensed for this production' },
    { id: 'public_domain', label: 'Public domain' },
    { id: 'unknown', label: 'Not reviewed yet' },
]);

const cloneProductionValue = (value) => {
    if (typeof structuredClone === 'function') {
        return structuredClone(value);
    }
    return JSON.parse(JSON.stringify(value));
};

const createProductionId = (prefix) => {
    const suffix = globalThis.crypto?.randomUUID
        ? globalThis.crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    return `${prefix}-${suffix}`.toLowerCase();
};

const normalizeProductionRoleKey = (value) => String(value || '')
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ');

const splitProductionList = (value) => Array.from(new Set(
    String(value || '')
        .split(/[\n,]/)
        .map((item) => item.trim())
        .filter(Boolean),
));

const parseProductionTraits = (value) => {
    const traits = {};
    String(value || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .forEach((line, index) => {
            const separatorIndex = line.indexOf(':');
            if (separatorIndex > 0) {
                const key = line.slice(0, separatorIndex).trim();
                const traitValue = line.slice(separatorIndex + 1).trim();
                if (key && traitValue) {
                    traits[key] = traitValue;
                }
                return;
            }
            traits[`note_${index + 1}`] = line;
        });
    return traits;
};

const formatProductionTraits = (traits) => Object.entries(traits || {})
    .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join('\n');

IndexTTSApp.prototype.createEmptyProductionStudioState = function() {
    return {
        schema_version: 1,
        reference_packs: [],
        elements: [],
        role_castings: [],
        shots: [],
        visual_takes: [],
        continuity_reviews: [],
        visual_bible: {
            aspect_ratio: '16:9',
            palette: [],
            lighting: '',
            camera_language: '',
            style_element_id: null,
            negative_prompt: '',
        },
        migration_notes: [],
        updated_at: null,
    };
};

IndexTTSApp.prototype.normalizeProductionStudioPayload = function(payload = {}) {
    const empty = this.createEmptyProductionStudioState();
    const visualBible = payload?.visual_bible || {};
    return {
        ...empty,
        ...cloneProductionValue(payload || {}),
        schema_version: 1,
        reference_packs: Array.isArray(payload?.reference_packs) ? cloneProductionValue(payload.reference_packs) : [],
        elements: Array.isArray(payload?.elements) ? cloneProductionValue(payload.elements) : [],
        role_castings: Array.isArray(payload?.role_castings) ? cloneProductionValue(payload.role_castings) : [],
        shots: Array.isArray(payload?.shots) ? cloneProductionValue(payload.shots) : [],
        visual_takes: Array.isArray(payload?.visual_takes) ? cloneProductionValue(payload.visual_takes) : [],
        continuity_reviews: Array.isArray(payload?.continuity_reviews) ? cloneProductionValue(payload.continuity_reviews) : [],
        visual_bible: {
            ...empty.visual_bible,
            ...cloneProductionValue(visualBible),
            palette: Array.isArray(visualBible?.palette) ? [...visualBible.palette] : [],
        },
        migration_notes: Array.isArray(payload?.migration_notes) ? [...payload.migration_notes] : [],
    };
};

IndexTTSApp.prototype.resetProductionStudioWorkspaceState = function({ render = true } = {}) {
    if (!this.productionStudioState) return;
    this.productionStudioState.productionStudio = this.createEmptyProductionStudioState();
    this.productionStudioState.loadedProjectId = '';
    this.productionStudioState.selectedElementId = '';
    this.productionStudioState.selectedCastingId = '';
    this.productionStudioState.elementDraft = null;
    this.productionStudioState.castingDraft = null;
    this.productionStudioState.visualAssets = [];
    this.productionStudioState.statusMessage = '';
    this.productionStudioState.statusType = 'neutral';
    if (render) this.renderProductionStudioWorkspace?.();
};

IndexTTSApp.prototype.syncProductionStudioStateFromTimelineProject = function(project = null) {
    if (!this.productionStudioState) return;
    const projectId = String(project?.project_id || '');
    this.productionStudioState.productionStudio = this.normalizeProductionStudioPayload(project?.production_studio || {});
    this.productionStudioState.loadedProjectId = projectId;
    if (!this.productionStudioState.productionStudio.elements.some(
        (element) => element.element_id === this.productionStudioState.selectedElementId,
    )) {
        this.productionStudioState.selectedElementId = this.productionStudioState.productionStudio.elements[0]?.element_id || '';
        this.productionStudioState.elementDraft = null;
    }
    if (!this.getProductionStudioCastingRows().some(
        (row) => row.rowId === this.productionStudioState.selectedCastingId,
    )) {
        this.productionStudioState.selectedCastingId = '';
        this.productionStudioState.castingDraft = null;
    }
};

IndexTTSApp.prototype.setProductionStudioStatus = function(message = '', type = 'neutral') {
    if (!this.productionStudioState) return;
    this.productionStudioState.statusMessage = String(message || '');
    this.productionStudioState.statusType = type || 'neutral';
    const status = document.getElementById('production-studio-status');
    if (status) {
        status.className = `production-studio-status status-${this.escapeHtml(this.productionStudioState.statusType)}`;
        status.textContent = this.productionStudioState.statusMessage;
    }
};

IndexTTSApp.prototype.getProductionStudioProjectId = function() {
    return String(this.timelineState?.currentTimelineProjectId || '');
};

IndexTTSApp.prototype.loadProductionStudioWorkspace = async function({ force = false } = {}) {
    const state = this.productionStudioState;
    if (!Array.isArray(this.timelineState?.timelineProjects) || !this.timelineState.timelineProjects.length) {
        await Promise.resolve(this.loadTimelineProjects?.()).catch(() => {});
    }
    const projectId = this.getProductionStudioProjectId();
    if (!state || !projectId) {
        this.resetProductionStudioWorkspaceState({ render: true });
        return;
    }
    if (state.loading) return;
    if (!force && state.loadedProjectId === projectId && state.visualAssets.length) {
        this.renderProductionStudioWorkspace();
        return;
    }

    state.loading = true;
    this.setProductionStudioStatus('Loading the active production bible and trusted local references...', 'info');
    this.renderProductionStudioWorkspace();
    try {
        const tasks = [
            this.getProductionStudioStateRequest(projectId, { suppressErrorNotification: true }),
            this.fetchVisualAssets({ suppressErrorNotification: true }).catch(() => ({ assets: [], count: 0 })),
        ];
        if (!Array.isArray(this.voiceLibraryState?.speakers) || !this.voiceLibraryState.speakers.length) {
            tasks.push(this.loadSpeakers?.({
                includeAssetMetadata: false,
                includeCharacterProfiles: false,
                includeSyntheticStatus: false,
            }));
        }
        const [productionStudio, visualDetails] = await Promise.all(tasks);
        if (projectId !== this.getProductionStudioProjectId()) return;
        state.productionStudio = this.normalizeProductionStudioPayload(productionStudio || {});
        state.loadedProjectId = projectId;
        state.visualAssets = Array.isArray(visualDetails?.assets)
            ? visualDetails.assets.filter((asset) => asset?.filename && asset?.url)
            : [];
        if (this.timelineState?.currentTimelineProject) {
            this.timelineState.currentTimelineProject.production_studio = cloneProductionValue(state.productionStudio);
        }
        this.setProductionStudioStatus(
            state.productionStudio.elements.length
                ? 'Production bible ready. Approved and locked references will anchor later storyboard and video work.'
                : 'Start with a recurring actor, location, object, vehicle, or visual style.',
            state.productionStudio.elements.length ? 'success' : 'neutral',
        );
    } catch (error) {
        console.error('Failed to load Cast & World:', error);
        this.setProductionStudioStatus(error.message || 'Could not load the production bible.', 'danger');
    } finally {
        state.loading = false;
        this.renderProductionStudioWorkspace();
    }
};

IndexTTSApp.prototype.saveProductionStudioState = async function(nextState, successMessage = 'Production bible saved.') {
    const state = this.productionStudioState;
    const projectId = this.getProductionStudioProjectId();
    if (!state || !projectId || state.saving) return null;
    state.saving = true;
    this.setProductionStudioStatus('Saving production bible...', 'info');
    this.renderProductionStudioWorkspace();
    try {
        const payload = this.normalizeProductionStudioPayload(nextState);
        payload.updated_at = new Date().toISOString();
        const saved = await this.updateProductionStudioStateRequest(projectId, payload);
        state.productionStudio = this.normalizeProductionStudioPayload(saved || payload);
        state.loadedProjectId = projectId;
        if (this.timelineState?.currentTimelineProject) {
            this.timelineState.currentTimelineProject.production_studio = cloneProductionValue(state.productionStudio);
            this.syncCurrentTimelineProjectListEntry?.();
        }
        this.setProductionStudioStatus(successMessage, 'success');
        return state.productionStudio;
    } catch (error) {
        console.error('Failed to save Cast & World:', error);
        this.setProductionStudioStatus(error.message || 'Could not save the production bible.', 'danger');
        this.showNotification?.('Cast & World was not saved', error.message || 'Check the project and try again.', 'error');
        throw error;
    } finally {
        state.saving = false;
        this.renderProductionStudioWorkspace();
        this.refreshWorkspaceSummaryCounts?.();
    }
};

IndexTTSApp.prototype.getProductionElementDescriptor = function(type = 'actor') {
    return PRODUCTION_ELEMENT_TYPES.find((item) => item.id === type) || PRODUCTION_ELEMENT_TYPES[0];
};

IndexTTSApp.prototype.getProductionStudioElementDraft = function() {
    const state = this.productionStudioState;
    if (!state?.selectedElementId) return null;
    if (state.elementDraft?.element_id === state.selectedElementId) return state.elementDraft;
    const element = state.productionStudio.elements.find((item) => item.element_id === state.selectedElementId);
    if (!element) return null;
    state.elementDraft = { ...cloneProductionValue(element), _isNew: false };
    return state.elementDraft;
};

IndexTTSApp.prototype.selectProductionStudioElement = function(elementId) {
    const state = this.productionStudioState;
    const element = state.productionStudio.elements.find((item) => item.element_id === elementId);
    if (!element) return;
    state.selectedElementId = element.element_id;
    state.elementDraft = { ...cloneProductionValue(element), _isNew: false };
    state.selectedVisualAssetId = '';
    this.renderProductionStudioWorkspace();
};

IndexTTSApp.prototype.startProductionStudioElement = function(type = 'actor') {
    const descriptor = this.getProductionElementDescriptor(type);
    const elementId = createProductionId(descriptor.id);
    this.productionStudioState.activeView = 'elements';
    this.productionStudioState.selectedElementId = elementId;
    this.productionStudioState.elementDraft = {
        element_id: elementId,
        element_type: descriptor.id,
        name: '',
        aliases: [],
        description: '',
        traits: {},
        colours: [],
        reference_pack_id: null,
        revision: 1,
        approved: false,
        locked: false,
        ownership: { status: 'unknown', declared_by: 'user' },
        source_provenance: { source: 'cast_world' },
        _isNew: true,
    };
    this.renderProductionStudioWorkspace();
    queueMicrotask(() => document.getElementById('production-element-name')?.focus());
};

IndexTTSApp.prototype.updateProductionStudioElementDraftFromForm = function() {
    const draft = this.getProductionStudioElementDraft();
    if (!draft) return null;
    const read = (id) => document.getElementById(id)?.value ?? '';
    draft.name = read('production-element-name').trim();
    draft.element_type = read('production-element-type') || draft.element_type;
    draft.description = read('production-element-description').trim();
    draft.aliases = splitProductionList(read('production-element-aliases'));
    draft.colours = splitProductionList(read('production-element-colours'));
    draft.traits = parseProductionTraits(read('production-element-traits'));
    draft.approved = Boolean(document.getElementById('production-element-approved')?.checked);
    draft.locked = Boolean(document.getElementById('production-element-locked')?.checked);
    draft.ownership = {
        ...(draft.ownership || {}),
        status: read('production-element-ownership') || 'unknown',
        declared_by: 'user',
    };
    return draft;
};

IndexTTSApp.prototype.saveProductionStudioElement = async function() {
    const draft = this.updateProductionStudioElementDraftFromForm();
    if (!draft) return;
    if (!draft.name) {
        this.showNotification?.('Name this production element', 'Use a stable readable name before saving it.', 'warning');
        document.getElementById('production-element-name')?.focus();
        return;
    }
    const next = this.normalizeProductionStudioPayload(this.productionStudioState.productionStudio);
    const index = next.elements.findIndex((item) => item.element_id === draft.element_id);
    const clean = cloneProductionValue(draft);
    delete clean._isNew;
    if (index >= 0) {
        clean.revision = Math.max(1, Number(next.elements[index].revision || 1) + 1);
        next.elements[index] = clean;
    } else {
        next.elements.push(clean);
    }
    await this.saveProductionStudioState(next, `${draft.name} saved to this production.`);
    this.productionStudioState.selectedElementId = clean.element_id;
    this.productionStudioState.elementDraft = { ...cloneProductionValue(clean), _isNew: false };
    this.renderProductionStudioWorkspace();
};

IndexTTSApp.prototype.deleteProductionStudioElement = async function() {
    const state = this.productionStudioState;
    const element = state.productionStudio.elements.find((item) => item.element_id === state.selectedElementId);
    if (!element) {
        state.elementDraft = null;
        state.selectedElementId = '';
        this.renderProductionStudioWorkspace();
        return;
    }
    const usedByCasting = state.productionStudio.role_castings.some((casting) => casting.visual_actor_id === element.element_id);
    const usedByShots = state.productionStudio.shots.some((shot) => JSON.stringify(shot).includes(element.element_id));
    const usedByBible = state.productionStudio.visual_bible.style_element_id === element.element_id;
    if (usedByCasting || usedByShots || usedByBible) {
        this.showNotification?.(
            'Element is still in use',
            'Remove it from casting, shot plans, or the project look before deleting it.',
            'warning',
        );
        return;
    }
    if (!window.confirm(`Delete ${element.name} from this production? Its trusted reference pack will also be removed.`)) return;
    const next = this.normalizeProductionStudioPayload(state.productionStudio);
    next.elements = next.elements.filter((item) => item.element_id !== element.element_id);
    if (element.reference_pack_id) {
        next.reference_packs = next.reference_packs.filter((pack) => pack.reference_pack_id !== element.reference_pack_id);
    }
    await this.saveProductionStudioState(next, `${element.name} removed from this production.`);
    state.selectedElementId = next.elements[0]?.element_id || '';
    state.elementDraft = null;
    this.renderProductionStudioWorkspace();
};

IndexTTSApp.prototype.getProductionStudioReferencePack = function(element = this.getProductionStudioElementDraft()) {
    if (!element?.reference_pack_id) return null;
    return this.productionStudioState.productionStudio.reference_packs.find(
        (pack) => pack.reference_pack_id === element.reference_pack_id,
    ) || null;
};

IndexTTSApp.prototype.getProductionStudioAssetHash = function(asset = {}) {
    const candidates = [
        asset.output_hash,
        asset.generation_provenance?.output_hash,
        asset.generation_provenance?.extra?.output_hash,
        asset.import_provenance?.output_hash,
        asset.import_provenance?.extra?.output_hash,
    ];
    return String(candidates.find((value) => String(value || '').length >= 8) || '');
};

IndexTTSApp.prototype.addProductionStudioReference = async function() {
    const state = this.productionStudioState;
    const element = this.getProductionStudioElementDraft();
    if (!element || element._isNew) {
        this.showNotification?.('Save the identity first', 'Save this actor, place, object, or style before attaching references.', 'warning');
        return;
    }
    const asset = state.visualAssets.find((item) => item.id === state.selectedVisualAssetId);
    const contentHash = this.getProductionStudioAssetHash(asset);
    if (!asset || !contentHash) {
        this.showNotification?.('Choose a trusted reference', 'This asset needs recorded provenance and a content hash before it can anchor identity.', 'warning');
        return;
    }
    const currentPack = this.getProductionStudioReferencePack(element);
    if (currentPack?.locked) {
        this.showNotification?.('Reference pack is locked', 'Unlock the pack before changing its trusted views.', 'warning');
        return;
    }
    const next = this.normalizeProductionStudioPayload(state.productionStudio);
    let pack = currentPack
        ? next.reference_packs.find((item) => item.reference_pack_id === currentPack.reference_pack_id)
        : null;
    if (!pack) {
        pack = {
            reference_pack_id: createProductionId('reference-pack'),
            name: `${element.name} references`,
            references: [],
            revision: 1,
            approved: false,
            locked: false,
        };
        next.reference_packs.push(pack);
        const elementIndex = next.elements.findIndex((item) => item.element_id === element.element_id);
        next.elements[elementIndex].reference_pack_id = pack.reference_pack_id;
        next.elements[elementIndex].revision = Math.max(1, Number(next.elements[elementIndex].revision || 1) + 1);
    }
    if (pack.references.some((reference) => reference.content_hash === contentHash)) {
        this.showNotification?.('Reference already attached', 'Choose another view or asset for this identity.', 'info');
        return;
    }
    pack.references.push({
        reference_id: createProductionId('reference'),
        asset_kind: asset.kind === 'imported' ? 'imported' : 'generated',
        filename: asset.filename,
        content_hash: contentHash,
        view_label: String(state.referenceViewLabel || 'reference').trim() || 'reference',
        approved: false,
        locked: false,
        ownership: {
            status: element.ownership?.status || 'unknown',
            inherited_from_element_id: element.element_id,
        },
        source_provenance: cloneProductionValue(asset.import_provenance || {}),
        generation_provenance: cloneProductionValue(asset.generation_provenance || {}),
    });
    pack.revision = Math.max(1, Number(pack.revision || 1) + 1);
    await this.saveProductionStudioState(next, `${asset.filename} added as a candidate ${state.referenceViewLabel || 'reference'} view.`);
    state.elementDraft = null;
    state.selectedVisualAssetId = '';
    this.renderProductionStudioWorkspace();
};

IndexTTSApp.prototype.updateProductionStudioReference = async function(referenceId, action) {
    const element = this.getProductionStudioElementDraft();
    const pack = this.getProductionStudioReferencePack(element);
    if (!pack) return;
    if (pack.locked && action !== 'toggle-pack-lock') {
        this.showNotification?.('Reference pack is locked', 'Unlock the pack before changing individual views.', 'warning');
        return;
    }
    const next = this.normalizeProductionStudioPayload(this.productionStudioState.productionStudio);
    const nextPack = next.reference_packs.find((item) => item.reference_pack_id === pack.reference_pack_id);
    const reference = nextPack?.references.find((item) => item.reference_id === referenceId);
    if (!nextPack || !reference) return;
    if (action === 'remove') {
        if (reference.locked) {
            this.showNotification?.('Reference is locked', 'Unlock this view before removing it.', 'warning');
            return;
        }
        nextPack.references = nextPack.references.filter((item) => item.reference_id !== referenceId);
    } else if (action === 'approve') {
        reference.approved = !reference.approved;
    } else if (action === 'lock') {
        reference.locked = !reference.locked;
    }
    nextPack.revision = Math.max(1, Number(nextPack.revision || 1) + 1);
    await this.saveProductionStudioState(next, 'Trusted reference state updated.');
};

IndexTTSApp.prototype.updateProductionStudioReferencePack = async function(action) {
    const pack = this.getProductionStudioReferencePack();
    if (!pack) return;
    const next = this.normalizeProductionStudioPayload(this.productionStudioState.productionStudio);
    const nextPack = next.reference_packs.find((item) => item.reference_pack_id === pack.reference_pack_id);
    if (!nextPack) return;
    if (action === 'approve') nextPack.approved = !nextPack.approved;
    if (action === 'lock') nextPack.locked = !nextPack.locked;
    nextPack.revision = Math.max(1, Number(nextPack.revision || 1) + 1);
    await this.saveProductionStudioState(next, 'Reference pack state updated.');
};

IndexTTSApp.prototype.getProductionStudioCastingRows = function() {
    const state = this.productionStudioState;
    if (!state) return [];
    const scriptRows = typeof this.getScriptCanvasVoiceAssignmentRows === 'function'
        ? this.getScriptCanvasVoiceAssignmentRows()
        : [];
    const savedByKey = new Map(
        state.productionStudio.role_castings.map((casting) => [normalizeProductionRoleKey(casting.role_label), casting]),
    );
    const rows = [];
    const seen = new Set();
    scriptRows.forEach((scriptRow) => {
        const key = normalizeProductionRoleKey(scriptRow.label);
        const casting = savedByKey.get(key) || null;
        const scriptVoice = scriptRow.assigned?.filename || scriptRow.directChoice?.filename || null;
        rows.push({
            rowId: casting?.casting_id || `role-${encodeURIComponent(key)}`,
            roleLabel: scriptRow.label,
            casting,
            voiceFilename: casting?.voice_filename || scriptVoice,
            visualActorId: casting?.visual_actor_id || null,
            inScript: true,
        });
        seen.add(key);
    });
    state.productionStudio.role_castings.forEach((casting) => {
        const key = normalizeProductionRoleKey(casting.role_label);
        if (seen.has(key)) return;
        rows.push({
            rowId: casting.casting_id,
            roleLabel: casting.role_label,
            casting,
            voiceFilename: casting.voice_filename,
            visualActorId: casting.visual_actor_id,
            inScript: false,
        });
    });
    return rows.sort((left, right) => left.roleLabel.localeCompare(right.roleLabel));
};

IndexTTSApp.prototype.selectProductionStudioCasting = function(rowId) {
    const row = this.getProductionStudioCastingRows().find((item) => item.rowId === rowId);
    if (!row) return;
    this.productionStudioState.selectedCastingId = row.rowId;
    this.productionStudioState.castingDraft = {
        casting_id: row.casting?.casting_id || createProductionId('casting'),
        role_label: row.roleLabel,
        voice_filename: row.voiceFilename || null,
        visual_actor_id: row.visualActorId || null,
        voice_assignment_provenance: cloneProductionValue(row.casting?.voice_assignment_provenance || {}),
        visual_assignment_provenance: cloneProductionValue(row.casting?.visual_assignment_provenance || {}),
        _isNew: !row.casting,
    };
    this.productionStudioState.castingVoiceSearch = '';
    this.productionStudioState.castingActorSearch = '';
    this.renderProductionStudioWorkspace();
};

IndexTTSApp.prototype.setProductionStudioCastingChoice = function(kind, value) {
    const draft = this.productionStudioState.castingDraft;
    if (!draft) return;
    if (kind === 'voice') draft.voice_filename = value || null;
    if (kind === 'actor') draft.visual_actor_id = value || null;
    this.renderProductionStudioWorkspace();
};

IndexTTSApp.prototype.saveProductionStudioCasting = async function() {
    const state = this.productionStudioState;
    const draft = state.castingDraft;
    if (!draft?.role_label) return;
    const existing = state.productionStudio.role_castings.find((item) => item.casting_id === draft.casting_id);
    const timestamp = new Date().toISOString();
    const clean = {
        casting_id: draft.casting_id,
        role_label: draft.role_label,
        voice_filename: draft.voice_filename || null,
        visual_actor_id: draft.visual_actor_id || null,
        voice_assignment_provenance: draft.voice_filename === existing?.voice_filename
            ? cloneProductionValue(existing?.voice_assignment_provenance || {})
            : { source: 'cast_world', assigned_at: timestamp },
        visual_assignment_provenance: draft.visual_actor_id === existing?.visual_actor_id
            ? cloneProductionValue(existing?.visual_assignment_provenance || {})
            : { source: 'cast_world', assigned_at: timestamp },
    };
    const next = this.normalizeProductionStudioPayload(state.productionStudio);
    const index = next.role_castings.findIndex((item) => item.casting_id === clean.casting_id);
    if (index >= 0) next.role_castings[index] = clean;
    else next.role_castings.push(clean);
    await this.saveProductionStudioState(next, `${clean.role_label} casting saved.`);
    state.selectedCastingId = clean.casting_id;
    state.castingDraft = { ...cloneProductionValue(clean), _isNew: false };
    if (clean.voice_filename) {
        this.assignScriptCanvasVoiceToLabel?.(clean.role_label, clean.voice_filename);
    } else if (existing?.voice_filename) {
        this.clearScriptCanvasVoiceAssignment?.(clean.role_label);
    }
    this.renderProductionStudioWorkspace();
};

IndexTTSApp.prototype.deleteProductionStudioCasting = async function() {
    const draft = this.productionStudioState.castingDraft;
    if (!draft) return;
    const next = this.normalizeProductionStudioPayload(this.productionStudioState.productionStudio);
    next.role_castings = next.role_castings.filter((item) => item.casting_id !== draft.casting_id);
    await this.saveProductionStudioState(next, `${draft.role_label} visual casting cleared. The script role remains.`);
    this.productionStudioState.selectedCastingId = '';
    this.productionStudioState.castingDraft = null;
    this.renderProductionStudioWorkspace();
};

IndexTTSApp.prototype.saveProductionStudioVisualBible = async function() {
    const read = (id) => document.getElementById(id)?.value ?? '';
    const next = this.normalizeProductionStudioPayload(this.productionStudioState.productionStudio);
    next.visual_bible = {
        aspect_ratio: read('production-bible-aspect-ratio').trim() || '16:9',
        palette: splitProductionList(read('production-bible-palette')),
        lighting: read('production-bible-lighting').trim(),
        camera_language: read('production-bible-camera').trim(),
        style_element_id: read('production-bible-style') || null,
        negative_prompt: read('production-bible-negative').trim(),
    };
    await this.saveProductionStudioState(next, 'Project look defaults saved.');
};

IndexTTSApp.prototype.renderProductionStudioWorkspace = function() {
    const state = this.productionStudioState;
    const list = document.getElementById('production-studio-list');
    const editor = document.getElementById('production-studio-editor');
    const inspector = document.getElementById('production-studio-inspector');
    if (!state || !list || !editor || !inspector) return;

    const project = this.timelineState?.currentTimelineProject;
    const projectId = this.getProductionStudioProjectId();
    const projectSelect = document.getElementById('production-studio-project-select');
    const projectPill = document.getElementById('production-studio-project-pill');
    const refreshButton = document.getElementById('production-studio-refresh-btn');
    const addButton = document.getElementById('production-studio-add-btn');
    if (projectSelect) {
        const projects = Array.isArray(this.timelineState?.timelineProjects) ? this.timelineState.timelineProjects : [];
        const optionsMarkup = [
            `<option value="">${projects.length ? 'Select a timeline project...' : 'No saved timeline projects yet'}</option>`,
            ...projects.map((item) => {
                const id = String(item?.project_id || '');
                const label = item?.project_name || id || 'Untitled project';
                return `<option value="${this.escapeHtml(id)}"${id === projectId ? ' selected' : ''}>${this.escapeHtml(label)}</option>`;
            }),
        ].join('');
        projectSelect.innerHTML = optionsMarkup;
        projectSelect.value = projectId || '';
    }
    if (projectPill) projectPill.textContent = projectId ? (project?.project_name || 'Active project') : 'No active project';
    if (refreshButton) refreshButton.disabled = !projectId || state.loading;
    if (addButton) {
        addButton.disabled = !projectId || state.activeView === 'casting';
        addButton.hidden = state.activeView === 'casting';
    }

    document.querySelectorAll('[data-production-view]').forEach((button) => {
        const active = button.dataset.productionView === state.activeView;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', String(active));
    });
    const searchInput = document.getElementById('production-studio-search-input');
    if (searchInput && searchInput.value !== state.searchQuery) searchInput.value = state.searchQuery;
    if (searchInput) searchInput.placeholder = state.activeView === 'casting' ? 'Search script roles' : 'Search cast and world';

    if (!projectId) {
        this.setProductionStudioStatus('Open or place a Script Canvas project to start its cast and world bible.', 'neutral');
        document.getElementById('production-studio-type-filters').innerHTML = '';
        document.getElementById('production-studio-browser-count').textContent = '0 elements';
        list.innerHTML = '<div class="production-studio-empty-row"><i class="fas fa-folder-open"></i><strong>No active production</strong><span>Open Script Canvas and place a scene on the timeline first.</span></div>';
        editor.innerHTML = '<div class="production-studio-empty"><i class="fas fa-pen-ruler"></i><h4>Start from Script Canvas</h4><p>Cast &amp; World belongs to the active timeline project, so its identities and references survive reloads and exports.</p><button class="btn btn-primary" type="button" data-open-page="studio" data-open-tab="script-canvas"><i class="fas fa-pen-ruler"></i> Open Script Canvas</button></div>';
        inspector.innerHTML = '<div class="production-studio-empty compact"><i class="fas fa-shield-halved"></i><h4>Project-owned continuity</h4><p>No references are copied into a hidden global library.</p></div>';
        return;
    }

    if (!state.statusMessage) {
        this.setProductionStudioStatus(state.loading ? 'Loading production bible...' : 'Production bible ready.', state.loading ? 'info' : 'success');
    } else {
        this.setProductionStudioStatus(state.statusMessage, state.statusType);
    }
    this.renderProductionStudioFilters();
    if (state.activeView === 'casting') {
        this.renderProductionStudioCastingList();
        this.renderProductionStudioCastingEditor();
    } else {
        this.renderProductionStudioElementList();
        this.renderProductionStudioElementEditor();
    }
};

IndexTTSApp.prototype.renderProductionStudioFilters = function() {
    const state = this.productionStudioState;
    const root = document.getElementById('production-studio-type-filters');
    if (!root) return;
    if (state.activeView === 'casting') {
        const filters = [
            { id: 'all', label: 'All roles' },
            { id: 'missing_visual', label: 'Needs actor' },
            { id: 'ready', label: 'Fully cast' },
        ];
        root.innerHTML = filters.map((filter) => `
            <button type="button" class="production-filter${state.castingStatusFilter === filter.id ? ' active' : ''}" data-production-casting-filter="${filter.id}">${filter.label}</button>
        `).join('');
        return;
    }
    const filters = [{ id: 'all', label: 'All element types' }, ...PRODUCTION_ELEMENT_TYPES];
    root.innerHTML = `
        <label class="production-type-select" for="production-element-type-filter">
            <span>Element type</span>
            <select id="production-element-type-filter">
                ${filters.map((filter) => `<option value="${this.escapeHtml(filter.id)}"${state.elementTypeFilter === filter.id ? ' selected' : ''}>${this.escapeHtml(filter.label)}</option>`).join('')}
            </select>
        </label>
    `;
};

IndexTTSApp.prototype.renderProductionStudioElementList = function() {
    const state = this.productionStudioState;
    const query = state.searchQuery.trim().toLowerCase();
    let elements = [...state.productionStudio.elements];
    if (state.elementDraft?._isNew && !elements.some((item) => item.element_id === state.elementDraft.element_id)) {
        elements.unshift(state.elementDraft);
    }
    elements = elements.filter((element) => {
        if (state.elementTypeFilter !== 'all' && element.element_type !== state.elementTypeFilter) return false;
        if (!query) return true;
        return [element.name, element.description, ...(element.aliases || [])]
            .join(' ')
            .toLowerCase()
            .includes(query);
    });
    const visible = elements.slice(0, 160);
    const count = document.getElementById('production-studio-browser-count');
    if (count) count.textContent = `${elements.length} element${elements.length === 1 ? '' : 's'}${elements.length > visible.length ? `, showing ${visible.length}` : ''}`;
    const list = document.getElementById('production-studio-list');
    list.innerHTML = visible.length ? visible.map((element) => {
        const descriptor = this.getProductionElementDescriptor(element.element_type);
        const pack = state.productionStudio.reference_packs.find((item) => item.reference_pack_id === element.reference_pack_id);
        const referenceCount = pack?.references?.length || 0;
        const selected = element.element_id === state.selectedElementId;
        return `
            <button type="button" class="production-element-row${selected ? ' active' : ''}" data-production-element-id="${this.escapeHtml(element.element_id)}">
                <span class="production-element-icon"><i class="fas ${descriptor.icon}"></i></span>
                <span class="production-element-copy">
                    <strong>${this.escapeHtml(element.name || `New ${descriptor.singular}`)}</strong>
                    <small>${this.escapeHtml(descriptor.singular)} &middot; ${referenceCount} reference${referenceCount === 1 ? '' : 's'}</small>
                </span>
                <span class="production-element-states">
                    ${element.approved ? '<i class="fas fa-circle-check" title="Approved"></i>' : ''}
                    ${element.locked ? '<i class="fas fa-lock" title="Locked"></i>' : ''}
                </span>
            </button>
        `;
    }).join('') : '<div class="production-studio-empty-row"><i class="fas fa-magnifying-glass"></i><strong>No matching elements</strong><span>Clear filters or add the first reusable identity.</span></div>';
};

IndexTTSApp.prototype.renderProductionStudioElementEditor = function() {
    const editor = document.getElementById('production-studio-editor');
    const inspector = document.getElementById('production-studio-inspector');
    const draft = this.getProductionStudioElementDraft();
    if (!draft) {
        editor.innerHTML = '<div class="production-studio-empty"><i class="fas fa-earth-americas"></i><h4>Choose or add a production element</h4><p>Actors, locations, wardrobe, props, vehicles, objects, and styles become stable identities that every planned shot can reference.</p></div>';
        inspector.innerHTML = this.renderProductionStudioVisualBibleMarkup();
        return;
    }
    const descriptor = this.getProductionElementDescriptor(draft.element_type);
    const locked = Boolean(draft.locked);
    const disabled = locked ? ' disabled' : '';
    editor.innerHTML = `
        <div class="production-editor-heading">
            <div>
                <span class="studio-panel-kicker">${this.escapeHtml(descriptor.singular)} identity</span>
                <h4>${this.escapeHtml(draft.name || `New ${descriptor.singular}`)}</h4>
                <p>Use observable details that should remain stable across shots. Prompt prose belongs in shot planning later.</p>
            </div>
            <span class="production-revision">Revision ${Number(draft.revision || 1)}</span>
        </div>
        <div class="production-editor-form">
            <div class="production-form-grid two-column">
                <label><span>Name</span><input id="production-element-name" value="${this.escapeHtml(draft.name)}" placeholder="Mara Voss"${disabled}></label>
                <label><span>Type</span><select id="production-element-type"${disabled}>${PRODUCTION_ELEMENT_TYPES.map((item) => `<option value="${item.id}"${item.id === draft.element_type ? ' selected' : ''}>${item.singular}</option>`).join('')}</select></label>
            </div>
            <label><span>Aliases</span><input id="production-element-aliases" value="${this.escapeHtml((draft.aliases || []).join(', '))}" placeholder="Captain Voss, Mara"${disabled}></label>
            <label><span>Identity description</span><textarea id="production-element-description" rows="5" placeholder="Age range, silhouette, distinguishing features, materials, period details..."${disabled}>${this.escapeHtml(draft.description)}</textarea></label>
            <div class="production-form-grid two-column">
                <label><span>Stable traits</span><textarea id="production-element-traits" rows="6" placeholder="hair: cropped black\ncoat: navy wool\nposture: upright"${disabled}>${this.escapeHtml(formatProductionTraits(draft.traits))}</textarea></label>
                <label><span>Colour anchors</span><textarea id="production-element-colours" rows="6" placeholder="navy, weathered brass, charcoal"${disabled}>${this.escapeHtml((draft.colours || []).join(', '))}</textarea></label>
            </div>
            <div class="production-form-grid ownership-grid">
                <label><span>Rights declaration</span><select id="production-element-ownership"${disabled}>${PRODUCTION_OWNERSHIP_OPTIONS.map((item) => `<option value="${item.id}"${item.id === (draft.ownership?.status || 'unknown') ? ' selected' : ''}>${item.label}</option>`).join('')}</select></label>
                <label class="production-check"><input id="production-element-approved" type="checkbox"${draft.approved ? ' checked' : ''}${disabled}><span>Approved identity</span></label>
                <label class="production-check"><input id="production-element-locked" type="checkbox"${draft.locked ? ' checked' : ''}><span>Lock identity</span></label>
            </div>
        </div>
        <div class="production-editor-actions">
            <button class="btn btn-primary" id="production-element-save-btn" type="button"${this.productionStudioState.saving ? ' disabled' : ''}><i class="fas fa-floppy-disk"></i> Save ${this.escapeHtml(descriptor.singular)}</button>
            <button class="btn btn-secondary" id="production-element-delete-btn" type="button"><i class="fas fa-trash"></i> ${draft._isNew ? 'Cancel' : 'Delete'}</button>
        </div>
    `;
    inspector.innerHTML = `${this.renderProductionStudioReferenceInspectorMarkup(draft)}${this.renderProductionStudioVisualBibleMarkup()}`;
};

IndexTTSApp.prototype.renderProductionStudioReferenceInspectorMarkup = function(element) {
    if (element._isNew) {
        return '<section class="production-inspector-section"><span class="studio-panel-kicker">Identity references</span><h4>Save before adding views</h4><p>References are attached to a stable element ID and verified by content hash.</p></section>';
    }
    const state = this.productionStudioState;
    const pack = this.getProductionStudioReferencePack(element);
    const query = state.visualAssetSearch.trim().toLowerCase();
    const assets = state.visualAssets.filter((asset) => !query || [asset.filename, asset.prompt].join(' ').toLowerCase().includes(query));
    const visibleAssets = assets.slice(0, 40);
    const selectedAsset = state.visualAssets.find((asset) => asset.id === state.selectedVisualAssetId);
    const selectedHash = this.getProductionStudioAssetHash(selectedAsset);
    return `
        <section class="production-inspector-section production-reference-section">
            <div class="production-inspector-heading">
                <div><span class="studio-panel-kicker">Identity references</span><h4>${this.escapeHtml(pack?.name || 'No reference pack yet')}</h4></div>
                ${pack ? `<span>${pack.references.length} view${pack.references.length === 1 ? '' : 's'}</span>` : ''}
            </div>
            ${pack ? `
                <div class="production-pack-actions">
                    <button type="button" class="production-state-button${pack.approved ? ' active' : ''}" data-production-pack-action="approve"><i class="fas fa-circle-check"></i> ${pack.approved ? 'Approved' : 'Approve pack'}</button>
                    <button type="button" class="production-state-button${pack.locked ? ' active' : ''}" data-production-pack-action="lock"><i class="fas fa-lock"></i> ${pack.locked ? 'Locked' : 'Lock pack'}</button>
                </div>
                <div class="production-reference-list">
                    ${pack.references.length ? pack.references.map((reference) => `
                        <div class="production-reference-row">
                            <span class="production-reference-thumb"><img src="/api/visuals/assets/${this.escapeHtml(reference.asset_kind)}/${this.escapeHtml(reference.filename)}" alt=""></span>
                            <span><strong>${this.escapeHtml(reference.view_label)}</strong><small title="${this.escapeHtml(reference.filename)}">${this.escapeHtml(reference.filename)}</small></span>
                            <span class="production-reference-actions">
                                <button type="button" class="production-icon-button${reference.approved ? ' active' : ''}" data-production-reference-id="${this.escapeHtml(reference.reference_id)}" data-production-reference-action="approve" title="${reference.approved ? 'Mark candidate' : 'Approve view'}"><i class="fas fa-circle-check"></i></button>
                                <button type="button" class="production-icon-button${reference.locked ? ' active' : ''}" data-production-reference-id="${this.escapeHtml(reference.reference_id)}" data-production-reference-action="lock" title="${reference.locked ? 'Unlock view' : 'Lock view'}"><i class="fas fa-lock"></i></button>
                                <button type="button" class="production-icon-button danger" data-production-reference-id="${this.escapeHtml(reference.reference_id)}" data-production-reference-action="remove" title="Remove view"${reference.locked || pack.locked ? ' disabled' : ''}><i class="fas fa-xmark"></i></button>
                            </span>
                        </div>
                    `).join('') : '<p class="production-inline-empty">Add several useful views, then approve only the ones that truly match.</p>'}
                </div>
            ` : '<p>Create the pack by adding the first trusted image below.</p>'}
            <div class="production-reference-picker">
                <label class="production-search-field"><i class="fas fa-magnifying-glass"></i><input id="production-reference-search" type="search" value="${this.escapeHtml(state.visualAssetSearch)}" placeholder="Search local image assets"></label>
                <div class="production-reference-assets">
                    ${visibleAssets.length ? visibleAssets.map((asset) => {
                        const trusted = Boolean(this.getProductionStudioAssetHash(asset));
                        return `<button type="button" class="production-reference-asset${asset.id === state.selectedVisualAssetId ? ' active' : ''}" data-production-visual-asset-id="${this.escapeHtml(asset.id)}"${trusted ? '' : ' disabled'} title="${this.escapeHtml(trusted ? asset.filename : 'Missing recorded content hash')}"><img src="${this.escapeHtml(asset.url)}" alt=""><span>${this.escapeHtml(asset.filename)}</span>${trusted ? '' : '<i class="fas fa-triangle-exclamation"></i>'}</button>`;
                    }).join('') : '<p class="production-inline-empty">No trusted local images match this search.</p>'}
                </div>
                ${assets.length > visibleAssets.length ? `<small>Showing the newest ${visibleAssets.length} of ${assets.length} matches. Refine the search to narrow the list.</small>` : ''}
                <label><span>View label</span><input id="production-reference-view-label" value="${this.escapeHtml(state.referenceViewLabel)}" placeholder="front, profile, full body, deck wide"></label>
                ${selectedAsset ? `
                    <div class="production-selected-reference">
                        <img src="${this.escapeHtml(selectedAsset.url)}" alt="Selected reference candidate">
                        <span><strong>${this.escapeHtml(selectedAsset.filename)}</strong><small>${selectedHash ? 'Content hash recorded' : 'No trustworthy content hash'}</small></span>
                    </div>
                ` : ''}
                <button type="button" class="btn btn-primary btn-block" id="production-reference-add-btn"${!selectedAsset || !selectedHash || pack?.locked ? ' disabled' : ''}><i class="fas fa-link"></i> Add Candidate View</button>
                <button type="button" class="btn btn-secondary btn-block" data-production-open-visuals><i class="fas fa-images"></i> Import or Generate Images</button>
            </div>
        </section>
    `;
};

IndexTTSApp.prototype.renderProductionStudioVisualBibleMarkup = function() {
    const bible = this.productionStudioState.productionStudio.visual_bible;
    const styles = this.productionStudioState.productionStudio.elements.filter((element) => element.element_type === 'style');
    return `
        <section class="production-inspector-section production-bible-section">
            <span class="studio-panel-kicker">Project look</span>
            <h4>Visual bible defaults</h4>
            <p>These defaults guide every future shot while shot-specific direction stays editable.</p>
            <div class="production-form-grid two-column">
                <label><span>Aspect ratio</span><input id="production-bible-aspect-ratio" value="${this.escapeHtml(bible.aspect_ratio || '16:9')}"></label>
                <label><span>Style identity</span><select id="production-bible-style"><option value="">No project style</option>${styles.map((style) => `<option value="${this.escapeHtml(style.element_id)}"${style.element_id === bible.style_element_id ? ' selected' : ''}>${this.escapeHtml(style.name)}</option>`).join('')}</select></label>
            </div>
            <label><span>Palette</span><input id="production-bible-palette" value="${this.escapeHtml((bible.palette || []).join(', '))}" placeholder="storm blue, weathered timber, lantern amber"></label>
            <label><span>Lighting</span><textarea id="production-bible-lighting" rows="3">${this.escapeHtml(bible.lighting || '')}</textarea></label>
            <label><span>Camera language</span><textarea id="production-bible-camera" rows="3">${this.escapeHtml(bible.camera_language || '')}</textarea></label>
            <label><span>Always avoid</span><textarea id="production-bible-negative" rows="3" placeholder="modern clothing, changing eye colour, repeated frames">${this.escapeHtml(bible.negative_prompt || '')}</textarea></label>
            <button type="button" class="btn btn-secondary btn-block" id="production-bible-save-btn"><i class="fas fa-floppy-disk"></i> Save Project Look</button>
        </section>
    `;
};

IndexTTSApp.prototype.renderProductionStudioCastingList = function() {
    const state = this.productionStudioState;
    const query = state.searchQuery.trim().toLowerCase();
    const rows = this.getProductionStudioCastingRows().filter((row) => {
        if (query && !row.roleLabel.toLowerCase().includes(query)) return false;
        if (state.castingStatusFilter === 'missing_visual' && row.visualActorId) return false;
        if (state.castingStatusFilter === 'ready' && (!row.visualActorId || !row.voiceFilename)) return false;
        return true;
    });
    const count = document.getElementById('production-studio-browser-count');
    if (count) count.textContent = `${rows.length} role${rows.length === 1 ? '' : 's'}`;
    const list = document.getElementById('production-studio-list');
    list.innerHTML = rows.length ? rows.map((row) => {
        const actor = state.productionStudio.elements.find((element) => element.element_id === row.visualActorId);
        const selected = row.rowId === state.selectedCastingId;
        return `
            <button type="button" class="production-casting-row${selected ? ' active' : ''}" data-production-casting-id="${this.escapeHtml(row.rowId)}">
                <span class="production-casting-status ${row.voiceFilename && row.visualActorId ? 'ready' : 'missing'}"><i class="fas ${row.voiceFilename && row.visualActorId ? 'fa-check' : 'fa-link'}"></i></span>
                <span><strong>${this.escapeHtml(row.roleLabel)}</strong><small>${this.escapeHtml(row.voiceFilename || 'No prepared voice')} &middot; ${this.escapeHtml(actor?.name || 'No visual actor')}</small></span>
            </button>
        `;
    }).join('') : '<div class="production-studio-empty-row"><i class="fas fa-file-lines"></i><strong>No script roles found</strong><span>Write or import speaker-labelled lines in Script Canvas first.</span></div>';
};

IndexTTSApp.prototype.renderProductionStudioCastingEditor = function() {
    const state = this.productionStudioState;
    const editor = document.getElementById('production-studio-editor');
    const inspector = document.getElementById('production-studio-inspector');
    const draft = state.castingDraft;
    if (!draft) {
        editor.innerHTML = '<div class="production-studio-empty"><i class="fas fa-people-arrows"></i><h4>Select a readable script role</h4><p>Voice and visual identity are intentionally separate. Assign either one without renaming the role in the script.</p></div>';
        inspector.innerHTML = this.renderProductionStudioVisualBibleMarkup();
        return;
    }
    const currentVoice = (this.voiceLibraryState?.speakers || []).find((speaker) => speaker.filename === draft.voice_filename);
    const currentActor = state.productionStudio.elements.find((element) => element.element_id === draft.visual_actor_id);
    const voiceQuery = state.castingVoiceSearch.trim().toLowerCase();
    const actorQuery = state.castingActorSearch.trim().toLowerCase();
    const voices = (this.voiceLibraryState?.speakers || [])
        .filter((speaker) => !voiceQuery || [speaker.name, speaker.filename, speaker.description, speaker.accent, speaker.gender, speaker.age].join(' ').toLowerCase().includes(voiceQuery))
        .slice(0, 50);
    const actors = state.productionStudio.elements
        .filter((element) => element.element_type === 'actor')
        .filter((element) => !actorQuery || [element.name, element.description, ...(element.aliases || [])].join(' ').toLowerCase().includes(actorQuery))
        .slice(0, 50);
    const speakerLabel = (speaker) => speaker?.name || String(speaker?.filename || '').replace(/\.[^.]+$/, '');
    editor.innerHTML = `
        <div class="production-editor-heading">
            <div><span class="studio-panel-kicker">Readable script role</span><h4>${this.escapeHtml(draft.role_label)}</h4><p>The script keeps this name. Draft to Take maps it to independent audio and visual identities.</p></div>
            <span class="production-revision">${draft._isNew ? 'Not saved yet' : 'Saved casting'}</span>
        </div>
        <div class="production-casting-columns">
            <section class="production-casting-picker">
                <div class="production-picker-heading"><span><i class="fas fa-wave-square"></i></span><div><h5>Prepared voice</h5><p>Used by the selected dialogue engine.</p></div></div>
                <div class="production-current-choice"><strong>${this.escapeHtml(currentVoice ? speakerLabel(currentVoice) : (draft.voice_filename || 'No voice assigned'))}</strong><span>${this.escapeHtml(draft.voice_filename || 'Choose from the prepared voice library.')}</span>${draft.voice_filename ? `<button class="production-icon-button" type="button" data-production-preview-voice="${this.escapeHtml(draft.voice_filename)}" title="Test voice"><i class="fas fa-play"></i></button>` : ''}</div>
                <label class="production-search-field"><i class="fas fa-magnifying-glass"></i><input id="production-casting-voice-search" type="search" value="${this.escapeHtml(state.castingVoiceSearch)}" placeholder="Search prepared voices"></label>
                <div class="production-choice-list">
                    ${voices.length ? voices.map((speaker) => `<button type="button" class="production-choice-row${speaker.filename === draft.voice_filename ? ' active' : ''}" data-production-casting-voice="${this.escapeHtml(speaker.filename)}"><span><strong>${this.escapeHtml(speakerLabel(speaker))}</strong><small>${this.escapeHtml(speaker.filename)}</small></span>${speaker.filename === draft.voice_filename ? '<i class="fas fa-check"></i>' : '<i class="fas fa-link"></i>'}</button>`).join('') : '<p class="production-inline-empty">No prepared voices match.</p>'}
                </div>
                ${draft.voice_filename ? '<button type="button" class="btn btn-secondary btn-small" data-production-clear-casting="voice"><i class="fas fa-xmark"></i> Clear Voice</button>' : ''}
            </section>
            <section class="production-casting-picker">
                <div class="production-picker-heading"><span><i class="fas fa-user"></i></span><div><h5>Visual actor</h5><p>Anchors appearance across storyboard and video shots.</p></div></div>
                <div class="production-current-choice"><strong>${this.escapeHtml(currentActor?.name || 'No visual actor assigned')}</strong><span>${this.escapeHtml(currentActor?.description || 'Choose an approved actor identity when ready.')}</span></div>
                <label class="production-search-field"><i class="fas fa-magnifying-glass"></i><input id="production-casting-actor-search" type="search" value="${this.escapeHtml(state.castingActorSearch)}" placeholder="Search visual actors"></label>
                <div class="production-choice-list">
                    ${actors.length ? actors.map((actor) => `<button type="button" class="production-choice-row${actor.element_id === draft.visual_actor_id ? ' active' : ''}" data-production-casting-actor="${this.escapeHtml(actor.element_id)}"><span><strong>${this.escapeHtml(actor.name)}</strong><small>${actor.approved ? 'Approved identity' : 'Candidate identity'} &middot; ${this.escapeHtml(actor.description || 'No description yet')}</small></span>${actor.element_id === draft.visual_actor_id ? '<i class="fas fa-check"></i>' : '<i class="fas fa-link"></i>'}</button>`).join('') : '<p class="production-inline-empty">No actor identities match. Add one in Elements.</p>'}
                </div>
                ${draft.visual_actor_id ? '<button type="button" class="btn btn-secondary btn-small" data-production-clear-casting="actor"><i class="fas fa-xmark"></i> Clear Actor</button>' : ''}
            </section>
        </div>
        <div class="production-editor-actions">
            <button type="button" class="btn btn-primary" id="production-casting-save-btn"><i class="fas fa-floppy-disk"></i> Save Casting</button>
            ${draft._isNew ? '' : '<button type="button" class="btn btn-secondary" id="production-casting-delete-btn"><i class="fas fa-link-slash"></i> Clear Saved Casting</button>'}
        </div>
    `;
    inspector.innerHTML = `
        <section class="production-inspector-section">
            <span class="studio-panel-kicker">Casting contract</span>
            <h4>${this.escapeHtml(draft.role_label)}</h4>
            <dl class="production-casting-summary">
                <div><dt>Script label</dt><dd>${this.escapeHtml(draft.role_label)}</dd></div>
                <div><dt>Voice</dt><dd>${this.escapeHtml(draft.voice_filename || 'Unassigned')}</dd></div>
                <div><dt>Visual actor</dt><dd>${this.escapeHtml(currentActor?.name || 'Unassigned')}</dd></div>
            </dl>
            <p class="production-callout"><i class="fas fa-circle-info"></i><span>Changing the visual actor never changes the prepared voice. Changing the voice never changes appearance.</span></p>
        </section>
        ${this.renderProductionStudioVisualBibleMarkup()}
    `;
};
