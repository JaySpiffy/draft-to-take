import {
    assert,
    createIsolatedPage,
    launchBrowser,
    waitForAppReady,
} from '../support/browserHarness.mjs';

export const scenarioName = 'studio-new-blank-project-opens-script-canvas';

export async function run() {
    const browser = await launchBrowser();
    const { context, page } = await createIsolatedPage(browser);
    const browserErrors = [];

    page.on('pageerror', (error) => {
        browserErrors.push(error.message || String(error));
    });
    page.on('console', (message) => {
        if (message.type() === 'error') {
            browserErrors.push(message.text());
        }
    });

    try {
        await waitForAppReady(page);

        await page.locator('[data-page="studio"]').click();
        await page.waitForFunction(() => (
            window.app?.currentPage === 'studio'
            && window.app?.studioViewMode === 'hub'
        ), undefined, { timeout: 60000 });

        const before = await page.evaluate(() => ({
            currentPage: window.app?.currentPage || '',
            studioViewMode: window.app?.studioViewMode || '',
            currentTab: window.app?.currentTab || '',
            hasNewProjectButton: Boolean(document.getElementById('studio-new-project-btn')),
            scriptCanvasEditorVisible: (() => {
                const pane = document.getElementById('script-canvas');
                if (!pane) return false;
                const style = window.getComputedStyle(pane);
                return style.display !== 'none' && style.visibility !== 'hidden' && pane.getClientRects().length > 0;
            })(),
        }));

        assert(before.hasNewProjectButton, 'Expected Studio hub to render the New Blank Project button.');
        assert(before.studioViewMode === 'hub', `Expected Studio hub before click, got ${before.studioViewMode}`);
        assert(!before.scriptCanvasEditorVisible, 'Script Canvas editor should not be visible before clicking New Blank Project.');

        await page.locator('#studio-new-project-btn').click();
        await page.waitForFunction(() => (
            window.app?.currentPage === 'studio'
            && window.app?.studioViewMode === 'editor'
            && window.app?.currentTab === 'script-canvas'
            && document.getElementById('script-canvas')?.classList.contains('active')
        ), undefined, { timeout: 60000 });

        const after = await page.evaluate(() => ({
            currentPage: window.app?.currentPage || '',
            studioViewMode: window.app?.studioViewMode || '',
            currentTab: window.app?.currentTab || '',
            scriptCanvasEditorActive: document.getElementById('script-canvas')?.classList.contains('active') || false,
            scriptCanvasEditorVisible: (() => {
                const pane = document.getElementById('script-canvas');
                if (!pane) return false;
                const style = window.getComputedStyle(pane);
                return style.display !== 'none' && style.visibility !== 'hidden' && pane.getClientRects().length > 0;
            })(),
            title: document.getElementById('script-canvas-title')?.value || '',
            editorText: document.getElementById('script-canvas-editor')?.value || '',
            chapterCount: Array.isArray(window.app?.scriptCanvasChapters) ? window.app.scriptCanvasChapters.length : 0,
            selectedChapterId: window.app?.selectedScriptCanvasChapterId || null,
            selectedSceneId: window.app?.selectedScriptCanvasSceneId || null,
        }));

        assert(after.currentPage === 'studio', `Expected studio page after click, got ${after.currentPage}`);
        assert(after.studioViewMode === 'editor', `Expected editor view after click, got ${after.studioViewMode}`);
        assert(after.currentTab === 'script-canvas', `Expected script-canvas tab after click, got ${after.currentTab}`);
        assert(after.scriptCanvasEditorActive, 'Expected Script Canvas pane to be active after clicking New Blank Project.');
        assert(after.scriptCanvasEditorVisible, 'Expected Script Canvas pane to be visible after clicking New Blank Project.');
        assert(after.title === '', `Expected blank Script Canvas title, got "${after.title}"`);
        assert(after.editorText === '', 'Expected blank Script Canvas editor after starting a blank project.');
        assert(after.chapterCount === 0, `Expected no Script Canvas chapters after starting blank, got ${after.chapterCount}`);
        assert(after.selectedChapterId === null, `Expected no selected chapter after starting blank, got ${after.selectedChapterId}`);
        assert(after.selectedSceneId === null, `Expected no selected scene after starting blank, got ${after.selectedSceneId}`);
        assert(browserErrors.length === 0, `Browser errors while starting a blank project:\n${browserErrors.join('\n')}`);

        return {
            currentTab: after.currentTab,
            studioViewMode: after.studioViewMode,
            chapterCount: after.chapterCount,
        };
    } finally {
        await context.close();
        await browser.close();
    }
}
