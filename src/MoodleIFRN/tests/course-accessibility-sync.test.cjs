const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

test('course accessibility rereads shared preferences on entry and applies 200% zoom without stale modes', () => {
    const file = path.join(__dirname, '../moodle-course/course-accessibility.ts');
    const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true },
    }).outputText;
    const values = new Map([['ifrn_a11y_prefs', JSON.stringify({ zoom_level: 160, color_mode: 'high_contrast' })]]);
    const classes = new Set();
    const attrs = new Map();
    const body = {
        classList: {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
        },
        setAttribute: (name, value) => attrs.set(name, value),
        removeAttribute: name => attrs.delete(name),
    };
    const module = { exports: {} };
    vm.runInNewContext(js, {
        module,
        exports: module.exports,
        require: id => id === '@angular/core' ? { Injectable: () => Type => Type } : {},
        localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
        document: { body },
    });

    const service = new module.exports.IfrnCourseAccessibilityService();
    service.init();
    assert.equal(attrs.get('data-zoom'), '160');
    assert.ok(classes.has('color_mode_high_contrast'));

    values.set('ifrn_a11y_prefs', JSON.stringify({ zoom_level: 200, color_mode: 'default', stop_animations: true }));
    service.init();
    assert.equal(service.zoomLevel, 200);
    assert.equal(attrs.get('data-zoom'), '200');
    assert.ok(classes.has('stop_animations'));
    assert.ok(!classes.has('color_mode_high_contrast'));

    values.set('ifrn_a11y_prefs', JSON.stringify({ zoom_level: 160 }));
    service.init();
    service.cycleZoom();
    assert.equal(service.zoomLevel, 200, '200% is the next persisted zoom option after 160%');
});
