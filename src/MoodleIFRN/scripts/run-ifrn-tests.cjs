#!/usr/bin/env node
'use strict';

/**
 * Executor determinístico das suítes Node de `src/MoodleIFRN/tests/` (CJS e ESM).
 *
 * Características:
 * - Descoberta determinística ordenada (`*.test.{cjs,mjs,js}`).
 * - Isolamento por processo filho com timeout por suíte (identifica suítes travadas como `STUCK_TIMEOUT` e falha o run).
 * - Controle explícito de paralelismo (`--concurrency=N`, padrão 4).
 * - Coleta opcional de cobertura real sobre arquivos `.ts` executados em `vm.runInNewContext` (`--coverage`).
 * - Relatório JSON diagnóstico opcional (`--json=<caminho>`).
 * - Nunca usa encerramento forçado para mascarar falhas ou vazamentos de recursos.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const TESTS_DIR = path.join(REPO_ROOT, 'src', 'MoodleIFRN', 'tests');
const PRELOAD_SCRIPT = path.join(__dirname, 'vm-coverage-preload.cjs');
const WORKTREE_ONLY_SUITES = new Set(['android-experiment.test.cjs']);

const FLOW_RULES = [
    { flow: 'autenticacao-suap-oauth', match: /(suap|auth|govbr|inappbrowser-load-error|marketplace|ifrn-login)/ },
    { flow: 'abertura-e-sessao-cursos', match: /(moodle-site|moodle-open-course|course-sso|session-isolation|session-schema|open-native-course|course-opening|native-course-login)/ },
    { flow: 'painel-ava', match: /(^painel\/|painel-ava|painel-courses|painel-help-links|painel-enrol|painel-host-layout)/ },
    { flow: 'interface-curso', match: /(^moodle-course\/|course-content-readiness|quiz-navigation-swipe)/ },
    { flow: 'calendario-academico', match: /^academic-calendar\// },
    { flow: 'progresso-academico', match: /^academic-progress\// },
    { flow: 'navegacao-e-guardas', match: /^navigation\// },
    { flow: 'idioma-e-erros', match: /(ifrn-language|ifrn-error-message)/ },
    { flow: 'mobilemoodle-helpers-e-legado', match: /^mobilemoodle\// },
];

function classifyFlow(relPath) {
    const clean = relPath.replace(/^src\/MoodleIFRN\//, '');
    for (const rule of FLOW_RULES) {
        if (rule.match.test(clean)) {
            return rule.flow;
        }
    }

    return 'outros';
}

function parseArgs(argv) {
    const options = {
        timeoutMs: 45_000,
        concurrency: 4,
        coverage: false,
        coverageJson: null,
        jsonOut: null,
        suites: [],
        testsDir: TESTS_DIR,
        excludeWorktreeOnly: false,
    };

    for (const arg of argv) {
        if (arg.startsWith('--timeout=')) {
            const parsed = Number.parseInt(arg.slice('--timeout='.length), 10);
            if (!Number.isFinite(parsed) || parsed < 100) {
                throw new Error(`Valor inválido para --timeout: ${arg}`);
            }
            options.timeoutMs = parsed;
        } else if (arg.startsWith('--concurrency=')) {
            const parsed = Number.parseInt(arg.slice('--concurrency='.length), 10);
            if (!Number.isFinite(parsed) || parsed < 1) {
                throw new Error(`Valor inválido para --concurrency: ${arg}`);
            }
            options.concurrency = parsed;
        } else if (arg === '--coverage') {
            options.coverage = true;
        } else if (arg.startsWith('--coverage-json=')) {
            options.coverage = true;
            options.coverageJson = path.resolve(arg.slice('--coverage-json='.length));
        } else if (arg.startsWith('--json=')) {
            options.jsonOut = path.resolve(arg.slice('--json='.length));
        } else if (arg.startsWith('--suite=')) {
            options.suites.push(arg.slice('--suite='.length));
        } else if (arg.startsWith('--tests-dir=')) {
            options.testsDir = path.resolve(arg.slice('--tests-dir='.length));
        } else if (arg === '--exclude-worktree-only') {
            options.excludeWorktreeOnly = true;
        } else {
            throw new Error(`Parâmetro não reconhecido: ${arg}`);
        }
    }

    return options;
}

function discoverSuites(testsDir, explicitSuites) {
    if (explicitSuites.length > 0) {
        return explicitSuites.map(name => (path.isAbsolute(name) ? name : path.join(testsDir, name))).sort();
    }

    return fs.readdirSync(testsDir)
        .filter(name => /\.test\.(cjs|mjs|js)$/.test(name))
        .sort()
        .map(name => path.join(testsDir, name));
}

function parseTapCounts(output) {
    const testsMatch = output.match(/^# tests (\d+)/m) || output.match(/ℹ tests (\d+)/);
    const passMatch = output.match(/^# pass (\d+)/m) || output.match(/ℹ pass (\d+)/);
    const failMatch = output.match(/^# fail (\d+)/m) || output.match(/ℹ fail (\d+)/);
    const skipMatch = output.match(/^# skipped (\d+)/m) || output.match(/ℹ skipped (\d+)/);

    return {
        tests: testsMatch ? Number.parseInt(testsMatch[1], 10) : 0,
        pass: passMatch ? Number.parseInt(passMatch[1], 10) : 0,
        fail: failMatch ? Number.parseInt(failMatch[1], 10) : 0,
        skipped: skipMatch ? Number.parseInt(skipMatch[1], 10) : 0,
    };
}

function runSuiteProcess(suitePath, { timeoutMs, coverageDir }) {
    return new Promise(resolve => {
        const suiteName = path.basename(suitePath);
        const startedAt = Date.now();
        const env = { ...process.env };
        // Cada suíte roda em processo independente; não herdar o contexto interno de `node:test`.
        delete env.NODE_TEST_CONTEXT;
        const nodeArgs = [];

        if (coverageDir) {
            env.IFRN_VM_COVERAGE_DIR = coverageDir;
            env.IFRN_VM_COVERAGE_SUITE = suiteName;
            nodeArgs.push('--require', PRELOAD_SCRIPT);
        }
        nodeArgs.push('--test', '--test-reporter=tap', suitePath);

        const child = spawn(process.execPath, nodeArgs, {
            cwd: REPO_ROOT,
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
        });

        let stdout = '';
        let stderr = '';
        let timedOut = false;
        let killGraceTimer = null;

        child.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
        child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });

        const timer = setTimeout(() => {
            timedOut = true;
            child.kill('SIGTERM');
            killGraceTimer = setTimeout(() => {
                if (child.exitCode === null) {
                    child.kill('SIGKILL');
                }
            }, 2000);
            killGraceTimer.unref();
        }, timeoutMs);

        child.on('close', (code, signal) => {
            clearTimeout(timer);
            if (killGraceTimer) {
                clearTimeout(killGraceTimer);
            }
            const durationMs = Date.now() - startedAt;
            const combined = `${stdout}\n${stderr}`;
            const counts = parseTapCounts(combined);
            const status = timedOut
                ? 'STUCK_TIMEOUT'
                : (code === 0 ? 'PASS' : 'FAIL');

            resolve({
                suite: suiteName,
                path: path.relative(REPO_ROOT, suitePath),
                status,
                exitCode: code,
                signal: signal || null,
                timedOut,
                durationMs,
                ...counts,
                diagnosticTail: status === 'PASS' ? '' : combined.trim().slice(-1500),
            });
        });
    });
}

async function runPool(items, concurrency, worker) {
    const results = new Array(items.length);
    let cursor = 0;

    async function next() {
        while (cursor < items.length) {
            const index = cursor++;
            results[index] = await worker(items[index], index);
        }
    }

    const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
    await Promise.all(workers);

    return results;
}

async function aggregateVmCoverage(coverageDir) {
    const libCoverage = require('istanbul-lib-coverage');
    const libSourceMaps = require('istanbul-lib-source-maps');

    const files = fs.existsSync(coverageDir)
        ? fs.readdirSync(coverageDir).filter(f => f.endsWith('.json')).sort()
        : [];
    const mergedMap = libCoverage.createCoverageMap({});
    const mapStore = libSourceMaps.createSourceMapStore();

    for (const file of files) {
        const payload = JSON.parse(fs.readFileSync(path.join(coverageDir, file), 'utf8'));
        if (payload.sourceMaps) {
            for (const [srcFile, rawMap] of Object.entries(payload.sourceMaps)) {
                mapStore.registerMap(srcFile, rawMap);
            }
        }
        if (payload.coverage) {
            mergedMap.merge(payload.coverage);
        }
    }

    const remapped = await mapStore.transformCoverage(mergedMap);
    const total = remapped.getCoverageSummary().data;
    const perFile = [];
    const flowBuckets = new Map();

    for (const absFile of remapped.files().sort()) {
        const rel = path.relative(REPO_ROOT, absFile);
        const summary = remapped.fileCoverageFor(absFile).toSummary().data;
        const flow = classifyFlow(rel);
        perFile.push({
            file: rel,
            flow,
            lines: summary.lines,
            statements: summary.statements,
            functions: summary.functions,
            branches: summary.branches,
        });

        const bucket = flowBuckets.get(flow) || {
            flow,
            files: 0,
            lines: { covered: 0, total: 0 },
            statements: { covered: 0, total: 0 },
            functions: { covered: 0, total: 0 },
            branches: { covered: 0, total: 0 },
        };
        bucket.files++;
        for (const metric of ['lines', 'statements', 'functions', 'branches']) {
            bucket[metric].covered += summary[metric].covered;
            bucket[metric].total += summary[metric].total;
        }
        flowBuckets.set(flow, bucket);
    }

    const pct = ({ covered, total: t }) => (t > 0 ? Number(((covered * 100) / t).toFixed(2)) : 0);
    const byFlow = [...flowBuckets.values()]
        .sort((a, b) => a.flow.localeCompare(b.flow))
        .map(b => ({
            flow: b.flow,
            files: b.files,
            lines: { ...b.lines, pct: pct(b.lines) },
            statements: { ...b.statements, pct: pct(b.statements) },
            functions: { ...b.functions, pct: pct(b.functions) },
            branches: { ...b.branches, pct: pct(b.branches) },
        }));

    return {
        methodology: 'Node VM + TypeScript transpileModule + istanbul-lib-instrument + istanbul-lib-source-maps (separada de Jest)',
        instrumentedFiles: perFile.length,
        total: {
            lines: total.lines,
            statements: total.statements,
            functions: total.functions,
            branches: total.branches,
        },
        byFlow,
        perFile,
    };
}

async function runIfrnTests(options) {
    const startedAt = Date.now();
    const allSuites = discoverSuites(options.testsDir, options.suites);
    const skippedByEnvironment = [];
    const runnable = [];

    for (const suitePath of allSuites) {
        const name = path.basename(suitePath);
        if (options.excludeWorktreeOnly && WORKTREE_ONLY_SUITES.has(name)) {
            skippedByEnvironment.push({
                suite: name,
                path: path.relative(REPO_ROOT, suitePath),
                reason: 'Exige worktree Git isolado com node_modules próprio (android-experiment.cjs).',
            });
        } else {
            runnable.push(suitePath);
        }
    }

    const coverageDir = options.coverage
        ? fs.mkdtempSync(path.join(os.tmpdir(), 'ifrn-vm-cov-'))
        : null;

    try {
        const results = await runPool(runnable, options.concurrency, suitePath =>
            runSuiteProcess(suitePath, { timeoutMs: options.timeoutMs, coverageDir }),
        );

        const summary = {
            durationMs: Date.now() - startedAt,
            timeoutMs: options.timeoutMs,
            concurrency: options.concurrency,
            totalDiscovered: allSuites.length,
            totalExecuted: results.length,
            passedSuites: results.filter(r => r.status === 'PASS').length,
            failedSuites: results.filter(r => r.status === 'FAIL').length,
            stuckSuites: results.filter(r => r.status === 'STUCK_TIMEOUT').length,
            skippedByEnvironment: skippedByEnvironment.length,
            totalTests: results.reduce((sum, r) => sum + r.tests, 0),
            passedTests: results.reduce((sum, r) => sum + r.pass, 0),
            failedTests: results.reduce((sum, r) => sum + r.fail, 0),
        };

        const report = {
            summary,
            skippedByEnvironment,
            failures: results.filter(r => r.status !== 'PASS'),
            results,
        };

        if (coverageDir) {
            report.vmCoverage = await aggregateVmCoverage(coverageDir);
            if (options.coverageJson) {
                fs.mkdirSync(path.dirname(options.coverageJson), { recursive: true });
                fs.writeFileSync(options.coverageJson, JSON.stringify(report.vmCoverage, null, 2), 'utf8');
            }
        }

        if (options.jsonOut) {
            fs.mkdirSync(path.dirname(options.jsonOut), { recursive: true });
            fs.writeFileSync(options.jsonOut, JSON.stringify(report, null, 2), 'utf8');
        }

        return report;
    } finally {
        if (coverageDir) {
            fs.rmSync(coverageDir, { recursive: true, force: true });
        }
    }
}

async function main() {
    const options = parseArgs(process.argv.slice(2));
    const report = await runIfrnTests(options);
    const { summary, failures, skippedByEnvironment, vmCoverage } = report;

    console.log(`[IFRN-TEST-RUNNER] Executadas: ${summary.totalExecuted}/${summary.totalDiscovered} suítes`
        + ` | PASS: ${summary.passedSuites} | FAIL: ${summary.failedSuites} | STUCK_TIMEOUT: ${summary.stuckSuites}`
        + (summary.skippedByEnvironment ? ` | SKIP_ENV: ${summary.skippedByEnvironment}` : '')
        + ` | Subtestes: ${summary.passedTests}/${summary.totalTests}`
        + ` | Tempo: ${(summary.durationMs / 1000).toFixed(2)}s`);

    if (skippedByEnvironment.length > 0) {
        for (const item of skippedByEnvironment) {
            console.log(`  [SKIP_ENV] ${item.suite} — ${item.reason}`);
        }
    }

    if (vmCoverage) {
        const t = vmCoverage.total;
        console.log(`[IFRN-VM-COVERAGE] Arquivos .ts instrumentados: ${vmCoverage.instrumentedFiles}`
            + ` | Linhas: ${t.lines.pct}% (${t.lines.covered}/${t.lines.total})`
            + ` | Statements: ${t.statements.pct}% (${t.statements.covered}/${t.statements.total})`
            + ` | Funções: ${t.functions.pct}% (${t.functions.covered}/${t.functions.total})`
            + ` | Branches: ${t.branches.pct}% (${t.branches.covered}/${t.branches.total})`);
    }

    if (failures.length > 0) {
        for (const failure of failures) {
            console.error(`  [${failure.status}] ${failure.suite} (exit=${failure.exitCode}, signal=${failure.signal}, ${failure.durationMs}ms)`);
        }
        process.exitCode = 1;
    }
}

module.exports = { runIfrnTests, parseArgs, discoverSuites, classifyFlow };

if (require.main === module) {
    main().catch(error => {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
    });
}
