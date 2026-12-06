import { createScriptCanvasCollectionId } from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';
import { SCRIPT_CANVAS_CREATIVE_MODES } from './scriptCanvasAssistantShared.js';

IndexTTSApp.prototype.normalizeScriptCanvasCreativeMode = function(mode = '') {
    const value = String(mode || '').trim().toLowerCase().replace(/_/g, '-');
    if (['book', 'audiobook-canvas', 'audio-book', 'narration', 'narrative'].includes(value)) {
        return 'audiobook';
    }
    if (['talk', 'monologue', 'presentation', 'lecture', 'speech-canvas'].includes(value)) {
        return 'speech';
    }
    if (Object.prototype.hasOwnProperty.call(SCRIPT_CANVAS_CREATIVE_MODES, value)) {
        return value;
    }
    return 'script';
};

IndexTTSApp.prototype.getScriptCanvasCreativeMode = function() {
    return this.normalizeScriptCanvasCreativeMode(this.scriptCanvasState.scriptCanvasCreativeMode || 'script');
};

IndexTTSApp.prototype.getScriptCanvasCreativeModeDescriptor = function(mode = this.getScriptCanvasCreativeMode?.() || 'script') {
    const normalized = this.normalizeScriptCanvasCreativeMode(mode);
    return SCRIPT_CANVAS_CREATIVE_MODES[normalized] || SCRIPT_CANVAS_CREATIVE_MODES.script;
};

IndexTTSApp.prototype.isScriptCanvasAudiobookMode = function() {
    return this.getScriptCanvasCreativeMode?.() === 'audiobook';
};

IndexTTSApp.prototype.updateScriptCanvasAudiobookOnlyControls = function() {
    const isAudiobook = this.isScriptCanvasAudiobookMode?.() === true;
    document.querySelectorAll('.script-canvas-audiobook-only').forEach((element) => {
        element.hidden = !isAudiobook;
        element.setAttribute('aria-hidden', isAudiobook ? 'false' : 'true');
        if ('disabled' in element) {
            element.disabled = !isAudiobook;
        }
    });
};

IndexTTSApp.prototype.applyScriptCanvasCreativeModeUi = function() {
    const descriptor = this.getScriptCanvasCreativeModeDescriptor();
    const mode = descriptor.mode;
    document.body.dataset.scriptCanvasCreativeMode = mode;
    this.updateScriptCanvasAudiobookOnlyControls?.();

    const modeSelect = document.getElementById('script-canvas-mode-select');
    if (modeSelect) {
        modeSelect.value = mode;
    }
    const modeSummary = document.getElementById('script-canvas-mode-summary');
    if (modeSummary) {
        modeSummary.textContent = descriptor.summary;
    }
    const modeBadge = document.getElementById('script-canvas-mode-badge');
    if (modeBadge) {
        modeBadge.textContent = descriptor.title;
    }
    const structureLabel = document.getElementById('script-canvas-structure-label');
    if (structureLabel) {
        structureLabel.textContent = `${descriptor.chapterPlural} -> ${descriptor.scenePlural}`;
    }
    const chapterLabel = document.getElementById('script-canvas-chapter-title-label');
    if (chapterLabel) {
        chapterLabel.textContent = descriptor.chapterLabel;
    }
    const sceneLabel = document.getElementById('script-canvas-scene-title-label');
    if (sceneLabel) {
        sceneLabel.textContent = descriptor.sceneLabel;
    }
    const chapterInput = document.getElementById('script-canvas-chapter-title');
    if (chapterInput) {
        chapterInput.placeholder = descriptor.chapterPlaceholder;
    }
    const sceneInput = document.getElementById('script-canvas-title');
    if (sceneInput) {
        sceneInput.placeholder = descriptor.scenePlaceholder;
    }
    const toneInput = document.getElementById('script-canvas-tone');
    if (toneInput) {
        toneInput.placeholder = descriptor.tonePlaceholder;
    }
    const promptInput = document.getElementById('script-canvas-user-prompt');
    if (promptInput) {
        promptInput.placeholder = descriptor.promptPlaceholder;
    }
    const structureHeading = document.getElementById('script-canvas-structure-heading');
    if (structureHeading) {
        structureHeading.textContent = descriptor.chapterPlural;
    }
    const addSceneButton = document.getElementById('script-canvas-add-scene-btn');
    if (addSceneButton) {
        addSceneButton.innerHTML = `<i class="fas fa-plus"></i> ${descriptor.sceneNoun}`;
        addSceneButton.title = `Add ${descriptor.sceneNoun.toLowerCase()} to the active ${descriptor.chapterNoun.toLowerCase()}`;
    }
    const addChapterButton = document.getElementById('script-canvas-add-chapter-btn');
    if (addChapterButton) {
        addChapterButton.innerHTML = `<i class="fas fa-plus"></i> ${descriptor.chapterNoun}`;
        addChapterButton.title = `Add ${descriptor.chapterNoun.toLowerCase()} at the current position`;
    }
    const structureHelp = document.getElementById('script-canvas-structure-help');
    if (structureHelp) {
        structureHelp.textContent = descriptor.structureHelp;
    }
    const placeButton = document.getElementById('script-canvas-generate-lines-btn');
    if (placeButton) {
        placeButton.title = `Place the ${descriptor.unitNoun} on the timeline`;
    }
    const projectTimelineButton = document.getElementById('script-canvas-build-episode-timeline-btn');
    if (projectTimelineButton) {
        projectTimelineButton.title = `Build one timeline from the full ${descriptor.projectTimelineNoun}`;
    }
    const workflowPlaceStep = document.getElementById('script-canvas-workflow-place-step');
    if (workflowPlaceStep) {
        workflowPlaceStep.innerHTML = `<strong>2</strong> Place ${descriptor.unitNoun}`;
    }
    const generationNote = document.getElementById('script-canvas-generation-note');
    if (generationNote) {
        generationNote.innerHTML = `Use <strong>Place ${descriptor.activeUnitLabel}</strong> for one ${descriptor.unitNoun} or <strong>${descriptor.projectTimelineLabel}</strong> for the full ${descriptor.projectTimelineNoun}. Inline cues like <code>[[SFX: door slam | duration=1.5]]</code>, <code>[[AMBIENCE: quiet room tone | scene]]</code>, <code>[[MUSIC: low strings | duration=12]]</code>, and authored <code>&lt;!-- emotion: fear=0.2 --&gt;</code> are kept when you build audio.`;
    }
    this.applyStudioToolPanelState?.();
    this.setScriptCanvasBusyState?.(
        this.scriptCanvasState.scriptCanvasBusy,
        this.scriptCanvasState.scriptCanvasBusyActivity,
    );
    this.renderScriptCanvasBookImportPanel?.();
};

IndexTTSApp.prototype.setScriptCanvasCreativeMode = function(mode = 'script', options = {}) {
    const normalized = this.normalizeScriptCanvasCreativeMode(mode);
    this.scriptCanvasState.scriptCanvasCreativeMode = normalized;
    this.scriptCanvasState.scriptCanvasBrief = {
        ...(this.scriptCanvasState.scriptCanvasBrief || {}),
        workflow_mode: normalized,
        use_case: this.getScriptCanvasCreativeModeDescriptor(normalized).useCase,
    };
    if (options.persist !== false && typeof localStorage !== 'undefined') {
        try {
            localStorage.setItem('draftToTakeScriptCanvasCreativeMode', normalized);
        } catch (error) {
            console.warn('Failed to persist Script Canvas creative mode:', error);
        }
    }
    if (options.render !== false) {
        this.applyScriptCanvasCreativeModeUi?.();
        this.renderScriptCanvasChatMessages?.();
        this.refreshStudioShell?.();
    }
    this.scheduleDraftSessionPersist?.();
    return normalized;
};

IndexTTSApp.prototype.startScriptCanvasFlow = function(mode = 'script') {
    const creativeMode = this.normalizeScriptCanvasCreativeMode(mode);
    if (typeof this.startNewProject === 'function') {
        const started = this.startNewProject({ targetTab: 'script-canvas', creativeMode });
        if (started === false) {
            return false;
        }
    } else {
        this.setScriptCanvasCreativeMode(creativeMode);
        this.switchPage('studio', { targetTab: 'script-canvas' });
    }
    this.setScriptCanvasCreativeMode(creativeMode, { render: true });
    this.switchPage('studio', { targetTab: 'script-canvas' });
    return true;
};

IndexTTSApp.prototype.buildScriptCanvasStoryOutline = function() {
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || SCRIPT_CANVAS_CREATIVE_MODES.script;
    const chapters = this.normalizeScriptCanvasChapters();
    if (!chapters.length) {
        return '';
    }
    return chapters.map((chapter, chapterIndex) => {
        const chapterSummary = chapter.summary ? ` - ${chapter.summary}` : '';
        const sceneLines = (chapter.scenes || []).map((scene, sceneIndex) => {
            const bits = [
                `${sceneIndex + 1}. ${scene.title || `${descriptor.sceneNoun} ${sceneIndex + 1}`}`,
                scene.summary ? `summary: ${scene.summary}` : '',
                scene.narratorSetup ? `narrator: ${scene.narratorSetup}` : '',
                scene.targetLength ? `target: ${scene.targetLength}` : '',
                scene.content ? `drafted lines: ${this.parseScriptCanvasSpeakerLines(scene.content).length}` : 'not drafted',
            ].filter(Boolean);
            return `  - ${bits.join(' | ')}`;
        }).join('\n');
        return `${descriptor.chapterNoun} ${chapterIndex + 1}: ${chapter.title || `${descriptor.chapterNoun} ${chapterIndex + 1}`}${chapterSummary}\n${sceneLines}`;
    }).join('\n\n');
};

IndexTTSApp.prototype.getScriptCanvasUpcomingSceneTargets = function(chapterId = this.scriptCanvasState.selectedScriptCanvasChapterId, sceneId = this.scriptCanvasState.selectedScriptCanvasSceneId) {
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || SCRIPT_CANVAS_CREATIVE_MODES.script;
    const chapters = this.normalizeScriptCanvasChapters();
    const flatScenes = [];
    chapters.forEach((chapter, chapterIndex) => {
        (chapter.scenes || []).forEach((scene, sceneIndex) => {
            flatScenes.push({
                chapter,
                scene,
                chapterIndex,
                sceneIndex,
            });
        });
    });
    const activeIndex = flatScenes.findIndex((entry) => entry.chapter.id === chapterId && entry.scene.id === sceneId);
    if (activeIndex < 0) {
        return [];
    }
    return flatScenes.slice(activeIndex + 1, activeIndex + 5).map((entry) => {
        const summary = entry.scene.summary ? ` - ${entry.scene.summary}` : '';
        return `${descriptor.chapterNoun} ${entry.chapterIndex + 1}, ${descriptor.sceneNoun} ${entry.sceneIndex + 1}: ${entry.scene.title}${summary}`;
    });
};

IndexTTSApp.prototype.normalizeScriptCanvasProposedCharacterProfiles = function(profiles = []) {
    const source = Array.isArray(profiles) ? profiles : [];
    const seen = new Set();
    const voiceChoices = typeof this.getScriptCanvasSpeakerChoices === 'function'
        ? this.getScriptCanvasSpeakerChoices()
        : [];
    const voiceLookup = new Map();
    voiceChoices.forEach((choice) => {
        const filename = String(choice?.filename || '').trim();
        if (!filename) {
            return;
        }
        [
            choice.label,
            choice.filename,
            choice.profile?.script_label,
            choice.profile?.scriptLabel,
            choice.profile?.voice_filename,
            choice.profile?.voiceFilename,
        ].forEach((value) => {
            const key = this.normalizeScriptCanvasSpeakerKey?.(value) || '';
            if (key && !voiceLookup.has(key)) {
                voiceLookup.set(key, filename);
            }
        });
    });

    const cleanText = (value, limit = 500) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, limit);
    const cleanAliases = (value) => {
        const aliases = Array.isArray(value) ? value : String(value || '').split(',');
        const aliasSeen = new Set();
        return aliases
            .map((alias) => cleanText(alias, 120))
            .filter((alias) => {
                const key = this.normalizeScriptCanvasSpeakerKey?.(alias) || alias.toLowerCase();
                if (!alias || aliasSeen.has(key)) {
                    return false;
                }
                aliasSeen.add(key);
                return true;
            })
            .slice(0, 12);
    };
    const cleanExamples = (value) => {
        if (typeof this.normalizeCharacterExampleLines === 'function') {
            return this.normalizeCharacterExampleLines(value);
        }
        const lines = Array.isArray(value) ? value : String(value || '').split(/\r?\n/);
        return lines.map((line) => cleanText(String(line || '').replace(/^[-*]\s*/, ''), 180)).filter(Boolean).slice(0, 6);
    };

    return source.map((profile) => {
        if (!profile || typeof profile !== 'object') {
            return null;
        }
        const scriptLabel = cleanText(profile.script_label || profile.scriptLabel || profile.label, 80);
        const labelKey = this.normalizeScriptCanvasSpeakerKey?.(scriptLabel) || scriptLabel.toLowerCase();
        if (!scriptLabel || !labelKey || seen.has(labelKey)) {
            return null;
        }
        const requestedVoice = cleanText(
            profile.voice_filename
                || profile.voiceFilename
                || profile.speaker_filename
                || profile.speakerFilename
                || profile.source_voice
                || profile.sourceVoice,
            180,
        );
        const voiceKey = this.normalizeScriptCanvasSpeakerKey?.(requestedVoice) || '';
        const voiceFilename = /\.(wav|mp3|ogg|flac|m4a)$/i.test(requestedVoice)
            ? requestedVoice
            : (voiceLookup.get(voiceKey) || voiceLookup.get(labelKey) || '');
        if (!voiceFilename) {
            return null;
        }
        seen.add(labelKey);
        const roleAliases = cleanAliases(profile.role_aliases || profile.roleAliases);
        return {
            script_label: scriptLabel,
            voice_filename: voiceFilename,
            speaker_filename: voiceFilename,
            role_aliases: roleAliases.length ? roleAliases : [scriptLabel],
            speaking_style: cleanText(profile.speaking_style || profile.speakingStyle),
            rhythm: cleanText(profile.rhythm),
            example_lines: cleanExamples(profile.example_lines || profile.exampleLines),
            catchphrases: cleanText(profile.catchphrases),
            avoid_wording: cleanText(profile.avoid_wording || profile.avoidWording),
            comedy_function: cleanText(profile.comedy_function || profile.comedyFunction),
            emotional_range: cleanText(profile.emotional_range || profile.emotionalRange),
            relationship_notes: cleanText(profile.relationship_notes || profile.relationshipNotes),
            scene_role: cleanText(profile.scene_role || profile.sceneRole),
            best_use: cleanText(profile.best_use || profile.bestUse || profile.role_notes || profile.roleNotes),
        };
    }).filter(Boolean);
};

IndexTTSApp.prototype.getScriptCanvasPlanningCharacterProfiles = function(castLabels = []) {
    const selectedKeys = new Set(
        (Array.isArray(castLabels) ? castLabels : [])
            .map((label) => this.normalizeScriptCanvasSpeakerKey?.(label) || '')
            .filter(Boolean),
    );
    const baseProfiles = typeof this.getScriptCanvasCharacterProfilesForCast === 'function'
        ? this.getScriptCanvasCharacterProfilesForCast(castLabels)
        : [];
    const proposedProfiles = this.normalizeScriptCanvasProposedCharacterProfiles?.(this.scriptCanvasState.scriptCanvasProposedCharacterProfiles || []) || [];
    const combined = [...baseProfiles, ...proposedProfiles];
    const seen = new Set();
    return combined.filter((profile) => {
        const label = profile?.script_label || profile?.scriptLabel || '';
        const key = this.normalizeScriptCanvasSpeakerKey?.(label) || '';
        if (!label || !key || seen.has(key)) {
            return false;
        }
        if (selectedKeys.size && !selectedKeys.has(key)) {
            return false;
        }
        seen.add(key);
        return true;
    });
};

IndexTTSApp.prototype.applyScriptCanvasOutline = function(outline = {}) {
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || SCRIPT_CANVAS_CREATIVE_MODES.script;
    const chapters = Array.isArray(outline.chapters) ? outline.chapters : [];
    if (!chapters.length) {
        this.showNotification('Warning', 'The AI did not return any chapters to apply.', 'warning');
        return;
    }

    this.scriptCanvasState.scriptCanvasEpisodeOutline = outline;
    this.scriptCanvasState.scriptCanvasProposedCharacterProfiles = this.normalizeScriptCanvasProposedCharacterProfiles?.(
        outline.proposed_character_profiles || outline.proposedCharacterProfiles || [],
    ) || [];
    this.scriptCanvasState.scriptCanvasChapters = this.normalizeScriptCanvasChapters(chapters.map((chapter, chapterIndex) => ({
        id: createScriptCanvasCollectionId('script-chapter'),
        title: String(chapter.title || `${descriptor.chapterNoun} ${chapterIndex + 1}`).trim(),
        summary: String(chapter.summary || '').trim(),
        scenes: (Array.isArray(chapter.scenes) ? chapter.scenes : []).map((scene, sceneIndex) => ({
            id: createScriptCanvasCollectionId('script-scene'),
            title: String(scene.title || `${descriptor.sceneNoun} ${sceneIndex + 1}`).trim(),
            summary: String(scene.summary || '').trim(),
            narratorSetup: String(scene.narrator_setup || scene.narratorSetup || '').trim(),
            targetLength: String(scene.target_length || scene.targetLength || '').trim(),
            content: '',
            autoDetectedEmotionWeight: this.getScriptCanvasAutoDetectedEmotionWeightDefault(),
            timelineProjectId: null,
            detectedEmotions: [],
            timelineSyncState: null,
        })),
    })));

    this.scriptCanvasState.selectedScriptCanvasChapterId = this.scriptCanvasState.scriptCanvasChapters[0]?.id || null;
    this.scriptCanvasState.selectedScriptCanvasSceneId = this.scriptCanvasState.scriptCanvasChapters[0]?.scenes?.[0]?.id || null;
    this.loadSelectedScriptCanvasChapterIntoEditor({ focusEditor: false });
    this.renderScriptCanvasChapterList();
    this.renderScriptCanvasLinePreview?.();
    this.updateScriptCanvasSelectionStatus();
    this.scheduleDraftSessionPersist();
};

IndexTTSApp.prototype.collectScriptCanvasRequestContext = function() {
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || SCRIPT_CANVAS_CREATIVE_MODES.script;
    const mode = descriptor.mode;
    const activeChapter = this.getSelectedScriptCanvasChapter?.();
    const activeScene = this.getSelectedScriptCanvasScene?.(activeChapter);
    const selectedCast = this.getScriptCanvasSelectedCast();
    const availableCast = this.getScriptCanvasSpeakerChoices()
        .map((choice) => choice.label)
        .filter(Boolean);
    const characterProfiles = this.getScriptCanvasPlanningCharacterProfiles?.(selectedCast)
        || this.getScriptCanvasCharacterProfilesForCast?.(selectedCast)
        || [];
    const activeChapterIndex = this.normalizeScriptCanvasChapters()
        .findIndex((chapter) => chapter.id === activeChapter?.id);
    const activeSceneIndex = Array.isArray(activeChapter?.scenes)
        ? activeChapter.scenes.findIndex((scene) => scene.id === activeScene?.id)
        : -1;
    const upcomingSceneTargets = this.getScriptCanvasUpcomingSceneTargets?.(activeChapter?.id, activeScene?.id) || [];
    const chatHistory = Array.isArray(this.scriptCanvasState.scriptCanvasChatMessages)
        ? this.scriptCanvasState.scriptCanvasChatMessages
            .slice(-10)
            .map((message) => ({
                role: String(message?.role || 'assistant'),
                content: String(message?.content || ''),
            }))
            .filter((message) => message.content.trim())
        : [];

    return {
        use_case: descriptor.useCase,
        workflow_mode: mode,
        workflow_unit: descriptor.unitNoun,
        workflow_chapter_label: descriptor.chapterNoun,
        workflow_scene_label: descriptor.sceneNoun,
        workflow_rules: descriptor.workflowRules,
        tone: document.getElementById('script-canvas-tone')?.value?.trim() || '',
        target_length: activeScene?.targetLength || '',
        cast: selectedCast,
        available_cast: availableCast,
        character_profiles: characterProfiles,
        allow_invented_labels: false,
        always_include_narrator: true,
        current_chapter_title: activeChapter?.title || '',
        current_scene_title: activeScene?.title || '',
        story_outline: this.buildScriptCanvasStoryOutline?.() || '',
        scene_position: activeChapterIndex >= 0 && activeSceneIndex >= 0
            ? `${descriptor.chapterNoun} ${activeChapterIndex + 1}, ${descriptor.sceneNoun} ${activeSceneIndex + 1}`
            : '',
        upcoming_scene_targets: upcomingSceneTargets,
        chat_history: chatHistory,
    };
};

IndexTTSApp.prototype.getScriptCanvasBriefCharacterOptions = function(limit = 24) {
    const choices = typeof this.getScriptCanvasSpeakerChoices === 'function'
        ? this.getScriptCanvasSpeakerChoices()
        : [];
    return choices.slice(0, limit).map((choice) => {
        const profile = choice.profile
            || choice.character
            || choice.speaker?.character_profile
            || choice.speaker?.characterProfile
            || {};
        const aliases = profile.role_aliases || profile.roleAliases || [];
        return {
            character_id: profile.id || '',
            speaker_filename: choice.filename || '',
            voice_filename: profile.voice_filename || profile.voiceFilename || choice.filename || '',
            script_label: profile.script_label || profile.scriptLabel || choice.label || '',
            role_aliases: Array.isArray(aliases) ? aliases : String(aliases || '').split(',').map((item) => item.trim()).filter(Boolean),
            speaking_style: profile.speaking_style || profile.speakingStyle || '',
            rhythm: profile.rhythm || '',
            example_lines: profile.example_lines || profile.exampleLines || [],
            catchphrases: profile.catchphrases || '',
            avoid_wording: profile.avoid_wording || profile.avoidWording || '',
            comedy_function: profile.comedy_function || profile.comedyFunction || '',
            emotional_range: profile.emotional_range || profile.emotionalRange || '',
            relationship_notes: profile.relationship_notes || profile.relationshipNotes || '',
            scene_role: profile.scene_role || profile.sceneRole || '',
            best_use: profile.best_use || profile.bestUse || '',
        };
    }).filter((profile) => profile.script_label);
};

IndexTTSApp.prototype.applyScriptCanvasBriefPatch = function(patch = {}) {
    const currentBrief = {
        ...(this.scriptCanvasState.scriptCanvasBrief && typeof this.scriptCanvasState.scriptCanvasBrief === 'object' ? this.scriptCanvasState.scriptCanvasBrief : {}),
    };
    const incomingPatch = patch && typeof patch === 'object' ? patch : {};
    const nextBrief = { ...currentBrief };

    Object.entries(incomingPatch).forEach(([key, value]) => {
        if (key === 'cast_selection_mode') {
            return;
        }
        if (key === 'cast' && Array.isArray(value)) {
            const existingCast = Array.isArray(nextBrief.cast) ? nextBrief.cast : [];
            const mergedCast = incomingPatch.cast_selection_mode === 'append'
                ? [...existingCast, ...value]
                : value;
            const seen = new Set();
            nextBrief.cast = mergedCast
                .map((label) => String(label || '').trim())
                .filter((label) => {
                    const keyValue = this.normalizeScriptCanvasSpeakerKey?.(label) || label.toLowerCase();
                    if (!label || seen.has(keyValue)) {
                        return false;
                    }
                    seen.add(keyValue);
                    return true;
                });
            return;
        }
        nextBrief[key] = value;
    });

    this.scriptCanvasState.scriptCanvasBrief = nextBrief;
    if (Array.isArray(nextBrief.cast) && nextBrief.cast.length) {
        this.setScriptCanvasSelectedCastLabels?.(nextBrief.cast);
    }
    this.scheduleDraftSessionPersist?.();
    return nextBrief;
};

IndexTTSApp.prototype.buildScriptCanvasPromptFromBrief = function() {
    const brief = this.scriptCanvasState.scriptCanvasBrief && typeof this.scriptCanvasState.scriptCanvasBrief === 'object'
        ? this.scriptCanvasState.scriptCanvasBrief
        : {};
    const originalRequest = String(brief.original_request || brief.user_request || this.scriptCanvasState.scriptCanvasLastSubmittedPrompt || '').trim();
    const cast = Array.isArray(brief.cast) ? brief.cast.filter(Boolean) : [];
    const parts = [];

    if (originalRequest) {
        parts.push(`Original request: ${originalRequest}.`);
    }
    if (brief.genre) {
        parts.push(`Genre: ${brief.genre}.`);
    }
    if (brief.target_length) {
        parts.push(`Target length: ${brief.target_length}.`);
    }
    if (brief.structure) {
        parts.push(`Structure: ${brief.structure}.`);
    }
    if (brief.tone) {
        parts.push(`Tone and comedy level: ${brief.tone}.`);
    }
    if (brief.cast_size) {
        parts.push(`Main cast size: ${brief.cast_size}.`);
    }
    if (cast.length) {
        parts.push(`Use only these exact speaker labels: ${cast.join(', ')}.`);
    }
    if (brief.production_flow) {
        parts.push(`Preferred production flow: ${brief.production_flow}.`);
    }

    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || SCRIPT_CANVAS_CREATIVE_MODES.script;
    parts.push(descriptor.finalPromptRule);
    return parts.join(' ');
};

IndexTTSApp.prototype.buildScriptCanvasClarifyPayload = function(userPrompt = '') {
    const context = this.collectScriptCanvasRequestContext();
    return {
        user_prompt: userPrompt || 'Continue building this Script Canvas brief.',
        use_case: context.use_case,
        workflow_mode: context.workflow_mode,
        workflow_unit: context.workflow_unit,
        workflow_rules: context.workflow_rules,
        current_brief: {
            ...(this.scriptCanvasState.scriptCanvasBrief || {}),
            use_case: context.use_case,
            workflow_mode: context.workflow_mode,
            workflow_unit: context.workflow_unit,
        },
        current_script: document.getElementById('script-canvas-editor')?.value || '',
        cast: Array.isArray(this.scriptCanvasState.scriptCanvasBrief?.cast) && this.scriptCanvasState.scriptCanvasBrief.cast.length
            ? this.scriptCanvasState.scriptCanvasBrief.cast
            : context.cast,
        available_cast: context.available_cast,
        character_profiles: this.getScriptCanvasBriefCharacterOptions?.(30) || context.character_profiles || [],
        chat_history: context.chat_history,
    };
};

IndexTTSApp.prototype.renderScriptCanvasBriefQuestion = function(details = {}) {
    const previousBrief = this.scriptCanvasState.scriptCanvasBrief && typeof this.scriptCanvasState.scriptCanvasBrief === 'object' ? this.scriptCanvasState.scriptCanvasBrief : {};
    const incomingBrief = details.brief && typeof details.brief === 'object' ? details.brief : {};
    const brief = { ...previousBrief, ...incomingBrief };
    if (Array.isArray(previousBrief.cast) || Array.isArray(incomingBrief.cast)) {
        const seen = new Set();
        brief.cast = [...(previousBrief.cast || []), ...(incomingBrief.cast || [])]
            .map((label) => String(label || '').trim())
            .filter((label) => {
                const key = this.normalizeScriptCanvasSpeakerKey?.(label) || label.toLowerCase();
                if (!label || seen.has(key)) {
                    return false;
                }
                seen.add(key);
                return true;
            });
    }
    this.scriptCanvasState.scriptCanvasBrief = brief;
    this.scriptCanvasState.scriptCanvasBriefQuestion = details.question || null;

    if (details.status === 'ready') {
        const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || SCRIPT_CANVAS_CREATIVE_MODES.script;
        const briefPrompt = this.buildScriptCanvasPromptFromBrief();
        const summary = details.summary || briefPrompt;
        const planRecommended = this.shouldPlanScriptCanvasEpisodePrompt?.(briefPrompt) || this.shouldPlanScriptCanvasEpisodePrompt?.(summary);
        this.appendScriptCanvasChatMessage('assistant', `Brief ready. ${summary}`, [
            { label: descriptor.planLabel, action: 'plan-from-brief' },
            {
                label: planRecommended ? descriptor.draftActiveLabel : descriptor.draftLabel,
                action: planRecommended ? 'draft-active-scene-from-brief' : 'draft-from-brief',
            },
            { label: 'Change Brief', action: 'focus-prompt', prompt: 'I want to change the brief: ' },
        ]);
        return;
    }

    const question = details.question && typeof details.question === 'object' ? details.question : null;
    if (!question) {
        this.appendScriptCanvasChatMessage('assistant', details.summary || 'I need one more detail before drafting.', [
            { label: 'Continue', action: 'clarify-script-brief' },
        ]);
        return;
    }

    const options = (Array.isArray(question.options) ? question.options : []).map((option) => ({
        label: option.label || option.value || 'Choose',
        action: 'answer-brief-question',
        briefPatch: option.brief_patch || option.briefPatch || {},
        kind: option.kind || '',
        scriptLabel: option.script_label || option.scriptLabel || '',
        speakerFilename: option.speaker_filename || option.speakerFilename || option.voice_filename || option.voiceFilename || '',
        voiceFilename: option.voice_filename || option.voiceFilename || option.speaker_filename || option.speakerFilename || '',
        description: option.description || '',
        roleAliases: option.role_aliases || option.roleAliases || [],
    }));

    if (question.allow_custom) {
        options.push({
            label: 'Type My Own',
            action: 'focus-prompt',
            prompt: `For ${question.id || 'this choice'}, I want: `,
        });
    }

    const helpText = question.help_text || question.helpText || '';
    this.appendScriptCanvasChatMessage(
        'assistant',
        helpText ? `${question.text}\n${helpText}` : question.text,
        options,
    );
};

IndexTTSApp.prototype.clarifyScriptCanvasBrief = async function(options = {}) {
    const promptField = document.getElementById('script-canvas-user-prompt');
    const promptFromField = promptField?.value?.trim() || '';
    const briefPatch = options.briefPatch || options.brief_patch || null;
    if (briefPatch) {
        this.applyScriptCanvasBriefPatch(briefPatch);
    }

    const userPrompt = String(options.userPrompt || promptFromField || 'Continue building this Script Canvas brief.').trim();
    if (!this.scriptCanvasState.scriptCanvasBrief?.original_request && !briefPatch && userPrompt) {
        this.scriptCanvasState.scriptCanvasBrief = {
            ...(this.scriptCanvasState.scriptCanvasBrief || {}),
            original_request: userPrompt,
        };
    }
    const userLabel = String(options.userLabel || userPrompt).trim();
    this.scriptCanvasState.scriptCanvasLastSubmittedPrompt = userPrompt;
    this.clearScriptCanvasPromptField({ focus: false });
    if (options.showUserMessage !== false) {
        this.appendScriptCanvasChatMessage('user', userLabel);
    }

    await this.ensureScriptAssistantReady();
    const signal = this.startScriptCanvasAssistantRequest('brief');
    const controller = this.scriptCanvasState.scriptCanvasAbortController;

    try {
        const details = await this.requestScriptCanvasClarify(this.buildScriptCanvasClarifyPayload(userPrompt), { signal });
        this.trackScriptAssistantRuntimeFromResult?.(details);
        this.renderScriptCanvasBriefQuestion(details);
    } catch (error) {
        if (error?.name !== 'AbortError') {
            this.appendScriptCanvasChatMessage('assistant', error.message || 'The script assistant could not build the brief.', [
                { label: 'Try Again', action: 'clarify-script-brief', prompt: userPrompt },
                { label: 'Open Settings', action: 'open-settings' },
            ]);
            throw error;
        }
    } finally {
        if (typeof this.refreshScriptAssistantModels === 'function') {
            this.refreshScriptAssistantModels({ suppressNotifications: true }).catch((error) => {
                console.error('Failed to refresh script assistant models after brief question:', error);
            });
        }
        this.finishScriptCanvasAssistantRequest(controller);
    }
};

IndexTTSApp.prototype.shouldStartScriptCanvasBriefBuilder = function(prompt = '') {
    if (this.scriptCanvasState.scriptCanvasBriefQuestion) {
        return true;
    }
    const editorText = document.getElementById('script-canvas-editor')?.value || '';
    if (editorText.trim()) {
        return false;
    }
    return /\b(write|make|create|draft|plan|script|episode|sitcom|story|sketch|podcast|sci[-\s]?fi|comedy|funny|chapter|scene|audiobook|book|novel|page|pages|section|sections|speech|talk|monologue|presentation|lecture)\b/i
        .test(String(prompt || ''));
};

IndexTTSApp.prototype.shouldPlanScriptCanvasEpisodePrompt = function(prompt = '') {
    const text = String(prompt || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!text) {
        return false;
    }

    const chapterWord = '(?:chapters?|chaters?|chater|chates?|chatpters?|chatpter|chaptors?)';
    const sceneWord = '(?:scenes?|sceans?|scean|seans?|sean)';
    const hasEpisodeWord = /\b(?:episode|epsode|sitcom|pilot|screenplay|show|chaptered)\b/.test(text)
        || /\bmulti[-\s]?(?:scene|chapter)\b/.test(text);
    const hasWholeScriptWord = /\b(?:full|whole|entire)\s+(?:episode|script|sitcom|pilot|show)\b/.test(text);
    const hasDuration = /\b\d{1,3}\s*(?:min|mins|minute|minutes)\b/.test(text);
    const hasChapterCount = new RegExp(`\\b\\d{1,2}\\s+${chapterWord}\\b`).test(text);
    const hasAnyChapter = new RegExp(`\\b${chapterWord}\\b`).test(text);
    const hasSceneCount = new RegExp(`\\b(?:\\d{1,2}|one|two|three|four|five|six|a few|few|some|several|couple(?: of)?|rew)\\s+${sceneWord}\\b`).test(text);
    const hasScenesPerChapter = new RegExp(`\\b${sceneWord}\\s+(?:each|per|in each)\\s+${chapterWord}\\b`).test(text)
        || new RegExp(`\\beach\\s+${chapterWord}\\s+(?:should\\s+have|has|with)\\s+(?:\\d{1,2}|one|two|three|four|five|six|a few|few|some|several|couple(?: of)?|rew)\\s+${sceneWord}\\b`).test(text);
    const hasPlanWord = /\b(?:plan|outline|structure)\b/.test(text);
    const creativeMode = this.getScriptCanvasCreativeMode?.() || 'script';
    const hasAudiobookStructure = /\b(?:audiobook|audio book|book|novel|narration|pages?|sections?)\b/.test(text);
    const hasSpeechStructure = /\b(?:speech|talk|monologue|presentation|lecture|sections?|beats?|talking points?)\b/.test(text);
    const activeSceneOnly = /\b(?:active|current|this|selected)\s+scene\b/.test(text)
        && !hasAnyChapter
        && !hasEpisodeWord
        && !hasWholeScriptWord;

    if (activeSceneOnly) {
        return false;
    }

    return (creativeMode === 'audiobook' && (hasPlanWord || hasDuration || hasAudiobookStructure))
        || (creativeMode === 'speech' && (hasPlanWord || hasDuration || hasSpeechStructure))
        || hasWholeScriptWord
        || (hasChapterCount && (hasSceneCount || hasScenesPerChapter || hasDuration || hasEpisodeWord))
        || (hasEpisodeWord && (hasAnyChapter || hasSceneCount || hasScenesPerChapter || hasDuration))
        || (hasPlanWord && (hasAnyChapter || hasSceneCount || hasScenesPerChapter));
};

IndexTTSApp.prototype.buildScriptCanvasAutoPrompt = function() {
    const descriptor = this.getScriptCanvasCreativeModeDescriptor?.() || SCRIPT_CANVAS_CREATIVE_MODES.script;
    const activeChapter = this.getSelectedScriptCanvasChapter();
    const activeScene = this.getSelectedScriptCanvasScene(activeChapter);
    const sceneTitle = document.getElementById('script-canvas-title')?.value?.trim()
        || activeScene?.title
        || activeChapter?.title
        || `current ${descriptor.unitNoun}`;
    const tone = document.getElementById('script-canvas-tone')?.value?.trim() || '';
    const cast = this.getScriptCanvasSelectedCast();
    const editorValue = document.getElementById('script-canvas-editor')?.value?.trim() || '';
    const chapterTitle = activeChapter?.title || `the current ${descriptor.chapterNoun.toLowerCase()}`;

    const promptParts = [];
    if (editorValue) {
        promptParts.push(`Continue or improve the active ${descriptor.unitNoun} titled "${sceneTitle}" inside ${chapterTitle} in exact Speaker: line format.`);
    } else {
        promptParts.push(`Write a fresh ${descriptor.unitNoun} titled "${sceneTitle}" inside ${chapterTitle} in exact Speaker: line format.`);
    }

    if (tone) {
        promptParts.push(`Tone: ${tone}.`);
    }
    if (cast.length) {
        promptParts.push(`Use these speaker labels if possible: ${cast.join(', ')}.`);
    } else {
        promptParts.push('Choose natural speaker labels that fit the scene.');
    }
    promptParts.push(descriptor.finalPromptRule);
    promptParts.push('Return only the script lines.');

    return promptParts.join(' ');
};

IndexTTSApp.prototype.deriveScriptCanvasProjectTitle = function({ outline = null, prompt = '', scriptText = '' } = {}) {
    const outlineTitle = String(outline?.title || '').trim();
    if (outlineTitle && !/^planned (episode|sitcom episode)$/i.test(outlineTitle)) {
        return outlineTitle.slice(0, 80);
    }

    const promptTitle = String(prompt || '')
        .replace(/\s+/g, ' ')
        .replace(/^(please\s+)?(make|write|draft|create|plan|generate)\s+(me\s+)?(a|an|the)?\s*/i, '')
        .split(/[.!?]/)[0]
        .trim();
    if (promptTitle) {
        return promptTitle.split(/\s+/).slice(0, 9).join(' ').slice(0, 80);
    }

    const firstLine = String(scriptText || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean);
    if (firstLine) {
        return firstLine
            .replace(/^[^:\n]{1,60}:\s*/, '')
            .split(/\s+/)
            .slice(0, 9)
            .join(' ')
            .slice(0, 80);
    }

    return outlineTitle || 'AI Script Canvas Project';
};

IndexTTSApp.prototype.saveScriptCanvasProposedCharacterProfiles = async function(options = {}) {
    const voiceLibraryState = this.ensureVoiceLibraryState?.() || this.voiceLibraryState || {};
    const requestedProfiles = options.profile
        ? [options.profile]
        : (this.scriptCanvasState.scriptCanvasProposedCharacterProfiles || []);
    const proposedProfiles = this.normalizeScriptCanvasProposedCharacterProfiles?.(requestedProfiles) || [];
    if (!proposedProfiles.length) {
        this.showNotification?.('Info', 'No save-ready character profiles were suggested yet.', 'info');
        return [];
    }

    const existingProfiles = Array.isArray(voiceLibraryState.characterProfiles) ? voiceLibraryState.characterProfiles : [];
    const findExisting = (profile) => {
        const labelKey = this.normalizeScriptCanvasSpeakerKey?.(profile.script_label) || '';
        return existingProfiles.find((character) => (
            (this.normalizeScriptCanvasSpeakerKey?.(character?.script_label || character?.scriptLabel) || '') === labelKey
        ));
    };

    const saved = [];
    for (const profile of proposedProfiles) {
        const existing = findExisting(profile);
        const response = await this.apiRequest(existing?.id ? `/characters/${existing.id}` : '/characters/', {
            method: existing?.id ? 'PUT' : 'POST',
            body: JSON.stringify(profile),
        });
        if (response?.character) {
            saved.push(response.character);
        }
    }

    await this.loadCharacterProfiles?.({ render: false });
    if (saved.length) {
        const nextCast = new Set(this.scriptCanvasState.scriptCanvasSelectedCast || []);
        saved.forEach((profile) => {
            const label = profile.script_label || profile.scriptLabel || '';
            if (label) {
                nextCast.add(label);
            }
        });
        this.setScriptCanvasSelectedCastLabels?.(Array.from(nextCast));
        const savedKeys = new Set(saved.map((profile) => this.normalizeScriptCanvasSpeakerKey?.(profile.script_label || profile.scriptLabel) || ''));
        this.scriptCanvasState.scriptCanvasProposedCharacterProfiles = (this.scriptCanvasState.scriptCanvasProposedCharacterProfiles || []).filter((profile) => {
            const key = this.normalizeScriptCanvasSpeakerKey?.(profile.script_label || profile.scriptLabel) || '';
            return !savedKeys.has(key);
        });
        this.renderScriptCanvasChatMessages?.();
        this.scheduleDraftSessionPersist?.();
        this.showNotification?.('Success', `Saved ${saved.length} character profile${saved.length === 1 ? '' : 's'}.`, 'success');
    }
    return saved;
};

IndexTTSApp.prototype.buildScriptCanvasCharacterProfileOptions = function(profiles = this.scriptCanvasState.scriptCanvasProposedCharacterProfiles || []) {
    const normalized = this.normalizeScriptCanvasProposedCharacterProfiles?.(profiles) || [];
    return normalized.slice(0, 6).map((profile) => ({
        label: `Save ${profile.script_label}`,
        action: 'save-proposed-character-profile',
        kind: 'character-profile',
        profile,
        scriptLabel: profile.script_label,
        voiceFilename: profile.voice_filename,
        speakerFilename: profile.speaker_filename || profile.voice_filename,
        roleAliases: profile.role_aliases || [],
        description: [
            profile.scene_role,
            profile.comedy_function,
            profile.speaking_style,
        ].filter(Boolean).join(' | '),
    }));
};

IndexTTSApp.prototype.applyScriptCanvasProjectIdentity = function(options = {}) {
    const title = this.deriveScriptCanvasProjectTitle?.(options) || '';
    if (!title) {
        return '';
    }

    this.applyProjectIdentity?.(title, { onlyIfBlank: true });
    return title;
};

IndexTTSApp.prototype.autosaveScriptCanvasProject = async function(options = {}) {
    const title = this.applyScriptCanvasProjectIdentity?.(options) || '';
    if (typeof this.autosaveCurrentProject !== 'function') {
        this.scheduleDraftSessionPersist?.(0);
        return null;
    }

    return this.autosaveCurrentProject({
        title,
        reason: options.reason || 'Autosaved Script Canvas project',
        onlySetTitleIfBlank: true,
    });
};
