// Script Canvas emotion metadata and timeline reference state.

import {
    buildScriptCanvasEmotionDict,
    formatScriptCanvasAutoDetectedEmotionWeightValue,
    getScriptCanvasDominantEmotionLabel,
    normalizeScriptCanvasAutoDetectedEmotionWeightValue,
    normalizeScriptCanvasEmotionSource,
    normalizeScriptCanvasEmotionVector,
    normalizeScriptCanvasLineMatchText,
    normalizeScriptCanvasTimelineSyncStateValue,
} from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';

IndexTTSApp.prototype.getScriptCanvasAutoDetectedEmotionWeightDefault = function() {
    this.scriptCanvasState.scriptCanvasAutoDetectedEmotionWeightDefault = normalizeScriptCanvasAutoDetectedEmotionWeightValue(
        this.scriptCanvasState.scriptCanvasAutoDetectedEmotionWeightDefault,
    );
    return this.scriptCanvasState.scriptCanvasAutoDetectedEmotionWeightDefault;
};

IndexTTSApp.prototype.setScriptCanvasAutoDetectedEmotionWeightDefault = function(value, { persist = false } = {}) {
    const normalizedWeight = normalizeScriptCanvasAutoDetectedEmotionWeightValue(value);
    const currentWeight = this.getScriptCanvasAutoDetectedEmotionWeightDefault();
    if (currentWeight === normalizedWeight) {
        return normalizedWeight;
    }

    this.scriptCanvasState.scriptCanvasAutoDetectedEmotionWeightDefault = normalizedWeight;
    if (persist) {
        this.scheduleDraftSessionPersist?.();
    }

    return normalizedWeight;
};

IndexTTSApp.prototype.getScriptCanvasChapterAutoDetectedEmotionWeight = function(chapter = this.getSelectedScriptCanvasChapter()) {
    const scene = this.getSelectedScriptCanvasScene?.(chapter);
    if (scene) {
        return normalizeScriptCanvasAutoDetectedEmotionWeightValue(
            scene.autoDetectedEmotionWeight,
            this.getScriptCanvasAutoDetectedEmotionWeightDefault(),
        );
    }

    return this.getScriptCanvasAutoDetectedEmotionWeightDefault();
};

IndexTTSApp.prototype.setScriptCanvasChapterAutoDetectedEmotionWeight = function(chapterId, value, { persist = true } = {}) {
    const normalizedWeight = normalizeScriptCanvasAutoDetectedEmotionWeightValue(value);
    let changed = false;

    if (!chapterId) {
        return this.setScriptCanvasAutoDetectedEmotionWeightDefault(normalizedWeight, { persist });
    }

    this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters().map((chapter) => {
        if (chapter.id !== chapterId) {
            return chapter;
        }

        const selectedScene = this.getSelectedScriptCanvasScene(chapter);
        if (!selectedScene || this.getScriptCanvasChapterAutoDetectedEmotionWeight(chapter) === normalizedWeight) {
            return chapter;
        }

        changed = true;
        return {
            ...chapter,
            scenes: (chapter.scenes || []).map((scene) => (
                scene.id === selectedScene.id
                    ? {
                        ...scene,
                        autoDetectedEmotionWeight: normalizedWeight,
                    }
                    : scene
            )),
            selectedSceneId: selectedScene.id,
            autoDetectedEmotionWeight: normalizedWeight,
        };
    });

    this.setScriptCanvasAutoDetectedEmotionWeightDefault(normalizedWeight, { persist: false });

    if (changed && persist) {
        this.scheduleDraftSessionPersist?.();
    }

    return normalizedWeight;
};

IndexTTSApp.prototype.syncScriptCanvasAutoDetectedEmotionWeightControl = function({ chapter = this.getSelectedScriptCanvasChapter() } = {}) {
    const input = document.getElementById('script-canvas-auto-emotion-weight');
    const valueLabel = document.getElementById('script-canvas-auto-emotion-weight-value');
    const note = document.getElementById('script-canvas-auto-emotion-weight-note');
    const normalizedWeight = this.getScriptCanvasChapterAutoDetectedEmotionWeight(chapter);
    const activeScene = this.getSelectedScriptCanvasScene?.(chapter);

    if (input) {
        input.value = normalizedWeight.toFixed(2);
    }

    if (valueLabel) {
        valueLabel.textContent = formatScriptCanvasAutoDetectedEmotionWeightValue(normalizedWeight);
    }

    if (note) {
        note.textContent = activeScene?.title
            ? `Applies to ${activeScene.title} when Detect Active Scene Emotions writes vectors onto timeline clips. Run Detect Active Scene Emotions again after changing it.`
            : 'Applies when Detect Active Scene Emotions writes vectors onto timeline clips. Run Detect Active Scene Emotions to apply the current value.';
    }
};

IndexTTSApp.prototype.getScriptCanvasChapterTimelineSyncState = function(chapter = this.getSelectedScriptCanvasChapter()) {
    const scene = this.getSelectedScriptCanvasScene?.(chapter);
    return normalizeScriptCanvasTimelineSyncStateValue(scene?.timelineSyncState || chapter?.timelineSyncState);
};

IndexTTSApp.prototype.normalizeScriptCanvasDetectedEmotionEntries = function(entries = []) {
    return (Array.isArray(entries) ? entries : [])
        .map((entry) => {
            const emotionVectors = normalizeScriptCanvasEmotionVector(entry?.emotionVectors || entry?.emotion_vectors || []);
            const emotionDict = buildScriptCanvasEmotionDict(entry?.emotionDict || entry?.emotion_dict, emotionVectors);
            const emotionLabel = String(
                entry?.emotionLabel
                || entry?.emotion_label
                || getScriptCanvasDominantEmotionLabel(emotionDict, emotionVectors),
            ).trim() || 'calm';

            return {
                speakerLabel: String(entry?.speakerLabel || '').trim(),
                text: normalizeScriptCanvasLineMatchText(entry?.text),
                emotionVectors,
                emotionDict,
                emotionLabel,
                autoDetected: entry?.autoDetected !== false,
                source: normalizeScriptCanvasEmotionSource(
                    entry?.source || entry?.script_canvas_emotion_source || '',
                    entry?.autoDetected === false ? false : true,
                ),
            };
        })
        .filter((entry) => entry.speakerLabel && entry.text && entry.emotionVectors.length);
};

IndexTTSApp.prototype.setScriptCanvasChapterDetectedEmotions = function(chapterId, detectedEmotions, { persist = true } = {}) {
    if (!chapterId) {
        return this.normalizeScriptCanvasDetectedEmotionEntries(detectedEmotions);
    }

    const normalizedEntries = this.normalizeScriptCanvasDetectedEmotionEntries(detectedEmotions);
    const nextSerialized = JSON.stringify(normalizedEntries);
    let changed = false;

    this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters().map((chapter) => {
        if (chapter.id !== chapterId) {
            return chapter;
        }

        const selectedScene = this.getSelectedScriptCanvasScene(chapter);
        if (!selectedScene) {
            return chapter;
        }

        const currentSerialized = JSON.stringify(this.normalizeScriptCanvasDetectedEmotionEntries(selectedScene.detectedEmotions));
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
                        detectedEmotions: normalizedEntries,
                    }
                    : scene
            )),
            selectedSceneId: selectedScene.id,
            detectedEmotions: normalizedEntries,
        };
    });

    if (changed && persist) {
        this.scheduleDraftSessionPersist?.();
    }

    return normalizedEntries;
};

IndexTTSApp.prototype.getScriptCanvasMatchedDetectedEmotionsForLines = function(parsedLines = [], chapter = this.getSelectedScriptCanvasChapter()) {
    const activeScene = this.getSelectedScriptCanvasScene(chapter);
    return this.getScriptCanvasMatchedDetectedEmotionsForSceneLines(parsedLines, activeScene);
};

IndexTTSApp.prototype.getScriptCanvasMatchedDetectedEmotionsForSceneLines = function(parsedLines = [], scene = null) {
    const detectedEntries = this.normalizeScriptCanvasDetectedEmotionEntries(scene?.detectedEmotions);
    return (Array.isArray(parsedLines) ? parsedLines : []).map((line, index) => {
        const detectedEntry = detectedEntries[index];
        if (!detectedEntry) {
            return null;
        }

        const speakerMatches = this.normalizeScriptCanvasSpeakerKey(detectedEntry.speakerLabel)
            === this.normalizeScriptCanvasSpeakerKey(line?.speakerLabel);
        const textMatches = normalizeScriptCanvasLineMatchText(detectedEntry.text)
            === normalizeScriptCanvasLineMatchText(line?.text);

        return speakerMatches && textMatches ? detectedEntry : null;
    });
};

IndexTTSApp.prototype.setScriptCanvasSceneTimelineProjectId = function(chapterId, sceneId, projectId, { persist = true } = {}) {
    if (!chapterId || !sceneId) {
        return;
    }

    let changed = false;
    this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters().map((chapter) => {
        if (chapter.id !== chapterId) {
            return chapter;
        }

        const nextProjectId = projectId || null;
        let sceneChanged = false;
        const nextScenes = (chapter.scenes || []).map((scene) => {
            if (scene.id !== sceneId) {
                return scene;
            }
            if ((scene.timelineProjectId || null) === nextProjectId) {
                return scene;
            }
            sceneChanged = true;
            return {
                ...scene,
                timelineProjectId: nextProjectId,
                timelineSyncState: nextProjectId ? normalizeScriptCanvasTimelineSyncStateValue(scene.timelineSyncState) : null,
            };
        });

        if (!sceneChanged) {
            return chapter;
        }

        changed = true;
        const isSelectedScene = (chapter.selectedSceneId || this.scriptCanvasState.selectedScriptCanvasSceneId) === sceneId;
        return {
            ...chapter,
            scenes: nextScenes,
            selectedSceneId: isSelectedScene ? sceneId : chapter.selectedSceneId,
            timelineProjectId: isSelectedScene ? nextProjectId : chapter.timelineProjectId,
            timelineSyncState: isSelectedScene ? null : chapter.timelineSyncState,
        };
    });

    if (changed && persist) {
        this.scheduleDraftSessionPersist?.();
    }
};

IndexTTSApp.prototype.setScriptCanvasChapterTimelineProjectId = function(chapterId, projectId, { persist = true } = {}) {
    const chapter = this.normalizeScriptCanvasChapters().find((item) => item.id === chapterId);
    const selectedScene = this.getSelectedScriptCanvasScene(chapter);
    this.setScriptCanvasSceneTimelineProjectId?.(chapterId, selectedScene?.id, projectId, { persist });
};

IndexTTSApp.prototype.clearScriptCanvasTimelineReference = function(projectId, { persist = true } = {}) {
    if (!projectId) {
        return;
    }

    let changed = false;
    this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters().map((chapter) => {
        let chapterChanged = false;
        const nextScenes = (chapter.scenes || []).map((scene) => {
            if (scene.timelineProjectId !== projectId) {
                return scene;
            }
            chapterChanged = true;
            return {
                ...scene,
                timelineProjectId: null,
                timelineSyncState: null,
            };
        });

        if (!chapterChanged) {
            return chapter;
        }

        changed = true;
        return {
            ...chapter,
            scenes: nextScenes,
            timelineProjectId: null,
            timelineSyncState: null,
        };
    });

    if (changed) {
        this.renderScriptCanvasChapterList?.();
        if (persist) {
            this.scheduleDraftSessionPersist?.();
        }
    }
};
