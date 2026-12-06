import assert from 'node:assert/strict';

globalThis.IndexTTSApp = class IndexTTSApp {};
globalThis.window = {
    location: { search: '' },
    localStorage: {
        getItem: () => null,
        setItem: () => {},
    },
};
globalThis.document = {
    getElementById: (id) => {
        const values = {
            'script-canvas-title': { value: 'Project Model Test' },
            'script-canvas-editor': { value: 'Narrator: Keep the project model local.' },
        };
        return values[id] || null;
    },
};

await import('../../frontend/src/modules/appSettings.js');
await import('../../frontend/src/modules/api.js');
await import('../../frontend/src/modules/projectState.js');

const app = new IndexTTSApp();
app.settingsState = {
    scriptAssistantSettings: {
        provider_id: 'draft-local-qwen',
        base_url: 'http://script-llm:8030/v1',
        model: 'global-default.gguf',
    },
    scriptAssistantProviderPresets: [],
    scriptAssistantModels: [],
    scriptAiManagerModels: [],
    scriptAiManagerProviderId: '',
};
app.projectState = {
    currentConversationId: null,
    currentConversationData: null,
    scriptAssistantSelection: {
        provider_id: 'lm-studio-local',
        base_url: 'http://127.0.0.1:1234/v1',
        model: 'project-writer',
    },
    dialogueEngineSelection: {
        provider_id: 'compatible-local',
        base_url: 'http://127.0.0.1:8060',
        model: 'project-dialogue-model',
    },
};
app.scriptCanvasState = { parsedScript: null, conversationScript: [] };
app.layoutState = { currentTab: 'script-canvas' };
app.pronunciationState = { projectEntries: [] };
app.captureGenerationSettings = () => ({});
app.captureScriptCanvasState = () => ({ title: 'Project Model Test' });

assert.equal(app.getEffectiveScriptAssistantSettings().model, 'project-writer');
assert.deepEqual(app.getScriptAssistantRequestProviderSelection(), {
    provider_id: 'lm-studio-local',
    base_url: 'http://127.0.0.1:1234/v1',
    model: 'project-writer',
});

const saved = app.buildProjectSavePayload();
assert.deepEqual(saved.scriptAssistantSelection, app.projectState.scriptAssistantSelection);
assert.deepEqual(saved.dialogueEngineSelection, app.projectState.dialogueEngineSelection);
assert.equal(Object.hasOwn(saved.scriptAssistantSelection, 'api_key'), false);
assert.equal(app.getEffectiveDialogueEngineSelection().model, 'project-dialogue-model');

let request = null;
app.apiRequest = async (endpoint, options) => {
    request = { endpoint, options };
    return { details: { script_text: 'Narrator: Done.' } };
};
await app.requestScriptCanvasDraft({ user_prompt: 'Write one line' });
assert.equal(request.endpoint, '/script-assistant/generate');
assert.deepEqual(JSON.parse(request.options.body).provider_selection, app.projectState.scriptAssistantSelection);

app.timelineState = {
    currentTimelineProjectId: 'timeline-1',
    currentTimelineProject: { project_id: 'timeline-1' },
};
await app.setProjectDialogueEngineSelection(app.projectState.dialogueEngineSelection, {
    persist: false,
    notify: false,
});
assert.equal(request.endpoint, '/timeline/timeline-1/dialogue-engine');
assert.equal(JSON.parse(request.options.body).model, 'project-dialogue-model');
assert.equal(app.timelineState.currentTimelineProject.dialogue_engine_selection.model, 'project-dialogue-model');

app.clearProjectScriptAssistantSelection({ persist: false, notify: false });
assert.equal(app.getEffectiveScriptAssistantSettings().model, 'global-default.gguf');
await app.clearProjectDialogueEngineSelection({ persist: false, notify: false });
assert.equal(app.getEffectiveDialogueEngineSelection().provider_id, 'indextts2');
assert.equal(JSON.parse(request.options.body).provider_id, 'indextts2');

console.log('[unit] Script AI project selection contract passed.');
