import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');

const readCss = (filename) => fs.readFileSync(
    path.join(repoRoot, 'frontend', 'assets', 'css', filename),
    'utf8',
);

const baseCss = readCss('base.css');
const componentsCss = readCss('components.css');
const layoutCss = readCss('layout.css');
const workflowsCss = readCss('workflows.css');

const semanticTokens = [
    '--status-info-bg',
    '--status-info-text',
    '--status-success-bg',
    '--status-success-text',
    '--status-warning-bg',
    '--status-warning-text',
    '--status-danger-bg',
    '--status-danger-text',
    '--status-neutral-bg',
    '--status-neutral-text',
    '--button-strong-bg',
    '--button-strong-text',
];

semanticTokens.forEach((token) => {
    const declarations = baseCss.match(new RegExp(`${token.replaceAll('-', '\\-')}\\s*:`, 'g')) || [];
    assert.ok(declarations.length >= 2, `${token} should define light and dark values`);
});

assert.match(layoutCss, /\.studio-sidebar-toggle[\s\S]*background: var\(--control-bg\)/);
assert.match(layoutCss, /\.demo-project-card[\s\S]*background: var\(--surface-panel\)/);
assert.match(workflowsCss, /\.studio-tool-tab\.active[\s\S]*background: var\(--button-strong-bg\)/);
assert.match(workflowsCss, /\.script-canvas-cast-assigned-row[\s\S]*background: var\(--status-success-bg\)/);
assert.match(workflowsCss, /\.script-canvas-cast-missing-row \{[\s\S]*background: var\(--status-warning-bg\)/);

const retiredStatusColors = [
    '#dcfce7',
    '#166534',
    '#dbeafe',
    '#1d4ed8',
    '#eff6ff',
    '#b45309',
    '#fef3c7',
    '#92400e',
    '#fee2e2',
    '#991b1b',
];

retiredStatusColors.forEach((color) => {
    [componentsCss, layoutCss, workflowsCss].forEach((css, index) => {
        const filename = ['components.css', 'layout.css', 'workflows.css'][index];
        assert.equal(
            css.toLowerCase().includes(color),
            false,
            `${color} should use a semantic theme token in ${filename}`,
        );
    });
});

console.log('[unit] Semantic theme token contract passed.');
