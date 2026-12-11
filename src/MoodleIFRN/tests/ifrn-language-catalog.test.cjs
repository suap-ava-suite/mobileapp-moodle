const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const os = require('node:os');
const { publishAndroidLanguage } = require('../scripts/build-android-web.cjs');
const { readIfrnLanguageEntries } = require('./helpers/ifrn-language-catalog.cjs');

const root = path.join(__dirname, '..');
const file = path.join(root, 'services_mobile', 'ifrn-language.ts');
const text = fs.readFileSync(file, 'utf8');
const sha256 = content => createHash('sha256').update(content).digest('hex');
const orderedPairsHash = 'f1b0bad9ed4039f44004d80879ec46abc46ed74e3bdc69081ec340e26b7193a1';
const androidJsonHash = 'c3168bdba89718ddb7be3002bad5549d05ee0be7bedd9e3edb5d18ab80621ff4';

const asSource = properties => `const IFRN_PT_BR = { ${properties} };`;

test('the Android builder publishes the reference JSON bytes to an isolated www directory', t => {
    const output = fs.mkdtempSync(path.join(os.tmpdir(), 'ifrn-language-catalog-'));
    t.after(() => fs.rmSync(output, { recursive: true }));

    assert.equal(publishAndroidLanguage(file, output), 2837);
    const bytes = fs.readFileSync(path.join(output, 'assets/lang/pt-br.json'));
    const entries = readIfrnLanguageEntries(text, file);

    assert.equal(sha256(bytes), androidJsonHash);
    assert.equal(bytes.toString('utf8'), JSON.stringify(Object.fromEntries(entries)));
    assert.deepEqual(Object.entries(JSON.parse(bytes)), entries);
});

test('the real catalog preserves its unique entries and both reference hashes', () => {
    const entries = readIfrnLanguageEntries(text, file);

    assert.equal(entries.length, 2837);
    assert.equal(new Set(entries.map(([key]) => key)).size, entries.length);
    assert.equal(sha256(JSON.stringify(entries)), orderedPairsHash);
    assert.equal(sha256(JSON.stringify(Object.fromEntries(entries))), androidJsonHash);

    const catalog = Object.fromEntries(entries);
    assert.equal(catalog['core.confirmleavepagetitle'], 'Sair da página?');
    assert.equal(catalog['core.confirmleavepagedescription'], 'Alterações não salvas serão perdidas.');
    assert.equal(catalog['core.leave'], 'Sair');
    assert.equal(catalog['addon.calendar.monthlyview'], 'Visão mensal');
});

test('single and double quoted fixtures preserve Unicode, escapes, whitespace, empty text and placeholders', () => {
    const expected = [
        ['quotes', `Ele disse "olá" e 'tchau'`],
        ['escapes', 'C:\\curso\nlinha\taba\rretorno'],
        ['unicode', 'café 🚀 e\u0301'],
        ['empty', ''],
        ['spacing', '  começo  fim  '],
        ['params', 'Olá {{$a->name}} · {{$a}} · {$count} · %1$s'],
    ];
    const single = String.raw`'quotes': 'Ele disse "olá" e \'tchau\'',
        'escapes': 'C:\\curso\nlinha\taba\rretorno',
        'unicode': 'caf\u00e9 \u{1F680} e\u0301',
        'empty': '', 'spacing': '  começo  fim  ',
        'params': 'Olá {{$a->name}} · {{$a}} · {$count} · %1$s'`;
    const double = `const IFRN_PT_BR = ${JSON.stringify(Object.fromEntries(expected))};`;

    assert.deepEqual(readIfrnLanguageEntries(asSource(single)), expected);
    assert.deepEqual(readIfrnLanguageEntries(double), expected);
    assert.throws(() => JSON.parse(`{${single}}`), SyntaxError);
});

test('the ordered pairs preserve declaration order even when JSON orders integer keys differently', () => {
    const entries = readIfrnLanguageEntries(asSource('"2": "dois", "1": "um", "end": "fim"'));

    assert.deepEqual(entries.map(([key]) => key), ['2', '1', 'end']);
    assert.equal(JSON.stringify(Object.fromEntries(entries)), '{"1":"um","2":"dois","end":"fim"}');
});

const originalFixture = String.raw`"first": "Olá {{$a}}", "second": "linha\nfim"`;
const fixtureHash = sha256(JSON.stringify([['first', 'Olá {{$a}}'], ['second', 'linha\nfim']]));
for (const [name, properties] of [
    ['removed entry', '"first": "Olá {{$a}}"'],
    ['added entry', `${originalFixture}, "third": "novo"`],
    ['renamed key', originalFixture.replace('first', 'other')],
    ['modified translation', originalFixture.replace('Olá', 'Oi')],
    ['changed placeholder', originalFixture.replace('{{$a}}', '{{$b}}')],
    ['different interpreted escape', originalFixture.replace(String.raw`\n`, String.raw`\\n`)],
    ['changed order', String.raw`"second": "linha\nfim", "first": "Olá {{$a}}"`],
]) {
    test(`the ordered hash detects: ${name}`, () => {
        assert.equal(sha256(JSON.stringify(readIfrnLanguageEntries(asSource(originalFixture)))), fixtureHash);
        assert.notEqual(sha256(JSON.stringify(readIfrnLanguageEntries(asSource(properties)))), fixtureHash);
    });
}

for (const [name, fixture, message] of [
    ['escaped duplicate key', asSource(String.raw`"key": "a", "k\u0065y": "b"`), /Duplicate translation key: "key"/],
    ['prototype setter', asSource('"__proto__": "a"'), /different semantics/],
    ['malformed Unicode escape', asSource(String.raw`"key": "x\u00GG"`), /Hexadecimal digit expected/],
    ['dynamic value', asSource('"key": buildTranslation()'), /string literal key and value/],
    ['non-string value', asSource('"key": 1'), /string literal key and value/],
    ['computed key', asSource('["key"]: "a"'), /string literal key and value/],
    ['spread property', asSource('...other'), /string literal key and value/],
    ['dynamic initializer', 'const IFRN_PT_BR = buildCatalog();', /object literal/],
    ['mutable declaration', 'let IFRN_PT_BR = {"key": "a"};', /must be a const/],
    ['missing declaration', 'const another = {"key": "a"};', /exactly one/],
    ['ambiguous declaration', `${asSource('"key": "a"')} ${asSource('"other": "b"')}`, /exactly one/],
]) {
    test(`the extractor rejects ${name} with a source location`, () => {
        assert.throws(() => readIfrnLanguageEntries(fixture, 'fixture.ts'), error => {
            assert.match(error.message, /^fixture\.ts:\d+:\d+:/);
            assert.match(error.message, message);

            return true;
        });
    });
}
