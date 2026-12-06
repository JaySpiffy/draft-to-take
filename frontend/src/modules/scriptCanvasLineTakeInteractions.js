import { escapeScriptCanvasHtml } from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';
import { ensureTimelineState } from './timelineEditorShared.js';
import {
    SCRIPT_CANVAS_LINE_PREVIEW_PAGE_SIZE,
    SCRIPT_CANVAS_TAKE_FILTERS,
    getScriptCanvasExpandedLinePreviewLimit,
    getScriptCanvasLineEmotionStatus,
    getScriptCanvasLinePreviewLimit,
    getScriptCanvasTakeReviewReason,
    hasScriptCanvasTimelineTextDrift,
    isScriptCanvasProbablyNarrationLabel,
} from './scriptCanvasLineTakesShared.js';

IndexTTSApp.prototype.renderScriptCanvasLinePreview = function() {
    ensureTimelineState(this);
    const container = document.getElementById('script-canvas-line-preview');
    const editor = document.getElementById('script-canvas-editor');
    if (!container || !editor) {
        return;
    }

    const parsedLines = this.parseScriptCanvasSpeakerLines(editor.value || '');
    const missingLines = parsedLines.filter((line) => !this.findScriptCanvasSpeakerByLabel(line.speakerLabel));
    const editorGroup = editor.closest('.script-canvas-raw-editor-group') || editor.closest('.form-group');
    const editorContent = container.closest('.section-content');
    const sourcePanel = editor.closest('details.script-canvas-raw-editor-group');
    container.classList.toggle('is-empty', !parsedLines.length);
    editorContent?.classList.toggle('script-canvas-has-lines', Boolean(parsedLines.length));
    editorGroup?.classList.toggle('has-production-view', Boolean(parsedLines.length));
    if (sourcePanel) {
        if (!parsedLines.length) {
            sourcePanel.open = true;
            sourcePanel.dataset.userExpanded = 'false';
        } else if (sourcePanel.dataset.userExpanded !== 'true') {
            sourcePanel.open = false;
        }
        this.applyScriptCanvasSourceEditorHeight?.();
    }

    if (!parsedLines.length) {
        this.updateScriptCanvasCommandGuidance?.('');
        container.innerHTML = `
            <div class="script-canvas-line-preview-empty">
                <i class="fas fa-align-left"></i>
                <span>Write lines in Speaker: text format to see the cleaner production view.</span>
            </div>
        `;
        return;
    }

    const timelineEntries = this.getScriptCanvasReviewTimelineEntries?.() || [];
    const entriesByLineIndex = this.getScriptCanvasTimelineEntriesByLineIndex?.(timelineEntries) || new Map();
    const selectedSegment = this.findTimelineSegment?.(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
    const selectedSource = this.getScriptCanvasSegmentSource?.(selectedSegment);
    const selectedLineIndex = Number.isInteger(selectedSource?.lineIndex)
        ? selectedSource.lineIndex
        : null;
    const pageSize = this.getScriptCanvasLinePreviewPageSize?.() || SCRIPT_CANVAS_LINE_PREVIEW_PAGE_SIZE;
    const activeTakeFilter = this.normalizeScriptCanvasTakeFilter?.(this.scriptCanvasState.scriptCanvasTakeFilter) || 'all';
    const lineItems = parsedLines.map((line, lineIndex) => ({ ...line, lineIndex }));
    const getLineTakeInfo = (line) => {
        const speaker = this.findScriptCanvasSpeakerByLabel(line.speakerLabel);
        const timelineEntry = entriesByLineIndex.get(line.lineIndex) || null;
        const track = timelineEntry?.track || null;
        const segment = timelineEntry?.segment || null;
        const trackId = timelineEntry?.trackId || track?.track_id || '';
        const segmentId = timelineEntry?.segmentId || segment?.segment_id || '';
        const hasAudio = Boolean(segment?.audio_filename);
        const isLocked = Boolean(segment?.locked);
        const isGenerating = Boolean(
            trackId
            && segmentId
            && this.isTimelineSegmentGenerating?.(trackId, segmentId, this.timelineState.currentTimelineProjectId),
        );
        const qualitySummary = segment
            ? this.getScriptCanvasSegmentQualitySummary?.(trackId, segmentId, segment)
            : null;
        const verdict = qualitySummary?.verdict || '';
        const status = isGenerating
            ? 'generating'
            : !segment
                ? 'not-placed'
                : isLocked
                    ? 'locked'
                    : !hasAudio
                        ? 'needs-audio'
                        : ['review', 'regenerate'].includes(verdict)
                            ? 'needs-review'
                            : verdict === 'pending'
                                ? 'not-judged'
                                : 'ready';
        const statusLabelMap = {
            generating: 'generating',
            'not-placed': 'not placed',
            locked: 'locked',
            'needs-audio': 'needs audio',
            'needs-review': verdict === 'regenerate' ? 'retry suggested' : 'needs review',
            'not-judged': 'not judged',
            ready: 'audio ready',
        };
        return {
            speaker,
            timelineEntry,
            track,
            segment,
            trackId,
            segmentId,
            hasAudio,
            isLocked,
            isGenerating,
            qualitySummary,
            status,
            statusLabel: statusLabelMap[status] || status,
        };
    };
    const takeInfoByLineIndex = new Map(lineItems.map((line) => [line.lineIndex, getLineTakeInfo(line)]));
    const filterCounts = SCRIPT_CANVAS_TAKE_FILTERS.reduce((counts, filter) => {
        counts[filter.key] = 0;
        return counts;
    }, {});
    lineItems.forEach((line) => {
        const takeInfo = takeInfoByLineIndex.get(line.lineIndex);
        filterCounts.all += 1;
        if (takeInfo?.status === 'needs-audio') filterCounts['needs-audio'] += 1;
        if (takeInfo?.status === 'needs-review') filterCounts['needs-review'] += 1;
        if (takeInfo?.status === 'locked') filterCounts.locked += 1;
        if (takeInfo?.status === 'not-placed') filterCounts['not-placed'] += 1;
    });
    const filteredLines = activeTakeFilter === 'all'
        ? lineItems
        : lineItems.filter((line) => {
            const takeInfo = takeInfoByLineIndex.get(line.lineIndex);
            if (activeTakeFilter === 'needs-review') {
                return takeInfo?.status === 'needs-review';
            }
            return takeInfo?.status === activeTakeFilter;
        });
    const placedCount = lineItems.filter((line) => takeInfoByLineIndex.get(line.lineIndex)?.segment).length;
    const generatingCount = lineItems.filter((line) => takeInfoByLineIndex.get(line.lineIndex)?.status === 'generating').length;
    const notJudgedCount = lineItems.filter((line) => takeInfoByLineIndex.get(line.lineIndex)?.status === 'not-judged').length;
    const readyCount = lineItems.filter((line) => takeInfoByLineIndex.get(line.lineIndex)?.status === 'ready').length;
    const timelineSyncState = this.getActiveScriptCanvasTimelineSyncState?.();
    const importVoicePromptMarkup = this.renderScriptCanvasImportVoicePrompt?.() || '';
    const nextActionPanelMarkup = this.renderScriptCanvasNextActionPanel?.({
        lineItems,
        takeInfoByLineIndex,
        filterCounts,
        missingLines,
        placedCount,
        generatingCount,
        notJudgedCount,
        readyCount,
        timelineSyncState,
    }) || '';
    const requestedLimit = getScriptCanvasLinePreviewLimit(
        this.scriptCanvasState.scriptCanvasLinePreviewVisibleLimit,
        filteredLines.length,
        pageSize,
    );
    const selectedFilteredIndex = selectedLineIndex !== null
        ? filteredLines.findIndex((line) => line.lineIndex === selectedLineIndex)
        : -1;
    const visibleLimit = selectedFilteredIndex >= 0
        ? Math.min(
            filteredLines.length,
            getScriptCanvasExpandedLinePreviewLimit(requestedLimit, selectedFilteredIndex, pageSize),
        )
        : requestedLimit;
    this.scriptCanvasState.scriptCanvasLinePreviewVisibleLimit = visibleLimit;
    const visibleLines = filteredLines.slice(0, visibleLimit);
    const lineMarkup = visibleLines.map((line) => {
        const index = line.lineIndex;
        const takeInfo = takeInfoByLineIndex.get(index) || {};
        const speaker = takeInfo.speaker;
        const segment = takeInfo.segment || null;
        const trackId = takeInfo.trackId || '';
        const segmentId = takeInfo.segmentId || '';
        const isSelected = Boolean(
            trackId
            && segmentId
            && trackId === this.timelineState.selectedTimelineTrackId
            && segmentId === this.timelineState.selectedTimelineSegmentId,
        );
        const isLocked = Boolean(takeInfo.isLocked);
        const hasAudio = Boolean(takeInfo.hasAudio);
        const isGenerating = Boolean(takeInfo.isGenerating);
        const textDrifted = Boolean(segment && hasScriptCanvasTimelineTextDrift(segment.text, line.text));
        const wordCount = String(line.text || '').split(/\s+/).filter(Boolean).length;
        const estimatedDuration = this.estimateScriptCanvasLineDuration(line.text);
        const voiceStatusLabel = speaker ? 'voice assigned' : 'needs voice';
        const timelineStatusLabel = takeInfo.statusLabel || 'not placed';
        const takeStatus = takeInfo.status || 'not-placed';
        const qualitySummary = takeInfo.qualitySummary || null;
        const durableTakeCount = this.getTimelineSegmentTakes?.(segment)?.length || 0;
        const takeReason = getScriptCanvasTakeReviewReason({
            line,
            takeInfo,
            textDrifted,
            unitNoun: this.getScriptCanvasCreativeModeDescriptor?.()?.sceneNoun || 'scene',
        });
        const looksLikeNarrationLabel = !speaker && isScriptCanvasProbablyNarrationLabel(line.speakerLabel);
        const emotionStatus = getScriptCanvasLineEmotionStatus({ segment });
        const lineActionAttrs = trackId && segmentId
            ? `data-track-id="${escapeScriptCanvasHtml(trackId)}" data-segment-id="${escapeScriptCanvasHtml(segmentId)}"`
            : '';
        const pronunciationMatches = this.getPronunciationMatchesForText?.(line.text) || [];
        const pronunciationEnabled = segment?.pronunciation_enabled !== false;
        const pronunciationTitle = pronunciationMatches.length
            ? pronunciationMatches
                .map((entry) => `${entry.source} -> ${entry.replacement}`)
                .join('; ')
            : '';
        const qualityBadgeMarkup = qualitySummary && qualitySummary.verdict !== 'missing'
            ? `
                <span
                    class="script-canvas-line-quality-pill ${qualitySummary.className}"
                    title="${escapeScriptCanvasHtml(qualitySummary.title)}"
                >
                    <i class="fas ${qualitySummary.icon}"></i>
                    ${escapeScriptCanvasHtml(qualitySummary.label)}${qualitySummary.scoreLabel ? ` ${escapeScriptCanvasHtml(qualitySummary.scoreLabel)}` : ''}
                </span>
            `
            : '';
        const emotionBadgeMarkup = emotionStatus
            ? `
                <span
                    class="script-canvas-line-emotion-pill ${escapeScriptCanvasHtml(emotionStatus.className)}"
                    title="${escapeScriptCanvasHtml(emotionStatus.title)}"
                >
                    <i class="fas ${escapeScriptCanvasHtml(emotionStatus.icon)}"></i>
                    ${escapeScriptCanvasHtml(emotionStatus.label)}
                </span>
            `
            : '';
        const pronunciationBadgeMarkup = pronunciationMatches.length
            ? `
                <button
                    type="button"
                    class="script-canvas-line-pronunciation-pill ${pronunciationEnabled ? 'enabled' : 'disabled'}"
                    data-script-canvas-line-action="toggle-pronunciation"
                    ${lineActionAttrs}
                    ${segment ? '' : 'disabled'}
                    title="${escapeScriptCanvasHtml(segment ? `${pronunciationTitle}. ${pronunciationEnabled ? 'Click to bypass these rules for this line.' : 'Click to use these rules for this line.'}` : `${pronunciationTitle}. Place this line on the timeline to control pronunciation rules.`)}"
                    aria-label="${escapeScriptCanvasHtml(pronunciationEnabled ? `Pronunciation rules active for line ${index + 1}` : `Pronunciation rules bypassed for line ${index + 1}`)}"
                >
                    <i class="fas fa-spell-check"></i>
                    ${pronunciationEnabled ? `Pronunciation ${pronunciationMatches.length}` : 'Pronunciation off'}
                </button>
            `
            : '';
        const takeReasonMarkup = takeReason
            ? `
                <div class="script-canvas-line-review-reason">
                    <i class="fas fa-circle-info"></i>
                    <span>${escapeScriptCanvasHtml(takeReason)}</span>
                </div>
            `
            : '';
        const inlineNextActions = [];
        if (!speaker) {
            inlineNextActions.push({ action: 'use-existing-voice', icon: 'fa-folder-open', label: `Choose voice for line ${index + 1}` });
            if (looksLikeNarrationLabel) {
                inlineNextActions.push({ action: 'rename-speaker-labels', icon: 'fa-pen-to-square', label: `Rename line ${index + 1} role label` });
            }
        } else if (!segment) {
            inlineNextActions.push({ action: 'place-timeline', icon: 'fa-timeline', label: `Place line ${index + 1} on the timeline` });
        } else if (takeStatus === 'needs-audio') {
            inlineNextActions.push({ action: 'generate-audio', icon: 'fa-wave-square', label: `Generate audio for line ${index + 1}` });
        } else if (takeStatus === 'not-judged') {
            inlineNextActions.push({ action: 'judge-takes', icon: 'fa-scale-balanced', label: `Judge line ${index + 1}` });
        }
        const inlineNextActionMarkup = inlineNextActions.map((item) => `
            <button
                type="button"
                class="script-canvas-line-icon-action"
                data-script-canvas-next-action="${escapeScriptCanvasHtml(item.action)}"
                aria-label="${escapeScriptCanvasHtml(item.label)}"
                title="${escapeScriptCanvasHtml(item.label)}"
            >
                <i class="fas ${escapeScriptCanvasHtml(item.icon)}"></i>
            </button>
        `).join('');
        const rowClasses = [
            'script-canvas-line-row',
            speaker ? '' : 'missing-voice',
            segment ? 'has-timeline' : 'no-timeline',
            hasAudio ? 'has-audio' : 'missing-audio',
            qualitySummary?.className || '',
            isLocked ? 'locked' : '',
            isSelected ? 'selected' : '',
            isGenerating ? 'generating' : '',
            textDrifted ? 'timeline-drift' : '',
        ].filter(Boolean).join(' ');
        return `
            <article class="${rowClasses}" ${lineActionAttrs} data-line-index="${index}">
                <div class="script-canvas-line-body">
                    <div class="script-canvas-line-main">
                        <span class="script-canvas-line-number">${index + 1}</span>
                        <button
                            type="button"
                            class="script-canvas-line-icon-action script-canvas-line-play-action"
                            data-script-canvas-line-action="play"
                            ${lineActionAttrs}
                            ${hasAudio ? '' : 'disabled'}
                            aria-label="Play line ${index + 1}"
                            title="${hasAudio ? 'Play this take' : 'Generate audio before playback'}"
                        >
                            <i class="fas fa-play"></i>
                        </button>
                        <span class="script-canvas-line-speaker-pill">
                            <i class="fas fa-circle-user"></i>
                            <span>${escapeScriptCanvasHtml(line.speakerLabel)}</span>
                        </span>
                        <button
                            type="button"
                            class="script-canvas-line-icon-action script-canvas-line-lock"
                            data-script-canvas-line-action="toggle-lock"
                            ${lineActionAttrs}
                            ${segment ? '' : 'disabled'}
                            aria-label="${isLocked ? 'Unlock' : 'Lock'} line ${index + 1}"
                            title="${segment ? (isLocked ? 'Unlock this take' : 'Lock this take') : 'Place this line on the timeline before locking'}"
                        >
                            <i class="fas ${isLocked ? 'fa-lock' : 'fa-lock-open'}"></i>
                        </button>
                        <p>
                            <span
                                class="script-canvas-line-text-highlight script-canvas-line-text-editor"
                                contenteditable="true"
                                role="textbox"
                                spellcheck="true"
                                aria-label="Edit line ${index + 1} text"
                                data-script-canvas-line-edit="true"
                                data-line-index="${index}"
                                data-original-text="${escapeScriptCanvasHtml(line.text)}"
                            >${escapeScriptCanvasHtml(line.text)}</span>
                        </p>
                    </div>
                    <div class="script-canvas-line-meta">
                        <span>${wordCount} words</span>
                        <span>${estimatedDuration.toFixed(1).replace(/\.0$/, '')}s est.</span>
                        <span>${voiceStatusLabel}</span>
                        <span class="script-canvas-line-take-state status-${escapeScriptCanvasHtml(takeStatus)}">${timelineStatusLabel}</span>
                        ${emotionBadgeMarkup}
                        ${pronunciationBadgeMarkup}
                        ${qualityBadgeMarkup}
                        ${durableTakeCount > 1 ? `<span class="script-canvas-line-take-count"><i class="fas fa-layer-group"></i> ${durableTakeCount} saved takes</span>` : ''}
                        ${textDrifted ? '<span class="script-canvas-line-preview-warning">timeline text differs</span>' : ''}
                    </div>
                    ${takeReasonMarkup}
                </div>
                <div class="script-canvas-line-inline-tools">
                    ${inlineNextActionMarkup}
                    <button
                        type="button"
                        class="script-canvas-line-icon-action"
                        data-script-canvas-line-action="regenerate"
                        ${lineActionAttrs}
                        ${segment && !isLocked ? '' : 'disabled'}
                        aria-label="Regenerate line ${index + 1}"
                        title="${isLocked ? 'Unlock this take before regenerating' : 'Regenerate this take'}"
                    >
                        <i class="fas fa-rotate"></i>
                    </button>
                </div>
            </article>
        `;
    }).join('');

    const overflowNote = filteredLines.length > visibleLines.length
        ? `
            <div class="script-canvas-line-preview-note">
                <span>Showing ${visibleLines.length} of ${filteredLines.length} matching lines.</span>
                <button
                    type="button"
                    class="btn btn-secondary btn-small"
                    data-script-canvas-line-action="show-more-lines"
                >
                    Show next ${Math.min(pageSize, filteredLines.length - visibleLines.length)}
                </button>
            </div>
        `
        : '';
    const missingNote = missingLines.length
        ? `<span class="script-canvas-line-preview-warning">${missingLines.length} line${missingLines.length === 1 ? '' : 's'} need assigned prepared voices</span>`
        : '<span>All visible script roles have assigned prepared voices.</span>';
    const takeFilterMarkup = `
        <div class="script-canvas-take-filter-row" aria-label="Take status filter">
            ${SCRIPT_CANVAS_TAKE_FILTERS.map((filter) => `
                <button
                    type="button"
                    class="script-canvas-take-filter ${filter.key === activeTakeFilter ? 'active' : ''}"
                    data-script-canvas-take-filter="${escapeScriptCanvasHtml(filter.key)}"
                    title="${escapeScriptCanvasHtml(filter.title)}"
                    aria-pressed="${filter.key === activeTakeFilter ? 'true' : 'false'}"
                >
                    <span>${escapeScriptCanvasHtml(filter.label)}</span>
                    <strong>${filterCounts[filter.key] || 0}</strong>
                </button>
            `).join('')}
        </div>
    `;
    const noFilterMatchesMarkup = filteredLines.length
        ? ''
        : `
            <div class="script-canvas-line-preview-note">
                <span>No lines match the selected take filter.</span>
            </div>
        `;

    container.innerHTML = `
        <div class="script-canvas-line-preview-header">
            <strong>${parsedLines.length} production line${parsedLines.length === 1 ? '' : 's'}</strong>
            ${missingNote}
        </div>
        ${importVoicePromptMarkup}
        ${nextActionPanelMarkup}
        ${takeFilterMarkup}
        <div class="script-canvas-line-preview-list">
            ${lineMarkup}
        </div>
        ${noFilterMatchesMarkup}
        ${overflowNote}
    `;

    container.querySelectorAll('[data-script-canvas-line-action]').forEach((button) => {
        button.addEventListener('click', () => {
            const action = button.dataset.scriptCanvasLineAction;
            if (action === 'show-more-lines') {
                this.showMoreScriptCanvasLinePreview?.();
                return;
            }

            const trackId = button.dataset.trackId;
            const segmentId = button.dataset.segmentId;
            if (!trackId || !segmentId) {
                return;
            }

            if (action === 'play') {
                this.playScriptCanvasLineTake?.(trackId, segmentId);
            } else if (action === 'toggle-lock') {
                this.toggleScriptCanvasLineTakeLock?.(trackId, segmentId);
            } else if (action === 'regenerate') {
                this.regenerateScriptCanvasLineTake?.(trackId, segmentId);
            } else if (action === 'toggle-pronunciation') {
                this.toggleScriptCanvasLinePronunciation?.(trackId, segmentId);
            }
        });
    });

    container.querySelectorAll('[data-script-canvas-import-voice-action]').forEach((button) => {
        button.addEventListener('click', () => {
            this.handleScriptCanvasImportVoicePromptAction?.(button.dataset.scriptCanvasImportVoiceAction || '');
        });
    });

    container.querySelectorAll('[data-script-canvas-take-filter]').forEach((button) => {
        button.addEventListener('click', () => {
            this.setScriptCanvasTakeFilter?.(button.dataset.scriptCanvasTakeFilter || 'all');
        });
    });

    container.querySelectorAll('[data-script-canvas-next-action]').forEach((button) => {
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            this.handleScriptCanvasNextAction?.(button.dataset.scriptCanvasNextAction || '');
        });
    });

    container.querySelectorAll('[data-script-canvas-line-edit]').forEach((editable) => {
        const lineIndex = Number(editable.dataset.lineIndex);
        const commitEdit = ({ sync = true, render = true } = {}) => {
            if (!Number.isInteger(lineIndex)) {
                return false;
            }
            return this.updateScriptCanvasEditorLineText?.(lineIndex, editable.textContent || '', { sync, render }) || false;
        };

        editable.addEventListener('pointerdown', (event) => {
            event.stopPropagation();
        });
        editable.addEventListener('click', (event) => {
            event.stopPropagation();
        });
        editable.addEventListener('input', () => {
            commitEdit({ sync: false, render: false });
        });
        editable.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                commitEdit({ sync: true, render: true });
                editable.blur();
            } else if (event.key === 'Escape') {
                event.preventDefault();
                editable.textContent = editable.dataset.originalText || '';
                commitEdit({ sync: false, render: false });
                editable.blur();
            }
        });
        editable.addEventListener('blur', () => {
            commitEdit({ sync: true, render: true });
        });
    });

    container.querySelectorAll('.script-canvas-line-row[data-track-id][data-segment-id]').forEach((row) => {
        row.addEventListener('click', (event) => {
            if (event.target.closest('[data-script-canvas-line-action], [data-script-canvas-line-edit], [data-script-canvas-next-action]')) {
                return;
            }

            this.selectScriptCanvasLineTake?.(row.dataset.trackId, row.dataset.segmentId);
        });
    });
};

IndexTTSApp.prototype.selectScriptCanvasLineTake = function(trackId, segmentId) {
    ensureTimelineState(this);
    if (!this.selectScriptCanvasTimelineSegmentForEditing?.(trackId, segmentId, { revealTimeline: false })) {
        return false;
    }

    this.revealTimelineSegmentInView?.(trackId, segmentId, { behavior: 'smooth' });
    return true;
};

IndexTTSApp.prototype.selectScriptCanvasTimelineSegmentForEditing = function(trackId, segmentId, options = {}) {
    ensureTimelineState(this);
    if (!trackId || !segmentId || !this.findTimelineSegment?.(trackId, segmentId)) {
        return false;
    }

    this.timelineState.selectedTimelineTrackId = trackId;
    this.timelineState.selectedTimelineSegmentId = segmentId;
    this.renderScriptCanvasLinePreview?.();
    this.renderScriptCanvasTimelineSummary?.();
    this.renderTimelineProject?.();

    if (options.revealTimeline !== false) {
        this.revealTimelineSegmentInView?.(trackId, segmentId, { behavior: options.behavior || 'smooth' });
    }
    return true;
};

IndexTTSApp.prototype.revealScriptCanvasSourceLine = function(source = null) {
    if (!source || !Number.isInteger(source.lineIndex) || source.lineIndex < 0) {
        return;
    }

    window.requestAnimationFrame(() => {
        this.ensureScriptCanvasLinePreviewVisible?.(source.lineIndex);
        const selector = `.script-canvas-line-row[data-line-index="${source.lineIndex}"]`;
        const row = document.querySelector(selector);
        row?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    });
};

IndexTTSApp.prototype.hasScriptCanvasTimelineSourceMetadata = function(segment = null) {
    if (!segment || typeof segment !== 'object') {
        return false;
    }

    return [
        'script_canvas_chapter_id',
        'script_canvas_scene_id',
        'script_canvas_line_id',
        'script_canvas_line_index',
        'script_canvas_marker_index',
    ].some((key) => {
        const value = segment[key];
        return value !== null && value !== undefined && String(value).trim() !== '';
    });
};

IndexTTSApp.prototype.showScriptCanvasTimelineSourceRebuildNotice = function() {
    this.showNotification?.(
        'Timeline Source Needs Refresh',
        'The clip is selected, but its Script Canvas source link is stale. Use Place Active Scene when you want to rebuild from the current script.',
        'warning',
    );
};

IndexTTSApp.prototype.selectScriptCanvasSourceForTimelineSegment = function(trackId, segmentId, options = {}) {
    const segment = this.findTimelineSegment?.(trackId, segmentId);
    if (!segment) {
        return false;
    }

    this.selectScriptCanvasTimelineSegmentForEditing?.(trackId, segmentId, {
        revealTimeline: options.revealTimeline !== false,
        behavior: options.behavior || 'smooth',
    });

    const hasSourceMetadata = this.hasScriptCanvasTimelineSourceMetadata?.(segment);
    const source = this.getScriptCanvasSegmentSource?.(segment);
    if (!source) {
        if (options.notifyOnFailure || hasSourceMetadata) {
            this.showScriptCanvasTimelineSourceRebuildNotice?.();
        }
        return false;
    }
    if (!source.chapterId || !source.sceneId || !source.lineId || !Number.isInteger(source.lineIndex)) {
        if (options.notifyOnFailure || hasSourceMetadata) {
            this.showScriptCanvasTimelineSourceRebuildNotice?.();
        }
        return false;
    }

    if (options.openScriptCanvas && typeof this.switchPage === 'function') {
        this.switchPage('studio', { targetTab: 'script-canvas' });
    }

    if (source?.chapterId && source?.sceneId) {
        const alreadySelected = source.chapterId === this.scriptCanvasState.selectedScriptCanvasChapterId
            && source.sceneId === this.scriptCanvasState.selectedScriptCanvasSceneId;
        if (!alreadySelected) {
            this.selectScriptCanvasScene?.(source.chapterId, source.sceneId, { focusEditor: false });
        }
    }

    const activeChapter = this.getSelectedScriptCanvasChapter?.();
    const activeScene = this.getSelectedScriptCanvasScene?.(activeChapter);
    if (activeChapter?.id !== source.chapterId || activeScene?.id !== source.sceneId) {
        if (options.notifyOnFailure || hasSourceMetadata) {
            this.showScriptCanvasTimelineSourceRebuildNotice?.();
        }
        return false;
    }

    const editorText = document.getElementById('script-canvas-editor')?.value;
    const sourceSceneText = activeScene?.id === this.scriptCanvasState.selectedScriptCanvasSceneId
        ? (editorText ?? activeScene?.content ?? '')
        : (activeScene?.content || '');
    const sourceSceneLines = this.parseScriptCanvasSpeakerLines?.(sourceSceneText) || [];
    if (source.lineIndex >= sourceSceneLines.length) {
        if (options.notifyOnFailure || hasSourceMetadata) {
            this.showScriptCanvasTimelineSourceRebuildNotice?.();
        }
        return false;
    }

    if (options.revealCanvas !== false) {
        this.revealScriptCanvasSourceLine?.(source);
    }

    return true;
};

IndexTTSApp.prototype.playScriptCanvasLineTake = async function(trackId, segmentId) {
    if (!this.selectScriptCanvasLineTake(trackId, segmentId)) {
        this.showNotification('Warning', 'That canvas line is not on the timeline yet.', 'warning');
        return;
    }

    await this.playTimelineSegment?.(trackId, segmentId);
};

IndexTTSApp.prototype.toggleScriptCanvasLineTakeLock = async function(trackId, segmentId) {
    ensureTimelineState(this);
    const segment = this.findTimelineSegment?.(trackId, segmentId);
    if (!this.timelineState.currentTimelineProjectId || !segment) {
        this.showNotification('Warning', 'Place this line on the timeline before locking it.', 'warning');
        return;
    }

    const nextLocked = !Boolean(segment.locked);
    try {
        const activeTake = this.getTimelineActiveTake?.(segment);
        const response = activeTake?.take_id
            ? await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${trackId}/segments/${segmentId}/takes/${activeTake.take_id}/locked`, {
                method: 'PUT',
                body: JSON.stringify({ locked: nextLocked }),
            })
            : await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${trackId}/segments/${segmentId}/properties`, {
                method: 'PUT',
                body: JSON.stringify({ locked: nextLocked }),
            });
        if (response?.segment) {
            this.replaceTimelineSegmentInCurrentProject?.(trackId, segmentId, response.segment);
        } else {
            segment.locked = nextLocked;
        }
        this.timelineState.selectedTimelineTrackId = trackId;
        this.timelineState.selectedTimelineSegmentId = segmentId;
        this.timelineState.timelineExportDirty = true;
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
        this.showNotification('Success', nextLocked ? 'Take locked' : 'Take unlocked', 'success');
    } catch (error) {
        console.error('Failed to toggle Script Canvas take lock:', error);
        this.showNotification('Error', error.message || 'Failed to update take lock', 'error');
    }
};

IndexTTSApp.prototype.regenerateScriptCanvasLineTake = async function(trackId, segmentId) {
    ensureTimelineState(this);
    const segment = this.findTimelineSegment?.(trackId, segmentId);
    if (!this.timelineState.currentTimelineProjectId || !segment) {
        this.showNotification('Warning', 'Place this line on the timeline before regenerating it.', 'warning');
        return;
    }

    if (segment.locked) {
        this.showNotification('Warning', 'Unlock this take before regenerating it.', 'warning');
        return;
    }

    const projectId = this.timelineState.currentTimelineProjectId;
    try {
        this.timelineState.selectedTimelineTrackId = trackId;
        this.timelineState.selectedTimelineSegmentId = segmentId;
        this.setTimelineGenerationState?.({
            projectId,
            trackId,
            segmentId,
            currentIndex: 1,
            total: 1,
        });
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
        this.revealTimelineSegmentInView?.(trackId, segmentId, { behavior: 'smooth' });

        const response = await this.apiRequest(`/timeline/${projectId}/tracks/${trackId}/segments/${segmentId}/generate`, {
            method: 'POST',
        });
        if (response?.segment) {
            this.replaceTimelineSegmentInCurrentProject?.(trackId, segmentId, response.segment);
            if ((response?.details?.ripple_shifted_segment_count || 0) > 0) {
                await this.loadTimelineProject?.(projectId);
            }
            await this.fetchScriptCanvasSegmentQualityReport?.(trackId, segmentId, {
                projectId,
                force: true,
                silent: true,
            });
        } else {
            await this.loadTimelineProject?.(projectId);
            await this.fetchScriptCanvasSegmentQualityReport?.(trackId, segmentId, {
                projectId,
                force: true,
                silent: true,
            });
        }
        this.timelineState.timelineExportDirty = true;
        this.showNotification('Success', 'Line regenerated', 'success');
    } catch (error) {
        console.error('Failed to regenerate Script Canvas line:', error);
        this.showNotification('Error', error.message || 'Failed to regenerate line', 'error');
    } finally {
        this.setTimelineGenerationState?.(null);
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.renderTimelineProject?.();
    }
};
