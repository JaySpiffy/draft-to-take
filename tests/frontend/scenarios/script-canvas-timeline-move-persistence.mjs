import {
    assert,
    captureFailureScreenshot,
    createIsolatedPage,
    deleteTimelineProject,
    dragTimelineSegmentToStart,
    getTimelineProject,
    launchBrowser,
    openScriptCanvasTimeline,
    seedTimelineProject,
    waitForAppReady,
    waitForSegmentStartTime,
} from '../support/browserHarness.mjs';

export const scenarioName = 'script-canvas-timeline-move-persistence';

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let seededProject = null;
    let dragDebug = null;

    try {
        seededProject = await seedTimelineProject();
        await waitForAppReady(page);
        await openScriptCanvasTimeline(page, seededProject.projectId);

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            seededProject.initialStartTime,
        );

        dragDebug = await dragTimelineSegmentToStart(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            seededProject.targetStartTime,
            { scopeSelector: '#script-canvas-timeline-content' },
        );

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            seededProject.targetStartTime,
            0.05,
        );

        await page.evaluate(async (projectId) => {
            await window.app.loadTimelineProject(projectId);
            window.app.renderScriptCanvasTimelineSummary?.();
        }, seededProject.projectId);

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            seededProject.targetStartTime,
            0.05,
        );

        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitForAppReady(page);
        await openScriptCanvasTimeline(page, seededProject.projectId);

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            seededProject.targetStartTime,
            0.05,
        );

        const backendProject = await getTimelineProject(seededProject.projectId);
        const backendTrack = (backendProject?.tracks || []).find((track) => track.track_id === seededProject.trackId);
        const backendSegment = (backendTrack?.segments || []).find((segment) => segment.segment_id === seededProject.segmentId);

        assert(
            backendSegment && Math.abs(Number(backendSegment.start_time) - seededProject.targetStartTime) <= 0.05,
            `Backend segment start time did not persist from Script Canvas timeline.\nExpected: ${seededProject.targetStartTime}\nActual: ${backendSegment?.start_time}`,
        );

        return {
            projectId: seededProject.projectId,
            segmentId: seededProject.segmentId,
            persistedStartTime: Number(backendSegment.start_time),
        };
    } catch (error) {
        const debugNotes = [];

        if (page && seededProject) {
            try {
                const liveStartTime = await page.evaluate(({ trackId, segmentId }) => {
                    const segment = window.app?.findTimelineSegment?.(trackId, segmentId);
                    return segment ? Number(segment.start_time) : null;
                }, {
                    trackId: seededProject.trackId,
                    segmentId: seededProject.segmentId,
                });
                debugNotes.push(`Live app segment start: ${liveStartTime}`);
            } catch (debugError) {
                debugNotes.push(`Live app segment start lookup failed: ${debugError.message}`);
            }

            try {
                const backendProject = await getTimelineProject(seededProject.projectId);
                const backendTrack = (backendProject?.tracks || []).find((track) => track.track_id === seededProject.trackId);
                const backendSegment = (backendTrack?.segments || []).find((segment) => segment.segment_id === seededProject.segmentId);
                debugNotes.push(`Backend segment start: ${backendSegment?.start_time ?? 'missing'}`);
            } catch (debugError) {
                debugNotes.push(`Backend segment start lookup failed: ${debugError.message}`);
            }
        }

        if (dragDebug) {
            debugNotes.push(`Drag debug: ${JSON.stringify(dragDebug)}`);
        }

        if (page) {
            const screenshotPath = await captureFailureScreenshot(page, `${scenarioName}-${Date.now()}`);
            error.message = `${error.message}\nFailure screenshot: ${screenshotPath}`;
        }

        if (debugNotes.length) {
            error.message = `${error.message}\n${debugNotes.join('\n')}`;
        }

        throw error;
    } finally {
        try {
            if (seededProject?.projectId && process.env.INDEXTTS_KEEP_FRONTEND_TEST_PROJECTS !== '1') {
                await deleteTimelineProject(seededProject.projectId);
            }
        } catch (cleanupError) {
            console.warn(`Cleanup failed for ${seededProject?.projectId}:`, cleanupError.message);
        }

        await context.close();
        await browser.close();
    }
}
