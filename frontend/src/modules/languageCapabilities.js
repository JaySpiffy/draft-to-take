// Production language capability reporting for Settings.

const setLanguageCapabilityText = (id, value) => {
    const element = document.getElementById(id);
    if (element) {
        element.textContent = String(value || '');
    }
};

IndexTTSApp.prototype.renderLanguageCapabilities = function() {
    const snapshot = this.settingsState.languageCapabilitySnapshot || {};
    const loading = Boolean(this.settingsState.languageCapabilityLoading);
    const error = String(this.settingsState.languageCapabilityError || '');
    const production = snapshot.production_dialogue || {};
    const designer = snapshot.prepared_voice_design || {};
    const dubbing = snapshot.future_dubbing || {};
    const supported = Array.isArray(production.supported_languages)
        ? production.supported_languages
        : [];
    const english = supported.find((item) => item?.code === 'en') || supported[0] || {};

    setLanguageCapabilityText(
        'language-capability-status',
        loading
            ? 'Checking the active production engine...'
            : (error || 'Language support is reported by the active production dialogue engine.'),
    );
    setLanguageCapabilityText('language-production-value', english.label || 'English');
    setLanguageCapabilityText(
        'language-production-detail',
        production.engine_name
            ? `${production.engine_name} renders Script Canvas, audiobook, speech, and timeline dialogue.`
            : 'IndexTTS2 renders production dialogue.',
    );
    setLanguageCapabilityText('language-engine-value', production.engine_name || 'IndexTTS2');
    setLanguageCapabilityText(
        'language-engine-detail',
        production.unsupported_language_behavior === 'blocked'
            ? 'Unsupported languages are blocked before model loading.'
            : 'Only validated production languages are available.',
    );
    setLanguageCapabilityText('language-designer-value', designer.engine_name || 'OmniVoice');
    setLanguageCapabilityText(
        'language-designer-detail',
        designer.notice || 'Creates prepared synthetic voice WAVs; it does not change Script Canvas language support.',
    );
    setLanguageCapabilityText(
        'language-dubbing-value',
        dubbing.enabled ? 'Enabled' : 'Research only',
    );
    setLanguageCapabilityText(
        'language-dubbing-detail',
        dubbing.reason || 'Multilingual dubbing is not available until a production engine passes validation.',
    );

    const badge = document.getElementById('language-production-status');
    if (badge) {
        badge.textContent = english.production_ready ? 'Supported' : 'Unavailable';
        badge.dataset.state = english.production_ready ? 'supported' : 'unavailable';
    }
};

IndexTTSApp.prototype.refreshLanguageCapabilities = async function(options = {}) {
    const { notify = false } = options;
    this.settingsState.languageCapabilityLoading = true;
    this.settingsState.languageCapabilityError = '';
    this.renderLanguageCapabilities();
    try {
        const snapshot = await this.fetchLanguageCapabilities({
            suppressErrorNotification: !notify,
            suppressErrorLog: !notify,
        });
        this.settingsState.languageCapabilitySnapshot = snapshot;
        this.renderLanguageCapabilities();
        if (notify) {
            this.showNotification('Language support', 'Production language status refreshed.', 'success');
        }
        return snapshot;
    } catch (error) {
        this.settingsState.languageCapabilityError = error.message || 'Language capability status is unavailable.';
        this.renderLanguageCapabilities();
        throw error;
    } finally {
        this.settingsState.languageCapabilityLoading = false;
        this.renderLanguageCapabilities();
    }
};
