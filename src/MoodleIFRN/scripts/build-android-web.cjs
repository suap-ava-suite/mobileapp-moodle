// Gera o payload web para Android, incluindo o bootstrap Cordova e a tabela local pt-br.
// Execute na raiz do repositório. Depois execute cordova prepare android e Gradle assembleDebug.
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const { readIfrnLanguageEntries } = require('./ifrn-language-catalog.cjs');
const root = path.resolve(__dirname, '../../..');

// Also used by the regression tests with an isolated output directory.
function publishAndroidLanguage(file, www) {
    const entries = readIfrnLanguageEntries(fs.readFileSync(file, 'utf8'), file);
    if (entries.length < 100) {
        throw new Error('Missing local pt-br translation table');
    }

    const output = path.join(www, 'assets/lang/pt-br.json');
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify(Object.fromEntries(entries)));

    return entries.length;
}

function buildAndroidWeb() {
    const logPath = path.join(root, 'src/MoodleIFRN/docs/auditoria-fluxo-2026-10-19/course-opening-cordova-build.log');
    fs.mkdirSync(path.dirname(logPath), {recursive:true});
    const log = fs.openSync(logPath, 'w');
    // Mantém a correção específica de insets do InAppBrowser Android versionada em MoodleIFRN;
    // o cordova prepare copia esse arquivo corrigido para o projeto da plataforma.
    const iabPatch = spawnSync(process.execPath, ['src/MoodleIFRN/scripts/patch-inappbrowser-layout.cjs'], {
        cwd: root, stdio: ['ignore', log, log],
    });
    if (iabPatch.error || iabPatch.status !== 0) {
        fs.closeSync(log);
        console.error('Android InAppBrowser patch failed; inspect ' + logPath);
        process.exit(iabPatch.status || 1);
    }
    // ng run não executa ionic:build:before. Regenera a configuração para que
    // sites confiáveis (e outras alterações de config) cheguem de fato ao app empacotado.
    const buildEnvironment = { ...process.env, NODE_ENV: 'development' };
    const envResult = spawnSync(process.execPath, ['node_modules/gulp/bin/gulp.js', 'env'], {
        cwd: root, env: buildEnvironment, stdio: ['ignore', log, log],
    });
    if (envResult.error || envResult.status !== 0) {
        fs.closeSync(log);
        console.error('Android environment generation failed; inspect ' + logPath);
        process.exit(envResult.status || 1);
    }
    const result = spawnSync(process.execPath, ['--max-old-space-size=8192',
        'node_modules/@angular/cli/bin/ng.js', 'run', 'app:ionic-cordova-build',
        '--platform=android', '--browser-target=app:build:development'], {
        cwd:root, env: buildEnvironment, stdio:['ignore',log,log],
    });
    fs.closeSync(log);
    if(result.error || result.status !== 0) {
        console.error('Cordova web build failed; inspect '+logPath);
        process.exit(result.status || 1);
    }
    const www = path.join(root,'www');
    const index = fs.readFileSync(path.join(www,'index.html'),'utf8');
    if(!/<script[^>]+src=["']cordova\.js["']/.test(index) || !fs.existsSync(path.join(www,'cordova.js'))) {
        throw new Error('Android payload is missing the Cordova bootstrap');
    }
    const languageFile = path.join(root, 'src/MoodleIFRN/services_mobile/ifrn-language.ts');
    const count = publishAndroidLanguage(languageFile, www);
    console.log('Android web payload ready: Cordova bootstrap and '+count+' pt-br strings verified.');
}

if (require.main === module) {
    buildAndroidWeb();
}

module.exports = { publishAndroidLanguage };
