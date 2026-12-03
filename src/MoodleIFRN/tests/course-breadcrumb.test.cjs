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
    const html = fs.readFileSync(path.join(courseDir, 'course-breadcrumb.html'), 'utf8');
    const scss = fs.readFileSync(path.join(courseDir, 'course-breadcrumb.scss'), 'utf8');
    const css = require('sass').compile(path.join(courseDir, 'course-breadcrumb.scss')).css;
    const headerHtml = fs.readFileSync(path.join(courseDir, 'course-header.html'), 'utf8');
    const moduleInfoHtml = fs.readFileSync(
        path.resolve(__dirname, '../../core/features/course/components/module-info/core-course-module-info.html'),
        'utf8',
    );

    // Visual Figma breadcamps (17318:2597): casinha azul FA5 (20px), borda #cccccc, fundo branco, Rawline 14px, separador /
    assert.ok(html.includes('name="fas-house-chimney"'), 'ícone casinha azul presente');
    assert.ok(html.includes('aria-label="Voltar ao Painel AVA"'), 'botão Home acessível');
    assert.ok(html.includes('class="ifrn-breadcrumb__sep"'), 'separador / presente');
    assert.ok(html.includes('aria-current="page"'), 'item atual acessível');
    assert.match(scss, /--ifrn-breadcrumb-bg:\s*#ffffff/i);
    assert.match(scss, /--ifrn-breadcrumb-border:\s*#cccccc/i);
    assert.match(scss, /--ifrn-breadcrumb-primary:.*#1351b4/i);
    assert.match(scss, /width:\s*30px;\s*height:\s*30px;/);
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

    // Integrado no cabeçalho do curso e no cabeçalho comum das atividades
    assert.ok(headerHtml.includes('<ifrn-course-breadcrumb [courseId]="courseId" [courseTitle]="courseTitle" mode="course" />'));
    assert.ok(moduleInfoHtml.includes('<ifrn-course-breadcrumb [courseId]="courseId" [module]="module" mode="module" />'));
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
            inject: (token) => (token === 'MoodleSiteService' ? moodleSiteMock : null),
        },
        '@angular/router': {
            NavigationEnd: class {},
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
            querySelector: (sel) => (courseInStack && sel.includes('page-core-course-index') ? {} : null),
        },
    });

    const { IfrnCourseBreadcrumbComponent, clearIfrnBreadcrumbCache } = moduleObj.exports;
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

    // Clicar no shortname sem o curso na pilha (ex.: veio de notificação/calendário): abre o curso na raiz
    courseInStack = false;
    await moduleCrumb.onItemClick(moduleCrumb.items[0]);
    assert.deepEqual(JSON.parse(JSON.stringify(openedCourses.at(-1))), { course: { id: 42 }, opts: { params: { sectionId: -2 } } });

    // Domínio fora do AVA IFRN permanece oculto
    currentSite = {
        getId: () => 'site-ext',
        getURL: () => 'https://moodle.exemplo.org',
        isLoggedOut: () => false,
    };
    assert.equal(moduleCrumb.visible, false);
    moduleCrumb.ngOnDestroy();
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
