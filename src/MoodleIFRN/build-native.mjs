/** Build web para Cordova + idioma empacotado; não compila nem assina o binário nativo. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import languageCatalog from './scripts/ifrn-language-catalog.cjs';
import cordovaRuntimeCheck from './scripts/cordova-runtime-check.cjs';

const args = process.argv.slice(2);
const platformArgs = args.filter(arg => arg.startsWith('--platform='));
const platform = platformArgs[0]?.slice('--platform='.length) ?? 'android';
if (platformArgs.length > 1 || !['android', 'ios'].includes(platform)
    || args.some(arg => arg !== '--check' && !arg.startsWith('--platform='))) {
    throw new Error('Uso: node src/MoodleIFRN/build-native.mjs [--platform=android|ios] [--check]');
}

const root=fileURLToPath(new URL('../../',import.meta.url));
const languageFile=path.join(root,'src/MoodleIFRN/services_mobile/ifrn-language.ts');
const entries = languageCatalog.readIfrnLanguageEntries(fs.readFileSync(languageFile, 'utf8'), languageFile);
const dictionary = Object.fromEntries(entries);
if(entries.length===0)throw new Error('Dicionário IFRN não encontrado.');
if(process.argv.includes('--check')){
    console.log(`Dicionário validado para ${platform}: ${Object.keys(dictionary).length} entradas; nenhum arquivo gerado.`);
}else{
    cordovaRuntimeCheck.assertCordovaRuntime(root, platform);
    cordovaRuntimeCheck.assertP04SessionQuarantineCore(root);
    execFileSync(process.execPath,[path.join(root,'node_modules/@angular/cli/bin/ng.js'),'run','app:ionic-cordova-build',`--platform=${platform}`,'--browser-target=app:build:development'],{
        cwd:root,stdio:'inherit',env:{...process.env,NODE_OPTIONS:'--max-old-space-size=8192'},
    });
    const output=path.join(root,'www/assets/lang/pt-br.json');
    fs.mkdirSync(path.dirname(output),{recursive:true});
    fs.writeFileSync(output,JSON.stringify(dictionary));
    console.log(`Build web Cordova (${platform}) concluído; pt-br.json publicado em www/assets/lang.`);
}
