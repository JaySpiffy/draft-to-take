// Shared modal, media player, range input, and theme lifecycle behavior.
IndexTTSApp.prototype.setupModalEvents = function() {
    console.log('DEBUG: setupModalEvents called');

    try {
        const modal = document.getElementById('audio-player-modal');
        const closeBtn = document.getElementById('close-audio-player');

        if (closeBtn) {
            closeBtn.addEventListener('click', () => {
                if (modal) modal.classList.remove('show');
                if (this.customMediaPlayer) {
                    this.customMediaPlayer.stop();
                }
            });
            console.log('DEBUG: Modal close button event listener added');
        } else {
            console.warn('DEBUG: close-audio-player not found');
        }

        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) {
                    modal.classList.remove('show');
                    if (this.customMediaPlayer) {
                        this.customMediaPlayer.stop();
                    }
                }
            });

            // Initialize custom media player when modal is first opened
            modal.addEventListener('shown', () => {
                this.initializeCustomMediaPlayer().catch(error => {
                    console.error('DEBUG: Modal player initialization failed:', error);
                });
            });
            console.log('DEBUG: Modal event listeners added');
        } else {
            console.warn('DEBUG: audio-player-modal not found');
        }

        const voiceAssignmentModal = document.getElementById('script-canvas-voice-assignment-modal');
        const voiceAssignmentCloseBtn = document.getElementById('close-script-canvas-voice-assignment-modal');
        if (voiceAssignmentCloseBtn) {
            voiceAssignmentCloseBtn.addEventListener('click', () => {
                this.closeScriptCanvasVoiceAssignmentModal?.();
            });
        }
        if (voiceAssignmentModal) {
            voiceAssignmentModal.addEventListener('click', (event) => {
                if (event.target === voiceAssignmentModal) {
                    this.closeScriptCanvasVoiceAssignmentModal?.();
                }
            });
        }
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.scriptCanvasState.scriptCanvasVoiceAssignmentModalOpen) {
                this.closeScriptCanvasVoiceAssignmentModal?.();
            }
        });

        const scriptSettingsPane = document.getElementById('app-settings');
        const scriptSettingsCloseBtn = document.getElementById('script-settings-modal-close-btn');

        if (scriptSettingsCloseBtn) {
            scriptSettingsCloseBtn.addEventListener('click', () => {
                this.closeScriptCanvasSettingsModal();
            });
        }

        if (scriptSettingsPane) {
            scriptSettingsPane.addEventListener('click', (event) => {
                if (this.scriptCanvasState.scriptCanvasSettingsModalOpen && event.target === scriptSettingsPane) {
                    this.closeScriptCanvasSettingsModal();
                }
            });
        }

        console.log('DEBUG: setupModalEvents completed successfully');
    } catch (error) {
        console.error('DEBUG: setupModalEvents error:', error);
    }
};

IndexTTSApp.prototype.initializeCustomMediaPlayer = async function() {
    console.log('DEBUG: initializeCustomMediaPlayer called');

    try {
        if (!this.customMediaPlayer) {
            if (typeof CustomMediaPlayer !== 'undefined') {
                this.customMediaPlayer = new CustomMediaPlayer('customMediaPlayer', {
                    waveColor: this.settingsState.isDarkMode ? '#63b3ed' : '#4299e1',
                    progressColor: this.settingsState.isDarkMode ? '#2c5282' : '#2b6cb0',
                    cursorColor: this.settingsState.isDarkMode ? '#1a365d' : '#1a365d',
                    barWidth: 2,
                    barRadius: 2,
                    responsive: true,
                    height: 100,
                    normalize: true,
                    backend: 'WebAudio'
                });
                console.log('DEBUG: CustomMediaPlayer initialized successfully');
            } else {
                throw new Error('CustomMediaPlayer class not available');
            }
        }

        if (!this.customMediaPlayer) {
            throw new Error('Custom media player could not be created');
        }

        if (this.customMediaPlayer.ready) {
            await this.customMediaPlayer.ready;
        }

        return this.customMediaPlayer;
    } catch (error) {
        console.error('DEBUG: initializeCustomMediaPlayer error:', error);
        throw error;
    }
};

IndexTTSApp.prototype.setupRangeInputs = function() {
    document.querySelectorAll('input[type="range"]').forEach(input => {
        const updateValue = () => {
            const valueDisplay = input.nextElementSibling;
            if (valueDisplay && valueDisplay.classList.contains('range-value')) {
                valueDisplay.textContent = input.value;
            }
        };

        input.addEventListener('input', updateValue);
        updateValue();
    });
};

IndexTTSApp.prototype.setupDarkMode = function() {
    document.body.classList.toggle('dark-mode', Boolean(this.settingsState.isDarkMode));
    this.refreshThemeControls?.();
};

IndexTTSApp.prototype.setupThemeControls = function() {
    const themeToggleButton = document.getElementById('theme-settings-toggle-btn');
    if (themeToggleButton && !themeToggleButton.dataset.themeBound) {
        themeToggleButton.addEventListener('click', () => {
            this.toggleDarkMode();
        });
        themeToggleButton.dataset.themeBound = 'true';
    }

    this.refreshThemeControls?.();
};

IndexTTSApp.prototype.refreshThemeControls = function() {
    const themeToggleButton = document.getElementById('theme-settings-toggle-btn');
    const themeToggleLabel = document.getElementById('theme-settings-toggle-label');
    const themeStatus = document.getElementById('theme-settings-status');

    if (themeToggleButton) {
        themeToggleButton.innerHTML = this.settingsState.isDarkMode
            ? '<i class="fas fa-sun"></i> <span id="theme-settings-toggle-label">Switch to Light Theme</span>'
            : '<i class="fas fa-moon"></i> <span id="theme-settings-toggle-label">Switch to Dark Theme</span>';
        themeToggleButton.setAttribute('aria-pressed', this.settingsState.isDarkMode ? 'true' : 'false');
    } else if (themeToggleLabel) {
        themeToggleLabel.textContent = this.settingsState.isDarkMode ? 'Switch to Light Theme' : 'Switch to Dark Theme';
    }

    if (themeStatus) {
        themeStatus.textContent = this.settingsState.isDarkMode
            ? 'Dark theme is active across the app and saved for this browser.'
            : 'Light theme is active across the app and saved for this browser.';
    }
};

IndexTTSApp.prototype.toggleDarkMode = function() {
    this.settingsState.isDarkMode = !this.settingsState.isDarkMode;

    document.body.classList.toggle('dark-mode', this.settingsState.isDarkMode);
    this.refreshThemeControls?.();

    if (typeof this.applyScriptCanvasCornerMenuState === 'function') {
        this.applyScriptCanvasCornerMenuState();
    }

    // Save preference
    localStorage.setItem('darkMode', this.settingsState.isDarkMode.toString());
};
