const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function loadHandoffModule() {
    const filename = path.join(__dirname, '..', 'navigation', 'handoff-loading.ts');
    const componentFilename = path.join(__dirname, '..', 'moodle-course', 'ifrn-course-loading.component.ts');
    const source = fs.readFileSync(filename, 'utf8');
    const javascript = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const elements = new Map();
    const stats = { created: 0, attached: 0, detached: 0, destroyed: 0, detected: 0, messages: [], removedStorage: 0, failCreation: false, mountWarnings: 0 };

    function createElement(tagName) {
        return {
            tagName,
            id: '',
            children: [],
            classList: { add() {}, remove() {} },
            appendChild(child) {
                this.children.push(child);
                elements.set(child.id, child);
                child.remove = () => {
                    this.children = this.children.filter(item => item !== child);
                    elements.delete(child.id);
                };
                return child;
            },
        };
    }

    const document = {
        baseURI: 'file:///data/data/com.moodle.moodlemobile/files/www/index.html',
        documentElement: {
            classList: {
                values: new Set(),
                add(value) { this.values.add(value); },
                remove(value) { this.values.delete(value); },
            },
        },
        body: createElement('body'),
        createElement,
        getElementById: id => elements.get(id) || null,
    };

    class TestComponent {}
    const applicationRef = {
        attachView() { stats.attached++; },
        detachView() { stats.detached++; },
    };
    const environmentInjector = {};
    const module = { exports: {} };
    const requireMock = id => {
        if (id === '@angular/core') {
            return {
                createComponent: (componentClass, options) => {
                    assert.equal(componentClass, TestComponent);
                    assert.equal(options.environmentInjector, environmentInjector);
                    assert.equal(options.hostElement.id, 'ifrn-handoff-loading');
                    stats.created++;
                    if (stats.failCreation) {
                        throw new Error('synthetic creation failure');
                    }
                    const instance = {};
                    return {
                        hostView: {},
                        instance,
                        setInput(name, value) {
                            instance[name] = value;
                            if (name === 'message') { stats.messages.push(value); }
                        },
                        changeDetectorRef: { detectChanges() { stats.detected++; } },
                        destroy() {
                            stats.destroyed++;
                            options.hostElement.remove?.();
                        },
                    };
                },
            };
        }
        if (id === '../moodle-course/ifrn-course-loading.component') {
            return { IfrnCourseLoadingComponent: TestComponent };
        }

        throw new Error(`Unexpected import: ${id}`);
    };

    vm.runInNewContext(javascript, {
        module,
        exports: module.exports,
        require: requireMock,
        document,
        performance: { now: () => 12 },
        sessionStorage: { removeItem() { stats.removedStorage++; } },
        console: { warn() { stats.mountWarnings++; } },
    });

    return { api: module.exports, applicationRef, environmentInjector, document, elements, stats, componentFilename };
}

test('course handoff mounts one Angular component and reuses it for duplicate show calls', () => {
    const { api, applicationRef, environmentInjector, elements, stats } = loadHandoffModule();
    const firstCancel = () => {};
    const secondCancel = () => {};

    api.showHandoffLoading(applicationRef, environmentInjector, {
        courseName: 'Curso sintético', message: 'Preparando disciplina…', onCancel: firstCancel,
    });
    api.showHandoffLoading(applicationRef, environmentInjector, {
        courseName: 'Curso atualizado', message: 'Carregando conteúdo…', onCancel: secondCancel,
    });

    assert.equal(elements.get('ifrn-handoff-loading').tagName, 'ifrn-course-loading');
    assert.equal(stats.created, 1);
    assert.equal(stats.attached, 1);
    assert.equal(stats.detected, 2);
    assert.deepEqual(stats.messages, ['Preparando disciplina…', 'Carregando conteúdo…']);
});

test('course handoff destroys the Angular view and clears only its transient flag', () => {
    const { api, applicationRef, environmentInjector, document, elements, stats } = loadHandoffModule();

    api.showHandoffLoading(applicationRef, environmentInjector, { courseName: '', onCancel() {} });
    api.hideHandoffLoading();

    assert.equal(elements.has('ifrn-handoff-loading'), false);
    assert.equal(stats.detached, 1);
    assert.equal(stats.destroyed, 1);
    assert.equal(stats.removedStorage, 1);
    assert.equal(document.documentElement.classList.values.has('ifrn-native-handoff'), false);
});

test('course handoff failure does not block navigation or leave an overlay behind', () => {
    const { api, applicationRef, environmentInjector, document, elements, stats } = loadHandoffModule();
    stats.failCreation = true;

    assert.doesNotThrow(() => api.showHandoffLoading(applicationRef, environmentInjector, { courseName: '', onCancel() {} }));
    assert.equal(elements.has('ifrn-handoff-loading'), false);
    assert.equal(document.documentElement.classList.values.has('ifrn-native-handoff'), false);
    assert.equal(stats.mountWarnings, 1);
});

test('Marketplace and course handoff share the Panel AVA splash component and gauge animation', () => {
    const { componentFilename } = loadHandoffModule();
    const template = fs.readFileSync(path.join(path.dirname(componentFilename), 'ifrn-course-loading.component.html'), 'utf8');
    const styles = fs.readFileSync(path.join(path.dirname(componentFilename), 'ifrn-course-loading.component.scss'), 'utf8');
    const component = fs.readFileSync(componentFilename, 'utf8');
    const marketplaceTemplate = fs.readFileSync(path.join(__dirname, '..', 'marketplace-ifrn', 'marketplace-ifrn.html'), 'utf8');
    const marketplaceStyles = fs.readFileSync(path.join(__dirname, '..', 'marketplace-ifrn', 'marketplace-ifrn.scss'), 'utf8');
    const bridgeTemplate = fs.readFileSync(path.join(__dirname, '..', 'moodle-open-course', 'moodle-open-course.html'), 'utf8');

    assert.match(template, /ava-splash__gauge-svg/);
    assert.match(template, /ava-splash__gauge-arc/);
    assert.match(template, /ava-splash__logo/);
    assert.match(template, /\{\{ message \}\}/);
    assert.match(template, /\(click\)="requestCancel\(\)"/);
    assert.match(template, /@if \(showCancel\)/);
    assert.match(template, /@if \(courseName\)/);
    assert.match(styles, /animation: ava-spin 1\.1s linear infinite/);
    assert.match(styles, /stroke-dasharray: 68 271/);
    assert.match(styles, /env\(safe-area-inset-top/);
    assert.match(styles, /ava-splash__cancel/);
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'navigation', 'handoff-loading.ts'), 'utf8'),
        /setInput\('showCancel', false\)/,
        'the course handoff does not offer a return-to-panel action while loading');
    assert.match(component, /ChangeDetectionStrategy\.OnPush/);
    assert.match(component, /@Input\(\) message = 'Preparando disciplina/);
    assert.match(component, /signal\(false\)/);
    assert.match(component, /course-loader-first-frame/);
    assert.match(marketplaceTemplate, /<ifrn-course-loading/);
    assert.doesNotMatch(marketplaceTemplate, /ava-splash__gauge-svg/);
    assert.doesNotMatch(marketplaceStyles, /\.ava-splash/);
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'mobilemoodle', 'core_mobile', 'app-status.ts'), 'utf8'),
        /ava-splash__gauge-svg[\s\S]*?ava-splash__gauge-arc/,
        'the shared Angular cover follows the existing AVA splash markup');
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'mobilemoodle', 'static', 'theme', 'ifrn', 'scss', '_splash.scss'), 'utf8'),
        /animation: ava-spin 1\.1s linear infinite/,
        'the same gauge rotation used by the AVA splash is preserved');
    assert.doesNotMatch(bridgeTemplate, /moodle-open-course__silent|moodle-open-course__spinner/);
    assert.match(bridgeTemplate, /<ion-spinner name="crescent" aria-hidden="true"><\/ion-spinner>/,
        'small inline button feedback remains intact');
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'moodle-course', 'moodle-course.scss'), 'utf8'),
        /core-loading\[aria-busy="true"\]/,
        'native in-content Moodle loading indicators remain available');
});

test('Angular course loader invokes cancellation at most once', () => {
    const { componentFilename } = loadHandoffModule();
    const javascript = ts.transpileModule(fs.readFileSync(componentFilename, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const angular = {
        ChangeDetectionStrategy: { OnPush: 1 },
        Component: () => target => target,
        Input: () => () => {},
        signal: initial => {
            let value = initial;
            const read = () => value;
            read.set = next => value = next;
            return read;
        },
    };
    const exports = {};
    vm.runInNewContext(javascript, {
        exports,
        require: id => id === '@angular/core' ? angular : {},
        performance: { now: () => 8 },
        requestAnimationFrame: () => 0,
        cancelAnimationFrame() {},
        console,
    });
    const component = new exports.IfrnCourseLoadingComponent();
    let cancellations = 0;
    component.onCancel = () => cancellations++;

    component.requestCancel();
    component.requestCancel();

    assert.equal(cancellations, 1);
    assert.equal(component.cancellationStarted(), true);
});

test('course handoff cancellation is guarded and returns to the IFRN panel', () => {
    const filename = path.join(__dirname, '..', 'services_mobile', 'moodle-site.service.ts');
    const source = fs.readFileSync(filename, 'utf8');
    const start = source.indexOf('private cancelNativeCourseHandoff(): void {');
    const end = source.indexOf('\n    }', start);
    assert.ok(start >= 0 && end > start, 'expected the handoff cancellation handler');
    const handler = source.slice(start, end);
    assert.match(handler, /cancelCourseOpeningForPanelExit\(\)/);
    assert.match(handler, /dismissCourseRecovery\(\)/);
    assert.match(handler, /redirectToPainelAva\(\)/);
});

test('course return keeps the shared splash visible until the Panel route is active', () => {
    const service = fs.readFileSync(path.join(__dirname, '..', 'services_mobile', 'moodle-site.service.ts'), 'utf8');
    const panel = fs.readFileSync(path.join(__dirname, '..', 'painel', 'painel.ts'), 'utf8');
    const returnStart = service.indexOf('returnToPainelOnCourseExit(shouldNavigate = true): boolean');
    const returnEnd = service.indexOf('\n    }', returnStart);
    const redirectStart = service.indexOf('redirectToPainelAva(): void');
    const redirectEnd = service.indexOf('\n    }', redirectStart);
    const panelEnter = panel.indexOf('ionViewDidEnter(): void');
    const panelEnterEnd = panel.indexOf('\n    }', panelEnter);

    assert.match(service.slice(returnStart, returnEnd), /showNativeCourseHandoff\(undefined, 'Voltando ao Painel AVA…'\)/);
    assert.match(service.slice(redirectStart, redirectEnd), /showNativeCourseHandoff\(undefined, 'Voltando ao Painel AVA…'\)/);
    assert.match(panel.slice(panelEnter, panelEnterEnd), /hideNativeCourseHandoff\(\)/,
        'the shared cover is released by the destination Panel lifecycle');
});

test('Marketplace keeps the shared splash mounted while navigating into the Panel', () => {
    const marketplace = fs.readFileSync(path.join(__dirname, '..', 'marketplace-ifrn', 'marketplace-ifrn.ts'), 'utf8');
    const openPanelStart = marketplace.indexOf('private openPainel(): void');
    const openPanelEnd = marketplace.indexOf('\n    }', openPanelStart);
    const openPanel = marketplace.slice(openPanelStart, openPanelEnd);

    assert.match(openPanel, /showNativeCourseHandoff\(undefined, 'Carregando Painel AVA…'\)/);
    assert.ok(openPanel.indexOf('showNativeCourseHandoff') < openPanel.indexOf('CoreNavigator.navigate'),
        'the shared splash must mount before the Marketplace route is replaced');
});

test('course navigation keeps one IFRN cover through native content readiness', () => {
    const filename = path.join(__dirname, '..', 'services_mobile', 'moodle-site.service.ts');
    const source = fs.readFileSync(filename, 'utf8');
    const navigationMarker = source.indexOf('A rota pode chegar antes dos dados');
    const navigationBranchStart = source.indexOf('{', navigationMarker);
    const navigationBranchEnd = source.indexOf('\n            }', navigationBranchStart);
    assert.ok(navigationMarker >= 0 && navigationBranchStart >= 0 && navigationBranchEnd > navigationBranchStart,
        'expected the course NavigationEnd branch');
    assert.doesNotMatch(source.slice(navigationBranchStart, navigationBranchEnd), /hideNativeCourseHandoff/);

    const openStart = source.indexOf('openCourseById(courseId, attempt =');
    const shellReady = source.indexOf("'course-shell-ready'");
    const readiness = source.indexOf("'course-content-ready'");
    const performPromise = source.indexOf('this.performOpenCourseById(courseId, attempt)', openStart);
    const finalRelease = source.indexOf('this.hideNativeCourseHandoff();', performPromise);
    assert.ok(shellReady >= 0 && readiness > shellReady,
        'the themed shell must be confirmed before the native content readiness stage');
    assert.doesNotMatch(source.slice(shellReady, readiness), /hideHandoffLoading|hideNativeCourseHandoff/,
        'the handoff must not be released between shell and content readiness');
    assert.match(source, /waitForNativeCourseContent\(courseId, attempt\)/);
    assert.match(source, /waitForNativeCourseReadiness\(courseId, attempt, isNativeCourseContentReady\)/);
    assert.ok(performPromise > openStart && finalRelease > performPromise,
        'the handoff must always be cleaned up after the asynchronous opening attempt');
    assert.match(source, /observeNativeCourseProgression/);
});

test('panel mounts the shared course cover before publishing its busy state', () => {
    const filename = path.join(__dirname, '..', 'painel', 'painel.ts');
    const source = fs.readFileSync(filename, 'utf8');
    const handlerStart = source.indexOf('private async handleOpenCourse(');
    const handoff = source.indexOf('this.moodleSite.showNativeCourseHandoff(courseName);', handlerStart);
    const busy = source.indexOf('this.openingCourse = true;', handlerStart);

    assert.ok(handlerStart >= 0 && handoff > handlerStart && busy > handoff,
        'the continuous cover must appear before the panel course card becomes busy');
});

test('course bridge uses the same cover while bootstrapping and connecting the Moodle session', () => {
    const filename = path.join(__dirname, '..', 'moodle-open-course', 'moodle-open-course.ts');
    const source = fs.readFileSync(filename, 'utf8');
    const enter = source.indexOf('async ionViewWillEnter(): Promise<void>');
    const platformReady = source.indexOf('await CorePlatform.ready()', enter);
    const handoff = source.indexOf('this.moodleSite.showNativeCourseHandoff(undefined, \'Preparando disciplina…\')', enter);
    const oauthStart = source.indexOf('private async startOAuthFlow(', enter);
    const oauthHandoff = source.indexOf('this.moodleSite.showNativeCourseHandoff(this.courseName, \'Conectando ao curso…\')', oauthStart);
    const waitingBrowser = source.indexOf("this.phase = 'waiting-browser'", oauthHandoff);
    const openAttempt = source.indexOf('async tryOpenOrPromptConnect', enter);
    const connectBranch = source.indexOf('if (connectIfNeeded)', openAttempt);
    const oauthTransition = source.indexOf('await this.startOAuthFlow();', connectBranch);

    assert.ok(enter >= 0 && handoff > enter && platformReady > handoff,
        'the shared cover must begin before bridge initialization waits');
    assert.ok(oauthHandoff > oauthStart && waitingBrowser > oauthHandoff,
        'the same cover must describe the explicit Moodle connection step');
    assert.ok(openAttempt > enter && connectBranch > openAttempt && oauthTransition > connectBranch);
    assert.doesNotMatch(source.slice(connectBranch, oauthTransition), /hideNativeCourseHandoff/,
        'the connection phase must not tear down the cover between session check and OAuth');
});

test('course SCSS keeps Moodle readiness and shows a static content skeleton without a spinning indicator', () => {
    const styles = fs.readFileSync(path.join(__dirname, '..', 'moodle-course', 'moodle-course.scss'), 'utf8');

    assert.match(styles, /core-course-section\.ifrn-course-progressive-pending/);
    assert.match(styles, /core-course-module\.ifrn-course-progressive-pending/);
    assert.match(styles, /core-course-section\.ifrn-course-progressive-ready/);
    assert.match(styles, /prefers-reduced-motion: reduce/);
    assert.match(styles, /core-loading\[aria-busy="true"\]/);
    assert.match(styles, /\.placeholder\.column > ion-skeleton-text\.placeholder-element/);
    assert.match(styles, /\.placeholder\.listwithicon > ion-item/);
    assert.match(styles, /nth-of-type\(n \+ 4\)/);
    assert.match(styles, /ion-skeleton-text\.skeleton-text-animated[\s\S]*?animation: none/);
    assert.doesNotMatch(styles, /ifrn-course-inline-turn|course-loading__spinner|Carregando conteúdo da disciplina/);
    assert.doesNotMatch(styles, /\.placeholder \{\s*display: none;/);
});
