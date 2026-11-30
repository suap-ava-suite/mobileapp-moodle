// (C) Copyright 2015 Moodle Pty Ltd.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

const TIMEOUT_MESSAGE = 'O tempo limite da operação esgotou. Verifique sua conexão e tente novamente.';
const NETWORK_MESSAGE = 'Não foi possível conectar ao servidor. Verifique sua conexão com a internet e tente novamente.';
const ABORT_MESSAGE = 'A operação foi cancelada. Tente novamente.';
const NO_RECORDS_MESSAGE = 'Não foi possível localizar os dados locais necessários. Tente novamente.';
const EMPTY_RESPONSE_MESSAGE = 'O servidor não retornou uma resposta válida. Tente novamente.';
const INVALID_JSON_MESSAGE = 'A resposta recebida do servidor é inválida. Tente novamente.';
const STORAGE_FULL_MESSAGE = 'O armazenamento local do aplicativo está cheio. Libere espaço e tente novamente.';

/**
 * Lê com segurança um campo textual (`name` ou `message`) de um objeto de erro desconhecido.
 *
 * @param error Valor capturado no bloco catch.
 * @param field Nome do campo a consultar.
 * @returns Texto aparado ou string vazia.
 */
function readErrorField(error: unknown, field: 'name' | 'message'): string {
    if (typeof error !== 'object' || error === null || !(field in error)) {
        return '';
    }
    const value = (error as Record<string, unknown>)[field];

    return typeof value === 'string' ? value.trim() : '';
}

/**
 * Converte erros técnicos em inglês (RxJS, Fetch, WebView, Cordova e banco local)
 * em mensagens claras em português sem alterar mensagens institucionais já traduzidas.
 *
 * @param error Erro capturado ou texto recebido na fronteira da interface.
 * @param fallback Mensagem padrão em português quando não houver detalhe útil.
 * @returns Mensagem segura em português para exibição ao estudante.
 */
export function formatIfrnErrorMessage(error: unknown, fallback: string): string {
    const name = readErrorField(error, 'name');
    const message = typeof error === 'string' ? error.trim() : readErrorField(error, 'message');

    if (
        name === 'TimeoutError'
        || /^timeout has occurred\.?$/i.test(message)
        || /^(request|connection|network)?\s*timed?\s*out\.?$/i.test(message)
        || /\bETIMEDOUT\b/i.test(message)
    ) {
        return TIMEOUT_MESSAGE;
    }

    if (
        name === 'AbortError'
        || /^(the user aborted a request|the operation was aborted|signal is aborted without reason)\.?$/i.test(message)
    ) {
        return ABORT_MESSAGE;
    }

    if (
        /^(failed to fetch|load failed|network\s*error|network request failed)\.?$/i.test(message)
        || /^networkerror when attempting to fetch resource\.?$/i.test(message)
        || /\bnet::err_[a-z0-9_]+\b/i.test(message)
        || /^http failure response for .+: 0 unknown error$/i.test(message)
    ) {
        return NETWORK_MESSAGE;
    }

    if (/^no records found\.?$/i.test(message)) {
        return NO_RECORDS_MESSAGE;
    }

    if (name === 'EmptyError' || /^no elements in sequence\.?$/i.test(message)) {
        return EMPTY_RESPONSE_MESSAGE;
    }

    if (
        /^(unexpected token|unexpected end of json|json parse error)/i.test(message)
        || /is not valid json/i.test(message)
    ) {
        return INVALID_JSON_MESSAGE;
    }

    if (name === 'QuotaExceededError' || /quota\s*exceeded/i.test(message)) {
        return STORAGE_FULL_MESSAGE;
    }

    if (/^http failure (?:response|during parsing) for /i.test(message)) {
        return fallback;
    }

    return message || fallback;
}
