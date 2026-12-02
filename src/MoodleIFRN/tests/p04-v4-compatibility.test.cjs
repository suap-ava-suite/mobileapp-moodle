'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const test = require('node:test');

function loadMethods(file, className, methods, context) {
    const ast = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const cls = ast.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === className);
    assert(cls);
    const bodies = methods.map(name => {
        const method = cls.members.find(node => ts.isMethodDeclaration(node) && node.name.getText(ast) === name);
        assert(method, name);
        return method.getText(ast);
    }).join('\n');
    return vm.runInNewContext(ts.transpile('new (class {' + bodies + '})()'), context);
}

function fixture({ android, receipt, hasDb = false, rejected = false, schemaVersion = 5 }) {
    let probes = 0;
    let reconciles = 0;
    const schemas = [];
    const platform = { ready: async () => {}, isAndroid: () => android };
    const secure = loadMethods('cordova-plugin-moodleapp/src/ts/plugins/SecureStorage.ts', 'SecureStorage',
        ['supportsIfrnSessionProtocol'], { cordova: { exec(ok, fail, plugin, method) {
            probes++;
            assert.equal(plugin, 'SecureStorage');
            assert.equal(method, 'ifrnSessionProtocol');
            if (rejected) fail(Error('Native bridge refused'));
            else ok(receipt);
        } } });
    const provider = loadMethods('src/core/services/sites.ts', 'CoreSitesProvider', [
        'detectIfrnSessionProtocol', 'initializeDatabase', 'canUseIfrnSessionProtocol', 'isIfrnSessionQuarantined',
    ], {
        CorePlatform: platform, CoreNative: { plugin: () => secure }, CorePromiseUtils: { timeoutPromise: p => p },
        CoreError: Error, IFRN_SESSION_ATTEMPTS_TABLE_NAME: 'ifrn_session_attempts',
        SCHEMA_VERSIONS_TABLE_NAME: 'schema_versions', APP_SCHEMA: { version: 5, name: 'CoreSitesProvider' }, LEGACY_APP_SCHEMA: { version: 2 },
        CoreAppDB: { getDB: () => ({
            getRecordsSql: async sql => sql.includes('schema_versions') ? [{ version: schemaVersion }] :
                hasDb ? [{ name: 'ifrn_session_attempts' }] : [],
            getAllRecords: async () => [{ id: 'active', generation: 7 }],
        }), createTablesFromSchema: async schema => schemas.push(schema.version) },
        CoreSessionSiteTable: class { async initialize() {} },
    });
    Object.assign(provider, { sitesTable: { setInstance() {} }, sessionAttemptsReady: false,
        sessionActivationUncertain: false, sessionAttemptGeneration: 0,
        reconcileSessionCredentials: async () => { reconciles++; } });
    return { provider, schemas, stats: () => ({ probes, reconciles }) };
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
