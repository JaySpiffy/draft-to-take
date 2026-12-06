// Global and project pronunciation aliases used only for speech generation.
const escapePronunciationHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

const createPronunciationId = () => {
    if (globalThis.crypto?.randomUUID) {
        return globalThis.crypto.randomUUID();
    }
    return `pronunciation-${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

const isPronunciationWordCharacter = (value) => Boolean(value) && /[\p{L}\p{N}_]/u.test(value);

IndexTTSApp.prototype.normalizePronunciationEntry = function(entry = {}, scope = 'project') {
    return {
        id: String(entry.id || '').trim() || createPronunciationId(),
        source: String(entry.source || '').replace(/\s+/g, ' ').trim(),
        replacement: String(entry.replacement || '').replace(/\s+/g, ' ').trim(),
        case_sensitive: Boolean(entry.case_sensitive),
        whole_word: entry.whole_word !== false,
        enabled: entry.enabled !== false,
        scope: scope === 'global' ? 'global' : 'project',
    };
};

IndexTTSApp.prototype.normalizePronunciationEntries = function(entries = [], scope = 'project') {
    return (Array.isArray(entries) ? entries : [])
        .map((entry) => this.normalizePronunciationEntry(entry, scope))
        .filter((entry) => entry.source && entry.replacement);
};

IndexTTSApp.prototype.getProjectPronunciationEntriesForSave = function() {
    return this.normalizePronunciationEntries?.(
        this.pronunciationState?.projectEntries || [],
        'project',
    ) || [];
};

IndexTTSApp.prototype.getMergedPronunciationEntries = function() {
    const globalEntries = this.normalizePronunciationEntries?.(
        this.pronunciationState?.globalEntries || [],
        'global',
    ) || [];
    const projectEntries = this.getProjectPronunciationEntriesForSave?.() || [];
    const projectKeys = new Set(projectEntries.map((entry) => entry.source.toLocaleLowerCase()));
    return [
        ...globalEntries.filter((entry) => !projectKeys.has(entry.source.toLocaleLowerCase())),
        ...projectEntries,
    ]
        .filter((entry) => entry.enabled)
        .sort((left, right) => (
            right.source.length - left.source.length
            || left.source.localeCompare(right.source)
        ));
};

IndexTTSApp.prototype.pronunciationRuleMatchesAt = function(text, index, entry) {
    const source = String(entry?.source || '');
    const candidate = text.slice(index, index + source.length);
    if (!source || candidate.length !== source.length) return false;
    if (entry.case_sensitive ? candidate !== source : candidate.toLocaleLowerCase() !== source.toLocaleLowerCase()) {
        return false;
    }
    if (!entry.whole_word) return true;
    const before = index > 0 ? text[index - 1] : '';
    const after = index + source.length < text.length ? text[index + source.length] : '';
    return !isPronunciationWordCharacter(before) && !isPronunciationWordCharacter(after);
};

IndexTTSApp.prototype.getPronunciationMatchesForText = function(text = '') {
    const visibleText = String(text || '');
    if (!visibleText) return [];
    const rules = this.getMergedPronunciationEntries?.() || [];
    const matchCounts = new Map();
    let index = 0;
    while (index < visibleText.length) {
        const matched = rules.find((entry) => this.pronunciationRuleMatchesAt(visibleText, index, entry));
        if (!matched) {
            index += 1;
            continue;
        }
        matchCounts.set(matched.id, (matchCounts.get(matched.id) || 0) + 1);
        index += matched.source.length;
    }
    return rules
        .filter((entry) => matchCounts.has(entry.id))
        .map((entry) => ({ ...entry, count: matchCounts.get(entry.id) }));
};

IndexTTSApp.prototype.loadGlobalPronunciationEntries = async function({ notify = false } = {}) {
    if (!this.pronunciationState || this.pronunciationState.loading) return;
    this.pronunciationState.loading = true;
    this.renderPronunciationDictionary?.();
    try {
        const entries = await this.getGlobalPronunciationsRequest();
        this.pronunciationState.globalEntries = this.normalizePronunciationEntries(entries, 'global');
        if (notify) {
            this.showNotification('Pronunciation Dictionary', 'Global pronunciation rules refreshed.', 'success');
        }
    } catch (error) {
        console.error('Failed to load global pronunciation rules:', error);
        if (notify) {
            this.showNotification('Error', error.message || 'Could not load pronunciation rules.', 'error');
        }
    } finally {
        this.pronunciationState.loading = false;
        this.renderPronunciationDictionary?.();
        this.renderScriptCanvasLinePreview?.();
    }
};

IndexTTSApp.prototype.syncProjectPronunciationsToTimeline = async function(entries = []) {
    const projectId = this.timelineState?.currentTimelineProjectId;
    if (!projectId) return;
    const details = await this.updateTimelinePronunciationsRequest(projectId, entries);
    if (this.timelineState.currentTimelineProject) {
        this.timelineState.currentTimelineProject.pronunciation_entries = details.entries || entries;
    }
};

IndexTTSApp.prototype.replaceProjectPronunciationEntries = async function(entries = []) {
    const previous = this.pronunciationState.projectEntries;
    const normalized = this.normalizePronunciationEntries(entries, 'project');
    this.pronunciationState.projectEntries = normalized;
    try {
        await this.syncProjectPronunciationsToTimeline(normalized);
    } catch (error) {
        this.pronunciationState.projectEntries = previous;
        throw error;
    }
    this.scheduleDraftSessionPersist?.(0);
    this.renderPronunciationDictionary?.();
    this.renderScriptCanvasLinePreview?.();
};

IndexTTSApp.prototype.clearPronunciationForm = function({ render = true } = {}) {
    if (!this.pronunciationState) return;
    this.pronunciationState.editingEntryId = '';
    const sourceInput = document.getElementById('pronunciation-source');
    const replacementInput = document.getElementById('pronunciation-replacement');
    const caseInput = document.getElementById('pronunciation-case-sensitive');
    const wholeWordInput = document.getElementById('pronunciation-whole-word');
    if (sourceInput) sourceInput.value = '';
    if (replacementInput) replacementInput.value = '';
    if (caseInput) caseInput.checked = false;
    if (wholeWordInput) wholeWordInput.checked = true;
    if (render) this.renderPronunciationDictionary?.();
};

IndexTTSApp.prototype.editPronunciationEntry = function(entryId) {
    const scope = this.pronunciationState.selectedScope;
    const entries = scope === 'global'
        ? this.pronunciationState.globalEntries
        : this.pronunciationState.projectEntries;
    const entry = entries.find((item) => item.id === entryId);
    if (!entry) return;
    this.pronunciationState.editingEntryId = entry.id;
    document.getElementById('pronunciation-source').value = entry.source;
    document.getElementById('pronunciation-replacement').value = entry.replacement;
    document.getElementById('pronunciation-case-sensitive').checked = entry.case_sensitive;
    document.getElementById('pronunciation-whole-word').checked = entry.whole_word;
    this.renderPronunciationDictionary?.();
    document.getElementById('pronunciation-source')?.focus();
};

IndexTTSApp.prototype.savePronunciationEntry = async function() {
    if (!this.pronunciationState || this.pronunciationState.saving) return;
    const scope = this.pronunciationState.selectedScope;
    const source = document.getElementById('pronunciation-source')?.value || '';
    const replacement = document.getElementById('pronunciation-replacement')?.value || '';
    const currentEntries = scope === 'global'
        ? this.pronunciationState.globalEntries
        : this.pronunciationState.projectEntries;
    const editingId = this.pronunciationState.editingEntryId;
    const existing = currentEntries.find((entry) => entry.id === editingId);
    const entry = this.normalizePronunciationEntry({
        ...existing,
        id: existing?.id || createPronunciationId(),
        source,
        replacement,
        case_sensitive: document.getElementById('pronunciation-case-sensitive')?.checked,
        whole_word: document.getElementById('pronunciation-whole-word')?.checked !== false,
        enabled: existing?.enabled !== false,
    }, scope);
    if (!entry.source || !entry.replacement) {
        this.showNotification('Pronunciation Dictionary', 'Enter both the written word and how it should be spoken.', 'warning');
        return;
    }
    const duplicate = currentEntries.find((item) => (
        item.id !== entry.id
        && item.source.toLocaleLowerCase() === entry.source.toLocaleLowerCase()
    ));
    if (duplicate) {
        this.showNotification('Pronunciation Dictionary', `A ${scope} rule for "${entry.source}" already exists.`, 'warning');
        return;
    }

    const nextEntries = existing
        ? currentEntries.map((item) => item.id === entry.id ? entry : item)
        : [...currentEntries, entry];
    this.pronunciationState.saving = true;
    this.renderPronunciationDictionary?.();
    try {
        if (scope === 'global') {
            const saved = await this.updateGlobalPronunciationsRequest(nextEntries);
            this.pronunciationState.globalEntries = this.normalizePronunciationEntries(saved, 'global');
        } else {
            await this.replaceProjectPronunciationEntries(nextEntries);
        }
        this.clearPronunciationForm({ render: false });
        this.showNotification('Pronunciation Dictionary', `${existing ? 'Updated' : 'Added'} ${scope} pronunciation rule.`, 'success');
    } catch (error) {
        console.error('Failed to save pronunciation rule:', error);
        this.showNotification('Error', error.message || 'Could not save pronunciation rule.', 'error');
    } finally {
        this.pronunciationState.saving = false;
        this.renderPronunciationDictionary?.();
        this.renderScriptCanvasLinePreview?.();
    }
};

IndexTTSApp.prototype.updatePronunciationEntryState = async function(entryId, action) {
    const scope = this.pronunciationState.selectedScope;
    const currentEntries = scope === 'global'
        ? this.pronunciationState.globalEntries
        : this.pronunciationState.projectEntries;
    const target = currentEntries.find((entry) => entry.id === entryId);
    if (!target) return;
    const nextEntries = action === 'delete'
        ? currentEntries.filter((entry) => entry.id !== entryId)
        : currentEntries.map((entry) => entry.id === entryId ? { ...entry, enabled: !entry.enabled } : entry);
    try {
        if (scope === 'global') {
            const saved = await this.updateGlobalPronunciationsRequest(nextEntries);
            this.pronunciationState.globalEntries = this.normalizePronunciationEntries(saved, 'global');
        } else {
            await this.replaceProjectPronunciationEntries(nextEntries);
        }
        if (this.pronunciationState.editingEntryId === entryId) {
            this.clearPronunciationForm({ render: false });
        }
        this.showNotification(
            'Pronunciation Dictionary',
            action === 'delete' ? 'Pronunciation rule removed.' : `Pronunciation rule ${target.enabled ? 'disabled' : 'enabled'}.`,
            'success',
        );
    } catch (error) {
        console.error('Failed to update pronunciation rule:', error);
        this.showNotification('Error', error.message || 'Could not update pronunciation rule.', 'error');
    } finally {
        this.renderPronunciationDictionary?.();
        this.renderScriptCanvasLinePreview?.();
    }
};

IndexTTSApp.prototype.previewPronunciations = async function() {
    const text = document.getElementById('pronunciation-preview-text')?.value?.trim() || '';
    if (!text) {
        this.showNotification('Pronunciation Preview', 'Enter a line to preview.', 'warning');
        return;
    }
    try {
        this.pronunciationState.previewResult = await this.previewPronunciationsRequest(
            text,
            this.getProjectPronunciationEntriesForSave(),
        );
        this.renderPronunciationDictionary?.();
    } catch (error) {
        console.error('Failed to preview pronunciation rules:', error);
        this.showNotification('Error', error.message || 'Could not preview pronunciation rules.', 'error');
    }
};

IndexTTSApp.prototype.renderPronunciationDictionary = function() {
    if (!this.pronunciationState) return;
    const scopeSelect = document.getElementById('pronunciation-scope');
    const list = document.getElementById('pronunciation-rule-list');
    const status = document.getElementById('pronunciation-status');
    const saveButton = document.getElementById('pronunciation-save-btn');
    const clearButton = document.getElementById('pronunciation-clear-btn');
    const previewOutput = document.getElementById('pronunciation-preview-output');
    if (scopeSelect) scopeSelect.value = this.pronunciationState.selectedScope;
    if (saveButton) {
        saveButton.disabled = this.pronunciationState.saving;
        saveButton.innerHTML = `<i class="fas fa-${this.pronunciationState.editingEntryId ? 'floppy-disk' : 'plus'}"></i> ${this.pronunciationState.editingEntryId ? 'Update Rule' : 'Add Rule'}`;
    }
    if (clearButton) clearButton.hidden = !this.pronunciationState.editingEntryId;
    if (status) {
        status.textContent = this.pronunciationState.loading
            ? 'Loading global pronunciation rules...'
            : `${this.pronunciationState.globalEntries.length} global and ${this.pronunciationState.projectEntries.length} project rules. Project rules override global rules with the same written word.`;
    }

    const entries = this.pronunciationState.selectedScope === 'global'
        ? this.pronunciationState.globalEntries
        : this.pronunciationState.projectEntries;
    if (list) {
        list.innerHTML = entries.length
            ? entries.map((entry) => `
                <div class="pronunciation-rule-row ${entry.enabled ? '' : 'disabled'}">
                    <div class="pronunciation-rule-copy">
                        <strong>${escapePronunciationHtml(entry.source)}</strong>
                        <span>Say as ${escapePronunciationHtml(entry.replacement)}</span>
                        <small>${entry.whole_word ? 'Whole word' : 'Inside words'}${entry.case_sensitive ? ' | Case sensitive' : ''}</small>
                    </div>
                    <div class="pronunciation-rule-actions">
                        <button type="button" class="btn btn-secondary btn-small" data-pronunciation-action="edit" data-pronunciation-id="${escapePronunciationHtml(entry.id)}">Edit</button>
                        <button type="button" class="btn btn-secondary btn-small" data-pronunciation-action="toggle" data-pronunciation-id="${escapePronunciationHtml(entry.id)}">${entry.enabled ? 'Disable' : 'Enable'}</button>
                        <button type="button" class="btn btn-secondary btn-small" data-pronunciation-action="delete" data-pronunciation-id="${escapePronunciationHtml(entry.id)}" aria-label="Delete ${escapePronunciationHtml(entry.source)} pronunciation rule"><i class="fas fa-trash"></i></button>
                    </div>
                </div>
            `).join('')
            : `<div class="pronunciation-empty-state">No ${escapePronunciationHtml(this.pronunciationState.selectedScope)} rules yet.</div>`;
    }

    if (previewOutput) {
        const result = this.pronunciationState.previewResult;
        previewOutput.hidden = !result;
        previewOutput.innerHTML = result ? `
            <div><span>Script stays</span><strong>${escapePronunciationHtml(result.visible_text || '')}</strong></div>
            <div><span>IndexTTS2 hears</span><strong>${escapePronunciationHtml(result.spoken_text || '')}</strong></div>
            <small>${(result.matches || []).length ? `${result.matches.length} rule${result.matches.length === 1 ? '' : 's'} applied.` : 'No rules matched this line.'}</small>
        ` : '';
    }
};

IndexTTSApp.prototype.setupPronunciationDictionaryEvents = function() {
    const scopeSelect = document.getElementById('pronunciation-scope');
    const saveButton = document.getElementById('pronunciation-save-btn');
    const clearButton = document.getElementById('pronunciation-clear-btn');
    const refreshButton = document.getElementById('pronunciation-refresh-btn');
    const previewButton = document.getElementById('pronunciation-preview-btn');
    const list = document.getElementById('pronunciation-rule-list');
    scopeSelect?.addEventListener('change', () => {
        this.pronunciationState.selectedScope = scopeSelect.value === 'global' ? 'global' : 'project';
        this.clearPronunciationForm({ render: true });
    });
    saveButton?.addEventListener('click', () => this.savePronunciationEntry());
    clearButton?.addEventListener('click', () => this.clearPronunciationForm());
    refreshButton?.addEventListener('click', () => this.loadGlobalPronunciationEntries({ notify: true }));
    previewButton?.addEventListener('click', () => this.previewPronunciations());
    list?.addEventListener('click', (event) => {
        const button = event.target.closest('[data-pronunciation-action]');
        if (!button) return;
        const action = button.dataset.pronunciationAction;
        const entryId = button.dataset.pronunciationId;
        if (action === 'edit') {
            this.editPronunciationEntry(entryId);
        } else {
            this.updatePronunciationEntryState(entryId, action);
        }
    });
    this.renderPronunciationDictionary();
    this.loadGlobalPronunciationEntries().catch((error) => {
        console.error('Failed to initialize pronunciation dictionary:', error);
    });
};

IndexTTSApp.prototype.toggleScriptCanvasLinePronunciation = async function(trackId, segmentId) {
    const segment = this.findTimelineSegment?.(trackId, segmentId);
    const projectId = this.timelineState?.currentTimelineProjectId;
    if (!segment || !projectId) return;
    const nextEnabled = segment.pronunciation_enabled === false;
    try {
        const response = await this.apiRequest(`/timeline/${projectId}/tracks/${trackId}/segments/${segmentId}/properties`, {
            method: 'PUT',
            body: JSON.stringify({ pronunciation_enabled: nextEnabled }),
        });
        if (response?.segment) {
            this.replaceTimelineSegmentInCurrentProject?.(trackId, segmentId, response.segment);
        } else {
            segment.pronunciation_enabled = nextEnabled;
        }
        this.renderScriptCanvasLinePreview?.();
        this.renderTimelineProject?.();
        this.showNotification(
            'Pronunciation Dictionary',
            nextEnabled
                ? 'Pronunciation rules will apply when this line is regenerated.'
                : 'Pronunciation rules are bypassed for this line. Existing audio was not changed.',
            'success',
        );
    } catch (error) {
        console.error('Failed to update line pronunciation preference:', error);
        this.showNotification('Error', error.message || 'Could not update this line.', 'error');
    }
};
