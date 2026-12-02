'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const { execFileSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const ts = require('typescript');
const { inspectVersionedPatch } = require('../scripts/apply-versioned-core-patch.cjs');

const project = path.resolve(__dirname, '../../..');
const manifestName = 'src/MoodleIFRN/patches/p0.4-session-quarantine.manifest.json';
const manifestPath = path.join(project, manifestName);
const checked = inspectVersionedPatch(manifestPath, project);
assert.equal(checked.state, 'already-applied', 'O patch versionado P0.4 deve estar aplicado no repositório');

const schemaRelative = 'src/core/services/database/sites.ts';
const oldSchemaSource = execFileSync('git', ['show', checked.manifest.baseCommit + ':' + schemaRelative], {
    cwd: project, encoding: 'utf8',
});

function compiled(source) {
    return ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
}

function loadSchema(source) {
    const exports = {};
    vm.runInNewContext(compiled(source), { exports });
    return exports;
}

function methodSource(filename, className, names) {
    const source = fs.readFileSync(filename, 'utf8');
    const parsed = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
    const cls = parsed.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === className);
    assert(cls, className);
    return names.map(name => {
        const member = cls.members.find(node => ts.isMethodDeclaration(node) && node.name.getText(parsed) === name && node.body);
        assert(member, name);
        return member.getText(parsed);
    }).join('\n');
}

const baseline = loadSchema(oldSchemaSource);
const updated = loadSchema(fs.readFileSync(path.join(project, schemaRelative), 'utf8'));
assert.equal(baseline.APP_SCHEMA.version, 2);
assert.equal(updated.APP_SCHEMA.version, 5);

// The precursor used by the v1 harness already had credentialKey and the attempt receipt.
const v1Shape = { ...updated.APP_SCHEMA, version: 4, tables: Array.from(updated.APP_SCHEMA.tables)
    .filter(table => table.name !== updated.IFRN_SESSION_CREDENTIALS_TABLE_NAME) };
const appDBMethods = methodSource(path.join(project, 'src/core/services/app-db.ts'), 'CoreAppDBService', [
    'createTablesFromSchema', 'getInstalledSchemaVersion',
]);
const siteMethods = methodSource(path.join(project, 'src/core/services/sites.ts'), 'CoreSitesProvider', [
    'reconcileSessionCredentials', 'getStoredCurrentSiteId', 'getPersistedSessionOwner', 'readSessionAuthority',
    'migrateCurrentSiteLegacyTable', 'loadSiteTokens', 'getTokensFromSecureStorage',
]);

const owner = 'synthetic-a';
const firstId = '00000000-0000-4000-a000-000000000001';
const nextId = '00000000-0000-4000-a000-000000000002';
const unknownId = '00000000-0000-4000-a000-000000000003';
const key = id => 'ifrn-session-' + id;
const savedCredential = { token: 'test-token', privateToken: '' };

function openFixture(t) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ifrn-p04-v3-sqlite-'));
    const file = path.join(folder, 'app.sqlite');
    let db = new DatabaseSync(file);
    const storage = new Map();
    const localStorage = new Map();
    const sessionStorage = new Map();
    const deletions = [];
    const errors = [];
    const settings = { failAfterColumn: false, failVersionStamp: false };
    t.after(() => {
        try { db.close(); } catch { /* ignore */ }
        fs.rmSync(folder, { recursive: true, force: true });
    });

    const configValue = name => db.prepare('SELECT value FROM config_test WHERE name = ?').get(name)?.value;
    const writeConfig = (name, value) => db.prepare('INSERT OR REPLACE INTO config_test VALUES(?, ?)').run(name, String(value));
    db.exec('CREATE TABLE config_test (name TEXT PRIMARY KEY, value TEXT)');
    writeConfig('current_site_migrated', 1);
    function createTablesFromSchema(tables) {
        for (const table of tables) {
            const columns = table.columns.map(column => [column.name, column.type,
                column.primaryKey ? 'PRIMARY KEY' : '', column.notNull ? 'NOT NULL' : ''].filter(Boolean).join(' '));
            db.exec('CREATE TABLE IF NOT EXISTS ' + table.name + ' (' + columns.join(', ') + ')');
        }
    }
    createTablesFromSchema([baseline.SCHEMA_VERSIONS_TABLE_SCHEMA]);
    function columns(name) {
        return db.prepare('PRAGMA table_info(' + name + ')').all().map(column => column.name);
    }
    const port = {
        async createTablesFromSchema(tables) { createTablesFromSchema(tables); },
        async getRecordsSql(sql) { return db.prepare(sql).all(); },
        async addColumn(table, name, type) {
            db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + name + ' ' + type);
            if (settings.failAfterColumn) throw Error('synthetic interrupted DDL');
        },
        async getRecords(table, filter) {
            const where = Object.keys(filter).map(k => k + ' = ?').join(' AND ');
            return db.prepare('SELECT * FROM ' + table + ' WHERE ' + where).all(...Object.values(filter));
        },
        async executeBatch(statements) {
            db.exec('BEGIN IMMEDIATE');
            try {
                for (const [query, params] of statements) db.prepare(query).run(...params);
                db.exec('COMMIT');
            } catch (error) {
                db.exec('ROLLBACK');
                throw error;
            }
        },
    };
    function createProviders() {
        const context = {
            ...updated,
            CoreAppDB: { getDB: () => port },
            CoreNative: { plugin: () => ({
                get: async (_keys, id) => storage.get(id) ?? {},
                deleteCollection: async id => { deletions.push(id); storage.delete(id); },
            }) },
            CorePromiseUtils: { timeoutPromise: value => value },
            CORE_SITE_CURRENT_SITE_ID_CONFIG: 'current_site_id',
            CoreConfig: { has: async name => configValue(name) !== undefined, get: async name => configValue(name) ?? '' },
            CoreError: Error,
            localStorage: { getItem: k => localStorage.get(k) ?? null },
            sessionStorage: { getItem: k => sessionStorage.get(k) ?? null },
        };
        const providers = compiled([
            'globalThis.coreApp = class { ' + appDBMethods + ' };',
            'globalThis.sites = class { ' + siteMethods + ' };',
        ].join('\n'));
        vm.runInNewContext(providers, context);
        const migration = new context.coreApp();
        migration.getDB = () => port;
        migration.logger = { debug() {}, error(_msg, error) { errors.push(error.message); } };
        migration.schemaVersionsTable = {
            async getOneByPrimaryKey({ name }) {
                const row = db.prepare('SELECT * FROM schema_versions WHERE name = ?').get(name);
                if (!row) throw Error('unknown schema');
                return row;
            },
            async insert({ name, version }) {
                if (settings.failVersionStamp) throw Error('synthetic interruption before version stamp');
                db.prepare('INSERT OR REPLACE INTO schema_versions(name, version) VALUES(?, ?)').run(name, version);
            },
        };
        const sites = new context.sites();
        sites.sessionAttemptsReady = true;
        return { migration, sites };
    }
    let providers = createProviders();
    return {
        settings, storage, sessionStorage, localStorage, deletions, errors, writeConfig, columns,
        seed(schema) {
            createTablesFromSchema(schema.tables);
            db.prepare('INSERT INTO schema_versions(name, version) VALUES(?, ?)').run(schema.name, schema.version);
        },
        putSite(id, siteUrl, credentialKey) {
            const withKey = columns('sites_2').includes('credentialKey');
            db.prepare('INSERT INTO sites_2(id,siteUrl,token,privateToken,info,loggedOut' + (withKey ? ',credentialKey' : '') +
                ') VALUES(?,?,?,?,?,?' + (withKey ? ',?' : '') + ')').run(
                id, siteUrl, '', '', JSON.stringify({ username: owner, siteurl: siteUrl }), 0, ...(withKey ? [credentialKey ?? null] : []),
            );
        },
        putReceipt({ state, activated, current = null, previous = null, epoch = 'epoch-a' }) {
            db.prepare('INSERT INTO ifrn_session_attempts(id,attemptId,generation,state,owner,epoch,siteId,credentialKey,' +
                'previousSiteId,previousCredentialKey,activated) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(
                'active', current?.id ?? nextId, 8, state, owner, epoch, current?.site ?? null,
                current?.id ? key(current.id) : null, previous?.site ?? null, previous?.id ? key(previous.id) : null, activated,
            );
        },
        putInventory(id) {
            db.prepare('INSERT INTO ifrn_session_credentials VALUES(?,?,?,?,?)').run(key(id), id, 7, owner, 'epoch-a');
        },
        getRow(table, id) { return db.prepare('SELECT * FROM ' + table + ' WHERE id = ?').get(id); },
        version() { return db.prepare('SELECT version FROM schema_versions WHERE name = ?').get('CoreSitesProvider').version; },
        integrity() { return db.prepare('PRAGMA quick_check').get().quick_check; },
        migrate() { return providers.migration.createTablesFromSchema(updated.APP_SCHEMA); },
        reconcile() { return providers.sites.reconcileSessionCredentials(); },
        restoredId() { return providers.sites.getStoredCurrentSiteId(); },
        loadSite(id) { return providers.sites.loadSiteTokens(this.getRow('sites_2', id)); },
        reopen() { db.close(); db = new DatabaseSync(file); providers = createProviders(); },
    };
}

const academic = 'https://academico.example.invalid';
const presencial = 'https://presencial.example.invalid';

test('P0.4 v3 migration from the real Moodle schema keeps a signed-in saved account', async t => {
    const f = openFixture(t);
    f.seed(baseline.APP_SCHEMA);
    f.putSite('legacy-site-a', academic);
    f.writeConfig('current_site_id', 'legacy-site-a');
    f.storage.set('legacy-site-a', savedCredential);
    await f.migrate();
    await f.reconcile();
    assert.equal(f.version(), 5);
    assert.equal(await f.restoredId(), 'legacy-site-a');
    assert.ok((await f.loadSite('legacy-site-a')).token);
    assert.equal(f.getRow('sites_2', 'legacy-site-a').credentialKey, null);
    assert.deepEqual(f.deletions, []);
    assert.equal(f.integrity(), 'ok');
});

test('P0.4 v3 migration leaves two saved environments separate after legacy logout', async t => {
    const f = openFixture(t);
    f.seed(baseline.APP_SCHEMA);
    f.putSite('legacy-site-a', academic);
    f.putSite('legacy-site-b', presencial);
    for (const id of ['legacy-site-a', 'legacy-site-b']) f.storage.set(id, savedCredential);
    await f.migrate();
    await f.reconcile();
    assert.equal(await f.restoredId(), '');
    assert.equal(f.getRow('sites_2', 'legacy-site-a').siteUrl, academic);
    assert.equal(f.getRow('sites_2', 'legacy-site-b').siteUrl, presencial);
    assert.equal(f.storage.size, 2);
    assert.deepEqual(f.deletions, []);
});

test('P0.4 v3 migration preserves an older committed UUID without inventing its inventory entry', async t => {
    const f = openFixture(t);
    f.seed(v1Shape);
    f.putSite('site-a', academic, key(firstId));
    f.putReceipt({ state: 'committed', activated: 1, current: { id: firstId, site: 'site-a' } });
    f.storage.set(key(firstId), savedCredential);
    f.sessionStorage.set('ifrn_painel_owner', 'synthetic-b');
    f.sessionStorage.set('ifrn_moodle_session_epoch', 'epoch-a');
    await f.migrate();
    await f.reconcile();
    assert.equal(await f.restoredId(), '');
    f.sessionStorage.set('ifrn_painel_owner', owner);
    f.sessionStorage.set('ifrn_moodle_session_epoch', 'epoch-b');
    assert.equal(await f.restoredId(), '');
    f.sessionStorage.set('ifrn_moodle_session_epoch', 'epoch-a');
    assert.equal(await f.restoredId(), 'site-a');
    assert.equal(f.getRow('ifrn_session_credentials', key(firstId)), undefined);
    assert.deepEqual(f.deletions, []);
});

test('P0.4 v3 migration keeps a staged v1 credential and an unknown collection out of automatic deletion', async t => {
    const f = openFixture(t);
    f.seed(v1Shape);
    f.putReceipt({ state: 'committed', activated: 0, current: { id: nextId, site: 'site-a' } });
    f.storage.set(key(nextId), savedCredential);
    f.storage.set(key(unknownId), savedCredential);
    await f.migrate();
    await f.reconcile();
    assert.equal(f.getRow('ifrn_session_attempts', 'active').state, 'cancelled');
    assert.equal(await f.restoredId(), '');
    assert.equal(f.storage.size, 2);
    assert.deepEqual(f.deletions, []);
});

test('P0.4 v3 migration resumes after DDL applied but its operation failed before version stamping', async t => {
    const f = openFixture(t);
    f.seed(baseline.APP_SCHEMA);
    f.putSite('legacy-site-a', academic);
    f.writeConfig('current_site_id', 'legacy-site-a');
    f.storage.set('legacy-site-a', savedCredential);
    f.settings.failAfterColumn = true;
    await f.migrate();
    assert.equal(f.version(), 2);
    assert.ok(f.columns('sites_2').includes('credentialKey'));
    assert.deepEqual(f.errors, ['synthetic interrupted DDL']);
    f.settings.failAfterColumn = false;
    f.reopen();
    await f.migrate();
    await f.reconcile();
    assert.equal(f.version(), 5);
    assert.equal(await f.restoredId(), 'legacy-site-a');
    assert.equal(f.integrity(), 'ok');
});

test('P0.4 v3 migration can replay all DDL when the schema version stamp was interrupted', async t => {
    const f = openFixture(t);
    f.seed(v1Shape);
    f.putSite('site-a', academic, key(firstId));
    f.putReceipt({ state: 'committed', activated: 1, current: { id: firstId, site: 'site-a' } });
    f.storage.set(key(firstId), savedCredential);
    f.sessionStorage.set('ifrn_painel_owner', owner);
    f.sessionStorage.set('ifrn_moodle_session_epoch', 'epoch-a');
    f.settings.failVersionStamp = true;
    await f.migrate();
    assert.equal(f.version(), 4);
    assert.ok(f.columns('ifrn_session_credentials').includes('attemptId'));
    f.settings.failVersionStamp = false;
    f.reopen();
    await f.migrate();
    await f.reconcile();
    assert.equal(f.version(), 5);
    assert.equal(await f.restoredId(), 'site-a');
    assert.deepEqual(f.deletions, []);
});

test('P0.4 v3 startup retires an abandoned inventoried version and preserves the previous saved account', async t => {
    const f = openFixture(t);
    f.seed(updated.APP_SCHEMA);
    f.putSite('site-a', academic, key(firstId));
    f.putReceipt({ state: 'committed', activated: 0, current: { id: nextId, site: 'site-a' },
        previous: { id: firstId, site: 'site-a' } });
    for (const id of [firstId, nextId]) {
        f.putInventory(id);
        f.storage.set(key(id), savedCredential);
    }
    f.storage.set(key(unknownId), savedCredential);
    f.sessionStorage.set('ifrn_painel_owner', owner);
    f.sessionStorage.set('ifrn_moodle_session_epoch', 'epoch-a');
    await f.reconcile();
    f.reopen();
    await f.reconcile();
    assert.deepEqual(f.deletions, [key(nextId)]);
    assert.equal(f.getRow('ifrn_session_credentials', key(nextId)), undefined);
    assert.equal(await f.restoredId(), 'site-a');
    assert.ok(f.storage.has(key(firstId)));
    assert.ok(f.storage.has(key(unknownId)));
});
