import {
    apiRequest,
    assert,
    createIsolatedPage,
    launchBrowser,
    waitForAppReady,
} from '../support/browserHarness.mjs';

export const scenarioName = 'script-canvas-legacy-project-restore';

export async function run() {
    const saveName = `pw-legacy-script-canvas-${Date.now()}.json`;
    const legacyScript = [
        'Narrator: The old workflow opens on a brand new canvas.',
        'Maya: Good, because the scene should be editable right here.',
    ].join('\n');

    await apiRequest('/conversation/projects/save', {
        method: 'POST',
        body: JSON.stringify({
            save_name: saveName,
            project_data: {
                conversationTitle: 'Legacy Restore Smoke',
                scriptText: legacyScript,
                autoDetectEmotion: true,
                overlapPlanText: '',
                generationSettings: {},
                parsedScript: null,
                conversationScript: [],
                currentConversationId: 'legacy-conversation-id',
                currentConversationData: {
                    lines: [{ line: 1, speaker: 'Narrator', text: 'Legacy data should not open the old results screen.' }],
                },
                currentTab: 'conversation-results',
            },
        }),
    });

    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);

    try {
        await waitForAppReady(page);

        await page.evaluate(async (targetSaveName) => {
            await window.app.refreshSavedProjects();
            await window.app.loadProjectBySaveName(targetSaveName);
        }, saveName);

        await page.waitForFunction(() => window.app?.currentTab === 'script-canvas', undefined, { timeout: 60000 });

        const state = await page.evaluate(() => ({
            currentPage: window.app.currentPage,
            currentTab: window.app.currentTab,
            title: document.getElementById('script-canvas-title')?.value || '',
            editorText: document.getElementById('script-canvas-editor')?.value || '',
            hasWorkflowPane: Boolean(document.getElementById('conversation-workflow')),
            hasResultsPane: Boolean(document.getElementById('conversation-results')),
            chapterCount: Array.isArray(window.app.scriptCanvasChapters) ? window.app.scriptCanvasChapters.length : 0,
        }));

        assert(state.currentPage === 'studio', `Expected studio page, got ${state.currentPage}`);
        assert(state.currentTab === 'script-canvas', `Expected script-canvas tab, got ${state.currentTab}`);
        assert(state.title === 'Legacy Restore Smoke', `Expected restored title, got "${state.title}"`);
        assert(state.editorText.includes('Maya: Good'), 'Expected legacy script text in Script Canvas editor.');
        assert(state.chapterCount >= 1, 'Expected restored legacy script to become at least one Script Canvas chapter.');
        assert(!state.hasWorkflowPane, 'Legacy workflow pane should not exist in the DOM.');
        assert(!state.hasResultsPane, 'Legacy results pane should not exist in the DOM.');

        return {
            saveName,
            currentTab: state.currentTab,
            chapterCount: state.chapterCount,
        };
    } finally {
        await context.close();
        await browser.close();
        await apiRequest(`/conversation/projects/${encodeURIComponent(saveName)}`, {
            method: 'DELETE',
        }).catch(() => {});
    }
}
