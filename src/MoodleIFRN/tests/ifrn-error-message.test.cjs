const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '../../..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

function loadTs(relative) {
    const js = ts.transpileModule(read(relative), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const context = { exports: {}, require: () => ({}) };
    vm.runInNewContext(js, context, { filename: relative });

    return context.exports;
}

const { formatIfrnErrorMessage } = loadTs('src/MoodleIFRN/services_mobile/ifrn-error-message.ts');

test('traduz TimeoutError e "Timeout has occurred" do RxJS para português', () => {
    const rxjsTimeout = Object.assign(new Error('Timeout has occurred'), { name: 'TimeoutError' });
    assert.equal(
        formatIfrnErrorMessage(rxjsTimeout, 'Fallback'),
        'O tempo limite da operação esgotou. Verifique sua conexão e tente novamente.',
    );
    assert.equal(
        formatIfrnErrorMessage(new Error('Timeout has occurred'), 'Fallback'),
        'O tempo limite da operação esgotou. Verifique sua conexão e tente novamente.',
    );
    assert.equal(
        formatIfrnErrorMessage('Request timed out', 'Fallback'),
        'O tempo limite da operação esgotou. Verifique sua conexão e tente novamente.',
    );
});

test('traduz falhas técnicas de rede, cancelamento, JSON, banco local e cota em inglês para português', () => {
    assert.match(formatIfrnErrorMessage(new Error('Failed to fetch'), 'Fallback'), /conectar ao servidor/i);
    assert.match(formatIfrnErrorMessage(new Error('Load failed'), 'Fallback'), /conectar ao servidor/i);
    assert.match(formatIfrnErrorMessage(new Error('net::ERR_INTERNET_DISCONNECTED'), 'Fallback'), /conectar ao servidor/i);
    assert.match(
        formatIfrnErrorMessage(new Error('Http failure response for https://ava.ifrn.edu.br/api: 0 Unknown Error'), 'Fallback'),
        /conectar ao servidor/i,
    );
    assert.match(
        formatIfrnErrorMessage(Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' }), 'Fallback'),
        /operação foi cancelada/i,
    );
    assert.match(formatIfrnErrorMessage(new Error('No records found'), 'Fallback'), /dados locais necessários/i);
    assert.match(formatIfrnErrorMessage(new Error('no elements in sequence'), 'Fallback'), /resposta válida/i);
    assert.match(formatIfrnErrorMessage(new Error('Unexpected token < in JSON at position 0'), 'Fallback'), /inválida/i);
    assert.match(
        formatIfrnErrorMessage(Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' }), 'Fallback'),
        /armazenamento local/i,
    );
    assert.equal(
        formatIfrnErrorMessage(new Error('Http failure response for https://ava.ifrn.edu.br/api: 500 Internal Server Error'), 'Erro padrão.'),
        'Erro padrão.',
    );
});

test('preserva mensagens institucionais já em português e usa fallback quando vazio', () => {
    const ptMessage = 'Autenticação do Painel AVA cancelada.';
    assert.equal(formatIfrnErrorMessage(new Error(ptMessage), 'Fallback'), ptMessage);
    assert.equal(formatIfrnErrorMessage(null, 'Não foi possível entrar.'), 'Não foi possível entrar.');
    assert.equal(formatIfrnErrorMessage(new Error('   '), 'Não foi possível entrar.'), 'Não foi possível entrar.');
});

test('painel-ava.service.ts e auth.service.ts não usam timeout RxJS sem mensagem em português', () => {
    const painelAva = read('src/MoodleIFRN/services_mobile/painel-ava.service.ts');
    const authService = read('src/MoodleIFRN/services_mobile/auth.service.ts');

    assert.doesNotMatch(painelAva, /timeout\(\s*\d+\s*\)/, 'painel-ava.service.ts não deve lançar TimeoutError padrão em inglês');
    assert.match(painelAva, /O tempo limite da autenticação esgotou/);
    assert.doesNotMatch(authService, /timeout\(\s*REQUEST_TIMEOUT_MS\s*\)/, 'auth.service.ts não deve lançar TimeoutError padrão em inglês');
    assert.match(authService, /O SUAP demorou para responder/);
});
