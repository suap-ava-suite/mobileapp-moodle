'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { publishIfrnLanguagePack } = require('../scripts/copy-ifrn-language-pack.cjs');

function makeProject(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ifrn-langpack-hook-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const source = path.join(root, 'src/MoodleIFRN/services_mobile/ifrn-language.ts');
    fs.mkdirSync(path.dirname(source), { recursive: true });
    fs.writeFileSync(source, `const IFRN_PT_BR = { 'first': 'Português', 'second': 'Opção' };`);
    fs.mkdirSync(path.join(root, 'www'), { recursive: true });
    fs.writeFileSync(path.join(root, 'www/index.html'), '<html></html>');

    return root;
}

test('after_prepare republishes the same catalog to www and Android native assets', t => {
    const root = makeProject(t);
    const androidWww = path.join(root, 'platforms/android/app/src/main/assets/www');
    fs.mkdirSync(androidWww, { recursive: true });
    fs.writeFileSync(path.join(androidWww, 'index.html'), '<html></html>');
    fs.mkdirSync(path.join(androidWww, 'assets/lang'), { recursive: true });
    fs.writeFileSync(path.join(androidWww, 'assets/lang/pt-br.json'), '{"stale":"data"}');

    const result = publishIfrnLanguagePack(root, ['android']);
    const expected = '{"first":"Português","second":"Opção"}';

    assert.equal(result.entries, 2);
    assert.deepEqual(result.targets, [
        path.join(root, 'www/assets/lang/pt-br.json'),
        path.join(androidWww, 'assets/lang/pt-br.json'),
    ]);
    for (const target of result.targets) {
        assert.equal(fs.readFileSync(target, 'utf8'), expected);
    }
});

test('after_prepare supports the iOS Cordova www copy without changing unrelated platforms', t => {
    const root = makeProject(t);
    const iosWww = path.join(root, 'platforms/ios/www');
    fs.mkdirSync(iosWww, { recursive: true });
    fs.writeFileSync(path.join(iosWww, 'index.html'), '<html></html>');

    const result = publishIfrnLanguagePack(root, ['ios']);

    assert.equal(result.targets.length, 2);
    assert.ok(fs.existsSync(path.join(iosWww, 'assets/lang/pt-br.json')));
    assert.equal(fs.existsSync(path.join(root, 'platforms/android/app/src/main/assets/www/assets/lang/pt-br.json')), false);
});

test('after_prepare fails if the web build or requested platform assets are missing', t => {
    const root = makeProject(t);

    assert.throws(() => publishIfrnLanguagePack(root, ['android']), /Assets preparados do Cordova para android/);
    fs.rmSync(path.join(root, 'www/index.html'));
    assert.throws(() => publishIfrnLanguagePack(root, []), /Build web Cordova ausente/);
});
