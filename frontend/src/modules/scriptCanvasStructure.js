// Script Canvas chapter, scene, and editor structure helpers.

import {
    SCRIPT_CANVAS_AUTO_DETECTED_EMOTION_WEIGHT,
    buildScriptCanvasCombinedSceneContent,
    createScriptCanvasCollectionId,
    normalizeScriptCanvasAutoDetectedEmotionWeightValue,
    normalizeScriptCanvasTimelineSyncStateValue,
} from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';

function buildDefaultScriptCanvasScene(source = {}, {
    chapterIndex = 0,
    sceneIndex = 0,
    sceneTitlePrefix = 'Scene',
    fallbackWeight = SCRIPT_CANVAS_AUTO_DETECTED_EMOTION_WEIGHT,
} = {}) {
    return {
        id: source?.id || createScriptCanvasCollectionId('script-scene'),
        title: String(source?.title || '').trim() || `${sceneTitlePrefix} ${sceneIndex + 1}`,
        content: String(source?.content || ''),
        summary: String(source?.summary || '').trim(),
        narratorSetup: String(source?.narratorSetup || source?.narrator_setup || '').trim(),
        targetLength: String(source?.targetLength || source?.target_length || '').trim(),
        sourceText: String(source?.sourceText || source?.source_text || '').trim(),
        sourceWordCount: Number(source?.sourceWordCount || source?.source_word_count || 0),
        sourcePageNumber: Number(source?.sourcePageNumber || source?.source_page_number || 0),
        bookImportId: String(source?.bookImportId || source?.book_import_id || '').trim(),
        bookImportMode: String(source?.bookImportMode || source?.book_import_mode || '').trim(),
        narratorLabel: String(source?.narratorLabel || source?.narrator_label || '').trim(),
        draftStatus: String(source?.draftStatus || source?.draft_status || '').trim(),
        autoDetectedEmotionWeight: normalizeScriptCanvasAutoDetectedEmotionWeightValue(
            source?.autoDetectedEmotionWeight,
            fallbackWeight,
        ),
        timelineProjectId: source?.timelineProjectId || null,
        detectedEmotions: source?.detectedEmotions || [],
        timelineSyncState: source?.timelineSyncState || null,
        chapterIndex,
    };
}

IndexTTSApp.prototype.getScriptCanvasChapterPreviewText = function(content) {
    const firstNonEmptyLine = String(content || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean);

    if (!firstNonEmptyLine) {
        return 'Blank section';
    }

    return firstNonEmptyLine.length > 40
        ? `${firstNonEmptyLine.slice(0, 37)}...`
        : firstNonEmptyLine;
};

IndexTTSApp.prototype.getScriptCanvasScenePreviewText = function(scene = {}) {
    const preview = this.getScriptCanvasChapterPreviewText(scene?.content || scene?.sourceText || '');
    if (scene?.sourceText && !String(scene?.content || '').trim()) {
        const words = Number(scene.sourceWordCount || 0);
        return `${preview}${words ? ` (${words} source words)` : ' (source only)'}`;
    }
    if (scene?.sourceText) {
        return `${preview} (imported page)`;
    }
    return preview;
};

IndexTTSApp.prototype.getScriptCanvasDefaultChapterTitle = function(chapterId = this.scriptCanvasState.selectedScriptCanvasChapterId) {
    const chapters = this.normalizeScriptCanvasChapters();
    const chapterIndex = chapters.findIndex((chapter) => chapter.id === chapterId);
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || {};
    return `${descriptor.chapterTitlePrefix || 'Chapter'} ${chapterIndex >= 0 ? chapterIndex + 1 : 1}`;
};

IndexTTSApp.prototype.getScriptCanvasDefaultSceneTitle = function(
    chapter = this.getSelectedScriptCanvasChapter(),
    sceneId = this.scriptCanvasState.selectedScriptCanvasSceneId,
) {
    const scenes = Array.isArray(chapter?.scenes) ? chapter.scenes : [];
    const sceneIndex = scenes.findIndex((scene) => scene.id === sceneId);
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || {};
    return `${descriptor.sceneTitlePrefix || 'Scene'} ${sceneIndex >= 0 ? sceneIndex + 1 : 1}`;
};

IndexTTSApp.prototype.normalizeScriptCanvasScenes = function(chapter = {}, chapterIndex = 0) {
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || {};
    const sceneTitlePrefix = descriptor.sceneTitlePrefix || 'Scene';
    const fallbackWeight = normalizeScriptCanvasAutoDetectedEmotionWeightValue(
        chapter?.autoDetectedEmotionWeight,
        this.getScriptCanvasAutoDetectedEmotionWeightDefault(),
    );

    const sourceScenes = Array.isArray(chapter?.scenes) && chapter.scenes.length
        ? chapter.scenes
        : [{
            id: chapter?.selectedSceneId || createScriptCanvasCollectionId('script-scene'),
            title: `${sceneTitlePrefix} 1`,
            content: chapter?.content || '',
            autoDetectedEmotionWeight: fallbackWeight,
            timelineProjectId: chapter?.timelineProjectId || null,
            detectedEmotions: chapter?.detectedEmotions || [],
            timelineSyncState: chapter?.timelineSyncState || null,
        }];

    return sourceScenes.map((scene, sceneIndex) => ({
        ...buildDefaultScriptCanvasScene(scene, {
            chapterIndex,
            sceneIndex,
            sceneTitlePrefix,
            fallbackWeight,
        }),
        detectedEmotions: this.normalizeScriptCanvasDetectedEmotionEntries?.(scene?.detectedEmotions) || [],
        timelineSyncState: normalizeScriptCanvasTimelineSyncStateValue(scene?.timelineSyncState),
    }));
};

IndexTTSApp.prototype.normalizeScriptCanvasChapters = function(chapters = this.scriptCanvasState.scriptCanvasChapters) {
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || {};
    const chapterTitlePrefix = descriptor.chapterTitlePrefix || 'Chapter';
    const normalized = (Array.isArray(chapters) ? chapters : [])
        .map((chapter, index) => {
            const scenes = this.normalizeScriptCanvasScenes(chapter, index);
            const preferredSceneId = String(
                chapter?.selectedSceneId
                || (this.scriptCanvasState.selectedScriptCanvasChapterId === chapter?.id ? this.scriptCanvasState.selectedScriptCanvasSceneId : '')
                || '',
            ).trim();
            const selectedSceneId = scenes.some((scene) => scene.id === preferredSceneId)
                ? preferredSceneId
                : scenes[0]?.id || null;
            const selectedScene = scenes.find((scene) => scene.id === selectedSceneId) || scenes[0] || null;

            return {
                id: chapter?.id || `script-chapter-${Date.now()}-${index}`,
                title: String(chapter?.title || '').trim() || `${chapterTitlePrefix} ${index + 1}`,
                summary: String(chapter?.summary || '').trim(),
                scenes,
                selectedSceneId,
                content: buildScriptCanvasCombinedSceneContent(scenes),
                autoDetectedEmotionWeight: this.getScriptCanvasChapterAutoDetectedEmotionWeight
                    ? this.getScriptCanvasChapterAutoDetectedEmotionWeight({ ...chapter, scenes, selectedSceneId })
                    : normalizeScriptCanvasAutoDetectedEmotionWeightValue(
                        selectedScene?.autoDetectedEmotionWeight,
                        this.getScriptCanvasAutoDetectedEmotionWeightDefault(),
                    ),
                timelineProjectId: selectedScene?.timelineProjectId || null,
                detectedEmotions: selectedScene?.detectedEmotions || [],
                timelineSyncState: normalizeScriptCanvasTimelineSyncStateValue(selectedScene?.timelineSyncState),
            };
        });

    this.scriptCanvasState.scriptCanvasChapters = normalized;
    if (!normalized.some((chapter) => chapter.id === this.scriptCanvasState.selectedScriptCanvasChapterId)) {
        this.scriptCanvasState.selectedScriptCanvasChapterId = normalized[0]?.id || null;
    }
    const activeChapter = normalized.find((chapter) => chapter.id === this.scriptCanvasState.selectedScriptCanvasChapterId) || normalized[0] || null;
    this.scriptCanvasState.selectedScriptCanvasSceneId = activeChapter?.selectedSceneId || activeChapter?.scenes?.[0]?.id || null;

    return normalized;
};

IndexTTSApp.prototype.getSelectedScriptCanvasChapter = function() {
    const chapters = this.normalizeScriptCanvasChapters();
    if (!chapters.length) {
        return null;
    }

    return chapters.find((chapter) => chapter.id === this.scriptCanvasState.selectedScriptCanvasChapterId) || chapters[0];
};

IndexTTSApp.prototype.getSelectedScriptCanvasScene = function(chapter = this.getSelectedScriptCanvasChapter()) {
    const scenes = Array.isArray(chapter?.scenes) ? chapter.scenes : [];
    if (!scenes.length) {
        return null;
    }

    const preferredSceneId = String(
        chapter?.id === this.scriptCanvasState.selectedScriptCanvasChapterId
            ? (this.scriptCanvasState.selectedScriptCanvasSceneId || chapter?.selectedSceneId || '')
            : (chapter?.selectedSceneId || ''),
    ).trim();

    return scenes.find((scene) => scene.id === preferredSceneId)
        || scenes.find((scene) => scene.id === chapter?.selectedSceneId)
        || scenes[0]
        || null;
};

IndexTTSApp.prototype.getScriptCanvasChapterCombinedText = function(chapter = this.getSelectedScriptCanvasChapter()) {
    return buildScriptCanvasCombinedSceneContent(chapter?.scenes || []);
};

IndexTTSApp.prototype.loadSelectedScriptCanvasChapterIntoEditor = function({ focusEditor = false } = {}) {
    const editor = document.getElementById('script-canvas-editor');
    const activeChapter = this.getSelectedScriptCanvasChapter();
    const activeScene = this.getSelectedScriptCanvasScene(activeChapter);
    this.syncScriptCanvasStructureTitleInputs?.({ chapter: activeChapter, scene: activeScene });
    this.syncScriptCanvasAutoDetectedEmotionWeightControl?.({ chapter: activeChapter });
    if (!editor) {
        return;
    }

    editor.value = activeScene?.content || '';
    this.renderScriptCanvasLinePreview?.();
    this.renderScriptCanvasTimelineSyncBanner?.();
    if (focusEditor) {
        editor.focus();
        editor.setSelectionRange(0, 0);
    }
};

IndexTTSApp.prototype.syncScriptCanvasStructureTitleInputs = function({
    chapter = this.getSelectedScriptCanvasChapter(),
    scene = this.getSelectedScriptCanvasScene(chapter),
} = {}) {
    const chapterInput = document.getElementById('script-canvas-chapter-title');
    const sceneInput = document.getElementById('script-canvas-title');

    if (chapterInput) {
        chapterInput.value = chapter?.title || '';
        chapterInput.disabled = !chapter;
    }

    if (sceneInput) {
        sceneInput.value = scene?.title || '';
        sceneInput.disabled = !scene;
    }
};

IndexTTSApp.prototype.renameScriptCanvasChapter = function(chapterId, title, { persist = true } = {}) {
    if (!chapterId) {
        return false;
    }

    const requestedTitle = String(title || '').trim();
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || {};
    const chapterTitlePrefix = descriptor.chapterTitlePrefix || 'Chapter';
    let changed = false;

    this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters().map((chapter, chapterIndex) => {
        if (chapter.id !== chapterId) {
            return chapter;
        }

        const nextTitle = requestedTitle || `${chapterTitlePrefix} ${chapterIndex + 1}`;
        if (chapter.title === nextTitle) {
            return chapter;
        }

        changed = true;
        return {
            ...chapter,
            title: nextTitle,
        };
    });

    if (!changed) {
        return false;
    }

    this.renderScriptCanvasChapterList?.();
    this.syncScriptCanvasStructureTitleInputs?.();
    if (persist) {
        this.scheduleDraftSessionPersist?.();
    }
    return true;
};

IndexTTSApp.prototype.renameScriptCanvasScene = function(chapterId, sceneId, title, { persist = true } = {}) {
    if (!chapterId || !sceneId) {
        return false;
    }

    const requestedTitle = String(title || '').trim();
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || {};
    const sceneTitlePrefix = descriptor.sceneTitlePrefix || 'Scene';
    let changed = false;

    this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters().map((chapter) => {
        if (chapter.id !== chapterId) {
            return chapter;
        }

        const nextScenes = (chapter.scenes || []).map((scene, sceneIndex) => {
            if (scene.id !== sceneId) {
                return scene;
            }

            const nextTitle = requestedTitle || `${sceneTitlePrefix} ${sceneIndex + 1}`;
            if (scene.title === nextTitle) {
                return scene;
            }

            changed = true;
            return {
                ...scene,
                title: nextTitle,
            };
        });

        return changed
            ? {
                ...chapter,
                scenes: nextScenes,
            }
            : chapter;
    });

    if (!changed) {
        return false;
    }

    this.renderScriptCanvasChapterList?.();
    this.syncScriptCanvasStructureTitleInputs?.();
    this.syncScriptCanvasAutoDetectedEmotionWeightControl?.();
    if (persist) {
        this.scheduleDraftSessionPersist?.();
    }
    return true;
};

IndexTTSApp.prototype.renderScriptCanvasChapterList = function() {
    const container = document.getElementById('script-canvas-chapter-list');
    if (!container) {
        return;
    }

    const chapters = this.normalizeScriptCanvasChapters();
    container.innerHTML = '';

    if (!chapters.length) {
        const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || {
            structureEmpty: 'Add your first chapter, then start splitting it into scenes.',
        };
        container.innerHTML = `
            <div class="empty-state compact-empty-state">
                <i class="fas fa-list-ul"></i>
                <p>${this.escapeHtml(descriptor.structureEmpty)}</p>
            </div>
        `;
        return;
    }

    chapters.forEach((chapter) => {
        const row = document.createElement('div');
        row.className = `script-canvas-chapter-row${chapter.id === this.scriptCanvasState.selectedScriptCanvasChapterId ? ' active' : ''}`;
        const activeScene = this.getSelectedScriptCanvasScene(chapter);

        row.innerHTML = `
            <div class="script-canvas-chapter-header">
                <button type="button" class="script-canvas-chapter-item">
                    <span class="script-canvas-chapter-grip" aria-hidden="true">
                        <i class="fas fa-grip-lines"></i>
                    </span>
                    <span class="script-canvas-chapter-copy">
                        <strong>${this.escapeHtml(chapter.title)}</strong>
                        <small>${this.escapeHtml(this.getScriptCanvasChapterPreviewText(this.getScriptCanvasChapterCombinedText(chapter)))}</small>
                    </span>
                    <span class="script-canvas-chapter-check" aria-hidden="true">
                        <i class="fas fa-circle-check"></i>
                    </span>
                </button>
                <div class="script-canvas-chapter-actions">
                    <button type="button" class="script-canvas-chapter-action" data-action="add-scene" title="Add scene" aria-label="Add scene to ${this.escapeHtml(chapter.title)}">
                        <i class="fas fa-plus"></i>
                    </button>
                    <button type="button" class="script-canvas-chapter-remove" title="Remove chapter" aria-label="Remove ${this.escapeHtml(chapter.title)}">
                        <i class="fas fa-xmark"></i>
                    </button>
                </div>
            </div>
            <div class="script-canvas-scene-list"></div>
        `;

        row.querySelector('.script-canvas-chapter-item')?.addEventListener('click', () => {
            this.selectScriptCanvasChapter(chapter.id);
        });
        row.querySelector('[data-action="add-scene"]')?.addEventListener('click', () => {
            this.createScriptCanvasScene(chapter.id);
        });
        row.querySelector('.script-canvas-chapter-remove')?.addEventListener('click', () => {
            this.removeScriptCanvasChapter(chapter.id);
        });

        const sceneList = row.querySelector('.script-canvas-scene-list');
        if (sceneList) {
            (chapter.scenes || []).forEach((scene) => {
                const sceneRow = document.createElement('div');
                sceneRow.className = `script-canvas-scene-row${scene.id === activeScene?.id && chapter.id === this.scriptCanvasState.selectedScriptCanvasChapterId ? ' active' : ''}`;
                sceneRow.innerHTML = `
                    <button type="button" class="script-canvas-scene-item">
                        <span class="script-canvas-scene-copy">
                            <strong>${this.escapeHtml(scene.title)}</strong>
                            <small>${this.escapeHtml(this.getScriptCanvasScenePreviewText(scene))}</small>
                        </span>
                    </button>
                    <button type="button" class="script-canvas-scene-remove" title="Remove scene" aria-label="Remove ${this.escapeHtml(scene.title)}">
                        <i class="fas fa-xmark"></i>
                    </button>
                `;
                sceneRow.querySelector('.script-canvas-scene-item')?.addEventListener('click', () => {
                    this.selectScriptCanvasScene(chapter.id, scene.id);
                });
                sceneRow.querySelector('.script-canvas-scene-remove')?.addEventListener('click', () => {
                    this.removeScriptCanvasScene(chapter.id, scene.id);
                });
                sceneList.appendChild(sceneRow);
            });
        }

        container.appendChild(row);
    });

    this.renderScriptCanvasBookImportPanel?.();
};

IndexTTSApp.prototype.syncScriptCanvasChapterSelectionFromCursor = function({ render = true } = {}) {
    this.syncActiveScriptCanvasChapterContent({ render });
};

IndexTTSApp.prototype.createScriptCanvasChapter = function() {
    const editor = document.getElementById('script-canvas-editor');
    if (!editor) {
        return;
    }

    let chapters = this.normalizeScriptCanvasChapters();
    const currentEditorValue = editor.value || '';
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || {};
    const chapterTitlePrefix = descriptor.chapterTitlePrefix || 'Chapter';
    const sceneTitlePrefix = descriptor.sceneTitlePrefix || 'Scene';

    if (!chapters.length && currentEditorValue.trim()) {
        chapters = [{
            id: createScriptCanvasCollectionId('script-chapter'),
            title: `${chapterTitlePrefix} 1`,
            scenes: [{
                id: createScriptCanvasCollectionId('script-scene'),
                title: `${sceneTitlePrefix} 1`,
                content: currentEditorValue,
                autoDetectedEmotionWeight: this.getScriptCanvasChapterAutoDetectedEmotionWeight(),
                timelineProjectId: null,
                detectedEmotions: [],
                timelineSyncState: null,
            }],
        }];
    }

    if (chapters.length) {
        this.scriptCanvasState.scriptCanvasChapters = chapters;
        this.syncActiveScriptCanvasChapterContent();
    }

    const nextChapterNumber = (this.scriptCanvasState.scriptCanvasChapters?.length || 0) + 1;
    const chapter = {
        id: createScriptCanvasCollectionId('script-chapter'),
        title: `${chapterTitlePrefix} ${nextChapterNumber}`,
        scenes: [{
            id: createScriptCanvasCollectionId('script-scene'),
            title: `${sceneTitlePrefix} 1`,
            content: '',
            autoDetectedEmotionWeight: this.getScriptCanvasChapterAutoDetectedEmotionWeight(),
            timelineProjectId: null,
            detectedEmotions: [],
            timelineSyncState: null,
        }],
    };

    this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters([...(this.scriptCanvasState.scriptCanvasChapters || []), chapter]);
    this.scriptCanvasState.selectedScriptCanvasChapterId = chapter.id;
    this.scriptCanvasState.selectedScriptCanvasSceneId = chapter.scenes[0].id;
    this.scriptCanvasState.scriptCanvasPendingRewrite = null;
    this.renderScriptCanvasPendingRewrite();
    editor.value = '';
    editor.focus();
    editor.setSelectionRange(0, 0);
    this.syncScriptCanvasStructureTitleInputs?.({
        chapter,
        scene: chapter.scenes[0],
    });
    this.syncScriptCanvasAutoDetectedEmotionWeightControl?.({ chapter });
    this.renderScriptCanvasChapterList();
    this.updateScriptCanvasSelectionStatus();
    this.scheduleDraftSessionPersist();
    this.syncScriptCanvasTimelineForActiveChapter?.().catch((error) => {
        console.error('Failed to reset Script Canvas timeline for new chapter:', error);
    });
    this.showNotification('Success', `Started ${chapter.title} with ${sceneTitlePrefix} 1 ready.`, 'success');
};

IndexTTSApp.prototype.selectScriptCanvasChapter = function(chapterId, { focusEditor = true } = {}) {
    this.syncActiveScriptCanvasChapterContent();

    const chapters = this.normalizeScriptCanvasChapters();
    const chapter = chapters.find((item) => item.id === chapterId);
    if (!chapter) {
        return;
    }

    this.scriptCanvasState.selectedScriptCanvasChapterId = chapter.id;
    this.scriptCanvasState.selectedScriptCanvasSceneId = chapter.selectedSceneId || chapter.scenes?.[0]?.id || null;
    this.scriptCanvasState.scriptCanvasPendingRewrite = null;
    this.renderScriptCanvasPendingRewrite();
    this.loadSelectedScriptCanvasChapterIntoEditor({ focusEditor });
    this.renderScriptCanvasChapterList();
    this.updateScriptCanvasSelectionStatus();
    this.scheduleDraftSessionPersist();
    this.syncScriptCanvasTimelineForActiveChapter?.().catch((error) => {
        console.error('Failed to sync Script Canvas timeline after chapter change:', error);
    });
};

IndexTTSApp.prototype.createScriptCanvasScene = function(chapterId = this.scriptCanvasState.selectedScriptCanvasChapterId) {
    const editor = document.getElementById('script-canvas-editor');
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || {};
    const sceneTitlePrefix = descriptor.sceneTitlePrefix || 'Scene';
    this.syncActiveScriptCanvasChapterContent({ render: true });

    let createdScene = null;
    this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters().map((chapter) => {
        if (chapter.id !== chapterId) {
            return chapter;
        }

        createdScene = {
            id: createScriptCanvasCollectionId('script-scene'),
            title: `${sceneTitlePrefix} ${(chapter.scenes?.length || 0) + 1}`,
            content: '',
            autoDetectedEmotionWeight: this.getScriptCanvasChapterAutoDetectedEmotionWeight(chapter),
            timelineProjectId: null,
            detectedEmotions: [],
            timelineSyncState: null,
        };

        return {
            ...chapter,
            scenes: [...(chapter.scenes || []), createdScene],
            selectedSceneId: createdScene.id,
        };
    });

    if (!createdScene) {
        return;
    }

    this.scriptCanvasState.selectedScriptCanvasChapterId = chapterId;
    this.scriptCanvasState.selectedScriptCanvasSceneId = createdScene.id;
    this.scriptCanvasState.scriptCanvasPendingRewrite = null;
    this.renderScriptCanvasPendingRewrite();
    if (editor) {
        editor.value = '';
        editor.focus();
        editor.setSelectionRange(0, 0);
    }
    this.syncScriptCanvasStructureTitleInputs?.({
        chapter: this.getSelectedScriptCanvasChapter(),
        scene: createdScene,
    });
    this.syncScriptCanvasAutoDetectedEmotionWeightControl?.({ chapter: this.getSelectedScriptCanvasChapter() });
    this.renderScriptCanvasChapterList();
    this.updateScriptCanvasSelectionStatus();
    this.scheduleDraftSessionPersist();
    this.syncScriptCanvasTimelineForActiveChapter?.().catch((error) => {
        console.error('Failed to reset Script Canvas timeline for new scene:', error);
    });
    this.showNotification('Success', `Started ${createdScene.title} in ${this.getSelectedScriptCanvasChapter()?.title || 'the active chapter'}.`, 'success');
};

IndexTTSApp.prototype.selectScriptCanvasScene = function(chapterId, sceneId, { focusEditor = true } = {}) {
    this.syncActiveScriptCanvasChapterContent();
    const chapters = this.normalizeScriptCanvasChapters();
    const chapter = chapters.find((item) => item.id === chapterId);
    const scene = chapter?.scenes?.find((item) => item.id === sceneId);
    if (!chapter || !scene) {
        return;
    }

    this.scriptCanvasState.selectedScriptCanvasChapterId = chapter.id;
    this.scriptCanvasState.selectedScriptCanvasSceneId = scene.id;
    this.scriptCanvasState.scriptCanvasChapters = chapters.map((item) => (
        item.id === chapter.id
            ? {
                ...item,
                selectedSceneId: scene.id,
            }
            : item
    ));
    this.scriptCanvasState.scriptCanvasPendingRewrite = null;
    this.renderScriptCanvasPendingRewrite();
    this.loadSelectedScriptCanvasChapterIntoEditor({ focusEditor });
    this.renderScriptCanvasChapterList();
    this.updateScriptCanvasSelectionStatus();
    this.scheduleDraftSessionPersist();
    this.syncScriptCanvasTimelineForActiveChapter?.().catch((error) => {
        console.error('Failed to sync Script Canvas timeline after scene change:', error);
    });
};

IndexTTSApp.prototype.removeScriptCanvasChapter = function(chapterId) {
    this.syncActiveScriptCanvasChapterContent();

    const currentChapters = this.normalizeScriptCanvasChapters();
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || {};
    const chapterTitlePrefix = descriptor.chapterTitlePrefix || 'Chapter';
    const removedIndex = currentChapters.findIndex((chapter) => chapter.id === chapterId);
    if (removedIndex === -1) {
        return;
    }

    const nextChapters = currentChapters
        .filter((chapter) => chapter.id !== chapterId)
        .map((chapter, index) => ({
            ...chapter,
            title: `${chapterTitlePrefix} ${index + 1}`,
        }));

    this.scriptCanvasState.scriptCanvasChapters = nextChapters;
    this.scriptCanvasState.selectedScriptCanvasChapterId = nextChapters[Math.max(0, removedIndex - 1)]?.id || nextChapters[0]?.id || null;
    this.scriptCanvasState.scriptCanvasPendingRewrite = null;
    this.renderScriptCanvasPendingRewrite();
    this.loadSelectedScriptCanvasChapterIntoEditor({ focusEditor: false });
    this.renderScriptCanvasChapterList();
    this.updateScriptCanvasSelectionStatus();
    this.scheduleDraftSessionPersist();
    this.syncScriptCanvasTimelineForActiveChapter?.().catch((error) => {
        console.error('Failed to sync Script Canvas timeline after chapter removal:', error);
    });
};

IndexTTSApp.prototype.removeScriptCanvasScene = function(chapterId, sceneId) {
    const editor = document.getElementById('script-canvas-editor');
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || {};
    const sceneTitlePrefix = descriptor.sceneTitlePrefix || 'Scene';
    this.syncActiveScriptCanvasChapterContent();

    const chapters = this.normalizeScriptCanvasChapters();
    const chapter = chapters.find((item) => item.id === chapterId);
    if (!chapter) {
        return;
    }

    const removedIndex = (chapter.scenes || []).findIndex((scene) => scene.id === sceneId);
    if (removedIndex === -1) {
        return;
    }

    let nextSceneId = null;
    this.scriptCanvasState.scriptCanvasChapters = chapters.map((item) => {
        if (item.id !== chapterId) {
            return item;
        }

        let nextScenes = (item.scenes || []).filter((scene) => scene.id !== sceneId);
        if (!nextScenes.length) {
            nextScenes = [{
                id: createScriptCanvasCollectionId('script-scene'),
                title: `${sceneTitlePrefix} 1`,
                content: '',
                autoDetectedEmotionWeight: this.getScriptCanvasChapterAutoDetectedEmotionWeight(item),
                timelineProjectId: null,
                detectedEmotions: [],
                timelineSyncState: null,
            }];
        }

        nextScenes = nextScenes.map((scene, index) => ({
            ...scene,
            title: `${sceneTitlePrefix} ${index + 1}`,
        }));
        nextSceneId = nextScenes[Math.max(0, removedIndex - 1)]?.id || nextScenes[0]?.id || null;

        return {
            ...item,
            scenes: nextScenes,
            selectedSceneId: nextSceneId,
        };
    });

    this.scriptCanvasState.selectedScriptCanvasChapterId = chapterId;
    this.scriptCanvasState.selectedScriptCanvasSceneId = nextSceneId;
    this.scriptCanvasState.scriptCanvasPendingRewrite = null;
    this.renderScriptCanvasPendingRewrite();
    this.loadSelectedScriptCanvasChapterIntoEditor({ focusEditor: false });
    if (editor && !this.getSelectedScriptCanvasScene()?.content) {
        editor.value = '';
    }
    this.renderScriptCanvasChapterList();
    this.updateScriptCanvasSelectionStatus();
    this.scheduleDraftSessionPersist();
    this.syncScriptCanvasTimelineForActiveChapter?.().catch((error) => {
        console.error('Failed to sync Script Canvas timeline after scene removal:', error);
    });
};

IndexTTSApp.prototype.resetScriptCanvasChapters = function({ clearEditor = true } = {}) {
    const editor = document.getElementById('script-canvas-editor');
    this.scriptCanvasState.scriptCanvasChapters = [];
    this.scriptCanvasState.selectedScriptCanvasChapterId = null;
    this.scriptCanvasState.selectedScriptCanvasSceneId = null;
    if (clearEditor && editor) {
        editor.value = '';
    }
    this.syncScriptCanvasStructureTitleInputs?.({ chapter: null, scene: null });
    this.syncScriptCanvasAutoDetectedEmotionWeightControl?.({ chapter: null });
    this.renderScriptCanvasChapterList();
};

IndexTTSApp.prototype.insertSpeakerLineIntoScriptCanvas = function(speakerLine) {
    const editor = document.getElementById('script-canvas-editor');
    if (!editor || !speakerLine) {
        return;
    }

    const insertText = String(speakerLine).trimEnd();
    const cursorStart = Number(editor.selectionStart || editor.value.length);
    const cursorEnd = Number(editor.selectionEnd || cursorStart);
    const before = editor.value.slice(0, cursorStart);
    const after = editor.value.slice(cursorEnd);
    const prefix = before && !before.endsWith('\n') ? '\n' : '';
    const suffix = after && !after.startsWith('\n') ? '\n' : '';
    const nextValue = `${before}${prefix}${insertText}${suffix}${after}`;
    const nextCursor = before.length + prefix.length + insertText.length;

    editor.value = nextValue;
    editor.focus();
    editor.setSelectionRange(nextCursor, nextCursor);
    this.updateScriptCanvasSelectionStatus();
};
