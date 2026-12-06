const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function runRouteWithFailure(error) {
    const logs = [];
    const shownErrors = [];
    const App = {
        ASSET_BASE: '',
        dashboardCache: null,
        showLoading() {},
        showStatusError(value) { shownErrors.push(value); },
    };
    const MM = { hasPainelSession: () => true };
    const modules = {
        './namespace': { MM, App },
        './oauth-profile': { hasOAuthProfileMode: () => false, readOAuthProfile: () => null },
        './suap-timing': { reportSuapDuration() {} },
    };
    const context = {
        exports: {},
        require: id => modules[id] || {},
        Error,
        window: {
            location: { hash: '#/painel' },
            MobileMoodleApi: { getDashboard: () => Promise.reject(error) },
        },
        document: { getElementById: id => id.startsWith('tpl-') ? {} : null },
        performance: { now: () => 0 },
        console: {
            warn(...args) { logs.push(args); },
            debug(...args) { logs.push(args); },
            error(...args) { logs.push(args); },
        },
    };
    const source = fs.readFileSync('src/MoodleIFRN/mobilemoodle/core_mobile/app-router.ts', 'utf8');
    const output = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    vm.runInNewContext(output, context);

    return { loadRoute: App.loadRoute, logs, shownErrors };
}

test('route error logs omit remote error text and forward the error to the status handler', async () => {
    const serverDetail = 'SYNTHETIC_SECRET_ERROR_DETAIL';
    const error = Object.assign(new Error(serverDetail), { status: 503, retryable: true });
    const result = runRouteWithFailure(error);

    await result.loadRoute(false);

    const logText = result.logs.flat().map(value => String(value)).join(' ');
    const routeErrorLog = result.logs.find(args => args[0] === '[IFRN-ROUTER] Erro ao carregar rota.');
    assert.equal(result.shownErrors[0], error);
    assert.match(error.message, /SYNTHETIC_SECRET_ERROR_DETAIL/);
    assert.doesNotMatch(logText, /SYNTHETIC_SECRET_ERROR_DETAIL/);
    assert.equal(routeErrorLog[1].name, 'Error');
    assert.equal(routeErrorLog[1].status, 503);
    assert.equal('message' in routeErrorLog[1], false);
});
