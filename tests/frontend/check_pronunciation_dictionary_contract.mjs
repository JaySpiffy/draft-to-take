import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');

const read = (...parts) => fs.readFileSync(path.join(repoRoot, ...parts), 'utf8');
const indexHtml = read('frontend', 'index.html');
const appJs = read('frontend', 'src', 'app.js');
const pronunciationJs = read('frontend', 'src', 'modules', 'pronunciationDictionary.js');
const settingsEvents = read('frontend', 'src', 'modules', 'appSettingsEvents.js');
const projectState = read('frontend', 'src', 'modules', 'projectState.js');
const draftSession = read('frontend', 'src', 'modules', 'draftSession.js');
const timelineProjects = read('frontend', 'src', 'modules', 'timelineProjects.js');
const lineInteractions = read('frontend', 'src', 'modules', 'scriptCanvasLineTakeInteractions.js');

const buildVersion = appJs.match(/FRONTEND_BUILD_VERSION = '([^']+)'/)?.[1];
assert.ok(buildVersion, 'frontend build version must be declared');
assert.match(indexHtml, new RegExp(`src/app\\.js\\?v=${buildVersion}`));
assert.match(appJs, /modules\/pronunciationDictionary\.js/);

for (const id of [
    'pronunciation-dictionary-section',
    'pronunciation-scope',
    'pronunciation-source',
    'pronunciation-replacement',
    'pronunciation-case-sensitive',
    'pronunciation-whole-word',
    'pronunciation-save-btn',
    'pronunciation-rule-list',
    'pronunciation-preview-text',
    'pronunciation-preview-btn',
    'pronunciation-preview-output',
]) {
    assert.match(indexHtml, new RegExp(`id="${id}"`), `${id} must exist`);
}

assert.match(indexHtml, /Keep the script readable\. Change only what IndexTTS2 hears\./);
assert.match(settingsEvents, /setupPronunciationDictionaryEvents/);
assert.match(projectState, /pronunciationEntries/);
assert.match(projectState, /pronunciationState\.projectEntries/);
assert.match(draftSession, /pronunciationState\.projectEntries/);
assert.match(timelineProjects, /pronunciation_entries/);
assert.match(lineInteractions, /data-script-canvas-line-action="toggle-pronunciation"/);
assert.match(lineInteractions, /Pronunciation off/);
assert.match(pronunciationJs, /pronunciation_enabled/);
assert.doesNotMatch(pronunciationJs, /script-canvas-editor['"]\)\.value\s*=/);

class IndexTTSApp {}
const context = vm.createContext({
    IndexTTSApp,
    crypto: { randomUUID: () => 'generated-id' },
    document: { getElementById: () => null },
    console,
    setTimeout,
    clearTimeout,
});
vm.runInContext(pronunciationJs, context, { filename: 'pronunciationDictionary.js' });

const app = new IndexTTSApp();
app.pronunciationState = {
    globalEntries: [
        { id: 'global-new', source: 'New', replacement: 'Noo', enabled: true, whole_word: true },
        { id: 'global-york', source: 'York', replacement: 'Yawk', enabled: true, whole_word: true },
    ],
    projectEntries: [
        { id: 'project-new-york', source: 'New York', replacement: 'Noo Yawk', enabled: true, whole_word: true },
    ],
};

const matches = app.getPronunciationMatchesForText('New York, New day.');
assert.deepEqual(
    JSON.parse(JSON.stringify(matches.map((entry) => [entry.id, entry.count]))),
    [['project-new-york', 1], ['global-new', 1]],
    'client preview must use deterministic longest-match, non-overlapping rules',
);

app.pronunciationState.projectEntries = [
    { id: 'project-new', source: 'New', replacement: 'Nyu', enabled: true, whole_word: true },
];
assert.deepEqual(
    JSON.parse(JSON.stringify(app.getMergedPronunciationEntries().map((entry) => entry.id))),
    ['global-york', 'project-new'],
    'project rules must override global rules with the same source',
);

console.log('[unit] Pronunciation dictionary contract passed.');
