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

export const scenarioName = 'timeline-neighbor-boundary-clamp-persistence';

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let seededProject = null;
    let dragDebug = null;

    try {
        seededProject = await seedTimelineProject({
            projectName: `pw-neighbor-${Date.now()}`,
            segments: [
                {
                    text: 'Lead clip for neighbor clamp regression.',
                    start_time: 0,
                    duration: 2.5,
                    targetStartTime: 5.2,
                },
                {
                    text: 'Neighbor clip that should block overlap.',
                    start_time: 6,
                    duration: 2,
                },
            ],
        });

        const movingSegment = seededProject.seededSegments[0];
        const expectedClampedStartTime = 3.5;

        await waitForAppReady(page);
        await openTimelineEditor(page, seededProject.projectId);

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            movingSegment.start_time,
        );

        dragDebug = await dragTimelineSegmentToStart(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            movingSegment.targetStartTime,
        );

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            expectedClampedStartTime,
            0.05,
        );

        await page.evaluate(async (projectId) => {
            await window.app.loadTimelineProject(projectId);
        }, seededProject.projectId);

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            expectedClampedStartTime,
            0.05,
        );

        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitForAppReady(page);
        await openTimelineEditor(page, seededProject.projectId);

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            expectedClampedStartTime,
            0.05,
        );

        const backendProject = await getTimelineProject(seededProject.projectId);
        const backendTrack = (backendProject?.tracks || []).find((track) => track.track_id === seededProject.trackId);
        const movedSegment = (backendTrack?.segments || []).find((segment) => segment.segment_id === movingSegment.segmentId);
        const neighborSegment = (backendTrack?.segments || []).find((segment) => segment.segment_id === seededProject.seededSegments[1].segmentId);

        assert(
            movedSegment && Math.abs(Number(movedSegment.start_time) - expectedClampedStartTime) <= 0.05,
            `Moved segment did not persist to the clamped boundary.\nExpected: ${expectedClampedStartTime}\nActual: ${movedSegment?.start_time}`,
        );
        assert(
            neighborSegment && Math.abs(Number(neighborSegment.start_time) - 6) <= 0.05,
            `Neighbor segment unexpectedly moved.\nExpected: 6\nActual: ${neighborSegment?.start_time}`,
        );

        return {
            projectId: seededProject.projectId,
            movedSegmentId: movingSegment.segmentId,
            neighborSegmentId: seededProject.seededSegments[1].segmentId,
            persistedStartTime: Number(movedSegment.start_time),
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
                    segmentId: seededProject.seededSegments?.[0]?.segmentId,
                });
                debugNotes.push(`Live app moved segment start: ${liveStartTime}`);
            } catch (debugError) {
                debugNotes.push(`Live moved segment start lookup failed: ${debugError.message}`);
            }

            try {
                const backendProject = await getTimelineProject(seededProject.projectId);
                const backendTrack = (backendProject?.tracks || []).find((track) => track.track_id === seededProject.trackId);
                const movedSegment = (backendTrack?.segments || []).find((segment) => segment.segment_id === seededProject.seededSegments?.[0]?.segmentId);
                const neighborSegment = (backendTrack?.segments || []).find((segment) => segment.segment_id === seededProject.seededSegments?.[1]?.segmentId);
                debugNotes.push(`Backend moved segment start: ${movedSegment?.start_time ?? 'missing'}`);
                debugNotes.push(`Backend neighbor segment start: ${neighborSegment?.start_time ?? 'missing'}`);
            } catch (debugError) {
                debugNotes.push(`Backend neighbor lookup failed: ${debugError.message}`);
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
