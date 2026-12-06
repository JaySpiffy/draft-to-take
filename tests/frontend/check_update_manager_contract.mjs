import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.IndexTTSApp = class IndexTTSApp {};
globalThis.window = { setTimeout, clearTimeout };

await import('../../frontend/src/modules/api.js');
await import('../../frontend/src/modules/updateManager.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const indexHtml = fs.readFileSync(path.join(repoRoot, 'frontend', 'index.html'), 'utf8');
const settingsEvents = fs.readFileSync(
    path.join(repoRoot, 'frontend', 'src', 'modules', 'appSettingsEvents.js'),
    'utf8',
);

assert.match(indexHtml, /id="app-update-section"/);
assert.match(indexHtml, /id="app-update-progress"/);
assert.match(indexHtml, /Download Verified Update/);
assert.match(settingsEvents, /refreshAppUpdateStatus/);
assert.match(settingsEvents, /launchVerifiedAppUpdate/);

const app = new IndexTTSApp();
app.apiRequests = [];
app.apiRequest = async (endpoint, options = {}) => {
    app.apiRequests.push({ endpoint, options });
    return { details: { job: { id: 'update-1' } } };
};

await app.checkForAppUpdate();
await app.startAppUpdateDownload();
await app.installVerifiedAppUpdate('update-1');
assert.deepEqual(app.apiRequests.map((item) => item.endpoint), [
    '/runtime/updates/check',
    '/runtime/updates/download',
    '/runtime/updates/jobs/update-1/install',
]);

console.log('[unit] App updater contract passed.');
