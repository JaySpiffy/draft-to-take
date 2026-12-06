import assert from 'node:assert/strict';

import {
    analyzeScriptCanvasLineQuality,
    buildScriptCanvasEmotionSegmentMetadata,
    buildScriptCanvasCombinedSceneContent,
    cleanScriptCanvasDialogueForTts,
    countScriptCanvasSpokenWords,
    escapeScriptCanvasHtml,
    extractScriptCanvasEpisodeTargets,
    extractScriptCanvasInlineEmotionAnnotations,
    formatScriptCanvasAutoDetectedEmotionWeightValue,
    formatScriptCanvasEmotionVectorValue,
    getScriptCanvasEmotionVectorBudgetForIndex,
    getScriptCanvasEmotionWeightForEntry,
    formatScriptCanvasSpeakerLines,
    getScriptCanvasDominantEmotionLabel,
    hasScriptCanvasTimelineEmotionVectors,
    isScriptCanvasAuthoredEmotionEntry,
    extractScriptCanvasSoundMarkersFromText,
    normalizeScriptCanvasAutoDetectedEmotionWeightValue,
    clampScriptCanvasEmotionVectorValueForBudget,
    normalizeScriptCanvasEmotionSource,
    normalizeScriptCanvasEmotionVector,
    normalizeScriptCanvasSoundMarkerDuration,
    normalizeScriptCanvasSoundMarkerKind,
    normalizeScriptCanvasSoundMarkerPrompt,
    normalizeScriptCanvasLineMatchText,
    normalizeScriptCanvasTimelineSyncStateValue,
    parseScriptCanvasInlineEmotionVector,
    safeScriptCanvasNumber,
    splitScriptCanvasDialogueForPacing,
    summarizeScriptCanvasLineQuality,
} from '../../frontend/src/modules/scriptCanvasUtils.js';

assert.equal(safeScriptCanvasNumber('12.5', 0), 12.5);
assert.equal(safeScriptCanvasNumber('nope', 3), 3);

assert.deepEqual(
    normalizeScriptCanvasEmotionVector([10, 0, -5, 0, 0, 0, 0, 0]),
    [0.5, 0, 0, 0, 0, 0, 0, 0],
);

assert.equal(normalizeScriptCanvasAutoDetectedEmotionWeightValue(2), 1);
assert.equal(normalizeScriptCanvasAutoDetectedEmotionWeightValue(-1), 0);
assert.equal(formatScriptCanvasAutoDetectedEmotionWeightValue(0.5), '0.5');
assert.equal(formatScriptCanvasEmotionVectorValue(0.5), '0.5');
assert.equal(formatScriptCanvasEmotionVectorValue(0.8), '0.5');
assert.equal(getScriptCanvasEmotionVectorBudgetForIndex([0.5, 0.5, 0, 0.4, 0, 0, 0, 0], 2), 0.1);
assert.equal(clampScriptCanvasEmotionVectorValueForBudget([0.5, 0.5, 0, 0.4, 0, 0, 0, 0], 2, 0.8), 0.1);
assert.equal(normalizeScriptCanvasEmotionSource('', false), 'manual');
assert.equal(normalizeScriptCanvasEmotionSource('', true), 'qwen');
assert.equal(isScriptCanvasAuthoredEmotionEntry({ source: 'inline', autoDetected: false }), true);
assert.equal(isScriptCanvasAuthoredEmotionEntry({ source: 'qwen', autoDetected: true }), false);
assert.equal(getScriptCanvasEmotionWeightForEntry({ source: 'inline', autoDetected: false }, 0.35), 1);
assert.equal(getScriptCanvasEmotionWeightForEntry({ source: 'qwen', autoDetected: true }, 0.35), 0.35);
assert.deepEqual(
    buildScriptCanvasEmotionSegmentMetadata({
        source: 'inline',
        autoDetected: false,
        emotionLabel: 'afraid',
        emotionVectors: [0, 0, 0, 0.24, 0, 0.16, 0, 0.08],
    }, 0.35),
    {
        emotion_weight: 1,
        script_canvas_emotion_source: 'inline',
        script_canvas_emotion_label: 'afraid',
        script_canvas_emotion_auto_detected: false,
    },
);
assert.equal(
    hasScriptCanvasTimelineEmotionVectors({
        emotion_control_method: 'from_vectors',
        emotion_vectors: [0, 0, 0, 0.24, 0, 0.16, 0, 0.08],
    }),
    true,
);

assert.equal(normalizeScriptCanvasLineMatchText('  Dave:   hello   there  '), 'Dave: hello there');
assert.equal(escapeScriptCanvasHtml(`<Dave "quotes" & 'beats'>`), '&lt;Dave &quot;quotes&quot; &amp; &#39;beats&#39;&gt;');
assert.equal(countScriptCanvasSpokenWords("don't stop 42 times"), 4);
assert.equal(cleanScriptCanvasDialogueForTts('"(whispering) Brace *explosion*!"'), 'Brace!');
assert.equal(cleanScriptCanvasDialogueForTts('That was [laughing] not a button.'), 'That was not a button.');
assert.equal(
    cleanScriptCanvasDialogueForTts('Open the hatch [[SFX: dry spaceship door hiss | 1.2s]] before it jams.'),
    'Open the hatch before it jams.',
);
assert.deepEqual(
    parseScriptCanvasInlineEmotionVector('fear=0.24 low_mood=0.16 calm=0.08'),
    [0, 0, 0, 0.24, 0, 0.16, 0, 0.08],
);
assert.deepEqual(
    parseScriptCanvasInlineEmotionVector('joy=1.4 anger=0.8 sadness=-1'),
    [0.5, 0.5, 0, 0, 0, 0, 0, 0],
);
assert.deepEqual(
    extractScriptCanvasInlineEmotionAnnotations(
        'Blackmere Road ended without warning. <!-- emotion: fear=0.24 low_mood=0.16 calm=0.08 -->',
    ),
    {
        text: 'Blackmere Road ended without warning.',
        payloads: ['fear=0.24 low_mood=0.16 calm=0.08'],
        emotionVectors: [0, 0, 0, 0.24, 0, 0.16, 0, 0.08],
        emotionDict: {
            happy: 0,
            angry: 0,
            sad: 0,
            afraid: 0.24,
            disgusted: 0,
            melancholic: 0.16,
            surprised: 0,
            calm: 0.08,
        },
        emotionLabel: 'afraid',
    },
);
assert.equal(normalizeScriptCanvasSoundMarkerKind('music'), 'music');
assert.equal(normalizeScriptCanvasSoundMarkerKind('fx'), 'sfx');
assert.equal(normalizeScriptCanvasSoundMarkerKind('ambience'), 'ambience');
assert.equal(normalizeScriptCanvasSoundMarkerKind('ambiance'), 'ambience');
assert.equal(normalizeScriptCanvasSoundMarkerKind('background ambience'), 'ambience');
assert.equal(normalizeScriptCanvasSoundMarkerKind('bg'), 'ambience');
assert.equal(normalizeScriptCanvasSoundMarkerDuration('99', 1.5), 12);
assert.equal(normalizeScriptCanvasSoundMarkerDuration('99', 1.5, 'ambience'), 99);
assert.equal(normalizeScriptCanvasSoundMarkerDuration('', null, 'ambience'), null);
assert.equal(normalizeScriptCanvasSoundMarkerDuration('0.01', 1.5), 0.2);
assert.equal(normalizeScriptCanvasSoundMarkerPrompt('  door hiss,  '), 'door hiss');
assert.deepEqual(
    extractScriptCanvasSoundMarkersFromText('Go [[SFX: dry door hiss | 1.25s]] now [[MUSIC: tiny sting | 30s]].').map(
        ({ kind, prompt, duration, raw }) => ({ kind, prompt, duration, raw }),
    ),
    [
        { kind: 'sfx', prompt: 'dry door hiss', duration: 1.25, raw: '[[SFX: dry door hiss | 1.25s]]' },
        { kind: 'music', prompt: 'tiny sting', duration: 12, raw: '[[MUSIC: tiny sting | 30s]]' },
    ],
);
assert.deepEqual(
    extractScriptCanvasSoundMarkersFromText('Hold under [[AMBIENCE: park birds and distant chatter | duration=8]].').map(
        ({ kind, prompt, duration, durationMode }) => ({ kind, prompt, duration, durationMode }),
    ),
    [
        { kind: 'ambience', prompt: 'park birds and distant chatter', duration: 8, durationMode: 'fixed' },
    ],
);
assert.deepEqual(
    extractScriptCanvasSoundMarkersFromText('Hold under [[AMBIENCE: steady rain and room tone | scene]].').map(
        ({ kind, prompt, duration, durationMode, raw }) => ({ kind, prompt, duration, durationMode, raw }),
    ),
    [
        { kind: 'ambience', prompt: 'steady rain and room tone', duration: null, durationMode: 'scene', raw: '[[AMBIENCE: steady rain and room tone | scene]]' },
    ],
);
assert.deepEqual(
    extractScriptCanvasSoundMarkersFromText('Hold under [[BACKGROUND: steady rain and room tone | scene]].').map(
        ({ kind, prompt, duration, durationMode }) => ({ kind, prompt, duration, durationMode }),
    ),
    [
        { kind: 'ambience', prompt: 'steady rain and room tone', duration: null, durationMode: 'scene' },
    ],
);
assert.deepEqual(
    extractScriptCanvasSoundMarkersFromText('Hold [[MUSIC: cold basement drone]] while [[SFX: single floorboard creak]].').map(
        ({ kind, prompt, duration }) => ({ kind, prompt, duration }),
    ),
    [
        { kind: 'music', prompt: 'cold basement drone', duration: 12 },
        { kind: 'sfx', prompt: 'single floorboard creak', duration: 1.5 },
    ],
);
assert.deepEqual(
    extractScriptCanvasSoundMarkersFromText('Open the hatch [[SFX: dry door hiss]] before it jams.').map(
        ({ wordIndex, anchorText }) => ({ wordIndex, anchorText }),
    ),
    [
        { wordIndex: 3, anchorText: 'Open the hatch before it jams' },
    ],
);

assert.deepEqual(
    extractScriptCanvasEpisodeTargets('Make a 10 min sci fi with 3 chapters and 3 scenes per chapter.'),
    {
        targetDurationMinutes: 10,
        chapterCount: 3,
        scenesPerChapter: 3,
        totalSceneCount: 9,
        minLinesPerScene: null,
        maxLinesPerScene: null,
        targetLineCount: null,
    },
);
assert.equal(extractScriptCanvasEpisodeTargets('Change Chapter 2 Scene 2.').totalSceneCount, null);

const paced = splitScriptCanvasDialogueForPacing(
    'This line is intentionally long, but it has a natural pause. The second sentence should become its own clean take.',
);
assert.ok(paced.length >= 2);
assert.ok(paced.every((line) => countScriptCanvasSpokenWords(line) <= 18));

assert.equal(
    formatScriptCanvasSpeakerLines([
        { speakerLabel: 'Ava', text: 'Open strong.' },
        { speakerLabel: 'Ben', text: 'Land the joke.' },
    ]),
    'Ava: Open strong.\nBen: Land the joke.',
);

const qualityReport = analyzeScriptCanvasLineQuality({
    rawText: 'Ava: Maybe it is a!\nLoose narration line',
    parsedLines: [{ speakerLabel: 'Ava', text: 'Maybe it is a!' }],
});
assert.equal(qualityReport.ok, false);
assert.ok(summarizeScriptCanvasLineQuality(qualityReport).includes('missing Speaker: text format'));
assert.equal(qualityReport.suspiciousFragments.length, 0);
assert.equal(summarizeScriptCanvasLineQuality(qualityReport).includes('look cut off'), false);

assert.equal(
    buildScriptCanvasCombinedSceneContent([
        { content: 'Scene one.' },
        { content: '   ' },
        { content: 'Scene two.' },
    ]),
    'Scene one.\n\nScene two.',
);

assert.equal(getScriptCanvasDominantEmotionLabel({ happy: 0.1, angry: 0.8 }), 'angry');
assert.deepEqual(
    normalizeScriptCanvasTimelineSyncStateValue({ kind: 'syncing', message: 'Working' }),
    { kind: 'syncing', message: 'Working' },
);
assert.equal(normalizeScriptCanvasTimelineSyncStateValue({ kind: '', message: 'Nope' }), null);

console.log('[unit] Script Canvas utilities passed.');
