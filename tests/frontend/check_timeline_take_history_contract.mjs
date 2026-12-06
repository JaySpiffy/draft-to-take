import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(repoRoot, ...parts), 'utf8');

const indexHtml = read('frontend', 'index.html');
const appJs = read('frontend', 'src', 'app.js');
const takeHistory = read('frontend', 'src', 'modules', 'timelineTakeHistory.js');
const selectedSegment = read('frontend', 'src', 'modules', 'timelineEditorSelectedSegment.js');
const scriptCanvasTimeline = read('frontend', 'src', 'modules', 'scriptCanvasTimelineSummaryView.js');
const scriptCanvasEmotionEditing = read('frontend', 'src', 'modules', 'scriptCanvasTimelineEmotionEditing.js');
const lineInteractions = read('frontend', 'src', 'modules', 'scriptCanvasLineTakeInteractions.js');

const buildVersion = appJs.match(/FRONTEND_BUILD_VERSION = '([^']+)'/)?.[1];
assert.ok(buildVersion, 'frontend build version must be declared');
assert.match(indexHtml, new RegExp(`src/app\\.js\\?v=${buildVersion}`));
assert.match(appJs, /modules\/timelineTakeHistory\.js/);
assert.match(selectedSegment, /buildTimelineTakeHistoryMarkup/);
assert.match(selectedSegment, /bindTimelineTakeHistoryEvents/);
assert.match(scriptCanvasTimeline, /buildTimelineTakeHistoryMarkup/);
assert.match(scriptCanvasTimeline, /bindTimelineTakeHistoryEvents/);
const selectedRegenerationMethod = scriptCanvasEmotionEditing.match(
    /IndexTTSApp\.prototype\.saveScriptCanvasSelectedTimelineSegment[\s\S]*?\n};/,
)?.[0] || '';
assert.ok(selectedRegenerationMethod, 'selected Script Canvas regeneration method must exist');
assert.match(selectedRegenerationMethod, /finally\s*{[\s\S]*?renderScriptCanvasLinePreview\?\.\(\)/);
assert.match(lineInteractions, /saved takes/);

for (const label of ['Active', 'Previous', 'Rejected', 'Locked', 'Play A', 'Play B', 'Use B', 'Compare Engines']) {
    assert.match(takeHistory, new RegExp(label), `${label} must be visible in the take workflow`);
}

for (const action of ['activate', 'rejected', 'locked', 'quality']) {
    assert.match(takeHistory, new RegExp(`['\"]${action}['\"]`), `${action} action must be wired`);
}

assert.match(takeHistory, /method:\s*'DELETE'/);
assert.match(takeHistory, /Permanently delete Take/);
assert.match(takeHistory, /Reject is the reversible option/);
assert.match(takeHistory, /This cannot be undone/);
assert.match(takeHistory, /timelineTakeComparisonSelections/);
assert.match(takeHistory, /audio_filename:\s*take\.audio_filename/);
assert.match(takeHistory, /generateTimelineEngineComparison/);
assert.match(takeHistory, /provider_id:\s*'indextts2'/);
assert.match(takeHistory, /provider_id:\s*'cosyvoice3'/);
assert.match(takeHistory, /dialogue_engine_selection:\s*engine\.selection/);
assert.match(takeHistory, /seed,/);
assert.match(takeHistory, /generation_time_seconds/);
assert.match(takeHistory, /generation_provenance/);
assert.match(takeHistory, /rawElapsed === null/);

const engineComparisonMethod = takeHistory.match(
    /IndexTTSApp\.prototype\.generateTimelineEngineComparison[\s\S]*?\n};/,
)?.[0] || '';
assert.ok(engineComparisonMethod, 'engine comparison method must exist');
assert.doesNotMatch(engineComparisonMethod, /setProjectDialogueEngineSelection|updateTimelineDialogueEngineRequest/);
assert.match(engineComparisonMethod, /generatedTakeIds\.indextts2/);
assert.match(engineComparisonMethod, /generatedTakeIds\.cosyvoice3/);

const deleteMethod = takeHistory.match(/IndexTTSApp\.prototype\.deleteTimelineTake[\s\S]*?\n};/)?.[0] || '';
assert.ok(deleteMethod, 'take delete method must exist');
assert.doesNotMatch(deleteMethod, /this\.(?:generate\w*|captureTimelineHistory|runTimelineHistoryMutation)\??\s*\(/);
assert.match(deleteMethod, /resetTimelineHistoryForProject\?\.\(projectId\)/);

const metadataMethods = [
    'activateTimelineTake',
    'setTimelineTakeRejected',
    'setTimelineTakeLocked',
].map((name) => takeHistory.match(new RegExp(`IndexTTSApp\\.prototype\\.${name}[\\s\\S]*?\\n};`))?.[0] || '');
for (const method of metadataMethods) {
    assert.ok(method, 'metadata-only take method must exist');
    assert.doesNotMatch(method, /this\.(?:generate\w*|captureTimelineHistory|runTimelineHistoryMutation)\??\s*\(/);
}

console.log('[unit] Durable timeline take history contract passed.');
