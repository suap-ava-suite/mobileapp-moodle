'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const test = require('node:test');

function loadModule(file, mocks, globals = {}) {
    const exports = {};
    const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    vm.runInNewContext(out, { exports, require: id => mocks[id] ?? {}, ...globals });
    return exports;
}

function fixture({ android, receipt, hasDb = false, rejected = false, schemaVersion = 5 }) {
    let probes = 0;
    let reconciles = 0;
    const schemas = [];
    const platform = { ready: async () => {}, isAndroid: () => android };

    const storage = loadModule('src/MoodleIFRN/services_mobile/ifrn-session-storage.ts', {
        '@features/native/services/native': { CoreNative: { plugin: () => undefined } },
    }, {
        globalThis: {
            cordova: {
                exec(ok, fail, plugin, method) {
                    probes++;
                    assert.equal(plugin, 'SecureStorage');
                    assert.equal(method, 'ifrnSessionProtocol');
                    if (rejected) fail(Error('Native bridge refused'));
                    else ok(receipt);
                },
            },
        },
    });

    const isolation = loadModule('src/MoodleIFRN/services_mobile/ifrn-session-isolation.ts', {
        '@classes/errors/error': { CoreError: Error },
        '@features/native/services/native': { CoreNative: { plugin: () => undefined } },
        '@services/app-db': {
            CoreAppDB: {
                getDB: () => ({
                    getRecordsSql: async sql => sql.includes('schema_versions') ? [{ version: schemaVersion }] :
                        hasDb ? [{ name: 'ifrn_session_attempts' }] : [],
                    getAllRecords: async () => [{ id: 'active', generation: 7 }],
                }),
                createTablesFromSchema: async schema => schemas.push(schema.version),
            },
        },
        '@services/config': { CoreConfig: {} },
        '@services/database/sites': {
            APP_SCHEMA: { version: 2, name: 'CoreSitesProvider' },
            SCHEMA_VERSIONS_TABLE_NAME: 'schema_versions',
            SITES_TABLE_NAME: 'sites_2',
        },
        '@services/platform': { CorePlatform: platform },
        '@services/sites-factory': { CoreSitesFactory: {} },
        '@static/promise-utils': { CorePromiseUtils: { timeoutPromise: p => p } },
        '@static/events': { CoreEvents: {} },
        '@static/url': { CoreUrl: {} },
        './ifrn-session-schema': {
            CoreSessionSiteTable: class { async initialize() {} },
            IFRN_SESSION_ATTEMPTS_TABLE_NAME: 'ifrn_session_attempts',
            IFRN_SESSION_CREDENTIALS_TABLE_NAME: 'ifrn_session_credentials',
            IFRN_SITES_APP_SCHEMA: { version: 5, name: 'CoreSitesProvider' },
        },
        './ifrn-session-storage': storage,
    });

    const controller = new isolation.IfrnSessionIsolationController();
    controller.reconcileSessionCredentials = async () => { reconciles++; };
    const sitesTableRef = { setInstance() {} };

    return {
        provider: {
            initializeDatabase: () => controller.initializeDatabase(sitesTableRef),
            canUseIfrnSessionProtocol: () => controller.canUseIfrnSessionProtocol(),
            isIfrnSessionQuarantined: () => controller.isIfrnSessionQuarantined(),
            get sessionAttemptGeneration() { return controller.sessionAttemptGeneration; },
        },
        schemas,
        stats: () => ({ probes, reconciles }),
    };
}

test('P0.4 V4 keeps the base schema and never probes native secure storage on iOS and web', async () => {
    const f = fixture({ android: false, receipt: 'ifrn-session-protocol-v1' });
    await f.provider.initializeDatabase();
    assert.equal(f.provider.canUseIfrnSessionProtocol(), false);
    assert.deepEqual(f.schemas, [2]);
    assert.deepEqual(f.stats(), { probes: 0, reconciles: 0 });
});

test('P0.4 V4 only enables Android migration after the exact native capability receipt', async () => {
    for (const receipt of ['disabled', 'ifrn-secure-commit-v1', undefined, 'ifrn-session-protocol-v1']) {
        const f = fixture({ android: true, receipt, rejected: receipt === undefined });
        await f.provider.initializeDatabase();
        const enabled = receipt === 'ifrn-session-protocol-v1';
        assert.equal(f.provider.canUseIfrnSessionProtocol(), enabled);
        assert.deepEqual(f.schemas, [enabled ? 5 : 2]);
        assert.deepEqual(f.stats(), { probes: 1, reconciles: enabled ? 1 : 0 });
        assert.equal(f.provider.sessionAttemptGeneration, enabled ? 7 : 0);
    }
});

test('P0.4 V4 keeps quarantine if experimental schema installation is incomplete', async () => {
    const f = fixture({ android: true, receipt: 'ifrn-session-protocol-v1', schemaVersion: 2 });
    await assert.rejects(f.provider.initializeDatabase(), /esquema experimental/);
    assert.equal(f.provider.canUseIfrnSessionProtocol(), false);
    assert.equal(f.provider.isIfrnSessionQuarantined(), true);
    assert.equal(f.stats().reconciles, 0);
});

test('P0.4 V4 refuses to reuse an experimental database after losing native capability', async () => {
    const f = fixture({ android: true, receipt: 'disabled', hasDb: true });
    await assert.rejects(f.provider.initializeDatabase(), /versão experimental Android compatível/);
    assert.equal(f.provider.isIfrnSessionQuarantined(), true);
    assert.equal(f.provider.canUseIfrnSessionProtocol(), false);
    assert.deepEqual(f.schemas, []);
});
