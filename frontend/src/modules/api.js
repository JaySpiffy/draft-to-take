// Draft to Take API communication module

// Check if IndexTTSApp is available before trying to extend it
if (typeof IndexTTSApp === 'undefined') {
    console.error('IndexTTSApp is not defined! This is the source of the error.');
}

const ensureApiSfxState = (app) => {
    if (!app.sfxState || typeof app.sfxState !== 'object') {
        app.sfxState = {};
    }
    if (!app.sfxState.assetLibraryResponses || typeof app.sfxState.assetLibraryResponses !== 'object') {
        app.sfxState.assetLibraryResponses = {};
    }
    return app.sfxState;
};

IndexTTSApp.prototype.isSilentBackgroundError = function(error) {
    return Boolean(error?.__indexttsSilent || this.isPageUnloading);
};

IndexTTSApp.prototype.getFriendlyApiErrorMessage = function(message = '', context = {}) {
    const text = String(message || '').trim();
    const lower = text.toLowerCase();
    const endpoint = String(context?.endpoint || '').toLowerCase();
    const status = Number(context?.status || 0);

    if (lower.includes('failed to fetch') || lower.includes('networkerror')) {
        return 'The Draft to Take backend is still starting or not running. Wait a moment, then try again.';
    }

    if (lower.includes('cuda out of memory') || lower.includes('out of memory') || lower.includes('vram')) {
        return 'Your GPU may be out of memory. Try dialogue only first, retry fewer lines, or close other GPU-heavy apps.';
    }

    if (endpoint.includes('/script-assistant/detect-emotions')) {
        if (lower.includes('could not reach the script provider') || lower.includes('script provider')) {
            return 'The local Qwen analysis service is not running yet. Start Full Studio, or run Diagnostics and check the Script LLM logs.';
        }
        if (status === 404 || lower.includes('not found') || lower.includes('model')) {
            return 'Emotion detection needs the local analysis model to finish loading. Open Settings, check the Emotion Model, then try again.';
        }
    }

    if (endpoint.includes('/script-assistant') && (lower.includes('could not reach the script provider') || lower.includes('script provider'))) {
        return 'The local Qwen analysis service is not running yet. Start Full Studio, or run Diagnostics and check the Script LLM logs.';
    }

    if (endpoint.includes('/script-assistant') && (lower.includes('model') || lower.includes('llm') || lower.includes('qwen'))) {
        return 'The local analysis model is not ready yet. Open Settings to load or check the Emotion Model.';
    }

    if (endpoint.includes('/visuals')) {
        if (lower.includes('could not reach comfyui')) {
            return 'ComfyUI is not running at this local address. Start ComfyUI, then check the reviewed workflow files again.';
        }
        if (lower.startsWith('visual generation error:')) {
            return text.replace(/^visual generation error:\s*/i, '');
        }
    }

    if (status === 502 || status === 503 || status === 504) {
        return 'The backend is starting or temporarily busy. Wait a moment, then try again.';
    }

    if (status === 404 && (endpoint.includes('/speakers') || endpoint.includes('/voices'))) {
        return 'The voice library is not ready yet. Wait for the backend to finish starting, then refresh the page.';
    }

    if (status === 404) {
        return 'That app feature is not available from the backend yet. Restart Draft to Take, then try again.';
    }

    return text || 'Something went wrong. Try the action again, or open Diagnostics if it keeps happening.';
};

IndexTTSApp.prototype.getFilenameFromDispositionHeader = function(contentDisposition, fallback = '') {
    if (!contentDisposition) {
        return fallback;
    }

    const utfMatch = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i);
    if (utfMatch?.[1]) {
        try {
            return decodeURIComponent(utfMatch[1]);
        } catch (error) {
            console.warn('Failed to decode UTF-8 filename from Content-Disposition:', error);
        }
    }

    const plainMatch = contentDisposition.match(/filename="?([^\";]+)"?/i);
    if (plainMatch?.[1]) {
        return plainMatch[1];
    }

    return fallback;
};

IndexTTSApp.prototype.downloadFileFromApi = async function(endpoint, preferredFilename, options = {}) {
    const {
        method = 'GET',
        headers = {},
        body,
    } = options;
    const url = endpoint.startsWith('http://') || endpoint.startsWith('https://')
        ? endpoint
        : `${this.apiBaseUrl}${endpoint}`;

    const response = await fetch(url, {
        method,
        headers,
        body,
        cache: 'no-store',
    });

    if (!response.ok) {
        let errorMessage = `Download failed (${response.status} ${response.statusText})`;
        try {
            const contentType = response.headers.get('content-type') || '';
            const rawBody = await response.text();
            if (contentType.includes('application/json') && rawBody) {
                const data = JSON.parse(rawBody);
                errorMessage = data.detail || data.message || errorMessage;
            } else if (rawBody) {
                errorMessage = rawBody;
            }
        } catch (error) {
            console.error('Failed to parse download error response:', error);
        }
        throw new Error(errorMessage);
    }

    const blob = await response.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const filename = preferredFilename
        || this.getFilenameFromDispositionHeader(response.headers.get('content-disposition'), 'download');

    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();

    window.setTimeout(() => {
        window.URL.revokeObjectURL(downloadUrl);
    }, 1000);

    return filename;
};

IndexTTSApp.prototype.startBrowserFileDownload = function(endpoint) {
    const url = endpoint.startsWith('http://') || endpoint.startsWith('https://')
        ? endpoint
        : `${this.apiBaseUrl}${endpoint}`;
    const separator = url.includes('?') ? '&' : '?';
    const downloadUrl = `${url}${separator}_download=${Date.now()}`;
    const frame = document.createElement('iframe');
    frame.src = downloadUrl;
    frame.setAttribute('aria-hidden', 'true');
    frame.style.display = 'none';
    document.body.appendChild(frame);

    window.setTimeout(() => {
        frame.remove();
    }, 60_000);

    return downloadUrl;
};

IndexTTSApp.prototype.checkApiStatus = async function() {
    try {
        const response = await this.apiRequest('/health', {
            suppressErrorNotification: true
        });
        const runtimeDevice = response.runtime_device;
        const requestedDevice = response.requested_device || 'auto';
        const usingDeepSpeed = Boolean(response.using_deepspeed);
        const gpuAvailable = Boolean(response.gpu_available);
        let statusMessage = 'API Connected';

        if (runtimeDevice) {
            let runtimeLabel = response.using_gpu ? `GPU: ${runtimeDevice}` : `CPU fallback: ${runtimeDevice}`;
            if (response.using_gpu && usingDeepSpeed) {
                runtimeLabel += ' + DeepSpeed';
            }
            statusMessage = `API Connected - ${runtimeLabel}`;
        } else if (response.model_loaded === false) {
            if (response.lazy_loading_enabled) {
                statusMessage = gpuAvailable
                    ? `API Connected - GPU ready, TTS idle (loads on demand, requested: ${requestedDevice})`
                    : `API Connected - TTS idle (loads on demand, requested: ${requestedDevice})`;
            } else {
                statusMessage = gpuAvailable
                    ? `API Starting - GPU ready (requested: ${requestedDevice})`
                    : `API Starting - Requested: ${requestedDevice}`;
            }
        }

        this.updateApiStatus(true, statusMessage);
    } catch (error) {
        this.updateApiStatus(false, 'API Disconnected');
    }
};

IndexTTSApp.prototype.updateApiStatus = function(connected, message) {
    const statusIndicator = document.getElementById('api-status');
    const statusDot = statusIndicator.querySelector('.status-dot');
    const statusText = statusIndicator.querySelector('.status-text');

    if (connected) {
        statusDot.classList.add('connected');
        statusDot.classList.remove('error');
        statusText.textContent = message;
    } else {
        statusDot.classList.remove('connected');
        statusDot.classList.add('error');
        statusText.textContent = message;
    }
};

// Emotion Detection API Methods
IndexTTSApp.prototype.detectEmotionFromText = async function(text, batchTexts = null) {
    try {
        let requestBody;

        if (batchTexts && batchTexts.length > 0) {
            requestBody = {
                batch_texts: batchTexts
            };
        } else {
            requestBody = {
                text: text
            };
        }

        const response = await this.apiRequest('/emotion-detection/detect', {
            method: 'POST',
            body: JSON.stringify(requestBody),
            suppressErrorNotification: true
        });

        return response.details;
    } catch (error) {
        console.error('IndexTTS emotion detection failed:', error);
        throw error;
    }
};

IndexTTSApp.prototype.detectScriptAssistantEmotionsForLines = async function(scriptLines = []) {
    const providerSelection = this.getScriptAssistantRequestProviderSelection?.();
    const response = await this.apiRequest('/script-assistant/detect-emotions', {
        method: 'POST',
        body: JSON.stringify({
            lines: (Array.isArray(scriptLines) ? scriptLines : []).map((line) => ({
                speaker_label: line?.speakerLabel || line?.speaker_label || '',
                text: line?.text || '',
            })),
            workflow_mode: this.getScriptCanvasCreativeMode?.() || 'script',
            current_chapter_title: this.getSelectedScriptCanvasChapter?.()?.title || '',
            current_scene_title: this.getSelectedScriptCanvasScene?.(this.getSelectedScriptCanvasChapter?.())?.title || '',
            ...(providerSelection ? { provider_selection: providerSelection } : {}),
        }),
        suppressErrorNotification: true,
    });
    return response.details || {};
};

IndexTTSApp.prototype.requestScriptCanvasClarify = async function(payload, options = {}) {
    const providerSelection = this.getScriptAssistantRequestProviderSelection?.();
    const response = await this.apiRequest('/script-assistant/clarify', {
        method: 'POST',
        body: JSON.stringify({
            ...(payload || {}),
            ...(providerSelection ? { provider_selection: providerSelection } : {}),
        }),
        suppressErrorNotification: true,
        ...options,
    });
    return response.details || {};
};

IndexTTSApp.prototype.getSupportedEmotions = async function() {
    try {
        const response = await this.apiRequest('/emotion-detection/emotions');
        return response.details;
    } catch (error) {
        console.error('Failed to get supported emotions:', error);
        throw error;
    }
};

IndexTTSApp.prototype.detectEmotionsForScript = async function(scriptLines) {
    const normalizeBatchResults = (results) => {
        if (Array.isArray(results?.results)) {
            return results.results;
        }

        if (Array.isArray(results)) {
            return results;
        }

        return results ? [results] : [];
    };

    try {
        if (!scriptLines || scriptLines.length === 0) {
            return [];
        }

        // The backend owns model-aware chunking and keeps the complete scene as
        // context, so sentence continuity can cross internal chunk boundaries.
        return normalizeBatchResults(await this.detectScriptAssistantEmotionsForLines(scriptLines));
    } catch (error) {
        console.error('Qwen script emotion detection failed:', error);
        throw error;
    }
};

IndexTTSApp.prototype.updateScriptAssistantSettings = async function(payload) {
    const response = await this.apiRequest('/script-assistant/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
    });
    return response.details?.settings || null;
};

IndexTTSApp.prototype.testScriptAssistantProviderRequest = async function(payload = null) {
    const options = {
        method: 'POST',
        body: JSON.stringify(payload || {}),
    };
    const response = await this.apiRequest('/script-assistant/test-provider', options);
    return response.details || {};
};

IndexTTSApp.prototype.loadScriptAssistantModelRequest = async function(payload = null) {
    const response = await this.apiRequest('/script-assistant/load-model', {
        method: 'POST',
        body: JSON.stringify(payload || {}),
    });
    return response.details || {};
};

IndexTTSApp.prototype.unloadScriptAssistantModelRequest = async function(payload = null) {
    const response = await this.apiRequest('/script-assistant/unload-model', {
        method: 'POST',
        body: JSON.stringify(payload || {}),
    });
    return response.details || {};
};

IndexTTSApp.prototype.unloadTtsRuntimeRequest = async function() {
    const response = await this.apiRequest('/runtime/tts/unload', {
        method: 'POST',
    });
    return response.details || {};
};

IndexTTSApp.prototype.requestScriptCanvasDraft = async function(payload, options = {}) {
    const providerSelection = this.getScriptAssistantRequestProviderSelection?.();
    const response = await this.apiRequest('/script-assistant/generate', {
        method: 'POST',
        body: JSON.stringify({
            ...(payload || {}),
            ...(providerSelection ? { provider_selection: providerSelection } : {}),
        }),
        ...options,
    });
    return response.details || {};
};

IndexTTSApp.prototype.getGlobalPronunciationsRequest = async function() {
    const response = await this.apiRequest('/pronunciations/global');
    return response.details?.entries || [];
};

IndexTTSApp.prototype.updateGlobalPronunciationsRequest = async function(entries = []) {
    const response = await this.apiRequest('/pronunciations/global', {
        method: 'PUT',
        body: JSON.stringify({ entries }),
    });
    return response.details?.entries || [];
};

IndexTTSApp.prototype.previewPronunciationsRequest = async function(text, projectEntries = []) {
    const response = await this.apiRequest('/pronunciations/preview', {
        method: 'POST',
        body: JSON.stringify({ text, project_entries: projectEntries }),
    });
    return response.details || {};
};

IndexTTSApp.prototype.updateTimelinePronunciationsRequest = async function(projectId, entries = []) {
    const response = await this.apiRequest(`/timeline/${encodeURIComponent(projectId)}/pronunciations`, {
        method: 'PUT',
        body: JSON.stringify({ entries }),
    });
    return response.details || {};
};

IndexTTSApp.prototype.requestScriptCanvasOutline = async function(payload, options = {}) {
    const providerSelection = this.getScriptAssistantRequestProviderSelection?.();
    const response = await this.apiRequest('/script-assistant/outline', {
        method: 'POST',
        body: JSON.stringify({
            ...(payload || {}),
            ...(providerSelection ? { provider_selection: providerSelection } : {}),
        }),
        ...options,
    });
    return response.details || {};
};

IndexTTSApp.prototype.requestScriptCanvasRewrite = async function(payload, options = {}) {
    const providerSelection = this.getScriptAssistantRequestProviderSelection?.();
    const response = await this.apiRequest('/script-assistant/rewrite-selection', {
        method: 'POST',
        body: JSON.stringify({
            ...(payload || {}),
            ...(providerSelection ? { provider_selection: providerSelection } : {}),
        }),
        ...options,
    });
    return response.details || {};
};

IndexTTSApp.prototype.requestScriptCanvasSoundDesign = async function(payload, options = {}) {
    const providerSelection = this.getScriptAssistantRequestProviderSelection?.();
    const response = await this.apiRequest('/script-assistant/suggest-sfx', {
        method: 'POST',
        body: JSON.stringify({
            ...(payload || {}),
            ...(providerSelection ? { provider_selection: providerSelection } : {}),
        }),
        ...options,
    });
    return response.details || {};
};

IndexTTSApp.prototype.requestSfxAssetBatch = async function(payload, options = {}) {
    return this.apiRequest('/sfx/generate-batch', {
        method: 'POST',
        body: JSON.stringify(payload),
        ...options,
    });
};

IndexTTSApp.prototype.getAssetLibraryItemsFromResponse = function(response = {}) {
    return Array.isArray(response?.items) ? response.items : [];
};

IndexTTSApp.prototype.fetchAssetLibrary = async function(assetType = 'all', options = {}) {
    const {
        query = '',
        filter = 'all',
        filterKey = null,
        sort = 'newest',
        offset = 0,
        limit = 80,
        ...requestOptions
    } = options || {};
    const params = new URLSearchParams();
    const setParam = (key, value) => {
        if (value === undefined || value === null || value === '') {
            return;
        }
        params.set(key, String(value));
    };

    setParam('query', query);
    setParam('filter', filterKey || filter || 'all');
    setParam('sort', sort || 'newest');
    setParam('offset', Math.max(0, Number.parseInt(offset, 10) || 0));
    setParam('limit', Math.max(1, Number.parseInt(limit, 10) || 80));

    const safeAssetType = encodeURIComponent(assetType || 'all');
    const queryString = params.toString();
    const response = await this.apiRequest(`/asset-library/${safeAssetType}${queryString ? `?${queryString}` : ''}`, requestOptions);
    const sfxState = ensureApiSfxState(this);
    sfxState.assetLibraryResponses[assetType || 'all'] = response;
    return response;
};

IndexTTSApp.prototype.fetchAndCacheAssetLibrary = async function(assetType = 'all', options = {}) {
    return this.fetchAssetLibrary(assetType, options);
};

IndexTTSApp.prototype.fetchCompleteAssetLibrary = async function(assetType = 'all', options = {}) {
    const {
        limit = 200,
        maxPages = 50,
        ...requestOptions
    } = options || {};
    const normalizedLimit = Math.max(1, Math.min(200, Number.parseInt(limit, 10) || 200));
    const items = [];
    let offset = Math.max(0, Number.parseInt(requestOptions.offset, 10) || 0);
    let lastResponse = null;

    for (let page = 0; page < maxPages; page += 1) {
        lastResponse = await this.fetchAssetLibrary(assetType, {
            ...requestOptions,
            offset,
            limit: normalizedLimit,
        });
        const pageItems = this.getAssetLibraryItemsFromResponse(lastResponse);
        items.push(...pageItems);
        if (!lastResponse?.has_more || pageItems.length === 0) {
            break;
        }
        offset = Number.isFinite(Number(lastResponse.next_offset))
            ? Number(lastResponse.next_offset)
            : offset + normalizedLimit;
    }

    const response = {
        ...(lastResponse || {}),
        items,
        offset: 0,
        loaded_count: items.length,
    };
    const sfxState = ensureApiSfxState(this);
    sfxState.assetLibraryResponses[assetType || 'all'] = response;
    return response;
};

IndexTTSApp.prototype.updateAssetLibraryBulk = async function(payload = {}, options = {}) {
    return this.apiRequest('/asset-library/bulk', {
        method: 'POST',
        body: JSON.stringify(payload || {}),
        ...options,
    });
};

IndexTTSApp.prototype.fetchAssetLibrarySmartViews = async function(assetType = 'all', options = {}) {
    const safeAssetType = encodeURIComponent(assetType || 'all');
    return this.apiRequest(`/asset-library/views/${safeAssetType}`, options);
};

IndexTTSApp.prototype.saveAssetLibrarySmartView = async function(payload = {}, options = {}) {
    return this.apiRequest('/asset-library/views', {
        method: 'POST',
        body: JSON.stringify(payload || {}),
        ...options,
    });
};

IndexTTSApp.prototype.deleteAssetLibrarySmartView = async function(viewId = '', options = {}) {
    const safeViewId = encodeURIComponent(viewId || '');
    return this.apiRequest(`/asset-library/views/${safeViewId}`, {
        method: 'DELETE',
        ...options,
    });
};

// Shared request helper with quiet background/error handling.
IndexTTSApp.prototype.apiRequest = async function(endpoint, options = {}) {
    const url = `${this.apiBaseUrl}${endpoint}`;
    const {
        suppressErrorNotification = false,
        suppressErrorLog = false,
        ...fetchOptions
    } = options;
    const requestMethod = String(fetchOptions.method || 'GET').toUpperCase();
    const defaultOptions = {
        headers: {
            'Content-Type': 'application/json',
        },
        cache: requestMethod === 'GET' ? 'no-store' : 'default',
    };

    try {
        if (this.settingsState?.enableApiDebugLogging) {
            console.log('DEBUG: Making API request to:', url);
            console.log('DEBUG: Request options:', options);
        }

        const response = await fetch(url, { ...defaultOptions, ...fetchOptions });
        const contentType = response.headers.get('content-type') || '';
        const rawBody = await response.text();
        let data = null;

        if (rawBody) {
            if (contentType.includes('application/json')) {
                try {
                    data = JSON.parse(rawBody);
                } catch (parseError) {
                    console.error('Failed to parse JSON response:', parseError, rawBody);
                    throw new Error(`Backend returned invalid JSON (${response.status} ${response.statusText})`);
                }
            } else {
                data = { raw: rawBody };
            }
        }

        if (this.settingsState?.enableApiDebugLogging) {
            console.log('DEBUG: API response status:', response.status);
            console.log('DEBUG: API response data:', data);
        }

        if (!response.ok) {
            let errorMessage = `HTTP error! status: ${response.status}`;

            if (data && data.detail) {
                if (typeof data.detail === 'string') {
                    errorMessage = data.detail;
                } else if (Array.isArray(data.detail)) {
                    errorMessage = data.detail.map((detail) => detail.msg || JSON.stringify(detail)).join('; ');
                } else {
                    errorMessage = JSON.stringify(data.detail);
                }
            } else if (data && data.message) {
                errorMessage = data.message;
            } else if (data && data.error) {
                errorMessage = `Error: ${data.error}`;
            } else if (data && data.details && data.details.error_message) {
                errorMessage = data.details.error_message;
            } else if (response.status === 502 || response.status === 503 || response.status === 504) {
                errorMessage = 'Backend is starting or temporarily unavailable. Please wait a moment and try again.';
            } else if (data && typeof data === 'object' && !data.raw) {
                try {
                    errorMessage = JSON.stringify(data, null, 2);
                } catch (stringifyError) {
                    errorMessage = 'Unknown error occurred';
                }
            } else if (rawBody) {
                errorMessage = `${response.status} ${response.statusText}`;
            }

            if (!suppressErrorLog) {
                console.error('API Error Details:', {
                    status: response.status,
                    data,
                    message: errorMessage,
                });
            }

            const friendlyMessage = this.getFriendlyApiErrorMessage?.(errorMessage, {
                endpoint,
                status: response.status,
            }) || errorMessage;
            const apiError = new Error(friendlyMessage);
            apiError.status = response.status;
            apiError.details = data;
            apiError.rawMessage = errorMessage;
            throw apiError;
        }

        if (contentType.includes('application/json')) {
            return data ?? {};
        }

        if (!rawBody) {
            return {};
        }

        throw new Error(`Expected JSON from API but received ${contentType || 'non-JSON content'}`);
    } catch (error) {
        const shouldSilenceError = suppressErrorNotification
            || suppressErrorLog
            || this.isPageUnloading
            || error?.name === 'AbortError';

        if (shouldSilenceError) {
            try {
                error.__indexttsSilent = true;
            } catch (assignmentError) {
                // Ignore read-only errors on native exception objects.
            }
        }

        if (!error?.__indexttsSilent) {
            console.error('API request failed:', error);
            console.error('Error details:', {
                message: error.message,
                stack: error.stack,
            });
        }

        if (!suppressErrorNotification && !error?.__indexttsSilent && this.showNotification) {
            const friendlyMessage = this.getFriendlyApiErrorMessage?.(error.message, {
                endpoint,
                status: error.status,
            }) || error.message;
            this.showNotification('Needs attention', friendlyMessage, 'error');
            try {
                error.__indexttsNotificationShown = true;
            } catch (assignmentError) {
                // Ignore read-only errors on native exception objects.
            }
        }
        throw error;
    }
};

IndexTTSApp.prototype.fetchScriptAssistantProviderPresets = async function(options = {}) {
    const response = await this.apiRequest('/script-assistant/provider-presets', options);
    return response.details?.provider_presets || [];
};

IndexTTSApp.prototype.fetchScriptAssistantSettings = async function(options = {}) {
    const response = await this.apiRequest('/script-assistant/settings', options);
    return response.details?.settings || null;
};

IndexTTSApp.prototype.fetchScriptAssistantModels = async function(payload = null, options = {}) {
    const response = await this.apiRequest('/script-assistant/models', {
        method: 'POST',
        body: JSON.stringify(payload || {}),
        ...options,
    });
    return response.details || {};
};

IndexTTSApp.prototype.fetchTtsRuntimeStatus = async function(options = {}) {
    const response = await this.apiRequest('/runtime/tts', options);
    return response.details || {};
};

IndexTTSApp.prototype.fetchLanguageCapabilities = async function(options = {}) {
    const response = await this.apiRequest('/runtime/language-capabilities', options);
    return response.details || {};
};

IndexTTSApp.prototype.getProductionStudioStateRequest = async function(projectId, options = {}) {
    const response = await this.apiRequest(
        `/timeline/${encodeURIComponent(projectId)}/production-studio`,
        options,
    );
    return response.production_studio || null;
};

IndexTTSApp.prototype.updateProductionStudioStateRequest = async function(projectId, productionStudio) {
    const response = await this.apiRequest(
        `/timeline/${encodeURIComponent(projectId)}/production-studio`,
        {
            method: 'PUT',
            body: JSON.stringify({ production_studio: productionStudio }),
        },
    );
    return response.production_studio || null;
};

IndexTTSApp.prototype.fetchModelCatalogue = async function(options = {}) {
    const response = await this.apiRequest('/providers/models', options);
    return response.details || { models: [], total: 0 };
};

IndexTTSApp.prototype.fetchModelCatalogueEntry = async function(modelId, options = {}) {
    const response = await this.apiRequest(`/providers/models/${encodeURIComponent(modelId)}`, options);
    return response.details?.model || null;
};

IndexTTSApp.prototype.fetchVisualProviders = async function(options = {}) {
    const response = await this.apiRequest('/visuals/providers', options);
    return response.details || { providers: [] };
};

IndexTTSApp.prototype.fetchVisualModels = async function(selection, options = {}) {
    const response = await this.apiRequest('/visuals/models', {
        method: 'POST',
        body: JSON.stringify({ selection: selection || {} }),
        ...options,
    });
    return response.details || { models: [] };
};

IndexTTSApp.prototype.testVisualProvider = async function(selection, options = {}) {
    const response = await this.apiRequest('/visuals/test', {
        method: 'POST',
        body: JSON.stringify({ selection: selection || {} }),
        ...options,
    });
    return response.details || {};
};

IndexTTSApp.prototype.generateVisualAsset = async function(payload, options = {}) {
    const response = await this.apiRequest('/visuals/generate', {
        method: 'POST',
        body: JSON.stringify(payload || {}),
        ...options,
    });
    return response.details || {};
};

IndexTTSApp.prototype.fetchVisualAssets = async function(options = {}) {
    const response = await this.apiRequest('/visuals/assets', options);
    return response.details || { assets: [], count: 0 };
};

IndexTTSApp.prototype.importVisualAsset = async function(file, options = {}) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.apiRequest('/visuals/assets/import', {
        method: 'POST',
        headers: {},
        body: formData,
        ...options,
    });
    return response.details || {};
};

IndexTTSApp.prototype.fetchVideoProviders = async function(options = {}) {
    const response = await this.apiRequest('/visuals/video/providers', options);
    return response.details || { providers: [] };
};

IndexTTSApp.prototype.fetchVideoModels = async function(selection, options = {}) {
    const response = await this.apiRequest('/visuals/video/models', {
        method: 'POST',
        body: JSON.stringify({ selection: selection || {} }),
        ...options,
    });
    return response.details || { models: [] };
};

IndexTTSApp.prototype.testVideoProvider = async function(selection, options = {}) {
    const response = await this.apiRequest('/visuals/video/test', {
        method: 'POST',
        body: JSON.stringify({ selection: selection || {} }),
        ...options,
    });
    return response.details || {};
};

IndexTTSApp.prototype.generateVideoAsset = async function(payload, options = {}) {
    const response = await this.apiRequest('/visuals/video/generate', {
        method: 'POST',
        body: JSON.stringify(payload || {}),
        ...options,
    });
    return response.details || {};
};

IndexTTSApp.prototype.generateProductionStudioVideoTake = async function(
    projectId,
    shotId,
    payload,
    options = {},
) {
    const response = await this.apiRequest(
        `/timeline/${encodeURIComponent(projectId)}/production-studio/shots/${encodeURIComponent(shotId)}/video-takes`,
        {
            method: 'POST',
            body: JSON.stringify(payload || {}),
            ...options,
        },
    );
    return response.details || {};
};

IndexTTSApp.prototype.prepareProductionStudioContinuityReview = async function(
    projectId,
    shotId,
    payload = {},
    options = {},
) {
    const response = await this.apiRequest(
        `/timeline/${encodeURIComponent(projectId)}/production-studio/shots/${encodeURIComponent(shotId)}/continuity-reviews`,
        {
            method: 'POST',
            body: JSON.stringify(payload || {}),
            ...options,
        },
    );
    return response.details || {};
};

IndexTTSApp.prototype.decideProductionStudioContinuityReview = async function(
    projectId,
    shotId,
    reviewId,
    payload,
    options = {},
) {
    const response = await this.apiRequest(
        `/timeline/${encodeURIComponent(projectId)}/production-studio/shots/${encodeURIComponent(shotId)}/continuity-reviews/${encodeURIComponent(reviewId)}`,
        {
            method: 'PUT',
            body: JSON.stringify(payload || {}),
            ...options,
        },
    );
    return response.details || {};
};

IndexTTSApp.prototype.interruptVideoGeneration = async function(selection, options = {}) {
    const response = await this.apiRequest('/visuals/video/interrupt', {
        method: 'POST',
        body: JSON.stringify({ selection: selection || {} }),
        ...options,
    });
    return response.details || {};
};

IndexTTSApp.prototype.fetchVideoAssets = async function(options = {}) {
    const response = await this.apiRequest('/visuals/video/assets', options);
    return response.details || { assets: [], count: 0 };
};

IndexTTSApp.prototype.exportTimelineVideoRequest = async function(projectId, payload, options = {}) {
    const response = await this.apiRequest(`/timeline/${encodeURIComponent(projectId)}/video-export`, {
        method: 'POST',
        body: JSON.stringify(payload || {}),
        ...options,
    });
    return response;
};

IndexTTSApp.prototype.fetchDialogueProviders = async function(options = {}) {
    const response = await this.apiRequest('/conversation/dialogue-providers', options);
    return response.details || {};
};

IndexTTSApp.prototype.updateTimelineDialogueEngineRequest = async function(projectId, selection) {
    const response = await this.apiRequest(`/timeline/${encodeURIComponent(projectId)}/dialogue-engine`, {
        method: 'PUT',
        body: JSON.stringify(selection || { provider_id: 'indextts2' }),
    });
    return response.details || {};
};

IndexTTSApp.prototype.testDialogueProvider = async function(selection, options = {}) {
    const response = await this.apiRequest('/conversation/dialogue-provider/test', {
        method: 'POST',
        body: JSON.stringify(selection || {}),
        ...options,
    });
    return response.details?.status || {};
};

IndexTTSApp.prototype.manageDialogueProviderLifecycle = async function(selection, action, options = {}) {
    const response = await this.apiRequest('/conversation/dialogue-provider/lifecycle', {
        method: 'POST',
        body: JSON.stringify({ selection: selection || {}, action }),
        ...options,
    });
    return response.details || {};
};

IndexTTSApp.prototype.fetchModelPackStatus = async function(options = {}) {
    const response = await this.apiRequest('/runtime/model-packs', options);
    return response.details || {};
};

IndexTTSApp.prototype.startModelPackInstall = async function(packs = ['full-studio'], options = {}) {
    const response = await this.apiRequest('/runtime/model-packs/install', {
        method: 'POST',
        body: JSON.stringify({ packs }),
        ...options,
    });
    return response.details?.job || null;
};

IndexTTSApp.prototype.startModelPackRemoval = async function(packs = [], options = {}) {
    const response = await this.apiRequest('/runtime/model-packs/remove', {
        method: 'POST',
        body: JSON.stringify({ packs }),
        ...options,
    });
    return response.details?.job || null;
};

IndexTTSApp.prototype.fetchModelPackJob = async function(jobId, options = {}) {
    const response = await this.apiRequest(`/runtime/model-packs/jobs/${encodeURIComponent(jobId)}`, options);
    return response.details?.job || null;
};

IndexTTSApp.prototype.cancelModelPackInstall = async function(jobId, options = {}) {
    const response = await this.apiRequest(`/runtime/model-packs/jobs/${encodeURIComponent(jobId)}/cancel`, {
        method: 'POST',
        ...options,
    });
    return response.details?.job || null;
};

IndexTTSApp.prototype.fetchAppUpdateStatus = async function(options = {}) {
    const response = await this.apiRequest('/runtime/updates', options);
    return response.details || {};
};

IndexTTSApp.prototype.checkForAppUpdate = async function(options = {}) {
    const response = await this.apiRequest('/runtime/updates/check', { method: 'POST', ...options });
    return response.details || {};
};

IndexTTSApp.prototype.startAppUpdateDownload = async function(options = {}) {
    const response = await this.apiRequest('/runtime/updates/download', { method: 'POST', ...options });
    return response.details?.job || null;
};

IndexTTSApp.prototype.fetchAppUpdateJob = async function(jobId, options = {}) {
    const response = await this.apiRequest(`/runtime/updates/jobs/${encodeURIComponent(jobId)}`, options);
    return response.details?.job || null;
};

IndexTTSApp.prototype.cancelAppUpdateDownload = async function(jobId, options = {}) {
    const response = await this.apiRequest(`/runtime/updates/jobs/${encodeURIComponent(jobId)}/cancel`, {
        method: 'POST',
        ...options,
    });
    return response.details?.job || null;
};

IndexTTSApp.prototype.installVerifiedAppUpdate = async function(jobId, options = {}) {
    const response = await this.apiRequest(`/runtime/updates/jobs/${encodeURIComponent(jobId)}/install`, {
        method: 'POST',
        ...options,
    });
    return response.details || {};
};

IndexTTSApp.prototype.fetchAudioQualityReport = async function(filename, options = {}) {
    if (!filename) {
        return null;
    }

    const {
        referenceFilename = '',
        intendedText = '',
        similarityBackend = '',
        suppressErrorNotification = true,
        suppressErrorLog = true,
    } = options;
    const params = new URLSearchParams();
    if (referenceFilename) {
        params.set('reference_filename', referenceFilename);
    }
    if (intendedText) {
        params.set('intended_text', intendedText);
    }
    if (similarityBackend) {
        params.set('similarity_backend', similarityBackend);
    }

    const query = params.toString();
    const response = await this.apiRequest(
        `/speakers-tools/quality-report/${encodeURIComponent(filename)}${query ? `?${query}` : ''}`,
        {
            suppressErrorNotification,
            suppressErrorLog,
        },
    );
    return response.details || null;
};

