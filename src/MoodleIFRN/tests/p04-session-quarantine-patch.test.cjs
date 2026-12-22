'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { execFileSync, spawnSync } = require('node:child_process');
const { inspectVersionedPatch, sha256Source } = require('../scripts/apply-versioned-core-patch.cjs');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const MANIFEST_REL = 'src/MoodleIFRN/patches/p0.4-session-quarantine.manifest.json';

const REQUIRED_FILES = [
    'angular.json',
    'gulpfile.js',
    'package.json',
    'src/index.html',
    'src/core/features/login/login.module.ts',
    'src/core/features/mainmenu/mainmenu.module.ts',
    'src/core/features/course/pages/index/index.ts',
    'src/core/features/course/pages/index/index.html',
    'src/core/features/course/pages/contents/contents.ts',
    'src/core/features/course/pages/contents/contents.html',
    'src/core/features/course/components/course-format/course-format.ts',
    'src/core/features/course/components/course-index/course-index.html',
    'src/core/components/loading/core-loading.html',
    'src/core/components/tabs-outlet/tabs-outlet.ts',
    'src/addons/notifications/pages/settings/settings.html',
    'src/addons/notifications/pages/settings/settings.ts',
    'src/core/services/navigator.ts',
    'src/core/services/urlschemes.ts',
    'src/MoodleIFRN/patch-moodle-ifrn.js',
    'src/MoodleIFRN/moodle-course/patch-course-menu.cjs',
    'src/MoodleIFRN/moodle-course/patch-loading-animation.cjs',
    'src/MoodleIFRN/scripts/apply-versioned-core-patch.cjs',
    'src/MoodleIFRN/patches/tabs-outlet-activated-guard.patch',
    'src/MoodleIFRN/patches/tabs-outlet-activated-guard.manifest.json',
    'src/MoodleIFRN/patches/p0.4-session-quarantine.patch',
    MANIFEST_REL,
];

function loadManifestAndBases() {
    const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, MANIFEST_REL), 'utf8'));
    const baseSources = new Map();
    for (const target of manifest.targets) {
        const base = execFileSync('git', ['show', `${manifest.baseCommit}:${target.path}`], {
            cwd: REPO_ROOT,
            encoding: 'utf8',
        });
        assert.equal(sha256Source(Buffer.from(base, 'utf8')), target.baseSha256, target.path);
        baseSources.set(target.path, base);
    }

    return { manifest, baseSources };
}

function createDisposableCopy(t, { manifest, baseSources }, overrides = new Map()) {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ifrn-p04-patch-reapply-'));
    t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));

    for (const rel of REQUIRED_FILES) {
        const dst = path.join(tempRoot, rel);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(path.join(REPO_ROOT, rel), dst);
    }

    for (const target of manifest.targets) {
        const dst = path.join(tempRoot, target.path);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        const content = overrides.has(target.path) ? overrides.get(target.path) : baseSources.get(target.path);
        fs.writeFileSync(dst, content, 'utf8');
    }

    return tempRoot;
}

function runPatchScript(cwd, extraArgs = []) {
    return spawnSync(process.execPath, ['src/MoodleIFRN/patch-moodle-ifrn.js', ...extraArgs], {
        cwd,
        encoding: 'utf8',
    });
}

test('patch-moodle-ifrn.js aplica os 2 arquivos externos P0.4 em cópia limpa compatível e é idempotente', t => {
    const data = loadManifestAndBases();
    assert.equal(data.manifest.targets.length, 2, 'O patch externo P0.4 deve limitar-se a SecureStorage.java e sites.ts');
    const tempRoot = createDisposableCopy(t, data);
    const manifestPath = path.join(tempRoot, MANIFEST_REL);

    assert.equal(inspectVersionedPatch(manifestPath, tempRoot).state, 'ready');

    const firstRun = runPatchScript(tempRoot);
    assert.equal(firstRun.status, 0, firstRun.stderr || firstRun.stdout);
    assert.match(firstRun.stdout, /P0\.4 — isolamento de sessão, quarentena visível e guarda SQLite PRAGMA aplicados/);

    assert.equal(inspectVersionedPatch(manifestPath, tempRoot).state, 'already-applied');
    for (const target of data.manifest.targets) {
        const actual = fs.readFileSync(path.join(tempRoot, target.path), 'utf8');
        assert.equal(sha256Source(Buffer.from(actual, 'utf8')), target.postSha256, target.path);
    }

    const snapshot = new Map(
        data.manifest.targets.map(target => [target.path, fs.readFileSync(path.join(tempRoot, target.path), 'utf8')]),
    );

    const secondRun = runPatchScript(tempRoot);
    assert.equal(secondRun.status, 0, secondRun.stderr || secondRun.stdout);
    assert.match(secondRun.stdout, /P0\.4 — isolamento de sessão e quarentena visível já estavam aplicados/);

    for (const [rel, expected] of snapshot.entries()) {
        assert.equal(fs.readFileSync(path.join(tempRoot, rel), 'utf8'), expected, `Segunda execução não deve alterar ${rel}`);
    }
});

test('patch-moodle-ifrn.js --p04-session-only aplica e verifica somente o conjunto P0.4', t => {
    const data = loadManifestAndBases();
    const tempRoot = createDisposableCopy(t, data);
    const manifestPath = path.join(tempRoot, MANIFEST_REL);

    const result = runPatchScript(tempRoot, ['--p04-session-only']);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(inspectVersionedPatch(manifestPath, tempRoot).state, 'already-applied');
});

test('patch-moodle-ifrn.js falha de forma segura (fail-closed) se um alvo P0.4 mudar em futura versão do Moodle', t => {
    const data = loadManifestAndBases();
    const mutatedTarget = 'src/core/services/sites.ts';
    const mutatedSource = data.baseSources.get(mutatedTarget) + '\n// upstream incompatible change\n';
    const tempRoot = createDisposableCopy(t, data, new Map([[mutatedTarget, mutatedSource]]));

    const result = runPatchScript(tempRoot);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /incompatível/i);
    assert.match(result.stderr, /sites\.ts/);
    assert.equal(fs.readFileSync(path.join(tempRoot, mutatedTarget), 'utf8'), mutatedSource);
});

test('patch-moodle-ifrn.js mantém compatibilidade quando p0.4-session-quarantine.patch está em CRLF no Windows', t => {
    const data = loadManifestAndBases();
    const tempRoot = createDisposableCopy(t, data);
    const patchPath = path.join(tempRoot, data.manifest.patchPath);
    fs.writeFileSync(patchPath, fs.readFileSync(patchPath, 'utf8').replace(/\r?\n/g, '\r\n'), 'utf8');

    const result = runPatchScript(tempRoot);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(inspectVersionedPatch(path.join(tempRoot, MANIFEST_REL), tempRoot).state, 'already-applied');
});
