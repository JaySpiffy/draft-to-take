import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
    assert,
    clearTimelineDebugRequests,
    createIsolatedPage,
    deleteTimelineProject,
    downloadApiBinary,
    dragTimelineSegmentToStart,
    getTimelineDebugRequests,
    getTimelineProject,
    launchBrowser,
    measureLeadingAudioOffsetSeconds,
    openTimelineEditor,
    resolveRepoPath,
    seedTimelineProject,
    apiRequest,
    waitForAppReady,
    waitForSegmentStartTime,
} from '../support/browserHarness.mjs';

export const scenarioName = 'timeline-preview-export-arrangement-truth';

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let seededProject = null;
    let sourceAudioPath = null;

    try {
        seededProject = await seedTimelineProject({
            projectName: `pw-preview-${Date.now()}`,
            segments: [
                {
                    text: 'Preview mix alignment regression line.',
                    start_time: 0,
                    duration: 2.4,
                    targetStartTime: 3,
                },
            ],
        });

        await apiRequest(`/timeline/${seededProject.projectId}/tracks/${seededProject.trackId}/segments/${seededProject.segmentId}/generate`, {
            method: 'POST',
        });

        const generatedProject = await getTimelineProject(seededProject.projectId);
        const generatedTrack = (generatedProject?.tracks || []).find((track) => track.track_id === seededProject.trackId);
        const generatedSegment = (generatedTrack?.segments || []).find((segment) => segment.segment_id === seededProject.segmentId);
        assert(generatedSegment?.audio_filename, 'Expected generated audio before preview-mix export regression.');

        sourceAudioPath = path.join(os.tmpdir(), `${scenarioName}-${Date.now()}-${generatedSegment.audio_filename}`);
        await downloadApiBinary(
            `/timeline/${seededProject.projectId}/assets/audio/${encodeURIComponent(generatedSegment.audio_filename)}`,
            sourceAudioPath,
        );
        const sourceAudioStats = measureLeadingAudioOffsetSeconds(sourceAudioPath, 350);
        const sourceLeadOffsetSeconds = Number(sourceAudioStats.offset_seconds || 0);

        await waitForAppReady(page);
        await openTimelineEditor(page, seededProject.projectId);
        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            seededProject.initialStartTime,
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

        await dragTimelineSegmentToStart(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            seededProject.targetStartTime,
        );

        await waitForSegmentStartTime(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            seededProject.targetStartTime,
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

        assert(exportRequest, 'Expected a timeline export request after previewing the mix.');

        const exportResponse = JSON.parse(exportRequest.responseText || '{}');
        const outputPath = resolveRepoPath(exportResponse.output_path);
        assert(outputPath, `Export response did not include an output path.\nActual: ${exportRequest.responseText}`);

        const exportAudioStats = measureLeadingAudioOffsetSeconds(outputPath, 350);
        const actualExportOffset = Number(exportAudioStats.offset_seconds || 0);
        const expectedExportOffset = Number(seededProject.targetStartTime) + sourceLeadOffsetSeconds;

        assert(
            Math.abs(actualExportOffset - expectedExportOffset) <= 0.35,
            `Preview mix did not preserve the moved clip timing.\nExpected audible start near: ${expectedExportOffset}\nActual audible start: ${actualExportOffset}\nSource lead-in: ${sourceLeadOffsetSeconds}\nExport path: ${outputPath}`,
        );

        return {
            projectId: seededProject.projectId,
            movedSegmentId: seededProject.segmentId,
            sourceLeadOffsetSeconds,
            expectedExportOffset,
            actualExportOffset,
            outputPath,
        };
    } finally {
        try {
            if (sourceAudioPath) {
                await fs.unlink(sourceAudioPath);
            }
        } catch (cleanupError) {
            console.warn(`Source audio cleanup failed for ${sourceAudioPath}:`, cleanupError.message);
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
