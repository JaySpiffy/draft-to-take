// IndexTTS2 Script Assistant Settings Module

const createSettingsStateDefaults = () => {
    const routeParams = typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search)
        : new URLSearchParams();
    const storage = typeof window !== 'undefined' ? window.localStorage : null;
    return {
        isDarkMode: storage?.getItem('darkMode') === 'true',
        pendingSpeakerPacingSettings: [],
        currentConversationDialoguePacingPreset: 'natural',
        routeParams,
        enableApiDebugLogging: routeParams.get('debugApi') === '1'
            || storage?.getItem('indexttsApiDebug') === 'true',
        enableWebMcpDebugLogging: routeParams.get('debugWebMcp') === '1'
            || storage?.getItem('indexttsDebugWebMcp') === 'true',
        scriptAssistantSettings: null,
        scriptAssistantProviderPresets: [],
        scriptAssistantModels: [],
        scriptAssistantSettingsLoaded: false,
        scriptAssistantAutoLoadedModelIds: new Set(),
        scriptAssistantAutoLoadedInstanceIds: new Map(),
        scriptAssistantIdleUnloadTimer: null,
        scriptAssistantIdleUnloadDeadline: null,
        scriptAssistantIdleUnloadModelId: '',
        scriptAssistantIdleUnloadInstanceId: '',
        scriptAiManagerProviderId: '',
        scriptAiManagerModels: [],
        scriptAiManagerLoading: false,
        scriptAiManagerQuery: '',
        scriptAiManagerStatus: '',
        scriptAiManagerError: '',
        modelCatalogue: {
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
        },
    };
};

const SETTINGS_STATE_DEFAULTS = createSettingsStateDefaults();
const SETTINGS_STATE_KEYS = Object.keys(SETTINGS_STATE_DEFAULTS);

const cloneSettingsStateDefault = (value) => {
    if (Array.isArray(value)) {
        return [];
    }
    if (value instanceof Set) {
        return new Set(value);
    }
    if (value instanceof Map) {
        return new Map(value);
    }
    if (value instanceof URLSearchParams) {
        return new URLSearchParams(value);
    }
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value).map(([key, nestedValue]) => [key, cloneSettingsStateDefault(nestedValue)]),
        );
    }
    return value;
};

const ensureSettingsState = (app) => {
    if (!app) {
        return {};
    }
    if (!app.settingsState || typeof app.settingsState !== 'object') {
        app.settingsState = {};
    }
    SETTINGS_STATE_KEYS.forEach((key) => {
        if (typeof app.settingsState[key] === 'undefined') {
            app.settingsState[key] = Object.prototype.hasOwnProperty.call(app, key)
                ? app[key]
                : cloneSettingsStateDefault(SETTINGS_STATE_DEFAULTS[key]);
        }
        const descriptor = Object.getOwnPropertyDescriptor(app, key);
        if (descriptor?.get && descriptor?.set) {
            return;
        }
        Object.defineProperty(app, key, {
            configurable: true,
            enumerable: true,
            get() {
                return this.settingsState?.[key];
            },
            set(value) {
                if (!this.settingsState || typeof this.settingsState !== 'object') {
                    this.settingsState = {};
                }
                this.settingsState[key] = value;
            },
        });
    });
    return app.settingsState;
};

IndexTTSApp.prototype.ensureSettingsState = function() {
    return ensureSettingsState(this);
};

IndexTTSApp.prototype.getDefaultScriptAssistantSettings = function() {
    return {
        provider_id: 'draft-local-qwen',
        base_url: 'http://script-llm:8030/v1',
        model: '',
        temperature: 0.7,
        max_completion_tokens: 900,
        request_timeout_seconds: 60,
        local_auto_load_model: true,
        local_unload_after_request: true,
        local_context_window: 10000,
        script_canvas_ai_thread_enabled: false,
        api_key_configured: false,
        api_key_hint: null,
        provider_requires_api_key: false,
    };
};

IndexTTSApp.prototype.normalizeScriptAssistantProjectSelection = function(selection = null) {
    if (!selection || typeof selection !== 'object') {
        return null;
    }
    const normalized = {
        provider_id: String(selection.provider_id || '').trim(),
        base_url: String(selection.base_url || '').trim(),
        model: String(selection.model || '').trim(),
    };
    return normalized.provider_id && normalized.model ? normalized : null;
};

IndexTTSApp.prototype.getScriptAssistantProjectSelection = function() {
    return this.normalizeScriptAssistantProjectSelection(this.projectState?.scriptAssistantSelection);
};

IndexTTSApp.prototype.getEffectiveScriptAssistantSettings = function() {
    const globalSettings = {
        ...this.getDefaultScriptAssistantSettings(),
        ...(this.settingsState.scriptAssistantSettings || {}),
    };
    const projectSelection = this.getScriptAssistantProjectSelection();
    return projectSelection ? { ...globalSettings, ...projectSelection } : globalSettings;
};

IndexTTSApp.prototype.getScriptAssistantRequestProviderSelection = function() {
    const selection = this.getScriptAssistantProjectSelection();
    return selection ? { ...selection } : null;
};

IndexTTSApp.prototype.setProjectScriptAssistantSelection = function(selection, options = {}) {
    const normalized = this.normalizeScriptAssistantProjectSelection(selection);
    if (!normalized) {
        throw new Error('Choose a provider and model before using it for this project.');
    }
    this.projectState.scriptAssistantSelection = normalized;
    this.populateScriptAssistantModelSelect?.();
    this.refreshScriptAssistantProviderSummary?.();
    this.renderScriptAiModelManager?.();
    if (options.persist !== false) {
        this.scheduleDraftSessionPersist?.(0);
    }
    if (options.notify !== false) {
        this.showNotification?.('Project model selected', `${normalized.model} will be used for this project.`, 'success');
    }
    return normalized;
};

IndexTTSApp.prototype.clearProjectScriptAssistantSelection = function(options = {}) {
    this.projectState.scriptAssistantSelection = null;
    this.populateScriptAssistantModelSelect?.();
    this.refreshScriptAssistantProviderSummary?.();
    this.renderScriptAiModelManager?.();
    if (options.persist !== false) {
        this.scheduleDraftSessionPersist?.(0);
    }
    if (options.notify !== false) {
        this.showNotification?.('Using global default', 'This project now follows the Script AI choice in App Settings.', 'info');
    }
};

IndexTTSApp.prototype.normalizeVoiceDesignerProjectSelection = function(selection = null) {
    if (!selection || typeof selection !== 'object') {
        return null;
    }
    const normalized = {
        provider_id: String(selection.provider_id || '').trim().toLowerCase(),
        base_url: String(selection.base_url || '').trim(),
        model: String(selection.model || '').trim(),
    };
    if (!normalized.provider_id) {
        return null;
    }
    if (normalized.provider_id === 'omnivoice') {
        return {
            provider_id: 'omnivoice',
            base_url: '',
            model: normalized.model || 'k2-fsa/OmniVoice',
        };
    }
    if (normalized.provider_id === 'qwen3-tts-voice-design') {
        return {
            provider_id: 'qwen3-tts-voice-design',
            base_url: '',
            model: normalized.model || 'Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign',
        };
    }
    if (normalized.provider_id === 'compatible-local') {
        return normalized.base_url && normalized.model ? normalized : null;
    }
    return normalized.model ? normalized : null;
};

IndexTTSApp.prototype.getVoiceDesignerProjectSelection = function() {
    return this.normalizeVoiceDesignerProjectSelection(this.projectState?.voiceDesignerSelection);
};

IndexTTSApp.prototype.getEffectiveVoiceDesignerSelection = function() {
    return this.getVoiceDesignerProjectSelection() || {
        provider_id: 'omnivoice',
        base_url: '',
        model: 'k2-fsa/OmniVoice',
    };
};

IndexTTSApp.prototype.getVoiceDesignerRequestProviderSelection = function() {
    const selection = this.getVoiceDesignerProjectSelection();
    return selection ? { ...selection } : null;
};

IndexTTSApp.prototype.getVoiceDesignerSelectionQuery = function(selection = null) {
    const resolved = this.normalizeVoiceDesignerProjectSelection(selection)
        || this.getEffectiveVoiceDesignerSelection();
    const params = new URLSearchParams({ provider_id: resolved.provider_id });
    if (resolved.base_url) params.set('base_url', resolved.base_url);
    if (resolved.model) params.set('model', resolved.model);
    return params.toString();
};

IndexTTSApp.prototype.setProjectVoiceDesignerSelection = function(selection, options = {}) {
    const normalized = this.normalizeVoiceDesignerProjectSelection(selection);
    if (!normalized) {
        throw new Error('Choose a compatible provider, local URL, and model before using it for this project.');
    }
    this.projectState.voiceDesignerSelection = normalized;
    this.renderVoiceDesignerManager?.();
    this.refreshSyntheticVoiceStatus?.({ render: true, suppressNotification: true });
    if (options.persist !== false) {
        this.scheduleDraftSessionPersist?.(0);
    }
    if (options.notify !== false) {
        this.showNotification?.(
            'Voice Designer selected',
            `${normalized.model || normalized.provider_id} will create new prepared voices for this project.`,
            'success',
        );
    }
    return normalized;
};

IndexTTSApp.prototype.clearProjectVoiceDesignerSelection = function(options = {}) {
    this.projectState.voiceDesignerSelection = null;
    this.settingsState.voiceDesignerManagerProviderId = 'omnivoice';
    const providerSelect = document.getElementById('voice-designer-manager-provider');
    if (providerSelect) providerSelect.value = 'omnivoice';
    this.renderVoiceDesignerManager?.();
    this.refreshSyntheticVoiceStatus?.({ render: true, suppressNotification: true });
    if (options.persist !== false) {
        this.scheduleDraftSessionPersist?.(0);
    }
    if (options.notify !== false) {
        this.showNotification?.(
            'Using managed Voice Designer',
            'This project now uses the managed OmniVoice Voice Designer.',
            'info',
        );
    }
};

IndexTTSApp.prototype.normalizeImageGenerationSelection = function(selection = null) {
    if (!selection || typeof selection !== 'object') return null;
    const normalized = {
        provider_id: String(selection.provider_id || '').trim().toLowerCase(),
        base_url: String(selection.base_url || '').trim(),
        model: String(selection.model || '').trim().toLowerCase(),
    };
    if (normalized.provider_id !== 'comfyui-image-generation') return null;
    if (!['z-image-turbo', 'qwen-image-edit-2511'].includes(normalized.model)) return null;
    if (!normalized.base_url) return null;
    return normalized;
};

IndexTTSApp.prototype.getImageGenerationProjectSelection = function() {
    return this.normalizeImageGenerationSelection(this.projectState?.imageGenerationSelection);
};

IndexTTSApp.prototype.getEffectiveImageGenerationSelection = function() {
    return this.getImageGenerationProjectSelection() || {
        provider_id: 'comfyui-image-generation',
        base_url: 'http://127.0.0.1:8188',
        model: 'z-image-turbo',
    };
};

IndexTTSApp.prototype.setProjectImageGenerationSelection = function(selection, options = {}) {
    const normalized = this.normalizeImageGenerationSelection(selection);
    if (!normalized) {
        throw new Error('Choose a reviewed ComfyUI visual profile and a local service URL first.');
    }
    this.projectState.imageGenerationSelection = normalized;
    this.renderVisualManager?.();
    if (options.persist !== false) this.scheduleDraftSessionPersist?.(0);
    if (options.notify !== false) {
        const profileLabel = normalized.model === 'qwen-image-edit-2511'
            ? 'Qwen Image Edit 2511'
            : 'Z-Image-Turbo';
        this.showNotification?.(
            'Visual engine selected',
            `This project will use the local ${profileLabel} ComfyUI workflow.`,
            'success',
        );
    }
    return normalized;
};

IndexTTSApp.prototype.clearProjectImageGenerationSelection = function(options = {}) {
    this.projectState.imageGenerationSelection = null;
    this.renderVisualManager?.();
    if (options.persist !== false) this.scheduleDraftSessionPersist?.(0);
    if (options.notify !== false) {
        this.showNotification?.('Visual engine cleared', 'No visual engine is assigned to this project.', 'info');
    }
};

IndexTTSApp.prototype.normalizeDialogueEngineSelection = function(selection = null) {
    if (!selection || typeof selection !== 'object') return null;
    const normalized = {
        provider_id: String(selection.provider_id || '').trim().toLowerCase(),
        base_url: String(selection.base_url || '').trim(),
        model: String(selection.model || '').trim(),
    };
    if (['indextts2', 'indextts2-dialogue'].includes(normalized.provider_id)) {
        return { provider_id: 'indextts2', base_url: '', model: 'IndexTeam/IndexTTS-2' };
    }
    if (['compatible-local', 'compatible-local-dialogue'].includes(normalized.provider_id)) {
        return normalized.base_url && normalized.model
            ? { ...normalized, provider_id: 'compatible-local' }
            : null;
    }
    return normalized.provider_id && normalized.model ? normalized : null;
};

IndexTTSApp.prototype.getDialogueEngineDescriptor = function(selection = null) {
    const normalized = this.normalizeDialogueEngineSelection(selection)
        || this.getEffectiveDialogueEngineSelection?.()
        || { provider_id: 'indextts2', base_url: '', model: 'IndexTeam/IndexTTS-2' };
    const provider = (this.settingsState?.dialogueManagerProviders || [])
        .find((item) => item.provider_id === normalized.provider_id) || null;
    const testedStatus = this.settingsState?.dialogueManagerProviderStatuses?.[normalized.provider_id] || null;
    const fallbackCapabilities = normalized.provider_id === 'indextts2'
        ? [
            'reference_audio',
            'emotion_vectors',
            'emotion_reference',
            'emotion_text',
            'seed',
            'sampling_controls',
            'pronunciation_dictionary',
            'delivery_rate_postprocess',
            'provenance',
        ]
        : normalized.provider_id === 'cosyvoice3'
            ? [
                'reference_audio',
                'emotion_vectors',
                'emotion_vector_translation',
                'emotion_text',
                'seed',
                'delivery_rate_postprocess',
                'provenance',
            ]
            : normalized.provider_id === 'qwen3-tts-base'
                ? [
                    'reference_audio',
                    'reference_text',
                    'reference_style',
                    'voice_cloning',
                    'seed',
                    'sampling_controls',
                    'delivery_rate_postprocess',
                    'provenance',
                ]
            : [];
    const capabilities = Array.isArray(testedStatus?.capabilities)
        ? testedStatus.capabilities
        : Array.isArray(provider?.capabilities)
            ? provider.capabilities
            : fallbackCapabilities;
    return {
        providerId: normalized.provider_id,
        label: provider?.label || (normalized.provider_id === 'indextts2'
            ? 'IndexTTS2'
            : normalized.provider_id === 'cosyvoice3'
                ? 'CosyVoice3'
                : normalized.provider_id === 'qwen3-tts-base'
                    ? 'Qwen3-TTS Base'
                    : 'Compatible Local Dialogue Engine'),
        model: normalized.model || provider?.model_id || 'Managed model',
        capabilities: [...new Set(capabilities.map((item) => String(item || '').trim()).filter(Boolean))],
        available: testedStatus?.available !== false,
        tested: Boolean(testedStatus),
    };
};

IndexTTSApp.prototype.dialogueEngineSupports = function(capability, selection = null) {
    return this.getDialogueEngineDescriptor(selection).capabilities.includes(String(capability || ''));
};

IndexTTSApp.prototype.getDialogueEngineControlCopy = function(selection = null) {
    const descriptor = this.getDialogueEngineDescriptor(selection);
    const supportsVectors = descriptor.capabilities.includes('emotion_vectors');
    const usesTranslatedVectors = descriptor.capabilities.includes('emotion_vector_translation');
    return {
        ...descriptor,
        usesTranslatedVectors,
        vectorTitle: !supportsVectors
            ? 'Authored emotion is unavailable'
            : usesTranslatedVectors
            ? 'Draft to Take emotion mix'
            : 'Native IndexTTS2 emotion vectors',
        vectorHelp: !supportsVectors
            ? `${descriptor.label} does not expose a verified per-line vector control. Use reference-style audio or choose an emotion-capable engine.`
            : usesTranslatedVectors
            ? `${descriptor.label} receives these sliders as a bounded natural-language performance instruction.`
            : 'These eight values are sent directly to IndexTTS2 in its native vector order.',
        directionHelp: descriptor.providerId === 'cosyvoice3'
            ? 'CosyVoice3 receives text direction directly. Manual sliders are translated into a short performance instruction; the spoken script is not changed.'
            : descriptor.providerId === 'qwen3-tts-base'
                ? 'Qwen3-TTS Base clones the prepared voice and its reference style. It does not expose a verified per-line emotion instruction, so authored emotion remains blocked rather than ignored.'
            : descriptor.providerId === 'indextts2'
                ? 'IndexTTS2 receives text direction through its separate emotion-text channel. The spoken script is not changed.'
                : `${descriptor.label} receives only the controls declared by its tested Dialogue v1 capabilities.`,
    };
};

IndexTTSApp.prototype.getDialogueEngineProjectSelection = function() {
    return this.normalizeDialogueEngineSelection(this.projectState?.dialogueEngineSelection);
};

IndexTTSApp.prototype.getEffectiveDialogueEngineSelection = function() {
    return this.getDialogueEngineProjectSelection()
        || { provider_id: 'indextts2', base_url: '', model: 'IndexTeam/IndexTTS-2' };
};

IndexTTSApp.prototype.setProjectDialogueEngineSelection = async function(selection, options = {}) {
    const normalized = this.normalizeDialogueEngineSelection(selection);
    if (!normalized) {
        throw new Error('Choose an available dialogue engine and model first. Compatible local engines also need a service URL.');
    }
    const timelineProjectId = this.timelineState?.currentTimelineProjectId;
    if (timelineProjectId && options.updateTimeline !== false) {
        await this.updateTimelineDialogueEngineRequest?.(timelineProjectId, normalized);
    }
    this.projectState.dialogueEngineSelection = normalized.provider_id === 'indextts2' ? null : normalized;
    if (this.timelineState?.currentTimelineProject) {
        this.timelineState.currentTimelineProject.dialogue_engine_selection = { ...normalized };
    }
    this.renderDialogueEngineManager?.();
    this.updateScriptCanvasGenerationPresetUi?.();
    this.renderScriptCanvasTimelineSummary?.();
    this.renderTimelineSelectedSegmentPanel?.();
    if (options.persist !== false) this.scheduleDraftSessionPersist?.(0);
    if (options.notify !== false) {
        this.showNotification?.(
            'Dialogue engine selected',
            `${normalized.model} will render the next generated Script Canvas and timeline takes for this project.`,
            'success',
        );
    }
    return normalized;
};

IndexTTSApp.prototype.clearProjectDialogueEngineSelection = async function(options = {}) {
    const normalized = { provider_id: 'indextts2', base_url: '', model: 'IndexTeam/IndexTTS-2' };
    const timelineProjectId = this.timelineState?.currentTimelineProjectId;
    if (timelineProjectId && options.updateTimeline !== false) {
        await this.updateTimelineDialogueEngineRequest?.(timelineProjectId, normalized);
    }
    this.projectState.dialogueEngineSelection = null;
    if (this.timelineState?.currentTimelineProject) {
        this.timelineState.currentTimelineProject.dialogue_engine_selection = { ...normalized };
    }
    this.settingsState.dialogueManagerProviderId = 'indextts2';
    this.renderDialogueEngineManager?.();
    this.updateScriptCanvasGenerationPresetUi?.();
    this.renderScriptCanvasTimelineSummary?.();
    this.renderTimelineSelectedSegmentPanel?.();
    if (options.persist !== false) this.scheduleDraftSessionPersist?.(0);
    if (options.notify !== false) {
        this.showNotification?.('Using managed dialogue', 'This project now renders dialogue with IndexTTS2.', 'info');
    }
};

IndexTTSApp.prototype.getScriptAssistantProviderPreset = function(providerId) {
    return (this.settingsState.scriptAssistantProviderPresets || []).find((preset) => preset.id === providerId) || null;
};

IndexTTSApp.prototype.isScriptAssistantLocalProvider = function(providerId = null) {
    const resolvedProviderId = providerId || this.settingsState.scriptAssistantSettings?.provider_id || document.getElementById('script-assistant-provider-preset')?.value || 'draft-local-qwen';
    return Boolean(this.getScriptAssistantProviderPreset(resolvedProviderId)?.managed_local);
};

IndexTTSApp.prototype.getScriptAssistantLocalProviderLabel = function(providerId = null) {
    const resolvedProviderId = providerId || this.settingsState.scriptAssistantSettings?.provider_id || document.getElementById('script-assistant-provider-preset')?.value || 'draft-local-qwen';
    return this.getScriptAssistantProviderPreset(resolvedProviderId)?.label || 'Local script provider';
};

IndexTTSApp.prototype.getScriptAssistantSelectedModelId = function() {
    return document.getElementById('script-assistant-model')?.value?.trim()
        || document.getElementById('script-canvas-model-select')?.value?.trim()
        || this.settingsState.scriptAssistantSettings?.model
        || '';
};

IndexTTSApp.prototype.getLoadedScriptAssistantModels = function() {
    return (this.settingsState.scriptAssistantModels || []).filter((model) => model?.is_loaded);
};

IndexTTSApp.prototype.getLoadedScriptAssistantInstanceId = function() {
    const selectedModelId = this.getScriptAssistantSelectedModelId();
    const selectedModel = (this.settingsState.scriptAssistantModels || []).find((model) => model.id === selectedModelId && model.is_loaded);
    const selectedInstanceId = selectedModel?.loaded_instances?.[0]?.instance_id;
    if (selectedInstanceId) {
        return selectedInstanceId;
    }

    return this.getLoadedScriptAssistantModels()?.[0]?.loaded_instances?.[0]?.instance_id || '';
};

IndexTTSApp.prototype.getLoadedScriptAssistantModel = function(modelId = null) {
    const resolvedModelId = String(modelId || this.getScriptAssistantSelectedModelId() || '').trim();
    if (!resolvedModelId) return null;
    return (this.settingsState.scriptAssistantModels || []).find((model) => model.id === resolvedModelId && model.is_loaded) || null;
};

IndexTTSApp.prototype.getLoadedScriptAssistantInstanceIdForModel = function(modelId = null) {
    const loadedModel = this.getLoadedScriptAssistantModel(modelId);
    return loadedModel?.loaded_instances?.[0]?.instance_id || '';
};

IndexTTSApp.prototype.isScriptAssistantModelLoaded = function(modelId = null) {
    return Boolean(this.getLoadedScriptAssistantModel(modelId));
};

IndexTTSApp.prototype.getScriptAssistantIdleUnloadMs = function() {
    return 5 * 60 * 1000;
};

IndexTTSApp.prototype.isScriptAssistantIdleUnloadEnabled = function() {
    return Boolean(
        document.getElementById('script-assistant-local-auto-unload')?.checked
        ?? this.settingsState.scriptAssistantSettings?.local_unload_after_request
        ?? true
    );
};

IndexTTSApp.prototype.isScriptCanvasAiThreadEnabled = function() {
    return Boolean(
        document.getElementById('script-assistant-ai-thread-enabled')?.checked
        ?? this.settingsState.scriptAssistantSettings?.script_canvas_ai_thread_enabled
        ?? false
    );
};

IndexTTSApp.prototype.rememberScriptAssistantAutoLoadedModel = function({ modelId = '', instanceId = '' } = {}) {
    const resolvedModelId = String(modelId || this.getScriptAssistantSelectedModelId() || '').trim();
    const resolvedInstanceId = String(instanceId || this.getLoadedScriptAssistantInstanceIdForModel(resolvedModelId) || resolvedModelId).trim();
    if (!resolvedModelId) return;

    this.settingsState.scriptAssistantAutoLoadedModelIds = this.settingsState.scriptAssistantAutoLoadedModelIds instanceof Set
        ? this.settingsState.scriptAssistantAutoLoadedModelIds
        : new Set();
    this.settingsState.scriptAssistantAutoLoadedInstanceIds = this.settingsState.scriptAssistantAutoLoadedInstanceIds instanceof Map
        ? this.settingsState.scriptAssistantAutoLoadedInstanceIds
        : new Map();

    this.settingsState.scriptAssistantAutoLoadedModelIds.add(resolvedModelId);
    if (resolvedInstanceId) {
        this.settingsState.scriptAssistantAutoLoadedInstanceIds.set(resolvedModelId, resolvedInstanceId);
    }
};

IndexTTSApp.prototype.forgetScriptAssistantAutoLoadedModel = function(modelId = '', instanceId = '') {
    const resolvedModelId = String(modelId || '').trim();
    const resolvedInstanceId = String(instanceId || '').trim();
    if (resolvedModelId && this.settingsState.scriptAssistantAutoLoadedModelIds instanceof Set) {
        this.settingsState.scriptAssistantAutoLoadedModelIds.delete(resolvedModelId);
    }
    if (resolvedModelId && this.settingsState.scriptAssistantAutoLoadedInstanceIds instanceof Map) {
        this.settingsState.scriptAssistantAutoLoadedInstanceIds.delete(resolvedModelId);
    }
    if (!resolvedModelId && resolvedInstanceId && this.settingsState.scriptAssistantAutoLoadedInstanceIds instanceof Map) {
        for (const [trackedModelId, trackedInstanceId] of this.settingsState.scriptAssistantAutoLoadedInstanceIds.entries()) {
            if (trackedInstanceId === resolvedInstanceId) {
                this.settingsState.scriptAssistantAutoLoadedInstanceIds.delete(trackedModelId);
                this.settingsState.scriptAssistantAutoLoadedModelIds?.delete?.(trackedModelId);
            }
        }
    }
    if (!resolvedModelId && !resolvedInstanceId) {
        this.settingsState.scriptAssistantAutoLoadedModelIds?.clear?.();
        this.settingsState.scriptAssistantAutoLoadedInstanceIds?.clear?.();
    }
};

IndexTTSApp.prototype.isScriptAssistantAutoLoadedModel = function(modelId = null) {
    const resolvedModelId = String(modelId || this.getScriptAssistantSelectedModelId() || '').trim();
    if (!resolvedModelId) return false;
    if (this.settingsState.scriptAssistantAutoLoadedModelIds instanceof Set && this.settingsState.scriptAssistantAutoLoadedModelIds.has(resolvedModelId)) {
        return true;
    }
    const loadedModel = this.getLoadedScriptAssistantModel(resolvedModelId);
    return Boolean((loadedModel?.loaded_instances || []).some((instance) => instance?.auto_loaded));
};

IndexTTSApp.prototype.clearScriptAssistantIdleUnloadTimer = function({ updateStatus = false } = {}) {
    if (this.settingsState.scriptAssistantIdleUnloadTimer) {
        window.clearTimeout(this.settingsState.scriptAssistantIdleUnloadTimer);
    }
    this.settingsState.scriptAssistantIdleUnloadTimer = null;
    this.settingsState.scriptAssistantIdleUnloadDeadline = null;
    this.settingsState.scriptAssistantIdleUnloadModelId = '';
    this.settingsState.scriptAssistantIdleUnloadInstanceId = '';
    if (updateStatus) {
        this.refreshScriptAssistantProviderSummary?.();
        this.updateScriptAssistantLocalModelActions?.();
    }
};

IndexTTSApp.prototype.getScriptAssistantIdleUnloadStatusText = function(modelId = null) {
    const resolvedModelId = String(modelId || this.getScriptAssistantSelectedModelId() || '').trim();
    if (!resolvedModelId || !this.settingsState.scriptAssistantIdleUnloadTimer || this.settingsState.scriptAssistantIdleUnloadModelId !== resolvedModelId) {
        return '';
    }
    const remainingMs = Number(this.settingsState.scriptAssistantIdleUnloadDeadline || 0) - Date.now();
    const remainingMinutes = Math.max(1, Math.ceil(Math.max(0, remainingMs) / 60000));
    return `${resolvedModelId} is loaded for this chat and will auto-unload after ${remainingMinutes} idle minute${remainingMinutes === 1 ? '' : 's'}.`;
};

IndexTTSApp.prototype.scheduleScriptAssistantIdleUnload = function({ modelId = '', instanceId = '', timeoutMs = null } = {}) {
    const resolvedModelId = String(modelId || this.getScriptAssistantSelectedModelId() || '').trim();
    if (!resolvedModelId || !this.isScriptAssistantLocalProvider() || !this.isScriptAssistantIdleUnloadEnabled()) {
        this.clearScriptAssistantIdleUnloadTimer({ updateStatus: true });
        return;
    }
    if (!this.isScriptAssistantAutoLoadedModel(resolvedModelId)) {
        return;
    }

    const resolvedInstanceId = String(
        instanceId
        || this.settingsState.scriptAssistantAutoLoadedInstanceIds?.get?.(resolvedModelId)
        || this.getLoadedScriptAssistantInstanceIdForModel(resolvedModelId)
        || resolvedModelId
    ).trim();
    const resolvedTimeoutMs = Number.isFinite(Number(timeoutMs)) ? Number(timeoutMs) : this.getScriptAssistantIdleUnloadMs();

    this.clearScriptAssistantIdleUnloadTimer();
    this.settingsState.scriptAssistantIdleUnloadModelId = resolvedModelId;
    this.settingsState.scriptAssistantIdleUnloadInstanceId = resolvedInstanceId;
    this.settingsState.scriptAssistantIdleUnloadDeadline = Date.now() + resolvedTimeoutMs;
    this.settingsState.scriptAssistantIdleUnloadTimer = window.setTimeout(() => {
        this.unloadIdleScriptAssistantModel({ modelId: resolvedModelId, instanceId: resolvedInstanceId }).catch((error) => {
            console.error('Failed to auto-unload idle script assistant model:', error);
        });
    }, resolvedTimeoutMs);

    this.refreshScriptAssistantProviderSummary?.();
    this.updateScriptAssistantLocalModelActions?.();
};

IndexTTSApp.prototype.trackScriptAssistantRuntimeFromResult = function(result = {}) {
    const runtime = result?.local_model_runtime;
    if (!runtime || !this.isScriptAssistantLocalProvider()) {
        return;
    }

    const modelId = String(result.model || this.getScriptAssistantSelectedModelId() || '').trim();
    const instanceId = String(runtime.instance_id || '').trim();
    if (runtime.auto_loaded || runtime.status === 'retained-for-idle-unload') {
        this.rememberScriptAssistantAutoLoadedModel({ modelId, instanceId });
    }
    if (this.isScriptAssistantAutoLoadedModel(modelId)) {
        this.scheduleScriptAssistantIdleUnload({ modelId, instanceId });
    }
};

IndexTTSApp.prototype.unloadIdleScriptAssistantModel = async function({ modelId = '', instanceId = '' } = {}) {
    const resolvedModelId = String(modelId || this.settingsState.scriptAssistantIdleUnloadModelId || this.getScriptAssistantSelectedModelId() || '').trim();
    if (!resolvedModelId || !this.isScriptAssistantLocalProvider() || !this.isScriptAssistantIdleUnloadEnabled()) {
        this.clearScriptAssistantIdleUnloadTimer({ updateStatus: true });
        return null;
    }
    if (!this.isScriptAssistantAutoLoadedModel(resolvedModelId)) {
        this.clearScriptAssistantIdleUnloadTimer({ updateStatus: true });
        return null;
    }

    this.settingsState.scriptAssistantIdleUnloadTimer = null;
    this.settingsState.scriptAssistantIdleUnloadDeadline = null;

    let resolvedInstanceId = String(
        instanceId
        || this.settingsState.scriptAssistantIdleUnloadInstanceId
        || this.settingsState.scriptAssistantAutoLoadedInstanceIds?.get?.(resolvedModelId)
        || this.getLoadedScriptAssistantInstanceIdForModel(resolvedModelId)
        || resolvedModelId
    ).trim();

    if (!this.isScriptAssistantModelLoaded(resolvedModelId)) {
        await this.refreshScriptAssistantModels?.({ suppressNotifications: true, suppressErrorNotification: true, suppressErrorLog: true });
        resolvedInstanceId = String(resolvedInstanceId || this.getLoadedScriptAssistantInstanceIdForModel(resolvedModelId) || resolvedModelId).trim();
    }

    if (!this.isScriptAssistantModelLoaded(resolvedModelId)) {
        this.forgetScriptAssistantAutoLoadedModel(resolvedModelId, resolvedInstanceId);
        this.refreshScriptAssistantProviderSummary?.();
        this.updateScriptAssistantLocalModelActions?.();
        return null;
    }

    this.updateScriptCanvasModelPickerStatus(`Unloading idle analysis model ${resolvedModelId} to free RAM/VRAM...`, 'info');
    this.setScriptAssistantStatus(`Unloading idle auto-loaded model ${resolvedModelId}...`, 'info');

    const payload = {
        ...this.readScriptAssistantSettingsForm(),
        model: resolvedModelId,
        instance_id: resolvedInstanceId,
    };
    const result = await this.unloadScriptAssistantModelRequest(payload);
    this.forgetScriptAssistantAutoLoadedModel(resolvedModelId, resolvedInstanceId);
    this.settingsState.scriptAssistantIdleUnloadModelId = '';
    this.settingsState.scriptAssistantIdleUnloadInstanceId = '';
    await this.refreshScriptAssistantModels({ suppressNotifications: true, suppressErrorNotification: true, suppressErrorLog: true });
    this.updateScriptCanvasModelPickerStatus(`Auto-unloaded ${resolvedModelId} after 5 minutes idle. It will reload on the next chat.`, 'success');
    this.setScriptAssistantStatus(`Auto-unloaded ${resolvedModelId} after 5 minutes idle. It will reload when Script Canvas needs it.`, 'success');
    return result;
};

IndexTTSApp.prototype.setScriptAssistantStatus = function(message, type = 'info') {
    const statusElement = document.getElementById('script-assistant-status');
    if (!statusElement) return;
    statusElement.textContent = message;
    statusElement.dataset.status = type;
};

IndexTTSApp.prototype.updateTtsRuntimeControls = function(snapshot = null) {
    const unloadButton = document.getElementById('tts-runtime-unload-btn');
    const statusElement = document.getElementById('tts-runtime-status');
    const runtime = snapshot || this.ttsRuntimeStatus || {};

    if (unloadButton) {
        unloadButton.disabled = !runtime.model_loaded;
    }

    if (statusElement) {
        if (runtime.model_loaded) {
            const runtimeLabel = runtime.runtime_device ? `Loaded on ${runtime.runtime_device}` : 'Loaded';
            statusElement.textContent = `${runtimeLabel}. Unload it here if you want to free VRAM after a session.`;
        } else {
            statusElement.textContent = 'TTS runtime is idle. It will load on first generation request instead of sitting in VRAM.';
        }
    }
};

IndexTTSApp.prototype.updateScriptAssistantLocalModelActions = function() {
    const loadButton = document.getElementById('script-assistant-load-model-btn');
    const unloadButton = document.getElementById('script-assistant-unload-model-btn');
    const runtimeStatus = document.getElementById('script-assistant-runtime-status');
    const isLocal = this.isScriptAssistantLocalProvider();
    const selectedModelId = this.getScriptAssistantSelectedModelId();
    const selectedModel = (this.settingsState.scriptAssistantModels || []).find((model) => model.id === selectedModelId);
    const loadedModels = this.getLoadedScriptAssistantModels();
    const localProviderLabel = this.getScriptAssistantLocalProviderLabel();
    const autoLoadEnabled = document.getElementById('script-assistant-local-auto-load')?.checked
        ?? this.settingsState.scriptAssistantSettings?.local_auto_load_model
        ?? true;
    const autoUnloadEnabled = document.getElementById('script-assistant-local-auto-unload')?.checked
        ?? this.settingsState.scriptAssistantSettings?.local_unload_after_request
        ?? true;

    if (loadButton) {
        loadButton.disabled = !isLocal || !selectedModelId || Boolean(selectedModel?.is_loaded);
        loadButton.hidden = !isLocal;
    }

    if (unloadButton) {
        unloadButton.disabled = !isLocal || !loadedModels.length;
        unloadButton.hidden = !isLocal;
    }

    if (runtimeStatus) {
        if (!isLocal) {
            runtimeStatus.textContent = 'Local model controls are available when Draft to Take Local Script AI or LM Studio is selected.';
        } else if (loadedModels.length) {
            const names = loadedModels.map((model) => model.label || model.id).join(', ');
            const idleStatus = this.getScriptAssistantIdleUnloadStatusText?.(selectedModelId);
            runtimeStatus.textContent = idleStatus
                ? `Loaded in ${localProviderLabel}: ${names}. ${idleStatus}`
                : `Loaded in ${localProviderLabel}: ${names}. Auto-load is ${autoLoadEnabled ? 'on' : 'off'} and idle auto-unload is ${autoUnloadEnabled ? 'on' : 'off'} for Script Canvas requests.`;
        } else {
            runtimeStatus.textContent = autoLoadEnabled
                ? `No local script model is loaded right now. Script Canvas will load ${selectedModelId || 'the selected model'} on demand${autoUnloadEnabled ? ' and release auto-loaded models after 5 idle minutes' : ''}.`
                : 'No local script model is loaded right now. Load the selected model here before using Script Canvas.';
        }
    }
};

IndexTTSApp.prototype.populateScriptAssistantProviderPresets = function() {
    const select = document.getElementById('script-assistant-provider-preset');
    if (!select || !Array.isArray(this.settingsState.scriptAssistantProviderPresets) || !this.settingsState.scriptAssistantProviderPresets.length) return;

    const selectedValue = select.value || this.settingsState.scriptAssistantSettings?.provider_id || 'draft-local-qwen';
    select.innerHTML = '';

    (this.settingsState.scriptAssistantProviderPresets || []).forEach((preset) => {
        const option = document.createElement('option');
        option.value = preset.id;
        option.textContent = preset.label;
        select.appendChild(option);
    });

    if (Array.from(select.options).some((option) => option.value === selectedValue)) {
        select.value = selectedValue;
    }

    this.updateScriptAssistantProviderHelp(select.value);
    this.updateScriptAssistantLocalModelActions();
};

IndexTTSApp.prototype.updateScriptAssistantProviderHelp = function(providerId = null) {
    const providerHelp = document.getElementById('script-assistant-provider-help');
    const keyHint = document.getElementById('script-assistant-key-hint');
    const select = document.getElementById('script-assistant-provider-preset');
    const resolvedProviderId = providerId || select?.value || this.settingsState.scriptAssistantSettings?.provider_id || 'draft-local-qwen';
    const preset = this.getScriptAssistantProviderPreset(resolvedProviderId);

    if (providerHelp && preset) {
        providerHelp.textContent = preset.description || 'Choose how Script Canvas requests emotion detection and optional writing help.';
    }

    if (keyHint) {
        if (preset?.requires_api_key) {
            const configuredHint = this.settingsState.scriptAssistantSettings?.api_key_hint;
            keyHint.textContent = configuredHint
                ? `Stored key: ${configuredHint}. It stays encrypted on disk. Leave the field empty to keep it, or tick Clear API Key to remove it.`
                : 'This provider needs an API key. Saved keys are encrypted on disk, so leave the field blank only if you have already saved one.';
        } else {
            keyHint.textContent = preset?.managed_local
                ? `${preset.label || 'This local provider'} does not require an API key.`
                : 'This provider does not require an API key.';
        }
    }
};

IndexTTSApp.prototype.applyScriptAssistantSettingsToForm = function(settings) {
    const resolvedSettings = { ...this.getDefaultScriptAssistantSettings(), ...(settings || {}) };
    const providerSelect = document.getElementById('script-assistant-provider-preset');
    const baseUrlInput = document.getElementById('script-assistant-base-url');
    const modelInput = document.getElementById('script-assistant-model');
    const apiKeyInput = document.getElementById('script-assistant-api-key');
    const clearApiKeyInput = document.getElementById('script-assistant-clear-api-key');
    const localAutoLoadInput = document.getElementById('script-assistant-local-auto-load');
    const localAutoUnloadInput = document.getElementById('script-assistant-local-auto-unload');
    const contextWindowInput = document.getElementById('script-assistant-context-window');
    const aiThreadEnabledInput = document.getElementById('script-assistant-ai-thread-enabled');
    const temperatureInput = document.getElementById('script-assistant-temperature');
    const temperatureValue = document.getElementById('script-assistant-temperature-value');
    const maxTokensInput = document.getElementById('script-assistant-max-tokens');
    const timeoutInput = document.getElementById('script-assistant-timeout');

    if (providerSelect) providerSelect.value = resolvedSettings.provider_id || 'draft-local-qwen';
    if (baseUrlInput) baseUrlInput.value = resolvedSettings.base_url || '';
    if (modelInput) modelInput.value = resolvedSettings.model || '';
    if (apiKeyInput) apiKeyInput.value = '';
    if (clearApiKeyInput) clearApiKeyInput.checked = false;
    if (localAutoLoadInput) localAutoLoadInput.checked = Boolean(resolvedSettings.local_auto_load_model ?? true);
    if (localAutoUnloadInput) localAutoUnloadInput.checked = Boolean(resolvedSettings.local_unload_after_request ?? true);
    if (contextWindowInput) contextWindowInput.value = String(resolvedSettings.local_context_window ?? 10000);
    if (aiThreadEnabledInput) aiThreadEnabledInput.checked = Boolean(resolvedSettings.script_canvas_ai_thread_enabled ?? false);
    if (temperatureInput) temperatureInput.value = String(resolvedSettings.temperature ?? 0.7);
    if (temperatureValue) temperatureValue.textContent = String(resolvedSettings.temperature ?? 0.7);
    if (maxTokensInput) maxTokensInput.value = String(resolvedSettings.max_completion_tokens ?? 900);
    if (timeoutInput) timeoutInput.value = String(resolvedSettings.request_timeout_seconds ?? 60);

    this.updateScriptAssistantProviderHelp(resolvedSettings.provider_id);
    this.populateScriptAssistantModelSelect();
    this.updateScriptAssistantLocalModelActions();
    this.applyScriptCanvasAiThreadPreference?.();
};

IndexTTSApp.prototype.readScriptAssistantSettingsForm = function() {
    const providerSelect = document.getElementById('script-assistant-provider-preset');
    const baseUrlInput = document.getElementById('script-assistant-base-url');
    const modelInput = document.getElementById('script-assistant-model');
    const apiKeyInput = document.getElementById('script-assistant-api-key');
    const clearApiKeyInput = document.getElementById('script-assistant-clear-api-key');
    const localAutoLoadInput = document.getElementById('script-assistant-local-auto-load');
    const localAutoUnloadInput = document.getElementById('script-assistant-local-auto-unload');
    const contextWindowInput = document.getElementById('script-assistant-context-window');
    const aiThreadEnabledInput = document.getElementById('script-assistant-ai-thread-enabled');
    const temperatureInput = document.getElementById('script-assistant-temperature');
    const maxTokensInput = document.getElementById('script-assistant-max-tokens');
    const timeoutInput = document.getElementById('script-assistant-timeout');

    return {
        provider_id: providerSelect?.value || this.settingsState.scriptAssistantSettings?.provider_id || 'draft-local-qwen',
        base_url: baseUrlInput?.value?.trim() || '',
        model: modelInput?.value?.trim() || '',
        api_key: apiKeyInput?.value || '',
        clear_api_key: Boolean(clearApiKeyInput?.checked),
        local_auto_load_model: Boolean(localAutoLoadInput?.checked ?? true),
        local_unload_after_request: Boolean(localAutoUnloadInput?.checked ?? true),
        local_context_window: Number.parseInt(contextWindowInput?.value || this.settingsState.scriptAssistantSettings?.local_context_window || 10000, 10),
        script_canvas_ai_thread_enabled: Boolean(aiThreadEnabledInput?.checked ?? this.settingsState.scriptAssistantSettings?.script_canvas_ai_thread_enabled ?? false),
        temperature: Number.parseFloat(temperatureInput?.value || this.settingsState.scriptAssistantSettings?.temperature || 0.7),
        max_completion_tokens: Number.parseInt(maxTokensInput?.value || this.settingsState.scriptAssistantSettings?.max_completion_tokens || 900, 10),
        request_timeout_seconds: Number.parseInt(timeoutInput?.value || this.settingsState.scriptAssistantSettings?.request_timeout_seconds || 60, 10),
    };
};

IndexTTSApp.prototype.populateScriptAssistantModelSelect = function() {
    const selects = [
        {
            element: document.getElementById('script-assistant-model-select'),
            placeholder: 'Choose a discovered model...',
            selectedValue: document.getElementById('script-assistant-model')?.value?.trim()
                || this.settingsState.scriptAssistantSettings?.model
                || '',
            models: this.settingsState.scriptAssistantModels || [],
        },
        {
            element: document.getElementById('script-canvas-model-select'),
            placeholder: 'Choose an available analysis model...',
            selectedValue: this.getEffectiveScriptAssistantSettings().model || '',
            models: (() => {
                const effective = this.getEffectiveScriptAssistantSettings();
                if (this.settingsState.scriptAiManagerProviderId === effective.provider_id) {
                    return this.settingsState.scriptAiManagerModels || [];
                }
                return this.settingsState.scriptAssistantModels || [];
            })(),
        },
    ].filter((entry) => entry.element);
    if (!selects.length) return;

    selects.forEach(({ element, placeholder, selectedValue, models }) => {
        const discoveredModels = Array.isArray(models) ? models : [];
        const hasSelectedValue = selectedValue && discoveredModels.some((model) => model.id === selectedValue);
        element.innerHTML = '';
        const placeholderOption = document.createElement('option');
        placeholderOption.value = '';
        placeholderOption.textContent = placeholder;
        element.appendChild(placeholderOption);

        if (selectedValue && !hasSelectedValue) {
            const currentOption = document.createElement('option');
            currentOption.value = selectedValue;
            currentOption.textContent = `${selectedValue} (current, not listed)`;
            element.appendChild(currentOption);
        }

        discoveredModels.forEach((model) => {
            const option = document.createElement('option');
            option.value = model.id;
            const labelParts = [model.label || model.id];
            if (model.params_string) {
                labelParts.push(model.params_string);
            }
            if (model.quantization_label) {
                labelParts.push(model.quantization_label);
            }
            option.textContent = labelParts.join(' | ') + (model.is_loaded ? ' (loaded)' : '');
            element.appendChild(option);
        });

        if (selectedValue) {
            element.value = selectedValue;
        }
    });

    this.updateScriptAssistantLocalModelActions();
};

IndexTTSApp.prototype.updateScriptCanvasModelPickerStatus = function(message = '', type = 'info') {
    const status = document.getElementById('script-canvas-model-status');
    if (!status) return;
    status.textContent = message || 'Uses this project model, or the App Settings default when no project choice is set.';
    status.dataset.status = type;
};

IndexTTSApp.prototype.refreshScriptAssistantProviderSummary = function() {
    const providerBadge = document.getElementById('script-canvas-provider-badge');
    const modelBadge = document.getElementById('script-canvas-model-badge');
    const openSettingsButton = document.getElementById('script-canvas-open-settings-btn');
    const canvasModelSelect = document.getElementById('script-canvas-model-select');
    const settings = this.getEffectiveScriptAssistantSettings();
    const projectSelection = this.getScriptAssistantProjectSelection();
    const preset = this.getScriptAssistantProviderPreset(settings.provider_id);
    const availableModels = this.settingsState.scriptAiManagerProviderId === settings.provider_id
        ? this.settingsState.scriptAiManagerModels
        : this.settingsState.scriptAssistantModels;
    const selectedModel = (availableModels || []).find((model) => model.id === settings.model);

    if (providerBadge) {
        providerBadge.textContent = preset?.label || 'Script provider';
    }

    if (modelBadge) {
        const loadedSuffix = selectedModel?.is_loaded ? ' (loaded)' : '';
        modelBadge.textContent = settings.model
            ? `${projectSelection ? 'Project model' : 'Default model'}: ${settings.model}${loadedSuffix}`
            : 'Pick a model in Model Manager';
    }

    if (canvasModelSelect && settings.model) {
        canvasModelSelect.value = settings.model;
    }

    const idleUnloadStatus = this.getScriptAssistantIdleUnloadStatusText?.(settings.model);
    this.updateScriptCanvasModelPickerStatus(
        idleUnloadStatus
            || (settings.model
                ? `${projectSelection ? 'This project uses' : 'Global default'} ${settings.model}${selectedModel?.is_loaded ? ' (loaded)' : ''}.`
                : 'Pick or refresh an available model in Model Manager before drafting.'),
        idleUnloadStatus || settings.model ? 'success' : 'warning',
    );

    if (openSettingsButton) {
        openSettingsButton.disabled = false;
    }
};

IndexTTSApp.prototype.selectScriptCanvasAssistantModel = async function(modelId) {
    const selectedModelId = String(modelId || '').trim();
    if (!selectedModelId) {
        return null;
    }

    const canvasModelSelect = document.getElementById('script-canvas-model-select');
    if (canvasModelSelect) canvasModelSelect.value = selectedModelId;

    const current = this.getEffectiveScriptAssistantSettings();
    const selection = this.setProjectScriptAssistantSelection({
        provider_id: current.provider_id,
        base_url: current.base_url,
        model: selectedModelId,
    }, { notify: false });
    this.updateScriptCanvasModelPickerStatus(`This project now uses ${selectedModelId}.`, 'success');
    return selection;
};

IndexTTSApp.prototype.refreshScriptCanvasAssistantModels = async function() {
    await this.loadScriptAssistantProviderPresets?.();
    await this.loadScriptAssistantSettings?.();
    const effective = this.getEffectiveScriptAssistantSettings();
    const result = await this.fetchScriptAssistantModels({
        provider_id: effective.provider_id,
        base_url: effective.base_url,
        model: effective.model,
        request_timeout_seconds: effective.request_timeout_seconds || 60,
        local_context_window: effective.local_context_window || 10000,
    });
    if (this.getScriptAssistantProjectSelection()) {
        this.settingsState.scriptAiManagerProviderId = effective.provider_id;
        this.settingsState.scriptAiManagerModels = result.models || [];
    } else {
        this.settingsState.scriptAssistantModels = result.models || [];
    }
    this.populateScriptAssistantModelSelect();
    this.refreshScriptAssistantProviderSummary();
    this.renderScriptAiModelManager?.();
    return result;
};


IndexTTSApp.prototype.loadScriptAssistantProviderPresets = async function(force = false, options = {}) {
    if (!force && Array.isArray(this.settingsState.scriptAssistantProviderPresets) && this.settingsState.scriptAssistantProviderPresets.length) {
        return this.settingsState.scriptAssistantProviderPresets;
    }

    this.settingsState.scriptAssistantProviderPresets = await this.fetchScriptAssistantProviderPresets(options);
    this.populateScriptAssistantProviderPresets();
    this.populateScriptAiManagerProviders?.();
    this.renderScriptAiModelManager?.();
    return this.settingsState.scriptAssistantProviderPresets;
};

IndexTTSApp.prototype.loadScriptAssistantSettings = async function(force = false, options = {}) {
    if (!force && this.settingsState.scriptAssistantSettingsLoaded && this.settingsState.scriptAssistantSettings) {
        this.applyScriptAssistantSettingsToForm(this.settingsState.scriptAssistantSettings);
        this.refreshScriptAssistantProviderSummary();
        this.updateScriptAssistantLocalModelActions();
        return this.settingsState.scriptAssistantSettings;
    }

    await this.loadScriptAssistantProviderPresets(force, options);
    this.settingsState.scriptAssistantSettings = await this.fetchScriptAssistantSettings(options);
    this.settingsState.scriptAssistantSettings = {
        ...this.getDefaultScriptAssistantSettings(),
        ...(this.settingsState.scriptAssistantSettings || {}),
    };
    this.settingsState.scriptAssistantSettingsLoaded = true;
    this.applyScriptAssistantSettingsToForm(this.settingsState.scriptAssistantSettings);
    this.refreshScriptAssistantProviderSummary();
    this.updateScriptAssistantLocalModelActions();
    return this.settingsState.scriptAssistantSettings;
};

IndexTTSApp.prototype.handleScriptAssistantProviderPresetChange = function() {
    const providerSelect = document.getElementById('script-assistant-provider-preset');
    const baseUrlInput = document.getElementById('script-assistant-base-url');
    const clearApiKeyInput = document.getElementById('script-assistant-clear-api-key');
    const preset = this.getScriptAssistantProviderPreset(providerSelect?.value);

    if (preset && baseUrlInput && preset.base_url) {
        baseUrlInput.value = preset.base_url;
    }
    if (clearApiKeyInput) {
        clearApiKeyInput.checked = false;
    }

    this.updateScriptAssistantProviderHelp(providerSelect?.value);
    this.updateScriptAssistantLocalModelActions();
};

IndexTTSApp.prototype.saveScriptAssistantSettings = async function() {
    const payload = this.readScriptAssistantSettingsForm();
    const savedSettings = await this.updateScriptAssistantSettings(payload);
    this.settingsState.scriptAssistantSettings = {
        ...this.getDefaultScriptAssistantSettings(),
        ...(savedSettings || {}),
    };
    this.settingsState.scriptAssistantSettingsLoaded = true;
    this.applyScriptAssistantSettingsToForm(this.settingsState.scriptAssistantSettings);
    this.refreshScriptAssistantProviderSummary();
    this.setScriptAssistantStatus('Saved script assistant settings.', 'success');
    this.showNotification('Success', 'Script assistant settings saved', 'success');
    if (!this.isScriptAssistantIdleUnloadEnabled()) {
        this.clearScriptAssistantIdleUnloadTimer();
    }
    this.updateScriptAssistantLocalModelActions();
    return this.settingsState.scriptAssistantSettings;
};

IndexTTSApp.prototype.testScriptAssistantProvider = async function() {
    const payload = this.readScriptAssistantSettingsForm();
    const result = await this.testScriptAssistantProviderRequest(payload);
    this.settingsState.scriptAssistantModels = result.models || this.settingsState.scriptAssistantModels || [];
    this.populateScriptAssistantModelSelect();
    if (result.active_model && !payload.model) {
        const modelInput = document.getElementById('script-assistant-model');
        if (modelInput) {
            modelInput.value = result.active_model;
        }
    }
    this.setScriptAssistantStatus(
        `Connected to ${result.base_url} and found ${result.model_count || 0} model${result.model_count === 1 ? '' : 's'}${typeof result.loaded_model_count === 'number' ? `, ${result.loaded_model_count} loaded` : ''}.`,
        'success',
    );
    this.refreshScriptAssistantProviderSummary();
    this.updateScriptAssistantLocalModelActions();
    this.showNotification('Success', 'Script provider responded', 'success');
    return result;
};

IndexTTSApp.prototype.refreshScriptAssistantModels = async function(options = {}) {
    const {
        suppressNotifications = false,
        suppressErrorNotification = false,
        suppressErrorLog = false,
    } = options;
    const payload = this.readScriptAssistantSettingsForm();
    const modelInfo = await this.fetchScriptAssistantModels(payload, {
        suppressErrorNotification,
        suppressErrorLog,
    });
    this.settingsState.scriptAssistantModels = modelInfo.models || [];
    if (!this.settingsState.scriptAiManagerProviderId && this.isScriptAssistantLocalProvider(payload.provider_id)) {
        this.settingsState.scriptAiManagerProviderId = payload.provider_id;
    }
    if (this.isScriptAssistantLocalProvider(payload.provider_id) && this.settingsState.scriptAiManagerProviderId === payload.provider_id) {
        this.settingsState.scriptAiManagerModels = this.settingsState.scriptAssistantModels.slice();
        this.settingsState.scriptAiManagerStatus = `${this.settingsState.scriptAiManagerModels.length} model${this.settingsState.scriptAiManagerModels.length === 1 ? '' : 's'} available from ${this.getScriptAssistantLocalProviderLabel(payload.provider_id)}.`;
        this.settingsState.scriptAiManagerError = '';
        this.renderScriptAiModelManager?.();
    }
    const loadedModelIds = new Set(
        this.settingsState.scriptAssistantModels
            .filter((model) => model?.id && model.is_loaded)
            .map((model) => model.id),
    );
    if (this.settingsState.scriptAssistantAutoLoadedModelIds instanceof Set) {
        Array.from(this.settingsState.scriptAssistantAutoLoadedModelIds)
            .filter((modelId) => !loadedModelIds.has(modelId))
            .forEach((modelId) => this.forgetScriptAssistantAutoLoadedModel(modelId));
    }
    this.settingsState.scriptAssistantModels.forEach((model) => {
        const autoLoadedInstance = (model.loaded_instances || []).find((instance) => instance?.auto_loaded);
        if (model?.id && autoLoadedInstance) {
            this.rememberScriptAssistantAutoLoadedModel({
                modelId: model.id,
                instanceId: autoLoadedInstance.instance_id || model.id,
            });
        }
    });
    this.populateScriptAssistantModelSelect();

    const modelInput = document.getElementById('script-assistant-model');
    if (modelInput && !modelInput.value.trim() && modelInfo.active_model) {
        modelInput.value = modelInfo.active_model;
        this.populateScriptAssistantModelSelect();
    }

    const count = this.settingsState.scriptAssistantModels.length;
    const loadedCount = Number(modelInfo.loaded_model_count || 0);
    this.setScriptAssistantStatus(
        count
            ? `Loaded ${count} model${count === 1 ? '' : 's'} from the provider${this.isScriptAssistantLocalProvider(payload.provider_id) ? `, ${loadedCount} currently loaded in ${this.getScriptAssistantLocalProviderLabel(payload.provider_id)}.` : '.'}`
            : 'The provider replied, but no models were listed.',
        count ? 'success' : 'warning',
    );
    this.updateScriptCanvasModelPickerStatus(
        count
            ? `${count} available model${count === 1 ? '' : 's'} found${loadedCount ? `, ${loadedCount} loaded` : ''}.`
            : 'No available models were returned by the provider.',
        count ? 'success' : 'warning',
    );
    this.refreshScriptAssistantProviderSummary();
    this.updateScriptAssistantLocalModelActions();
    const selectedModelId = this.getScriptAssistantSelectedModelId();
    if (
        selectedModelId
        && this.isScriptAssistantAutoLoadedModel(selectedModelId)
        && this.isScriptAssistantIdleUnloadEnabled()
        && !this.settingsState.scriptAssistantIdleUnloadTimer
    ) {
        this.scheduleScriptAssistantIdleUnload({ modelId: selectedModelId });
    } else if (this.settingsState.scriptAssistantIdleUnloadModelId && !this.isScriptAssistantModelLoaded(this.settingsState.scriptAssistantIdleUnloadModelId)) {
        this.clearScriptAssistantIdleUnloadTimer({ updateStatus: true });
    }

    if (!suppressNotifications) {
        this.showNotification('Success', count ? 'Model list refreshed' : 'Provider returned no models', count ? 'success' : 'warning');
    }

    return modelInfo;
};

IndexTTSApp.prototype.loadSelectedScriptAssistantModel = async function() {
    const payload = this.readScriptAssistantSettingsForm();
    const selectedModelId = payload.model;

    if (!this.isScriptAssistantLocalProvider(payload.provider_id)) {
        throw new Error('Local model loading is only available for Draft to Take Local Script AI or LM Studio.');
    }
    if (!selectedModelId) {
        throw new Error('Pick a model before trying to load it.');
    }

    const result = await this.loadScriptAssistantModelRequest(payload);
    this.forgetScriptAssistantAutoLoadedModel(selectedModelId, result.instance_id || selectedModelId);
    if (this.settingsState.scriptAssistantIdleUnloadModelId === selectedModelId) {
        this.clearScriptAssistantIdleUnloadTimer();
    }
    this.setScriptAssistantStatus(`Loaded ${result.instance_id || selectedModelId} in ${this.getScriptAssistantLocalProviderLabel(payload.provider_id)}.`, 'success');
    await this.refreshScriptAssistantModels({ suppressNotifications: true });
    this.refreshScriptAssistantProviderSummary();
    this.updateScriptAssistantLocalModelActions();
    this.showNotification('Success', `Loaded ${selectedModelId}`, 'success');
    return result;
};

IndexTTSApp.prototype.unloadCurrentScriptAssistantModel = async function() {
    const payload = this.readScriptAssistantSettingsForm();
    const instanceId = this.getLoadedScriptAssistantInstanceId();

    if (!this.isScriptAssistantLocalProvider(payload.provider_id)) {
        throw new Error('Local model unloading is only available for Draft to Take Local Script AI or LM Studio.');
    }
    if (!instanceId) {
        throw new Error('There is no loaded local script model to unload.');
    }

    const result = await this.unloadScriptAssistantModelRequest({
        ...payload,
        instance_id: instanceId,
    });
    this.forgetScriptAssistantAutoLoadedModel(payload.model, instanceId);
    if (this.settingsState.scriptAssistantIdleUnloadInstanceId === instanceId || this.settingsState.scriptAssistantIdleUnloadModelId === payload.model) {
        this.clearScriptAssistantIdleUnloadTimer();
    }
    this.setScriptAssistantStatus(`Unloaded ${result.instance_id || instanceId} from ${this.getScriptAssistantLocalProviderLabel(payload.provider_id)}.`, 'success');
    await this.refreshScriptAssistantModels({ suppressNotifications: true });
    this.refreshScriptAssistantProviderSummary();
    this.updateScriptAssistantLocalModelActions();
    this.showNotification('Success', `Unloaded ${instanceId}`, 'success');
    return result;
};

IndexTTSApp.prototype.refreshTtsRuntimeStatus = async function(options = {}) {
    const {
        suppressNotifications = false,
        suppressErrorNotification = false,
        suppressErrorLog = false,
    } = options;
    const snapshot = await this.fetchTtsRuntimeStatus({
        suppressErrorNotification,
        suppressErrorLog,
    });
    this.ttsRuntimeStatus = snapshot;
    this.updateTtsRuntimeControls(snapshot);

    if (!suppressNotifications) {
        this.showNotification(
            'Success',
            snapshot.model_loaded ? 'TTS runtime is loaded' : 'TTS runtime is idle',
            'success',
        );
    }

    return snapshot;
};

IndexTTSApp.prototype.unloadTtsRuntime = async function() {
    const snapshot = await this.unloadTtsRuntimeRequest();
    this.ttsRuntimeStatus = snapshot;
    this.updateTtsRuntimeControls(snapshot);
    if (typeof this.checkApiStatus === 'function') {
        await this.checkApiStatus();
    }
    this.showNotification('Success', 'Released the TTS runtime from memory', 'success');
    return snapshot;
};
