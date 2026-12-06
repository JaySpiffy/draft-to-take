import {
    assert,
    createIsolatedPage,
    deleteTimelineProject,
    dragTimelineSegmentToStart,
    getAppTimelineSelection,
    getSpeakerScriptLabel,
    getTimelineProject,
    launchBrowser,
    listSpeakers,
    openScriptCanvasTimeline,
    waitForAppReady,
    waitForSegmentStartTime,
} from '../support/browserHarness.mjs';

export const scenarioName = 'script-canvas-generated-scene-move-persistence';

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let generatedProjectId = null;

    try {
        const speakers = await listSpeakers();
        assert(speakers.length >= 2, 'Need at least two prepared speakers for the generated Script Canvas regression.');

        const speakerA = getSpeakerScriptLabel(speakers[0]);
        const speakerB = getSpeakerScriptLabel(speakers[1]);
        const scriptText = [
            `${speakerA}: Quick systems check. Keep the first line short and clean.`,
            `${speakerB}: Good copy. We are testing the embedded timeline in the studio.`,
            `${speakerA}: After generation, this clip should move and stay where we drop it.`,
            `${speakerB}: Then the whole generated scene should still be stable after reload.`,
        ].join('\n');

        await waitForAppReady(page);
        await page.evaluate(async () => {
            window.app.switchTab('script-canvas');
            window.app.scriptCanvasTimelineExpanded = true;
            window.localStorage.setItem('indexttsScriptCanvasTimelineExpanded', 'true');
            window.app.applyScriptCanvasTimelineState?.();
        });

        await page.waitForFunction(() => window.app?.currentTab === 'script-canvas', { timeout: 60000 });
        await page.locator('#script-canvas-editor').fill(scriptText);
        await page.locator('#script-canvas-generate-lines-btn').click();

        await page.waitForFunction(() => {
            const project = window.app?.currentTimelineProject;
            if (!project || window.app?.currentTab !== 'script-canvas') {
                return false;
            }

            const tracks = Array.isArray(project.tracks) ? project.tracks : [];
            const segmentCount = tracks.reduce((total, track) => total + (track.segments || []).length, 0);
            return tracks.length >= 2 && segmentCount >= 4 && !window.app?.scriptCanvasBusy;
        }, undefined, { timeout: 300000 });

        // This persistence scenario does not evaluate performance direction.
        // Use the explicit neutral path so missing emotion vectors do not
        // intentionally disable the normal Generate Audio action.
        await page.locator('#script-canvas-generate-neutral-audio-btn').click();

        const generationState = await page.waitForFunction(() => {
            const project = window.app?.currentTimelineProject;
            if (!project || window.app?.currentTab !== 'script-canvas') {
                return null;
            }

            const tracks = Array.isArray(project.tracks) ? project.tracks : [];
            const segments = tracks.flatMap((track) => (track.segments || []).map((segment) => ({
                trackId: track.track_id,
                trackName: track.track_name,
                segmentId: segment.segment_id,
                start_time: Number(segment.start_time || 0),
                duration: Number(segment.duration || 0),
                audio_filename: segment.audio_filename || null,
            })));

            if (tracks.length < 2 || segments.length < 4 || segments.some((segment) => !segment.audio_filename) || window.app?.scriptCanvasBusy) {
                return null;
            }

            return {
                projectId: project.project_id,
                tracks,
                segments,
            };
        }, undefined, { timeout: 300000 });

        const generatedScene = await generationState.jsonValue();
        generatedProjectId = generatedScene.projectId;
        const movedSegment = generatedScene.segments[0];
        const expectedStartTime = 1.5;

        await openScriptCanvasTimeline(page, generatedScene.projectId);
        await waitForSegmentStartTime(
            page,
            movedSegment.trackId,
            movedSegment.segmentId,
            movedSegment.start_time,
        );

        const generatedSelector = `#script-canvas-timeline-content .timeline-track-segment[data-track-id="${movedSegment.trackId}"][data-segment-id="${movedSegment.segmentId}"]`;
        await page.locator(generatedSelector).click();

        const selectionBeforeDrag = await getAppTimelineSelection(page);
        assert(
            selectionBeforeDrag.trackId === movedSegment.trackId && selectionBeforeDrag.segmentId === movedSegment.segmentId,
            `Expected generated clip to be selected before dragging.\nActual: ${JSON.stringify(selectionBeforeDrag)}`,
        );

        await dragTimelineSegmentToStart(
            page,
            movedSegment.trackId,
            movedSegment.segmentId,
            expectedStartTime,
            { scopeSelector: '#script-canvas-timeline-content' },
        );

        await waitForSegmentStartTime(
            page,
            movedSegment.trackId,
            movedSegment.segmentId,
            expectedStartTime,
            0.05,
        );

        const selectionAfterDrag = await getAppTimelineSelection(page);
        assert(
            selectionAfterDrag.trackId === movedSegment.trackId && selectionAfterDrag.segmentId === movedSegment.segmentId,
            `Generated clip lost selection after dragging.\nActual: ${JSON.stringify(selectionAfterDrag)}`,
        );

        await page.evaluate(async (projectId) => {
            await window.app.loadTimelineProject(projectId);
            window.app.renderScriptCanvasTimelineSummary?.();
        }, generatedScene.projectId);

        await waitForSegmentStartTime(
            page,
            movedSegment.trackId,
            movedSegment.segmentId,
            expectedStartTime,
            0.05,
        );

        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitForAppReady(page);
        await openScriptCanvasTimeline(page, generatedScene.projectId);

        await waitForSegmentStartTime(
            page,
            movedSegment.trackId,
            movedSegment.segmentId,
            expectedStartTime,
            0.05,
        );

        const backendProject = await getTimelineProject(generatedScene.projectId);
        const allSegments = (backendProject?.tracks || []).flatMap((track) => (track.segments || []).map((segment) => ({
            trackId: track.track_id,
            segmentId: segment.segment_id,
            start_time: Number(segment.start_time || 0),
            audio_filename: segment.audio_filename || null,
        })));
        const persistedMovedSegment = allSegments.find((segment) => segment.segmentId === movedSegment.segmentId);

        assert(
            persistedMovedSegment && Math.abs(persistedMovedSegment.start_time - expectedStartTime) <= 0.05,
            `Generated scene move did not persist.\nExpected: ${expectedStartTime}\nActual: ${persistedMovedSegment?.start_time}`,
        );
        assert(
            allSegments.length === 4,
            `Expected 4 generated clips to persist.\nActual: ${allSegments.length}`,
        );
        assert(
            allSegments.every((segment) => Boolean(segment.audio_filename)),
            'Expected every generated clip to keep its audio after reload.',
        );

        return {
            projectId: generatedScene.projectId,
            movedSegmentId: movedSegment.segmentId,
            persistedStartTime: persistedMovedSegment.start_time,
            trackCount: backendProject?.tracks?.length || 0,
            segmentCount: allSegments.length,
        };
    } finally {
        try {
            if (generatedProjectId && process.env.INDEXTTS_KEEP_FRONTEND_TEST_PROJECTS !== '1') {
                await deleteTimelineProject(generatedProjectId);
            }
        } catch (cleanupError) {
            console.warn(`Cleanup failed for ${generatedProjectId}:`, cleanupError.message);
        }

        await context.close();
        await browser.close();
    }
}
