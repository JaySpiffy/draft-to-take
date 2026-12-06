import {
    assert,
    captureFailureScreenshot,
    createIsolatedPage,
    createTimelineTrackWithSegments,
    deleteTimelineProject,
    dragTimelineSegmentToStart,
    getAppTimelineSelection,
    getTimelineProject,
    launchBrowser,
    openTimelineEditor,
    seedTimelineProject,
    waitForAppReady,
    waitForSegmentStartTime,
} from '../support/browserHarness.mjs';

export const scenarioName = 'timeline-dense-multitrack-move-selection-persistence';

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let seededProject = null;
    let secondTrack = null;
    let dragDebug = null;

    try {
        seededProject = await seedTimelineProject({
            projectName: `pw-dense-${Date.now()}`,
            trackName: 'Regression Track A',
            segments: [
                {
                    text: 'Primary clip that should move and stay selected.',
                    start_time: 0,
                    duration: 2.4,
                    targetStartTime: 3.25,
                },
                {
                    text: 'Anchor clip later on the same track.',
                    start_time: 7.25,
                    duration: 2.2,
                },
            ],
        });

        secondTrack = await createTimelineTrackWithSegments(seededProject.projectId, {
            speakerIndex: 1,
            trackName: 'Regression Track B',
            segments: [
                {
                    text: 'Secondary track lead clip.',
                    start_time: 1.25,
                    duration: 2.1,
                },
                {
                    text: 'Secondary track tail clip.',
                    start_time: 9.4,
                    duration: 1.8,
                },
            ],
        });

        const movingSegment = seededProject.seededSegments[0];
        const expectedStartTime = movingSegment.targetStartTime;

        await waitForAppReady(page);
        await openTimelineEditor(page, seededProject.projectId);

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            movingSegment.start_time,
        );

        const movingSegmentSelector = `#script-canvas-timeline-content .timeline-track-segment[data-track-id="${seededProject.trackId}"][data-segment-id="${movingSegment.segmentId}"]`;
        await page.locator(movingSegmentSelector).click();

        const selectionBeforeDrag = await getAppTimelineSelection(page);
        assert(
            selectionBeforeDrag.trackId === seededProject.trackId && selectionBeforeDrag.segmentId === movingSegment.segmentId,
            `Expected moving segment to be selected before dragging.\nActual: ${JSON.stringify(selectionBeforeDrag)}`,
        );

        dragDebug = await dragTimelineSegmentToStart(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            expectedStartTime,
        );

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            expectedStartTime,
            0.05,
        );

        const selectionAfterDrag = await getAppTimelineSelection(page);
        assert(
            selectionAfterDrag.trackId === seededProject.trackId && selectionAfterDrag.segmentId === movingSegment.segmentId,
            `Selected segment drifted after dragging.\nActual: ${JSON.stringify(selectionAfterDrag)}`,
        );

        await page.evaluate(async (projectId) => {
            await window.app.loadTimelineProject(projectId);
        }, seededProject.projectId);

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            expectedStartTime,
            0.05,
        );

        const selectionAfterRerender = await getAppTimelineSelection(page);
        assert(
            selectionAfterRerender.trackId === seededProject.trackId && selectionAfterRerender.segmentId === movingSegment.segmentId,
            `Selected segment drifted after rerender.\nActual: ${JSON.stringify(selectionAfterRerender)}`,
        );

        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitForAppReady(page);
        await openTimelineEditor(page, seededProject.projectId);

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            movingSegment.segmentId,
            expectedStartTime,
            0.05,
        );

        const backendProject = await getTimelineProject(seededProject.projectId);
        const primaryTrack = (backendProject?.tracks || []).find((track) => track.track_id === seededProject.trackId);
        const secondaryTrack = (backendProject?.tracks || []).find((track) => track.track_id === secondTrack.trackId);
        const persistedMovingSegment = (primaryTrack?.segments || []).find((segment) => segment.segment_id === movingSegment.segmentId);
        const primaryAnchorSegment = (primaryTrack?.segments || []).find((segment) => segment.segment_id === seededProject.seededSegments[1].segmentId);
        const secondaryLeadSegment = (secondaryTrack?.segments || []).find((segment) => segment.segment_id === secondTrack.seededSegments[0].segmentId);
        const secondaryTailSegment = (secondaryTrack?.segments || []).find((segment) => segment.segment_id === secondTrack.seededSegments[1].segmentId);

        assert(
            persistedMovingSegment && Math.abs(Number(persistedMovingSegment.start_time) - expectedStartTime) <= 0.05,
            `Moved segment did not persist in the dense multi-track scene.\nExpected: ${expectedStartTime}\nActual: ${persistedMovingSegment?.start_time}`,
        );
        assert(
            primaryAnchorSegment && Math.abs(Number(primaryAnchorSegment.start_time) - seededProject.seededSegments[1].start_time) <= 0.05,
            `Primary anchor segment unexpectedly moved.\nExpected: ${seededProject.seededSegments[1].start_time}\nActual: ${primaryAnchorSegment?.start_time}`,
        );
        assert(
            secondaryLeadSegment && Math.abs(Number(secondaryLeadSegment.start_time) - secondTrack.seededSegments[0].start_time) <= 0.05,
            `Secondary lead segment unexpectedly moved.\nExpected: ${secondTrack.seededSegments[0].start_time}\nActual: ${secondaryLeadSegment?.start_time}`,
        );
        assert(
            secondaryTailSegment && Math.abs(Number(secondaryTailSegment.start_time) - secondTrack.seededSegments[1].start_time) <= 0.05,
            `Secondary tail segment unexpectedly moved.\nExpected: ${secondTrack.seededSegments[1].start_time}\nActual: ${secondaryTailSegment?.start_time}`,
        );

        return {
            projectId: seededProject.projectId,
            movedSegmentId: movingSegment.segmentId,
            selectedAfterDrag: selectionAfterDrag,
            persistedStartTime: Number(persistedMovingSegment.start_time),
            unaffectedSegments: [
                {
                    segmentId: primaryAnchorSegment.segment_id,
                    startTime: Number(primaryAnchorSegment.start_time),
                },
                {
                    segmentId: secondaryLeadSegment.segment_id,
                    startTime: Number(secondaryLeadSegment.start_time),
                },
                {
                    segmentId: secondaryTailSegment.segment_id,
                    startTime: Number(secondaryTailSegment.start_time),
                },
            ],
        };
    } catch (error) {
        const debugNotes = [];

        if (seededProject) {
            try {
                const selection = await getAppTimelineSelection(page);
                debugNotes.push(`Selection snapshot: ${JSON.stringify(selection)}`);
            } catch (debugError) {
                debugNotes.push(`Selection lookup failed: ${debugError.message}`);
            }

            try {
                const backendProject = await getTimelineProject(seededProject.projectId);
                const trackSummary = (backendProject?.tracks || []).map((track) => ({
                    trackId: track.track_id,
                    trackName: track.track_name,
                    segments: (track.segments || []).map((segment) => ({
                        segmentId: segment.segment_id,
                        start_time: Number(segment.start_time),
                        duration: Number(segment.duration),
                    })),
                }));
                debugNotes.push(`Backend track summary: ${JSON.stringify(trackSummary)}`);
            } catch (debugError) {
                debugNotes.push(`Backend project lookup failed: ${debugError.message}`);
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
