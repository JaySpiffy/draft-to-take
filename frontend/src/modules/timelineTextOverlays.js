import {
    ensureTimelineState,
    escapeTimelineHtml,
    formatTimelineSeconds,
    getTimelineSegmentMediaKind,
    safeTimelineNumber,
} from './timelineEditorShared.js';

const POSITION_OPTIONS = [['top', 'Top'], ['center', 'Centre'], ['bottom', 'Bottom']];
const ALIGNMENT_OPTIONS = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']];

function clamp(value, fallback, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, safeTimelineNumber(value, fallback)));
}

function normalizeColor(value, fallback) {
    const normalized = String(value || '').trim().toUpperCase();
    return /^#[0-9A-F]{6}$/.test(normalized) ? normalized : fallback;
}

function colorWithOpacity(hexColor, opacity) {
    const normalized = normalizeColor(hexColor, '#000000');
    const red = Number.parseInt(normalized.slice(1, 3), 16);
    const green = Number.parseInt(normalized.slice(3, 5), 16);
    const blue = Number.parseInt(normalized.slice(5, 7), 16);
    return `rgba(${red}, ${green}, ${blue}, ${clamp(opacity, 0.65, 0, 1)})`;
}

function buildOptions(options, selectedValue) {
    return options.map(([value, label]) => (
        `<option value="${value}"${value === selectedValue ? ' selected' : ''}>${escapeTimelineHtml(label)}</option>`
    )).join('');
}

function getOverlayValues(segment = {}) {
    const kind = String(segment.segment_type || '').toLowerCase() === 'title' ? 'title' : 'caption';
    return {
        kind,
        text: String(segment.text || ''),
        startTime: Math.max(0, safeTimelineNumber(segment.start_time, 0)),
        duration: Math.max(0.1, safeTimelineNumber(segment.duration, kind === 'title' ? 4 : 3)),
        position: String(segment.text_overlay_position || (kind === 'title' ? 'center' : 'bottom')).toLowerCase(),
        alignment: String(segment.text_overlay_alignment || 'center').toLowerCase(),
        fontSize: Math.round(clamp(segment.text_overlay_font_size, kind === 'title' ? 72 : 44, 16, 160)),
        textColor: normalizeColor(segment.text_overlay_text_color, '#FFFFFF'),
        backgroundColor: normalizeColor(segment.text_overlay_background_color, '#000000'),
        backgroundOpacity: clamp(segment.text_overlay_background_opacity, kind === 'title' ? 0.45 : 0.65, 0, 1),
    };
}

function getPreviewLayout(values) {
    return {
        alignItems: values.position === 'top' ? 'flex-start' : values.position === 'center' ? 'center' : 'flex-end',
        justifyContent: values.alignment === 'left' ? 'flex-start' : values.alignment === 'right' ? 'flex-end' : 'center',
        textAlign: values.alignment,
    };
}

IndexTTSApp.prototype.buildTimelineTextOverlayEditorMarkup = function(track, segment, prefix = 'timeline-selected-text-overlay') {
    const values = getOverlayValues(segment);
    const label = values.kind === 'title' ? 'Title' : 'Caption';
    const layout = getPreviewLayout(values);
    return `
        <div class="timeline-text-overlay-editor" data-text-overlay-prefix="${escapeTimelineHtml(prefix)}">
            <div class="timeline-text-overlay-preview" data-text-overlay-preview="${escapeTimelineHtml(prefix)}" style="align-items:${layout.alignItems};justify-content:${layout.justifyContent};text-align:${layout.textAlign};">
                <span style="font-size:${Math.max(14, Math.round(values.fontSize * 0.34))}px;color:${values.textColor};background-color:${colorWithOpacity(values.backgroundColor, values.backgroundOpacity)};">${escapeTimelineHtml(values.text || `${label} text`)}</span>
            </div>
            <div class="script-canvas-selected-line-editor">
                <label class="script-canvas-selected-line-field script-canvas-selected-line-field-wide">
                    <span>${label} text</span>
                    <textarea id="${escapeTimelineHtml(prefix)}-text" rows="2">${escapeTimelineHtml(values.text)}</textarea>
                </label>
                <div class="script-canvas-selected-line-grid">
                    <label class="script-canvas-selected-line-field">
                        <span>Start</span>
                        <input id="${escapeTimelineHtml(prefix)}-start" type="number" min="0" step="0.01" value="${values.startTime.toFixed(2)}">
                    </label>
                    <label class="script-canvas-selected-line-field">
                        <span>Duration</span>
                        <input id="${escapeTimelineHtml(prefix)}-duration" type="number" min="0.1" step="0.01" value="${values.duration.toFixed(2)}">
                    </label>
                    <label class="script-canvas-selected-line-field">
                        <span>Screen position</span>
                        <select id="${escapeTimelineHtml(prefix)}-position">${buildOptions(POSITION_OPTIONS, values.position)}</select>
                    </label>
                    <label class="script-canvas-selected-line-field">
                        <span>Text alignment</span>
                        <select id="${escapeTimelineHtml(prefix)}-alignment">${buildOptions(ALIGNMENT_OPTIONS, values.alignment)}</select>
                    </label>
                    <label class="script-canvas-selected-line-field script-canvas-volume-field">
                        <span>Text size <strong id="${escapeTimelineHtml(prefix)}-font-size-value">${values.fontSize}px</strong></span>
                        <input id="${escapeTimelineHtml(prefix)}-font-size" type="range" min="16" max="160" step="2" value="${values.fontSize}">
                    </label>
                    <label class="script-canvas-selected-line-field">
                        <span>Text colour</span>
                        <input id="${escapeTimelineHtml(prefix)}-text-color" type="color" value="${values.textColor}">
                    </label>
                    <label class="script-canvas-selected-line-field">
                        <span>Background colour</span>
                        <input id="${escapeTimelineHtml(prefix)}-background-color" type="color" value="${values.backgroundColor}">
                    </label>
                    <label class="script-canvas-selected-line-field script-canvas-volume-field">
                        <span>Background <strong id="${escapeTimelineHtml(prefix)}-background-opacity-value">${Math.round(values.backgroundOpacity * 100)}%</strong></span>
                        <input id="${escapeTimelineHtml(prefix)}-background-opacity" type="range" min="0" max="100" step="5" value="${Math.round(values.backgroundOpacity * 100)}">
                    </label>
                </div>
            </div>
        </div>
    `;
};

IndexTTSApp.prototype.readTimelineTextOverlayControls = function(prefix, segment = {}) {
    const fallback = getOverlayValues(segment);
    return {
        text: String(document.getElementById(`${prefix}-text`)?.value || '').trim(),
        start_time: Math.max(0, safeTimelineNumber(document.getElementById(`${prefix}-start`)?.value, fallback.startTime)),
        duration: Math.max(0.1, safeTimelineNumber(document.getElementById(`${prefix}-duration`)?.value, fallback.duration)),
        text_overlay_position: document.getElementById(`${prefix}-position`)?.value || fallback.position,
        text_overlay_alignment: document.getElementById(`${prefix}-alignment`)?.value || fallback.alignment,
        text_overlay_font_size: Math.round(clamp(document.getElementById(`${prefix}-font-size`)?.value, fallback.fontSize, 16, 160)),
        text_overlay_text_color: normalizeColor(document.getElementById(`${prefix}-text-color`)?.value, fallback.textColor),
        text_overlay_background_color: normalizeColor(document.getElementById(`${prefix}-background-color`)?.value, fallback.backgroundColor),
        text_overlay_background_opacity: clamp(
            safeTimelineNumber(document.getElementById(`${prefix}-background-opacity`)?.value, fallback.backgroundOpacity * 100) / 100,
            fallback.backgroundOpacity,
            0,
            1,
        ),
    };
};

IndexTTSApp.prototype.bindTimelineTextOverlayEditingControls = function(prefix, segment = {}) {
    const preview = document.querySelector(`[data-text-overlay-preview="${prefix}"]`);
    const update = () => {
        const values = this.readTimelineTextOverlayControls(prefix, segment);
        const layout = getPreviewLayout({
            position: values.text_overlay_position,
            alignment: values.text_overlay_alignment,
        });
        if (preview) {
            preview.style.alignItems = layout.alignItems;
            preview.style.justifyContent = layout.justifyContent;
            preview.style.textAlign = layout.textAlign;
            const text = preview.querySelector('span');
            if (text) {
                text.textContent = values.text || (getOverlayValues(segment).kind === 'title' ? 'Title text' : 'Caption text');
                text.style.fontSize = `${Math.max(14, Math.round(values.text_overlay_font_size * 0.34))}px`;
                text.style.color = values.text_overlay_text_color;
                text.style.backgroundColor = colorWithOpacity(
                    values.text_overlay_background_color,
                    values.text_overlay_background_opacity,
                );
            }
        }
        const sizeValue = document.getElementById(`${prefix}-font-size-value`);
        const opacityValue = document.getElementById(`${prefix}-background-opacity-value`);
        if (sizeValue) sizeValue.textContent = `${values.text_overlay_font_size}px`;
        if (opacityValue) opacityValue.textContent = `${Math.round(values.text_overlay_background_opacity * 100)}%`;
    };
    ['text', 'position', 'alignment', 'font-size', 'text-color', 'background-color', 'background-opacity'].forEach((suffix) => {
        const control = document.getElementById(`${prefix}-${suffix}`);
        control?.addEventListener('input', update);
        control?.addEventListener('change', update);
    });
    update();
};

IndexTTSApp.prototype.saveTimelineSelectedTextOverlay = async function({ controlPrefix = 'timeline-selected-text-overlay' } = {}) {
    ensureTimelineState(this);
    const track = this.findTimelineTrack?.(this.timelineState.selectedTimelineTrackId);
    const segment = this.findTimelineSegment?.(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
    const projectId = String(this.timelineState.currentTimelineProjectId || '').trim();
    if (!track || !segment || !projectId) return;
    const mediaKind = getTimelineSegmentMediaKind(track, segment);
    if (!['title', 'caption'].includes(mediaKind)) return;
    const values = this.readTimelineTextOverlayControls(controlPrefix, segment);
    if (!values.text) {
        this.showNotification?.(`${mediaKind === 'title' ? 'Title' : 'Caption'} needs text`, 'Enter the words that should appear in the film.', 'warning');
        return;
    }
    const historyEntry = this.captureTimelineHistory?.(`Edit ${mediaKind}`);
    try {
        await this.apiRequest(`/timeline/${projectId}/tracks/${track.track_id}/segments/${segment.segment_id}`, {
            method: 'PUT',
            body: JSON.stringify({ start_time: values.start_time, duration: values.duration }),
        });
        await this.apiRequest(`/timeline/${projectId}/tracks/${track.track_id}/segments/${segment.segment_id}/properties`, {
            method: 'PUT',
            body: JSON.stringify(values),
        });
        await this.loadTimelineProject?.(projectId);
        this.timelineState.selectedTimelineTrackId = track.track_id;
        this.timelineState.selectedTimelineSegmentId = segment.segment_id;
        this.timelineState.timelineExportDirty = true;
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        this.showNotification?.(`${mediaKind === 'title' ? 'Title' : 'Caption'} updated`, 'Text, timing, and film styling were saved.', 'success');
    } catch (error) {
        this.removeTimelineHistoryEntry?.(historyEntry);
        this.showNotification?.('Could not save text overlay', error.message || 'The text overlay was not saved.', 'error');
    }
};

IndexTTSApp.prototype.renderTimelineSelectedTextOverlayPanel = function(panel, track, segment) {
    const mediaKind = getTimelineSegmentMediaKind(track, segment);
    const label = mediaKind === 'title' ? 'Title' : 'Caption';
    const controlPrefix = 'timeline-selected-text-overlay';
    panel.innerHTML = `
        <div class="timeline-selected-card timeline-selected-text-overlay-card">
            <div class="timeline-selected-copy">
                <div class="timeline-selected-title">Selected ${label.toLowerCase()}</div>
                <div class="timeline-selected-meta">${escapeTimelineHtml(track.track_name || `${label}s`)} &bull; ${formatTimelineSeconds(segment.start_time)}s start &bull; ${formatTimelineSeconds(segment.duration)}s duration</div>
            </div>
            ${this.buildTimelineTextOverlayEditorMarkup?.(track, segment, controlPrefix) || ''}
            <div class="script-canvas-selected-line-actions">
                <button type="button" class="btn btn-primary" id="timeline-save-selected-text-overlay-btn"><i class="fas fa-floppy-disk"></i> Save ${label}</button>
                <button type="button" class="btn btn-secondary" data-timeline-command="duplicate"><i class="fas fa-clone"></i> Duplicate ${label}</button>
                <button type="button" class="btn btn-secondary" id="timeline-delete-selected-text-overlay-btn"><i class="fas fa-trash"></i> Delete ${label}</button>
            </div>
        </div>
    `;
    this.bindTimelineTextOverlayEditingControls?.(controlPrefix, segment);
    document.getElementById('timeline-save-selected-text-overlay-btn')?.addEventListener('click', () => this.saveTimelineSelectedTextOverlay?.({ controlPrefix }));
    document.getElementById('timeline-delete-selected-text-overlay-btn')?.addEventListener('click', () => this.deleteSelectedTimelineSegment?.());
};

IndexTTSApp.prototype.createTimelineCaptionsFromDialogue = async function() {
    ensureTimelineState(this);
    const projectId = String(this.timelineState.currentTimelineProjectId || this.timelineState.currentTimelineProject?.project_id || '').trim();
    if (!projectId) {
        this.showNotification?.('Load a timeline first', 'Open or place a project before building captions.', 'warning');
        return;
    }
    const historyEntry = this.captureTimelineHistory?.('Build captions from dialogue');
    try {
        this.showOperationStatus?.('timeline-build-captions', 'Building captions', 'Matching captions to the active dialogue timing.', { progress: 35 });
        const response = await this.apiRequest(`/timeline/${projectId}/captions/from-dialogue`, {
            method: 'POST',
            body: JSON.stringify({ replace_generated: true }),
        });
        await this.loadTimelineProject?.(projectId);
        const captionTrackId = response.caption_track_id || response.details?.caption_track_id || '';
        const generatedCaptionCount = response.caption_count || response.generated_caption_count || response.details?.generated_caption_count || 0;
        const captionTrack = (this.timelineState.currentTimelineProject?.tracks || []).find((track) => (
            String(track.track_id || '') === String(captionTrackId)
            || String(track.track_type || '').toLowerCase() === 'caption'
        ));
        if (captionTrack) {
            this.timelineState.selectedTimelineTrackId = captionTrack.track_id;
            this.timelineState.selectedTimelineSegmentId = captionTrack.segments?.[0]?.segment_id || null;
        }
        this.timelineState.timelineExportDirty = true;
        this.renderTimelineProject?.();
        this.renderScriptCanvasTimelineSummary?.();
        const message = response.message || `${generatedCaptionCount} captions follow the active dialogue.`;
        if (this.finishOperationStatus) {
            this.finishOperationStatus('timeline-build-captions', 'Captions ready', message, { progress: 100 });
        } else {
            this.showNotification?.('Captions ready', message, 'success');
        }
    } catch (error) {
        this.removeTimelineHistoryEntry?.(historyEntry);
        if (this.finishOperationStatus) {
            this.finishOperationStatus('timeline-build-captions', 'Caption build failed', error.message || 'Could not create captions.', { type: 'error', durationMs: 7000 });
        } else {
            this.showNotification?.('Caption build failed', error.message || 'Could not create captions.', 'error');
        }
    }
};
