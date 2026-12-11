const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

test('the mobile accessibility menus do not expose the desktop mouse cursor option', () => {
    const root = path.join(__dirname, '..');
    const paths = [
        'mobilemoodle/index.html',
        'mobilemoodle/core_mobile/app-accessibility.ts',
        'mobilemoodle/core_mobile/global.d.ts',
        'mobilemoodle/static/theme/ifrn/scss/_accessibility.scss',
        'mobilemoodle/static/theme/ifrn/scss/painel.scss',
        'painel/painel-native.ts',
        'moodle-course/course-menu.ts',
        'moodle-course/moodle-course.scss',
    ];
    for (const relative of paths) {
        assert.doesNotMatch(fs.readFileSync(path.join(root, relative), 'utf8'), /big_cursor|Cursor do mouse grande/iu, relative);
    }
});

test('the app viewport permits zoom and declares Portuguese as its default document language', () => {
    const index = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
    assert.match(index, /<html lang="pt-BR">/);
    assert.doesNotMatch(index, /maximum-scale\s*=\s*1(?:\.0)?/i);
    assert.match(index, /user-scalable\s*=\s*yes/i);
});

test('course accessibility reloads persisted panel preferences at each entry and supports 200% zoom', () => {
    const root = path.join(__dirname, '..');
    const source = fs.readFileSync(path.join(root, 'moodle-course/course-accessibility.ts'), 'utf8');
    const storage = new Map([['ifrn_a11y_prefs', JSON.stringify({ zoom_level: 160, color_mode: 'high_contrast' })]]);
    const classes = new Set();
    const attributes = new Map();
    const body = {
        classList: {
            add: value => classes.add(value),
            remove: value => classes.delete(value),
            toggle: (value, enabled) => enabled ? classes.add(value) : classes.delete(value),
        },
        setAttribute: (key, value) => attributes.set(key, value),
        removeAttribute: key => attributes.delete(key),
    };
    const module = { exports: {} };
    const code = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true },
    }).outputText;
    vm.runInNewContext(code, {
        module,
        exports: module.exports,
        require: id => id === '@angular/core' ? { Injectable: () => Type => Type } : {},
        localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
        document: { body },
    });
    const service = new module.exports.IfrnCourseAccessibilityService();
    service.init();
    assert.equal(attributes.get('data-zoom'), '160');
    assert.ok(classes.has('color_mode_high_contrast'));

    storage.set('ifrn_a11y_prefs', JSON.stringify({ zoom_level: 200, color_mode: 'default', stop_animations: true }));
    service.init();
    assert.equal(service.zoomLevel, 200, 'picks up a preference changed in the Panel since the last course visit');
    assert.equal(attributes.get('data-zoom'), '200');
    assert.ok(classes.has('stop_animations'));
    assert.ok(!classes.has('color_mode_high_contrast'));
});

test('accessible controls keep AA contrast, high contrast course profile styling and minimum breadcrumb target', () => {
    const root = path.join(__dirname, '..');
    const course = fs.readFileSync(path.join(root, 'moodle-course/moodle-course.scss'), 'utf8');
    const breadcrumb = fs.readFileSync(path.join(root, 'moodle-course/course-breadcrumb-bar.scss'), 'utf8');
    const tokens = fs.readFileSync(path.join(root, 'theme/ifrn-dsgov-tokens.scss'), 'utf8');
    const calendar = fs.readFileSync(path.join(root, 'academic-calendar/course-calendar.component.scss'), 'utf8');
    const index = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
    assert.match(course, /data-zoom="200"\]\s*page-core-course-index\s*\{\s*font-size:\s*200%/);
    assert.match(course, /color_mode_high_contrast\s+ion-modal\.ifrn-ava-side-modal--right/);
    assert.match(breadcrumb, /\.ifrn-breadcrumb__link\s*\{\s*display:\s*inline-flex;\s*min-block-size:\s*44px/);
    assert.match(tokens, /--ifrn-success:\s*#1b5e20/);
    assert.match(tokens, /--ifrn-warning:\s*#835b00/);
    assert.match(calendar, /--calendar-line:[^;]*#6c757d/);
    assert.match(index, /<html lang="pt-BR">/);
});
