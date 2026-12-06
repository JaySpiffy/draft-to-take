import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.IndexTTSApp = class IndexTTSApp {};

const elements = new Map();
globalThis.document = {
    getElementById(id) {
        if (!elements.has(id)) {
            elements.set(id, { textContent: '', dataset: {} });
        }
        return elements.get(id);
    },
};

await import('../../frontend/src/modules/api.js');
await import('../../frontend/src/modules/languageCapabilities.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const indexHtml = fs.readFileSync(path.join(repoRoot, 'frontend', 'index.html'), 'utf8');
const settingsEvents = fs.readFileSync(
    path.join(repoRoot, 'frontend', 'src', 'modules', 'appSettingsEvents.js'),
    'utf8',
);
const scriptCanvasPlacement = fs.readFileSync(
    path.join(repoRoot, 'frontend', 'src', 'modules', 'scriptCanvasTimelinePlacementActions.js'),
    'utf8',
);

assert.match(indexHtml, /id="language-readiness-section"/);
assert.match(indexHtml, /id="language-production-status"/);
assert.match(indexHtml, /Voice Designer and production dialogue are separate stages/);
assert.match(settingsEvents, /refreshLanguageCapabilities/);
assert.match(scriptCanvasPlacement, /production_language:\s*'en'/);

const app = new IndexTTSApp();
app.settingsState = {
    languageCapabilitySnapshot: {
        production_dialogue: {
            engine_name: 'IndexTTS2',
            unsupported_language_behavior: 'blocked',
            supported_languages: [
                { code: 'en', label: 'English', production_ready: true },
            ],
        },
        prepared_voice_design: {
            engine_name: 'OmniVoice',
            notice: 'Prepared voices do not expand production language support.',
        },
        future_dubbing: {
            enabled: false,
            reason: 'No multilingual production engine is validated.',
        },
    },
    languageCapabilityLoading: false,
    languageCapabilityError: '',
};

app.renderLanguageCapabilities();

assert.equal(elements.get('language-production-value').textContent, 'English');
assert.equal(elements.get('language-engine-value').textContent, 'IndexTTS2');
assert.equal(elements.get('language-designer-value').textContent, 'OmniVoice');
assert.equal(elements.get('language-dubbing-value').textContent, 'Research only');
assert.equal(elements.get('language-production-status').dataset.state, 'supported');

app.apiRequest = async (endpoint) => {
    assert.equal(endpoint, '/runtime/language-capabilities');
    return { details: app.settingsState.languageCapabilitySnapshot };
};
const snapshot = await app.fetchLanguageCapabilities();
assert.equal(snapshot.production_dialogue.engine_name, 'IndexTTS2');

console.log('[unit] Language capability contract passed.');
