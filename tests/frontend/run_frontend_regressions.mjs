import { run as runTimelineSegmentMovePersistence, scenarioName as timelineSegmentMovePersistenceName } from './scenarios/timeline-segment-move-persistence.mjs';
import { run as runScriptCanvasTimelineMovePersistence, scenarioName as scriptCanvasTimelineMovePersistenceName } from './scenarios/script-canvas-timeline-move-persistence.mjs';
import { run as runTimelineNeighborBoundaryClampPersistence, scenarioName as timelineNeighborBoundaryClampPersistenceName } from './scenarios/timeline-neighbor-boundary-clamp-persistence.mjs';
import { run as runTimelineDenseMultitrackMoveSelectionPersistence, scenarioName as timelineDenseMultitrackMoveSelectionPersistenceName } from './scenarios/timeline-dense-multitrack-move-selection-persistence.mjs';
import { run as runScriptCanvasGeneratedSceneMovePersistence, scenarioName as scriptCanvasGeneratedSceneMovePersistenceName } from './scenarios/script-canvas-generated-scene-move-persistence.mjs';
import { run as runTimelinePreviewExportArrangementTruth, scenarioName as timelinePreviewExportArrangementTruthName } from './scenarios/timeline-preview-export-arrangement-truth.mjs';
import { run as runScriptCanvasRegenerateSelectedLineIsolated, scenarioName as scriptCanvasRegenerateSelectedLineIsolatedName } from './scenarios/script-canvas-regenerate-selected-line-isolated.mjs';
import { run as runScriptCanvasGeneratedSameTrackBoundaryClamp, scenarioName as scriptCanvasGeneratedSameTrackBoundaryClampName } from './scenarios/script-canvas-generated-same-track-boundary-clamp.mjs';
import { run as runTimelineLeftTrimBoundaryPersistence, scenarioName as timelineLeftTrimBoundaryPersistenceName } from './scenarios/timeline-left-trim-boundary-persistence.mjs';
import { run as runScriptCanvasGeneratedRightTrimBoundaryPersistence, scenarioName as scriptCanvasGeneratedRightTrimBoundaryPersistenceName } from './scenarios/script-canvas-generated-right-trim-boundary-persistence.mjs';
import { run as runTimelinePreviewExportRightTrimTruth, scenarioName as timelinePreviewExportRightTrimTruthName } from './scenarios/timeline-preview-export-right-trim-truth.mjs';
import { run as runTimelinePreviewExportLeftTrimTruth, scenarioName as timelinePreviewExportLeftTrimTruthName } from './scenarios/timeline-preview-export-left-trim-truth.mjs';
import { run as runTimelineDragAnchorConsistency, scenarioName as timelineDragAnchorConsistencyName } from './scenarios/timeline-drag-anchor-consistency.mjs';
import { run as runTimelineSelectedLineRegeneratePersistence, scenarioName as timelineSelectedLineRegeneratePersistenceName } from './scenarios/timeline-selected-line-regenerate-persistence.mjs';
import { run as runTimelineQuickDropPointerupPersistence, scenarioName as timelineQuickDropPointerupPersistenceName } from './scenarios/timeline-quick-drop-pointerup-persistence.mjs';
import { run as runScriptCanvasGeneratedContiguousLayout, scenarioName as scriptCanvasGeneratedContiguousLayoutName } from './scenarios/script-canvas-generated-contiguous-layout.mjs';
import { run as runScriptCanvasLegacyProjectRestore, scenarioName as scriptCanvasLegacyProjectRestoreName } from './scenarios/script-canvas-legacy-project-restore.mjs';
import { run as runStudioNewBlankProjectOpensScriptCanvas, scenarioName as studioNewBlankProjectOpensScriptCanvasName } from './scenarios/studio-new-blank-project-opens-script-canvas.mjs';

const ALL_SCENARIOS = [
    {
        name: timelineSegmentMovePersistenceName,
        run: runTimelineSegmentMovePersistence,
    },
    {
        name: scriptCanvasTimelineMovePersistenceName,
        run: runScriptCanvasTimelineMovePersistence,
    },
    {
        name: timelineNeighborBoundaryClampPersistenceName,
        run: runTimelineNeighborBoundaryClampPersistence,
    },
    {
        name: timelineDenseMultitrackMoveSelectionPersistenceName,
        run: runTimelineDenseMultitrackMoveSelectionPersistence,
    },
    {
        name: scriptCanvasGeneratedSceneMovePersistenceName,
        run: runScriptCanvasGeneratedSceneMovePersistence,
    },
    {
        name: scriptCanvasGeneratedContiguousLayoutName,
        run: runScriptCanvasGeneratedContiguousLayout,
    },
    {
        name: scriptCanvasLegacyProjectRestoreName,
        run: runScriptCanvasLegacyProjectRestore,
    },
    {
        name: studioNewBlankProjectOpensScriptCanvasName,
        run: runStudioNewBlankProjectOpensScriptCanvas,
    },
    {
        name: timelinePreviewExportArrangementTruthName,
        run: runTimelinePreviewExportArrangementTruth,
    },
    {
        name: scriptCanvasRegenerateSelectedLineIsolatedName,
        run: runScriptCanvasRegenerateSelectedLineIsolated,
    },
    {
        name: scriptCanvasGeneratedSameTrackBoundaryClampName,
        run: runScriptCanvasGeneratedSameTrackBoundaryClamp,
    },
    {
        name: timelineLeftTrimBoundaryPersistenceName,
        run: runTimelineLeftTrimBoundaryPersistence,
    },
    {
        name: scriptCanvasGeneratedRightTrimBoundaryPersistenceName,
        run: runScriptCanvasGeneratedRightTrimBoundaryPersistence,
    },
    {
        name: timelinePreviewExportRightTrimTruthName,
        run: runTimelinePreviewExportRightTrimTruth,
    },
    {
        name: timelinePreviewExportLeftTrimTruthName,
        run: runTimelinePreviewExportLeftTrimTruth,
    },
    {
        name: timelineDragAnchorConsistencyName,
        run: runTimelineDragAnchorConsistency,
    },
    {
        name: timelineSelectedLineRegeneratePersistenceName,
        run: runTimelineSelectedLineRegeneratePersistence,
    },
    {
        name: timelineQuickDropPointerupPersistenceName,
        run: runTimelineQuickDropPointerupPersistence,
    },
];

const DEFAULT_SCENARIO_TIMEOUT_MS = Number.parseInt(
    process.env.FRONTEND_REGRESSION_SCENARIO_TIMEOUT_MS || '300000',
    10,
);

function resolveScenariosFromArgs(argv) {
    if (!argv.length) {
        return ALL_SCENARIOS;
    }

    const requested = new Set(argv);
    const selected = ALL_SCENARIOS.filter((scenario) => requested.has(scenario.name));

    if (!selected.length) {
        throw new Error(
            `No matching frontend regression scenarios for: ${argv.join(', ')}\nAvailable: ${ALL_SCENARIOS.map((scenario) => scenario.name).join(', ')}`,
        );
    }

    return selected;
}

async function runScenarioWithTimeout(scenario) {
    let timeoutId;
    const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
            const error = new Error(
                `Scenario timed out after ${(DEFAULT_SCENARIO_TIMEOUT_MS / 1000).toFixed(0)}s. ` +
                    `Set FRONTEND_REGRESSION_SCENARIO_TIMEOUT_MS to override.`,
            );
            error.code = 'FRONTEND_SCENARIO_TIMEOUT';
            reject(error);
        }, DEFAULT_SCENARIO_TIMEOUT_MS);
    });

    try {
        return await Promise.race([scenario.run(), timeoutPromise]);
    } finally {
        clearTimeout(timeoutId);
    }
}

async function main() {
    const selectedScenarios = resolveScenariosFromArgs(process.argv.slice(2));
    const failures = [];

    for (const scenario of selectedScenarios) {
        const startedAt = Date.now();
        console.log(`\n[frontend] START ${scenario.name}`);

        try {
            const result = await runScenarioWithTimeout(scenario);
            const elapsedSeconds = ((Date.now() - startedAt) / 1000).toFixed(1);
            console.log(`[frontend] PASS  ${scenario.name} (${elapsedSeconds}s)`);
            if (result) {
                console.log(`[frontend] INFO  ${scenario.name}: ${JSON.stringify(result)}`);
            }
        } catch (error) {
            const elapsedSeconds = ((Date.now() - startedAt) / 1000).toFixed(1);
            console.error(`[frontend] FAIL  ${scenario.name} (${elapsedSeconds}s)`);
            console.error(error?.message || String(error));
            if (error?.stack) {
                console.error(error.stack);
            }
            failures.push({ name: scenario.name, error });

            if (error?.code === 'FRONTEND_SCENARIO_TIMEOUT') {
                console.error('[frontend] Stopping after timeout so the run cannot hang silently.');
                process.exit(1);
            }
        }
    }

    if (failures.length) {
        process.exitCode = 1;
        console.error(`\n[frontend] ${failures.length} scenario(s) failed.`);
        return;
    }

    console.log(`\n[frontend] All ${selectedScenarios.length} scenario(s) passed.`);
}

main().catch((error) => {
    console.error('[frontend] Fatal regression runner error');
    console.error(error?.stack || error?.message || String(error));
    process.exit(1);
});
