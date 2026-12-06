import assert from 'node:assert/strict';

globalThis.IndexTTSApp = class IndexTTSApp {};
globalThis.window = {
    open: () => {},
};
globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    blob: async () => ({ size: 4 }),
});
globalThis.URL = {
    createObjectURL: () => 'blob:preview-audio',
    revokeObjectURL: () => {},
};

class MockAudio {
    constructor() {
        this.paused = true;
        this.currentTime = 0;
        this.src = '';
        this.preload = '';
        this.onended = null;
    }

    play() {
        this.paused = false;
        return Promise.resolve();
    }

    pause() {
        this.paused = true;
    }
}

globalThis.Audio = MockAudio;

await import('../../frontend/src/modules/appShell.js');

const app = new IndexTTSApp();
app.apiBaseUrl = '/api';
const notifications = [];
app.showNotification = (...args) => notifications.push(args);

assert.equal(
    app.getSpeakerPreviewAudioUrl('demo voice.wav'),
    '/api/speakers/demo%20voice.wav/audio',
);

await app.playSpeakerByName('demo voice.wav');
assert.equal(app.previewAudioPlayer.src, '/api/speakers/demo%20voice.wav/audio');
assert.equal(app.previewAudioKey, 'speakers/demo voice.wav');

await app.playVersionAudio('speakers/test.wav', '/api/files/download/speakers/test.wav');
assert.equal(app.previewAudioPlayer.src, '/api/files/download/speakers/test.wav');
assert.equal(app.previewAudioPlayer.paused, false);
assert.equal(app.previewAudioKey, 'speakers/test.wav');

await app.playVersionAudio('speakers/test.wav', '/api/files/download/speakers/test.wav');
assert.equal(app.previewAudioPlayer.paused, true);
assert.equal(app.previewAudioPlayer.currentTime, 0);

await app.playVersionAudio('', '');
assert.equal(notifications.at(-1)?.[0], 'Warning');

const cachedUrl = await app.preloadVersionAudio('speakers/cached.wav', '/api/files/download/speakers/cached.wav');
assert.equal(cachedUrl, 'blob:preview-audio');
await app.playVersionAudio('speakers/cached.wav', '/api/files/download/speakers/cached.wav');
assert.equal(app.previewAudioPlayer.src, 'blob:preview-audio');

console.log('Audio preview helper checks passed');
