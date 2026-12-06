import {
    assert,
    clearTimelineDebugRequests,
    createIsolatedPage,
    deleteTimelineProject,
    generateScriptCanvasSceneViaUi,
    getAppTimelineSelection,
    getSpeakerScriptLabel,
    getTimelineDebugRequests,
    getTimelineProject,
    launchBrowser,
    listSpeakers,
    openScriptCanvasTimeline,
    waitForAppReady,
    waitForSegmentStartTime,
} from '../support/browserHarness.mjs';

export const scenarioName = 'script-canvas-regenerate-selected-line-isolated';

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let generatedProjectId = null;

    try {
        const speakers = await listSpeakers();
        assert(speakers.length >= 2, 'Need at least two prepared speakers for the regenerate-line regression.');

        const speakerA = getSpeakerScriptLabel(speakers[0]);
        const speakerB = getSpeakerScriptLabel(speakers[1]);
        const scriptText = [
            `${speakerA}: The first line stays untouched so we can compare it later.`,
            `${speakerB}: This line is the one we will rewrite and regenerate in place.`,
            `${speakerA}: Third line stays steady to catch accidental spillover.`,
            `${speakerB}: Final line stays as a control on the second track.`,
        ].join('\n');

        await waitForAppReady(page);
        const generatedScene = await generateScriptCanvasSceneViaUi(page, scriptText, {
            minTracks: 2,
            minSegments: 4,
        });
        generatedProjectId = generatedScene.projectId;

        const baselineSegments = new Map(
            generatedScene.segments.map((segment) => [segment.segmentId, {
                trackId: segment.trackId,
                text: segment.text,
                start_time: segment.start_time,
                duration: segment.duration,
                audio_filename: segment.audio_filename,
            }]),
        );

        await openScriptCanvasTimeline(page, generatedScene.projectId);
        await waitForSegmentStartTime(
            page,
            generatedScene.segments[0].trackId,
            generatedScene.segments[0].segmentId,
            generatedScene.segments[0].start_time,
        );

        const selectionBefore = await getAppTimelineSelection(page);
        const selectedSegment = generatedScene.segments.find((segment) => (
            segment.trackId === selectionBefore.trackId && segment.segmentId === selectionBefore.segmentId
        ));
        assert(
            selectedSegment,
            `Could not match the currently selected clip before regeneration.\nActual selection: ${JSON.stringify(selectionBefore)}`,
        );
        const originalText = selectedSegment.text;
        const rewrittenText = `${originalText} Add a sharper ending so this specific clip changes.`;

        await page.locator('#script-canvas-selected-line-text').fill(rewrittenText);
        await clearTimelineDebugRequests(page);
        await page.locator('#script-canvas-regenerate-selected-line-btn').click();

        await page.waitForFunction(({ trackId, segmentId, expectedText }) => {
            const segment = window.app?.findTimelineSegment?.(trackId, segmentId);
            return Boolean(segment)
                && segment.text === expectedText
                && Boolean(segment.audio_filename)
                && !window.app?.scriptCanvasBusy;
        }, {
            trackId: selectedSegment.trackId,
            segmentId: selectedSegment.segmentId,
            expectedText: rewrittenText,
        }, { timeout: 300000 });

        const debugRequests = await getTimelineDebugRequests(page);
        const generateRequests = debugRequests.filter((request) => (
            request.method === 'POST'
            && request.url.includes('/generate')
        ));
        const targetedGenerateRequests = generateRequests.filter((request) => (
            request.url.includes(`/tracks/${selectedSegment.trackId}/segments/${selectedSegment.segmentId}/generate`)
        ));

        const backendProject = await getTimelineProject(generatedScene.projectId);
        const backendSegments = (backendProject?.tracks || []).flatMap((track) => (track.segments || []).map((segment) => ({
            trackId: track.track_id,
            segmentId: segment.segment_id,
            text: segment.text || '',
            start_time: Number(segment.start_time || 0),
            duration: Number(segment.duration || 0),
            audio_filename: segment.audio_filename || null,
        })));

        const backendSelectedSegment = backendSegments.find((segment) => segment.segmentId === selectedSegment.segmentId);
        const baselineSelectedSegment = baselineSegments.get(selectedSegment.segmentId);
        assert(
            backendSelectedSegment?.text === rewrittenText,
            `Selected segment text did not persist after regeneration.\nExpected: ${rewrittenText}\nActual: ${backendSelectedSegment?.text}`,
        );
        assert(
            backendSelectedSegment?.audio_filename,
            'Selected segment is missing audio after regeneration.',
        );

        const unaffectedSegments = backendSegments.filter((segment) => segment.segmentId !== selectedSegment.segmentId);
        const rippleDelta = Math.max(
            0,
            Number(backendSelectedSegment?.duration || 0) - Number(baselineSelectedSegment?.duration || 0),
        );
        const baselineSelectedEnd = Number(baselineSelectedSegment?.start_time || 0)
            + Number(baselineSelectedSegment?.duration || 0);
        unaffectedSegments.forEach((segment) => {
            const baseline = baselineSegments.get(segment.segmentId);
            assert(baseline, `Missing baseline for unaffected segment ${segment.segmentId}`);
            assert(
                segment.text === baseline.text,
                `Unselected segment text changed during regeneration.\nSegment: ${segment.segmentId}\nExpected: ${baseline.text}\nActual: ${segment.text}`,
            );
            const expectedStartTime = rippleDelta > 0.01 && baseline.start_time + 0.01 >= baselineSelectedEnd
                ? baseline.start_time + rippleDelta
                : baseline.start_time;
            assert(
                Math.abs(segment.start_time - expectedStartTime) <= 0.05,
                `Unselected segment timing did not follow the dialogue ripple policy.\nSegment: ${segment.segmentId}\nExpected: ${expectedStartTime}\nActual: ${segment.start_time}`,
            );
            assert(
                segment.audio_filename === baseline.audio_filename,
                `Unselected segment audio changed during regeneration.\nSegment: ${segment.segmentId}\nExpected: ${baseline.audio_filename}\nActual: ${segment.audio_filename}`,
            );
        });

        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitForAppReady(page);
        await openScriptCanvasTimeline(page, generatedScene.projectId);
        await waitForSegmentStartTime(
            page,
            selectedSegment.trackId,
            selectedSegment.segmentId,
            selectedSegment.start_time,
            0.2,
        );

        const persistedProject = await getTimelineProject(generatedScene.projectId);
        const persistedSegments = (persistedProject?.tracks || []).flatMap((track) => track.segments || []);
        const persistedSelectedSegment = persistedSegments.find((segment) => segment.segment_id === selectedSegment.segmentId);
        assert(
            persistedSelectedSegment?.text === rewrittenText,
            `Regenerated text did not survive reload.\nExpected: ${rewrittenText}\nActual: ${persistedSelectedSegment?.text}`,
        );

        return {
            projectId: generatedScene.projectId,
            segmentId: selectedSegment.segmentId,
            rewrittenText,
            generateRequestCount: targetedGenerateRequests.length,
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
