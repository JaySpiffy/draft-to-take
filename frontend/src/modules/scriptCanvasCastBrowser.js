import {
    SCRIPT_CANVAS_CAST_FILTER_KEYWORDS,
    SCRIPT_CANVAS_CAST_PREVIEW_LIMIT,
    SCRIPT_CANVAS_CAST_SEARCH_LIMIT,
    ensureScriptCanvasVoiceLibraryState,
} from './scriptCanvasVoiceShared.js';

IndexTTSApp.prototype.setScriptCanvasSelectedCastLabels = function(labels = []) {
    this.scriptCanvasState.scriptCanvasSelectedCast = Array.from(new Set((Array.isArray(labels) ? labels : []).filter(Boolean)));
    this.scriptCanvasState.scriptCanvasSelectedCast.forEach((label) => this.rememberScriptCanvasRecentCast(label));
    this.renderScriptCanvasCastOptions?.();
};

IndexTTSApp.prototype.renderScriptCanvasCastOptions = function() {
    const container = document.getElementById('script-canvas-cast-list');
    if (!container) return;

    const countBadge = document.getElementById('script-canvas-cast-count');
    const searchInput = document.getElementById('script-canvas-cast-search');
    const query = String(searchInput?.value || '').trim().toLowerCase();
    const activeFilter = this.scriptCanvasState.scriptCanvasCastFilter || 'all';
    const selected = new Set(this.scriptCanvasState.scriptCanvasSelectedCast || []);
    const choices = this.getScriptCanvasSpeakerChoices();
    const recentLabels = this.getScriptCanvasRecentCastLabels();
    const favoriteLabels = this.getScriptCanvasFavoriteCastLabels();
    const recentKeys = new Set(recentLabels.map((label) => this.normalizeScriptCanvasSpeakerKey(label)));
    const favoriteKeys = new Set(favoriteLabels.map((label) => this.normalizeScriptCanvasSpeakerKey(label)));
    const { missingLabels, suggested } = this.getScriptCanvasCastSuggestions(choices, selected);
    const selectedChoices = choices.filter((choice) => selected.has(choice.label));
    const selectedCount = selectedChoices.length;
    const scriptLabels = this.getScriptCanvasEditorSpeakerLabels();
    const assignedRoleChoices = scriptLabels
        .map((speakerLabel) => this.getScriptCanvasAssignedVoiceForLabel(speakerLabel))
        .filter(Boolean);
    const assignedRoleCount = assignedRoleChoices.length;
    container.innerHTML = '';

    if (countBadge) {
        const totalReady = selectedCount + assignedRoleCount;
        countBadge.textContent = totalReady === 1 ? '1 ready' : `${totalReady} ready`;
    }

    document.querySelectorAll('[data-cast-filter]').forEach((button) => {
        const isActive = (button.dataset.castFilter || 'all') === activeFilter;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });

    if (!choices.length) {
        container.innerHTML = `
            <div class="empty-state compact-empty-state">
                <i class="fas fa-user-slash"></i>
                <p>No prepared voices found yet. Create or import a reusable voice in Voice Studio.</p>
            </div>
        `;
        return;
    }

    const choiceMatchesQuery = (choice) => {
        if (!query) {
            return true;
        }

        return this.getScriptCanvasCastChoiceSearchText(choice).includes(query);
    };

    const choiceMatchesFilter = (choice) => {
        if (!activeFilter || activeFilter === 'all') {
            return true;
        }
        const key = this.normalizeScriptCanvasSpeakerKey(choice.label);
        if (activeFilter === 'recent') {
            return recentKeys.has(key);
        }
        if (activeFilter === 'favorite') {
            return favoriteKeys.has(key);
        }

        const keywords = SCRIPT_CANVAS_CAST_FILTER_KEYWORDS[activeFilter] || [];
        const searchText = this.getScriptCanvasCastChoiceSearchText(choice);
        return keywords.some((keyword) => searchText.includes(keyword));
    };

    const sortLikeLibrary = (choiceA, choiceB) => {
        const aIsCharacter = Boolean(choiceA.profile || choiceA.character);
        const bIsCharacter = Boolean(choiceB.profile || choiceB.character);
        if (aIsCharacter !== bIsCharacter) {
            return aIsCharacter ? -1 : 1;
        }
        return String(choiceA.label || '').localeCompare(String(choiceB.label || ''));
    };

    const filteredChoices = choices
        .filter(choiceMatchesQuery)
        .filter(choiceMatchesFilter)
        .sort(sortLikeLibrary);
    const availableChoices = filteredChoices.filter((choice) => !selected.has(choice.label));
    const suggestedChoices = suggested
        .filter((choice) => !selected.has(choice.label))
        .sort(sortLikeLibrary)
        .slice(0, SCRIPT_CANVAS_CAST_PREVIEW_LIMIT);
    const recentChoices = recentLabels
        .map((label) => choices.find((choice) => this.normalizeScriptCanvasSpeakerKey(choice.label) === this.normalizeScriptCanvasSpeakerKey(label)))
        .filter((choice) => choice && !selected.has(choice.label))
        .slice(0, SCRIPT_CANVAS_CAST_PREVIEW_LIMIT);
    const libraryChoices = availableChoices
        .filter((choice) => !suggestedChoices.some((suggestedChoice) => suggestedChoice.label === choice.label))
        .filter((choice) => !recentChoices.some((recentChoice) => recentChoice.label === choice.label))
        .slice(0, SCRIPT_CANVAS_CAST_SEARCH_LIMIT);

    const addToSelected = (label) => {
        const normalizedLabel = String(label || '').trim();
        if (!normalizedLabel) {
            return;
        }
        if (this.scriptCanvasState.scriptCanvasPendingVoiceAssignmentLabel) {
            this.assignScriptCanvasVoiceToLabel?.(this.scriptCanvasState.scriptCanvasPendingVoiceAssignmentLabel, normalizedLabel);
            return;
        }
        selected.add(normalizedLabel);
        this.setScriptCanvasSelectedCastLabels(Array.from(selected));
    };

    const removeFromSelected = (label) => {
        const normalizedLabel = String(label || '').trim();
        if (!normalizedLabel) {
            return;
        }
        selected.delete(normalizedLabel);
        this.setScriptCanvasSelectedCastLabels(Array.from(selected));
    };

    const createGroup = (title, groupChoices, options = {}) => {
        const group = document.createElement('section');
        group.className = `script-canvas-cast-group${options.collapsed ? ' is-collapsed-browser' : ''}`;
        group.innerHTML = `
            <div class="script-canvas-cast-group-heading">
                <span>${this.escapeHtml(title)}</span>
                ${options.countLabel ? `<small>${this.escapeHtml(options.countLabel)}</small>` : ''}
                <i class="fas fa-chevron-right" aria-hidden="true"></i>
            </div>
        `;

        if (!groupChoices.length) {
            const empty = document.createElement('div');
            empty.className = 'script-canvas-cast-empty-row';
            empty.textContent = options.emptyText || 'Nothing here yet.';
            group.appendChild(empty);
            return group;
        }

        groupChoices.forEach((choice) => {
            group.appendChild(createOption(choice));
        });

        return group;
    };

    const createOption = (choice) => {
        const label = choice.label;
        const profile = choice.profile || choice.character || {};
        const isSelected = selected.has(label);
        const isCharacter = Boolean(choice.profile || choice.character);
        const style = profile.speaking_style || profile.speakingStyle || profile.rhythm || '';
        const descriptor = isCharacter ? 'Profiled voice' : 'Prepared voice';
        const filename = choice.filename || '';
        const isFavorite = favoriteKeys.has(this.normalizeScriptCanvasSpeakerKey(label));
        const initials = String(label || '?')
            .split(/[\s_-]+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((part) => part.charAt(0).toUpperCase())
            .join('') || '?';
        const option = document.createElement('article');
        option.className = [
            'script-canvas-cast-option',
            isSelected ? 'selected' : '',
            isCharacter ? 'is-character' : 'is-fallback',
        ].filter(Boolean).join(' ');
        option.draggable = true;
        option.dataset.scriptCanvasCastLabel = label;
        option.innerHTML = `
            <input type="checkbox" value="${this.escapeHtml(label)}" aria-label="${this.escapeHtml(isSelected ? `Remove ${label} from cast` : `Add ${label} to cast`)}">
            <span class="script-canvas-cast-avatar">${this.escapeHtml(initials)}</span>
            <span class="script-canvas-cast-copy">
                <strong>${this.escapeHtml(label)}</strong>
                <small>${this.escapeHtml(descriptor)}${filename ? ` -> ${this.escapeHtml(filename)}` : ''}</small>
                ${style ? `<em>${this.escapeHtml(style)}</em>` : ''}
            </span>
            <button class="script-canvas-cast-favorite${isFavorite ? ' active' : ''}" type="button" aria-label="${this.escapeHtml(isFavorite ? `Remove ${label} from favorites` : `Favorite ${label}`)}">
                <i class="fas fa-star"></i>
            </button>
            <span class="script-canvas-cast-state">${isSelected ? '<i class="fas fa-check"></i>' : '<i class="fas fa-plus"></i>'}</span>
        `;

        option.addEventListener('dragstart', (event) => {
            event.dataTransfer?.setData('text/x-drafttotake-speaker', `${label}: `);
            event.dataTransfer?.setData('text/x-drafttotake-voice-filename', filename);
            event.dataTransfer?.setData('text/x-drafttotake-voice-label', label);
            event.dataTransfer?.setData('text/plain', `${label}: `);
            if (event.dataTransfer) {
                event.dataTransfer.effectAllowed = 'copy';
            }
            this.rememberScriptCanvasRecentCast(label);
        });

        option.addEventListener('click', (event) => {
            if (event.target.closest('button') || event.target.closest('input')) {
                return;
            }
            if (isSelected) {
                removeFromSelected(label);
            } else {
                addToSelected(label);
            }
        });

        const checkbox = option.querySelector('input');
        if (checkbox) {
            checkbox.checked = isSelected;
            checkbox.addEventListener('change', () => {
                if (checkbox.checked) {
                    addToSelected(label);
                } else {
                    removeFromSelected(label);
                }
            });
        }

        const favoriteButton = option.querySelector('.script-canvas-cast-favorite');
        favoriteButton?.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            this.toggleScriptCanvasCastFavorite(label);
            this.renderScriptCanvasCastOptions();
        });

        return option;
    };

    const createAssignedRolesGroup = () => {
        if (!assignedRoleChoices.length) {
            return null;
        }

        const group = document.createElement('section');
        group.className = 'script-canvas-cast-group script-canvas-cast-assigned-group';
        group.innerHTML = `
            <div class="script-canvas-cast-group-heading">
                <span>Assigned Roles</span>
                <small>${assignedRoleChoices.length}</small>
                <i class="fas fa-link" aria-hidden="true"></i>
            </div>
        `;
        assignedRoleChoices.forEach((choice) => {
            const roleLabel = choice.assignedSpeakerLabel || choice.label;
            const voiceLabel = choice.assignedVoiceLabel || choice.label || choice.filename;
            const row = document.createElement('div');
            row.className = 'script-canvas-cast-assigned-row';
            row.innerHTML = `
                <i class="fas fa-link"></i>
                <span>
                    <strong>${this.escapeHtml(roleLabel)}</strong>
                    <small>uses ${this.escapeHtml(voiceLabel)}${choice.filename ? ` -> ${this.escapeHtml(choice.filename)}` : ''}</small>
                </span>
                <button class="btn btn-secondary btn-small" type="button" data-clear-script-canvas-voice-assignment="${this.escapeHtml(roleLabel)}">
                    Clear
                </button>
            `;
            row.querySelector('[data-clear-script-canvas-voice-assignment]')?.addEventListener('click', () => {
                this.clearScriptCanvasVoiceAssignment?.(roleLabel);
            });
            group.appendChild(row);
        });
        return group;
    };

    const createMissingLabelsGroup = () => {
        if (!missingLabels.length) {
            return null;
        }

        const group = document.createElement('section');
        group.className = 'script-canvas-cast-group script-canvas-cast-missing-group';
        group.innerHTML = `
            <div class="script-canvas-cast-group-heading">
                <span>Missing labels</span>
                <small>${missingLabels.length}</small>
                <i class="fas fa-triangle-exclamation" aria-hidden="true"></i>
            </div>
        `;
        missingLabels.slice(0, SCRIPT_CANVAS_CAST_PREVIEW_LIMIT).forEach((label) => {
            const row = document.createElement('div');
            row.className = 'script-canvas-cast-missing-row';
            row.dataset.scriptCanvasMissingLabel = label;
            row.innerHTML = `
                <i class="fas fa-triangle-exclamation"></i>
                <span>
                    <strong>${this.escapeHtml(label)}</strong>
                    <small>No voice assigned yet. Open the workbench to test voices and map one to this role.</small>
                </span>
                <button class="btn btn-secondary btn-small" type="button" data-arm-script-canvas-voice-assignment="${this.escapeHtml(label)}">
                    Assign voice
                </button>
            `;
            if (this.normalizeScriptCanvasSpeakerKey(this.scriptCanvasState.scriptCanvasPendingVoiceAssignmentLabel) === this.normalizeScriptCanvasSpeakerKey(label)) {
                row.classList.add('is-assignment-target');
            }
            row.querySelector('[data-arm-script-canvas-voice-assignment]')?.addEventListener('click', () => {
                this.scriptCanvasState.scriptCanvasPendingVoiceAssignmentLabel = label;
                this.openScriptCanvasVoiceAssignmentModal?.(label);
            });
            row.addEventListener('dragover', (event) => {
                event.preventDefault();
                row.classList.add('is-drop-target');
                if (event.dataTransfer) {
                    event.dataTransfer.dropEffect = 'copy';
                }
            });
            row.addEventListener('dragleave', () => {
                row.classList.remove('is-drop-target');
            });
            row.addEventListener('drop', (event) => {
                event.preventDefault();
                row.classList.remove('is-drop-target');
                const voiceIdentifier = event.dataTransfer?.getData('text/x-drafttotake-voice-filename')
                    || event.dataTransfer?.getData('text/x-drafttotake-voice-label')
                    || event.dataTransfer?.getData('text/plain')
                    || '';
                this.assignScriptCanvasVoiceToLabel?.(label, voiceIdentifier.replace(/:\s*$/, ''));
            });
            group.appendChild(row);
        });
        return group;
    };

    if (!filteredChoices.length) {
        container.appendChild(createGroup('Project Voices', selectedChoices, {
            emptyText: 'No voices selected for this project yet.',
            countLabel: `${selectedCount}`,
        }));
        const assignedGroup = createAssignedRolesGroup();
        if (assignedGroup) {
            container.appendChild(assignedGroup);
        }
        const missingGroup = createMissingLabelsGroup();
        if (missingGroup) {
            container.appendChild(missingGroup);
        }
        container.insertAdjacentHTML('beforeend', `
            <div class="empty-state compact-empty-state">
                <i class="fas fa-magnifying-glass"></i>
                <p>No voices match "${this.escapeHtml(query || activeFilter)}".</p>
            </div>
        `);
        return;
    }

    container.appendChild(createGroup('Project Voices', selectedChoices, {
        emptyText: 'No voices selected for this project yet.',
        countLabel: `${selectedCount}`,
    }));
    const assignedGroup = createAssignedRolesGroup();
    if (assignedGroup) {
        container.appendChild(assignedGroup);
    }
    const missingGroup = createMissingLabelsGroup();
    if (missingGroup) {
        container.appendChild(missingGroup);
    }

    if (query || activeFilter !== 'all') {
        container.appendChild(createGroup(query ? 'Search Results' : 'Filtered Library', availableChoices.slice(0, SCRIPT_CANVAS_CAST_SEARCH_LIMIT), {
            emptyText: 'No unselected voices match this view.',
            countLabel: `${availableChoices.length}`,
        }));
        return;
    }

    container.appendChild(createGroup('Suggested Matches', suggestedChoices, {
        emptyText: 'Prepared voices with names or metadata similar to the selected role will appear here.',
        countLabel: `${suggestedChoices.length}`,
    }));
    container.appendChild(createGroup('Recent Voices', recentChoices, {
        emptyText: 'Recently used voices will appear here.',
        countLabel: `${recentChoices.length}`,
    }));
    container.appendChild(createGroup('Voice Library', libraryChoices, {
        emptyText: 'No unused prepared voices are available yet. Open Voice Studio to create or import one.',
        countLabel: `${availableChoices.length}`,
    }));
};

IndexTTSApp.prototype.normalizeScriptCanvasSpeakerKey = function(value) {
    return String(value || '')
        .replace(/\.(wav|mp3|ogg|flac|m4a)$/i, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '');
};

IndexTTSApp.prototype.getScriptCanvasSpeakerChoices = function() {
    ensureScriptCanvasVoiceLibraryState(this);
    const speakers = Array.isArray(this.voiceLibraryState.speakers) ? this.voiceLibraryState.speakers : [];
    const characterChoices = (Array.isArray(this.voiceLibraryState.characterProfiles) ? this.voiceLibraryState.characterProfiles : [])
        .map((character) => {
            const filename = this.getCharacterProfileVoiceFilename?.(character) || '';
            const speaker = speakers.find((item) => item.filename === filename);
            const label = this.getCharacterProfileScriptLabel?.(character) || '';
            if (!filename || !speaker || !label) {
                return null;
            }
            return {
                character,
                profile: character,
                speaker,
                filename,
                label,
            };
        })
        .filter(Boolean);

    const profiledFilenames = new Set(characterChoices.map((choice) => choice.filename));
    const characterLabelKeys = new Set(characterChoices.map((choice) => this.normalizeScriptCanvasSpeakerKey(choice.label)));
    const fallbackVoiceChoices = speakers
        .filter((speaker) => speaker?.filename)
        .filter((speaker) => !profiledFilenames.has(speaker.filename))
        .map((speaker) => ({
            speaker,
            filename: speaker.filename,
            label: this.getSpeakerScriptLabel(speaker),
        }))
        .filter((choice) => {
            const labelKey = this.normalizeScriptCanvasSpeakerKey(choice.label);
            return labelKey && !characterLabelKeys.has(labelKey);
        });

    return [
        ...characterChoices,
        ...fallbackVoiceChoices,
    ];
};

IndexTTSApp.prototype.findScriptCanvasSpeakerByLabel = function(label) {
    const targetKey = this.normalizeScriptCanvasSpeakerKey(label);
    if (!targetKey) {
        return null;
    }

    return this.getScriptCanvasAssignedVoiceForLabel(label)
        || this.findScriptCanvasSpeakerChoice(label);
};

IndexTTSApp.prototype.getScriptCanvasCharacterProfilesForCast = function(castLabels = []) {
    const selectedKeys = new Set(
        (Array.isArray(castLabels) ? castLabels : [])
            .map((label) => this.normalizeScriptCanvasSpeakerKey(label))
            .filter(Boolean),
    );

    return this.getScriptCanvasSpeakerChoices()
        .filter((choice) => {
            if (!selectedKeys.size) {
                return true;
            }
            return selectedKeys.has(this.normalizeScriptCanvasSpeakerKey(choice.label));
        })
        .map((choice) => {
            const profile = choice.profile
                || choice.character
                || choice.speaker?.character_profile
                || choice.speaker?.characterProfile;
            if (!profile || typeof profile !== 'object') {
                return null;
            }
            return {
                character_id: profile.id || '',
                speaker_filename: choice.filename,
                voice_filename: profile.voice_filename || profile.voiceFilename || choice.filename,
                script_label: profile.script_label || profile.scriptLabel || choice.label,
                role_aliases: profile.role_aliases || profile.roleAliases || [],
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
        })
        .filter((profile) => profile && profile.script_label);
};
