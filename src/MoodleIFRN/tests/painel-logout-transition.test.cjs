const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const { spawnSync } = require('node:child_process');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '../../..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

function loadTs(relative, mocks = {}, globals = {}) {
    const js = ts.transpileModule(read(relative), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const context = {
        exports: {},
        require: id => mocks[id] || {},
        console,
        URL,
        AbortController,
        Date,
        Promise,
        performance,
        setTimeout,
        clearTimeout,
        ...globals,
    };
    vm.runInNewContext(js, context, { filename: relative });

    return context.exports;
}

function makeStorage() {
    const map = new Map();

    return {
        map,
        getItem: k => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: k => map.delete(k),
    };
}

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });

    return { promise, resolve, reject };
}

function createDomEnv() {
    const dom = new JSDOM('<!doctype html><html><head></head><body><app-root></app-root></body></html>', {
        url: 'http://localhost/login/painel',
    });
    const sessionStorage = makeStorage();
    const rafQueue = [];
    const requestAnimationFrame = cb => {
        rafQueue.push(cb);

        return rafQueue.length;
    };
    const cancelAnimationFrame = id => {
        if (id > 0 && id <= rafQueue.length) {
            rafQueue[id - 1] = null;
        }
    };
    const flushFrames = () => {
        while (rafQueue.length) {
            const cb = rafQueue.shift();
            if (typeof cb === 'function') {
                cb(0);
            }
        }
    };

    const transition = loadTs('src/MoodleIFRN/navigation/logout-transition.ts', {}, {
        window: dom.window,
        document: dom.window.document,
        sessionStorage,
        requestAnimationFrame,
        cancelAnimationFrame,
    });

    return { dom, sessionStorage, transition, requestAnimationFrame, cancelAnimationFrame, flushFrames };
}

function makePainelHarness(options = {}) {
    const env = createDomEnv();
    const navigations = [];
    const alerts = [];
    const calls = [];
    let currentPath = options.initialPath || '/login/painel';
    let authenticated = options.authenticated ?? true;
    let dashboard = options.dashboard ?? { diarios: [{ id: 10, fullname: 'Disciplina A' }] };
    let logoutHandler = options.logoutHandler;

    class AuthService {}
    class PainelAvaService {}
    class MoodleSiteService {}
    class SuapProfileBrowserService {}
    class Router {}
    class NgZone {}

    const authService = {
        isAuthenticated: () => authenticated,
        logout: () => {
            authenticated = false;
            calls.push('auth-logout');
        },
    };
    const painelAva = {
        getDashboard: () => dashboard,
        hasDashboard: () => dashboard !== null,
        getProfile: () => ({ nome: 'Estudante Teste' }),
        refreshSavedProfile: options.refreshSavedProfile || (async () => false),
        stopProfileRefresh: () => calls.push('stop-profile-refresh'),
        clearSession: () => {
            dashboard = null;
            calls.push('clear-panel-session');
        },
    };
    const moodleSite = {
        hideNativeCourseHandoff: () => calls.push('hide-course-handoff'),
        prepareCourseLanguage: async () => {},
        logoutActiveAccount: async () => {
            calls.push('moodle-logout');
            if (logoutHandler) {
                return logoutHandler({ setCurrentPath: p => { currentPath = p; }, setAuthenticated: v => { authenticated = v; } });
            }
            authenticated = false;
            dashboard = null;
        },
    };
    const suapProfileBrowser = {
        close: () => calls.push('close-profile-browser'),
    };
    const deps = new Map([
        [NgZone, { run: fn => fn() }],
        [Router, { navigate: async (...args) => navigations.push(['router', ...args]) }],
        [AuthService, authService],
        [PainelAvaService, painelAva],
        [MoodleSiteService, moodleSite],
        [SuapProfileBrowserService, suapProfileBrowser],
    ]);

    const { PainelPage } = loadTs('src/MoodleIFRN/painel/painel.ts', {
        '@angular/core': {
            Component: () => v => v,
            inject: token => deps.get(token),
            ViewChild: () => () => {},
            NgZone,
        },
        '@angular/router': { Router },
        '@/core/shared.module': { CoreSharedModule: {} },
        '@services/navigator': {
            CoreNavigator: {
                isCurrent: pathToCheck => currentPath === pathToCheck,
                navigate: async (dest, opts) => {
                    currentPath = dest;
                    navigations.push([dest, opts]);
                },
            },
        },
        '@services/platform': { CorePlatform: { ready: async () => {} } },
        '@/MoodleIFRN/services_mobile/auth.service': { AuthService },
        '@/MoodleIFRN/services_mobile/painel-ava.service': { PainelAvaService },
        '@/MoodleIFRN/services_mobile/moodle-site.service': {
            MoodleSiteService,
            isCourseIndexPath: () => false,
        },
        '../mobilemoodle/core_mobile/course-target': { resolveCourseSite: () => undefined },
        '@services/overlays/alerts': { CoreAlerts: { showError: async (...args) => alerts.push(args) } },
        '../navigation/painel-host-layout': { readPainelHostLayout: () => null },
        '../navigation/logout-transition': env.transition,
        '../services_mobile/suap-login-telemetry': { reportSuapDuration() {} },
        '../services_mobile/suap-profile-browser.service': {
            SUAP_PROFILE_PAGE: {},
            SuapProfileBrowserService,
        },
        '../services_mobile/painel-help-links': { getPainelHelpLink: () => undefined },
        './painel-native': { PainelNativeComponent: {} },
        './painel-native-model': {
            buildNativePainelModel: raw => (raw ? { name: 'Estudante', groups: { diarios: [], coordenacoes: [], autoinscricoes: [] } } : null),
        },
        '../mobilemoodle/core_mobile/oauth-profile': { readOAuthProfile: () => null },
        './painel-course-teachers': { loadMoodleTeacherNames: async () => new Map() },
    }, {
        window: env.dom.window,
        document: env.dom.window.document,
        sessionStorage: env.sessionStorage,
        localStorage: makeStorage(),
    });

    const page = new PainelPage();

    return {
        page,
        env,
        navigations,
        alerts,
        calls,
        getCurrentPath: () => currentPath,
        setAuthenticated: v => { authenticated = v; },
        setDashboard: v => { dashboard = v; },
    };
}

function makeMoodleSiteLogoutHarness(options = {}) {
    const env = createDomEnv();
    const logouts = [];
    const calls = [];
    let currentSite = options.currentSite ?? { id: 'active-site' };

    const coreSites = {
        getCurrentSite: () => currentSite,
        logout: async opts => {
            logouts.push(opts);
            if (options.onCoreLogout) {
                return options.onCoreLogout(opts);
            }
            currentSite = null;
        },
    };
    const exports = loadTs('src/MoodleIFRN/services_mobile/moodle-site.service.ts', {
        '@angular/core': { Injectable: () => v => v, inject: () => ({}) },
        '@services/sites': { CoreSites: coreSites },
        '@features/siteplugins/services/siteplugins': {
            CoreSitePlugins: { hasSitePluginsLoaded: !!options.hasSitePluginsLoaded },
        },
        '@/MoodleIFRN/navigation/logout-transition': env.transition,
    }, {
        window: env.dom.window,
        document: env.dom.window.document,
        sessionStorage: env.sessionStorage,
        localStorage: makeStorage(),
    });
    const service = Object.create(exports.MoodleSiteService.prototype);
    service.suapEntry = { cancel: () => calls.push('cancel-suap') };
    service.dismissCourseRecovery = () => calls.push('dismiss-course-flow');
    service.authService = { logout: () => calls.push('clear-app-auth') };
    service.painelAva = { clearSession: () => calls.push('clear-panel-session') };

    return { service, env, logouts, calls };
}

test('Teste A — logout normal exibe cobertura institucional opaca, redireciona direto ao Marketplace sem /login/sites e limpa overlay após pintura', async () => {
    const h = makeMoodleSiteLogoutHarness({
        onCoreLogout: async opts => {
            assert.equal(opts.forceLogout, true);
            assert.equal(opts.removeAccount, false);
            assert.equal(opts.redirectPath, '/login/marketplace-ifrn');
            assert.equal(opts.redirectOptions?.animated, false);
            assert.ok(h.env.dom.window.document.getElementById('ifrn-logout-transition'), 'cobertura deve estar montada durante CoreSites.logout');
            assert.equal(h.env.transition.isLogoutTransitionPending(), true);
        },
    });

    await h.service.logoutActiveAccount();

    assert.deepEqual(h.calls, ['cancel-suap', 'dismiss-course-flow', 'clear-app-auth', 'clear-panel-session']);
    assert.equal(h.logouts.length, 1);
    assert.equal(h.service.isLogoutInProgress(), false);

    // Marketplace limpa a cobertura no primeiro frame pintado.
    h.env.transition.clearLogoutTransitionOnNextFrame();
    assert.ok(h.env.dom.window.document.getElementById('ifrn-logout-transition'), 'aguarda o frame pintado antes de remover');
    h.env.flushFrames();
    assert.equal(h.env.dom.window.document.getElementById('ifrn-logout-transition'), null);
    assert.equal(h.env.transition.isLogoutTransitionPending(), false);
});

test('Teste A (sem sessão Moodle ativa) — Painel navega direto ao Marketplace sem duplicar navegação quando já está no destino', async () => {
    const h = makePainelHarness({
        logoutHandler: async ({ setCurrentPath, setAuthenticated }) => {
            setAuthenticated(false);
            setCurrentPath('/login/marketplace-ifrn');
        },
    });
    await h.page.onNativeLogout();
    await Promise.resolve();
    assert.equal(h.navigations.length, 0, 'quando CoreSites.logout já levou ao Marketplace, não dispara segunda navegação concorrente');

    const h2 = makePainelHarness();
    await h2.page.handleLogout();
    assert.equal(h2.navigations.length, 1);
    assert.equal(h2.navigations[0][0], '/login/marketplace-ifrn');
    assert.equal(h2.navigations[0][1]?.reset, true);
    assert.equal(h2.navigations[0][1]?.animated, false);
});

test('Teste B — cliques repetidos em Sair no Painel e em MoodleSiteService não disparam logouts concorrentes', async () => {
    const gate = deferred();
    const m = makeMoodleSiteLogoutHarness({
        onCoreLogout: () => gate.promise,
    });

    const first = m.service.logoutActiveAccount();
    const second = m.service.logoutActiveAccount();
    assert.equal(first, second, 'chamadas concorrentes compartilham a mesma Promise');
    assert.equal(m.service.isLogoutInProgress(), true);
    gate.resolve();
    await Promise.all([first, second]);
    assert.equal(m.logouts.length, 1);
    assert.equal(m.service.isLogoutInProgress(), false);

    const panelGate = deferred();
    const p = makePainelHarness({
        logoutHandler: () => panelGate.promise,
    });
    const p1 = p.page.handleLogout();
    const p2 = p.page.handleLogout();
    assert.equal(p.page.nativeCourseOpening, true, 'marca o Painel como ocupado enquanto sai');
    panelGate.resolve();
    await Promise.all([p1, p2]);
    assert.equal(p.calls.filter(c => c === 'moodle-logout').length, 1);

    const nativeHtml = read('src/MoodleIFRN/painel/painel-native.html');
    const nativeTs = read('src/MoodleIFRN/painel/painel-native.ts');
    assert.match(nativeHtml, /\[disabled\]="busy\(\)" \(click\)="requestLogout\(\)"/);
    assert.match(nativeTs, /requestLogout\(\): void[\s\S]*?if \(this\.busy\(\)\)[\s\S]*?this\.closePanel\(\);[\s\S]*?this\.logout\.emit\(\);/);
});

test('Teste C — logout durante atualização de perfil ou abertura de curso cancela callbacks pendentes e não reabre o Painel', async () => {
    const profileRefresh = deferred();
    const p = makePainelHarness({
        refreshSavedProfile: () => profileRefresh.promise,
    });
    p.page.ngOnInit();
    p.page.ionViewDidEnter();
    assert.ok(p.page.nativeDashboard);

    const courseOrigin = new AbortController();
    p.page.courseOpeningOrigin = courseOrigin;

    await p.page.handleLogout();
    assert.equal(courseOrigin.signal.aborted, true, 'aborta abertura de curso em voo');
    assert.ok(p.calls.includes('hide-course-handoff'));
    assert.ok(p.calls.includes('stop-profile-refresh'));
    assert.ok(p.calls.includes('close-profile-browser'));
    assert.equal(p.page.nativeDashboard, null);

    // Resposta tardia do refresh de perfil não pode repopular o Painel após logout.
    p.setAuthenticated(false);
    p.setDashboard(null);
    profileRefresh.resolve(true);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(p.page.nativeDashboard, null);
});

test('Teste D — botão Voltar para o Painel ou entrada no guard após logout redireciona ao Marketplace sem expor dados', () => {
    const p = makePainelHarness({ authenticated: false, dashboard: null });
    p.page.nativeDashboard = { name: 'Antigo', groups: { diarios: [], coordenacoes: [], autoinscricoes: [] } };
    p.page.ionViewDidEnter();

    assert.equal(p.page.nativeDashboard, null);
    assert.ok(p.calls.includes('hide-course-handoff'));
    assert.equal(p.navigations.length, 1);
    assert.equal(p.navigations[0][0], '/login/marketplace-ifrn');
    assert.equal(p.navigations[0][1]?.reset, true);
    assert.equal(p.navigations[0][1]?.animated, false);

    const redirects = [];
    class MoodleSiteService {}
    class Router {}
    const deps = new Map([
        [MoodleSiteService, {
            isCurrentSiteIfrn: () => true,
            getCourseRecoveryTarget: () => null,
            isLogoutInProgress: () => true,
            isIdentityMismatchPending: () => false,
            blockLandingDuringCourseResume: () => false,
            isNativeCourseHandoffActive: () => false,
            returnToPainelOnCourseExit: () => false,
            hasAuthenticatedPainel: () => false,
        }],
        [Router, {
            createUrlTree: commands => {
                redirects.push(commands);

                return { commands };
            },
        }],
    ]);
    const { ifrnMainMenuGuard } = loadTs('src/MoodleIFRN/navigation/navigation.guard.ts', {
        '@angular/core': { inject: token => deps.get(token), provideAppInitializer: fn => fn },
        '@angular/router': { Router },
        '@/MoodleIFRN/services_mobile/moodle-site.service': { MoodleSiteService },
        './suap-entry-state': { readNativeSuapEntry: () => null },
        './navigation-policy': {
            isCourseStorageManagerRoute: () => false,
            isNativeMoodleLanding: () => true,
        },
    });
    const guardResult = ifrnMainMenuGuard({}, { url: '/main/home' });
    assert.deepEqual([...guardResult.commands], ['/login/marketplace-ifrn']);
    assert.deepEqual(redirects.map(item => [...item]), [['/login/marketplace-ifrn']]);
});

test('Teste E — erro durante CoreSites.logout limpa cobertura visual, alerta o usuário e não deixa tela presa ou acesso indevido', async () => {
    const m = makeMoodleSiteLogoutHarness({
        onCoreLogout: async () => {
            throw new Error('Falha simulada no armazenamento Moodle');
        },
    });

    await assert.rejects(m.service.logoutActiveAccount(), /Falha simulada no armazenamento Moodle/);
    assert.equal(m.env.dom.window.document.getElementById('ifrn-logout-transition'), null, 'cobertura deve ser removida em erro');
    assert.equal(m.env.transition.isLogoutTransitionPending(), false);
    assert.equal(m.service.isLogoutInProgress(), false);

    const p = makePainelHarness({
        logoutHandler: async ({ setAuthenticated }) => {
            setAuthenticated(false);
            throw new Error('Falha ao desconectar site Moodle');
        },
    });
    await p.page.handleLogout();
    assert.equal(p.alerts.length, 1);
    assert.match(String(p.alerts[0][0]), /Falha ao desconectar site Moodle/);
    assert.equal(p.env.dom.window.document.getElementById('ifrn-logout-transition'), null);
    assert.equal(p.navigations.length, 1);
    assert.equal(p.navigations[0][0], '/login/marketplace-ifrn');
});

test('Teste F — bloco de index.html cobre window.location.reload() de logout com site plugins e expira/limpa de forma segura', () => {
    const indexHtml = read('src/index.html');
    const match = indexHtml.match(/<!-- BEGIN MoodleIFRN logout-transition -->[\s\S]*?<script>([\s\S]*?)<\/script>[\s\S]*?<!-- END MoodleIFRN logout-transition -->/);
    assert.ok(match, 'src/index.html deve conter o bloco delimitado logout-transition');
    const inlineScript = match[1];

    // 1) Reload após logout válido: exibe imediatamente #ifrn-logout-transition.
    const domActive = new JSDOM('<!doctype html><html><head></head><body><app-root></app-root></body></html>');
    const activeStorage = makeStorage();
    activeStorage.setItem('ifrn_logout_transition_v1', JSON.stringify({ at: Date.now() }));
    vm.runInNewContext(inlineScript, {
        window: domActive.window,
        document: domActive.window.document,
        sessionStorage: activeStorage,
        Date,
        setTimeout: () => 1,
    });
    const overlay = domActive.window.document.getElementById('ifrn-logout-transition');
    assert.ok(overlay, 'reload de logout deve renderizar cobertura antes do Angular');
    assert.match(overlay.textContent || '', /Saindo da conta/);

    // 2) Cold start normal (sem flag): não renderiza overlay.
    const domCold = new JSDOM('<!doctype html><html><head></head><body><app-root></app-root></body></html>');
    vm.runInNewContext(inlineScript, {
        window: domCold.window,
        document: domCold.window.document,
        sessionStorage: makeStorage(),
        Date,
        setTimeout: () => 1,
    });
    assert.equal(domCold.window.document.getElementById('ifrn-logout-transition'), null);

    // 3) Marcação expirada (>15s): limpa storage e não renderiza overlay.
    const domExpired = new JSDOM('<!doctype html><html><head></head><body><app-root></app-root></body></html>');
    const expiredStorage = makeStorage();
    expiredStorage.setItem('ifrn_logout_transition_v1', JSON.stringify({ at: Date.now() - 20000 }));
    vm.runInNewContext(inlineScript, {
        window: domExpired.window,
        document: domExpired.window.document,
        sessionStorage: expiredStorage,
        Date,
        setTimeout: () => 1,
    });
    assert.equal(domExpired.window.document.getElementById('ifrn-logout-transition'), null);
    assert.equal(expiredStorage.getItem('ifrn_logout_transition_v1'), null);

    // Marketplace limpa o overlay ao montar, liberando novo login SUAP.
    const marketplaceSource = read('src/MoodleIFRN/marketplace-ifrn/marketplace-ifrn.ts');
    assert.match(marketplaceSource, /clearLogoutTransitionOnNextFrame\(\)/);
});

test('Teste G — patch-moodle-ifrn.js aplica cobertura de logout em src/index.html limpo e é idempotente', t => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ifrn-logout-patch-'));
    t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));

    const filesToCopy = [
        'package.json',
        'angular.json',
        'gulpfile.js',
        'src/core/features/login/login.module.ts',
        'src/core/features/mainmenu/mainmenu.module.ts',
        'src/core/features/course/pages/index/index.ts',
        'src/core/features/course/pages/index/index.html',
        'src/core/features/course/components/course-format/course-format.ts',
        'src/core/features/course/components/course-index/course-index.html',
        'src/core/features/course/pages/contents/contents.ts',
        'src/core/features/course/pages/contents/contents.html',
        'src/core/components/loading/core-loading.html',
        'src/core/components/tabs-outlet/tabs-outlet.ts',
        'src/addons/notifications/pages/settings/settings.html',
        'src/addons/notifications/pages/settings/settings.ts',
        'src/core/services/navigator.ts',
        'src/core/services/urlschemes.ts',
        'cordova-plugin-moodleapp/src/android/SecureStorage.java',
        'src/core/services/sites.ts',
        'src/MoodleIFRN/patch-moodle-ifrn.js',
        'src/MoodleIFRN/moodle-course/patch-course-menu.cjs',
        'src/MoodleIFRN/moodle-course/patch-loading-animation.cjs',
        'src/MoodleIFRN/scripts/apply-versioned-core-patch.cjs',
        'src/MoodleIFRN/patches/tabs-outlet-activated-guard.manifest.json',
        'src/MoodleIFRN/patches/tabs-outlet-activated-guard.patch',
        'src/MoodleIFRN/patches/p0.4-session-quarantine.manifest.json',
        'src/MoodleIFRN/patches/p0.4-session-quarantine.patch',
    ];
    for (const rel of filesToCopy) {
        const dst = path.join(tempRoot, rel);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(path.join(root, rel), dst);
    }

    // Simula src/index.html limpo após atualização do Moodle Mobile.
    const cleanIndex = '<!DOCTYPE html><html><head></head><body>\n    <app-root></app-root>\n</body></html>\n';
    fs.writeFileSync(path.join(tempRoot, 'src/index.html'), cleanIndex, 'utf8');

    const first = spawnSync(process.execPath, [path.join(tempRoot, 'src/MoodleIFRN/patch-moodle-ifrn.js')], {
        cwd: tempRoot,
        encoding: 'utf8',
    });
    assert.equal(first.status, 0, first.stderr || first.stdout);
    const afterFirst = fs.readFileSync(path.join(tempRoot, 'src/index.html'), 'utf8');
    assert.ok(afterFirst.includes('<!-- BEGIN MoodleIFRN logout-transition -->'));
    assert.ok(afterFirst.includes('<!-- END MoodleIFRN logout-transition -->'));
    assert.match(afterFirst, /width:min\(152px,44vw\)/);
    assert.match(afterFirst, /width:86%;height:86%/);
    assert.match(afterFirst, /stroke-dasharray', '68 271'/);

    const second = spawnSync(process.execPath, [path.join(tempRoot, 'src/MoodleIFRN/patch-moodle-ifrn.js')], {
        cwd: tempRoot,
        encoding: 'utf8',
    });
    assert.equal(second.status, 0, second.stderr || second.stdout);
    const afterSecond = fs.readFileSync(path.join(tempRoot, 'src/index.html'), 'utf8');
    assert.equal(afterSecond, afterFirst, 'segunda execução deve ser idempotente');
});

test('Teste H (Cenário B com site plugins) — Marketplace transitório antes do reload não apaga cobertura nem sessionStorage e omite redirectPath redundante', async () => {
    const h = makeMoodleSiteLogoutHarness({
        hasSitePluginsLoaded: true,
        onCoreLogout: async opts => {
            assert.equal(opts.forceLogout, true);
            assert.equal(opts.removeAccount, false);
            assert.equal(opts.redirectPath, undefined, 'não deve gravar redirect redundante em CoreRedirects quando haverá reload');
            assert.equal(h.env.transition.isAwaitingLogoutReload(), true);
            assert.ok(h.env.dom.window.document.getElementById('ifrn-logout-transition'));
            assert.equal(h.env.transition.isLogoutTransitionPending(), true);

            // Simula CoreLoginLogoutPage navegando para /login -> Marketplace ANTES de window.location.reload().
            h.env.transition.clearLogoutTransitionOnNextFrame();
            h.env.flushFrames();

            // Cobertura e marcação em sessionStorage precisam sobreviver intactas até o reload.
            assert.ok(
                h.env.dom.window.document.getElementById('ifrn-logout-transition'),
                'Marketplace pré-reload não pode remover a cobertura antes de window.location.reload()',
            );
            assert.equal(
                h.env.transition.isLogoutTransitionPending(),
                true,
                'sessionStorage precisa permanecer ativo para o script inline de src/index.html pós-reload',
            );
        },
    });

    await h.service.logoutActiveAccount();
    assert.equal(h.logouts.length, 1);

    // Simula o novo documento pós-reload: sessionStorage preservado, estado em memória zerado.
    const indexHtml = read('src/index.html');
    const match = indexHtml.match(/<!-- BEGIN MoodleIFRN logout-transition -->[\s\S]*?<script>([\s\S]*?)<\/script>[\s\S]*?<!-- END MoodleIFRN logout-transition -->/);
    assert.ok(match);
    const reloadedDom = new JSDOM('<!doctype html><html><head></head><body><app-root></app-root></body></html>', {
        url: 'http://localhost/login/marketplace-ifrn',
    });
    vm.runInNewContext(match[1], {
        window: reloadedDom.window,
        document: reloadedDom.window.document,
        sessionStorage: h.env.sessionStorage,
        Date,
        setTimeout: () => 1,
    });
    assert.ok(
        reloadedDom.window.document.getElementById('ifrn-logout-transition'),
        'novo documento pós-reload deve montar imediatamente #ifrn-logout-transition sem tela branca',
    );

    // Novo contexto JS pós-reload começa com awaitingReload = false e libera após dois frames.
    const reloadedRaf = [];
    const reloadedTransition = loadTs('src/MoodleIFRN/navigation/logout-transition.ts', {}, {
        window: reloadedDom.window,
        document: reloadedDom.window.document,
        sessionStorage: h.env.sessionStorage,
        requestAnimationFrame: cb => {
            reloadedRaf.push(cb);

            return reloadedRaf.length;
        },
        cancelAnimationFrame: () => {},
    });
    assert.equal(reloadedTransition.isAwaitingLogoutReload(), false);
    reloadedTransition.clearLogoutTransitionOnNextFrame();
    assert.ok(reloadedDom.window.document.getElementById('ifrn-logout-transition'), 'aguarda dois frames no novo documento');
    reloadedRaf.shift()(0);
    assert.ok(reloadedDom.window.document.getElementById('ifrn-logout-transition'), 'ainda aguarda o segundo frame');
    reloadedRaf.shift()(0);
    assert.equal(reloadedDom.window.document.getElementById('ifrn-logout-transition'), null);
    assert.equal(reloadedTransition.isLogoutTransitionPending(), false);
});

test('Teste I — cobertura de logout mantém fundo claro institucional mesmo com modo escuro do sistema ou classe dark ativa', () => {
    const env = createDomEnv();
    env.dom.window.document.documentElement.classList.add('dark');
    env.dom.window.matchMedia = () => ({ matches: true });

    env.transition.showLogoutTransition('Saindo da conta…', { expectReload: true });

    const preReloadOverlay = env.dom.window.document.getElementById('ifrn-logout-transition');
    assert.ok(preReloadOverlay, 'cobertura pré-reload deve ser montada');
    const preReloadStyle = `${preReloadOverlay.style.backgroundColor} ${preReloadOverlay.getAttribute('style') || ''}`;
    assert.match(preReloadStyle, /#ffffff|rgb\(255,\s*255,\s*255\)/i);
    assert.doesNotMatch(preReloadStyle, /#121212|rgb\(18,\s*18,\s*18\)/i);
    const preReloadLogo = preReloadOverlay.querySelector('img');
    assert.ok(preReloadLogo, 'logotipo circular deve estar presente no pré-reload');
    assert.equal(preReloadLogo.style.borderRadius, '50%');
    const visualStyle = env.dom.window.document.getElementById('ifrn-logout-transition-style').textContent;
    assert.match(visualStyle, /width:min\(152px,44vw\)/);
    assert.match(visualStyle, /width:86%;height:86%/);
    const preReloadArc = preReloadOverlay.querySelector('svg .ifrn-logout-arc');
    assert.equal(preReloadArc.getAttribute('r'), '54');
    assert.equal(preReloadArc.getAttribute('stroke-dasharray'), '68 271');

    const saved = JSON.parse(env.sessionStorage.getItem('ifrn_logout_transition_v1') || '{}');
    assert.equal(saved.dark, undefined, 'não deve persistir flag de fundo escuro para o reload');

    // Simula o documento pós-reload em aparelho com prefers-color-scheme: dark e payload legado com dark: true.
    const indexHtml = read('src/index.html');
    const match = indexHtml.match(/<!-- BEGIN MoodleIFRN logout-transition -->[\s\S]*?<script>([\s\S]*?)<\/script>[\s\S]*?<!-- END MoodleIFRN logout-transition -->/);
    assert.ok(match);
    const reloadedDom = new JSDOM('<!doctype html><html class="dark"><head></head><body><app-root></app-root></body></html>');
    reloadedDom.window.matchMedia = () => ({ matches: true });
    const legacyStorage = makeStorage();
    legacyStorage.setItem('ifrn_logout_transition_v1', JSON.stringify({ at: Date.now(), dark: true }));
    vm.runInNewContext(match[1], {
        window: reloadedDom.window,
        document: reloadedDom.window.document,
        sessionStorage: legacyStorage,
        Date,
        setTimeout: () => 1,
    });
    const postReloadOverlay = reloadedDom.window.document.getElementById('ifrn-logout-transition');
    assert.ok(postReloadOverlay, 'cobertura pós-reload deve ser montada');
    const postReloadStyle = `${postReloadOverlay.style.backgroundColor} ${postReloadOverlay.getAttribute('style') || ''}`;
    assert.match(postReloadStyle, /#ffffff|rgb\(255,\s*255,\s*255\)/i);
    assert.doesNotMatch(postReloadStyle, /#121212|rgb\(18,\s*18,\s*18\)/i);
    const postReloadLogo = postReloadOverlay.querySelector('img');
    assert.ok(postReloadLogo, 'logotipo circular deve estar presente no pós-reload');
    assert.equal(postReloadLogo.style.borderRadius, '50%');
    assert.equal(reloadedDom.window.document.getElementById('ifrn-logout-transition-style').textContent, visualStyle);
    assert.equal(postReloadOverlay.querySelector('svg').outerHTML, preReloadOverlay.querySelector('svg').outerHTML);
});
