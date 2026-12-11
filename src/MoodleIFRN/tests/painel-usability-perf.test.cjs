'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

function load(relative, mocks = {}) {
    const filename = path.join(root, relative);
    const exports = {};
    const code = ts.transpileModule(read(relative), {
        fileName: filename,
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            experimentalDecorators: true,
            useDefineForClassFields: false,
        },
    }).outputText;

    vm.runInNewContext(code, {
        exports,
        module: { exports },
        require: id => {
            if (id in mocks) {
                return mocks[id];
            }
            throw new Error('Unexpected import in test: ' + id);
        },
        URL,
        Intl,
        console,
        queueMicrotask,
        setTimeout,
        clearTimeout,
        get document() { return globalThis.document; },
        get window() { return globalThis.window; },
        get sessionStorage() { return globalThis.sessionStorage; },
        get localStorage() { return globalThis.localStorage; },
    }, { filename });

    return exports;
}

const courseTarget = load('mobilemoodle/core_mobile/course-target.ts');
const filters = load('painel/painel-filters.ts');
const modelApi = load('painel/painel-native-model.ts', {
    '../mobilemoodle/core_mobile/course-target': courseTarget,
    './painel-filters': filters,
});
const favouritesApi = load('mobilemoodle/core_mobile/course-favourites.ts');
const progressModel = load('academic-progress/progress-model.ts');
const progressStore = load('academic-progress/progress-store.ts', {
    './progress-model': progressModel,
});

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });

    return { promise, resolve, reject };
}

/**
 * Gera disciplinas fictícias divididas entre AVA Acadêmico e AVA Presencial,
 * incluindo duas disciplinas com o mesmo ID numérico (42) em ambientes distintos.
 */
function buildSyntheticDashboard(
    accountIdentity,
    displayName = 'Estudante Teste',
    count = 40,
    progressA42 = 70,
    progressP42 = 35,
) {
    const diarios = [
        {
            id: 42,
            fullname: 'Algoritmos e Programação (Acadêmico)',
            shortname: '20261.1.01404.1M.ALG.1001',
            viewurl: 'https://academico.ava.ifrn.edu.br/course/view.php?id=42',
            ambiente: { id: 1, titulo: 'Acadêmico' },
            disciplina: { id: 4201, descricao: 'Algoritmos e Programação (Acadêmico)', sigla: 'ALG' },
            curso: { codigo: '01404', nome: 'TADS' },
            turma_ano_periodo: '2026.1',
            is_enrolled: true,
            visible: true,
            progress: progressA42,
            hasprogress: true,
            isfavourite: true,
        },
        {
            id: 42,
            fullname: 'Redes de Computadores (Presencial)',
            shortname: '20261.2.01404.1M.RED.1002',
            viewurl: 'https://presencial.ava.ifrn.edu.br/course/view.php?id=42',
            ambiente: { id: 2, titulo: 'Presencial' },
            disciplina: { id: 4202, descricao: 'Redes de Computadores (Presencial)', sigla: 'RED' },
            curso: { codigo: '01404', nome: 'TADS' },
            turma_ano_periodo: '2026.1',
            is_enrolled: true,
            visible: true,
            progress: progressP42,
            hasprogress: true,
            isfavourite: false,
        },
    ];

    for (let index = 2; index < count; index++) {
        const isAcademic = index % 2 === 0;
        const courseId = 100 + index;
        const host = isAcademic ? 'academico.ava.ifrn.edu.br' : 'presencial.ava.ifrn.edu.br';
        diarios.push({
            id: courseId,
            fullname: `Disciplina Fictícia ${index + 1}`,
            shortname: `20261.${(index % 4) + 1}.01404.1M.DISC${index}.${1000 + index}`,
            viewurl: `https://${host}/course/view.php?id=${courseId}`,
            ambiente: { id: isAcademic ? 1 : 2, titulo: isAcademic ? 'Acadêmico' : 'Presencial' },
            disciplina: { id: 5000 + index, descricao: `Disciplina Fictícia ${index + 1}`, sigla: `D${index}` },
            curso: { codigo: '01404', nome: 'TADS' },
            turma_ano_periodo: '2026.1',
            is_enrolled: true,
            visible: true,
            progress: (index * 7) % 101,
            hasprogress: true,
            isfavourite: false,
        });
    }

    return modelApi.buildNativePainelModel(
        {
            ambientes: [{ id: 1, label: 'Acadêmico' }, { id: 2, label: 'Presencial' }],
            diarios,
            coordenacoes: [],
            autoinscricoes: [],
        },
        { nome_exibicao: displayName },
        accountIdentity,
    );
}

async function mountPainelWithProgress(t, initialModel, options = {}) {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://localhost/' });
    const names = ['window', 'document', 'Node', 'Element', 'HTMLElement', 'Event', 'navigator', 'sessionStorage', 'localStorage'];
    const previous = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
    for (const name of names) {
        Object.defineProperty(globalThis, name, { configurable: true, value: dom.window[name] });
    }
    const setOwnerStorage = owner => {
        if (owner) {
            dom.window.sessionStorage.setItem('ifrn_username', owner);
            dom.window.sessionStorage.setItem('ifrn_painel_owner', owner);
        } else {
            dom.window.sessionStorage.removeItem('ifrn_username');
            dom.window.sessionStorage.removeItem('ifrn_painel_owner');
        }
    };
    setOwnerStorage(initialModel?.accountIdentity || '');

    let TestBed;
    let angular;
    t.after(() => {
        TestBed?.resetTestEnvironment();
        angular?.destroyPlatform();
        for (const [name, descriptor] of previous) {
            if (descriptor) {
                Object.defineProperty(globalThis, name, descriptor);
            } else {
                delete globalThis[name];
            }
        }
        dom.window.close();
    });

    await import('@angular/compiler');
    angular = await import('@angular/core');
    const testing = await import('@angular/platform-browser-dynamic/testing');
    ({ TestBed } = await import('@angular/core/testing'));
    TestBed.initTestEnvironment(testing.BrowserDynamicTestingModule, testing.platformBrowserDynamicTesting());

    const stats = {
        watchCalls: 0,
        releaseCalls: 0,
        watchedTargets: [],
        isFavouriteCalls: 0,
    };

    let ProgressServiceClass;
    if (options.realProgressService) {
        const { IfrnAcademicProgressService } = load('academic-progress/progress.service.ts', {
            '@angular/core': {
                ...angular,
                inject: token => {
                    if (token === 'MoodleSiteService') {
                        return options.realProgressService.moodle;
                    }

                    return options.realProgressService.router;
                },
            },
            '@angular/router': { NavigationEnd: class {}, Router: 'Router' },
            '@services/sites': {
                CoreSites: options.realProgressService.CoreSites,
                CoreSitesReadingStrategy: { ONLY_NETWORK: 'only-network' },
            },
            '@features/course/services/course': { CoreCourse: { getActivitiesCompletionStatus: async () => [] } },
            '@features/courses/services/courses': { CoreCourses: options.realProgressService.CoreCourses },
            '@features/course/services/course-completion': {
                CoreCourseCompletion: { isCompletionEnabledInSite: () => true },
            },
            '@features/course/constants': {
                CORE_COURSE_AUTO_SYNCED: 'auto_synced',
                CORE_COURSE_PROGRESS_UPDATED_EVENT: 'progress_updated',
            },
            '@static/events': {
                CoreEvents: {
                    MANUAL_COMPLETION_CHANGED: 'manual',
                    COMPLETION_MODULE_VIEWED: 'viewed',
                    LOGIN: 'login',
                    SITE_UPDATED: 'site_updated',
                    LOGOUT: 'logout',
                    SESSION_EXPIRED: 'session_expired',
                    on: () => ({ off: () => undefined }),
                },
            },
            '../services_mobile/moodle-site.service': { MoodleSiteService: 'MoodleSiteService' },
            './progress-store': progressStore,
            './progress-model': progressModel,
        });
        ProgressServiceClass = class extends IfrnAcademicProgressService {
            watch(courseId, siteUrl, details, emit) {
                stats.watchCalls++;
                stats.watchedTargets.push(`${siteUrl}:${courseId}`);
                const release = super.watch(courseId, siteUrl, details, emit);

                return () => {
                    stats.releaseCalls++;
                    release();
                };
            }
        };
    } else {
        ProgressServiceClass = class {
            watch(courseId, siteUrl, _details, emit) {
                stats.watchCalls++;
                stats.watchedTargets.push(`${siteUrl}:${courseId}`);
                emit(null);

                return () => {
                    stats.releaseCalls++;
                };
            }
        };
    }

    const { IfrnAcademicProgressComponent } = load('academic-progress/progress.component.ts', {
        '@angular/core': {
            ...angular,
            Component: metadata => {
                const { templateUrl, ...inline } = metadata;
                delete inline.styleUrls;

                return angular.Component({
                    ...inline,
                    imports: [],
                    schemas: [angular.CUSTOM_ELEMENTS_SCHEMA],
                    template: read('academic-progress/' + templateUrl),
                });
            },
        },
        '@/core/shared.module': { CoreSharedModule: class {} },
        './progress.service': { IfrnAcademicProgressService: ProgressServiceClass },
        './progress-model': progressModel,
    });

    const { PainelNativeComponent } = load('painel/painel-native.ts', {
        '@angular/core': {
            ...angular,
            input: angular.signal,
            Component: metadata => {
                const { templateUrl, ...inline } = metadata;
                delete inline.styleUrls;

                return angular.Component({
                    ...inline,
                    imports: [IfrnAcademicProgressComponent],
                    schemas: [angular.CUSTOM_ELEMENTS_SCHEMA],
                    template: read('painel/' + templateUrl),
                });
            },
        },
        '@/core/shared.module': { CoreSharedModule: class {} },
        './painel-filters': filters,
        './painel-native-model': modelApi,
        '../academic-progress/progress.component': { IfrnAcademicProgressComponent },
        '../mobilemoodle/core_mobile/course-favourites': {
            createCourseFavourites: () => {
                const real = favouritesApi.createCourseFavourites();

                return {
                    ...real,
                    isFavourite: course => {
                        stats.isFavouriteCalls++;

                        return real.isFavourite(course);
                    },
                };
            },
        },
        '../services_mobile/painel-help-links': {
            PAINEL_HELP_LINKS: {
                'central-ajuda': { title: 'Central de Ajuda' },
                'ava-moodle': { title: 'Suporte AVA Moodle' },
            },
        },
    });

    const progressServiceInstance = new ProgressServiceClass();
    TestBed.configureTestingModule({
        imports: [PainelNativeComponent],
        providers: [
            { provide: ProgressServiceClass, useValue: progressServiceInstance },
            angular.provideZonelessChangeDetection(),
        ],
    });
    const fixture = TestBed.createComponent(PainelNativeComponent);
    const element = fixture.nativeElement;
    const update = (value, explicitOwner) => {
        const owner = explicitOwner !== undefined ? explicitOwner : (value?.accountIdentity || '');
        setOwnerStorage(owner);
        fixture.componentInstance.data.set(value);
        fixture.detectChanges();
    };
    update(initialModel);

    return { dom, fixture, element, update, stats };
}

test('revalidações da mesma conta no Painel com 40 disciplinas (ID 42 em dois AVAs) preservam watches, evitam isFavourite repetido e tratam identidade ausente', async t => {
    const accountAInitial = buildSyntheticDashboard('20241014040001', 'Estudante', 40);
    const { element, update, stats } = await mountPainelWithProgress(t, accountAInitial);

    assert.equal(element.querySelectorAll('.painel-card').length, 40);
    assert.equal(stats.watchCalls, 40, 'montagem inicial cria exatamente 1 watch por cartão');
    assert.equal(stats.releaseCalls, 0);
    assert.ok(stats.watchedTargets.includes('https://academico.ava.ifrn.edu.br:42'));
    assert.ok(stats.watchedTargets.includes('https://presencial.ava.ifrn.edu.br:42'));

    const favButtons = element.querySelectorAll('.painel-card-favourite');
    assert.equal(favButtons[0].getAttribute('aria-pressed'), 'true');
    assert.equal(favButtons[1].getAttribute('aria-pressed'), 'false');
    assert.equal(stats.isFavouriteCalls, 40, 'isFavourite chamado exatamente 1x por cartão');

    // Revalidações da MESMA conta (ionViewDidEnter + applyProfileRefresh)
    update(buildSyntheticDashboard('20241014040001', 'Estudante', 40));
    update(buildSyntheticDashboard('20241014040001', 'Maria Silva', 40));
    assert.equal(stats.watchCalls, 40);
    assert.equal(stats.releaseCalls, 0);

    // Troca de conta (Conta A -> Conta B) desmonta e recria os 40 watches
    update(buildSyntheticDashboard('20241014040002', 'João Souza', 40));
    assert.equal(stats.releaseCalls, 40);
    assert.equal(stats.watchCalls, 80);

    // Saída (data = null) desmonta todos os watches; reentrada cria novos sem reaproveitar os anteriores
    update(null, '');
    assert.equal(stats.releaseCalls, 80);
    assert.equal(element.querySelectorAll('.painel-card').length, 0);

    update(buildSyntheticDashboard('20241014040001', 'Maria Silva', 40));
    assert.equal(stats.watchCalls, 120);
    assert.equal(stats.releaseCalls, 80);

    // Identidade ausente (accountIdentity undefined): fallback por referência recria watches a cada novo modelo
    const anon1 = buildSyntheticDashboard(undefined, 'Estudante', 4);
    const anon2 = buildSyntheticDashboard(undefined, 'Estudante', 4);
    assert.equal(anon1.accountIdentity, undefined);
    update(anon1, '');
    const watchesAfterAnon1 = stats.watchCalls;
    const releasesAfterAnon1 = stats.releaseCalls;
    update(anon2, '');
    assert.equal(stats.releaseCalls, releasesAfterAnon1 + 4, 'sem accountIdentity desmonta os 4 watches antigos');
    assert.equal(stats.watchCalls, watchesAfterAnon1 + 4, 'sem accountIdentity cria 4 novos watches');
});

test('IfrnAcademicProgressService real: resposta atrasada da Conta A não aparece na Conta B, nem vaza entre ID 42 Acadêmico e Presencial, nem sobrevive à saída/reentrada', async t => {
    let activeSite = {
        id: 'site-acad-a',
        userId: 101,
        url: 'https://academico.ava.ifrn.edu.br',
        loggedOut: false,
    };
    const pendingBySite = new Map();
    const userCourseCalls = [];
    const CoreSites = {
        getCurrentSite: () => (activeSite ? {
            getId: () => activeSite.id,
            getUserId: () => activeSite.userId,
            getURL: () => activeSite.url,
            isLoggedOut: () => activeSite.loggedOut,
        } : null),
        getCurrentSiteId: () => activeSite?.id || '',
        getSite: async id => ({
            getId: () => id,
            getUserId: () => activeSite?.userId || 0,
            getURL: () => activeSite?.url || '',
        }),
    };
    const CoreCourses = {
        getUserCourses: (_unused, siteId) => {
            const d = deferred();
            userCourseCalls.push(siteId);
            const list = pendingBySite.get(siteId) ?? [];
            list.push(d);
            pendingBySite.set(siteId, list);

            return d.promise;
        },
    };
    const router = {
        url: '/login/painel',
        events: { subscribe: () => ({ unsubscribe: () => undefined }) },
    };
    const moodle = {
        hasMatchingPresencialSession: url => !!activeSite && activeSite.url === url,
    };

    const { fixture, element, update, stats } = await mountPainelWithProgress(
        t,
        buildSyntheticDashboard('20241014040001', 'Conta A', 2, 70, 35),
        { realProgressService: { CoreSites, CoreCourses, router, moodle } },
    );
    const flush = async () => {
        await Promise.resolve();
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
    };
    await flush();

    // Apenas o curso 42 do Acadêmico consultou o site-acad-a; o 42 do Presencial mantém o agregado 35%
    assert.deepEqual(userCourseCalls, ['site-acad-a']);
    const percentages = () => Array.from(element.querySelectorAll('ifrn-academic-progress'), el => el.textContent.replace(/\s+/g, ' ').trim());

    // Revalidação da MESMA Conta A NÃO recria watches nem dispara segunda consulta enquanto a primeira está pendente
    update(buildSyntheticDashboard('20241014040001', 'Conta A Verificada', 2, 70, 35));
    await flush();
    assert.equal(stats.watchCalls, 2);
    assert.equal(stats.releaseCalls, 0);
    assert.deepEqual(userCourseCalls, ['site-acad-a']);

    // Troca para Conta B ANTES de a requisição atrasada da Conta A resolver
    const lateRequestA = pendingBySite.get('site-acad-a')[0];
    activeSite = {
        id: 'site-acad-b',
        userId: 202,
        url: 'https://academico.ava.ifrn.edu.br',
        loggedOut: false,
    };
    update(buildSyntheticDashboard('20241014040002', 'Conta B', 2, 12, 22));
    await flush();

    // Resposta atrasada da Conta A chega com 99% DEPOIS que a Conta B já está aberta
    lateRequestA.resolve([{ id: 42, progress: 99, enablecompletion: true, completionusertracked: true }]);
    await flush();

    // Conta B NÃO pode exibir 99% da Conta A
    assert.ok(!percentages().some(text => text.includes('99%')), `progresso atrasado da Conta A vazou para Conta B: ${percentages().join(' | ')}`);

    // Resolve resposta real da Conta B (18% no curso 42 Acadêmico; 42 Presencial segue isolado em 22%)
    pendingBySite.get('site-acad-b')[0].resolve([{ id: 42, progress: 18, enablecompletion: true, completionusertracked: true }]);
    await flush();
    const afterB = percentages();
    assert.ok(afterB[0].includes('18%'), `curso 42 Acadêmico da Conta B deve mostrar 18%, obteve: ${afterB[0]}`);
    assert.ok(afterB[1].includes('22%'), `curso 42 Presencial da Conta B deve manter 22% sem herdar 18% do Acadêmico, obteve: ${afterB[1]}`);

    // Saída (logout) e reentrada na Conta B sem resposta ainda NÃO podem reaproveitar o 18% em cache da sessão anterior
    update(null, '');
    await flush();
    update(buildSyntheticDashboard('20241014040002', 'Conta B', 2, 50, 22));
    await flush();
    const afterReentry = percentages();
    assert.ok(!afterReentry[0].includes('18%'), `reentrada após logout reaproveitou cache 18% antigo: ${afterReentry[0]}`);
});

test('gavetas Acessibilidade, Ajuda e Perfil: Tab/Shift+Tab, Escape, backdrop, retorno de foco e isolamento fora de #main-content', async t => {
    const model = buildSyntheticDashboard('20241014040001', 'Maria Silva', 4);
    const { dom, fixture, element } = await mountPainelWithProgress(t, model);
    const main = element.querySelector('#main-content');
    const a11yTrigger = element.querySelector('button[aria-label="Acessibilidade"]');
    const helpTrigger = element.querySelector('button[aria-label="Ajuda"]');
    const profileTrigger = element.querySelector('.ifrn-panel-header__user');

    assert.ok(main && a11yTrigger && helpTrigger && profileTrigger);

    // Verifica que os controles do cabeçalho estão dentro de #main-content e que não há botões soltos fora dele quando fechado
    assert.equal(main.contains(a11yTrigger), true);
    assert.equal(main.contains(helpTrigger), true);
    assert.equal(main.contains(profileTrigger), true);
    assert.equal(a11yTrigger.getAttribute('aria-haspopup'), 'dialog');
    assert.equal(a11yTrigger.getAttribute('aria-expanded'), 'false');
    assert.equal(helpTrigger.getAttribute('aria-haspopup'), 'dialog');
    assert.equal(helpTrigger.getAttribute('aria-expanded'), 'false');
    assert.equal(profileTrigger.getAttribute('aria-haspopup'), 'dialog');
    assert.equal(profileTrigger.getAttribute('aria-expanded'), 'false');

    const assertOnlyDialogFocusable = dialog => {
        assert.equal(main.hasAttribute('inert'), true, '#main-content deve estar inert');
        assert.equal(main.getAttribute('aria-hidden'), 'true', '#main-content deve estar aria-hidden');
        const allButtons = Array.from(element.querySelectorAll('button, a[href], input, select, textarea'));
        for (const control of allButtons) {
            if (!dialog.contains(control)) {
                assert.ok(
                    control.closest('[inert]'),
                    `controle fora do diálogo ficou acessível sem ancestral inert: ${control.outerHTML.slice(0, 80)}`,
                );
            }
        }
    };

    const dispatchTab = (target, shiftKey = false) => {
        const event = new dom.window.KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        fixture.detectChanges();

        return event;
    };

    // 1) Acessibilidade: foco entra no ✕, Tab/Shift+Tab cicla dentro da gaveta, Escape fecha e devolve foco (removendo inert antes do focus)
    a11yTrigger.focus();
    a11yTrigger.click();
    fixture.detectChanges();

    const a11yDialog = element.querySelector('.sidebar-modal__panel');
    assert.ok(a11yDialog);
    assertOnlyDialogFocusable(a11yDialog);
    const a11yFocusables = Array.from(a11yDialog.querySelectorAll('button:not(:disabled)'));
    assert.equal(dom.window.document.activeElement, a11yFocusables[0], 'foco inicial no ✕ de Acessibilidade');

    // Shift+Tab no primeiro elemento vai para o último (Zoom)
    const shiftTabA11y = dispatchTab(a11yFocusables[0], true);
    assert.equal(shiftTabA11y.defaultPrevented, true);
    assert.equal(dom.window.document.activeElement, a11yFocusables[a11yFocusables.length - 1]);

    // Tab no último elemento volta para o primeiro (✕)
    const tabA11y = dispatchTab(a11yFocusables[a11yFocusables.length - 1], false);
    assert.equal(tabA11y.defaultPrevented, true);
    assert.equal(dom.window.document.activeElement, a11yFocusables[0]);

    // Escape remove inert antes do focus() e devolve foco ao botão Acessibilidade
    let inertDuringFocus = null;
    const origFocusA11y = a11yTrigger.focus.bind(a11yTrigger);
    a11yTrigger.focus = opts => {
        inertDuringFocus = main.hasAttribute('inert');

        return origFocusA11y(opts);
    };
    dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    assert.equal(inertDuringFocus, false, 'inert deve ser removido antes de chamar focus() no gatilho');
    assert.equal(a11yTrigger.getAttribute('aria-expanded'), 'false');
    assert.equal(dom.window.document.activeElement, a11yTrigger);

    // 2) Ajuda: Tab/Shift+Tab cicla dentro da gaveta; clique no backdrop fecha e devolve foco ao botão Ajuda
    helpTrigger.focus();
    helpTrigger.click();
    fixture.detectChanges();

    const helpDialog = element.querySelector('.sidebar-modal__panel');
    assertOnlyDialogFocusable(helpDialog);
    const helpFocusables = Array.from(helpDialog.querySelectorAll('button:not(:disabled)'));
    assert.equal(dom.window.document.activeElement, helpFocusables[0]);
    dispatchTab(helpFocusables[0], true);
    assert.equal(dom.window.document.activeElement, helpFocusables[helpFocusables.length - 1]);
    dispatchTab(helpFocusables[helpFocusables.length - 1], false);
    assert.equal(dom.window.document.activeElement, helpFocusables[0]);

    element.querySelector('.sidebar-modal__backdrop').click();
    fixture.detectChanges();
    assert.equal(helpTrigger.getAttribute('aria-expanded'), 'false');
    assert.equal(main.hasAttribute('inert'), false);
    assert.equal(dom.window.document.activeElement, helpTrigger, 'clique no backdrop deve devolver foco ao botão Ajuda');

    // 3) Perfil: Tab/Shift+Tab cicla, busy() desabilita Perfil no SUAP, botão ✕ fecha e devolve foco ao botão Perfil
    profileTrigger.focus();
    profileTrigger.click();
    fixture.detectChanges();

    const profileDialog = element.querySelector('.sidebar-modal__panel');
    assertOnlyDialogFocusable(profileDialog);
    const profileFocusables = Array.from(profileDialog.querySelectorAll('button:not(:disabled)'));
    assert.equal(dom.window.document.activeElement, profileFocusables[0]);
    dispatchTab(profileFocusables[0], true);
    assert.equal(dom.window.document.activeElement, profileFocusables[profileFocusables.length - 1]);
    dispatchTab(profileFocusables[profileFocusables.length - 1], false);
    assert.equal(dom.window.document.activeElement, profileFocusables[0]);

    fixture.componentInstance.busy.set(true);
    fixture.detectChanges();
    assert.equal(element.querySelector('.profile-drawer__link').disabled, true);
    fixture.componentInstance.busy.set(false);
    fixture.detectChanges();

    profileFocusables[0].click();
    fixture.detectChanges();
    assert.equal(profileTrigger.getAttribute('aria-expanded'), 'false');
    assert.equal(main.hasAttribute('inert'), false);
    assert.equal(dom.window.document.activeElement, profileTrigger);
});
