import assert from 'node:assert/strict';

import {
    extractScriptCanvasMarkdownEmotionPayloads,
    parseScriptCanvasMarkdownEmotionVector,
    parseScriptCanvasMarkdownImport,
} from '../../frontend/src/modules/scriptCanvasMarkdownImport.js';

const stripped = extractScriptCanvasMarkdownEmotionPayloads(
    'Ava: Hold the line. <!-- emotion: joy=0.1 anger=0.2 low_mood=0.1 -->',
);
assert.equal(stripped.text, 'Ava: Hold the line.');
assert.deepEqual(stripped.payloads, ['joy=0.1 anger=0.2 low_mood=0.1']);

const warnings = [];
assert.deepEqual(
    parseScriptCanvasMarkdownEmotionVector('joy=0.9 anger=0.5 sadness=0.5 fear=0.5', { warnings, context: 'Line 1' }),
    [0.375, 0.375, 0.375, 0.375, 0, 0, 0, 0],
);
assert.ok(warnings.some((warning) => warning.includes('clamps each emotion to 0.5')));
assert.ok(warnings.some((warning) => warning.includes('scales it down')));

const imported = parseScriptCanvasMarkdownImport(`
# The Clock in the Walls

## Chapter 1: Waking House
### Scene 1: The Landing
Professor Plink: The wallpaper just blinked at me. <!-- emotion: fear=0.35 surprise=0.15 calm=0.05 -->
Bolt Crumple: That is rude, even for wallpaper.
Zini Spark: I heard my name from inside the stairwell. [[emotion: fear=0.25 sadness=0.1 surprise=0.1]]

### Scene 2: The Locked Kitchen
- Captain Quibble: Keep formation by the biscuits. <!-- emo: anger=0.1 fear=0.2 calm=0.1 -->
Dr. Nerva Mopp: The oven is breathing in perfect time.

## Chapter 2: Under the Floor
### Scene 1: The Crawlspace
Professor Plink: Nobody touch the little brass door. <!-- emotion: fear=0.3 low mood=0.1 -->
`);

assert.equal(imported.title, 'The Clock in the Walls');
assert.equal(imported.chapterCount, 2);
assert.equal(imported.sceneCount, 3);
assert.equal(imported.lineCount, 6);
assert.equal(imported.annotatedEmotionCount, 4);
assert.equal(imported.chapters[0].title, 'Chapter 1: Waking House');
assert.equal(imported.chapters[0].scenes[0].title, 'Scene 1: The Landing');
assert.equal(imported.chapters[0].scenes[0].content.includes('<!--'), false);
assert.equal(imported.chapters[0].scenes[0].detectedEmotions.length, 3);
assert.equal(imported.chapters[0].scenes[0].detectedEmotions[0].speakerLabel, 'Professor Plink');
assert.equal(imported.chapters[0].scenes[0].detectedEmotions[0].text, 'The wallpaper just blinked at me.');
assert.equal(imported.chapters[0].scenes[0].detectedEmotions[0].emotionDict.afraid, 0.35);
assert.equal(imported.chapters[0].scenes[0].detectedEmotions[1].emotionLabel, 'calm');
assert.equal(imported.chapters[1].scenes[0].detectedEmotions[0].emotionDict.melancholic, 0.1);

const headingSpeakerImport = parseScriptCanvasMarkdownImport(`
# Bold Speaker Markdown

### Scene 1: Market
**NARRATOR**
Rain folded the street into silver paper. <!-- emotion: low_mood=0.2 calm=0.1 -->

**JANE**
Keep your voice down. The stalls are listening.

MARK
That is exactly why I am whispering at full volume.

**JANE**: Then whisper smaller.
`);

assert.equal(headingSpeakerImport.lineCount, 4);
assert.equal(
    headingSpeakerImport.chapters[0].scenes[0].content,
    [
        'NARRATOR: Rain folded the street into silver paper.',
        'JANE: Keep your voice down. The stalls are listening.',
        'MARK: That is exactly why I am whispering at full volume.',
        'JANE: Then whisper smaller.',
    ].join('\n'),
);
assert.equal(headingSpeakerImport.chapters[0].scenes[0].detectedEmotions[0].speakerLabel, 'NARRATOR');
assert.equal(headingSpeakerImport.chapters[0].scenes[0].detectedEmotions[0].emotionDict.melancholic, 0.2);
assert.equal(headingSpeakerImport.chapters[0].scenes[0].detectedEmotions[3].speakerLabel, 'JANE');

const proseColonImport = parseScriptCanvasMarkdownImport(`
# Prose Colon Warning

### Scene 1: Facility
The automated response blared from overhead speakers: All systems nominal.
Narrator: Kaelen stared at the pipe one last time.
`);

assert.equal(proseColonImport.lineCount, 2);
assert.equal(proseColonImport.chapters[0].scenes[0].content.includes('All systems nominal.'), true);
assert.ok(proseColonImport.warnings.some((warning) => (
    warning.includes('long prose label before a colon')
    && warning.includes('Narrator')
)));

console.log('[unit] Script Canvas Markdown import passed.');
