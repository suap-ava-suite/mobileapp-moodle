'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const courseDir = path.resolve(__dirname, '../moodle-course');

function loadCourseMenuModule(currentSite, options = {}) {
    const ElementRefToken = Symbol('ElementRef');
    const ChangeDetectorRefToken = Symbol('ChangeDetectorRef');
    const calendarMock = { available: true, open: async () => undefined };
    const hostElement = options.hostElement ?? null;
    const cdrMock = options.cdr ?? {
        detectChangesCalls: 0,
        markForCheckCalls: 0,
        detectChanges() {
            this.detectChangesCalls += 1;
        },
        markForCheck() {
            this.markForCheckCalls += 1;
        },
    };
    const listeners = new Map();

    const MoodleSiteService = class {};
    const mocks = {
        '../services_mobile/moodle-site.service': { MoodleSiteService },
        '@angular/core': {
            Component: () => (c) => c,
            Input: () => () => undefined,
            ElementRef: ElementRefToken,
            ChangeDetectorRef: ChangeDetectorRefToken,
            inject: (token) => {
                if (token === ElementRefToken) {
                    return hostElement ? { nativeElement: hostElement } : null;
                }
                if (token === ChangeDetectorRefToken) {
                    return cdrMock;
                }

                if (token === MoodleSiteService) return options.downloads;
                return calendarMock;
            },
        },
        '@ionic/core': { createAnimation: () => ({}) },
        '@/core/shared.module': { CoreSharedModule: class {} },
        '@/core/constants': { ContextLevel: { COURSE: 'course' } },
        '@services/sites': { CoreSites: { getCurrentSite: () => currentSite, getCurrentSiteId: () => currentSite?.getId?.() || '' } },
        '@services/navigator': { CoreNavigator: { getCurrentPath: () => '/main/home/course/2836/contents' } },
        '@services/overlays/modals': { CoreModals: { openSideModal: async () => undefined } },
        '@services/overlays/alerts': { CoreAlerts: { showError: async () => undefined } },
        '@features/block/services/block-helper': { CoreBlockHelper: { getCourseBlocks: async () => [] } },
        '@features/block/services/block-delegate': { CoreBlockDelegate: { isBlockSupported: () => true } },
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
            addEventListener: (name, fn) => {
                if (!listeners.has(name)) {
                    listeners.set(name, new Set());
                }
                listeners.get(name).add(fn);
            },
            removeEventListener: (name, fn) => {
                listeners.get(name)?.delete(fn);
            },
            matchMedia: () => ({ matches: false }),
        },
        console,
    };

    vm.runInNewContext(ts.transpileModule(
        fs.readFileSync(path.join(courseDir, 'course-menu.ts'), 'utf8'),
        { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText, context);

    const dispatch = (name, detail) => {
        const event = {
            detail,
            defaultPrevented: false,
            preventDefault() {
                this.defaultPrevented = true;
            },
        };
        for (const fn of listeners.get(name) || []) {
            fn(event);
        }

        return event;
    };

    return {
        ...context.exports,
        dispatch,
        cdrMock,
    };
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
    assert.match(courseCss, /html\.ifrn-course-context page-core-course-index > \.core-course-header\s*\{[^}]*flex:\s*0 0 auto;/, 'impede compressão do banner dentro da coluna flex');
    assert.match(courseCss, /html\.ifrn-course-context page-core-course-index > \.core-course-header ion-item\.core-format-progress-list\s*\{[^}]*--padding-start:\s*0;/, 'remove recuo duplo do ion-item no banner');
    assert.match(courseCss, /core-course-image[\s\S]*?width:\s*72px;[\s\S]*?height:\s*72px;[\s\S]*?border-radius:\s*6px/);
    assert.match(courseCss, /progress\[value\][\s\S]*?height:\s*6px;[\s\S]*?border-radius:\s*0;/, 'barra retangular de 6px conforme Figma');
    assert.match(courseCss, /linear-gradient\(to right,\s*#fef0c8,\s*#ffcd07\)/, 'barra amarela documentada para disciplina não concluída (<100%)');
    assert.match(courseCss, /\[aria-valuenow="?100"?\][^{]*::-webkit-progress-value[\s\S]*?linear-gradient\(to right,\s*#dfeacd,\s*#168821\)/, 'barra verde documentada para 100%');
    assert.match(courseCss, /page-core-course-contents ifrn-course-menu ifrn-academic-progress\s*\{\s*display:\s*none;/, 'evita barra duplicada abaixo das abas');

    // Fallback de ifrn-academic-progress no curso também adota amarelo/verde documentados
    assert.match(menuCss, /--academic-fill:\s*linear-gradient\(to right,\s*#fef0c8,\s*#ffcd07\)/);
    assert.match(menuCss, /--academic-fill-complete:\s*linear-gradient\(to right,\s*#dfeacd,\s*#168821\)/);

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

test('botão três pontos (⋮) não é capturado por aba Conteúdo oculta (.ion-page-hidden) e recupera estado dessincronizado', () => {
    const site = {
        getId: () => 'site-1',
        getURL: () => 'https://presencial.ava.ifrn.edu.br',
        isLoggedOut: () => false,
    };

    const pageClasses = new Set(['ion-page', 'ion-page-hidden']);
    const fakePage = {
        classList: { contains: (cls) => pageClasses.has(cls) },
        getAttribute: () => null,
        parentElement: null,
        closest: (selector) => (selector === '.ion-page' ? fakePage : null),
    };
    const hostElement = {
        isConnected: true,
        closest: (selector) => (selector === '.ion-page' ? fakePage : null),
    };

    const { IfrnCourseMenuComponent, dispatch, cdrMock } = loadCourseMenuModule(site, { hostElement });
    const menu = new IfrnCourseMenuComponent({ init() {}, isEnabled: () => false });
    menu.courseId = 2836;
    menu.format = { loaded: true, displayCourseIndex: true, displayBlocks: true, hasBlocks: false };

    // 1. Quando o aluno está em Notas/Participantes/Competências, a aba Conteúdo fica oculta com .ion-page-hidden.
    // O listener de ifrn-course-menu não deve interceptar o evento, permitindo o fallback do cabeçalho abrir a gaveta.
    const hiddenEvent = dispatch('ifrn:course-menu-open', { courseId: 2836 });
    assert.equal(hiddenEvent.defaultPrevented, false);
    assert.equal(menu.menuOpen, false);

    // 2. Quando o aluno volta para Conteúdo (sem .ion-page-hidden), a gaveta abre normalmente.
    pageClasses.delete('ion-page-hidden');
    const activeEvent = dispatch('ifrn:course-menu-open', { courseId: 2836 });
    assert.equal(activeEvent.defaultPrevented, true);
    assert.equal(menu.menuOpen, true);
    assert.ok(cdrMock.markForCheckCalls >= 1);

    // 3. Se menuOpen ficar dessincronizado como true, um novo toque em ⋮ força detectChanges(false -> true) e reabre.
    const beforeDetect = cdrMock.detectChangesCalls;
    const reopenEvent = dispatch('ifrn:course-menu-open', { courseId: 2836 });
    assert.equal(reopenEvent.defaultPrevented, true);
    assert.equal(menu.menuOpen, true);
    assert.equal(cdrMock.detectChangesCalls, beforeDetect + 1);

    // 4. Quando busy=true, não captura o evento silenciosamente.
    menu.busy = true;
    const busyEvent = dispatch('ifrn:course-menu-open', { courseId: 2836 });
    assert.equal(busyEvent.defaultPrevented, false);

    menu.ngOnDestroy();
});

test('Baixar disciplina aguarda fechamento do menu, ignora duplo toque e revalida a permissão', async () => {
    const site = { getId: () => 'site-a', getURL: () => 'https://academico.ava.ifrn.edu.br', isLoggedOut: () => false };
    const opened = [];
    let enabled = true;
    const downloads = {
        canManageCourseDownloads: id => enabled && id === 2836,
        openCourseDownloads: async (...args) => opened.push(args),
    };
    const { IfrnCourseMenuComponent } = loadCourseMenuModule(site, { downloads });
    const menu = new IfrnCourseMenuComponent({ init() {} });
    menu.courseId = 2836;
    menu.format = { loaded: true, course: { id: 2836, fullname: 'Disciplina' } };
    await menu.openMenu();
    menu.choose('downloads');
    menu.choose('downloads');
    assert.equal(opened.length, 0);
    await menu.menuDismissed();
    assert.deepEqual(opened, [[2836, 'Disciplina']]);
    await menu.openMenu();
    menu.choose('downloads');
    enabled = false;
    await menu.menuDismissed();
    assert.equal(opened.length, 1);
    assert.equal(menu.busy, false);
    menu.ngOnDestroy();
});
