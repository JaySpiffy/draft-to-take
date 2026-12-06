import {
    assert,
    captureFailureScreenshot,
    createIsolatedPage,
    deleteTimelineProject,
    generateScriptCanvasSceneViaUi,
    getAppSegmentTiming,
    getSpeakerScriptLabel,
    getTimelineProject,
    launchBrowser,
    listSpeakers,
    openScriptCanvasTimeline,
    trimTimelineSegmentEdgeToTime,
    waitForAppReady,
    waitForSegmentTiming,
} from '../support/browserHarness.mjs';

export const scenarioName = 'script-canvas-generated-right-trim-boundary-persistence';

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let generatedProjectId = null;
    let trimDebug = null;
    let movingSegment = null;
    let neighborSegment = null;
    let expectedDuration = null;

    try {
        const speakers = await listSpeakers();
        assert(speakers.length >= 1, 'Need at least one prepared speaker for the Studio trim regression.');

        const speaker = getSpeakerScriptLabel(speakers[0]);
        const scriptText = [
            `${speaker}: First generated line for right trim testing in the Studio timeline.`,
            `${speaker}: Second generated line creates the neighbor clamp on the same track.`,
            `${speaker}: Third generated line keeps the lane realistic for the trim regression.`,
            `${speaker}: Fourth generated line makes sure the track stays busy.`,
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
        const expectedEndTime = Number(neighborSegment.start_time.toFixed(2));
        expectedDuration = Number((expectedEndTime - movingSegment.start_time).toFixed(2));
        const attemptedTrimEnd = Number((neighborSegment.start_time + 0.8).toFixed(2));

        assert(expectedDuration > 0.1, `Expected a positive trimmed duration.\nActual: ${expectedDuration}`);

        await openScriptCanvasTimeline(page, generatedScene.projectId);
        await waitForSegmentTiming(
            page,
            movingSegment.trackId,
            movingSegment.segmentId,
            movingSegment.start_time,
            movingSegment.duration,
            0.1,
        );

        trimDebug = await trimTimelineSegmentEdgeToTime(
            page,
            movingSegment.trackId,
            movingSegment.segmentId,
            'right',
            attemptedTrimEnd,
            { scopeSelector: '#script-canvas-timeline-content' },
        );

        const dropGuideLabel = trimDebug?.duringTrim?.dropGuide?.label || '';
        const guideTimeMatch = dropGuideLabel.match(/([\d.]+)s\s*$/);
        const guideTime = guideTimeMatch ? Number(guideTimeMatch[1]) : NaN;

        assert(
            Number.isFinite(guideTime) && Math.abs(guideTime - expectedEndTime) <= 0.05,
            `During right trim, the drop guide label did not land near the expected clamp.\nExpected near: ${expectedEndTime}s\nActual: ${dropGuideLabel || 'missing'}`,
        );
        assert(
            ['clamped-right', 'locked'].includes(trimDebug?.duringTrim?.dropGuide?.state),
            `During right trim, the drop guide did not show a right boundary clamp.\nActual: ${trimDebug?.duringTrim?.dropGuide?.state || 'missing'}`,
        );

        await waitForSegmentTiming(
            page,
            movingSegment.trackId,
            movingSegment.segmentId,
            movingSegment.start_time,
            expectedDuration,
            0.05,
        );

        await page.evaluate(async (projectId) => {
            await window.app.loadTimelineProject(projectId);
            window.app.renderScriptCanvasTimelineSummary?.();
        }, generatedScene.projectId);

        await waitForSegmentTiming(
            page,
            movingSegment.trackId,
            movingSegment.segmentId,
            movingSegment.start_time,
            expectedDuration,
            0.05,
        );

        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitForAppReady(page);
        await openScriptCanvasTimeline(page, generatedScene.projectId);
        await waitForSegmentTiming(
            page,
            movingSegment.trackId,
            movingSegment.segmentId,
            movingSegment.start_time,
            expectedDuration,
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
            backendMovingSegment && Math.abs(backendMovingSegment.start_time - movingSegment.start_time) <= 0.05,
            `Trimmed Studio segment changed start time unexpectedly.\nExpected: ${movingSegment.start_time}\nActual: ${backendMovingSegment?.start_time}`,
        );
        assert(
            backendMovingSegment && Math.abs(backendMovingSegment.duration - expectedDuration) <= 0.05,
            `Trimmed Studio segment did not persist the expected duration.\nExpected: ${expectedDuration}\nActual: ${backendMovingSegment?.duration}`,
        );
        assert(
            backendNeighborSegment && Math.abs(backendNeighborSegment.start_time - neighborSegment.start_time) <= 0.05,
            `Neighbor segment moved during Studio trim.\nExpected: ${neighborSegment.start_time}\nActual: ${backendNeighborSegment?.start_time}`,
        );
        assert(
            backendSegments.every((segment) => Boolean(segment.audio_filename)),
            'Expected every generated segment to keep audio after the Studio trim test.',
        );

        return {
            projectId: generatedScene.projectId,
            segmentId: movingSegment.segmentId,
            expectedDuration,
            persistedDuration: backendMovingSegment.duration,
            expectedEndTime,
        };
    } catch (error) {
        const debugNotes = [];

        if (trimDebug) {
            debugNotes.push(`Trim debug: ${JSON.stringify(trimDebug)}`);
        }

        if (page && movingSegment) {
            try {
                const liveTiming = await getAppSegmentTiming(page, movingSegment.trackId, movingSegment.segmentId);
                debugNotes.push(`Live trimmed timing: ${JSON.stringify(liveTiming)}`);
            } catch (debugError) {
                debugNotes.push(`Live trim lookup failed: ${debugError.message}`);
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
                        audio_filename: segment.audio_filename || null,
                    })),
                }));
                debugNotes.push(`Backend tracks: ${JSON.stringify(backendTracks)}`);
            } catch (debugError) {
                debugNotes.push(`Backend project lookup failed: ${debugError.message}`);
            }
        }

        if (movingSegment && neighborSegment) {
            debugNotes.push(`Moving original timing: ${JSON.stringify({ start_time: movingSegment.start_time, duration: movingSegment.duration })}`);
            debugNotes.push(`Neighbor original timing: ${JSON.stringify({ start_time: neighborSegment.start_time, duration: neighborSegment.duration })}`);
            debugNotes.push(`Expected trimmed duration: ${expectedDuration}`);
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
