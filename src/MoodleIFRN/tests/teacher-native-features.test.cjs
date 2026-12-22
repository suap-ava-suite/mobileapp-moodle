'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const ifrnRoot = path.resolve(__dirname, '..');
const courseDir = path.join(ifrnRoot, 'moodle-course');
const calendarDir = path.join(ifrnRoot, 'academic-calendar');

function transpileAndRun(filePath, mocks = {}, globals = {}) {
    const source = fs.readFileSync(filePath, 'utf8');
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            experimentalDecorators: true,
        },
    });
    const exports = {};
    const context = {
        exports,
        require: (id) => {
            if (Object.hasOwn(mocks, id)) {
                return mocks[id];
            }

            return {};
        },
        URL,
        AbortController,
        setTimeout,
        clearTimeout,
        console,
        ...globals,
    };
    vm.runInNewContext(outputText, context, { filename: filePath });

    return exports;
}

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((acc, rej) => {
        resolve = acc;
        reject = rej;
    });

    return { promise, resolve, reject };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

function createHeaderFixture({
    MutationObserver,
    siteId = 'site-academico',
    siteUrl = 'https://academico.ava.ifrn.edu.br',
    userId = 101,
    username = 'docente_ficticio_01',
    fullname = 'Docente Fictício',
    globalSearchEnabled = true,
    searchAreas = [{ id: 'mod_forum-post' }],
    assignOffline = false,
    forumOfflineDiscussions = false,
    forumOfflineReplies = false,
    forumOfflineRatings = false,
    modalResult = undefined,
} = {}) {
    const state = {
        siteId,
        siteUrl,
        userId,
        username,
        fullname,
        loggedOut: false,
        globalSearchEnabled,
        searchAreas,
        assignOffline,
        forumOfflineDiscussions,
        forumOfflineReplies,
        forumOfflineRatings,
        modalResult,
        searchAreasDeferred: null,
        offlineDeferred: null,
    };
    const openedModals = [];
    const navigatedPaths = [];
    const syncedModules = [];
    const invalidatedModules = [];
    const alerts = [];
    const panelReturns = [];

    const FakeModuleSummaryComponent = class {};
    const currentSite = () => ({
        getId: () => state.siteId,
        getUserId: () => state.userId,
        getURL: () => state.siteUrl,
        isLoggedOut: () => state.loggedOut,
        isFeatureDisabled: () => false,
        getInfo: () => ({
            username: state.username,
            fullname: state.fullname,
            userpictureurl: `${state.siteUrl}/pluginfile.php/1/user/icon/f1`,
        }),
    });

    const mocks = {
        '@angular/core': {
            Component: () => (c) => c,
            Input: () => () => undefined,
            Output: () => () => undefined,
            createComponent: () => ({
                instance: {},
                hostView: {},
                changeDetectorRef: { detectChanges() {}, markForCheck() {} },
                destroy() {},
            }),
            EventEmitter: class {
                emit(val) { this.last = val; }
            },
            inject: (token) => {
                if (token === 'MoodleSiteService') {
                    return {
                        returnToPainelOnCourseExit: () => {
                            panelReturns.push('return');

                            return true;
                        },
                        redirectToPainelAva: () => {
                            panelReturns.push('redirect');
                        },
                        logoutActiveAccount: async () => undefined,
                    };
                }
                if (token === 'IfrnCalendarNavigationService') {
                    return { available: true, open: async () => undefined };
                }

                return { open: () => undefined, openPage: () => undefined };
            },
        },
        '@ionic/core': { createAnimation: () => ({}) },
        '@/core/shared.module': { CoreSharedModule: class {} },
        '@/core/constants': { ContextLevel: { COURSE: 'course', MODULE: 'module' } },
        '@services/sites': {
            CoreSites: {
                getCurrentSite: () => currentSite(),
                getCurrentSiteId: () => state.siteId,
            },
        },
        '@services/navigator': {
            CoreNavigator: {
                navigateToSitePath: async (targetPath, options) => {
                    navigatedPaths.push({ targetPath, options });

                    return true;
                },
            },
        },
        '@services/overlays/alerts': {
            CoreAlerts: {
                showError: async (msg) => {
                    alerts.push(msg);
                },
            },
        },
        '@services/overlays/modals': {
            CoreModals: {
                openSideModal: async (opts) => {
                    openedModals.push(opts);

                    return state.modalResult;
                },
            },
        },
        '@features/block/services/block-helper': { CoreBlockHelper: { getCourseBlocks: async () => [] } },
        '@features/block/services/block-delegate': { CoreBlockDelegate: { isBlockSupported: () => true } },
        '@features/course/components/module-summary/module-summary': {
            CoreCourseModuleSummaryComponent: FakeModuleSummaryComponent,
        },
        '@features/course/services/module-prefetch-delegate': {
            CoreCourseModulePrefetchDelegate: {
                getPrefetchHandlerFor: (modname) => ({
                    component: `AddonMod${modname.charAt(0).toUpperCase()}${modname.slice(1)}`,
                    sync: async (mod, courseId) => {
                        syncedModules.push({ mod, courseId, siteId: state.siteId });
                    },
                    invalidateModule: async (mod, courseId) => {
                        invalidatedModules.push({ mod, courseId, siteId: state.siteId });
                    },
                }),
            },
        },
        '@features/search/services/global-search': {
            CoreSearchGlobalSearch: {
                isEnabled: () => state.globalSearchEnabled,
                getSearchAreas: () => state.searchAreasDeferred
                    ? state.searchAreasDeferred.promise
                    : Promise.resolve(state.searchAreas),
            },
        },
        '@addons/mod/assign/services/assign-offline': {
            AddonModAssignOffline: {
                hasAssignOfflineData: async (instance, targetSiteId) => {
                    if (state.offlineDeferred) {
                        return state.offlineDeferred.promise;
                    }

                    return state.assignOffline && instance > 0 && targetSiteId === state.siteId;
                },
            },
        },
        '@addons/mod/forum/services/forum-offline': {
            AddonModForumOffline: {
                hasNewDiscussions: async () => state.forumOfflineDiscussions,
                hasForumReplies: async () => state.forumOfflineReplies,
            },
        },
        '@features/rating/services/rating-offline': {
            CoreRatingOffline: {
                hasRatings: async () => state.forumOfflineRatings,
            },
        },
        '@addons/mod/forum/constants': {
            ADDON_MOD_FORUM_SEARCH_PAGE_NAME: 'forum/search',
        },
        '@addons/messages/services/messages': { AddonMessages: { isPluginEnabled: async () => true } },
        '@addons/messages/constants': {
            ADDON_MESSAGES_PAGE_NAME: 'messages',
            ADDON_MESSAGES_SETTINGS_PAGE_NAME: 'messages',
            ADDONS_MESSAGES_MENU_FEATURE_NAME: 'messages',
        },
        '@addons/notifications/constants': {
            ADDONS_NOTIFICATIONS_MAIN_PAGE_NAME: 'notifications',
            ADDONS_NOTIFICATIONS_MENU_FEATURE_NAME: 'notifications',
            ADDONS_NOTIFICATIONS_SETTINGS_PAGE_NAME: 'notifications',
        },
        '@addons/badges/constants': { ADDONS_BADGES_USER_MENU_FEATURE_NAME: 'badges' },
        '../academic-calendar/calendar-navigation.service': {
            IfrnCalendarNavigationService: 'IfrnCalendarNavigationService',
        },
        '../services_mobile/moodle-site.service': { MoodleSiteService: 'MoodleSiteService' },
        '../services_mobile/suap-profile-browser.service': {
            SuapProfileBrowserService: 'SuapProfileBrowserService',
        },
        '../services_mobile/painel-help-links': {
            PAINEL_HELP_LINKS: {},
            getPainelHelpLink: () => undefined,
        },
        '../mobilemoodle/core_mobile/oauth-profile': { readOAuthProfile: () => null },
        '../services_mobile/ifrn-error-message': { formatIfrnErrorMessage: (_e, fb) => fb },
        '../services_mobile/ifrn-language': {
            IFRN_SUPPORTED_LANGUAGES: [{ code: 'pt-br', label: 'Português (Brasil)' }],
            getIfrnCurrentLanguage: () => 'pt-br',
            setIfrnUserLanguage: async () => undefined,
        },
        './course-accessibility': { IfrnCourseAccessibilityService: class {} },
        './course-breadcrumb-bar': { IfrnCourseBreadcrumbBarComponent: class {} },
    };

    const { IfrnCourseHeaderComponent } = transpileAndRun(
        path.join(courseDir, 'course-header.ts'),
        mocks,
        {
            MutationObserver,
            window: {
                addEventListener: () => undefined,
                removeEventListener: () => undefined,
                dispatchEvent: () => undefined,
            },
        },
    );

    const a11yMock = { init: () => undefined, zoomLevel: 100, colorModeLabel: 'Padrão' };
    const header = new IfrnCourseHeaderComponent(a11yMock);

    return {
        header,
        state,
        openedModals,
        navigatedPaths,
        syncedModules,
        invalidatedModules,
        alerts,
        panelReturns,
        FakeModuleSummaryComponent,
    };
}

test('F11: breadcrumb docente traduz a rota nativa participant-grades como Notas', () => {
    const { IfrnCourseBreadcrumbBarComponent } = transpileAndRun(path.join(courseDir, 'course-breadcrumb-bar.ts'), {
        '@angular/core': {
            Component: () => (c) => c,
            Input: () => () => undefined,
            inject: () => ({ events: { subscribe: () => ({ unsubscribe: () => undefined }) } }),
        },
        '@angular/router': { NavigationEnd: class {}, Router: class {} },
        '@/core/shared.module': { CoreSharedModule: class {} },
        '@services/sites': { CoreSites: { getCurrentSite: () => null } },
        '@services/navigator': { CoreNavigator: {} },
        '@features/courses/services/courses': { CoreCourses: {} },
        '@features/course/services/course': { CoreCourse: {}, sectionContentIsModule: () => false },
        '@features/course/services/course-helper': { CoreCourseHelper: {} },
        '@features/course/constants': { CORE_COURSE_ALL_SECTIONS_ID: -2, CORE_COURSE_SELECT_TAB: 'select' },
        '@static/events': { CoreEvents: { on: () => ({ off: () => undefined }) } },
        '../services_mobile/moodle-site.service': { MoodleSiteService: class {} },
    });

    const bar = new IfrnCourseBreadcrumbBarComponent();
    bar.courseId = 7;
    bar.courseTitle = 'Cálculo I';
    bar.mode = 'course';
    for (const [segment, expected] of [
        ['participant-grades', 'Notas'],
        ['grades-participants', 'Notas'],
        ['grades', 'Notas'],
        ['participants', 'Participantes'],
        ['notes', 'Anotações'],
    ]) {
        bar.activeTabSegment = segment;
        const trail = bar.buildItems([]);
        assert.equal(trail.at(-1).kind, 'tab');
        assert.equal(trail.at(-1).label, expected, segment);
    }
});

test('F05/F09: resumo nativo da atividade restaura sincronização offline e acesso em tarefas para docentes sem alterar menu do curso', async () => {
    const fixture = createHeaderFixture({
        assignOffline: true,
        modalResult: { action: 'sync' },
    });
    const { header, openedModals, syncedModules, FakeModuleSummaryComponent } = fixture;

    // Fora de atividade (página inicial do curso), os itens extras do menu de atividade não aparecem.
    header.courseId = 501;
    header.moduleContext = false;
    assert.equal(header.moduleSummaryAvailable, false);
    assert.equal(header.forumSearchAvailable, false);

    // Dentro de uma tarefa (mod_assign), o resumo nativo está acessível e detecta pendência offline.
    header.moduleContext = true;
    header.module = {
        id: 88,
        instance: 44,
        modname: 'assign',
        name: 'Trabalho Prático 1',
        description: '<p>Entregar relatório em PDF</p>',
    };
    assert.equal(header.moduleSummaryAvailable, true);
    assert.equal(header.forumSearchAvailable, false, 'pesquisa de fórum não deve aparecer em tarefa');

    await header.openModuleSummary();
    assert.equal(openedModals.length, 1);
    assert.equal(openedModals[0].component, FakeModuleSummaryComponent);
    assert.equal(openedModals[0].componentProps.moduleId, 88);
    assert.equal(openedModals[0].componentProps.courseId, 501);
    assert.equal(openedModals[0].componentProps.component, 'AddonModAssign');
    assert.equal(openedModals[0].componentProps.hasOffline, true);
    assert.equal(syncedModules.length, 1, 'ação sync do modal nativo dispara sincronização oficial');
    assert.equal(syncedModules[0].courseId, 501);
    assert.equal(syncedModules[0].mod.id, 88);

    // Retorno ao Painel preservado.
    header.returnToPanel();
    assert.deepEqual(fixture.panelReturns, ['return']);
});

test('F15: pesquisa nativa de fórum só aparece quando busca global do Moodle está ativa e navega para forum/search', async () => {
    const fixture = createHeaderFixture({
        globalSearchEnabled: true,
        searchAreas: [{ id: 'mod_forum-post' }],
        forumOfflineRatings: true,
    });
    const { header, state, navigatedPaths, openedModals } = fixture;
    header.courseId = 602;
    header.moduleContext = true;
    header.module = { id: 91, instance: 17, modname: 'forum', name: 'Fórum de Dúvidas' };

    header.ngOnChanges({ module: { currentValue: header.module, previousValue: undefined, firstChange: true, isFirstChange: () => true } });
    await tick();
    assert.equal(header.forumSearchAvailable, true);

    await header.openForumSearch();
    assert.equal(navigatedPaths.length, 1);
    assert.equal(navigatedPaths[0].targetPath, 'forum/search');
    assert.equal(navigatedPaths[0].options.siteId, 'site-academico');
    assert.deepEqual(JSON.parse(JSON.stringify(navigatedPaths[0].options.params)), { courseId: 602, forumId: 17 });

    // Resumo do fórum também sinaliza avaliações offline (ratings) para sincronização.
    await header.openModuleSummary();
    assert.equal(openedModals[0].componentProps.hasOffline, true);

    // Se a busca global estiver desativada no servidor, a opção não é exibida.
    state.globalSearchEnabled = false;
    header.ngOnChanges({ module: { currentValue: header.module, previousValue: header.module, firstChange: false, isFirstChange: () => false } });
    await tick();
    assert.equal(header.forumSearchAvailable, false);
});

test('Multi-site: troca de AVA (Acadêmico ↔ Presencial) com mesmo ID descarta respostas assíncronas obsoletas', async () => {
    const fixture = createHeaderFixture({
        siteId: 'site-academico',
        siteUrl: 'https://academico.ava.ifrn.edu.br',
    });
    const { header, state, openedModals } = fixture;
    header.courseId = 77;
    header.moduleContext = true;
    header.module = { id: 33, instance: 12, modname: 'forum', name: 'Fórum Compartilhado' };

    // 1) Busca global demora a responder no Acadêmico; usuário troca para Presencial com mesmo courseId/moduleId.
    state.searchAreasDeferred = deferred();
    header.ngOnChanges({ module: { currentValue: header.module, previousValue: undefined, firstChange: true, isFirstChange: () => true } });
    state.siteId = 'site-presencial';
    state.siteUrl = 'https://presencial.ava.ifrn.edu.br';
    state.searchAreasDeferred.resolve([{ id: 'mod_forum-post' }]);
    await tick();
    assert.equal(header.forumSearchEnabled, false, 'resposta atrasada do site anterior não habilita busca no site novo');

    // 2) Abertura do resumo em assign durante troca de site não abre modal do site obsoleto.
    header.module = { id: 33, instance: 12, modname: 'assign', name: 'Tarefa 1' };
    state.offlineDeferred = deferred();
    const pendingOpen = header.openModuleSummary();
    state.siteId = 'site-academico';
    state.siteUrl = 'https://academico.ava.ifrn.edu.br';
    state.offlineDeferred.resolve(true);
    await pendingOpen;
    assert.equal(openedModals.length, 0, 'modal não abre após troca de site em voo');
    assert.equal(header.busy, false);

    // 3) Logout durante verificação não exibe erro nem abre modal.
    state.loggedOut = true;
    assert.equal(header.visible, false);
    assert.equal(header.moduleSummaryAvailable, false);
});

test('F16 e vínculos mistos: calendário abre de abas docentes, respeita canedit por contexto e navega ao editor nativo', async (t) => {
    const model = transpileAndRun(path.join(calendarDir, 'calendar-model.ts'));

    // 1) Rotas válidas das abas do curso (incluindo Participantes, Notas docente e Anotações).
    for (const validUrl of [
        '/main/home/course/7',
        '/main/home/course/7/contents',
        '/main/home/course/7/participants',
        '/main/home/course/7/grades',
        '/main/home/course/7/participant-grades',
        '/main/home/course/7/grades-participants',
        '/main/home/course/7/notes',
        '/main/home/course/deep/7/participants?tab=1',
    ]) {
        assert.equal(model.isCalendarCoursePath(validUrl, 7), true, validUrl);
    }
    for (const invalidUrl of [
        '/main/home/course/8/participants',
        '/main/home/mod_assign/7/73',
        '/login/painel',
    ]) {
        assert.equal(model.isCalendarCoursePath(invalidUrl, 7), false, invalidUrl);
    }

    // 2) Mapeamento de canEdit vem exclusivamente da permissão retornada pelo servidor Moodle.
    const siteScope = { siteId: 'site-a', siteUrl: 'https://academico.ava.ifrn.edu.br', userId: 11, label: 'Acadêmico' };
    const plain = (v = '') => v.replace(/<[^>]*>/g, '');
    const teacherEvent = model.calendarEvent({
        id: 50, name: 'Aula Síncrona', course: { id: 7, fullname: 'Cálculo I' },
        normalisedeventtype: 'course', eventtype: 'course', timestart: 1835458800,
        formattedtime: '14:00', canedit: true,
    }, siteScope, 7, plain);
    const studentEvent = model.calendarEvent({
        id: 51, name: 'Prazo da Tarefa', course: { id: 8, fullname: 'Física I' },
        normalisedeventtype: 'course', eventtype: 'due', timestart: 1835458800,
        formattedtime: '23:59', canedit: false,
    }, siteScope, 8, plain);
    assert.equal(teacherEvent.canEdit, true);
    assert.equal(studentEvent.canEdit, false);

    // 3) Mesmo usuário com vínculo misto: professor no curso 7 (canCreate=true, canedit=true) e estudante no curso 8 (canCreate=false, canedit=false).
    const decorator = () => () => {};
    const stubCore = { Injectable: decorator, Component: decorator, Input: decorator, ChangeDetectionStrategy: { OnPush: 0 } };
    const signal = (initial) => {
        let value = initial;

        return Object.assign(() => value, { set(next) { value = next; }, update(fn) { value = fn(value); } });
    };
    const reads = transpileAndRun(path.join(calendarDir, 'calendar-read.ts'));

    const feb = { year: 2028, month: 2, day: 29 };
    const dismissed = [];
    const online = signal(true);

    const runCalendarForCourse = async (courseId, allowCreate, rawEvent) => {
        const currentScope = { owner: 'usuario-misto', siteId: 'site-a', siteUrl: siteScope.siteUrl, userId: 11, courseId };
        const dataMock = {
            isActive: () => true,
            isCurrentMoodleSite: (id) => id === 'site-a',
            preferredPanelCreateSiteId: () => 'site-a',
            timeZone: async () => 'America/Sao_Paulo',
            courses: async () => [{ id: courseId, name: `Disciplina ${courseId}`, siteId: 'site-a' }],
            canCreate: async () => allowCreate,
            loadMonthView: async () => ({
                view: model.calendarMonthView({
                    date: { year: feb.year, mon: feb.month },
                    daynames: [{ dayno: 0 }],
                    weeks: [{ days: [{ mday: 29, istoday: true, events: [rawEvent] }] }],
                }, feb, feb, currentScope, courseId, plain),
                partialFailure: false,
            }),
            detail: async (_sc, ev) => ({ ...ev, canEdit: rawEvent.canedit === true }),
        };
        const { IfrnCourseCalendarComponent } = transpileAndRun(path.join(calendarDir, 'course-calendar.component.ts'), {
            '@angular/core': {
                ...stubCore,
                inject: () => dataMock,
                signal,
                computed: (fn) => fn,
                viewChild: () => () => undefined,
            },
            '@/core/shared.module': {},
            '@services/network': { CoreNetwork: { onlineSignal: online } },
            '@singletons': {
                ModalController: {
                    dismiss: async (payload) => {
                        dismissed.push(payload);

                        return true;
                    },
                },
            },
            './calendar-data.service': { IfrnCalendarDataService: class {} },
            './calendar-model': model,
            './calendar-read': reads,
        });
        const comp = new IfrnCourseCalendarComponent();
        comp.modalId = `cal-${courseId}`;
        comp.scope = currentScope;
        comp.journeySignal = new AbortController().signal;
        comp.initialSelection = { ...feb, courseId, siteId: 'site-a', view: 'month' };
        t.after(() => comp.ngOnDestroy());
        comp.ngOnInit();
        await tick();
        const loadedEvent = comp.monthView().days[28].events[0];
        await comp.openEvent(loadedEvent, 29);

        return comp;
    };

    // Curso A (docente): pode editar online, não pode offline.
    const compTeacher = await runCalendarForCourse(7, true, {
        id: 50, name: 'Aula Síncrona', course: { id: 7, fullname: 'Cálculo I' },
        normalisedeventtype: 'course', eventtype: 'course', timestart: 1835458800,
        formattedtime: '14:00', canedit: true,
    });
    assert.equal(compTeacher.canEditEvent(compTeacher.detail()), true);
    online.set(false);
    assert.equal(compTeacher.canEditEvent(compTeacher.detail()), false, 'edição exige conexão online como no Moodle nativo');
    online.set(true);
    await compTeacher.editEvent();
    assert.equal(dismissed.at(-1).exit.type, 'edit');
    assert.equal(dismissed.at(-1).exit.eventId, 50);
    assert.equal(dismissed.at(-1).exit.courseId, 7);

    // Curso B (mesmo usuário como estudante): não pode editar nem criar.
    const compStudent = await runCalendarForCourse(8, false, {
        id: 51, name: 'Prazo da Tarefa', course: { id: 8, fullname: 'Física I' },
        normalisedeventtype: 'course', eventtype: 'due', timestart: 1835458800,
        formattedtime: '23:59', canedit: false,
    });
    const dismissCountBefore = dismissed.length;
    assert.equal(compStudent.canEditEvent(compStudent.detail()), false);
    await compStudent.editEvent();
    assert.equal(dismissed.length, dismissCountBefore, 'estudante não consegue disparar edição');
});

test('F16: IfrnCalendarNavigationService abre editor nativo para edição de evento existente a partir da aba Participantes', async (t) => {
    const model = transpileAndRun(path.join(calendarDir, 'calendar-model.ts'));
    const decorator = () => () => {};
    const stubCore = { Injectable: decorator };
    let currentPath = '/main/home/course/7/participants';
    const navigated = [];
    const routes = new Set();
    const Router = class {};
    const NavigationEnd = class {};
    const visit = (next) => {
        currentPath = next;
        for (const fn of [...routes]) {
            fn(new NavigationEnd());
        }
    };
    const scope = { owner: 'docente', siteId: 'site-a', siteUrl: 'https://academico.ava.ifrn.edu.br', userId: 11, courseId: 7 };
    let modalCalls = 0;

    const { IfrnCalendarNavigationService } = transpileAndRun(path.join(calendarDir, 'calendar-navigation.service.ts'), {
        '@angular/core': {
            ...stubCore,
            inject: (token) => token === Router
                ? { events: { subscribe: (fn) => { routes.add(fn); return { unsubscribe: () => routes.delete(fn) }; } } }
                : {
                    isAvailable: () => true,
                    scope: () => scope,
                    isActive: () => true,
                    plainText: (v = '') => v,
                },
        },
        '@angular/router': { Router, NavigationEnd },
        '@addons/calendar/constants': { ADDON_CALENDAR_PAGE_NAME: 'calendar' },
        '@services/navigator': {
            CoreNavigator: {
                getCurrentPath: () => currentPath,
                getCurrentMainMenuTab: () => 'home',
                navigate: async (target, options) => {
                    navigated.push({ target, options });
                    visit(target);

                    return true;
                },
                navigateToSitePath: async (target, options) => {
                    navigated.push({ target, options });
                    visit(`/main/home/${target}`);

                    return true;
                },
            },
        },
        '@services/overlays/modals': {
            CoreModals: {
                openModal: async (opts) => {
                    modalCalls++;
                    if (modalCalls === 1) {
                        return {
                            modalId: opts.id,
                            exit: {
                                type: 'edit',
                                eventId: 901,
                                courseId: 7,
                                siteId: 'site-a',
                                selection: { year: 2028, month: 2, day: 29, courseId: 7, siteId: 'site-a', view: 'month' },
                            },
                        };
                    }

                    return undefined;
                },
            },
        },
        '@services/overlays/alerts': { CoreAlerts: { showError: async (msg) => { throw new Error(msg); } } },
        '@static/events': { CoreEvents: { LOGOUT: 'logout', SESSION_EXPIRED: 'expired', LOGIN: 'login', SITE_UPDATED: 'site', on: () => ({ off: () => undefined }) } },
        '@singletons': { ModalController: { dismiss: async () => true } },
        './calendar-data.service': { IfrnCalendarDataService: class {} },
        './calendar-model': model,
        './course-calendar.component': { IfrnCourseCalendarComponent: class {} },
    }, {
        window: { addEventListener: () => undefined, removeEventListener: () => undefined },
        document: { addEventListener: () => undefined, removeEventListener: () => undefined },
    });

    const nav = new IfrnCalendarNavigationService();
    t.after(() => nav.ngOnDestroy());
    await nav.open(7, 'Algoritmos');
    assert.equal(navigated.length, 1);
    assert.equal(navigated[0].target, '/main/home/calendar/edit/901');
    assert.deepEqual(JSON.parse(JSON.stringify(navigated[0].options)), { params: { courseId: 7 } });

    // Voltar à aba Participantes reabre o calendário preservando a seleção e forçando refresh.
    visit('/main/home/course/7/participants');
    await tick();
    assert.equal(modalCalls, 2);
});

test('F01: modelo do Painel AVA preserva disciplinas docentes publicadas e ocultas sem filtrar por perfil estudantil', () => {
    const modelSource = fs.readFileSync(path.join(ifrnRoot, 'painel/painel-native-model.ts'), 'utf8');
    const painelHtml = fs.readFileSync(path.join(ifrnRoot, 'painel/painel-native.html'), 'utf8');

    assert.match(modelSource, /visible\s*===\s*false|published/i);
    assert.doesNotMatch(modelSource, /isProfessor|matricula\.length|cargo/i);
    assert.doesNotMatch(painelHtml, /isProfessor/i);
});

test('Segurança e arquitetura: templates Angular compilam sem erros, rotas nativas docentes não são bloqueadas e não há heurística isProfessor', async () => {
    const { parseTemplate } = await import('@angular/compiler');

    for (const rel of [
        'moodle-course/course-header.html',
        'moodle-course/course-grades-report.html',
        'moodle-course/course-breadcrumb.html',
        'academic-calendar/course-calendar.component.html',
    ]) {
        const html = fs.readFileSync(path.join(ifrnRoot, rel), 'utf8');
        assert.equal(parseTemplate(html, rel).errors, null, `template inválido: ${rel}`);
    }

    const breadcrumbHtml = fs.readFileSync(path.join(courseDir, 'course-breadcrumb.html'), 'utf8');
    assert.ok(breadcrumbHtml.includes('[module]="module"'), 'breadcrumb repassa module para o cabeçalho no contexto de atividade');

    // Guard de navegação executa normalmente e não bloqueia nenhuma rota docente nativa.
    const routerToken = {};
    const serviceStub = {
        getCourseRecoveryTarget: () => null,
        isIdentityMismatchPending: () => false,
        blockLandingDuringCourseResume: () => false,
        isNativeCourseHandoffActive: () => false,
        returnToPainelOnCourseExit: () => false,
        isCurrentSiteIfrn: () => true,
        hasAuthenticatedPainel: () => true,
        showNativeCourseHandoff: () => undefined,
        hideNativeCourseHandoff: () => undefined,
        setPendingOpenCourse: () => undefined,
    };
    const { ifrnMainMenuGuard } = transpileAndRun(path.join(ifrnRoot, 'navigation/navigation.guard.ts'), {
        '@angular/core': { inject: (token) => token === routerToken ? { createUrlTree: (p) => p } : serviceStub },
        '@angular/router': { Router: routerToken },
        './suap-entry-state': { readNativeSuapEntry: () => null },
        './navigation-policy': transpileAndRun(path.join(ifrnRoot, 'navigation/navigation-policy.ts')),
    });
    for (const url of [
        '/main/home/course/7/contents',
        '/main/home/course/7/participants',
        '/main/home/course/7/grades',
        '/main/home/course/7/participant-grades',
        '/main/home/course/7/grades-participants',
        '/main/home/course/7/notes',
        '/main/home/mod_assign/7/88',
        '/main/home/mod_forum/7/91',
        '/main/home/forum/search',
        '/main/home/messages',
        '/main/home/notifications',
        '/main/home/calendar/edit/10',
        '/main/home/notes',
    ]) {
        assert.equal(ifrnMainMenuGuard({}, { url }), true, `navigation.guard não deve bloquear ${url}`);
    }

    // SCSS institucional não esconde telas de correção/entregas/discussões/participantes nem download individual de arquivos.
    const scss = fs.readFileSync(path.join(courseDir, 'moodle-course.scss'), 'utf8');
    // O relatório geral substitui somente os dois filhos da aba de notas docente.
    const header = fs.readFileSync(path.join(courseDir, 'course-header.ts'), 'utf8');
    assert.ok(header.includes("tagName === 'page-core-user-participants'"));
    assert.ok(header.includes(String.raw`&& /(?:^|\/)(?:participant-grades|grades-participants)(?:\/|$|\?)/.test(currentUrl)`));
    assert.ok(header.includes("classList.toggle('ifrn-grades-overview-active', mode === 'overview')"));
    assert.ok(header.includes('ref.instance.showParticipants = isTeacherGradesTab;'));
    const report = fs.readFileSync(path.join(courseDir, 'course-grades-report.html'), 'utf8');
    assert.ok(report.includes("showParticipants ? 'Notas da turma'"));
    assert.ok(report.includes("showParticipants ? 'Minhas notas gerais'"));
    const participantRules = scss.replace(
        /^html\.ifrn-course-context page-core-course-index page-core-user-participants\.ifrn-grades-overview-active > ion-content > core-(?:loading|split-view)(?=,| \{)/gm,
        '',
    );
    for (const protectedSelector of [
        'page-addon-mod-assign-submission-list',
        'page-addon-mod-assign-submission-review',
        'page-addon-mod-forum-discussion',
        'page-core-user-participants',
    ]) {
        assert.doesNotMatch(
            participantRules,
            new RegExp(`${protectedSelector}[\\s\\S]{0,120}display\\s*:\\s*none`, 'i'),
            `moodle-course.scss não deve ocultar ${protectedSelector}`,
        );
    }

    // Confirma ausência de heurística local de papel docente nos arquivos alterados.
    for (const rel of [
        'moodle-course/course-header.ts',
        'moodle-course/course-breadcrumb-bar.ts',
        'academic-calendar/calendar-model.ts',
        'academic-calendar/calendar-data.service.ts',
        'academic-calendar/calendar-navigation.service.ts',
        'academic-calendar/course-calendar.component.ts',
    ]) {
        const content = fs.readFileSync(path.join(ifrnRoot, rel), 'utf8');
        assert.doesNotMatch(content, /\bisProfessor\b|roleid\s*===\s*[1-5]|@ts-ignore|@ts-nocheck/, rel);
    }
});

test('F05/F09: ação refresh do modal de resumo nativo invalida cache do módulo no site ativo', async () => {
    const fixture = createHeaderFixture({
        modalResult: { action: 'refresh' },
    });
    const { header, invalidatedModules } = fixture;
    header.courseId = 501;
    header.moduleContext = true;
    header.module = { id: 88, instance: 44, modname: 'assign', name: 'Trabalho Prático 1' };

    await header.openModuleSummary();
    assert.equal(invalidatedModules.length, 1);
    assert.equal(invalidatedModules[0].courseId, 501);
    assert.equal(invalidatedModules[0].mod.id, 88);
    assert.equal(invalidatedModules[0].siteId, 'site-academico');
});

test('F17: logoutActiveAccount desregistra push e limpa contadores antes de CoreSites.logout sem travar se falhar', async () => {
    const events = [];
    let shouldFailPush = false;
    const activeSite = {
        getId: () => 'site-docente-1',
        getURL: () => 'https://academico.ava.ifrn.edu.br',
        isLoggedOut: () => false,
    };
    const { MoodleSiteService } = transpileAndRun(path.join(ifrnRoot, 'services_mobile/moodle-site.service.ts'), {
        '@angular/core': { Injectable: () => (c) => c, inject: () => ({}) },
        '@angular/router': { Router: class {}, NavigationEnd: class {} },
        '@services/sites': {
            CoreSites: {
                getCurrentSite: () => activeSite,
                logout: async (opts) => {
                    events.push(['logout', opts.forceLogout, opts.removeAccount]);
                },
            },
            NO_SITE_ID: 'no-site',
        },
        '@features/siteplugins/services/siteplugins': { CoreSitePlugins: { hasSitePluginsLoaded: false } },
        '@features/pushnotifications/services/pushnotifications': {
            CorePushNotifications: {
                unregisterDeviceOnMoodle: async (site) => {
                    events.push(['unregister', site.getId()]);
                    if (shouldFailPush) {
                        throw new Error('offline');
                    }
                },
                cleanSiteCounters: async (siteId) => {
                    events.push(['cleanCounters', siteId]);
                },
            },
        },
        './ifrn-logout-transition': {
            showLogoutTransition: () => undefined,
            clearLogoutTransition: () => undefined,
        },
    });

    const instance = Object.create(MoodleSiteService.prototype);
    instance.activeLogout = undefined;
    instance.clearAccountSwitchState = () => { events.push(['clearState']); };

    await instance.logoutActiveAccount();
    assert.deepEqual(events.map((e) => e[0]), ['clearState', 'unregister', 'cleanCounters', 'logout']);
    assert.equal(events[1][1], 'site-docente-1');
    assert.equal(events[2][1], 'site-docente-1');
    assert.equal(events[3][1], true);
    assert.equal(events[3][2], false);

    // Mesmo com erro de rede no push unregister, o logout prossegue normalmente.
    events.length = 0;
    shouldFailPush = true;
    await instance.logoutActiveAccount();
    assert.equal(events.at(-1)[0], 'logout');
});

test('F01 Painel AVA: buildNativePainelModel inclui salas de praticas deduplicadas sem expor reutilizaveis (.mbz)', () => {
    const courseTarget = transpileAndRun(path.join(ifrnRoot, 'mobilemoodle/core_mobile/course-target.ts'));
    const filters = transpileAndRun(path.join(ifrnRoot, 'painel/painel-filters.ts'));
    const { buildNativePainelModel } = transpileAndRun(path.join(ifrnRoot, 'painel/painel-native-model.ts'), {
        '../mobilemoodle/core_mobile/course-target': courseTarget,
        './painel-filters': filters,
    });

    const model = buildNativePainelModel({
        diarios: [
            {
                id: 101,
                fullname: 'Redes de Computadores',
                shortname: '20261.1.01401.1M.REDES#9001',
                viewurl: 'https://academico.ava.ifrn.edu.br/course/view.php?id=101',
                ambiente: { id: 1, titulo: 'AVA Acadêmico' },
                visible: 1,
            },
        ],
        praticas: [
            {
                id: 101,
                fullname: 'Redes de Computadores (duplicado)',
                viewurl: 'https://academico.ava.ifrn.edu.br/course/view.php?id=101',
                ambiente: { id: 1, titulo: 'AVA Acadêmico' },
                visible: 1,
            },
            {
                id: 202,
                fullname: 'Orientação de Prática Profissional',
                shortname: '20261.4.01401.1M.20241014040001',
                viewurl: 'https://presencial.ava.ifrn.edu.br/course/view.php?id=202',
                ambiente: { id: 2, titulo: 'AVA Presencial' },
                visible: 0,
            },
        ],
        coordenacoes: [],
        autoinscricoes: [],
        reutilizaveis: [
            {
                id: 999,
                shortname: 'backup-moodle2-course-101.mbz',
                fullname: 'Backup antigo (não é curso)',
                url: 'https://ava.ifrn.edu.br/backup/download/999',
            },
        ],
    }, { nome_exibicao: 'Docente Fictício' }, 'docente_ficticio');

    assert.equal(model.groups.diarios.length, 2, 'prática distinta entra em diários sem duplicar id 101');
    const practice = model.groups.diarios.find((c) => c.id === 202);
    assert.ok(practice, 'sala de prática profissional preservada');
    assert.equal(practice.moodle_site_url, 'https://presencial.ava.ifrn.edu.br');
    assert.equal(practice.publicationStatus, 'unpublished');
    assert.equal(
        model.groups.diarios.some((c) => c.id === 999),
        false,
        'reutilizaveis (ArquivoBackup .mbz) nunca devem ser listados como cursos Moodle',
    );
});

test('F11: cabeçalho monta o seletor somente na aba de notas e preserva a lista nativa', () => {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM(`
        <page-core-course-index>
            <ifrn-course-header></ifrn-course-header>
            <core-tabs-outlet><ion-router-outlet>
                <page-core-grades-course class="ion-page ion-page-hidden"><ion-content></ion-content></page-core-grades-course>
                <page-core-user-participants class="ion-page">
                    <ion-content><core-split-view></core-split-view></ion-content>
                </page-core-user-participants>
            </ion-router-outlet></core-tabs-outlet>
        </page-core-course-index>`);
    const doc = dom.window.document;
    const page = doc.querySelector('page-core-user-participants');
    const list = page.querySelector('core-split-view');
    const views = new Set();
    const { header, state } = createHeaderFixture();
    header.hostRef = { nativeElement: doc.querySelector('ifrn-course-header') };
    header.appRef = { attachView: view => views.add(view), detachView: view => views.delete(view) };
    header.environmentInjector = {};
    header.courseId = 2;
    header.router = { url: '/main/home/course/2/participants' };
    header.syncGradesReportSwitcher();
    assert.equal(views.size, 0);

    header.router.url = '/main/home/course/2/participant-grades';
    state.loggedOut = true;
    header.syncGradesReportSwitcher();
    assert.equal(views.size, 0);
    state.loggedOut = false;
    header.syncGradesReportSwitcher();
    header.syncGradesReportSwitcher();
    assert.equal(views.size, 1);
    assert.equal(doc.querySelectorAll('.ifrn-grades-report-host').length, 1);
    assert.equal(page.querySelector('ion-content').lastElementChild, list);
    const report = header.gradesReportRef.instance;
    assert.equal(report.showParticipants, true);
    assert.equal(report.courseId, 2);
    report.onModeChange('overview');
    assert.ok(page.classList.contains('ifrn-grades-overview-active'));
    report.onModeChange('user');
    assert.equal(page.classList.contains('ifrn-grades-overview-active'), false);

    header.router.url = '/main/home/course/2/participants';
    header.syncGradesReportSwitcher();
    assert.equal(views.size, 0);
    assert.equal(doc.querySelector('.ifrn-grades-report-host'), null);
    assert.equal(page.querySelector('core-split-view'), list);

    page.classList.add('ion-page-hidden');
    doc.querySelector('page-core-grades-course').classList.remove('ion-page-hidden');
    header.router.url = '/main/home/course/2/grades';
    header.syncGradesReportSwitcher();
    assert.equal(header.gradesReportRef.instance.showParticipants, false);
    header.destroyGradesReportSwitcher();
    assert.equal(views.size, 0);
    dom.window.close();
});

test('F11: reserva altura do seletor acima da lista nativa apenas na aba de notas', () => {
    const css = require('sass').compile(path.join(courseDir, 'moodle-course.scss')).css;
    const scope = 'page-core-user-participants:not(.ifrn-grades-overview-active) > ion-content:has(> .ifrn-grades-report-host)';
    const rule = suffix => {
        const anchor = scope + suffix + ' {';
        const start = css.indexOf(anchor);
        assert.notEqual(start, -1);

        return css.slice(start + anchor.length, css.indexOf('}', start));
    };
    assert.match(rule('::part(scroll)'), /flex-direction: column;/);
    assert.match(rule(' > .ifrn-grades-report-host'), /flex: none;/);
    assert.match(rule(' > core-split-view'), /position: relative;/);
    assert.match(rule(' > core-split-view'), /min-height: 0;/);
});

test('F11: atualizar linhas nativas de notas preserva a aba e evita recalcular o cabecalho', async () => {
    const { JSDOM } = require('jsdom');
    const { window } = new JSDOM('<page-core-course-index><ifrn-course-header></ifrn-course-header>' +
        '<core-tabs-outlet><ion-router-outlet><page-core-user-participants class="ion-page">' +
        '<ion-content><core-split-view><ion-list></ion-list></core-split-view></ion-content>' +
        '</page-core-user-participants></ion-router-outlet></core-tabs-outlet></page-core-course-index>');
    const { header } = createHeaderFixture({ MutationObserver: window.MutationObserver });
    const doc = window.document;
    header.hostRef = { nativeElement: doc.querySelector('ifrn-course-header') };
    header.router = { url: '/main/home/course/2/participant-grades' };
    const views = new Set();
    header.appRef = { attachView: view => views.add(view), detachView: view => views.delete(view) };
    header.syncGradesReportSwitcher();
    assert.equal(views.size, 1);
    let syncs = 0;
    header.syncActiveTabScrollTracking = () => syncs++;
    header.setupGradesReportObserver();
    const list = doc.querySelector('ion-list');
    for (let i = 0; i < 20; i++) {
        list.appendChild(doc.createElement('ion-item')).classList.add('loaded');
        await tick();
    }
    assert.equal(syncs, 0);
    doc.querySelector('.ion-page').classList.add('ion-page-hidden');
    await tick();
    assert.equal(syncs, 1);
    header.tabsMutationObserver.disconnect();
    window.close();
});
