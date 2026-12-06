import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.IndexTTSApp = class IndexTTSApp {};

await import('../../frontend/src/modules/audioTools.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const indexHtml = fs.readFileSync(path.join(repoRoot, 'frontend', 'index.html'), 'utf8');

assert.match(indexHtml, /data-page="audio-tools"/);
assert.match(indexHtml, /id="audio-tools-page"/);
assert.match(indexHtml, /id="audio-tools-file-input"/);
assert.match(indexHtml, /id="audio-tools-download-zip-btn"/);

const app = new IndexTTSApp();
app.apiBaseUrl = '/api';
app.downloads = [];
app.downloadFileFromApi = async (endpoint, preferredFilename) => {
    app.downloads.push({ endpoint, preferredFilename });
};
app.showNotification = () => {};

assert.equal(typeof app.renderAudioToolsPage, 'function');
assert.equal(typeof app.convertAudioToolFiles, 'function');
assert.equal(typeof app.downloadAudioToolOutput, 'function');

await app.downloadAudioToolOutput('job-1', 'converted.mp3');
assert.deepEqual(app.downloads[0], {
    endpoint: '/audio-tools/download/job-1/converted.mp3',
    preferredFilename: 'converted.mp3',
});

app.audioToolJob = { job_id: 'job-2' };
await app.downloadAudioToolZip();
assert.equal(app.downloads[1].endpoint, '/audio-tools/download-zip/job-2');
