import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.IndexTTSApp = class IndexTTSApp {};
globalThis.window = {
    localStorage: {
        setItem() {},
    },
};

await import('../../frontend/src/modules/scriptCanvasVisualPlanning.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(repoRoot, ...parts), 'utf8');

const indexHtml = read('frontend', 'index.html');
const moduleSource = read('frontend', 'src', 'modules', 'scriptCanvasVisualPlanning.js');
const summarySource = read('frontend', 'src', 'modules', 'scriptCanvasTimelineSummaryView.js');
const modelManagerSource = read('frontend', 'src', 'modules', 'modelManager.js');
const css = read('frontend', 'assets', 'css', 'script-canvas-visual-planning.css');
const models = read('backend', 'api', 'models.py');
const apiSource = read('frontend', 'src', 'modules', 'api.js');
const timelineRouter = read('backend', 'api', 'routers', 'timeline.py');
const videoTakeService = read('backend', 'api', 'services', 'production_studio_video_take_service.py');
const continuityService = read('backend', 'api', 'services', 'production_studio_continuity_service.py');
const continuityProvider = read('backend', 'api', 'providers', 'continuity.py');
const modelRegistry = read('compliance', 'model-registry.json');

assert.match(indexHtml, /id="script-canvas-plan-visuals-btn"/);
assert.match(indexHtml, /script-canvas-visual-planning\.css/);
assert.match(indexHtml, /value="qwen-image-edit-2511">Qwen Image Edit 2511</);
assert.match(moduleSource, /id: 'audio'/);
assert.match(moduleSource, /id: 'visual'/);
assert.match(moduleSource, /id: 'sfx'/);
assert.match(moduleSource, /visual_placeholder: true/);
assert.match(moduleSource, /production_studio_shot_id/);
assert.match(moduleSource, /source_timeline_segment_id/);
assert.match(moduleSource, /studio\.shots/);
assert.match(moduleSource, /generateScriptCanvasStoryboardTake/);
assert.match(moduleSource, /qwen-image-edit-2511/);
assert.match(moduleSource, /script-canvas-open-visual-models-btn/);
assert.match(moduleSource, /openScriptCanvasModelManager\?\.\('visuals'\)/);
assert.match(moduleSource, /referenceContext\.selectedReferences/);
assert.match(moduleSource, /nextStudio\.visual_takes\.push\(take\)/);
assert.match(moduleSource, /reviewScriptCanvasVisualTake/);
assert.match(moduleSource, /review_state: 'needs_review'/);
assert.match(moduleSource, /production_studio_take_id/);
assert.match(moduleSource, /generateScriptCanvasMotionTake/);
assert.match(moduleSource, /Generate Motion Take/);
assert.match(moduleSource, /Retry Motion Take/);
assert.match(moduleSource, /Approve & Use/);
assert.match(moduleSource, /A\/B comparison/);
assert.match(moduleSource, /Run Local Continuity Check/);
assert.match(moduleSource, /dinov2-visual-similarity-v1/);
assert.match(moduleSource, /not face recognition or automatic approval/);
assert.match(moduleSource, /Not automatically scored/);
assert.match(moduleSource, /Needs Regeneration/);
assert.match(moduleSource, /Override &amp; Accept/);
assert.match(moduleSource, /Split or shorten the shot first/);
assert.match(moduleSource, /api\/visuals\/video\/assets/);
assert.match(moduleSource, /source_take_id: sourceTake\.take_id/);
assert.doesNotMatch(moduleSource, /<dialog|modal-overlay|showModal\(/);
assert.match(summarySource, /Needs media/);
assert.match(summarySource, /Edit Shot Plan/);
assert.match(summarySource, /planScriptCanvasActiveSceneVisuals/);
assert.match(models, /visual_placeholder: bool = False/);
assert.match(models, /source_take_id: Optional\[str\] = None/);
assert.match(models, /ProductionStudioVideoTakeGenerationRequest/);
assert.match(models, /ProductionStudioContinuityReviewRequest/);
assert.match(models, /scorer_kind: ContinuityScorerKind/);
assert.match(apiSource, /prepareProductionStudioContinuityReview/);
assert.match(apiSource, /decideProductionStudioContinuityReview/);
assert.match(apiSource, /generateProductionStudioVideoTake/);
assert.match(timelineRouter, /production-studio\/shots\/\{shot_id\}\/video-takes/);
assert.match(timelineRouter, /production-studio\/shots\/\{shot_id\}\/continuity-reviews/);
assert.match(videoTakeService, /source_take\.review_state != ProductionReviewState\.APPROVED/);
assert.match(videoTakeService, /Split or shorten the shot first/);
assert.match(videoTakeService, /source_take_id/);
assert.match(continuityService, /reference-evidence-v1/);
assert.match(continuityService, /not_automatically_scored/);
assert.match(continuityService, /DinoV2ContinuityScorer/);
assert.match(continuityProvider, /facebook\/dinov2-base/);
assert.match(continuityProvider, /DINO_V2_MODEL_REVISION/);
assert.match(continuityProvider, /torch\.cuda\.empty_cache/);
assert.match(modelRegistry, /"id": "dinov2-base"/);
assert.match(modelRegistry, /"domains": \["continuity_review"\]/);
assert.match(modelManagerSource, /provider\.profiles/);
assert.match(modelManagerSource, /qwen-image-edit-2511/);
assert.match(css, /var\(--surface-warning\)/);
assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}/, 'Visual planning CSS must use semantic theme tokens');

const app = new IndexTTSApp();
app.scriptCanvasState = {
    scriptCanvasSelectedInspectorMode: 'audio',
    scriptCanvasVideoProfileId: 'wan2.2-ti2v-5b',
};
app.escapeHtml = (value) => String(value ?? '');
const tabs = app.buildScriptCanvasSelectedInspectorTabsMarkup('visual');
assert.match(tabs, />\s*Audio\s*</);
assert.match(tabs, />\s*Visual\s*</);
assert.match(tabs, />\s*SFX\s*</);
assert.match(tabs, /data-script-canvas-inspector-mode="visual"/);
assert.match(tabs, /aria-selected="true"/);

const continuityMarkup = app.buildScriptCanvasContinuityReviewMarkup({
    visual_takes: [
        { take_id: 'take-one', shot_id: 'shot-one', media_type: 'video', review_state: 'approved' },
    ],
    continuity_reviews: [
        {
            review_id: 'review-one',
            shot_id: 'shot-one',
            take_id: 'take-one',
            status: 'needs_review',
            scorer_kind: 'local_model',
            evidence: {
                categories: {
                    actor_identity: {
                        label: 'Actor identity',
                        coverage: 'ready',
                        element_names: ['Mara'],
                        reference_ids: ['ref-mara'],
                    },
                },
                scoring: {
                    actor_identity: {
                        status: 'scored',
                        score: 0.64,
                        minimum_frame_score: 0.61,
                        review_threshold: 0.20,
                        drift_flag: false,
                    },
                },
            },
            findings: [],
            regeneration_guidance: ['Preserve Mara from the approved reference.'],
        },
    ],
}, {
    shot_id: 'shot-one',
    approved_take_id: 'take-one',
    continuity_status: 'needs_review',
});
assert.match(continuityMarkup, /Actor identity/);
assert.match(continuityMarkup, /Mara/);
assert.match(continuityMarkup, /64% visual similarity/);
assert.match(continuityMarkup, /DINOv2 Base visual similarity/);
assert.match(continuityMarkup, /Not automatically scored/);
assert.match(continuityMarkup, /data-script-canvas-continuity-decision="passed"/);

const multiOptions = app.buildScriptCanvasPlanningMultiElementOptions({
    elements: [
        { element_id: 'prop-one', element_type: 'prop', name: 'Lantern', approved: true },
        { element_id: 'object-one', element_type: 'object', name: 'Ship Wheel' },
    ],
}, [
    { type: 'prop', label: 'Props' },
    { type: 'object', label: 'Objects' },
], ['object-one']);
assert.match(multiOptions, /<optgroup label="Props">/);
assert.match(multiOptions, /<optgroup label="Objects">/);
assert.match(multiOptions, /value="object-one" selected/);

const references = app.getScriptCanvasShotReferenceContext({
    elements: [
        { element_id: 'actor-one', element_type: 'actor', name: 'Mara', approved: true, reference_pack_id: 'pack-actor' },
        { element_id: 'location-one', element_type: 'location', name: 'Lighthouse', approved: true, reference_pack_id: 'pack-location' },
    ],
    reference_packs: [
        {
            reference_pack_id: 'pack-actor',
            approved: true,
            references: [
                { reference_id: 'actor-front', filename: 'actor-front.png', content_hash: 'sha256:actor-front', approved: true, locked: true },
                { reference_id: 'actor-side', filename: 'actor-side.png', content_hash: 'sha256:actor-side', approved: true },
                { reference_id: 'actor-back', filename: 'actor-back.png', content_hash: 'sha256:actor-back', approved: true },
            ],
        },
        {
            reference_pack_id: 'pack-location',
            approved: true,
            references: [
                { reference_id: 'location-wide', filename: 'location.png', content_hash: 'sha256:location', approved: true },
            ],
        },
    ],
}, {
    role_actor_assignments: { Mara: 'actor-one' },
    location_ids: ['location-one'],
});
assert.deepEqual(
    references.selectedReferences.map((reference) => reference.reference_id),
    ['actor-front', 'location-wide', 'actor-side'],
    'Qwen reference slots should cover distinct approved elements before extra views',
);

const studio = {
    visual_takes: [
        {
            take_id: 'take-image',
            shot_id: 'shot-one',
            asset_filename: 'storyboard.png',
            media_type: 'image',
            model_id: 'qwen-image-edit-2511',
            review_state: 'approved',
        },
        {
            take_id: 'take-video',
            shot_id: 'shot-one',
            source_take_id: 'take-image',
            asset_filename: 'motion.webm',
            media_type: 'video',
            model_id: 'wan2.2-ti2v-5b',
            duration: 4,
            review_state: 'needs_review',
        },
    ],
};
const shot = {
    shot_id: 'shot-one',
    take_ids: ['take-image', 'take-video'],
    approved_take_id: 'take-image',
    duration_hint: 4,
    action: 'Mara turns toward the window.',
};
app.scriptCanvasState.scriptCanvasVisualCompareTakeId = 'take-video';
const takeMarkup = app.buildScriptCanvasVisualTakesMarkup(studio, shot);
assert.match(takeMarkup, /<video src="\/api\/visuals\/video\/assets\/motion\.webm"/);
assert.match(takeMarkup, /Approve & Use/);
assert.match(takeMarkup, /Current timeline take/);
assert.match(takeMarkup, /Comparison take/);

const motionMarkup = app.buildScriptCanvasMotionGenerationMarkup(studio, shot, { duration: 4, text: 'Line' });
assert.match(motionMarkup, /Wan2\.2 TI2V 5B quality/);
assert.match(motionMarkup, /Ready to animate/);
assert.match(motionMarkup, /never loop or freeze/);

const longShotMarkup = app.buildScriptCanvasMotionGenerationMarkup(studio, { ...shot, duration_hint: 6 }, { duration: 6 });
assert.match(longShotMarkup, /Split or shorten the shot first/);
assert.match(longShotMarkup, /id="script-canvas-generate-motion-take-btn" disabled/);

console.log('[unit] Script Canvas visual planning contract passed.');
