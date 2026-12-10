'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { spawnSync } = require('node:child_process');
const { inspectVersionedPatch, sha256Source } = require('../scripts/apply-versioned-core-patch.cjs');
const { patchMainMenuNavigation } = require('../patch-moodle-ifrn.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const MANIFEST_REL = 'src/MoodleIFRN/patches/tabs-outlet-activated-guard.manifest.json';
const TARGET_REL = 'src/core/components/tabs-outlet/tabs-outlet.ts';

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
    'src/core/services/urlschemes.ts',
    'cordova-plugin-moodleapp/src/android/SecureStorage.java',
    'src/core/services/sites.ts',
    'src/core/services/navigator.ts',
    TARGET_REL,
    'src/MoodleIFRN/patch-moodle-ifrn.js',
    'src/MoodleIFRN/moodle-course/patch-course-menu.cjs',
    'src/MoodleIFRN/moodle-course/patch-loading-animation.cjs',
    'src/MoodleIFRN/scripts/apply-versioned-core-patch.cjs',
    'src/MoodleIFRN/patches/tabs-outlet-activated-guard.patch',
    MANIFEST_REL,
    'src/MoodleIFRN/patches/p0.4-session-quarantine.patch',
    'src/MoodleIFRN/patches/p0.4-session-quarantine.manifest.json',
];

function getCleanTabsOutletBase() {
    const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, MANIFEST_REL), 'utf8'));
    const patchedSource = fs.readFileSync(path.join(REPO_ROOT, TARGET_REL), 'utf8');
    assert.equal(
        sha256Source(Buffer.from(patchedSource, 'utf8')),
        manifest.targets[0].postSha256,
        'fixture precisa partir da versão pós-patch registrada',
    );

    const patchedBlock = `        const outlet = this.ionTabs().outlet;
        this.subscriptions.push(outlet.activateEvents.subscribe((component?: Partial<ViewDidLeave>) => {
            if (this.isDestroyed || !outlet.isActivated) {
                return;
            }

            const activeComponent = outlet.component as Partial<ViewDidLeave>;
            if (component !== undefined && activeComponent !== component) {
                return;
            }

            this.lastActiveComponent = activeComponent;
        }));`;
    const baseBlock = `        this.subscriptions.push(this.ionTabs().outlet.activateEvents.subscribe(() => {
            this.lastActiveComponent = this.ionTabs().outlet.component;
        }));`;
    assert.equal(patchedSource.split(patchedBlock).length, 2, 'bloco pós-patch deve ocorrer uma vez');
    const baseSource = patchedSource.replace(patchedBlock, baseBlock);
    assert.equal(sha256Source(Buffer.from(baseSource, 'utf8')), manifest.targets[0].baseSha256);

    return { baseSource, manifest };
}

function createDisposableCopy(t, tabsOutletContent) {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ifrn-patch-reapply-'));
    t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));

    for (const rel of REQUIRED_FILES) {
        const dst = path.join(tempRoot, rel);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        if (rel === TARGET_REL && tabsOutletContent !== undefined) {
            fs.writeFileSync(dst, tabsOutletContent, 'utf8');
        } else {
            fs.copyFileSync(path.join(REPO_ROOT, rel), dst);
        }
    }

    return tempRoot;
}

function runPatchScript(cwd, extraArgs = []) {
    return spawnSync(process.execPath, ['src/MoodleIFRN/patch-moodle-ifrn.js', ...extraArgs], {
        cwd,
        encoding: 'utf8',
    });
}

test('patch-moodle-ifrn.js aplica a correção do tabs-outlet em cópia limpa compatível e é idempotente', t => {
    const { baseSource, manifest } = getCleanTabsOutletBase();
    const tempRoot = createDisposableCopy(t, baseSource);
    const targetPath = path.join(tempRoot, TARGET_REL);
    const manifestPath = path.join(tempRoot, MANIFEST_REL);

    assert.equal(inspectVersionedPatch(manifestPath, tempRoot).state, 'ready');

    const firstRun = runPatchScript(tempRoot);
    assert.equal(firstRun.status, 0, firstRun.stderr || firstRun.stdout);
    assert.match(firstRun.stdout, /tabs-outlet\.ts — guarda de ativação do outlet aplicada/);

    const afterFirst = fs.readFileSync(targetPath, 'utf8');
    assert.equal(sha256Source(Buffer.from(afterFirst, 'utf8')), manifest.targets[0].postSha256);
    assert.equal(inspectVersionedPatch(manifestPath, tempRoot).state, 'already-applied');

    const snapshotAfterFirst = new Map(
        REQUIRED_FILES.map(rel => [rel, fs.readFileSync(path.join(tempRoot, rel), 'utf8')]),
    );

    const secondRun = runPatchScript(tempRoot);
    assert.equal(secondRun.status, 0, secondRun.stderr || secondRun.stdout);
    assert.match(secondRun.stdout, /tabs-outlet\.ts já possui a guarda de ativação do outlet/);

    for (const [rel, expected] of snapshotAfterFirst.entries()) {
        assert.equal(
            fs.readFileSync(path.join(tempRoot, rel), 'utf8'),
            expected,
            `Segunda execução não deve alterar ${rel}`,
        );
    }
});

test('patch-moodle-ifrn.js detecta incompatibilidade quando tabs-outlet.ts muda e não sobrescreve código desconhecido', t => {
    const { baseSource } = getCleanTabsOutletBase();
    const incompatible = baseSource.replace(
        'this.lastActiveComponent = this.ionTabs().outlet.component;',
        'this.lastActiveComponent = this.futureMoodleOutletHandler();',
    );
    assert.notEqual(incompatible, baseSource);

    const tempRoot = createDisposableCopy(t, incompatible);
    const targetPath = path.join(tempRoot, TARGET_REL);

    const result = runPatchScript(tempRoot);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /incompatível/i);
    assert.match(result.stderr, /tabs-outlet\.ts/);
    assert.equal(fs.readFileSync(targetPath, 'utf8'), incompatible);
});

test('patch-moodle-ifrn.js continua compatível quando o arquivo .patch é convertido para CRLF no Windows', t => {
    const { baseSource, manifest } = getCleanTabsOutletBase();
    const tempRoot = createDisposableCopy(t, baseSource);
    const patchPath = path.join(tempRoot, manifest.patchPath);
    const crlfPatch = fs.readFileSync(patchPath, 'utf8').replace(/\r?\n/g, '\r\n');
    fs.writeFileSync(patchPath, crlfPatch, 'utf8');

    const result = runPatchScript(tempRoot);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const applied = fs.readFileSync(path.join(tempRoot, TARGET_REL), 'utf8');
    assert.equal(sha256Source(Buffer.from(applied, 'utf8')), manifest.targets[0].postSha256);
});

test('patch-moodle-ifrn.js preserva todos os patches existentes e sua ordem de execução', () => {
    const source = fs.readFileSync(path.join(REPO_ROOT, 'src/MoodleIFRN/patch-moodle-ifrn.js'), 'utf8');
    const mainBody = source.slice(source.indexOf('function main()'), source.indexOf('function patchCourseMenusOnly()'));
    const expectedOrder = [
        'patchLoginModule();',
        'patchMobileAuthCallback();',
        'patchMainMenuNavigation();',
        'patchAngularAssets();',
        'patchGulpfile();',
        'patchPackageScripts();',
        'patchIndexEarlyHandoff();',
        'patchCourseIndexRoute();',
        'patchCourseIndexDrawerStyle();',
        'patchCourseMenu(PROJECT_ROOT);',
        'patchLoadingAnimation(PROJECT_ROOT);',
        'patchTabsOutletActivation(PROJECT_ROOT);',
        'patchP04SessionQuarantine(PROJECT_ROOT);',
    ];

    let cursor = -1;
    for (const call of expectedOrder) {
        const index = mainBody.indexOf(call);
        assert.ok(index > cursor, `Ordem inesperada ou chamada ausente em main(): ${call}`);
        cursor = index;
    }
});

test('patch-moodle-ifrn.js direciona a entrada do app ao Marketplace IFRN e é idempotente', t => {
    const tempRoot = createDisposableCopy(t);
    const mainMenuPath = path.join(tempRoot, 'src/core/features/mainmenu/mainmenu.module.ts');
    let mainMenu = fs.readFileSync(mainMenuPath, 'utf8');
    mainMenu = mainMenu.replace("redirectTo: 'login/marketplace-ifrn'", "redirectTo: 'main'");
    assert.notEqual(mainMenu, fs.readFileSync(mainMenuPath, 'utf8'), 'fixture deve conter a rota Marketplace atual');
    fs.writeFileSync(mainMenuPath, mainMenu, 'utf8');

    patchMainMenuNavigation(tempRoot);
    mainMenu = fs.readFileSync(mainMenuPath, 'utf8');
    assert.match(mainMenu, /path:\s*'',\s*pathMatch:\s*'full',[\s\S]*?redirectTo:\s*'login\/marketplace-ifrn'/);

    patchMainMenuNavigation(tempRoot);
    assert.equal(fs.readFileSync(mainMenuPath, 'utf8'), mainMenu);
});

test('patch-moodle-ifrn.js rejeita destino inicial desconhecido sem sobrescrevê-lo', t => {
    const tempRoot = createDisposableCopy(t);
    const mainMenuPath = path.join(tempRoot, 'src/core/features/mainmenu/mainmenu.module.ts');
    const original = fs.readFileSync(mainMenuPath, 'utf8');
    const incompatible = original.replace("redirectTo: 'login/marketplace-ifrn'", "redirectTo: 'future-home'");
    assert.notEqual(incompatible, original);
    fs.writeFileSync(mainMenuPath, incompatible, 'utf8');

    assert.throws(() => patchMainMenuNavigation(tempRoot), /rota inicial/i);
    assert.equal(fs.readFileSync(mainMenuPath, 'utf8'), incompatible);
});
