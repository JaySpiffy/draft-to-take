import fs from 'node:fs/promises';
import path from 'node:path';

import {
    assert,
    apiRequest,
    clearTimelineDebugRequests,
    createIsolatedPage,
    deleteTimelineProject,
    getTimelineDebugRequests,
    getTimelineProject,
    launchBrowser,
    measureLeadingAudioOffsetSeconds,
    openTimelineEditor,
    resolveRepoPath,
    seedTimelineProject,
    trimTimelineSegmentEdgeToTime,
    waitForAppReady,
    waitForSegmentTiming,
} from '../support/browserHarness.mjs';

export const scenarioName = 'timeline-preview-export-right-trim-truth';

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let seededProject = null;
    let trimDebug = null;
    let outputPath = null;

    try {
        seededProject = await seedTimelineProject({
            projectName: `pw-preview-trim-${Date.now()}`,
            segments: [
                {
                    text: 'Preview mix trim truth regression line.',
                    start_time: 0,
                    duration: 4.8,
                },
            ],
        });

        await apiRequest(`/timeline/${seededProject.projectId}/tracks/${seededProject.trackId}/segments/${seededProject.segmentId}/generate`, {
            method: 'POST',
        });

        const generatedProject = await getTimelineProject(seededProject.projectId);
        const generatedTrack = (generatedProject?.tracks || []).find((track) => track.track_id === seededProject.trackId);
        const generatedSegment = (generatedTrack?.segments || []).find((segment) => segment.segment_id === seededProject.segmentId);
        assert(generatedSegment?.audio_filename, 'Expected generated audio before trim preview regression.');

        const originalDuration = Number(generatedSegment.duration || 0);
        const expectedTrimmedDuration = Number(Math.max(0.5, originalDuration - 1.0).toFixed(2));
        const attemptedTrimEnd = Number((Number(generatedSegment.start_time || 0) + expectedTrimmedDuration).toFixed(2));

        await waitForAppReady(page);
        await openTimelineEditor(page, seededProject.projectId);
        await waitForSegmentTiming(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            Number(generatedSegment.start_time || 0),
            originalDuration,
            0.1,
        );

        await page.evaluate(() => {
            const format = document.getElementById('timeline-output-format');
            if (format) {
                format.value = 'wav';
            }

            const trimLeading = document.getElementById('timeline-trim-leading-silence');
            if (trimLeading) {
                trimLeading.checked = false;
            }

            const trimTrailing = document.getElementById('timeline-trim-trailing-silence');
            if (trimTrailing) {
                trimTrailing.checked = false;
            }

            const fadeIn = document.getElementById('timeline-fade-in-ms');
            if (fadeIn) {
                fadeIn.value = '0';
            }

            const fadeOut = document.getElementById('timeline-fade-out-ms');
            if (fadeOut) {
                fadeOut.value = '0';
            }

            window.app.currentTimelineExportFilename = null;
            window.app.timelineExportDirty = true;
        });

        trimDebug = await trimTimelineSegmentEdgeToTime(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            'right',
            attemptedTrimEnd,
        );

        await waitForSegmentTiming(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            Number(generatedSegment.start_time || 0),
            expectedTrimmedDuration,
            0.05,
        );

        await clearTimelineDebugRequests(page);
        await page.locator('#script-canvas-play-timeline-btn').click();

        await page.waitForFunction(() => {
            const exportFilename = window.app?.currentTimelineExportFilename;
            const requests = window.__timelineRegressionDebug?.requests || [];
            const exportRequestSeen = requests.some((request) => request.url.includes('/export') && request.method === 'POST');
            return exportFilename && exportRequestSeen;
        }, undefined, { timeout: 180000 });

        const debugRequests = await getTimelineDebugRequests(page);
        const exportRequest = [...debugRequests].reverse().find((request) => (
            request.method === 'POST'
            && request.url.includes(`/timeline/${seededProject.projectId}/export`)
        ));

        assert(exportRequest, 'Expected a timeline export request after previewing the trimmed mix.');

        const exportResponse = JSON.parse(exportRequest.responseText || '{}');
        outputPath = resolveRepoPath(exportResponse.output_path);
        assert(outputPath, `Trimmed export response did not include an output path.\nActual: ${exportRequest.responseText}`);

        const exportAudioStats = measureLeadingAudioOffsetSeconds(outputPath, 350);
        const actualExportDuration = Number(exportAudioStats.total_duration_seconds || 0);

        assert(
            Math.abs(actualExportDuration - expectedTrimmedDuration) <= 0.35,
            `Preview mix did not preserve the trimmed clip duration.\nExpected mix length near: ${expectedTrimmedDuration}\nActual mix length: ${actualExportDuration}\nTrim debug: ${JSON.stringify(trimDebug)}`,
        );

        return {
            projectId: seededProject.projectId,
            segmentId: seededProject.segmentId,
            originalDuration,
            expectedTrimmedDuration,
            actualExportDuration,
            outputPath,
        };
    } finally {
        try {
            if (outputPath) {
                await fs.unlink(outputPath);
            }
        } catch (cleanupError) {
            console.warn(`Export cleanup failed for ${outputPath}:`, cleanupError.message);
        }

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
