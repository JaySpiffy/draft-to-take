import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getScriptCanvasLineEmotionStatus } from '../../frontend/src/modules/scriptCanvasLineTakesShared.js';

globalThis.IndexTTSApp = class IndexTTSApp {};
await import('../../frontend/src/modules/scriptCanvasTimelineSync.js');

// 1. Neutral / speaker-reference delivery badge status (F1)
const ungeneratedDefault = getScriptCanvasLineEmotionStatus({
    segment: {
        segment_id: 'seg-1',
        emotion_control_method: 'from_speaker',
        emotion_vectors: [],
    },
});
assert.equal(ungeneratedDefault.className, 'emotion-missing');
assert.equal(ungeneratedDefault.label, 'Needs emotion');

const generatedNeutral = getScriptCanvasLineEmotionStatus({
    segment: {
        segment_id: 'seg-2',
        emotion_control_method: 'from_speaker',
        audio_filename: 'neutral_line.wav',
        generated: true,
        takes: [
            {
                take_id: 'take-1',
                emotion_controls: { method: 'from_speaker' },
            },
        ],
        active_take_id: 'take-1',
    },
});
assert.equal(generatedNeutral.className, 'emotion-neutral');
assert.equal(generatedNeutral.label, 'Reference voice');

const explicitReferenceDirection = getScriptCanvasLineEmotionStatus({
    segment: {
        segment_id: 'seg-3',
        emotion_control_method: 'from_speaker',
        performance_direction: {
            emotion_control_method: 'from_speaker',
        },
    },
});
assert.equal(explicitReferenceDirection.className, 'emotion-neutral');

// 2. First-entry structure title preservation & flow vocabulary (F2)
function runFirstEntrySync({ chapterInputValue = '', sceneInputValue = '', descriptor = {} }) {
    const elements = {
        'script-canvas-editor': { value: 'Speaker: Opening remark.' },
        'script-canvas-chapter-title': { value: chapterInputValue, disabled: false },
        'script-canvas-title': { value: sceneInputValue, disabled: false },
    };
    globalThis.document = {
        getElementById: (id) => elements[id] || null,
    };

    const app = new IndexTTSApp();
    app.scriptCanvasState = {
        scriptCanvasChapters: [],
        selectedScriptCanvasChapterId: null,
        selectedScriptCanvasSceneId: null,
    };
    app.normalizeScriptCanvasChapters = (list = app.scriptCanvasState.scriptCanvasChapters) => list;
    app.getScriptCanvasCreativeModeDescriptor = () => descriptor;
    app.syncScriptCanvasStructureTitleInputs = ({ chapter, scene }) => {
        elements['script-canvas-chapter-title'].value = chapter.title;
        elements['script-canvas-title'].value = scene.title;
    };

    const created = app.syncActiveScriptCanvasChapterContent();
    assert.equal(created, true);
    return {
        chapter: app.scriptCanvasState.scriptCanvasChapters[0],
        scene: app.scriptCanvasState.scriptCanvasChapters[0].scenes[0],
        elements,
    };
}

const customSpeechEntry = runFirstEntrySync({
    chapterInputValue: 'Welcome',
    sceneInputValue: 'Opening promise',
    descriptor: { chapterTitlePrefix: 'Section', sceneTitlePrefix: 'Beat' },
});
assert.equal(customSpeechEntry.chapter.title, 'Welcome');
assert.equal(customSpeechEntry.scene.title, 'Opening promise');
assert.equal(customSpeechEntry.elements['script-canvas-chapter-title'].value, 'Welcome');
assert.equal(customSpeechEntry.elements['script-canvas-title'].value, 'Opening promise');

const defaultSpeechEntry = runFirstEntrySync({
    chapterInputValue: '',
    sceneInputValue: '',
    descriptor: { chapterTitlePrefix: 'Section', sceneTitlePrefix: 'Beat' },
});
assert.equal(defaultSpeechEntry.chapter.title, 'Section 1');
assert.equal(defaultSpeechEntry.scene.title, 'Beat 1');

// 3. Dark-mode timeline warning semantic token surface (F4)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workflowsCss = fs.readFileSync(
    path.join(__dirname, '..', '..', 'frontend', 'assets', 'css', 'workflows.css'),
    'utf8',
);
assert.match(workflowsCss, /\.script-canvas-timeline-warnings\s*\{[\s\S]*?background:\s*var\(--surface-panel\)/);
assert.match(workflowsCss, /body\.dark-mode\s+\.script-canvas-timeline-warnings\s*\{[\s\S]*?background:\s*var\(--surface-elevated\)/);

// 4. Powerhouse UI simplification contracts (Settings tabs, Transcribe-first Audio Tools, Pacing popover, Offline WebMCP)
const indexHtml = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'index.html'), 'utf8');
const webmcpJs = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', 'modules', 'webmcp.js'), 'utf8');
assert.equal(indexHtml.includes('id="home-onboarding-disclosure"'), true);
assert.equal(indexHtml.includes('id="script-canvas-pacing-popover"'), true);
assert.equal(indexHtml.includes('id="production-studio-project-select"'), true);
assert.equal(indexHtml.includes('data-audio-tools-tab="transcribe"'), true);
assert.equal(indexHtml.includes('data-audio-tools-tab="converter"'), true);
assert.equal(indexHtml.includes('data-settings-tab="models"'), true);
assert.equal(indexHtml.includes('data-settings-tab="writing"'), true);
assert.equal(indexHtml.includes('data-settings-tab="appearance"'), true);
assert.equal(indexHtml.includes('data-settings-tab="updates"'), true);
assert.equal(indexHtml.includes('placeholder="trump_ready"'), false);
assert.equal(indexHtml.includes('placeholder="Trump Lead"'), false);
assert.match(webmcpJs, /External WebMCP loader disabled by default for offline studio startup/);
assert.match(
    workflowsCss,
    /\.voice-library-tabs\.audio-tools-view-tabs,\s*\.voice-library-tabs\.app-settings-category-tabs\s*\{[\s\S]*?order:\s*-1;/,
);
const timelineVisualsJs = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', 'modules', 'timelineVisuals.js'), 'utf8');
assert.match(
    timelineVisualsJs,
    /IndexTTSApp\.prototype\.openVisualStoryboard\s*=\s*async\s*function\(\)\s*\{\s*ensureTimelineState\(this\);\s*this\.setupVisualStoryboardEvents\?\.\(\);/,
);
const voiceLibraryBrowserJs = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', 'modules', 'voiceLibraryBrowser.js'), 'utf8');
const projectStateJs = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', 'modules', 'projectState.js'), 'utf8');
assert.equal(voiceLibraryBrowserJs.includes('Â·'), false);
assert.equal(projectStateJs.includes('Ã¢'), false);

console.log('[unit] Script Canvas quality polish contracts passed.');
