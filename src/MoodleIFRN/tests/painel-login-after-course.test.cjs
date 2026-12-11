const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const test = require('node:test');
const rxjs = require('rxjs');

test('login principal retoma redirects após curso e preserva a política de cookies', () => {
    let nativeBeforeload = 'get'; // Estado deixado pela janela anterior de curso no Android.
    let opened;
    let closed = 0;
    let capturedGovUrl = '';
    let shown = 0;
    const resumedUrls = [];
    const listeners = new Map();
    const browser = {
        on: name => ({ subscribe: callback => {
            listeners.set(name, callback);
            return { unsubscribe: () => listeners.delete(name) };
        } }),
        _loadAfterBeforeload: url => resumedUrls.push(url),
        hide() {}, show() { shown++; }, executeScript: async () => [],
    };
    // Módulo real, sem dependências próprias, exposto pelo require simulado do serviço.
    const loadErrorModule = { exports: {} };
    vm.runInNewContext(ts.transpileModule(
        fs.readFileSync('src/MoodleIFRN/services_mobile/inappbrowser-load-error.ts', 'utf8'),
        { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText, { exports: loadErrorModule.exports, console: { log() {} }, URL });
    const mocks = {
        '@angular/common/http': {},
        '@angular/core': { Injectable: () => value => value },
        '@static/opener': { CoreOpener: {
            openInApp: (url, options) => {
                if (options.beforeload !== undefined) nativeBeforeload = options.beforeload;
                opened = { url, options };
                return browser;
            },
            closeInAppBrowser: () => closed++,
        } },
        rxjs,
        '../mobilemoodle/core_mobile/course-session-flags': { COURSE_SESSION_EPOCH_KEY: 'ifrn_course_session_epoch_v1' },
        './painel-ava.config': {
            GOVBR_MOBILE_UNAVAILABLE_MESSAGE: 'Gov.br usa navegador seguro.',
            isGovBrAuthenticationUrl: url => new URL(url).hostname === 'sso.acesso.gov.br',
            PAINEL_AVA_CONFIG: {
            baseUrl: 'https://ava.ifrn.edu.br', diariosPath: '/api/v1/diarios/',
            },
        },
        './suap-login-telemetry': {
            consumeFreshPanelProfile: () => false,
            reportSuapDuration: () => {},
        },
        './govbr-redirect-handoff': { GovBrRedirectHandoff: class {
            clear() {}
            capture(url) { capturedGovUrl = url; return true; }
            consume() { return null; }
        } },
        './painel-courses': {},
        './inappbrowser-load-error': loadErrorModule.exports,
        '../mobilemoodle/core_mobile/oauth-profile': {},
        '../mobilemoodle/core_mobile/profile-refresh': {},
    };
    const source = fs.readFileSync('src/MoodleIFRN/services_mobile/painel-ava.service.ts', 'utf8');
    const output = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const mod = { exports: {} };
    const sandbox = { exports: mod.exports, require: name => {
            assert.ok(name in mocks, name);
            return mocks[name];
        }, console: { log() {} }, URL, performance: { now: () => 1 }, setTimeout, clearTimeout,
        setInterval, clearInterval, Promise };
    sandbox.global = sandbox;
    sandbox.globalThis = sandbox;
    sandbox.window = sandbox;
    vm.runInNewContext(output, sandbox);
    const service = new mod.exports.PainelAvaService();
    for (const reuseSession of [false, true]) {
        nativeBeforeload = 'get';
        const subscription = service.authenticateWithBrowser({ reuseSession, readOnly: true }).subscribe();
        assert.equal(nativeBeforeload, 'get', 'ativa beforeload para liberar redirects GET');
        assert.equal(opened.url, 'https://ava.ifrn.edu.br/');
        assert.equal(opened.options.hidden, 'yes');
        assert.equal(opened.options.clearcache, reuseSession ? 'no' : 'yes');
        assert.equal(opened.options.clearsessioncache, reuseSession ? 'no' : 'yes');
        const normalRedirect = 'https://suap.ifrn.edu.br/o/authorize/';
        listeners.get('beforeload')({ url: normalRedirect });
        assert.equal(resumedUrls.at(-1), normalRedirect, 'redirecionamentos normais continuam no InAppBrowser');
        subscription.unsubscribe();
        assert.equal(listeners.size, 0, 'unsubscribe remove os listeners RxJS');
    }

    let govError = '';
    const govSubscription = service.authenticateWithBrowser({ readOnly: true }).subscribe({
        error: error => { govError = error.message; },
    });
    const suapLoginUrl = 'https://suap.ifrn.edu.br/accounts/login/';
    listeners.get('beforeload')({ url: suapLoginUrl });
    const govUrl = 'https://sso.acesso.gov.br/authorize?state=synthetic';
    listeners.get('beforeload')({ url: govUrl });
    assert.equal(resumedUrls.at(-1), govUrl, 'Gov.br segue no InAppBrowser da sessão SUAP');
    listeners.get('loadstart')({ url: govUrl });
    listeners.get('loadstop')({ url: govUrl });
    assert.equal(shown, 1, 'loadstop do Gov.br mantém a página de autenticação interativa');
    assert.equal(govError, '', 'Gov.br não aborta o fluxo com o aviso de navegador seguro');
    assert.equal(capturedGovUrl, '', 'o fluxo não desvia para o handoff externo legado');
    govSubscription.unsubscribe();
    assert.equal(listeners.size, 0, 'unsubscribe remove todos os listeners do fluxo');
    assert.equal(closed, 3, 'cada fluxo encerrado fecha o InAppBrowser');
});
