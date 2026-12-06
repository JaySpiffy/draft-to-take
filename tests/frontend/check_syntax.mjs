import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const TARGET_DIRS = [
    path.join(REPO_ROOT, 'frontend', 'src'),
    path.join(REPO_ROOT, 'tests', 'frontend'),
];

const SKIP_DIR_NAMES = new Set([
    'artifacts',
    'node_modules',
]);

const CHECK_EXTENSIONS = new Set([
    '.js',
    '.mjs',
]);

function collectSyntaxTargets(directory, targets = []) {
    if (!fs.existsSync(directory)) {
        return targets;
    }

    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            if (!SKIP_DIR_NAMES.has(entry.name)) {
                collectSyntaxTargets(fullPath, targets);
            }
            continue;
        }

        if (entry.isFile() && CHECK_EXTENSIONS.has(path.extname(entry.name))) {
            targets.push(fullPath);
        }
    }

    return targets;
}

const targets = TARGET_DIRS.flatMap((directory) => collectSyntaxTargets(directory));
let failureCount = 0;

for (const target of targets) {
    const result = spawnSync(process.execPath, ['--check', target], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
    });

    if (result.status !== 0) {
        failureCount += 1;
        console.error(`[syntax] FAIL ${path.relative(REPO_ROOT, target)}`);
        if (result.stdout) {
            console.error(result.stdout.trim());
        }
        if (result.stderr) {
            console.error(result.stderr.trim());
        }
    }
}

if (failureCount) {
    console.error(`[syntax] ${failureCount} file(s) failed syntax checks.`);
    process.exit(1);
}

console.log(`[syntax] ${targets.length} JavaScript file(s) passed syntax checks.`);
