import { cleanScriptCanvasDialogueForTts, escapeScriptCanvasHtml, safeScriptCanvasNumber } from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';
import { ensureTimelineState } from './timelineEditorShared.js';
import {
    SCRIPT_CANVAS_LINE_PREVIEW_PAGE_SIZE,
    SCRIPT_CANVAS_TAKE_FILTERS,
    buildScriptCanvasNextActionButton,
    formatScriptCanvasEditableRawLine,
    formatScriptCanvasQualityScore,
    getScriptCanvasCompactLabelList,
    getScriptCanvasExpandedLinePreviewLimit,
    getScriptCanvasLineEmotionStatus,
    normalizeScriptCanvasQualityVerdict,
} from './scriptCanvasLineTakesShared.js';

IndexTTSApp.prototype.renderScriptCanvasImportVoicePrompt = function() {
    const prompt = this.scriptCanvasState.scriptCanvasImportVoicePrompt;
    if (!prompt || prompt.dismissed) {
        return '';
    }

    const readiness = this.getScriptCanvasVoiceReadiness?.({ roleLabels: prompt.roleLabels || [] }) || null;
    const hasReadiness = Boolean(readiness && Array.isArray(readiness.roleLabels));
    const roleLabels = hasReadiness ? readiness.roleLabels : (prompt.roleLabels || []);
    const missingLabels = hasReadiness ? (readiness.missingLabels || []) : (prompt.missingLabels || []);
    if (!roleLabels.length || !missingLabels.length) {
        return '';
    }

    const roleList = getScriptCanvasCompactLabelList(roleLabels, 4);
    const missingList = getScriptCanvasCompactLabelList(missingLabels, 4);
    const roleCount = roleLabels.length;
    const missingCount = missingLabels.length;
    const sourceTitle = String(prompt.sourceTitle || prompt.title || 'Script imported').trim();

    return `
        <section class="script-canvas-import-voice-prompt" aria-label="Imported script voice setup">
            <div class="script-canvas-import-voice-copy">
                <i class="fas fa-circle-user" aria-hidden="true"></i>
                <div>
                    <strong>${escapeScriptCanvasHtml(prompt.title || 'Script imported')}</strong>
                    <span>Found ${roleCount} voice role${roleCount === 1 ? '' : 's'}${roleList ? `: ${escapeScriptCanvasHtml(roleList)}` : ''}.</span>
                    <span>${missingCount} role${missingCount === 1 ? '' : 's'} need prepared voices before generation${missingList ? `: ${escapeScriptCanvasHtml(missingList)}` : ''}.</span>
                    ${sourceTitle && sourceTitle !== prompt.title ? `<small>${escapeScriptCanvasHtml(sourceTitle)}</small>` : ''}
                </div>
            </div>
            <div class="script-canvas-import-voice-actions">
                <button type="button" class="btn btn-primary btn-small is-guided-next" data-script-canvas-import-voice-action="assign">
                    <i class="fas fa-diagram-project"></i> Assign Voices
                </button>
                <button type="button" class="btn btn-secondary btn-small" data-script-canvas-import-voice-action="later">
                    Later
                </button>
            </div>
        </section>
    `;
};

IndexTTSApp.prototype.handleScriptCanvasImportVoicePromptAction = function(action = '') {
    const normalizedAction = String(action || '').trim();
    if (normalizedAction === 'later') {
        this.dismissScriptCanvasImportVoicePrompt?.();
        return;
    }

    if (normalizedAction === 'assign') {
        const prompt = this.scriptCanvasState.scriptCanvasImportVoicePrompt || {};
        const readiness = this.getScriptCanvasVoiceReadiness?.({ roleLabels: prompt.roleLabels || [] }) || {};
        const firstMissingRole = (readiness.missingLabels || [])[0] || (prompt.missingLabels || [])[0] || '';
        this.switchPage?.('studio', { targetTab: 'script-canvas' });
        this.setStudioToolMode?.('voices');
        this.openScriptCanvasVoiceAssignmentModal?.(firstMissingRole);
    }
};

IndexTTSApp.prototype.getScriptCanvasAudioQualityCache = function() {
    if (!(this.scriptCanvasState.scriptCanvasAudioQualityReports instanceof Map)) {
        this.scriptCanvasState.scriptCanvasAudioQualityReports = new Map();
    }
    return this.scriptCanvasState.scriptCanvasAudioQualityReports;
};

IndexTTSApp.prototype.getScriptCanvasAudioQualityCacheKey = function(projectId, trackId, segmentId, audioFilename = '') {
    ensureTimelineState(this);
    return [
        projectId || this.timelineState.currentTimelineProjectId || '',
        trackId || '',
        segmentId || '',
        audioFilename || '',
    ].join('::');
};

IndexTTSApp.prototype.applyScriptCanvasSegmentQualityReport = function(trackId, segmentId, report, projectId = '') {
    ensureTimelineState(this);
    const activeProjectId = projectId || this.timelineState.currentTimelineProjectId;
    if (!report || typeof report !== 'object') {
        return null;
    }

    const track = (this.timelineState.currentTimelineProject?.tracks || []).find((candidate) => candidate.track_id === trackId);
    const segment = (track?.segments || []).find((candidate) => candidate.segment_id === segmentId);
    const reportedFilename = report.filename || segment?.audio_filename || '';
    const cacheKey = this.getScriptCanvasAudioQualityCacheKey(activeProjectId, trackId, segmentId, reportedFilename);
    this.getScriptCanvasAudioQualityCache().set(cacheKey, report);

    if (segment) {
        segment.quality_verdict = report.quality_verdict || report.judge_report?.verdict || report.verdict || null;
        segment.quality_score = report.quality_score ?? report.judge_report?.scores?.overall ?? report.scores?.overall ?? null;
        segment.quality_recommendations = report.quality_recommendations || report.judge_report?.recommendations || report.recommendations || [];
        segment.quality_retry_recommended = report.retry_recommended ?? report.judge_report?.retry_recommended ?? null;
        segment.audio_health = report.audio_health || report.judge_report?.audio_health || null;
        segment.judge_report = report.judge_report || report;
        segment.quality_reported_filename = reportedFilename;
    }

    return report;
};

IndexTTSApp.prototype.getScriptCanvasSegmentQualityReport = function(trackId, segmentId, segment = null, projectId = '') {
    ensureTimelineState(this);
    const activeProjectId = projectId || this.timelineState.currentTimelineProjectId;
    const activeSegment = segment || this.findTimelineSegment?.(trackId, segmentId);
    if (!activeSegment?.audio_filename) {
        return null;
    }

    const cacheKey = this.getScriptCanvasAudioQualityCacheKey(activeProjectId, trackId, segmentId, activeSegment.audio_filename);
    const cachedReport = this.getScriptCanvasAudioQualityCache().get(cacheKey);
    if (cachedReport) {
        return cachedReport;
    }

    const segmentReport = activeSegment.judge_report || activeSegment.quality_report || activeSegment.audio_quality_report || null;
    const segmentReportFilename = activeSegment.quality_reported_filename
        || activeSegment.filename
        || segmentReport?.filename
        || activeSegment.audio_filename;

    if (segmentReport && String(segmentReportFilename || '') === String(activeSegment.audio_filename || '')) {
        return {
            filename: activeSegment.audio_filename,
            audio_health: activeSegment.audio_health || segmentReport.audio_health,
            quality_score: activeSegment.quality_score ?? segmentReport.scores?.overall ?? segmentReport.quality_score,
            quality_verdict: activeSegment.quality_verdict || segmentReport.verdict || segmentReport.quality_verdict,
            quality_recommendations: activeSegment.quality_recommendations || segmentReport.recommendations || [],
            retry_recommended: activeSegment.quality_retry_recommended ?? segmentReport.retry_recommended,
            judge_report: segmentReport,
        };
    }

    if (activeSegment.quality_verdict || activeSegment.quality_score !== undefined) {
        return {
            filename: activeSegment.audio_filename,
            audio_health: activeSegment.audio_health || null,
            quality_score: activeSegment.quality_score,
            quality_verdict: activeSegment.quality_verdict,
            quality_recommendations: activeSegment.quality_recommendations || [],
            retry_recommended: activeSegment.quality_retry_recommended,
            judge_report: activeSegment.judge_report || null,
        };
    }

    return null;
};

IndexTTSApp.prototype.getScriptCanvasSegmentQualitySummary = function(trackId, segmentId, segment = null, projectId = '') {
    ensureTimelineState(this);
    const activeProjectId = projectId || this.timelineState.currentTimelineProjectId;
    const activeSegment = segment || this.findTimelineSegment?.(trackId, segmentId);
    if (!activeSegment) {
        return null;
    }

    if (!activeSegment.audio_filename) {
        return {
            verdict: 'missing',
            label: 'Needs audio',
            className: 'quality-missing',
            icon: 'fa-wave-square',
            scoreLabel: '',
            title: 'Generate audio before judging this take.',
            shouldRegenerate: !activeSegment.locked,
        };
    }

    const report = this.getScriptCanvasSegmentQualityReport(trackId, segmentId, activeSegment, activeProjectId);
    if (!report) {
        return {
            verdict: 'pending',
            label: 'Not judged',
            className: 'quality-pending',
            icon: 'fa-gauge',
            scoreLabel: '',
            title: 'This take has audio but has not been checked by the automatic judge yet.',
            shouldRegenerate: false,
        };
    }

    const verdict = normalizeScriptCanvasQualityVerdict(
        report.quality_verdict
        || report.verdict
        || report.judge_report?.verdict,
    ) || 'review';
    const score = report.quality_score ?? report.judge_report?.scores?.overall ?? report.scores?.overall;
    const scoreLabel = formatScriptCanvasQualityScore(score);
    const recommendations = report.quality_recommendations
        || report.recommendations
        || report.judge_report?.recommendations
        || [];
    const retryRecommended = report.retry_recommended ?? report.judge_report?.retry_recommended;
    const labelMap = {
        pass: 'Pass',
        review: 'Review',
        regenerate: 'Regenerate',
        pending: 'Not judged',
        missing: 'Needs audio',
    };
    const iconMap = {
        pass: 'fa-circle-check',
        review: 'fa-triangle-exclamation',
        regenerate: 'fa-rotate',
        pending: 'fa-gauge',
        missing: 'fa-wave-square',
    };
    const titleParts = [
        `Audio judge: ${labelMap[verdict] || 'Review'}${scoreLabel ? ` (${scoreLabel})` : ''}`,
        ...recommendations.slice(0, 2),
    ].filter(Boolean);

    return {
        verdict,
        label: labelMap[verdict] || 'Review',
        className: `quality-${verdict}`,
        icon: iconMap[verdict] || 'fa-gauge',
        scoreLabel,
        title: titleParts.join(' '),
        shouldRegenerate: (retryRecommended ?? ['review', 'regenerate'].includes(verdict)) && !activeSegment.locked,
        report,
    };
};

IndexTTSApp.prototype.fetchScriptCanvasSegmentQualityReport = async function(trackId, segmentId, options = {}) {
    ensureTimelineState(this);
    const projectId = options.projectId || this.timelineState.currentTimelineProjectId;
    const track = (this.timelineState.currentTimelineProject?.tracks || []).find((candidate) => candidate.track_id === trackId);
    const segment = (track?.segments || []).find((candidate) => candidate.segment_id === segmentId);
    if (!projectId || !track || !segment?.audio_filename) {
        return null;
    }

    const cacheKey = this.getScriptCanvasAudioQualityCacheKey(projectId, trackId, segmentId, segment.audio_filename);
    const cache = this.getScriptCanvasAudioQualityCache();
    if (!options.force && cache.has(cacheKey)) {
        return cache.get(cacheKey);
    }

    try {
        const report = await this.fetchAudioQualityReport?.(segment.audio_filename, {
            referenceFilename: track.speaker_filename || '',
            intendedText: segment.text || '',
            similarityBackend: options.similarityBackend || '',
            suppressErrorNotification: options.suppressErrorNotification !== false,
            suppressErrorLog: options.suppressErrorLog !== false,
        });
        const appliedReport = this.applyScriptCanvasSegmentQualityReport(trackId, segmentId, report, projectId);
        try {
            await this.persistTimelineTakeQuality?.(trackId, segmentId, report);
        } catch (persistError) {
            console.warn('Failed to persist durable take quality evidence:', persistError);
        }
        return appliedReport;
    } catch (error) {
        console.warn('Failed to fetch Script Canvas audio quality report:', error);
        if (!options.silent) {
            this.showNotification?.('Warning', 'The audio judge could not check this take yet.', 'warning');
        }
        return null;
    }
};

IndexTTSApp.prototype.getScriptCanvasReviewTimelineEntries = function() {
    ensureTimelineState(this);
    const activeChapter = this.getSelectedScriptCanvasChapter?.();
    const activeScene = this.getSelectedScriptCanvasScene?.(activeChapter);
    const targetProjectId = activeScene?.timelineProjectId || this.timelineState.currentTimelineProjectId || null;
    const loadedProjectId = this.timelineState.currentTimelineProjectId || this.timelineState.currentTimelineProject?.project_id || null;

    if (!targetProjectId || !loadedProjectId || String(targetProjectId) !== String(loadedProjectId)) {
        return [];
    }

    return (this.getScriptCanvasOrderedTimelineEntries?.(this.timelineState.currentTimelineProject, {
        chapterId: activeChapter?.id || '',
        sceneId: activeScene?.id || '',
    }) || [])
        .filter((entry) => {
            const segmentType = String(
                entry.segment?.segment_type
                || entry.track?.track_type
                || 'dialogue',
            ).toLowerCase();
            return segmentType === 'dialogue';
        })
        .map((entry) => ({
            track: entry.track,
            segment: entry.segment,
            trackId: entry.track?.track_id || '',
            segmentId: entry.segment?.segment_id || '',
        }));
};

IndexTTSApp.prototype.getScriptCanvasLinePreviewPageSize = function() {
    return SCRIPT_CANVAS_LINE_PREVIEW_PAGE_SIZE;
};

IndexTTSApp.prototype.showMoreScriptCanvasLinePreview = function() {
    const pageSize = this.getScriptCanvasLinePreviewPageSize?.() || SCRIPT_CANVAS_LINE_PREVIEW_PAGE_SIZE;
    this.scriptCanvasState.scriptCanvasLinePreviewVisibleLimit = Math.max(
        pageSize,
        safeScriptCanvasNumber(this.scriptCanvasState.scriptCanvasLinePreviewVisibleLimit, pageSize) + pageSize,
    );
    this.renderScriptCanvasLinePreview?.();
};

IndexTTSApp.prototype.ensureScriptCanvasLinePreviewVisible = function(lineIndex) {
    const numericLineIndex = Number(lineIndex);
    if (!Number.isInteger(numericLineIndex) || numericLineIndex < 0) {
        return false;
    }

    const pageSize = this.getScriptCanvasLinePreviewPageSize?.() || SCRIPT_CANVAS_LINE_PREVIEW_PAGE_SIZE;
    const currentLimit = safeScriptCanvasNumber(this.scriptCanvasState.scriptCanvasLinePreviewVisibleLimit, pageSize);
    const nextLimit = getScriptCanvasExpandedLinePreviewLimit(currentLimit, numericLineIndex, pageSize);
    if (nextLimit <= currentLimit) {
        return false;
    }

    this.scriptCanvasState.scriptCanvasLinePreviewVisibleLimit = nextLimit;
    this.renderScriptCanvasLinePreview?.();
    return true;
};

IndexTTSApp.prototype.normalizeScriptCanvasTakeFilter = function(filter = '') {
    const normalized = String(filter || '').trim().toLowerCase();
    return SCRIPT_CANVAS_TAKE_FILTERS.some((item) => item.key === normalized) ? normalized : 'all';
};

IndexTTSApp.prototype.setScriptCanvasTakeFilter = function(filter = 'all') {
    const normalizedFilter = this.normalizeScriptCanvasTakeFilter?.(filter) || 'all';
    this.scriptCanvasState.scriptCanvasTakeFilter = normalizedFilter;
    try {
        window.localStorage.setItem('indexttsScriptCanvasTakeFilter', normalizedFilter);
    } catch (error) {
        console.warn('Failed to persist Script Canvas take filter:', error);
    }
    this.scriptCanvasState.scriptCanvasLinePreviewVisibleLimit = this.getScriptCanvasLinePreviewPageSize?.() || SCRIPT_CANVAS_LINE_PREVIEW_PAGE_SIZE;
    this.renderScriptCanvasLinePreview?.();
};

IndexTTSApp.prototype.renderScriptCanvasNextActionPanel = function({
    lineItems = [],
    takeInfoByLineIndex = new Map(),
    filterCounts = {},
    missingLines = [],
    placedCount = 0,
    generatingCount = 0,
    notJudgedCount = 0,
    readyCount = 0,
    timelineSyncState = null,
} = {}) {
    if (!lineItems.length) {
        this.updateScriptCanvasCommandGuidance?.('');
        return '';
    }

    const totalLines = lineItems.length;
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || {
        sceneNoun: 'Scene',
        activeUnitLabel: 'Active Scene',
    };
    const missingVoiceLabels = getScriptCanvasCompactLabelList(missingLines.map((line) => line.speakerLabel));
    const missingVoiceCount = missingLines.length;
    const needsAudioCount = filterCounts['needs-audio'] || 0;
    const needsReviewCount = filterCounts['needs-review'] || 0;
    const needsEmotionCount = lineItems.filter((line) => {
        const segment = takeInfoByLineIndex.get(line.lineIndex)?.segment || null;
        const status = getScriptCanvasLineEmotionStatus({ segment });
        return status?.className === 'emotion-missing' || status?.className === 'emotion-failed';
    }).length;
    const syncKind = String(timelineSyncState?.kind || '').trim();
    const isTimelineRebuildNeeded = syncKind === 'needs-rebuild';
    const isTimelineSyncBusy = syncKind === 'syncing' || syncKind === 'pending-sync';

    const stepState = {
        voices: missingVoiceCount === 0,
        place: placedCount > 0,
        generate: placedCount > 0 && needsAudioCount === 0 && generatingCount === 0,
        judge: placedCount > 0 && needsAudioCount === 0 && notJudgedCount === 0 && generatingCount === 0,
        export: placedCount > 0 && needsAudioCount === 0 && notJudgedCount === 0 && needsReviewCount === 0 && generatingCount === 0,
    };
    const guideSteps = [
        { key: 'voices', label: 'Voices' },
        { key: 'place', label: 'Place' },
        { key: 'generate', label: 'Generate' },
        { key: 'judge', label: 'Judge' },
        { key: 'export', label: 'Export' },
    ];

    let title = `${descriptor.sceneNoun} written, not placed yet`;
    let message = `${totalLines} production line${totalLines === 1 ? ' is' : 's are'} ready to place on the timeline.`;
    let icon = 'fa-route';
    let actions = buildScriptCanvasNextActionButton('place-timeline', `Place ${descriptor.activeUnitLabel}`, 'fa-timeline', 'primary');
    let commandGuidance = 'place-timeline';

    if (missingVoiceCount > 0) {
        title = 'Assign voices before generating';
        const pluralVoiceList = missingVoiceLabels.includes(',') || missingVoiceLabels.includes('+');
        message = missingVoiceLabels
            ? `${missingVoiceLabels} ${pluralVoiceList ? 'need' : 'needs'} assigned prepared voices before audio generation.`
            : `${missingVoiceCount} line${missingVoiceCount === 1 ? '' : 's'} need assigned prepared voices before audio generation.`;
        icon = 'fa-circle-user';
        actions = [
            buildScriptCanvasNextActionButton('use-existing-voice', 'Assign Voices', 'fa-diagram-project', 'primary'),
            buildScriptCanvasNextActionButton('rename-speaker-labels', 'Rename Speaker Label', 'fa-pen-to-square', 'secondary'),
        ].join('');
        commandGuidance = '';
    } else if (isTimelineSyncBusy) {
        title = 'Checking timeline sync';
        message = timelineSyncState?.message || 'Checking whether the linked timeline can stay matched to your script edit.';
        icon = 'fa-arrows-rotate fa-spin';
        actions = buildScriptCanvasNextActionButton('update-matched', 'Update Matched Clips', 'fa-link', 'secondary');
        commandGuidance = '';
    } else if (isTimelineRebuildNeeded) {
        title = 'Timeline out of sync';
        message = timelineSyncState?.message || 'Script edits changed the timeline match. Update safe text edits or rebuild the scene from the script.';
        icon = 'fa-triangle-exclamation';
        actions = [
            buildScriptCanvasNextActionButton('update-matched', 'Update Matched Clips', 'fa-link', 'secondary'),
            buildScriptCanvasNextActionButton('rebuild-scene', 'Rebuild Scene', 'fa-wand-magic-sparkles', 'primary'),
        ].join('');
        commandGuidance = '';
    } else if (placedCount === 0) {
        title = `${descriptor.sceneNoun} written, not placed yet`;
        message = `${totalLines} production line${totalLines === 1 ? ' is' : 's are'} ready to place on the timeline.`;
        icon = 'fa-route';
        actions = buildScriptCanvasNextActionButton('place-timeline', `Place ${descriptor.activeUnitLabel}`, 'fa-timeline', 'primary');
        commandGuidance = 'place-timeline';
    } else if (generatingCount > 0) {
        title = 'Generation running';
        message = `${generatingCount} clip${generatingCount === 1 ? ' is' : 's are'} currently rendering.`;
        icon = 'fa-arrows-rotate fa-spin';
        actions = buildScriptCanvasNextActionButton('show-review', 'Show Active Takes', 'fa-list-check', 'secondary');
        commandGuidance = '';
    } else if (needsAudioCount > 0) {
        title = `Timeline placed, ${needsAudioCount} clip${needsAudioCount === 1 ? '' : 's'} need audio`;
        message = needsEmotionCount
            ? `${needsEmotionCount} clip${needsEmotionCount === 1 ? ' needs' : 's need'} emotion direction. Detect emotions first, or deliberately generate neutral delivery.`
            : 'Generate missing dialogue first; Script Canvas will batch sound cues after dialogue.';
        icon = 'fa-wave-square';
        actions = needsEmotionCount
            ? [
                buildScriptCanvasNextActionButton('detect-timeline-emotions', 'Detect Emotions', 'fa-brain', 'primary'),
                buildScriptCanvasNextActionButton('generate-neutral-audio', 'Generate Neutral Audio', 'fa-volume-low', 'secondary'),
            ].join('')
            : buildScriptCanvasNextActionButton('generate-audio', 'Generate Audio', 'fa-wand-magic-sparkles', 'primary');
        commandGuidance = needsEmotionCount ? 'detect-emotions' : 'generate-audio';
    } else if (notJudgedCount > 0) {
        title = 'Audio generated, judge takes next';
        message = `${notJudgedCount} take${notJudgedCount === 1 ? ' has' : 's have'} audio but no automatic quality check yet.`;
        icon = 'fa-gauge-high';
        actions = buildScriptCanvasNextActionButton('judge-takes', 'Judge Takes', 'fa-scale-balanced', 'primary');
        commandGuidance = 'judge-takes';
    } else if (needsReviewCount > 0) {
        title = `Audio generated, ${needsReviewCount} take${needsReviewCount === 1 ? '' : 's'} need review`;
        message = 'Listen to the flagged takes, lock the good ones, then retry weak unlocked lines.';
        icon = 'fa-triangle-exclamation';
        actions = [
            buildScriptCanvasNextActionButton('show-review', 'Show Review', 'fa-filter', 'secondary'),
            buildScriptCanvasNextActionButton('retry-takes', 'Retry Bad Takes', 'fa-rotate', 'primary'),
        ].join('');
        commandGuidance = 'retry-takes';
    } else if (readyCount > 0) {
        title = 'Ready for export';
        message = 'The placed dialogue is generated and judged. Preview the timeline, then export the mix.';
        icon = 'fa-circle-check';
        actions = buildScriptCanvasNextActionButton('export-mix', 'Export Mix', 'fa-file-audio', 'primary');
        commandGuidance = '';
    }

    this.updateScriptCanvasCommandGuidance?.(commandGuidance);

    return `
        <section class="script-canvas-next-action-panel" aria-label="Script Canvas next action">
            <div class="script-canvas-next-action-copy">
                <i class="fas ${escapeScriptCanvasHtml(icon)}" aria-hidden="true"></i>
                <div>
                    <strong>${escapeScriptCanvasHtml(title)}</strong>
                    <span>${escapeScriptCanvasHtml(message)}</span>
                </div>
            </div>
            <div class="script-canvas-guided-flow" aria-label="First run path">
                ${guideSteps.map((step, index) => `
                    <span class="${stepState[step.key] ? 'complete' : ''}">
                        <i class="fas ${stepState[step.key] ? 'fa-circle-check' : 'fa-circle'}"></i>
                        ${index + 1}. ${escapeScriptCanvasHtml(step.label)}
                    </span>
                `).join('')}
            </div>
            <div class="script-canvas-next-action-actions">
                ${actions}
            </div>
        </section>
    `;
};

IndexTTSApp.prototype.handleScriptCanvasNextAction = async function(action = '') {
    const normalizedAction = String(action || '').trim();
    try {
        if (normalizedAction === 'open-voices' || normalizedAction === 'use-existing-voice') {
            this.switchPage?.('studio', { targetTab: 'script-canvas' });
            this.setStudioToolMode?.('voices');
            this.openScriptCanvasVoiceAssignmentModal?.();
            this.showNotification?.('Info', 'Use the Voice Workbench to test prepared voices and assign them to script roles.', 'info');
        } else if (normalizedAction === 'rename-speaker-labels') {
            const editor = document.getElementById('script-canvas-editor');
            editor?.focus();
            this.showNotification?.('Info', 'Rename a role only when the script label itself is wrong. Voice Workbench can assign any readable role to a prepared voice.', 'info');
        } else if (normalizedAction === 'place-timeline' || normalizedAction === 'rebuild-scene') {
            await this.generateScriptCanvasTimelineFromCanvas?.();
        } else if (normalizedAction === 'detect-timeline-emotions') {
            await this.detectScriptCanvasTimelineEmotions?.({ onlyMissingTimelineVectors: true });
        } else if (normalizedAction === 'generate-audio') {
            await this.generateScriptCanvasTimelineAudio?.();
        } else if (normalizedAction === 'generate-neutral-audio') {
            await this.generateScriptCanvasTimelineAudio?.({ skipEmotionDetection: true });
        } else if (normalizedAction === 'judge-takes') {
            await this.judgeScriptCanvasTimelineAudio?.();
        } else if (normalizedAction === 'show-review') {
            this.setScriptCanvasTakeFilter?.('needs-review');
        } else if (normalizedAction === 'retry-takes') {
            await this.regenerateUnlockedScriptCanvasTimelineAudio?.();
        } else if (normalizedAction === 'update-matched') {
            await this.updateScriptCanvasMatchedTimeline?.();
        } else if (normalizedAction === 'export-mix') {
            const exportButton = document.getElementById('script-canvas-export-timeline-btn');
            if (exportButton) {
                exportButton.click();
            } else {
                this.showNotification?.('Info', 'Open the timeline drawer to preview and export the mix.', 'info');
            }
        } else if (normalizedAction === 'tighten-timeline') {
            await this.tightenScriptCanvasTimelineSpacing?.();
        }
    } catch (error) {
        console.error('Script Canvas next action failed:', error);
        this.showNotification?.('Error', error.message || 'That next action could not finish.', 'error');
    }
};

IndexTTSApp.prototype.getScriptCanvasTimelineEntriesByLineIndex = function(timelineEntries = []) {
    const entriesByLineIndex = new Map();

    timelineEntries.forEach((entry) => {
        const source = this.getScriptCanvasSegmentSource?.(entry?.segment);
        const sourceIndex = source?.lineIndex;
        if (!Number.isInteger(sourceIndex) || sourceIndex < 0) {
            return;
        }
        const lineIndex = sourceIndex;

        if (!entriesByLineIndex.has(lineIndex)) {
            entriesByLineIndex.set(lineIndex, entry);
        }
    });

    return entriesByLineIndex;
};

IndexTTSApp.prototype.updateScriptCanvasEditorLineText = function(lineIndex, nextText, { sync = true, render = true } = {}) {
    const editor = document.getElementById('script-canvas-editor');
    const targetIndex = Number(lineIndex);
    if (!editor || !Number.isInteger(targetIndex) || targetIndex < 0) {
        return false;
    }

    const cleanedText = cleanScriptCanvasDialogueForTts(nextText || '');
    if (!cleanedText) {
        if (sync || render) {
            this.showNotification?.('Warning', 'Keep at least one word in the line before saving the edit.', 'warning');
        }
        return false;
    }

    const parsedLines = this.parseScriptCanvasSpeakerLines?.(editor.value || '') || [];
    if (!parsedLines[targetIndex]) {
        return false;
    }

    parsedLines[targetIndex] = {
        ...parsedLines[targetIndex],
        text: cleanedText,
    };

    const nextRawScript = parsedLines
        .map((line) => formatScriptCanvasEditableRawLine(line))
        .filter(Boolean)
        .join('\n');

    if (!nextRawScript) {
        return false;
    }

    editor.value = nextRawScript;

    if (sync) {
        this.syncActiveScriptCanvasChapterContent?.({ render: false });
        this.scheduleDraftSessionPersist?.();
    }
    if (render && !sync) {
        this.renderScriptCanvasLinePreview?.();
    }
    if (render) {
        this.renderScriptCanvasCastOptions?.();
    }

    return true;
};
