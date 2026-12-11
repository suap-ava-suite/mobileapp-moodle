'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const courseDir = path.resolve(__dirname, '../moodle-course');

function loadCourseMenuModule(currentSite) {
    const mocks = {
        '@angular/core': {
            Component: () => (c) => c,
            Input: () => () => undefined,
            inject: () => ({ available: true, open: async () => undefined }),
        },
        '@ionic/core': { createAnimation: () => ({}) },
        '@/core/shared.module': { CoreSharedModule: class {} },
        '@/core/constants': { ContextLevel: { COURSE: 'course' } },
        '@services/sites': { CoreSites: { getCurrentSite: () => currentSite, getCurrentSiteId: () => currentSite?.getId?.() || '' } },
        '@services/navigator': { CoreNavigator: { getCurrentPath: () => '/main/home/course/2836/contents' } },
        '@services/overlays/modals': { CoreModals: { openSideModal: async () => undefined } },
        '@services/overlays/alerts': { CoreAlerts: { showError: async () => undefined } },
        '../academic-progress/progress.component': { IfrnAcademicProgressComponent: class {} },
        '../academic-calendar/calendar-navigation.service': { IfrnCalendarNavigationService: 'IfrnCalendarNavigationService' },
        './course-accessibility': { IfrnCourseAccessibilityService: class {} },
        '../services_mobile/ifrn-error-message': { formatIfrnErrorMessage: (_e, fb) => fb },
        '../services_mobile/ifrn-language': {
            getIfrnCurrentLanguage: () => 'pt-br',
            translateIfrnUi: key => key,
        },
        './course-site-url': { getIfrnSiteHostname: site => site ? new URL(site.getURL()).hostname.toLowerCase() : undefined },
    };

    const context = {
        exports: {},
        require: (id) => mocks[id] || {},
        URL,
        window: {
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
            matchMedia: () => ({ matches: false }),
        },
        console,
    };

    vm.runInNewContext(ts.transpileModule(
        fs.readFileSync(path.join(courseDir, 'course-menu.ts'), 'utf8'),
        { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText, context);

    return context.exports;
}

test('banner da disciplina (camada disciplina-participantes) aplica progresso amarelo <100% e verde =100% abaixo do breadcrumb', () => {
    const sass = require('sass');
    const breadcrumbCss = sass.compile(path.join(courseDir, 'course-breadcrumb-bar.scss')).css;
    const courseCss = sass.compile(path.join(courseDir, 'moodle-course.scss')).css;
    const menuCss = sass.compile(path.join(courseDir, 'course-menu.scss')).css;
    const menuHtml = fs.readFileSync(path.join(courseDir, 'course-menu.html'), 'utf8');

    // Divisória limpa abaixo do breadcrumb no modo curso
    assert.match(breadcrumbCss, /\[data-breadcrumb-mode="?course"?\][\s\S]*?border-bottom:\s*1px solid/);

    // Banner branco com miniatura 72x72, título bold e progresso com contraste AA.
    assert.match(courseCss, /core-course-image[\s\S]*?width:\s*72px;[\s\S]*?height:\s*72px;[\s\S]*?border-radius:\s*6px/);
    assert.match(courseCss, /--progressbar-color:\s*#1351b4/);
    assert.match(courseCss, /progress::-webkit-progress-value\s*\{\s*background:\s*#1351b4/);
    assert.match(courseCss, /progress\[aria-valuenow="100"\]::-webkit-progress-value[^{}]*\{\s*background:\s*#1b5e20/);
    assert.match(courseCss, /page-core-course-contents ifrn-course-menu ifrn-academic-progress\s*\{\s*display:\s*none;/, 'evita barra duplicada abaixo das abas');

    // Fallback de ifrn-academic-progress no curso usa cores com contraste suficiente.
    assert.match(menuCss, /--academic-fill:\s*#1351b4/);
    assert.match(menuCss, /--academic-fill-complete:\s*#1b5e20/);

    // Controles de Filtros e Expandir/Recolher tudo removidos de dentro do curso
    assert.ok(!menuHtml.includes('name="fas-filter"'), 'botão Filtros removido de dentro do curso');
    assert.ok(!menuHtml.includes('ifrn-course-filters-panel'), 'painel de Filtros removido de dentro do curso');
    assert.ok(!menuHtml.includes('ifrn-course-controls'), 'bloco de controles removido de dentro do curso');
    assert.ok(!menuHtml.includes('ifrn-course-controls__expand-btn'), 'botão Expandir tudo removido de dentro do curso');
    assert.ok(!menuHtml.includes('Expandir tudo'), 'texto Expandir tudo removido de dentro do curso');
    assert.ok(!menuHtml.includes('Recolher tudo'), 'texto Recolher tudo removido de dentro do curso');
    assert.doesNotMatch(menuHtml, /\[sections\]\s*=/, 'mantém proteção contra NG0100');
    assert.ok(!menuCss.includes('ifrn-course-controls'), 'estilos de controles removidos de course-menu.scss');
    assert.ok(!courseCss.includes('ifrn-course-bulk-toggling'), 'regra de bulk-toggling removida de moodle-course.scss');

    // Ao rolar para baixo em Conteúdo, recolhe a barra de abas; nas demais abas
    // (Participantes, Notas, Competências), onde collapsible é desabilitado, a barra permanece visível.
    assert.match(
        courseCss,
        /page-core-course-index\.collapsible-header-page-is-collapsed:not\(\.collapsible-header-page-is-disabled\)[\s\S]*?\.core-tabs-bar[\s\S]*?height:\s*0/,
        'recolhe barra de abas somente na rolagem de Conteúdo, mantendo-a visível em Participantes/Notas/Competências',
    );
    assert.doesNotMatch(
        courseCss,
        /page-core-course-index\.collapsible-header-page-is-collapsed\s+\.core-tabs-bar/,
        'não deve ocultar .core-tabs-bar quando collapsible-header-page-is-disabled estiver ativo',
    );

    // Nome do curso permanece fixo (sem floating-title encolhendo) e rodapé Anterior/Próxima seção oculto
    assert.match(
        courseCss,
        /\.core-course-header\s+\.collapsible-header-floating-title\s*\{\s*display:\s*none\s*!important;/,
        'desativa o floating-title para não encolher/cortar o nome da disciplina na rolagem',
    );
    assert.match(
        courseCss,
        /\[collapsible-footer\]:has\(\.core-course-section-nav-buttons\)[\s\S]*?display:\s*none\s*!important;/,
        'oculta o rodapé nativo de navegação entre unidades/seções mesmo após slotOnContent movê-lo para ion-content',
    );
});

test('IfrnCourseMenuComponent mantém gaveta Outros e ativa Gaveta de blocos apenas com blocos visíveis', async () => {
    const site = {
        getId: () => 'site-1',
        getURL: () => 'https://presencial.ava.ifrn.edu.br',
        isLoggedOut: () => false,
    };
    const exports = loadCourseMenuModule(site);
    const { IfrnCourseMenuComponent, hasVisibleCourseBlocks } = exports;

    assert.equal(exports.collectCourseCollapsibleSectionIds, undefined);
    assert.equal(exports.areAllCourseSectionsExpanded, undefined);

    assert.equal(hasVisibleCourseBlocks([]), false);
    assert.equal(hasVisibleCourseBlocks([{ name: 'html', visible: true, contents: { content: '<p>&nbsp;</p>' } }]), false);
    assert.equal(hasVisibleCourseBlocks([{ name: 'calendar_upcoming', visible: false }]), false);
    assert.equal(hasVisibleCourseBlocks([{ name: 'custom_unsupported', visible: true }], () => false), false);
    assert.equal(hasVisibleCourseBlocks([{ name: 'html', visible: true, contents: { content: '<p>Aviso</p>' } }], () => true), true);
    assert.equal(hasVisibleCourseBlocks([{ name: 'calendar_upcoming', visible: true }], () => true), true);

    const menu = new IfrnCourseMenuComponent({ init() {} });
    menu.courseId = 2836;
    menu.format = { loaded: true, displayCourseIndex: true, displayBlocks: true, hasBlocks: false };

    assert.equal(menu.visible, true);
    assert.equal(menu.indexEnabled, true);
    assert.equal(menu.blocksEnabled, false);
    assert.equal(menu.calendarEnabled, true);
    assert.equal('controlsVisible' in menu, false);
    assert.equal('toggleExpandAllSections' in menu, false);

    menu.format.hasBlocks = true;
    assert.equal(menu.blocksEnabled, true);
});
