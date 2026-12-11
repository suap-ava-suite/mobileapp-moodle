const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const test = require('node:test');

function load(file, mocks, extra = {}) {
    const context = { exports: {}, require: id => mocks[id] || {}, console, URL, Error, AbortController, ...extra };
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText, context);
    return context.exports;
}
function setup(open = async () => 'opened', options = {}) {
    const token = {};
    const calls = [];
    const navigation = [];
    const errors = [];
    const routerToken = {};
    let currentPath = options.currentPath ?? '/login/painel';
    let currentSiteUrl = options.currentSiteUrl;
    const router = { navigate: async (...args) => navigation.push(args) };
    const win = { location: { origin: 'http://localhost' }, addEventListener() {}, removeEventListener() {} };
    const documentListeners = new Map();
    const document = {
        documentElement: { classList: { remove() {} } },
        querySelector: () => null,
        addEventListener: (event, callback) => {
            const listeners = documentListeners.get(event) || new Set();
            listeners.add(callback);
            documentListeners.set(event, listeners);
        },
        removeEventListener: (event, callback) => documentListeners.get(event)?.delete(callback),
    };
    const handoffCalls = [];
    const service = {
        showNativeCourseHandoff(...args) { handoffCalls.push(['show', ...args]); },
        hideNativeCourseHandoff(...args) { handoffCalls.push(['hide', ...args]); },
        logoutActiveAccount: async () => {},
        preparePanelLanguage: async () => {},
        ensureSessionAndOpenCourse: async (...args) => {
            calls.push(args);
            return open(...args);
        },
        ...(options.serviceOverrides || {}),
        ...(options.withServiceSiteCheck
            ? { hasPresencialSession: target => !!currentSiteUrl && currentSiteUrl === target }
            : {}),
    };
    const isCourseIndexPath = (path, courseId) =>
        new RegExp(`^/main/[^/]+/course(?:/deep)*/${courseId}(?:/contents)?$`).test(String(path || '').split(/[?#]/)[0]);
    const { PainelPage } = load('src/MoodleIFRN/painel/painel.ts', {
        '@angular/core': { Component: () => c => c, ViewChild: () => () => {},
            inject: id => id === token ? service : id === routerToken ? router : {
                stopProfileRefresh() {}, close() {}, getDashboard: () => null, getProfile: () => null,
                isAuthenticated: () => true,
            } },
        '@angular/router': { Router: routerToken },
        '@/MoodleIFRN/services_mobile/moodle-site.service': { MoodleSiteService: token, isCourseIndexPath },
        '../mobilemoodle/core_mobile/oauth-profile': { readOAuthProfile: () => null },
        './painel-native-model': { buildNativePainelModel: () => null },
        '../mobilemoodle/core_mobile/course-target': load('src/MoodleIFRN/mobilemoodle/core_mobile/course-target.ts', {}),
        '@services/platform': { CorePlatform: { ready: async () => {} } },
        './painel-course-teachers': {
            clearMoodleTeacherNameCache() {},
            loadMoodleTeacherNames: async () => new Map(),
        },
        '@services/sites': {
            CoreSites: {
                getCurrentSite: () => currentSiteUrl ? { getURL: () => currentSiteUrl, isLoggedOut: () => false } : undefined,
                isLoggedIn: () => !!currentSiteUrl,
            },
        },
        '@services/navigator': {
            CoreNavigator: {
                getCurrentPath: () => currentPath,
                navigate: async (...args) => navigation.push(args),
            },
        },
        '@services/overlays/alerts': { CoreAlerts: { showError: async error => errors.push(error) } },
    }, { window: win, document });
    return {
        page: new PainelPage(),
        Page: PainelPage,
        win,
        service,
        calls,
        handoffCalls,
        navigation,
        errors,
        document,
        documentListeners,
        setCurrentPath: next => { currentPath = next; },
        setCurrentSiteUrl: next => { currentSiteUrl = next; },
    };
}
const academic = 'https://academico.ava.ifrn.edu.br';
const presencial = 'https://presencial.ava.ifrn.edu.br';
test('panel opens native course directly and permits another click after completion', async () => {
    const s = setup();
    await s.page.handleOpenCourse(7, 'Course', academic);
    await s.page.handleOpenCourse(7, 'Other environment', presencial);
    assert.equal(s.calls.length, 2);
    assert.equal(s.calls[0][2], 'Course');
    assert.equal(s.calls[0][1], academic);
    assert.equal(s.calls[1][1], presencial);
    assert.equal(s.navigation.length, 0);
});
test('no native session keeps the official connection route scoped to the target environment', async () => {
    const s = setup(async () => 'need-connect');
    await s.page.handleOpenCourse(7, 'Course', presencial);
    assert.equal(s.navigation[0][0][0], '/login/moodle-open-course');
    assert.equal(s.navigation[0][1].queryParams.siteUrl, presencial);
    assert.equal(s.navigation[0][1].queryParams.identityOnly, false);
    assert.equal(s.navigation[0][1].replaceUrl, true);
});
test('read, permission and identity errors open recovery without automatic OAuth', async () => {
    const s = setup(async () => { throw new Error('Unavailable'); });
    await s.page.handleOpenCourse(7, 'Course', academic);
    assert.equal(s.navigation[0][1].queryParams.identityOnly, true);
    assert.ok(s.service.lastError);
});
test('duplicate bridge messages cannot replace an in-progress course or environment', async () => {
    let complete;
    const s = setup(() => new Promise(resolve => { complete = resolve; }));
    const pending = s.page.handleOpenCourse(7, 'Course', academic);
    await s.page.handleOpenCourse(7, 'Other environment', presencial);
    assert.equal(s.calls.length, 1);
    complete('opened');
    await pending;
    assert.equal(s.navigation.length, 0);
});

test('a destroyed panel cannot open a late course recovery screen', async () => {
    for (const finishWithError of [false, true]) {
        let finish;
        const s = setup(() => new Promise((resolve, reject) => {
            finish = () => finishWithError ? reject(new Error('late failure')) : resolve('need-connect');
        }));
        const opening = s.page.handleOpenCourse(7, 'Course', academic);

        s.page.ngOnDestroy();
        finish();
        await opening;

        assert.equal(s.navigation.length, 0);
        assert.equal(s.page.nativeCourseOpening, false);
        assert.equal(s.service.lastError, undefined);
    }
});
test('unconfirmed environment never selects a default Moodle', async () => {
    const s = setup();
    for (const site of [undefined, 'https://example.org', 'https://academico.ava.ifrn.edu.br.evil.example']) {
        await s.page.handleOpenCourse(7, 'Course', site);
    }
    assert.equal(s.calls.length, 0);
    assert.equal(s.errors.length, 3);
});

test('destroying an old Ionic panel does not unregister the active panel bridge', () => {
    const s = setup();
    s.page.registerBridge();
    s.document.addEventListener('resume', s.page.onAppResume);
    const current = new s.Page();
    current.loadNativeDashboard = () => {};
    current.ionViewDidEnter();
    s.document.addEventListener('resume', current.onAppResume);
    const active = s.win.MoodleIfrnBridge;
    assert.equal(s.documentListeners.get('resume').size, 2);
    s.page.ngOnDestroy();
    assert.equal(s.win.MoodleIfrnBridge, active);
    assert.equal(s.documentListeners.get('resume').size, 1);
    current.ngOnDestroy();
    assert.equal(s.win.MoodleIfrnBridge, undefined);
    assert.equal(s.documentListeners.get('resume').size, 0);
});

test('only the panel iframe on the app origin can post course commands', async () => {
    const s = setup();
    const source = {};
    s.page.painelFrame = { nativeElement: { contentWindow: source } };
    const data = { type: 'MOODLE_IFRN_OPEN_COURSE', courseId: 7, siteUrl: academic };
    s.page.onWindowMessage({ source: {}, origin: 'http://localhost', data });
    s.page.onWindowMessage({ source, origin: 'https://other.example', data });
    assert.equal(s.calls.length, 0);
    s.page.onWindowMessage({ source, origin: 'http://localhost', data });
    assert.equal(s.calls.length, 1);
    await Promise.resolve();
});

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((done, fail) => { resolve = done; reject = fail; });

    return { promise, resolve, reject };
}

test('late failure of course 42 in Academico after course 42 in Presencial is open never redirects or overwrites lastError', async () => {
    // 1. Mesmo sem ionViewDidEnter (troca externa do AVA ativo), a identidade do AVA bloqueia a falha tardia.
    const externalA = deferred();
    const sExternal = setup(() => externalA.promise, {
        currentPath: '/main/home/course/42/contents',
        currentSiteUrl: presencial,
    });
    const openingExternalA = sExternal.page.handleOpenCourse(42, 'Calculo A', academic);
    sExternal.page.ionViewWillLeave();
    externalA.reject(new Error('Falha tardia do Academico'));
    await openingExternalA;

    assert.equal(sExternal.navigation.length, 0);
    assert.equal(sExternal.service.lastError, undefined);

    // 2. Retornando ao Painel e abrindo curso 42 do Presencial, a falha tardia do Academico e ignorada.
    const attemptA = deferred();
    const attemptB = deferred();
    let callIndex = 0;
    const s = setup(() => (callIndex++ === 0 ? attemptA.promise : attemptB.promise), {
        withServiceSiteCheck: true,
    });

    const openingA = s.page.handleOpenCourse(42, 'Calculo A', academic);
    s.setCurrentSiteUrl(academic);
    s.setCurrentPath('/main/home/course/42/contents');
    s.page.ionViewWillLeave();

    // Estudante volta ao Painel e abre o curso 42 do Presencial.
    s.setCurrentPath('/login/painel');
    s.page.ionViewDidEnter();
    const openingB = s.page.handleOpenCourse(42, 'Calculo B', presencial);
    assert.equal(s.calls.length, 2);
    assert.equal(s.calls[1][1], presencial);

    s.setCurrentSiteUrl(presencial);
    s.setCurrentPath('/main/home/course/42/contents');
    s.page.ionViewWillLeave();
    attemptB.resolve('opened');
    await openingB;
    assert.equal(s.page.nativeCourseOpening, false);

    // Agora a tentativa antiga A rejeita tardiamente com o mesmo ID 42 aberto no Presencial.
    attemptA.reject(new Error('Falha tardia do Academico'));
    await openingA;

    assert.equal(s.navigation.length, 0);
    assert.equal(s.service.lastError, undefined);
    assert.equal(s.page.nativeCourseOpening, false);
});

test('late completion or failure of course A while course B is still loading preserves B opening state', async () => {
    for (const outcome of ['reject', 'need-connect', 'opened']) {
        const attemptA = deferred();
        const attemptB = deferred();
        let callIndex = 0;
        const s = setup(() => (callIndex++ === 0 ? attemptA.promise : attemptB.promise), {
            withServiceSiteCheck: true,
        });

        const openingA = s.page.handleOpenCourse(42, 'Calculo A', academic);
        s.setCurrentSiteUrl(academic);
        s.setCurrentPath('/main/home/course/42/contents');
        s.page.ionViewWillLeave();

        s.setCurrentPath('/login/painel');
        s.page.ionViewDidEnter();
        const openingB = s.page.handleOpenCourse(42, 'Calculo B', presencial);
        assert.equal(s.calls.length, 2);
        assert.equal(s.page.nativeCourseOpening, true);

        if (outcome === 'reject') {
            attemptA.reject(new Error('Erro tardio de A durante carregamento de B'));
        } else {
            attemptA.resolve(outcome);
        }
        await openingA;

        // A nao pode redirecionar, sobrescrever lastError nem limpar o estado de abertura de B no finally.
        assert.equal(s.navigation.length, 0);
        assert.equal(s.service.lastError, undefined);
        assert.equal(s.page.nativeCourseOpening, true);

        // Um toque duplicado enquanto B ainda carrega continua bloqueado.
        await s.page.handleOpenCourse(99, 'Outro curso', presencial);
        assert.equal(s.calls.length, 2);

        attemptB.resolve('opened');
        await openingB;
        assert.equal(s.page.nativeCourseOpening, false);
    }
});

test('two attempts for the same course in the same AVA isolate late failure of the first attempt', async () => {
    // Caso 1: tentativa 1 rejeita enquanto tentativa 2 do mesmo curso e AVA ainda esta carregando.
    {
        const attempt1 = deferred();
        const attempt2 = deferred();
        let callIndex = 0;
        const s = setup(() => (callIndex++ === 0 ? attempt1.promise : attempt2.promise), {
            withServiceSiteCheck: true,
        });

        const first = s.page.handleOpenCourse(42, 'Calculo A', academic);
        s.setCurrentSiteUrl(academic);
        s.setCurrentPath('/main/home/course/42/contents');
        s.page.ionViewWillLeave();

        s.setCurrentPath('/login/painel');
        s.page.ionViewDidEnter();
        const second = s.page.handleOpenCourse(42, 'Calculo A', academic);
        assert.equal(s.calls.length, 2);
        assert.equal(s.page.nativeCourseOpening, true);

        attempt1.reject(new Error('Falha tardia da tentativa 1'));
        await first;

        assert.equal(s.navigation.length, 0);
        assert.equal(s.service.lastError, undefined);
        assert.equal(s.page.nativeCourseOpening, true);

        attempt2.resolve('opened');
        await second;
        assert.equal(s.page.nativeCourseOpening, false);
    }

    // Caso 2: tentativa 2 ja abriu o mesmo curso no mesmo AVA; tentativa 1 rejeita tardiamente depois.
    {
        const attempt1 = deferred();
        const attempt2 = deferred();
        let callIndex = 0;
        const s = setup(() => (callIndex++ === 0 ? attempt1.promise : attempt2.promise), {
            withServiceSiteCheck: true,
        });

        const first = s.page.handleOpenCourse(42, 'Calculo A', academic);
        s.setCurrentSiteUrl(academic);
        s.setCurrentPath('/main/home/course/42/contents');
        s.page.ionViewWillLeave();

        s.setCurrentPath('/login/painel');
        s.page.ionViewDidEnter();
        const second = s.page.handleOpenCourse(42, 'Calculo A', academic);
        s.setCurrentSiteUrl(academic);
        s.setCurrentPath('/main/home/course/42/contents');
        s.page.ionViewWillLeave();
        attempt2.resolve('opened');
        await second;

        attempt1.reject(new Error('Falha tardia da tentativa 1 apos tentativa 2'));
        await first;

        assert.equal(s.navigation.length, 0);
        assert.equal(s.service.lastError, undefined);
        assert.equal(s.page.nativeCourseOpening, false);
    }
});

test('legitimate failure of the current attempt still opens recovery before and after ionViewWillLeave', async () => {
    // Antes de sair do Painel (origin nao abortado)
    {
        const s = setup(async () => { throw new Error('Falha na sessao atual'); });
        await s.page.handleOpenCourse(42, 'Calculo A', academic);

        assert.equal(s.service.lastError, 'Falha na sessao atual');
        assert.equal(s.navigation.length, 1);
        assert.equal(s.navigation[0][0][0], '/login/moodle-open-course');
        assert.equal(s.navigation[0][1].queryParams.courseId, 42);
        assert.equal(s.navigation[0][1].queryParams.siteUrl, academic);
        assert.equal(s.navigation[0][1].queryParams.identityOnly, true);
        assert.equal(s.navigation[0][1].queryParams.startOAuth, false);
        assert.equal(s.page.nativeCourseOpening, false);
    }

    // Apos ionViewWillLeave durante handoff no mesmo curso e mesmo AVA (via CoreSites e via MoodleSiteService)
    for (const withServiceSiteCheck of [false, true]) {
        const current = deferred();
        const s = setup(() => current.promise, { withServiceSiteCheck });
        const opening = s.page.handleOpenCourse(42, 'Calculo A', academic);
        s.setCurrentSiteUrl(academic);
        s.setCurrentPath('/main/home/course/42/contents');
        s.page.ionViewWillLeave();

        current.reject(new Error('Falha de conteudo da tentativa atual'));
        await opening;

        assert.equal(s.service.lastError, 'Falha de conteudo da tentativa atual');
        assert.equal(s.navigation.length, 1);
        assert.equal(s.navigation[0][0][0], '/login/moodle-open-course');
        assert.equal(s.navigation[0][1].queryParams.courseId, 42);
        assert.equal(s.navigation[0][1].queryParams.siteUrl, academic);
        assert.equal(s.navigation[0][1].queryParams.identityOnly, true);
        assert.equal(s.navigation[0][1].queryParams.startOAuth, false);
        assert.equal(s.page.nativeCourseOpening, false);
    }
});

test('real hasPresencialSession checks only the active site even when both AVAs have saved sessions', async () => {
    const savedSites = [
        { id: 'site-academico', siteUrl: academic, getURL: () => academic, isLoggedOut: () => false },
        { id: 'site-presencial', siteUrl: presencial, getURL: () => presencial, isLoggedOut: () => false },
    ];
    let activeSite = savedSites[1]; // Presencial e o site realmente ativo
    const realCoreSites = {
        getSites: async () => savedSites,
        getCurrentSite: () => activeSite,
        isLoggedIn: () => !!activeSite,
    };
    const { MoodleSiteService } = load('src/MoodleIFRN/services_mobile/moodle-site.service.ts', {
        '@angular/core': { Injectable: () => c => c },
        '@angular/router': {},
        '@static/url': {
            CoreUrl: {
                sameDomainAndPath: (a, b) => String(a || '').replace(/\/+$/, '') === String(b || '').replace(/\/+$/, ''),
            },
        },
        '@services/sites': { CoreSites: realCoreSites },
    });
    const realHasPresencialSession = target => MoodleSiteService.prototype.hasPresencialSession.call({}, target);

    // Ambos os AVAs tem sessao salva valida, mas apenas o Presencial esta ativo.
    assert.equal((await realCoreSites.getSites()).length, 2);
    assert.equal(realHasPresencialSession(presencial), true);
    assert.equal(realHasPresencialSession(academic), false);

    // 1. Erro atrasado do Academico sem retorno ao Painel (troca externa com os dois AVAs disponiveis):
    // nao muda rota, nao mexe no loader nem sobrescreve lastError.
    const lateAcademic = deferred();
    const s = setup(() => lateAcademic.promise, {
        currentPath: '/main/home/course/42/contents',
        currentSiteUrl: presencial,
        serviceOverrides: { hasPresencialSession: realHasPresencialSession },
    });
    s.service.lastError = 'erro-previo-presencial';

    const opening = s.page.handleOpenCourse(42, 'Calculo A', academic);
    s.page.ionViewWillLeave();
    const handoffCountBeforeError = s.handoffCalls.length;

    lateAcademic.reject(new Error('Falha tardia do Academico'));
    await opening;

    assert.equal(s.navigation.length, 0);
    assert.equal(s.handoffCalls.length, handoffCountBeforeError);
    assert.equal(s.service.lastError, 'erro-previo-presencial');

    // 2. Com Presencial ainda carregando, erro atrasado do Academico preserva rota, loader ativo e lastError.
    activeSite = savedSites[0];
    const attemptA = deferred();
    const attemptB = deferred();
    let index = 0;
    const sConcurrent = setup(() => (index++ === 0 ? attemptA.promise : attemptB.promise), {
        serviceOverrides: { hasPresencialSession: realHasPresencialSession },
    });
    const openA = sConcurrent.page.handleOpenCourse(42, 'Calculo A', academic);
    sConcurrent.setCurrentPath('/main/home/course/42/contents');
    sConcurrent.page.ionViewWillLeave();

    sConcurrent.setCurrentPath('/login/painel');
    sConcurrent.page.ionViewDidEnter();
    activeSite = savedSites[1]; // Presencial passa a ser o site ativo
    const openB = sConcurrent.page.handleOpenCourse(42, 'Calculo B', presencial);
    sConcurrent.setCurrentPath('/main/home/course/42/contents');
    const handoffCountWhileBLoading = sConcurrent.handoffCalls.length;

    attemptA.reject(new Error('Falha tardia do Academico durante Presencial'));
    await openA;

    assert.equal(sConcurrent.navigation.length, 0);
    assert.equal(sConcurrent.handoffCalls.length, handoffCountWhileBLoading);
    assert.equal(sConcurrent.page.nativeCourseOpening, true);
    assert.equal(sConcurrent.service.lastError, undefined);

    attemptB.resolve('opened');
    await openB;
    assert.equal(sConcurrent.page.nativeCourseOpening, false);
});

test('handleLogout and ngOnDestroy during course opening cancel the attempt and block late responses', async () => {
    for (const action of ['logout', 'destroy']) {
        for (const afterLeave of [false, true]) {
            for (const finishWithError of [false, true]) {
                const pending = deferred();
                const s = setup(() => pending.promise, {
                    currentPath: '/login/painel',
                    currentSiteUrl: academic,
                    withServiceSiteCheck: true,
                });

                const opening = s.page.handleOpenCourse(42, 'Calculo A', academic);
                assert.equal(s.calls.length, 1);
                const signal = s.calls[0][3];
                assert.equal(signal.aborted, false);
                assert.equal(s.page.nativeCourseOpening, true);

                if (afterLeave) {
                    s.setCurrentPath('/main/home/course/42/contents');
                    s.page.ionViewWillLeave();
                }

                if (action === 'logout') {
                    await s.page.handleLogout();
                } else {
                    s.page.ngOnDestroy();
                }

                assert.equal(signal.aborted, true);
                assert.equal(s.page.nativeCourseOpening, false);
                const navigationsBeforeLateReply = s.navigation.length;
                if (action === 'logout') {
                    assert.equal(navigationsBeforeLateReply, 1);
                    assert.equal(s.navigation[0][0], '/login/marketplace-ifrn');
                } else {
                    assert.equal(navigationsBeforeLateReply, 0);
                }

                if (finishWithError) {
                    pending.reject(new Error('Falha tardia apos cancelar'));
                } else {
                    pending.resolve('need-connect');
                }
                await opening;

                assert.equal(s.navigation.length, navigationsBeforeLateReply);
                assert.equal(s.service.lastError, undefined);
                assert.equal(s.page.nativeCourseOpening, false);
            }
        }
    }
});
