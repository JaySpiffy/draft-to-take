import assert from 'node:assert/strict';

globalThis.IndexTTSApp = function IndexTTSApp() {};

const {
    buildScriptCanvasBookImportChapters,
    buildScriptCanvasBookPageDraftPrompt,
    formatScriptCanvasBookPageAsNarration,
    splitScriptCanvasBookChapterIntoPages,
    splitScriptCanvasBookIntoChapters,
} = await import('../../frontend/src/modules/scriptCanvasBookImport.js');

const sampleBook = `
# The Rain House

## Chapter 1: Arrival
Rain moved upward across the porch. Mira counted each drop twice because the house kept stealing numbers.

The brass knocker pulsed once. It sounded almost polite. It sounded hungry.

## Chapter 2: The Hallway
Inside, the wallpaper breathed in careful rows. Someone behind the stairs whispered Mira's childhood nickname.
`;

const chapters = splitScriptCanvasBookIntoChapters(sampleBook);
assert.equal(chapters.length, 2);
assert.equal(chapters[0].title, 'Chapter 1: Arrival');
assert.equal(chapters[1].title, 'Chapter 2: The Hallway');

const pages = splitScriptCanvasBookChapterIntoPages(chapters[0].text, 250);
assert.equal(pages.length, 1);
assert.ok(pages[0].wordCount > 10);

const narration = formatScriptCanvasBookPageAsNarration(chapters[0].text, 'Storyteller');
assert.match(narration, /^Storyteller: /);
assert.equal(narration.includes('##'), false);

const wrappedNarration = formatScriptCanvasBookPageAsNarration(`Some years ago\u2014never mind how long precisely\u2014having little or no money in my purse,
and nothing particular to interest me on shore,
I thought I would sail about a little and see the watery part of the world.`, 'Storyteller');
const wrappedLines = wrappedNarration.split('\n').map((line) => line.replace(/^Storyteller:\s*/, ''));
assert.equal(wrappedLines.some((line) => line === 'I thought'), false);
assert.equal(wrappedLines.some((line) => line.split(/\s+/).length < 5), false);
assert.match(wrappedLines.join(' '), /on shore, I thought I would sail about/);

const clauseNarration = formatScriptCanvasBookPageAsNarration(
    'Whenever I find myself growing grim about the mouth; whenever it is a damp, drizzly November in my soul; whenever I find myself involuntarily pausing before coffin warehouses, and bringing up the rear of every funeral I meet.',
    'Storyteller',
);
const clauseLines = clauseNarration.split('\n').map((line) => line.replace(/^Storyteller:\s*/, ''));
assert.equal(clauseLines.length > 1, true);
assert.equal(clauseLines.every((line) => line.split(/\s+/).length >= 5), true);
assert.equal(clauseLines.every((line) => /[,;.!?]$/.test(line)), true);

const imported = buildScriptCanvasBookImportChapters({
    text: sampleBook,
    mode: 'adapt',
    targetWords: 250,
    narratorLabel: 'Storyteller',
    narratorVoiceFilename: 'storyteller.wav',
    autoDetectedEmotionWeight: 0.25,
});
assert.equal(imported.length, 2);
assert.equal(imported[0].scenes.length, 1);
assert.equal(imported[0].scenes[0].content, '');
assert.equal(imported[0].scenes[0].sourceText.includes('Rain moved upward'), true);
assert.equal(imported[0].scenes[0].bookImportMode, 'adapt');
assert.equal(imported[0].scenes[0].narratorLabel, 'Storyteller');
assert.equal(imported[0].scenes[0].narratorVoiceFilename, 'storyteller.wav');
assert.equal(imported[0].scenes[0].draftStatus, 'source-ready');

const preserved = buildScriptCanvasBookImportChapters({
    text: sampleBook,
    mode: 'preserve',
    targetWords: 250,
    narratorLabel: 'Storyteller',
});
assert.match(preserved[0].scenes[0].content, /^Storyteller: /);
assert.equal(preserved[0].scenes[0].draftStatus, 'preserved');

const prompt = buildScriptCanvasBookPageDraftPrompt({
    entry: {
        chapter: imported[0],
        scene: imported[0].scenes[0],
    },
    previousScene: null,
    nextScene: imported[1].scenes[0],
    tone: 'quiet horror',
});
assert.match(prompt, /SOURCE PAGE:/);
assert.match(prompt, /Storyteller/);
assert.match(prompt, /quiet horror/);
assert.match(prompt, /Return only clean Speaker: text rows/);

const narratorInput = { value: 'Narrator' };
const narratorVoiceName = { textContent: '' };
const narratorVoiceDetail = { textContent: '' };
const narratorVoiceButton = { innerHTML: '' };
globalThis.document = {
    getElementById(id) {
        return {
            'script-canvas-book-narrator': narratorInput,
            'script-canvas-book-narrator-voice-name': narratorVoiceName,
            'script-canvas-book-narrator-voice-detail': narratorVoiceDetail,
            'script-canvas-book-narrator-voice-btn': narratorVoiceButton,
        }[id] || null;
    },
};
const app = new globalThis.IndexTTSApp();
app.scriptCanvasState = { scriptCanvasBookImportState: {} };
app.getScriptCanvasAssignedVoiceForLabel = (label) => ({
    label,
    assignedVoiceLabel: 'Prepared Story Voice',
    filename: 'prepared-story-voice.wav',
});
app.renderScriptCanvasBookNarratorVoicePicker();
assert.equal(narratorInput.value, 'Narrator');
assert.equal(app.scriptCanvasState.scriptCanvasBookImportState.narratorLabel, 'Narrator');
assert.equal(app.scriptCanvasState.scriptCanvasBookImportState.narratorVoiceLabel, 'Prepared Story Voice');
assert.equal(app.scriptCanvasState.scriptCanvasBookImportState.narratorVoiceFilename, 'prepared-story-voice.wav');
assert.equal(narratorVoiceName.textContent, 'Prepared Story Voice');
assert.match(narratorVoiceDetail.textContent, /Narrator will use prepared-story-voice\.wav/);
assert.match(narratorVoiceButton.innerHTML, /Change narrator voice/);

console.log('[unit] Script Canvas book import passed.');
