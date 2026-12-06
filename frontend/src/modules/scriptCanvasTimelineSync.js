import {
    buildScriptCanvasCombinedSceneContent,
    createScriptCanvasCollectionId,
    normalizeScriptCanvasEmotionVector,
    normalizeScriptCanvasLineMatchText,
    normalizeScriptCanvasTimelineSyncStateValue,
    safeScriptCanvasNumber,
} from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';

IndexTTSApp.prototype.setScriptCanvasChapterTimelineSyncState = function(chapterId, state = null, { persist = false } = {}) {
    if (!chapterId) {
        return;
    }

    const normalizedState = normalizeScriptCanvasTimelineSyncStateValue(state);
    const nextSerialized = JSON.stringify(normalizedState);
    let changed = false;

    this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters().map((chapter) => {
        if (chapter.id !== chapterId) {
            return chapter;
        }

        const selectedScene = this.getSelectedScriptCanvasScene(chapter);
        if (!selectedScene) {
            return chapter;
        }

        const currentSerialized = JSON.stringify(normalizeScriptCanvasTimelineSyncStateValue(selectedScene.timelineSyncState));
        if (currentSerialized === nextSerialized) {
            return chapter;
        }

        changed = true;
        return {
            ...chapter,
            scenes: (chapter.scenes || []).map((scene) => (
                scene.id === selectedScene.id
                    ? {
                        ...scene,
                        timelineSyncState: normalizedState,
                    }
                    : scene
            )),
            selectedSceneId: selectedScene.id,
            timelineSyncState: normalizedState,
        };
    });

    if (!changed) {
        return;
    }

    if (chapterId === this.scriptCanvasState.selectedScriptCanvasChapterId) {
        this.renderScriptCanvasTimelineSummary?.();
        this.renderScriptCanvasTimelineSyncBanner?.();
    }

    if (persist) {
        this.scheduleDraftSessionPersist?.();
    }
};

IndexTTSApp.prototype.getActiveScriptCanvasTimelineSyncState = function() {
    const activeChapter = this.getSelectedScriptCanvasChapter?.();
    const activeScene = this.getSelectedScriptCanvasScene?.(activeChapter);
    const state = normalizeScriptCanvasTimelineSyncStateValue(activeScene?.timelineSyncState || activeChapter?.timelineSyncState);
    if (state) {
        return state;
    }

    const pending = this.scriptCanvasState.pendingScriptCanvasTimelineSync;
    if (
        pending
        && activeChapter?.id
        && pending.chapterId === activeChapter.id
        && (activeScene?.timelineProjectId || null) === pending.projectId
    ) {
        return {
            kind: 'pending-sync',
            message: 'Checking the linked timeline after your script edit...',
        };
    }

    return null;
};

IndexTTSApp.prototype.updateScriptCanvasMatchedTimeline = async function() {
    const activeChapter = this.getSelectedScriptCanvasChapter?.();
    const activeScene = this.getSelectedScriptCanvasScene?.(activeChapter);
    const editor = document.getElementById('script-canvas-editor');
    const chapterId = activeChapter?.id || '';
    const projectId = activeScene?.timelineProjectId || null;
    if (!chapterId || !projectId || !editor) {
        this.showNotification?.('Warning', 'Place the active scene before updating matched timeline clips.', 'warning');
        return null;
    }
    if (this.scriptCanvasState.scriptCanvasBusy || this.scriptCanvasState.scriptCanvasTimelineSyncInFlight) {
        this.showNotification?.('Info', 'Timeline sync is already busy. Try again when the current action finishes.', 'info');
        return null;
    }

    if (this.scriptCanvasState.scriptCanvasTimelineSyncTimer) {
        window.clearTimeout(this.scriptCanvasState.scriptCanvasTimelineSyncTimer);
        this.scriptCanvasState.scriptCanvasTimelineSyncTimer = null;
    }
    this.scriptCanvasState.pendingScriptCanvasTimelineSync = null;
    this.scriptCanvasState.scriptCanvasTimelineSyncInFlight = true;

    let result = null;
    try {
        result = await this.syncScriptCanvasTimelineToMatchEditor({
            chapterId,
            projectId,
            scriptText: editor.value || '',
        });
        if (result?.synced) {
            const changedCount = Number(result.changedCount || 0);
            this.showNotification?.(
                'Success',
                changedCount
                    ? `Updated ${changedCount} matched timeline clip${changedCount === 1 ? '' : 's'}.`
                    : 'Timeline clips already match the script.',
                'success',
            );
        } else {
            const state = this.getActiveScriptCanvasTimelineSyncState?.();
            const kind = String(state?.kind || '').trim();
            this.showNotification?.(
                kind === 'needs-rebuild' ? 'Timeline Needs Rebuild' : 'Timeline Needs Attention',
                kind === 'needs-rebuild'
                    ? 'Matched update can only cover safe text edits. Use Rebuild Scene to recreate clips from the script.'
                    : (state?.message || 'The timeline could not be updated from the current script.'),
                kind === 'needs-rebuild' ? 'warning' : 'info',
            );
        }
        return result;
    } catch (error) {
        console.error('Failed to update Script Canvas matched clips:', error);
        this.showNotification?.('Error', error.message || 'Failed to update matched timeline clips.', 'error');
        return null;
    } finally {
        this.scriptCanvasState.scriptCanvasTimelineSyncInFlight = false;
        if (this.scriptCanvasState.pendingScriptCanvasTimelineSync) {
            this.scheduleScriptCanvasTimelineSync(this.scriptCanvasState.pendingScriptCanvasTimelineSync);
        }
    }
};

IndexTTSApp.prototype.renderScriptCanvasTimelineSyncBanner = function() {
    const banner = document.getElementById('script-canvas-timeline-sync-banner');
    if (!banner) {
        return;
    }

    const state = this.getActiveScriptCanvasTimelineSyncState?.();
    if (!state) {
        banner.hidden = true;
        banner.innerHTML = '';
        banner.className = 'script-canvas-timeline-sync-banner';
        return;
    }

    const kind = String(state.kind || '').trim() || 'info';
    const isRebuild = kind === 'needs-rebuild';
    const isBusy = kind === 'syncing' || kind === 'pending-sync';
    const icon = isRebuild
        ? 'fa-triangle-exclamation'
        : isBusy
            ? 'fa-arrows-rotate'
            : 'fa-circle-info';
    const title = isRebuild
        ? 'Timeline out of sync'
        : isBusy
            ? 'Timeline sync in progress'
            : 'Timeline needs attention';
    const message = state.message || 'The linked timeline needs attention before generation continues.';

    banner.hidden = false;
    banner.className = `script-canvas-timeline-sync-banner is-${kind.replace(/[^a-z0-9_-]+/gi, '-')}`;
    banner.innerHTML = `
        <div class="script-canvas-timeline-sync-copy">
            <i class="fas ${icon} ${isBusy ? 'fa-spin' : ''}" aria-hidden="true"></i>
            <div>
                <strong>${this.escapeHtml?.(title) || title}</strong>
                <span>${this.escapeHtml?.(message) || message}</span>
            </div>
        </div>
        ${isRebuild ? `
            <div class="script-canvas-timeline-sync-actions">
                <button class="btn btn-secondary btn-small" id="script-canvas-update-matched-timeline-btn" type="button">
                    <i class="fas fa-link"></i> Update Matched Clips
                </button>
                <button class="btn btn-primary btn-small" id="script-canvas-rebuild-timeline-btn" type="button">
                    <i class="fas fa-wand-magic-sparkles"></i> Rebuild Scene
                </button>
            </div>
        ` : ''}
    `;

    banner.querySelector('#script-canvas-update-matched-timeline-btn')?.addEventListener('click', () => {
        this.updateScriptCanvasMatchedTimeline?.().catch((error) => {
            console.error('Failed to update Script Canvas matched timeline clips:', error);
        });
    });
    banner.querySelector('#script-canvas-rebuild-timeline-btn')?.addEventListener('click', () => {
        this.generateScriptCanvasTimelineFromCanvas?.().catch((error) => {
            console.error('Failed to rebuild Script Canvas timeline:', error);
        });
    });
};

IndexTTSApp.prototype.syncScriptCanvasTimelineForActiveChapter = async function() {
    const activeChapter = this.getSelectedScriptCanvasChapter();
    const activeScene = this.getSelectedScriptCanvasScene(activeChapter);
    const targetProjectId = activeScene?.timelineProjectId || null;

    if (!targetProjectId) {
        this.clearActiveTimelineProjectState?.({ render: true });
        return;
    }

    if (this.timelineState.currentTimelineProjectId === targetProjectId) {
        this.renderScriptCanvasTimelineSummary?.();
        return;
    }

    try {
        await this.loadTimelineProject?.(targetProjectId, {
            suppressErrorNotification: true,
            suppressErrorLog: true,
        });
    } catch (error) {
        if (!/timeline project not found/i.test(String(error?.message || ''))) {
            console.warn('Failed to sync Script Canvas timeline for active chapter:', error);
        }
        this.clearScriptCanvasTimelineReference(targetProjectId);
        this.clearActiveTimelineProjectState?.({ render: true });
    }
};

IndexTTSApp.prototype.syncActiveScriptCanvasChapterContent = function({ render = false, scheduleTimelineSync = true } = {}) {
    const editor = document.getElementById('script-canvas-editor');
    const chapters = this.normalizeScriptCanvasChapters();
    if (!editor) {
        this.renderScriptCanvasTimelineSyncBanner?.();
        return false;
    }

    if (!chapters.length && String(editor.value || '').trim()) {
        const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || {};
        const chapterTitlePrefix = descriptor.chapterTitlePrefix || 'Chapter';
        const sceneTitlePrefix = descriptor.sceneTitlePrefix || 'Scene';
        const chapterInput = document.getElementById('script-canvas-chapter-title');
        const sceneInput = document.getElementById('script-canvas-title');
        const enteredChapterTitle = String(chapterInput?.value || '').trim();
        const enteredSceneTitle = String(sceneInput?.value || '').trim();
        const scene = {
            id: createScriptCanvasCollectionId('script-scene'),
            title: enteredSceneTitle || `${sceneTitlePrefix} 1`,
            content: editor.value || '',
            autoDetectedEmotionWeight: this.getScriptCanvasAutoDetectedEmotionWeightDefault?.() ?? 0.7,
            timelineProjectId: null,
            detectedEmotions: [],
            timelineSyncState: null,
        };
        const chapter = {
            id: createScriptCanvasCollectionId('script-chapter'),
            title: enteredChapterTitle || `${chapterTitlePrefix} 1`,
            scenes: [scene],
            selectedSceneId: scene.id,
            content: scene.content,
        };
        this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters([chapter]);
        this.scriptCanvasState.selectedScriptCanvasChapterId = chapter.id;
        this.scriptCanvasState.selectedScriptCanvasSceneId = scene.id;
        this.syncScriptCanvasStructureTitleInputs?.({ chapter, scene });
        this.setProjectSaveStatus?.('Unsaved changes. Local draft updated; use Save Project to keep it on Home.', 'warning');
        this.scheduleDraftSessionPersist?.();
        if (render) {
            this.renderScriptCanvasChapterList?.();
        }
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSyncBanner?.();
        return true;
    }

    if (!chapters.length) {
        this.renderScriptCanvasTimelineSyncBanner?.();
        return false;
    }

    const activeChapter = chapters.find((chapter) => chapter.id === this.scriptCanvasState.selectedScriptCanvasChapterId);
    const activeScene = this.getSelectedScriptCanvasScene(activeChapter);
    if (!activeChapter || !activeScene) {
        this.renderScriptCanvasTimelineSyncBanner?.();
        return false;
    }

    const nextContent = editor.value || '';
    const previousContent = String(activeScene.content || '');
    const contentChanged = previousContent !== nextContent;

    activeScene.content = nextContent;
    activeChapter.content = buildScriptCanvasCombinedSceneContent(activeChapter.scenes || []);
    activeChapter.selectedSceneId = activeScene.id;
    this.scriptCanvasState.scriptCanvasChapters = chapters;
    this.scriptCanvasState.selectedScriptCanvasSceneId = activeScene.id;

    if (contentChanged && scheduleTimelineSync) {
        this.scheduleScriptCanvasTimelineSync?.({
            chapterId: activeChapter.id,
            projectId: activeScene.timelineProjectId || null,
            scriptText: nextContent,
        });
        this.setProjectSaveStatus?.('Unsaved changes. Local draft updated; use Save Project to keep it on Home.', 'warning');
        this.scheduleDraftSessionPersist?.();
    }

    if (render) {
        this.renderScriptCanvasChapterList();
    }
    this.renderScriptCanvasLinePreview?.();
    this.renderScriptCanvasTimelineSyncBanner?.();
    return true;
};

IndexTTSApp.prototype.scheduleScriptCanvasTimelineSync = function(request = {}) {
    const chapterId = String(request.chapterId || '').trim();
    const projectId = String(request.projectId || '').trim();
    const scriptText = String(request.scriptText || '');

    if (!chapterId || !projectId) {
        this.renderScriptCanvasTimelineSyncBanner?.();
        return;
    }

    this.scriptCanvasState.pendingScriptCanvasTimelineSync = {
        chapterId,
        projectId,
        scriptText,
    };
    this.setScriptCanvasChapterTimelineSyncState(chapterId, {
        kind: 'pending-sync',
        message: 'Checking whether the linked timeline can stay synced with your script edit...',
    });

    if (this.scriptCanvasState.scriptCanvasTimelineSyncTimer) {
        window.clearTimeout(this.scriptCanvasState.scriptCanvasTimelineSyncTimer);
        this.scriptCanvasState.scriptCanvasTimelineSyncTimer = null;
    }

    if (this.scriptCanvasState.scriptCanvasTimelineSyncInFlight) {
        return;
    }

    this.scriptCanvasState.scriptCanvasTimelineSyncTimer = window.setTimeout(() => {
        this.scriptCanvasState.scriptCanvasTimelineSyncTimer = null;
        this.flushScriptCanvasTimelineSync().catch((error) => {
            console.error('Failed to sync Script Canvas timeline from editor:', error);
        });
    }, 800);
};

IndexTTSApp.prototype.flushScriptCanvasTimelineSync = async function() {
    const request = this.scriptCanvasState.pendingScriptCanvasTimelineSync;
    if (!request) {
        return null;
    }

    if (this.scriptCanvasState.scriptCanvasTimelineSyncInFlight) {
        return null;
    }

    if (this.scriptCanvasState.scriptCanvasBusy) {
        this.scheduleScriptCanvasTimelineSync(request);
        return null;
    }

    this.scriptCanvasState.pendingScriptCanvasTimelineSync = null;
    this.scriptCanvasState.scriptCanvasTimelineSyncInFlight = true;
    let result = null;

    try {
        result = await this.syncScriptCanvasTimelineToMatchEditor(request);
        if (result?.noticeKey) {
            if (result.notification && this.scriptCanvasState.scriptCanvasTimelineSyncNoticeKey !== result.noticeKey) {
                this.showNotification(
                    result.notification.title || 'Timeline Needs Attention',
                    result.notification.message || 'The linked timeline needs to be rebuilt.',
                    result.notification.kind || 'warning',
                );
            }
            this.scriptCanvasState.scriptCanvasTimelineSyncNoticeKey = result.noticeKey;
        } else if (result?.clearNotice !== false) {
            this.scriptCanvasState.scriptCanvasTimelineSyncNoticeKey = '';
        }
    } finally {
        this.scriptCanvasState.scriptCanvasTimelineSyncInFlight = false;
        if (this.scriptCanvasState.pendingScriptCanvasTimelineSync) {
            this.scheduleScriptCanvasTimelineSync(this.scriptCanvasState.pendingScriptCanvasTimelineSync);
        }
    }

    return result;
};

IndexTTSApp.prototype.getScriptCanvasSegmentSource = function(segment = null) {
    if (!segment || typeof segment !== 'object') {
        return null;
    }

    const chapterId = String(segment.script_canvas_chapter_id || '').trim();
    const sceneId = String(segment.script_canvas_scene_id || '').trim();
    const lineId = String(segment.script_canvas_line_id || '').trim();
    const rawLineIndex = segment.script_canvas_line_index;
    const parsedLineIndex = (
        rawLineIndex !== null
        && rawLineIndex !== undefined
        && String(rawLineIndex).trim() !== ''
    )
        ? Number(rawLineIndex)
        : Number.NaN;
    const lineIndex = Number.isInteger(parsedLineIndex) && parsedLineIndex >= 0
        ? parsedLineIndex
        : this.getScriptCanvasLineIndexFromSourceId?.(lineId);
    const chapterIndex = Number(segment.script_canvas_chapter_index);
    const sceneIndex = Number(segment.script_canvas_scene_index);
    if (!chapterId && !sceneId && !lineId && !Number.isInteger(lineIndex)) {
        return null;
    }

    return {
        chapterId,
        sceneId,
        lineId,
        lineIndex: Number.isInteger(lineIndex) ? lineIndex : null,
        chapterIndex: Number.isFinite(chapterIndex) ? chapterIndex : null,
        sceneIndex: Number.isFinite(sceneIndex) ? sceneIndex : null,
        chapterTitle: String(segment.script_canvas_chapter_title || '').trim(),
        sceneTitle: String(segment.script_canvas_scene_title || '').trim(),
    };
};

IndexTTSApp.prototype.getScriptCanvasLineSourceId = function(sceneId = '', lineIndex = null) {
    const normalizedSceneId = String(sceneId || '').trim() || 'scene';
    const normalizedLineIndex = Number(lineIndex);
    if (!Number.isInteger(normalizedLineIndex) || normalizedLineIndex < 0) {
        return '';
    }
    return `${normalizedSceneId}:line:${normalizedLineIndex}`;
};

IndexTTSApp.prototype.getScriptCanvasLineIndexFromSourceId = function(lineId = '') {
    const match = String(lineId || '').trim().match(/:line:(\d+)$/);
    if (!match) {
        return null;
    }
    const index = Number(match[1]);
    return Number.isInteger(index) && index >= 0 ? index : null;
};

IndexTTSApp.prototype.getScriptCanvasLineSyncSignature = function(speakerLabel = '', text = '') {
    const normalizedSpeaker = this.normalizeScriptCanvasSpeakerKey?.(speakerLabel)
        || String(speakerLabel || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    return `${normalizedSpeaker}::${normalizeScriptCanvasLineMatchText(text)}`;
};

IndexTTSApp.prototype.getScriptCanvasOrderedTimelineEntries = function(project = this.timelineState.currentTimelineProject, sourceFilter = {}) {
    const orderedSegments = [];
    (project?.tracks || []).forEach((track) => {
        (track.segments || []).forEach((segment) => {
            orderedSegments.push({ track, segment });
        });
    });

    orderedSegments.sort((left, right) => (
        safeScriptCanvasNumber(left.segment.start_time, 0) - safeScriptCanvasNumber(right.segment.start_time, 0)
        || String(left.track.track_name || '').localeCompare(String(right.track.track_name || ''))
        || String(left.segment.segment_id || '').localeCompare(String(right.segment.segment_id || ''))
    ));

    const filterChapterId = String(sourceFilter.chapterId || '').trim();
    const filterSceneId = String(sourceFilter.sceneId || '').trim();
    if (filterChapterId || filterSceneId) {
        const hasSourceMetadata = orderedSegments.some((entry) => this.getScriptCanvasSegmentSource(entry.segment));
        if (hasSourceMetadata) {
            return orderedSegments.filter((entry) => {
                const source = this.getScriptCanvasSegmentSource(entry.segment);
                if (!source) {
                    return false;
                }
                return (!filterChapterId || source.chapterId === filterChapterId)
                    && (!filterSceneId || source.sceneId === filterSceneId);
            });
        }
    }

    return orderedSegments;
};

IndexTTSApp.prototype.rebuildScriptCanvasTimelineIfSafeForAutomation = async function({ reason = 'this action' } = {}) {
    const activeChapter = this.getSelectedScriptCanvasChapter?.();
    const activeScene = this.getSelectedScriptCanvasScene?.(activeChapter);
    const projectId = activeScene?.timelineProjectId || null;
    const syncState = this.getActiveScriptCanvasTimelineSyncState?.();
    if (!activeChapter?.id || !activeScene?.id || !projectId || syncState?.kind !== 'needs-rebuild') {
        return { rebuilt: false, blocked: false };
    }

    await this.syncScriptCanvasTimelineForActiveChapter?.();
    const dialogueEntries = this.getScriptCanvasOrderedTimelineEntries?.(this.timelineState.currentTimelineProject, {
        chapterId: activeChapter.id,
        sceneId: activeScene.id,
    }).filter((entry) => {
        const segmentType = String(
            entry.segment?.segment_type
            || entry.track?.track_type
            || 'dialogue',
        ).toLowerCase();
        return segmentType === 'dialogue';
    }) || [];
    const hasGeneratedAudio = dialogueEntries.some((entry) => String(entry.segment?.audio_filename || '').trim());

    if (hasGeneratedAudio) {
        const message = 'The script changed after audio was generated. Rebuild Scene will recreate clips, so Draft to Take will not do that automatically.';
        this.showNotification?.('Timeline needs rebuild', message, 'warning');
        return { rebuilt: false, blocked: true, message };
    }

    this.showNotification?.(
        'Refreshing timeline',
        `Draft to Take is rebuilding the placed clips before ${reason} because the script structure changed.`,
        'info',
    );
    await this.generateScriptCanvasTimelineFromCanvas?.();
    return { rebuilt: true, blocked: false };
};

IndexTTSApp.prototype.syncScriptCanvasTimelineToMatchEditor = async function({ chapterId, projectId, scriptText } = {}) {
    const activeChapter = this.getSelectedScriptCanvasChapter();
    const activeScene = this.getSelectedScriptCanvasScene(activeChapter);
    if (!chapterId || !projectId || !activeChapter || !activeScene || activeChapter.id !== chapterId || (activeScene.timelineProjectId || null) !== projectId) {
        return { synced: false, clearNotice: false };
    }

    const parsedLines = this.parseScriptCanvasSpeakerLines(scriptText || '');
    if (!parsedLines.length) {
        this.setScriptCanvasChapterTimelineSyncState(chapterId, {
            kind: 'invalid-format',
            message: 'Live sync needs valid Speaker: text lines before the linked timeline can update.',
        });
        return {
            synced: false,
            noticeKey: `invalid-format:${chapterId}`,
            clearNotice: false,
        };
    }

    this.setScriptCanvasChapterTimelineSyncState(chapterId, {
        kind: 'syncing',
        message: 'Updating the linked timeline from the Script Canvas editor...',
    });

    await this.loadTimelineProject(projectId);

    const latestActiveChapter = this.getSelectedScriptCanvasChapter();
    const latestActiveScene = this.getSelectedScriptCanvasScene(latestActiveChapter);
    if (!latestActiveChapter || !latestActiveScene || latestActiveChapter.id !== chapterId || (latestActiveScene.timelineProjectId || null) !== projectId) {
        return { synced: false, clearNotice: false };
    }

    const orderedSegments = this.getScriptCanvasOrderedTimelineEntries(this.timelineState.currentTimelineProject, {
        chapterId,
        sceneId: latestActiveScene.id,
    }).filter((entry) => {
        const segmentType = String(
            entry.segment?.segment_type
            || entry.track?.track_type
            || 'dialogue',
        ).toLowerCase();
        return segmentType === 'dialogue';
    });
    if (!orderedSegments.length) {
        this.setScriptCanvasChapterTimelineSyncState(chapterId, {
            kind: 'needs-rebuild',
            message: 'The linked timeline is empty. Use Place Active Scene to rebuild it from the editor.',
        });
        return {
            synced: false,
            noticeKey: `empty:${chapterId}:${projectId}`,
            notification: {
                title: 'Timeline Needs Rebuild',
                message: 'The linked timeline is empty now. Use Place Active Scene to rebuild it from the editor.',
                kind: 'warning',
            },
            clearNotice: false,
        };
    }

    if (orderedSegments.length !== parsedLines.length) {
        this.setScriptCanvasChapterTimelineSyncState(chapterId, {
            kind: 'needs-rebuild',
            message: 'Timeline no longer matches the editor structure. Use Place Active Scene to rebuild clips.',
        });
        return {
            synced: false,
            noticeKey: `structure:${chapterId}:${projectId}:${orderedSegments.length}:${parsedLines.length}`,
            notification: {
                title: 'Timeline Needs Rebuild',
                message: 'You changed the number of lines in the active scene, so the linked timeline was left alone. Use Place Active Scene to rebuild clips.',
                kind: 'warning',
            },
            clearNotice: false,
        };
    }

    const changedEntries = [];
    const entriesByLineId = new Map();
    const lineIdCollision = orderedSegments.some((entry) => {
        const source = this.getScriptCanvasSegmentSource(entry.segment);
        if (!source?.lineId) {
            return false;
        }
        if (entriesByLineId.has(source.lineId)) {
            return true;
        }
        entriesByLineId.set(source.lineId, entry);
        return false;
    });
    const allEntriesHaveStableLineIds = orderedSegments.every((entry) => (
        Boolean(this.getScriptCanvasSegmentSource(entry.segment)?.lineId)
    ));

    if (lineIdCollision || !allEntriesHaveStableLineIds) {
        this.setScriptCanvasChapterTimelineSyncState(chapterId, {
            kind: 'needs-rebuild',
            message: 'Timeline clips are missing stable Script Canvas line IDs. Use Place Active Scene to rebuild clips safely.',
        });
        return {
            synced: false,
            noticeKey: `line-source:${chapterId}:${projectId}:${lineIdCollision ? 'duplicate' : 'missing'}`,
            notification: {
                title: 'Timeline Needs Rebuild',
                message: 'The linked timeline needs stable line IDs before live editor sync can update clips safely. Use Place Active Scene to rebuild it.',
                kind: 'warning',
            },
            clearNotice: false,
        };
    }

    const timelineLineDescriptors = parsedLines.map((_, index) => {
        const expectedLineId = this.getScriptCanvasLineSourceId(latestActiveScene.id, index);
        const timelineEntry = entriesByLineId.get(expectedLineId);
        const trackLabel = timelineEntry?.track?.track_name
            || this.getTimelineSpeakerDisplayName?.(timelineEntry?.track?.speaker_filename)
            || timelineEntry?.track?.speaker_filename
            || '';
        return {
            index,
            timelineEntry,
            trackLabel,
            signature: this.getScriptCanvasLineSyncSignature(trackLabel, timelineEntry?.segment?.text || ''),
        };
    });
    const editorLineSignatures = parsedLines.map((line) => (
        this.getScriptCanvasLineSyncSignature(line.speakerLabel, line.text)
    ));
    const reorderedExistingLine = timelineLineDescriptors.some((descriptor, index) => (
        descriptor.signature
        && descriptor.signature !== editorLineSignatures[index]
        && editorLineSignatures.some((signature, signatureIndex) => (
            signatureIndex !== index && signature === descriptor.signature
        ))
    ));
    if (reorderedExistingLine) {
        this.setScriptCanvasChapterTimelineSyncState(chapterId, {
            kind: 'needs-rebuild',
            message: 'Timeline clips look reordered compared with the editor. Use Place Active Scene to rebuild clips so takes stay attached to the right lines.',
        });
        return {
            synced: false,
            noticeKey: `line-reorder:${chapterId}:${projectId}`,
            notification: {
                title: 'Timeline Needs Rebuild',
                message: 'The editor lines appear to have been reordered, so the linked timeline was left unchanged. Use Place Active Scene to rebuild clips safely.',
                kind: 'warning',
            },
            clearNotice: false,
        };
    }

    for (let index = 0; index < parsedLines.length; index += 1) {
        const line = parsedLines[index];
        const expectedLineId = this.getScriptCanvasLineSourceId(latestActiveScene.id, index);
        const timelineEntry = entriesByLineId.get(expectedLineId);

        if (!timelineEntry) {
            this.setScriptCanvasChapterTimelineSyncState(chapterId, {
                kind: 'needs-rebuild',
                message: 'Timeline line IDs no longer match the editor structure. Use Place Active Scene to rebuild clips.',
            });
            return {
                synced: false,
                noticeKey: `line-id:${chapterId}:${projectId}:${index}`,
                notification: {
                    title: 'Timeline Needs Rebuild',
                    message: 'The editor lines no longer line up with the linked timeline IDs, so the timeline was left unchanged. Use Place Active Scene to rebuild clips.',
                    kind: 'warning',
                },
                clearNotice: false,
            };
        }

        const trackLabel = timelineLineDescriptors[index]?.trackLabel || '';
        const speakerMatches = this.normalizeScriptCanvasSpeakerKey(trackLabel) === this.normalizeScriptCanvasSpeakerKey(line.speakerLabel);

        if (!speakerMatches) {
            this.setScriptCanvasChapterTimelineSyncState(chapterId, {
                kind: 'needs-rebuild',
                message: 'Timeline speaker order no longer matches the editor. Use Place Active Scene to rebuild clips.',
            });
            return {
                synced: false,
                noticeKey: `speaker-order:${chapterId}:${projectId}:${index}`,
                notification: {
                    title: 'Timeline Needs Rebuild',
                    message: 'The speaker order changed in the editor, so the linked timeline was left unchanged. Use Place Active Scene to rebuild clips.',
                    kind: 'warning',
                },
                clearNotice: false,
            };
        }

        if (String(timelineEntry.segment.text || '') !== String(line.text || '')) {
            changedEntries.push({
                line,
                timelineEntry,
            });
        }
    }

    if (!changedEntries.length) {
        this.setScriptCanvasChapterTimelineSyncState(chapterId, null);
        return { synced: true, changedCount: 0 };
    }

    if (changedEntries.length > 1) {
        this.setScriptCanvasChapterTimelineSyncState(chapterId, {
            kind: 'needs-rebuild',
            message: 'Multiple timeline-linked lines changed at once. Use Place Active Scene so takes stay attached to the correct lines.',
        });
        return {
            synced: false,
            noticeKey: `line-multi-change:${chapterId}:${projectId}`,
            notification: {
                title: 'Timeline Needs Rebuild',
                message: 'Several linked lines changed together, so the timeline was left unchanged to protect takes and timing. Use Place Active Scene to rebuild safely.',
                kind: 'warning',
            },
            clearNotice: false,
        };
    }

    const selectedTrackIdBefore = this.timelineState.selectedTimelineTrackId;
    const selectedSegmentIdBefore = this.timelineState.selectedTimelineSegmentId;

    for (const entry of changedEntries) {
        const trackId = entry.timelineEntry.track.track_id;
        const segmentId = entry.timelineEntry.segment.segment_id;
        const segment = entry.timelineEntry.segment;

        await this.apiRequest(`/timeline/${projectId}/tracks/${trackId}/segments/${segmentId}/properties`, {
            method: 'PUT',
            body: JSON.stringify({
                text: entry.line.text,
                duration: Math.max(
                    0.1,
                    safeScriptCanvasNumber(segment.duration, this.estimateScriptCanvasLineDuration(entry.line.text)),
                ),
                emotion_control_method: segment.emotion_control_method || 'from_speaker',
                emotion_text: segment.emotion_text || null,
                emotion_vectors: normalizeScriptCanvasEmotionVector(segment.emotion_vectors || []),
                emotion_weight: safeScriptCanvasNumber(segment.emotion_weight, 1),
                script_canvas_emotion_source: segment.script_canvas_emotion_source || null,
                script_canvas_emotion_label: segment.script_canvas_emotion_label || null,
                script_canvas_emotion_auto_detected: segment.script_canvas_emotion_auto_detected ?? null,
                audio_filename: null,
                locked: false,
            }),
        });
    }

    await this.loadTimelineProject(projectId);
    this.timelineState.selectedTimelineTrackId = selectedTrackIdBefore;
    this.timelineState.selectedTimelineSegmentId = selectedSegmentIdBefore;
    this.timelineState.timelineExportDirty = true;
    this.renderScriptCanvasTimelineSummary?.();
    this.renderTimelineProject?.();
    this.setScriptCanvasChapterTimelineSyncState(chapterId, null);

    return {
        synced: true,
        changedCount: changedEntries.length,
    };
};
