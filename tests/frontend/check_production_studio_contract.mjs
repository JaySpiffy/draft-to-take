import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.IndexTTSApp = class IndexTTSApp {};

await import('../../frontend/src/modules/productionStudio.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(repoRoot, ...parts), 'utf8');

const indexHtml = read('frontend', 'index.html');
const api = read('frontend', 'src', 'modules', 'api.js');
const shell = read('frontend', 'src', 'modules', 'appShell.js');
const timelineProjects = read('frontend', 'src', 'modules', 'timelineProjects.js');
const productionStudio = read('frontend', 'src', 'modules', 'productionStudio.js');
const events = read('frontend', 'src', 'modules', 'productionStudioEvents.js');
const css = read('frontend', 'assets', 'css', 'production-studio.css');

assert.match(indexHtml, /data-page="cast-world"/);
assert.match(indexHtml, /id="cast-world-page"/);
assert.match(indexHtml, /data-production-view="elements"/);
assert.match(indexHtml, /data-production-view="casting"/);
assert.doesNotMatch(indexHtml, /id="cast-world-(?:modal|dialog)"/);

assert.match(api, /getProductionStudioStateRequest/);
assert.match(api, /updateProductionStudioStateRequest/);
assert.match(shell, /'cast-world'/);
assert.match(shell, /loadProductionStudioWorkspace/);
assert.match(timelineProjects, /syncProductionStudioStateFromTimelineProject/);
assert.match(timelineProjects, /resetProductionStudioWorkspaceState/);

assert.match(productionStudio, /reference_packs/);
assert.match(productionStudio, /getProductionStudioAssetHash/);
assert.match(productionStudio, /Missing recorded content hash/);
assert.match(productionStudio, /element\.element_type === 'actor'/);
assert.match(productionStudio, /voice_filename/);
assert.match(productionStudio, /visual_actor_id/);
assert.match(productionStudio, /Changing the visual actor never changes the prepared voice/);
assert.match(productionStudio, /renderProductionStudioVisualBibleMarkup/);
assert.match(events, /data-production-reference-action/);
assert.match(events, /data-production-casting-voice/);
assert.match(events, /data-production-casting-actor/);
assert.match(events, /production-element-type-filter/);
assert.match(productionStudio, /All element types/);

assert.match(css, /grid-template-columns: minmax\(14\.5rem/);
assert.match(css, /var\(--surface-panel\)/);
assert.match(css, /var\(--text-primary\)/);
assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}/, 'Cast & World CSS must use semantic theme tokens');

const app = new IndexTTSApp();
const empty = app.createEmptyProductionStudioState();
assert.equal(empty.schema_version, 1);
assert.deepEqual(empty.elements, []);
assert.deepEqual(empty.role_castings, []);
assert.equal(empty.visual_bible.aspect_ratio, '16:9');

const normalized = app.normalizeProductionStudioPayload({
    elements: [{ element_id: 'actor-one', element_type: 'actor', name: 'Actor One' }],
});
assert.equal(normalized.elements.length, 1);
assert.deepEqual(normalized.reference_packs, []);
assert.deepEqual(normalized.visual_takes, []);

console.log('[unit] Production Studio Cast & World contract passed.');
