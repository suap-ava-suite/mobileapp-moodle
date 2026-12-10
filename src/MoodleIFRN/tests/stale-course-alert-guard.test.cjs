'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function loadGuardModule() {
    const file = path.resolve(__dirname, '../navigation/stale-course-alert-guard.ts');
    const source = fs.readFileSync(file, 'utf8');
    const js = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const mod = { exports: {} };
    vm.runInNewContext(js, {
        module: mod,
        exports: mod.exports,
        console: { info: () => undefined },
    });

    return mod.exports;
}

test('suprime erro tardio de contexto de curso recém-cancelado no Painel ou ao abrir outro curso', async () => {
    const { StaleCourseAlertGuard, installStaleCourseAlertGuard } = loadGuardModule();
    const guard = new StaleCourseAlertGuard();
    const shown = [];
    const alerts = {
        instance: {
            showError: async (error) => { shown.push(error); },
        },
    };
    let currentPath = '/login/painel';
    let activeOpeningCourseId;

    installStaleCourseAlertGuard(alerts, guard, () => ({ currentPath, activeOpeningCourseId }));
    // Instalação idempotente
    installStaleCourseAlertGuard(alerts, guard, () => ({ currentPath, activeOpeningCourseId }));

    const moodleContextError = new Error(
        'Você não pode executar funções no contexto do curso (Id do curso: 2836). '
        + 'O erro de contexto foi: Curso ou atividade não acessível.',
    );

    // 1. De volta no Painel após cancelar 2836: suprime o alerta fantasma
    guard.markCancelled(2836);
    assert.equal(guard.getSuppressedCourseId(moodleContextError, { currentPath: '/login/painel' }), 2836);
    await alerts.instance.showError(moodleContextError);
    assert.equal(shown.length, 0);

    // 2. Abrindo outro curso (4022) após cancelar 2836: continua suprimindo o fantasma de 2836
    currentPath = '/main/home/course/4022';
    activeOpeningCourseId = 4022;
    await alerts.instance.showError(moodleContextError);
    assert.equal(shown.length, 0);

    // 3. Erro real do curso ativo (4022) NÃO é suprimido
    const realError = new Error(
        'Você não pode executar funções no contexto do curso (Id do curso: 4022). '
        + 'O erro de contexto foi: Curso ou atividade não acessível.',
    );
    await alerts.instance.showError(realError);
    assert.equal(shown.length, 1);

    // 4. Se o usuário reabrir 2836 (clearCancelled), erro real de 2836 NÃO é suprimido
    guard.clearCancelled(2836);
    currentPath = '/main/home/course/2836';
    activeOpeningCourseId = 2836;
    await alerts.instance.showError(moodleContextError);
    assert.equal(shown.length, 2);

    // 5. Após expirar o TTL (15 s), não suprime
    guard.markCancelled(2836, 1000);
    assert.equal(guard.getSuppressedCourseId(moodleContextError, { currentPath: '/login/painel' }, 17_000), null);
});
