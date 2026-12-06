// Script Canvas Markdown import with optional per-line emotion vectors.

import {
    SCRIPT_CANVAS_EMOTION_KEYS,
    buildScriptCanvasEmotionDict,
    cleanScriptCanvasDialogueForTts,
    createScriptCanvasCollectionId,
    extractScriptCanvasEpisodeTargets,
    getScriptCanvasDominantEmotionLabel,
    getScriptCanvasEmotionVectorSum,
    normalizeScriptCanvasEmotionVector,
    normalizeScriptCanvasLineMatchText,
    safeScriptCanvasNumber,
} from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';

const SCRIPT_CANVAS_MARKDOWN_EMOTION_ALIASES = new Map([
    ['joy', 'happy'],
    ['happy', 'happy'],
    ['happiness', 'happy'],
    ['anger', 'angry'],
    ['angry', 'angry'],
    ['sadness', 'sad'],
    ['sad', 'sad'],
    ['fear', 'afraid'],
    ['afraid', 'afraid'],
    ['fearful', 'afraid'],
    ['disgust', 'disgusted'],
    ['disgusted', 'disgusted'],
    ['lowmood', 'melancholic'],
    ['low', 'melancholic'],
    ['melancholic', 'melancholic'],
    ['melancholy', 'melancholic'],
    ['surprise', 'surprised'],
    ['surprised', 'surprised'],
    ['calm', 'calm'],
    ['calmness', 'calm'],
]);

function getMarkdownEmotionMarkerPatterns() {
    return [
        /<!--\s*(?:emo|emotion|emotions)\s*:\s*([\s\S]*?)\s*-->/gi,
        /\[\[\s*(?:EMO|EMOTION|EMOTIONS)\s*:\s*([\s\S]*?)\s*\]\]/gi,
    ];
}

function normalizeMarkdownEmotionKey(key = '') {
    const compactKey = String(key || '')
        .toLowerCase()
        .replace(/[^a-z]/g, '');
    return SCRIPT_CANVAS_MARKDOWN_EMOTION_ALIASES.get(compactKey) || '';
}

export function extractScriptCanvasMarkdownEmotionPayloads(line = '') {
    let text = String(line || '');
    const payloads = [];

    getMarkdownEmotionMarkerPatterns().forEach((pattern) => {
        text = text.replace(pattern, (_match, payload) => {
            const trimmedPayload = String(payload || '').trim();
            if (trimmedPayload) {
                payloads.push(trimmedPayload);
            }
            return ' ';
        });
    });

    return {
        text: text.replace(/\s+/g, ' ').trim(),
        payloads,
    };
}

export function parseScriptCanvasMarkdownEmotionVector(payload = '', { warnings = [], context = '' } = {}) {
    const rawVector = Array.from({ length: SCRIPT_CANVAS_EMOTION_KEYS.length }, () => 0);
    const seenKeys = new Set();
    const pairPattern = /([A-Za-z][A-Za-z_\-\s]{0,28}?)\s*(?:=|:)\s*(-?\d+(?:\.\d+)?)/g;
    let match = pairPattern.exec(String(payload || ''));

    while (match) {
        const emotionKey = normalizeMarkdownEmotionKey(match[1]);
        const rawValue = safeScriptCanvasNumber(match[2], 0);
        if (!emotionKey) {
            warnings.push(`${context || 'Emotion row'} uses unknown emotion "${match[1].trim()}".`);
            match = pairPattern.exec(String(payload || ''));
            continue;
        }

        const vectorIndex = SCRIPT_CANVAS_EMOTION_KEYS.indexOf(emotionKey);
        if (vectorIndex >= 0) {
            rawVector[vectorIndex] = rawValue;
            seenKeys.add(emotionKey);
            if (rawValue > 0.5) {
                warnings.push(`${context || 'Emotion row'} has ${emotionKey}=${rawValue}; import clamps each emotion to 0.5.`);
            }
            if (rawValue < 0) {
                warnings.push(`${context || 'Emotion row'} has ${emotionKey}=${rawValue}; import clamps negative values to 0.`);
            }
        }
        match = pairPattern.exec(String(payload || ''));
    }

    if (!seenKeys.size) {
        warnings.push(`${context || 'Emotion row'} did not contain any supported emotion pairs.`);
    }

    if (getScriptCanvasEmotionVectorSum(rawVector) > 1.5) {
        warnings.push(`${context || 'Emotion row'} exceeds the IndexTTS2 1.5 total budget; import scales it down.`);
    }

    return normalizeScriptCanvasEmotionVector(rawVector);
}

function stripMarkdownListPrefix(line = '') {
    return String(line || '')
        .replace(/^\s*[-*+]\s+/, '')
        .replace(/^\s*\d+[.)]\s+/, '')
        .trim();
}

function cleanMarkdownHeadingText(text = '') {
    return String(text || '')
        .replace(/\s+#+\s*$/, '')
        .replace(/\*\*/g, '')
        .trim();
}

function cleanMarkdownSpeakerLabel(text = '') {
    return String(text || '')
        .replace(/^[\s>]+/, '')
        .replace(/^\*\*(.+)\*\*$/u, '$1')
        .replace(/^__(.+)__$/u, '$1')
        .replace(/^`(.+)`$/u, '$1')
        .replace(/^[*_`]+|[*_`]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function isLikelyUppercaseSpeakerHeading(label = '') {
    const cleanLabel = cleanMarkdownSpeakerLabel(label);
    if (!cleanLabel || cleanLabel.length > 60 || cleanLabel.includes(':')) {
        return false;
    }
    if (/^(INT|EXT|EST|CUT TO|FADE IN|FADE OUT|SCENE|CHAPTER)\b/i.test(cleanLabel)) {
        return false;
    }
    if (/[.!?]$/.test(cleanLabel)) {
        return false;
    }
    return /[A-Z]/.test(cleanLabel) && cleanLabel === cleanLabel.toUpperCase();
}

function isLikelyProseSpeakerLabel(label = '') {
    const text = cleanMarkdownSpeakerLabel(label);
    if (!text) {
        return false;
    }
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length < 5) {
        return false;
    }
    if (/^(the|a|an|then|there|this|that|he|she|they|it|we|you|i)\b/i.test(text)) {
        return true;
    }
    return /\b(was|were|is|are|had|has|have|blared|said|asked|answered|whispered|shouted|muttered|laughed|cried|stared|grabbed|walked|turned|opened|closed)\b/i.test(text);
}

function parseMarkdownSpeakerHeading(line = '') {
    const trimmed = String(line || '').trim();
    if (!trimmed) {
        return '';
    }

    const boldMatch = trimmed.match(/^(?:\*\*|__)\s*([^*_][^*_]{0,78}?)\s*(?:\*\*|__)$/u);
    if (boldMatch) {
        return cleanMarkdownSpeakerLabel(boldMatch[1]);
    }

    return isLikelyUppercaseSpeakerHeading(trimmed) ? cleanMarkdownSpeakerLabel(trimmed) : '';
}

function buildMarkdownEmotionEntry(line, vector, source = 'markdown') {
    const emotionVectors = normalizeScriptCanvasEmotionVector(vector || []);
    const emotionDict = buildScriptCanvasEmotionDict(null, emotionVectors);
    return {
        speakerLabel: String(line.speakerLabel || '').trim(),
        text: normalizeScriptCanvasLineMatchText(cleanScriptCanvasDialogueForTts(line.rawDialogue)),
        emotionVectors,
        emotionDict,
        emotionLabel: getScriptCanvasDominantEmotionLabel(emotionDict, emotionVectors),
        autoDetected: false,
        source,
    };
}

function createMarkdownChapter(title, chapterIndex) {
    return {
        id: createScriptCanvasCollectionId('script-chapter-md'),
        title: cleanMarkdownHeadingText(title) || `Chapter ${chapterIndex + 1}`,
        scenes: [],
    };
}

function createMarkdownScene(title, sceneIndex) {
    return {
        id: createScriptCanvasCollectionId('script-scene-md'),
        title: cleanMarkdownHeadingText(title) || `Scene ${sceneIndex + 1}`,
        lines: [],
    };
}

export function parseScriptCanvasMarkdownImport(markdownText = '') {
    const warnings = [];
    const chapters = [];
    let title = '';
    let activeChapter = null;
    let activeScene = null;
    let activeLine = null;
    let activeSpeakerHeading = '';
    let annotatedEmotionCount = 0;

    const ensureChapter = () => {
        if (!activeChapter) {
            activeChapter = createMarkdownChapter('Chapter 1', chapters.length);
            chapters.push(activeChapter);
        }
        return activeChapter;
    };

    const ensureScene = () => {
        const chapter = ensureChapter();
        if (!activeScene) {
            activeScene = createMarkdownScene('Scene 1', chapter.scenes.length);
            chapter.scenes.push(activeScene);
        }
        return activeScene;
    };

    String(markdownText || '').split(/\r?\n/).forEach((rawLine, lineIndex) => {
        const lineNumber = lineIndex + 1;
        const rawTrimmed = String(rawLine || '').trim();
        if (!rawTrimmed || /^---+$/.test(rawTrimmed)) {
            return;
        }

        const headingMatch = rawTrimmed.match(/^(#{1,6})\s+(.+)$/);
        if (headingMatch) {
            const headingLevel = headingMatch[1].length;
            const headingText = cleanMarkdownHeadingText(headingMatch[2]);
            activeLine = null;
            activeSpeakerHeading = '';
            if (headingLevel === 1 && !title) {
                title = headingText;
                return;
            }
            if (headingLevel === 2) {
                activeChapter = createMarkdownChapter(headingText, chapters.length);
                chapters.push(activeChapter);
                activeScene = null;
                return;
            }
            if (headingLevel >= 3) {
                const chapter = ensureChapter();
                activeScene = createMarkdownScene(headingText, chapter.scenes.length);
                chapter.scenes.push(activeScene);
                return;
            }
            return;
        }

        const withoutListPrefix = stripMarkdownListPrefix(rawTrimmed);
        const { text: visibleText, payloads } = extractScriptCanvasMarkdownEmotionPayloads(withoutListPrefix);
        if (!visibleText) {
            return;
        }

        const speakerMatch = visibleText.match(/^([^:\n]{1,80}):\s*(.+)$/);
        if (speakerMatch) {
            const scene = ensureScene();
            const speakerLabel = cleanMarkdownSpeakerLabel(speakerMatch[1]);
            const rawDialogue = speakerMatch[2].trim();
            if (isLikelyProseSpeakerLabel(speakerLabel)) {
                warnings.push(`Line ${lineNumber} has a long prose label before a colon. If this is narration, rewrite it under a role such as Narrator before generating.`);
            }
            const emotionVectors = payloads.length
                ? parseScriptCanvasMarkdownEmotionVector(payloads[payloads.length - 1], {
                    warnings,
                    context: `Line ${lineNumber}`,
                })
                : null;
            if (payloads.length) {
                annotatedEmotionCount += 1;
            }
            activeLine = {
                speakerLabel,
                rawDialogue,
                emotionVectors,
                hasAnnotatedEmotion: Boolean(payloads.length),
            };
            scene.lines.push(activeLine);
            activeSpeakerHeading = speakerLabel;
            return;
        }

        const speakerHeading = parseMarkdownSpeakerHeading(visibleText);
        if (speakerHeading) {
            ensureScene();
            activeSpeakerHeading = speakerHeading;
            activeLine = null;
            return;
        }

        if (activeLine) {
            activeLine.rawDialogue = `${activeLine.rawDialogue} ${visibleText}`.replace(/\s+/g, ' ').trim();
            if (!activeLine.hasAnnotatedEmotion && payloads.length) {
                activeLine.emotionVectors = parseScriptCanvasMarkdownEmotionVector(payloads[payloads.length - 1], {
                    warnings,
                    context: `Line ${lineNumber}`,
                });
                activeLine.hasAnnotatedEmotion = true;
                annotatedEmotionCount += 1;
            }
            return;
        }

        if (activeSpeakerHeading) {
            const scene = ensureScene();
            const emotionVectors = payloads.length
                ? parseScriptCanvasMarkdownEmotionVector(payloads[payloads.length - 1], {
                    warnings,
                    context: `Line ${lineNumber}`,
                })
                : null;
            if (payloads.length) {
                annotatedEmotionCount += 1;
            }
            activeLine = {
                speakerLabel: activeSpeakerHeading,
                rawDialogue: visibleText.trim(),
                emotionVectors,
                hasAnnotatedEmotion: Boolean(payloads.length),
            };
            scene.lines.push(activeLine);
            return;
        }

        if (activeScene) {
            warnings.push(`Line ${lineNumber} was skipped because it is not a heading, Speaker: text line, or supported speaker heading.`);
        }
    });

    const importedChapters = chapters
        .map((chapter, chapterIndex) => {
            const scenes = (chapter.scenes || [])
                .map((scene, sceneIndex) => {
                    const spokenLines = (scene.lines || []).filter((line) => (
                        line.speakerLabel && cleanScriptCanvasDialogueForTts(line.rawDialogue)
                    ));
                    const content = spokenLines
                        .map((line) => `${line.speakerLabel}: ${line.rawDialogue}`.trim())
                        .join('\n');
                    const detectedEmotions = spokenLines.map((line) => buildMarkdownEmotionEntry(
                        line,
                        line.emotionVectors || Array.from({ length: SCRIPT_CANVAS_EMOTION_KEYS.length }, () => 0),
                        line.hasAnnotatedEmotion ? 'markdown' : 'markdown-default',
                    ));
                    return {
                        id: scene.id,
                        title: scene.title || `Scene ${sceneIndex + 1}`,
                        content,
                        detectedEmotions,
                        autoDetectedEmotionWeight: 1,
                        timelineProjectId: null,
                        timelineSyncState: null,
                    };
                })
                .filter((scene) => scene.content.trim());

            return {
                id: chapter.id,
                title: chapter.title || `Chapter ${chapterIndex + 1}`,
                scenes,
                selectedSceneId: scenes[0]?.id || null,
            };
        })
        .filter((chapter) => chapter.scenes.length);

    const firstScene = importedChapters[0]?.scenes?.[0] || null;
    const lineCount = importedChapters.reduce((total, chapter) => (
        total + (chapter.scenes || []).reduce((sceneTotal, scene) => (
            sceneTotal + String(scene.content || '').split(/\r?\n/).filter(Boolean).length
        ), 0)
    ), 0);

    return {
        title: title || 'Imported Markdown Script',
        chapters: importedChapters,
        selectedChapterId: importedChapters[0]?.id || null,
        selectedSceneId: firstScene?.id || null,
        scriptText: firstScene?.content || '',
        lineCount,
        sceneCount: importedChapters.reduce((total, chapter) => total + (chapter.scenes || []).length, 0),
        chapterCount: importedChapters.length,
        annotatedEmotionCount,
        targets: extractScriptCanvasEpisodeTargets(`${title} ${String(markdownText || '').slice(0, 2000)}`),
        warnings,
    };
}

const IndexTTSAppClass = globalThis.IndexTTSApp;

if (IndexTTSAppClass?.prototype) {
    IndexTTSAppClass.prototype.importScriptCanvasMarkdownFile = async function(file) {
        if (!file) {
            this.showNotification?.('Warning', 'Choose a Markdown script file first.', 'warning');
            return null;
        }
        const markdownText = await file.text();
        return this.importScriptCanvasMarkdownText(markdownText, { filename: file.name || '' });
    };

    IndexTTSAppClass.prototype.importScriptCanvasMarkdownText = async function(markdownText, options = {}) {
        const importResult = parseScriptCanvasMarkdownImport(markdownText);
        if (!importResult.lineCount || !importResult.chapters.length) {
            this.showNotification?.('Warning', 'That Markdown file did not include any Speaker: text lines or supported speaker headings.', 'warning');
            return importResult;
        }

        this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters?.(importResult.chapters) || importResult.chapters;
        this.scriptCanvasState.selectedScriptCanvasChapterId = importResult.selectedChapterId;
        this.scriptCanvasState.selectedScriptCanvasSceneId = importResult.selectedSceneId;
        this.scriptCanvasState.scriptCanvasPendingRewrite = null;
        this.scriptCanvasState.scriptCanvasEpisodeOutline = null;
        this.scriptCanvasState.scriptCanvasEpisodeTargets = {
            ...(this.scriptCanvasState.scriptCanvasEpisodeTargets || {}),
            ...(importResult.targets || {}),
            totalSceneCount: importResult.sceneCount,
        };

        this.loadSelectedScriptCanvasChapterIntoEditor?.({ focusEditor: false });
        const voiceReadiness = this.getScriptCanvasVoiceReadiness?.({ chapters: this.scriptCanvasState.scriptCanvasChapters }) || {
            roleLabels: [],
            missingLabels: [],
            missingCount: 0,
            readyCount: 0,
            totalCount: 0,
        };
        this.scriptCanvasState.scriptCanvasImportVoicePrompt = voiceReadiness.missingCount > 0
            ? {
                title: 'Script imported',
                sourceTitle: importResult.title || options.filename || 'Imported script',
                roleLabels: voiceReadiness.roleLabels || [],
                missingLabels: voiceReadiness.missingLabels || [],
                readyCount: voiceReadiness.readyCount || 0,
                totalCount: voiceReadiness.totalCount || 0,
                dismissed: false,
            }
            : null;
        this.renderScriptCanvasChapterList?.();
        this.renderScriptCanvasPendingRewrite?.();
        this.renderScriptCanvasLinePreview?.();
        this.renderScriptCanvasCastOptions?.();
        this.updateScriptCanvasSelectionStatus?.();
        this.refreshStudioShell?.();
        this.syncScriptCanvasTimelineForActiveChapter?.().catch((error) => {
            console.error('Failed to sync Script Canvas timeline after Markdown import:', error);
        });
        this.scheduleDraftSessionPersist?.(0);

        const warningSummary = importResult.warnings.length
            ? ` ${importResult.warnings.slice(0, 2).join(' ')}`
            : '';
        this.appendScriptCanvasChatMessage?.(
            'assistant',
            `Imported "${importResult.title}" from Markdown: ${importResult.chapterCount} chapters, ${importResult.sceneCount} scenes, ${importResult.lineCount} lines, ${importResult.annotatedEmotionCount} emotion rows.${voiceReadiness.missingCount ? ` ${voiceReadiness.missingCount} voice role${voiceReadiness.missingCount === 1 ? '' : 's'} need prepared voices before generation.` : ''}${warningSummary}`,
            voiceReadiness.missingCount
                ? [
                    { label: 'Assign Voices', action: 'assign-voices' },
                    { label: 'Place Active Scene', action: 'place-timeline' },
                    { label: 'Build Full Episode Timeline', action: 'build-episode-timeline' },
                ]
                : [
                    { label: 'Place Active Scene', action: 'place-timeline' },
                    { label: 'Build Full Episode Timeline', action: 'build-episode-timeline' },
                    { label: 'Generate Audio', action: 'generate-audio' },
                ],
        );
        this.showNotification?.(
            'Success',
            voiceReadiness.missingCount
                ? `Imported ${importResult.lineCount} lines. Assign prepared voices to ${voiceReadiness.missingCount} role${voiceReadiness.missingCount === 1 ? '' : 's'} before generation.`
                : `Imported ${importResult.lineCount} lines and ${importResult.annotatedEmotionCount} emotion rows from Markdown.`,
            'success',
        );

        const autosaveTitle = importResult.title || options.filename || 'Imported Markdown Script';
        if (typeof this.autosaveCurrentProject === 'function') {
            await this.autosaveCurrentProject({
                title: autosaveTitle,
                reason: 'Imported Markdown script',
                onlySetTitleIfBlank: false,
            });
        }

        return importResult;
    };
}
