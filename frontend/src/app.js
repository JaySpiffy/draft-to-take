// IndexTTS2 Frontend Application - Main Entry Point
// Import all modules with proper error handling
const FRONTEND_BUILD_VERSION = '2026-12-06-quality-polish-216';
window.__INDEXTTS_BUILD_VERSION = FRONTEND_BUILD_VERSION;

// Initialize the app with proper module loading
async function initializeApp() {
    try {
        // Import core module first to ensure IndexTTSApp is defined
        await import(`./modules/core.js?v=${FRONTEND_BUILD_VERSION}`);
        
        // Verify IndexTTSApp is available before importing other modules
        if (typeof IndexTTSApp === 'undefined') {
            throw new Error('IndexTTSApp is not defined after importing core.js');
        }
        
        // Import core audio studio modules first
        await Promise.all([
            import(`./modules/appShell.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/draftSession.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/layoutState.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/voiceLibrary.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/sfxLibrary.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/audioTools.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/eventListeners.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/scriptCanvasEvents.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/voiceLibraryEvents.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/appSettingsEvents.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/uiLifecycleEvents.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/api.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/appSettings.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/languageCapabilities.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/modelManager.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/updateManager.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/pronunciationDictionary.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/conversationGenerationSettings.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/projectState.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/scriptCanvas.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/speakerPrep.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/timelineEditor.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/timelineTakeHistory.js?v=${FRONTEND_BUILD_VERSION}`),
            import(`./modules/uiUtils.js?v=${FRONTEND_BUILD_VERSION}`)
        ]);

        // Isolate optional workspaces so an experimental module failure never bricks core audio startup
        const optionalModules = [
            'transcriptionWorkspace.js',
            'productionStudio.js',
            'productionStudioEvents.js',
            'webmcp.js',
        ];
        const optionalResults = await Promise.allSettled(
            optionalModules.map((mod) => import(`./modules/${mod}?v=${FRONTEND_BUILD_VERSION}`))
        );
        optionalResults.forEach((res, idx) => {
            if (res.status === 'rejected') {
                console.warn(`Optional module ${optionalModules[idx]} failed to load:`, res.reason);
            }
        });
        
        // Wait for DOM to be ready
        if (document.readyState !== 'complete') {
            await new Promise(resolve => {
                if (document.readyState === 'loading') {
                    document.addEventListener('DOMContentLoaded', resolve, { once: true });
                } else {
                    resolve();
                }
            });
        }
        
        // Initialize the app
        if (typeof IndexTTSApp !== 'undefined') {
            window.app = new IndexTTSApp();

            // Add speaker upload event listener if the element exists
            const speakerFileInput = document.getElementById('speaker-file-input');
            if (speakerFileInput) {
                speakerFileInput.addEventListener('change', () => {
                    if (speakerFileInput.files.length > 0) {
                        app.uploadSpeaker();
                    }
                });
            }
        } else {
            console.error('IndexTTSApp class is not defined');
        }
    } catch (error) {
        console.error('Failed to initialize app:', error);
        if (typeof document !== 'undefined' && document.body && !document.getElementById('app-startup-error-banner')) {
            const banner = document.createElement('div');
            banner.id = 'app-startup-error-banner';
            banner.setAttribute('role', 'alert');
            banner.style.cssText = 'margin:1rem;padding:0.85rem 1.1rem;border-radius:0.5rem;border:1px solid #ef4444;background:#fef2f2;color:#991b1b;font-family:system-ui,sans-serif;font-size:0.9rem;';
            banner.textContent = `Draft to Take failed to finish starting up (${error?.message || 'module load error'}). Hard-refresh the browser (Ctrl+F5) and check the console if this persists.`;
            document.body.prepend(banner);
        }
    }
}

// Initialize the app when the page loads
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeApp);
} else {
    initializeApp();
}
