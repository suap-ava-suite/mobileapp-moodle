const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');

function loadLanguageService(initialStorage) {
    const filename = path.join(__dirname, '..', 'services_mobile', 'ifrn-language.ts');
    const source = fs.readFileSync(filename, 'utf8');
    const output = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    let currentLanguage = 'en';
    let resolveChange;
    let changeCalls = 0;
    const changeHistory = [];
    const translations = [];
    const storage = initialStorage ? new Map(initialStorage) : new Map();
    const session = new Map();
    let oauthMode = true;
    let profile = null;
    const langChangeListeners = [];
    const activeTables = {
        en: {
            'core.user.participants': 'Participants',
            'addon.competency.competencies': 'Competencies',
            'core.grades.grades': 'Grades',
        },
    };
    const loader = {
        translationFiles: {},
        translations: {},
    };
    const emitLangChange = lang => {
        for (const callback of langChangeListeners) {
            callback({ lang });
        }
    };
    const module = { exports: {} };
    const CoreLang = {
        getCurrentLanguageSync: () => currentLanguage,
        changeCurrentLanguage: async (language, saveSetting) => {
            changeCalls++;
            changeHistory.push({ language, saveSetting });
            if (resolveChange === 'immediate') {
                currentLanguage = language;
                emitLangChange(language);

                return;
            }
            await new Promise(resolve => { resolveChange = resolve; });
            currentLanguage = language;
            emitLangChange(language);
        },
    };
    const Translate = {
        currentLoader: loader,
        onLangChange: {
            subscribe: callback => {
                langChangeListeners.push(callback);

                return { unsubscribe: () => {} };
            },
        },
        setTranslation: (lang, table, shouldMerge) => {
            translations.push([lang, table, shouldMerge]);
            activeTables[lang] = shouldMerge ? { ...(activeTables[lang] ?? {}), ...table } : { ...table };
        },
        instant: key => activeTables[currentLanguage]?.[key] ?? activeTables.en[key] ?? key,
        simulateReloadLang: lang => {
            // Mirrors MoodleTranslateLoader.getTranslation() -> applySiteStrings()
            const fromLoader = loader.translationFiles[lang] ?? loader.translations[lang] ?? {};
            activeTables[lang] = { ...fromLoader };
        },
    };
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
        get changeHistory() { return changeHistory; },
        get translations() { return translations; },
        loader,
        Translate,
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
        simulateExternalLangChange: lang => {
            currentLanguage = lang;
            emitLangChange(lang);
        },
        wipeActiveTranslations: lang => {
            activeTables[lang] = {};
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

test('course language preference persists while Panel entry remains Portuguese', async () => {
    const harness = loadLanguageService();
    harness.setImmediateMode();
    harness.setAccount('conta-a');

    await harness.service.useIfrnBrazilianPortuguese();
    assert.equal(harness.currentLanguage, 'pt-br');

    await harness.service.setIfrnUserLanguage('en');
    assert.equal(harness.currentLanguage, 'en');
    assert.equal(harness.service.getIfrnCurrentLanguage(), 'en');

    // Course-to-course navigation retains the course language preference.
    await harness.service.useIfrnBrazilianPortuguese();
    assert.equal(harness.currentLanguage, 'en');

    // Returning to the Panel switches Moodle chrome to Portuguese without changing the saved preference.
    await harness.service.useIfrnBrazilianPortuguese(true);
    assert.equal(harness.currentLanguage, 'pt-br');
    assert.equal(harness.service.getIfrnCurrentLanguage(), 'en');

    // Entering a course restores the selected language.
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

test('seeds MoodleTranslateLoader so reloadLang on AVA login/logout never wipes pt-BR course tabs', async () => {
    const harness = loadLanguageService();
    harness.setImmediateMode();
    harness.setAccount('conta-a');

    await harness.service.useIfrnBrazilianPortuguese();
    assert.equal(harness.changeHistory.at(-1).saveSetting, true);
    assert.equal(harness.loader.translationFiles['pt-br']['core.user.participants'], 'Participantes');
    assert.equal(harness.loader.translationFiles['pt-br']['addon.competency.competencies'], 'Competências');
    assert.equal(harness.loader.translations['pt-br']['core.grades.grades'], 'Notas');

    // Simulates CoreSites LOGOUT/LOGIN -> CoreLang.clearCustomStrings / loadCustomStringsFromSite -> Translate.reloadLang('pt-br').
    harness.Translate.simulateReloadLang('pt-br');
    assert.equal(harness.Translate.instant('core.user.participants'), 'Participantes');
    assert.equal(harness.Translate.instant('addon.competency.competencies'), 'Competências');
    assert.equal(harness.Translate.instant('core.grades.grades'), 'Notas');
});

test('synchronizer keeps Panel Portuguese and course screens in the selected language', async () => {
    const harness = loadLanguageService();
    harness.setImmediateMode();
    harness.setAccount('conta-a');
    harness.service.installIfrnLanguageSynchronizer();
    await harness.service.useIfrnBrazilianPortuguese();
    const callsAfterBoot = harness.changeCalls;

    // Simulates iOS Simulator (en-US) CoreCourseForceLanguage / CoreLang.initializeCurrentLanguage drift.
    harness.simulateExternalLangChange('en-us');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(harness.currentLanguage, 'pt-br');
    assert.equal(harness.Translate.instant('core.user.participants'), 'Participantes');
    assert.equal(harness.Translate.instant('addon.competency.competencies'), 'Competências');
    assert.equal(harness.changeCalls, callsAfterBoot + 1);

    // User switches dynamically to English: course tabs must resolve in English and stay English even if a course forces pt_br.
    await harness.service.setIfrnUserLanguage('en');
    assert.equal(harness.currentLanguage, 'en');
    assert.equal(harness.Translate.instant('core.user.participants'), 'Participants');
    assert.equal(harness.Translate.instant('addon.competency.competencies'), 'Competencies');

    harness.simulateExternalLangChange('pt_br');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(harness.currentLanguage, 'en');
    assert.equal(harness.Translate.instant('core.user.participants'), 'Participants');

    // Returning to the Panel changes the core Moodle language, but not the account preference.
    await harness.service.useIfrnBrazilianPortuguese(true);
    assert.equal(harness.currentLanguage, 'pt-br');
    harness.simulateExternalLangChange('en-us');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(harness.currentLanguage, 'pt-br');
    assert.equal(harness.service.getIfrnCurrentLanguage(), 'en');

    // Opening a course again restores the account's English preference.
    await harness.service.useIfrnBrazilianPortuguese();
    assert.equal(harness.currentLanguage, 'en');
});

test('recovers pt-BR translations if ngx-translate table was cleared while currentLanguage stayed pt-br', async () => {
    const harness = loadLanguageService();
    harness.setImmediateMode();
    harness.setAccount('conta-a');

    await harness.service.useIfrnBrazilianPortuguese();
    harness.wipeActiveTranslations('pt-br');
    assert.equal(harness.Translate.instant('core.user.participants'), 'Participants');

    await harness.service.useIfrnBrazilianPortuguese();
    assert.equal(harness.Translate.instant('core.user.participants'), 'Participantes');
    assert.equal(harness.Translate.instant('addon.competency.competencies'), 'Competências');
});

test('preference persists across simulated app restart for the active account', async () => {
    const firstBoot = loadLanguageService();
    firstBoot.setImmediateMode();
    firstBoot.setAccount('conta-a');
    await firstBoot.service.setIfrnUserLanguage('en');

    const secondBoot = loadLanguageService(firstBoot.storage);
    secondBoot.setImmediateMode();
    secondBoot.setAccount('conta-a');
    secondBoot.service.installIfrnLanguageSynchronizer();
    await secondBoot.service.useIfrnBrazilianPortuguese();
    assert.equal(secondBoot.currentLanguage, 'en');
    assert.equal(secondBoot.Translate.instant('core.user.participants'), 'Participants');

    // Temporary force=true does not overwrite saved CoreConfig setting.
    await secondBoot.service.useIfrnBrazilianPortuguese(true);
    assert.equal(secondBoot.changeHistory.at(-1).saveSetting, false);
    assert.equal(secondBoot.service.getIfrnCurrentLanguage(), 'en');
});
