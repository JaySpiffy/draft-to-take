import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { chromium } from './playwrightRuntime.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

export const APP_URL = process.env.INDEXTTS_APP_URL || 'http://localhost:3000';
export const API_URL = process.env.INDEXTTS_API_URL || 'http://localhost:8001/api';
export const ARTIFACTS_DIR = path.join(REPO_ROOT, 'tests', 'frontend', 'artifacts');

export function resolveRepoPath(candidatePath) {
    if (!candidatePath) {
        return candidatePath;
    }
    const normalizedCandidate = String(candidatePath).replace(/\\/g, '/');
    if (normalizedCandidate === '/app') {
        return REPO_ROOT;
    }
    if (normalizedCandidate.startsWith('/app/')) {
        return path.join(REPO_ROOT, normalizedCandidate.slice('/app/'.length));
    }
    return path.isAbsolute(candidatePath) ? candidatePath : path.join(REPO_ROOT, candidatePath);
}

const BROWSER_CANDIDATES = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
];

function toJson(value) {
    return JSON.stringify(value, null, 2);
}

export function getSpeakerScriptLabel(speaker) {
    return speaker?.name || String(speaker?.filename || '').replace(/\.(wav|mp3|ogg|flac|m4a)$/i, '');
}

export function assert(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}

export async function ensureArtifactsDir() {
    await fs.mkdir(ARTIFACTS_DIR, { recursive: true });
}

export async function resolveBrowserExecutable() {
    const overrideCandidate = process.env.INDEXTTS_BROWSER_EXECUTABLE
        ? [process.env.INDEXTTS_BROWSER_EXECUTABLE]
        : [];
    const candidateList = [...new Set([...overrideCandidate, ...BROWSER_CANDIDATES])];

    for (const candidate of candidateList) {
        try {
            await fs.access(candidate);
            return candidate;
        } catch (error) {
            // Try the next browser path.
        }
    }

    throw new Error(
        `Could not find a local Chromium browser. Checked:\n${BROWSER_CANDIDATES.join('\n')}`,
    );
}

export async function launchBrowser() {
    const overrideCandidate = process.env.INDEXTTS_BROWSER_EXECUTABLE
        ? [process.env.INDEXTTS_BROWSER_EXECUTABLE]
        : [];
    const candidateList = [...new Set([...overrideCandidate, ...BROWSER_CANDIDATES])];
    const launchErrors = [];

    for (const executablePath of candidateList) {
        try {
            await fs.access(executablePath);
            return await chromium.launch({
                headless: process.env.INDEXTTS_PLAYWRIGHT_HEADED === '1' ? false : true,
                executablePath,
            });
        } catch (error) {
            launchErrors.push(`${executablePath}: ${error.message}`);
        }
    }

    throw new Error(
        `Could not launch a local Chromium browser.\nChecked:\n${candidateList.join('\n')}\nErrors:\n${launchErrors.join('\n')}`,
    );
}

export async function createIsolatedPage(browser) {
    const context = await browser.newContext({
        viewport: { width: 1600, height: 1100 },
    });

    await context.addInitScript(() => {
        window.localStorage.clear();
        window.sessionStorage.clear();
    });

    const page = await context.newPage();
    return { context, page };
}

export async function waitForAppReady(page) {
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => Boolean(window.app), { timeout: 60000 });
    await page.waitForFunction(() => {
        const statusText = document.querySelector('#api-status .status-text')?.textContent || '';
        return statusText && !statusText.includes('Checking API');
    }, { timeout: 60000 });
    await ensurePreparedSpeakers(page);
    await page.evaluate(() => {
        const existingDebug = window.__timelineRegressionDebug || {
            requests: [],
            patched: false,
        };

        if (!existingDebug.patched) {
            const originalFetch = window.fetch.bind(window);
            window.fetch = async (...args) => {
                const [input, init] = args;
                const url = typeof input === 'string' ? input : input?.url || '';
                const method = String(init?.method || (typeof input !== 'string' ? input?.method : '') || 'GET').toUpperCase();
                const shouldTrack = url.includes('/timeline/') && (method === 'PUT' || method === 'POST' || method === 'DELETE');

                const response = await originalFetch(...args);

                if (shouldTrack) {
                    let responseText = '';
                    try {
                        responseText = await response.clone().text();
                    } catch (error) {
                        responseText = `<unavailable: ${error.message}>`;
                    }

                    existingDebug.requests.push({
                        url,
                        method,
                        status: response.status,
                        requestBody: init?.body || null,
                        responseText,
                    });

                    if (existingDebug.requests.length > 40) {
                        existingDebug.requests = existingDebug.requests.slice(-40);
                    }
                }

                return response;
            };

            existingDebug.patched = true;
        }

        window.__timelineRegressionDebug = existingDebug;
    });
}

export async function ensurePreparedSpeakers(page) {
    await page.waitForFunction(() => {
        const state = window.app?.voiceLibraryState;
        return Boolean(
            state
            && !state.speakersLoading
            && Array.isArray(state.speakers)
            && state.speakers.length > 0
        );
    }, undefined, { timeout: 120000 });
}

export async function clearTimelineDebugRequests(page) {
    await page.evaluate(() => {
        if (window.__timelineRegressionDebug) {
            window.__timelineRegressionDebug.requests = [];
        }
    });
}

export async function getTimelineDebugRequests(page) {
    return page.evaluate(() => window.__timelineRegressionDebug?.requests || []);
}

export async function openTimelineEditor(page, projectId) {
    return openScriptCanvasTimeline(page, projectId);
}

export async function openScriptCanvasTimeline(page, projectId) {
    await page.evaluate(async (targetProjectId) => {
        window.app.switchTab('script-canvas');
        window.app.scriptCanvasTimelineExpanded = true;
        window.localStorage.setItem('indexttsScriptCanvasTimelineExpanded', 'true');
        window.app.applyScriptCanvasTimelineState?.();
        await window.app.loadTimelineProjects();
        await window.app.loadTimelineProject(targetProjectId);
        window.app.renderScriptCanvasTimelineSummary?.();
    }, projectId);

    await page.waitForFunction((targetProjectId) => {
        return window.app?.currentTab === 'script-canvas'
            && window.app?.currentTimelineProjectId === targetProjectId
            && document.querySelector('#script-canvas-timeline-content .script-canvas-timeline-segment');
    }, projectId, { timeout: 60000 });
}

export async function openScriptCanvas(page) {
    await page.evaluate(async () => {
        window.app.switchTab('script-canvas');
        window.app.scriptCanvasTimelineExpanded = true;
        window.localStorage.setItem('indexttsScriptCanvasTimelineExpanded', 'true');
        window.app.applyScriptCanvasTimelineState?.();
    });

    await page.waitForFunction(() => window.app?.currentTab === 'script-canvas', undefined, { timeout: 60000 });
}

export async function apiRequest(endpoint, options = {}) {
    const response = await fetch(`${API_URL}${endpoint}`, {
        headers: {
            'Content-Type': 'application/json',
            ...(options.headers || {}),
        },
        ...options,
    });

    const rawText = await response.text();
    let data = {};

    if (rawText) {
        try {
            data = JSON.parse(rawText);
        } catch (error) {
            throw new Error(`Expected JSON from ${endpoint} but received:\n${rawText}`);
        }
    }

    if (!response.ok) {
        let detail = data?.detail || data?.message || rawText || `${response.status} ${response.statusText}`;
        if (typeof detail !== 'string') {
            try {
                detail = JSON.stringify(detail, null, 2);
            } catch (error) {
                detail = String(detail);
            }
        }
        throw new Error(`API ${options.method || 'GET'} ${endpoint} failed: ${detail}`);
    }

    return data;
}

export async function downloadApiBinary(endpoint, destinationPath) {
    const response = await fetch(`${API_URL}${endpoint}`);
    if (!response.ok) {
        throw new Error(`API GET ${endpoint} failed: ${response.status} ${response.statusText}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    await fs.mkdir(path.dirname(destinationPath), { recursive: true });
    await fs.writeFile(destinationPath, Buffer.from(arrayBuffer));
    return destinationPath;
}

export async function listSpeakers() {
    const data = await apiRequest('/speakers/');
    return data?.speakers || [];
}

export async function getTimelineProject(projectId) {
    const data = await apiRequest(`/timeline/${projectId}`);
    return data?.project || null;
}

export async function deleteTimelineProject(projectId) {
    await apiRequest(`/timeline/${projectId}`, { method: 'DELETE' });
}

export async function createTimelineTrackWithSegments(projectId, options = {}) {
    assert(projectId, 'Need a timeline project id before creating tracks.');

    const speakers = await listSpeakers();
    assert(speakers.length > 0, 'Need at least one prepared speaker before creating timeline tracks.');

    const speakerIndex = Number.isInteger(options.speakerIndex) ? options.speakerIndex : 0;
    const selectedSpeaker = speakers[Math.max(0, Math.min(speakers.length - 1, speakerIndex))];
    const speakerFilename = options.speakerFilename || selectedSpeaker.filename;
    const trackName = options.trackName || 'Regression Track';
    const segments = Array.isArray(options.segments) && options.segments.length
        ? options.segments
        : [{
            text: 'Browser regression line.',
            start_time: 0,
            duration: 2.5,
            targetStartTime: 3,
        }];

    const trackResponse = await apiRequest(`/timeline/${projectId}/tracks`, {
        method: 'POST',
        body: JSON.stringify({
            track_name: trackName,
            speaker_filename: speakerFilename,
        }),
    });

    const trackId = trackResponse?.track?.track_id;
    assert(trackId, `Timeline track creation did not return a track id.\n${toJson(trackResponse)}`);

    const createdSegments = [];

    for (const [index, segmentSpec] of segments.entries()) {
        const segmentResponse = await apiRequest(`/timeline/${projectId}/tracks/${trackId}/segments`, {
            method: 'POST',
            body: JSON.stringify({
                track_id: trackId,
                text: segmentSpec.text || `Browser regression line ${index + 1}.`,
                start_time: Number(segmentSpec.start_time ?? 0),
                duration: Number(segmentSpec.duration ?? 2.5),
                emotion_control_method: 'from_speaker',
                emotion_weight: 1,
                emotion_vectors: [],
                emotion_text: '',
                use_random_sampling: false,
                max_text_tokens_per_segment: 140,
                do_sample: false,
                top_p: 0.8,
                top_k: 30,
                temperature: 0.8,
                length_penalty: 0,
                num_beams: 3,
                repetition_penalty: 10,
                max_mel_tokens: 600,
            }),
        });

        const segmentId = segmentResponse?.segment?.segment_id;
        assert(segmentId, `Timeline segment creation did not return a segment id.\n${toJson(segmentResponse)}`);

        createdSegments.push({
            segmentId,
            text: segmentResponse.segment?.text || segmentSpec.text || '',
            start_time: Number(segmentResponse.segment?.start_time ?? segmentSpec.start_time ?? 0),
            duration: Number(segmentResponse.segment?.duration ?? segmentSpec.duration ?? 2.5),
            targetStartTime: segmentSpec.targetStartTime,
        });
    }

    return {
        trackId,
        trackName,
        speakerFilename,
        segmentId: createdSegments[0]?.segmentId || null,
        segmentIds: createdSegments.map((segment) => segment.segmentId),
        seededSegments: createdSegments,
        initialStartTime: createdSegments[0]?.start_time ?? 0,
        targetStartTime: createdSegments[0]?.targetStartTime ?? 3,
    };
}

export async function seedTimelineProject(options = {}) {
    const projectName = options.projectName || `pw-regression-${Date.now()}`;

    const projectResponse = await apiRequest('/timeline/create', {
        method: 'POST',
        body: JSON.stringify({
            project_name: projectName,
            description: 'Playwright regression seed project',
        }),
    });

    const projectId = projectResponse?.project?.project_id;
    assert(projectId, `Timeline project creation did not return a project id.\n${toJson(projectResponse)}`);

    const primaryTrack = await createTimelineTrackWithSegments(projectId, {
        speakerIndex: options.speakerIndex,
        speakerFilename: options.speakerFilename,
        trackName: options.trackName || 'Regression Track',
        segments: Array.isArray(options.segments) && options.segments.length
            ? options.segments
            : [{
                text: 'Browser regression anchor line.',
                start_time: 0,
                duration: 2.5,
                targetStartTime: 3,
            }],
    });

    return {
        projectId,
        projectName,
        trackId: primaryTrack.trackId,
        segmentId: primaryTrack.segmentId,
        segmentIds: primaryTrack.segmentIds,
        seededSegments: primaryTrack.seededSegments,
        initialStartTime: primaryTrack.initialStartTime,
        targetStartTime: primaryTrack.targetStartTime,
    };
}

export async function getAppSegmentStartTime(page, trackId, segmentId) {
    return page.evaluate(({ targetTrackId, targetSegmentId }) => {
        const segment = window.app?.findTimelineSegment?.(targetTrackId, targetSegmentId);
        return segment ? Number(segment.start_time) : null;
    }, { targetTrackId: trackId, targetSegmentId: segmentId });
}

export async function getAppSegmentTiming(page, trackId, segmentId) {
    return page.evaluate(({ targetTrackId, targetSegmentId }) => {
        const segment = window.app?.findTimelineSegment?.(targetTrackId, targetSegmentId);
        if (!segment) {
            return null;
        }
        return {
            start_time: Number(segment.start_time || 0),
            duration: Number(segment.duration || 0),
        };
    }, { targetTrackId: trackId, targetSegmentId: segmentId });
}

export async function getAppTimelineSelection(page) {
    return page.evaluate(() => ({
        trackId: window.app?.selectedTimelineTrackId || null,
        segmentId: window.app?.selectedTimelineSegmentId || null,
    }));
}

export async function generateScriptCanvasSceneViaUi(page, scriptText, options = {}) {
    const {
        minTracks = 1,
        minSegments = 1,
        timeoutMs = 300000,
        generateAudio = true,
    } = options;

    await openScriptCanvas(page);
    await page.locator('#script-canvas-editor').fill(String(scriptText || ''));
    await page.locator('#script-canvas-generate-lines-btn').click();

    await page.waitForFunction(({ expectedMinTracks, expectedMinSegments }) => {
        const project = window.app?.currentTimelineProject;
        if (!project || window.app?.currentTab !== 'script-canvas') {
            return null;
        }

        const tracks = Array.isArray(project.tracks) ? project.tracks : [];
        const segments = tracks.flatMap((track) => (track.segments || []).map((segment) => ({
            trackId: track.track_id,
            trackName: track.track_name,
            segmentId: segment.segment_id,
            text: segment.text || '',
            start_time: Number(segment.start_time || 0),
            duration: Number(segment.duration || 0),
            audio_filename: segment.audio_filename || null,
        })));

        if (
            tracks.length < expectedMinTracks
            || segments.length < expectedMinSegments
            || window.app?.scriptCanvasBusy
        ) {
            return null;
        }

        return true;
    }, {
        expectedMinTracks: minTracks,
        expectedMinSegments: minSegments,
    }, { timeout: timeoutMs });

    if (generateAudio) {
        // Arrangement regressions exercise generated audio persistence, not
        // performance direction. Use the explicit neutral path so the normal
        // Generate Audio gate can keep requiring authored emotion vectors.
        await page.locator('#script-canvas-generate-neutral-audio-btn').click();
    }

    const generationState = await page.waitForFunction(({ expectedMinTracks, expectedMinSegments, shouldHaveAudio }) => {
        const project = window.app?.currentTimelineProject;
        if (!project || window.app?.currentTab !== 'script-canvas') {
            return null;
        }

        const tracks = Array.isArray(project.tracks) ? project.tracks : [];
        const segments = tracks.flatMap((track) => (track.segments || []).map((segment) => ({
            trackId: track.track_id,
            trackName: track.track_name,
            segmentId: segment.segment_id,
            text: segment.text || '',
            start_time: Number(segment.start_time || 0),
            duration: Number(segment.duration || 0),
            audio_filename: segment.audio_filename || null,
        })));

        if (
            tracks.length < expectedMinTracks
            || segments.length < expectedMinSegments
            || (shouldHaveAudio && segments.some((segment) => !segment.audio_filename))
            || window.app?.scriptCanvasBusy
        ) {
            return null;
        }

        return {
            projectId: project.project_id,
            tracks,
            segments,
        };
    }, {
        expectedMinTracks: minTracks,
        expectedMinSegments: minSegments,
        shouldHaveAudio: generateAudio,
    }, { timeout: timeoutMs });

    return generationState.jsonValue();
}

export async function waitForSegmentStartTime(page, trackId, segmentId, expectedStartTime, tolerance = 0.01) {
    await page.waitForFunction(({ targetTrackId, targetSegmentId, expectedValue, toleranceValue }) => {
        const segment = window.app?.findTimelineSegment?.(targetTrackId, targetSegmentId);
        if (!segment) {
            return false;
        }
        return Math.abs(Number(segment.start_time) - expectedValue) <= toleranceValue;
    }, {
        targetTrackId: trackId,
        targetSegmentId: segmentId,
        expectedValue: expectedStartTime,
        toleranceValue: tolerance,
    }, { timeout: 60000 });
}

export async function waitForSegmentTiming(page, trackId, segmentId, expectedStartTime, expectedDuration, tolerance = 0.01) {
    await page.waitForFunction(({ targetTrackId, targetSegmentId, expectedStart, expectedDurationValue, toleranceValue }) => {
        const segment = window.app?.findTimelineSegment?.(targetTrackId, targetSegmentId);
        if (!segment) {
            return false;
        }
        return Math.abs(Number(segment.start_time) - expectedStart) <= toleranceValue
            && Math.abs(Number(segment.duration) - expectedDurationValue) <= toleranceValue;
    }, {
        targetTrackId: trackId,
        targetSegmentId: segmentId,
        expectedStart: expectedStartTime,
        expectedDurationValue: expectedDuration,
        toleranceValue: tolerance,
    }, { timeout: 60000 });
}

export async function dragTimelineSegmentToStart(page, trackId, segmentId, targetStartTime, options = {}) {
    const currentStartTime = await getAppSegmentStartTime(page, trackId, segmentId);
    assert(currentStartTime !== null, `Could not find segment ${segmentId} before dragging.`);

    const pixelsPerSecond = await page.evaluate(() => Number(window.app?.timelinePixelsPerSecond || 0));
    assert(pixelsPerSecond > 0, `Invalid timeline pixels-per-second value: ${pixelsPerSecond}`);

    const scopeSelector = options.scopeSelector || '#script-canvas-timeline-content';
    const selector = `${scopeSelector} .timeline-track-segment[data-track-id="${trackId}"][data-segment-id="${segmentId}"]`;
    const segment = page.locator(selector);
    await segment.waitFor({ state: 'visible', timeout: 60000 });
    await segment.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);

    const lane = segment.locator('xpath=ancestor::div[contains(@class, "timeline-track-lane")][1]');
    await lane.waitFor({ state: 'visible', timeout: 60000 });

    const box = await segment.boundingBox();
    assert(box, `Could not read bounding box for ${selector}`);
    const laneBox = await lane.boundingBox();
    assert(laneBox, `Could not read lane bounding box for ${selector}`);

    const deltaX = (targetStartTime - currentStartTime) * pixelsPerSecond;
    const grabPosition = options.grabPosition || 'left';
    let startX = box.x + Math.min(18, Math.max(8, box.width * 0.2));
    if (grabPosition === 'center') {
        startX = box.x + (box.width / 2);
    } else if (grabPosition === 'right') {
        const rightSafeOffset = Math.max(18, Math.min(box.width - 24, box.width * 0.65));
        startX = box.x + rightSafeOffset;
    }
    const centerY = box.y + (box.height / 2);
    const targetPointerX = laneBox.x + (targetStartTime * pixelsPerSecond);
    const pointerTravelX = targetPointerX - startX;
    const steps = Number.isInteger(options.steps) && options.steps > 0
        ? options.steps
        : Math.max(12, Math.round(Math.abs(pointerTravelX) / 12));

    await page.mouse.move(startX, centerY);
    await page.mouse.down();
    await page.mouse.move(targetPointerX, centerY, { steps });
    const duringDrag = await page.evaluate(({ targetTrackId, targetSegmentId, targetSelector }) => {
        const segment = window.app?.findTimelineSegment?.(targetTrackId, targetSegmentId);
        const element = document.querySelector(targetSelector);
        const laneElement = element?.closest('.timeline-track-lane');
        const dragState = window.app?.timelineDragState
            ? {
                moved: window.app.timelineDragState.moved,
                previewStartTime: window.app.timelineDragState.previewStartTime,
                originalStartTime: window.app.timelineDragState.originalStartTime,
                minStartTime: window.app.timelineDragState.minStartTime,
                maxStartTime: window.app.timelineDragState.maxStartTime,
                dragAnchorMode: window.app.timelineDragState.dragAnchorMode || '',
            }
            : null;

        return {
            liveStartTime: segment ? Number(segment.start_time) : null,
            elementLeft: element?.style?.left || '',
            metaText: element?.querySelector('.timeline-segment-meta')?.textContent || '',
            dropGuide: {
                label: laneElement?.dataset?.dropLabel || '',
                state: laneElement?.dataset?.dropState || '',
            },
            dragState,
        };
    }, {
        targetTrackId: trackId,
        targetSegmentId: segmentId,
        targetSelector: selector,
    });
    await page.mouse.up();
    await page.waitForTimeout(500);

    const afterDrop = await page.evaluate(({ targetTrackId, targetSegmentId, targetSelector }) => {
        const segment = window.app?.findTimelineSegment?.(targetTrackId, targetSegmentId);
        const element = document.querySelector(targetSelector);
        return {
            liveStartTime: segment ? Number(segment.start_time) : null,
            elementLeft: element?.style?.left || '',
            metaText: element?.querySelector('.timeline-segment-meta')?.textContent || '',
            dragStatePresent: Boolean(window.app?.timelineDragState),
            requests: window.__timelineRegressionDebug?.requests || [],
        };
    }, {
        targetTrackId: trackId,
        targetSegmentId: segmentId,
        targetSelector: selector,
    });

    return {
        currentStartTime,
        targetStartTime,
        pixelsPerSecond,
        deltaX,
        pointerTravelX,
        box,
        laneBox,
        grabPosition,
        duringDrag,
        afterDrop,
    };
}

export async function trimTimelineSegmentEdgeToTime(page, trackId, segmentId, edge, targetTime, options = {}) {
    assert(edge === 'left' || edge === 'right', `Unsupported trim edge: ${edge}`);

    const currentTiming = await getAppSegmentTiming(page, trackId, segmentId);
    assert(currentTiming, `Could not find segment ${segmentId} before trimming.`);

    const pixelsPerSecond = await page.evaluate(() => Number(window.app?.timelinePixelsPerSecond || 0));
    assert(pixelsPerSecond > 0, `Invalid timeline pixels-per-second value: ${pixelsPerSecond}`);

    const scopeSelector = options.scopeSelector || '#script-canvas-timeline-content';
    const selector = `${scopeSelector} .timeline-track-segment[data-track-id="${trackId}"][data-segment-id="${segmentId}"]`;
    const handleSelector = `${selector} .timeline-segment-trim-handle[data-trim-edge="${edge}"]`;
    const handle = page.locator(handleSelector);
    await handle.waitFor({ state: 'visible', timeout: 60000 });
    await handle.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);

    const box = await handle.boundingBox();
    assert(box, `Could not read bounding box for ${handleSelector}`);

    const currentEdgeTime = edge === 'left'
        ? currentTiming.start_time
        : currentTiming.start_time + currentTiming.duration;
    const deltaX = (targetTime - currentEdgeTime) * pixelsPerSecond;
    const startX = box.x + (box.width / 2);
    const centerY = box.y + (box.height / 2);
    const steps = Math.max(12, Math.round(Math.abs(deltaX) / 12));

    await page.mouse.move(startX, centerY);
    await page.mouse.down();
    await page.mouse.move(startX + deltaX, centerY, { steps });
    const duringTrim = await page.evaluate(({ targetTrackId, targetSegmentId, targetSelector }) => {
        const segment = window.app?.findTimelineSegment?.(targetTrackId, targetSegmentId);
        const element = document.querySelector(targetSelector);
        const laneElement = element?.closest('.timeline-track-lane');
        const trimState = window.app?.timelineTrimState
            ? {
                edge: window.app.timelineTrimState.edge,
                previewStartTime: window.app.timelineTrimState.previewStartTime,
                previewDuration: window.app.timelineTrimState.previewDuration,
                minEdgeTime: window.app.timelineTrimState.minEdgeTime,
                maxEdgeTime: window.app.timelineTrimState.maxEdgeTime,
            }
            : null;

        return {
            liveTiming: segment ? {
                start_time: Number(segment.start_time || 0),
                duration: Number(segment.duration || 0),
            } : null,
            elementLeft: element?.style?.left || '',
            elementWidth: element?.style?.width || '',
            metaText: element?.querySelector('.timeline-segment-meta')?.textContent || '',
            dropGuide: {
                label: laneElement?.dataset?.dropLabel || '',
                state: laneElement?.dataset?.dropState || '',
            },
            trimState,
        };
    }, {
        targetTrackId: trackId,
        targetSegmentId: segmentId,
        targetSelector: selector,
    });
    await page.mouse.up();
    await page.waitForTimeout(500);

    const afterDrop = await page.evaluate(({ targetTrackId, targetSegmentId, targetSelector }) => {
        const segment = window.app?.findTimelineSegment?.(targetTrackId, targetSegmentId);
        const element = document.querySelector(targetSelector);
        return {
            liveTiming: segment ? {
                start_time: Number(segment.start_time || 0),
                duration: Number(segment.duration || 0),
            } : null,
            elementLeft: element?.style?.left || '',
            elementWidth: element?.style?.width || '',
            metaText: element?.querySelector('.timeline-segment-meta')?.textContent || '',
            trimStatePresent: Boolean(window.app?.timelineTrimState),
            requests: window.__timelineRegressionDebug?.requests || [],
        };
    }, {
        targetTrackId: trackId,
        targetSegmentId: segmentId,
        targetSelector: selector,
    });

    return {
        currentTiming,
        edge,
        targetTime,
        pixelsPerSecond,
        deltaX,
        box,
        duringTrim,
        afterDrop,
    };
}

export async function captureFailureScreenshot(page, filenameStem) {
    await ensureArtifactsDir();
    const screenshotPath = path.join(ARTIFACTS_DIR, `${filenameStem}.png`);
    await page.screenshot({
        path: screenshotPath,
        fullPage: true,
    });
    return screenshotPath;
}

export function measureLeadingAudioOffsetSeconds(audioPath, threshold = 350) {
    assert(audioPath, 'Need an audio path before measuring leading offset.');

    const pythonScript = [
        'import json, sys, wave',
        'from pathlib import Path',
        'audio_path = Path(sys.argv[1])',
        'threshold = int(sys.argv[2])',
        'with wave.open(str(audio_path), "rb") as wav_file:',
        '    frame_rate = wav_file.getframerate()',
        '    sample_width = wav_file.getsampwidth()',
        '    frame_count = wav_file.getnframes()',
        '    channel_count = wav_file.getnchannels()',
        '    raw = wav_file.readframes(frame_count)',
        'if sample_width == 1:',
        '    values = [abs(byte - 128) for byte in raw]',
        'elif sample_width == 2:',
        '    import array',
        '    samples = array.array("h")',
        '    samples.frombytes(raw)',
        '    values = [abs(sample) for sample in samples]',
        'else:',
        '    raise RuntimeError(f"Unsupported WAV sample width: {sample_width}")',
        'first_index = None',
        'for index, value in enumerate(values):',
        '    if value >= threshold:',
        '        first_index = index',
        '        break',
        'if first_index is None:',
        '    offset_seconds = None',
        'else:',
        '    frame_index = first_index // max(channel_count, 1)',
        '    offset_seconds = frame_index / float(frame_rate)',
        'total_duration_seconds = frame_count / float(frame_rate)',
        'print(json.dumps({"offset_seconds": offset_seconds, "frame_rate": frame_rate, "channel_count": channel_count, "total_duration_seconds": total_duration_seconds}))',
    ].join('\n');

    const result = spawnSync('python', ['-c', pythonScript, audioPath, String(threshold)], {
        encoding: 'utf8',
    });

    if (result.status !== 0) {
        throw new Error(`Failed to measure leading audio offset for ${audioPath}\n${result.stderr || result.stdout}`);
    }

    const parsed = JSON.parse(String(result.stdout || '{}').trim());
    return parsed;
}
