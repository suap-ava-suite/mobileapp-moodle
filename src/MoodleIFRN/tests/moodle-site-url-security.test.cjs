'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync('src/MoodleIFRN/services_mobile/moodle-site.service.ts', 'utf8');
const start = source.indexOf('export function resolveMoodleSiteUrl(');
assert.notEqual(start, -1, 'resolveMoodleSiteUrl must remain exported');
let depth = 0;
let opened = false;
let end = start;
for (; end < source.length; end++) {
    if (source[end] === '{') {
        depth++;
        opened = true;
    } else if (source[end] === '}' && opened && --depth === 0) {
        end++;
        break;
    }
}
assert.ok(opened && depth === 0, 'resolveMoodleSiteUrl must have a complete function body');
const helper = source.slice(start, end);
const compiled = ts.transpileModule(helper, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const api = {};
vm.runInNewContext(compiled, { exports: api, URL, IFRN_MOODLE_PRESENCIAL_URL: 'https://presencial.ava.ifrn.edu.br' });

test('URLs de cursos aceitam somente HTTPS dos domínios Moodle IFRN', () => {
    const resolve = api.resolveMoodleSiteUrl;
    assert.equal(resolve('https://academico.ava.ifrn.edu.br/curso/1'), 'https://academico.ava.ifrn.edu.br');
    assert.equal(resolve('https://presencial.ava.ifrn.edu.br/curso/1'), 'https://presencial.ava.ifrn.edu.br');
    assert.equal(resolve('https://fic.ava.ifrn.edu.br/curso/1'), 'https://fic.ava.ifrn.edu.br');
    for (const candidate of [
        'http://academico.ava.ifrn.edu.br/',
        'https://ava.ifrn.edu.br.attacker.example/',
        'https://attacker.example/',
        'https://user:password@academico.ava.ifrn.edu.br/',
        'https://academico.ava.ifrn.edu.br:8443/',
        'javascript:alert(1)',
    ]) {
        assert.equal(resolve(candidate), 'https://presencial.ava.ifrn.edu.br', candidate);
    }
});
