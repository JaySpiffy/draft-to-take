import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(repoRoot, ...parts), 'utf8');

const indexHtml = read('frontend', 'index.html');
const timelineEditor = read('frontend', 'src', 'modules', 'timelineEditor.js');
const exportPackage = read('frontend', 'src', 'modules', 'timelineExportPackage.js');
const scriptCanvasTimeline = read('frontend', 'src', 'modules', 'scriptCanvasTimelineSummaryView.js');
const models = read('backend', 'api', 'models.py');
const timelineRouter = read('backend', 'api', 'routers', 'timeline.py');

assert.match(timelineEditor, /import '\.\/timelineExportPackage\.js'/);
assert.match(indexHtml, /id="timeline-export-package-modal"/);
assert.match(indexHtml, /id="timeline-export-package-btn"/);
assert.match(scriptCanvasTimeline, /id="script-canvas-export-package-btn"/);
assert.match(scriptCanvasTimeline, /openTimelineExportPackageModal/);

for (const label of [
    'Full mix',
    'Dialogue stem',
    'SFX stem',
    'Ambience stem',
    'Music stem',
    'Chapter renders',
    'Scene renders',
    'Take sheet',
    'Cue sheet',
    'Transcript',
    'Project manifest',
]) {
    assert.match(indexHtml, new RegExp(label), `${label} must be visible in the export package workflow`);
}

for (const method of [
    'preflightTimelineExportPackage',
    'startTimelineExportPackage',
    'pollTimelineExportPackageJob',
    'cancelTimelineExportPackage',
    'downloadTimelineExportPackage',
]) {
    assert.match(exportPackage, new RegExp(`IndexTTSApp\\.prototype\\.${method}`), `${method} must be implemented`);
}

assert.match(exportPackage, /export-package\/preflight/);
assert.match(exportPackage, /export-package\/jobs\/\$\{encodeURIComponent\(jobId\)\}/);
assert.match(exportPackage, /partial_package_available/);
assert.match(exportPackage, /You can close this window; the package continues in the background/);
assert.match(exportPackage, /TERMINAL_TIMELINE_EXPORT_PACKAGE_STATES/);
assert.match(models, /class TimelineExportPackageRequest/);

for (const route of [
    'export-package/preflight',
    'export-package/jobs/{job_id}/cancel',
    'export-package/jobs/{job_id}/download',
]) {
    assert.match(timelineRouter, new RegExp(route.replace(/[{}]/g, '\\$&')));
}

console.log('[unit] Professional timeline export package contract passed.');
