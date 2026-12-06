import {
    assert,
    captureFailureScreenshot,
    createIsolatedPage,
    deleteTimelineProject,
    dragTimelineSegmentToStart,
    generateScriptCanvasSceneViaUi,
    getAppSegmentStartTime,
    getSpeakerScriptLabel,
    getTimelineProject,
    launchBrowser,
    listSpeakers,
    openScriptCanvasTimeline,
    waitForAppReady,
    waitForSegmentStartTime,
} from '../support/browserHarness.mjs';

export const scenarioName = 'script-canvas-generated-same-track-boundary-clamp';

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let generatedProjectId = null;
    let movingSegment = null;
    let neighborSegment = null;
    let expectedClampedStartTime = null;
    let attemptedStartTime = null;
    let dragDebug = null;

    try {
        const speakers = await listSpeakers();
        assert(speakers.length >= 1, 'Need at least one prepared speaker for the same-track boundary regression.');

        const speaker = getSpeakerScriptLabel(speakers[0]);
        const scriptText = [
            `${speaker}: First generated line for same-track clamp testing.`,
            `${speaker}: Second generated line acts as the neighbor boundary.`,
            `${speaker}: Third generated line keeps the track busy and realistic.`,
            `${speaker}: Fourth generated line makes the lane feel like real use.`,
        ].join('\n');

        await waitForAppReady(page);
        const generatedScene = await generateScriptCanvasSceneViaUi(page, scriptText, {
            minTracks: 1,
            minSegments: 4,
        });
        generatedProjectId = generatedScene.projectId;

        const primaryTrack = generatedScene.tracks[0];
        const sortedSegments = generatedScene.segments
            .filter((segment) => segment.trackId === primaryTrack.track_id)
            .sort((left, right) => left.start_time - right.start_time);

        assert(sortedSegments.length >= 4, `Expected four generated segments on the same track.\nActual: ${sortedSegments.length}`);

        movingSegment = sortedSegments[0];
        neighborSegment = sortedSegments[1];
        expectedClampedStartTime = Math.max(
            0,
            Math.floor((neighborSegment.start_time - movingSegment.duration) * 100) / 100,
        );
        attemptedStartTime = Number((neighborSegment.start_time + 0.9).toFixed(2));

        await openScriptCanvasTimeline(page, generatedScene.projectId);
        await waitForSegmentStartTime(
            page,
            movingSegment.trackId,
            movingSegment.segmentId,
            movingSegment.start_time,
            0.1,
        );

        dragDebug = await dragTimelineSegmentToStart(
            page,
            movingSegment.trackId,
            movingSegment.segmentId,
            attemptedStartTime,
            { scopeSelector: '#script-canvas-timeline-content' },
        );

        const expectedGuideSuffix = `${expectedClampedStartTime.toFixed(2).replace(/\.?0+$/, '')}s`;
        assert(
            dragDebug?.duringDrag?.dropGuide?.label?.endsWith(expectedGuideSuffix),
            `During drag, the drop guide label did not match the clamped start.\nExpected suffix: ${expectedGuideSuffix}\nActual: ${dragDebug?.duringDrag?.dropGuide?.label || 'missing'}`,
        );
        assert(
            ['clamped-right', 'locked'].includes(dragDebug?.duringDrag?.dropGuide?.state),
            `During drag, the drop guide did not show a boundary clamp state.\nActual: ${dragDebug?.duringDrag?.dropGuide?.state || 'missing'}`,
        );

        await waitForSegmentStartTime(
            page,
            movingSegment.trackId,
            movingSegment.segmentId,
            expectedClampedStartTime,
            0.05,
        );

        await page.evaluate(async (projectId) => {
            await window.app.loadTimelineProject(projectId);
            window.app.renderScriptCanvasTimelineSummary?.();
        }, generatedScene.projectId);

        await waitForSegmentStartTime(
            page,
            movingSegment.trackId,
            movingSegment.segmentId,
            expectedClampedStartTime,
            0.05,
        );

        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitForAppReady(page);
        await openScriptCanvasTimeline(page, generatedScene.projectId);

        await waitForSegmentStartTime(
            page,
            movingSegment.trackId,
            movingSegment.segmentId,
            expectedClampedStartTime,
            0.05,
        );

        const backendProject = await getTimelineProject(generatedScene.projectId);
        const backendTrack = (backendProject?.tracks || []).find((track) => track.track_id === movingSegment.trackId);
        const backendSegments = (backendTrack?.segments || []).map((segment) => ({
            segmentId: segment.segment_id,
            start_time: Number(segment.start_time || 0),
            duration: Number(segment.duration || 0),
            audio_filename: segment.audio_filename || null,
        }));
        const backendMovingSegment = backendSegments.find((segment) => segment.segmentId === movingSegment.segmentId);
        const backendNeighborSegment = backendSegments.find((segment) => segment.segmentId === neighborSegment.segmentId);

        assert(
            backendMovingSegment && Math.abs(backendMovingSegment.start_time - expectedClampedStartTime) <= 0.05,
            `Generated same-track move did not persist to the clamp boundary.\nExpected: ${expectedClampedStartTime}\nActual: ${backendMovingSegment?.start_time}`,
        );
        assert(
            backendNeighborSegment && Math.abs(backendNeighborSegment.start_time - neighborSegment.start_time) <= 0.05,
            `Neighbor segment moved during same-track clamp.\nExpected: ${neighborSegment.start_time}\nActual: ${backendNeighborSegment?.start_time}`,
        );
        assert(
            backendSegments.every((segment) => Boolean(segment.audio_filename)),
            'Expected every same-track generated segment to keep audio after the clamp test.',
        );

        return {
            projectId: generatedScene.projectId,
            movedSegmentId: movingSegment.segmentId,
            attemptedStartTime,
            expectedClampedStartTime,
            persistedStartTime: backendMovingSegment.start_time,
        };
    } catch (error) {
        const debugNotes = [];

        if (page && movingSegment) {
            try {
                const liveStartTime = await getAppSegmentStartTime(page, movingSegment.trackId, movingSegment.segmentId);
                debugNotes.push(`Live moving segment start: ${liveStartTime}`);
            } catch (debugError) {
                debugNotes.push(`Live moving segment lookup failed: ${debugError.message}`);
            }
        }

        if (generatedProjectId) {
            try {
                const backendProject = await getTimelineProject(generatedProjectId);
                const backendTracks = (backendProject?.tracks || []).map((track) => ({
                    trackId: track.track_id,
                    segments: (track.segments || []).map((segment) => ({
                        segmentId: segment.segment_id,
                        start_time: Number(segment.start_time || 0),
                        duration: Number(segment.duration || 0),
                    })),
                }));
                debugNotes.push(`Backend tracks: ${JSON.stringify(backendTracks)}`);
            } catch (debugError) {
                debugNotes.push(`Backend project lookup failed: ${debugError.message}`);
            }
        }

        if (dragDebug) {
            debugNotes.push(`Drag debug: ${JSON.stringify(dragDebug)}`);
        }

        if (movingSegment && neighborSegment) {
            debugNotes.push(`Attempted start: ${attemptedStartTime}`);
            debugNotes.push(`Expected clamp: ${expectedClampedStartTime}`);
            debugNotes.push(`Neighbor original start: ${neighborSegment.start_time}`);
            debugNotes.push(`Moving duration: ${movingSegment.duration}`);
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
