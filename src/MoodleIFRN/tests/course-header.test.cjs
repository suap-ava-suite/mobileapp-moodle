'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');
const {
    patchCourseHeaderTemplate,
    patchCourseHeaderComponent,
} = require('../moodle-course/patch-course-menu.cjs');

const courseDir = path.resolve(__dirname, '../moodle-course');

test('cabeçalho padrão do curso (course-header) replica a estrutura visual DSGOV da camada disciplina-conteudos', () => {
    const html = fs.readFileSync(path.join(courseDir, 'course-header.html'), 'utf8');
    const scss = fs.readFileSync(path.join(courseDir, 'course-header.scss'), 'utf8');
    const headerCss = require('sass').compile(path.join(courseDir, 'course-header.scss')).css;
    const courseCss = require('sass').compile(path.join(courseDir, 'moodle-course.scss')).css;

    // Linha 1: Logo IFRN + Painel AVA
    assert.ok(html.includes('mobilemoodle/static/theme/ifrn/img/ifrn-logo.png'), 'logo IFRN presente');
    assert.ok(html.includes('Painel AVA'), 'título Painel AVA presente');

    // Linha 2: 4 ações azuis DSGOV + foto de perfil circular + seta <
    assert.ok(html.includes('name="fas-ellipsis-vertical"'), 'botão ⋮ presente');
    assert.ok(html.includes('ifrn-course-header__icon--accessibility'), 'botão acessibilidade presente');
    assert.ok(html.includes('name="fas-bell"'), 'botão notificações presente');
    assert.ok(html.includes('name="fas-comments"'), 'botão mensagens presente');
    assert.ok(html.includes('ifrn-course-header__avatar'), 'avatar do usuário presente');
    assert.ok(html.includes('name="chevron-back-outline"'), 'seta < ao lado do avatar presente');

    // Proporções DSGOV idênticas ao Painel AVA
    assert.match(scss, /--min-height:\s*105px/);
    assert.match(scss, /width:\s*35px;\s*height:\s*40px/);
    assert.match(scss, /width:\s*50px;\s*height:\s*50px/);
    assert.match(scss, /width:\s*24px;\s*height:\s*24px/);
    assert.match(scss, /:host\(\[data-module-context="true"\]\)/);
    assert.match(headerCss, /universal-access\.svg/);

    // Integração em page-core-course-index: substitui toolbar nativa antiga e oculta botão flutuante <>
    assert.match(courseCss, /page-core-course-index:has\(ifrn-course-header\[data-header-ready=["']?true["']?\]\)/);
    assert.match(courseCss, /\.ifrn-ava-menu-trigger/);
    assert.match(courseCss, /ifrn-ava-side-modal--right/);
    assert.match(courseCss, /ifrn-ava-side-modal--a11y-drawer[\s\S]*?--width:\s*min\((?:calc\()?100vw - 102px\)?,\s*380px\)/);

    // Gaveta parcial de acessibilidade e ajuda no Painel AVA e no Curso (~16px antes do perfil em qualquer celular)
    const painelHtml = fs.readFileSync(path.resolve(__dirname, '../painel/painel-native.html'), 'utf8');
    const painelCss = require('sass').compile(path.resolve(__dirname, '../painel/painel-native.scss')).css;
    assert.match(painelCss, /\.sidebar-modal\.sidebar-modal--a11y-drawer\s+\.sidebar-modal__panel[\s\S]*?width:\s*min\((?:calc\()?100vw - 102px\)?,\s*380px\)/);
    assert.match(painelCss, /\.sidebar-modal\.sidebar-modal--profile-drawer\s+\.sidebar-modal__panel[\s\S]*?width:\s*min\((?:calc\()?100vw - 110px\)?,\s*360px\)/);
    assert.match(painelHtml, /\[class\.sidebar-modal--a11y-drawer\]="section\(\) === 'accessibility' \|\| section\(\) === 'help'"/);
    assert.match(painelHtml, /\[class\.sidebar-modal--profile-drawer\]="section\(\) === 'profile'"/);
    assert.doesNotMatch(painelCss, /\.a11y-drawer__section-title\s*\{[^}]*border-top:/);
    // Perfil dentro do curso segue as 3 telas da camada perfil2 (Perfil sem Calendário, Preferências do usuário e Preferências de idioma com radio circular e Sair da conta no rodapé)
    const profileStart = html.indexOf('ifrn-course-profile-drawer');
    const profileSection = html.slice(profileStart);
    assert.ok(profileSection.includes('ifrn-course-profile-drawer__avatar'), 'avatar 50x50 no topo do perfil do curso');
    assert.match(profileSection, /name="fas-user-gear"[\s\S]*?Preferências do usuário[\s\S]*?name="chevron-forward-outline"[\s\S]*?LINKS[\s\S]*?name="fas-arrow-up-right-from-square"[\s\S]*?Perfil no SUAP/);
    assert.ok(!profileSection.includes('Calendário'), 'Calendário ausente no perfil2 do curso');
    assert.ok(!profileSection.includes('ifrn-course-profile-drawer__link--underlined'), 'Perfil no SUAP sem sublinhado no curso');
    assert.ok(!painelHtml.includes('profile-drawer__link--underlined'), 'Perfil no SUAP sem sublinhado no painel');
    assert.match(profileSection, /name="fas-bell"[\s\S]*?Preferências de notificação[\s\S]*?name="fas-comments"[\s\S]*?Preferência de mensagens[\s\S]*?name="fas-award"[\s\S]*?Gerenciar emblemas[\s\S]*?name="fas-language"[\s\S]*?Preferências de idioma[\s\S]*?name="chevron-forward-outline"/);
    assert.match(profileSection, /@if \(showLanguagePreferences\)\s*\{\s*<button[\s\S]*?Preferências de idioma/, 'Preferências de idioma deve ficar oculto por feature flag enquanto não finalizado');
    assert.ok(!profileSection.includes('Preferências do calendário'), 'Preferências do calendário removido');
    assert.ok(profileSection.includes('ifrn-course-profile-drawer__radio'), 'radio circular azul DSGOV nas Preferências de idioma');
    assert.ok(profileSection.includes('Sair da conta'), 'Sair da conta compartilhado no rodapé das 3 telas do perfil');
    assert.ok(!profileSection.includes('Painel AVA'), 'botão Painel AVA removido do perfil do curso');
    assert.ok(!profileSection.includes('Detalhes'), 'Detalhes da disciplina removido do perfil do curso');
    assert.match(headerCss, /\.ifrn-course-profile-drawer__avatar[\s\S]*?width:\s*50px;\s*height:\s*50px/);
    assert.match(headerCss, /\.ifrn-course-profile-drawer__name[\s\S]*?font-size:\s*21px;\s*font-weight:\s*400;\s*line-height:\s*29px/);
    assert.match(headerCss, /\.ifrn-course-profile-drawer__topic[\s\S]*?font-size:\s*18px;[\s\S]*?line-height:\s*25px/);
    assert.match(headerCss, /\.ifrn-course-profile-drawer__radio[\s\S]*?border:\s*2px solid var\(--ifrn-header-primary\)/);
    assert.match(courseCss, /page-addon-badges-user-badges/);

    // Menu ⋮ ("Outros" — camada ellipses do Figma): gaveta parcial esquerda com download condicionado à disciplina
    const courseMenuHtml = fs.readFileSync(path.join(courseDir, 'course-menu.html'), 'utf8');
    const courseMenuCss = require('sass').compile(path.join(courseDir, 'course-menu.scss')).css;
    for (const template of [courseMenuHtml, html]) {
        assert.equal(template.split('Baixar leituras').length, 2);
        assert.match(template, /Baixar disciplina[\s\S]*?Baixar leituras[\s\S]*?Gaveta de blocos/);
        assert.match(template, /Índice da disciplina[\s\S]*?Baixar disciplina[\s\S]*?Gaveta de blocos/);
        assert.equal(template.match(/Baixar disciplina/g)?.length, 1);
        assert.equal(template.split('Baixar disciplina ou atualizar downloads').length, 2);
    }
    assert.ok(courseMenuHtml.includes('ifrn-ava-side-modal--a11y-drawer'), 'menu ⋮ usa largura parcial responsiva');
    assert.ok(courseMenuHtml.includes('name="fas-ellipsis-vertical"'), 'ícone ⋮ no cabeçalho do menu Outros');
    assert.ok(courseMenuHtml.includes('<span>Outros</span>'), 'título Outros presente');
    assert.match(courseMenuHtml, /name="fas-list-ol"[\s\S]*?Índice da disciplina[\s\S]*?name="fas-box-archive"[\s\S]*?Gaveta de blocos[\s\S]*?name="fas-calendar-days"[\s\S]*?Calendário[\s\S]*?name="fas-info"[\s\S]*?Detalhes da disciplina/);
    for (const removed of ['Notificações', 'Mensagens', 'Acessibilidade', 'Ajuda']) {
        assert.ok(!courseMenuHtml.includes(removed), `${removed} removido do menu ⋮ (camada ellipses)`);
    }
    assert.match(courseMenuCss, /\.ifrn-ava-sidebar[\s\S]*?--ifrn-primary:\s*#1351b4/);
    assert.match(courseMenuCss, /\.ifrn-ava-sidebar__title\s+ion-icon\s*\{[^}]*width:\s*18px/);
    assert.match(courseMenuCss, /\.ifrn-ava-nav-btn\s+ion-icon\s*\{[^}]*width:\s*18px/);
    assert.match(courseMenuCss, /\.ifrn-ava-nav-btn:disabled\s*\{[^}]*opacity:\s*1;[^}]*color:\s*#888888/);
    assert.match(headerCss, /\.ifrn-course-a11y-drawer__item:disabled\s*\{[^}]*opacity:\s*1;[^}]*color:\s*#888888/);
    assert.match(html, /aria-label="Outros"[\s\S]*?name="fas-list-ol"[\s\S]*?Índice da disciplina[\s\S]*?name="fas-box-archive"[\s\S]*?Gaveta de blocos[\s\S]*?name="fas-calendar-days"[\s\S]*?Calendário[\s\S]*?name="fas-info"[\s\S]*?Detalhes da disciplina/);
    assert.match(headerCss, /\.ifrn-course-profile-drawer[\s\S]*?--ifrn-header-primary:\s*#1351b4/);
    assert.match(headerCss, /\.ifrn-course-a11y-drawer__heading\s+ion-icon\s*\{[^}]*width:\s*18px/);
    assert.match(headerCss, /\.ifrn-course-a11y-drawer__item\s+ion-icon\s*\{[^}]*width:\s*18px/);
    assert.match(headerCss, /\.ifrn-course-profile-drawer__pref-item\s*>\s*ion-icon\s*\{[^}]*width:\s*18px/);
    assert.match(painelCss, /\.a11y-drawer__heading\s+ion-icon\s*\{[^}]*width:\s*18px/);
    assert.match(painelCss, /\.a11y-drawer__item\s+ion-icon\s*\{[^}]*width:\s*18px/);

    // Camada Figma acessibilidade aplicada ao Painel AVA e aos Cursos: 7 itens com ícones exatos e tipografia DSGOV (21px / 18px)
    const a11yOrderPattern = /name="fas-square-up-right"[\s\S]*?Destacar links[\s\S]*?name="fas-font"[\s\S]*?Fonte amigável a disléxicos[\s\S]*?name="fas-equals"[\s\S]*?Linhas mais distantes[\s\S]*?name="fas-palette"[\s\S]*?Modo de cor[\s\S]*?name="fas-images"[\s\S]*?Ocultar imagens ilustrativas[\s\S]*?name="fas-pause"[\s\S]*?Parar animações[\s\S]*?name="fas-magnifying-glass-plus"[\s\S]*?Zoom/;
    assert.match(painelHtml, a11yOrderPattern, 'Painel AVA segue os 7 ícones e ordem da camada acessibilidade');
    assert.match(html, a11yOrderPattern, 'Curso segue os 7 ícones e ordem da camada acessibilidade');
    assert.match(painelCss, /\.a11y-drawer__heading[\s\S]*?font-size:\s*21px;[\s\S]*?font-weight:\s*400/);
    assert.match(painelCss, /\.a11y-drawer__item[\s\S]*?font-size:\s*18px;[\s\S]*?font-weight:\s*400/);
    assert.match(headerCss, /\.ifrn-course-a11y-drawer__heading[\s\S]*?font-size:\s*21px;[\s\S]*?font-weight:\s*400/);
    assert.match(headerCss, /\.ifrn-course-a11y-drawer__item[\s\S]*?font-size:\s*18px;[\s\S]*?font-weight:\s*400/);
});

test('IfrnCourseHeaderComponent valida visibilidade IFRN, isola foto por matrícula e aciona menu/perfil/painel', async () => {
    let currentSite = {
        getId: () => 'site-1',
        getUserId: () => 42,
        getURL: () => 'https://presencial.ava.ifrn.edu.br',
        isLoggedOut: () => false,
        isFeatureDisabled: () => false,
        getInfo: () => ({
            username: '20241014040001',
            fullname: 'Matheus Luiz Soares',
            userpictureurl: 'https://presencial.ava.ifrn.edu.br/pluginfile.php/1/user/icon/f1',
        }),
    };
    let oauthSnapshot = {
        identity: '20241014040001',
        profile: {
            identificacao: '20241014040001',
            nome_exibicao: 'Matheus Luiz Soares',
            nome_usual: 'Matheu Soare',
            url_foto_150x200: '/media/alunos/20241014040001.jpg',
        },
        expiresAt: Date.now() + 60000,
    };
    let panelReturns = 0;
    const dispatched = [];
    let preventNextMenuEvent = true;

    const moodleSiteMock = {
        returnToPainelOnCourseExit: () => {
            panelReturns++;
            return true;
        },
        redirectToPainelAva: () => {
            panelReturns++;
        },
        logoutActiveAccount: async () => undefined,
    };

    const openedModals = [];
    const navigatedPaths = [];
    let currentLang = 'pt-br';
    const FakeSummaryPage = class {};
    const mocks = {
        '@angular/core': {
            Component: () => (c) => c,
            Input: () => () => undefined,
            Output: () => () => undefined,
            EventEmitter: class {
                emit(val) { this.last = val; }
            },
            inject: (token) => {
                if (token === 'MoodleSiteService') return moodleSiteMock;
                if (token === 'IfrnCalendarNavigationService') return { available: true, open: async () => undefined };
                return { open: async () => undefined };
            },
        },
        '@ionic/core': { createAnimation: () => ({}) },
        '@/core/shared.module': { CoreSharedModule: class {} },
        '@services/sites': { CoreSites: { getCurrentSite: () => currentSite } },
        '@services/navigator': {
            CoreNavigator: {
                navigateToSitePath: async (targetPath, options) => {
                    navigatedPaths.push({ targetPath, options });
                    return true;
                },
            },
        },
        '@services/overlays/alerts': { CoreAlerts: { showError: async () => undefined } },
        '@services/overlays/modals': {
            CoreModals: {
                openSideModal: async (opts) => {
                    openedModals.push(opts);
                },
            },
        },
        '@features/course/pages/course-summary/course-summary': { default: FakeSummaryPage },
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
        '@addons/calendar/constants': {
            ADDON_CALENDAR_PAGE_NAME: 'calendar',
            ADDONS_CALENDAR_MENU_FEATURE_NAME: 'calendar',
        },
        '@addons/badges/constants': {
            ADDONS_BADGES_USER_MENU_FEATURE_NAME: 'badges',
        },
        '../academic-calendar/calendar-navigation.service': { IfrnCalendarNavigationService: 'IfrnCalendarNavigationService' },
        '../services_mobile/moodle-site.service': { MoodleSiteService: 'MoodleSiteService' },
        '../services_mobile/suap-profile-browser.service': {
            SUAP_PROFILE_PAGE: { title: 'Perfil' },
            SuapProfileBrowserService: 'SuapProfileBrowserService',
        },
        '../services_mobile/painel-help-links': {
            PAINEL_HELP_LINKS: { 'central-ajuda': { title: 'Central de Ajuda' } },
            getPainelHelpLink: () => ({ title: 'Central de Ajuda' }),
        },
        '../mobilemoodle/core_mobile/oauth-profile': { readOAuthProfile: () => oauthSnapshot },
        '../services_mobile/ifrn-error-message': { formatIfrnErrorMessage: (_e, fb) => fb },
        '../services_mobile/ifrn-language': {
            IFRN_SUPPORTED_LANGUAGES: [
                { code: 'pt-br', label: 'Português - Brasil' },
                { code: 'en', label: 'English' },
            ],
            getIfrnCurrentLanguage: () => currentLang,
            setIfrnUserLanguage: async (lang) => {
                currentLang = lang;
            },
        },
        './course-accessibility': { IfrnCourseAccessibilityService: class {} },
        './course-breadcrumb-bar': { IfrnCourseBreadcrumbBarComponent: class {} },
    };

    const FakeCustomEvent = class {
        constructor(type, init) {
            this.type = type;
            this.detail = init?.detail;
            this.defaultPrevented = false;
        }
        preventDefault() { this.defaultPrevented = true; }
    };

    const context = {
        exports: {},
        require: (id) => mocks[id] || {},
        URL,
        CustomEvent: FakeCustomEvent,
        window: {
            dispatchEvent: (ev) => {
                dispatched.push(ev);
                if (preventNextMenuEvent) {
                    ev.preventDefault();
                }
            },
        },
        console,
    };

    vm.runInNewContext(ts.transpileModule(
        fs.readFileSync(path.join(courseDir, 'course-header.ts'), 'utf8'),
        { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText, context);

    const a11yMock = { initCalls: 0, init() { this.initCalls++; }, zoomLevel: 100, colorMode: 'default', colorModeLabel: 'Padrão' };
    const header = new context.exports.IfrnCourseHeaderComponent(a11yMock);
    header.courseId = 2836;

    // 1) Visível no AVA IFRN e prioriza nome_exibicao verificado (igual ao Painel) sobre nome_usual truncado.
    assert.equal(header.visible, true);
    assert.equal(header.userName, 'Matheus Luiz Soares');
    assert.equal(header.userPhoto, 'https://suap.ifrn.edu.br/media/alunos/20241014040001.jpg');
    assert.equal(header.userInitials, 'MS');

    // 2) Isolamento de conta: se o cache SUAP for de outra matrícula, NÃO exibe foto de outra conta.
    oauthSnapshot = {
        identity: '99999999999999',
        profile: {
            identificacao: '99999999999999',
            nome_usual: 'Outra Pessoa',
            url_foto_150x200: '/media/alunos/99999999999999.jpg',
        },
        expiresAt: Date.now() + 60000,
    };
    header.refreshUserIdentity();
    assert.equal(header.userName, 'Matheus Luiz Soares');
    assert.equal(header.userPhoto, 'https://presencial.ava.ifrn.edu.br/pluginfile.php/1/user/icon/f1');

    // 3) Menu ⋮ dispara evento e respeita defaultPrevented do IfrnCourseMenuComponent; sem listener, abre fallback.
    header.openCourseMenu();
    assert.equal(dispatched.length, 1);
    assert.equal(dispatched[0].detail.courseId, 2836);
    assert.equal(header.fallbackMenuOpen, false);

    preventNextMenuEvent = false;
    header.openCourseMenu();
    assert.equal(header.fallbackMenuOpen, true);

    // 3b) Em modo conteúdo (moduleContext), ⋮ abre diretamente o menu fallback sem disparar evento do curso.
    header.fallbackMenuOpen = false;
    header.moduleContext = true;
    const dispatchedBeforeModuleMenu = dispatched.length;
    header.openCourseMenu();
    assert.equal(dispatched.length, dispatchedBeforeModuleMenu);
    assert.equal(header.fallbackMenuOpen, true);
    const openedDownloads = [];
    moodleSiteMock.canManageCourseDownloads = id => id === 2836;
    moodleSiteMock.openCourseDownloads = async id => openedDownloads.push(id);
    let dismiss;
    const drawer = { onDidDismiss: () => new Promise(resolve => { dismiss = resolve; }) };
    const opening = header.openCourseDownloads(drawer);
    assert.equal(header.fallbackMenuOpen, false);
    assert.deepEqual(openedDownloads, []);
    dismiss();
    await opening;
    assert.deepEqual(openedDownloads, [2836]);
    header.openCourseMenu();
    const stale = header.openCourseDownloads(drawer);
    moodleSiteMock.canManageCourseDownloads = () => false;
    dismiss();
    await stale;
    assert.deepEqual(openedDownloads, [2836]);
    assert.equal(header.busy, false);
    header.moduleContext = false;
    header.fallbackMenuOpen = false;

    // 4) Acessibilidade, Perfil, Detalhes pela esquerda e Retorno ao Painel AVA.
    header.openAccessibility();
    assert.equal(header.a11yOpen, true);
    assert.equal(a11yMock.initCalls, 1);

    header.openProfile();
    assert.equal(header.profileOpen, true);
    assert.equal(header.profileView, 'main');

    // 4b) Submenu Preferências do usuário: idioma temporariamente oculto via showLanguagePreferences=false, mas preservado.
    header.openUserPreferences();
    assert.equal(header.profileView, 'preferences');
    assert.equal(header.showLanguagePreferences, false);
    header.openLanguagePreferences();
    assert.equal(header.profileView, 'language');
    await header.selectLanguage('en');
    assert.equal(header.currentLanguage, 'en');
    assert.equal(header.currentLanguageLabel, 'English (USA)');
    assert.equal(header.profileView, 'preferences');

    await header.openNotificationPreferences();
    await header.openMessagePreferences();
    await header.openBadges();
    assert.deepEqual(
        navigatedPaths.map((entry) => entry.targetPath),
        ['preferences/notifications', 'preferences/messages', '/badges'],
    );
    assert.equal(navigatedPaths[2].options.params.courseId, 0);
    assert.equal(navigatedPaths[2].options.params.userId, 42);
    assert.equal(header.profileOpen, false);
    assert.equal(header.profileView, 'main');

    await header.triggerCourseSummary();
    assert.equal(header.profileOpen, false);
    assert.equal(openedModals.length, 1);
    assert.equal(openedModals[0].component, FakeSummaryPage);
    assert.equal(openedModals[0].componentProps.courseId, 2836);
    assert.equal(openedModals[0].cssClass, 'ifrn-ava-side-modal ifrn-ava-side-modal--left ifrn-course-summary-modal');
    assert.equal(openedModals[0].enterAnimation, header.menuEnterAnimation);
    assert.equal(openedModals[0].leaveAnimation, header.menuLeaveAnimation);

    header.returnToPanel();
    assert.equal(panelReturns, 1);
    assert.equal(header.profileOpen, false);

    // 5) Site fora do IFRN mantém cabeçalho IFRN oculto.
    currentSite = { ...currentSite, getURL: () => 'https://moodle.outrodominio.edu.br' };
    assert.equal(header.visible, false);
});

test('patch-course-menu.cjs aplica cabeçalho IFRN em cópia limpa de index.{html,ts} e é idempotente', () => {
    const cleanHtml = `<ion-header [collapsible]="true">\n    <ion-toolbar>\n        <ion-title><h1>Curso</h1></ion-title>\n    </ion-toolbar>\n</ion-header>\n`;
    const cleanTs = `import { Component } from '@angular/core';\n@Component({\n    selector: 'page-core-course-index',\n    imports: [\n        CoreSharedModule,\n    ],\n})\nexport default class CoreCourseIndexPage {}\n`;

    const patchedHtml1 = patchCourseHeaderTemplate(cleanHtml);
    const patchedHtml2 = patchCourseHeaderTemplate(patchedHtml1);
    assert.equal(patchedHtml1, patchedHtml2, 'template do cabeçalho deve ser idempotente');
    assert.ok(patchedHtml1.includes('<!-- BEGIN MoodleIFRN course header -->'));
    assert.ok(patchedHtml1.includes('<ifrn-course-header [courseId]="course?.id ?? 0" [courseTitle]="title" (openSummary)="openCourseSummary()" />'));

    const patchedTs1 = patchCourseHeaderComponent(cleanTs);
    const patchedTs2 = patchCourseHeaderComponent(patchedTs1);
    assert.equal(patchedTs1, patchedTs2, 'componente do cabeçalho deve ser idempotente');
    assert.ok(patchedTs1.includes("import { IfrnCourseHeaderComponent } from '@/MoodleIFRN/moodle-course/course-header';"));
    assert.ok(patchedTs1.includes('IfrnCourseHeaderComponent,'));
});

test('aba inicial do curso é renomeada de Curso para Conteúdo e alternância de abas aplica transição direcional fluida', async () => {
    const sass = require('sass');
    const courseCss = sass.compile(path.join(courseDir, 'moodle-course.scss')).css;

    // CSS de transição fluida das abas sem splash de tela cheia
    assert.match(courseCss, /@keyframes ifrn-tab-enter-from-right/);
    assert.match(courseCss, /@keyframes ifrn-tab-enter-from-left/);
    assert.match(courseCss, /@keyframes ifrn-tab-content-reveal/);
    assert.match(courseCss, /body\.stop_animations page-core-course-index[\s\S]*?animation:\s*none !important/);
    assert.match(courseCss, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?page-core-course-index/);

    const makeClassList = (initial = []) => {
        const set = new Set(initial);
        return {
            add: (...cls) => cls.forEach((c) => set.add(c)),
            remove: (...cls) => cls.forEach((c) => set.delete(c)),
            contains: (c) => set.has(c),
            toggle: (c, force) => {
                if (force === undefined ? !set.has(c) : force) set.add(c);
                else set.delete(c);
            },
        };
    };

    const contentsHeading = { textContent: 'Curso' };
    const participantsHeading = { textContent: 'Participantes' };
    const gradesHeading = { textContent: 'Notas' };

    const tabButtons = [
        { getAttribute: (name) => (name === 'tab' ? '/main/home/course/2836/contents' : null), querySelector: () => contentsHeading },
        { getAttribute: (name) => (name === 'tab' ? '/main/home/course/2836/participants' : null), querySelector: () => participantsHeading },
        { getAttribute: (name) => (name === 'tab' ? '/main/home/course/2836/grades' : null), querySelector: () => gradesHeading },
    ];
    const makeSlide = (selected = false) => {
        const classList = makeClassList(selected ? ['selected'] : []);
        return {
            classList,
            getAttribute: (attr) => (attr === 'aria-selected' ? (classList.contains('selected') ? 'true' : 'false') : null),
        };
    };
    const slides = [makeSlide(true), makeSlide(false), makeSlide(false)];
    const makeTabPage = () => ({
        classList: makeClassList(['ion-page']),
        querySelector: () => null,
        addEventListener: () => undefined,
    });
    const contentsPage = makeTabPage();
    const participantsPage = makeTabPage();
    let activePage = contentsPage;

    const coursePage = {
        classList: makeClassList(['ion-page']),
        querySelectorAll: (selector) => {
            if (selector.includes('ion-tab-button')) return tabButtons;
            if (selector.includes('swiper-slide')) return slides;
            return [];
        },
        querySelector: (selector) => {
            if (selector.includes(':not(.ion-page-hidden)')) return activePage;
            return null;
        },
    };
    const hostElement = {
        closest: (selector) => (selector === 'page-core-course-index' || selector === '.ion-page' ? coursePage : null),
    };

    let currentLang = 'pt-br';
    const ElementRefToken = Symbol('ElementRef');
    const site = {
        getId: () => 'site-1',
        getURL: () => 'https://presencial.ava.ifrn.edu.br',
        isLoggedOut: () => false,
        isFeatureDisabled: () => false,
        getInfo: () => ({ username: '20241014040001', fullname: 'Matheus', userid: 42 }),
    };

    const mocks = {
        '@angular/core': {
            Component: () => (c) => c,
            Input: () => () => undefined,
            Output: () => () => undefined,
            EventEmitter: class { emit() {} },
            ElementRef: ElementRefToken,
            ChangeDetectorRef: Symbol('ChangeDetectorRef'),
            ApplicationRef: Symbol('ApplicationRef'),
            EnvironmentInjector: Symbol('EnvironmentInjector'),
            createComponent: () => ({ instance: {}, changeDetectorRef: { markForCheck() {} }, destroy() {} }),
            inject: (token) => {
                if (token === ElementRefToken) return { nativeElement: hostElement };
                return { available: true, open: async () => undefined };
            },
        },
        '@angular/router': { Router: Symbol('Router'), NavigationEnd: class {} },
        'rxjs': { Subscription: class {} },
        '@ionic/core': { createAnimation: () => ({}) },
        '@/core/shared.module': { CoreSharedModule: class {} },
        '@/core/constants': { ContextLevel: { COURSE: 'course' } },
        '@directives/collapsible-header': { CoreCollapsibleHeaderDirective: class {} },
        '@static/directives-registry': { CoreDirectivesRegistry: { resolve: () => null } },
        '@services/sites': { CoreSites: { getCurrentSite: () => site, getCurrentSiteId: () => 'site-1' } },
        '@services/navigator': { CoreNavigator: { getCurrentPath: () => '/main/home/course/2836/contents' } },
        '@services/overlays/alerts': { CoreAlerts: { showError: async () => undefined } },
        '@services/overlays/modals': { CoreModals: { openSideModal: async () => undefined } },
        '@features/block/services/block-helper': { CoreBlockHelper: { getCourseBlocks: async () => [] } },
        '@features/block/services/block-delegate': { CoreBlockDelegate: { isBlockSupported: () => true } },
        '@addons/messages/services/messages': { AddonMessages: { isPluginEnabled: async () => true } },
        '@addons/messages/constants': { ADDON_MESSAGES_PAGE_NAME: 'messages', ADDON_MESSAGES_SETTINGS_PAGE_NAME: 'messages', ADDONS_MESSAGES_MENU_FEATURE_NAME: 'messages' },
        '@addons/notifications/constants': { ADDONS_NOTIFICATIONS_MAIN_PAGE_NAME: 'notifications', ADDONS_NOTIFICATIONS_MENU_FEATURE_NAME: 'notifications', ADDONS_NOTIFICATIONS_SETTINGS_PAGE_NAME: 'notifications' },
        '@addons/calendar/constants': { ADDON_CALENDAR_PAGE_NAME: 'calendar', ADDONS_CALENDAR_MENU_FEATURE_NAME: 'calendar' },
        '@addons/badges/constants': { ADDONS_BADGES_USER_MENU_FEATURE_NAME: 'badges' },
        '../academic-calendar/calendar-navigation.service': { IfrnCalendarNavigationService: 'IfrnCalendarNavigationService' },
        '../services_mobile/moodle-site.service': { MoodleSiteService: 'MoodleSiteService' },
        '../services_mobile/suap-profile-browser.service': { SUAP_PROFILE_PAGE: { title: 'Perfil' }, SuapProfileBrowserService: 'SuapProfileBrowserService' },
        '../services_mobile/painel-help-links': { PAINEL_HELP_LINKS: {}, getPainelHelpLink: () => ({ title: 'Ajuda' }) },
        '../mobilemoodle/core_mobile/oauth-profile': { readOAuthProfile: () => null },
        '../services_mobile/ifrn-error-message': { formatIfrnErrorMessage: (_e, fb) => fb },
        '../services_mobile/ifrn-language': {
            IFRN_SUPPORTED_LANGUAGES: [{ code: 'pt-br', label: 'Português' }, { code: 'en', label: 'English' }],
            getIfrnCurrentLanguage: () => currentLang,
            setIfrnUserLanguage: async (lang) => { currentLang = lang; },
        },
        './course-accessibility': { IfrnCourseAccessibilityService: class {} },
        './course-breadcrumb-bar': { IfrnCourseBreadcrumbBarComponent: class {} },
        './course-grades-report': { IfrnCourseGradesReportComponent: class {} },
    };

    const context = {
        exports: {},
        require: (id) => mocks[id] || {},
        URL,
        window: { addEventListener: () => undefined, removeEventListener: () => undefined, matchMedia: () => ({ matches: false }) },
        setTimeout,
        clearTimeout,
        console,
    };
    vm.runInNewContext(ts.transpileModule(
        fs.readFileSync(path.join(courseDir, 'course-header.ts'), 'utf8'),
        { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText, context);

    const header = new context.exports.IfrnCourseHeaderComponent({ init() {}, isEnabled: () => false });
    header.courseId = 2836;

    // 1) Aba "Curso" vira "Conteúdo" em pt-br e "Content" em inglês, sem alterar Participantes/Notas.
    header.syncContentsTabLabel();
    assert.equal(contentsHeading.textContent, 'Conteúdo');
    assert.equal(participantsHeading.textContent, 'Participantes');
    assert.equal(gradesHeading.textContent, 'Notas');

    await header.selectLanguage('en');
    assert.equal(contentsHeading.textContent, 'Content');
    await header.selectLanguage('pt-br');
    assert.equal(contentsHeading.textContent, 'Conteúdo');

    // 2) Primeira aba não anima no carregamento inicial; trocar para Participantes (direita) aplica slide da direita.
    header.syncActiveTabScrollTracking();
    assert.equal(contentsPage.classList.contains('ifrn-tab-enter-from-right'), false);
    assert.equal(contentsPage.classList.contains('ifrn-tab-enter-from-left'), false);

    slides[0].classList.remove('selected');
    slides[1].classList.add('selected');
    activePage = participantsPage;
    header.syncActiveTabScrollTracking();
    assert.equal(participantsPage.classList.contains('ifrn-tab-enter-from-right'), true);

    // 3) Voltar de Participantes para Conteúdo (esquerda) aplica slide da esquerda.
    slides[1].classList.remove('selected');
    slides[0].classList.add('selected');
    activePage = contentsPage;
    header.syncActiveTabScrollTracking();
    assert.equal(contentsPage.classList.contains('ifrn-tab-enter-from-left'), true);

    header.ngOnDestroy();
});

test('abrir link de Ajuda dentro do curso exibe tela de carregamento cancelável até o InAppBrowser ficar pronto', () => {
    const html = fs.readFileSync(path.join(courseDir, 'course-header.html'), 'utf8');
    assert.match(html, /\[isOpen\]="internalPageScreenOpen"/);
    assert.match(html, /<ifrn-course-loading[\s\S]*?'Abrindo ' \+ internalPageTitle \+ '…'/);

    let capturedHandlers;
    let closeCalls = 0;
    const site = {
        getId: () => 'site-1',
        getURL: () => 'https://presencial.ava.ifrn.edu.br',
        isLoggedOut: () => false,
        isFeatureDisabled: () => false,
        getInfo: () => ({ username: '20241014040001', fullname: 'Matheus', userid: 42 }),
    };
    const mocks = {
        '@angular/core': {
            Component: () => (c) => c,
            Input: () => () => undefined,
            Output: () => () => undefined,
            EventEmitter: class { emit() {} },
            ElementRef: Symbol('ElementRef'),
            ChangeDetectorRef: Symbol('ChangeDetectorRef'),
            ApplicationRef: Symbol('ApplicationRef'),
            EnvironmentInjector: Symbol('EnvironmentInjector'),
            createComponent: () => ({ instance: {}, changeDetectorRef: { markForCheck() {} }, destroy() {} }),
            inject: (token) => {
                if (token === 'SuapProfileBrowserService') {
                    return {
                        openPage: (_page, handlers) => { capturedHandlers = handlers; },
                        close: () => { closeCalls += 1; },
                    };
                }
                return { available: true, open: async () => undefined };
            },
        },
        '@angular/router': { Router: Symbol('Router'), NavigationEnd: class {} },
        'rxjs': { Subscription: class {} },
        '@ionic/core': { createAnimation: () => ({}) },
        '@/core/shared.module': { CoreSharedModule: class {} },
        '@/core/constants': { ContextLevel: { COURSE: 'course' } },
        '@directives/collapsible-header': { CoreCollapsibleHeaderDirective: class {} },
        '@static/directives-registry': { CoreDirectivesRegistry: { resolve: () => null } },
        '@services/sites': { CoreSites: { getCurrentSite: () => site, getCurrentSiteId: () => 'site-1' } },
        '@services/navigator': { CoreNavigator: { getCurrentPath: () => '/main/home/course/2836/contents' } },
        '@services/overlays/alerts': { CoreAlerts: { showError: async () => undefined } },
        '@services/overlays/modals': { CoreModals: { openSideModal: async () => undefined } },
        '@features/block/services/block-helper': { CoreBlockHelper: { getCourseBlocks: async () => [] } },
        '@features/block/services/block-delegate': { CoreBlockDelegate: { isBlockSupported: () => true } },
        '@addons/messages/services/messages': { AddonMessages: { isPluginEnabled: async () => true } },
        '@addons/messages/constants': { ADDON_MESSAGES_PAGE_NAME: 'messages', ADDON_MESSAGES_SETTINGS_PAGE_NAME: 'messages', ADDONS_MESSAGES_MENU_FEATURE_NAME: 'messages' },
        '@addons/notifications/constants': { ADDONS_NOTIFICATIONS_MAIN_PAGE_NAME: 'notifications', ADDONS_NOTIFICATIONS_MENU_FEATURE_NAME: 'notifications', ADDONS_NOTIFICATIONS_SETTINGS_PAGE_NAME: 'notifications' },
        '@addons/calendar/constants': { ADDON_CALENDAR_PAGE_NAME: 'calendar', ADDONS_CALENDAR_MENU_FEATURE_NAME: 'calendar' },
        '@addons/badges/constants': { ADDONS_BADGES_USER_MENU_FEATURE_NAME: 'badges' },
        '../academic-calendar/calendar-navigation.service': { IfrnCalendarNavigationService: 'IfrnCalendarNavigationService' },
        '../services_mobile/moodle-site.service': { MoodleSiteService: 'MoodleSiteService' },
        '../services_mobile/suap-profile-browser.service': {
            SUAP_PROFILE_PAGE: { title: 'Perfil SUAP', url: 'https://suap.ifrn.edu.br/comum/minha_conta/', allowedHosts: ['suap.ifrn.edu.br'] },
            SuapProfileBrowserService: 'SuapProfileBrowserService',
        },
        '../services_mobile/painel-help-links': {
            PAINEL_HELP_LINKS: { 'ava-moodle': { title: 'AVA (Moodle)', url: 'https://bit.ly/41734xv', allowedHosts: ['suap.ifrn.edu.br'], allowedUrls: ['https://bit.ly/41734xv'] } },
            getPainelHelpLink: (id) => (id === 'ava-moodle'
                ? { title: 'AVA (Moodle)', url: 'https://bit.ly/41734xv', allowedHosts: ['suap.ifrn.edu.br'], allowedUrls: ['https://bit.ly/41734xv'] }
                : undefined),
        },
        '../mobilemoodle/core_mobile/oauth-profile': { readOAuthProfile: () => null },
        '../services_mobile/ifrn-error-message': { formatIfrnErrorMessage: (_e, fb) => fb },
        '../services_mobile/ifrn-language': {
            IFRN_SUPPORTED_LANGUAGES: [{ code: 'pt-br', label: 'Português' }],
            getIfrnCurrentLanguage: () => 'pt-br',
            setIfrnUserLanguage: async () => undefined,
        },
        './course-accessibility': { IfrnCourseAccessibilityService: class {} },
        './course-breadcrumb-bar': { IfrnCourseBreadcrumbBarComponent: class {} },
        './course-grades-report': { IfrnCourseGradesReportComponent: class {} },
        './ifrn-course-loading.component': { IfrnCourseLoadingComponent: class {} },
    };
    const context = {
        exports: {},
        require: (id) => mocks[id] || {},
        URL,
        window: { addEventListener: () => undefined, removeEventListener: () => undefined, matchMedia: () => ({ matches: false }) },
        console,
    };
    vm.runInNewContext(ts.transpileModule(
        fs.readFileSync(path.join(courseDir, 'course-header.ts'), 'utf8'),
        { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText, context);

    const header = new context.exports.IfrnCourseHeaderComponent({ init() {}, isEnabled: () => false });
    header.courseId = 2836;
    header.helpOpen = true;
    header.openHelpLink('ava-moodle');

    assert.equal(header.helpOpen, false);
    assert.equal(header.internalPageScreenOpen, true);
    assert.equal(header.internalPageTitle, 'AVA (Moodle)');
    assert.equal(header.busy, true);

    capturedHandlers.onReady();
    // Permanece aberto sob o InAppBrowser nativo até onExit para evitar flash/travamento na tela do curso.
    assert.equal(header.internalPageScreenOpen, true);

    capturedHandlers.onExit();
    assert.equal(header.internalPageScreenOpen, false);
    assert.equal(header.busy, false);

    header.openHelpLink('ava-moodle');
    assert.equal(header.internalPageScreenOpen, true);
    header.closeInternalPageScreen();
    assert.equal(closeCalls, 1);
    assert.equal(header.internalPageScreenOpen, false);
    assert.equal(header.busy, false);

    header.ngOnDestroy();
});
