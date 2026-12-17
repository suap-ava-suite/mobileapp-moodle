const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

// Execute the installed Moodle implementations without loading Angular or contacting a site.
function service(path, methods, globals = {}) {
    const file = 'src/' + path + '.ts';
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const members = source.statements.filter(ts.isClassDeclaration).flatMap(c => c.members);
    const body = methods.map(name => {
        const method = members.find(m => ts.isMethodDeclaration(m) && m.name.getText() === name && m.body);
        assert.ok(method, path + '.' + name);
        return method.getText();
    }).join('\n');
    const js = ts.transpileModule('class Subject { ' + body + ' }\nnew Subject()', {
        compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;
    return vm.runInNewContext(js, globals);
}

test('MP4 attached as a Moodle file reaches the site file pool, URL links do not', async () => {
    const files = service('core/features/course/classes/module-prefetch-handler',
        ['getContentDownloadableFiles', 'isFileDownloadable']);
    const calls = [];
    const resource = service('core/features/course/classes/resource-prefetch-handler', ['performDownloadOrPrefetch'], {
        CoreCourse: { getModuleBasicInfo() {} },
        CoreFilepool: { downloadOrPrefetchPackage: (...args) => calls.push(args) },
        ContextLevel: { MODULE: 70 }, CoreFilterHelper: { getFilters() {} },
    });
    Object.assign(resource, {
        component: 'resource', loadContents() {}, getIntroFiles: () => [],
        getContentDownloadableFiles: files.getContentDownloadableFiles.bind(files),
    });
    const mp4 = { type: 'file', filename: 'aula.mp4', mimetype: 'video/mp4' };
    await resource.performDownloadOrPrefetch('siteA', { id: 4, contents: [mp4, { type: 'url' }] }, 2, true);
    assert.deepEqual(calls, [['siteA', [mp4], true, 'resource', 4]]);
    assert.equal(await service('addons/mod/url/services/handlers/prefetch', ['isDownloadable']).isDownloadable(), false);
});

test('H5P requires offline permission and dependencies before queueing a package', async () => {
    let disabled = true;
    let missing = ['library'];
    const queue = [];
    const file = { filename: 'interactive.h5p' };
    const handler = service('addons/mod/h5pactivity/services/handlers/prefetch', ['isDownloadable', 'prefetchMainFile'], {
        CoreSites: { getCurrentSite: () => ({ canDownloadFiles: () => true }) },
        CoreH5P: { isOfflineDisabledInSite: () => disabled,
            h5pFramework: { buildMissingDependenciesErrorFromDBRecords: () => Error('missing') } },
        CoreH5PHelper: { decodeDisplayOptions() {} },
        AddonModH5PActivity: { getDeployedFile: () => file, getMissingDependencies: () => missing, isSaveStateEnabled: () => false },
        ADDON_MOD_H5PACTIVITY_COMPONENT_LEGACY: 'h5p',
        CoreFilepool: { addFilesToQueue: (site, files) => queue.push(site, ...files) },
    });
    assert.equal(await handler.isDownloadable(), false);
    disabled = false;
    assert.equal(await handler.isDownloadable(), true);
    await assert.rejects(handler.prefetchMainFile({ id: 3 }, {}, 'A'), /missing/);
    assert.equal(queue.length, 0);
    missing = [];
    await handler.prefetchMainFile({ id: 3 }, {}, 'A');
    assert.deepEqual(queue, ['A', file]);
});

const states = { FINISHED: 'finished', ABANDONED: 'abandoned' };
const quizService = 'addons/mod/quiz/services/';
test('quiz download respects site, offline attempts, navigation, questions and attempt limit', async () => {
    let disabled = false;
    const quiz = { id: 7, attempts: 1, hasquestions: 1, navmethod: 'free', allowofflineattempts: 0 };
    const attempts = [];
    const CoreSites = { getCurrentSiteId: () => 'A', getCurrentSite: () => ({ isOfflineDisabled: () => disabled }) };
    const api = service(quizService + 'quiz', ['isQuizOffline', 'isNavigationSequential', 'isAttemptCompleted'], {
        CoreSites, AddonModQuizNavMethods: { SEQ: 'sequential' }, AddonModQuizAttemptStates: states,
    });
    Object.assign(api, { getQuiz: () => quiz, getUserAttempts: () => attempts });
    const handler = service(quizService + 'handlers/prefetch', ['isDownloadable'], { CoreSites, AddonModQuiz: api });
    const allowed = () => handler.isDownloadable({ id: 6 }, 3);
    assert.equal(await allowed(), false);
    quiz.allowofflineattempts = 1;
    assert.equal(await allowed(), true);
    disabled = true;
    assert.equal(await allowed(), false);
    disabled = false;
    quiz.navmethod = 'sequential';
    assert.equal(await allowed(), false);
    quiz.navmethod = 'free';
    quiz.hasquestions = 0;
    assert.equal(await allowed(), false);
    quiz.hasquestions = 1;
    attempts.push({ state: 'finished' });
    assert.equal(await allowed(), false);
});

test('quiz sync waits for network, sends only to the matching attempt and retains pending data on failure', async () => {
    let online = false;
    let failed = true;
    const sent = [];
    const finished = [];
    const attempt = { id: 8, state: 'inprogress' };
    const answers = [{ name: 'answer', value: 'sample' }];
    const sync = service(quizService + 'quiz-sync', ['performSyncQuiz'], {
        CoreSitesReadingStrategy: { ONLY_NETWORK: 1 }, CorePromiseUtils: { ignoreErrors: async p => p },
        CoreCourseLogHelper: { syncActivity() {} }, ADDON_MOD_QUIZ_COMPONENT_LEGACY: 'quiz',
        CoreNetwork: { isOnline: () => online }, CoreError: Error, Translate: { instant: s => s },
        AddonModQuizOffline: {
            getQuizAttempts: () => [{ id: 8, finished: true }],
            getAttemptAnswers: (id, site) => { assert.equal(site, 'A'); assert.equal(id, 8); return answers; },
            classifyAnswersInQuestions: data => ({ 1: { answers: data } }),
            extractAnswersFromQuestions: data => data[1].answers,
        },
        CoreQuestion: { convertAnswersArrayToObject: data => data },
        AddonModQuizHelper: { getPreflightDataToAttemptOffline: () => [] },
        CoreQuestionDelegate: { prepareSyncData() {} },
        AddonModQuiz: {
            getUserAttempts: () => [attempt], isAttemptCompleted: state => state === 'finished',
            getQuizAccessInformation() {}, getAllQuestionsData: () => ({ 1: {} }), getPagesFromLayoutAndQuestions: () => [0],
            processAttempt: async (...args) => {
                if (failed) throw Error('network');
                sent.push(args);
            },
        },
    });
    Object.assign(sync, { logger: { debug() {} }, validateQuestions: () => false,
        finishSync: (site, quiz, course, warnings, result) => finished.push(result) });
    const run = () => sync.performSyncQuiz({ id: 7, course: 3, coursemodule: 6 }, false, 'A');
    await assert.rejects(run(), /cannotconnect/);
    online = true;
    await assert.rejects(run(), /network/);
    assert.equal(finished.length, 0);
    failed = false;
    await run();
    assert.equal(sent.length, 1);
    assert.equal(sent[0][1].id, 8);
    assert.equal(sent[0][2], answers);
    assert.equal(sent[0][4], true);
    assert.equal(sent[0][7], 'A');
    assert.equal(finished[0].updated, true);
    attempt.state = 'finished';
    await run();
    assert.equal(sent.length, 1);
});

test('restricted quiz and interactive module without a handler are excluded from download', async () => {
    const delegate = service('core/features/course/services/module-prefetch-delegate', ['isModuleDownloadable'], {
        CoreCourseHelper: { canUserViewModule: module => module.uservisible },
    });
    delegate.getPrefetchHandlerFor = name => name === 'quiz' ? {} : undefined;
    assert.equal(await delegate.isModuleDownloadable({ modname: 'quiz', uservisible: false }, 3), false);
    assert.equal(await delegate.isModuleDownloadable({ modname: 'interactivevideo', uservisible: true }, 3), false);
});

function readingSession(mode) {
    const file = fs.readFileSync('src/MoodleIFRN/moodle-course/download-readings.ts', 'utf8');
    const js = ts.transpileModule(file, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } }).outputText;
    const items = ['book', 'resource', 'folder', 'page', 'quiz', 'interactivevideo', 'url', 'h5pactivity']
        .map((modname, id) => ({ modname, id }));
    items.push({ id: 9, modname: 'book', uservisible: false });
    const site = { canDownloadFiles: () => true, isOfflineDisabled: () => false, getId: () => 'A' };
    let current = site;
    let online = mode !== 'offline';
    const saved = new Set([0]);
    const requests = [];
    const alerts = [];
    const loading = new Set();
    const mocks = {
        CoreSites: { getCurrentSite: () => current },
        CoreNetwork: { isOnline: () => online },
        CoreLoadings: { show: () => {
            const dialog = { dismiss: () => assert.ok(loading.delete(dialog)) };
            loading.add(dialog);
            return dialog;
        } },
        CoreAlerts: { show: options => alerts.push(options.message), confirmDownloadSize: () => {
            if (mode === 'switch') current = {};
            if (mode === 'cancel') throw Error('cancel');
        } },
        CoreErrorHelper: { isCanceledError: e => e.message === 'cancel' },
        CoreCourse: { getSections: () => [], getSectionsModules: () => items },
        CoreCourseHelper: { canUserViewModule: m => m.uservisible !== false },
        DownloadStatus: { DOWNLOADED: 1, DOWNLOADABLE_NOT_DOWNLOADED: 2, OUTDATED: 3 },
        CoreCourseModulePrefetchDelegate: {
            getCourseUpdatesByCourseId: async () => ({}),
            getModuleStatus: m => saved.has(m.id) ? 1 : 2,
            getDownloadSize: modules => ({ size: modules.length, total: true }),
            prefetchModule: m => {
                requests.push(m.modname);
                if (mode === 'disconnect') online = false;
                if (mode === 'partial' && m.id === 1) throw Error('transfer failed');
                if (mode !== 'partial' || m.id !== 2) saved.add(m.id);
            },
        },
    };
    const exports = {};
    vm.runInNewContext(js, { exports, require: () => mocks });
    return { requests, alerts, loading, run: () => exports.downloadReadings(5, () => true) };
}

for (const [mode, requested, count] of [
    ['online', ['resource', 'folder', 'page'], 4],
    ['partial', ['resource', 'folder', 'page'], 2],
    ['offline', [], 1],
    ['disconnect', ['resource'], 2],
    ['switch', [], null],
    ['cancel', [], null],
]) {
    test('reading downloads exclude quizzes, remote players and restricted content — ' + mode, async () => {
        const session = readingSession(mode);
        await session.run();
        assert.deepEqual(session.requests, requested);
        assert.equal(session.loading.size, 0);
        assert.equal(session.alerts.length, count === null ? 0 : 1);
        if (count !== null) assert.ok(session.alerts[0].includes(count + ' de 4'));
    });
}
