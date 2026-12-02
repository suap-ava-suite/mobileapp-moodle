const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { assertCordovaRuntime, assertStandardSessionCore, assertP04SessionQuarantineCore } = require('../scripts/cordova-runtime-check.cjs');

test('native build refuses missing/empty Cordova bridge and accepts a complete platform bridge', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ifrn-runtime-test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true })); // Only this test-owned temp directory.
    assert.throws(() => assertCordovaRuntime(root, 'android'), /ausente ou incompleto/);
    const file = path.join(root, 'platforms/android/platform_www/cordova.js');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '');
    assert.throws(() => assertCordovaRuntime(root, 'android'), /ausente ou incompleto/);
    fs.writeFileSync(file, '/* Synthetic runtime contract, not a deployable Cordova bridge. */\n' +
        '// cordova/platform cordova/channel\n' + ' '.repeat(4096));
    assert.throws(() => assertCordovaRuntime(root, 'android'), /plugin Moodle/);
    const plugin = path.join(root, 'platforms/android/platform_www/plugins/cordova-plugin-moodleapp/www/index.js');
    fs.mkdirSync(path.dirname(plugin), { recursive: true });
    fs.writeFileSync(plugin, 'module.exports = {};');
    assert.throws(() => assertCordovaRuntime(root, 'android'), /wrapper/);
    fs.writeFileSync(plugin, 'cordova.define("cordova-plugin-moodleapp.moodleapp", function(require, exports, module) { module.exports = {}; });');
    assert.equal(assertCordovaRuntime(root, 'android'), file);
    assert.throws(() => assertCordovaRuntime(root, '../outside'), /inválida/);
});

test('retired session patch is rejected without overwriting local code', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ifrn-session-baseline-test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const file = path.join(root, 'sites.ts');
    const source = 'synthetic official baseline';
    fs.writeFileSync(file, source);
    const targets = [{ path: 'sites.ts', baseSha256: require('node:crypto').createHash('sha256').update(source).digest('hex') }];
    assert.equal(assertStandardSessionCore(root, targets), 1);
    fs.writeFileSync(file, 'synthetic experimental mutation');
    assert.throws(() => assertStandardSessionCore(root, targets), /worktree isolado/);
    assert.equal(fs.readFileSync(file, 'utf8'), 'synthetic experimental mutation');
    assert.throws(() => assertStandardSessionCore(root, [{ ...targets[0], path: '../outside.ts' }]), /baseline de sessão/);
});

test('P0.4 session quarantine guard verifies applied core and matching node_modules plugin without overwriting', t => {
    const repoRoot = path.resolve(__dirname, '../../..');
    assert.equal(assertP04SessionQuarantineCore(repoRoot), 6);

    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ifrn-p04-guard-test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const crypto = require('node:crypto');
    const sha = value => crypto.createHash('sha256').update(value.replace(/\r\n/g, '\n')).digest('hex');
    const baseText = 'export class SecureStorage { old = 1; }\n';
    const postText = 'export class SecureStorage { new = 2; }\n';
    const patchText = 'diff --git a/cordova-plugin-moodleapp/src/ts/plugins/SecureStorage.ts b/cordova-plugin-moodleapp/src/ts/plugins/SecureStorage.ts\n';

    const targetRel = 'cordova-plugin-moodleapp/src/ts/plugins/SecureStorage.ts';
    const patchRel = 'src/MoodleIFRN/patches/test-p04.patch';
    const manifestRel = 'src/MoodleIFRN/patches/test-p04.manifest.json';

    fs.mkdirSync(path.join(root, path.dirname(targetRel)), { recursive: true });
    fs.mkdirSync(path.join(root, path.dirname(patchRel)), { recursive: true });
    fs.writeFileSync(path.join(root, patchRel), patchText);
    fs.writeFileSync(path.join(root, manifestRel), JSON.stringify({
        schema: 'ifrn-core-patch/v1',
        id: 'ifrn-test-p04-guard.v1',
        baseCommit: 'synthetic',
        patchPath: patchRel,
        patchSha256: sha(patchText),
        targets: [{ path: targetRel, baseSha256: sha(baseText), postSha256: sha(postText) }],
    }));

    // Unapplied baseline must fail closed.
    fs.writeFileSync(path.join(root, targetRel), baseText);
    assert.throws(() => assertP04SessionQuarantineCore(root, manifestRel), /não contém o patch P0\.4/);
    assert.equal(fs.readFileSync(path.join(root, targetRel), 'utf8'), baseText);

    // Applied target passes.
    fs.writeFileSync(path.join(root, targetRel), postText);
    assert.equal(assertP04SessionQuarantineCore(root, manifestRel), 1);

    // Stale node_modules plugin fails closed.
    const nmPlugin = path.join(root, 'node_modules', targetRel);
    fs.mkdirSync(path.dirname(nmPlugin), { recursive: true });
    fs.writeFileSync(nmPlugin, baseText);
    assert.throws(() => assertP04SessionQuarantineCore(root, manifestRel), /diverge da versão P0\.4/);

    // Matching node_modules plugin passes.
    fs.writeFileSync(nmPlugin, postText);
    assert.equal(assertP04SessionQuarantineCore(root, manifestRel), 1);
});
