import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.IndexTTSApp = class IndexTTSApp {};
globalThis.window = {
    confirm: () => true,
    setTimeout,
    clearTimeout,
    location: { search: '' },
    localStorage: { getItem: () => null, setItem: () => {} },
};
globalThis.document = { getElementById: () => null };

await import('../../frontend/src/modules/api.js');
await import('../../frontend/src/modules/appSettings.js');
await import('../../frontend/src/modules/modelManager.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const indexHtml = fs.readFileSync(path.join(repoRoot, 'frontend', 'index.html'), 'utf8');
const settingsEvents = fs.readFileSync(
    path.join(repoRoot, 'frontend', 'src', 'modules', 'appSettingsEvents.js'),
    'utf8',
);

assert.match(indexHtml, /id="model-manager-section"/);
assert.match(indexHtml, /data-model-manager-view="discover"/);
assert.match(indexHtml, /data-model-manager-view="dialogue"[^>]*aria-selected="true"|aria-selected="true"[^>]*data-model-manager-view="dialogue"/);
assert.doesNotMatch(indexHtml, /<option value="adapter_needed">/);
assert.doesNotMatch(indexHtml, /<option value="catalogued">/);
assert.doesNotMatch(indexHtml, /<option value="legacy_blocked">/);
assert.match(indexHtml, /id="model-catalogue-search"/);
assert.match(indexHtml, /id="model-catalogue-domain"/);
assert.match(indexHtml, /id="model-catalogue-commercial"/);
assert.match(indexHtml, /id="model-catalogue-status-filter"/);
assert.match(indexHtml, /id="model-catalogue-publisher"/);
assert.match(indexHtml, /id="model-catalogue-language"/);
assert.match(indexHtml, /id="model-catalogue-vram"/);
assert.match(indexHtml, /id="model-catalogue-size"/);
assert.match(indexHtml, /id="model-catalogue-list"/);
assert.match(indexHtml, /id="model-catalogue-detail"/);
assert.match(indexHtml, /data-model-manager-view="script-ai"/);
assert.match(indexHtml, /data-model-manager-view="voice-designer"/);
assert.match(indexHtml, /data-model-manager-view="visuals"/);
assert.match(indexHtml, /data-model-manager-view="dialogue"/);
assert.match(indexHtml, /data-model-manager-view="installed"/);
assert.match(indexHtml, /id="voice-designer-provider-detail"/);
assert.match(indexHtml, /id="voice-designer-provider-count"/);
assert.match(indexHtml, /id="model-manager-progress"/);
assert.match(indexHtml, /id="model-manager-cancel-btn"/);
assert.match(indexHtml, /id="script-ai-manager-provider"/);
assert.match(indexHtml, /id="script-ai-manager-search"/);
assert.match(indexHtml, /id="script-ai-manager-list"/);
assert.match(indexHtml, /id="voice-designer-manager-provider"/);
assert.match(indexHtml, /id="voice-designer-manager-test-btn"/);
assert.match(indexHtml, /id="voice-designer-manager-use-btn"/);
assert.match(indexHtml, /id="voice-designer-manager-list"/);
assert.match(indexHtml, /id="visual-manager-provider"/);
assert.match(indexHtml, /id="visual-manager-base-url"/);
assert.match(indexHtml, /id="visual-manager-files"/);
assert.match(indexHtml, /id="visual-manager-test-btn"/);
assert.match(indexHtml, /id="visual-manager-use-btn"/);
assert.match(indexHtml, /shared\/images\/generated/);
assert.match(indexHtml, /shared\/data\/project_saves/);
assert.match(indexHtml, /id="dialogue-manager-provider"/);
assert.match(indexHtml, /id="dialogue-manager-test-btn"/);
assert.match(indexHtml, /id="dialogue-manager-use-btn"/);
assert.match(indexHtml, /id="dialogue-manager-download-btn"/);
assert.match(indexHtml, /id="dialogue-manager-cancel-download-btn"/);
assert.match(indexHtml, /id="dialogue-manager-load-btn"/);
assert.match(indexHtml, /id="dialogue-manager-unload-btn"/);
assert.match(indexHtml, /id="dialogue-manager-list"/);
assert.match(settingsEvents, /data-model-pack-install/);
assert.match(settingsEvents, /data-model-pack-remove/);
assert.match(settingsEvents, /data-script-ai-action/);
assert.match(settingsEvents, /data-model-manager-view/);
assert.match(settingsEvents, /data-model-catalogue-id/);
assert.match(settingsEvents, /refreshModelCatalogue/);
assert.match(settingsEvents, /data-voice-designer-provider/);
assert.match(settingsEvents, /refreshVoiceDesignerManager/);
assert.match(settingsEvents, /data-visual-provider/);
assert.match(settingsEvents, /refreshVisualManager/);
assert.match(settingsEvents, /testVisualManagerProvider/);
assert.match(settingsEvents, /data-dialogue-provider/);
assert.match(settingsEvents, /refreshDialogueEngineManager/);
assert.match(
    fs.readFileSync(path.join(repoRoot, 'frontend', 'src', 'modules', 'modelManager.js'), 'utf8'),
    /Unverified licence: Draft to Take has not reviewed/,
);
assert.match(
    fs.readFileSync(path.join(repoRoot, 'frontend', 'src', 'modules', 'modelManager.js'), 'utf8'),
    /Use for Project/,
);
assert.match(
    fs.readFileSync(path.join(repoRoot, 'frontend', 'src', 'modules', 'modelManager.js'), 'utf8'),
    /status\?\.available === false/,
);
assert.match(
    fs.readFileSync(path.join(repoRoot, 'frontend', 'src', 'modules', 'modelManager.js'), 'utf8'),
    /Unsupported controls/,
);
assert.match(
    fs.readFileSync(path.join(repoRoot, 'frontend', 'src', 'modules', 'modelManager.js'), 'utf8'),
    /Primary evidence/,
);

const app = new IndexTTSApp();
assert.equal(
    app.getFriendlyApiErrorMessage(
        'Visual generation error: Could not reach ComfyUI. Start its local server.',
        { endpoint: '/visuals/models', status: 503 },
    ),
    'ComfyUI is not running at this local address. Start ComfyUI, then check the reviewed workflow files again.',
);
app.apiRequests = [];
app.apiRequest = async (endpoint, options = {}) => {
    app.apiRequests.push({ endpoint, options });
    return { details: { job: { id: 'job-1', state: 'queued' } } };
};

assert.equal(app.formatModelPackBytes(5895818637), '5.49 GB');
assert.equal(app.formatModelCatalogueDomains(['sound_effect', 'music']), 'Sound effects / Music');
assert.equal(app.formatModelCatalogueDomains(['image_generation']), 'Image generation');
assert.equal(app.formatModelCatalogueDomains([]), 'Unknown capability');
await app.fetchModelCatalogue();
assert.equal(app.apiRequests[0].endpoint, '/providers/models');
app.apiRequests = [];
await app.startModelPackRemoval(['moss-sfx']);
assert.equal(app.apiRequests[0].endpoint, '/runtime/model-packs/remove');
assert.deepEqual(JSON.parse(app.apiRequests[0].options.body), { packs: ['moss-sfx'] });

app.settingsState = {
    modelCatalogue: {
        models: [
            {
                id: 'small-dialogue',
                display_name: 'Small Dialogue',
                publisher: 'Example',
                domains: ['dialogue'],
                capabilities: ['voice_cloning'],
                languages: ['en'],
                commercial_status: 'allowed',
                catalogue_status: 'qualified',
                resource_requirements: { recommended_vram_gb: 8, download_size_gb: 2 },
            },
            {
                id: 'large-music',
                display_name: 'Large Music',
                publisher: 'Other',
                domains: ['music'],
                capabilities: ['music_generation'],
                languages: [],
                commercial_status: 'noncommercial',
                catalogue_status: 'catalogued',
                resource_requirements: { recommended_vram_gb: 24, download_size_gb: 20 },
            },
        ],
        filters: { domain: 'dialogue', maxVramGb: '16' },
    },
};
assert.deepEqual(app.getFilteredModelCatalogue().map((model) => model.id), ['small-dialogue']);
app.settingsState.modelCatalogue.filters = {};
assert.deepEqual(app.getFilteredModelCatalogue().map((model) => model.id), ['small-dialogue']);

app.settingsState = {
    voiceDesignerManagerProviders: [
        { provider_id: 'omnivoice', implemented: true, selectable: true },
        { provider_id: 'future-provider', implemented: false, selectable: false },
    ],
};
assert.deepEqual(
    app.getVisibleVoiceDesignerManagerProviders().map((provider) => provider.provider_id),
    ['omnivoice'],
);

app.apiRequests = [];
await app.fetchVisualProviders();
assert.equal(app.apiRequests[0].endpoint, '/visuals/providers');
app.apiRequests = [];
await app.fetchVisualModels({
    provider_id: 'comfyui-image-generation',
    base_url: 'http://127.0.0.1:8188',
    model: 'z-image-turbo',
});
assert.equal(app.apiRequests[0].endpoint, '/visuals/models');
assert.equal(JSON.parse(app.apiRequests[0].options.body).selection.model, 'z-image-turbo');

app.projectState = { imageGenerationSelection: null };
const visualSelection = app.setProjectImageGenerationSelection({
    provider_id: 'comfyui-image-generation',
    base_url: 'http://127.0.0.1:8188',
    model: 'z-image-turbo',
}, { persist: false, notify: false });
assert.deepEqual(visualSelection, {
    provider_id: 'comfyui-image-generation',
    base_url: 'http://127.0.0.1:8188',
    model: 'z-image-turbo',
});
assert.equal(app.getImageGenerationProjectSelection().model, 'z-image-turbo');
assert.equal(app.normalizeImageGenerationSelection({
    provider_id: 'unreviewed-provider',
    base_url: 'http://127.0.0.1:8188',
    model: 'anything',
}), null);

app.apiRequests = [];
await app.testDialogueProvider({
    provider_id: 'compatible-local',
    base_url: 'http://127.0.0.1:8060',
    model: 'user/dialogue-model',
});
assert.equal(app.apiRequests[0].endpoint, '/conversation/dialogue-provider/test');
assert.equal(JSON.parse(app.apiRequests[0].options.body).model, 'user/dialogue-model');

app.apiRequests = [];
await app.manageDialogueProviderLifecycle({ provider_id: 'cosyvoice3' }, 'load');
assert.equal(app.apiRequests[0].endpoint, '/conversation/dialogue-provider/lifecycle');
assert.deepEqual(JSON.parse(app.apiRequests[0].options.body), {
    selection: { provider_id: 'cosyvoice3' },
    action: 'load',
});

app.settingsState = {
    dialogueManagerProviderId: 'cosyvoice3',
    dialogueManagerProviders: [{
        provider_id: 'cosyvoice3',
        model_id: 'FunAudioLLM/Fun-CosyVoice3-0.5B-2512',
        lifecycle: ['health', 'download', 'load_on_demand', 'unload'],
        selectable: true,
        runtime_status: {
            available: true,
            model_cached: false,
            model_loaded: false,
            download: { status: 'idle' },
            load: { status: 'idle' },
        },
    }],
};
assert.deepEqual(app.getDialogueManagerSelection(), {
    provider_id: 'cosyvoice3',
    base_url: '',
    model: 'FunAudioLLM/Fun-CosyVoice3-0.5B-2512',
});
assert.deepEqual(app.normalizeDialogueEngineSelection(app.getDialogueManagerSelection()), {
    provider_id: 'cosyvoice3',
    base_url: '',
    model: 'FunAudioLLM/Fun-CosyVoice3-0.5B-2512',
});
app.projectState = { dialogueEngineSelection: app.getDialogueManagerSelection() };
app.settingsState.dialogueManagerProviderStatuses = {};
const cosyControls = app.getDialogueEngineControlCopy();
assert.equal(cosyControls.label, 'CosyVoice3');
assert.equal(cosyControls.usesTranslatedVectors, true);
assert.equal(app.dialogueEngineSupports('emotion_vectors'), true);
assert.equal(app.dialogueEngineSupports('emotion_reference'), false);
assert.equal(app.dialogueEngineSupports('sampling_controls'), false);
assert.match(cosyControls.vectorHelp, /natural-language performance instruction/);

const notInstalled = app.getDialogueManagerLifecycleView(app.settingsState.dialogueManagerProviders[0]);
assert.equal(notInstalled.state, 'not-installed');
assert.equal(notInstalled.canDownload, true);
assert.equal(notInstalled.canUse, false);

app.settingsState.dialogueManagerProviders[0].runtime_status = {
    available: true,
    model_cached: true,
    model_loaded: false,
    download: { status: 'complete', percent: 100 },
    load: { status: 'idle' },
};
const installed = app.getDialogueManagerLifecycleView(app.settingsState.dialogueManagerProviders[0]);
assert.equal(installed.state, 'installed');
assert.equal(installed.canLoad, true);
assert.equal(installed.canUse, true);

app.settingsState.dialogueManagerProviders[0].runtime_status.load = { status: 'loading' };
assert.equal(app.getDialogueManagerLifecycleView(app.settingsState.dialogueManagerProviders[0]).state, 'loading');

app.settingsState.dialogueManagerProviders[0].runtime_status.model_loaded = true;
app.settingsState.dialogueManagerProviders[0].runtime_status.load = { status: 'loaded' };
const loaded = app.getDialogueManagerLifecycleView(app.settingsState.dialogueManagerProviders[0]);
assert.equal(loaded.state, 'loaded');
assert.equal(loaded.canUnload, true);

app.settingsState = {
    dialogueManagerProviderId: 'compatible-local',
    dialogueManagerBaseUrl: 'http://127.0.0.1:8060',
    dialogueManagerModel: 'user/dialogue-model',
    dialogueManagerProviders: [{
        provider_id: 'compatible-local',
        user_managed: true,
        selectable: false,
        lifecycle: ['health'],
        runtime_status: {},
    }],
};
const configuredLocal = app.getDialogueManagerLifecycleView(app.settingsState.dialogueManagerProviders[0]);
assert.equal(configuredLocal.state, 'user-managed');
assert.equal(configuredLocal.canUse, true);
app.settingsState.dialogueManagerModel = '';
assert.equal(app.getDialogueManagerLifecycleView(app.settingsState.dialogueManagerProviders[0]).canUse, false);

app.settingsState = {
    dialogueManagerProviderId: 'cosyvoice3',
    dialogueManagerProviders: [{
        provider_id: 'cosyvoice3',
        model_id: 'FunAudioLLM/Fun-CosyVoice3-0.5B-2512',
        selectable: true,
        lifecycle: ['health', 'download', 'load_on_demand', 'unload'],
        runtime_status: {
            available: true,
            model_cached: true,
            download: { status: 'complete', percent: 100 },
            load: { status: 'idle' },
        },
    }],
    dialogueManagerProviderStatuses: {},
};
app.manageDialogueProviderLifecycle = async () => ({
    status: { available: true, load: { status: 'loading' } },
});
await app.runDialogueEngineLifecycleAction('load');
assert.equal(app.settingsState.dialogueManagerProviders[0].runtime_status.model_cached, true);
assert.equal(app.settingsState.dialogueManagerProviders[0].runtime_status.download.status, 'complete');
assert.equal(app.settingsState.dialogueManagerProviders[0].runtime_status.load.status, 'loading');

app.settingsState.dialogueManagerProviders[0].runtime_status.model_loaded = true;
app.settingsState.dialogueManagerProviders[0].runtime_status.load = { status: 'loaded' };
app.manageDialogueProviderLifecycle = async () => ({
    status: { available: true, model_loaded: false },
});
await app.runDialogueEngineLifecycleAction('unload');
assert.equal(app.settingsState.dialogueManagerProviders[0].runtime_status.model_loaded, false);
assert.equal(app.settingsState.dialogueManagerProviders[0].runtime_status.load.status, 'idle');

app.settingsState.dialogueManagerProviders[0].runtime_status = {
    available: true,
    model_cached: true,
    model_loaded: false,
    load: { status: 'loading', accepted_at: Date.now() / 1000 },
};
app.settingsState.dialogueManagerProviderStatuses.cosyvoice3 = {
    ...app.settingsState.dialogueManagerProviders[0].runtime_status,
};

app.fetchDialogueProviders = async () => ({
    providers: [{
        provider_id: 'cosyvoice3',
        label: 'CosyVoice3',
        model_id: 'FunAudioLLM/Fun-CosyVoice3-0.5B-2512',
        selectable: true,
        lifecycle: ['health', 'download', 'load_on_demand', 'unload'],
        runtime_status: {
            available: false,
            detail: 'Could not reach the compatible local dialogue service: timed out',
        },
    }],
});
await app.refreshDialogueEngineManager({ background: true });
assert.equal(app.settingsState.dialogueManagerProviders[0].runtime_status.available, true);
assert.equal(app.settingsState.dialogueManagerProviders[0].runtime_status.load.status, 'loading');
assert.match(app.settingsState.dialogueManagerProviders[0].runtime_status.transient_status_error, /timed out/);

app.fetchDialogueProviders = async () => ({
    providers: [{
        provider_id: 'cosyvoice3',
        label: 'CosyVoice3',
        model_id: 'FunAudioLLM/Fun-CosyVoice3-0.5B-2512',
        selectable: true,
        lifecycle: ['health', 'download', 'load_on_demand', 'unload'],
        runtime_status: {
            available: true,
            model_cached: true,
            model_loaded: true,
            load: { status: 'loaded' },
        },
    }],
});
await app.refreshDialogueEngineManager({ background: true });
assert.equal(app.settingsState.dialogueManagerProviders[0].runtime_status.load.status, 'loaded');
assert.equal(app.getDialogueManagerLifecycleView(app.settingsState.dialogueManagerProviders[0]).state, 'loaded');

console.log('[unit] Model Manager contract passed.');
