import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..', '..');
const modulePath = path.join(root, 'frontend', 'src', 'modules', 'transcriptionWorkspace.js');
const moduleSource = fs.readFileSync(modulePath, 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'frontend', 'index.html'), 'utf8');
const appSource = fs.readFileSync(path.join(root, 'frontend', 'src', 'app.js'), 'utf8');
const audioToolsSource = fs.readFileSync(
    path.join(root, 'frontend', 'src', 'modules', 'audioTools.js'),
    'utf8',
);
const appShellSource = fs.readFileSync(
    path.join(root, 'frontend', 'src', 'modules', 'appShell.js'),
    'utf8',
);

globalThis.IndexTTSApp = class IndexTTSApp {};
globalThis.document = {
    getElementById() {
        return null;
    },
    querySelectorAll() {
        return [];
    },
    addEventListener() {},
};

await import(`${pathToFileURL(modulePath).href}?test=${Date.now()}`);
const app = new globalThis.IndexTTSApp();

[
    'renderTranscriptionWorkspace',
    'renderTranscriptionReview',
    'loadTranscriptionCapability',
    'loadRecentTranscriptionJobs',
    'openLocalTranscriptionJob',
    'startLocalTranscription',
    'pollTranscriptionJob',
    'cancelLocalTranscription',
    'retryLocalTranscription',
    'saveTranscriptionCorrections',
    'createScriptCanvasDraftFromTranscription',
    'downloadTranscriptionSource',
].forEach((method) => {
    assert.equal(typeof app[method], 'function', `${method} must remain available`);
});

[
    'transcription-file-input',
    'transcription-provider',
    'transcription-language',
    'transcription-task',
    'transcription-diarize-check',
    'transcription-diarization-provider',
    'transcription-diarization-provider-status',
    'transcription-speaker-count',
    'transcription-device',
    'transcription-start-btn',
    'transcription-cancel-btn',
    'transcription-retry-btn',
    'transcription-source-btn',
    'transcription-progress',
    'transcription-warning-list',
    'transcription-speaker-map',
    'transcription-segment-list',
    'transcription-recent-list',
].forEach((id) => assert.match(indexHtml, new RegExp(`id="${id}"`)));

assert.match(indexHtml, /Multilingual local/);
assert.match(indexHtml, /Whisper Large v3 Turbo/);
assert.match(indexHtml, /Translate speech to English/);
assert.match(indexHtml, /Identify editable speaker turns/);
assert.match(indexHtml, /pyannote Community-1 \(optional gated\)/);
assert.match(indexHtml, /Source audio is preserved before model work begins/);
assert.match(indexHtml, /Correct words and readable speaker roles/);
assert.match(indexHtml, /Create Script Canvas Draft/);
assert.match(indexHtml, /Retry Preserved Source/);
assert.match(indexHtml, /Recent transcriptions/);

assert.match(appSource, /transcriptionWorkspace\.js/);
assert.match(audioToolsSource, /setupTranscriptionWorkspaceEvents/);
assert.match(audioToolsSource, /renderTranscriptionWorkspace/);
assert.match(appShellSource, /loadTranscriptionCapability/);

assert.match(moduleSource, /\/transcription\/capabilities/);
assert.match(moduleSource, /\/transcription\/jobs/);
assert.match(moduleSource, /open-job/);
assert.match(moduleSource, /\/cancel/);
assert.match(moduleSource, /\/retry/);
assert.match(moduleSource, /\/result/);
assert.match(moduleSource, /\/script-draft/);
assert.match(moduleSource, /\/source/);
assert.match(moduleSource, /Source preserved\. Local transcription has started/);
assert.match(moduleSource, /provider_id/);
assert.match(moduleSource, /diarization_provider_id/);
assert.match(moduleSource, /syncTranscriptionProviderControls/);
assert.match(moduleSource, /Assign prepared voices after reviewing it/);
assert.match(moduleSource, /this\.startNewProject/);
assert.match(moduleSource, /this\.importScriptCanvasMarkdownText/);
assert.doesNotMatch(
    moduleSource,
    /conversationScript\s*=/,
    'Transcription must not silently overwrite the active Script Canvas draft',
);

console.log('Local transcription frontend contract checks passed.');
