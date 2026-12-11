const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');

function loadLanguageService() {
    const filename = path.join(__dirname, '..', 'services_mobile', 'ifrn-language.ts');
    const source = fs.readFileSync(filename, 'utf8');
    const output = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    let currentLanguage = 'en';
    let resolveChange;
    let changeCalls = 0;
    const translations = [];
    const storage = new Map();
    const session = new Map();
    let oauthMode = true;
    let profile = null;
    const module = { exports: {} };
    const CoreLang = {
        getCurrentLanguageSync: () => currentLanguage,
        changeCurrentLanguage: async (language, saveSetting) => {
            assert.equal(saveSetting, false);
            changeCalls++;
            if (resolveChange === 'immediate') {
                currentLanguage = language;
                return;
            }
            await new Promise(resolve => { resolveChange = resolve; });
            currentLanguage = language;
        },
    };
    const Translate = { setTranslation: (...args) => translations.push(args) };
    const localStorage = {
        getItem: key => storage.has(key) ? storage.get(key) : null,
        setItem: (key, value) => storage.set(key, String(value)),
    };

    vm.runInNewContext(output, {
        module,
        exports: module.exports,
        localStorage,
        sessionStorage: { getItem: key => session.get(key) ?? null },
        require: id => {
            if (id === '@services/lang') return { CoreLang };
            if (id === '@singletons') return { Translate };
            if (id === '../mobilemoodle/core_mobile/oauth-profile') {
                return { hasOAuthProfileMode: () => oauthMode, readOAuthProfile: () => profile };
            }
            throw new Error(`Unexpected import: ${id}`);
        },
    }, { filename });

    return {
        service: module.exports,
        get changeCalls() { return changeCalls; },
        get translations() { return translations; },
        finishChange: () => resolveChange(),
        setImmediateMode: () => { resolveChange = 'immediate'; },
        setAccount: (identity, owner = identity) => {
            profile = identity ? { identity } : null;
            session.set('ifrn_painel_owner', owner);
        },
        setLegacyAccount: (identity, owner = identity) => {
            oauthMode = false;
            session.set('ifrn_username', identity);
            session.set('ifrn_painel_owner', owner);
        },
        storage,
        get currentLanguage() { return currentLanguage; },
    };
}

test('Painel prewarm and first course click share one pending language change', async () => {
    const harness = loadLanguageService();
    const prewarm = harness.service.useIfrnBrazilianPortuguese();
    const courseClick = harness.service.useIfrnBrazilianPortuguese();

    assert.equal(harness.changeCalls, 1);
    assert.equal(harness.translations.length, 1);
    harness.finishChange();
    await Promise.all([prewarm, courseClick]);

    assert.equal(harness.currentLanguage, 'pt-br');
    assert.equal(harness.translations.length, 2);
    await harness.service.useIfrnBrazilianPortuguese();
    assert.equal(harness.changeCalls, 1);
});

test('explicit user language preference persists and is respected by useIfrnBrazilianPortuguese', async () => {
    const harness = loadLanguageService();
    harness.setImmediateMode();
    harness.setAccount('conta-a');

    await harness.service.useIfrnBrazilianPortuguese();
    assert.equal(harness.currentLanguage, 'pt-br');

    await harness.service.setIfrnUserLanguage('en');
    assert.equal(harness.currentLanguage, 'en');
    assert.equal(harness.service.getIfrnCurrentLanguage(), 'en');

    // Reentrar no Painel ou abrir outro curso não sobrescreve o idioma escolhido pelo usuário.
    await harness.service.useIfrnBrazilianPortuguese();
    assert.equal(harness.currentLanguage, 'en');

    await harness.service.setIfrnUserLanguage('pt-br');
    assert.equal(harness.currentLanguage, 'pt-br');
    assert.equal(harness.service.getIfrnCurrentLanguage(), 'pt-br');
});

test('each account restores its own language and ignores the old device preference', async () => {
    const harness = loadLanguageService();
    const language = harness.service;
    harness.setImmediateMode();
    harness.storage.set('ifrn_user_preferred_language', 'en');
    harness.setAccount('conta-a');
    assert.equal(language.getIfrnCurrentLanguage(), 'pt-br');
    await language.setIfrnUserLanguage('en');

    harness.setAccount('conta-b');
    await language.useIfrnBrazilianPortuguese();
    assert.equal(harness.currentLanguage, 'pt-br');
    await language.setIfrnUserLanguage('pt-br');

    harness.setAccount('conta-a');
    await language.useIfrnBrazilianPortuguese();
    assert.equal(harness.currentLanguage, 'en');
    harness.setLegacyAccount('conta-b');
    assert.equal(language.readIfrnPreferredLanguage(), 'pt-br');
});

test('reapplies the new account language after an earlier account change finishes', async () => {
    const harness = loadLanguageService();
    harness.setAccount('conta-a');
    const earlier = harness.service.setIfrnUserLanguage('en');
    harness.setAccount('conta-b');
    const later = harness.service.useIfrnBrazilianPortuguese();
    harness.finishChange();
    harness.setImmediateMode();
    await Promise.all([earlier, later]);
    assert.equal(harness.currentLanguage, 'pt-br');
});

test('cannot read or save a preference when the active identity disagrees with the Panel owner', async () => {
    const harness = loadLanguageService();
    harness.setAccount('conta-a', 'conta-b');
    assert.equal(harness.service.readIfrnPreferredLanguage(), null);
    await assert.rejects(harness.service.setIfrnUserLanguage('en'), /identificar a conta ativa/);
    assert.equal(harness.storage.size, 0);
});
