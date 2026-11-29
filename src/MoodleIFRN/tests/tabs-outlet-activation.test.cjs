'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');
const { Subject } = require('rxjs');

function loadTabsOutletClass() {
    const file = 'src/core/components/tabs-outlet/tabs-outlet.ts';
    const source = fs.readFileSync(file, 'utf8');
    const output = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            experimentalDecorators: true,
        },
    }).outputText;

    class CoreTabsBaseStub {
        tabs = [];
        selected;
        isDestroyed = false;
        isCurrentView = true;
        subscriptions = [];
        ngAfterViewInit() {}
        ngOnChanges() {}
        ionViewDidEnter() {}
        ionViewDidLeave() {}
        calculateSlides() {}
        getSelected() { return undefined; }
        tabSelected(tab) { this.selected = tab.id; }
        calculateInitialTab() { return this.tabs[0]; }
        ngOnDestroy() {
            this.isDestroyed = true;
            this.subscriptions.forEach(sub => sub.unsubscribe());
            this.subscriptions = [];
        }
    }

    const mocks = {
        '@angular/core': {
            Component: () => target => target,
            Input: () => () => {},
            CUSTOM_ELEMENTS_SCHEMA: {},
            viewChild: { required: () => () => null },
        },
        '@ionic/angular': {
            IonRouterOutlet: class {},
            IonTabs: class {},
        },
        '@static/utils': { CoreUtils: { getUniqueId: () => '1' } },
        '@angular/router': {},
        '../navbar-buttons/navbar-buttons': { CoreNavBarButtonsComponent: class {} },
        '@services/navigator': {
            CoreNavigator: {
                getCurrentPath: () => '/main/home/courses',
                navigate: async () => true,
            },
        },
        '@classes/tabs': { CoreTabsBaseComponent: CoreTabsBaseStub },
        '@static/directives-registry': { CoreDirectivesRegistry: { resolve: () => null } },
        '@static/path': { CorePath: { pathIsAncestor: () => false } },
        '@/core/base.module': { CoreBaseModule: {} },
        '@directives/fa-icon': { CoreFaIconDirective: class {} },
        '@directives/update-non-reactive-attributes': { CoreUpdateNonReactiveAttributesDirective: class {} },
        '@ionic/core': {},
    };

    const mod = { exports: {} };
    vm.runInNewContext(output, {
        exports: mod.exports,
        module: mod,
        require: id => {
            assert.ok(Object.hasOwn(mocks, id), `Import não simulado: ${id}`);
            return mocks[id];
        },
    }, { filename: file });

    return mod.exports.CoreTabsOutletComponent;
}

function createOutletHarness() {
    const stackDidChange = new Subject();
    const activateEvents = new Subject();
    const deactivateEvents = new Subject();
    let activatedInstance = null;

    const outlet = {
        stackDidChange,
        activateEvents,
        deactivateEvents,
        nativeEl: { querySelectorAll: () => [] },
        get isActivated() {
            return activatedInstance !== null;
        },
        get component() {
            if (!activatedInstance) {
                throw new Error('Outlet is not activated');
            }
            return activatedInstance;
        },
        activateSync(instance) {
            activatedInstance = instance;
        },
        deactivateSync() {
            const prev = activatedInstance;
            activatedInstance = null;
            if (prev) {
                deactivateEvents.next(prev);
            }
        },
    };

    const CoreTabsOutletComponent = loadTabsOutletClass();
    const tabsOutlet = new CoreTabsOutletComponent();
    tabsOutlet.ionTabs = () => ({ outlet });

    return { tabsOutlet, outlet, activateEvents, stackDidChange };
}

test('ativação normal de abas atualiza lastActiveComponent e notifica ionViewDidLeave', async () => {
    const { tabsOutlet, outlet, activateEvents } = createOutletHarness();
    await tabsOutlet.ngAfterViewInit();

    let leaveCallsA = 0;
    let leaveCallsB = 0;
    const tabA = { id: 'tabA', ionViewDidLeave: () => { leaveCallsA++; } };
    const tabB = { id: 'tabB', ionViewDidLeave: () => { leaveCallsB++; } };

    outlet.activateSync(tabA);
    activateEvents.next(tabA);
    assert.equal(tabsOutlet.lastActiveComponent, tabA);

    tabsOutlet.ionViewDidLeave();
    assert.equal(leaveCallsA, 1);

    outlet.deactivateSync();
    outlet.activateSync(tabB);
    activateEvents.next(tabB);
    assert.equal(tabsOutlet.lastActiveComponent, tabB);

    tabsOutlet.ionViewDidLeave();
    assert.equal(leaveCallsA, 1);
    assert.equal(leaveCallsB, 1);
    tabsOutlet.ngOnDestroy();
});

test('outlet desativado antes da resolução de activateEvents não lança erro nem grava instância obsoleta', async () => {
    const { tabsOutlet, outlet, activateEvents } = createOutletHarness();
    await tabsOutlet.ngAfterViewInit();

    let leaveCalls = 0;
    const homeTab = { id: 'home', ionViewDidLeave: () => { leaveCalls++; } };

    // Simula /main/home ativando aba e saindo rapidamente para /login/moodle-open-course no retorno OAuth.
    outlet.activateSync(homeTab);
    outlet.deactivateSync();
    assert.equal(outlet.isActivated, false);
    assert.throws(() => outlet.component, /Outlet is not activated/);

    assert.doesNotThrow(() => activateEvents.next(homeTab));
    assert.equal(tabsOutlet.lastActiveComponent, undefined);

    tabsOutlet.ionViewDidLeave();
    assert.equal(leaveCalls, 0);
    tabsOutlet.ngOnDestroy();
});

test('evento atrasado de activateEvents não sobrescreve lastActiveComponent com instância antiga', async () => {
    const { tabsOutlet, outlet, activateEvents } = createOutletHarness();
    await tabsOutlet.ngAfterViewInit();

    const tabA = { id: 'tabA', ionViewDidLeave() {} };
    const tabB = { id: 'tabB', ionViewDidLeave() {} };

    // Tab A inicia transição assíncrona, mas Tab B ativa antes de Tab A emitir activateEvents.
    outlet.activateSync(tabA);
    outlet.deactivateSync();
    outlet.activateSync(tabB);
    activateEvents.next(tabB);
    assert.equal(tabsOutlet.lastActiveComponent, tabB);

    // Callback atrasado da Tab A chega quando o outlet já está com Tab B.
    assert.doesNotThrow(() => activateEvents.next(tabA));
    assert.equal(tabsOutlet.lastActiveComponent, tabB);
    tabsOutlet.ngOnDestroy();
});

test('retorno rápido do OAuth (/main/home -> /login/moodle-open-course) e volta ao Painel preservam o estado de navegação', async () => {
    const { tabsOutlet, outlet, activateEvents } = createOutletHarness();
    await tabsOutlet.ngAfterViewInit();

    const homeCoursesTab = { name: 'home-courses', ionViewDidLeave() {} };
    let resolveTransition;
    const pendingSetActive = new Promise(resolve => { resolveTransition = resolve; });

    // 1. Retorno OAuth passa brevemente por /main/home; setActive fica pendente.
    outlet.activateSync(homeCoursesTab);
    pendingSetActive.then(() => activateEvents.next(homeCoursesTab));

    // 2. DeepLinkManager redireciona para /login/moodle-open-course desativando o outlet aninhado.
    outlet.deactivateSync();

    // 3. A promise pendente de setActive resolve após a saída de /main/home.
    resolveTransition();
    await pendingSetActive;
    assert.equal(tabsOutlet.lastActiveComponent, undefined);

    // 4. Ao abrir o curso nativo posteriormente e voltar ao Painel, um novo TabsOutlet funciona normalmente.
    const courseContentsTab = { name: 'course-contents', ionViewDidLeave() {} };
    outlet.activateSync(courseContentsTab);
    activateEvents.next(courseContentsTab);
    assert.equal(tabsOutlet.lastActiveComponent, courseContentsTab);

    // 5. Destruição cancela a inscrição e ignora emissões posteriores.
    tabsOutlet.ngOnDestroy();
    outlet.deactivateSync();
    assert.doesNotThrow(() => activateEvents.next(homeCoursesTab));
    assert.equal(tabsOutlet.lastActiveComponent, courseContentsTab);
});
