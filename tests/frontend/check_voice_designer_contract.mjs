import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');

const indexHtml = fs.readFileSync(path.join(repoRoot, 'frontend', 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(repoRoot, 'frontend', 'src', 'app.js'), 'utf8');
const voiceLibraryEntry = fs.readFileSync(
    path.join(repoRoot, 'frontend', 'src', 'modules', 'voiceLibrary.js'),
    'utf8',
);
const voiceLibraryData = fs.readFileSync(
    path.join(repoRoot, 'frontend', 'src', 'modules', 'voiceLibraryData.js'),
    'utf8',
);
const voiceLibrarySynthetic = fs.readFileSync(
    path.join(repoRoot, 'frontend', 'src', 'modules', 'voiceLibrarySynthetic.js'),
    'utf8',
);
const appSettings = fs.readFileSync(
    path.join(repoRoot, 'frontend', 'src', 'modules', 'appSettings.js'),
    'utf8',
);
const projectState = fs.readFileSync(
    path.join(repoRoot, 'frontend', 'src', 'modules', 'projectState.js'),
    'utf8',
);

const buildVersion = appJs.match(/FRONTEND_BUILD_VERSION = '([^']+)'/)?.[1];
assert.ok(buildVersion, 'frontend build version must be declared');
assert.match(indexHtml, new RegExp(`src/app\\.js\\?v=${buildVersion}`));
assert.match(indexHtml, /id="synthetic-voice-license-notice"/);
assert.match(indexHtml, /non-commercial/i);
assert.match(voiceLibraryData, /status\.commercial_use === true/);
assert.match(voiceLibraryData, /status\.blocked_reason/);
assert.match(indexHtml, /id="voice-designer-manager-provider"/);
assert.match(indexHtml, /id="voice-designer-manager-base-url"/);
assert.match(indexHtml, /id="voice-designer-manager-model"/);
assert.match(appSettings, /normalizeVoiceDesignerProjectSelection/);
assert.match(appSettings, /getVoiceDesignerSelectionQuery/);
assert.match(projectState, /voiceDesignerSelection/);
assert.match(voiceLibrarySynthetic, /provider_selection: providerSelection/);

for (const moduleName of [
    'voiceLibraryShared',
    'voiceLibraryData',
    'voiceLibraryPresentation',
    'voiceLibraryBrowser',
    'voiceLibrarySynthetic',
    'voiceLibraryHome',
]) {
    assert.match(
        voiceLibraryEntry,
        new RegExp(`\\./${moduleName}\\.js\\?v=${buildVersion}`),
        `${moduleName} must share the active cache-bust version`,
    );
}

console.log('[unit] Voice Designer contract passed.');
