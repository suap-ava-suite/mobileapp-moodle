const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

const courseDir = path.resolve(__dirname, '../moodle-course');

test('fluxo de prova (mod_quiz) aplica tokens azuis DSGOV nas páginas, modais e alertas', () => {
    const scss = fs.readFileSync(path.join(courseDir, 'moodle-course.scss'), 'utf8').replace(/\r\n/g, '\n');
    const css = require('sass').compile(path.join(courseDir, 'moodle-course.scss')).css;

    const start = scss.indexOf('/* =========================================================\n * Questionário / Prova (mod_quiz)');
    const end = scss.indexOf('@media (max-width: 767px)', start);
    assert.ok(start !== -1 && end > start, 'seção de estilos da prova (mod_quiz) encontrada');

    const section = scss.slice(start, end);

    // Páginas da prova e modais/alertas fora de page-core-mainmenu devem herdar tokens DSGOV.
    for (const selector of [
        'page-addon-mod-quiz-index',
        'page-addon-mod-quiz-player',
        'page-addon-mod-quiz-review',
        'addon-mod-quiz-navigation-modal',
        'page-addon-mod-quiz-preflight-modal',
        'ion-modal:has(addon-mod-quiz-navigation-modal)',
        'ion-modal:has(page-addon-mod-quiz-preflight-modal)',
        'html.ifrn-course-context ion-alert',
    ]) {
        assert.ok(section.includes(selector), `seletor obrigatório presente: ${selector}`);
        assert.ok(css.includes(selector), `seletor compilado no CSS final: ${selector}`);
    }

    assert.match(section, /--ifrn-quiz-primary:\s*var\(--ifrn-primary,\s*#1351b4\)/i);
    assert.match(section, /--ifrn-quiz-dark:\s*var\(--ifrn-active,\s*#0c326f\)/i);
    assert.match(section, /--ifrn-quiz-soft:\s*var\(--ifrn-selected,\s*#eaeff8\)/i);
    assert.match(section, /--ifrn-quiz-border:\s*var\(--ifrn-border-blue,\s*#c5d6f5\)/i);
    assert.match(section, /--ion-color-primary:\s*var\(--ifrn-quiz-primary\)/);
    assert.match(section, /--core-question-saved-color-bg:\s*var\(--ifrn-quiz-soft\)/);
    assert.doesNotMatch(section, /#f98012|#0c8d93|#075e63|#d8f4f1/i);
});

test('controles da prova (botões, cartões de questão, cronômetro, rádio/checkbox e navegação) usam paleta DSGOV sem quebrar alertas críticos', () => {
    const scss = fs.readFileSync(path.join(courseDir, 'moodle-course.scss'), 'utf8').replace(/\r\n/g, '\n');

    const start = scss.indexOf('/* =========================================================\n * Questionário / Prova (mod_quiz)');
    const end = scss.indexOf('@media (max-width: 767px)', start);
    const section = scss.slice(start, end);

    assert.match(section, /ion-button\.button-solid:not\(\.ion-color\)[\s\S]*?--background:\s*var\(--ifrn-quiz-primary\)/);
    assert.match(section, /ion-button\.button-outline:not\(\.ion-color\)[\s\S]*?--border-color:\s*var\(--ifrn-quiz-primary\)[\s\S]*?--color:\s*var\(--ifrn-quiz-primary\)/);
    assert.match(section, /page-addon-mod-quiz-player core-timer:not\(\[class\*="core-timer-timeleft-"\]\)/);
    assert.match(section, /addon-mod-quiz-question-card ion-item-divider[\s\S]*?--background:\s*var\(--ifrn-quiz-soft\)/);
    assert.match(section, /ion-radio:not\(\.ion-color\)[\s\S]*?--color-checked:\s*var\(--ifrn-quiz-primary\)/);
    assert.match(section, /ion-checkbox:not\(\.ion-color\)[\s\S]*?--checkbox-background-checked:\s*var\(--ifrn-quiz-primary\)/);
    assert.match(section, /addon-mod-quiz-navigation-modal ion-list[\s\S]*?display:\s*grid;[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
    assert.match(section, /addon-mod-quiz-navigation-modal ion-item\.core-question-answersaved[\s\S]*?border:\s*1\.5px solid var\(--ifrn-quiz-primary\)/);
    assert.match(section, /addon-mod-quiz-navigation-modal ion-item\[aria-current="page"\][\s\S]*?border:\s*2px solid var\(--ifrn-quiz-primary\)/);
    assert.match(section, /page-addon-mod-quiz-player:has\(\.core-loading-container\)\s*\{[\s\S]*?> ion-header ion-buttons\[slot="end"\]\s*\{[\s\S]*?display:\s*none !important;/);
    assert.match(scss, /body\.color_mode_high_contrast page-addon-mod-quiz-player/);
    assert.match(scss, /body\.color_mode_colorblind page-addon-mod-quiz-player/);
});

test('botões de navegação da prova sobem para logo abaixo da questão e Main Menu reserva safe-area inferior do Android', () => {
    const courseScss = fs.readFileSync(path.join(courseDir, 'moodle-course.scss'), 'utf8');
    const shellScssPath = path.resolve(__dirname, '../navigation/navigation-shell.scss');
    const shellScss = fs.readFileSync(shellScssPath, 'utf8');
    const shellCss = require('sass').compile(shellScssPath).css;

    assert.match(
        courseScss,
        /page-addon-mod-quiz-player core-loading\.has-spacer ion-row\.spacer-top\s*\{[\s\S]*?flex-grow:\s*0;[\s\S]*?align-content:\s*flex-start;/,
    );
    assert.match(
        shellScss,
        /html\.ifrn-shell ion-app > ion-router-outlet > page-core-mainmenu > ion-tabs\.placement-bottom\s*\{[\s\S]*?bottom:\s*var\(--ion-safe-area-bottom,\s*0px\);[\s\S]*?height:\s*calc\(100% - var\(--ion-safe-area-bottom,\s*0px\)\);/,
    );
    assert.match(shellCss, /page-core-mainmenu > ion-tabs\.placement-bottom/);
    assert.match(shellCss, /--ion-safe-area-bottom:\s*0px/);
});

test('tentativa ativa da prova (incluindo Carregando) oculta Voltar (←), mantém botão do mapa DSGOV e bloqueia Voltar físico do Android', () => {
    const courseScss = fs.readFileSync(path.join(courseDir, 'moodle-course.scss'), 'utf8');
    const courseCss = require('sass').compile(path.join(courseDir, 'moodle-course.scss')).css;

    assert.match(
        courseScss,
        /page-addon-mod-quiz-player:has\(form\[name="addon-mod_quiz-player-form"\]\),\s*page-addon-mod-quiz-player:has\(\.core-loading-container\),\s*page-addon-mod-quiz-player:has\(ion-card\.addon-mod_quiz-table\):has\(\[collapsible-footer\] ion-button:not\(\[core-link\]\)\)\s*\{[\s\S]*?> ion-header ion-buttons\[slot="start"\]\s*\{[\s\S]*?display:\s*none !important;/,
    );
    assert.match(
        courseScss,
        /page-addon-mod-quiz-player > ion-header ion-buttons\[slot="end"\] ion-button:has\(ion-icon\[name="fas-list-ul"\]\)\s*\{[\s\S]*?--background:\s*var\(--ifrn-quiz-soft\)[\s\S]*?--color:\s*var\(--ifrn-quiz-primary\)/,
    );
    assert.match(courseCss, /form\[name=["']?addon-mod_quiz-player-form["']?\]/);
    assert.match(courseCss, /\.core-loading-container/);
    assert.match(courseCss, /ion-icon\[name=["']?fas-list-ul["']?\]/);

    const queueContext = { exports: {} };
    vm.runInNewContext(ts.transpileModule(
        fs.readFileSync(path.resolve(__dirname, '../navigation/native-course-login-queue.ts'), 'utf8'),
        { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText, queueContext);

    const runBackWithHtml = html => {
        const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`);
        const mocks = {
            '@angular/core': { Injectable: () => c => c, inject: () => ({}) },
            '@static/logger': { CoreLogger: { getInstance: () => ({}) } },
            '@/core/constants': { BackButtonPriority: { CORE_TABS: 40 } },
        };
        const context = {
            exports: {},
            require: id => (id === '../navigation/native-course-login-queue' ? queueContext.exports : mocks[id] || {}),
            console,
            document: dom.window.document,
        };
        vm.runInNewContext(ts.transpileModule(
            fs.readFileSync(path.resolve(__dirname, '../services_mobile/moodle-site.service.ts'), 'utf8'),
            { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
        ).outputText, context);
        const service = new context.exports.MoodleSiteService();
        service.cancelCourseOpeningForPanelExit = () => false;
        service.returnToPainelOnCourseExit = () => false;
        let handler;
        service.onIfrnCourseBackButton({ detail: { register: (priority, cb) => {
            assert.equal(priority, 39);
            handler = cb;
        } } });
        let delegated = 0;
        handler(() => { delegated++; });

        return delegated;
    };

    // 1) Questões ativas: bloqueia Voltar físico (não delega).
    assert.equal(
        runBackWithHtml('<page-addon-mod-quiz-player><form name="addon-mod_quiz-player-form"></form></page-addon-mod-quiz-player>'),
        0,
        'questão ativa deve bloquear o botão Voltar físico',
    );
    // 1b) Transição Carregando entre questões: mantém Voltar físico bloqueado.
    assert.equal(
        runBackWithHtml('<page-addon-mod-quiz-player><div class="core-loading-container">Carregando</div></page-addon-mod-quiz-player>'),
        0,
        'transição Carregando entre questões deve manter o botão Voltar físico bloqueado',
    );
    // 2) Resumo pendente de envio: bloqueia Voltar físico.
    assert.equal(
        runBackWithHtml('<page-addon-mod-quiz-player><ion-card class="addon-mod_quiz-table"></ion-card><div collapsible-footer><ion-button>Enviar</ion-button></div></page-addon-mod-quiz-player>'),
        0,
        'resumo com envio disponível deve bloquear o botão Voltar físico',
    );
    // 3) Resumo bloqueado (apenas Abrir no navegador com core-link): libera Voltar para não travar o aluno.
    assert.equal(
        runBackWithHtml('<page-addon-mod-quiz-player><ion-card class="addon-mod_quiz-table"></ion-card><div collapsible-footer><ion-button core-link>Abrir</ion-button></div></page-addon-mod-quiz-player>'),
        1,
        'resumo sem envio no app deve manter o Voltar liberado',
    );
    // 4) Antes de iniciar ou em erro/aborte: libera Voltar.
    assert.equal(
        runBackWithHtml('<page-addon-mod-quiz-player><ion-card><ion-item>Erro</ion-item></ion-card></page-addon-mod-quiz-player>'),
        1,
        'tela pré-início ou de erro deve manter o Voltar liberado',
    );
    // 5) Player oculto após ir para revisão: libera Voltar.
    assert.equal(
        runBackWithHtml('<page-addon-mod-quiz-player class="ion-page-hidden"><form name="addon-mod_quiz-player-form"></form></page-addon-mod-quiz-player><page-addon-mod-quiz-review></page-addon-mod-quiz-review>'),
        1,
        'revisão com player oculto deve manter o Voltar liberado',
    );
});

test('gestos horizontais na prova: swipe para esquerda abre o mapa e swipe para direita fecha, sem falsos disparos', () => {
    const swipeContext = { exports: {} };
    vm.runInNewContext(ts.transpileModule(
        fs.readFileSync(path.resolve(__dirname, '../navigation/quiz-navigation-swipe.ts'), 'utf8'),
        { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText, swipeContext);
    const { installQuizNavigationSwipe } = swipeContext.exports;

    const createTouchEvent = (type, x, y, count = 1) => {
        const list = Array.from({ length: count }, () => ({ clientX: x, clientY: y }));
        const ev = new dom.window.Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, 'touches', { value: type === 'touchend' ? [] : list });
        Object.defineProperty(ev, 'changedTouches', { value: list });

        return ev;
    };

    const swipe = (target, x1, y1, x2, y2, touchCount = 1) => {
        target.dispatchEvent(createTouchEvent('touchstart', x1, y1, touchCount));
        target.dispatchEvent(createTouchEvent('touchmove', (x1 + x2) / 2, (y1 + y2) / 2, touchCount));
        target.dispatchEvent(createTouchEvent('touchend', x2, y2, 1));
    };

    const dom = new JSDOM(`<!doctype html><html><body>
        <page-addon-mod-quiz-player>
            <ion-header><ion-toolbar>
                <ion-buttons slot="end">
                    <ion-button id="open-map"><ion-icon name="fas-list-ul"></ion-icon></ion-button>
                </ion-buttons>
            </ion-toolbar></ion-header>
            <form name="addon-mod_quiz-player-form">
                <div class="question-body">Enunciado da questão</div>
                <textarea id="essay-input"></textarea>
                <div class="draghome" draggable="true">Arrastar</div>
            </form>
        </page-addon-mod-quiz-player>
    </body></html>`);

    const doc = dom.window.document;
    let openedCount = 0;
    doc.getElementById('open-map').addEventListener('click', () => { openedCount++; });
    const cleanup = installQuizNavigationSwipe(doc);

    const questionBody = doc.querySelector('.question-body');
    // 1) Swipe para a esquerda abre o mapa de questões.
    swipe(questionBody, 300, 220, 180, 230);
    assert.equal(openedCount, 1, 'swipe horizontal para a esquerda deve abrir o mapa');

    // 2) Swipe para a direita na questão não abre o mapa.
    swipe(questionBody, 120, 220, 260, 225);
    assert.equal(openedCount, 1, 'swipe para a direita não deve abrir o mapa');

    // 3) Rolagem vertical, arraste curto, multi-toque, textarea e drag-and-drop não abrem o mapa.
    swipe(questionBody, 300, 100, 220, 260);
    swipe(questionBody, 300, 200, 270, 202);
    swipe(questionBody, 300, 200, 150, 200, 2);
    swipe(doc.getElementById('essay-input'), 300, 200, 150, 200);
    swipe(doc.querySelector('.draghome'), 300, 200, 150, 200);
    assert.equal(openedCount, 1, 'gestos excluídos não devem acionar o mapa');

    // 4) Durante Carregando não abre o mapa.
    const loading = doc.createElement('div');
    loading.className = 'core-loading-container';
    doc.querySelector('page-addon-mod-quiz-player').appendChild(loading);
    swipe(questionBody, 300, 220, 180, 225);
    assert.equal(openedCount, 1, 'não deve abrir mapa enquanto Carregando estiver visível');
    loading.remove();

    // 5) Com o mapa aberto, swipe para a direita fecha o modal e swipe para a esquerda não fecha.
    const modal = doc.createElement('ion-modal');
    modal.className = 'show-modal';
    modal.innerHTML = `
        <addon-mod-quiz-navigation-modal>
            <ion-header><ion-toolbar><ion-buttons slot="end">
                <ion-button id="close-map"><ion-icon name="fas-xmark"></ion-icon></ion-button>
            </ion-buttons></ion-toolbar></ion-header>
            <ion-content><div class="map-grid">Questão 1</div></ion-content>
        </addon-mod-quiz-navigation-modal>
    `;
    doc.body.appendChild(modal);
    let closedCount = 0;
    doc.getElementById('close-map').addEventListener('click', () => { closedCount++; });
    const mapGrid = modal.querySelector('.map-grid');

    swipe(mapGrid, 280, 200, 120, 205);
    assert.equal(closedCount, 0, 'swipe para a esquerda no mapa aberto não deve fechar');

    swipe(mapGrid, 120, 200, 260, 205);
    assert.equal(closedCount, 1, 'swipe para a direita no mapa aberto deve fechar');

    // 6) Cleanup remove todos os listeners.
    cleanup();
    modal.remove();
    swipe(questionBody, 300, 220, 180, 225);
    assert.equal(openedCount, 1, 'após cleanup o gesto não deve mais disparar');
});
