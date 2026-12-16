'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const rootDir = path.resolve(__dirname, '../../..');
const courseDir = path.resolve(__dirname, '../moodle-course');
const marketplaceDir = path.resolve(__dirname, '../marketplace-ifrn');

function transpileTs(filePath) {
    return ts.transpileModule(
        fs.readFileSync(filePath, 'utf8'),
        { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText;
}

function loadGradesReportModule(options = {}) {
    let currentSite = options.site ?? {
        getId: () => 'site-acad',
        isLoggedOut: () => false,
    };
    const calls = {
        getCoursesGrades: [],
        getGradesCourseData: [],
        invalidateCoursesGradesData: [],
        getAndOpenCourse: [],
        showError: [],
        markForCheck: 0,
    };

    const mocks = {
        '@angular/common': { CommonModule: class {} },
        '@angular/core': {
            ChangeDetectionStrategy: { OnPush: 0 },
            ChangeDetectorRef: 'ChangeDetectorRef',
            Component: () => (c) => c,
            Input: () => () => undefined,
            inject: (token) => token === 'ChangeDetectorRef'
                ? { markForCheck: () => { calls.markForCheck++; } }
                : null,
        },
        '@features/grades/services/grades': {
            CoreGrades: {
                getCoursesGrades: async (siteId) => {
                    calls.getCoursesGrades.push({ siteId });
                    if (options.getCoursesGrades) {
                        return options.getCoursesGrades(siteId);
                    }
                    return [
                        { courseid: 101, grade: '95,00' },
                        { courseid: 202, grade: '-' },
                    ];
                },
                invalidateCoursesGradesData: async (siteId) => {
                    calls.invalidateCoursesGradesData.push({ siteId });
                },
            },
        },
        '@features/grades/services/grades-helper': {
            CoreGradesHelper: {
                getGradesCourseData: async (grades) => {
                    calls.getGradesCourseData.push({ grades });
                    if (options.getGradesCourseData) {
                        return options.getGradesCourseData(grades);
                    }
                    return grades.map((g) => ({
                        ...g,
                        courseFullName: g.courseid === 101 ? 'Redes de Computadores' : 'Desenvolvimento Web',
                    }));
                },
            },
        },
        '@features/course/services/course-helper': {
            CoreCourseHelper: {
                getAndOpenCourse: async (courseId, params, siteId) => {
                    calls.getAndOpenCourse.push({ courseId, params, siteId });
                },
            },
        },
        '@services/sites': {
            CoreSites: {
                getCurrentSite: () => currentSite,
                getCurrentSiteId: () => currentSite?.getId?.() || '',
            },
        },
        '@services/overlays/alerts': {
            CoreAlerts: {
                showError: async (error, opts) => {
                    calls.showError.push({ error, opts });
                },
            },
        },
        '../services_mobile/ifrn-error-message': {
            formatIfrnErrorMessage: (_e, fallback) => fallback,
        },
    };

    const context = {
        exports: {},
        require: (id) => mocks[id] || {},
        console,
    };

    vm.runInNewContext(transpileTs(path.join(courseDir, 'course-grades-report.ts')), context);

    return {
        ...context.exports,
        calls,
        setSite: (nextSite) => { currentSite = nextSite; },
    };
}

function loadCourseHeaderForScrollTest(collapsibleDirective) {
    const pageClasses = new Set();
    const cssProps = new Map();
    const scrollListeners = [];
    const headerEl = { tagName: 'ION-HEADER', offsetHeight: 150 };
    const bannerEl = { tagName: 'DIV', offsetHeight: 100, style: { transform: '' } };
    const tabsBarEl = { tagName: 'ION-TAB-BAR', offsetHeight: 48, hidden: false, style: { transform: '' } };
    const scrollEl = {
        scrollTop: 0,
        addEventListener: (name, fn, opts) => scrollListeners.push({ name, fn, opts }),
        removeEventListener: (name, fn) => {
            const idx = scrollListeners.findIndex((item) => item.name === name && item.fn === fn);
            if (idx >= 0) {
                scrollListeners.splice(idx, 1);
            }
        },
    };
    const splitMenuContentEl = {
        tagName: 'ION-CONTENT',
        getScrollElement: async () => scrollEl,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    };
    const activeTabPage = {
        tagName: 'PAGE-CORE-USER-PARTICIPANTS',
        classList: {
            add: () => undefined,
            remove: () => undefined,
            contains: () => false,
        },
        querySelector: (selector) => {
            if (selector === 'core-split-view > ion-content.menu') {
                return splitMenuContentEl;
            }
            return null;
        },
    };
    const pageEl = {
        tagName: 'PAGE-CORE-COURSE-INDEX',
        style: {
            setProperty: (key, value) => cssProps.set(key, value),
        },
        classList: {
            add: (...cls) => cls.forEach((c) => pageClasses.add(c)),
            remove: (...cls) => cls.forEach((c) => pageClasses.delete(c)),
            toggle: (cls, force) => {
                const next = force === undefined ? !pageClasses.has(cls) : !!force;
                if (next) {
                    pageClasses.add(cls);
                } else {
                    pageClasses.delete(cls);
                }
                return next;
            },
            contains: (cls) => pageClasses.has(cls),
        },
        querySelector: (selector) => {
            if (selector === ':scope > ion-header') {
                return headerEl;
            }
            if (selector === ':scope > .core-course-header') {
                return bannerEl;
            }
            if (selector === '.core-tabs-bar') {
                return tabsBarEl;
            }
            if (selector === 'core-tabs-outlet ion-router-outlet > .ion-page:not(.ion-page-hidden)') {
                return activeTabPage;
            }
            return null;
        },
        querySelectorAll: () => [],
    };
    const hostEl = {
        closest: (selector) => {
            if (selector === '.ion-page' || selector === 'page-core-course-index') {
                return pageEl;
            }
            if (selector === 'ion-header') {
                return headerEl;
            }
            return null;
        },
    };

    const ElementRefToken = class ElementRef {};
    const RouterToken = class Router {};
    const ApplicationRefToken = class ApplicationRef {};
    const EnvironmentInjectorToken = class EnvironmentInjector {};

    const mocks = {
        '@angular/core': {
            Component: () => (c) => c,
            Input: () => () => undefined,
            Output: () => () => undefined,
            EventEmitter: class { emit() {} },
            ElementRef: ElementRefToken,
            ChangeDetectorRef: Symbol('ChangeDetectorRef'),
            ApplicationRef: ApplicationRefToken,
            EnvironmentInjector: EnvironmentInjectorToken,
            createComponent: () => { throw new Error('not used in scroll test'); },
            inject: (token) => {
                if (token === ElementRefToken) {
                    return { nativeElement: hostEl };
                }
                if (token === RouterToken || token === ApplicationRefToken || token === EnvironmentInjectorToken) {
                    return null;
                }
                return {};
            },
        },
        '@angular/router': {
            NavigationEnd: class {},
            Router: RouterToken,
        },
        'rxjs': { Subscription: class {} },
        '@ionic/core': { createAnimation: () => ({}) },
        '@/core/shared.module': { CoreSharedModule: class {} },
        '@/core/constants': { ContextLevel: { COURSE: 'course' } },
        '@directives/collapsible-header': { CoreCollapsibleHeaderDirective: 'CoreCollapsibleHeaderDirective' },
        '@static/directives-registry': {
            CoreDirectivesRegistry: {
                resolve: (el, cls) => (el === headerEl && cls === 'CoreCollapsibleHeaderDirective')
                    ? collapsibleDirective
                    : null,
            },
        },
        '@services/sites': {
            CoreSites: {
                getCurrentSite: () => ({
                    getId: () => 'site-acad',
                    getURL: () => 'https://academico.ava.ifrn.edu.br',
                    getInfo: () => ({ fullname: 'Estudante Teste' }),
                    isLoggedOut: () => false,
                    isFeatureDisabled: () => false,
                }),
                getCurrentSiteId: () => 'site-acad',
            },
        },
        '@services/navigator': { CoreNavigator: { getCurrentPath: () => '/main/home/course/101/contents' } },
        '@services/overlays/alerts': { CoreAlerts: { showError: async () => undefined } },
        '@services/overlays/modals': { CoreModals: { openSideModal: async () => undefined } },
        '@features/block/services/block-helper': { CoreBlockHelper: {} },
        '@features/block/services/block-delegate': { CoreBlockDelegate: {} },
        '@addons/messages/services/messages': { AddonMessages: {} },
        '@addons/messages/constants': {},
        '@addons/notifications/constants': {},
        '@addons/badges/constants': {},
        '../academic-calendar/calendar-navigation.service': { IfrnCalendarNavigationService: class {} },
        '../services_mobile/moodle-site.service': { MoodleSiteService: class {} },
        '../services_mobile/suap-profile-browser.service': { SuapProfileBrowserService: class {} },
        '../services_mobile/painel-help-links': { getPainelHelpLink: () => null, PAINEL_HELP_LINKS: {} },
        '../mobilemoodle/core_mobile/oauth-profile': { readOAuthProfile: () => null },
        '../services_mobile/ifrn-error-message': { formatIfrnErrorMessage: (_e, fb) => fb },
        '../services_mobile/ifrn-language': {
            getIfrnCurrentLanguage: () => 'pt-br',
            IFRN_SUPPORTED_LANGUAGES: [{ code: 'pt-br', label: 'Português (Brasil)' }],
            setIfrnUserLanguage: async () => undefined,
        },
        './course-accessibility': { IfrnCourseAccessibilityService: class {} },
        './course-breadcrumb-bar': { IfrnCourseBreadcrumbBarComponent: class {} },
        './course-grades-report': { IfrnCourseGradesReportComponent: class {} },
    };

    const context = {
        exports: {},
        require: (id) => mocks[id] || {},
        URL,
        window: {
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
            requestAnimationFrame: () => 1,
            cancelAnimationFrame: () => undefined,
        },
        console,
    };

    vm.runInNewContext(transpileTs(path.join(courseDir, 'course-header.ts')), context);

    return {
        IfrnCourseHeaderComponent: context.exports.IfrnCourseHeaderComponent,
        computeCourseSubheadersScrollState: context.exports.computeCourseSubheadersScrollState,
        pageClasses,
        cssProps,
        bannerEl,
        tabsBarEl,
        scrollEl,
        scrollListeners,
    };
}

test('Item 1: IfrnCourseHeaderComponent ancora banner+abas no topo via GPU 1:1 sem reaparecer no meio da rolagem', async () => {
    const enabledCalls = [];
    const {
        IfrnCourseHeaderComponent,
        computeCourseSubheadersScrollState,
        pageClasses,
        cssProps,
        bannerEl,
        tabsBarEl,
        scrollEl,
        scrollListeners,
    } = loadCourseHeaderForScrollTest({
        setEnabled: async (value) => { enabledCalls.push(value); },
    });

    const header = new IfrnCourseHeaderComponent({ init() {}, isEnabled: () => false });
    header.courseId = 101;
    header.ngAfterViewInit();
    await Promise.resolve();

    assert.deepEqual(enabledCalls, [false]);
    assert.equal(pageClasses.has('ifrn-course-scroll-stable'), true);
    assert.equal(pageClasses.has('ifrn-course-subheaders-scroll-linked'), true);
    assert.equal(cssProps.get('--ifrn-course-appbar-height'), '150px');
    assert.equal(cssProps.get('--ifrn-course-banner-height'), '100px');
    assert.equal(cssProps.get('--ifrn-course-subheaders-height'), '148px');

    // Listener nativo passivo anexado diretamente ao scrollEl (incluindo Participantes com core-split-view)
    assert.equal(scrollListeners.length, 1);
    assert.equal(scrollListeners[0].name, 'scroll');
    assert.equal(scrollListeners[0].opts?.passive, true);

    // Estado puro: topo (0) e overscroll negativo iOS (-24) mantêm offset 0 e visível
    const atTop = computeCourseSubheadersScrollState({ scrollTop: 0, subheadersHeight: 148 });
    assert.equal(atTop.offset, 0);
    assert.equal(atTop.hidden, false);

    const overscroll = computeCourseSubheadersScrollState({ scrollTop: -24, subheadersHeight: 148 });
    assert.equal(overscroll.offset, 0);
    assert.equal(overscroll.hidden, false);

    // Rolar parcialmente acompanha 1:1 sem ocultar abruptamente
    const partial = computeCourseSubheadersScrollState({ scrollTop: 60, subheadersHeight: 148 });
    assert.equal(partial.offset, 60);
    assert.equal(partial.hidden, false);

    // Rolar além da altura do banner+abas (148px) oculta fora da tela
    const deep = computeCourseSubheadersScrollState({ scrollTop: 600, subheadersHeight: 148 });
    assert.equal(deep.offset, 148);
    assert.equal(deep.hidden, true);

    // Rolar para cima no meio da página (600 -> 260) NÃO reexibe banner+abas
    const scrollingUpMidPage = computeCourseSubheadersScrollState({ scrollTop: 260, subheadersHeight: 148 });
    assert.equal(scrollingUpMidPage.offset, 148);
    assert.equal(scrollingUpMidPage.hidden, true);

    // Integração DOM: rolar para 60px desliza 1:1 via translate3d
    scrollEl.scrollTop = 60;
    scrollListeners[0].fn();
    assert.equal(bannerEl.style.transform, 'translate3d(0, -60px, 0)');
    assert.equal(tabsBarEl.style.transform, 'translate3d(0, -60px, 0)');
    assert.equal(pageClasses.has('ifrn-course-subheaders-hidden'), false);

    // Rolar para 500px oculta fora da tela
    scrollEl.scrollTop = 500;
    scrollListeners[0].fn();
    assert.equal(bannerEl.style.transform, 'translate3d(0, -148px, 0)');
    assert.equal(tabsBarEl.style.transform, 'translate3d(0, -148px, 0)');
    assert.equal(pageClasses.has('ifrn-course-subheaders-hidden'), true);

    // Rolar para cima no meio da página (500 -> 220) mantém oculto e sem reescrever transform
    scrollEl.scrollTop = 220;
    scrollListeners[0].fn();
    assert.equal(bannerEl.style.transform, 'translate3d(0, -148px, 0)');
    assert.equal(tabsBarEl.style.transform, 'translate3d(0, -148px, 0)');
    assert.equal(pageClasses.has('ifrn-course-subheaders-hidden'), true);

    // Só volta a aparecer quando a rolagem retorna ao topo (220 -> 0)
    scrollEl.scrollTop = 0;
    scrollListeners[0].fn();
    assert.equal(bannerEl.style.transform, 'translate3d(0, 0, 0)');
    assert.equal(tabsBarEl.style.transform, 'translate3d(0, 0, 0)');
    assert.equal(pageClasses.has('ifrn-course-subheaders-hidden'), false);

    header.ngOnDestroy();
    assert.equal(scrollListeners.length, 0);

    const courseCss = require('sass').compile(path.join(courseDir, 'moodle-course.scss')).css;
    assert.match(courseCss, /page-core-course-index\.ifrn-course-scroll-stable[\s\S]*?\.collapsible-header-floating-title[\s\S]*?display:\s*none !important/);
    assert.match(courseCss, /page-core-course-index\.ifrn-course-scroll-stable[\s\S]*?\.collapsible-header-expanded[\s\S]*?height:\s*auto !important/);
    assert.match(courseCss, /page-core-course-index\.ifrn-course-scroll-stable\.ifrn-course-subheaders-scroll-linked\s*>\s*\.core-course-header[\s\S]*?will-change:\s*transform/);
    assert.match(courseCss, /page-core-course-index\.ifrn-course-scroll-stable\.ifrn-course-subheaders-scroll-linked\.ifrn-course-subheaders-hidden[\s\S]*?visibility:\s*hidden/);
    assert.doesNotMatch(courseCss, /page-core-course-index\.ifrn-course-scroll-stable\.ifrn-course-subheaders-hidden\s*>\s*\.core-course-header[\s\S]*?max-height:\s*0/);
});

test('Item 2: tela principal de login usa foto do Campus EaD com eyebrow escuro e layout limpo', () => {
    const tsSource = fs.readFileSync(path.join(marketplaceDir, 'marketplace-ifrn.ts'), 'utf8');
    const html = fs.readFileSync(path.join(marketplaceDir, 'marketplace-ifrn.html'), 'utf8');
    const css = require('sass').compile(path.join(marketplaceDir, 'marketplace-ifrn.scss')).css;

    assert.match(tsSource, /marketplace-campus-ead\.png/);
    assert.match(css, /--welcome-eyebrow:\s*#333333/);
    assert.match(css, /\.welcome__eyebrow[\s\S]*?color:\s*var\(--welcome-eyebrow\)/);
    assert.match(css, /\.welcome__hero img[\s\S]*?object-position:\s*center 35%/);
    assert.doesNotMatch(html, /<\/ion-icon>/, 'tags ion-icon devem ser self-closing para evitar erro de lint');
});

test('Item 3: seletor de Notas alterna Relatório do usuário e Relatório geral usando serviços nativos com isolamento de site', async () => {
    const modes = [];
    const { IfrnCourseGradesReportComponent, normalizeOverviewGradeRows, calls, setSite } = loadGradesReportModule();

    // Normalização deduplica e preenche nota vazia com '-'
    const normalized = normalizeOverviewGradeRows([
        { courseid: 10, courseFullName: 'Algoritmos', grade: '92' },
        { courseid: 10, courseFullName: 'Duplicada', grade: '10' },
        { courseid: 20, courseFullName: '', grade: '' },
        { courseid: 0, courseFullName: 'Inválida', grade: '100' },
    ]);
    assert.deepEqual(JSON.parse(JSON.stringify(normalized)), [
        { courseId: 10, courseName: 'Algoritmos', grade: '92' },
        { courseId: 20, courseName: 'Disciplina 20', grade: '-' },
    ]);

    const cmp = new IfrnCourseGradesReportComponent();
    cmp.courseId = 101;
    cmp.onModeChange = (mode) => modes.push(mode);

    assert.equal(cmp.selectedMode, 'user');
    cmp.onReportSelect({ target: { value: 'overview' } });
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(cmp.selectedMode, 'overview');
    assert.equal(calls.getCoursesGrades.length, 1);
    assert.equal(calls.getCoursesGrades[0].siteId, 'site-acad');
    assert.equal(cmp.overviewRows.length, 2);
    assert.equal(cmp.overviewRows[0].courseName, 'Redes de Computadores');

    // Clicar no curso atual volta para Relatório do usuário sem reabrir o curso
    await cmp.openOverviewCourse(cmp.overviewRows[0]);
    assert.equal(cmp.selectedMode, 'user');
    assert.equal(calls.getAndOpenCourse.length, 0);

    // Clicar em outro curso usa CoreCourseHelper.getAndOpenCourse com selectedTab: 'grades'
    await cmp.openOverviewCourse(cmp.overviewRows[1]);
    assert.equal(calls.getAndOpenCourse.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(calls.getAndOpenCourse[0])), {
        courseId: 202,
        params: { selectedTab: 'grades' },
        siteId: 'site-acad',
    });

    // Troca de site descarta resposta obsoleta
    let resolveSlow;
    const slow = loadGradesReportModule({
        getCoursesGrades: () => new Promise((resolve) => { resolveSlow = resolve; }),
    });
    const slowCmp = new slow.IfrnCourseGradesReportComponent();
    const loadingPromise = slowCmp.loadOverviewGrades();
    slow.setSite({ getId: () => 'site-presencial', isLoggedOut: () => false });
    resolveSlow([{ courseid: 999, grade: '50' }]);
    await loadingPromise;
    assert.deepEqual(JSON.parse(JSON.stringify(slowCmp.overviewRows)), []);

    // Destroy restaura modo 'user'
    cmp.setMode('overview');
    cmp.ngOnDestroy();
    assert.equal(modes[modes.length - 1], 'user');

    // CSS exibe coluna Peso no mobile e oculta tabela nativa quando Relatório geral está ativo
    const courseCss = require('sass').compile(path.join(courseDir, 'moodle-course.scss')).css;
    const gradesCss = require('sass').compile(path.join(courseDir, 'course-grades-report.scss')).css;
    assert.match(courseCss, /ifrn-grades-overview-active > ion-content > core-loading/);
    assert.match(courseCss, /thead th#weight\.ion-hide-md-down/);
    assert.match(courseCss, /tbody td\.core-grades-table-weight\.ion-hide-md-down/);
    assert.match(gradesCss, /\.ifrn-grades-report__table/);
});

test('Item 4: workflow GitHub Actions Testing executa checagens IFRN reais sem bloqueio por langindex upstream', () => {
    const workflow = fs.readFileSync(path.join(rootDir, '.github/workflows/testing.yml'), 'utf8');

    assert.match(workflow, /ngc -p tsconfig\.app\.json --noEmit/);
    assert.match(workflow, /course-grades-report\.test\.cjs/);
    assert.doesNotMatch(workflow, /Check langindex/, 'check langindex upstream quebrava pushes devido às 35 chaves ifrn.login.*');
});
