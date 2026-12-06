import {
    assert,
    captureFailureScreenshot,
    createIsolatedPage,
    deleteTimelineProject,
    generateScriptCanvasSceneViaUi,
    getSpeakerScriptLabel,
    getTimelineProject,
    launchBrowser,
    listSpeakers,
    openScriptCanvasTimeline,
    waitForAppReady,
} from '../support/browserHarness.mjs';

export const scenarioName = 'script-canvas-generated-contiguous-layout';
const MAX_NATURAL_GAP_SECONDS = 0.4;

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let generatedProjectId = null;

    try {
        const speakers = await listSpeakers();
        assert(speakers.length >= 1, 'Need at least one prepared speaker for the contiguous Script Canvas layout regression.');

        const preferredSpeaker = speakers.find((speaker) => /joerogan/i.test(speaker.filename || '') || /joerogan/i.test(speaker.name || ''))
            || speakers[0];
        const speaker = getSpeakerScriptLabel(preferredSpeaker);
        const scriptText = [
            `${speaker}: Quick edge check on clip one.`,
            `${speaker}: Clip two should start exactly where clip one ends.`,
            `${speaker}: Clip three keeps the same-track layout honest.`,
        ].join('\n');

        await waitForAppReady(page);
        const generatedScene = await generateScriptCanvasSceneViaUi(page, scriptText, {
            minTracks: 1,
            minSegments: 3,
        });
        generatedProjectId = generatedScene.projectId;

        const primaryTrack = generatedScene.tracks[0];
        const sortedSegments = generatedScene.segments
            .filter((segment) => segment.trackId === primaryTrack.track_id)
            .sort((left, right) => left.start_time - right.start_time);

        assert(sortedSegments.length >= 3, `Expected three generated segments on one track.\nActual: ${sortedSegments.length}`);

        for (let index = 0; index < sortedSegments.length - 1; index += 1) {
            const currentSegment = sortedSegments[index];
            const nextSegment = sortedSegments[index + 1];
            const expectedNextStart = currentSegment.start_time + currentSegment.duration;
            const actualGap = nextSegment.start_time - expectedNextStart;
            assert(
                actualGap >= -0.05 && actualGap <= MAX_NATURAL_GAP_SECONDS,
                `Generated same-track clips should preserve natural spacing without overlapping.\nSegment ${currentSegment.segmentId} ends at ${expectedNextStart.toFixed(2)}s\nNext segment ${nextSegment.segmentId} starts at ${nextSegment.start_time.toFixed(2)}s\nGap: ${actualGap.toFixed(2)}s`,
            );
        }

        await openScriptCanvasTimeline(page, generatedScene.projectId);

        const firstSelector = `#script-canvas-timeline-content .timeline-track-segment[data-track-id="${sortedSegments[0].trackId}"][data-segment-id="${sortedSegments[0].segmentId}"]`;
        const secondSelector = `#script-canvas-timeline-content .timeline-track-segment[data-track-id="${sortedSegments[1].trackId}"][data-segment-id="${sortedSegments[1].segmentId}"]`;

        const firstSegment = page.locator(firstSelector);
        const secondSegment = page.locator(secondSelector);
        await firstSegment.waitFor({ state: 'visible', timeout: 60000 });
        await secondSegment.waitFor({ state: 'visible', timeout: 60000 });

        const firstBox = await firstSegment.boundingBox();
        const secondBox = await secondSegment.boundingBox();
        assert(firstBox && secondBox, 'Could not read the generated segment bounding boxes in Script Canvas.');

        const visualGapPx = secondBox.x - (firstBox.x + firstBox.width);
        const firstTimingGap = sortedSegments[1].start_time - (sortedSegments[0].start_time + sortedSegments[0].duration);
        const pixelsPerSecond = await page.evaluate(() => Number(window.app?.timelinePixelsPerSecond || 0));
        const expectedVisualGapPx = firstTimingGap * pixelsPerSecond;
        assert(
            Math.abs(visualGapPx - expectedVisualGapPx) <= 4,
            `Generated blocks should visually match their saved timing gap.\nExpected visual gap: ${expectedVisualGapPx.toFixed(2)}px\nActual visual gap: ${visualGapPx.toFixed(2)}px`,
        );

        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitForAppReady(page);
        await openScriptCanvasTimeline(page, generatedScene.projectId);

        const backendProject = await getTimelineProject(generatedScene.projectId);
        const backendTrack = (backendProject?.tracks || []).find((track) => track.track_id === primaryTrack.track_id);
        const backendSegments = (backendTrack?.segments || [])
            .map((segment) => ({
                segmentId: segment.segment_id,
                start_time: Number(segment.start_time || 0),
                duration: Number(segment.duration || 0),
            }))
            .sort((left, right) => left.start_time - right.start_time);

        for (let index = 0; index < backendSegments.length - 1; index += 1) {
            const currentSegment = backendSegments[index];
            const nextSegment = backendSegments[index + 1];
            const expectedNextStart = currentSegment.start_time + currentSegment.duration;
            const actualGap = nextSegment.start_time - expectedNextStart;
            assert(
                actualGap >= -0.05 && actualGap <= MAX_NATURAL_GAP_SECONDS,
                `Persisted generated same-track clips should keep natural spacing after reload.\nSegment ${currentSegment.segmentId} ends at ${expectedNextStart.toFixed(2)}s\nNext segment ${nextSegment.segmentId} starts at ${nextSegment.start_time.toFixed(2)}s\nGap: ${actualGap.toFixed(2)}s`,
            );
        }

        return {
            projectId: generatedScene.projectId,
            trackId: primaryTrack.track_id,
            segmentCount: backendSegments.length,
            visualGapPx: Number(visualGapPx.toFixed(2)),
            firstTimingGap: Number(firstTimingGap.toFixed(2)),
        };
    } catch (error) {
        if (page) {
            const screenshotPath = await captureFailureScreenshot(page, `${scenarioName}-${Date.now()}`);
            error.message = `${error.message}\nFailure screenshot: ${screenshotPath}`;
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
