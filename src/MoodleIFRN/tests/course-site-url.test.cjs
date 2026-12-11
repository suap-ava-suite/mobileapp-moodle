'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const courseDir = path.resolve(__dirname, '../moodle-course');

function loadHostnameHelper() {
    const source = fs.readFileSync(path.join(courseDir, 'course-site-url.ts'), 'utf8');
    const javascript = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    let parses = 0;
    class CountedURL extends URL {
        constructor(...args) {
            parses++;
            super(...args);
        }
    }
    const exports = {};
    vm.runInNewContext(javascript, { exports, URL: CountedURL, WeakMap });

    return { ...exports, get parses() { return parses; } };
}

test('course host cache parses once per unchanged Moodle site URL and invalidates when the URL changes', () => {
    const helper = loadHostnameHelper();
    let rawUrl = 'https://presencial.ava.ifrn.edu.br/';
    const site = { getURL: () => rawUrl };

    assert.equal(helper.getIfrnSiteHostname(site), 'presencial.ava.ifrn.edu.br');
    assert.equal(helper.getIfrnSiteHostname(site), 'presencial.ava.ifrn.edu.br');
    assert.equal(helper.getIfrnSiteHostname(site), 'presencial.ava.ifrn.edu.br');
    assert.equal(helper.parses, 1, 'repeated template checks avoid redundant URL parsing');

    rawUrl = 'https://academico.ava.ifrn.edu.br';
    assert.equal(helper.getIfrnSiteHostname(site), 'academico.ava.ifrn.edu.br');
    assert.equal(helper.parses, 2, 'a changed site URL recomputes its host');

    rawUrl = 'not a URL';
    assert.equal(helper.getIfrnSiteHostname(site), undefined);
    assert.equal(helper.getIfrnSiteHostname(site), undefined);
    assert.equal(helper.parses, 3, 'an invalid URL is cached as invalid for that unchanged site object');
});

test('course header, menus and breadcrumbs share the bounded-lifetime site-host helper', () => {
    for (const file of ['course-header.ts', 'course-menu.ts', 'course-breadcrumb-bar.ts', 'course-breadcrumb.ts']) {
        const source = fs.readFileSync(path.join(courseDir, file), 'utf8');
        assert.match(source, /getIfrnSiteHostname/ , `${file} uses the shared hostname cache`);
    }
});
