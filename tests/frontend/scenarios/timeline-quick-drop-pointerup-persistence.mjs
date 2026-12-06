import {
    assert,
    captureFailureScreenshot,
    createIsolatedPage,
    deleteTimelineProject,
    dragTimelineSegmentToStart,
    getTimelineProject,
    launchBrowser,
    openTimelineEditor,
    seedTimelineProject,
    waitForAppReady,
    waitForSegmentStartTime,
} from '../support/browserHarness.mjs';

export const scenarioName = 'timeline-quick-drop-pointerup-persistence';

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let seededProject = null;
    let dragDebug = null;

    try {
        seededProject = await seedTimelineProject({
            projectName: `pw-quick-drop-${Date.now()}`,
            segments: [{
                text: 'Quick drop regression segment.',
                start_time: 0,
                duration: 3.1,
                targetStartTime: 7.25,
            }],
        });
        await waitForAppReady(page);
        await openTimelineEditor(page, seededProject.projectId);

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
            {
                grabPosition: 'left',
                steps: 1,
            },
        );

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            seededProject.targetStartTime,
            0.05,
        );

        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitForAppReady(page);
        await openTimelineEditor(page, seededProject.projectId);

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
            `Backend segment start time did not persist after quick drop.\nExpected: ${seededProject.targetStartTime}\nActual: ${backendSegment?.start_time}`,
        );

        return {
            projectId: seededProject.projectId,
            segmentId: seededProject.segmentId,
            previewStartTime: Number(dragDebug?.duringDrag?.dragState?.previewStartTime ?? NaN),
            savedStartTime: Number(dragDebug?.afterDrop?.liveStartTime ?? NaN),
        };
    } catch (error) {
        const debugNotes = [];

        if (dragDebug) {
            debugNotes.push(`Drag debug: ${JSON.stringify(dragDebug)}`);
        }

        if (seededProject?.projectId) {
            try {
                const backendProject = await getTimelineProject(seededProject.projectId);
                const backendTrack = (backendProject?.tracks || []).find((track) => track.track_id === seededProject.trackId);
                const backendSegment = (backendTrack?.segments || []).find((segment) => segment.segment_id === seededProject.segmentId);
                debugNotes.push(`Backend segment start: ${backendSegment?.start_time ?? 'missing'}`);
            } catch (debugError) {
                debugNotes.push(`Backend segment lookup failed: ${debugError.message}`);
            }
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
