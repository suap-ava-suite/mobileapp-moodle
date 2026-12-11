'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');

const compile = file => ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function storage() {
    const values = new Map();
    return {
        values,
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, String(value)),
        removeItem: key => values.delete(key),
    };
}

function loadOAuthProfile(sessionStorage, localStorage) {
    const exports = {};
    vm.runInNewContext(compile('src/MoodleIFRN/mobilemoodle/core_mobile/oauth-profile.ts'), {
        exports, sessionStorage, localStorage, URL, Date,
    });

    return exports;
}

test('perfil persistido remove dados pessoais desnecessários e URLs de avatar com credenciais', () => {
    const sessionStorage = storage();
    const localStorage = storage();
    const profile = loadOAuthProfile(sessionStorage, localStorage);
    profile.saveOAuthProfile({
        identificacao: 'conta-ficticia', nome_usual: 'Estudante Fictício', cpf: '00000000000',
        data_de_nascimento: '2000-01-01', sexo: 'X', email: 'private@example.test',
        foto: 'https://ava.ifrn.edu.br/pluginfile.php/1/avatar.jpg?token=fixture-secret',
    }, 60);
    profile.readOAuthProfile();

    const serialized = localStorage.getItem(profile.OAUTH_PROFILE_KEY);
    assert.ok(serialized);
    assert.doesNotMatch(serialized, /00000000000|private@example\.test|fixture-secret|token=/i);
    assert.doesNotMatch(serialized, /cpf|data_de_nascimento|sexo/i);
    assert.equal(localStorage.getItem('ifrn_painel_profile'), null, 'o perfil seguro já fica no snapshot OAuth');
    assert.equal(JSON.parse(serialized).profile.foto, undefined);
});

test('snapshot do dashboard remove campos credenciais e tokeniza URLs antes do armazenamento', () => {
    const profile = loadOAuthProfile(storage(), storage());
    const snapshot = profile.sanitizePersistedDashboard({
        access_token: 'fixture-access', nested: { refreshToken: 'fixture-refresh', label: 'atividade' },
        avatar: 'https://ava.ifrn.edu.br/pluginfile.php/2/foto.png?wstoken=fixture-ws',
        file: 'https://ava.ifrn.edu.br/tokenpluginfile.php/fixture-key/2/file.pdf',
    });
    const serialized = JSON.stringify(snapshot);
    assert.doesNotMatch(serialized, /fixture-access|fixture-refresh|fixture-ws|fixture-key/i);
    assert.equal(snapshot.access_token, undefined);
    assert.equal(snapshot.nested.refreshToken, undefined);
    assert.match(snapshot.avatar, /wstoken=%5Bredacted%5D/);
    assert.equal(snapshot.file, '');
});

function authHarness() {
    const sessionStorage = storage();
    const localStorage = storage();
    const values = new Map();
    let delayNextStore = false;
    let releaseStore;
    const secureStorage = {
        async store(data) {
            if (delayNextStore) {
                delayNextStore = false;
                await new Promise(resolve => releaseStore = resolve);
            }
            for (const [key, value] of Object.entries(data)) values.set(key, value);
        },
        async get(key) { return { [key]: values.get(key) }; },
        async deleteCollection() { values.clear(); },
    };
    const mocks = {
        '@angular/common/http': { HttpBackend: class {}, HttpClient: class {}, HttpErrorResponse: class {}, HttpHeaders: class {} },
        '@angular/core': { Injectable: () => value => value, inject: () => ({}) },
        '@services/navigator': { CoreNavigator: {} },
        '@services/platform': { CorePlatform: { isMobile: () => true } },
        '@features/native/services/native': { CoreNative: { plugin: () => secureStorage } },
        'rxjs': { Observable: class {}, firstValueFrom: async () => ({}), map: () => ({}), throwError: () => ({}), timeout: () => ({}) },
        '../mobilemoodle/core_mobile/course-session-flags': { clearCourseSessionFlags() {} },
        '../mobilemoodle/core_mobile/oauth-profile': {
            clearOAuthProfile() {}, hasOAuthProfileMode: () => false, OAUTH_PROFILE_KEY: 'oauth',
            readOAuthProfile: () => null, saveOAuthProfile() {}, profileIdentity: () => 'fixture-user',
        },
        './suap-login-telemetry': { FRESH_PROFILE_SKIP_KEY: 'fresh-profile-skip' },
    };
    const exports = {};
    vm.runInNewContext(compile('src/MoodleIFRN/services_mobile/auth.service.ts'), {
        exports, require: key => mocks[key] || {}, sessionStorage, localStorage,
        atob: value => Buffer.from(value, 'base64').toString('binary'), Date,
    });
    const service = Object.create(exports.AuthService.prototype);
    service.accessToken = null;
    service.authGeneration = 0;
    service.secureStorageQueue = Promise.resolve();
    const access = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.sig`;
    const refreshA = 'refresh-a.payload.sig';
    const refreshB = 'refresh-b.payload.sig';

    return {
        service, sessionStorage, localStorage, values, access, refreshA, refreshB,
        delayStore() { delayNextStore = true; },
        releaseStore() { releaseStore?.(); },
    };
}

test('tokens não ficam em localStorage e logout seguido de novo login preserva o refresh mais recente', async () => {
    const h = authHarness();
    h.delayStore();
    const oldSave = h.service.saveSession({ access_token: h.access, refresh_token: h.refreshA });
    await new Promise(resolve => setImmediate(resolve));
    h.service.logout();
    const newSave = h.service.saveSession({ access_token: h.access, refresh_token: h.refreshB });
    h.releaseStore();
    await Promise.all([oldSave, newSave]);

    assert.equal(h.localStorage.getItem('ifrn_access_token'), null);
    assert.equal(h.localStorage.getItem('ifrn_refresh_token'), null);
    assert.equal(h.sessionStorage.getItem('ifrn_access_token'), h.access);
    assert.equal(h.values.get('refreshToken'), h.refreshB);
});

test('migra tokens legados para a sessão/cofre somente quando o dono legado corresponde à conta ativa', async () => {
    const h = authHarness();
    h.localStorage.setItem('ifrn_username', 'conta-a');
    h.localStorage.setItem('ifrn_access_token', h.access);
    h.localStorage.setItem('ifrn_refresh_token', h.refreshA);

    assert.equal(await h.service.restoreSession(), true);
    assert.equal(h.sessionStorage.getItem('ifrn_username'), 'conta-a');
    assert.equal(h.sessionStorage.getItem('ifrn_access_token'), h.access);
    assert.equal(h.values.get('refreshToken'), h.refreshA);
    assert.equal(h.localStorage.getItem('ifrn_username'), null);
    assert.equal(h.localStorage.getItem('ifrn_access_token'), null);
    assert.equal(h.localStorage.getItem('ifrn_refresh_token'), null);
});

test('tokens legados de outra conta são apagados e não substituem tokens ou refresh da conta ativa', async () => {
    const h = authHarness();
    const activeAccess = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 7200 })).toString('base64url')}.active`;
    h.sessionStorage.setItem('ifrn_username', 'conta-b');
    h.sessionStorage.setItem('ifrn_access_token', activeAccess);
    h.localStorage.setItem('ifrn_username', 'conta-a');
    h.localStorage.setItem('ifrn_access_token', h.access);
    h.localStorage.setItem('ifrn_refresh_token', h.refreshA);
    h.values.set('refreshToken', h.refreshB);

    assert.equal(await h.service.restoreSession(), true);
    assert.equal(h.sessionStorage.getItem('ifrn_username'), 'conta-b');
    assert.equal(h.sessionStorage.getItem('ifrn_access_token'), activeAccess);
    assert.equal(h.values.get('refreshToken'), h.refreshB);
    assert.equal(h.localStorage.getItem('ifrn_username'), null);
    assert.equal(h.localStorage.getItem('ifrn_access_token'), null);
    assert.equal(h.localStorage.getItem('ifrn_refresh_token'), null);
});
