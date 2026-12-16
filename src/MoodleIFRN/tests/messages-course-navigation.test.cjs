'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');

const rootDir = path.resolve(__dirname, '../../..');

function loadTs(relativePath, mocks = {}) {
    const filePath = path.join(rootDir, relativePath);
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
        URL,
    };

    vm.runInNewContext(transpiled, context, { filename: filePath });

    return context.exports;
}

test('resolveMessagesTabRelativeFallback corrige Contatos e Configurações relativos à aba quando Mensagens abre a partir de um curso', () => {
    const { resolveMessagesTabRelativeFallback } = loadTs('src/MoodleIFRN/navigation/navigation-policy.ts');

    // A partir de Mensagens aberto na aba home -> Contatos e Configurações redirecionam para /main/home/messages/...
    assert.equal(
        resolveMessagesTabRelativeFallback('/main/home/messages/group-conversations', '/main/home/contacts'),
        '/main/home/messages/contacts',
    );
    assert.equal(
        resolveMessagesTabRelativeFallback('/main/home/messages/group-conversations', '/main/home/message-settings'),
        '/main/home/messages/message-settings',
    );

    // Split-view em tablet e aba courses preservam a aba ativa
    assert.equal(
        resolveMessagesTabRelativeFallback('/main/courses/messages/group-conversations/discussion/99', '/main/courses/contacts'),
        '/main/courses/messages/contacts',
    );
    assert.equal(
        resolveMessagesTabRelativeFallback('/main/courses/messages/group-conversations', '/main/courses/message-settings'),
        '/main/courses/messages/message-settings',
    );

    // Sem loop: já sob /messages/ ou na aba nativa /main/messages -> retorna null
    assert.equal(
        resolveMessagesTabRelativeFallback('/main/home/messages/group-conversations', '/main/home/messages/contacts'),
        null,
    );
    assert.equal(
        resolveMessagesTabRelativeFallback('/main/messages/group-conversations', '/main/messages/contacts'),
        null,
    );

    // Fora de Mensagens (ex.: dentro do curso) -> nunca intercepta
    assert.equal(
        resolveMessagesTabRelativeFallback('/main/home/course/123/contents', '/main/home/contacts'),
        null,
    );
    assert.equal(
        resolveMessagesTabRelativeFallback('/main/home/messages/group-conversations', '/main/home/other-route'),
        null,
    );
});

test('provideIfrnNavigationShell não altera MAIN_MENU_TAB_ROUTES e moodle-site.service.ts trata NavigationError de Mensagens', () => {
    const guardSource = fs.readFileSync(path.join(rootDir, 'src/MoodleIFRN/navigation/navigation.guard.ts'), 'utf8');
    assert.doesNotMatch(
        guardSource,
        /CoreMainMenuTabRoutingModule/,
        'navigation.guard.ts não deve injetar rotas em MAIN_MENU_TAB_ROUTES (evita recursão em messages-lazy.module)',
    );

    const moodleSiteSource = fs.readFileSync(
        path.join(rootDir, 'src/MoodleIFRN/services_mobile/moodle-site.service.ts'),
        'utf8',
    );
    assert.match(moodleSiteSource, /event instanceof NavigationError/);
    assert.match(moodleSiteSource, /resolveMessagesTabRelativeFallback\(this\.router\.url,\s*event\.url\)/);
    assert.match(moodleSiteSource, /CoreNavigator\.navigate\(messagesFallback\)/);
});

test('ifrnMainMenuGuard redireciona lupa de Mensagens/Contatos para /main/<aba>/messages/search sem interferir na busca global', () => {
    const policy = loadTs('src/MoodleIFRN/navigation/navigation-policy.ts');
    const RouterToken = Symbol('Router');
    const MoodleSiteService = Symbol('MoodleSiteService');

    const router = {
        url: '/main/home/messages/group-conversations',
        createUrlTree: (commands) => ({ commands }),
    };
    const service = {
        isCurrentSiteIfrn: () => true,
        getCourseRecoveryTarget: () => null,
        isIdentityMismatchPending: () => false,
        blockLandingDuringCourseResume: () => false,
        isNativeCourseHandoffActive: () => false,
        returnToPainelOnCourseExit: () => false,
        hasAuthenticatedPainel: () => true,
        showNativeCourseHandoff() {},
        hideNativeCourseHandoff() {},
    };

    const { ifrnMainMenuGuard } = loadTs('src/MoodleIFRN/navigation/navigation.guard.ts', {
        '@angular/core': {
            inject: (token) => (token === RouterToken ? router : service),
            provideAppInitializer: (fn) => fn,
        },
        '@angular/router': { Router: RouterToken },
        '@/MoodleIFRN/services_mobile/moodle-site.service': { MoodleSiteService },
        './suap-entry-state': { readNativeSuapEntry: () => null },
        './navigation-policy': policy,
    });

    // De Mensagens (lista) -> lupa tenta /main/home/search -> redireciona para /main/home/messages/search
    router.url = '/main/home/messages/group-conversations';
    assert.deepEqual([...ifrnMainMenuGuard({}, { url: '/main/home/search' }).commands], ['/main/home/messages/search']);

    // De Contatos -> lupa tenta /main/home/search -> redireciona para /main/home/messages/search
    router.url = '/main/home/messages/contacts';
    assert.deepEqual([...ifrnMainMenuGuard({}, { url: '/main/home/search' }).commands], ['/main/home/messages/search']);

    // De split-view em tablet na aba courses -> redireciona preservando a aba
    router.url = '/main/courses/messages/group-conversations/discussion/99';
    assert.deepEqual([...ifrnMainMenuGuard({}, { url: '/main/courses/search' }).commands], ['/main/courses/messages/search']);

    // Já na rota final /main/home/messages/search -> não redireciona (sem loop)
    router.url = '/main/home/messages/group-conversations';
    assert.equal(ifrnMainMenuGuard({}, { url: '/main/home/messages/search' }), true);

    // Na aba nativa /main/messages -> não redireciona
    router.url = '/main/messages/group-conversations';
    assert.equal(ifrnMainMenuGuard({}, { url: '/main/messages/search' }), true);

    // A partir de um curso (fora de Mensagens) -> preserva a busca global /main/home/search
    router.url = '/main/home/course/123';
    assert.equal(ifrnMainMenuGuard({}, { url: '/main/home/search' }), true);

    // Em site não IFRN -> não interfere
    router.url = '/main/home/messages/group-conversations';
    service.isCurrentSiteIfrn = () => false;
    assert.equal(ifrnMainMenuGuard({}, { url: '/main/home/search' }), true);
});
