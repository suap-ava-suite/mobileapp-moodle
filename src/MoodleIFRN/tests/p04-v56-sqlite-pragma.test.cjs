'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');
const { DesktopSQLitePort, method, actualClass } = require('./fixtures/session-persistence-adapter.cjs');
const { inspectVersionedPatch, sha256Source } = require('../scripts/apply-versioned-core-patch.cjs');

const REPO_ROOT = path.resolve(__dirname, '../../..');
const ISOLATION_PATH = path.join(REPO_ROOT, 'src/MoodleIFRN/services_mobile/ifrn-session-isolation.ts');
const SITES_PATH = path.join(REPO_ROOT, 'src/core/services/sites.ts');
const SQLITEDB_PATH = path.join(REPO_ROOT, 'src/core/classes/sqlitedb.ts');
const P04_MANIFEST_PATH = path.join(REPO_ROOT, 'src/MoodleIFRN/patches/p0.4-session-quarantine.manifest.json');

function extractClassMethods(sourceText, className, methodNames) {
    const ast = ts.createSourceFile('inline.ts', sourceText, ts.ScriptTarget.Latest, true);
    const cls = ast.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === className);
    assert(cls, `Class ${className} not found`);
    const extracted = methodNames.map(name => {
        const found = cls.members.find(member => ts.isMethodDeclaration(member) && member.name.getText(ast) === name);
        assert(found, `Method ${className}.${name} not found`);
        return found.getText(ast);
    });
    return extracted.join('\n');
}

function makeRealSQLiteReader(t, setupPragmas = [], overrideQuery = null) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ifrn-p04-v56-pragma-'));
    const sqlite = new DesktopSQLitePort(path.join(folder, 'v56-pragma.sqlite'));
    t.after(() => {
        try { sqlite.close(); } catch { /* ignore */ }
        fs.rmSync(folder, { recursive: true, force: true });
    });

    sqlite.db.exec(`
        CREATE TABLE IF NOT EXISTS ifrn_session_attempts (
            id TEXT PRIMARY KEY,
            attemptId TEXT,
            generation INTEGER,
            state TEXT,
            previousSiteId TEXT,
            owner TEXT,
            epoch TEXT,
            siteId TEXT,
            credentialKey TEXT,
            previousCredentialKey TEXT,
            activated INTEGER
        );
        CREATE TABLE IF NOT EXISTS sites_2 (
            id TEXT PRIMARY KEY,
            siteUrl TEXT,
            token TEXT,
            info TEXT,
            privateToken TEXT,
            config TEXT,
            loggedOut INTEGER,
            oauthId INTEGER,
            credentialKey TEXT
        );
    `);

    for (const pragmaSql of setupPragmas) {
        sqlite.db.exec(pragmaSql);
    }

    const CoreQueryReader = actualClass(
        'SQLiteDB',
        ['normaliseLimitFromNum', 'getRecordsSql', 'getRecordSql'].map(name => method(SQLITEDB_PATH, name)),
    );
    const executedSql = [];
    const reader = new CoreQueryReader();
    reader.execute = async (sql, params = []) => {
        executedSql.push(sql);
        if (overrideQuery) {
            const overridden = await overrideQuery(sql, params);
            if (overridden !== undefined) {
                return overridden;
            }
        }
        return sqlite.core.execute(sql, params);
    };

    const getRows = (table, conditions = {}) => {
        const keys = Object.keys(conditions);
        const where = keys.length ? ' WHERE ' + keys.map(key => `${key} = ?`).join(' AND ') : '';
        return sqlite.db.prepare(`SELECT * FROM ${table}${where}`).all(...Object.values(conditions));
    };

    const db = {
        getRecords: async (table, conditions) => getRows(table, conditions),
        getRecordSql: (sql, params) => reader.getRecordSql(sql, params),
        getRecordsSql: (sql, params, limitFrom, limitNum) => reader.getRecordsSql(sql, params, limitFrom, limitNum),
        executeBatch: async statements => sqlite.batch('v56-pragma', statements),
    };

    return { sqlite, db, executedSql, getRows };
}

function buildControllerFromSource(isolationSource, db) {
    class SyntheticCoreError extends Error {}
    const methodBody = extractClassMethods(isolationSource, 'IfrnSessionIsolationController', [
        'assertNotQuarantined',
        'beginSessionAttempt',
        'writeSessionAuthority',
        'readSessionAuthority',
        'sessionReceiptMatches',
        'cancelSessionAttempt',
        'isSessionAttemptCurrent',
        'assertSessionAttemptCurrent',
    ]);
    const context = {
        crypto,
        CoreError: SyntheticCoreError,
        CoreAppDB: { getDB: () => db },
        IFRN_SESSION_ATTEMPTS_TABLE_NAME: 'ifrn_session_attempts',
        SITES_TABLE_NAME: 'sites_2',
    };
    const transpiled = ts.transpileModule(
        `class HarnessIsolationController {\n${methodBody}\n}\nthis.Type = HarnessIsolationController;`,
        { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
    ).outputText;
    vm.runInNewContext(transpiled, context);
    const controller = new context.Type();
    Object.assign(controller, {
        sessionActivationUncertain: false,
        sessionAttemptsReady: true,
        sessionAttemptGeneration: 0,
        activeSessionAttempt: undefined,
    });
    return { controller, SyntheticCoreError };
}

function makeRowsResult(rows) {
    return { rows: { length: rows.length, item: index => rows[index] } };
}

test('P0.4 V5.6 manifest and isolation module integrity: uses getRecordsSql for PRAGMA and keeps SQLiteDB.getRecordSql untouched', () => {
    const manifest = JSON.parse(fs.readFileSync(P04_MANIFEST_PATH, 'utf8'));
    assert.equal(manifest.schema, 'ifrn-core-patch/v1');
    assert.equal(manifest.id, 'ifrn-p0.4-session-quarantine.v1');
    assert.equal(manifest.targets.length, 2);
    assert(manifest.targets.some(target => target.path === 'src/core/services/sites.ts'));
    assert(manifest.targets.some(target => target.path === 'cordova-plugin-moodleapp/src/android/SecureStorage.java'));

    const isolationText = fs.readFileSync(ISOLATION_PATH, 'utf8');
    assert.match(isolationText, /const syncRows = await db\.getRecordsSql<\{ synchronous\?: unknown \}>\('PRAGMA synchronous'\);/);
    assert.match(isolationText, /const journalRows = await db\.getRecordsSql<\{ journal_mode\?: unknown \}>\('PRAGMA journal_mode'\);/);
    assert.doesNotMatch(isolationText, /getRecordSql\([^)]*PRAGMA/i);

    const sqliteDbSource = fs.readFileSync(SQLITEDB_PATH, 'utf8');
    assert.match(sqliteDbSource, /getRecordSql<T = unknown>\(sql: string, params\?: SQLiteDBRecordValue\[\]\): Promise<T> \{\s*const result = await this\.getRecordsSql<T>\(sql, params, 0, 1\);/);
});

test('P0.4 V5.6 reproduces the exact V5.5 failure: real SQLiteDB.getRecordSql appends LIMIT 0, 1 to PRAGMA and real SQLite rejects it', async t => {
    const { db, executedSql } = makeRealSQLiteReader(t);

    await assert.rejects(
        () => db.getRecordSql('PRAGMA synchronous'),
        /near "LIMIT": syntax error/i,
    );
    await assert.rejects(
        () => db.getRecordSql('PRAGMA journal_mode'),
        /near "LIMIT": syntax error/i,
    );
    assert.deepEqual(executedSql, [
        'PRAGMA synchronous LIMIT 0, 1',
        'PRAGMA journal_mode LIMIT 0, 1',
    ]);
});

test('P0.4 V5.6 patch is applied on branch and no PRAGMA in sites or isolation module uses getRecordSql', () => {
    const state = inspectVersionedPatch(P04_MANIFEST_PATH, REPO_ROOT);
    assert.equal(state.state, 'already-applied');
    const sitesTarget = state.manifest.targets.find(target => target.path === 'src/core/services/sites.ts');
    assert.equal(sha256Source(fs.readFileSync(SITES_PATH)), sitesTarget.postSha256);

    assert.equal(/getRecordSql\([^)]*PRAGMA/i.test(fs.readFileSync(SITES_PATH, 'utf8')), false);
    assert.equal(/getRecordSql\([^)]*PRAGMA/i.test(fs.readFileSync(ISOLATION_PATH, 'utf8')), false);
});

test('P0.4 V5.6 demonstrates old V5.5 beginSessionAttempt fails on real SQLite while V5.6 succeeds without LIMIT', async t => {
    const v56Source = fs.readFileSync(ISOLATION_PATH, 'utf8').replace(/\r\n/g, '\n');
    const v56Block = [
        "            const syncRows = await db.getRecordsSql<{ synchronous?: unknown }>('PRAGMA synchronous');",
        "            const journalRows = await db.getRecordsSql<{ journal_mode?: unknown }>('PRAGMA journal_mode');",
        "            const syncRecord = Array.isArray(syncRows) ? syncRows[0] : undefined;",
        "            const journalRecord = Array.isArray(journalRows) ? journalRows[0] : undefined;",
        "            const rawSync = syncRecord?.synchronous;",
        "            const syncValue = typeof rawSync === 'number'",
        "                ? rawSync",
        "                : (typeof rawSync === 'string' && /^\\d+$/.test(rawSync.trim()) ? Number(rawSync.trim()) : NaN);",
        "            const journalMode = typeof journalRecord?.journal_mode === 'string'",
        "                ? journalRecord.journal_mode.trim().toLowerCase()",
        "                : '';",
        "            if (!syncRecord || !journalRecord || !Number.isInteger(syncValue) || ![2, 3].includes(syncValue)",
        "                    || !['delete', 'truncate', 'persist', 'wal'].includes(journalMode)) {",
        "                throw new CoreError('O SQLite não confirmou uma configuração durável para a sessão Moodle.');",
        "            }",
    ].join('\n');
    const oldV55Block = [
        "            const sync = await db.getRecordSql<{ synchronous: number }>('PRAGMA synchronous');",
        "            const journal = await db.getRecordSql<{ journal_mode: string }>('PRAGMA journal_mode');",
        "            if (![2, 3].includes(Number(sync.synchronous)) || !['delete', 'truncate', 'persist', 'wal'].includes(journal.journal_mode)) {",
        "                throw new CoreError('O SQLite não confirmou uma configuração durável para a sessão Moodle.');",
        "            }",
    ].join('\n');
    assert(v56Source.includes(v56Block), 'V5.6 PRAGMA block must be present in ifrn-session-isolation.ts');
    const oldV55Source = v56Source.replace(v56Block, oldV55Block);

    // 1. Old V5.5 implementation fails on real SQLite with exact Android error.
    const oldFixture = makeRealSQLiteReader(t);
    const { controller: oldCtrl } = buildControllerFromSource(oldV55Source, oldFixture.db);
    await assert.rejects(
        () => oldCtrl.beginSessionAttempt(undefined, 'p04-a-student', 'epoch-1', () => true, () => true),
        /near "LIMIT": syntax error/i,
    );
    assert.ok(oldFixture.executedSql.includes('PRAGMA synchronous LIMIT 0, 1'));
    assert.equal(oldFixture.getRows('ifrn_session_attempts').length, 0);

    // 2. New V5.6 implementation succeeds on real SQLite without LIMIT.
    const newFixture = makeRealSQLiteReader(t);
    const { controller: newCtrl } = buildControllerFromSource(v56Source, newFixture.db);
    const attempt = await newCtrl.beginSessionAttempt(undefined, 'p04-a-student', 'epoch-1', () => true, () => true);
    assert.equal(attempt.state, 'pending');
    assert.equal(attempt.generation, 1);
    assert.ok(newFixture.executedSql.includes('PRAGMA synchronous'));
    assert.ok(newFixture.executedSql.includes('PRAGMA journal_mode'));
    assert.equal(newFixture.executedSql.some(sql => /^PRAGMA\b/i.test(sql) && /\bLIMIT\b/i.test(sql)), false);
    const stored = newFixture.getRows('ifrn_session_attempts', { id: 'active' });
    assert.equal(stored.length, 1);
    assert.equal(stored[0].state, 'pending');
    assert.equal(stored[0].owner, 'p04-a-student');
});

test('P0.4 V5.6 accepts all durable SQLite modes on real SQLite (synchronous FULL/EXTRA x delete/truncate/persist/wal)', async t => {
    const v56Source = fs.readFileSync(ISOLATION_PATH, 'utf8');
    const validPairs = [
        ['FULL', 'DELETE'],
        ['EXTRA', 'DELETE'],
        ['FULL', 'TRUNCATE'],
        ['FULL', 'PERSIST'],
        ['FULL', 'WAL'],
    ];
    for (const [syncMode, journalMode] of validPairs) {
        const fixture = makeRealSQLiteReader(t, [
            `PRAGMA synchronous=${syncMode};`,
            `PRAGMA journal_mode=${journalMode};`,
        ]);
        const { controller } = buildControllerFromSource(v56Source, fixture.db);
        const attempt = await controller.beginSessionAttempt(undefined, 'p04-a-student', 'epoch-durable', () => true, () => true);
        assert.equal(attempt.state, 'pending', `Expected durable mode ${syncMode}/${journalMode} to pass`);
        assert.equal(fixture.getRows('ifrn_session_attempts', { id: 'active' }).length, 1);
    }
});

test('P0.4 V5.6 fails closed on real SQLite when synchronous or journal_mode is not durable', async t => {
    const v56Source = fs.readFileSync(ISOLATION_PATH, 'utf8');
    const nonDurableCases = [
        ['PRAGMA synchronous=OFF;', 'PRAGMA journal_mode=DELETE;'],
        ['PRAGMA synchronous=NORMAL;', 'PRAGMA journal_mode=WAL;'],
        ['PRAGMA synchronous=FULL;', 'PRAGMA journal_mode=MEMORY;'],
        ['PRAGMA synchronous=FULL;', 'PRAGMA journal_mode=OFF;'],
    ];
    for (const pragmas of nonDurableCases) {
        const fixture = makeRealSQLiteReader(t, pragmas);
        const { controller } = buildControllerFromSource(v56Source, fixture.db);
        await assert.rejects(
            () => controller.beginSessionAttempt(undefined, 'p04-a-student', 'epoch-fail', () => true, () => true),
            /O SQLite não confirmou uma configuração durável/,
        );
        assert.equal(fixture.getRows('ifrn_session_attempts').length, 0);
    }
});

test('P0.4 V5.6 validates record existence, synchronous type/value, and journal_mode normalization fail-closed', async t => {
    const v56Source = fs.readFileSync(ISOLATION_PATH, 'utf8');

    const validEdgeCases = [
        { syncRows: [{ synchronous: '2' }], journalRows: [{ journal_mode: ' WAL ' }] },
        { syncRows: [{ synchronous: 3 }], journalRows: [{ journal_mode: 'DELETE' }] },
        { syncRows: [{ synchronous: ' 3 ' }], journalRows: [{ journal_mode: 'Persist' }] },
    ];
    for (const edge of validEdgeCases) {
        const fixture = makeRealSQLiteReader(t, [], async sql => {
            if (sql === 'PRAGMA synchronous') return makeRowsResult(edge.syncRows);
            if (sql === 'PRAGMA journal_mode') return makeRowsResult(edge.journalRows);
            return undefined;
        });
        const { controller } = buildControllerFromSource(v56Source, fixture.db);
        const attempt = await controller.beginSessionAttempt(undefined, 'p04-a-student', 'epoch-norm', () => true, () => true);
        assert.equal(attempt.state, 'pending');
    }

    const invalidEdgeCases = [
        { syncRows: [], journalRows: [{ journal_mode: 'wal' }] },
        { syncRows: [{ synchronous: 2 }], journalRows: [] },
        { syncRows: [undefined], journalRows: [{ journal_mode: 'wal' }] },
        { syncRows: [{}], journalRows: [{ journal_mode: 'wal' }] },
        { syncRows: [{ synchronous: null }], journalRows: [{ journal_mode: 'wal' }] },
        { syncRows: [{ synchronous: true }], journalRows: [{ journal_mode: 'wal' }] },
        { syncRows: [{ synchronous: 2.5 }], journalRows: [{ journal_mode: 'wal' }] },
        { syncRows: [{ synchronous: 'FULL' }], journalRows: [{ journal_mode: 'wal' }] },
        { syncRows: [{ synchronous: '2abc' }], journalRows: [{ journal_mode: 'wal' }] },
        { syncRows: [{ synchronous: '' }], journalRows: [{ journal_mode: 'wal' }] },
        { syncRows: [{ synchronous: 1 }], journalRows: [{ journal_mode: 'wal' }] },
        { syncRows: [{ synchronous: 4 }], journalRows: [{ journal_mode: 'wal' }] },
        { syncRows: [{ synchronous: 2 }], journalRows: [{ journal_mode: '' }] },
        { syncRows: [{ synchronous: 2 }], journalRows: [{ journal_mode: null }] },
        { syncRows: [{ synchronous: 2 }], journalRows: [{ journal_mode: 123 }] },
        { syncRows: [{ synchronous: 2 }], journalRows: [{ journal_mode: 'MEMORY' }] },
    ];
    for (const edge of invalidEdgeCases) {
        const fixture = makeRealSQLiteReader(t, [], async sql => {
            if (sql === 'PRAGMA synchronous') return makeRowsResult(edge.syncRows);
            if (sql === 'PRAGMA journal_mode') return makeRowsResult(edge.journalRows);
            return undefined;
        });
        const { controller } = buildControllerFromSource(v56Source, fixture.db);
        await assert.rejects(
            () => controller.beginSessionAttempt(undefined, 'p04-a-student', 'epoch-invalid', () => true, () => true),
            /O SQLite não confirmou uma configuração durável/,
        );
        assert.equal(fixture.getRows('ifrn_session_attempts').length, 0);
    }
});
