// Application settings event binding.
IndexTTSApp.prototype.setAppSettingsTab = function(tabName = 'models') {
    const validTabs = ['models', 'writing', 'appearance', 'updates'];
    const activeTab = validTabs.includes(tabName) ? tabName : 'models';
    if (this.settingsState) {
        this.settingsState.activeSettingsTab = activeTab;
    }
    if (typeof document === 'undefined') {
        return activeTab;
    }
    const container = document.querySelector('#app-settings .app-settings-tabbed-container');
    if (container) {
        container.dataset.activeSettingsTab = activeTab;
    }
    document.querySelectorAll('#app-settings [data-settings-tab]').forEach((button) => {
        const isActive = button.dataset.settingsTab === activeTab;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-selected', String(isActive));
    });
    document.querySelectorAll('#app-settings [data-settings-group]').forEach((section) => {
        const matches = section.dataset.settingsGroup === activeTab;
        section.hidden = !matches;
    });
    return activeTab;
};

IndexTTSApp.prototype.setupAppSettingsEvents = function() {
    document.querySelectorAll('#app-settings [data-settings-tab]').forEach((button) => {
        button.addEventListener('click', () => {
            this.setAppSettingsTab?.(button.dataset.settingsTab || 'models');
        });
    });
    this.setAppSettingsTab?.(this.settingsState?.activeSettingsTab || 'models');

    const providerSelect = document.getElementById('script-assistant-provider-preset');
    const temperatureInput = document.getElementById('script-assistant-temperature');
    const temperatureValue = document.getElementById('script-assistant-temperature-value');
    const modelSelect = document.getElementById('script-assistant-model-select');
    const modelInput = document.getElementById('script-assistant-model');
    const localAutoLoadInput = document.getElementById('script-assistant-local-auto-load');
    const localAutoUnloadInput = document.getElementById('script-assistant-local-auto-unload');
    const aiThreadEnabledInput = document.getElementById('script-assistant-ai-thread-enabled');
    const refreshModelsBtn = document.getElementById('script-assistant-refresh-models-btn');
    const loadModelBtn = document.getElementById('script-assistant-load-model-btn');
    const unloadModelBtn = document.getElementById('script-assistant-unload-model-btn');
    const unloadTtsRuntimeBtn = document.getElementById('tts-runtime-unload-btn');
    const testBtn = document.getElementById('script-assistant-test-btn');
    const saveBtn = document.getElementById('script-assistant-save-btn');
    const scriptAiManagerProvider = document.getElementById('script-ai-manager-provider');
    const scriptAiManagerSearch = document.getElementById('script-ai-manager-search');
    const scriptAiManagerRefresh = document.getElementById('script-ai-manager-refresh-btn');
    const scriptAiManagerTest = document.getElementById('script-ai-manager-test-btn');
    const scriptAiManagerSection = document.getElementById('model-manager-section');
    const modelCatalogueRefresh = document.getElementById('model-catalogue-refresh-btn');
    const modelCatalogueClear = document.getElementById('model-catalogue-clear-btn');
    const modelCatalogueFilterInputs = {
        query: document.getElementById('model-catalogue-search'),
        domain: document.getElementById('model-catalogue-domain'),
        catalogueStatus: document.getElementById('model-catalogue-status-filter'),
        commercialStatus: document.getElementById('model-catalogue-commercial'),
        publisher: document.getElementById('model-catalogue-publisher'),
        language: document.getElementById('model-catalogue-language'),
        maxVramGb: document.getElementById('model-catalogue-vram'),
        maxDownloadGb: document.getElementById('model-catalogue-size'),
    };
    const voiceDesignerManagerProvider = document.getElementById('voice-designer-manager-provider');
    const voiceDesignerManagerBaseUrl = document.getElementById('voice-designer-manager-base-url');
    const voiceDesignerManagerModel = document.getElementById('voice-designer-manager-model');
    const voiceDesignerManagerRefresh = document.getElementById('voice-designer-manager-refresh-btn');
    const voiceDesignerManagerTest = document.getElementById('voice-designer-manager-test-btn');
    const voiceDesignerManagerUse = document.getElementById('voice-designer-manager-use-btn');
    const voiceDesignerManagerReset = document.getElementById('voice-designer-manager-reset-btn');
    const visualManagerBaseUrl = document.getElementById('visual-manager-base-url');
    const visualManagerModel = document.getElementById('visual-manager-model');
    const visualManagerRefresh = document.getElementById('visual-manager-refresh-btn');
    const visualManagerTest = document.getElementById('visual-manager-test-btn');
    const visualManagerUse = document.getElementById('visual-manager-use-btn');
    const visualManagerReset = document.getElementById('visual-manager-reset-btn');
    const dialogueManagerProvider = document.getElementById('dialogue-manager-provider');
    const dialogueManagerBaseUrl = document.getElementById('dialogue-manager-base-url');
    const dialogueManagerModel = document.getElementById('dialogue-manager-model');
    const dialogueManagerRefresh = document.getElementById('dialogue-manager-refresh-btn');
    const dialogueManagerDownload = document.getElementById('dialogue-manager-download-btn');
    const dialogueManagerCancelDownload = document.getElementById('dialogue-manager-cancel-download-btn');
    const dialogueManagerLoad = document.getElementById('dialogue-manager-load-btn');
    const dialogueManagerUnload = document.getElementById('dialogue-manager-unload-btn');
    const dialogueManagerTest = document.getElementById('dialogue-manager-test-btn');
    const dialogueManagerUse = document.getElementById('dialogue-manager-use-btn');
    const dialogueManagerReset = document.getElementById('dialogue-manager-reset-btn');
    const refreshModelPacksBtn = document.getElementById('model-manager-refresh-btn');
    const installFullModelPacksBtn = document.getElementById('model-manager-install-full-btn');
    const cancelModelPackJobBtn = document.getElementById('model-manager-cancel-btn');
    const modelPackList = document.getElementById('model-manager-pack-list');
    const checkAppUpdateBtn = document.getElementById('app-update-check-btn');
    const downloadAppUpdateBtn = document.getElementById('app-update-download-btn');
    const cancelAppUpdateBtn = document.getElementById('app-update-cancel-btn');
    const installAppUpdateBtn = document.getElementById('app-update-install-btn');
    const refreshLanguageCapabilitiesBtn = document.getElementById('language-capability-refresh-btn');

    if (providerSelect) {
        providerSelect.addEventListener('change', () => {
            this.handleScriptAssistantProviderPresetChange();
        });
    }

    if (temperatureInput && temperatureValue) {
        temperatureInput.addEventListener('input', () => {
            temperatureValue.textContent = temperatureInput.value;
        });
    }

    if (modelSelect && modelInput) {
        modelSelect.addEventListener('change', () => {
            if (modelSelect.value) {
                modelInput.value = modelSelect.value;
            }
            this.populateScriptAssistantModelSelect?.();
            this.updateScriptAssistantLocalModelActions();
            this.refreshScriptAssistantProviderSummary();
        });
    }

    if (modelInput) {
        modelInput.addEventListener('input', () => {
            this.populateScriptAssistantModelSelect?.();
            this.updateScriptAssistantLocalModelActions();
            this.refreshScriptAssistantProviderSummary();
        });
    }

    if (localAutoLoadInput) {
        localAutoLoadInput.addEventListener('change', () => {
            this.updateScriptAssistantLocalModelActions();
        });
    }

    if (localAutoUnloadInput) {
        localAutoUnloadInput.addEventListener('change', () => {
            if (!localAutoUnloadInput.checked) {
                this.clearScriptAssistantIdleUnloadTimer?.({ updateStatus: true });
            } else if (this.isScriptAssistantAutoLoadedModel?.()) {
                this.scheduleScriptAssistantIdleUnload?.({});
            }
            this.updateScriptAssistantLocalModelActions();
        });
    }

    if (aiThreadEnabledInput) {
        aiThreadEnabledInput.addEventListener('change', () => {
            this.settingsState.scriptAssistantSettings = {
                ...this.getDefaultScriptAssistantSettings?.(),
                ...(this.settingsState.scriptAssistantSettings || {}),
                script_canvas_ai_thread_enabled: Boolean(aiThreadEnabledInput.checked),
            };
            this.applyScriptCanvasAiThreadPreference?.();
            this.refreshScriptAssistantProviderSummary?.();
        });
    }

    if (refreshModelsBtn) {
        refreshModelsBtn.addEventListener('click', () => {
            this.refreshScriptAssistantModels().catch((error) => {
                console.error('Failed to refresh script assistant models:', error);
            });
        });
    }

    if (loadModelBtn) {
        loadModelBtn.addEventListener('click', () => {
            this.loadSelectedScriptAssistantModel().catch((error) => {
                console.error('Failed to load script assistant model:', error);
            });
        });
    }

    if (unloadModelBtn) {
        unloadModelBtn.addEventListener('click', () => {
            this.unloadCurrentScriptAssistantModel().catch((error) => {
                console.error('Failed to unload script assistant model:', error);
            });
        });
    }

    if (unloadTtsRuntimeBtn) {
        unloadTtsRuntimeBtn.addEventListener('click', () => {
            this.unloadTtsRuntime().catch((error) => {
                console.error('Failed to unload TTS runtime:', error);
            });
        });
    }

    if (testBtn) {
        testBtn.addEventListener('click', () => {
            this.testScriptAssistantProvider().catch((error) => {
                console.error('Failed to test script assistant provider:', error);
            });
        });
    }

    if (saveBtn) {
        saveBtn.addEventListener('click', () => {
            this.saveScriptAssistantSettings().catch((error) => {
                console.error('Failed to save script assistant settings:', error);
            });
        });
    }

    if (scriptAiManagerProvider) {
        scriptAiManagerProvider.addEventListener('change', () => {
            this.settingsState.scriptAiManagerProviderId = scriptAiManagerProvider.value;
            this.settingsState.scriptAiManagerModels = [];
            this.settingsState.scriptAiManagerStatus = 'Provider changed. Refresh to discover its models.';
            this.settingsState.scriptAiManagerError = '';
            this.renderScriptAiModelManager?.();
        });
    }

    if (scriptAiManagerSearch) {
        scriptAiManagerSearch.addEventListener('input', () => {
            this.settingsState.scriptAiManagerQuery = scriptAiManagerSearch.value || '';
            this.renderScriptAiModelManager?.();
        });
    }

    if (scriptAiManagerRefresh) {
        scriptAiManagerRefresh.addEventListener('click', () => {
            this.refreshScriptAiModelManager({ notify: true }).catch((error) => {
                console.error('Failed to refresh Script AI models:', error);
            });
        });
    }

    if (scriptAiManagerTest) {
        scriptAiManagerTest.addEventListener('click', () => {
            this.testScriptAiManagerModel().catch((error) => {
                console.error('Failed to test Script AI provider:', error);
            });
        });
    }

    Object.entries(modelCatalogueFilterInputs).forEach(([key, input]) => {
        if (!input) return;
        const eventName = input.type === 'search' ? 'input' : 'change';
        input.addEventListener(eventName, () => {
            const state = this.getModelCatalogueState?.();
            if (!state) return;
            state.filters[key] = input.value || '';
            this.renderModelCatalogue?.();
        });
    });

    if (modelCatalogueRefresh) {
        modelCatalogueRefresh.addEventListener('click', () => {
            this.refreshModelCatalogue?.({ notify: true }).catch((error) => {
                console.error('Failed to refresh the model catalogue:', error);
            });
        });
    }

    if (modelCatalogueClear) {
        modelCatalogueClear.addEventListener('click', () => {
            const state = this.getModelCatalogueState?.();
            if (!state) return;
            Object.keys(state.filters).forEach((key) => { state.filters[key] = ''; });
            Object.values(modelCatalogueFilterInputs).forEach((input) => {
                if (input) input.value = '';
            });
            this.renderModelCatalogue?.();
        });
    }

    if (scriptAiManagerSection) {
        scriptAiManagerSection.addEventListener('click', (event) => {
            const viewButton = event.target.closest('[data-model-manager-view]');
            if (viewButton) {
                this.setModelManagerView?.(viewButton.dataset.modelManagerView);
                return;
            }
            const catalogueRow = event.target.closest('[data-model-catalogue-id]');
            if (catalogueRow) {
                const state = this.getModelCatalogueState?.();
                if (state) state.selectedId = catalogueRow.dataset.modelCatalogueId || '';
                this.renderModelCatalogue?.();
                return;
            }
            const catalogueOpen = event.target.closest('[data-model-catalogue-open]');
            if (catalogueOpen) {
                this.setModelManagerView?.(catalogueOpen.dataset.modelCatalogueOpen);
                return;
            }
            const voiceProviderButton = event.target.closest('[data-voice-designer-provider]');
            if (voiceProviderButton) {
                this.selectVoiceDesignerManagerProvider?.(voiceProviderButton.dataset.voiceDesignerProvider);
                return;
            }
            const visualProviderButton = event.target.closest('[data-visual-provider]');
            if (visualProviderButton) {
                this.selectVisualManagerProvider?.(visualProviderButton.dataset.visualProvider);
                return;
            }
            const dialogueProviderButton = event.target.closest('[data-dialogue-provider]');
            if (dialogueProviderButton) {
                this.selectDialogueManagerProvider?.(dialogueProviderButton.dataset.dialogueProvider);
                return;
            }
            const button = event.target.closest('[data-script-ai-action]');
            if (!button) return;
            const action = button.dataset.scriptAiAction;
            const modelId = button.dataset.modelId || '';
            const instanceId = button.dataset.instanceId || '';
            const actions = {
                test: () => this.testScriptAiManagerModel(modelId),
                load: () => this.loadScriptAiManagerModel(modelId),
                unload: () => this.unloadScriptAiManagerModel(modelId, instanceId),
                'use-project': () => Promise.resolve(this.useScriptAiManagerModelForProject(modelId)),
                'use-global': () => Promise.resolve(this.clearProjectScriptAssistantSelection()),
            };
            const handler = actions[action];
            if (!handler) return;
            button.disabled = true;
            handler()
                .catch((error) => {
                    console.error(`Script AI model action failed (${action}):`, error);
                })
                .finally(() => {
                    this.renderScriptAiModelManager?.();
                });
        });
        scriptAiManagerSection.addEventListener('keydown', (event) => {
            const currentTab = event.target.closest('[data-model-manager-view]');
            if (!currentTab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            const tabs = Array.from(scriptAiManagerSection.querySelectorAll('[data-model-manager-view]'));
            const currentIndex = tabs.indexOf(currentTab);
            if (currentIndex < 0) return;
            event.preventDefault();
            let nextIndex = currentIndex;
            if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
            if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
            if (event.key === 'Home') nextIndex = 0;
            if (event.key === 'End') nextIndex = tabs.length - 1;
            this.setModelManagerView?.(tabs[nextIndex].dataset.modelManagerView, { focus: true });
        });
    }

    if (voiceDesignerManagerProvider) {
        voiceDesignerManagerProvider.addEventListener('change', () => {
            this.selectVoiceDesignerManagerProvider?.(voiceDesignerManagerProvider.value || 'omnivoice');
        });
    }

    if (voiceDesignerManagerBaseUrl) {
        voiceDesignerManagerBaseUrl.addEventListener('input', () => {
            this.settingsState.voiceDesignerManagerBaseUrl = voiceDesignerManagerBaseUrl.value || '';
        });
    }

    if (voiceDesignerManagerModel) {
        voiceDesignerManagerModel.addEventListener('input', () => {
            this.settingsState.voiceDesignerManagerModel = voiceDesignerManagerModel.value || '';
        });
    }

    if (voiceDesignerManagerRefresh) {
        voiceDesignerManagerRefresh.addEventListener('click', () => {
            this.refreshVoiceDesignerManager({ notify: true }).catch((error) => {
                console.error('Failed to refresh Voice Designer providers:', error);
            });
        });
    }

    if (voiceDesignerManagerTest) {
        voiceDesignerManagerTest.addEventListener('click', () => {
            this.testVoiceDesignerManagerProvider().catch((error) => {
                console.error('Failed to test Voice Designer provider:', error);
            });
        });
    }

    if (voiceDesignerManagerUse) {
        voiceDesignerManagerUse.addEventListener('click', () => {
            Promise.resolve(this.useVoiceDesignerManagerForProject()).catch((error) => {
                this.settingsState.voiceDesignerManagerError = error.message || 'Could not select Voice Designer.';
                this.renderVoiceDesignerManager?.();
            });
        });
    }

    if (voiceDesignerManagerReset) {
        voiceDesignerManagerReset.addEventListener('click', () => {
            this.clearProjectVoiceDesignerSelection();
        });
    }

    if (visualManagerBaseUrl) {
        visualManagerBaseUrl.addEventListener('input', () => {
            this.settingsState.visualManagerBaseUrl = visualManagerBaseUrl.value || '';
            this.settingsState.visualManagerModels = [];
            this.settingsState.visualManagerProviderStatus = null;
            this.settingsState.visualManagerStatus = 'Local URL changed. Test the provider again.';
            this.settingsState.visualManagerError = '';
            this.renderVisualManager?.();
        });
    }
    if (visualManagerModel) {
        visualManagerModel.addEventListener('change', () => {
            this.settingsState.visualManagerModel = visualManagerModel.value || 'z-image-turbo';
            this.settingsState.visualManagerModels = [];
            this.settingsState.visualManagerProviderStatus = null;
            this.settingsState.visualManagerStatus = 'Workflow profile changed. Test the selected profile before using it.';
            this.settingsState.visualManagerError = '';
            this.renderVisualManager?.();
        });
    }
    if (visualManagerRefresh) {
        visualManagerRefresh.addEventListener('click', () => {
            this.checkVisualManagerModels?.({ notify: true }).catch(() => {});
        });
    }
    if (visualManagerTest) {
        visualManagerTest.addEventListener('click', () => {
            this.testVisualManagerProvider?.().catch(() => {});
        });
    }
    if (visualManagerUse) {
        visualManagerUse.addEventListener('click', () => {
            Promise.resolve(this.useVisualManagerForProject?.()).catch((error) => {
                this.settingsState.visualManagerError = error.message || 'Could not select the visual engine.';
                this.renderVisualManager?.();
            });
        });
    }
    if (visualManagerReset) {
        visualManagerReset.addEventListener('click', () => {
            this.clearProjectImageGenerationSelection?.();
        });
    }

    if (dialogueManagerProvider) {
        dialogueManagerProvider.addEventListener('change', () => {
            this.selectDialogueManagerProvider?.(dialogueManagerProvider.value || 'indextts2');
        });
    }
    if (dialogueManagerBaseUrl) {
        dialogueManagerBaseUrl.addEventListener('input', () => {
            this.settingsState.dialogueManagerBaseUrl = dialogueManagerBaseUrl.value || '';
        });
    }
    if (dialogueManagerModel) {
        dialogueManagerModel.addEventListener('input', () => {
            this.settingsState.dialogueManagerModel = dialogueManagerModel.value || '';
        });
    }
    if (dialogueManagerRefresh) {
        dialogueManagerRefresh.addEventListener('click', () => {
            this.refreshDialogueEngineManager({ notify: true }).catch((error) => {
                console.error('Failed to refresh dialogue engines:', error);
            });
        });
    }
    const bindDialogueLifecycleAction = (button, action) => {
        if (!button) return;
        button.addEventListener('click', () => {
            this.runDialogueEngineLifecycleAction?.(action).catch((error) => {
                console.error(`Dialogue engine lifecycle action failed (${action}):`, error);
            });
        });
    };
    bindDialogueLifecycleAction(dialogueManagerDownload, 'download');
    bindDialogueLifecycleAction(dialogueManagerCancelDownload, 'cancel_download');
    bindDialogueLifecycleAction(dialogueManagerLoad, 'load');
    bindDialogueLifecycleAction(dialogueManagerUnload, 'unload');
    if (dialogueManagerTest) {
        dialogueManagerTest.addEventListener('click', () => {
            this.testDialogueEngineManager().catch((error) => {
                console.error('Failed to test dialogue engine:', error);
            });
        });
    }
    if (dialogueManagerUse) {
        dialogueManagerUse.addEventListener('click', () => {
            Promise.resolve(this.useDialogueEngineManagerForProject()).catch((error) => {
                this.settingsState.dialogueManagerError = error.message || 'Could not select dialogue engine.';
                this.renderDialogueEngineManager?.();
            });
        });
    }
    if (dialogueManagerReset) {
        dialogueManagerReset.addEventListener('click', () => {
            Promise.resolve(this.clearProjectDialogueEngineSelection()).catch((error) => {
                this.settingsState.dialogueManagerError = error.message || 'Could not reset the dialogue engine.';
                this.renderDialogueEngineManager?.();
            });
        });
    }

    if (refreshModelPacksBtn) {
        refreshModelPacksBtn.addEventListener('click', () => {
            this.refreshModelPackStatus({ notify: true }).catch((error) => {
                console.error('Failed to refresh model packs:', error);
            });
        });
    }

    if (installFullModelPacksBtn) {
        installFullModelPacksBtn.addEventListener('click', () => {
            this.installOrRepairModelPacks(['full-studio']).catch((error) => {
                console.error('Failed to install Full Studio model packs:', error);
            });
        });
    }

    if (cancelModelPackJobBtn) {
        cancelModelPackJobBtn.addEventListener('click', () => {
            this.cancelActiveModelPackJob().catch((error) => {
                console.error('Failed to cancel model-pack job:', error);
            });
        });
    }

    if (modelPackList) {
        modelPackList.addEventListener('click', (event) => {
            const removeButton = event.target.closest('[data-model-pack-remove]');
            if (removeButton) {
                this.removeOptionalModelPack(
                    removeButton.dataset.modelPackRemove,
                    removeButton.dataset.modelPackLabel,
                ).catch((error) => {
                    console.error('Failed to remove model pack:', error);
                });
                return;
            }
            const button = event.target.closest('[data-model-pack-install]');
            if (!button) return;
            this.installOrRepairModelPacks([button.dataset.modelPackInstall]).catch((error) => {
                console.error('Failed to install model pack:', error);
            });
        });
    }

    if (checkAppUpdateBtn) {
        checkAppUpdateBtn.addEventListener('click', () => {
            this.refreshAppUpdateStatus({ check: true, notify: true }).catch((error) => {
                console.error('Failed to check for updates:', error);
            });
        });
    }

    if (downloadAppUpdateBtn) {
        downloadAppUpdateBtn.addEventListener('click', () => {
            this.downloadVerifiedAppUpdate().catch((error) => {
                console.error('Failed to download update:', error);
            });
        });
    }

    if (cancelAppUpdateBtn) {
        cancelAppUpdateBtn.addEventListener('click', () => {
            this.cancelActiveAppUpdate().catch((error) => {
                console.error('Failed to cancel update download:', error);
            });
        });
    }

    if (installAppUpdateBtn) {
        installAppUpdateBtn.addEventListener('click', () => {
            this.launchVerifiedAppUpdate().catch((error) => {
                console.error('Failed to launch verified update:', error);
            });
        });
    }

    if (refreshLanguageCapabilitiesBtn) {
        refreshLanguageCapabilitiesBtn.addEventListener('click', () => {
            this.refreshLanguageCapabilities({ notify: true }).catch((error) => {
                console.error('Failed to refresh language capabilities:', error);
            });
        });
    }

    if (typeof this.populateScriptAssistantProviderPresets === 'function') {
        this.populateScriptAssistantProviderPresets();
    }
    if (typeof this.populateScriptAiManagerProviders === 'function') {
        this.populateScriptAiManagerProviders();
        this.renderScriptAiModelManager?.();
    }
    this.renderModelManagerViews?.();
    if (typeof this.refreshModelCatalogue === 'function') {
        this.refreshModelCatalogue().catch((error) => {
            console.error('Failed to load the model catalogue:', error);
        });
    }
    if (typeof this.refreshVoiceDesignerManager === 'function') {
        this.refreshVoiceDesignerManager().catch((error) => {
            console.error('Failed to load Voice Designer providers:', error);
        });
    }
    if (typeof this.refreshVisualManager === 'function') {
        this.refreshVisualManager().catch((error) => {
            console.error('Failed to load visual providers:', error);
        });
    }
    if (typeof this.refreshDialogueEngineManager === 'function') {
        this.refreshDialogueEngineManager().catch((error) => {
            console.error('Failed to load production dialogue engines:', error);
        });
    }
    if (typeof this.updateScriptAssistantLocalModelActions === 'function') {
        this.updateScriptAssistantLocalModelActions();
    }
    if (typeof this.updateTtsRuntimeControls === 'function') {
        this.updateTtsRuntimeControls();
    }
    if (typeof this.refreshModelPackStatus === 'function') {
        this.refreshModelPackStatus().catch((error) => {
            console.error('Failed to load model-pack status:', error);
        });
    }
    if (typeof this.refreshAppUpdateStatus === 'function') {
        this.refreshAppUpdateStatus().catch((error) => {
            console.error('Failed to load update status:', error);
        });
    }
    if (typeof this.refreshLanguageCapabilities === 'function') {
        this.refreshLanguageCapabilities().catch((error) => {
            console.error('Failed to load language capabilities:', error);
        });
    }
    if (typeof this.setupPronunciationDictionaryEvents === 'function') {
        this.setupPronunciationDictionaryEvents();
    }
};
