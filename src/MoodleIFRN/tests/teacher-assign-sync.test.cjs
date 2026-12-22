'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

// Executa o método original com dependências controladas, sem iniciar o WebView.
function nativeMethod(file, name, services) {
    const source = fs.readFileSync(path.join(__dirname, '../../addons/mod/assign/services', file), 'utf8');
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const methods = ast.statements.filter(ts.isClassDeclaration)
        .flatMap(node => [...node.members])
        .filter(node => ts.isMethodDeclaration(node) && node.name.getText() === name);
    assert.equal(methods.length, 1);
    const js = ts.transpileModule('class Harness { ' + methods[0].getText() + ' }', {
        compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;

    return vm.runInNewContext(js + '\nnew Harness()', services);
}

for (const scenario of ['offline', 'timeout', 'recusa', 'online']) {
    test('Assign nativo preserva conta, nota e feedback em ' + scenario, async () => {
        const pending = [];
        const sent = [];
        const refusal = new Error('nopermissions');
        const assign = nativeMethod('assign.ts', 'submitGradingForm', {
            CoreSites: { getCurrentSiteId: () => 'academico-A' },
            CoreNetwork: { isOnline: () => scenario !== 'offline' },
            CoreWSError: { isWebServiceError: error => error === refusal },
            AddonModAssignOffline: {
                deleteSubmissionGrade: async (id, user, site) => assert.deepEqual([id, user, site], [9, 5, 'academico-A']),
                submitGradingForm: async (...args) => pending.push(args),
            },
        });
        assign.submitGradingFormOnline = async (...args) => {
            sent.push(args);
            if (scenario === 'timeout') {
                throw new Error('timeout');
            }
            if (scenario === 'recusa') {
                throw refusal;
            }
        };
        const args = [9, 5, 2, 75, -1, false, '', false, {}, { assignfeedbackcomments_editor: { text: 'Revisão' } }];
        const result = assign.submitGradingForm(...args);
        if (scenario === 'recusa') {
            await assert.rejects(result, refusal);
        } else {
            assert.equal(await result, scenario === 'online');
        }
        assert.equal(sent.length, scenario === 'offline' ? 0 : 1);
        assert.deepEqual(pending, ['offline', 'timeout'].includes(scenario) ? [[...args, 'academico-A']] : []);
        if (sent.length) {
            assert.deepEqual(sent[0], [9, 5, ...args.slice(3), 'academico-A']);
        }
    });
}

for (const conflict of [false, true]) {
    test('Assign sincroniza no AVA de origem e respeita conflito=' + conflict, async () => {
        const writes = [];
        const removed = [];
        const sync = nativeMethod('assign-sync.ts', 'syncSubmissionGrade', {
            CoreSync: { isBlocked: () => false },
            ADDON_MOD_ASSIGN_COMPONENT: 'mod_assign',
            CoreSitesReadingStrategy: { ONLY_NETWORK: 'network' },
            CoreGradesHelper: { getGradeModuleItems: async () => [] },
            CoreCourse: { getModuleBasicGradeInfo: async () => ({}) },
            CorePromiseUtils: { allPromises: promises => Promise.all(promises) },
            Translate: { instant: key => key },
            AddonModAssign: {
                getSubmissionStatus: async (assignment, options) => {
                    assert.equal(options.siteId, 'presencial-B');
                    assert.equal(options.userId, 5);
                    return { feedback: { gradeddate: conflict ? 12 : 8 } };
                },
                submitGradingFormOnline: async (...args) => writes.push(args),
            },
            AddonModAssignOffline: { deleteSubmissionGrade: async (...args) => removed.push(args) },
        });
        sync.getGradeSyncId = (id, user) => id + '-' + user;
        sync.addOfflineDataDeletedWarning = (warnings, name, message) => warnings.push(message);
        const warnings = [];
        const grade = { userid: 5, grade: 75, timemodified: 10, plugindata: { text: 'Revisão' } };
        await sync.syncSubmissionGrade({ id: 9, cmid: 11 }, grade, warnings, 2, 'presencial-B');
        assert.equal(writes.length, conflict ? 0 : 1);
        assert.equal(warnings.length, conflict ? 1 : 0);
        assert.deepEqual(removed, [[9, 5, 'presencial-B']]);
        if (!conflict) {
            assert.equal(writes[0].at(-1), 'presencial-B');
            assert.equal(writes[0].at(-2), grade.plugindata);
        }
    });
}

test('Assign agrupa disparos concorrentes somente na mesma tarefa e conta Moodle', async () => {
    const sync = nativeMethod('assign-sync.ts', 'syncAssign', {
        CoreSync: { isBlocked: () => false },
        ADDON_MOD_ASSIGN_COMPONENT: 'mod_assign',
    });
    const base = '../../../../core/classes/base-sync.ts';
    for (const name of ['addOngoingSync', 'getOngoingSync', 'getUniqueSyncId']) {
        sync[name] = nativeMethod(base, name, {})[name];
    }
    sync.component = 'mod_assign';
    sync.syncPromises = {};
    sync.logger = { debug() {} };
    const calls = [];
    let finish;
    const gate = new Promise(resolve => { finish = resolve; });
    sync.performSyncAssign = async (id, site) => {
        calls.push([id, site]);
        await gate;

        return site + '/' + id;
    };

    const pending = [
        sync.syncAssign(9, 'academico-A'),
        sync.syncAssign(9, 'academico-A'),
        sync.syncAssign(10, 'academico-A'),
        sync.syncAssign(9, 'academico-B'),
        sync.syncAssign(9, 'presencial-A'),
    ];
    finish();
    assert.deepEqual(await Promise.all(pending), [
        'academico-A/9', 'academico-A/9', 'academico-A/10', 'academico-B/9', 'presencial-A/9',
    ]);
    assert.deepEqual(calls, [[9, 'academico-A'], [10, 'academico-A'], [9, 'academico-B'], [9, 'presencial-A']]);
    assert.equal(sync.getOngoingSync(9, 'academico-A'), undefined);
});
