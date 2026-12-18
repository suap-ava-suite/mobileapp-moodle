const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { createHash } = require('node:crypto');

const origin = 'https://aberto.ava.ifrn.edu.br';
const source = file => readFileSync(resolve(__dirname, file + '.ts'), 'utf8');
function compile(code, globals) {
    const exports = {};
    const js = ts.transpileModule(code, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    vm.runInNewContext(js, { exports, URL, ...globals });
    return exports;
}

function fixture() {
    const state = { user: 1, url: origin, active: true, paths: [], courses: [{ id: 13, fullname: 'Leitura' }] };
    const site = {
        getId: () => 'site-' + state.user,
        getUserId: () => state.user,
        getURL: () => state.url,
        isLoggedOut: () => !state.active,
        fetchSiteInfo: async () => ({ userid: state.profile ?? state.user, siteurl: state.url, fullname: 'Pessoa ' + state.user }),
    };
    const modules = {
        '@services/sites': {
            CoreSites: { getCurrentSite: () => site, isLoggedIn: () => state.active },
            CoreSitesReadingStrategy: { ONLY_NETWORK: 'network' },
        },
        '@features/courses/services/courses': { CoreCourses: {
            getUserCourses: async (...args) => {
                assert.deepEqual(args, [false, site.getId(), 'network']);
                return state.courses;
            },
        } },
        '@features/mainmenu/constants': { MAIN_MENU_HOME_PAGE_NAME: 'home' },
        '@services/navigator': { CoreNavigator: { isCurrent: () => false } },
        '@singletons': { NavController: { navigateRoot: async ([path]) => { state.paths.push(path); return true; } } },
    };
    const globals = { require: name => modules[name] ?? assert.fail(name), document: {} };
    for (const file of ['../mobilemoodle/core_mobile/course-target', '../painel/painel-filters',
        '../painel/painel-native-model', '../navigation/open-native-course', '../ava-aberto/aberto-lab']) {
        modules[file.replace('../painel/painel-filters', './painel-filters')] = compile(source(file), globals);
    }
    const lab = new modules['../ava-aberto/aberto-lab'].AbertoLab();
    return { state, lab, login: () => lab.afterNativeLogin(lab.select('aberto'), site.getId()) };
}

test('Inscrições, imagem sem credencial, progresso, rota exata e recarga', async () => {
    const { state, lab, login } = fixture();
    const image = origin + '/pluginfile.php/1/course/overviewfiles/capa.png';
    state.courses = [{ ...state.courses[0], progress: 45, overviewfiles: [
        { mimetype: 'image/png', fileurl: 'https://example.org/pluginfile.php/1' },
        { mimetype: 'image/png', fileurl: image + '?token=fixture' },
    ] }, ...state.courses, { id: -1 }];
    const panel = await login();
    assert.equal(panel.name, 'Pessoa 1');
    assert.equal(panel.images.get(13), image);
    assert.equal(panel.groups.diarios.length, 1);
    const course = panel.groups.diarios[0];
    assert.equal(course.progress, 45);
    assert.equal(course.moodle_site_url, origin);
    assert.equal(course.name, 'Leitura');
    await assert.rejects(lab.open(14));
    await lab.open(13);
    assert.deepEqual(state.paths, ['/main/home/course/13']);
    state.courses = [];
    assert.equal((await lab.refresh()).groups.diarios.length, 0);
    await assert.rejects(lab.open(13));
});

test('Institucional → aberto → institucional, mesma conta, cancelamento e repetição', async () => {
    const { lab } = fixture();
    lab.select('institucional');
    assert.throws(() => lab.refresh());
    const first = lab.select('aberto');
    const second = lab.select('aberto');
    await assert.rejects(lab.afterNativeLogin(first, 'site-1'));
    await lab.afterNativeLogin(second, 'site-1');
    await assert.rejects(lab.afterNativeLogin(second, 'site-1'));
    lab.select('institucional');
    await assert.rejects(lab.open(13));
});

test('Origem, usuário e site incorretos, logout e reinício sem vínculo', async () => {
    const { state, lab, login } = fixture();
    for (const url of ['https://academico.ava.ifrn.edu.br', origin.replace('https:', 'http:'), origin + '.example.org']) {
        state.url = url;
        await assert.rejects(login());
    }
    state.url = origin;
    await assert.rejects(lab.afterNativeLogin(lab.select('aberto'), 'outro'));
    state.profile = 2;
    await assert.rejects(login());
    state.profile = 1;
    await login();
    state.active = false;
    await assert.rejects(lab.refresh());
    assert.throws(() => new lab.constructor().refresh());
});

test('A → B com mesmo curso, resposta antiga e retorno A', async () => {
    const { state, lab, login } = fixture();
    await login();
    let release;
    state.courses = new Promise(done => { release = done; });
    const opening = lab.open(13);
    await new Promise(setImmediate);
    state.user = 2;
    state.courses = [{ id: 13, fullname: 'Curso B' }];
    const panel = await login();
    release([{ id: 13, fullname: 'Curso A' }]);
    await assert.rejects(opening);
    assert.equal(panel.name, 'Pessoa 2');
    assert.equal(panel.accountIdentity, 'aberto:site-2:2');
    assert.equal(panel.groups.diarios[0].name, 'Curso B');
    assert.equal(state.paths.length, 0);
    state.user = 1;
    await assert.rejects(lab.refresh());
    state.courses = [];
    assert.equal((await login()).name, 'Pessoa 1');
});

test('Erro de rede e cancelamento em consulta não liberam navegação', async () => {
    const { state, lab, login } = fixture();
    state.courses = Promise.reject(new Error('offline'));
    await assert.rejects(login(), /offline/);
    state.courses = [];
    const pending = login();
    await assert.rejects(lab.open(13));
    lab.select('institucional');
    await assert.rejects(pending);
    assert.throws(() => lab.refresh());
});

// Exercise the actual Moodle helper methods without bootstrapping Cordova or making network calls.
function browser() {
    const file = ts.createSourceFile('login-helper.ts', source('../../core/features/login/services/login-helper'),
        ts.ScriptTarget.Latest, true);
    const names = ['prepareForSSOLogin', 'openBrowserForOAuthLogin', 'openBrowserForSSOLogin',
        'isSSOEmbeddedBrowser', 'validateBrowserSSOLogin'];
    const methods = file.statements.filter(ts.isClassDeclaration).flatMap(c => c.members)
        .filter(m => names.includes(m.name?.getText(file))).map(m => m.getText(file));
    assert.equal(methods.length, names.length);
    const store = new Map();
    const opened = [];
    const hash = value => createHash('md5').update(value).digest('hex');
    const { Subject } = compile('export class Subject {' + methods.join('\n') + '}', {
        CoreConfig: store, LOGIN_SSO_LAUNCH_DATA: 'pending', TypeOfLogin: { EMBEDDED: 3 },
        CoreConstants: { CONFIG: { wsservice: 'moodle_mobile_app', customurlscheme: 'moodlemobile' } },
        CoreText: { parseJSON: s => s ? JSON.parse(s) : null }, Md5: { hashAsciiStr: hash },
        CoreError: Error, Translate: { instant: key => key },
        CoreLoadings: { show: async () => ({ dismiss() {} }) },
        CoreAlerts: { showError: error => { throw error; } },
        CoreUrl: {
            extractUrlParams: url => Object.fromEntries(new URL(url).searchParams),
            addParamsToUrl: (url, params) => url + '?' + new URLSearchParams(params),
        },
        CoreOpener: {
            openInBrowser: url => opened.push(['external', new URL(url)]),
            openInApp: url => opened.push(['embedded', new URL(url)]),
        },
    });
    const helper = new Subject();
    helper.logger = { debug() {} };
    return { helper, opened, hash };
}

for (const [index, method] of ['SUAP', 'Google', 'Microsoft', 'Usuário e senha'].entries()) {
    test(method + ' — lançamento e retorno sintético de uso único', async () => {
        const { helper, opened, hash } = browser();
        if (index < 3) {
            const provider = { name: method, url: origin + '/auth/oauth2/login.php?id=' + (index + 10) };
            assert.equal(await helper.openBrowserForOAuthLogin(origin, provider), true);
        } else {
            await helper.openBrowserForSSOLogin(origin, 3);
        }
        assert.equal(opened.length, 1);
        const [mode, url] = opened[0];
        assert.equal(mode, index < 3 ? 'external' : 'embedded');
        assert.equal(url.origin + url.pathname, origin + '/admin/tool/mobile/launch.php');
        assert.equal(url.searchParams.get('oauthsso'), index < 3 ? String(index + 10) : null);
        assert.equal(url.searchParams.get('urlscheme'), 'moodlemobile');
        const response = hash(origin + url.searchParams.get('passport')) + ':::fixture:::test';
        const result = await helper.validateBrowserSSOLogin(response);
        assert.equal(result.siteUrl, origin);
        await assert.rejects(helper.validateBrowserSSOLogin(response));
    });
}

test('Callback inválido e provedor incompleto', async () => {
    const { helper, opened } = browser();
    assert.equal(await helper.openBrowserForOAuthLogin(origin, { url: origin }), false);
    assert.equal(opened.length, 0);
    await helper.openBrowserForSSOLogin(origin, 3);
    await assert.rejects(helper.validateBrowserSSOLogin('invalid:::fixture'));
});

test('Logout observado invalida o vínculo mesmo que o mesmo site volte a ficar ativo', async () => {
    const { state, lab, login } = fixture();
    await login();
    state.active = false;
    await assert.rejects(lab.refresh());
    state.active = true;
    await assert.rejects(lab.open(13));
    assert.equal(state.paths.length, 0);
    await login();
    await lab.open(13);
    assert.equal(state.paths.length, 1);
});

test('Uma divergência de perfil exige novo vínculo antes de voltar ao curso', async () => {
    const { state, lab, login } = fixture();
    await login();
    state.profile = 2;
    await assert.rejects(lab.refresh());
    state.profile = 1;
    await assert.rejects(lab.open(13));
    assert.equal(state.paths.length, 0);
});

function nativeDecoder(helper) {
    const file = ts.createSourceFile('urlschemes.ts', source('../../core/services/urlschemes'), ts.ScriptTarget.Latest, true);
    const names = ['isCustomURLToken', 'removeCustomURLTokenScheme', 'getCustomURLTokenData'];
    const methods = file.statements.filter(ts.isClassDeclaration).flatMap(c => c.members)
        .filter(m => names.includes(m.name?.getText(file))).map(m => m.getText(file));
    assert.equal(methods.length, names.length);
    const { Decoder } = compile('export class Decoder {' + methods.join('\n') + '}', {
        atob, CoreLoginHelper: helper,
        CoreConstants: { CONFIG: { customurlscheme: 'moodlemobile' } },
        CoreSSO: { isSSOAuthenticationOngoing: () => false, startSSOAuthentication() {} },
    });
    const decoder = new Decoder();
    decoder.logger = { debug() {} };
    return decoder;
}

for (const [index, provider] of ['SUAP', 'Google', 'Microsoft', 'Formulário'].entries()) {
    test(provider + ' — decodificação Moodle do deep link até painel e curso em laboratório', async () => {
        const { lab, state } = fixture();
        const attempt = lab.select('aberto');
        const { helper, hash, opened } = browser();
        if (index < 3) {
            await helper.openBrowserForOAuthLogin(origin, { url: origin + '/auth/oauth2/login.php?id=' + (10 + index) });
        } else {
            await helper.openBrowserForSSOLogin(origin, 3);
        }
        const url = opened[0][1];
        const signature = hash(origin + url.searchParams.get('passport'));
        const callback = 'moodlemobile://token=' + btoa(signature + ':::fixture:::test');
        const data = await nativeDecoder(helper).getCustomURLTokenData(callback);
        assert.equal(data.siteUrl, origin);
        assert.equal(data.isSSOToken, true);
        assert.equal(data.isAuthenticationURL, true);
        // CoreSites activation is simulated by the current site of fixture().
        const panel = await lab.afterNativeLogin(attempt, 'site-1');
        await lab.open(panel.groups.diarios[0].moodle_course_id);
        assert.deepEqual(state.paths, ['/main/home/course/13']);
        assert.equal((await lab.refresh()).accountIdentity, panel.accountIdentity);
    });
}
