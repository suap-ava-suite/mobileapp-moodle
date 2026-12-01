const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const courseDir = path.resolve(__dirname, '../moodle-course');

test('fluxo de prova (mod_quiz) aplica tokens azuis DSGOV nas páginas, modais e alertas', () => {
    const scss = fs.readFileSync(path.join(courseDir, 'moodle-course.scss'), 'utf8');
    const css = require('sass').compile(path.join(courseDir, 'moodle-course.scss')).css;

    const start = scss.indexOf('/* =========================================================\n * Questionário / Prova (mod_quiz)');
    const end = scss.indexOf('@media (max-width: 767px)', start);
    assert.ok(start !== -1 && end > start, 'seção de estilos da prova (mod_quiz) encontrada');

    const section = scss.slice(start, end);

    // Páginas da prova e modais/alertas fora de page-core-mainmenu devem herdar tokens DSGOV.
    for (const selector of [
        'page-addon-mod-quiz-index',
        'page-addon-mod-quiz-player',
        'page-addon-mod-quiz-review',
        'addon-mod-quiz-navigation-modal',
        'page-addon-mod-quiz-preflight-modal',
        'ion-modal:has(addon-mod-quiz-navigation-modal)',
        'ion-modal:has(page-addon-mod-quiz-preflight-modal)',
        'html.ifrn-course-context ion-alert',
    ]) {
        assert.ok(section.includes(selector), `seletor obrigatório presente: ${selector}`);
        assert.ok(css.includes(selector), `seletor compilado no CSS final: ${selector}`);
    }

    assert.match(section, /--ifrn-quiz-primary:\s*var\(--ifrn-primary,\s*#1351b4\)/i);
    assert.match(section, /--ifrn-quiz-dark:\s*var\(--ifrn-active,\s*#0c326f\)/i);
    assert.match(section, /--ifrn-quiz-soft:\s*var\(--ifrn-selected,\s*#eaeff8\)/i);
    assert.match(section, /--ifrn-quiz-border:\s*var\(--ifrn-border-blue,\s*#c5d6f5\)/i);
    assert.match(section, /--ion-color-primary:\s*var\(--ifrn-quiz-primary\)/);
    assert.match(section, /--core-question-saved-color-bg:\s*var\(--ifrn-quiz-soft\)/);
    assert.doesNotMatch(section, /#f98012|#0c8d93|#075e63|#d8f4f1/i);
});

test('controles da prova (botões, cartões de questão, cronômetro, rádio/checkbox e navegação) usam paleta DSGOV sem quebrar alertas críticos', () => {
    const scss = fs.readFileSync(path.join(courseDir, 'moodle-course.scss'), 'utf8');

    const start = scss.indexOf('/* =========================================================\n * Questionário / Prova (mod_quiz)');
    const end = scss.indexOf('@media (max-width: 767px)', start);
    const section = scss.slice(start, end);

    assert.match(section, /ion-button\.button-solid:not\(\.ion-color\)[\s\S]*?--background:\s*var\(--ifrn-quiz-primary\)/);
    assert.match(section, /ion-button\.button-outline:not\(\.ion-color\)[\s\S]*?--border-color:\s*var\(--ifrn-quiz-primary\)[\s\S]*?--color:\s*var\(--ifrn-quiz-primary\)/);
    assert.match(section, /page-addon-mod-quiz-player core-timer:not\(\[class\*="core-timer-timeleft-"\]\)/);
    assert.match(section, /addon-mod-quiz-question-card ion-item-divider[\s\S]*?--background:\s*var\(--ifrn-quiz-soft\)/);
    assert.match(section, /ion-radio:not\(\.ion-color\)[\s\S]*?--color-checked:\s*var\(--ifrn-quiz-primary\)/);
    assert.match(section, /ion-checkbox:not\(\.ion-color\)[\s\S]*?--checkbox-background-checked:\s*var\(--ifrn-quiz-primary\)/);
    assert.match(section, /addon-mod-quiz-navigation-modal ion-item\[aria-current="page"\][\s\S]*?border-inline-start:\s*4px solid var\(--ifrn-quiz-primary\)/);
    assert.match(scss, /body\.color_mode_high_contrast page-addon-mod-quiz-player/);
    assert.match(scss, /body\.color_mode_colorblind page-addon-mod-quiz-player/);
});

test('botões de navegação da prova sobem para logo abaixo da questão e Main Menu reserva safe-area inferior do Android', () => {
    const courseScss = fs.readFileSync(path.join(courseDir, 'moodle-course.scss'), 'utf8');
    const shellScssPath = path.resolve(__dirname, '../navigation/navigation-shell.scss');
    const shellScss = fs.readFileSync(shellScssPath, 'utf8');
    const shellCss = require('sass').compile(shellScssPath).css;

    assert.match(
        courseScss,
        /page-addon-mod-quiz-player core-loading\.has-spacer ion-row\.spacer-top\s*\{[\s\S]*?flex-grow:\s*0;[\s\S]*?align-content:\s*flex-start;/,
    );
    assert.match(
        shellScss,
        /html\.ifrn-shell ion-app > ion-router-outlet > page-core-mainmenu > ion-tabs\.placement-bottom\s*\{[\s\S]*?bottom:\s*var\(--ion-safe-area-bottom,\s*0px\);[\s\S]*?height:\s*calc\(100% - var\(--ion-safe-area-bottom,\s*0px\)\);/,
    );
    assert.match(shellCss, /page-core-mainmenu > ion-tabs\.placement-bottom/);
    assert.match(shellCss, /--ion-safe-area-bottom:\s*0px/);
});
