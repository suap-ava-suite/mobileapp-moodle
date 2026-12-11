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

/**
 * Classificação de eventos `loaderror` do InAppBrowser (Android WebView e iOS WKWebView).
 *
 * No iOS (`CDVWKInAppBrowser.m`), `didFailProvisionalNavigation` e `didFailNavigation`
 * emitem `loaderror` com `{ type, url, code, message }` mesmo para cancelamentos legítimos
 * de navegação durante `beforeload` (`WKNavigationActionPolicyCancel` -> código `102`) ou
 * redirecionamentos OAuth que substituem uma navegação em andamento (código `-999`).
 *
 * No Android (`InAppBrowser.java`), `WebViewClient.onReceivedError` não emite esses códigos
 * para `beforeload` e todas as falhas recebidas continuam sendo tratadas como erro real.
 *
 * Falhas reais de rede, DNS, timeout, TLS/SSL, ATS ou servidor nunca são ignoradas.
 */

export interface InAppBrowserLoadErrorEvent {
    url?: string;
    code?: number | string | null;
    message?: string | null;
}

export type InAppBrowserLoadErrorDomain =
    | 'NSURLErrorDomain'
    | 'WebKitErrorDomain'
    | 'WebViewClient'
    | 'unknown';

export type InAppBrowserLoadErrorReason =
    | 'nsurl-cancelled'
    | 'webkit-policy-interrupted'
    | 'real-error';

export type InAppBrowserLoadErrorClassification = {
    code: number | null;
    domain: InAppBrowserLoadErrorDomain;
    ignorable: boolean;
    reason: InAppBrowserLoadErrorReason;
};

/** NSURLErrorCancelled (NSURLErrorDomain): navegação cancelada/substituída por redirect ou loadRequest. */
export const IOS_NSURL_ERROR_CANCELLED = -999;

/** WKErrorFrameLoadInterruptedByPolicyChange (WebKitErrorDomain): interrompido por WKNavigationActionPolicyCancel (beforeload). */
export const IOS_WEBKIT_FRAME_LOAD_INTERRUPTED = 102;

const SENSITIVE_PATH_PREFIXES = new Set([
    'token',
    'tokens',
    'ticket',
    'tickets',
    'code',
    'codes',
    'session',
    'sessions',
    'callback',
    'alunos',
    'servidores',
    'funcionarios',
    'usuarios',
    'usuario',
    'user',
    'users',
]);

/**
 * Normaliza o código numérico recebido do plugin nativo (número ou string inteira).
 *
 * @param code Código bruto do evento `loaderror`.
 * @returns Código inteiro normalizado ou `null`.
 */
export function parseInAppBrowserErrorCode(code: unknown): number | null {
    if (typeof code === 'number' && Number.isFinite(code)) {
        return Math.trunc(code);
    }
    if (typeof code === 'string') {
        const trimmed = code.trim();
        if (/^-?\d+$/.test(trimmed)) {
            const parsed = Number.parseInt(trimmed, 10);

            return Number.isFinite(parsed) ? parsed : null;
        }
    }

    return null;
}

/**
 * Detecta ambiente iOS/iPadOS sem depender de plugins nativos.
 *
 * @returns `true` quando o agente de usuário indica iOS/iPadOS.
 */
export function isIosPlatform(): boolean {
    if (typeof navigator === 'undefined') {
        return false;
    }
    const ua = navigator.userAgent || '';
    const maxTouchPoints = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;

    return /iPhone|iPad|iPod/i.test(ua)
        || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
}

/**
 * Classifica um evento `loaderror` do InAppBrowser diferenciando cancelamentos
 * legítimos de navegação no iOS (`-999` e `102`) de falhas reais.
 *
 * Depende exclusivamente de `event.code` (fornecido por `CDVWKInAppBrowser.m` no iOS
 * e `InAppBrowser.java` no Android) e da plataforma atual. No Android, nenhum `loaderror`
 * é ignorado.
 *
 * @param event Evento `loaderror` emitido pelo plugin nativo.
 * @param options Opções de plataforma para testes e detecção explícita.
 * @param options.isIos Sobrescreve detecção de plataforma iOS.
 * @returns Classificação normalizada indicando se o evento é ignorável.
 */
export function classifyInAppBrowserLoadError(
    event: InAppBrowserLoadErrorEvent | null | undefined,
    options: { isIos?: boolean } = {},
): InAppBrowserLoadErrorClassification {
    const code = parseInAppBrowserErrorCode(event?.code);
    const ios = options.isIos ?? isIosPlatform();

    if (ios && code === IOS_NSURL_ERROR_CANCELLED) {
        return {
            code,
            domain: 'NSURLErrorDomain',
            ignorable: true,
            reason: 'nsurl-cancelled',
        };
    }

    if (ios && code === IOS_WEBKIT_FRAME_LOAD_INTERRUPTED) {
        return {
            code,
            domain: 'WebKitErrorDomain',
            ignorable: true,
            reason: 'webkit-policy-interrupted',
        };
    }

    const domain: InAppBrowserLoadErrorDomain = ios
        ? (code !== null && code <= -1000 ? 'NSURLErrorDomain' : 'unknown')
        : (code !== null && code < 0 ? 'WebViewClient' : 'unknown');

    return {
        code,
        domain,
        ignorable: false,
        reason: 'real-error',
    };
}

/**
 * Redige segmentos sensíveis no pathname (tokens, códigos, tickets, JWTs ou matrículas).
 *
 * @param pathname Caminho da URL HTTP/HTTPS.
 * @returns Caminho sanitizado seguro para telemetria.
 */
function sanitizePathname(pathname: string): string {
    const segments = pathname.split('/');
    let redactNext = false;

    return segments.map((segment) => {
        if (!segment) {
            return '';
        }
        if (redactNext) {
            redactNext = false;

            return ':redacted';
        }
        const lower = segment.toLowerCase();
        if (SENSITIVE_PATH_PREFIXES.has(lower)) {
            redactNext = true;

            return segment;
        }
        // JWTs, códigos OAuth ou identificadores opacos longos no path.
        if (segment.length >= 24 && /^[A-Za-z0-9._~-]+$/.test(segment)) {
            return ':redacted';
        }
        // Sequências numéricas longas (matrículas, CPFs, IDs sensíveis).
        if (/^\d{6,}$/.test(segment)) {
            return ':id';
        }

        return segment;
    }).join('/');
}

/**
 * Sanitiza URL para telemetria: preserva apenas `origin + pathname` com segmentos
 * sensíveis redigidos, removendo query string (`code`, `state`, `ticket`, `token`),
 * credenciais de URL e fragmento. Esquemas customizados são totalmente redigidos.
 *
 * @param rawUrl URL bruta recebida no evento.
 * @returns URL sanitizada sem parâmetros ou segredos.
 */
export function sanitizeDiagnosticUrl(rawUrl: string | undefined | null): string {
    if (!rawUrl || typeof rawUrl !== 'string') {
        return '';
    }
    try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            return `${parsed.protocol}//(redacted)`;
        }

        return `${parsed.origin}${sanitizePathname(parsed.pathname)}`;
    } catch {
        return '';
    }
}
