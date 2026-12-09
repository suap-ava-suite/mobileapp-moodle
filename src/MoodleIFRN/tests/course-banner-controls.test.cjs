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

    // Banner branco com miniatura 72x72, título bold e barra amarela (<100%) / verde (100%)
    assert.match(courseCss, /core-course-image[\s\S]*?width:\s*72px;[\s\S]*?height:\s*72px;[\s\S]*?border-radius:\s*6px/);
    assert.match(courseCss, /linear-gradient\(to right,\s*#fef0c8,\s*#ffcd07\)/, 'barra amarela documentada para disciplina não concluída (<100%)');
    assert.match(courseCss, /\[aria-valuenow="?100"?\][^{]*::-webkit-progress-value[\s\S]*?linear-gradient\(to right,\s*#dfeacd,\s*#168821\)/, 'barra verde documentada para 100%');
    assert.match(courseCss, /page-core-course-contents ifrn-course-menu ifrn-academic-progress\s*\{\s*display:\s*none;/, 'evita barra duplicada abaixo das abas');

    // Fallback de ifrn-academic-progress no curso também adota amarelo/verde documentados
    assert.match(menuCss, /--academic-fill:\s*linear-gradient\(to right,\s*#fef0c8,\s*#ffcd07\)/);
    assert.match(menuCss, /--academic-fill-complete:\s*linear-gradient\(to right,\s*#dfeacd,\s*#168821\)/);

    // Controles Filtros ⌄ e pílula Expandir tudo / Recolher tudo
    assert.ok(menuHtml.includes('name="fas-filter"'), 'ícone funil em Filtros');
    assert.ok(menuHtml.includes('<span>Filtros</span>'), 'rótulo Filtros presente');
    assert.ok(menuHtml.includes('ifrn-course-controls__expand-btn'), 'botão Expandir tudo presente');
    assert.ok(menuHtml.includes("'Recolher tudo' : 'Expandir tudo'"), 'alternância Expandir tudo / Recolher tudo');
    assert.doesNotMatch(menuHtml, /\[sections\]\s*=/, 'mantém proteção contra NG0100');
    assert.match(menuCss, /\.ifrn-course-controls__expand-btn[\s\S]*?border-radius:\s*999px/);
    assert.match(menuCss, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)/, 'evita hover preso em telas touch');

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
});

test('Expandir tudo / Recolher tudo alterna todas as seções (e subseções) usando CoreCourseFormatComponent', () => {
    const site = {
        getId: () => 'site-1',
        getURL: () => 'https://presencial.ava.ifrn.edu.br',
        isLoggedOut: () => false,
    };
    const {
        IfrnCourseMenuComponent,
        collectCourseCollapsibleSectionIds,
        areAllCourseSectionsExpanded,
    } = loadCourseMenuModule(site);

    const allSectionsEntry = { id: -2, name: 'Todas as seções' };
    const section1 = {
        id: 101,
        name: 'Unidade 1',
        expanded: false,
        contents: [
            { id: 501, modname: 'page', name: 'Introdução' },
            { id: 102, type: 'section', name: 'Subseção 1.1', expanded: false, contents: [] },
        ],
    };
    const section2 = { id: 103, name: 'Unidade 2', expanded: false, contents: [] };
    const hiddenSection = { id: 104, name: 'Oculta', hiddenbynumsections: true, contents: [] };
    const stealthSection = { id: -1, name: 'Stealth', contents: [] };

    assert.deepEqual(
        Array.from(collectCourseCollapsibleSectionIds([allSectionsEntry, section1, section2, hiddenSection, stealthSection], -2, -1)),
        ['101', '102', '103'],
    );

    const calls = { sectionChanged: [], accordionChange: [], markForCheck: 0 };
    const format = {
        loaded: true,
        allSectionsId: -2,
        stealthModulesSectionId: -1,
        sections: [allSectionsEntry, section1, section2, hiddenSection, stealthSection],
        selectedSection: section1,
        lastShownSectionIndex: 1,
        canLoadMore: true,
        accordionMultipleValue: ['101'],
        sectionChanged(sec) {
            calls.sectionChanged.push(sec.id);
            this.selectedSection = sec;
        },
        accordionMultipleChange(ev) {
            calls.accordionChange.push(ev.value);
            this.accordionMultipleValue = ev.value;
        },
        changeDetectorRef: {
            markForCheck() {
                calls.markForCheck++;
            },
        },
    };

    const menu = new IfrnCourseMenuComponent({ init() {} });
    menu.courseId = 2836;
    menu.format = format;

    assert.equal(menu.controlsVisible, true);
    assert.equal(menu.canToggleExpandAll, true);
    assert.equal(menu.allSectionsExpanded, false);
    assert.equal(menu.activeFilterLabel, 'Unidade 1');

    // 1) Clicar "Expandir tudo" restaura "Todas as seções", libera todas as seções do infinite scroll e expande todos os acordeões
    let blurred = false;
    menu.toggleExpandAllSections({ currentTarget: { blur: () => { blurred = true; } } });
    assert.equal(blurred, true);
    assert.deepEqual(calls.sectionChanged, [-2]);
    assert.equal(format.lastShownSectionIndex, 4);
    assert.equal(format.canLoadMore, false);
    assert.deepEqual(Array.from(calls.accordionChange.at(-1)), ['101', '102', '103']);
    assert.equal(areAllCourseSectionsExpanded(format), true);
    assert.equal(menu.allSectionsExpanded, true);
    assert.equal(calls.markForCheck, 1);

    // 2) Clicar novamente ("Recolher tudo") recolhe todos os acordeões
    menu.toggleExpandAllSections();
    assert.deepEqual(Array.from(calls.accordionChange.at(-1)), []);
    assert.equal(menu.allSectionsExpanded, false);
    assert.equal(calls.markForCheck, 2);

    // 3) Painel de Filtros busca, seleciona seção e limpa filtros de volta para "Todas as seções"
    menu.toggleFilters();
    assert.equal(menu.filtersOpen, true);
    assert.equal(menu.filteredSections.length, 2);

    menu.onFilterSearch('unidade 2');
    assert.deepEqual(Array.from(menu.filteredSections, (s) => s.id), [103]);

    menu.chooseFilterSection(103);
    menu.applyFilters();
    assert.equal(menu.filtersOpen, false);
    assert.equal(format.selectedSection.id, 103);
    assert.equal(menu.activeFilterLabel, 'Unidade 2');

    menu.clearFilters();
    assert.equal(format.selectedSection.id, -2);
    assert.equal(menu.activeFilterLabel, '');
    assert.equal(menu.filterSearch, '');
});
