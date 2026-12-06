// IndexTTS2 Core Application Module
class IndexTTSApp {
    constructor() {
        // Use port 8000 for the API backend
        this.apiBaseUrl = '/api';
        this.initializeLayoutState();
        this.initializeSfxState();
        this.initializeSpeakerPrepState();
        this.initializeAudioToolsState();
        this.initializeSettingsState();
        this.initializeVoiceLibraryState();
        this.initializeProjectState();
        this.initializePronunciationState();
        this.initializeTimelineState();
        this.initializeProductionStudioState();
        this.initializeScriptCanvasState();
        this.customMediaPlayer = null;
        this.previewAudioBlobCache = new Map();
        this.previewAudioPrefetchPromises = new Map();
        this.previewAudioBlobCacheLimit = 32;
        this.previewAudioLoadingKey = '';
        this.webMcp = null;
        this.webMcpReady = false;
        this.webMcpInitStarted = false;
        this.webMcpDisabled = false;
        this.isPageUnloading = false;
        document.body.dataset.scriptCanvasAiThread = 'disabled';
        try {
            const savedSectionCollapseState = JSON.parse(localStorage.getItem('indexttsSectionCollapseState') || '{}');
            if (savedSectionCollapseState && typeof savedSectionCollapseState === 'object') {
                this.layoutState.sectionCollapseState = savedSectionCollapseState;
            }
        } catch (error) {
            console.warn('Failed to restore section collapse state:', error);
        }

        try {
            const savedTimelineTrackUiState = JSON.parse(localStorage.getItem('indexttsTimelineTrackUiState') || '{}');
            if (savedTimelineTrackUiState && typeof savedTimelineTrackUiState === 'object') {
                this.timelineState.timelineTrackUiState = savedTimelineTrackUiState;
            }
        } catch (error) {
            console.warn('Failed to restore timeline track UI state:', error);
        }

        try {
            const savedTimelineZoom = Number(localStorage.getItem('indexttsTimelineZoom'));
            if (Number.isFinite(savedTimelineZoom)) {
                this.timelineState.timelinePixelsPerSecond = Math.min(260, Math.max(60, savedTimelineZoom));
            }
        } catch (error) {
            console.warn('Failed to restore timeline zoom:', error);
        }
        
        this.init();
    }

    defineStateAliases(stateKey, propertyNames = []) {
        propertyNames.forEach((propertyName) => {
            Object.defineProperty(this, propertyName, {
                configurable: true,
                enumerable: true,
                get() {
                    return this[stateKey]?.[propertyName];
                },
                set(value) {
                    if (!this[stateKey]) {
                        this[stateKey] = {};
                    }
                    this[stateKey][propertyName] = value;
                },
            });
        });
    }

    initializeLayoutState() {
        this.layoutState = {
            currentPage: 'home',
            currentTab: 'script-canvas',
            lastStudioTab: 'script-canvas',
            studioViewMode: 'hub',
            globalSidebarCollapsed: localStorage.getItem('indexttsSidebarCollapsed') === 'true',
            studioToolMode: 'edit',
            studioToolPanelCollapsed: localStorage.getItem('indexttsStudioToolPanelCollapsed') !== 'false',
            hasExplicitRoute: false,
            pendingTimelineRouteProjectId: null,
            sectionCollapseState: {},
        };
        this.defineStateAliases('layoutState', [
            'currentPage',
            'currentTab',
            'lastStudioTab',
            'studioViewMode',
            'globalSidebarCollapsed',
            'studioToolMode',
            'studioToolPanelCollapsed',
            'hasExplicitRoute',
            'pendingTimelineRouteProjectId',
            'sectionCollapseState',
        ]);
    }

    initializeSfxState() {
        this.sfxState = {
            sfxAssets: [],
            ambienceAssets: [],
            musicAssets: [],
            assetLibraryResponses: {},
            sfxStatus: null,
            sfxStatusLoading: false,
            sfxAssetsLoading: false,
            sfxAssetsLoadError: '',
            sfxBusy: false,
            sfxGenerationStatus: null,
            sfxLibraryMode: 'home',
            sfxLibrarySearch: '',
            sfxLibraryFilter: 'all',
            sfxLibrarySort: 'newest',
            sfxLibraryView: 'compact',
            sfxLibraryVisibleLimit: 60,
            sfxTakes: [],
            selectedSfxAsset: null,
            sfxAssetLibraryPaging: {},
            sfxAssetLibraryReloadTimer: null,
        };
        this.defineStateAliases('sfxState', [
            'sfxAssets',
            'ambienceAssets',
            'musicAssets',
            'assetLibraryResponses',
            'sfxStatus',
            'sfxStatusLoading',
            'sfxAssetsLoading',
            'sfxAssetsLoadError',
            'sfxBusy',
            'sfxGenerationStatus',
            'sfxLibraryMode',
            'sfxLibrarySearch',
            'sfxLibraryFilter',
            'sfxLibrarySort',
            'sfxLibraryView',
            'sfxLibraryVisibleLimit',
            'sfxTakes',
            'selectedSfxAsset',
            'sfxAssetLibraryPaging',
            'sfxAssetLibraryReloadTimer',
        ]);
    }

    initializeSpeakerPrepState() {
        this.speakerPrepState = {
            sourceClips: [],
            selectedSourceClip: null,
            currentSourceClipDiagnostics: null,
            sourceClipDiagnosticsCache: {},
            lastSpeakerPrepResult: null,
        };
        this.defineStateAliases('speakerPrepState', [
            'sourceClips',
            'selectedSourceClip',
            'currentSourceClipDiagnostics',
            'sourceClipDiagnosticsCache',
            'lastSpeakerPrepResult',
        ]);
    }

    initializeAudioToolsState() {
        this.audioToolsState = {
            audioToolFiles: [],
            audioToolResults: [],
            audioToolJob: null,
            audioToolBusy: false,
            audioToolFormats: null,
            transcriptionFile: null,
            transcriptionCapability: null,
            transcriptionJob: null,
            transcriptionResult: null,
            transcriptionRecentJobs: [],
            transcriptionBusy: false,
            transcriptionPollTimer: null,
        };
        this.defineStateAliases('audioToolsState', [
            'audioToolFiles',
            'audioToolResults',
            'audioToolJob',
            'audioToolBusy',
            'audioToolFormats',
            'transcriptionFile',
            'transcriptionCapability',
            'transcriptionJob',
            'transcriptionResult',
            'transcriptionRecentJobs',
            'transcriptionBusy',
            'transcriptionPollTimer',
        ]);
    }

    initializeSettingsState() {
        const routeParams = new URLSearchParams(window.location.search);
        this.settingsState = {
            isDarkMode: localStorage.getItem('darkMode') === 'true',
            pendingSpeakerPacingSettings: [],
            currentConversationDialoguePacingPreset: 'natural',
            routeParams,
            enableApiDebugLogging: routeParams.get('debugApi') === '1'
                || window.localStorage.getItem('indexttsApiDebug') === 'true',
            enableWebMcpDebugLogging: routeParams.get('debugWebMcp') === '1'
                || window.localStorage.getItem('indexttsDebugWebMcp') === 'true',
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
            modelManagerView: 'dialogue',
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
            voiceDesignerManagerProviders: [],
            voiceDesignerManagerLoading: false,
            voiceDesignerManagerStatus: '',
            voiceDesignerManagerError: '',
            voiceDesignerManagerProviderId: 'omnivoice',
            voiceDesignerManagerBaseUrl: 'http://host.docker.internal:8050',
            voiceDesignerManagerModel: '',
            visualManagerProviders: [],
            visualManagerModels: [],
            visualManagerLoading: false,
            visualManagerStatus: '',
            visualManagerError: '',
            visualManagerProviderId: 'comfyui-image-generation',
            visualManagerBaseUrl: 'http://127.0.0.1:8188',
            visualManagerModel: 'z-image-turbo',
            visualManagerProviderStatus: null,
            dialogueManagerProviders: [],
            dialogueManagerProviderStatuses: {},
            dialogueManagerLoading: false,
            dialogueManagerLifecycleAction: '',
            dialogueManagerPollTimer: null,
            dialogueManagerStatus: '',
            dialogueManagerError: '',
            dialogueManagerProviderId: 'indextts2',
            dialogueManagerBaseUrl: 'http://host.docker.internal:8060',
            dialogueManagerModel: '',
            modelPackSnapshot: null,
            modelPackJob: null,
            modelPackStatusLoading: false,
            modelPackPollTimer: null,
            appUpdateSnapshot: null,
            appUpdateJob: null,
            appUpdateLoading: false,
            appUpdatePollTimer: null,
            languageCapabilitySnapshot: null,
            languageCapabilityLoading: false,
            languageCapabilityError: '',
        };
        this.defineStateAliases('settingsState', [
            'isDarkMode',
            'pendingSpeakerPacingSettings',
            'currentConversationDialoguePacingPreset',
            'routeParams',
            'enableApiDebugLogging',
            'enableWebMcpDebugLogging',
            'scriptAssistantSettings',
            'scriptAssistantProviderPresets',
            'scriptAssistantModels',
            'scriptAssistantSettingsLoaded',
            'scriptAssistantAutoLoadedModelIds',
            'scriptAssistantAutoLoadedInstanceIds',
            'scriptAssistantIdleUnloadTimer',
            'scriptAssistantIdleUnloadDeadline',
            'scriptAssistantIdleUnloadModelId',
            'scriptAssistantIdleUnloadInstanceId',
            'scriptAiManagerProviderId',
            'scriptAiManagerModels',
            'scriptAiManagerLoading',
            'scriptAiManagerQuery',
            'scriptAiManagerStatus',
            'scriptAiManagerError',
            'modelCatalogue',
            'voiceDesignerManagerProviders',
            'voiceDesignerManagerLoading',
            'voiceDesignerManagerStatus',
            'voiceDesignerManagerError',
            'voiceDesignerManagerProviderId',
            'voiceDesignerManagerBaseUrl',
            'voiceDesignerManagerModel',
            'visualManagerProviders',
            'visualManagerModels',
            'visualManagerLoading',
            'visualManagerStatus',
            'visualManagerError',
            'visualManagerProviderId',
            'visualManagerBaseUrl',
            'visualManagerModel',
            'visualManagerProviderStatus',
            'modelPackSnapshot',
            'modelPackJob',
            'modelPackStatusLoading',
            'modelPackPollTimer',
            'appUpdateSnapshot',
            'appUpdateJob',
            'appUpdateLoading',
            'appUpdatePollTimer',
            'languageCapabilitySnapshot',
            'languageCapabilityLoading',
            'languageCapabilityError',
        ]);
    }

    initializeVoiceLibraryState() {
        this.voiceLibraryState = {
            speakers: [],
            characterProfiles: [],
            syntheticVoiceStatus: null,
            syntheticVoiceBusy: false,
            syntheticVoiceBaselineBusy: false,
            starterVoicePackBusy: false,
            starterVoicePackProgress: null,
            starterVoicePackDismissed: localStorage.getItem('draftToTakeStarterVoicePackDismissed') === 'true',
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
        };
        this.defineStateAliases('voiceLibraryState', [
            'speakers',
            'characterProfiles',
            'syntheticVoiceStatus',
            'syntheticVoiceBusy',
            'syntheticVoiceBaselineBusy',
            'starterVoicePackBusy',
            'starterVoicePackProgress',
            'starterVoicePackDismissed',
            'speakersLoading',
            'speakersLoadError',
            'assetLibrarySelectedIds',
            'voiceLibraryMode',
            'characterLibraryMode',
            'voiceLibrarySearch',
            'characterLibrarySearch',
            'voiceLibraryFilter',
            'voiceLibraryAttributeFilters',
            'characterLibraryFilter',
            'voiceSourceClipFilter',
            'voiceLibrarySort',
            'characterLibrarySort',
            'voiceSourceClipSort',
            'voiceLibraryView',
            'characterLibraryView',
            'voiceSourceClipView',
            'voiceLibraryVisibleLimit',
            'characterLibraryVisibleLimit',
            'voiceSourceClipVisibleLimit',
            'selectedVoiceLibraryItem',
        ]);
    }

    initializeProjectState() {
        this.projectState = {
            currentConversationId: null,
            conversations: [],
            savedProjects: [],
            generationInterval: null,
            regenerationInterval: null,
            healthStatusInterval: null,
            currentConversationData: null,
            loadedScriptPack: null,
            scriptAssistantSelection: null,
            voiceDesignerSelection: null,
            imageGenerationSelection: null,
            dialogueEngineSelection: null,
            listeningReviews: {},
            lastConcatenationPlanApplied: false,
            draftSessionStorageKey: 'indexttsDraftSessionV1',
            pendingDraftSessionPersist: null,
            restoringDraftSession: false,
            draftSessionRevision: 0,
        };
        this.defineStateAliases('projectState', [
            'currentConversationId',
            'conversations',
            'savedProjects',
            'generationInterval',
            'regenerationInterval',
            'healthStatusInterval',
            'currentConversationData',
            'loadedScriptPack',
            'scriptAssistantSelection',
            'voiceDesignerSelection',
            'imageGenerationSelection',
            'dialogueEngineSelection',
            'listeningReviews',
            'lastConcatenationPlanApplied',
            'draftSessionStorageKey',
            'pendingDraftSessionPersist',
            'restoringDraftSession',
            'draftSessionRevision',
        ]);
    }

    initializePronunciationState() {
        this.pronunciationState = {
            globalEntries: [],
            projectEntries: [],
            selectedScope: 'project',
            editingEntryId: '',
            loading: false,
            saving: false,
            previewResult: null,
        };
    }

    initializeTimelineState() {
        this.timelineState = {
            timelineProjects: [],
            currentTimelineProjectId: null,
            currentTimelineProject: null,
            selectedTimelineTrackId: null,
            selectedTimelineSegmentId: null,
            timelineDragState: null,
            currentTimelineExportFilename: null,
            timelineExportDirty: true,
            timelineWaveformCache: {},
            timelineTrackUiState: {},
            timelinePlaybackAudio: null,
            timelinePlaybackProjectId: null,
            timelinePlaybackCurrentTime: 0,
            timelinePlaybackDuration: 0,
            timelinePlaybackIsPlaying: false,
            timelinePlaybackAnimationFrame: null,
            timelinePlaybackExportStamp: 0,
            timelinePlaybackActiveSegmentIds: new Set(),
            timelinePlaybackLastStatusText: '',
            timelineGenerationState: null,
            currentTimelineExportStamp: 0,
            currentTimelineExportLeadingTrimMs: 0,
            currentTimelineExportTrailingTrimMs: 0,
            timelinePixelsPerSecond: 140,
            timelineUndoStack: [],
            timelineRedoStack: [],
            timelineHistoryBusy: false,
            timelineHistoryProjectId: '',
            timelineTakeComparisonSelections: {},
            timelineExportPackageJob: null,
            timelineExportPackagePreflight: null,
            timelineExportPackageBusy: false,
            timelineExportPackagePollTimer: null,
        };
        this.defineStateAliases('timelineState', [
            'timelineProjects',
            'currentTimelineProjectId',
            'currentTimelineProject',
            'selectedTimelineTrackId',
            'selectedTimelineSegmentId',
            'timelineDragState',
            'currentTimelineExportFilename',
            'timelineExportDirty',
            'timelineWaveformCache',
            'timelineTrackUiState',
            'timelinePlaybackAudio',
            'timelinePlaybackProjectId',
            'timelinePlaybackCurrentTime',
            'timelinePlaybackDuration',
            'timelinePlaybackIsPlaying',
            'timelinePlaybackAnimationFrame',
            'timelinePlaybackExportStamp',
            'timelinePlaybackActiveSegmentIds',
            'timelinePlaybackLastStatusText',
            'timelineGenerationState',
            'currentTimelineExportStamp',
            'currentTimelineExportLeadingTrimMs',
            'currentTimelineExportTrailingTrimMs',
            'timelinePixelsPerSecond',
            'timelineUndoStack',
            'timelineRedoStack',
            'timelineHistoryBusy',
            'timelineHistoryProjectId',
            'timelineTakeComparisonSelections',
            'timelineExportPackageJob',
            'timelineExportPackagePreflight',
            'timelineExportPackageBusy',
            'timelineExportPackagePollTimer',
        ]);
    }

    initializeProductionStudioState() {
        this.productionStudioState = {
            productionStudio: {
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
            },
            loadedProjectId: '',
            activeView: 'elements',
            elementTypeFilter: 'all',
            searchQuery: '',
            selectedElementId: '',
            selectedCastingId: '',
            elementDraft: null,
            castingDraft: null,
            castingStatusFilter: 'all',
            castingVoiceSearch: '',
            castingActorSearch: '',
            visualAssets: [],
            selectedVisualAssetId: '',
            referenceViewLabel: 'front',
            visualAssetSearch: '',
            loading: false,
            saving: false,
            statusMessage: '',
            statusType: 'neutral',
            eventsBound: false,
        };
    }

    initializeScriptCanvasState() {
        const savedVoiceAssignmentView = localStorage.getItem('draftToTakeScriptCanvasVoiceAssignmentView');
        const savedScriptCanvasSplitRaw = localStorage.getItem('indexttsScriptCanvasSplit');
        const savedScriptCanvasSplit = savedScriptCanvasSplitRaw === null ? Number.NaN : Number(savedScriptCanvasSplitRaw);
        const savedScriptCanvasCollapsedPanel = localStorage.getItem('indexttsScriptCanvasCollapsedPanel');
        const savedScriptCanvasTimelineHeightRaw = localStorage.getItem('indexttsScriptCanvasTimelineHeight');
        const savedScriptCanvasTimelineHeight = savedScriptCanvasTimelineHeightRaw === null ? Number.NaN : Number(savedScriptCanvasTimelineHeightRaw);
        const savedScriptCanvasTimelineGapRaw = localStorage.getItem('indexttsScriptCanvasTimelineGapSeconds');
        const savedScriptCanvasTimelineGap = savedScriptCanvasTimelineGapRaw === null ? Number.NaN : Number(savedScriptCanvasTimelineGapRaw);
        const savedScriptCanvasSelectedEditorDock = localStorage.getItem('indexttsScriptCanvasSelectedEditorDock');
        const savedScriptCanvasSelectedInspectorMode = localStorage.getItem('indexttsScriptCanvasSelectedInspectorMode');
        const savedScriptCanvasSourceEditorHeightRaw = localStorage.getItem('indexttsScriptCanvasSourceEditorHeight');
        const savedScriptCanvasSourceEditorHeight = savedScriptCanvasSourceEditorHeightRaw === null ? Number.NaN : Number(savedScriptCanvasSourceEditorHeightRaw);
        let savedVoiceAssignmentAttributeFilters = {};
        try {
            savedVoiceAssignmentAttributeFilters = JSON.parse(localStorage.getItem('draftToTakeScriptCanvasVoiceAssignmentAttributeFilters') || '{}');
        } catch {
            savedVoiceAssignmentAttributeFilters = {};
        }

        this.scriptCanvasState = {
            parsedScript: null,
            conversationScript: [],
            pendingScriptCanvasTimelineSync: null,
            scriptCanvasAbortController: null,
            scriptCanvasAudioQualityReports: new Map(),
            scriptCanvasAutoDetectedEmotionWeightDefault: 0.45,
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
            scriptCanvasCreativeMode: localStorage.getItem('draftToTakeScriptCanvasCreativeMode') || 'script',
            scriptCanvasEpisodeOutline: null,
            scriptCanvasEpisodeTargets: {},
            scriptCanvasGenerationPreset: localStorage.getItem('indexttsScriptCanvasGenerationPreset') || 'balanced',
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
            scriptCanvasSelectedInspectorMode: ['audio', 'visual', 'sfx'].includes(savedScriptCanvasSelectedInspectorMode)
                ? savedScriptCanvasSelectedInspectorMode
                : 'audio',
            scriptCanvasSettingsModalOpen: false,
            scriptCanvasSourceEditorHeight: Number.isFinite(savedScriptCanvasSourceEditorHeight) ? savedScriptCanvasSourceEditorHeight : 112,
            scriptCanvasSourceEditorResizeState: null,
            scriptCanvasSplit: Number.isFinite(savedScriptCanvasSplit) ? savedScriptCanvasSplit : 0.38,
            scriptCanvasTakeFilter: localStorage.getItem('indexttsScriptCanvasTakeFilter') || 'all',
            scriptCanvasTimelineExpanded: localStorage.getItem('indexttsScriptCanvasTimelineExpanded') === 'true',
            scriptCanvasTimelineGapSeconds: Number.isFinite(savedScriptCanvasTimelineGap)
                ? Math.max(0, Math.min(0.5, savedScriptCanvasTimelineGap))
                : 0.04,
            scriptCanvasTimelineHeight: Number.isFinite(savedScriptCanvasTimelineHeight) ? savedScriptCanvasTimelineHeight : 320,
            scriptCanvasTimelineResizeState: null,
            scriptCanvasTimelineSyncInFlight: false,
            scriptCanvasTimelineSyncNoticeKey: '',
            scriptCanvasTimelineSyncTimer: null,
            scriptCanvasMotionPrompt: '',
            scriptCanvasVideoConditioningStrength: 1,
            scriptCanvasVideoProfileId: 'wan2.2-ti2v-5b',
            scriptCanvasVisualCompareTakeId: '',
            scriptCanvasVisualPlanningBusy: false,
            scriptCanvasVoiceAssignmentAttributeFilters: {
                gender: 'all',
                age: 'all',
                pitch: 'all',
                accent: 'all',
                ...savedVoiceAssignmentAttributeFilters,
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
        this.defineStateAliases('scriptCanvasState', [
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
            'scriptCanvasSelectedInspectorMode',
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
            'scriptCanvasMotionPrompt',
            'scriptCanvasVideoConditioningStrength',
            'scriptCanvasVideoProfileId',
            'scriptCanvasVisualCompareTakeId',
            'scriptCanvasVisualPlanningBusy',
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
        ]);
    }

    init() {
        try {
            this.setupEventListeners();
            this.applyInitialRouteState();
            this.applyGlobalSidebarCollapsed();
            this.applyStudioToolPanelState();
            this.switchPage(this.layoutState.currentPage, { initialLoad: true });
            this.checkApiStatus();
            this.projectState.healthStatusInterval = setInterval(() => this.checkApiStatus(), 15000);
            this.applyGenerationPreset('balanced');
            if (typeof this.updateDialoguePacingPresetHelp === 'function') {
                this.updateDialoguePacingPresetHelp('natural');
            }
            if (typeof this.renderSpeakerPacingControls === 'function') {
                this.renderSpeakerPacingControls([]);
            }
            if (typeof this.loadListeningReviewsState === 'function') {
                this.projectState.listeningReviews = this.loadListeningReviewsState();
            }
            this.loadSpeakers({
                includeAssetMetadata: false,
                includeCharacterProfiles: false,
                includeSyntheticStatus: false,
            });
            this.refreshSavedProjects({
                suppressErrorNotification: true,
                suppressErrorLog: true,
                suppressStatusUpdate: true,
            });
            this.setupDarkMode();
            if (typeof this.setupWebMcp === 'function') {
                this.setupWebMcp();
            }
            if (typeof this.restoreDraftSession === 'function') {
                this.restoreDraftSession().catch((error) => {
                    console.error('Failed to restore draft session:', error);
                });
            }
        } catch (error) {
            console.error('IndexTTSApp init() error:', error);
        }
    }
}

// Export the class for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = IndexTTSApp;
} else if (typeof window !== 'undefined') {
    window.IndexTTSApp = IndexTTSApp;
} else {
    console.error('Unable to export IndexTTSApp class - no module or window object available');
}
