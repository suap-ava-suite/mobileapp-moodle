const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const courseId = 4022;
const otherCourseId = 2836;
const siteUrl = 'https://academico.ava.ifrn.edu.br';
const painel = '/login/painel';
const bridge = '/login/moodle-open-course';
const epochKey = 'ifrn_moodle_session_epoch';

function compile(file) {
    return ts.transpileModule(fs.readFileSync(`src/MoodleIFRN/${file}.ts`, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
}

const scripts = Object.fromEntries([
    'navigation/course-opening-attempt',
    'navigation/native-course-login-queue',
    'navigation/navigation.guard',
    'navigation/navigation-policy',
    'navigation/open-native-course',
    'services_mobile/moodle-site.service',
    'services_mobile/course-sso-browser',
    'moodle-open-course/moodle-open-course',
    'mobilemoodle/core_mobile/course-target',
    'painel/painel-filters',
    'painel/painel-native-model',
    'painel/painel',
].map(file => [file, compile(file)]));

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((done, fail) => { resolve = done; reject = fail; });

    return { promise, resolve, reject };
}

const tick = () => new Promise(resolve => setImmediate(resolve));

function enterReadyPanel(s, onDashboardReady = () => {}) {
    Object.assign(s.panel, {
        authService: { isAuthenticated: () => true },
        painelAva: { stopProfileRefresh() {} },
        suapProfileBrowser: { close() {} },
        registerBridge() {},
        clearMoodleTeacherNames() {},
        loadNativeDashboard() {
            this.nativeDashboard = { ready: true };
            onDashboardReady();
        },
    });
    s.panel.ionViewDidEnter();
}

/** Track a pending result without hanging the test when a regression leaves it unresolved. */
function observe(promise) {
    const result = {};
    void promise.then(value => { result.value = value; }, error => { result.error = error; });

    return result;
}

function setup({ saved = true, navigationShell = false, online = true, acceptCourseToken } = {}) {
    const values = new Map([['ifrn_painel_owner', 'student-a'], ['ifrn_username', 'student-a'], [epochKey, '1']]);
    const timers = new Map();
    const routeListeners = new Set();
    const routes = [];
    const browsers = [];
    const loads = [];
    const overlay = { visible: false, messages: [] };
    const classes = new Set();
    const panelPlatformReady = deferred();
    let now = 0;
    let nextNavigationId = 0;
    let courseNavigation;
    let path = painel;
    let epoch = 1;

    const setTimeout = (fn, delay) => {
        const id = Symbol('timer');
        timers.set(id, { fn, time: now + delay });

        return id;
    };
    const clearTimeout = id => timers.delete(id);
    class RouterEvent {
        constructor(id, url) { this.id = id; this.url = url; }
    }
    class NavigationStart extends RouterEvent {}
    class NavigationEnd extends RouterEvent {
        constructor(id, url) { super(id, url); this.urlAfterRedirects = url; }
    }
    class NavigationError extends RouterEvent {
        constructor(id, url, error) { super(id, url); this.error = error; }
    }
    class NavigationCancel extends RouterEvent {}
    class NavigationSkipped extends RouterEvent {}

    const emit = event => [...routeListeners].forEach(listener => listener(event));
    const router = {
        createUrlTree: ([url]) => url,
        events: {
            subscribe(callback) {
                routeListeners.add(callback);
                return { unsubscribe: () => routeListeners.delete(callback) };
            },
        },
        currentNavigation: () => courseNavigation ?? null,
        navigate: ([url]) => navigator.navigate(url),
    };
    const beginRoute = (url, extras, gate) => {
        const navigation = {
            id: ++nextNavigationId,
            extras,
            abort() {
                if (courseNavigation === navigation) {
                    emit(new NavigationCancel(navigation.id, url));
                    courseNavigation = undefined;
                    gate.resolve(false);
                }
            },
            redirect(target) {
                assert.equal(courseNavigation, navigation);
                emit(new NavigationCancel(navigation.id, url));
                // Angular carries its original promise and extras.info over to a redirect.
                return beginRoute(target, extras, gate);
            },
            finish(error, skipped = false) {
                if (courseNavigation !== navigation) {
                    return;
                }
                if (error) {
                    emit(new NavigationError(navigation.id, url, error));
                    gate.reject(error);
                } else if (skipped) {
                    emit(new NavigationSkipped(navigation.id, url));
                    gate.resolve(false);
                } else {
                    path = url;
                    emit(new NavigationEnd(navigation.id, url));
                    gate.resolve(true);
                }
                if (courseNavigation === navigation) {
                    courseNavigation = undefined;
                }
            },
        };
        routes.push(navigation);
        courseNavigation = navigation;
        emit(new NavigationStart(navigation.id, url));

        return navigation;
    };
    const startCourseRoute = (url, extras = {}) => {
        const gate = deferred();
        beginRoute(url, extras, gate);

        return gate.promise;
    };
    const navigator = {
        getCurrentPath: () => path,
        isCurrent: url => path === url,
        async navigate(url) {
            if (/^\/main\/.+\/course\//.test(url)) {
                return startCourseRoute(url);
            }
            courseNavigation?.abort();
            path = url;
            emit(new NavigationEnd(++nextNavigationId, url));
            return true;
        },
    };
    const siteFor = username => ({
        getId: () => username,
        getInfo: () => ({ username }),
        getURL: () => siteUrl,
        isLoggedOut: () => false,
        token: 'synthetic-only',
    });
    const stored = new Map(['student-a', 'student-b'].map(username => [username, siteFor(username)]));
    let current = saved ? stored.get('student-a') : undefined;
    const sites = {
        getCurrentSite: () => current,
        getCurrentSiteId: () => current?.getId(),
        isLoggedIn: () => !!current,
        getSites: async () => [...stored.keys()].map(id => ({ id, siteUrl })),
        createSiteID: (_url, username) => username,
        getSite: async id => stored.get(id),
        async loadSite(id) { loads.push(id); current = stored.get(id); return !!current; },
    };
    const courses = { getUserCourses: async () => [{ id: courseId }, { id: otherCourseId }] };
    const sandbox = {
        URL, Error, AbortController, setTimeout, clearTimeout,
        performance: { now: () => now },
        console: { log() {}, info() {}, warn() {}, error() {} },
        window: { setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {} },
        document: {
            addEventListener() {},
            removeEventListener() {},
            documentElement: {
                classList: {
                    add: name => classes.add(name),
                    remove: name => classes.delete(name),
                    toggle(name, force) {
                        const on = force ?? !classes.has(name);
                        if (on) {
                            classes.add(name);
                        } else {
                            classes.delete(name);
                        }

                        return on;
                    },
                },
            },
            querySelectorAll: () => [],
        },
        sessionStorage: {
            getItem: key => values.get(key) ?? null,
            setItem: (key, value) => values.set(key, value),
            removeItem: key => values.delete(key),
        },
    };
    function load(file, mocks = {}) {
        const exports = {};
        vm.runInNewContext(scripts[file], { ...sandbox, exports, require: id => mocks[id] || {} });

        return exports;
    }
    const nativeRoute = load('navigation/open-native-course', {
        '@features/mainmenu/constants': { MAIN_MENU_HOME_PAGE_NAME: 'home' },
        '@services/navigator': { CoreNavigator: navigator },
        '@singletons': { NavController: { navigateRoot: ([url], extras) => startCourseRoute(url, extras) } },
    });
    const module = load('services_mobile/moodle-site.service', {
        '@angular/core': { Injectable: () => type => type },
        '@angular/router': { NavigationStart, NavigationEnd, NavigationError, NavigationCancel, NavigationSkipped },
        '@static/url': { CoreUrl: {
            sameDomainAndPath: (a, b) => a === b,
            extractUrlParams: url => Object.fromEntries(new URL(url).searchParams),
        } },
        '@features/mainmenu/constants': { MAIN_MENU_HOME_PAGE_NAME: 'home' },
        '@features/login/services/login-helper': { CoreLoginHelper: {
            prepareForSSOLogin: async environment => environment + '/admin/tool/mobile/launch.php',
        } },
        '@services/urlschemes': { CoreCustomURLSchemes: {
            isCustomURLToken: url => url.startsWith('moodlemobile://token='),
            handleCustomURL: acceptCourseToken,
        } },
        '@singletons': { InAppBrowser: { create() {
            const listeners = new Map();
            const browser = {
                listeners,
                closed: 0,
                close() { this.closed++; },
                on: name => ({ subscribe: listener => {
                    listeners.set(name, listener);

                    return { unsubscribe: () => listeners.delete(name) };
                } }),
                emit: (name, url) => listeners.get(name)?.({ url }),
            };
            browsers.push(browser);

            return browser;
        } } },
        './course-sso-browser': load('services_mobile/course-sso-browser'),
        '@services/sites': { CoreSites: sites },
        '@services/navigator': { CoreNavigator: navigator },
        '@services/config': { CoreConfig: { delete: async () => {} } },
        '@services/network': { CoreNetwork: { isOnline: () => online } },
        '@features/courses/services/courses': { CoreCourses: courses },
        '../mobilemoodle/core_mobile/course-session-flags': { COURSE_SESSION_EPOCH_KEY: epochKey },
        '../navigation/course-opening-attempt': load('navigation/course-opening-attempt'),
        '../navigation/native-course-login-queue': load('navigation/native-course-login-queue'),
        '../navigation/open-native-course': nativeRoute,
        '@/MoodleIFRN/navigation/navigation-policy': { isNativeMoodleLanding: () => false },
        './ifrn-language': { useIfrnBrazilianPortuguese: async () => {} },
        '@/MoodleIFRN/navigation/handoff-loading': {
            showHandoffLoading(_ref, _injector, { message }) {
                overlay.visible = true;
                overlay.messages.push(message);
            },
            hideHandoffLoading() { overlay.visible = false; },
            shouldShowCourseHandoffOnBoot: () => false,
        },
    });
    const service = Object.assign(Object.create(module.MoodleSiteService.prototype), {
        nativeCourseLoginQueue: new (load('navigation/native-course-login-queue').NativeCourseLoginQueue)(),
        courseOAuthBrowserSubscriptions: [],
        router,
        getExpectedIdentityCandidates: () => [{ key: 'perfil.matricula', value: values.get('ifrn_painel_owner') }],
        ensureLoginObserver() {},
        markCourseOriginFromPainel() {},
        startNativeCourseProgression() {},
        stopNativeCourseProgression() {},
        waitForNativeCourseShell: async () => {},
        waitForNativeCourseContent: async () => {},
        ensurePainelRouteRegistered() {},
        suapEntry: { cancel() {} },
        authService: { logout: () => values.delete('ifrn_username') },
        painelAva: { clearSession: () => values.delete('ifrn_painel_owner') },
    });
    const { MoodleOpenCoursePage } = load('moodle-open-course/moodle-open-course', {
        '@angular/core': { Component: () => type => type, inject: () => service },
        '@/MoodleIFRN/services_mobile/moodle-site.service': module,
        '@services/navigator': { CoreNavigator: navigator },
    });
    function createBridge(id = courseId) {
        return Object.assign(new MoodleOpenCoursePage(), { courseId: id, moodleSiteUrl: siteUrl });
    }
    const page = createBridge();
    if (acceptCourseToken) {
        service.checkPresencialSite = async () => ({ siteUrl, config: {} });
        service.findSuapProvider = async () => ({ url: siteUrl + '/oauth2/login.php?id=42' });
        service.painelAva.acquireCourseSsoBrowserLease = async () => () => {};
    }
    const routerToken = Symbol();
    const painelFilters = load('painel/painel-filters');
    const painelNativeModel = load('painel/painel-native-model', {
        '../mobilemoodle/core_mobile/course-target': load('mobilemoodle/core_mobile/course-target'),
        './painel-filters': painelFilters,
    });
    const { PainelPage } = load('painel/painel', {
        '@angular/core': {
            Component: () => type => type,
            ViewChild: () => () => {},
            inject: type => type === module.MoodleSiteService
                ? service
                : (type === routerToken ? router : { stopProfileRefresh() {}, close() {} }),
        },
        '@angular/router': { Router: routerToken },
        '@services/platform': { CorePlatform: { ready: () => panelPlatformReady.promise } },
        '@/MoodleIFRN/services_mobile/painel-ava.service': { PainelAvaService: Symbol('PainelAvaService') },
        '@/MoodleIFRN/services_mobile/moodle-site.service': module,
        '../mobilemoodle/core_mobile/oauth-profile': { readOAuthProfile: () => null },
        '@services/navigator': { CoreNavigator: navigator },
        '../mobilemoodle/core_mobile/course-target': load('mobilemoodle/core_mobile/course-target'),
        './painel-native-model': painelNativeModel,
    });
    const panel = new PainelPage();
    const { ifrnMainMenuGuard } = load('navigation/navigation.guard', {
        '@angular/core': { inject: type => type === routerToken ? router : service },
        '@angular/router': { Router: routerToken },
        './suap-entry-state': { readNativeSuapEntry: () => null },
        './navigation-policy': load('navigation/navigation-policy'),
    });
    if (navigationShell) {
        delete service.markCourseOriginFromPainel;
        service.initializeIfrnNavigationShell();
    }

    return {
        service, page, panel, sites, courses, values, routes, loads, overlay, classes, routeListeners, timers, navigator,
        createBridge, browsers,
        panelPlatformReady,
        landingGuard: (url = '/main/home') => ifrnMainMenuGuard({}, { url }),
        open: (id = courseId, environment = siteUrl) => service.ensureSessionAndOpenCourse(id, environment),
        async advance(ms) {
            now += ms;
            for (const [id, timer] of timers) {
                if (timer.time <= now) {
                    timers.delete(id);
                    timer.fn();
                }
            }
            await tick();
        },
        changeAccount(username) {
            values.set('ifrn_painel_owner', username);
            values.set('ifrn_username', username);
            values.set(epochKey, String(++epoch));
        },
    };
}

test('a timed-out session read releases the same course immediately for retry; late reads leave the new attempt intact', async () => {
    const s = setup({ saved: false });
    const stale = deferred();
    const getSites = s.sites.getSites;
    s.sites.getSites = () => stale.promise;
    const first = observe(s.open());
    await tick();
    assert.equal(s.overlay.visible, true);

    await s.advance(45000);
    assert.match(first.error?.message || '', /sessão Moodle.*demorou/i);
    assert.equal(s.overlay.visible, false);
    assert.equal(s.classes.has('ifrn-course-opening'), false);

    s.sites.getSites = getSites;
    const second = observe(s.open());
    await tick();
    assert.equal(s.routes.length, 1);
    stale.resolve([{ id: 'student-a', siteUrl }]);
    await tick();
    assert.equal(s.overlay.visible, true);
    assert.deepEqual(s.loads, ['student-a']);
    s.routes[0].finish();
    await tick();
    assert.equal(second.value, 'opened');
    assert.equal(s.overlay.visible, false);
    assert.equal(s.timers.size, 0);
});

test('hardware back releases a stalled lookup and another discipline can open on return to Painel', async () => {
    const s = setup({ saved: false });
    const stale = deferred();
    const getSites = s.sites.getSites;
    s.sites.getSites = () => stale.promise;
    const first = observe(s.open());
    await tick();

    assert.equal(s.service.cancelCourseOpeningForPanelExit(), true);
    s.sites.getSites = getSites;
    const second = observe(s.open(otherCourseId));
    await tick();
    assert.equal(first.value, 'cancelled');
    assert.equal(s.navigator.getCurrentPath(), painel);
    assert.equal(s.routes.length, 1);
    s.routes[0].finish();
    await tick();
    assert.equal(second.value, 'opened');
    stale.reject(new Error('synthetic stale read error'));
    await tick();
    assert.equal(s.navigator.getCurrentPath(), `/main/home/course/${otherCourseId}`);
    assert.equal(s.routeListeners.size, 0);
});

test('a duplicate for an equivalent site joins, while a different course cannot interrupt an active opening', async () => {
    const s = setup();
    const first = s.open();
    const result = observe(first);
    const duplicate = s.open(courseId, `${siteUrl}/`);
    if (duplicate !== first) observe(duplicate);
    assert.equal(duplicate === first, true);
    await assert.rejects(s.open(otherCourseId), /já está em andamento/);
    await tick();
    assert.equal(s.routes.length, 1);
    s.routes[0].finish();
    await tick();
    assert.equal(result.value, 'opened');
});

test('a navigation that never reaches activation times out and Retry reopens the same course', async () => {
    const s = setup();
    await s.navigator.navigate(bridge);
    const first = observe(s.page.tryOpenOrPromptConnect(false));
    await tick();
    assert.equal(s.routes.length, 1);
    await s.advance(45000);
    assert.ok('value' in first, 'route timeout releases the caller');
    assert.match(s.page.formError, /não confirmou a rota nativa/);
    assert.equal(s.page.loading, false);
    assert.equal(s.overlay.visible, false);
    assert.equal(s.routeListeners.size, 0);

    const retry = observe(s.page.retryConnect());
    await tick();
    assert.equal(s.routes.length, 2);
    s.routes[0].finish();
    assert.equal(s.navigator.getCurrentPath(), bridge);
    s.routes[1].finish();
    await tick();
    assert.ok('value' in retry);
    assert.equal(s.page.formError, '');
    assert.equal(s.navigator.getCurrentPath(), `/main/home/course/${courseId}`);
    assert.equal(s.overlay.visible, false);
});

test('a route rejection shows an inline error and Retry starts a new opening immediately', async () => {
    const s = setup();
    await s.navigator.navigate(bridge);
    const rejected = s.page.tryOpenOrPromptConnect(false);
    await tick();
    s.routes[0].finish(new Error('synthetic route rejected'));
    await rejected;
    assert.equal(s.page.formError, 'synthetic route rejected');

    const retry = s.page.retryConnect();
    await tick();
    assert.equal(s.routes.length, 2);
    s.routes[1].finish();
    await retry;
    assert.equal(s.page.formError, '');
    assert.equal(s.overlay.visible, false);
});

test('Back aborts only the requested course route and Retry opens the right course', async () => {
    const s = setup();
    const first = observe(s.open());
    await tick();
    assert.equal(s.routes.length, 1);

    assert.equal(s.service.cancelCourseOpeningForPanelExit(), true);
    const next = observe(s.open(otherCourseId));
    await tick();
    assert.equal(first.value, 'cancelled');
    assert.equal(s.routes.length, 2);
    s.routes[0].finish();
    assert.equal(s.navigator.getCurrentPath(), painel);

    s.routes[1].finish();
    await tick();
    assert.equal(next.value, 'opened');
    assert.equal(s.navigator.getCurrentPath(), `/main/home/course/${otherCourseId}`);
    assert.equal(s.routeListeners.size, 0);
});

test('a first course with no saved Moodle session offers connection and releases the opening', async () => {
    const s = setup({ saved: false });
    s.sites.getSites = async () => [];

    assert.equal(await s.open(), 'need-connect');
    assert.equal(s.overlay.visible, false);
    assert.equal(s.routes.length, 0);
    assert.equal(await s.open(otherCourseId), 'need-connect');
    assert.equal(s.service.getPendingOpenCourse().courseId, otherCourseId);
});

test('the cover stays through slow content and Back stops it; the previous content cannot finish Retry', async () => {
    const s = setup();
    const stale = deferred();
    s.service.waitForNativeCourseContent = () => stale.promise;
    const first = observe(s.open());
    await tick();
    s.routes[0].finish();
    await tick();
    assert.equal(s.overlay.visible, true);
    assert.equal(s.overlay.messages.at(-1), 'Carregando conteúdo…');
    await assert.rejects(s.open(otherCourseId), /já está em andamento/);

    assert.equal(s.service.cancelCourseOpeningForPanelExit(), true);
    s.service.waitForNativeCourseContent = async () => {};
    const retry = observe(s.open());
    await tick();
    assert.equal(first.value, 'cancelled');
    assert.equal(s.routes.length, 2);
    stale.resolve();
    await tick();
    assert.equal(s.overlay.visible, true);
    assert.equal(s.service.getPendingOpenCourse().courseId, courseId);

    s.routes[1].finish();
    await tick();
    assert.equal(retry.value, 'opened');
    assert.equal(s.overlay.visible, false);
    assert.equal(s.timers.size, 0);
});

test('an already dispatched native session activation is serialized across SUAP reauthentication and B → A', async () => {
    const s = setup({ saved: false });
    const nativeActivation = deferred();
    const loadSite = s.sites.loadSite;
    s.sites.loadSite = async id => {
        await nativeActivation.promise;
        return loadSite(id);
    };
    const first = observe(s.open());
    await tick();
    assert.equal(s.service.isNativeCourseHandoffActive(), true);
    await s.service.returnToIfrnLogin();
    s.changeAccount('student-b');
    const second = observe(s.open());
    await tick();
    assert.equal(first.value, 'cancelled');
    assert.equal(s.routes.length, 0, 'B must await the native work that already started for A');
    assert.equal(s.sites.getCurrentSite(), undefined);

    nativeActivation.resolve();
    await tick();
    assert.deepEqual(s.loads, ['student-a', 'student-b']);
    assert.equal(s.sites.getCurrentSiteId(), 'student-b');
    assert.equal(s.routes.length, 1);
    s.routes[0].finish();
    await tick();
    assert.equal(second.value, 'opened');

    await s.service.switchSuapAccount();
    s.changeAccount('student-a');
    const third = observe(s.open(otherCourseId));
    await tick();
    assert.equal(s.sites.getCurrentSiteId(), 'student-a');
    assert.equal(s.routes.length, 2);
    s.routes[1].finish();
    await tick();
    assert.equal(third.value, 'opened');
    assert.deepEqual(s.loads, ['student-a', 'student-b', 'student-a']);
    assert.equal(s.navigator.getCurrentPath(), `/main/home/course/${otherCourseId}`);
});

test('an account change invalidates a pending read even if both accounts select the same course', async () => {
    const s = setup({ saved: false });
    const stale = deferred();
    const getSites = s.sites.getSites;
    s.sites.getSites = () => stale.promise;
    const first = observe(s.open());
    await tick();

    s.sites.getSites = getSites;
    s.changeAccount('student-b');
    const second = observe(s.open());
    await tick();
    assert.equal(first.value, 'cancelled');
    assert.equal(s.routes.length, 1);
    stale.resolve([{ id: 'student-a', siteUrl }]);
    await tick();
    assert.equal(s.overlay.visible, true);
    assert.deepEqual(s.loads, ['student-b']);
    s.routes[0].finish();
    await tick();
    assert.equal(second.value, 'opened');
    assert.equal(s.sites.getCurrentSiteId(), 'student-b');
});

function resumeCourse(s, origin) {
    s.service.setPendingOpenCourse({ courseId, siteUrl });
    s.values.set('ifrn_moodle_oauth_pending', '1');

    return s.service.resumePendingOAuthCourse(origin);
}

test('the OAuth bridge blocks a late Moodle landing during enrolment and opens the exact course once', async () => {
    const s = setup();
    const enrolments = deferred();
    const origin = new AbortController();
    s.courses.getUserCourses = () => enrolments.promise;
    s.service.oauthReturnNavigating = { phase: 'landing' };
    assert.equal(s.landingGuard(), true, 'the first OAuth landing may deliver the bridge redirect');
    await s.navigator.navigate(bridge);
    const resumed = resumeCourse(s, origin.signal);
    await tick();

    // Model the Router: only leaving the bridge would abort the page's signal.
    if (s.landingGuard() === true) {
        await s.navigator.navigate('/main/home');
        origin.abort();
    }
    assert.equal(s.navigator.getCurrentPath(), bridge);
    assert.equal(s.landingGuard('/main/home/dashboard'), false);
    assert.equal(await s.service.resumePendingOAuthCourse(origin.signal), false);
    assert.deepEqual({ ...s.service.getPendingOpenCourse() }, { courseId, siteUrl });
    assert.equal(s.routes.length, 0);

    enrolments.resolve([{ id: otherCourseId }, { id: courseId }]);
    await tick();
    assert.equal(s.routes.length, 1);
    assert.equal(s.landingGuard(), true, 'the existing owned-route fallback remains available');
    s.routes[0].finish();
    assert.equal(await resumed, true);
    assert.equal(s.navigator.getCurrentPath(), `/main/home/course/${courseId}`);
    assert.equal(s.service.blockLandingDuringCourseResume(), false);
});

test('a denied enrolment reports the failure and releases landing protection without opening a course', async () => {
    const s = setup();
    s.courses.getUserCourses = async () => [{ id: otherCourseId }];
    await s.navigator.navigate(bridge);
    assert.equal(await resumeCourse(s), true);
    assert.equal(s.routes.length, 0);
    assert.equal(s.service.lastCourseAccessIssue?.kind, 'not-enrolled');
    assert.ok(s.service.lastError);
    assert.equal(s.service.blockLandingDuringCourseResume(), false);
});

test('explicit cancellation prevents a late enrolment response from resuming the cancelled course', async () => {
    const s = setup();
    const enrolments = deferred();
    s.courses.getUserCourses = () => enrolments.promise;
    const resumed = resumeCourse(s);
    await tick();
    assert.equal(s.landingGuard(), false);
    s.service.dismissCourseRecovery();
    await resumed;
    enrolments.resolve([{ id: courseId }]);
    await tick();
    assert.equal(s.routes.length, 0);
    assert.equal(s.service.getPendingOpenCourse(), null);
    assert.equal(s.service.blockLandingDuringCourseResume(), false);
});

test('the OAuth return cannot protect or open a course for a different Moodle account', async () => {
    const s = setup();
    await s.sites.loadSite('student-b');
    assert.equal(await resumeCourse(s), false);
    assert.equal(s.service.blockLandingDuringCourseResume(), false);
    assert.equal(s.routes.length, 0);
});

test('a previous OAuth bridge finishing cannot mark a newer return as idle', async () => {
    const s = setup();
    const first = deferred();
    const second = deferred();
    s.service.afterOAuthLogin = () => first.promise;
    s.service.setPendingOpenCourse({ courseId, siteUrl });
    s.values.set('ifrn_moodle_oauth_pending', '1');
    const staleReturn = s.service.resumePendingOAuthCourse();

    s.service.dismissCourseRecovery();
    s.service.afterOAuthLogin = () => second.promise;
    s.service.setPendingOpenCourse({ courseId: otherCourseId, siteUrl });
    s.values.set('ifrn_moodle_oauth_pending', '1');
    const currentReturn = s.service.resumePendingOAuthCourse();
    first.resolve();
    assert.equal(await staleReturn, true);
    assert.equal(s.service.isNativeCourseHandoffActive(), true);

    second.resolve();
    assert.equal(await currentReturn, true);
    assert.equal(s.service.isNativeCourseHandoffActive(), false);
});

test('a timeout cancels the redirected navigation before reauthentication and a new course', async () => {
    const s = setup();
    const first = observe(s.open());
    await tick();
    const redirect = s.routes[0].redirect(bridge);
    await s.advance(45000);
    assert.match(first.error?.message || '', /não confirmou a rota nativa/);
    assert.equal(s.service.isNativeCourseHandoffActive(), false);
    assert.equal(s.overlay.visible, false);

    await s.service.returnToIfrnLogin();
    s.changeAccount('student-a');
    const second = observe(s.open(otherCourseId));
    await tick();
    assert.equal(s.routes.length, 3);
    redirect.finish();
    assert.equal(s.overlay.visible, true);
    s.routes[2].finish();
    await tick();
    assert.equal(second.value, 'opened');
});

test('a route that ends at the recovery page reports the failure without waiting for a course timeout', async () => {
    const s = setup();
    const first = observe(s.open());
    await tick();
    s.routes[0].redirect(bridge).finish();
    await tick();
    assert.match(first.error?.message || '', /não chegou à disciplina solicitada/);
    assert.equal(s.overlay.visible, false);
    assert.equal(s.timers.size, 0);
    assert.equal(s.routeListeners.size, 0);
});

for (const rejectLate of [false, true]) {
    test(`retorno ao Painel cancela a validação A antes de iniciar B (${rejectLate ? 'rejeição' : 'resolução'} tardia)`, async () => {
        const first = deferred();
        const second = deferred();
        const accepted = [];
        const s = setup({ navigationShell: true, acceptCourseToken: url => {
            accepted.push(url);

            return accepted.length === 1 ? first.promise : second.promise;
        } });
        try {
            await s.navigator.navigate(bridge);
            const openingA = observe(s.page.startOAuthFlow({ resumeAfterSwitch: true }));
            await tick();
            assert.equal(s.browsers.length, 1);
            s.browsers[0].emit('customscheme', 'moodlemobile://token=synthetic-a');
            await tick();
            assert.equal(accepted.length, 1);
            assert.ok(s.service.cancelSilentCourseSso);
            assert.equal(s.timers.size, 1, 'a validação no navegador possui um prazo');

            s.page.ionViewWillLeave();
            await s.navigator.navigate(painel);
            await tick();
            assert.ok('value' in openingA && !openingA.error, 'a tela abandonada ignora o cancelamento');
            assert.equal(s.service.cancelSilentCourseSso, undefined, 'a saída deve encerrar o SSO pendente de A');
            assert.equal(s.timers.size, 0);
            assert.equal(s.browsers[0].listeners.size, 0);
            assert.equal(s.browsers[0].closed, 1);
            assert.equal(s.service.getPendingOpenCourse(), null);

            await s.navigator.navigate(bridge);
            const pageB = s.createBridge(otherCourseId);
            const openingB = pageB.startOAuthFlow({ resumeAfterSwitch: true });
            await tick();
            assert.equal(s.overlay.visible, true);
            if (rejectLate) {
                first.reject(new Error('falha sintética tardia'));
            } else {
                first.resolve();
            }
            await tick();
            assert.equal(s.overlay.visible, true);
            assert.equal(s.navigator.getCurrentPath(), bridge);
            assert.equal(pageB.formError, '');
            assert.equal(s.page.formError, '');
            assert.equal(s.routes.length, 0);
            assert.equal(s.service.getPendingOpenCourse().courseId, otherCourseId);
            assert.equal(s.browsers.length, 2);

            s.browsers[1].emit('customscheme', 'moodlemobile://token=synthetic-b');
            await tick();
            second.resolve();
            await openingB;
            const resumed = s.service.resumePendingOAuthCourse();
            await tick();
            assert.equal(s.routes.length, 1);
            s.routes[0].finish();
            assert.equal(await resumed, true);
            assert.equal(s.navigator.getCurrentPath(), `/main/home/course/${otherCourseId}`);
            assert.equal(accepted.length, 2);
            pageB.ngOnDestroy();
            assert.equal(s.timers.size, 0);
        } finally {
            first.resolve();
            second.resolve();
            s.service.dismissCourseRecovery();
            await tick();
        }
    });
}

test('a confirmed return to the panel retires the previous course even if its content is pending', async () => {
    const s = setup({ navigationShell: true });
    const oldContent = deferred();
    s.service.waitForNativeCourseContent = () => oldContent.promise;
    const first = observe(s.open());
    await tick();
    s.routes[0].finish();
    await tick();
    assert.equal(s.overlay.visible, true);

    // This is a completed Router transition, not the IFRN toolbar handler.
    await s.navigator.navigate(painel);
    s.service.waitForNativeCourseContent = async () => {};
    const second = observe(s.open(otherCourseId));
    await tick();
    assert.equal(first.value, 'cancelled', second.error?.message);
    assert.equal(s.routes.length, 2);
    oldContent.resolve();
    await tick();
    assert.equal(s.overlay.visible, true);
    s.routes[1].finish();
    await tick();
    assert.equal(second.value, 'opened');
    assert.equal(s.overlay.visible, false);
    assert.equal(s.service.lastSummary.openedCourseId, otherCourseId);
});

test('a Router return to the panel cancels session restoration before course navigation starts', async () => {
    const s = setup({ saved: false, navigationShell: true });
    const staleRead = deferred();
    let reads = 0;
    s.sites.getSites = () => ++reads === 1
        ? staleRead.promise
        : Promise.resolve([{ id: 'student-a', siteUrl }]);

    const first = observe(s.open());
    await tick();
    assert.equal(s.overlay.visible, true);

    await s.navigator.navigate(bridge);
    await s.navigator.navigate(painel);
    await tick();

    assert.equal(first.value, 'cancelled');
    assert.equal(s.overlay.visible, true, 'keep the cover while the destination Panel is not ready');
    enterReadyPanel(s);
    assert.equal(s.overlay.visible, false);

    const second = observe(s.open(otherCourseId));
    await tick();
    staleRead.resolve([{ id: 'student-a', siteUrl }]);
    await tick();
    assert.equal(s.routes.length, 1);
    assert.deepEqual(s.loads, ['student-a']);
    s.routes[0].finish();
    await tick();
    assert.equal(second.value, 'opened');
    assert.equal(s.service.lastSummary.openedCourseId, otherCourseId);
});

test('a completed Panel route keeps the shared cover until the Panel dashboard is ready', async () => {
    const s = setup({ navigationShell: true });
    let dashboardReady = false;
    const hiddenStates = [];
    const hideHandoff = s.service.hideNativeCourseHandoff.bind(s.service);
    s.service.showNativeCourseHandoff(undefined, 'Carregando Painel AVA…');
    s.service.hideNativeCourseHandoff = () => {
        hiddenStates.push({ dashboardReady, visible: s.overlay.visible });
        hideHandoff();
    };

    await s.navigator.navigate(painel);

    assert.equal(s.overlay.visible, true,
        'NavigationEnd must not expose the Marketplace while the Panel has not rendered its dashboard');
    assert.equal(dashboardReady, false);

    enterReadyPanel(s, () => { dashboardReady = true; });

    assert.deepEqual(hiddenStates, [{ dashboardReady: true, visible: true }],
        'the destination lifecycle must release the cover only after dashboard data is ready');
    assert.equal(s.overlay.visible, false);
});

test('a successful Panel route keeps the cover through a real missing-dashboard result and shows retry state', async () => {
    const s = setup({ navigationShell: true });
    const panelRefreshes = [deferred(), deferred()];
    let refreshIndex = 0;
    const recoveredDashboard = {
        diarios: [{
            id: courseId,
            fullname: 'Disciplina sintÃ©tica',
            viewurl: `${siteUrl}/course/view.php?id=${courseId}`,
            ambiente: { id: 3, titulo: 'AcadÃªmico' },
        }],
    };
    let dashboard = recoveredDashboard;
    Object.assign(s.panel, {
        authService: { isAuthenticated: () => true },
        painelAva: {
            getDashboard: () => dashboard,
            getProfile: () => null,
            refreshSavedProfile: () => panelRefreshes[refreshIndex++].promise,
            stopProfileRefresh() {},
        },
        suapProfileBrowser: { close() {} },
        ngZone: { run: action => action() },
    });

    // Marketplace starts the cover before Angular creates and initializes the destination page.
    s.service.showNativeCourseHandoff(undefined, 'Carregando Painel AVA…');
    s.panel.ngOnInit();
    assert.ok(s.panel.nativeDashboard, 'the initial cache read completed with synthetic data');
    await s.navigator.navigate(painel);
    assert.equal(s.overlay.visible, true, 'NavigationEnd must not dismiss the cover before Panel entry');

    // A cache miss at destination entry exercises the real page/model path while the cover is pending.
    dashboard = null;
    s.panel.ionViewDidEnter();
    assert.equal(s.panel.nativeDashboard, null, 'a missing cached dashboard must remain an unavailable state');
    assert.equal(s.overlay.visible, false, 'the cover closes once the missing-data state is established');

    const nativeTemplate = fs.readFileSync('src/MoodleIFRN/painel/painel-native.html', 'utf8');
    const panelHost = fs.readFileSync('src/MoodleIFRN/painel/painel.html', 'utf8');
    assert.match(panelHost, /\[data\]="nativeDashboard"/);
    assert.match(nativeTemplate, /@if \(!data\(\)\) \{[\s\S]*?role="alert"[\s\S]*?Os dados do Painel[\s\S]*?Tentar novamente/);

    // The existing retry handler rereads the real cache/model path and recovers when data appears.
    dashboard = recoveredDashboard;
    s.panel.onNativeRefresh();
    assert.equal(s.panel.nativeDashboard.groups.diarios[0].moodle_course_id, courseId);

    // An older profile-refresh callback may rebuild the Panel, but cannot dismiss a newer handoff.
    s.service.showNativeCourseHandoff(undefined, 'Preparando nova tentativa…');
    s.panelPlatformReady.resolve();
    await tick();
    assert.equal(refreshIndex, 2);
    panelRefreshes[0].resolve(false);
    await tick();
    assert.equal(s.overlay.visible, true, 'the old Panel callback must not hide the newer attempt cover');
    panelRefreshes[1].resolve(false);
    await tick();
    assert.equal(s.overlay.visible, true);
});

test('destroying the initiating panel during session lookup cancels before Moodle can activate the old course', async () => {
    const s = setup({ saved: false });
    const read = deferred();
    const getSites = s.sites.getSites;
    s.sites.getSites = () => read.promise;
    const first = observe(s.panel.handleOpenCourse(courseId, 'Synthetic course', siteUrl));
    await tick();
    s.panel.ngOnDestroy();
    await tick();
    assert.ok('value' in first, 'the abandoned panel must not keep the caller pending');
    assert.equal(s.overlay.visible, false);
    assert.equal(s.service.getPendingOpenCourse(), null);
    s.sites.getSites = getSites;
    const second = observe(s.open(otherCourseId));
    await tick();
    read.resolve([{ id: 'student-a', siteUrl }]);
    await tick();
    assert.equal(s.routes.length, 1);
    assert.equal(s.overlay.visible, true);
    s.routes[0].finish();
    await tick();
    assert.equal(second.value, 'opened');
    assert.deepEqual(s.loads, ['student-a']);
});

test('destroying the recovery page during a session read never sends stale native navigation', async () => {
    const s = setup({ saved: false });
    const read = deferred();
    s.sites.getSites = () => read.promise;
    await s.navigator.navigate(bridge);
    const first = observe(s.page.tryOpenOrPromptConnect(false));
    await tick();
    s.page.ngOnDestroy();
    read.resolve([{ id: 'student-a', siteUrl }]);
    await tick();
    assert.equal(s.routes.length, 0);
    assert.ok('value' in first);
    assert.equal(s.overlay.visible, false);
    assert.equal(s.service.isNativeCourseHandoffActive(), false);
});

test('a completed opening releases its slot for another course and a return to the first', async () => {
    const s = setup({ navigationShell: true });
    const selections = [courseId, otherCourseId, courseId];
    for (const [index, id] of selections.entries()) {
        const opening = s.open(id);
        await tick();
        assert.equal(s.routes.length, index + 1);
        s.routes[index].finish();
        assert.equal(await opening, 'opened');
        assert.equal(s.service.isNativeCourseHandoffActive(), false);
        assert.equal(s.overlay.visible, false);
        await s.navigator.navigate(painel);
    }
});

test('a failed stored session read releases the slot and Retry opens after the read recovers', async () => {
    const s = setup({ saved: false });
    const getSites = s.sites.getSites;
    const failure = new Error('synthetic session read failed');
    s.sites.getSites = async () => { throw failure; };
    await assert.rejects(s.open(), failure);
    assert.equal(s.service.isNativeCourseHandoffActive(), false);
    assert.equal(s.overlay.visible, false);

    s.sites.getSites = getSites;
    const retry = s.open();
    await tick();
    assert.equal(s.routes.length, 1);
    s.routes[0].finish();
    assert.equal(await retry, 'opened');
});

test('an unexpected error before native navigation releases the overlay and allows another course', async () => {
    const s = setup();
    const getUserCourses = s.courses.getUserCourses;
    const failure = new Error('synthetic enrollment exception');
    s.courses.getUserCourses = () => { throw failure; };
    await assert.rejects(s.open(), failure);
    assert.equal(s.overlay.visible, false);
    assert.equal(s.service.isNativeCourseHandoffActive(), false);
    assert.equal(s.routes.length, 0);

    s.courses.getUserCourses = getUserCourses;
    const opening = s.open(otherCourseId);
    await tick();
    s.routes[0].finish();
    assert.equal(await opening, 'opened');
    assert.equal(s.service.lastSummary.openedCourseId, otherCourseId);
    assert.equal(s.overlay.visible, false);
});

test('handing navigation to the Router keeps the cover when the initiating panel is destroyed', async () => {
    const s = setup({ navigationShell: true });
    const first = s.panel.handleOpenCourse(courseId, 'Synthetic course', siteUrl);
    await tick();
    assert.equal(s.routes.length, 1);
    s.panel.ngOnDestroy();
    assert.equal(s.overlay.visible, true);
    s.routes[0].finish();
    await first;
    assert.equal(s.service.lastSummary.openedCourseId, courseId);
    assert.equal(s.overlay.visible, false);
});

test('a content failure after a valid handoff still opens recovery from the cached panel', async () => {
    const s = setup();
    const failure = new Error('synthetic content failure');
    s.service.waitForNativeCourseContent = async () => { throw failure; };
    const opening = s.panel.handleOpenCourse(courseId, 'Synthetic course', siteUrl);
    await tick();
    s.panel.ionViewWillLeave();
    s.routes[0].finish();
    await opening;
    assert.equal(s.navigator.getCurrentPath(), bridge);
    assert.equal(s.service.lastError, failure.message);
    assert.equal(s.overlay.visible, false);
    assert.equal(s.service.isNativeCourseHandoffActive(), false);
});

test('the Router can skip an already active course without a timeout or a duplicate overlay', async () => {
    const s = setup();
    const native = s.navigator.navigate(`/main/home/course/${courseId}`);
    s.routes[0].finish();
    await native;
    const reopening = s.open();
    await tick();
    s.routes[1].finish(undefined, true);
    assert.equal(await reopening, 'opened');
    assert.equal(s.timers.size, 0);
    assert.equal(s.overlay.visible, false);
});

function offlineCourse() {
    const s = setup({ navigationShell: true, online: false });
    s.service.authService.isAuthenticated = () => true;
    s.service.painelAva.hasDashboard = () => true;
    s.sites.getCurrentSite().isOfflineDisabled = () => false;
    s.courses.isDownloadCourseDisabledInSite = site => site.isOfflineDisabled();
    return s;
}

test('offline: sessão salva abre curso pelo cache da conta e só libera os downloads do curso validado', async () => {
    const s = offlineCourse();
    const storage = '/main/home/storage/' + courseId;
    assert.equal(s.landingGuard(storage), false);
    s.courses.getUserCourses = async (preferCache, id) => {
        assert.equal(preferCache, true);
        assert.equal(id, 'student-a');
        return [{ id: courseId }];
    };
    const opening = s.open();
    await tick();
    s.routes[0].finish();
    assert.equal(await opening, 'opened');
    assert.equal(s.browsers.length, 0);
    assert.equal(s.landingGuard(storage), true);
    assert.equal(s.landingGuard('/main/home/storage/' + otherCourseId), false);
    assert.equal(s.landingGuard('/main/home/storage'), false);
    s.navigator.navigateToSitePath = async (path, options) => {
        assert.equal(path, 'storage/' + courseId);
        assert.equal(options.params.title, 'Disciplina');
        return true;
    };
    await s.service.openCourseDownloads(courseId, 'Disciplina');
    s.courses.isDownloadCourseDisabledInSite = () => true;
    assert.equal(s.landingGuard(storage), false);
    s.courses.isDownloadCourseDisabledInSite = () => false;
    s.changeAccount('student-b');
    assert.equal(s.landingGuard(storage), false);
    await assert.rejects(s.service.openCourseDownloads(courseId), /indisponíveis/);
});

test('offline: sem permissão, Painel expirado ou matrícula ausente não abre curso', async () => {
    for (const condition of ['disabled', 'expired', 'missing']) {
        const s = offlineCourse();
        s.sites.getCurrentSite().isOfflineDisabled = () => condition === 'disabled';
        s.service.authService.isAuthenticated = () => condition !== 'expired';
        s.courses.getUserCourses = async () => [];
        await assert.rejects(s.open(), condition === 'missing' ? /matriculad|matrícula|inscrit/i : /internet/);
        assert.equal(s.routes.length, 0);
        assert.equal(s.browsers.length, 0);
    }
});

test('sem rede e sem sessão Moodle salva, orienta reconexão sem iniciar OAuth', async () => {
    const s = setup({ saved: false, online: false });
    s.sites.getSites = async () => [];
    await assert.rejects(s.open(), /Conecte-se à internet/);
    assert.equal(s.routes.length, 0);
    assert.equal(s.browsers.length, 0);
    assert.equal(s.overlay.visible, false);
});
