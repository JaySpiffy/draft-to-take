import {
    assert,
    captureFailureScreenshot,
    createIsolatedPage,
    deleteTimelineProject,
    getTimelineProject,
    launchBrowser,
    openTimelineEditor,
    seedTimelineProject,
    trimTimelineSegmentEdgeToTime,
    waitForAppReady,
    waitForSegmentTiming,
} from '../support/browserHarness.mjs';

export const scenarioName = 'timeline-left-trim-boundary-persistence';

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let seededProject = null;
    let trimDebug = null;

    try {
        seededProject = await seedTimelineProject({
            projectName: `pw-left-trim-${Date.now()}`,
            segments: [
                {
                    text: 'Leading clip that blocks the left trim boundary.',
                    start_time: 0,
                    duration: 2,
                },
                {
                    text: 'Target clip for left trim regression.',
                    start_time: 3,
                    duration: 3,
                },
                {
                    text: 'Tail clip to keep the lane realistic.',
                    start_time: 7.5,
                    duration: 2,
                },
            ],
        });

        const movingSegment = seededProject.seededSegments[1];
        const expectedStartTime = 3.0;
        const expectedDuration = 3.0;
        const attemptedTrimStart = 1.1;

        await waitForAppReady(page);
        await openTimelineEditor(page, seededProject.projectId);
        await waitForSegmentTiming(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            movingSegment.start_time,
            movingSegment.duration,
            0.05,
        );

        trimDebug = await trimTimelineSegmentEdgeToTime(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            'left',
            attemptedTrimStart,
        );

        assert(
            trimDebug?.duringTrim?.dropGuide?.label?.endsWith('3s'),
            `During left trim, the drop guide label did not match the expected clamp.\nExpected suffix: 3s\nActual: ${trimDebug?.duringTrim?.dropGuide?.label || 'missing'}`,
        );
        assert(
            ['clamped-left', 'locked'].includes(trimDebug?.duringTrim?.dropGuide?.state),
            `During left trim, the drop guide did not show a left boundary clamp.\nActual: ${trimDebug?.duringTrim?.dropGuide?.state || 'missing'}`,
        );

        await waitForSegmentTiming(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            expectedStartTime,
            expectedDuration,
            0.05,
        );

        await page.evaluate(async (projectId) => {
            await window.app.loadTimelineProject(projectId);
        }, seededProject.projectId);

        await waitForSegmentTiming(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            expectedStartTime,
            expectedDuration,
            0.05,
        );

        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitForAppReady(page);
        await openTimelineEditor(page, seededProject.projectId);
        await waitForSegmentTiming(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            expectedStartTime,
            expectedDuration,
            0.05,
        );

        const backendProject = await getTimelineProject(seededProject.projectId);
        const backendTrack = (backendProject?.tracks || []).find((track) => track.track_id === seededProject.trackId);
        const backendMovingSegment = (backendTrack?.segments || []).find((segment) => segment.segment_id === movingSegment.segmentId);
        const leftNeighbor = (backendTrack?.segments || []).find((segment) => segment.segment_id === seededProject.seededSegments[0].segmentId);

        assert(
            backendMovingSegment && Math.abs(Number(backendMovingSegment.start_time) - expectedStartTime) <= 0.05,
            `Left trim moved earlier than the available source audio.\nExpected: ${expectedStartTime}\nActual: ${backendMovingSegment?.start_time}`,
        );
        assert(
            backendMovingSegment && Math.abs(Number(backendMovingSegment.duration) - expectedDuration) <= 0.05,
            `Left trim changed the duration even though there was no hidden audio to reveal.\nExpected: ${expectedDuration}\nActual: ${backendMovingSegment?.duration}`,
        );
        assert(
            leftNeighbor && Math.abs(Number(leftNeighbor.start_time) - 0) <= 0.05 && Math.abs(Number(leftNeighbor.duration) - 2) <= 0.05,
            `Left neighbor changed during the trim test.\nActual start: ${leftNeighbor?.start_time}\nActual duration: ${leftNeighbor?.duration}`,
        );

        return {
            projectId: seededProject.projectId,
            segmentId: movingSegment.segmentId,
            expectedStartTime,
            expectedDuration,
            persistedStartTime: Number(backendMovingSegment.start_time),
            persistedDuration: Number(backendMovingSegment.duration),
        };
    } catch (error) {
        const debugNotes = [];

        if (trimDebug) {
            debugNotes.push(`Trim debug: ${JSON.stringify(trimDebug)}`);
        }

        if (page && seededProject?.trackId && seededProject?.seededSegments?.[1]?.segmentId) {
            try {
                const liveTiming = await page.evaluate(({ trackId, segmentId }) => {
                    const segment = window.app?.findTimelineSegment?.(trackId, segmentId);
                    return segment ? {
                        start_time: Number(segment.start_time || 0),
                        duration: Number(segment.duration || 0),
                    } : null;
                }, {
                    trackId: seededProject.trackId,
                    segmentId: seededProject.seededSegments[1].segmentId,
                });
                debugNotes.push(`Live trimmed timing: ${JSON.stringify(liveTiming)}`);
            } catch (debugError) {
                debugNotes.push(`Live trim lookup failed: ${debugError.message}`);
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
