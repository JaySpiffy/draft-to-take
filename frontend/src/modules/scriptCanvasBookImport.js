// Audiobook Canvas import helpers: split long books into page-sized Script Canvas units.

import {
    createScriptCanvasCollectionId,
} from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';

const BOOK_IMPORT_DEFAULT_WORDS_PER_PAGE = 650;
const BOOK_IMPORT_MIN_WORDS_PER_PAGE = 250;
const BOOK_IMPORT_MAX_WORDS_PER_PAGE = 1200;
const BOOK_IMPORT_NARRATION_MAX_WORDS = 24;

function countBookImportWords(text = '') {
    return (String(text || '').trim().match(/\b[\w'-]+\b/g) || []).length;
}

function normalizeBookImportWhitespace(text = '') {
    return String(text || '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{4,}/g, '\n\n\n')
        .trim();
}

function normalizeBookImportTargetWords(value = BOOK_IMPORT_DEFAULT_WORDS_PER_PAGE) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
        return BOOK_IMPORT_DEFAULT_WORDS_PER_PAGE;
    }
    return Math.max(BOOK_IMPORT_MIN_WORDS_PER_PAGE, Math.min(BOOK_IMPORT_MAX_WORDS_PER_PAGE, Math.round(numeric)));
}

function getBookImportHeading(line = '') {
    const cleaned = String(line || '')
        .replace(/^#{1,4}\s+/, '')
        .replace(/^\*{1,2}(.+?)\*{1,2}$/, '$1')
        .trim();
    if (!cleaned || cleaned.length > 120) {
        return '';
    }
    return /^(prologue|epilogue|chapter\s+[\divxlcdm]+|part\s+[\divxlcdm]+|book\s+[\divxlcdm]+)\b/i.test(cleaned)
        ? cleaned
        : '';
}

function splitLongParagraphForImport(paragraph = '', targetWords = BOOK_IMPORT_DEFAULT_WORDS_PER_PAGE) {
    const sentences = String(paragraph || '')
        .replace(/\s+/g, ' ')
        .match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) || [];
    const chunks = [];
    let current = [];
    let currentWords = 0;
    sentences.forEach((sentence) => {
        const trimmed = sentence.trim();
        if (!trimmed) {
            return;
        }
        const words = countBookImportWords(trimmed);
        if (current.length && currentWords + words > targetWords) {
            chunks.push(current.join(' ').trim());
            current = [];
            currentWords = 0;
        }
        current.push(trimmed);
        currentWords += words;
    });
    if (current.length) {
        chunks.push(current.join(' ').trim());
    }
    return chunks.length ? chunks : [String(paragraph || '').trim()].filter(Boolean);
}

function splitNarrationWordsEvenly(text = '', maxWords = BOOK_IMPORT_NARRATION_MAX_WORDS) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
        return [];
    }
    const chunkCount = Math.max(1, Math.ceil(words.length / maxWords));
    const targetChunkSize = Math.ceil(words.length / chunkCount);
    const chunks = [];
    for (let index = 0; index < words.length; index += targetChunkSize) {
        chunks.push(words.slice(index, index + targetChunkSize).join(' ').trim());
    }
    return chunks;
}

function splitLongNarrationSentence(sentence = '', maxWords = BOOK_IMPORT_NARRATION_MAX_WORDS) {
    const normalized = String(sentence || '').replace(/\s+/g, ' ').trim();
    if (!normalized || countBookImportWords(normalized) <= maxWords) {
        return normalized ? [normalized] : [];
    }

    const clauses = normalized
        .match(/[^,;:\u2013\u2014]+(?:[,;:\u2013\u2014]+|$)/g)
        ?.map((clause) => clause.trim())
        .filter(Boolean) || [];
    if (clauses.length < 2) {
        return splitNarrationWordsEvenly(normalized, maxWords);
    }

    const chunks = [];
    let current = [];
    let currentWords = 0;
    const flushCurrent = () => {
        if (current.length) {
            chunks.push(current.join(' ').trim());
            current = [];
            currentWords = 0;
        }
    };

    clauses.forEach((clause) => {
        const clauseWords = countBookImportWords(clause);
        if (clauseWords > maxWords) {
            flushCurrent();
            chunks.push(...splitNarrationWordsEvenly(clause, maxWords));
            return;
        }
        if (current.length && currentWords + clauseWords > maxWords) {
            flushCurrent();
        }
        current.push(clause);
        currentWords += clauseWords;
    });
    flushCurrent();

    if (chunks.length > 1) {
        const finalWords = countBookImportWords(chunks.at(-1));
        const previousWords = countBookImportWords(chunks.at(-2));
        if (finalWords < Math.max(4, Math.floor(maxWords * 0.25))
            && previousWords + finalWords <= Math.ceil(maxWords * 1.25)) {
            chunks.splice(-2, 2, `${chunks.at(-2)} ${chunks.at(-1)}`.trim());
        }
    }
    return chunks;
}

export function splitScriptCanvasBookIntoChapters(text = '') {
    const normalized = normalizeBookImportWhitespace(text);
    if (!normalized) {
        return [];
    }

    const lines = normalized.split('\n');
    const chapters = [];
    let currentTitle = '';
    let currentLines = [];

    const flushChapter = () => {
        const content = currentLines.join('\n').trim();
        if (!content) {
            return;
        }
        chapters.push({
            title: currentTitle || `Book Chapter ${chapters.length + 1}`,
            text: content,
            wordCount: countBookImportWords(content),
        });
        currentLines = [];
    };

    lines.forEach((line, index) => {
        const heading = getBookImportHeading(line);
        if (heading && (currentLines.some((item) => item.trim()) || chapters.length || index <= 3)) {
            const onlyFrontMatterTitle = !chapters.length
                && !currentTitle
                && currentLines.every((item) => {
                    const trimmed = item.trim();
                    return !trimmed || /^#{1,2}\s+/.test(trimmed);
                });
            if (onlyFrontMatterTitle) {
                currentLines = [];
                currentTitle = heading;
                return;
            }
            flushChapter();
            currentTitle = heading;
            return;
        }
        currentLines.push(line);
    });

    flushChapter();
    if (!chapters.length) {
        chapters.push({
            title: 'Imported Book',
            text: normalized,
            wordCount: countBookImportWords(normalized),
        });
    }
    return chapters;
}

export function splitScriptCanvasBookChapterIntoPages(text = '', targetWords = BOOK_IMPORT_DEFAULT_WORDS_PER_PAGE) {
    const normalizedTarget = normalizeBookImportTargetWords(targetWords);
    const paragraphs = normalizeBookImportWhitespace(text)
        .split(/\n{2,}/)
        .map((paragraph) => paragraph.trim())
        .filter(Boolean)
        .flatMap((paragraph) => (
            countBookImportWords(paragraph) > normalizedTarget * 1.35
                ? splitLongParagraphForImport(paragraph, normalizedTarget)
                : [paragraph]
        ));

    const pages = [];
    let current = [];
    let currentWords = 0;

    paragraphs.forEach((paragraph) => {
        const words = countBookImportWords(paragraph);
        if (current.length && currentWords + words > normalizedTarget) {
            const pageText = current.join('\n\n').trim();
            pages.push({
                text: pageText,
                wordCount: countBookImportWords(pageText),
            });
            current = [];
            currentWords = 0;
        }
        current.push(paragraph);
        currentWords += words;
    });

    if (current.length) {
        const pageText = current.join('\n\n').trim();
        pages.push({
            text: pageText,
            wordCount: countBookImportWords(pageText),
        });
    }

    return pages;
}

function splitNarrationIntoLines(text = '', maxWords = BOOK_IMPORT_NARRATION_MAX_WORDS) {
    const lines = [];
    const paragraphs = normalizeBookImportWhitespace(text)
        .split(/\n{2,}/)
        .map((paragraph) => paragraph.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim())
        .filter(Boolean);

    paragraphs.forEach((paragraph) => {
        const sentences = paragraph
            .match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g)
            ?.map((item) => item.trim())
            .filter(Boolean) || [];
        let current = [];
        let currentWords = 0;
        const flushCurrent = () => {
            if (current.length) {
                lines.push(current.join(' ').trim());
                current = [];
                currentWords = 0;
            }
        };

        sentences.forEach((sentence) => {
            const sentenceWords = countBookImportWords(sentence);
            if (sentenceWords > maxWords) {
                flushCurrent();
                lines.push(...splitLongNarrationSentence(sentence, maxWords));
                return;
            }
            if (current.length && currentWords + sentenceWords > maxWords) {
                flushCurrent();
            }
            current.push(sentence);
            currentWords += sentenceWords;
        });
        flushCurrent();
    });
    return lines;
}

export function formatScriptCanvasBookPageAsNarration(text = '', narratorLabel = 'Narrator') {
    const label = String(narratorLabel || '').trim() || 'Narrator';
    return splitNarrationIntoLines(text)
        .map((line) => `${label}: ${line}`)
        .join('\n');
}

function summarizeImportedBookPage(text = '') {
    const normalized = normalizeBookImportWhitespace(text).replace(/\n+/g, ' ');
    if (normalized.length <= 180) {
        return normalized;
    }
    return `${normalized.slice(0, 177).trim()}...`;
}

export function buildScriptCanvasBookImportChapters(options = {}) {
    const text = normalizeBookImportWhitespace(options.text || '');
    const targetWords = normalizeBookImportTargetWords(options.targetWords);
    const importMode = String(options.mode || 'preserve') === 'adapt' ? 'adapt' : 'preserve';
    const narratorLabel = String(options.narratorLabel || '').trim() || 'Narrator';
    const narratorVoiceFilename = String(options.narratorVoiceFilename || '').trim();
    const importId = options.importId || createScriptCanvasCollectionId('book-import');
    let runningPageNumber = 0;

    return splitScriptCanvasBookIntoChapters(text).map((chapter, chapterIndex) => {
        const pages = splitScriptCanvasBookChapterIntoPages(chapter.text, targetWords);
        const scenes = pages.map((page, pageIndex) => {
            runningPageNumber += 1;
            const title = `Page ${runningPageNumber}`;
            return {
                id: createScriptCanvasCollectionId('book-page'),
                title,
                content: importMode === 'preserve'
                    ? formatScriptCanvasBookPageAsNarration(page.text, narratorLabel)
                    : '',
                summary: summarizeImportedBookPage(page.text),
                narratorSetup: `Imported source page ${runningPageNumber}.`,
                targetLength: `${page.wordCount} source words`,
                sourceText: page.text,
                sourceWordCount: page.wordCount,
                sourcePageNumber: runningPageNumber,
                bookImportId: importId,
                bookImportMode: importMode,
                narratorLabel,
                narratorVoiceFilename,
                draftStatus: importMode === 'preserve' ? 'preserved' : 'source-ready',
                autoDetectedEmotionWeight: options.autoDetectedEmotionWeight,
                timelineProjectId: null,
                detectedEmotions: [],
                timelineSyncState: null,
                chapterIndex,
                sceneIndex: pageIndex,
            };
        });

        return {
            id: createScriptCanvasCollectionId('book-chapter'),
            title: chapter.title || `Book Chapter ${chapterIndex + 1}`,
            summary: summarizeImportedBookPage(chapter.text),
            scenes,
            selectedSceneId: scenes[0]?.id || null,
        };
    });
}

export function buildScriptCanvasBookPageDraftPrompt(options = {}) {
    const entry = options.entry || {};
    const scene = entry.scene || {};
    const chapter = entry.chapter || {};
    const previousScene = options.previousScene || null;
    const nextScene = options.nextScene || null;
    const narratorLabel = String(scene.narratorLabel || options.narratorLabel || '').trim() || 'Narrator';
    const mode = String(scene.bookImportMode || options.mode || 'adapt') === 'preserve' ? 'preserve' : 'adapt';
    const tone = String(options.tone || '').trim();
    const instructions = mode === 'preserve'
        ? 'Preserve the original wording closely. Only split into short, natural, TTS-safe rows.'
        : 'Adapt the source into polished audiobook narration while preserving events, continuity, and point of view.';

    return [
        `Draft this imported audiobook page for ${chapter.title || 'the current book chapter'} / ${scene.title || 'the current page'}.`,
        instructions,
        `Use "${narratorLabel}" as the default narrator label.`,
        'Return only clean Speaker: text rows. Do not include headings, markdown bullets, notes, or JSON.',
        'Keep each row speakable, usually 8 to 22 words, with natural breath points.',
        'Use character speaker labels only when the source clearly contains spoken dialogue.',
        tone ? `Tone: ${tone}.` : '',
        previousScene?.summary ? `Previous page context: ${previousScene.summary}` : '',
        nextScene?.summary ? `Next page context: ${nextScene.summary}` : '',
        'SOURCE PAGE:',
        scene.sourceText || '',
    ].filter(Boolean).join('\n\n');
}

IndexTTSApp.prototype.setupScriptCanvasBookImportEvents = function() {
    if (this.scriptCanvasState.scriptCanvasBookImportEventsBound) {
        return;
    }
    this.scriptCanvasState.scriptCanvasBookImportEventsBound = true;

    const fileInput = document.getElementById('script-canvas-book-file');
    const uploadButton = document.getElementById('script-canvas-upload-book-btn');
    const narratorVoiceButton = document.getElementById('script-canvas-book-narrator-voice-btn');
    const narratorInput = document.getElementById('script-canvas-book-narrator');
    const importButton = document.getElementById('script-canvas-book-import-btn');
    const draftCurrentButton = document.getElementById('script-canvas-book-draft-current-btn');
    const draftMissingButton = document.getElementById('script-canvas-book-draft-missing-btn');

    fileInput?.addEventListener('change', () => {
        const file = fileInput.files?.[0] || null;
        if (!file) {
            return;
        }
        file.text().then((text) => {
            this.handleScriptCanvasBookFileLoaded?.(file, text).catch((error) => {
                console.error('Failed to process uploaded audiobook source:', error);
                this.setScriptCanvasBookImportStatus?.('Upload succeeded, but the audiobook import/draft pipeline failed. Check the notification for details.');
                this.showNotification?.('Error', error.message || 'Could not process that uploaded book.', 'error');
            });
            fileInput.value = '';
        }).catch((error) => {
            console.error('Failed to read audiobook source file:', error);
            this.showNotification?.('Error', 'Could not read that book file.', 'error');
        });
    });

    importButton?.addEventListener('click', () => {
        this.importScriptCanvasBookText?.();
    });

    uploadButton?.addEventListener('click', () => {
        this.openScriptCanvasBookUploadPicker?.();
    });

    narratorVoiceButton?.addEventListener('click', () => {
        const narratorLabel = String(narratorInput?.value || '').trim() || 'Narrator';
        this.openScriptCanvasVoiceAssignmentModal?.(narratorLabel);
    });

    narratorInput?.addEventListener('input', () => {
        const narratorLabel = String(narratorInput.value || '').trim() || 'Narrator';
        this.scriptCanvasState.scriptCanvasBookImportState = {
            ...(this.scriptCanvasState.scriptCanvasBookImportState || {}),
            narratorLabel,
        };
        this.renderScriptCanvasBookNarratorVoicePicker?.();
    });

    draftCurrentButton?.addEventListener('click', () => {
        this.draftCurrentScriptCanvasBookPage?.().catch((error) => {
            console.error('Failed to draft current audiobook page:', error);
            this.showNotification?.('Error', error.message || 'Failed to draft current audiobook page.', 'error');
        });
    });

    draftMissingButton?.addEventListener('click', () => {
        this.draftMissingScriptCanvasBookPages?.().catch((error) => {
            console.error('Failed to draft missing audiobook pages:', error);
            this.showNotification?.('Error', error.message || 'Failed to draft missing audiobook pages.', 'error');
        });
    });
};

IndexTTSApp.prototype.focusScriptCanvasBookImportPanel = function() {
    this.setScriptCanvasCreativeMode?.('audiobook');
    this.setStudioToolMode?.('chapters');
    this.renderScriptCanvasBookImportPanel?.();
    const source = document.getElementById('script-canvas-book-source');
    source?.focus();
};

IndexTTSApp.prototype.openScriptCanvasBookUploadPicker = function() {
    this.focusScriptCanvasBookImportPanel?.();
    const fileInput = document.getElementById('script-canvas-book-file');
    if (!fileInput) {
        this.showNotification?.('Error', 'Book upload input is missing from the page.', 'error');
        return;
    }
    fileInput.click();
};

IndexTTSApp.prototype.setScriptCanvasBookImportStatus = function(message = '') {
    const status = document.getElementById('script-canvas-book-import-status');
    const cleanMessage = String(message || '').trim();
    this.scriptCanvasState.scriptCanvasBookImportState = {
        ...(this.scriptCanvasState.scriptCanvasBookImportState || {}),
        pipelineStatus: cleanMessage,
    };
    if (status && cleanMessage) {
        status.textContent = cleanMessage;
    }
};

IndexTTSApp.prototype.handleScriptCanvasBookFileLoaded = async function(file, text = '') {
    const source = document.getElementById('script-canvas-book-source');
    if (source) {
        source.value = text;
    }

    const loadedWords = countBookImportWords(text);
    this.scriptCanvasState.scriptCanvasBookImportState = {
        ...(this.scriptCanvasState.scriptCanvasBookImportState || {}),
        filename: file?.name || '',
        loadedWords,
        pipelineStatus: `Loaded ${loadedWords} words. Importing audiobook pages now...`,
    };
    this.renderScriptCanvasBookImportPanel?.();

    const result = this.importScriptCanvasBookText?.({ triggeredByUpload: true });
    if (!result?.pageCount) {
        return null;
    }

    if (result.mode === 'adapt') {
        this.setScriptCanvasBookImportStatus?.(`Imported ${result.pageCount} pages. Qwen is drafting page-by-page now...`);
        await this.draftMissingScriptCanvasBookPages?.();
        this.setScriptCanvasBookImportStatus?.(`Qwen finished drafting ${result.pageCount} audiobook page${result.pageCount === 1 ? '' : 's'}. Review the pages, then place them on the timeline.`);
    } else {
        this.setScriptCanvasBookImportStatus?.(`Imported ${result.pageCount} pages in Preserve mode. No Qwen rewrite needed; pages are ready for review.`);
    }

    return result;
};

IndexTTSApp.prototype.getScriptCanvasBookNarratorAssignment = function() {
    const narratorInput = document.getElementById('script-canvas-book-narrator');
    const narratorLabel = String(
        narratorInput?.value
        || this.scriptCanvasState.scriptCanvasBookImportState?.narratorLabel
        || 'Narrator'
    ).trim() || 'Narrator';
    const assigned = this.getScriptCanvasAssignedVoiceForLabel?.(narratorLabel) || null;
    return { narratorLabel, assigned };
};

IndexTTSApp.prototype.renderScriptCanvasBookNarratorVoicePicker = function() {
    const name = document.getElementById('script-canvas-book-narrator-voice-name');
    const detail = document.getElementById('script-canvas-book-narrator-voice-detail');
    const button = document.getElementById('script-canvas-book-narrator-voice-btn');
    if (!name || !detail || !button) {
        return;
    }
    const { narratorLabel, assigned } = this.getScriptCanvasBookNarratorAssignment?.() || {
        narratorLabel: 'Narrator',
        assigned: null,
    };
    const voiceLabel = assigned?.assignedVoiceLabel || assigned?.label || assigned?.filename || '';
    name.textContent = voiceLabel || 'No prepared voice assigned';
    detail.textContent = assigned?.filename
        ? `${narratorLabel} will use ${assigned.filename}`
        : `Choose and test a prepared voice for ${narratorLabel}.`;
    button.innerHTML = assigned?.filename
        ? '<i class="fas fa-diagram-project"></i> Change narrator voice'
        : '<i class="fas fa-diagram-project"></i> Choose narrator voice';
    this.scriptCanvasState.scriptCanvasBookImportState = {
        ...(this.scriptCanvasState.scriptCanvasBookImportState || {}),
        narratorLabel,
        narratorVoiceLabel: voiceLabel,
        narratorVoiceFilename: assigned?.filename || '',
    };
};

IndexTTSApp.prototype.renderScriptCanvasBookImportPanel = function() {
    const section = document.getElementById('script-canvas-book-import-section');
    this.updateScriptCanvasAudiobookOnlyControls?.();
    if (!section) {
        return;
    }
    const isAudiobook = this.isScriptCanvasAudiobookMode?.() === true;
    section.hidden = !isAudiobook;
    if (!isAudiobook) {
        return;
    }
    this.renderScriptCanvasBookNarratorVoicePicker?.();

    const entries = this.getScriptCanvasFlatSceneEntries?.() || [];
    const importedPages = entries.filter((entry) => String(entry.scene?.sourceText || '').trim());
    const draftedPages = importedPages.filter((entry) => String(entry.scene?.content || '').trim());
    const countBadge = document.getElementById('script-canvas-book-import-count');
    if (countBadge) {
        countBadge.textContent = importedPages.length
            ? `${draftedPages.length}/${importedPages.length} pages drafted`
            : 'No book loaded';
    }
    const status = document.getElementById('script-canvas-book-import-status');
    if (status) {
        const activeScene = this.getSelectedScriptCanvasScene?.();
        if (this.scriptCanvasState.scriptCanvasBookImportState?.pipelineStatus) {
            status.textContent = this.scriptCanvasState.scriptCanvasBookImportState.pipelineStatus;
        } else if (activeScene?.sourceText) {
            status.textContent = `Active page ${activeScene.sourcePageNumber || ''}: ${activeScene.sourceWordCount || countBookImportWords(activeScene.sourceText)} source words. ${activeScene.content ? 'Draft text is ready.' : 'Draft this page when you are ready.'}`;
        } else if (this.scriptCanvasState.scriptCanvasBookImportState?.loadedWords) {
            status.textContent = `Loaded ${this.scriptCanvasState.scriptCanvasBookImportState.loadedWords} words. Import as pages when ready.`;
        } else {
            status.textContent = 'Audiobook mode can import a whole book without sending the whole book to the model at once.';
        }
    }
};

IndexTTSApp.prototype.openScriptCanvasBookImportPanel = function() {
    this.focusScriptCanvasBookImportPanel?.();
    this.appendScriptCanvasChatMessage?.('assistant', 'Book Import is ready. Upload a TXT/Markdown file to start the page import automatically, or paste source text and import when ready.', [
        { label: 'Upload Book File', action: 'upload-book-file' },
        { label: 'Paste Book Text', action: 'focus-book-import' },
        { label: 'Import As Pages', action: 'import-book-pages' },
        { label: 'Draft From Story Notes', action: 'focus-prompt', prompt: 'Draft an audiobook page from this story idea: ' },
    ]);
};

IndexTTSApp.prototype.importScriptCanvasBookText = function(options = {}) {
    const source = document.getElementById('script-canvas-book-source');
    const mode = document.getElementById('script-canvas-book-import-mode')?.value || 'preserve';
    const targetWords = document.getElementById('script-canvas-book-target-words')?.value || BOOK_IMPORT_DEFAULT_WORDS_PER_PAGE;
    const narratorLabel = String(document.getElementById('script-canvas-book-narrator')?.value || '').trim() || 'Narrator';
    const narratorVoiceChoice = this.getScriptCanvasAssignedVoiceForLabel?.(narratorLabel) || null;
    const narratorVoiceLabel = narratorVoiceChoice?.assignedVoiceLabel || narratorVoiceChoice?.label || '';
    const narratorVoiceFilename = narratorVoiceChoice?.filename || '';
    const text = source?.value || '';

    if (!text.trim()) {
        this.showNotification?.('Warning', 'Upload or paste book text before importing.', 'warning');
        return null;
    }

    this.setScriptCanvasCreativeMode?.('audiobook', { persist: true });
    const importId = createScriptCanvasCollectionId('book-import');
    const chapters = buildScriptCanvasBookImportChapters({
        text,
        mode,
        targetWords,
        narratorLabel,
        narratorVoiceFilename,
        importId,
        autoDetectedEmotionWeight: this.getScriptCanvasAutoDetectedEmotionWeightDefault?.(),
    });
    const pageCount = chapters.reduce((total, chapter) => total + (chapter.scenes?.length || 0), 0);
    if (!pageCount) {
        this.showNotification?.('Warning', 'No readable audiobook pages were found in that text.', 'warning');
        return null;
    }

    this.scriptCanvasState.scriptCanvasBookImportState = {
        importId,
        mode,
        narratorLabel,
        narratorVoiceLabel,
        narratorVoiceFilename,
        targetWords: normalizeBookImportTargetWords(targetWords),
        chapterCount: chapters.length,
        pageCount,
        importedAt: new Date().toISOString(),
        pipelineStatus: options.triggeredByUpload
            ? `Uploaded ${this.scriptCanvasState.scriptCanvasBookImportState?.filename || 'book'} and imported ${pageCount} page-sized section${pageCount === 1 ? '' : 's'}.`
            : '',
    };
    this.scriptCanvasState.scriptCanvasChapters = chapters;
    if (narratorVoiceChoice?.filename) {
        const narratorKey = this.normalizeScriptCanvasSpeakerKey?.(narratorLabel);
        if (narratorKey) {
            this.scriptCanvasState.scriptCanvasVoiceAssignments = {
                ...(this.getScriptCanvasVoiceAssignments?.() || {}),
                [narratorKey]: {
                    speakerLabel: narratorLabel,
                    filename: narratorVoiceChoice.filename,
                    voiceLabel: narratorVoiceChoice.label,
                },
            };
            this.rememberScriptCanvasRecentCast?.(narratorVoiceChoice.label);
        }
    }
    this.scriptCanvasState.selectedScriptCanvasChapterId = chapters[0]?.id || null;
    this.scriptCanvasState.selectedScriptCanvasSceneId = chapters[0]?.scenes?.[0]?.id || null;
    this.loadSelectedScriptCanvasChapterIntoEditor?.({ focusEditor: false });
    this.renderScriptCanvasChapterList?.();
    this.renderScriptCanvasLinePreview?.();
    this.updateScriptCanvasSelectionStatus?.();
    this.renderScriptCanvasBookImportPanel?.();
    this.scheduleDraftSessionPersist?.();
    this.autosaveScriptCanvasProject?.({
        scriptText: this.getScriptCanvasCombinedText?.() || '',
        reason: 'Autosaved imported audiobook pages',
    }).catch((error) => {
        console.warn('Failed to autosave imported audiobook pages:', error);
    });

    this.appendScriptCanvasChatMessage?.(
        'assistant',
        `Imported ${chapters.length} book chapter${chapters.length === 1 ? '' : 's'} into ${pageCount} page-sized section${pageCount === 1 ? '' : 's'}.`,
        [
            mode === 'adapt'
                ? { label: 'Draft Current Page', action: 'draft-current-book-page' }
                : { label: 'Place Active Scene', action: 'place-timeline' },
            { label: 'Draft Missing Pages', action: 'draft-missing-book-pages' },
            { label: 'Detect Active Scene Emotions', action: 'detect-emotions' },
        ],
    );
    this.showNotification?.('Success', `Imported ${pageCount} audiobook page${pageCount === 1 ? '' : 's'}.`, 'success');
    return {
        chapters,
        pageCount,
        chapterCount: chapters.length,
        mode,
        narratorLabel,
        narratorVoiceFilename,
    };
};

IndexTTSApp.prototype.updateScriptCanvasBookPageDraftState = function(chapterId, sceneId, patch = {}) {
    this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters().map((chapter) => {
        if (chapter.id !== chapterId) {
            return chapter;
        }
        return {
            ...chapter,
            scenes: (chapter.scenes || []).map((scene) => (
                scene.id === sceneId
                    ? { ...scene, ...patch }
                    : scene
            )),
            selectedSceneId: sceneId,
        };
    });
};

IndexTTSApp.prototype.getScriptCanvasBookPageEntryContext = function(entry = {}) {
    const entries = this.getScriptCanvasFlatSceneEntries?.() || [];
    const index = entries.findIndex((candidate) => (
        candidate.chapter?.id === entry.chapter?.id
        && candidate.scene?.id === entry.scene?.id
    ));
    return {
        index,
        previousScene: index > 0 ? entries[index - 1]?.scene || null : null,
        nextScene: index >= 0 ? entries[index + 1]?.scene || null : null,
        entries,
    };
};

IndexTTSApp.prototype.draftScriptCanvasBookPageEntry = async function(entry, signal) {
    if (!entry?.chapter?.id || !entry?.scene?.id || !String(entry.scene?.sourceText || '').trim()) {
        throw new Error('Select an imported audiobook page before drafting.');
    }

    this.scriptCanvasState.selectedScriptCanvasChapterId = entry.chapter.id;
    this.scriptCanvasState.selectedScriptCanvasSceneId = entry.scene.id;
    this.loadSelectedScriptCanvasChapterIntoEditor?.({ focusEditor: false });

    const context = this.getScriptCanvasBookPageEntryContext(entry);
    const prompt = buildScriptCanvasBookPageDraftPrompt({
        entry,
        previousScene: context.previousScene,
        nextScene: context.nextScene,
        tone: document.getElementById('script-canvas-tone')?.value?.trim() || '',
        narratorLabel: this.scriptCanvasState.scriptCanvasBookImportState?.narratorLabel || 'Narrator',
    });
    const details = await this.requestScriptCanvasDraft({
        user_prompt: prompt,
        current_script: entry.scene.content || '',
        ...this.collectScriptCanvasRequestContext(),
        current_chapter_title: entry.chapter.title || '',
        current_scene_title: entry.scene.title || '',
        source_page_number: entry.scene.sourcePageNumber || context.index + 1,
        source_word_count: entry.scene.sourceWordCount || countBookImportWords(entry.scene.sourceText),
    }, { signal });
    this.trackScriptAssistantRuntimeFromResult?.(details);

    const draftedText = details.script_text || details.scriptText || details.text || '';
    this.setScriptCanvasSceneContent(entry.chapter.id, entry.scene.id, draftedText);
    this.updateScriptCanvasBookPageDraftState(entry.chapter.id, entry.scene.id, {
        draftStatus: 'drafted',
        draftedAt: new Date().toISOString(),
    });
    return {
        ...details,
        draftedText,
    };
};

IndexTTSApp.prototype.draftCurrentScriptCanvasBookPage = async function() {
    const activeChapter = this.getSelectedScriptCanvasChapter?.();
    const activeScene = this.getSelectedScriptCanvasScene?.(activeChapter);
    const entry = {
        chapter: activeChapter,
        scene: activeScene,
        chapterIndex: this.normalizeScriptCanvasChapters().findIndex((chapter) => chapter.id === activeChapter?.id),
        sceneIndex: Array.isArray(activeChapter?.scenes)
            ? activeChapter.scenes.findIndex((scene) => scene.id === activeScene?.id)
            : -1,
    };

    if (!activeScene?.sourceText) {
        this.showNotification?.('Warning', 'Select an imported audiobook page before drafting.', 'warning');
        return;
    }

    await this.ensureScriptAssistantReady();
    const signal = this.startScriptCanvasAssistantRequest('book-draft');
    const controller = this.scriptCanvasState.scriptCanvasAbortController;
    try {
        this.appendScriptCanvasChatMessage?.('user', `Draft audiobook page ${activeScene.sourcePageNumber || ''}: ${activeScene.title || 'current page'}.`);
        const details = await this.draftScriptCanvasBookPageEntry(entry, signal);
        const editor = document.getElementById('script-canvas-editor');
        if (editor) {
            editor.value = details.draftedText || '';
        }
        this.renderScriptCanvasChapterList?.();
        this.renderScriptCanvasLinePreview?.();
        this.scheduleDraftSessionPersist?.();
        await this.autosaveScriptCanvasProject?.({
            scriptText: this.getScriptCanvasCombinedText?.() || '',
            reason: 'Autosaved drafted audiobook page',
        });
        this.appendScriptCanvasChatMessage?.('assistant', `Audiobook page drafted with ${details.line_count || 0} lines.`, [
            { label: 'Draft Next Page', action: 'draft-next-book-page' },
            { label: 'Place Active Scene', action: 'place-timeline' },
            { label: 'Detect Active Scene Emotions', action: 'detect-emotions' },
        ]);
        this.showNotification?.('Success', 'Audiobook page drafted.', 'success');
    } finally {
        this.finishScriptCanvasAssistantRequest(controller);
    }
};

IndexTTSApp.prototype.draftNextScriptCanvasBookPage = async function() {
    const activeChapter = this.getSelectedScriptCanvasChapter?.();
    const activeScene = this.getSelectedScriptCanvasScene?.(activeChapter);
    const entries = this.getScriptCanvasFlatSceneEntries?.() || [];
    const currentIndex = entries.findIndex((entry) => entry.chapter?.id === activeChapter?.id && entry.scene?.id === activeScene?.id);
    const nextEntry = entries.slice(Math.max(0, currentIndex + 1)).find((entry) => String(entry.scene?.sourceText || '').trim());
    if (!nextEntry) {
        this.showNotification?.('Info', 'There is no next imported audiobook page.', 'info');
        return;
    }
    this.scriptCanvasState.selectedScriptCanvasChapterId = nextEntry.chapter.id;
    this.scriptCanvasState.selectedScriptCanvasSceneId = nextEntry.scene.id;
    this.loadSelectedScriptCanvasChapterIntoEditor?.({ focusEditor: false });
    await this.draftCurrentScriptCanvasBookPage();
};

IndexTTSApp.prototype.draftMissingScriptCanvasBookPages = async function() {
    const entries = (this.getScriptCanvasFlatSceneEntries?.() || [])
        .filter((entry) => String(entry.scene?.sourceText || '').trim() && !String(entry.scene?.content || '').trim());
    if (!entries.length) {
        this.appendScriptCanvasChatMessage?.('assistant', 'All imported audiobook pages already have draft text.', [
            { label: 'Build Full Episode Timeline', action: 'build-episode-timeline' },
            { label: 'Generate Audio', action: 'generate-audio' },
        ]);
        return;
    }

    await this.ensureScriptAssistantReady();
    const signal = this.startScriptCanvasAssistantRequest('book-draft-missing');
    const controller = this.scriptCanvasState.scriptCanvasAbortController;
    try {
        this.appendScriptCanvasChatMessage?.('user', `Draft ${entries.length} imported audiobook page${entries.length === 1 ? '' : 's'} from their source text.`);
        for (const entry of entries) {
            if (signal.aborted) {
                throw new DOMException('Script Canvas request stopped', 'AbortError');
            }
            const details = await this.draftScriptCanvasBookPageEntry(entry, signal);
            this.appendScriptCanvasChatMessage?.(
                'assistant',
                `${entry.chapter.title || 'Book Chapter'} / ${entry.scene.title || 'Page'} drafted with ${details.line_count || 0} lines.`,
            );
        }
        this.loadSelectedScriptCanvasChapterIntoEditor?.({ focusEditor: false });
        this.renderScriptCanvasChapterList?.();
        this.renderScriptCanvasLinePreview?.();
        this.scheduleDraftSessionPersist?.();
        await this.autosaveScriptCanvasProject?.({
            scriptText: this.getScriptCanvasCombinedText?.() || '',
            reason: 'Autosaved drafted audiobook pages',
        });
        this.appendScriptCanvasChatMessage?.('assistant', 'Imported audiobook pages are drafted.', [
            { label: 'Build Full Episode Timeline', action: 'build-episode-timeline' },
            { label: 'Generate Audio', action: 'generate-audio' },
        ]);
        this.showNotification?.('Success', 'Missing audiobook pages drafted.', 'success');
    } finally {
        this.finishScriptCanvasAssistantRequest(controller);
    }
};
