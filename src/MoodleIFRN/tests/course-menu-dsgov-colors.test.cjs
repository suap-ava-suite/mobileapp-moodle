const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const courseDir = path.resolve(__dirname, '../moodle-course');

test('acessibilidade do curso usa paleta azul DSGOV sem restos verde-petróleo', () => {
    const scss = fs.readFileSync(path.join(courseDir, 'course-menu.scss'), 'utf8').replace(/\r\n/g, '\n');
    const css = require('sass').compile(path.join(courseDir, 'course-menu.scss')).css;

    const a11yStart = scss.indexOf('.ifrn-ava-a11y {\n    --ifrn-web-menu:');
    assert.notEqual(a11yStart, -1, 'bloco de tokens de .ifrn-ava-a11y encontrado');
    const a11yBlock = scss.slice(a11yStart);

    assert.match(a11yBlock, /--ifrn-web-menu:\s*#1351b4/i);
    assert.match(a11yBlock, /--ifrn-web-menu-dark:\s*#0c326f/i);
    assert.match(a11yBlock, /--ifrn-web-menu-soft:\s*#eaeff8/i);
    assert.match(a11yBlock, /\.ifrn-ava-a11y__close\s*\{[\s\S]*?background:\s*var\(--ifrn-web-menu-soft\)[\s\S]*?color:\s*var\(--ifrn-web-menu\)/);
    assert.doesNotMatch(css, /#0c8d93|#075e63|#d8f4f1|#fde8e7|#b42318/i);
});

test('mensagens e notificações do curso usam tokens azuis DSGOV sem restos verde-petróleo', () => {
    const scss = fs.readFileSync(path.join(courseDir, 'moodle-course.scss'), 'utf8').replace(/\r\n/g, '\n');
    const css = require('sass').compile(path.join(courseDir, 'moodle-course.scss')).css;

    const start = scss.indexOf('page-addon-messages-group-conversations,\npage-addon-messages-contacts,');
    const end = scss.indexOf('/* Gaveta de blocos aberta pelo menu do curso.', start);
    assert.ok(start !== -1 && end > start, 'bloco de mensagens e notificações encontrado');

    const section = scss.slice(start, end);
    assert.match(section, /--ifrn-web-menu:\s*var\(--ifrn-primary,\s*#1351b4\)/i);
    assert.match(section, /--ifrn-web-menu-dark:\s*var\(--ifrn-active,\s*#0c326f\)/i);
    assert.match(section, /--ifrn-web-menu-soft:\s*var\(--ifrn-selected,\s*#eaeff8\)/i);
    assert.match(section, /--ion-color-primary:\s*var\(--ifrn-web-menu\)/);
    assert.match(section, /--addon-messages-discussion-badge:\s*var\(--ifrn-web-menu\)/);
    assert.match(section, /rgba\(var\(--ifrn-primary-rgb,\s*19,\s*81,\s*180\),\s*0\.22\)/);
    assert.doesNotMatch(section, /#0c8d93|#075e63|#d8f4f1|#20a4aa|12 141 147/i);
    assert.match(css, /page-addon-messages-group-conversations[\s\S]*?--ifrn-web-menu:\s*var\(--ifrn-primary,\s*#1351b4\)/i);
});
