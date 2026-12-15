#!/usr/bin/env node
/**
 * Reaplica integrações do MoodleIFRN após atualizar o Moodle Mobile.
 *
 * O Moodle sobrescreve arquivos do núcleo a cada atualização (~3 anos).
 * Copie a pasta MoodleIFRN para src/ e execute este script na raiz do projeto.
 *
 * Uso:
 *   node src/MoodleIFRN/patch-moodle-ifrn.js
 *   npm run patch:ifrn
 *
 * O script é idempotente: pode rodar várias vezes sem duplicar rotas.
 */

const fs = require('fs');
const path = require('path');
const { patchCourseMenu } = require('./moodle-course/patch-course-menu.cjs');
const { patchLoadingAnimation } = require('./moodle-course/patch-loading-animation.cjs');
const { applyVersionedPatch } = require('./scripts/apply-versioned-core-patch.cjs');

const SCRIPT_DIR = __dirname;
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, '..', '..');

const FILES = {
    loginModule: path.join(PROJECT_ROOT, 'src/core/features/login/login.module.ts'),
    mainMenuModule: path.join(PROJECT_ROOT, 'src/core/features/mainmenu/mainmenu.module.ts'),
    courseIndex: path.join(PROJECT_ROOT, 'src/core/features/course/pages/index/index.ts'),
    courseContents: path.join(PROJECT_ROOT, 'src/core/features/course/pages/contents/contents.ts'),
    courseFormat: path.join(PROJECT_ROOT, 'src/core/features/course/components/course-format/course-format.ts'),
    courseIndexTemplate: path.join(PROJECT_ROOT, 'src/core/features/course/components/course-index/course-index.html'),
    coreNavigator: path.join(PROJECT_ROOT, 'src/core/services/navigator.ts'),
    angularJson: path.join(PROJECT_ROOT, 'angular.json'),
    gulpfile: path.join(PROJECT_ROOT, 'gulpfile.js'),
    packageJson: path.join(PROJECT_ROOT, 'package.json'),
    indexHtml: path.join(PROJECT_ROOT, 'src/index.html'),
    coreUrlSchemes: path.join(PROJECT_ROOT, 'src/core/services/urlschemes.ts'),
};

/**
 * Mantém as abas nativas do curso sob a rota ativada do curso. Router.url ainda pode
 * apontar para a ponte IFRN anterior durante a navegação da WebView no Android.
 */
function patchCourseIndexRoute() {
    let content = readFile(FILES.courseIndex);
    const currentRouteAssignment = 'this.currentPagePath = CoreNavigator.getCurrentPath();';
    const patchedRouteAssignment = `// Router.url can still point to the previous bridge while this page is
        // being activated. Build tab URLs from this course's activated route so
        // slower Android WebViews don't create tabs under /login/moodle-open-course.
        this.currentPagePath = path;`;

    if (content.replace(/\r\n/g, '\n').includes(patchedRouteAssignment)) {
        console.log('• core course index já usa a rota ativada');
        return;
    }

    if (!content.includes(currentRouteAssignment)) {
        throw new Error('Não foi possível localizar a atribuição currentPagePath no índice do curso Moodle.');
    }

    content = content.replace(currentRouteAssignment, patchedRouteAssignment);
    writeFile(FILES.courseIndex, content);
    console.log('✔ core course index — abas usam a rota ativada do curso');
}

/** Reserva uma rota de deep link do app para o handoff mobile SUAP protegido por PKCE. */
function patchMobileAuthCallback() {
    let content = readFile(FILES.coreUrlSchemes);
    const guard = `        // BEGIN MoodleIFRN mobile SUAP callback\n        try {\n            const callback = new URL(url);\n            if (callback.protocol === \`${'${CoreConstants.CONFIG.customurlscheme}'}:\`\n                    && callback.hostname === 'ifrn-auth' && callback.pathname === '/callback') {\n                return;\n            }\n        } catch {\n            // The regular Moodle URL-scheme validation handles malformed URLs.\n        }\n        // END MoodleIFRN mobile SUAP callback\n`;
    const anchor = '        if (!this.isCustomURL(url)) {';
    if (content.includes('// BEGIN MoodleIFRN mobile SUAP callback')) {
        console.log('• callback SUAP mobile já está reservado no handler de URL');
        return;
    }
    if (!content.includes(anchor)) {
        throw new Error('Não foi possível localizar a validação do handler de URL Moodle para o callback SUAP mobile.');
    }
    content = content.replace(anchor, `${guard}${anchor}`);
    writeFile(FILES.coreUrlSchemes, content);
    console.log('✔ callback SUAP mobile reservado antes da criação de site Moodle');
}

/** Mantém os ganchos de estilização do índice lateral do curso nativo após atualizações do Moodle. */
function patchCourseIndexDrawerStyle() {
    let format = readFile(FILES.courseFormat);
    let template = readFile(FILES.courseIndexTemplate);
    let changed = false;
    const modalComponentPattern = /component: CoreCourseCourseIndexComponent,\r?\n            initialBreakpoint: 1,/;
    const styledModalComponent = 'component: CoreCourseCourseIndexComponent,\n            cssClass: \'ifrn-course-index-modal\',\n            initialBreakpoint: 1,';
    const sectionClass = '[class.item-hightlighted]="section.highlighted" [detail]="false">';
    const styledSectionClass = '[class.item-hightlighted]="section.highlighted" [class.section-expanded]="section.expanded"\n            [detail]="false">';

    if (!format.replace(/\r\n/g, '\n').includes(styledModalComponent)) {
        if (!modalComponentPattern.test(format)) {
            throw new Error('Não foi possível localizar a abertura do índice lateral no course-format.ts.');
        }
        format = format.replace(modalComponentPattern, styledModalComponent);
        changed = true;
    }

    if (!template.replace(/\r\n/g, '\n').includes(styledSectionClass)) {
        if (!template.includes(sectionClass)) {
            throw new Error('Não foi possível localizar a classe da seção no course-index.html.');
        }
        template = template.replace(sectionClass, styledSectionClass);
        changed = true;
    }

    if (changed) {
        writeFile(FILES.courseFormat, format);
        writeFile(FILES.courseIndexTemplate, template);
        console.log('✔ core course index — ganchos de estilo do menu aplicados');
    } else {
        console.log('• core course index já possui os ganchos de estilo do menu');
    }
}

const MARKER = {
    loginRoutesStart: '// BEGIN MoodleIFRN login routes',
    loginRoutesEnd: '// END MoodleIFRN login routes',
    gulpTaskStart: '// BEGIN MoodleIFRN gulp',
    gulpTaskEnd: '// END MoodleIFRN gulp',
    earlyHandoffStart: '<!-- BEGIN MoodleIFRN early-course-handoff -->',
    earlyHandoffEnd: '<!-- END MoodleIFRN early-course-handoff -->',
    logoutTransitionStart: '<!-- BEGIN MoodleIFRN logout-transition -->',
    logoutTransitionEnd: '<!-- END MoodleIFRN logout-transition -->',
};

/**
 * Rotas IFRN inseridas em login.module.ts (dentro de loadChildren).
 *
 * Fluxo:
 *   /login              → redirect para marketplace-ifrn
 *   /login/marketplace-ifrn → tela inicial (marketplace)
 *   /login/ifrn-login       → login com IFRN-id
 *   /login/moodle-open-course → ponte → CoreCourseHelper.getAndOpenCourse (curso NATIVO)
 *   /login/painel-enrol     → matrícula via Painel
 *
 * O visual do curso nativo fica em moodle-course/moodle-course.scss
 * (stylesheet global). NÃO existe rota paralela de curso.
 */
const IFRN_LOGIN_ROUTES = `            ${MARKER.loginRoutesStart}
            {
                path: 'marketplace-ifrn',
                canActivate: [ifrnMarketplaceGuard],
                loadComponent: () =>
                    import('@/MoodleIFRN/marketplace-ifrn/marketplace-ifrn')
                        .then(m => m.MarketplaceIfrnPage),
            },
            {
                path: 'painel',
                loadComponent: () =>
                    import('@/MoodleIFRN/painel/painel')
                        .then(m => m.PainelPage),
            },
            {
                path: 'ifrn-login',
                loadComponent: () =>
                    import('@/MoodleIFRN/ifrn-login/ifrn-login')
                        .then(m => m.IfrnLoginPage),
            },
            {
                path: 'moodle-open-course',
                loadComponent: () =>
                    import('@/MoodleIFRN/moodle-open-course/moodle-open-course')
                        .then(m => m.MoodleOpenCoursePage),
            },
            {
                path: 'painel-enrol',
                loadComponent: () =>
                    import('@/MoodleIFRN/painel-enrol/painel-enrol')
                        .then(m => m.PainelEnrolPage),
            },
            ${MARKER.loginRoutesEnd}`;

const MOODLEMOODLE_ASSET = `              {
                "glob": "**/*",
                "input": "src/MoodleIFRN/mobilemoodle",
                "output": "mobilemoodle"
              }`;

const GULP_MOBILEMOODLE_BLOCK = `${MARKER.gulpTaskStart}
gulp.task('mobilemoodle-ts', (done) => {
    try {
        execSync('node src/MoodleIFRN/mobilemoodle/build.mjs', { stdio: 'inherit' });
        done();
    } catch (error) {
        done(error);
    }
});
${MARKER.gulpTaskEnd}`;

function readFile(filePath) {
    if (!fs.existsSync(filePath)) {
        throw new Error(`Arquivo não encontrado: ${filePath}`);
    }

    return fs.readFileSync(filePath, 'utf8');
}

function writeFile(filePath, content) {
    fs.writeFileSync(filePath, content, 'utf8');
}

function replaceBetweenMarkers(content, start, end, replacement) {
    const startIndex = content.indexOf(start);
    const endIndex = content.indexOf(end);

    if (startIndex !== -1 && endIndex !== -1 && endIndex > startIndex) {
        const before = content.slice(0, startIndex);
        const after = content.slice(endIndex + end.length);
        return before + replacement + after;
    }

    return null;
}

function stripLegacyIfrnRoutes(content) {
    let next = content;

    next = replaceBetweenMarkers(next, MARKER.loginRoutesStart, MARKER.loginRoutesEnd, '') ?? next;

    const legacyPaths = ['marketplace-ifrn', 'painel', 'ifrn-login', 'moodle-open-course', 'moodle-course/:courseId', 'painel-enrol', 'ifrn'];
    for (const routePath of legacyPaths) {
        const pattern = new RegExp(
            `\\{[^{}]*path:\\s*'${routePath}'[\\s\\S]*?\\n\\s*\\},?\\s*`,
            'g',
        );
        next = next.replace(pattern, '');
    }

    return next;
}

function patchLoginRedirect(content) {
    return content.replace(
        /(path:\s*''\s*,\s*pathMatch:\s*'full'\s*,\s*redirectTo:\s*)'[^']+'/,
        "$1'marketplace-ifrn'",
    );
}

/** Remove a rota de demonstração obsoleta após a remoção de sua pasta de funcionalidade. */
function stripUnusedHelloWorldRoute(content) {
    const route = /\s*\{\s*path:\s*'hello-world'\s*,\s*loadComponent:\s*\(\)\s*=>\s*import\('@features\/hello_world\/hello-world'\)\s*\.then\(module\s*=>\s*module\.HelloWorldPage\)\s*,?\s*\}\s*,?/;

    return content.replace(route, '\n');
}

function isLoginModulePatched(content) {
    return content.includes(MARKER.loginRoutesStart)
        && content.includes(MARKER.loginRoutesEnd)
        && content.includes("path: 'marketplace-ifrn'")
        && content.includes("path: 'painel'")
        && content.includes("path: 'ifrn-login'")
        && content.includes("path: 'moodle-open-course'")
        && content.includes("path: 'painel-enrol'")
        && !content.includes("path: 'moodle-course/:courseId'")
        && /redirectTo:\s*'marketplace-ifrn'/.test(content)
        && content.includes('@/MoodleIFRN/marketplace-ifrn/marketplace-ifrn')
        && content.includes('@/MoodleIFRN/painel/painel')
        && content.includes('@/MoodleIFRN/ifrn-login/ifrn-login')
        && content.includes('@/MoodleIFRN/moodle-open-course/moodle-open-course')
        && content.includes('@/MoodleIFRN/painel-enrol/painel-enrol')
        && !content.includes("path: 'hello-world'");
}

function patchLoginModule() {
    let content = readFile(FILES.loginModule);
    content = stripUnusedHelloWorldRoute(content);
    const oldGuardImport = "import { ifrnReconnectGuard } from '@/MoodleIFRN/navigation/navigation.guard';";
    const guardImport = "import { ifrnReconnectGuard, ifrnMarketplaceGuard } from '@/MoodleIFRN/navigation/navigation.guard';";
    content = content.replace(oldGuardImport, guardImport);
    if (!content.includes(guardImport)) {
        content = guardImport + '\n' + content;
    }
    // Preserva os guards nativos e aceita reconnect com parâmetro de site.
    const reconnect = /(path:\s*'reconnect(?:\/[^']*)?'\s*,)(?:\s*canActivate:\s*\[([^\]]*)\],)?/;
    if (!reconnect.test(content)) {
        throw new Error('Rota reconnect não encontrada; integração IFRN não aplicada.');
    }
    content = content.replace(reconnect, (_match, route, existing = '') => {
        const guards = existing.split(',').map((guard) => guard.trim()).filter(Boolean);
        if (!guards.includes('ifrnReconnectGuard')) {
            guards.unshift('ifrnReconnectGuard');
        }
        return `${route}\n                canActivate: [${guards.join(', ')}],`;
    });
    // Atualiza também uma instalação que já contém as rotas IFRN.
    content = content.replace(/(path:\s*'marketplace-ifrn'\s*,)(?:\s*canActivate:\s*\[([^\]]*)\],)?/,
        (_match, route, existing = '') => {
            const guards = existing.split(',').map(guard => guard.trim()).filter(Boolean);
            if (!guards.includes('ifrnMarketplaceGuard')) guards.unshift('ifrnMarketplaceGuard');
            return `${route}\n                canActivate: [${guards.join(', ')}],`;
        });
    writeFile(FILES.loginModule, content);

    if (isLoginModulePatched(content)) {
        console.log('• login.module.ts já estava atualizado');
        return;
    }

    const original = content;

    content = stripLegacyIfrnRoutes(content);
    content = patchLoginRedirect(content);

    const redirectRoutePattern = /(\{\s*path:\s*''\s*,\s*pathMatch:\s*'full'\s*,\s*redirectTo:\s*'marketplace-ifrn'\s*,\s*\},)/;

    if (!redirectRoutePattern.test(content)) {
        throw new Error(
            'Não foi possível localizar a rota de redirect (path: \'\') em login.module.ts.',
        );
    }

    content = content.replace(redirectRoutePattern, `$1\n${IFRN_LOGIN_ROUTES}`);

    if (content === original) {
        console.log('• login.module.ts já estava atualizado');
        return;
    }

    writeFile(FILES.loginModule, content);
    console.log('✔ login.module.ts — redirect e rotas marketplace-ifrn / ifrn-login ');
}

const COURSE_THEME_STYLE = `{
                "input": "src/MoodleIFRN/moodle-course/moodle-course.scss"
              }`;

/** Só registra guard/initializer IFRN; a implementação nativa não é substituída. */
function patchMainMenuNavigation() {
    let content = readFile(FILES.mainMenuModule);
    const original = content;
    const importLine = "import { ifrnMainMenuGuard, provideIfrnNavigationShell } from '@/MoodleIFRN/navigation/navigation.guard';";

    if (!content.includes(importLine)) {
        const authImport = /import \{ authGuard \} from ['"]@features\/mainmenu\/guards\/auth['"];\r?\n/;
        if (!authImport.test(content)) {
            throw new Error('Não foi possível localizar authGuard para registrar a navegação IFRN.');
        }
        content = content.replace(authImport, (match) => `${match}${importLine}\n`);
    }

    if (!content.includes('canActivateChild: [ifrnMainMenuGuard]')) {
        const nativeGuard = /canActivate:\s*\[authGuard\],/;
        if (!nativeGuard.test(content)) {
            throw new Error('Não foi possível localizar canActivate do Main Menu nativo.');
        }
        content = content.replace(nativeGuard,
            "canActivate: [authGuard, ifrnMainMenuGuard],\n        canActivateChild: [ifrnMainMenuGuard],\n        runGuardsAndResolvers: 'always',");
    }

    if (!content.includes('provideIfrnNavigationShell(),')) {
        if (!/providers:\s*\[/.test(content)) {
            throw new Error('Não foi possível localizar providers do Main Menu para a inicialização IFRN.');
        }
        content = content.replace(/providers:\s*\[/, (match) => `${match}\n        provideIfrnNavigationShell(),`);
    }

    if (content !== original) {
        writeFile(FILES.mainMenuModule, content);
        console.log('✔ mainmenu.module.ts — guard global e inicialização IFRN registrados');
    } else {
        console.log('• navegação IFRN do Main Menu já estava registrada');
    }
}

function patchAngularAssets() {
    let content = readFile(FILES.angularJson);
    let changed = false;

    if (!content.includes('"input": "src/MoodleIFRN/mobilemoodle"')) {
        const assetsMarker = `"input": "src/assets",
                "output": "assets"
              },`;

        if (!content.includes(assetsMarker)) {
            throw new Error('Não foi possível localizar o bloco de assets padrão em angular.json.');
        }

        content = content.replace(
            assetsMarker,
            `${assetsMarker}
${MOODLEMOODLE_ASSET},`,
        );
        changed = true;
        console.log('✔ angular.json — assets do painel mobilemoodle adicionados');
    } else {
        console.log('• angular.json já inclui assets do mobilemoodle');
    }

    if (!content.includes('"input": "src/MoodleIFRN/moodle-course/moodle-course.scss"')) {
        const stylesPattern = /("input"\s*:\s*"src\/theme\/theme\.scss"\s*\r?\n\s*\})/;

        if (!stylesPattern.test(content)) {
            throw new Error('Não foi possível localizar o bloco de styles em angular.json.');
        }

        content = content.replace(
            stylesPattern,
            `$1,\n              ${COURSE_THEME_STYLE}`,
        );
        changed = true;
        console.log('✔ angular.json — tema visual do curso nativo (moodle-course.scss)');
    } else {
        console.log('• angular.json já inclui moodle-course.scss');
    }

    if (!content.includes('"input": "src/MoodleIFRN/navigation/navigation-shell.scss"')) {
        const themeStyle = /("input"\s*:\s*"src\/MoodleIFRN\/moodle-course\/moodle-course\.scss"\s*\r?\n\s*\})/;
        if (!themeStyle.test(content)) {
            throw new Error('Não foi possível localizar o tema IFRN para inserir navigation-shell.scss.');
        }
        content = content.replace(themeStyle,
            '$1,\n              { "input": "src/MoodleIFRN/navigation/navigation-shell.scss" }');
        changed = true;
        console.log('✔ angular.json — estilo de navegação IFRN adicionado');
    }

    if (changed) {
        writeFile(FILES.angularJson, content);
    }
}

function patchGulpfile() {
    let content = readFile(FILES.gulpfile);

    if (content.includes("gulp.task('mobilemoodle-ts'")) {
        console.log('• gulpfile.js já compila mobilemoodle-ts');
        return;
    }

    if (!content.includes("const gulp = require('gulp');")) {
        throw new Error('gulpfile.js não tem o formato esperado.');
    }

    if (!content.includes("const { execSync } = require('child_process');")) {
        content = content.replace(
            "const gulp = require('gulp');",
            "const gulp = require('gulp');\nconst { execSync } = require('child_process');",
        );
    }

    const insertPoint = "gulp.task('freeze-dependencies', (done) => {\n    new FreezeDependenciesTask().run(done);\n});\n";

    if (!content.includes(insertPoint)) {
        throw new Error('Não foi possível localizar o ponto de inserção em gulpfile.js.');
    }

    content = content.replace(insertPoint, `${insertPoint}\n${GULP_MOBILEMOODLE_BLOCK}\n`);

    content = content.replace(
        /gulp\.task\(\s*'default',\s*gulp\.parallel\(\[\s*'lang',\s*'env',\s*'icons',/,
        "gulp.task(\n    'default',\n    gulp.parallel([\n        'lang',\n        'env',\n        'icons',\n        'mobilemoodle-ts',",
    );

    const watchBlock = "gulp.watch(['./moodle.config.json', './moodle.config.*.json'], { interval: 500 }, gulp.parallel('env'));";

    if (content.includes(watchBlock) && !content.includes('src/MoodleIFRN/mobilemoodle/core_mobile/**/*.ts')) {
        content = content.replace(
            watchBlock,
            `${watchBlock}\n    gulp.watch('src/MoodleIFRN/mobilemoodle/core_mobile/**/*.ts', { interval: 500 }, gulp.parallel('mobilemoodle-ts'));\n    gulp.watch('src/MoodleIFRN/mobilemoodle/mobilemoodle.ts', { interval: 500 }, gulp.parallel('mobilemoodle-ts'));`,
        );
    }

    writeFile(FILES.gulpfile, content);
    console.log('✔ gulpfile.js — tarefa mobilemoodle-ts adicionada');
}

function patchPackageScripts() {
    const pkg = JSON.parse(readFile(FILES.packageJson));
    let changed = false;

    if (!pkg.scripts['build:mobilemoodle']) {
        pkg.scripts['build:mobilemoodle'] = 'node src/MoodleIFRN/mobilemoodle/build.mjs';
        changed = true;
    }

    const patchScript = 'node src/MoodleIFRN/patch-moodle-ifrn.js';

    if (pkg.scripts['patch:ifrn'] !== patchScript) {
        pkg.scripts['patch:ifrn'] = patchScript;
        changed = true;
    }

    if (!changed) {
        console.log('• package.json já contém scripts do MoodleIFRN');
        return;
    }

    writeFile(FILES.packageJson, `${JSON.stringify(pkg, null, 4)}\n`);
    console.log('✔ package.json — scripts patch:ifrn e build:mobilemoodle garantidos');
}

/**
 * Remove splash/early handoff injetado no index.html (F08 - Camadas duplicadas).
 * A navegação interna Angular (F03) eliminou a necessidade deste script.
 */
function patchIndexEarlyHandoff() {
    let content = readFile(FILES.indexHtml);

    if (content.includes(MARKER.earlyHandoffStart) && content.includes(MARKER.earlyHandoffEnd)) {
        content = replaceBetweenMarkers(
            content,
            MARKER.earlyHandoffStart,
            MARKER.earlyHandoffEnd,
            `${MARKER.earlyHandoffStart}\n    ${MARKER.earlyHandoffEnd}`,
        ) ?? content;
        writeFile(FILES.indexHtml, content);
        console.log('• index.html — early-course-handoff removido (F08)');
        return;
    }
}

/**
 * Mantém a cobertura visual institucional no index.html exclusivamente durante
 * o window.location.reload() disparado pelo logout do Moodle quando há site plugins.
 */
const INDEX_LOGOUT_TRANSITION_BLOCK = `${MARKER.logoutTransitionStart}
    <script>
        (function () {
            try {
                var key = 'ifrn_logout_transition_v1';
                var raw = sessionStorage.getItem(key);
                if (!raw) { return; }
                var data = JSON.parse(raw);
                var at = Number(data && data.at);
                var now = Date.now();
                if (!isFinite(at) || at > now + 1000 || now - at > 15000) {
                    sessionStorage.removeItem(key);
                    return;
                }
                var style = document.createElement('style');
                style.id = 'ifrn-logout-transition-style';
                style.textContent = '@keyframes ifrn-logout-spin{to{transform:rotate(360deg)}}'
                    + '#ifrn-logout-transition{flex-direction:column;gap:1.25rem;padding:max(24px,env(safe-area-inset-top)) 16px max(24px,env(safe-area-inset-bottom))}'
                    + '#ifrn-logout-transition .ifrn-logout-brand{width:min(152px,44vw)}'
                    + '#ifrn-logout-transition .ifrn-logout-logo{width:86%;height:86%}'
                    + '@media(max-width:767.98px){#ifrn-logout-transition{padding:20px 16px calc(24px + env(safe-area-inset-bottom));gap:1.15rem}'
                    + '#ifrn-logout-transition .ifrn-logout-brand{width:min(152px,44vw)}'
                    + '#ifrn-logout-transition .ifrn-logout-logo{width:86%;height:86%}'
                    + '#ifrn-logout-transition .ifrn-logout-track{stroke-width:0}'
                    + '#ifrn-logout-transition .ifrn-logout-arc{stroke-width:7.5}}'
                    + '@media(max-width:900px) and (orientation:landscape){#ifrn-logout-transition.ifrn-logout-splash'
                    + '{flex-direction:row;flex-wrap:wrap;align-content:center}#ifrn-logout-transition .ifrn-logout-brand{width:132px}}'
                    + '#ifrn-logout-transition .ifrn-logout-spinner{animation:ifrn-logout-spin 1.1s linear infinite}'
                    + '@media(prefers-reduced-motion:reduce){#ifrn-logout-transition .ifrn-logout-spinner{animation:none;opacity:0.9}}';
                (document.head || document.documentElement).appendChild(style);
                var overlay = document.createElement('div');
                overlay.id = 'ifrn-logout-transition';
                overlay.className = 'ifrn-logout-splash';
                overlay.setAttribute('role', 'status');
                overlay.setAttribute('aria-live', 'polite');
                overlay.setAttribute('aria-busy', 'true');
                overlay.setAttribute('aria-label', 'Saindo da conta…');
                overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483001;display:flex;align-items:center;justify-content:center;text-align:center;background:#ffffff;color:#333333;color-scheme:light;font-family:"Rawline",Roboto,sans-serif';
                overlay.style.backgroundColor = '#ffffff';
                overlay.style.color = '#333333';
                var brand = document.createElement('div');
                brand.setAttribute('aria-hidden', 'true');
                brand.className = 'ifrn-logout-brand';
                brand.style.cssText = 'position:relative;aspect-ratio:1;display:grid;place-items:center;flex:0 0 auto;isolation:isolate';
                var svgNs = 'http://www.w3.org/2000/svg';
                var spinner = document.createElementNS(svgNs, 'svg');
                spinner.setAttribute('viewBox', '0 0 120 120');
                spinner.setAttribute('aria-hidden', 'true');
                spinner.setAttribute('class', 'ifrn-logout-spinner');
                spinner.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
                var track = document.createElementNS(svgNs, 'circle');
                track.setAttribute('class', 'ifrn-logout-track');
                track.setAttribute('cx', '60');
                track.setAttribute('cy', '60');
                track.setAttribute('r', '54');
                track.setAttribute('fill', 'none');
                track.setAttribute('stroke', 'transparent');
                track.setAttribute('stroke-width', '0');
                var arc = track.cloneNode(false);
                arc.setAttribute('class', 'ifrn-logout-arc');
                arc.setAttribute('stroke', '#1351b4');
                arc.setAttribute('stroke-width', '7.5');
                arc.setAttribute('stroke-dasharray', '68 271');
                arc.setAttribute('stroke-linecap', 'round');
                spinner.appendChild(track);
                spinner.appendChild(arc);
                brand.appendChild(spinner);
                var logo = document.createElement('img');
                logo.src = 'mobilemoodle/static/theme/ifrn/img/splash-logo.png';
                logo.alt = '';
                logo.className = 'ifrn-logout-logo';
                logo.style.cssText = 'position:relative;aspect-ratio:1;border-radius:50%;object-fit:cover;background:#ffffff;box-shadow:0 4px 18px rgba(7,29,65,0.16),0 1px 4px rgba(7,29,65,0.08);z-index:1';
                logo.style.borderRadius = '50%';
                logo.onerror = function () { logo.style.display = 'none'; };
                brand.appendChild(logo);
                var caption = document.createElement('p');
                caption.setAttribute('data-ifrn-logout-caption', 'true');
                caption.textContent = 'Saindo da conta…';
                caption.style.cssText = 'margin:0;padding-inline:8px;font-size:1rem;font-weight:400;color:#1d1d1d';
                overlay.appendChild(brand);
                overlay.appendChild(caption);
                (document.body || document.documentElement).appendChild(overlay);
                setTimeout(function () {
                    try { sessionStorage.removeItem(key); } catch (e) {}
                    var el = document.getElementById('ifrn-logout-transition');
                    if (el && el.parentNode) { el.parentNode.removeChild(el); }
                }, 12000);
            } catch (e) {}
        })();
    </script>
    ${MARKER.logoutTransitionEnd}`;

function patchIndexLogoutTransition() {
    let content = readFile(FILES.indexHtml);
    const normalized = content.replace(/\r\n/g, '\n');

    if (normalized.includes(INDEX_LOGOUT_TRANSITION_BLOCK)) {
        console.log('• index.html já possui a cobertura de transição de logout');
        return;
    }

    const replaced = replaceBetweenMarkers(
        content,
        MARKER.logoutTransitionStart,
        MARKER.logoutTransitionEnd,
        INDEX_LOGOUT_TRANSITION_BLOCK,
    );
    if (replaced !== null) {
        writeFile(FILES.indexHtml, replaced);
        console.log('✔ index.html — cobertura de transição de logout atualizada');
        return;
    }

    const appRootAnchor = '<app-root></app-root>';
    if (!content.includes(appRootAnchor)) {
        throw new Error('Não foi possível localizar <app-root></app-root> em src/index.html.');
    }

    content = content.replace(appRootAnchor, `${INDEX_LOGOUT_TRANSITION_BLOCK}\n    ${appRootAnchor}`);
    writeFile(FILES.indexHtml, content);
    console.log('✔ index.html — cobertura de transição de logout aplicada');
}

/**
 * Corrige bug do núcleo Moodle Mobile em `CoreNavigatorService.getStoredParam`:
 * `getRouteParam` passava `ActivatedRoute` (onde `queryParams` é um Observable)
 * e apagava `this.storedParams['param-N']` na primeira leitura, fazendo uma 2ª leitura
 * retornar a string literal `'param-N'` (causando `Cannot use 'in' operator to search
 * for 'courseformatoptions' in param-13`).
 *
 * Mantém um `WeakMap<ActivatedRouteSnapshot, Map<string, unknown>>` vinculado ao snapshot
 * exato da rota onde o parâmetro foi encontrado (sem vazamento de memória e sem depender
 * de mutar `Observable` ou `queryParams` readonly).
 */
function patchNavigatorStoredParamsSource(content) {
    const eol = content.includes('\r\n') ? '\r\n' : '\n';
    let normalized = content.replace(/\r\n/g, '\n');

    const alreadyHasCacheField = normalized.includes('// BEGIN MoodleIFRN stored-param snapshot cache field');
    const alreadyHasSnapshotReturn = normalized.includes('// BEGIN MoodleIFRN stored-param snapshot origin');
    const alreadyHasGetStoredRead = normalized.includes('// BEGIN MoodleIFRN stored-param snapshot cache read');
    const alreadyHasGetStoredWrite = normalized.includes('// BEGIN MoodleIFRN stored-param snapshot cache write');

    if (alreadyHasCacheField && alreadyHasSnapshotReturn && alreadyHasGetStoredRead && alreadyHasGetStoredWrite) {
        return content;
    }

    if (!alreadyHasCacheField) {
        const fieldAnchor = '    protected storedParams: Record<number, unknown> = {};';
        if (!normalized.includes(fieldAnchor)) {
            throw new Error('Não foi possível localizar `storedParams` em src/core/services/navigator.ts.');
        }
        normalized = normalized.replace(
            fieldAnchor,
            `${fieldAnchor}\n    // BEGIN MoodleIFRN stored-param snapshot cache field\n    protected resolvedSnapshotParams = new WeakMap<ActivatedRouteSnapshot, Map<string, unknown>>();\n    // END MoodleIFRN stored-param snapshot cache field`,
        );
    }

    if (!alreadyHasSnapshotReturn) {
        const snapshotBlock = `    protected getRouteSnapshotParam<T = unknown>(\n        name: string,\n        route?: ActivatedRoute,\n    ): { value: T; origin: 'query' | 'params' } | undefined {\n        if (!route) {\n            return;\n        }\n\n        let origin: 'query' | 'params' = 'query';\n\n        if (route.snapshot) {\n            let value = route.snapshot.queryParams[name];\n\n            if (value === undefined) {\n                value = route.snapshot.params[name];\n                origin = 'params';\n            }\n\n            if (value !== undefined) {\n                return { value, origin };\n            }\n        }\n\n        return this.getRouteSnapshotParam(name, route.parent || undefined);\n    }\n\n    /**\n     * Get a parameter for the current route.\n     *\n     * @param name Name of the parameter.\n     * @returns Value of the parameter, undefined if not found.\n     */\n    getRouteParam<T = string>(name: string): T | undefined {\n        const route = this.getCurrentRoute();\n\n        const valueOrigin = this.getRouteSnapshotParam<T>(name, route);\n        if (valueOrigin) {\n            let value = valueOrigin.value;\n\n            if (valueOrigin.origin === 'query') {\n                value = this.getStoredParam(name, value, route) as T;\n            }\n\n            return value;\n        }\n    }`;

        const patchedSnapshotBlock = `    // BEGIN MoodleIFRN stored-param snapshot origin\n    protected getRouteSnapshotParam<T = unknown>(\n        name: string,\n        route?: ActivatedRoute,\n    ): { value: T; origin: 'query' | 'params'; snapshot: ActivatedRouteSnapshot } | undefined {\n        if (!route) {\n            return;\n        }\n\n        let origin: 'query' | 'params' = 'query';\n\n        if (route.snapshot) {\n            let value = route.snapshot.queryParams[name];\n\n            if (value === undefined) {\n                value = route.snapshot.params[name];\n                origin = 'params';\n            }\n\n            if (value !== undefined) {\n                return { value, origin, snapshot: route.snapshot };\n            }\n        }\n\n        return this.getRouteSnapshotParam(name, route.parent || undefined);\n    }\n\n    /**\n     * Get a parameter for the current route.\n     *\n     * @param name Name of the parameter.\n     * @returns Value of the parameter, undefined if not found.\n     */\n    getRouteParam<T = string>(name: string): T | undefined {\n        const route = this.getCurrentRoute();\n\n        const valueOrigin = this.getRouteSnapshotParam<T>(name, route);\n        if (valueOrigin) {\n            let value = valueOrigin.value;\n\n            if (valueOrigin.origin === 'query') {\n                value = this.getStoredParam(name, value, valueOrigin.snapshot) as T;\n            }\n\n            return value;\n        }\n    }\n    // END MoodleIFRN stored-param snapshot origin`;

        if (!normalized.includes(snapshotBlock)) {
            throw new Error('Não foi possível localizar `getRouteSnapshotParam`/`getRouteParam` em src/core/services/navigator.ts.');
        }
        normalized = normalized.replace(snapshotBlock, patchedSnapshotBlock);
    }

    if (!alreadyHasGetStoredRead) {
        const readAnchor = '        if (typeof value !== \'string\' || !value.startsWith(CoreNavigatorService.STORED_PARAM_PREFIX)) {\n            return value;\n        }';
        if (!normalized.includes(readAnchor)) {
            throw new Error('Não foi possível localizar a validação inicial em `getStoredParam` de src/core/services/navigator.ts.');
        }
        const readBlock = `${readAnchor}\n\n        // BEGIN MoodleIFRN stored-param snapshot cache read\n        const snapshot: ActivatedRouteSnapshot | undefined = route instanceof ActivatedRoute ? route.snapshot : route;\n        const cachedForSnapshot = snapshot ? this.resolvedSnapshotParams.get(snapshot) : undefined;\n        if (cachedForSnapshot?.has(value)) {\n            return cachedForSnapshot.get(value);\n        }\n        // END MoodleIFRN stored-param snapshot cache read`;
        normalized = normalized.replace(readAnchor, readBlock);
    }

    if (!alreadyHasGetStoredWrite) {
        const writeAnchor = '        // Override the param in the route so it\'s not retrieved again.\n        route.queryParams[name] = storedParam ?? value;\n\n        return storedParam ?? value;';
        if (!normalized.includes(writeAnchor)) {
            throw new Error('Não foi possível localizar a escrita de `route.queryParams[name]` em `getStoredParam` de src/core/services/navigator.ts.');
        }
        const writeBlock = `        // BEGIN MoodleIFRN stored-param snapshot cache write\n        const resolved = storedParam ?? value;\n        if (snapshot && storedParam !== undefined) {\n            let map = this.resolvedSnapshotParams.get(snapshot);\n            if (!map) {\n                map = new Map<string, unknown>();\n                this.resolvedSnapshotParams.set(snapshot, map);\n            }\n            map.set(value, storedParam);\n        }\n        if (snapshot?.queryParams && Object.isExtensible(snapshot.queryParams)) {\n            try {\n                snapshot.queryParams[name] = resolved;\n            } catch {\n                // QueryParams pode ser readonly/frozen no Angular; o WeakMap preserva o valor.\n            }\n        }\n\n        return resolved;\n        // END MoodleIFRN stored-param snapshot cache write`;
        normalized = normalized.replace(writeAnchor, writeBlock);
    }

    return eol === '\r\n' ? normalized.replace(/\n/g, '\r\n') : normalized;
}

/**
 * Guarda defensiva em `CoreCourseContentsPage`: se `course` vier inválido/string (ex.: `param-N`),
 * recarrega o curso pelo `:courseId` da rota via `CoreCourseHelper.getCourse` e protege o operador `in`
 * em `loadCourseFormatOptions`.
 */
function patchCourseContentsGuardSource(content) {
    const eol = content.includes('\r\n') ? '\r\n' : '\n';
    let normalized = content.replace(/\r\n/g, '\n');

    const hasInitGuard = normalized.includes('// BEGIN MoodleIFRN course-param-guard');
    const hasFormatGuard = normalized.includes("typeof this.course === 'object' && 'courseformatoptions' in this.course");

    if (hasInitGuard && hasFormatGuard) {
        return content;
    }

    if (!hasInitGuard) {
        const initAnchor = "            this.course = CoreNavigator.getRequiredRouteParam<CoreCourseAnyCourseData>('course');";
        if (!normalized.includes(initAnchor)) {
            throw new Error('Não foi possível localizar a leitura de `course` em src/core/features/course/pages/contents/contents.ts.');
        }
        const initGuard = `${initAnchor}\n            // BEGIN MoodleIFRN course-param-guard\n            if (!this.course || typeof this.course !== 'object' || !('id' in this.course) || !Number(this.course.id)) {\n                const routeCourseId = CoreNavigator.getRouteNumberParam('courseId');\n                if (routeCourseId && Number.isSafeInteger(routeCourseId) && routeCourseId > 0) {\n                    this.course = (await CoreCourseHelper.getCourse(routeCourseId)).course;\n                } else {\n                    throw new Error('Não foi possível carregar os dados desta disciplina. Volte ao Painel e tente novamente.');\n                }\n            }\n            // END MoodleIFRN course-param-guard`;
        normalized = normalized.replace(initAnchor, initGuard);
    }

    if (!hasFormatGuard) {
        const formatAnchor = "        if ('courseformatoptions' in this.course && this.course.courseformatoptions) {";
        if (!normalized.includes(formatAnchor)) {
            throw new Error('Não foi possível localizar `courseformatoptions in this.course` em src/core/features/course/pages/contents/contents.ts.');
        }
        normalized = normalized.replace(
            formatAnchor,
            "        if (this.course && typeof this.course === 'object' && 'courseformatoptions' in this.course && this.course.courseformatoptions) {",
        );
    }

    return eol === '\r\n' ? normalized.replace(/\n/g, '\r\n') : normalized;
}

/** Aplica a correção de `storedParams` no `CoreNavigator` e a guarda defensiva em `contents.ts`. */
function patchNavigatorStoredParams(projectRoot = PROJECT_ROOT) {
    const navigatorPath = path.join(projectRoot, 'src/core/services/navigator.ts');
    const contentsPath = path.join(projectRoot, 'src/core/features/course/pages/contents/contents.ts');

    const prevNavigator = readFile(navigatorPath);
    const nextNavigator = patchNavigatorStoredParamsSource(prevNavigator);
    if (nextNavigator !== prevNavigator) {
        writeFile(navigatorPath, nextNavigator);
        console.log('✔ core navigator.ts — cache por ActivatedRouteSnapshot para storedParams (previne param-N)');
    } else {
        console.log('• core navigator.ts já possui cache por ActivatedRouteSnapshot para storedParams');
    }

    const prevContents = readFile(contentsPath);
    const nextContents = patchCourseContentsGuardSource(prevContents);
    if (nextContents !== prevContents) {
        writeFile(contentsPath, nextContents);
        console.log('✔ core course contents.ts — guarda defensiva de objeto course aplicada');
    } else {
        console.log('• core course contents.ts já possui guarda defensiva de objeto course');
    }

    return nextNavigator !== prevNavigator || nextContents !== prevContents;
}

/** Corrige a troca de tipo de notificação (ngModelChange/CustomEvent) e o await em enableAll. */
function patchNotificationSettingsTemplateSource(content) {
    const eol = content.includes('\r\n') ? '\r\n' : '\n';
    const normalized = content.replace(/\r\n/g, '\n');
    const patchedTag = '<ion-select [(ngModel)]="currentProcessorName" (ngModelChange)="changeProcessor($event)" interface="popover">';
    if (normalized.includes(patchedTag)) {
        return content;
    }
    const originalTag = '<ion-select [(ngModel)]="currentProcessorName" (ionChange)="changeProcessor($event)" interface="popover">';
    if (!normalized.includes(originalTag)) {
        throw new Error('Não foi possível localizar o seletor de tipo de notificação em notifications/pages/settings/settings.html.');
    }

    return normalized.replace(originalTag, patchedTag).replace(/\n/g, eol);
}

function patchNotificationSettingsSource(content) {
    const eol = content.includes('\r\n') ? '\r\n' : '\n';
    let normalized = content.replace(/\r\n/g, '\n');

    const patchedSignature = 'changeProcessor(nameOrEvent: string | CustomEvent<{ value?: string }>): void {';
    if (!normalized.includes(patchedSignature)) {
        const originalBlock = `    /**
     * The selected processor was changed.
     *
     * @param name Name of the selected processor.
     */
    changeProcessor(name: string): void {
        const processor = this.preferences?.processors.find((processor) => processor.name == name);`;
        const patchedBlock = `    /**
     * The selected processor was changed.
     *
     * @param nameOrEvent Name of the selected processor or Ionic select change event.
     */
    changeProcessor(nameOrEvent: string | CustomEvent<{ value?: string }>): void {
        const name = typeof nameOrEvent === 'string' ? nameOrEvent : nameOrEvent?.detail?.value;
        const processor = this.preferences?.processors.find((processor) => processor.name == name);`;
        if (!normalized.includes(originalBlock)) {
            throw new Error('Não foi possível localizar changeProcessor() em notifications/pages/settings/settings.ts.');
        }
        normalized = normalized.replace(originalBlock, patchedBlock);
    }

    const patchedEnableAll = 'await CoreUserPreferences.setPreferencesOnline([], !enable);';
    if (!normalized.includes(patchedEnableAll)) {
        const originalEnableAll = '            CoreUserPreferences.setPreferencesOnline([], !enable);';
        if (!normalized.includes(originalEnableAll)) {
            throw new Error('Não foi possível localizar setPreferencesOnline() em notifications/pages/settings/settings.ts.');
        }
        normalized = normalized.replace(originalEnableAll, `            ${patchedEnableAll}`);
    }

    return normalized.replace(/\n/g, eol);
}

function patchNotificationSettings(projectRoot = PROJECT_ROOT) {
    const htmlPath = path.join(projectRoot, 'src/addons/notifications/pages/settings/settings.html');
    const tsPath = path.join(projectRoot, 'src/addons/notifications/pages/settings/settings.ts');

    const prevHtml = readFile(htmlPath);
    const nextHtml = patchNotificationSettingsTemplateSource(prevHtml);
    if (nextHtml !== prevHtml) {
        writeFile(htmlPath, nextHtml);
        console.log('✔ notifications settings.html — seletor de tipo usa ngModelChange');
    } else {
        console.log('• notifications settings.html já usa ngModelChange no seletor de tipo');
    }

    const prevTs = readFile(tsPath);
    const nextTs = patchNotificationSettingsSource(prevTs);
    if (nextTs !== prevTs) {
        writeFile(tsPath, nextTs);
        console.log('✔ notifications settings.ts — changeProcessor defensivo e await em enableAll aplicados');
    } else {
        console.log('• notifications settings.ts já possui changeProcessor defensivo e await em enableAll');
    }

    return nextHtml !== prevHtml || nextTs !== prevTs;
}

/** Evita acessar outlet.component quando o IonRouterOutlet foi desativado antes de activateEvents. */
function patchTabsOutletActivation(projectRoot = PROJECT_ROOT) {
    const manifestPath = path.join(
        projectRoot,
        'src/MoodleIFRN/patches/tabs-outlet-activated-guard.manifest.json',
    );
    const result = applyVersionedPatch(manifestPath, projectRoot);
    if (result.applied) {
        console.log('✔ tabs-outlet.ts — guarda de ativação do outlet aplicada');
    } else {
        console.log('• tabs-outlet.ts já possui a guarda de ativação do outlet');
    }

    return !!result.applied;
}

/** Aplica o isolamento de sessão, quarentena visível e verificação durável SQLite (P0.4 + V5.6). */
function patchP04SessionQuarantine(projectRoot = PROJECT_ROOT) {
    const manifestPath = path.join(
        projectRoot,
        'src/MoodleIFRN/patches/p0.4-session-quarantine.manifest.json',
    );
    const result = applyVersionedPatch(manifestPath, projectRoot);
    if (result.applied) {
        console.log('✔ P0.4 — isolamento de sessão, quarentena visível e guarda SQLite PRAGMA aplicados');
    } else {
        console.log('• P0.4 — isolamento de sessão e quarentena visível já estavam aplicados');
    }

    return !!result.applied;
}

function main() {
    console.log('MoodleIFRN — reaplicando integrações...\n');
    console.log(`Projeto: ${PROJECT_ROOT}\n`);

    patchLoginModule();
    patchMobileAuthCallback();
    patchMainMenuNavigation();
    patchAngularAssets();
    patchGulpfile();
    patchPackageScripts();
    patchIndexEarlyHandoff();
    patchIndexLogoutTransition();
    patchCourseIndexRoute();
    patchCourseIndexDrawerStyle();
    const menuChanged = patchCourseMenu(PROJECT_ROOT);
    patchLoadingAnimation(PROJECT_ROOT);
    console.log(menuChanged ? '✔ Menu IFRN registrado no curso nativo' : '• Menu IFRN do curso já estava atualizado');
    patchNavigatorStoredParams(PROJECT_ROOT);
    patchNotificationSettings(PROJECT_ROOT);
    patchTabsOutletActivation(PROJECT_ROOT);
    patchP04SessionQuarantine(PROJECT_ROOT);

    console.log('\n✔ Patch concluído.');
    console.log('  Rotas: /login → marketplace-ifrn, /login/ifrn-login, /login/moodle-open-course');
    console.log('  Curso: nativo via CoreCourseHelper.getAndOpenCourse + tema moodle-course.scss');
    console.log('  Próximo passo: npm run build:mobilemoodle');
}

function patchCourseMenusOnly() {
    console.log('MoodleIFRN — reaplicando somente os menus do curso...\n');
    patchCourseIndexDrawerStyle();
    const menuChanged = patchCourseMenu(PROJECT_ROOT);
    console.log(menuChanged ? '✔ Menu IFRN registrado no curso nativo' : '• Menu IFRN do curso já estava atualizado');
}

function patchMobileAuthCallbackOnly() {
    console.log('MoodleIFRN — aplicando somente o callback OAuth móvel...\n');
    patchMobileAuthCallback();
}

function patchTabsOutletOnly() {
    console.log('MoodleIFRN — aplicando somente a guarda do TabsOutlet...\n');
    patchTabsOutletActivation(PROJECT_ROOT);
}

function patchNavigatorParamsOnly() {
    console.log('MoodleIFRN — aplicando somente a correção de storedParams do CoreNavigator e guarda em contents.ts...\n');
    patchNavigatorStoredParams(PROJECT_ROOT);
}

function patchNotificationSettingsOnly() {
    console.log('MoodleIFRN — aplicando somente a correção de preferências de notificação...\n');
    patchNotificationSettings(PROJECT_ROOT);
}

function patchP04SessionOnly() {
    console.log('MoodleIFRN — aplicando somente o patch P0.4 de isolamento e quarentena de sessão...\n');
    patchMobileAuthCallback();
    patchP04SessionQuarantine(PROJECT_ROOT);
}

if (require.main === module) {
    try {
        if (process.argv.includes('--mobile-auth-callback-only')) {
            patchMobileAuthCallbackOnly();
        } else if (process.argv.includes('--course-menus-only')) {
            patchCourseMenusOnly();
        } else if (process.argv.includes('--navigator-params-only')) {
            patchNavigatorParamsOnly();
        } else if (process.argv.includes('--notification-settings-only')) {
            patchNotificationSettingsOnly();
        } else if (process.argv.includes('--tabs-outlet-only')) {
            patchTabsOutletOnly();
        } else if (process.argv.includes('--p04-session-only')) {
            patchP04SessionOnly();
        } else {
            main();
        }
    } catch (error) {
        console.error(`\n✗ ${error.message}`);
        process.exit(1);
    }
}

module.exports = {
    patchNavigatorStoredParamsSource,
    patchCourseContentsGuardSource,
    patchNavigatorStoredParams,
    patchNotificationSettingsTemplateSource,
    patchNotificationSettingsSource,
    patchNotificationSettings,
};
