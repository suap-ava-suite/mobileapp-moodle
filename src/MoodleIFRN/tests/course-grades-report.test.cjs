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
    const headerEl = { tagName: 'ION-HEADER' };
    const pageEl = {
        tagName: 'PAGE-CORE-COURSE-INDEX',
        classList: {
            add: (cls) => pageClasses.add(cls),
            remove: (cls) => pageClasses.delete(cls),
            contains: (cls) => pageClasses.has(cls),
        },
        querySelector: (selector) => selector === ':scope > ion-header' ? headerEl : null,
    };
    const hostEl = {
        closest: (selector) => selector === '.ion-page' ? pageEl : (selector === 'ion-header' ? headerEl : null),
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
        computeNextCourseSubheadersState: context.exports.computeNextCourseSubheadersState,
        pageClasses,
    };
}

test('Item 1: IfrnCourseHeaderComponent desativa snap automático e recolhe apenas banner+abas ao rolar mantendo cabeçalho+breadcrumb fixos', () => {
    const enabledCalls = [];
    const {
        IfrnCourseHeaderComponent,
        computeNextCourseSubheadersState,
        pageClasses,
    } = loadCourseHeaderForScrollTest({
        setEnabled: async (value) => { enabledCalls.push(value); },
    });

    const header = new IfrnCourseHeaderComponent({ init() {} });
    header.courseId = 101;
    header.ngAfterViewInit();

    assert.deepEqual(enabledCalls, [false]);
    assert.equal(pageClasses.has('ifrn-course-scroll-stable'), true);

    // Pequeno movimento perto do topo não recolhe nem dispara puxão
    let state = { hidden: false, lastScrollTop: 0, accumulatedDelta: 0, lockUntil: 0 };
    let res = computeNextCourseSubheadersState(state, { scrollTop: 32, maxScrollTop: 600, collapsibleHeight: 148, now: 100 });
    assert.equal(res.nextState.hidden, false);
    assert.equal(res.changed, false);
    state = res.nextState;

    // Página curta (sem espaço suficiente para rolar) não recolhe para evitar oscilação
    res = computeNextCourseSubheadersState(state, { scrollTop: 90, maxScrollTop: 120, collapsibleHeight: 148, now: 200 });
    assert.equal(res.nextState.hidden, false);

    // Rolar para baixo além do limiar em página longa oculta banner + abas
    res = computeNextCourseSubheadersState(state, { scrollTop: 92, maxScrollTop: 600, collapsibleHeight: 148, now: 300 });
    assert.equal(res.nextState.hidden, true);
    assert.equal(res.changed, true);
    state = res.nextState;

    // Durante a janela de transição (260ms), clamps de layout são ignorados
    res = computeNextCourseSubheadersState(state, { scrollTop: 40, maxScrollTop: 450, collapsibleHeight: 148, now: 400 });
    assert.equal(res.nextState.hidden, true);
    assert.equal(res.changed, false);
    state = res.nextState;

    // Rolar para cima após a transição restaura banner + abas
    res = computeNextCourseSubheadersState(state, { scrollTop: 15, maxScrollTop: 450, collapsibleHeight: 148, now: 700 });
    assert.equal(res.nextState.hidden, false);
    assert.equal(res.changed, true);

    const courseCss = require('sass').compile(path.join(courseDir, 'moodle-course.scss')).css;
    assert.match(courseCss, /page-core-course-index\.ifrn-course-scroll-stable[\s\S]*?\.collapsible-header-floating-title[\s\S]*?display:\s*none !important/);
    assert.match(courseCss, /page-core-course-index\.ifrn-course-scroll-stable[\s\S]*?\.collapsible-header-expanded[\s\S]*?height:\s*auto !important/);
    assert.match(courseCss, /page-core-course-index\.ifrn-course-scroll-stable\.ifrn-course-subheaders-hidden\s*>\s*\.core-course-header[\s\S]*?max-height:\s*0/);
    assert.match(courseCss, /page-core-course-index\.ifrn-course-scroll-stable\.ifrn-course-subheaders-hidden\s+\.core-tabs-bar[\s\S]*?height:\s*0/);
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
