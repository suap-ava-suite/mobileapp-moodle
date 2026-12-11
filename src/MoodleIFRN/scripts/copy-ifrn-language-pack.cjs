'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { readIfrnLanguageEntries } = require('./ifrn-language-catalog.cjs');

const LANGUAGE_FILE = 'services_mobile/ifrn-language.ts';
const WEB_LANGPACK = 'assets/lang/pt-br.json';

/**
 * Publishes the IFRN Portuguese catalog into the Cordova web assets and selected native platform copies.
 *
 * The after_prepare hook runs after Cordova has copied www into each platform, so this explicitly
 * updates both locations. It reads the same literal catalog used by build-native.mjs.
 */
function publishIfrnLanguagePack(projectRoot, requestedPlatforms) {
    const source = path.join(projectRoot, 'src/MoodleIFRN', LANGUAGE_FILE);
    const entries = readIfrnLanguageEntries(fs.readFileSync(source, 'utf8'), source);
    if (!entries.length) {
        throw new Error('O catálogo IFRN PT-BR está vazio; não é possível empacotar o idioma.');
    }

    const contents = Buffer.from(JSON.stringify(Object.fromEntries(entries)));
    const platformNames = Array.isArray(requestedPlatforms)
        ? requestedPlatforms.filter(platform => platform === 'android' || platform === 'ios')
        : [];
    const platforms = platformNames.length ? [...new Set(platformNames)] : ['android', 'ios'];
    const targets = [path.join(projectRoot, 'www', WEB_LANGPACK)];

    for (const platform of platforms) {
        const platformRoot = platform === 'android'
            ? path.join(projectRoot, 'platforms/android/app/src/main/assets/www')
            : path.join(projectRoot, 'platforms/ios/www');
        if (!fs.existsSync(path.join(platformRoot, 'index.html'))) {
            if (platformNames.length) {
                throw new Error(`Assets preparados do Cordova para ${platform} não foram encontrados.`);
            }

            continue;
        }
        targets.push(path.join(platformRoot, WEB_LANGPACK));
    }

    if (!fs.existsSync(path.join(projectRoot, 'www', 'index.html'))) {
        throw new Error('Build web Cordova ausente; não é possível publicar o langpack IFRN.');
    }

    for (const target of targets) {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        if (!fs.existsSync(target) || !fs.readFileSync(target).equals(contents)) {
            fs.writeFileSync(target, contents);
        }
    }

    return { entries: entries.length, targets };
}

module.exports = { publishIfrnLanguagePack };
