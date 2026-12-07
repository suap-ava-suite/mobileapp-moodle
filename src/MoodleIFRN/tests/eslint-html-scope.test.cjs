const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { ESLint } = require('eslint');
const { JSDOM } = require('jsdom');

const lint = new ESLint({ cwd: path.resolve(__dirname, '../../..') });
const selfClosing = '@angular-eslint/template/prefer-self-closing-tags';
const angularTemplate = 'src/MoodleIFRN/painel/painel-native.html';
const browserHtml = [
    'src/MoodleIFRN/mobilemoodle/index.html',
    'src/MoodleIFRN/mobilemoodle/pages/curso.html',
    'src/MoodleIFRN/mobilemoodle/pages/erros.html',
    'src/MoodleIFRN/mobilemoodle/pages/painel.html',
];

test('apenas a regra de fechamento muda no HTML legado e os diagnósticos de acessibilidade continuam ativos', async () => {
    const angular = await lint.calculateConfigForFile(angularTemplate);

    assert.deepEqual(angular.rules[selfClosing], [2]);
    assert.deepEqual(angular.rules['@angular-eslint/template/valid-aria'], [2]);
    assert.deepEqual(angular.rules['@angular-eslint/template/elements-content'], [2]);
    assert.deepEqual(angular.rules['max-len'], [2, { code: 140 }]);
    const expected = { ...angular.rules, [selfClosing]: [0] };
    for (const file of browserHtml) {
        assert.equal(await lint.isPathIgnored(file), false, file);
        const config = await lint.calculateConfigForFile(file);
        assert.equal(config.languageOptions.parser, angular.languageOptions.parser, file);
        assert.deepEqual(config.rules, expected, file);
    }

    const source = '<ion-icon name="options-outline"></ion-icon><img src="demo.png">';
    const [legacyResult] = await lint.lintText(source, { filePath: browserHtml[0] });
    const [angularResult] = await lint.lintText(source, { filePath: angularTemplate });
    const rules = result => result.messages.map(message => message.ruleId);
    assert.deepEqual(rules(legacyResult), ['@angular-eslint/template/alt-text']);
    assert.deepEqual(rules(angularResult), [selfClosing, '@angular-eslint/template/alt-text']);
});

test('o parser do navegador muda a hierarquia do ícone HTML e preserva a árvore de SVG', () => {
    const closed = JSDOM.fragment('<ion-icon></ion-icon><span>Filtros</span>');
    const shortened = JSDOM.fragment('<ion-icon /><span>Filtros</span>');
    assert.equal(closed.querySelector('ion-icon span'), null);
    assert.ok(shortened.querySelector('ion-icon span'));

    const svg = JSDOM.fragment('<svg><defs><linearGradient><stop offset="0%"></stop></linearGradient></defs><circle r="54"></circle></svg>');
    const shortSvg = JSDOM.fragment('<svg><defs><linearGradient><stop offset="0%" /></linearGradient></defs><circle r="54" /></svg>');
    assert.ok(svg.isEqualNode(shortSvg));
});
