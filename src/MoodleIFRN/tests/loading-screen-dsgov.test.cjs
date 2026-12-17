'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const sass = require('sass');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const IFRN_ROOT = path.resolve(__dirname, '..');

function readRepo(relPath) {
    return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

test('splash-logo.png é um PNG válido não vazio do padrão Tela de carregamento-2-Azul', () => {
    const logoPath = path.join(IFRN_ROOT, 'mobilemoodle/static/theme/ifrn/img/splash-logo.png');
    const buf = fs.readFileSync(logoPath);
    assert.ok(buf.length > 2000, 'splash-logo.png deve estar presente e não vazio');
    // Assinatura PNG + IHDR 512x512
    assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.equal(buf.readUInt32BE(16), 512);
    assert.equal(buf.readUInt32BE(20), 512);
});

test('ifrn-course-loading segue a camada Tela de carregamento-2-Azul e suporta modo inline', () => {
    const tsSource = readRepo('src/MoodleIFRN/moodle-course/ifrn-course-loading.component.ts');
    const html = readRepo('src/MoodleIFRN/moodle-course/ifrn-course-loading.component.html');
    const scss = readRepo('src/MoodleIFRN/moodle-course/ifrn-course-loading.component.scss');
    const css = sass.compile(path.join(IFRN_ROOT, 'moodle-course/ifrn-course-loading.component.scss')).css;

    assert.match(tsSource, /@Input\(\) logoUrl = 'mobilemoodle\/static\/theme\/ifrn\/img\/splash-logo\.png'/);
    assert.match(tsSource, /@Input\(\) inline = false/);
    assert.match(html, /ava-splash--fullscreen/);
    assert.match(html, /ava-splash--inline/);
    assert.match(html, /stop-color="#1351b4"/);
    assert.match(scss, /\.ava-splash__gauge-track\s*\{[\s\S]*?stroke:\s*transparent/);
    assert.match(scss, /\.ava-splash__gauge-arc\s*\{[\s\S]*?stroke-width:\s*7\.5/);
    assert.match(scss, /\.ava-splash__logo\s*\{[\s\S]*?background:\s*#ffffff[\s\S]*?box-shadow:\s*0 4px 18px/);
    assert.match(scss, /\.ava-splash__text\s*\{[\s\S]*?font-weight:\s*400/);
    assert.ok(css.includes('.ava-splash--inline'), 'estilo inline deve compilar corretamente');
});

test('transição de logout mantém paridade exata entre logout-transition.ts, patch-moodle-ifrn.js e src/index.html', () => {
    const tsSource = readRepo('src/MoodleIFRN/navigation/logout-transition.ts');
    const patchSource = readRepo('src/MoodleIFRN/patch-moodle-ifrn.js');
    const indexHtml = readRepo('src/index.html');

    for (const [name, content] of [
        ['logout-transition.ts', tsSource],
        ['patch-moodle-ifrn.js', patchSource],
        ['src/index.html', indexHtml],
    ]) {
        assert.match(content, /track\.setAttribute\('stroke', 'transparent'\)/, `${name} deve remover trilha cinza`);
        assert.match(content, /arc\.setAttribute\('stroke', '#1351b4'\)/, `${name} deve manter arco azul DSGOV`);
        assert.match(content, /arc\.setAttribute\('stroke-width', '7\.5'\)/, `${name} deve usar arco 7.5`);
        assert.match(content, /box-shadow:0 4px 18px rgba\(7,29,65,0\.16\)/, `${name} deve aplicar sombra suave no círculo`);
        assert.match(content, /font-weight:400;color:#1d1d1d/, `${name} deve aplicar tipografia regular`);
    }
});

test('tela de carregamento padrão é usada na entrada do Painel/Curso e não substitui abas internas do curso', () => {
    for (const template of [
        'src/MoodleIFRN/marketplace-ifrn/marketplace-ifrn.html',
        'src/MoodleIFRN/painel-enrol/painel-enrol.html',
        'src/MoodleIFRN/painel/painel.html',
    ]) {
        const html = readRepo(template);
        assert.match(html, /<ifrn-course-loading\b/, `${template} deve usar <ifrn-course-loading>`);
        assert.doesNotMatch(html, /<ion-spinner\b/, `${template} não deve renderizar <ion-spinner> legado`);
    }

    for (const internalTemplate of [
        'src/MoodleIFRN/moodle-course/course-grades-report.html',
        'src/MoodleIFRN/academic-calendar/course-calendar.component.html',
    ]) {
        const html = readRepo(internalTemplate);
        assert.doesNotMatch(html, /<ifrn-course-loading\b/, `${internalTemplate} não deve exibir tela cheia de carregamento`);
    }

    for (const legacyFile of [
        'src/MoodleIFRN/mobilemoodle/index.html',
        'src/MoodleIFRN/mobilemoodle/core_mobile/app-status.ts',
        'src/MoodleIFRN/mobilemoodle/mobilemoodle.js',
    ]) {
        const content = readRepo(legacyFile);
        assert.doesNotMatch(content, /#61c924|#098e95|#0b6064/, `${legacyFile} não deve manter gradiente verde/petróleo`);
        assert.match(content, /#1351b4/i, `${legacyFile} deve usar azul DSGOV #1351b4`);
    }
});

test('moodle-course.scss não substitui core-loading/ion-loading das abas internas (Competências, Conclusão, Participantes)', () => {
    const css = sass.compile(path.join(IFRN_ROOT, 'moodle-course/moodle-course.scss')).css;
    assert.doesNotMatch(css, /ifrn-dsgov-loader-spin/, 'não deve sobrescrever spinner nativo das abas internas');
    assert.doesNotMatch(css, /ion-loading \.loading-wrapper ion-spinner::after/);
});
