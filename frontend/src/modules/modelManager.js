const MODEL_PACK_TERMINAL_STATES = new Set(['completed', 'failed', 'cancelled']);
const MODEL_MANAGER_VIEWS = new Set(['discover', 'script-ai', 'voice-designer', 'visuals', 'dialogue', 'installed']);
const MODEL_MANAGER_VISIBLE_CATALOGUE_STATUSES = new Set(['qualified', 'compatible', 'experimental']);

const MODEL_CATALOGUE_DOMAIN_LABELS = {
    script_ai: 'Script AI and emotion',
    dialogue: 'Dialogue TTS',
    voice_designer: 'Voice Designer',
    voice_cloning: 'Voice cloning',
    sound_effect: 'Sound effects',
    music: 'Music',
    transcription: 'Transcription',
    diarization: 'Diarization',
    audio_restoration: 'Audio restoration',
    image_generation: 'Image generation',
    multilingual_dubbing: 'Multilingual and dubbing',
};

const MODEL_CATALOGUE_STATUS_LABELS = {
    qualified: 'Qualified',
    compatible: 'Compatible',
    experimental: 'Experimental',
    catalogued: 'Catalogued',
    adapter_needed: 'Adapter needed',
    unavailable: 'Unavailable',
    legacy_blocked: 'Legacy blocked',
};

const MODEL_CATALOGUE_COMMERCIAL_LABELS = {
    allowed: 'Commercial use recorded',
    noncommercial: 'Non-commercial',
    restricted: 'Restricted',
    unknown: 'Unknown terms',
};

IndexTTSApp.prototype.setModelManagerView = function(view, options = {}) {
    const resolved = MODEL_MANAGER_VIEWS.has(view) ? view : 'dialogue';
    this.settingsState.modelManagerView = resolved;
    document.querySelectorAll('[data-model-manager-view]').forEach((button) => {
        const isActive = button.dataset.modelManagerView === resolved;
        button.classList.toggle('is-active', isActive);
        button.setAttribute('aria-selected', String(isActive));
        button.tabIndex = isActive ? 0 : -1;
        if (isActive && options.focus) button.focus();
    });
    document.querySelectorAll('[data-model-manager-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.modelManagerPanel !== resolved;
    });
};

IndexTTSApp.prototype.renderModelManagerViews = function() {
    this.setModelManagerView(this.settingsState.modelManagerView || 'dialogue');
};

IndexTTSApp.prototype.getModelCatalogueState = function() {
    const defaults = {
        models: [],
        loading: false,
        error: '',
        status: '',
        selectedId: '',
        filters: {
            query: '',
            domain: '',
            catalogueStatus: '',
            commercialStatus: '',
            publisher: '',
            language: '',
            maxVramGb: '',
            maxDownloadGb: '',
        },
    };
    this.settingsState ||= {};
    if (!this.settingsState.modelCatalogue || typeof this.settingsState.modelCatalogue !== 'object') {
        this.settingsState.modelCatalogue = defaults;
        return this.settingsState.modelCatalogue;
    }
    const state = this.settingsState.modelCatalogue;
    state.models = Array.isArray(state.models) ? state.models : [];
    state.filters = { ...defaults.filters, ...(state.filters || {}) };
    Object.entries(defaults).forEach(([key, value]) => {
        if (key !== 'filters' && typeof state[key] === 'undefined') state[key] = value;
    });
    return state;
};

IndexTTSApp.prototype.formatModelCatalogueLabel = function(value = '', type = 'domain') {
    const normalized = String(value || '').trim();
    const maps = {
        domain: MODEL_CATALOGUE_DOMAIN_LABELS,
        status: MODEL_CATALOGUE_STATUS_LABELS,
        commercial: MODEL_CATALOGUE_COMMERCIAL_LABELS,
    };
    return maps[type]?.[normalized]
        || normalized.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
};

IndexTTSApp.prototype.formatModelCatalogueDomains = function(domains = []) {
    const labels = [...new Set(
        (Array.isArray(domains) ? domains : [])
            .map((domain) => this.formatModelCatalogueLabel(domain))
            .filter(Boolean),
    )];
    return labels.join(' / ') || 'Unknown capability';
};

IndexTTSApp.prototype.getVisibleModelCatalogue = function() {
    const state = this.getModelCatalogueState();
    return state.models.filter((model) => MODEL_MANAGER_VISIBLE_CATALOGUE_STATUSES.has(model?.catalogue_status));
};

IndexTTSApp.prototype.getFilteredModelCatalogue = function() {
    const state = this.getModelCatalogueState();
    const filters = state.filters;
    const query = String(filters.query || '').trim().toLowerCase();
    const maxVram = Number(filters.maxVramGb) || 0;
    const maxDownload = Number(filters.maxDownloadGb) || 0;
    return this.getVisibleModelCatalogue().filter((model) => {
        const searchable = [
            model.id,
            model.display_name,
            model.publisher,
            model.repo_id,
            model.architecture,
            ...(model.capabilities || []),
            ...(model.domains || []),
        ].join(' ').toLowerCase();
        const resources = model.resource_requirements || {};
        const knownVram = Number(resources.recommended_vram_gb || resources.minimum_vram_gb) || 0;
        const knownDownload = Number(resources.download_size_gb) || 0;
        return (!query || searchable.includes(query))
            && (!filters.domain || (model.domains || []).includes(filters.domain))
            && (!filters.catalogueStatus || model.catalogue_status === filters.catalogueStatus)
            && (!filters.commercialStatus || model.commercial_status === filters.commercialStatus)
            && (!filters.publisher || model.publisher === filters.publisher)
            && (!filters.language || (model.languages || []).includes(filters.language))
            && (!maxVram || (knownVram > 0 && knownVram <= maxVram))
            && (!maxDownload || (knownDownload > 0 && knownDownload <= maxDownload));
    });
};

IndexTTSApp.prototype.populateModelCatalogueFilterOptions = function() {
    const state = this.getModelCatalogueState();
    const visibleModels = this.getVisibleModelCatalogue();
    const populate = (id, values, selected, emptyLabel) => {
        const select = document.getElementById(id);
        if (!select) return;
        select.replaceChildren();
        const empty = document.createElement('option');
        empty.value = '';
        empty.textContent = emptyLabel;
        select.appendChild(empty);
        values.forEach((value) => {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = value;
            select.appendChild(option);
        });
        select.value = values.includes(selected) ? selected : '';
    };
    const publishers = [...new Set(visibleModels.map((model) => model.publisher).filter(Boolean))]
        .sort((left, right) => left.localeCompare(right));
    const languages = [...new Set(visibleModels.flatMap((model) => model.languages || []).filter(Boolean))]
        .sort((left, right) => left.localeCompare(right));
    populate('model-catalogue-publisher', publishers, state.filters.publisher, 'All publishers');
    populate('model-catalogue-language', languages, state.filters.language, 'All languages');
};

IndexTTSApp.prototype.getModelCatalogueOpenView = function(model = {}) {
    const integrated = !['catalogued', 'adapter_needed', 'unavailable', 'legacy_blocked']
        .includes(model.catalogue_status);
    if (!integrated) return null;
    if ((model.domains || []).includes('dialogue')) return { view: 'dialogue', label: 'Open Dialogue Engines' };
    if ((model.domains || []).includes('voice_designer')) return { view: 'voice-designer', label: 'Open Voice Designer' };
    if ((model.domains || []).includes('script_ai')) return { view: 'script-ai', label: 'Open Script AI Models' };
    if ((model.domains || []).includes('image_generation')) return { view: 'visuals', label: 'Open Visual Engines' };
    return { view: 'installed', label: 'Open Installed Models' };
};

IndexTTSApp.prototype.renderModelCatalogueDetail = function(model = null) {
    const detail = document.getElementById('model-catalogue-detail');
    if (!detail) return;
    detail.replaceChildren();
    if (!model) {
        const empty = document.createElement('div');
        empty.className = 'model-catalogue-empty-detail';
        const title = document.createElement('strong');
        title.textContent = 'Select a model';
        const copy = document.createElement('span');
        copy.textContent = 'Review capabilities, controls, recorded terms, resources, and integration state.';
        empty.append(title, copy);
        detail.appendChild(empty);
        return;
    }

    const header = document.createElement('div');
    header.className = 'model-catalogue-detail-header';
    const eyebrow = document.createElement('span');
    eyebrow.className = 'model-manager-eyebrow';
    eyebrow.textContent = model.publisher || 'Model publisher';
    const title = document.createElement('h4');
    title.textContent = model.display_name || model.id;
    const repo = document.createElement('span');
    repo.className = 'model-catalogue-repo';
    repo.textContent = model.repo_id || model.id;
    const badges = document.createElement('div');
    badges.className = 'voice-designer-detail-badges';
    [
        [this.formatModelCatalogueLabel(model.catalogue_status, 'status'), model.catalogue_status],
        [this.formatModelCatalogueLabel(model.commercial_status, 'commercial'), model.commercial_status],
        [model.license || 'Licence unknown', 'neutral'],
    ].forEach(([label, status]) => {
        const badge = document.createElement('span');
        badge.className = 'model-manager-detail-badge';
        badge.dataset.status = status || 'neutral';
        badge.textContent = label;
        badges.appendChild(badge);
    });
    header.append(eyebrow, title, repo, badges);

    const integration = document.createElement('div');
    integration.className = 'model-catalogue-integration-note';
    integration.dataset.status = model.catalogue_status || 'catalogued';
    const integrationTitle = document.createElement('strong');
    integrationTitle.textContent = this.formatModelCatalogueLabel(model.catalogue_status, 'status');
    const integrationCopy = document.createElement('span');
    integrationCopy.textContent = model.catalogue_status === 'qualified'
        ? 'This model has passed recorded Draft to Take qualification evidence.'
        : model.catalogue_status === 'experimental'
            ? 'An adapter exists, but broader quality or packaging gates remain.'
            : model.catalogue_status === 'adapter_needed'
                ? 'This is a researched candidate. A provider adapter and real qualification are still required.'
                : model.catalogue_status === 'catalogued'
                    ? 'This model is documented for comparison but is not installable from Draft to Take yet.'
                    : 'Review this model status and limitations before attempting to use it.';
    integration.append(integrationTitle, integrationCopy);

    const resources = model.resource_requirements || {};
    const definition = document.createElement('dl');
    definition.className = 'model-catalogue-facts';
    const addFact = (label, value) => {
        const wrapper = document.createElement('div');
        const term = document.createElement('dt');
        term.textContent = label;
        const description = document.createElement('dd');
        description.textContent = value || 'Not measured';
        wrapper.append(term, description);
        definition.appendChild(wrapper);
    };
    addFact('Architecture', model.architecture);
    addFact('Download', resources.download_size_gb ? `${resources.download_size_gb} GB` : 'Not measured');
    addFact('Recommended VRAM', resources.recommended_vram_gb ? `${resources.recommended_vram_gb} GB` : 'Not measured');
    addFact('Redistribution', this.formatModelCatalogueLabel(model.redistribution_status));
    addFact('Gated access', model.access?.gated === true ? 'Required' : model.access?.gated === false ? 'No' : 'Unknown');
    addFact(
        'Custom model code',
        model.access?.custom_code_required === true
            ? 'Required'
            : model.access?.custom_code_required === false
                ? 'No'
                : 'Unknown',
    );

    const addList = (label, values, formatter = (value) => value) => {
        if (!Array.isArray(values) || !values.length) return;
        const section = document.createElement('section');
        section.className = 'model-catalogue-detail-section';
        const heading = document.createElement('strong');
        heading.textContent = label;
        const list = document.createElement('div');
        list.className = 'model-catalogue-chip-list';
        values.forEach((value) => {
            const chip = document.createElement('span');
            chip.textContent = formatter(value);
            list.appendChild(chip);
        });
        section.append(heading, list);
        detail.appendChild(section);
    };

    const legal = document.createElement('p');
    legal.className = 'voice-designer-detail-notice';
    legal.dataset.status = model.commercial_status || 'unknown';
    legal.textContent = model.commercial_status === 'allowed'
        ? `Recorded licence: ${model.license || 'reviewed'}. Check the upstream terms for your intended use; Draft to Take does not grant model or output rights.`
        : model.commercial_status === 'noncommercial'
            ? `Recorded as non-commercial under ${model.license || 'the upstream terms'}. Draft to Take does not grant additional model or output rights.`
            : 'Licence or commercial rights are restricted or unverified. Review the upstream terms before use.';

    detail.append(header, integration, definition, legal);
    addList('Capabilities', model.capabilities, (value) => this.formatModelCatalogueLabel(value));
    addList('Controls', model.controls, (value) => this.formatModelCatalogueLabel(value));
    addList('Unsupported controls', model.unsupported_controls, (value) => this.formatModelCatalogueLabel(value));
    addList('Languages', model.languages, (value) => String(value).toUpperCase());
    addList('Known limitations', model.limitations);
    addList('Required provenance', model.provenance_requirements, (value) => this.formatModelCatalogueLabel(value));

    if (model.notes || resources.evidence) {
        const notes = document.createElement('section');
        notes.className = 'model-catalogue-detail-section';
        const heading = document.createElement('strong');
        heading.textContent = 'Evidence and limitations';
        const copy = document.createElement('p');
        copy.textContent = [model.notes, resources.evidence].filter(Boolean).join(' ');
        notes.append(heading, copy);
        detail.appendChild(notes);
    }

    const evidenceUrls = Array.from(new Set(
        Object.values(model.evidence || {}).flat().filter((value) => typeof value === 'string'),
    ));
    if (evidenceUrls.length) {
        const evidence = document.createElement('section');
        evidence.className = 'model-catalogue-detail-section';
        const heading = document.createElement('strong');
        heading.textContent = 'Primary evidence';
        const links = document.createElement('div');
        links.className = 'model-catalogue-evidence-links';
        evidenceUrls.forEach((sourceUrl, index) => {
            try {
                const url = new URL(sourceUrl);
                if (!['http:', 'https:'].includes(url.protocol)) return;
                const link = document.createElement('a');
                link.href = url.href;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.textContent = `Evidence ${index + 1}`;
                links.appendChild(link);
            } catch (error) {
                // Invalid registry evidence URLs are ignored instead of becoming unsafe links.
            }
        });
        if (links.childElementCount) {
            evidence.append(heading, links);
            detail.appendChild(evidence);
        }
    }

    const actions = document.createElement('div');
    actions.className = 'voice-designer-detail-actions';
    const openView = this.getModelCatalogueOpenView(model);
    if (openView) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-primary';
        button.dataset.modelCatalogueOpen = openView.view;
        button.textContent = openView.label;
        actions.appendChild(button);
    }
    (model.source_urls || []).forEach((sourceUrl, index) => {
        try {
            const url = new URL(sourceUrl);
            if (!['http:', 'https:'].includes(url.protocol)) return;
            const link = document.createElement('a');
            link.className = 'btn btn-secondary';
            link.href = url.href;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = index === 0 ? 'Open Model Source' : 'Open Upstream Source';
            actions.appendChild(link);
        } catch (error) {
            // Invalid registry URLs are ignored instead of becoming unsafe links.
        }
    });
    if (actions.childElementCount) detail.appendChild(actions);
};

IndexTTSApp.prototype.renderModelCatalogue = function() {
    const state = this.getModelCatalogueState();
    const visibleModels = this.getVisibleModelCatalogue();
    const status = document.getElementById('model-catalogue-status');
    const count = document.getElementById('model-catalogue-count');
    const list = document.getElementById('model-catalogue-list');
    const refresh = document.getElementById('model-catalogue-refresh-btn');
    if (refresh) refresh.disabled = state.loading;
    if (status) {
        status.textContent = state.loading
            ? 'Loading the authoritative model catalogue...'
            : (state.error || state.status || 'Catalogue has not been loaded yet.');
        status.dataset.status = state.error ? 'error' : (state.loading ? 'progress' : 'info');
    }
    if (!list) return;
    const models = this.getFilteredModelCatalogue();
    if (count) count.textContent = `${models.length} of ${visibleModels.length}`;
    const selected = models.find((model) => model.id === state.selectedId) || models[0] || null;
    state.selectedId = selected?.id || '';
    list.replaceChildren();
    if (!models.length) {
        const empty = document.createElement('div');
        empty.className = 'model-catalogue-empty';
        empty.textContent = state.loading ? 'Loading models...' : 'No models match these filters.';
        list.appendChild(empty);
        this.renderModelCatalogueDetail(null);
        return;
    }
    models.forEach((model) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'model-catalogue-row';
        row.dataset.modelCatalogueId = model.id;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(model.id === state.selectedId));
        row.classList.toggle('is-selected', model.id === state.selectedId);

        const identity = document.createElement('span');
        identity.className = 'model-catalogue-row-identity';
        const name = document.createElement('strong');
        name.textContent = model.display_name || model.id;
        const meta = document.createElement('small');
        meta.textContent = [model.publisher, model.architecture].filter(Boolean).join(' - ');
        identity.append(name, meta);

        const capability = document.createElement('span');
        capability.className = 'model-catalogue-row-capability';
        capability.textContent = this.formatModelCatalogueDomains(model.domains);
        const licence = document.createElement('span');
        licence.className = 'model-catalogue-row-licence';
        licence.textContent = model.license || 'Unknown licence';
        const stateBadge = document.createElement('span');
        stateBadge.className = 'model-manager-detail-badge';
        stateBadge.dataset.status = model.catalogue_status || 'catalogued';
        stateBadge.textContent = this.formatModelCatalogueLabel(model.catalogue_status, 'status');
        row.append(identity, capability, licence, stateBadge);
        list.appendChild(row);
    });
    this.renderModelCatalogueDetail(selected);
};

IndexTTSApp.prototype.refreshModelCatalogue = async function(options = {}) {
    const state = this.getModelCatalogueState();
    state.loading = true;
    state.error = '';
    this.renderModelCatalogue();
    try {
        const result = await this.fetchModelCatalogue?.({ suppressErrorNotification: options.notify !== true });
        state.models = Array.isArray(result?.models) ? result.models : [];
        const visibleModels = this.getVisibleModelCatalogue();
        const hiddenCount = Math.max(0, state.models.length - visibleModels.length);
        state.status = `${visibleModels.length} integrated model${visibleModels.length === 1 ? '' : 's'} available in Draft to Take${hiddenCount ? `; ${hiddenCount} research-only record${hiddenCount === 1 ? '' : 's'} kept out of Settings` : ''}.`;
        if (!visibleModels.some((model) => model.id === state.selectedId)) {
            state.selectedId = visibleModels[0]?.id || '';
        }
        this.populateModelCatalogueFilterOptions();
        if (options.notify) this.showNotification?.('Catalogue refreshed', state.status, 'success');
        return result;
    } catch (error) {
        state.models = [];
        state.error = error.message || 'Could not load the model catalogue.';
        throw error;
    } finally {
        state.loading = false;
        this.renderModelCatalogue();
    }
};

IndexTTSApp.prototype.getScriptAiManagerProviders = function() {
    return (this.settingsState.scriptAssistantProviderPresets || [])
        .filter((preset) => preset?.managed_local && ['draft-local-qwen', 'lm-studio-local'].includes(preset.id));
};

IndexTTSApp.prototype.populateScriptAiManagerProviders = function() {
    const select = document.getElementById('script-ai-manager-provider');
    if (!select) return;

    const providers = this.getScriptAiManagerProviders();
    const projectProviderId = this.getScriptAssistantProjectSelection?.()?.provider_id || '';
    const globalProviderId = this.settingsState.scriptAssistantSettings?.provider_id || '';
    const current = this.settingsState.scriptAiManagerProviderId
        || (providers.some((preset) => preset.id === projectProviderId) ? projectProviderId : '')
        || (providers.some((preset) => preset.id === globalProviderId) ? globalProviderId : '')
        || providers[0]?.id
        || 'draft-local-qwen';

    select.replaceChildren();
    providers.forEach((preset) => {
        const option = document.createElement('option');
        option.value = preset.id;
        option.textContent = preset.label || preset.id;
        select.appendChild(option);
    });
    select.value = current;
    this.settingsState.scriptAiManagerProviderId = select.value || current;
};

IndexTTSApp.prototype.getScriptAiManagerProviderPayload = function(modelId = '') {
    const providerId = document.getElementById('script-ai-manager-provider')?.value
        || this.settingsState.scriptAiManagerProviderId
        || 'draft-local-qwen';
    const preset = this.getScriptAssistantProviderPreset?.(providerId) || {};
    const globalSettings = this.settingsState.scriptAssistantSettings || this.getDefaultScriptAssistantSettings?.() || {};
    const projectSelection = this.getScriptAssistantProjectSelection?.();
    const selectedModel = String(
        modelId
        || (projectSelection?.provider_id === providerId ? projectSelection.model : '')
        || (globalSettings.provider_id === providerId ? globalSettings.model : '')
        || '',
    ).trim();
    return {
        provider_id: providerId,
        base_url: globalSettings.provider_id === providerId
            ? (globalSettings.base_url || preset.base_url || '')
            : (preset.base_url || ''),
        model: selectedModel,
        request_timeout_seconds: globalSettings.request_timeout_seconds || 60,
        local_context_window: globalSettings.local_context_window || 10000,
    };
};

IndexTTSApp.prototype.formatScriptAiModelMeta = function(model = {}) {
    const parts = [
        model.architecture,
        model.params_string,
        model.quantization_label,
        model.size_bytes ? this.formatModelPackBytes(model.size_bytes) : '',
        model.max_context_length ? `${Number(model.max_context_length).toLocaleString()} context` : '',
    ];
    return parts.map((part) => String(part || '').trim()).filter(Boolean).join(' | ');
};

IndexTTSApp.prototype.getScriptAiModelPolicyCopy = function(model = {}) {
    const policy = model.model_policy || {};
    if (!policy.registered) {
        return {
            status: 'unknown',
            text: 'User-selected model: compatibility uses the trusted provider adapter, but licence and commercial rights are not verified by Draft to Take.',
        };
    }
    if (policy.commercial_status === 'allowed') {
        return {
            status: 'allowed',
            text: `Recorded licence: ${policy.license || 'reviewed'}; commercial use is recorded as allowed.`,
        };
    }
    return {
        status: policy.commercial_status || 'unknown',
        text: policy.warning || 'Review the upstream model terms before commercial use.',
    };
};

IndexTTSApp.prototype.renderScriptAiModelManager = function() {
    const status = document.getElementById('script-ai-manager-status');
    const list = document.getElementById('script-ai-manager-list');
    const selectionPanel = document.getElementById('script-ai-project-selection');
    const refreshButton = document.getElementById('script-ai-manager-refresh-btn');
    const testButton = document.getElementById('script-ai-manager-test-btn');
    const query = String(this.settingsState.scriptAiManagerQuery || '').trim().toLowerCase();
    const projectSelection = this.getScriptAssistantProjectSelection?.();
    const effectiveSettings = this.getEffectiveScriptAssistantSettings?.() || {};

    if (refreshButton) refreshButton.disabled = Boolean(this.settingsState.scriptAiManagerLoading);
    if (testButton) testButton.disabled = Boolean(this.settingsState.scriptAiManagerLoading);
    if (status) {
        status.textContent = this.settingsState.scriptAiManagerLoading
            ? 'Checking the local provider for available models...'
            : (this.settingsState.scriptAiManagerError || this.settingsState.scriptAiManagerStatus || 'Choose a local provider, then refresh its models.');
        status.dataset.status = this.settingsState.scriptAiManagerError ? 'error' : 'info';
    }

    if (selectionPanel) {
        selectionPanel.replaceChildren();
        const copy = document.createElement('div');
        copy.className = 'script-ai-project-selection-copy';
        const title = document.createElement('strong');
        title.textContent = projectSelection ? 'Current project model' : 'Global default model';
        const detail = document.createElement('span');
        detail.textContent = effectiveSettings.model
            ? `${this.getScriptAssistantLocalProviderLabel?.(effectiveSettings.provider_id) || effectiveSettings.provider_id}: ${effectiveSettings.model}`
            : 'No Script AI model selected yet.';
        copy.append(title, detail);
        selectionPanel.appendChild(copy);
        if (projectSelection) {
            const reset = document.createElement('button');
            reset.type = 'button';
            reset.className = 'btn btn-secondary btn-small';
            reset.dataset.scriptAiAction = 'use-global';
            reset.innerHTML = '<i class="fas fa-rotate-left"></i> Use Global Default';
            selectionPanel.appendChild(reset);
        }
    }

    if (!list) return;
    list.replaceChildren();
    const models = (this.settingsState.scriptAiManagerModels || []).filter((model) => {
        if (!query) return true;
        return [model.id, model.label, model.architecture, model.params_string, model.quantization_label]
            .some((value) => String(value || '').toLowerCase().includes(query));
    });

    if (!models.length) {
        const empty = document.createElement('p');
        empty.className = 'help-text';
        empty.textContent = this.settingsState.scriptAiManagerLoading
            ? 'Loading models...'
            : (query ? 'No models match this search.' : 'No models loaded here yet. Refresh the selected provider.');
        list.appendChild(empty);
        return;
    }

    models.forEach((model) => {
        const row = document.createElement('div');
        row.className = 'script-ai-model-row';
        const body = document.createElement('div');
        body.className = 'script-ai-model-copy';
        const titleLine = document.createElement('div');
        titleLine.className = 'script-ai-model-title-line';
        const title = document.createElement('strong');
        title.textContent = model.label || model.id;
        title.title = model.id || '';
        const state = document.createElement('span');
        const isSelected = projectSelection?.provider_id === this.settingsState.scriptAiManagerProviderId
            && projectSelection?.model === model.id;
        state.className = 'script-ai-model-state';
        state.dataset.state = isSelected ? 'selected' : (model.is_loaded ? 'loaded' : 'available');
        state.textContent = isSelected ? 'Project model' : (model.is_loaded ? 'Loaded' : 'Available');
        titleLine.append(title, state);
        body.appendChild(titleLine);
        const metaText = this.formatScriptAiModelMeta(model);
        if (metaText) {
            const meta = document.createElement('span');
            meta.className = 'script-ai-model-meta';
            meta.textContent = metaText;
            body.appendChild(meta);
        }
        const policyCopy = this.getScriptAiModelPolicyCopy(model);
        const policy = document.createElement('span');
        policy.className = 'script-ai-model-policy';
        policy.dataset.status = policyCopy.status;
        policy.textContent = policyCopy.text;
        body.appendChild(policy);

        const actions = document.createElement('div');
        actions.className = 'script-ai-model-actions';
        const actionSpecs = [
            { action: 'test', label: 'Test', icon: 'flask', disabled: false },
            model.is_loaded
                ? { action: 'unload', label: 'Unload', icon: 'eject', disabled: false }
                : { action: 'load', label: 'Load', icon: 'play', disabled: false },
            { action: 'use-project', label: isSelected ? 'In Use' : 'Use for Project', icon: 'link', disabled: isSelected },
        ];
        actionSpecs.forEach((spec) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = spec.action === 'use-project' ? 'btn btn-primary btn-small' : 'btn btn-secondary btn-small';
            button.dataset.scriptAiAction = spec.action;
            button.dataset.modelId = model.id;
            button.dataset.instanceId = model.loaded_instances?.[0]?.instance_id || '';
            button.disabled = spec.disabled || Boolean(this.settingsState.scriptAiManagerLoading);
            button.innerHTML = `<i class="fas fa-${spec.icon}"></i> ${spec.label}`;
            actions.appendChild(button);
        });
        row.append(body, actions);
        list.appendChild(row);
    });
};

IndexTTSApp.prototype.refreshScriptAiModelManager = async function(options = {}) {
    await this.loadScriptAssistantProviderPresets?.();
    await this.loadScriptAssistantSettings?.();
    this.populateScriptAiManagerProviders?.();
    this.settingsState.scriptAiManagerLoading = true;
    this.settingsState.scriptAiManagerError = '';
    this.renderScriptAiModelManager();
    try {
        const payload = this.getScriptAiManagerProviderPayload();
        const result = await this.fetchScriptAssistantModels(payload, {
            suppressErrorNotification: options.notify !== true,
            suppressErrorLog: options.notify !== true,
        });
        this.settingsState.scriptAiManagerModels = result.models || [];
        this.settingsState.scriptAiManagerStatus = `${this.settingsState.scriptAiManagerModels.length} model${this.settingsState.scriptAiManagerModels.length === 1 ? '' : 's'} available from ${this.getScriptAssistantLocalProviderLabel?.(payload.provider_id) || payload.provider_id}.`;
        this.populateScriptAssistantModelSelect?.();
        return result;
    } catch (error) {
        this.settingsState.scriptAiManagerModels = [];
        this.settingsState.scriptAiManagerError = error.message || 'Could not load models from this provider.';
        throw error;
    } finally {
        this.settingsState.scriptAiManagerLoading = false;
        this.renderScriptAiModelManager();
    }
};

IndexTTSApp.prototype.testScriptAiManagerModel = async function(modelId = '') {
    const payload = this.getScriptAiManagerProviderPayload(modelId);
    const result = await this.testScriptAssistantProviderRequest(payload);
    this.settingsState.scriptAiManagerStatus = `${modelId || 'The provider'} is available and the provider responded.`;
    this.settingsState.scriptAiManagerError = '';
    if (Array.isArray(result.models)) {
        this.settingsState.scriptAiManagerModels = result.models;
    }
    this.renderScriptAiModelManager();
    this.showNotification?.('Provider ready', this.settingsState.scriptAiManagerStatus, 'success');
    return result;
};

IndexTTSApp.prototype.loadScriptAiManagerModel = async function(modelId) {
    const payload = this.getScriptAiManagerProviderPayload(modelId);
    const result = await this.loadScriptAssistantModelRequest(payload);
    await this.refreshScriptAiModelManager();
    this.showNotification?.('Model loaded', `${modelId} is ready for Script AI work.`, 'success');
    return result;
};

IndexTTSApp.prototype.unloadScriptAiManagerModel = async function(modelId, instanceId = '') {
    const payload = {
        ...this.getScriptAiManagerProviderPayload(modelId),
        instance_id: instanceId || modelId,
    };
    const result = await this.unloadScriptAssistantModelRequest(payload);
    await this.refreshScriptAiModelManager();
    this.showNotification?.('Model unloaded', `${modelId} was released from memory.`, 'success');
    return result;
};

IndexTTSApp.prototype.useScriptAiManagerModelForProject = function(modelId) {
    const payload = this.getScriptAiManagerProviderPayload(modelId);
    return this.setProjectScriptAssistantSelection({
        provider_id: payload.provider_id,
        base_url: payload.base_url,
        model: modelId,
    });
};

IndexTTSApp.prototype.getVoiceDesignerManagerProvider = function(providerId = '') {
    const resolvedId = String(providerId || this.settingsState.voiceDesignerManagerProviderId || 'omnivoice');
    return this.getVisibleVoiceDesignerManagerProviders()
        .find((provider) => provider.provider_id === resolvedId) || null;
};

IndexTTSApp.prototype.getVisibleVoiceDesignerManagerProviders = function() {
    return (this.settingsState.voiceDesignerManagerProviders || [])
        .filter((provider) => provider?.implemented !== false && provider?.selectable !== false);
};

IndexTTSApp.prototype.selectVoiceDesignerManagerProvider = function(providerId) {
    const provider = this.getVoiceDesignerManagerProvider(providerId);
    if (!provider) return;
    this.settingsState.voiceDesignerManagerProviderId = provider.provider_id;
    const select = document.getElementById('voice-designer-manager-provider');
    if (select) select.value = provider.provider_id;

    const projectSelection = this.getVoiceDesignerProjectSelection?.();
    if (projectSelection?.provider_id === provider.provider_id) {
        this.settingsState.voiceDesignerManagerBaseUrl = projectSelection.base_url || this.settingsState.voiceDesignerManagerBaseUrl;
        this.settingsState.voiceDesignerManagerModel = projectSelection.model || '';
        const baseUrlInput = document.getElementById('voice-designer-manager-base-url');
        const modelInput = document.getElementById('voice-designer-manager-model');
        if (baseUrlInput && projectSelection.base_url) baseUrlInput.value = projectSelection.base_url;
        if (modelInput) modelInput.value = projectSelection.model || '';
    }

    this.settingsState.voiceDesignerManagerStatus = provider.selectable
        ? 'Review this provider, then test it before assigning it to the project.'
        : 'This provider is visible for evaluation but is not selectable yet.';
    this.settingsState.voiceDesignerManagerError = '';
    this.renderVoiceDesignerManager?.();
};

IndexTTSApp.prototype.getVoiceDesignerManagerSelection = function() {
    const providerId = document.getElementById('voice-designer-manager-provider')?.value
        || this.settingsState.voiceDesignerManagerProviderId
        || 'omnivoice';
    const provider = this.getVoiceDesignerManagerProvider(providerId) || {};
    const baseUrl = document.getElementById('voice-designer-manager-base-url')?.value
        || this.settingsState.voiceDesignerManagerBaseUrl
        || '';
    const model = providerId === 'compatible-local'
        ? (document.getElementById('voice-designer-manager-model')?.value
            || this.settingsState.voiceDesignerManagerModel
            || provider.model_id
            || '')
        : (provider.model_id || (providerId === 'omnivoice' ? 'k2-fsa/OmniVoice' : ''));
    return {
        provider_id: providerId,
        base_url: providerId === 'compatible-local' ? String(baseUrl).trim() : '',
        model: String(model).trim(),
    };
};

IndexTTSApp.prototype.populateVoiceDesignerManagerProviders = function() {
    const select = document.getElementById('voice-designer-manager-provider');
    if (!select) return;
    const providers = this.getVisibleVoiceDesignerManagerProviders();
    const projectProviderId = this.getVoiceDesignerProjectSelection?.()?.provider_id || '';
    const current = projectProviderId
        || this.settingsState.voiceDesignerManagerProviderId
        || 'omnivoice';
    select.replaceChildren();
    providers.forEach((provider) => {
        const option = document.createElement('option');
        option.value = provider.provider_id;
        option.textContent = provider.label || provider.provider_id;
        option.disabled = !provider.selectable;
        select.appendChild(option);
    });
    select.value = providers.some((provider) => provider.provider_id === current)
        ? current
        : 'omnivoice';
    this.settingsState.voiceDesignerManagerProviderId = select.value || 'omnivoice';
    const projectSelection = this.getVoiceDesignerProjectSelection?.();
    if (projectSelection?.provider_id === this.settingsState.voiceDesignerManagerProviderId) {
        this.settingsState.voiceDesignerManagerBaseUrl = projectSelection.base_url || this.settingsState.voiceDesignerManagerBaseUrl;
        this.settingsState.voiceDesignerManagerModel = projectSelection.model || '';
        const baseUrlInput = document.getElementById('voice-designer-manager-base-url');
        const modelInput = document.getElementById('voice-designer-manager-model');
        if (baseUrlInput && projectSelection.base_url) baseUrlInput.value = projectSelection.base_url;
        if (modelInput) modelInput.value = projectSelection.model || '';
    }
};

IndexTTSApp.prototype.renderVoiceDesignerManager = function() {
    const status = document.getElementById('voice-designer-manager-status');
    const list = document.getElementById('voice-designer-manager-list');
    const selectionPanel = document.getElementById('voice-designer-project-selection');
    const compatibleFields = document.getElementById('voice-designer-compatible-fields');
    const testButton = document.getElementById('voice-designer-manager-test-btn');
    const useButton = document.getElementById('voice-designer-manager-use-btn');
    const resetButton = document.getElementById('voice-designer-manager-reset-btn');
    const providerCount = document.getElementById('voice-designer-provider-count');
    const detailTitle = document.getElementById('voice-designer-manager-title');
    const detailPurpose = document.getElementById('voice-designer-provider-purpose');
    const detailBadges = document.getElementById('voice-designer-provider-badges');
    const detailNotice = document.getElementById('voice-designer-provider-notice');
    const projectSelection = this.getVoiceDesignerProjectSelection?.();
    const effectiveSelection = this.getEffectiveVoiceDesignerSelection?.() || {};
    const selectedProvider = this.getVoiceDesignerManagerProvider();
    const visibleProviders = this.getVisibleVoiceDesignerManagerProviders();
    const loading = Boolean(this.settingsState.voiceDesignerManagerLoading);

    if (compatibleFields) {
        compatibleFields.hidden = this.settingsState.voiceDesignerManagerProviderId !== 'compatible-local';
    }
    if (testButton) testButton.disabled = loading || !selectedProvider?.selectable;
    if (useButton) useButton.disabled = loading || !selectedProvider?.selectable;
    if (resetButton) resetButton.hidden = !projectSelection;
    if (providerCount) providerCount.textContent = String(visibleProviders.length);
    if (status) {
        status.textContent = loading
            ? 'Checking Voice Designer providers...'
            : (this.settingsState.voiceDesignerManagerError
                || this.settingsState.voiceDesignerManagerStatus
                || 'Choose a provider for creating new prepared voices.');
        status.dataset.status = this.settingsState.voiceDesignerManagerError ? 'error' : 'info';
    }

    if (selectionPanel) {
        selectionPanel.replaceChildren();
        const copy = document.createElement('div');
        copy.className = 'script-ai-project-selection-copy';
        const title = document.createElement('strong');
        title.textContent = projectSelection ? 'Current project Voice Designer' : 'Managed default Voice Designer';
        const detail = document.createElement('span');
        const effectiveProvider = (this.settingsState.voiceDesignerManagerProviders || [])
            .find((provider) => provider.provider_id === effectiveSelection.provider_id);
        detail.textContent = `${effectiveProvider?.label || effectiveSelection.provider_id}: ${effectiveSelection.model || 'managed model'}`;
        copy.append(title, detail);
        selectionPanel.appendChild(copy);
    }

    if (detailTitle) detailTitle.textContent = selectedProvider?.label || 'Choose a Voice Designer';
    if (detailPurpose) detailPurpose.textContent = selectedProvider?.purpose || 'Select a provider to inspect its capabilities and model policy.';
    if (detailNotice) {
        detailNotice.textContent = selectedProvider?.notice || '';
        detailNotice.dataset.status = selectedProvider?.commercial_status || 'unknown';
        detailNotice.hidden = !selectedProvider?.notice;
    }
    if (detailBadges) {
        detailBadges.replaceChildren();
        if (selectedProvider) {
            const support = document.createElement('span');
            support.className = 'model-manager-detail-badge';
            support.dataset.status = selectedProvider.selectable ? 'available' : 'unavailable';
            support.textContent = selectedProvider.selectable ? 'Available' : 'Not implemented';
            const licence = document.createElement('span');
            licence.className = 'model-manager-detail-badge';
            licence.dataset.status = selectedProvider.commercial_status || 'unknown';
            licence.textContent = selectedProvider.license_label || 'Licence unverified';
            const model = document.createElement('span');
            model.className = 'model-manager-detail-badge';
            model.dataset.status = 'neutral';
            model.textContent = selectedProvider.model_id || 'Choose a model';
            detailBadges.append(support, licence, model);
        }
    }

    if (!list) return;
    list.replaceChildren();
    visibleProviders.forEach((provider) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'voice-designer-provider-option';
        row.dataset.voiceDesignerProvider = provider.provider_id;
        const isSelected = selectedProvider?.provider_id === provider.provider_id;
        const isProjectProvider = projectSelection?.provider_id === provider.provider_id;
        row.classList.toggle('is-selected', isSelected);
        row.setAttribute('aria-pressed', String(isSelected));
        const titleLine = document.createElement('span');
        titleLine.className = 'voice-designer-provider-option-title';
        const title = document.createElement('strong');
        title.textContent = provider.label || provider.provider_id;
        const badge = document.createElement('span');
        badge.className = 'script-ai-model-state';
        badge.dataset.state = isProjectProvider ? 'selected' : 'available';
        badge.textContent = isProjectProvider ? 'Project provider' : 'Available';
        titleLine.append(title, badge);
        const meta = document.createElement('span');
        meta.className = 'voice-designer-provider-option-meta';
        meta.textContent = provider.model_id || (provider.user_managed ? 'User-managed local model' : 'Model pending');
        row.append(titleLine, meta);
        list.appendChild(row);
    });
};

IndexTTSApp.prototype.refreshVoiceDesignerManager = async function(options = {}) {
    this.settingsState.voiceDesignerManagerLoading = true;
    this.settingsState.voiceDesignerManagerError = '';
    this.renderVoiceDesignerManager();
    try {
        const response = await this.apiRequest('/characters/synthetic-voice/providers', {
            suppressErrorNotification: options.notify !== true,
            suppressErrorLog: options.notify !== true,
        });
        this.settingsState.voiceDesignerManagerProviders = response.details?.providers || [];
        this.populateVoiceDesignerManagerProviders();
        this.settingsState.voiceDesignerManagerStatus = 'Voice Designer providers and licence records are up to date.';
        return response.details || {};
    } catch (error) {
        this.settingsState.voiceDesignerManagerProviders = [];
        this.settingsState.voiceDesignerManagerError = error.message || 'Could not load Voice Designer providers.';
        throw error;
    } finally {
        this.settingsState.voiceDesignerManagerLoading = false;
        this.renderVoiceDesignerManager();
    }
};

IndexTTSApp.prototype.testVoiceDesignerManagerProvider = async function() {
    const selection = this.getVoiceDesignerManagerSelection();
    const query = this.getVoiceDesignerSelectionQuery(selection);
    this.settingsState.voiceDesignerManagerLoading = true;
    this.settingsState.voiceDesignerManagerError = '';
    this.renderVoiceDesignerManager();
    try {
        const response = await this.apiRequest(`/characters/synthetic-voice/status?${query}`);
        const providerStatus = response.details || {};
        if (!providerStatus.available) {
            throw new Error(providerStatus.service_error || providerStatus.blocked_reason || 'The selected Voice Designer is not ready.');
        }
        this.settingsState.voiceDesignerManagerStatus = `${providerStatus.label || selection.provider_id} is ready.`;
        this.showNotification?.('Voice Designer ready', this.settingsState.voiceDesignerManagerStatus, 'success');
        return providerStatus;
    } catch (error) {
        this.settingsState.voiceDesignerManagerError = error.message || 'Voice Designer test failed.';
        throw error;
    } finally {
        this.settingsState.voiceDesignerManagerLoading = false;
        this.renderVoiceDesignerManager();
    }
};

IndexTTSApp.prototype.useVoiceDesignerManagerForProject = function() {
    const selection = this.getVoiceDesignerManagerSelection();
    const provider = this.getVoiceDesignerManagerProvider(selection.provider_id);
    if (!provider?.selectable) {
        throw new Error(`${provider?.label || selection.provider_id} is not implemented yet.`);
    }
    return this.setProjectVoiceDesignerSelection(selection);
};

IndexTTSApp.prototype.getVisualManagerProvider = function(providerId = '') {
    const resolvedId = String(
        providerId
        || this.settingsState.visualManagerProviderId
        || 'comfyui-image-generation',
    );
    return (this.settingsState.visualManagerProviders || [])
        .find((provider) => provider.provider_id === resolvedId) || null;
};

IndexTTSApp.prototype.getVisualManagerSelection = function() {
    return {
        provider_id: document.getElementById('visual-manager-provider')?.value
            || this.settingsState.visualManagerProviderId
            || 'comfyui-image-generation',
        base_url: String(
            document.getElementById('visual-manager-base-url')?.value
            || this.settingsState.visualManagerBaseUrl
            || 'http://127.0.0.1:8188',
        ).trim(),
        model: document.getElementById('visual-manager-model')?.value
            || this.settingsState.visualManagerModel
            || 'z-image-turbo',
    };
};

IndexTTSApp.prototype.selectVisualManagerProvider = function(providerId) {
    const provider = this.getVisualManagerProvider(providerId);
    if (!provider) return;
    this.settingsState.visualManagerProviderId = provider.provider_id;
    this.settingsState.visualManagerModel = provider.model || 'z-image-turbo';
    this.settingsState.visualManagerModels = [];
    this.settingsState.visualManagerProviderStatus = null;
    this.settingsState.visualManagerStatus = 'Test this local provider before assigning it to the project.';
    this.settingsState.visualManagerError = '';
    this.renderVisualManager?.();
};

IndexTTSApp.prototype.getVisualManagerProfile = function(modelId = '') {
    const provider = this.getVisualManagerProvider();
    const resolvedId = String(modelId || this.settingsState.visualManagerModel || provider?.model || 'z-image-turbo');
    return (provider?.profiles || []).find((profile) => profile.id === resolvedId) || null;
};

IndexTTSApp.prototype.renderVisualManager = function() {
    const providers = this.settingsState.visualManagerProviders || [];
    const selected = this.getVisualManagerProvider();
    const projectSelection = this.getImageGenerationProjectSelection?.();
    const providerStatus = this.settingsState.visualManagerProviderStatus || {};
    const activeModelId = this.settingsState.visualManagerModel || selected?.model || 'z-image-turbo';
    const profile = (this.settingsState.visualManagerModels || [])
        .find((item) => item.id === activeModelId) || null;
    const profileDescriptor = this.getVisualManagerProfile?.(activeModelId) || {};
    const loading = Boolean(this.settingsState.visualManagerLoading);
    const list = document.getElementById('visual-manager-list');
    const count = document.getElementById('visual-provider-count');
    const title = document.getElementById('visual-manager-title');
    const purpose = document.getElementById('visual-provider-purpose');
    const badges = document.getElementById('visual-provider-badges');
    const notice = document.getElementById('visual-provider-notice');
    const status = document.getElementById('visual-manager-status');
    const files = document.getElementById('visual-manager-files');
    const project = document.getElementById('visual-project-selection');
    const testButton = document.getElementById('visual-manager-test-btn');
    const useButton = document.getElementById('visual-manager-use-btn');
    const resetButton = document.getElementById('visual-manager-reset-btn');
    const providerSelect = document.getElementById('visual-manager-provider');
    const baseUrlInput = document.getElementById('visual-manager-base-url');
    const modelInput = document.getElementById('visual-manager-model');

    if (count) count.textContent = String(providers.length);
    if (providerSelect) providerSelect.value = selected?.provider_id || 'comfyui-image-generation';
    if (baseUrlInput && document.activeElement !== baseUrlInput) {
        baseUrlInput.value = projectSelection?.base_url
            || this.settingsState.visualManagerBaseUrl
            || selected?.base_url
            || 'http://127.0.0.1:8188';
    }
    if (modelInput) {
        const profiles = selected?.profiles || [];
        if (profiles.length) {
            modelInput.replaceChildren(...profiles.map((item) => {
                const option = document.createElement('option');
                option.value = item.id;
                option.textContent = item.label || item.id;
                return option;
            }));
        }
        modelInput.value = activeModelId;
    }
    if (title) title.textContent = selected?.label || 'ComfyUI Image Generation';
    if (purpose) purpose.textContent = selected?.purpose || 'Generate local still images through a reviewed workflow profile.';
    if (notice) {
        notice.textContent = selected?.notice || '';
        notice.hidden = !selected?.notice;
        notice.dataset.status = selected?.commercial_status || 'unknown';
    }
    if (badges) {
        badges.replaceChildren();
        [
            [profileDescriptor.label || selected?.model_label || 'Reviewed profile', 'neutral'],
            [profileDescriptor.model_license || selected?.model_license || 'Licence unknown', profileDescriptor.commercial_status || selected?.commercial_status || 'unknown'],
            ['Experimental adapter', 'experimental'],
        ].forEach(([label, badgeStatus]) => {
            const badge = document.createElement('span');
            badge.className = 'model-manager-detail-badge';
            badge.dataset.status = badgeStatus;
            badge.textContent = label;
            badges.appendChild(badge);
        });
    }
    if (status) {
        status.textContent = loading
            ? 'Checking the local visual provider...'
            : this.settingsState.visualManagerError
                || this.settingsState.visualManagerStatus
                || `Test ComfyUI to verify the reviewed ${profileDescriptor.label || 'visual'} workflow.`;
        status.dataset.status = this.settingsState.visualManagerError
            ? 'error'
            : providerStatus.profile_ready
                ? 'success'
                : providerStatus.available
                    ? 'warning'
                    : 'info';
    }
    if (testButton) testButton.disabled = loading || !selected;
    if (useButton) useButton.disabled = loading || providerStatus.profile_ready !== true;
    if (resetButton) resetButton.hidden = !projectSelection;

    if (project) {
        project.replaceChildren();
        const copy = document.createElement('div');
        copy.className = 'script-ai-project-selection-copy';
        const projectTitle = document.createElement('strong');
        projectTitle.textContent = projectSelection ? 'Current project visual engine' : 'No visual engine assigned';
        const detail = document.createElement('span');
        detail.textContent = projectSelection
            ? `${projectSelection.model === 'qwen-image-edit-2511' ? 'Qwen Image Edit 2511' : 'Z-Image-Turbo'} through ${projectSelection.base_url}`
            : 'Test the local workflow, then assign it when this project needs artwork.';
        copy.append(projectTitle, detail);
        project.appendChild(copy);
    }

    if (list) {
        list.replaceChildren();
        providers.forEach((provider) => {
            const row = document.createElement('button');
            row.type = 'button';
            row.className = 'voice-designer-provider-option';
            row.dataset.visualProvider = provider.provider_id;
            const isSelected = selected?.provider_id === provider.provider_id;
            row.classList.toggle('is-selected', isSelected);
            row.setAttribute('aria-pressed', String(isSelected));
            const titleLine = document.createElement('span');
            titleLine.className = 'voice-designer-provider-option-title';
            const rowTitle = document.createElement('strong');
            rowTitle.textContent = provider.label || provider.provider_id;
            const rowBadge = document.createElement('span');
            rowBadge.className = 'script-ai-model-state';
            const isProjectProvider = projectSelection?.provider_id === provider.provider_id;
            const isCheckedProvider = isSelected && Object.keys(providerStatus).length > 0;
            rowBadge.dataset.state = isProjectProvider
                ? 'selected'
                : providerStatus.profile_ready && isCheckedProvider
                    ? 'loaded'
                    : providerStatus.available && isCheckedProvider
                        ? 'unavailable'
                        : 'available';
            rowBadge.textContent = isProjectProvider
                ? 'Project provider'
                : providerStatus.profile_ready && isCheckedProvider
                    ? 'Ready'
                    : providerStatus.available && isCheckedProvider
                        ? 'Files missing'
                        : 'Connect local';
            titleLine.append(rowTitle, rowBadge);
            const meta = document.createElement('span');
            meta.className = 'voice-designer-provider-option-meta';
            meta.textContent = `${provider.profiles?.length || 1} reviewed workflow profile${provider.profiles?.length === 1 ? '' : 's'}`;
            row.append(titleLine, meta);
            list.appendChild(row);
        });
    }

    if (files) {
        files.replaceChildren();
        const required = profile?.required_files || {};
        const missing = new Set(profile?.missing_files || []);
        Object.entries(required).forEach(([folder, filename]) => {
            const row = document.createElement('div');
            row.className = 'model-pack-row';
            const copy = document.createElement('div');
            copy.className = 'model-pack-copy';
            const titleLine = document.createElement('div');
            titleLine.className = 'model-pack-title-line';
            const fileTitle = document.createElement('strong');
            fileTitle.textContent = filename;
            const state = document.createElement('span');
            const checked = Boolean(profile);
            const isMissing = checked && missing.has(filename);
            state.className = `model-pack-state model-pack-state-${!checked ? 'missing' : isMissing ? 'partial' : 'installed'}`;
            state.textContent = !checked ? 'Not checked' : isMissing ? 'Missing' : 'Ready';
            titleLine.append(fileTitle, state);
            const location = document.createElement('span');
            location.className = 'model-pack-description';
            location.textContent = `ComfyUI models/${folder}`;
            copy.append(titleLine, location);
            row.appendChild(copy);
            files.appendChild(row);
        });
    }
};

IndexTTSApp.prototype.refreshVisualManager = async function(options = {}) {
    this.settingsState.visualManagerLoading = true;
    this.settingsState.visualManagerError = '';
    this.renderVisualManager?.();
    try {
        const details = await this.fetchVisualProviders?.({
            suppressErrorNotification: options.notify !== true,
            suppressErrorLog: options.notify !== true,
        });
        this.settingsState.visualManagerProviders = details?.providers || [];
        const projectSelection = this.getImageGenerationProjectSelection?.();
        if (projectSelection) {
            this.settingsState.visualManagerProviderId = projectSelection.provider_id;
            this.settingsState.visualManagerBaseUrl = projectSelection.base_url;
            this.settingsState.visualManagerModel = projectSelection.model;
        }
        this.settingsState.visualManagerStatus = 'Visual providers loaded. Test ComfyUI when you are ready to use artwork.';
        return details;
    } catch (error) {
        this.settingsState.visualManagerProviders = [];
        this.settingsState.visualManagerError = error.message || 'Could not load visual providers.';
        throw error;
    } finally {
        this.settingsState.visualManagerLoading = false;
        this.renderVisualManager?.();
    }
};

IndexTTSApp.prototype.checkVisualManagerModels = async function(options = {}) {
    const selection = this.getVisualManagerSelection();
    this.settingsState.visualManagerBaseUrl = selection.base_url;
    this.settingsState.visualManagerLoading = true;
    this.settingsState.visualManagerError = '';
    this.renderVisualManager?.();
    try {
        const details = await this.fetchVisualModels?.(selection, {
            suppressErrorNotification: true,
            suppressErrorLog: true,
        });
        this.settingsState.visualManagerModels = details?.models || [];
        const profile = this.settingsState.visualManagerModels
            .find((item) => item.id === selection.model) || {};
        const label = profile.label || this.getVisualManagerProfile?.(selection.model)?.label || 'selected visual';
        this.settingsState.visualManagerStatus = profile.available
            ? `All reviewed ${label} workflow files are present.`
            : `${profile.missing_files?.length || 0} workflow files are missing in ComfyUI.`;
        return details;
    } catch (error) {
        this.settingsState.visualManagerModels = [];
        this.settingsState.visualManagerError = error.message || 'Could not inspect ComfyUI workflow files.';
        if (options.notify === true) {
            this.showNotification?.(
                'Visual engine unavailable',
                this.settingsState.visualManagerError,
                'warning',
            );
        }
        throw error;
    } finally {
        this.settingsState.visualManagerLoading = false;
        this.renderVisualManager?.();
    }
};

IndexTTSApp.prototype.testVisualManagerProvider = async function() {
    const selection = this.getVisualManagerSelection();
    this.settingsState.visualManagerBaseUrl = selection.base_url;
    this.settingsState.visualManagerLoading = true;
    this.settingsState.visualManagerError = '';
    this.renderVisualManager?.();
    try {
        const providerStatus = await this.testVisualProvider?.(selection, {
            suppressErrorNotification: true,
            suppressErrorLog: true,
        });
        this.settingsState.visualManagerProviderStatus = providerStatus;
        const details = await this.fetchVisualModels?.(selection, { suppressErrorNotification: true });
        this.settingsState.visualManagerModels = details?.models || [];
        this.settingsState.visualManagerStatus = providerStatus.message || 'ComfyUI is ready.';
        this.showNotification?.(
            providerStatus.profile_ready ? 'Visual engine ready' : 'Visual files are incomplete',
            this.settingsState.visualManagerStatus,
            providerStatus.profile_ready ? 'success' : 'warning',
        );
        return providerStatus;
    } catch (error) {
        this.settingsState.visualManagerProviderStatus = null;
        this.settingsState.visualManagerError = error.message || 'Visual provider test failed.';
        this.showNotification?.(
            'Visual engine unavailable',
            this.settingsState.visualManagerError,
            'warning',
        );
        throw error;
    } finally {
        this.settingsState.visualManagerLoading = false;
        this.renderVisualManager?.();
    }
};

IndexTTSApp.prototype.useVisualManagerForProject = function() {
    if (this.settingsState.visualManagerProviderStatus?.profile_ready !== true) {
        throw new Error('Test ComfyUI and resolve every missing workflow file before assigning it.');
    }
    return this.setProjectImageGenerationSelection(this.getVisualManagerSelection());
};

IndexTTSApp.prototype.getDialogueManagerProvider = function(providerId = '') {
    const resolvedId = String(providerId || this.settingsState.dialogueManagerProviderId || 'indextts2');
    return (this.settingsState.dialogueManagerProviders || [])
        .find((provider) => provider.provider_id === resolvedId) || null;
};

IndexTTSApp.prototype.getDialogueManagerSelection = function() {
    const providerId = document.getElementById('dialogue-manager-provider')?.value
        || this.settingsState.dialogueManagerProviderId
        || 'indextts2';
    const provider = this.getDialogueManagerProvider(providerId) || {};
    if (providerId === 'indextts2') {
        return { provider_id: 'indextts2', base_url: '', model: 'IndexTeam/IndexTTS-2' };
    }
    if (providerId !== 'compatible-local') {
        return {
            provider_id: providerId,
            base_url: '',
            model: String(provider.model_id || '').trim(),
        };
    }
    return {
        provider_id: 'compatible-local',
        base_url: String(
            document.getElementById('dialogue-manager-base-url')?.value
            || this.settingsState.dialogueManagerBaseUrl
            || '',
        ).trim(),
        model: String(
            document.getElementById('dialogue-manager-model')?.value
            || this.settingsState.dialogueManagerModel
            || '',
        ).trim(),
    };
};

IndexTTSApp.prototype.selectDialogueManagerProvider = function(providerId) {
    const provider = this.getDialogueManagerProvider(providerId);
    if (!provider) return;
    this.settingsState.dialogueManagerProviderId = provider.provider_id;
    const select = document.getElementById('dialogue-manager-provider');
    if (select) select.value = provider.provider_id;
    const projectSelection = this.getDialogueEngineProjectSelection?.();
    if (projectSelection?.provider_id === provider.provider_id) {
        this.settingsState.dialogueManagerBaseUrl = projectSelection.base_url || this.settingsState.dialogueManagerBaseUrl;
        this.settingsState.dialogueManagerModel = projectSelection.model || '';
        const baseUrlInput = document.getElementById('dialogue-manager-base-url');
        const modelInput = document.getElementById('dialogue-manager-model');
        if (baseUrlInput && projectSelection.base_url) baseUrlInput.value = projectSelection.base_url;
        if (modelInput) modelInput.value = projectSelection.model || '';
    }
    this.settingsState.dialogueManagerStatus = provider.provider_id === 'compatible-local'
        ? 'Enter the local service URL and model, then test its protocol and capabilities.'
        : `${provider.label || 'This engine'} is managed by Draft to Take and loads only when selected.`;
    this.settingsState.dialogueManagerError = '';
    this.renderDialogueEngineManager?.();
};

IndexTTSApp.prototype.populateDialogueManagerProviders = function() {
    const select = document.getElementById('dialogue-manager-provider');
    if (!select) return;
    const providers = this.settingsState.dialogueManagerProviders || [];
    const projectProviderId = this.getDialogueEngineProjectSelection?.()?.provider_id || '';
    const current = projectProviderId || this.settingsState.dialogueManagerProviderId || 'indextts2';
    select.replaceChildren();
    providers.forEach((provider) => {
        const option = document.createElement('option');
        option.value = provider.provider_id;
        option.textContent = provider.label || provider.provider_id;
        select.appendChild(option);
    });
    select.value = providers.some((provider) => provider.provider_id === current) ? current : 'indextts2';
    this.settingsState.dialogueManagerProviderId = select.value || 'indextts2';
};

IndexTTSApp.prototype.getDialogueManagerRuntimeStatus = function(provider = null) {
    const resolved = provider || this.getDialogueManagerProvider?.();
    if (!resolved) return {};
    return resolved.runtime_status
        || this.settingsState.dialogueManagerProviderStatuses?.[resolved.provider_id]
        || {};
};

IndexTTSApp.prototype.getDialogueManagerLifecycleView = function(provider = null) {
    const resolved = provider || this.getDialogueManagerProvider?.();
    if (!resolved) {
        return {
            state: 'unavailable', label: 'Unavailable', tone: 'error', detail: 'Choose a dialogue engine.',
            canDownload: false, canCancelDownload: false, canLoad: false, canUnload: false,
            canTest: false, canUse: false, isActive: false,
        };
    }
    const runtime = this.getDialogueManagerRuntimeStatus(resolved);
    const lifecycle = Array.isArray(resolved.lifecycle) ? resolved.lifecycle : [];
    const download = runtime.download || {};
    const load = runtime.load || {};
    const downloadState = String(download.status || '').toLowerCase();
    const loadState = String(load.status || '').toLowerCase();
    const modelLoaded = Boolean(runtime.model_loaded || loadState === 'loaded');
    const modelCached = resolved.provider_id === 'indextts2'
        ? true
        : Boolean(runtime.model_cached || modelLoaded);
    const percent = Math.max(0, Math.min(100, Number(download.percent) || 0));
    let state = 'installed';
    let label = modelLoaded ? 'Loaded' : 'Installed';
    let tone = modelLoaded ? 'success' : 'neutral';
    let detail = runtime.detail || (modelLoaded
        ? `${resolved.label} is loaded and ready to generate.`
        : `${resolved.label} is installed and will load when requested.`);

    if (resolved.user_managed) {
        state = 'user-managed';
        label = 'Connect local';
        tone = 'neutral';
        detail = runtime.detail || 'This engine is managed by the local service you connect.';
    } else if (downloadState === 'downloading' || downloadState === 'cancelling') {
        state = downloadState;
        label = downloadState === 'cancelling' ? 'Cancelling' : `${Math.round(percent)}% downloaded`;
        tone = 'progress';
        detail = download.detail || (downloadState === 'cancelling'
            ? 'Cancelling after the current model file finishes.'
            : 'Downloading model files in the background.');
    } else if (loadState === 'loading') {
        state = 'loading';
        label = 'Loading';
        tone = 'progress';
        detail = load.detail || `Loading ${resolved.label} into accelerator memory.`;
    } else if (modelLoaded) {
        state = 'loaded';
        label = 'Loaded';
        tone = 'success';
    } else if (runtime.available === false) {
        state = 'unavailable';
        label = 'Worker unavailable';
        tone = 'error';
        detail = runtime.detail || runtime.message
            || `${resolved.label} is not running. Start Draft to Take with this optional engine enabled.`;
    } else if (downloadState === 'error') {
        state = 'download-error';
        label = 'Download failed';
        tone = 'error';
        detail = download.detail || 'The model download failed. Check storage and network access, then retry.';
    } else if (lifecycle.includes('download') && !modelCached) {
        state = 'not-installed';
        label = 'Not installed';
        tone = 'warning';
        detail = download.detail || `${resolved.label} needs its model files before it can generate dialogue.`;
    }

    const supportsDownload = lifecycle.includes('download');
    const supportsLoad = lifecycle.includes('load') || lifecycle.includes('load_on_demand');
    const supportsUnload = lifecycle.includes('unload');
    const isBusy = ['downloading', 'cancelling', 'loading'].includes(state);
    const selectedProviderId = document.getElementById('dialogue-manager-provider')?.value
        || this.settingsState.dialogueManagerProviderId
        || '';
    const userManagedSelection = resolved.user_managed && selectedProviderId === resolved.provider_id
        ? this.normalizeDialogueEngineSelection?.(this.getDialogueManagerSelection?.())
        : null;
    return {
        state,
        label,
        tone,
        detail,
        percent,
        isActive: isBusy,
        canDownload: supportsDownload && !modelCached && !isBusy && runtime.available !== false,
        canCancelDownload: (state === 'downloading' || state === 'cancelling') && download.cancellable !== false,
        canLoad: supportsLoad && modelCached && !modelLoaded && !isBusy && runtime.available !== false,
        canUnload: supportsUnload && modelLoaded && !isBusy,
        canTest: !isBusy && (resolved.user_managed || runtime.available !== false),
        canUse: !isBusy && (resolved.user_managed
            ? Boolean(userManagedSelection)
            : Boolean(resolved.selectable) && modelCached),
        runtime,
    };
};

IndexTTSApp.prototype.clearDialogueEngineLifecyclePoll = function() {
    if (this.settingsState.dialogueManagerPollTimer) {
        window.clearTimeout(this.settingsState.dialogueManagerPollTimer);
        this.settingsState.dialogueManagerPollTimer = null;
    }
};

IndexTTSApp.prototype.scheduleDialogueEngineLifecyclePoll = function() {
    this.clearDialogueEngineLifecyclePoll?.();
    if (!document.getElementById('dialogue-manager-list')) return;
    const active = (this.settingsState.dialogueManagerProviders || [])
        .some((provider) => this.getDialogueManagerLifecycleView(provider).isActive);
    if (!active) return;
    this.settingsState.dialogueManagerPollTimer = window.setTimeout(() => {
        this.settingsState.dialogueManagerPollTimer = null;
        this.refreshDialogueEngineManager?.({ background: true }).catch((error) => {
            console.error('Failed to refresh dialogue engine progress:', error);
        });
    }, 1500);
};

IndexTTSApp.prototype.renderDialogueEngineManager = function() {
    const providers = this.settingsState.dialogueManagerProviders || [];
    const selected = this.getDialogueManagerProvider();
    const projectSelection = this.getDialogueEngineProjectSelection?.();
    const effective = this.getEffectiveDialogueEngineSelection?.() || { provider_id: 'indextts2' };
    const loading = Boolean(this.settingsState.dialogueManagerLoading);
    const lifecycleAction = String(this.settingsState.dialogueManagerLifecycleAction || '');
    const lifecycleView = this.getDialogueManagerLifecycleView(selected);
    const compatibleFields = document.getElementById('dialogue-compatible-fields');
    const status = document.getElementById('dialogue-manager-status');
    const list = document.getElementById('dialogue-manager-list');
    const count = document.getElementById('dialogue-provider-count');
    const downloadButton = document.getElementById('dialogue-manager-download-btn');
    const cancelDownloadButton = document.getElementById('dialogue-manager-cancel-download-btn');
    const loadButton = document.getElementById('dialogue-manager-load-btn');
    const unloadButton = document.getElementById('dialogue-manager-unload-btn');
    const testButton = document.getElementById('dialogue-manager-test-btn');
    const useButton = document.getElementById('dialogue-manager-use-btn');
    const resetButton = document.getElementById('dialogue-manager-reset-btn');
    if (compatibleFields) compatibleFields.hidden = selected?.provider_id !== 'compatible-local';
    if (count) count.textContent = String(providers.length);
    const setLifecycleButton = (button, visible, action, idleLabel, busyLabel, idleIcon) => {
        if (!button) return;
        button.hidden = !visible;
        button.disabled = loading || Boolean(lifecycleAction);
        const label = lifecycleAction === action ? busyLabel : idleLabel;
        const icon = document.createElement('i');
        icon.className = lifecycleAction === action ? 'fas fa-circle-notch fa-spin' : idleIcon;
        button.replaceChildren(icon, document.createTextNode(` ${label}`));
    };
    setLifecycleButton(downloadButton, lifecycleView.canDownload, 'download', 'Download Engine', 'Starting Download...', 'fas fa-download');
    setLifecycleButton(cancelDownloadButton, lifecycleView.canCancelDownload, 'cancel_download', 'Cancel Download', 'Cancelling...', 'fas fa-circle-stop');
    setLifecycleButton(loadButton, lifecycleView.canLoad, 'load', 'Load Engine', 'Starting Load...', 'fas fa-bolt');
    setLifecycleButton(unloadButton, lifecycleView.canUnload, 'unload', 'Unload Engine', 'Unloading...', 'fas fa-eject');
    if (testButton) testButton.disabled = loading || Boolean(lifecycleAction) || !lifecycleView.canTest;
    if (useButton) useButton.disabled = loading || Boolean(lifecycleAction) || !lifecycleView.canUse;
    if (resetButton) resetButton.hidden = !projectSelection;
    if (status) {
        status.textContent = loading
            ? 'Checking production dialogue engines...'
            : (this.settingsState.dialogueManagerError
                || this.settingsState.dialogueManagerStatus
                || lifecycleView.detail
                || 'Choose and test the engine that will render project dialogue.');
        status.dataset.status = this.settingsState.dialogueManagerError ? 'error' : lifecycleView.tone;
    }

    const selectionPanel = document.getElementById('dialogue-project-selection');
    if (selectionPanel) {
        selectionPanel.replaceChildren();
        const copy = document.createElement('div');
        copy.className = 'script-ai-project-selection-copy';
        const title = document.createElement('strong');
        title.textContent = projectSelection ? 'Current project dialogue engine' : 'Managed default dialogue engine';
        const detail = document.createElement('span');
        const effectiveProvider = providers.find((provider) => provider.provider_id === effective.provider_id);
        detail.textContent = `${effectiveProvider?.label || 'IndexTTS2'}: ${effective.model || 'managed model'}`;
        copy.append(title, detail);
        selectionPanel.appendChild(copy);
    }

    const title = document.getElementById('dialogue-manager-title');
    const purpose = document.getElementById('dialogue-provider-purpose');
    const notice = document.getElementById('dialogue-provider-notice');
    const badges = document.getElementById('dialogue-provider-badges');
    if (title) title.textContent = selected?.label || 'Choose a dialogue engine';
    if (purpose) purpose.textContent = selected?.purpose || 'Select an engine to inspect its capabilities.';
    if (notice) {
        notice.textContent = selected?.notice || '';
        notice.dataset.status = selected?.commercial_status || 'unknown';
        notice.hidden = !selected?.notice;
    }
    if (badges) {
        badges.replaceChildren();
        if (selected) {
            const licence = document.createElement('span');
            licence.className = 'model-manager-detail-badge';
            licence.dataset.status = selected.commercial_status || 'unknown';
            licence.textContent = selected.license_label || 'Licence unverified';
            const model = document.createElement('span');
            model.className = 'model-manager-detail-badge';
            model.dataset.status = 'neutral';
            model.textContent = selected.model_id || 'Choose a local model';
            const lifecycleBadge = document.createElement('span');
            lifecycleBadge.className = 'model-manager-detail-badge';
            lifecycleBadge.dataset.status = lifecycleView.tone;
            lifecycleBadge.textContent = lifecycleView.label;
            badges.append(licence, model, lifecycleBadge);
            if (Number(selected.estimated_download_size_bytes) > 0) {
                const size = document.createElement('span');
                size.className = 'model-manager-detail-badge';
                size.dataset.status = 'neutral';
                size.textContent = `${this.formatModelPackBytes?.(selected.estimated_download_size_bytes) || 'Model download'} download`;
                badges.appendChild(size);
            }
            if (selected.storage_location) {
                const storage = document.createElement('span');
                storage.className = 'model-manager-detail-badge';
                storage.dataset.status = 'neutral';
                storage.textContent = `Stored in ${selected.storage_location}`;
                badges.appendChild(storage);
            }
        }
    }

    if (!list) return;
    list.replaceChildren();
    providers.forEach((provider) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'voice-designer-provider-option';
        row.dataset.dialogueProvider = provider.provider_id;
        const isSelected = selected?.provider_id === provider.provider_id;
        const isProjectProvider = effective.provider_id === provider.provider_id;
        const providerLifecycle = this.getDialogueManagerLifecycleView(provider);
        row.classList.toggle('is-selected', isSelected);
        row.setAttribute('aria-pressed', String(isSelected));
        const titleLine = document.createElement('span');
        titleLine.className = 'voice-designer-provider-option-title';
        const providerTitle = document.createElement('strong');
        providerTitle.textContent = provider.label || provider.provider_id;
        const badge = document.createElement('span');
        badge.className = 'script-ai-model-state';
        badge.dataset.state = isProjectProvider ? 'selected' : providerLifecycle.state;
        badge.textContent = isProjectProvider ? `Project · ${providerLifecycle.label}` : providerLifecycle.label;
        titleLine.append(providerTitle, badge);
        const meta = document.createElement('span');
        meta.className = 'voice-designer-provider-option-meta';
        meta.textContent = provider.model_id || 'User-managed model';
        row.append(titleLine, meta);
        list.appendChild(row);
    });
};

IndexTTSApp.prototype.refreshDialogueEngineManager = async function(options = {}) {
    const background = options.background === true;
    if (!background) this.settingsState.dialogueManagerLoading = true;
    this.settingsState.dialogueManagerError = '';
    this.renderDialogueEngineManager();
    try {
        const details = await this.fetchDialogueProviders?.({ suppressErrorNotification: options.notify !== true });
        const previousStatuses = this.settingsState.dialogueManagerProviderStatuses || {};
        this.settingsState.dialogueManagerProviders = (details?.providers || []).map((provider) => {
            const incoming = provider.runtime_status || {};
            const previous = previousStatuses[provider.provider_id] || {};
            const previousLoad = previous.load || {};
            const startedAt = Number(previousLoad.started_at || previousLoad.accepted_at || 0);
            const loadAgeSeconds = startedAt > 0 ? (Date.now() / 1000) - startedAt : 0;
            const preservePendingLoad = previousLoad.status === 'loading'
                && incoming.available === false
                && (startedAt <= 0 || loadAgeSeconds < 15 * 60);
            if (!preservePendingLoad) return provider;
            return {
                ...provider,
                runtime_status: {
                    ...previous,
                    available: true,
                    detail: previousLoad.detail || `Loading ${provider.label || 'dialogue engine'} into accelerator memory.`,
                    transient_status_error: incoming.detail || incoming.message || 'Status unavailable while loading.',
                },
            };
        });
        this.settingsState.dialogueManagerProviderStatuses = Object.fromEntries(
            this.settingsState.dialogueManagerProviders.map((provider) => [
                provider.provider_id,
                { ...(provider.runtime_status || {}) },
            ]),
        );
        this.populateDialogueManagerProviders();
        this.settingsState.dialogueManagerStatus = '';
        return details;
    } catch (error) {
        this.settingsState.dialogueManagerProviders = [];
        this.settingsState.dialogueManagerError = error.message || 'Could not load production dialogue engines.';
        throw error;
    } finally {
        if (!background) this.settingsState.dialogueManagerLoading = false;
        this.renderDialogueEngineManager();
        this.scheduleDialogueEngineLifecyclePoll?.();
    }
};

IndexTTSApp.prototype.runDialogueEngineLifecycleAction = async function(action) {
    const selection = this.getDialogueManagerSelection();
    const provider = this.getDialogueManagerProvider(selection.provider_id);
    if (!provider || provider.user_managed) {
        throw new Error('This engine manages its own model lifecycle. Use its local service controls.');
    }
    this.settingsState.dialogueManagerLifecycleAction = action;
    this.settingsState.dialogueManagerError = '';
    this.settingsState.dialogueManagerStatus = '';
    this.renderDialogueEngineManager?.();
    try {
        const details = await this.manageDialogueProviderLifecycle?.(selection, action);
        const runtimeStatus = details?.status || {};
        const previousStatus = provider.runtime_status
            || this.settingsState.dialogueManagerProviderStatuses?.[provider.provider_id]
            || {};
        const mergedStatus = {
            ...previousStatus,
            ...runtimeStatus,
            download: {
                ...(previousStatus.download || {}),
                ...(runtimeStatus.download || {}),
            },
            load: {
                ...(previousStatus.load || {}),
                ...(runtimeStatus.load || {}),
            },
        };
        if (mergedStatus.load.status === 'loading' && !mergedStatus.load.started_at) {
            mergedStatus.load.accepted_at = Date.now() / 1000;
        }
        if (action === 'unload') {
            mergedStatus.model_loaded = false;
            mergedStatus.load = {
                status: 'idle',
                detail: 'Engine is not loaded in accelerator memory.',
            };
        }
        provider.runtime_status = mergedStatus;
        this.settingsState.dialogueManagerProviderStatuses ||= {};
        this.settingsState.dialogueManagerProviderStatuses[provider.provider_id] = { ...mergedStatus };
        const messages = {
            download: 'Model download started. You can leave Model Manager while it continues.',
            cancel_download: 'Download cancellation requested. The current file will finish safely.',
            load: 'Engine load started. Draft to Take will show when it is ready.',
            unload: 'Engine unloaded from accelerator memory. Downloaded files were kept.',
        };
        this.settingsState.dialogueManagerStatus = messages[action] || 'Engine lifecycle action accepted.';
        this.showNotification?.('Dialogue engine updated', this.settingsState.dialogueManagerStatus, 'success');
        return details;
    } catch (error) {
        this.settingsState.dialogueManagerError = error.message || 'Dialogue engine lifecycle action failed.';
        throw error;
    } finally {
        this.settingsState.dialogueManagerLifecycleAction = '';
        this.renderDialogueEngineManager?.();
        this.scheduleDialogueEngineLifecyclePoll?.();
    }
};

IndexTTSApp.prototype.testDialogueEngineManager = async function() {
    const selection = this.getDialogueManagerSelection();
    this.settingsState.dialogueManagerLoading = true;
    this.settingsState.dialogueManagerError = '';
    this.renderDialogueEngineManager();
    try {
        const status = await this.testDialogueProvider?.(selection);
        if (status?.available === false) {
            throw new Error(status?.message || status?.detail || 'The selected dialogue engine is not available.');
        }
        this.settingsState.dialogueManagerProviderStatuses ||= {};
        this.settingsState.dialogueManagerProviderStatuses[selection.provider_id] = { ...status };
        const capabilities = Array.isArray(status?.capabilities) ? status.capabilities.length : 0;
        this.settingsState.dialogueManagerStatus = `${this.getDialogueManagerProvider()?.label || selection.provider_id} is ready with ${capabilities} declared capabilities.`;
        this.showNotification?.('Dialogue engine ready', this.settingsState.dialogueManagerStatus, 'success');
        return status;
    } catch (error) {
        this.settingsState.dialogueManagerProviderStatuses ||= {};
        this.settingsState.dialogueManagerProviderStatuses[selection.provider_id] = {
            available: false,
            message: error.message || 'Dialogue engine test failed.',
        };
        this.settingsState.dialogueManagerError = error.message || 'Dialogue engine test failed.';
        throw error;
    } finally {
        this.settingsState.dialogueManagerLoading = false;
        this.renderDialogueEngineManager();
    }
};

IndexTTSApp.prototype.useDialogueEngineManagerForProject = function() {
    return this.setProjectDialogueEngineSelection(this.getDialogueManagerSelection());
};

IndexTTSApp.prototype.formatModelPackBytes = function(bytes = 0) {
    const value = Number(bytes) || 0;
    if (value <= 0) return '';
    const gib = value / (1024 ** 3);
    return `${gib >= 10 ? gib.toFixed(1) : gib.toFixed(2)} GB`;
};

IndexTTSApp.prototype.getModelPackStateLabel = function(state = '') {
    const labels = {
        installed: 'Ready',
        missing: 'Not installed',
        partial: 'Needs repair',
        error: 'Check failed',
    };
    return labels[state] || 'Unknown';
};

IndexTTSApp.prototype.renderModelPackManager = function() {
    const snapshot = this.settingsState.modelPackSnapshot || {};
    const job = this.settingsState.modelPackJob || snapshot.active_job || null;
    const status = document.getElementById('model-manager-status');
    const list = document.getElementById('model-manager-pack-list');
    const installFullButton = document.getElementById('model-manager-install-full-btn');
    const cancelButton = document.getElementById('model-manager-cancel-btn');
    const jobPanel = document.getElementById('model-manager-job-panel');
    const jobStage = document.getElementById('model-manager-job-stage');
    const jobLog = document.getElementById('model-manager-job-log');
    const progressTrack = document.getElementById('model-manager-progress');
    const progressBar = document.getElementById('model-manager-progress-bar');
    const progressDetail = document.getElementById('model-manager-progress-detail');
    const isBusy = Boolean(job && !MODEL_PACK_TERMINAL_STATES.has(job.state));
    const progress = job?.progress || null;

    if (status) {
        status.textContent = this.settingsState.modelPackStatusLoading
            ? 'Checking installed model packs...'
            : (snapshot.message || 'Model-pack status has not been checked yet.');
    }
    if (installFullButton) {
        installFullButton.disabled = !snapshot.available || isBusy;
    }
    if (cancelButton) {
        cancelButton.hidden = !isBusy;
        cancelButton.disabled = job?.state === 'cancelling';
    }
    if (jobPanel) {
        jobPanel.hidden = !job;
    }
    if (jobStage) {
        jobStage.textContent = job?.stage || '';
    }
    if (jobLog) {
        jobLog.textContent = Array.isArray(job?.log) ? job.log.slice(-12).join('\n') : '';
        jobLog.hidden = !jobLog.textContent;
    }
    if (progressTrack && progressBar) {
        const percent = Math.max(0, Math.min(100, Number(progress?.percent) || 0));
        progressTrack.hidden = !progress;
        progressBar.style.width = `${percent}%`;
        progressTrack.setAttribute('aria-valuenow', String(percent));
    }
    if (progressDetail) {
        const size = this.formatModelPackBytes(progress?.download_size_bytes);
        const count = progress?.total ? `${progress.completed || 0} of ${progress.total} packs complete` : '';
        progressDetail.textContent = [count, size ? `${size} pinned download for this pack` : '']
            .filter(Boolean)
            .join(' - ');
    }

    if (!list) {
        return;
    }
    list.replaceChildren();
    const packs = Array.isArray(snapshot.packs) ? snapshot.packs : [];
    if (!snapshot.available) {
        return;
    }
    packs.forEach((pack) => {
        const row = document.createElement('div');
        row.className = 'model-pack-row';

        const body = document.createElement('div');
        body.className = 'model-pack-copy';
        const titleLine = document.createElement('div');
        titleLine.className = 'model-pack-title-line';
        const title = document.createElement('strong');
        title.textContent = pack.label || pack.id;
        const badge = document.createElement('span');
        badge.className = `model-pack-state model-pack-state-${pack.state || 'unknown'}`;
        badge.textContent = this.getModelPackStateLabel(pack.state);
        titleLine.append(title, badge);

        const description = document.createElement('span');
        description.className = 'model-pack-description';
        description.textContent = pack.description || '';
        body.append(titleLine, description);
        if (pack.license_note) {
            const license = document.createElement('span');
            license.className = 'model-pack-license-note';
            license.textContent = pack.license_note;
            body.appendChild(license);
        }
        if (pack.model_policy) {
            const commercial = document.createElement('span');
            commercial.className = 'model-pack-license-note';
            const status = pack.model_policy.commercial_status || 'unknown';
            commercial.textContent = status === 'allowed'
                ? `Recorded licence: ${pack.model_policy.license || 'reviewed'}; this managed pack has passed Draft to Take's distribution review.`
                : status === 'noncommercial'
                    ? 'Recorded licence: non-commercial. Review the upstream terms for your intended use.'
                    : 'Unverified licence: Draft to Take has not reviewed this model\'s terms.';
            body.appendChild(commercial);
        }

        const downloadSize = this.formatModelPackBytes(pack.download_size_bytes);
        if (downloadSize) {
            const size = document.createElement('span');
            size.className = 'model-pack-size';
            size.textContent = `${downloadSize} pinned download`;
            body.appendChild(size);
        }

        const actions = document.createElement('div');
        actions.className = 'model-pack-actions';
        const action = document.createElement('button');
        action.type = 'button';
        action.className = 'btn btn-secondary btn-small';
        action.dataset.modelPackInstall = pack.id;
        action.disabled = isBusy || pack.state === 'installed';
        action.innerHTML = `<i class="fas fa-${pack.state === 'partial' || pack.state === 'error' ? 'wrench' : 'download'}"></i> ${pack.state === 'partial' || pack.state === 'error' ? 'Repair' : 'Install'}`;
        actions.appendChild(action);
        if (pack.removable && pack.state !== 'missing') {
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'btn btn-secondary btn-small';
            remove.dataset.modelPackRemove = pack.id;
            remove.dataset.modelPackLabel = pack.label || pack.id;
            remove.disabled = isBusy;
            remove.innerHTML = '<i class="fas fa-trash-can"></i> Remove';
            actions.appendChild(remove);
        }
        row.append(body, actions);
        list.appendChild(row);
    });
};

IndexTTSApp.prototype.refreshModelPackStatus = async function(options = {}) {
    const { notify = false } = options;
    this.settingsState.modelPackStatusLoading = true;
    this.renderModelPackManager();
    try {
        const snapshot = await this.fetchModelPackStatus({
            suppressErrorNotification: !notify,
            suppressErrorLog: !notify,
        });
        this.settingsState.modelPackSnapshot = snapshot;
        this.settingsState.modelPackJob = snapshot.active_job || this.settingsState.modelPackJob;
        this.renderModelPackManager();
        if (this.settingsState.modelPackJob && !MODEL_PACK_TERMINAL_STATES.has(this.settingsState.modelPackJob.state)) {
            this.scheduleModelPackJobPoll(this.settingsState.modelPackJob.id);
        }
        if (notify) {
            this.showNotification('Success', 'Model-pack status refreshed', 'success');
        }
        return snapshot;
    } finally {
        this.settingsState.modelPackStatusLoading = false;
        this.renderModelPackManager();
    }
};

IndexTTSApp.prototype.installOrRepairModelPacks = async function(packs = ['full-studio']) {
    const job = await this.startModelPackInstall(packs);
    this.settingsState.modelPackJob = job;
    this.renderModelPackManager();
    this.showNotification('Models', 'Model installation or repair has started', 'info');
    this.scheduleModelPackJobPoll(job.id, true);
    return job;
};

IndexTTSApp.prototype.removeOptionalModelPack = async function(packId, label = packId) {
    if (!packId) return null;
    const confirmed = window.confirm(
        `Remove ${label} from this computer?\n\nYour projects and generated audio will be kept. You can download this model pack again later.`,
    );
    if (!confirmed) return null;
    const job = await this.startModelPackRemoval([packId]);
    this.settingsState.modelPackJob = job;
    this.renderModelPackManager();
    this.showNotification('Models', `${label} removal has started`, 'info');
    this.scheduleModelPackJobPoll(job.id, true);
    return job;
};

IndexTTSApp.prototype.scheduleModelPackJobPoll = function(jobId, immediate = false) {
    if (this.settingsState.modelPackPollTimer) {
        window.clearTimeout(this.settingsState.modelPackPollTimer);
    }
    const poll = async () => {
        try {
            const job = await this.fetchModelPackJob(jobId, {
                suppressErrorNotification: true,
                suppressErrorLog: true,
            });
            this.settingsState.modelPackJob = job;
            this.renderModelPackManager();
            if (job && !MODEL_PACK_TERMINAL_STATES.has(job.state)) {
                this.settingsState.modelPackPollTimer = window.setTimeout(poll, 1500);
                return;
            }
            this.settingsState.modelPackPollTimer = null;
            await this.refreshModelPackStatus();
            const succeeded = job?.state === 'completed';
            const removed = job?.action === 'remove';
            this.showNotification(
                succeeded ? (removed ? 'Model removed' : 'Models ready') : 'Model setup needs attention',
                succeeded
                    ? (removed ? 'The optional model pack was removed. Projects and generated audio were kept.' : 'Selected model packs are installed and verified.')
                    : (job?.error || job?.stage || 'Model setup did not finish.'),
                succeeded ? 'success' : 'error',
            );
        } catch (error) {
            this.settingsState.modelPackPollTimer = window.setTimeout(poll, 3000);
        }
    };
    this.settingsState.modelPackPollTimer = window.setTimeout(poll, immediate ? 0 : 1200);
};

IndexTTSApp.prototype.cancelActiveModelPackJob = async function() {
    const jobId = this.settingsState.modelPackJob?.id;
    if (!jobId) {
        return null;
    }
    const job = await this.cancelModelPackInstall(jobId);
    this.settingsState.modelPackJob = job;
    this.renderModelPackManager();
    return job;
};
