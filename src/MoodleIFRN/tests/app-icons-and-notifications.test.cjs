'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const rootDir = path.resolve(__dirname, '../../..');

function readPngDimensions(filePath) {
    const buf = fs.readFileSync(filePath);
    // PNG signature: 89 50 4E 47 0D 0A 1A 0A
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${filePath} deve ser um PNG válido`);
    return {
        width: buf.readUInt32BE(16),
        height: buf.readUInt32BE(20),
        bytes: buf.length,
    };
}

test('ícones oficiais do app, Play Store (512x512) e notificações Android estão presentes e íntegros', () => {
    // Master 1024x1024 e logo Play Store 512x512 (< 1 MB)
    const masterRoot = readPngDimensions(path.join(rootDir, 'resources/icon.png'));
    assert.deepEqual({ w: masterRoot.width, h: masterRoot.height }, { w: 1024, h: 1024 });

    const masterIfrn = readPngDimensions(path.join(rootDir, 'src/MoodleIFRN/resources/icon.png'));
    assert.deepEqual({ w: masterIfrn.width, h: masterIfrn.height }, { w: 1024, h: 1024 });

    const playStore = readPngDimensions(path.join(rootDir, 'src/MoodleIFRN/resources/play-store-icon-512.png'));
    assert.deepEqual({ w: playStore.width, h: playStore.height }, { w: 512, h: 512 });
    assert.ok(playStore.bytes <= 1024 * 1024, 'ícone da Play Store deve ter no máximo 1 MB');

    // Android Adaptive + Legacy + Notification smallicon em todas as 6 densidades
    const densities = [
        { name: 'ldpi', legacy: 36, adaptive: 81, small: 18 },
        { name: 'mdpi', legacy: 48, adaptive: 108, small: 24 },
        { name: 'hdpi', legacy: 72, adaptive: 162, small: 36 },
        { name: 'xhdpi', legacy: 96, adaptive: 216, small: 48 },
        { name: 'xxhdpi', legacy: 144, adaptive: 324, small: 72 },
        { name: 'xxxhdpi', legacy: 192, adaptive: 432, small: 96 },
    ];

    const configXml = fs.readFileSync(path.join(rootDir, 'config.xml'), 'utf8');

    for (const d of densities) {
        const leg = readPngDimensions(path.join(rootDir, `resources/android/icon/drawable-${d.name}-icon.png`));
        assert.deepEqual({ w: leg.width, h: leg.height }, { w: d.legacy, h: d.legacy }, `legacy ${d.name}`);

        for (const layer of ['foreground', 'background', 'monochrome']) {
            const ad = readPngDimensions(path.join(rootDir, `resources/android/icon/${d.name}-${layer}.png`));
            assert.deepEqual({ w: ad.width, h: ad.height }, { w: d.adaptive, h: d.adaptive }, `${layer} ${d.name}`);
        }

        const sm = readPngDimensions(path.join(rootDir, `resources/android/icon/drawable-${d.name}-smallicon.png`));
        assert.deepEqual({ w: sm.width, h: sm.height }, { w: d.small, h: d.small }, `smallicon ${d.name}`);

        assert.ok(
            configXml.includes(`src="resources/android/icon/drawable-${d.name}-smallicon.png"`),
            `config.xml deve mapear smallicon ${d.name}`,
        );
        assert.ok(
            configXml.includes(`density="${d.name}" foreground="resources/android/icon/${d.name}-foreground.png"`),
            `config.xml deve mapear adaptive icon ${d.name}`,
        );
    }

    // iOS 1024x1024 App Store + tamanhos essenciais
    for (const size of [20, 29, 40, 60, 76, 120, 152, 167, 180, 1024]) {
        const iosIcon = readPngDimensions(path.join(rootDir, `resources/ios/icon/icon-${size}.png`));
        assert.deepEqual({ w: iosIcon.width, h: iosIcon.height }, { w: size, h: size }, `iOS ${size}x${size}`);
        assert.ok(
            configXml.includes(`src="resources/ios/icon/icon-${size}.png"`),
            `config.xml deve mapear ícone iOS ${size}x${size}`,
        );
    }

    // Metadados FCM e cor DSGOV azul nas notificações (sem laranja Moodle #f98012)
    assert.ok(
        configXml.includes('com.google.firebase.messaging.default_notification_icon')
            && configXml.includes('android:resource="@mipmap/smallicon"'),
        'AndroidManifest deve configurar ícone padrão FCM para @mipmap/smallicon',
    );
    assert.ok(
        configXml.includes('com.google.firebase.messaging.default_notification_color')
            && configXml.includes('android:resource="@color/ifrn_notification_accent"'),
        'AndroidManifest deve configurar cor padrão FCM para @color/ifrn_notification_accent',
    );

    const notifColors = fs.readFileSync(
        path.join(rootDir, 'resources/android/values/ifrn_notification_colors.xml'),
        'utf8',
    );
    assert.match(notifColors, /#1351B4/i);

    const moodleConfig = JSON.parse(fs.readFileSync(path.join(rootDir, 'moodle.config.json'), 'utf8'));
    assert.equal(moodleConfig.notificoncolor.toLowerCase(), '#1351b4');

    // Tela de abertura (splash nativo Android + mestres 2732x2732)
    const splashLogo = readPngDimensions(path.join(rootDir, 'src/MoodleIFRN/resources/logo-moodle-ifrn.png'));
    assert.deepEqual({ w: splashLogo.width, h: splashLogo.height }, { w: 1024, h: 1024 }, 'logo-moodle-ifrn.png');

    const rootSplash = readPngDimensions(path.join(rootDir, 'resources/splash.png'));
    assert.deepEqual({ w: rootSplash.width, h: rootSplash.height }, { w: 2732, h: 2732 }, 'resources/splash.png');

    const ifrnSplash = readPngDimensions(path.join(rootDir, 'src/MoodleIFRN/resources/splash.png'));
    assert.deepEqual({ w: ifrnSplash.width, h: ifrnSplash.height }, { w: 2732, h: 2732 }, 'src/MoodleIFRN/resources/splash.png');

    assert.ok(
        configXml.includes('name="AndroidWindowSplashScreenAnimatedIcon" value="src/MoodleIFRN/resources/android-splash.xml"')
            && configXml.includes('src="src/MoodleIFRN/resources/logo-moodle-ifrn.png" target="app/src/main/res/drawable-nodpi/ifrn_splash_logo.png"')
            && configXml.includes('parent="Theme.SplashScreen"'),
        'config.xml deve apontar o splash nativo Android para logo-moodle-ifrn.png com Theme.SplashScreen (área 192dp)',
    );
});
