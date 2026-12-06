import {
    assert,
    clearTimelineDebugRequests,
    createIsolatedPage,
    deleteTimelineProject,
    generateScriptCanvasSceneViaUi,
    getSpeakerScriptLabel,
    getTimelineDebugRequests,
    getTimelineProject,
    launchBrowser,
    listSpeakers,
    openTimelineEditor,
    waitForAppReady,
} from '../support/browserHarness.mjs';

export const scenarioName = 'timeline-selected-line-regenerate-persistence';

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let generatedProjectId = null;

    try {
        const speakers = await listSpeakers();
        assert(speakers.length >= 2, 'Need at least two prepared speakers for the inline timeline regenerate regression.');

        const speakerA = getSpeakerScriptLabel(speakers[0]);
        const speakerB = getSpeakerScriptLabel(speakers[1]);
        const scriptText = [
            `${speakerA}: First line stays steady so we can catch accidental spillover.`,
            `${speakerB}: This is the clip we will rewrite and regenerate from the timeline panel.`,
            `${speakerA}: Third line stays untouched as another guard rail.`,
            `${speakerB}: Final line stays put on the second track as a control.`,
        ].join('\n');

        await waitForAppReady(page);
        const generatedScene = await generateScriptCanvasSceneViaUi(page, scriptText, {
            minTracks: 2,
            minSegments: 4,
            timeoutMs: 600000,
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

        await openTimelineEditor(page, generatedScene.projectId);

        const firstSegment = page.locator('#script-canvas-timeline-content .timeline-track-segment').first();
        await firstSegment.click();

        await page.waitForFunction(() => Boolean(document.getElementById('script-canvas-selected-line-text')), {}, { timeout: 60000 });

        const selection = await page.evaluate(() => ({
            trackId: window.app?.selectedTimelineTrackId || null,
            segmentId: window.app?.selectedTimelineSegmentId || null,
        }));
        const selectedSegment = generatedScene.segments.find((segment) => (
            segment.trackId === selection.trackId && segment.segmentId === selection.segmentId
        ));
        assert(
            selectedSegment,
            `Could not match the currently selected timeline clip.\nSelection: ${JSON.stringify(selection)}`,
        );

        const rewrittenText = `${selectedSegment.text} Tighten the ending and make it land with more confidence.`;
        const expectedEmotionText = 'confident, sharper, a little amused';
        const expectedWeight = 1.3;

        await page.locator('#script-canvas-selected-line-text').fill(rewrittenText);
        await page.locator('#script-canvas-selected-emotion-mode').selectOption('from_text');
        await page.locator('#script-canvas-selected-emotion-text').fill(expectedEmotionText);
        await page.locator('#script-canvas-selected-emotion-weight').fill(String(expectedWeight));

        await clearTimelineDebugRequests(page);
        await page.locator('#script-canvas-regenerate-selected-line-btn').click();

        await page.waitForFunction(({ trackId, segmentId, expectedText, expectedEmotionText, expectedWeight }) => {
            const segment = window.app?.findTimelineSegment?.(trackId, segmentId);

            return Boolean(segment)
                && segment.text === expectedText
                && segment.emotion_control_method === 'from_text'
                && segment.emotion_text === expectedEmotionText
                && Math.abs(Number(segment.emotion_weight || 0) - expectedWeight) <= 0.05
                && Boolean(segment.audio_filename);
        }, {
            trackId: selectedSegment.trackId,
            segmentId: selectedSegment.segmentId,
            expectedText: rewrittenText,
            expectedEmotionText,
            expectedWeight,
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
            emotion_control_method: segment.emotion_control_method || 'from_speaker',
            emotion_text: segment.emotion_text || null,
            emotion_weight: Number(segment.emotion_weight || 0),
        })));

        const backendSelectedSegment = backendSegments.find((segment) => segment.segmentId === selectedSegment.segmentId);
        const baselineSelectedSegment = baselineSegments.get(selectedSegment.segmentId);
        assert(
            backendSelectedSegment?.text === rewrittenText,
            `Selected segment text did not persist after inline regeneration.\nExpected: ${rewrittenText}\nActual: ${backendSelectedSegment?.text}`,
        );
        assert(
            backendSelectedSegment?.emotion_control_method === 'from_text',
            `Selected segment emotion mode did not persist.\nExpected: from_text\nActual: ${backendSelectedSegment?.emotion_control_method}`,
        );
        assert(
            backendSelectedSegment?.emotion_text === expectedEmotionText,
            `Selected segment emotion prompt did not persist.\nExpected: ${expectedEmotionText}\nActual: ${backendSelectedSegment?.emotion_text}`,
        );
        assert(
            Math.abs(Number(backendSelectedSegment?.emotion_weight || 0) - expectedWeight) <= 0.05,
            `Selected segment emotion weight did not persist.\nExpected: ${expectedWeight}\nActual: ${backendSelectedSegment?.emotion_weight}`,
        );
        assert(
            backendSelectedSegment?.audio_filename,
            'Selected segment is missing audio after inline regeneration.',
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
                `Unselected segment text changed during inline regeneration.\nSegment: ${segment.segmentId}\nExpected: ${baseline.text}\nActual: ${segment.text}`,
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
                `Unselected segment audio changed during inline regeneration.\nSegment: ${segment.segmentId}\nExpected: ${baseline.audio_filename}\nActual: ${segment.audio_filename}`,
            );
        });

        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        await waitForAppReady(page);
        await openTimelineEditor(page, generatedScene.projectId);

        await page.locator(
            `#script-canvas-timeline-content .timeline-track-segment[data-track-id="${selectedSegment.trackId}"][data-segment-id="${selectedSegment.segmentId}"]`,
        ).click();

        await page.waitForFunction((expectedText) => {
            const input = document.getElementById('script-canvas-selected-line-text');
            return Boolean(input) && input.value === expectedText;
        }, rewrittenText, { timeout: 60000 });

        return {
            projectId: generatedScene.projectId,
            segmentId: selectedSegment.segmentId,
            rewrittenText,
            expectedEmotionText,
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
