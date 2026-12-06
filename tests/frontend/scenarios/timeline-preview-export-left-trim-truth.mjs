import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import {
    assert,
    apiRequest,
    createIsolatedPage,
    deleteTimelineProject,
    getTimelineProject,
    launchBrowser,
    measureLeadingAudioOffsetSeconds,
    openTimelineEditor,
    REPO_ROOT,
    resolveRepoPath,
    seedTimelineProject,
    trimTimelineSegmentEdgeToTime,
    waitForAppReady,
    waitForSegmentTiming,
} from '../support/browserHarness.mjs';

export const scenarioName = 'timeline-preview-export-left-trim-truth';

function createSyntheticLeftTrimFixture(outputPath) {
    const pythonScript = [
        'import math, struct, sys, wave',
        'from pathlib import Path',
        'output_path = Path(sys.argv[1])',
        'output_path.parent.mkdir(parents=True, exist_ok=True)',
        'frame_rate = 22050',
        'silence_frames = int(frame_rate * 1.0)',
        'tone_frames = int(frame_rate * 1.0)',
        'amplitude = 12000',
        'frequency = 440.0',
        'samples = [0] * silence_frames',
        'samples.extend(int(amplitude * math.sin((2.0 * math.pi * frequency * i) / frame_rate)) for i in range(tone_frames))',
        'with wave.open(str(output_path), "wb") as wav_file:',
        '    wav_file.setnchannels(1)',
        '    wav_file.setsampwidth(2)',
        '    wav_file.setframerate(frame_rate)',
        '    wav_file.writeframes(b"".join(struct.pack("<h", sample) for sample in samples))',
    ].join('\n');

    const result = spawnSync('python', ['-c', pythonScript, outputPath], {
        encoding: 'utf8',
    });

    if (result.status !== 0) {
        throw new Error(`Failed to create synthetic left-trim fixture.\n${result.stderr || result.stdout}`);
    }
}

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    let seededProject = null;
    let trimDebug = null;
    let stagedAudioPath = null;
    let outputPath = null;

    try {
        seededProject = await seedTimelineProject({
            projectName: `pw-left-trim-truth-${Date.now()}`,
            segments: [
                {
                    text: 'Synthetic left trim truth regression line.',
                    start_time: 0,
                    duration: 2.0,
                },
            ],
        });

        const stagedFilename = `pw-left-trim-truth-${Date.now()}.wav`;
        stagedAudioPath = path.join(REPO_ROOT, 'shared', 'audio', 'outputs', stagedFilename);
        await fs.mkdir(path.dirname(stagedAudioPath), { recursive: true });
        createSyntheticLeftTrimFixture(stagedAudioPath);

        await apiRequest(`/timeline/${seededProject.projectId}/tracks/${seededProject.trackId}/segments/${seededProject.segmentId}/properties`, {
            method: 'PUT',
            body: JSON.stringify({
                audio_filename: stagedFilename,
                duration: 2.0,
                source_offset: 0.0,
            }),
        });

        await waitForAppReady(page);
        await openTimelineEditor(page, seededProject.projectId);
        await waitForSegmentTiming(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            0,
            2.0,
            0.05,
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
        });

        trimDebug = await trimTimelineSegmentEdgeToTime(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            'left',
            0.5,
        );

        await waitForSegmentTiming(
            page,
            seededProject.trackId,
            seededProject.segmentId,
            0.5,
            1.5,
            0.05,
        );

        const trimmedProject = await getTimelineProject(seededProject.projectId);
        const trimmedTrack = (trimmedProject?.tracks || []).find((track) => track.track_id === seededProject.trackId);
        const trimmedSegment = (trimmedTrack?.segments || []).find((segment) => segment.segment_id === seededProject.segmentId);

        assert(trimmedSegment, 'Expected the trimmed segment to still exist after the left trim.');
        assert(
            Math.abs(Number(trimmedSegment.source_offset || 0) - 0.5) <= 0.05,
            `Left trim did not persist the expected source offset.\nExpected: 0.5\nActual: ${trimmedSegment?.source_offset}\nTrim debug: ${JSON.stringify(trimDebug)}`,
        );

        const exportResponse = await apiRequest(`/timeline/${seededProject.projectId}/export`, {
            method: 'POST',
            body: JSON.stringify({
                project_id: seededProject.projectId,
                output_filename: `pw-left-trim-export-${Date.now()}`,
                format: 'wav',
                output_bitrate_kbps: 192,
                duck_overlaps: false,
                duck_amount_db: 6.0,
                duck_fade_ms: 120,
                normalize_segments: false,
                target_level_dbfs: -19.0,
                peak_limit_dbfs: -1.0,
                normalize_final_mix: false,
                trim_leading_silence: false,
                trim_trailing_silence: false,
                fade_in_ms: 0,
                fade_out_ms: 0,
            }),
        });

        outputPath = resolveRepoPath(exportResponse.output_path);
        assert(outputPath, `Left-trim export did not return an output path.\nActual: ${JSON.stringify(exportResponse)}`);

        const exportAudioStats = measureLeadingAudioOffsetSeconds(outputPath, 350);
        const firstAudibleOffset = Number(exportAudioStats.offset_seconds || 0);

        assert(
            Math.abs(firstAudibleOffset - 1.0) <= 0.08,
            `Left trim export did not honor the source in-point.\nExpected first audible audio near: 1.0s\nActual: ${firstAudibleOffset}s\nTrim debug: ${JSON.stringify(trimDebug)}`,
        );

        return {
            projectId: seededProject.projectId,
            segmentId: seededProject.segmentId,
            persistedSourceOffset: Number(trimmedSegment.source_offset || 0),
            firstAudibleOffset,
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
            if (stagedAudioPath) {
                await fs.unlink(stagedAudioPath);
            }
        } catch (cleanupError) {
            console.warn(`Synthetic audio cleanup failed for ${stagedAudioPath}:`, cleanupError.message);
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
