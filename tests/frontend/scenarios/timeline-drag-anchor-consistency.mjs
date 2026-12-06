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

export const scenarioName = 'timeline-drag-anchor-consistency';

function isCloseEnough(actual, expected, tolerance = 0.05) {
    return Math.abs(Number(actual) - Number(expected)) <= tolerance;
}

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let seededProject = null;
    const dragAttempts = [];

    try {
        seededProject = await seedTimelineProject({
            projectName: `pw-drag-anchor-${Date.now()}`,
            segments: [{
                text: 'Anchor consistency regression segment.',
                start_time: 0,
                duration: 3.25,
                targetStartTime: 3.5,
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

        const attempts = [
            { grabPosition: 'center', targetStartTime: 3.5 },
            { grabPosition: 'right', targetStartTime: 6.75 },
        ];

        for (const attempt of attempts) {
            const dragDebug = await dragTimelineSegmentToStart(
                page,
                seededProject.trackId,
                seededProject.segmentId,
                attempt.targetStartTime,
                { grabPosition: attempt.grabPosition },
            );

            dragAttempts.push({
                grabPosition: attempt.grabPosition,
                targetStartTime: attempt.targetStartTime,
                dragDebug,
            });

            assert(
                dragDebug?.duringDrag?.dragState?.dragAnchorMode === 'left-edge',
                `Drag state did not report the left-edge anchor mode.\nActual: ${dragDebug?.duringDrag?.dragState?.dragAnchorMode || 'missing'}`,
            );
            assert(
                isCloseEnough(dragDebug?.duringDrag?.dragState?.previewStartTime, attempt.targetStartTime),
                `During drag, preview start time drifted from the requested target when grabbing from ${attempt.grabPosition}.\nExpected: ${attempt.targetStartTime}\nActual: ${dragDebug?.duringDrag?.dragState?.previewStartTime}`,
            );
            assert(
                isCloseEnough(dragDebug?.afterDrop?.liveStartTime, attempt.targetStartTime),
                `After drop, live start time drifted from the requested target when grabbing from ${attempt.grabPosition}.\nExpected: ${attempt.targetStartTime}\nActual: ${dragDebug?.afterDrop?.liveStartTime}`,
            );

            await waitForSegmentStartTime(
                page,
                seededProject.trackId,
                seededProject.segmentId,
                attempt.targetStartTime,
                0.05,
            );
        }

        await page.evaluate(async (projectId) => {
            await window.app.loadTimelineProject(projectId);
        }, seededProject.projectId);

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            attempts[attempts.length - 1].targetStartTime,
            0.05,
        );

        const backendProject = await getTimelineProject(seededProject.projectId);
        const backendTrack = (backendProject?.tracks || []).find((track) => track.track_id === seededProject.trackId);
        const backendSegment = (backendTrack?.segments || []).find((segment) => segment.segment_id === seededProject.segmentId);

        assert(
            backendSegment && isCloseEnough(backendSegment.start_time, attempts[attempts.length - 1].targetStartTime),
            `Backend segment start time did not persist after mixed-anchor drags.\nExpected: ${attempts[attempts.length - 1].targetStartTime}\nActual: ${backendSegment?.start_time}`,
        );

        return {
            projectId: seededProject.projectId,
            segmentId: seededProject.segmentId,
            dragAttempts: dragAttempts.map((attempt) => ({
                grabPosition: attempt.grabPosition,
                targetStartTime: attempt.targetStartTime,
                previewStartTime: Number(attempt.dragDebug?.duringDrag?.dragState?.previewStartTime ?? NaN),
                savedStartTime: Number(attempt.dragDebug?.afterDrop?.liveStartTime ?? NaN),
            })),
        };
    } catch (error) {
        const debugNotes = [];

        if (dragAttempts.length) {
            debugNotes.push(`Drag attempts: ${JSON.stringify(dragAttempts)}`);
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
