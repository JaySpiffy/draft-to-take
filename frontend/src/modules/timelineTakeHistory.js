import { ensureTimelineState, escapeTimelineHtml, safeTimelineNumber } from './timelineEditorShared.js';
import './timelinePerformanceDirection.js';

function formatTakeScore(take) {
    const rawScore = Number(take?.quality_score);
    if (!Number.isFinite(rawScore)) {
        return 'Not judged';
    }
    const percent = rawScore <= 1 ? rawScore * 100 : rawScore;
    return `${Math.round(percent)}% ${String(take.quality_verdict || 'judged')}`;
}

function takeStatusLabels(segment, take) {
    const labels = [];
    if (String(segment?.active_take_id || '') === String(take?.take_id || '')) {
        labels.push({ label: 'Active', className: 'is-active' });
    } else if (take?.rejected) {
        labels.push({ label: 'Rejected', className: 'is-rejected' });
    } else {
        labels.push({ label: 'Previous', className: 'is-previous' });
    }
    if (take?.locked) {
        labels.push({ label: 'Locked', className: 'is-locked' });
    }
    return labels;
}

function getTakeEngineMeta(take = {}) {
    const provenance = take.generation_provenance || {};
    const engineId = String(take.engine_id || provenance.engine_id || '').trim();
    const label = String(take.engine || ({
        'indextts2-dialogue': 'IndexTTS2',
        'cosyvoice3-dialogue': 'CosyVoice3',
    }[engineId]) || engineId || 'Dialogue engine');
    const model = String(take.model_id || provenance.model_id || 'Model not recorded');
    const rawElapsed = take.generation_time_seconds;
    const elapsed = rawElapsed === null || rawElapsed === undefined || rawElapsed === ''
        ? Number.NaN
        : Number(rawElapsed);
    return {
        engineId,
        label,
        model,
        elapsed: Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : null,
        provenance,
    };
}

function formatTakeGenerationTime(take = {}) {
    const elapsed = getTakeEngineMeta(take).elapsed;
    return elapsed === null ? 'Generation time not recorded' : `${elapsed.toFixed(elapsed >= 10 ? 1 : 2)}s generation`;
}

function formatTakeProvenanceSummary(take = {}) {
    const meta = getTakeEngineMeta(take);
    return [meta.model, formatTakeGenerationTime(take), meta.engineId || 'legacy provenance'].join(' | ');
}

IndexTTSApp.prototype.getTimelineSegmentTakes = function(segment) {
    if (Array.isArray(segment?.takes) && segment.takes.length) {
        return segment.takes;
    }
    if (!segment?.audio_filename) {
        return [];
    }
    return [{
        take_id: `legacy-${segment.segment_id || segment.audio_filename}`,
        audio_filename: segment.audio_filename,
        created_at: 'Legacy take',
        duration: safeTimelineNumber(segment.duration, 0),
        voice_filename: segment.speaker_filename || '',
        visible_text: segment.text || '',
        spoken_text: segment.spoken_text || segment.text || '',
        seed: segment.seed ?? null,
        locked: Boolean(segment.locked),
        rejected: false,
        quality_score: segment.quality_score ?? null,
        quality_verdict: segment.quality_verdict || null,
    }];
};

IndexTTSApp.prototype.getTimelineActiveTake = function(segment) {
    const takes = this.getTimelineSegmentTakes(segment);
    return takes.find((take) => String(take.take_id) === String(segment?.active_take_id || ''))
        || takes.find((take) => String(take.audio_filename) === String(segment?.audio_filename || ''))
        || null;
};

IndexTTSApp.prototype.getTimelineTakeComparisonPair = function(segment) {
    ensureTimelineState(this);
    const takes = this.getTimelineSegmentTakes(segment);
    const active = this.getTimelineActiveTake(segment);
    const segmentId = String(segment?.segment_id || '');
    const savedTakeId = String(this.timelineState.timelineTakeComparisonSelections?.[segmentId] || '');
    const candidates = takes.filter((take) => take.take_id !== active?.take_id);
    const selected = candidates.find((take) => String(take.take_id) === savedTakeId)
        || [...candidates].reverse().find((take) => !take.rejected)
        || [...candidates].reverse()[0]
        || null;
    if (segmentId && selected) {
        this.timelineState.timelineTakeComparisonSelections[segmentId] = selected.take_id;
    }
    return { active, selected, candidates };
};

IndexTTSApp.prototype.buildTimelineTakeHistoryMarkup = function(track, segment) {
    const takes = this.getTimelineSegmentTakes(segment);
    const pair = this.getTimelineTakeComparisonPair(segment);
    const comparisonState = this.timelineState?.timelineEngineComparisonState;
    const isComparingThisSegment = comparisonState?.segmentId === segment?.segment_id;
    const comparisonStep = String(comparisonState?.step || '');
    const compareButtonLabel = isComparingThisSegment
        ? comparisonStep === 'cosyvoice3'
            ? 'Generating CosyVoice3...'
            : comparisonStep === 'finalizing'
                ? 'Preparing comparison...'
                : 'Generating IndexTTS2...'
        : 'Compare Engines';
    const comparisonActionMarkup = `
        <button
            type="button"
            class="btn btn-primary btn-small timeline-engine-compare-btn"
            data-timeline-take-action="engine-compare"
            ${comparisonState ? 'disabled' : ''}
            title="Generate this line once with IndexTTS2 and once with CosyVoice3 using one shared seed"
        >
            <i class="fas ${isComparingThisSegment ? 'fa-spinner fa-spin' : 'fa-code-compare'}"></i>
            ${escapeTimelineHtml(compareButtonLabel)}
        </button>
    `;
    const selectedOptions = pair.candidates.map((take) => {
        const takeNumber = takes.findIndex((candidate) => candidate.take_id === take.take_id) + 1;
        const engine = getTakeEngineMeta(take);
        return `<option value="${escapeTimelineHtml(take.take_id)}" ${take.take_id === pair.selected?.take_id ? 'selected' : ''}>Take ${takeNumber} - ${escapeTimelineHtml(engine.label)}${take.rejected ? ' - Rejected' : ''}</option>`;
    }).join('');
    const comparisonMarkup = pair.active && pair.selected ? `
        <div class="timeline-take-comparison" aria-label="A and B take comparison">
            <div class="timeline-take-compare-choice">
                <span class="timeline-take-compare-letter">A</span>
                <div>
                    <span>Active take</span>
                    <strong>${escapeTimelineHtml(getTakeEngineMeta(pair.active).label)}</strong>
                    <small title="${escapeTimelineHtml(formatTakeProvenanceSummary(pair.active))}">${escapeTimelineHtml(formatTakeProvenanceSummary(pair.active))}</small>
                </div>
                <button type="button" class="btn btn-secondary btn-small" data-timeline-take-action="play" data-take-id="${escapeTimelineHtml(pair.active.take_id)}">
                    <i class="fas fa-play"></i> Play A
                </button>
            </div>
            <div class="timeline-take-compare-choice">
                <span class="timeline-take-compare-letter">B</span>
                <label>
                    <span>Compare with</span>
                    <select data-timeline-take-compare-select>${selectedOptions}</select>
                </label>
                <div class="timeline-take-compare-engine">
                    <strong>${escapeTimelineHtml(getTakeEngineMeta(pair.selected).label)}</strong>
                    <small title="${escapeTimelineHtml(formatTakeProvenanceSummary(pair.selected))}">${escapeTimelineHtml(formatTakeProvenanceSummary(pair.selected))}</small>
                </div>
                <button type="button" class="btn btn-secondary btn-small" data-timeline-take-action="play" data-take-id="${escapeTimelineHtml(pair.selected.take_id)}">
                    <i class="fas fa-play"></i> Play B
                </button>
                ${pair.selected.rejected ? '' : `
                    <button type="button" class="btn btn-primary btn-small" data-timeline-take-action="activate" data-take-id="${escapeTimelineHtml(pair.selected.take_id)}">
                        <i class="fas fa-check"></i> Use B
                    </button>
                `}
            </div>
        </div>
    ` : `
        <div class="timeline-take-comparison-empty">
            <i class="fas fa-code-compare"></i>
            <span>${takes.length ? 'Generate another take, or run Compare Engines, to audition A and B without losing either WAV.' : 'Run Compare Engines to create matched IndexTTS2 and CosyVoice3 takes for this line.'}</span>
        </div>
    `;

    const rows = [...takes].reverse().map((take) => {
        const takeNumber = takes.findIndex((candidate) => candidate.take_id === take.take_id) + 1;
        const isActive = take.take_id === pair.active?.take_id;
        const textChanged = String(take.visible_text || '') !== String(segment.text || '');
        const voiceChanged = String(take.voice_filename || '') !== String(segment.speaker_filename || track?.speaker_filename || '');
        const hasUsableReplacement = takes.some((candidate) => (
            candidate.take_id !== take.take_id && !candidate.rejected
        ));
        const deleteDisabled = Boolean(take.locked || takes.length <= 1 || (isActive && !hasUsableReplacement));
        const deleteTitle = take.locked
            ? 'Unlock this take before deleting it'
            : takes.length <= 1
            ? 'The only saved take cannot be deleted'
            : isActive && !hasUsableReplacement
            ? 'Restore another take before deleting the only usable take'
            : 'Permanently delete this saved take and its generated audio';
        const statusMarkup = takeStatusLabels(segment, take).map((status) => (
            `<span class="timeline-take-status ${status.className}">${escapeTimelineHtml(status.label)}</span>`
        )).join('');
        const engine = getTakeEngineMeta(take);
        const directionSummary = this.formatTimelineTakePerformanceDirection?.(take) || '';
        return `
            <li class="timeline-take-row ${isActive ? 'is-active' : ''} ${take.rejected ? 'is-rejected' : ''}">
                <div class="timeline-take-row-main">
                    <div class="timeline-take-row-title">
                        <strong>Take ${takeNumber}</strong>
                        ${statusMarkup}
                        ${textChanged ? '<span class="timeline-take-status is-context-warning">Earlier script</span>' : ''}
                        ${voiceChanged ? '<span class="timeline-take-status is-context-warning">Earlier voice</span>' : ''}
                    </div>
                    <div class="timeline-take-row-meta">
                        <span>${escapeTimelineHtml(take.created_at || 'Time unavailable')}</span>
                        <span>${safeTimelineNumber(take.duration, 0).toFixed(2)}s</span>
                        <span>Seed ${take.seed ?? 'unrecorded'}</span>
                        <span>${escapeTimelineHtml(engine.label)}</span>
                        <span title="${escapeTimelineHtml(engine.model)}">${escapeTimelineHtml(engine.model)}</span>
                        <span>${escapeTimelineHtml(formatTakeGenerationTime(take))}</span>
                        <span>${escapeTimelineHtml(formatTakeScore(take))}</span>
                    </div>
                    ${directionSummary ? `<div class="timeline-take-direction">${escapeTimelineHtml(directionSummary)}</div>` : ''}
                    <div class="timeline-take-row-file" title="${escapeTimelineHtml(take.audio_filename)}">${escapeTimelineHtml(take.audio_filename)}</div>
                </div>
                <div class="timeline-take-row-actions">
                    <button type="button" class="btn btn-secondary btn-small" data-timeline-take-action="play" data-take-id="${escapeTimelineHtml(take.take_id)}">
                        <i class="fas fa-play"></i> Play
                    </button>
                    ${!isActive && !take.rejected ? `
                        <button type="button" class="btn btn-secondary btn-small" data-timeline-take-action="compare" data-take-id="${escapeTimelineHtml(take.take_id)}">
                            <i class="fas fa-code-compare"></i> Compare as B
                        </button>
                        <button type="button" class="btn btn-secondary btn-small" data-timeline-take-action="activate" data-take-id="${escapeTimelineHtml(take.take_id)}">
                            <i class="fas fa-check"></i> Use
                        </button>
                    ` : ''}
                    <button type="button" class="btn btn-secondary btn-small" data-timeline-take-action="lock" data-take-id="${escapeTimelineHtml(take.take_id)}">
                        <i class="fas ${take.locked ? 'fa-lock-open' : 'fa-lock'}"></i> ${take.locked ? 'Unlock' : 'Lock'}
                    </button>
                    <button type="button" class="btn btn-secondary btn-small" data-timeline-take-action="reject" data-take-id="${escapeTimelineHtml(take.take_id)}" ${take.locked ? 'disabled title="Unlock this take before rejecting it"' : ''}>
                        <i class="fas ${take.rejected ? 'fa-rotate-left' : 'fa-ban'}"></i> ${take.rejected ? 'Restore' : 'Reject'}
                    </button>
                    <button type="button" class="btn btn-secondary btn-small timeline-take-delete-btn" data-timeline-take-action="delete" data-take-id="${escapeTimelineHtml(take.take_id)}" ${deleteDisabled ? 'disabled' : ''} title="${escapeTimelineHtml(deleteTitle)}">
                        <i class="fas fa-trash"></i> Delete
                    </button>
                </div>
            </li>
        `;
    }).join('');

    return `
        <section class="timeline-take-history" aria-label="Durable take history">
            <div class="timeline-take-history-header">
                <div>
                    <span class="script-canvas-selected-line-label">Take history</span>
                    <strong>${takes.length} saved take${takes.length === 1 ? '' : 's'}</strong>
                </div>
                <div class="timeline-take-history-header-actions">
                    <small>Switching takes never regenerates audio.</small>
                    ${comparisonActionMarkup}
                </div>
            </div>
            ${comparisonMarkup}
            ${rows ? `<ul class="timeline-take-list">${rows}</ul>` : ''}
        </section>
    `;
};

IndexTTSApp.prototype.playTimelineTake = async function(trackId, segmentId, takeId) {
    ensureTimelineState(this);
    const track = this.findTimelineTrack?.(trackId);
    const segment = this.findTimelineSegment?.(trackId, segmentId);
    const take = this.getTimelineSegmentTakes(segment).find((candidate) => String(candidate.take_id) === String(takeId));
    if (!this.timelineState.currentTimelineProjectId || !track || !segment || !take?.audio_filename) {
        this.showNotification?.('Warning', 'That saved take is not available.', 'warning');
        return;
    }
    try {
        const modal = document.getElementById('audio-player-modal');
        const mediaPlayer = await this.initializeCustomMediaPlayer();
        const audioUrl = `${this.apiBaseUrl}/timeline/${this.timelineState.currentTimelineProjectId}/assets/audio/${encodeURIComponent(take.audio_filename)}?v=${Date.now()}`;
        await mediaPlayer.loadLine({
            line_number: 0,
            speaker: track.track_name || take.voice_filename || '',
            text: take.visible_text || segment.text || '',
            versions: [{
                version: 0,
                audio_url: audioUrl,
                audio_filename: take.audio_filename,
                quality_score: take.quality_score ?? 0,
                duration: take.duration || segment.duration,
                file_size: 0,
            }],
        }, { autoplay: true });
        modal?.classList.add('show');
    } catch (error) {
        console.error('Failed to play saved take:', error);
        this.showNotification?.('Error', 'Failed to play that saved take.', 'error');
    }
};

IndexTTSApp.prototype.updateTimelineTakeState = async function(trackId, segmentId, takeId, action, body = null, options = {}) {
    ensureTimelineState(this);
    const projectId = this.timelineState.currentTimelineProjectId;
    if (!projectId || !trackId || !segmentId || !takeId) {
        return null;
    }
    const response = await this.apiRequest(`/timeline/${projectId}/tracks/${trackId}/segments/${segmentId}/takes/${takeId}/${action}`, {
        method: 'PUT',
        ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (response?.segment) {
        this.replaceTimelineSegmentInCurrentProject?.(trackId, segmentId, response.segment);
    }
    if (options.markExportDirty !== false) {
        this.timelineState.timelineExportDirty = true;
    }
    if (options.clearWaveforms) {
        this.timelineState.timelineWaveformCache = {};
    }
    this.renderTimelineProject?.();
    this.renderScriptCanvasLinePreview?.();
    this.renderScriptCanvasTimelineSummary?.();
    return response?.segment || null;
};

IndexTTSApp.prototype.activateTimelineTake = async function(trackId, segmentId, takeId) {
    try {
        await this.updateTimelineTakeState(trackId, segmentId, takeId, 'activate', null, { clearWaveforms: true });
        this.showNotification?.('Success', 'Active take changed. No audio was regenerated.', 'success');
    } catch (error) {
        this.showNotification?.('Error', error.message || 'Failed to activate take.', 'error');
    }
};

IndexTTSApp.prototype.setTimelineTakeRejected = async function(trackId, segmentId, takeId) {
    const segment = this.findTimelineSegment?.(trackId, segmentId);
    const take = this.getTimelineSegmentTakes(segment).find((candidate) => candidate.take_id === takeId);
    if (!take) return;
    try {
        await this.updateTimelineTakeState(
            trackId,
            segmentId,
            takeId,
            'rejected',
            { rejected: !take.rejected },
            { clearWaveforms: String(segment.active_take_id || '') === String(takeId) },
        );
        this.showNotification?.('Success', take.rejected ? 'Take restored.' : 'Take rejected. The WAV was kept.', 'success');
    } catch (error) {
        this.showNotification?.('Error', error.message || 'Failed to update take.', 'error');
    }
};

IndexTTSApp.prototype.setTimelineTakeLocked = async function(trackId, segmentId, takeId) {
    const segment = this.findTimelineSegment?.(trackId, segmentId);
    const take = this.getTimelineSegmentTakes(segment).find((candidate) => candidate.take_id === takeId);
    if (!take) return;
    try {
        await this.updateTimelineTakeState(
            trackId,
            segmentId,
            takeId,
            'locked',
            { locked: !take.locked },
            { markExportDirty: false },
        );
        this.showNotification?.('Success', take.locked ? 'Take unlocked.' : 'Take locked.', 'success');
    } catch (error) {
        this.showNotification?.('Error', error.message || 'Failed to update take lock.', 'error');
    }
};

IndexTTSApp.prototype.persistTimelineTakeQuality = async function(trackId, segmentId, report) {
    const segment = this.findTimelineSegment?.(trackId, segmentId);
    const take = this.getTimelineActiveTake?.(segment);
    if (!take?.take_id || !report || String(report.filename || '') !== String(take.audio_filename || '')) {
        return null;
    }
    return this.updateTimelineTakeState(trackId, segmentId, take.take_id, 'quality', {
        audio_filename: take.audio_filename,
        quality_report: report.judge_report || report,
        quality_score: report.quality_score ?? report.judge_report?.scores?.overall ?? report.scores?.overall ?? null,
        quality_verdict: report.quality_verdict || report.judge_report?.verdict || report.verdict || null,
        quality_recommendations: report.quality_recommendations || report.judge_report?.recommendations || report.recommendations || [],
        retry_recommended: report.retry_recommended ?? report.judge_report?.retry_recommended ?? null,
    }, { markExportDirty: false });
};

IndexTTSApp.prototype.deleteTimelineTake = async function(trackId, segmentId, takeId) {
    const segment = this.findTimelineSegment?.(trackId, segmentId);
    const takes = this.getTimelineSegmentTakes(segment);
    const take = takes.find((candidate) => String(candidate.take_id) === String(takeId));
    if (!take) return;
    const takeNumber = takes.findIndex((candidate) => candidate.take_id === take.take_id) + 1;
    const confirmed = typeof window === 'undefined' || window.confirm(
        `Permanently delete Take ${takeNumber}?\n\nThis removes the saved take and its generated audio. Reject is the reversible option. This cannot be undone.`,
    );
    if (!confirmed) return;

    try {
        const projectId = this.timelineState.currentTimelineProjectId;
        const response = await this.apiRequest(`/timeline/${projectId}/tracks/${trackId}/segments/${segmentId}/takes/${takeId}`, {
            method: 'DELETE',
        });
        if (response?.segment) {
            this.replaceTimelineSegmentInCurrentProject?.(trackId, segmentId, response.segment);
        }
        delete this.timelineState.timelineTakeComparisonSelections?.[segmentId];
        this.resetTimelineHistoryForProject?.(projectId);
        this.timelineState.timelineExportDirty = true;
        this.timelineState.timelineWaveformCache = {};
        this.renderTimelineProject?.();
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasTimelineSummary?.();
        const fileMessage = response?.details?.deleted_audio
            ? ' The generated audio file was removed.'
            : ' The take was removed from this project.';
        this.showNotification?.(
            'Take Deleted',
            `Take ${takeNumber} was permanently deleted.${fileMessage} Timeline undo history was cleared so it cannot restore a broken audio reference.`,
            'success',
        );
    } catch (error) {
        this.showNotification?.('Delete Take Failed', error.message || 'Failed to delete the saved take.', 'error');
    }
};

IndexTTSApp.prototype.getTimelineEngineComparisonSelections = function() {
    return [
        {
            providerId: 'indextts2',
            label: 'IndexTTS2',
            selection: {
                provider_id: 'indextts2',
                model: 'IndexTeam/IndexTTS-2',
            },
        },
        {
            providerId: 'cosyvoice3',
            label: 'CosyVoice3',
            selection: {
                provider_id: 'cosyvoice3',
                model: 'FunAudioLLM/Fun-CosyVoice3-0.5B-2512',
            },
        },
    ];
};

IndexTTSApp.prototype.renderTimelineEngineComparisonPanels = function() {
    this.renderTimelineProject?.();
    this.renderScriptCanvasLinePreview?.();
    this.renderScriptCanvasTimelineSummary?.();
};

IndexTTSApp.prototype.generateTimelineEngineComparison = async function(trackId, segmentId) {
    ensureTimelineState(this);
    const projectId = this.timelineState.currentTimelineProjectId;
    const segment = this.findTimelineSegment?.(trackId, segmentId);
    const activeTake = this.getTimelineActiveTake?.(segment);
    if (!projectId || !trackId || !segmentId || !segment) {
        this.showNotification?.('Compare Engines', 'Select a dialogue line before comparing engines.', 'warning');
        return;
    }
    if (this.timelineState.timelineEngineComparisonState) {
        return;
    }
    if (activeTake?.locked || segment.locked) {
        this.showNotification?.('Unlock Take', 'Unlock the active take before generating an engine comparison.', 'warning');
        return;
    }

    const randomSeed = new Uint32Array(1);
    globalThis.crypto.getRandomValues(randomSeed);
    const seed = Number(randomSeed[0]);
    const engines = this.getTimelineEngineComparisonSelections();
    const generatedTakeIds = {};
    this.timelineState.timelineEngineComparisonState = { segmentId, step: 'indextts2', seed };
    this.renderTimelineEngineComparisonPanels();
    this.showNotification?.(
        'Engine Comparison Started',
        'Generating this line with IndexTTS2, then CosyVoice3, using one shared seed. Both WAVs will be kept.',
        'info',
    );

    try {
        for (const engine of engines) {
            this.timelineState.timelineEngineComparisonState = { segmentId, step: engine.providerId, seed };
            this.renderTimelineEngineComparisonPanels();
            const response = await this.apiRequest(
                `/timeline/${projectId}/tracks/${trackId}/segments/${segmentId}/generate`,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        dialogue_engine_selection: engine.selection,
                        seed,
                    }),
                },
            );
            if (!response?.segment) {
                throw new Error(`${engine.label} did not return an updated timeline take.`);
            }
            this.replaceTimelineSegmentInCurrentProject?.(trackId, segmentId, response.segment);
            const takeId = String(response.details?.take_id || response.segment.active_take_id || '');
            if (!takeId) {
                throw new Error(`${engine.label} did not record a durable take.`);
            }
            generatedTakeIds[engine.providerId] = takeId;
        }

        this.timelineState.timelineEngineComparisonState = { segmentId, step: 'finalizing', seed };
        this.renderTimelineEngineComparisonPanels();
        await this.updateTimelineTakeState(
            trackId,
            segmentId,
            generatedTakeIds.indextts2,
            'activate',
            null,
            { clearWaveforms: true },
        );
        this.timelineState.timelineTakeComparisonSelections[segmentId] = generatedTakeIds.cosyvoice3;
        this.timelineState.timelineExportDirty = true;
        this.timelineState.timelineWaveformCache = {};
        this.showNotification?.(
            'Engine Comparison Ready',
            `A is IndexTTS2 and B is CosyVoice3. Both used seed ${seed}; play each take, then keep the one you prefer.`,
            'success',
        );
    } catch (error) {
        console.error('Failed to generate engine comparison:', error);
        const completed = Object.keys(generatedTakeIds).length;
        this.showNotification?.(
            'Engine Comparison Stopped',
            `${error.message || 'The engine comparison could not finish.'}${completed ? ` ${completed} completed take${completed === 1 ? '' : 's'} was kept.` : ''}`,
            'error',
        );
    } finally {
        this.timelineState.timelineEngineComparisonState = null;
        this.renderTimelineEngineComparisonPanels();
    }
};

IndexTTSApp.prototype.bindTimelineTakeHistoryEvents = function(track, segment, panel = null) {
    panel = panel || document.getElementById('timeline-selected-panel');
    if (!panel || !track || !segment) return;
    const renderTakePanels = () => {
        this.renderTimelineSelectedSegmentPanel?.();
        this.renderScriptCanvasTimelineSummary?.();
    };
    const compareSelect = panel.querySelector('[data-timeline-take-compare-select]');
    compareSelect?.addEventListener('change', () => {
        this.timelineState.timelineTakeComparisonSelections[segment.segment_id] = compareSelect.value;
        renderTakePanels();
    });
    panel.querySelectorAll('[data-timeline-take-action]').forEach((button) => {
        button.addEventListener('click', () => {
            const takeId = button.dataset.takeId || '';
            const action = button.dataset.timelineTakeAction || '';
            if (action === 'engine-compare') {
                this.generateTimelineEngineComparison?.(track.track_id, segment.segment_id);
                return;
            }
            if (action === 'play') this.playTimelineTake?.(track.track_id, segment.segment_id, takeId);
            if (action === 'compare') {
                this.timelineState.timelineTakeComparisonSelections[segment.segment_id] = takeId;
                renderTakePanels();
            }
            if (action === 'activate') this.activateTimelineTake?.(track.track_id, segment.segment_id, takeId);
            if (action === 'reject') this.setTimelineTakeRejected?.(track.track_id, segment.segment_id, takeId);
            if (action === 'lock') this.setTimelineTakeLocked?.(track.track_id, segment.segment_id, takeId);
            if (action === 'delete') this.deleteTimelineTake?.(track.track_id, segment.segment_id, takeId);
        });
    });
};
