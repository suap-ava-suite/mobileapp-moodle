'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');
const sass = require('sass');

const {
    patchNavigatorStoredParamsSource,
    patchCourseContentsGuardSource,
} = require('../patch-moodle-ifrn.js');

const projectRoot = path.resolve(__dirname, '../../..');
const navigatorPath = path.join(projectRoot, 'src/core/services/navigator.ts');
const contentsPath = path.join(projectRoot, 'src/core/features/course/pages/contents/contents.ts');
const moodleCourseScssPath = path.join(projectRoot, 'src/MoodleIFRN/moodle-course/moodle-course.scss');
const moodleSiteServicePath = path.join(projectRoot, 'src/MoodleIFRN/services_mobile/moodle-site.service.ts');

test('CoreNavigatorService preserva objetos de storedParams (param-N) em leituras repetidas mesmo com snapshot congelado', () => {
    let activeRootRoute = null;
    class FakeActivatedRoute {}
    class FakeActivatedRouteSnapshot {}
    const mocks = {
        '@angular/core': { Injectable: () => (c) => c },
        '@angular/router': { ActivatedRoute: FakeActivatedRoute, ActivatedRouteSnapshot: FakeActivatedRouteSnapshot },
        '@ionic/angular': {},
        '@ionic/angular/common/providers/nav-controller': {},
        '@singletons': {
            makeSingleton: (Ctor) => Ctor,
            NavController: { navigateRoot: async () => true, navigateForward: async () => true, pop: async () => undefined },
            Router: {
                get url() { return '/main/home/course/42/contents'; },
                get routerState() { return { root: activeRootRoute }; },
            },
        },
        '@services/sites': { CoreSites: {}, NO_SITE_ID: 'no-site' },
        '@services/platform': { CorePlatform: { isMobile: () => true } },
        '@services/screen': { CoreScreen: { isMobile: true } },
        '@features/mainmenu/services/mainmenu': { CoreMainMenu: {} },
        '@features/mainmenu/services/mainmenu-delegate': { CoreMainMenuDelegate: {} },
        '@static/object': { CoreObject: { withoutEmpty: (v) => v, isEmpty: () => false, basicLeftCompare: () => false } },
        '@static/text': { CoreText: { parseJSON: JSON.parse, matchesGlob: () => false } },
        '@static/path': { CorePath: { resolveRelativePath: (_c, p) => p } },
        '@static/url': { CoreUrl: { removeUrlParts: (u) => u }, CoreUrlPartNames: { Query: 'q', Fragment: 'f' } },
        '@static/utils': { CoreUtils: { isTrueOrOne: (v) => v === '1' || v === 'true', isFalseOrZero: (v) => v === '0' || v === 'false' } },
        '@static/promise-utils': { CorePromiseUtils: { ignoreErrors: (p) => p } },
        '@classes/errors/error': { CoreError: Error },
        '@classes/errors/siteerror': { CoreSiteError: Error },
        '@classes/promised-value': { CorePromisedValue: class {} },
        '@features/mainmenu/constants': {},
        '@static/events': { CoreEvents: {} },
    };

    const js = ts.transpileModule(fs.readFileSync(navigatorPath, 'utf8'), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            experimentalDecorators: true,
        },
    }).outputText;

    const moduleObj = { exports: {} };
    vm.runInNewContext(js, {
        module: moduleObj,
        exports: moduleObj.exports,
        require: (id) => mocks[id] || {},
        WeakMap,
        Map,
        Object,
        JSON,
        Error,
        console,
    });

    const navigator = new moduleObj.exports.CoreNavigatorService();
    const courseObject = {
        id: 2836,
        fullname: 'Educação para as Relações Étnico-Raciais no Cotidiano Educacional 2026.2',
        courseformatoptions: [{ name: 'coursedisplay', value: 0 }],
    };

    const params = { course: courseObject };
    navigator.replaceObjectParams(params);
    assert.match(params.course, /^param-\d+$/);

    // Simula Angular ActivatedRoute real: `route.queryParams` é Observable e `snapshot.queryParams` é congelado (Object.freeze).
    const parentSnapshot = Object.assign(new FakeActivatedRouteSnapshot(), {
        params: Object.freeze({ courseId: '2836' }),
        queryParams: Object.freeze({ course: params.course }),
        url: [],
        data: {},
    });
    const childSnapshot = Object.assign(new FakeActivatedRouteSnapshot(), {
        params: Object.freeze({}),
        queryParams: Object.freeze({}),
        url: [],
        data: {},
    });
    const parentRoute = Object.assign(new FakeActivatedRoute(), {
        snapshot: parentSnapshot,
        queryParams: { subscribe: () => undefined },
        parent: null,
        firstChild: null,
    });
    const childRoute = Object.assign(new FakeActivatedRoute(), {
        snapshot: childSnapshot,
        queryParams: { subscribe: () => undefined },
        parent: parentRoute,
        firstChild: null,
    });
    parentRoute.firstChild = childRoute;
    activeRootRoute = parentRoute;

    // 1ª, 2ª e 3ª leituras via rota filha (como CoreCourseContentsPage) retornam SEMPRE o objeto do curso, nunca 'param-1'.
    for (let attempt = 1; attempt <= 3; attempt++) {
        const read = navigator.getRouteParam('course');
        assert.equal(typeof read, 'object', `leitura #${attempt} deve retornar objeto, não string param-N`);
        assert.equal(read.id, 2836);
        assert.equal('courseformatoptions' in read, true);
    }

    // Leitura via getRouteQueryParams diretamente no ActivatedRoute pai também retorna o objeto preservado.
    const queryParams = navigator.getRouteQueryParams(parentRoute);
    assert.equal(typeof queryParams.course, 'object');
    assert.equal(queryParams.course.id, 2836);
});

test('patch-moodle-ifrn.js reaplica correções em navigator.ts e contents.ts de forma idempotente (LF e CRLF)', () => {
    const cleanNavigator = [
        'export class CoreNavigatorService {',
        '    protected storedParams: Record<number, unknown> = {};',
        '    protected getRouteSnapshotParam<T = unknown>(',
        '        name: string,',
        '        route?: ActivatedRoute,',
        "    ): { value: T; origin: 'query' | 'params' } | undefined {",
        '        if (!route) {',
        '            return;',
        '        }',
        '',
        "        let origin: 'query' | 'params' = 'query';",
        '',
        '        if (route.snapshot) {',
        '            let value = route.snapshot.queryParams[name];',
        '',
        '            if (value === undefined) {',
        '                value = route.snapshot.params[name];',
        "                origin = 'params';",
        '            }',
        '',
        '            if (value !== undefined) {',
        '                return { value, origin };',
        '            }',
        '        }',
        '',
        '        return this.getRouteSnapshotParam(name, route.parent || undefined);',
        '    }',
        '',
        '    /**',
        '     * Get a parameter for the current route.',
        '     *',
        '     * @param name Name of the parameter.',
        '     * @returns Value of the parameter, undefined if not found.',
        '     */',
        '    getRouteParam<T = string>(name: string): T | undefined {',
        '        const route = this.getCurrentRoute();',
        '',
        '        const valueOrigin = this.getRouteSnapshotParam<T>(name, route);',
        '        if (valueOrigin) {',
        '            let value = valueOrigin.value;',
        '',
        "            if (valueOrigin.origin === 'query') {",
        '                value = this.getStoredParam(name, value, route) as T;',
        '            }',
        '',
        '            return value;',
        '        }',
        '    }',
        '    protected getStoredParam(name: string, value: unknown, route: ActivatedRouteSnapshot | ActivatedRoute): string | unknown {',
        "        if (typeof value !== 'string' || !value.startsWith(CoreNavigatorService.STORED_PARAM_PREFIX)) {",
        '            return value;',
        '        }',
        "        // Override the param in the route so it's not retrieved again.",
        '        route.queryParams[name] = storedParam ?? value;',
        '',
        '        return storedParam ?? value;',
        '    }',
        '}',
    ].join('\r\n');

    const navPatched1 = patchNavigatorStoredParamsSource(cleanNavigator);
    const navPatched2 = patchNavigatorStoredParamsSource(navPatched1);
    assert.equal(navPatched1, navPatched2, 'patch de navigator.ts deve ser idempotente');
    assert.ok(navPatched1.includes('resolvedSnapshotParams = new WeakMap'));
    assert.ok(navPatched1.includes('this.getStoredParam(name, value, valueOrigin.snapshot)'));

    const cleanContents = [
        'async ngOnInit(): Promise<void> {',
        '    try {',
        "            this.course = CoreNavigator.getRequiredRouteParam<CoreCourseAnyCourseData>('course');",
        '    } catch (error) {}',
        '}',
        "        if ('courseformatoptions' in this.course && this.course.courseformatoptions) {",
    ].join('\n');

    const contentsPatched1 = patchCourseContentsGuardSource(cleanContents);
    const contentsPatched2 = patchCourseContentsGuardSource(contentsPatched1);
    assert.equal(contentsPatched1, contentsPatched2, 'patch de contents.ts deve ser idempotente');
    assert.ok(contentsPatched1.includes('CoreCourseHelper.getCourse(routeCourseId)'));
    assert.ok(contentsPatched1.includes("typeof this.course === 'object' && 'courseformatoptions' in this.course"));

    // Confere que os arquivos reais em src/core/ estão sincronizados com o patch
    const realNav = fs.readFileSync(navigatorPath, 'utf8');
    const realContents = fs.readFileSync(contentsPath, 'utf8');
    assert.equal(patchNavigatorStoredParamsSource(realNav), realNav, 'src/core/services/navigator.ts já sincronizado');
    assert.equal(patchCourseContentsGuardSource(realContents), realContents, 'src/core/features/course/pages/contents/contents.ts já sincronizado');
});

test('tema azul DSGOV permanece ativo em page-core-user-profile e page-core-mainmenu via html.ifrn-ava-site sem retorno ao laranja', () => {
    const css = sass.compile(moodleCourseScssPath).css;
    const serviceSource = fs.readFileSync(moodleSiteServicePath, 'utf8');

    assert.match(serviceSource, /syncIfrnAvaSiteThemeClass\s*\(\)/);
    assert.match(serviceSource, /classList\.toggle\('ifrn-ava-site'/);
    assert.match(css, /html\.ifrn-ava-site\s+page-core-mainmenu/);
    assert.match(css, /html\.ifrn-ava-site\s+page-core-user-profile/);
    assert.match(css, /html\.ifrn-ava-site\s+page-core-user-about/);
    assert.match(css, /page-core-user-profile\s+ion-button\.button-solid:not\(\.ion-color\)[\s\S]*?--background:\s*var\(--ifrn-primary,\s*#1351b4\)/);
    assert.match(css, /html\.ifrn-ava-site\s+ion-alert/);
});
