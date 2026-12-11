'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { runIfrnTests, discoverSuites } = require('../scripts/run-ifrn-tests.cjs');

test('runner descobre suítes CJS e ESM em ordem determinística e detecta suítes travadas como STUCK_TIMEOUT', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ifrn-runner-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    fs.writeFileSync(path.join(dir, 'b-esm.test.mjs'), `
        import assert from 'node:assert/strict';
        import test from 'node:test';
        test('esm passa', () => { assert.equal(1 + 1, 2); });
    `, 'utf8');

    fs.writeFileSync(path.join(dir, 'a-fail.test.cjs'), `
        const assert = require('node:assert/strict');
        const test = require('node:test');
        test('falha real', () => { assert.equal(1, 2); });
    `, 'utf8');

    fs.writeFileSync(path.join(dir, 'c-stuck.test.cjs'), `
        const test = require('node:test');
        setInterval(() => {}, 1000);
        test('mantém event loop ativo até o timeout', () => new Promise(() => {}));
    `, 'utf8');

    const discovered = discoverSuites(dir, []).map(p => path.basename(p));
    assert.deepEqual(discovered, ['a-fail.test.cjs', 'b-esm.test.mjs', 'c-stuck.test.cjs']);

    const report = await runIfrnTests({
        timeoutMs: 1200,
        concurrency: 2,
        coverage: false,
        coverageJson: null,
        jsonOut: null,
        suites: [],
        testsDir: dir,
        excludeWorktreeOnly: false,
    });

    assert.equal(report.summary.totalDiscovered, 3);
    assert.equal(report.summary.passedSuites, 1);
    assert.equal(report.summary.failedSuites, 1);
    assert.equal(report.summary.stuckSuites, 1);

    const byName = new Map(report.results.map(r => [r.suite, r]));
    assert.equal(byName.get('b-esm.test.mjs').status, 'PASS');
    assert.equal(byName.get('a-fail.test.cjs').status, 'FAIL');
    assert.equal(byName.get('c-stuck.test.cjs').status, 'STUCK_TIMEOUT');
    assert.equal(byName.get('c-stuck.test.cjs').timedOut, true);
    assert.equal(report.failures.length, 2);
});
