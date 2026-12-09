const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '../../..');

function loadTypeScript(relative, modules, globals = {}) {
    const source = fs.readFileSync(path.join(root, relative), 'utf8');
    const output = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const context = {
        exports: {},
        require: id => modules[id] || {},
        ...globals,
    };

    vm.runInNewContext(output, context, { filename: relative });

    return context.exports;
}

class FakeElement {
    constructor(id = '') {
        this.id = id;
        this.attributes = {};
        this.children = [];
        this.listeners = new Map();
        this.textContentWrites = 0;
        this.innerHTMLWrites = [];
        this._textContent = '';
        this._innerHTML = '';
    }

    set textContent(value) {
        this.textContentWrites++;
        this._textContent = String(value);
    }

    get textContent() {
        return this._textContent;
    }

    set innerHTML(value) {
        this.innerHTMLWrites.push(String(value));
        this._innerHTML = String(value);
        this.children = [];
    }

    get innerHTML() {
        return this._innerHTML;
    }

    appendChild(child) {
        this.children.push(child);

        return child;
    }

    setAttribute(name, value) {
        this.attributes[name] = String(value);
    }

    addEventListener(name, callback) {
        const listeners = this.listeners.get(name) || [];
        listeners.push(callback);
        this.listeners.set(name, listeners);
    }

    click() {
        for (const callback of this.listeners.get('click') || []) {
            callback();
        }
    }
}

function createStatusHarness({ templateAvailable = true } = {}) {
    const MM = {};
    const fields = Object.fromEntries(
        ['status-code', 'status-title', 'status-message', 'status-actions'].map(id => [id, new FakeElement(id)]),
    );
    const createdElements = [];
    let retryCount = 0;
    const App = {
        title: new FakeElement('app-title'),
        subtitle: new FakeElement('app-subtitle'),
        content: new FakeElement('app-content'),
        cloneTemplate: () => templateAvailable ? { template: 'error-page' } : null,
        escapeHtml(value) {
            return String(value)
                .replaceAll('&', '&amp;')
                .replaceAll('<', '&lt;')
                .replaceAll('>', '&gt;')
                .replaceAll('"', '&quot;')
                .replaceAll("'", '&#39;');
        },
        loadRoute() {
            retryCount++;
        },
    };
    const document = {
        getElementById(id) {
            return fields[id] || null;
        },
        createElement(tag) {
            createdElements.push(tag);

            return new FakeElement();
        },
    };
    const window = {
        location: { origin: 'https://example.test', replace() {} },
        setTimeout,
        clearTimeout,
    };
    const modules = { './namespace': { MM, App } };

    loadTypeScript('src/MoodleIFRN/mobilemoodle/core_mobile/api-errors.ts', modules);
    loadTypeScript('src/MoodleIFRN/mobilemoodle/core_mobile/app-status.ts', modules, { document, window });

    return {
        MM,
        App,
        fields,
        createdElements,
        get retryCount() { return retryCount; },
        document,
        window,
        modules,
    };
}

function loadApiHttp(harness, fetchImpl) {
    harness.MM.getToken = () => 'synthetic-token';
    loadTypeScript('src/MoodleIFRN/mobilemoodle/core_mobile/api-http.ts', harness.modules, {
        window: harness.window,
        fetch: fetchImpl,
        AbortController,
        Error,
    });
}

test('rota legada sem sessão informa que é preciso entrar novamente e oferece login', async () => {
    const harness = createStatusHarness();
    let loginCalls = 0;
    harness.MM.hasPainelSession = () => false;
    harness.App.logout = () => { loginCalls++; };
    const modules = {
        ...harness.modules,
        './oauth-profile': { hasOAuthProfileMode: () => false, readOAuthProfile: () => null },
        './suap-timing': { reportSuapDuration() {} },
    };

    loadTypeScript('src/MoodleIFRN/mobilemoodle/core_mobile/app-router.ts', modules, {
        document: { getElementById: () => ({}) },
        window: { location: { hash: '#/painel' } },
        performance: { now: () => 0 },
        console: { warn() {} },
    });

    await harness.App.loadRoute(false);

    assert.equal(harness.fields['status-code'].textContent, '401');
    assert.equal(harness.fields['status-title'].textContent, 'Acesso não autorizado');
    assert.equal(harness.fields['status-message'].textContent, 'Sessão expirada. Entre novamente.');
    const actions = harness.fields['status-actions'].children;
    assert.deepEqual(actions.map(button => button.textContent), ['Ir para o login']);
    assert.equal(loginCalls, 0);
    actions[0].click();
    assert.equal(loginCalls, 1);
});

test('status conhecido mantém orientação local e texto fixo para 5xx conhecidos', () => {
    const harness = createStatusHarness();
    const error = new harness.MM.ApiError(503, 'detail interno sintético');

    harness.App.showStatusError(error);

    assert.equal(harness.fields['status-title'].textContent, 'Serviço em manutenção');
    assert.equal(
        harness.fields['status-message'].textContent,
        'O serviço está em manutenção ou sobrecarregado. Tente novamente em breve.',
    );
    assert.notEqual(harness.fields['status-message'].textContent, 'detail interno sintético');
    assert.equal(harness.fields['status-actions'].children[0].textContent, 'Tentar novamente');
});

test('resposta HTTP 422 sem contrato reconhecido descarta detail e mostra mensagem genérica', async () => {
    const harness = createStatusHarness();
    loadApiHttp(harness, async () => ({
        status: 422,
        statusText: 'Unprocessable Entity',
        ok: false,
        json: async () => ({ detail: 'SQL column secret_x missing' }),
    }));

    await assert.rejects(harness.MM.request('/synthetic'), error => {
        assert.equal(error.status, 422);
        assert.equal(error.message, 'Não foi possível carregar os dados do painel. Tente novamente.');
        harness.App.showStatusError(error);

        return true;
    });

    assert.equal(harness.App.title.textContent, 'Algo deu errado');
    assert.equal(harness.fields['status-title'].textContent, 'Algo deu errado');
    assert.equal(harness.fields['status-message'].textContent, 'Não foi possível carregar os dados do painel. Tente novamente.');
    assert.doesNotMatch(harness.fields['status-message'].textContent, /SQL column|secret_x/);
    assert.equal(harness.fields['status-actions'].children.some(button => button.textContent === 'Tentar novamente'), false);
});

test('erro inesperado com detalhe interno curto mostra título e texto genéricos', () => {
    const harness = createStatusHarness();
    const error = Object.assign(new Error('DB lock'), {
        status: 422,
        title: 'DB lock',
        retryable: true,
    });

    harness.App.showStatusError(error);

    assert.equal(harness.App.title.textContent, 'Algo deu errado');
    assert.equal(harness.fields['status-title'].textContent, 'Algo deu errado');
    assert.equal(harness.fields['status-message'].textContent, 'Não foi possível carregar os dados do painel. Tente novamente.');
    assert.doesNotMatch(harness.fields['status-message'].textContent, /DB lock/);
    assert.equal(harness.fields['status-actions'].children.some(button => button.textContent === 'Tentar novamente'), false);
});

test('5xx sem mensagem específica usa erro de servidor genérico e continua recuperável', () => {
    const harness = createStatusHarness();
    const error = new harness.MM.ApiError(599, 'backend exception 7');

    harness.App.showStatusError(error);

    assert.equal(harness.fields['status-title'].textContent, 'Erro no servidor');
    assert.equal(
        harness.fields['status-message'].textContent,
        'Não foi possível carregar os dados do painel porque o servidor encontrou um erro. Tente novamente em instantes.',
    );
    assert.doesNotMatch(harness.fields['status-message'].textContent, /backend exception/);
    assert.equal(harness.fields['status-actions'].children[0].textContent, 'Tentar novamente');
});

test('mensagem da tela usa textContent e não transforma dados do erro em elementos HTML', () => {
    const harness = createStatusHarness();
    const error = new harness.MM.ApiError(422, '<img src=x onerror=alert(1)>');
    error.title = '<svg onload=alert(1)>';
    error.message = '<img src=x onerror=alert(1)>';

    harness.App.showStatusError(error);

    assert.equal(harness.fields['status-title'].textContent, 'Algo deu errado');
    assert.equal(harness.fields['status-message'].textContent, 'Não foi possível carregar os dados do painel. Tente novamente.');
    assert.equal(harness.fields['status-title'].innerHTMLWrites.length, 0);
    assert.equal(harness.fields['status-message'].innerHTMLWrites.length, 0);
    assert.deepEqual(harness.createdElements, ['ion-button']);
    assert.equal(harness.App.content.children.length, 1);
});

test('falha de rede simulada mostra orientação local e botão Tentar novamente', async () => {
    const harness = createStatusHarness();
    const networkFailure = new Error('Failed to fetch');
    networkFailure.name = 'TypeError';

    loadApiHttp(harness, async () => { throw networkFailure; });

    await assert.rejects(harness.MM.request('/synthetic'), error => {
        assert.equal(error.status, 0);
        assert.equal(error.title, 'Falha de conexão');
        assert.equal(error.message, 'Falha de rede. Confira a conexão e tente novamente.');
        assert.equal(error.retryable, true);
        harness.App.showStatusError(error);

        return true;
    });

    assert.equal(harness.fields['status-title'].textContent, 'Falha de conexão');
    assert.equal(harness.fields['status-message'].textContent, 'Falha de rede. Confira a conexão e tente novamente.');
    const retry = harness.fields['status-actions'].children.find(button => button.textContent === 'Tentar novamente');
    assert.ok(retry);
    retry.click();
    assert.equal(harness.retryCount, 1);
});

test('fallback mantém escape de HTML também no título e no texto', () => {
    const harness = createStatusHarness({ templateAvailable: false });
    const error = new harness.MM.ApiError(422, '<script>segredo</script>');

    harness.App.showStatusError(error);

    assert.match(harness.App.content.innerHTML, /<h3>Algo deu errado<\/h3>/);
    assert.match(harness.App.content.innerHTML, /<p>Não foi possível carregar os dados do painel\. Tente novamente\.<\/p>/);
    assert.doesNotMatch(harness.App.content.innerHTML, /<script>|segredo/);
});
