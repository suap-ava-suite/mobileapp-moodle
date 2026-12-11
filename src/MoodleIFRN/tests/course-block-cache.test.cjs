const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../moodle-course/course-block-cache.ts'), 'utf8');

function createHarness() {
    let current = { id: 'academic', userId: 7, url: 'https://academic.example', loggedOut: false };
    let calls = 0;
    const listeners = new Map();
    const blocks = [{ name: 'html', visible: true, contents: { content: '<p>Fictício</p>' } }];
    const exports = {};
    const code = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true },
    }).outputText;
    vm.runInNewContext(code, { exports, require(id) {
        if (id === '@angular/core') return { Injectable: () => value => value };
        if (id === '@features/block/services/block-helper') return { CoreBlockHelper: { getCourseBlocks: async () => { calls++; return blocks; } } };
        if (id === '@services/sites') return { CoreSites: { getCurrentSite: () => ({
            getId: () => current.id, getUserId: () => current.userId, getURL: () => current.url,
            isLoggedOut: () => current.loggedOut,
        }) } };
        if (id === '@static/events') return { CoreEvents: {
            LOGIN: 'login', SITE_UPDATED: 'site', LOGOUT: 'logout',
            on: (event, callback) => listeners.set(event, callback),
        } };
        throw new Error(`Unexpected import ${id}`);
    } });

    return {
        cache: new exports.IfrnCourseBlocksCache(),
        calls: () => calls,
        change: value => { current = { ...current, ...value }; },
        fire: event => listeners.get(event)?.(),
    };
}

test('coalesces concurrent course block requests and reuses the short-lived result', async () => {
    const harness = createHarness();
    const first = harness.cache.getCourseBlocks(12);
    const second = harness.cache.getCourseBlocks(12);
    assert.equal(first, second);
    await Promise.all([first, second]);
    await harness.cache.getCourseBlocks(12);
    assert.equal(harness.calls(), 1);
});

test('scopes block cache by site and Moodle user and invalidates on logout/login events', async () => {
    const harness = createHarness();
    await harness.cache.getCourseBlocks(12);
    harness.change({ userId: 8 });
    await harness.cache.getCourseBlocks(12);
    harness.change({ id: 'presencial', userId: 7, url: 'https://presencial.example' });
    await harness.cache.getCourseBlocks(12);
    assert.equal(harness.calls(), 3);
    harness.fire('logout');
    await harness.cache.getCourseBlocks(12);
    assert.equal(harness.calls(), 4);
});
