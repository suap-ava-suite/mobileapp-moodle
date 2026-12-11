'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');
const {
    patchModuleBreadcrumbTemplate,
    patchModuleBreadcrumbComponent,
} = require('../moodle-course/patch-course-menu.cjs');

const courseDir = path.resolve(__dirname, '../moodle-course');

test('breadcrumb DSGOV replica a camada Figma breadcamps (17318:2597) e integra no curso e nas atividades', () => {
    const html = fs.readFileSync(path.join(courseDir, 'course-breadcrumb-bar.html'), 'utf8');
    const scss = fs.readFileSync(path.join(courseDir, 'course-breadcrumb-bar.scss'), 'utf8');
    const css = require('sass').compile(path.join(courseDir, 'course-breadcrumb-bar.scss')).css;
    const wrapperHtml = fs.readFileSync(path.join(courseDir, 'course-breadcrumb.html'), 'utf8');
    const courseCss = require('sass').compile(path.join(courseDir, 'moodle-course.scss')).css;
    const headerHtml = fs.readFileSync(path.join(courseDir, 'course-header.html'), 'utf8');
    const moduleInfoHtml = fs.readFileSync(
        path.resolve(__dirname, '../../core/features/course/components/module-info/core-course-module-info.html'),
        'utf8',
    );

    // Visual Figma breadcamps (17318:2597): casinha azul FA5 (20px), borda #cccccc, fundo branco, Rawline 14px, separador /
    assert.ok(html.includes('name="fas-house-chimney"'), 'ícone casinha azul presente');
    assert.ok(html.includes("t('ifrn.course.backToPanel')"), 'botão Home tem nome acessível localizado');
    assert.ok(html.includes('class="ifrn-breadcrumb__sep"'), 'separador / presente');
    assert.ok(html.includes('aria-current="page"'), 'item atual acessível');
    assert.match(scss, /--ifrn-breadcrumb-bg:\s*#ffffff/i);
    assert.match(scss, /--ifrn-breadcrumb-border:\s*#cccccc/i);
    assert.match(scss, /--ifrn-breadcrumb-primary:.*#1351b4/i);
    assert.match(scss, /width:\s*44px;\s*height:\s*44px;/);
    assert.match(scss, /font-size:\s*20px;/);
    assert.match(scss, /font-size:\s*14px;/);
    assert.match(css, /\.ifrn-breadcrumb\s*\{/);
    assert.match(css, /\.ifrn-breadcrumb__current\[aria-current=?"?page"?\][\s\S]*?border-inline-start:\s*0\s*!important/);
    assert.match(css, /\.ifrn-breadcrumb__current\[aria-current=?"?page"?\][\s\S]*?color:\s*var\(--ifrn-breadcrumb-current\)/);
    assert.match(css, /\.ifrn-breadcrumb__link\s*\{[\s\S]*?color:\s*var\(--ifrn-breadcrumb-primary\)[\s\S]*?text-decoration:\s*none/);
    assert.match(css, /\.ifrn-breadcrumb__link,\s*\.ifrn-breadcrumb__current\s*\{[\s\S]*?text-overflow:\s*ellipsis[\s\S]*?white-space:\s*nowrap/);
    assert.match(css, /@media \(hover: hover\) and \(pointer: fine\)/);
    assert.match(css, /\.ion-palette-dark/);
    assert.match(css, /color_mode_high_contrast/);

    // Integrado no cabeçalho do curso e no cabeçalho comum das atividades (com cabeçalho DSGOV condicional fora das provas)
    assert.ok(headerHtml.includes('<ifrn-course-breadcrumb-bar [courseId]="courseId" [courseTitle]="courseTitle" [language]="currentLanguage" mode="course" />'));
    assert.ok(wrapperHtml.includes('<ifrn-course-header [courseId]="effectiveCourseId" [courseTitle]="courseTitle"'));
    assert.ok(wrapperHtml.includes('[showBreadcrumb]="false" [moduleContext]="true"'));
    assert.ok(wrapperHtml.includes('<ifrn-course-breadcrumb-bar [courseId]="courseId" [courseTitle]="courseTitle" [module]="module" [mode]="mode" />'));
    assert.ok(moduleInfoHtml.includes('<ifrn-course-breadcrumb [courseId]="courseId" [module]="module" mode="module" />'));
    assert.match(
        courseCss,
        /\.ion-page:not\(page-core-course-index\):not\(page-addon-mod-quiz-index\):not\(page-addon-mod-quiz-player\):not\(page-addon-mod-quiz-review\):has\(core-course-module-info ifrn-course-header\[data-header-ready=["']?true["']?\]\[data-module-context=["']?true["']?\]\)/,
    );
});

test('IfrnCourseBreadcrumbComponent resolve trilha de curso, abas, seções, subseções e atividades com links reais', async () => {
    let currentSite = {
        getId: () => 'site-ifrn',
        getURL: () => 'https://presencial.ava.ifrn.edu.br',
        isLoggedOut: () => false,
    };
    let currentPath = '/main/home/course/42/grades';
    let panelReturns = 0;
    let backCalls = 0;
    const triggeredEvents = [];
    const openedCourses = [];
    const listeners = new Map();
    const routerListeners = new Set();
    let selectedTabLabel = null;
    const router = {
        events: {
            subscribe: (listener) => {
                routerListeners.add(listener);
                return { unsubscribe: () => routerListeners.delete(listener) };
            },
        },
    };

    const sectionsFixture = [
        {
            id: 100,
            name: 'Início',
            contents: [
                {
                    id: 101,
                    name: 'Diretrizes Gerais',
                    component: 'mod_subsection',
                    contents: [
                        { id: 72091, name: 'Comunicação', modname: 'h5pactivity', section: 101 },
                    ],
                },
            ],
        },
        {
            id: 200,
            name: 'Unidade 1',
            modules: [
                { id: 888, name: 'Fórum de Dúvidas', modname: 'forum', section: 200 },
            ],
        },
    ];

    const moodleSiteMock = {
        returnToPainelOnCourseExit: () => {
            panelReturns++;
            return true;
        },
        redirectToPainelAva: () => {
            panelReturns++;
        },
    };

    const mocks = {
        '@angular/core': {
            Component: () => (c) => c,
            Input: () => () => undefined,
            inject: (token) => token === 'MoodleSiteService' ? moodleSiteMock : token === 'Router' ? router : null,
        },
        '@angular/router': {
            NavigationEnd: class {
                constructor(url) {
                    this.url = url;
                    this.urlAfterRedirects = url;
                }
            },
            Router: 'Router',
        },
        '@/core/shared.module': { CoreSharedModule: class {} },
        '@services/sites': {
            CoreSites: {
                getCurrentSite: () => currentSite,
                getCurrentSiteId: () => currentSite?.getId() || '',
            },
        },
        '@services/navigator': {
            CoreNavigator: {
                getCurrentPath: () => currentPath,
                back: async () => {
                    backCalls++;
                },
            },
        },
        '@features/courses/services/courses': {
            CoreCourses: {
                getUserCourse: async (id) => ({
                    id,
                    shortname: '20252.1.01404.1M.TEC.0012#72091',
                    fullname: 'Projeto Integrador I',
                }),
            },
        },
        '@features/course/services/course': {
            CoreCourse: {
                getSections: async () => sectionsFixture,
            },
            sectionContentIsModule: (entry) => !!entry && !('contents' in entry) && !('modules' in entry),
        },
        '@features/course/services/course-helper': {
            CoreCourseHelper: {
                getCourse: async (id) => ({
                    course: { id, shortname: '20252.1.01404.1M.TEC.0012#72091', fullname: 'Projeto Integrador I' },
                }),
                openCourse: async (course, opts) => {
                    openedCourses.push({ course, opts });
                },
            },
        },
        '@features/course/constants': {
            CORE_COURSE_ALL_SECTIONS_ID: -2,
            CORE_COURSE_SELECT_TAB: 'core_course_select_tab',
        },
        '@static/events': {
            CoreEvents: {
                LOGOUT: 'logout',
                on: (name, cb) => {
                    listeners.set(name, cb);
                    return { off: () => listeners.delete(name) };
                },
                trigger: (name, data) => {
                    triggeredEvents.push({ name, data });
                },
            },
        },
        '../services_mobile/moodle-site.service': { MoodleSiteService: 'MoodleSiteService' },
        './course-site-url': { getIfrnSiteHostname: site => site ? new URL(site.getURL()).hostname.toLowerCase() : undefined },
        '../services_mobile/ifrn-language': {
            getIfrnCurrentLanguage: () => 'pt-br',
            translateIfrnUi: (key, language) => ({
                'ifrn.course.tab.grades': language === 'en' ? 'Grades' : 'Notas',
                'ifrn.course.tab.participants': language === 'en' ? 'Participants' : 'Participantes',
            })[key] || key,
        },
    };

    const tsSource = fs.readFileSync(path.join(courseDir, 'course-breadcrumb-bar.ts'), 'utf8');
    const js = ts.transpileModule(tsSource, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            experimentalDecorators: true,
        },
    }).outputText;

    const moduleObj = { exports: {} };
    let courseInStack = true;
    vm.runInNewContext(js, {
        module: moduleObj,
        exports: moduleObj.exports,
        require: (id) => {
            if (!(id in mocks)) {
                throw new Error(`Mock ausente para ${id}`);
            }
            return mocks[id];
        },
        URL,
        document: {
            querySelector: (sel) => {
                if (sel.includes('core-tabs-outlet') && selectedTabLabel) {
                    return { textContent: selectedTabLabel };
                }
                if (courseInStack && sel.includes('page-core-course-index')) {
                    return {};
                }

                return null;
            },
        },
    });

    const { IfrnCourseBreadcrumbBarComponent: IfrnCourseBreadcrumbComponent, clearIfrnBreadcrumbCache } = moduleObj.exports;
    clearIfrnBreadcrumbCache();

    // 1. Modo curso na aba Notas → mostra shortname + Notas; clicar no shortname volta para Conteúdos (-2)
    const courseCrumb = new IfrnCourseBreadcrumbComponent();
    courseCrumb.courseId = 42;
    courseCrumb.mode = 'course';
    courseCrumb.ngOnInit();
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(courseCrumb.visible, true);
    assert.deepEqual(
        JSON.parse(JSON.stringify(courseCrumb.items.map((item) => [item.label, item.kind, item.current]))),
        [
            ['20252.1.01404.1M.TEC.0012#72091', 'course', false],
            ['Notas', 'tab', true],
        ],
    );

    courseCrumb.language = 'en';
    courseCrumb.ngOnChanges({ language: {} });
    assert.equal(courseCrumb.items.at(-1).label, 'Grades', 'troca de idioma atualiza o breadcrumb sem buscar o curso de novo');
    courseCrumb.language = 'pt-br';
    courseCrumb.ngOnChanges({ language: {} });
    assert.equal(courseCrumb.items.at(-1).label, 'Notas');

    selectedTabLabel = 'Grades';
    for (const listener of routerListeners) {
        listener(new mocks['@angular/router'].NavigationEnd('/main/home/course/42/grades'));
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(courseCrumb.items.at(-1).label, 'Notas', 'conteúdo do curso não substitui a preferência do rótulo de navegação');

    await courseCrumb.onItemClick(courseCrumb.items[0]);
    assert.equal(triggeredEvents.at(-1).name, 'core_course_select_tab');
    assert.deepEqual(JSON.parse(JSON.stringify(triggeredEvents.at(-1).data)), { selectedTab: '', pageParams: { sectionId: -2 } });

    await courseCrumb.goHome();
    assert.equal(panelReturns, 1, 'casinha azul volta ao Painel AVA');
    courseCrumb.ngOnDestroy();

    // 2. Modo atividade (H5P dentro de subseção delegada) → shortname / Início / Diretrizes Gerais / Comunicação
    currentPath = '/main/home/mod_h5pactivity/42/72091';
    const moduleCrumb = new IfrnCourseBreadcrumbComponent();
    moduleCrumb.courseId = 42;
    moduleCrumb.mode = 'module';
    moduleCrumb.module = { id: 72091, name: 'Comunicação', modname: 'h5pactivity', section: 101, course: 42 };
    moduleCrumb.ngOnInit();
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.deepEqual(
        JSON.parse(JSON.stringify(moduleCrumb.items.map((item) => [item.label, item.kind, item.current]))),
        [
            ['20252.1.01404.1M.TEC.0012#72091', 'course', false],
            ['Início', 'section', false],
            ['Diretrizes Gerais', 'section', false],
            ['Comunicação', 'module', true],
        ],
    );

    // Clicar em Diretrizes Gerais com o curso na pilha: volta e foca a seção 101
    await moduleCrumb.onItemClick(moduleCrumb.items[2]);
    assert.equal(backCalls, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(triggeredEvents.at(-1).data)), { selectedTab: '', pageParams: { sectionId: 101 } });

    // Clicar no shortname sem o curso na pilha (ex.: veio de notificação/calendário): abre o curso na raiz preservando siteId
    courseInStack = false;
    await moduleCrumb.onItemClick(moduleCrumb.items[0]);
    assert.deepEqual(
        JSON.parse(JSON.stringify(openedCourses.at(-1))),
        { course: { id: 42 }, opts: { siteId: 'site-ifrn', params: { sectionId: -2 } } },
    );

    // Componentes de cursos em cache devem ignorar navegações pertencentes a outras disciplinas.
    const cachedCourseBreadcrumbs = [42, 43, 44].map((id) => {
        const component = new IfrnCourseBreadcrumbComponent();
        component.courseId = id;
        component.mode = 'course';
        const originalRefreshTrail = component.refreshTrail.bind(component);
        let refreshes = 0;
        component.refreshTrail = () => {
            refreshes++;
            return originalRefreshTrail();
        };
        component.ngOnInit();

        return { component, get refreshes() { return refreshes; } };
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    cachedCourseBreadcrumbs.forEach((breadcrumb) => assert.equal(breadcrumb.refreshes, 1));
    currentPath = '/main/home/course/42/participants';
    for (const listener of routerListeners) {
        listener(new mocks['@angular/router'].NavigationEnd(currentPath));
    }
    assert.deepEqual(
        cachedCourseBreadcrumbs.map((breadcrumb) => breadcrumb.refreshes),
        [2, 1, 1],
        'apenas o breadcrumb do curso ativo deve atualizar após NavigationEnd',
    );
    currentPath = '/main/home/course/43/grades';
    for (const listener of routerListeners) {
        listener(new mocks['@angular/router'].NavigationEnd(currentPath));
    }
    assert.deepEqual(
        cachedCourseBreadcrumbs.map((breadcrumb) => breadcrumb.refreshes),
        [2, 2, 1],
        'o breadcrumb volta a atualizar quando sua própria disciplina fica ativa',
    );
    currentPath = '/main/home/course/420/contents';
    for (const listener of routerListeners) {
        listener(new mocks['@angular/router'].NavigationEnd(currentPath));
    }
    assert.deepEqual(
        cachedCourseBreadcrumbs.map((breadcrumb) => breadcrumb.refreshes),
        [2, 2, 1],
        'o ID da disciplina deve corresponder ao segmento inteiro da rota',
    );
    cachedCourseBreadcrumbs.forEach(({ component }) => component.ngOnDestroy());

    // Domínio fora do AVA IFRN permanece oculto
    currentSite = {
        getId: () => 'site-ext',
        getURL: () => 'https://moodle.exemplo.org',
        isLoggedOut: () => false,
    };
    assert.equal(moduleCrumb.visible, false);
    moduleCrumb.ngOnDestroy();
});

test('IfrnCourseBreadcrumbComponent exibe cabeçalho DSGOV em documentos/conteúdos e bloqueia provas (mod_quiz)', () => {
    let currentSite = {
        getId: () => 'site-ifrn',
        getURL: () => 'https://presencial.ava.ifrn.edu.br',
        isLoggedOut: () => false,
    };
    let currentPath = '/main/home/mod_resource/42/501';
    let hostClosestMatch = null;

    const mocks = {
        '@angular/core': {
            Component: () => (c) => c,
            ElementRef: 'ElementRef',
            Input: () => () => undefined,
            inject: (token) => (token === 'ElementRef'
                ? {
                    nativeElement: {
                        closest: (selector) => (hostClosestMatch && selector.includes(hostClosestMatch) ? {} : null),
                    },
                }
                : null),
        },
        '@services/sites': {
            CoreSites: {
                getCurrentSite: () => currentSite,
            },
        },
        '@services/navigator': {
            CoreNavigator: {
                getCurrentPath: () => currentPath,
            },
        },
        '@features/course/services/course-helper': {},
        './course-header': { IfrnCourseHeaderComponent: class {} },
        './course-breadcrumb-bar': {
            IfrnCourseBreadcrumbBarComponent: class {},
            cleanBreadcrumbLabel: (v) => v,
            clearIfrnBreadcrumbCache: () => undefined,
            findSectionTrail: () => [],
            resolveCourseTabSegment: () => 'contents',
        },
        './course-site-url': { getIfrnSiteHostname: site => site ? new URL(site.getURL()).hostname.toLowerCase() : undefined },
    };

    const tsSource = fs.readFileSync(path.join(courseDir, 'course-breadcrumb.ts'), 'utf8');
    const js = ts.transpileModule(tsSource, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            experimentalDecorators: true,
        },
    }).outputText;

    const moduleObj = { exports: {} };
    vm.runInNewContext(js, {
        module: moduleObj,
        exports: moduleObj.exports,
        require: (id) => {
            if (!(id in mocks)) {
                throw new Error(`Mock ausente para ${id}`);
            }
            return mocks[id];
        },
        URL,
    });

    const { IfrnCourseBreadcrumbComponent, isQuizModuleOrPath } = moduleObj.exports;

    // 1. Documento (mod_resource), Página, Pasta, H5P, Tarefa, Fórum exibem cabeçalho DSGOV
    const wrapper = new IfrnCourseBreadcrumbComponent();
    wrapper.courseId = 42;
    wrapper.mode = 'module';
    for (const modname of ['resource', 'page', 'folder', 'book', 'h5pactivity', 'assign', 'forum', 'url']) {
        currentPath = `/main/home/mod_${modname}/42/501`;
        wrapper.module = { id: 501, name: 'Conteúdo', modname, course: 42 };
        assert.equal(wrapper.showModuleHeader, true, `mod_${modname} deve exibir cabeçalho DSGOV`);
    }

    // 2. Prova/Questionário (mod_quiz): bloqueado por modname, por rota e por host DOM
    currentPath = '/main/home/mod_quiz/42/999';
    wrapper.module = { id: 999, name: 'Prova 1', modname: 'quiz', course: 42 };
    assert.equal(wrapper.showModuleHeader, false, 'mod_quiz não deve exibir cabeçalho DSGOV');
    assert.equal(isQuizModuleOrPath({ modname: 'quiz' }, '/main/home/other'), true);
    assert.equal(isQuizModuleOrPath({ modname: 'resource' }, '/main/home/mod_quiz/42/999'), true);

    // Mesmo sem modname quiz, rota /mod_quiz continua fail-closed
    wrapper.module = { id: 999, name: 'Tentativa', modname: 'resource', course: 42 };
    assert.equal(wrapper.showModuleHeader, false, 'rota /mod_quiz deve bloquear cabeçalho DSGOV');

    // Host de prova ou página principal do curso (ex.: formato atividade única) não duplica cabeçalho
    currentPath = '/main/home/mod_resource/42/501';
    wrapper.module = { id: 501, name: 'Documento', modname: 'resource', course: 42 };
    for (const blockedHost of ['page-addon-mod-quiz-index', 'page-addon-mod-quiz-player', 'page-addon-mod-quiz-review', 'page-core-course-index']) {
        hostClosestMatch = blockedHost;
        assert.equal(wrapper.showModuleHeader, false, `${blockedHost} não deve exibir cabeçalho de conteúdo`);
    }
    hostClosestMatch = null;
    assert.equal(wrapper.showModuleHeader, true);

    // Modo curso ou domínio fora do AVA IFRN permanece oculto
    wrapper.mode = 'course';
    assert.equal(wrapper.showModuleHeader, false);
    wrapper.mode = 'module';
    currentSite = { ...currentSite, getURL: () => 'https://moodle.exemplo.org' };
    assert.equal(wrapper.showModuleHeader, false);
});

test('patch-course-menu.cjs aplica breadcrumb IFRN em cópia limpa de core-course-module-info.{html,ts} e é idempotente', () => {
    const cleanHtml = '<ion-item class="ion-text-wrap" collapsible>\n</ion-item>\n';
    const patchedHtml = patchModuleBreadcrumbTemplate(cleanHtml);
    assert.ok(patchedHtml.includes('<ifrn-course-breadcrumb [courseId]="courseId" [module]="module" mode="module" />'));
    assert.equal(patchModuleBreadcrumbTemplate(patchedHtml), patchedHtml, 'template idempotente');

    const cleanTs = "import { Component } from '@angular/core';\n@Component({ imports: [\n    CoreSharedModule,\n] })\nexport class CoreCourseModuleInfoComponent {}\n";
    const patchedTs = patchModuleBreadcrumbComponent(cleanTs);
    assert.ok(patchedTs.includes("import { IfrnCourseBreadcrumbComponent } from '@/MoodleIFRN/moodle-course/course-breadcrumb';"));
    assert.ok(patchedTs.includes('IfrnCourseBreadcrumbComponent,'));
    assert.equal(patchModuleBreadcrumbComponent(patchedTs), patchedTs, 'componente idempotente');
});
