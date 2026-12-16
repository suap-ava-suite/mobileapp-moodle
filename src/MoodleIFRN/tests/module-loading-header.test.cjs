'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');
const sass = require('sass');
const { JSDOM } = require('jsdom');

const rootDir = path.resolve(__dirname, '../../..');

function loadModuleLoadingHeader(mocks = {}, globals = {}) {
    const filePath = path.join(rootDir, 'src/MoodleIFRN/moodle-course/module-loading-header.ts');
    const transpiled = ts.transpileModule(fs.readFileSync(filePath, 'utf8'), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
    }).outputText;

    const context = {
        exports: {},
        require: (id) => mocks[id] ?? {},
        console,
        setTimeout,
        clearTimeout,
        ...globals,
    };

    vm.runInNewContext(transpiled, context, { filename: filePath });

    return context.exports;
}

test('extractCourseIdFromUrl e isNonQuizModuleUrl identificam módulos, cursos e excluem mod_quiz', () => {
    const mod = loadModuleLoadingHeader();

    assert.equal(mod.extractCourseIdFromUrl('/main/home/mod_resource/2792/15432'), 2792);
    assert.equal(mod.extractCourseIdFromUrl('/main/courses/mod_forum/410/999?foo=bar'), 410);
    assert.equal(mod.extractCourseIdFromUrl('/main/home/course/2792/contents'), 2792);
    assert.equal(mod.extractCourseIdFromUrl('/main/home/mod_page/view?courseId=555'), 555);
    assert.equal(mod.extractCourseIdFromUrl('/login/painel'), 0);

    assert.equal(mod.isNonQuizModuleUrl('/main/home/mod_resource/2792/15432'), true);
    assert.equal(mod.isNonQuizModuleUrl('/main/home/mod_assign/2792/15433'), true);
    assert.equal(mod.isNonQuizModuleUrl('/main/home/mod_quiz/2792/15434'), false);
    assert.equal(mod.isNonQuizModuleUrl('/main/home/course/2792/contents'), false);
});

test('installModuleLoadingHeader monta ifrn-course-header durante carregamento e desmonta quando core-course-module-info fica pronto', async () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const doc = dom.window.document;

    const listeners = [];
    const createdRefs = [];
    let attachedViews = 0;
    let detachedViews = 0;

    class NavigationStart {
        constructor(url) { this.url = url; }
    }
    class NavigationEnd {
        constructor(url) { this.url = url; this.urlAfterRedirects = url; }
    }
    class FakeHeaderComponent {}

    const mod = loadModuleLoadingHeader({
        '@angular/core': {
            createComponent(component, { hostElement }) {
                const inputs = {};
                const ref = {
                    component,
                    hostElement,
                    hostView: { id: createdRefs.length + 1 },
                    instance: inputs,
                    destroyed: false,
                    setInput(key, value) { inputs[key] = value; },
                    changeDetectorRef: { detectChanges() {} },
                    destroy() { this.destroyed = true; },
                };
                createdRefs.push(ref);

                return ref;
            },
        },
        '@angular/router': { NavigationStart, NavigationEnd },
    }, {
        MutationObserver: dom.window.MutationObserver,
    });

    const router = {
        url: '/main/home/course/2792/contents',
        events: {
            subscribe(fn) {
                listeners.push(fn);

                return { unsubscribe() {} };
            },
        },
    };

    const dispose = mod.installModuleLoadingHeader({
        doc,
        router,
        applicationRef: {
            attachView() { attachedViews++; },
            detachView() { detachedViews++; },
        },
        environmentInjector: {},
        isCurrentSiteIfrn: () => true,
        loadHeaderComponent: async () => FakeHeaderComponent,
    });

    // Entra em um recurso (PDF) ainda carregando (sem core-course-module-info)
    const resourcePage = doc.createElement('page-addon-mod-resource-index');
    resourcePage.className = 'ion-page';
    doc.body.appendChild(resourcePage);

    router.url = '/main/home/mod_resource/2792/15432';
    listeners.forEach((fn) => fn(new NavigationEnd(router.url)));
    await new Promise((r) => setTimeout(r, 80));

    assert.equal(createdRefs.length, 1, 'deve montar um ifrn-course-header temporário');
    assert.equal(attachedViews, 1);
    assert.equal(createdRefs[0].instance.courseId, 2792);
    assert.equal(createdRefs[0].instance.showBreadcrumb, false);
    assert.equal(createdRefs[0].instance.moduleContext, true);
    assert.ok(resourcePage.querySelector('ifrn-course-header.ifrn-module-loading-header'));

    // Simula core-course-module-info terminando de carregar com seu cabeçalho definitivo
    const moduleInfo = doc.createElement('core-course-module-info');
    const realHeader = doc.createElement('ifrn-course-header');
    realHeader.setAttribute('data-header-ready', 'true');
    realHeader.setAttribute('data-module-context', 'true');
    moduleInfo.appendChild(realHeader);
    resourcePage.appendChild(moduleInfo);
    await new Promise((r) => setTimeout(r, 30));

    assert.equal(createdRefs[0].destroyed, true, 'deve destruir o cabeçalho temporário sem duplicar');
    assert.equal(detachedViews, 1);
    assert.equal(resourcePage.querySelector('ifrn-course-header.ifrn-module-loading-header'), null);

    // Em mod_quiz não deve montar cabeçalho temporário
    resourcePage.classList.add('ion-page-hidden');
    const quizPage = doc.createElement('page-addon-mod-quiz-index');
    quizPage.className = 'ion-page';
    doc.body.appendChild(quizPage);
    router.url = '/main/home/mod_quiz/2792/99999';
    listeners.forEach((fn) => fn(new NavigationEnd(router.url)));
    await new Promise((r) => setTimeout(r, 80));

    assert.equal(createdRefs.length, 1, 'não deve montar cabeçalho temporário em mod_quiz');

    dispose();
});

test('moodle-course.scss oculta toolbar antiga durante carregamento de conteúdos sem afetar mod_quiz', () => {
    const scssPath = path.join(rootDir, 'src/MoodleIFRN/moodle-course/moodle-course.scss');
    const css = sass.compile(scssPath).css;

    assert.match(css, /html\.ifrn-ava-site\s+page-addon-mod-resource-index\s*>\s*ion-header[\s\S]*?display:\s*none\s*!important/);
    assert.match(css, /html\.ifrn-ava-site\s+page-addon-mod-forum-index\s+core-loading:not\(\.core-loading-loaded\)\s+\.core-loading-container/);
    assert.doesNotMatch(css, /html\.ifrn-ava-site\s+page-addon-mod-quiz-index\s*>\s*ion-header/);

    // Em tela cheia (ex.: H5P Livro Interativo com AndroidEdgeToEdge=true), reserva a área segura superior
    // no próprio core-iframe para que a barra de navegação interna não fique sob a barra de status.
    assert.match(
        css,
        /html\.ifrn-ava-site\s+body\.core-iframe-fullscreen\s+core-iframe\s*\{[^}]*padding-top:\s*calc\(max\(var\(--ion-safe-area-top,\s*0px\),\s*env\(safe-area-inset-top,\s*0px\)\)\s*\+\s*8px\)/,
        'core-iframe em tela cheia deve reservar safe-area-top + respiro para não colar na barra de status',
    );
});
