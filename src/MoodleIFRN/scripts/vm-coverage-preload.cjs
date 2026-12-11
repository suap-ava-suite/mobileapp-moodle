'use strict';

/**
 * Preload não invasivo para coleta de cobertura real (linhas, statements, funções e branches)
 * de arquivos TypeScript em `src/MoodleIFRN/` executados via `ts.transpileModule` + `vm.runInNewContext`.
 *
 * Ativado somente quando `IFRN_VM_COVERAGE_DIR` está definida no ambiente.
 * Não altera o comportamento funcional dos módulos nem mascara falhas/travamentos.
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const covDir = process.env.IFRN_VM_COVERAGE_DIR;
if (covDir) {
    const Module = require('node:module');
    const tsResolved = require.resolve('typescript');
    const ts = require(tsResolved);
    const { createInstrumenter } = require('istanbul-lib-instrument');

    const repoRoot = path.resolve(__dirname, '..', '..', '..');
    const ifrnRoot = path.resolve(repoRoot, 'src', 'MoodleIFRN');
    const ignoredSubdirs = new Set(['tests', 'docs', 'diagnosticos', 'patches']);
    const coverageGlobalKey = '__ifrnVmCoverage__';

    const collector = {};
    globalThis[coverageGlobalKey] = collector;

    const sourceToFile = new Map();
    const sourceMaps = {};
    const instrumenter = createInstrumenter({
        coverageVariable: coverageGlobalKey,
        produceSourceMap: false,
        esModules: false,
        compact: false,
        preserveComments: true,
    });

    function isTrackableIfrnTs(filePath) {
        if (typeof filePath !== 'string' || !filePath.endsWith('.ts') || filePath.endsWith('.d.ts')) {
            return false;
        }
        const resolved = path.resolve(filePath);
        const rel = path.relative(ifrnRoot, resolved);
        if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
            return false;
        }
        const topDir = rel.split(path.sep)[0];

        return !ignoredSubdirs.has(topDir);
    }

    const originalReadFileSync = fs.readFileSync;
    fs.readFileSync = function patchedReadFileSync(filePath, ...rest) {
        const result = originalReadFileSync.call(this, filePath, ...rest);
        if (typeof result === 'string' && typeof filePath === 'string' && isTrackableIfrnTs(filePath)) {
            sourceToFile.set(result, path.resolve(filePath));
        }

        return result;
    };

    const originalTranspileModule = ts.transpileModule;
    function patchedTranspileModule(input, transpileOptions = {}) {
        const candidatePath = transpileOptions?.fileName && isTrackableIfrnTs(transpileOptions.fileName)
            ? path.resolve(transpileOptions.fileName)
            : sourceToFile.get(input);

        if (!candidatePath) {
            return originalTranspileModule.call(ts, input, transpileOptions);
        }

        const nextOptions = {
            ...transpileOptions,
            fileName: candidatePath,
            compilerOptions: {
                ...(transpileOptions.compilerOptions || {}),
                sourceMap: true,
            },
        };
        const transpiled = originalTranspileModule.call(ts, input, nextOptions);
        if (!transpiled?.outputText || !transpiled?.sourceMapText) {
            return transpiled;
        }

        try {
            const rawMap = JSON.parse(transpiled.sourceMapText);
            rawMap.sources = [candidatePath];
            rawMap.sourcesContent = [input];
            const instrumented = instrumenter.instrumentSync(transpiled.outputText, candidatePath, rawMap);
            sourceMaps[candidatePath] = rawMap;

            return {
                ...transpiled,
                outputText: instrumented,
            };
        } catch {
            // Se um arquivo tiver sintaxe incompatível com o instrumentador, devolve o transpilado original sem mascarar erros.
            return transpiled;
        }
    }

    const tsCacheEntry = Module._cache[tsResolved];
    if (tsCacheEntry) {
        tsCacheEntry.exports = new Proxy(ts, {
            get(target, prop, receiver) {
                if (prop === 'transpileModule') {
                    return patchedTranspileModule;
                }

                return Reflect.get(target, prop, receiver);
            },
        });
    }

    function attachCollector(contextObject) {
        if (contextObject && typeof contextObject === 'object' && !(coverageGlobalKey in contextObject)) {
            try {
                contextObject[coverageGlobalKey] = collector;
            } catch {
                // Contextos congelados são preservados sem alteração.
            }
        }
    }

    const originalRunInNewContext = vm.runInNewContext;
    vm.runInNewContext = function patchedRunInNewContext(code, contextObject, options) {
        if (contextObject && typeof contextObject === 'object') {
            attachCollector(contextObject);
        }

        return originalRunInNewContext.call(this, code, contextObject, options);
    };

    const originalCreateContext = vm.createContext;
    vm.createContext = function patchedCreateContext(contextObject, options) {
        if (contextObject && typeof contextObject === 'object') {
            attachCollector(contextObject);
        }

        return originalCreateContext.call(this, contextObject, options);
    };

    process.on('exit', () => {
        if (Object.keys(collector).length === 0) {
            return;
        }
        try {
            fs.mkdirSync(covDir, { recursive: true });
            const suiteTag = (process.env.IFRN_VM_COVERAGE_SUITE || 'suite').replace(/[^a-zA-Z0-9._-]/g, '_');
            const outFile = path.join(covDir, `${suiteTag}.${process.pid}.json`);
            fs.writeFileSync(outFile, JSON.stringify({ coverage: collector, sourceMaps }), 'utf8');
        } catch {
            // Não mascara o código de saída do teste em falha de escrita de diagnóstico.
        }
    });
}
