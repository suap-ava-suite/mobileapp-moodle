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

/** Telas principais antigas; cursos e páginas internas não fazem parte deste bloqueio. */
export function isNativeMoodleLanding(url: string): boolean {
    const path = url.split(/[?#]/)[0].replace(/\/+$/, '');
    const parts = path.split('/').filter(Boolean).map((part) => part.split(';')[0]);

    if (parts[0] !== 'main') {
        return false;
    }

    if (parts.length <= 2) {
        return true;
    }

    return (
        (parts[1] === 'home' && ['dashboard', 'sitehome', 'courses', 'mycourses'].includes(parts[2]))
        || (parts[1] === 'courses' && ['list', 'mycourses'].includes(parts[2]))
    );
}

/**
 * Identifica apenas as rotas do gerenciador de downloads de cursos Moodle.
 *
 * @param url URL da rota.
 * @returns Se a rota pertence ao gerenciador de downloads.
 */
export function isCourseStorageManagerRoute(url: string): boolean {
    const path = url.split(/[?#]/)[0].replace(/\/+$/, '');
    const parts = path.split('/').filter(Boolean).map((part) => part.split(';')[0]);
    const last = parts[parts.length - 1];

    return last === 'storage' || (parts[parts.length - 2] === 'storage' && /^\d+$/.test(last ?? ''));
}

/**
 * Redireciona `/main/<aba>/search` para `/main/<aba>/messages/search` quando a navegação
 * partiu da tela nativa de Mensagens ou Contatos aberta dentro de outra aba (ex.: a partir de um curso).
 *
 * @param currentUrl URL ativa antes da navegação.
 * @param targetUrl URL de destino solicitada.
 * @returns URL corrigida ou `null` quando a navegação não vem de Mensagens.
 */
export function resolveMessagesSearchRedirect(currentUrl: string, targetUrl: string): string | null {
    const cleanCurrent = (currentUrl || '').split(/[?#]/)[0].replace(/\/+$/, '');
    const cleanTarget = (targetUrl || '').split(/[?#]/)[0].replace(/\/+$/, '');
    const currentMatch = cleanCurrent.match(/^\/main\/([^/;]+)\/messages\/(?:group-conversations|contacts)(?:\/|$)/);
    if (!currentMatch) {
        return null;
    }

    const tab = currentMatch[1];
    if (!tab || tab === 'messages') {
        return null;
    }

    if (cleanTarget === `/main/${tab}/search`) {
        return `/main/${tab}/messages/search`;
    }

    return null;
}

/**
 * Resolve o destino nativo dentro de Mensagens quando os botões Contatos ou Configurações
 * disparam rotas relativas à aba atual (`/main/<aba>/contacts` ou `/main/<aba>/message-settings`)
 * a partir de Mensagens aberto dentro de outra aba (ex.: a partir de um curso).
 *
 * @param currentUrl URL ativa antes da navegação com erro.
 * @param failedUrl URL que falhou no roteamento.
 * @returns URL corrigida dentro de `/main/<aba>/messages/...` ou `null`.
 */
export function resolveMessagesTabRelativeFallback(currentUrl: string, failedUrl: string): string | null {
    const cleanCurrent = (currentUrl || '').split(/[?#]/)[0].replace(/\/+$/, '');
    const cleanFailed = (failedUrl || '').split(/[?#]/)[0].replace(/\/+$/, '');
    const currentMatch = cleanCurrent.match(/^\/main\/([^/;]+)\/messages\/(?:group-conversations|contacts)(?:\/|$)/);
    if (!currentMatch) {
        return null;
    }

    const tab = currentMatch[1];
    if (!tab || tab === 'messages') {
        return null;
    }

    if (cleanFailed === `/main/${tab}/contacts`) {
        return `/main/${tab}/messages/contacts`;
    }

    if (cleanFailed === `/main/${tab}/message-settings`) {
        return `/main/${tab}/messages/message-settings`;
    }

    return null;
}

/** In-memory routing hint only. Does not authenticate or restore a site. */
export const openEntry = { active: false, courseId: 0 };
