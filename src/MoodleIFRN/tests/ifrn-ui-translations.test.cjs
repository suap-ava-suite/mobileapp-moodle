const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

test('custom calendar UI labels exist in PT-BR and English while AVA-provided content is untouched', () => {
    const file = path.join(__dirname, '../services_mobile/ifrn-language.ts');
    const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const module = { exports: {} };
    const translate = { setTranslation() {}, instant: key => key, onLangChange: { subscribe: () => ({ unsubscribe() {} }) } };
    vm.runInNewContext(js, {
        module,
        exports: module.exports,
        require: id => {
            if (id === '@services/lang') return { CoreLang: {} };
            if (id === '@singletons') return { Translate: translate };
            if (id === '../mobilemoodle/core_mobile/oauth-profile') return { hasOAuthProfileMode: () => false, readOAuthProfile: () => null };
            throw new Error(`Unexpected import: ${id}`);
        },
    });
    const { translateIfrnUi } = module.exports;

    assert.equal(translateIfrnUi('ifrn.calendar.title', 'pt-br'), 'Calendário');
    assert.equal(translateIfrnUi('ifrn.calendar.title', 'en'), 'Calendar');
    assert.equal(translateIfrnUi('ifrn.calendar.missingEnvironments', 'en', { environments: 'AVA Presencial' }),
        'To also show dates from AVA Presencial, open a course from that environment in the Dashboard.');
    assert.equal(translateIfrnUi('ifrn.course.accessibility', 'pt-br'), 'Acessibilidade');
    assert.equal(translateIfrnUi('ifrn.course.accessibility', 'en'), 'Accessibility');
    assert.equal(translateIfrnUi('ifrn.course.tab.grades', 'en'), 'Grades');
    assert.equal(translateIfrnUi('ifrn.course.tab.competencies', 'en'), 'Competencies');
    assert.equal(translateIfrnUi('ifrn.course.openProfile', 'en', { name: 'Ada' }), "Open Ada’s profile");
    const courseTemplate = fs.readFileSync(path.join(__dirname, '../moodle-course/course-header.html'), 'utf8');
    const courseFiles = [
        'course-header.html', 'course-menu.html', 'course-breadcrumb-bar.html',
        'course-header.ts', 'course-menu.ts', 'course-breadcrumb-bar.ts',
    ].map(file => fs.readFileSync(path.join(__dirname, '../moodle-course', file), 'utf8'));
    const panelTemplate = fs.readFileSync(path.join(__dirname, '../painel/painel-native.html'), 'utf8');
    assert.match(courseTemplate, /t\('ifrn\.course\.accessibility'\)/);
    assert.match(courseTemplate, /\[language\]="currentLanguage"/);
    assert.match(panelTemplate, />Painel AVA<\/span>/, 'Panel brand remains in Portuguese');
    assert.ok(panelTemplate.includes('>Filtros<'), 'Panel labels remain in Portuguese');
    const courseUiKeys = [...new Set(courseFiles.join('\n').match(/ifrn\.course\.[\w.]+/g) || [])];
    assert.ok(courseUiKeys.length >= 50, 'course templates reference the localized interface catalog');
    for (const key of courseUiKeys) {
        assert.notEqual(translateIfrnUi(key, 'pt-br'), key, `${key} has a Portuguese value`);
        assert.notEqual(translateIfrnUi(key, 'en'), key, `${key} has an English value`);
    }
    assert.equal(translateIfrnUi('content.from.teacher', 'en'), 'content.from.teacher', 'unknown academic content is not translated by the app');
});
