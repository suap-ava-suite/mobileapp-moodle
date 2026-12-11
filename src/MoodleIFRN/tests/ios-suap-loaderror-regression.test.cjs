const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { webcrypto } = require('node:crypto');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const HELPER_PATH = path.join(ROOT, 'src', 'MoodleIFRN', 'services_mobile', 'inappbrowser-load-error.ts');
const COURSE_SSO_PATH = path.join(ROOT, 'src', 'MoodleIFRN', 'services_mobile', 'course-sso-browser.ts');
const PAINEL_AVA_PATH = path.join(ROOT, 'src', 'MoodleIFRN', 'services_mobile', 'painel-ava.service.ts');
const PROFILE_BROWSER_PATH = path.join(ROOT, 'src', 'MoodleIFRN', 'services_mobile', 'suap-profile-browser.service.ts');

function loadTsModule(filePath, mocks = {}, extraGlobals = {}) {
    const source = fs.readFileSync(filePath, 'utf8');
    const compiled = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
        fileName: filePath,
    }).outputText;

    const mod = { exports: {} };
    const sandbox = {
        module: mod,
        exports: mod.exports,
        require: (id) => {
            if (Object.prototype.hasOwnProperty.call(mocks, id)) {
                return mocks[id];
            }
            if (id.startsWith('./') || id.startsWith('../')) {
                const resolved = path.resolve(path.dirname(filePath), id);
                if (fs.existsSync(`${resolved}.ts`)) {
                    return loadTsModule(`${resolved}.ts`, mocks, extraGlobals);
                }
            }

            return require(id);
        },
        console,
        URL,
        window: { crypto: webcrypto },
        setTimeout,
        clearTimeout,
        Date,
        Promise,
        performance,
        get localStorage() {
            return globalThis.localStorage;
        },
        get sessionStorage() {
            return globalThis.sessionStorage;
        },
        ...extraGlobals,
    };
    vm.runInNewContext(compiled, sandbox, { filename: filePath });

    return mod.exports;
}

function createFakeBrowser() {
    const listeners = new Map();
    let closed = false;
    let hidden = true;
    const loadedAfterBeforeload = [];
    const executedScripts = [];

    return {
        on(eventName) {
            return {
                subscribe(cb) {
                    if (!listeners.has(eventName)) {
                        listeners.set(eventName, new Set());
                    }
                    listeners.get(eventName).add(cb);

                    return {
                        unsubscribe() {
                            listeners.get(eventName)?.delete(cb);
                        },
                    };
                },
            };
        },
        emit(eventName, payload = {}) {
            for (const cb of Array.from(listeners.get(eventName) || [])) {
                cb(payload);
            }
        },
        _loadAfterBeforeload(url) {
            loadedAfterBeforeload.push(url);
        },
        executeScript({ code }) {
            executedScripts.push(code);

            return Promise.resolve(['{}']);
        },
        insertCSS() {
            return Promise.resolve();
        },
        hide() {
            hidden = true;
        },
        show() {
            hidden = false;
        },
        close() {
            closed = true;
        },
        get closed() {
            return closed;
        },
        get hidden() {
            return hidden;
        },
        loadedAfterBeforeload,
        executedScripts,
    };
}

function createPainelServiceHarness(extraGlobals = {}) {
    const { Observable, map, of, throwError, timeout } = require('rxjs');
    const browsers = [];
    let closeCalls = 0;

    const painelModule = loadTsModule(PAINEL_AVA_PATH, {
        '@angular/common/http': { HttpErrorResponse: class HttpErrorResponse extends Error {} },
        '@angular/core': { Injectable: () => (cls) => cls },
        './suap-login-telemetry': {
            clearFreshPanelProfile: () => {},
            consumeFreshPanelProfile: () => false,
            markFreshPanelProfile: () => {},
            reportSuapDuration: () => {},
        },
        '@static/opener': {
            CoreOpener: {
                openInApp: () => {
                    const b = createFakeBrowser();
                    browsers.push(b);

                    return b;
                },
                closeInAppBrowser: () => {
                    closeCalls++;
                },
                getInAppBrowserInstance: () => browsers[browsers.length - 1],
            },
        },
        rxjs: { Observable, map, of, throwError, timeout },
    }, extraGlobals);

    const storage = new Map();
    const session = new Map();
    globalThis.localStorage = {
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => storage.set(k, String(v)),
        removeItem: (k) => storage.delete(k),
    };
    globalThis.sessionStorage = {
        getItem: (k) => (session.has(k) ? session.get(k) : null),
        setItem: (k, v) => session.set(k, String(v)),
        removeItem: (k) => session.delete(k),
    };

    return {
        service: new painelModule.PainelAvaService(),
        browsers,
        storage,
        session,
        getCloseCalls: () => closeCalls,
    };
}

function verifyPainelSession(browser, identity) {
    browser.emit('loadstop', { url: 'https://ava.ifrn.edu.br/' });
    const preflight = browser.executedScripts.at(-1);
    assert.match(preflight, /usuario\/info/);
    assert.doesNotMatch(preflight, /api\/v1\/diarios/);
    const nonce = preflight.match(/var nonce = "([^"]+)"/)[1];
    browser.emit('message', { data: { type: 'ifrn-panel-session-identity', nonce, identity } });
    assert.match(browser.executedScripts.at(-1), /window\.location\.reload\(\)/);
    browser.emit('loadstop', { url: 'https://ava.ifrn.edu.br/' });
    assert.match(browser.executedScripts.at(-1), /api\/v1\/diarios/);

    return nonce;
}

test('classifyInAppBrowserLoadError diferencia iOS de Android e ignora -999/102 somente no iOS', () => {
    const helper = loadTsModule(HELPER_PATH);

    // iOS: -999 e 102 são cancelamentos legítimos de navegação WKWebView
    for (const code of [-999, '-999']) {
        const res = helper.classifyInAppBrowserLoadError({ code }, { isIos: true });
        assert.equal(res.ignorable, true);
        assert.equal(res.code, -999);
        assert.equal(res.domain, 'NSURLErrorDomain');
        assert.equal(res.reason, 'nsurl-cancelled');
    }
    for (const code of [102, '102']) {
        const res = helper.classifyInAppBrowserLoadError({ code }, { isIos: true });
        assert.equal(res.ignorable, true);
        assert.equal(res.code, 102);
        assert.equal(res.domain, 'WebKitErrorDomain');
        assert.equal(res.reason, 'webkit-policy-interrupted');
    }

    // Android: preserva comportamento estrito — NENHUM código (nem -999 nem 102) é ignorado
    for (const code of [-999, 102, -2, -6, -8, -11, -1]) {
        const res = helper.classifyInAppBrowserLoadError({ code }, { isIos: false });
        assert.equal(res.ignorable, false, `Android nunca deve ignorar código ${code}`);
        assert.equal(res.reason, 'real-error');
    }

    // iOS: falhas reais de rede, DNS, timeout, ATS, TLS/SSL e códigos ausentes continuam falhando
    for (const code of [-1009, -1001, -1003, -1004, -1022, -1202]) {
        const res = helper.classifyInAppBrowserLoadError({ code }, { isIos: true });
        assert.equal(res.ignorable, false, `iOS não deve ignorar erro real ${code}`);
        assert.equal(res.domain, 'NSURLErrorDomain');
        assert.equal(res.reason, 'real-error');
    }
    for (const event of [undefined, null, {}, { code: 'abc' }, { code: '' }]) {
        const res = helper.classifyInAppBrowserLoadError(event, { isIos: true });
        assert.equal(res.ignorable, false);
        assert.equal(res.code, null);
    }
});

test('sanitizeDiagnosticUrl remove query strings, fragmentos, esquemas customizados e segmentos sensíveis no path', () => {
    const helper = loadTsModule(HELPER_PATH);

    assert.equal(
        helper.sanitizeDiagnosticUrl('https://ava.ifrn.edu.br/authenticate/?code=SECRET_CODE&state=SECRET_STATE#frag'),
        'https://ava.ifrn.edu.br/authenticate/',
    );
    assert.equal(
        helper.sanitizeDiagnosticUrl('https://suap.ifrn.edu.br/token/SUPER_SECRET_TOKEN_XYZ/continue'),
        'https://suap.ifrn.edu.br/token/:redacted/continue',
    );
    assert.equal(
        helper.sanitizeDiagnosticUrl('https://suap.ifrn.edu.br/alunos/20261234567890/perfil'),
        'https://suap.ifrn.edu.br/alunos/:redacted/perfil',
    );
    assert.equal(
        helper.sanitizeDiagnosticUrl('https://ava.ifrn.edu.br/auth/eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9/done'),
        'https://ava.ifrn.edu.br/auth/:redacted/done',
    );
    assert.equal(
        helper.sanitizeDiagnosticUrl('https://ava.ifrn.edu.br/curso/2026123456/detalhes'),
        'https://ava.ifrn.edu.br/curso/:id/detalhes',
    );
    assert.equal(helper.sanitizeDiagnosticUrl('moodlemobile://token=SECRET_MOODLE_TOKEN'), 'moodlemobile://(redacted)');
    assert.equal(helper.sanitizeDiagnosticUrl('not-a-valid-url'), '');
    assert.equal(helper.sanitizeDiagnosticUrl(''), '');
});

test('PainelAvaService: cancelamentos consecutivos 102/-999 seguidos de login SUAP bem-sucedido no iOS + ausência de segredos nos logs', async () => {
    const capturedLogs = [];
    const fakeConsole = {
        log: (...args) => capturedLogs.push(args.join(' ')),
        warn: () => {},
        error: () => {},
    };
    const { service, browsers } = createPainelServiceHarness({ console: fakeConsole });

    const p1 = new Promise((resolve, reject) => {
        service.authenticateWithBrowser({ reuseSession: false, isIos: true, cancelRecoveryTimeoutMs: 200,
            expectedIdentity: '2026123456' }).subscribe({
            next: resolve,
            error: reject,
        });
    });

    const b1 = browsers[0];
    b1.emit('beforeload', { url: 'https://ava.ifrn.edu.br/' });
    b1.emit('loaderror', { url: 'https://ava.ifrn.edu.br/?ticket=SECRET_TICKET_1', code: 102, message: 'Frame load interrupted' });
    b1.emit('beforeload', { url: 'https://suap.ifrn.edu.br/o/authorize/?client_id=1&state=SECRET_STATE_2' });
    b1.emit('loaderror', { url: 'https://suap.ifrn.edu.br/token/SECRET_PATH_TOKEN_3?code=SECRET_OAUTH_4', code: -999, message: 'cancelled' });
    b1.emit('loaderror', { url: 'https://suap.ifrn.edu.br/alunos/20261234567890/', code: -999, message: 'cancelled' });
    b1.emit('loadstart', { url: 'https://suap.ifrn.edu.br/accounts/login/' });
    b1.emit('loadstop', { url: 'https://suap.ifrn.edu.br/accounts/login/' });
    assert.equal(b1.hidden, false, 'SUAP login deve ficar visível no loadstop após ignorar cancelamentos');

    b1.emit('beforeload', { url: 'https://ava.ifrn.edu.br/authenticate/?code=SECRET_OAUTH_5' });
    b1.emit('loaderror', { url: 'https://ava.ifrn.edu.br/authenticate/?code=SECRET_OAUTH_5', code: 102, message: 'Frame load interrupted' });
    const nonce1 = verifyPainelSession(b1, '2026123456');
    b1.emit('message', {
        data: {
            type: 'ifrn-painel-diarios',
            nonce: nonce1,
            ok: true,
            payload: { results: [{ id: 101, nome: 'Algoritmos' }] },
            profile: { matricula: '2026123456', nome_exibicao: 'Estudante Teste' },
            profileProbeLog: [],
        },
    });

    const result1 = await p1;
    assert.equal(result1.diariosCount, 1);

    const joinedLogs = capturedLogs.join('\n');
    for (const secret of ['SECRET_TICKET_1', 'SECRET_STATE_2', 'SECRET_PATH_TOKEN_3', 'SECRET_OAUTH_4', 'SECRET_OAUTH_5', '20261234567890']) {
        assert.equal(joinedLogs.includes(secret), false, `log não pode expor dado sensível: ${secret}`);
    }
});

test('PainelAvaService: cancelamento sem navegação subsequente dispara recovery timeout e não renova indefinidamente', async () => {
    const { service, browsers } = createPainelServiceHarness();

    const startedAt = Date.now();
    const p = new Promise((resolve, reject) => {
        service.authenticateWithBrowser({ reuseSession: false, isIos: true, cancelRecoveryTimeoutMs: 60,
            expectedIdentity: 'test-account' }).subscribe({
            next: resolve,
            error: reject,
        });
    });

    // Emite 102 e repete -999 a cada 25ms sem navegação subsequente: watchdog NÃO pode ser renovado indefinidamente
    browsers[0].emit('loaderror', { url: 'https://ava.ifrn.edu.br/', code: 102, message: 'Frame load interrupted' });
    const spam = setInterval(() => {
        browsers[0].emit('loaderror', { url: 'https://ava.ifrn.edu.br/', code: -999, message: 'cancelled' });
    }, 25);

    try {
        await assert.rejects(p, /Não foi possível carregar o login SUAP/);
        const elapsed = Date.now() - startedAt;
        assert.ok(elapsed < 400, `watchdog deveria expirar sem ser renovado indefinidamente (elapsed=${elapsed}ms)`);
    } finally {
        clearInterval(spam);
    }
});

test('PainelAvaService: falha real de rede após cancelamento legítimo falha imediatamente (iOS -1009 e Android -999/-2)', async () => {
    const { service, browsers } = createPainelServiceHarness();

    // iOS: cancelamento 102 seguido de falha real -1009
    const pIos = new Promise((resolve, reject) => {
        service.authenticateWithBrowser({ reuseSession: false, isIos: true, cancelRecoveryTimeoutMs: 5000,
            expectedIdentity: 'test-account' }).subscribe({
            next: resolve,
            error: reject,
        });
    });
    browsers[0].emit('loaderror', { url: 'https://ava.ifrn.edu.br/', code: 102, message: 'Frame load interrupted' });
    browsers[0].emit('loaderror', { url: 'https://suap.ifrn.edu.br/accounts/login/', code: -1009, message: 'Offline' });
    await assert.rejects(pIos, /Não foi possível carregar o login SUAP/);

    // Android: preservação estrita — mesmo -999 ou -2 falha imediatamente
    for (const code of [-999, -2]) {
        const pAndroid = new Promise((resolve, reject) => {
            service.authenticateWithBrowser({ reuseSession: false, isIos: false, expectedIdentity: 'test-account' }).subscribe({
                next: resolve,
                error: reject,
            });
        });
        browsers[browsers.length - 1].emit('loaderror', { url: 'https://suap.ifrn.edu.br/', code, message: 'Error' });
        await assert.rejects(pAndroid, /Não foi possível carregar o login SUAP/);
    }
});

test('PainelAvaService: logout durante autenticação e troca de conta durante redirecionamento isolam tentativas e teardown', async () => {
    const { service, browsers, session, getCloseCalls } = createPainelServiceHarness();

    // 1) Logout / cancelamento durante autenticação em andamento (com cancelRecoveryTimeout armado)
    const subLogout = service.authenticateWithBrowser({ reuseSession: false, isIos: true, cancelRecoveryTimeoutMs: 40,
        expectedIdentity: 'test-account' }).subscribe({
        error: () => {
            assert.fail('unsubscribe (logout/cancelamento) não deve emitir erro tardio');
        },
    });
    browsers[0].emit('loaderror', { url: 'https://ava.ifrn.edu.br/', code: 102 });
    const closesBeforeLogout = getCloseCalls();
    subLogout.unsubscribe();
    assert.equal(getCloseCalls(), closesBeforeLogout + 1, 'logout da tentativa ativa deve fechar o InAppBrowser');
    await new Promise((r) => setTimeout(r, 70));

    // 2) Troca de conta durante redirecionamento: Conta A inicia, Conta B substitui;
    //    erros/exit/teardown da Conta A nunca fecham nem contaminam a Conta B.
    let contaAErrors = 0;
    const subA = service.authenticateWithBrowser({ reuseSession: false, isIos: true, cancelRecoveryTimeoutMs: 5000,
        expectedIdentity: 'test-account' }).subscribe({
        error: () => {
            contaAErrors++;
        },
    });
    const browserA = browsers[1];
    browserA.emit('beforeload', { url: 'https://suap.ifrn.edu.br/o/authorize/' });

    const pContaB = new Promise((resolve, reject) => {
        service.authenticateWithBrowser({ reuseSession: false, isIos: true, cancelRecoveryTimeoutMs: 5000,
            expectedIdentity: '2026999999' }).subscribe({
            next: resolve,
            error: reject,
        });
    });
    const browserB = browsers[2];

    const closesBeforeStaleA = getCloseCalls();
    browserA.emit('loaderror', { url: 'https://suap.ifrn.edu.br/', code: -1001, message: 'Timed out' });
    browserA.emit('exit', {});
    subA.unsubscribe();
    assert.equal(contaAErrors, 0, 'tentativa obsoleta da Conta A não deve emitir erro');
    assert.equal(getCloseCalls(), closesBeforeStaleA, 'teardown da Conta A não deve fechar o browser da Conta B');

    const nonceB = verifyPainelSession(browserB, '2026999999');
    browserB.emit('message', {
        data: {
            type: 'ifrn-painel-diarios',
            nonce: nonceB,
            ok: true,
            payload: { results: [{ id: 202, nome: 'Redes' }] },
            profile: { matricula: '2026999999', nome_exibicao: 'Conta B' },
            profileProbeLog: [],
        },
    });
    const resultB = await pContaB;
    assert.equal(resultB.diariosCount, 1);
    assert.equal(session.get('ifrn_painel_owner'), '2026999999');
});

test('course-sso-browser usa o classificador compartilhado (iOS ignora 102/-999 em Acadêmico/Presencial; Android falha em erro real)', async () => {
    const iosNavigator = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_3_1 like Mac OS X)', maxTouchPoints: 5 };
    const androidNavigator = { userAgent: 'Mozilla/5.0 (Linux; Android 11; moto g(20))', maxTouchPoints: 5 };

    const iosSsoModule = loadTsModule(COURSE_SSO_PATH, {}, { navigator: iosNavigator });
    for (const siteUrl of ['https://academico.ava.ifrn.edu.br', 'https://presencial.ava.ifrn.edu.br']) {
        const browser = createFakeBrowser();
        let acceptedToken = '';
        const sso = iosSsoModule.startCourseSsoBrowser({
            loginUrl: `${siteUrl}/auth/suap/login.php`,
            siteUrl,
            open: () => browser,
            isToken: (url) => url.startsWith('moodlemobile://token='),
            acceptToken: async (url) => {
                acceptedToken = url;
            },
            timeoutMs: 5000,
        });

        browser.emit('beforeload', { url: `${siteUrl}/auth/suap/login.php` });
        browser.emit('loaderror', { url: `${siteUrl}/auth/suap/login.php`, code: 102, message: 'Frame load interrupted' });
        browser.emit('loaderror', { url: 'https://suap.ifrn.edu.br/o/authorize/', code: -999, message: 'cancelled' });
        browser.emit('beforeload', { url: 'moodlemobile://token=VALID_TEST_TOKEN' });

        await sso.completion;
        assert.equal(acceptedToken, 'moodlemobile://token=VALID_TEST_TOKEN');
        assert.equal(browser.closed, true);
    }

    // iOS: erro real (-1009) ainda falha imediatamente
    const iosFailBrowser = createFakeBrowser();
    const iosFail = iosSsoModule.startCourseSsoBrowser({
        loginUrl: 'https://academico.ava.ifrn.edu.br/auth/suap/login.php',
        siteUrl: 'https://academico.ava.ifrn.edu.br',
        open: () => iosFailBrowser,
        isToken: () => false,
        acceptToken: async () => {},
        timeoutMs: 5000,
    });
    iosFailBrowser.emit('loaderror', { url: 'https://suap.ifrn.edu.br/', code: -1009, message: 'Offline' });
    await assert.rejects(iosFail.completion, /Não foi possível conectar este ambiente/);

    // Android: preserva falha imediata para -2 e -999
    const androidSsoModule = loadTsModule(COURSE_SSO_PATH, {}, { navigator: androidNavigator });
    for (const code of [-2, -999]) {
        const browser = createFakeBrowser();
        const sso = androidSsoModule.startCourseSsoBrowser({
            loginUrl: 'https://presencial.ava.ifrn.edu.br/auth/suap/login.php',
            siteUrl: 'https://presencial.ava.ifrn.edu.br',
            open: () => browser,
            isToken: () => false,
            acceptToken: async () => {},
            timeoutMs: 5000,
        });
        browser.emit('loaderror', { url: 'https://suap.ifrn.edu.br/', code, message: 'Error' });
        await assert.rejects(sso.completion, /Não foi possível conectar este ambiente/);
    }
});

test('consistência sem duplicação entre painel-ava.service.ts, course-sso-browser.ts e suap-profile-browser.service.ts', () => {
    const painelSrc = fs.readFileSync(PAINEL_AVA_PATH, 'utf8');
    const courseSsoSrc = fs.readFileSync(COURSE_SSO_PATH, 'utf8');
    const profileSrc = fs.readFileSync(PROFILE_BROWSER_PATH, 'utf8');

    assert.match(painelSrc, /from '\.\/inappbrowser-load-error'/);
    assert.match(courseSsoSrc, /from '\.\/inappbrowser-load-error'/);
    assert.match(profileSrc, /from '\.\/inappbrowser-load-error'/);

    assert.match(painelSrc, /armCancelRecoveryTimeout\(\)/);
    assert.match(painelSrc, /clearCancelRecoveryTimeout\(\)/);
    assert.match(courseSsoSrc, /classifyInAppBrowserLoadError\(event\)\.ignorable/);
    assert.match(profileSrc, /classifyInAppBrowserLoadError\(event\)\.ignorable/);
});
