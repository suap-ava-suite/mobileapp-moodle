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

import { HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { CoreOpener } from '@static/opener';
import { clearFreshPanelProfile, consumeFreshPanelProfile, markFreshPanelProfile, reportSuapDuration } from './suap-login-telemetry';
import { Observable, firstValueFrom, map, of, throwError, timeout } from 'rxjs';

import {
    GOVBR_MOBILE_UNAVAILABLE_MESSAGE, PAINEL_AVA_CONFIG, isGovBrAuthenticationUrl, isPainelAvaBrowserUrl,
} from './painel-ava.config';
import { GovBrRedirectHandoff } from './govbr-redirect-handoff';
import {
    classifyInAppBrowserLoadError,
    type InAppBrowserLoadErrorClassification,
    type InAppBrowserLoadErrorEvent,
    isIosPlatform,
    sanitizeDiagnosticUrl,
} from './inappbrowser-load-error';
import { PAINEL_COURSES_SCRIPT } from './painel-courses';

function classifyPainelLoadError(event: unknown, isIos?: boolean): InAppBrowserLoadErrorClassification {
    if (typeof classifyInAppBrowserLoadError === 'function') {
        return classifyInAppBrowserLoadError(
            event as InAppBrowserLoadErrorEvent | null | undefined,
            isIos === undefined ? {} : { isIos },
        );
    }

    return { code: null, domain: 'unknown', ignorable: false, reason: 'real-error' };
}
import {
    hasOAuthProfileMode, minimizePersistedProfile, readOAuthDashboard, readOAuthProfile, sanitizePersistedDashboard,
} from '../mobilemoodle/core_mobile/oauth-profile';
import { COURSE_SESSION_EPOCH_KEY } from '../mobilemoodle/core_mobile/course-session-flags';
import { hasVerifiedSuapDisplayName, preferVerifiedSuapDisplayName, refreshSavedProfileNames }
    from '../mobilemoodle/core_mobile/profile-refresh';

/* eslint-disable @typescript-eslint/naming-convention */
/** Resposta mobile de POST /api/v1/authenticate/. */
export interface PainelAvaAuthResponse {
    username?: string;
    access?: string;
    access_token?: string;
    refresh?: string;
    token: string;
    data?: Record<string, unknown>;
}

/**
 * Item bruto da listagem de diários do Painel AVA.
 * Campos tipados só como referência do que o cliente já observava;
 * o serviço registra as chaves realmente presentes na resposta.
 */
export type PainelAvaDiarioRaw = Record<string, unknown>;

/** Envelope legado aceito por compatibilidade. */
export interface PainelAvaDiariosResponse {
    diarios?: PainelAvaDiarioRaw[];
    autoinscricoes?: PainelAvaDiarioRaw[];
    coordenacoes?: PainelAvaDiarioRaw[];
    praticas?: PainelAvaDiarioRaw[];
    [key: string]: unknown;
}

/** Resultado da API v1 (UI + console) — sem tokens. */
export interface PainelAvaV1Result {
    /** Somente diagnóstico: resposta completa, sem persistir no painel. */
    diagnosticDashboard?: unknown;
    diagnosticOwner?: string;
    diagnosticProfile?: Record<string, unknown> | null;
    baseUrl: string;
    authenticatePath: string;
    diariosUrl: string;
    usernameHint: string;
    tokenStored: boolean;
    profileKeys: string[];
    responseTopKeys: string[];
    diariosCount: number;
    /** União das chaves vistas em todos os diários. */
    diarioPropertyUnion: string[];
    diarios: PainelAvaDiarioRaw[];
    /** Resumo só com propriedades que existiam em cada item. */
    diariosResumo: Array<Record<string, unknown>>;
}
/* eslint-enable @typescript-eslint/naming-convention */

const REQUEST_TIMEOUT_MS = 20000;
const SUAP_DISPLAY_NAME_TIMEOUT_MS = 8000;
const CANCEL_RECOVERY_TIMEOUT_MS = 10000;
const PAINEL_TOKEN_KEY = 'ifrn_painel_token';
const PAINEL_PROFILE_KEY = 'ifrn_painel_profile';
const JWT_SHAPE = /^[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/;
const MAX_TOKEN_LENGTH = 4096;
const SUAP_ORIGIN = 'https://suap.ifrn.edu.br';

function createBrowserAttemptNonce(): string {
    if (!window.crypto?.getRandomValues) {
        throw new Error('Não foi possível validar a comunicação segura com o navegador interno.');
    }
    return Array.from(window.crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

function isSuapBrowserUrl(candidate: string): boolean {
    try {
        const url = new URL(candidate);
        return url.protocol === 'https:' && url.origin === SUAP_ORIGIN && !url.username && !url.password;
    } catch {
        return false;
    }
}

/** Opções do IAB: sem barra de URL; login SUAP continua usável quando exibido. */
const PAINEL_IAB_CHROME = {
    // O plugin Android preserva beforeload entre janelas. O SSO dos cursos usa
    // "get"; o Painel precisa desativá-lo explicitamente para não parar redirects.
    // A tipagem do wrapper omite "no", aceito pela implementação nativa.
    beforeload: 'no' as NonNullable<Parameters<typeof CoreOpener.openInApp>[1]>['beforeload'],
    // O fork IFRN do InAppBrowser desenha a WebView sob o inset superior.
    ifrnlayoutfullscreen: 'yes' as const,
    hardwareback: 'yes' as const,
    location: 'no' as const,
    hidden: 'yes' as const,
    footer: 'no' as const,
    hideurlbar: 'yes' as const,
    hidenavigationbuttons: 'yes' as const,
    toolbarcolor: '#ffffff',
    closebuttoncolor: '#1351b4',
    navigationbuttoncolor: '#1351b4',
};

/**
 * Cobre redirects intermediários (AVA/Moodle/web): sem logos antigos nem conteúdo
 * HTML visível se o hide() falhar. Não aplicar no login/autorização do SUAP.
 */
const IAB_MASK_INTERMEDIATE_CSS = `
html, body {
  background: #ffffff !important;
  min-height: 100% !important;
}
img, picture, video, iframe, object, embed, svg,
[style*="background-image"],
.logo, .navbar, .navbar-brand, .login-logo, .sitelogo, .site-logo,
.moodle-logo, #page-header, #page-navbar, header, .header,
.activity-item img, .course-content img {
  opacity: 0 !important;
  visibility: hidden !important;
}
body::before {
  content: '';
  position: fixed;
  inset: 0;
  z-index: 2147483646;
  background: #ffffff;
  pointer-events: none;
}
`;

/** O SUAP pode exigir login, MFA ou consentimento em rotas diferentes. */
function needsSuapUserInteraction(url: string): boolean {
    try {
        return new URL(url).origin === SUAP_ORIGIN;
    } catch {
        return false;
    }
}

/** Esconde chrome web + imagens Moodle/AVA nos passos sem interação SUAP. */
function maskIntermediateWebPage(
    browser: { insertCSS: (css: { code: string }) => Promise<unknown> },
    url: string,
): void {
    if (!url || needsSuapUserInteraction(url)) {
        return;
    }
    browser.insertCSS({ code: IAB_MASK_INTERMEDIATE_CSS }).catch(() => {
        // Plataforma sem insertCSS: hide() + overlay Ionic já cobrem o retorno.
    });
}

/** Campos que o time quer inspecionar — só entram no resumo se existirem. */
const DIARIO_INTEREST_KEYS = [
    'id',
    'courseid',
    'fullname',
    'shortname',
    'viewurl',
    'ambiente',
    'diario_id',
    'idnumber',
    'url',
    'details_url',
    'diario',
    'id_diario',
    'id_diario_clean',
    'visible',
    'progress',
    'hasprogress',
    'isfavourite',
    'favourite',
    'is_enrolled',
    'disciplina',
    'curso',
    'turma',
] as const;

function readJwtPayload(token: string): Record<string, unknown> | null {
    try {
        const part = token.split('.')[1];
        const normalized = part.replace(/-/g, '+').replace(/_/g, '/');
        const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);

        return JSON.parse(atob(padded)) as Record<string, unknown>;
    } catch {
        return null;
    }
}

function isValidPainelToken(token: string): boolean {
    if (!JWT_SHAPE.test(token) || token.length >= MAX_TOKEN_LENGTH) {
        return false;
    }

    const payload = readJwtPayload(token);

    if (!payload) {
        return false;
    }

    const exp = payload['exp'];

    if (typeof exp === 'number' && exp * 1000 <= Date.now()) {
        return false;
    }

    return true;
}

function describeHttpError(error: unknown, fallback: string): Error {
    if (error instanceof HttpErrorResponse) {
        if (error.status === 0) {
            return new Error('Falha de rede ao falar com o Painel AVA.');
        }

        if (error.status === 401 || error.status === 403 || error.status === 428) {
            const detail = (error.error as { detail?: string } | null)?.detail;

            return new Error(detail || 'Sessão/credenciais inválidas no Painel AVA (v1).');
        }

        const detail = (error.error as { detail?: string; message?: string } | null)?.detail
            || (error.error as { message?: string } | null)?.message;

        return new Error(detail || `${fallback} (HTTP ${error.status}).`);
    }

    // NativeHttp rejeita com um objeto de resposta, não com HttpErrorResponse.
    if (isPlainObject(error) && typeof error['status'] === 'number') {
        const status = error['status'];
        const raw = error['error'];
        let payload: Record<string, unknown> | null = isPlainObject(raw) ? raw : null;

        if (!payload && typeof raw === 'string') {
            try {
                const parsed: unknown = JSON.parse(raw);
                payload = isPlainObject(parsed) ? parsed : null;
            } catch {
                // Corpo não-JSON: usa apenas status/fallback.
            }
        }

        const detail = payload && (
            (typeof payload['detail'] === 'string' && payload['detail'])
            || (typeof payload['message'] === 'string' && payload['message'])
        );

        if (status === 401 || status === 403 || status === 428) {
            return new Error(detail || 'Sessão/credenciais inválidas no Painel AVA (v1).');
        }

        if (status <= 0) {
            return new Error('Falha de rede ao falar com o Painel AVA.');
        }

        return new Error(detail || `${fallback} (HTTP ${status}).`);
    }

    if (error instanceof Error) {
        return error;
    }

    return new Error(fallback);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Gera um diagnóstico seguro do erro HTTP para o log temporário do APK.
 * Remove campos sensíveis e limita o tamanho do corpo retornado pelo servidor.
 */
function getSafeHttpErrorDiagnostic(error: unknown): { status: number | string; body: string } {
    let status: number | string = 'desconhecido';
    let raw: unknown = null;

    if (error instanceof HttpErrorResponse) {
        status = error.status;
        raw = error.error;
    } else if (isPlainObject(error)) {
        status = typeof error['status'] === 'number' ? error['status'] : 'desconhecido';
        raw = error['error'] ?? error['data'] ?? null;
    }

    let body: string;

    try {
        body = typeof raw === 'string' ? raw : JSON.stringify(raw);
    } catch {
        body = '[corpo não serializável]';
    }

    if (!body) {
        body = '[sem corpo de resposta]';
    }

    // Evita que credenciais/tokens eventualmente ecoados pelo backend apareçam no adb logcat.
    body = body
        .replace(/(\"?(?:password|senha|token|access_token|refresh_token|authorization)\"?\s*[:=]\s*\"?)[^\",}\s]+/gi, '$1[REDACTED]')
        .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+/gi, 'Bearer [REDACTED]');

    return {
        status,
        body: body.slice(0, 4000),
    };
}

function collectUrlFields(
    value: unknown,
    prefix = '',
    out: Record<string, string> = {},
): Record<string, string> {
    if (typeof value === 'string' && /^https?:\/\//i.test(value)) {
        out[prefix || '(root)'] = value;

        return out;
    }

    if (Array.isArray(value)) {
        value.forEach((item, index) => {
            collectUrlFields(item, `${prefix}[${index}]`, out);
        });

        return out;
    }

    if (isPlainObject(value)) {
        for (const [key, nested] of Object.entries(value)) {
            const next = prefix ? `${prefix}.${key}` : key;
            collectUrlFields(nested, next, out);
        }
    }

    return out;
}

function pickExistingInterest(diario: PainelAvaDiarioRaw): Record<string, unknown> {
    const picked: Record<string, unknown> = {};

    for (const key of DIARIO_INTEREST_KEYS) {
        if (Object.prototype.hasOwnProperty.call(diario, key)) {
            picked[key] = diario[key];
        }
    }

    const urls = collectUrlFields(diario);

    if (Object.keys(urls).length > 0) {
        picked['_urls_encontradas'] = urls;
    }

    return picked;
}

function extractDiariosList(raw: unknown): {
    topKeys: string[];
    diarios: PainelAvaDiarioRaw[];
    envelope: PainelAvaDiariosResponse | null;
} {
    if (Array.isArray(raw)) {
        return {
            topKeys: ['(array)'],
            diarios: raw.filter(isPlainObject) as PainelAvaDiarioRaw[],
            envelope: null,
        };
    }

    if (!isPlainObject(raw)) {
        return { topKeys: [], diarios: [], envelope: null };
    }

    const envelope = raw as PainelAvaDiariosResponse;
    const topKeys = Object.keys(envelope);
    let diarios: PainelAvaDiarioRaw[] = [];

    if (Array.isArray(envelope.diarios)) {
        diarios = envelope.diarios.filter(isPlainObject) as PainelAvaDiarioRaw[];
    } else if (Array.isArray(envelope['results'])) {
        diarios = (envelope['results'] as unknown[]).filter(isPlainObject) as PainelAvaDiarioRaw[];
    }

    return { topKeys, diarios, envelope };
}

function profileUsernameHint(profile: Record<string, unknown> | null, fallback: string): string {
    if (!profile) {
        return fallback;
    }

    // Identidade de conta somente. Nome de exibição NÃO pode virar ifrn_username:
    // isso gerava falso mismatch com o username numérico retornado pelo Moodle.
    const candidates = [
        profile['matricula'],
        profile['username'],
        profile['identificacao'],
    ];

    for (const value of candidates) {
        if (typeof value === 'string' && value.trim()) {
            return value.trim();
        }
    }

    return fallback;
}

/**
 * Cliente do Painel AVA — sessão web de produção.
 *
 * OAuth SUAP no InAppBrowser → cookie de sessão do Painel → GET /api/v1/diarios/.
 */
@Injectable({
    providedIn: 'root',
})
export class PainelAvaService {

    private profileRefresh?: Promise<boolean>;
    private cancelProfileRefresh?: () => void;
    private courseSsoBrowserLeaseCount = 0;
    private enrolmentSequence = 0;
    private enrolmentController?: AbortController;
    private authBrowserAttemptSequence = 0;
    private readonly govBrRedirectHandoff = new GovBrRedirectHandoff();

    /** Consome uma vez o redirect HTTPS recebido do SUAP, sem persistir parâmetros OAuth. */
    consumeGovBrRedirectUrl(): string | null {
        return this.govBrRedirectHandoff.consume();
    }

    /** Descarta o redirect de autenticação ao cancelar ou reiniciar a tentativa. */
    clearGovBrRedirectUrl(): void {
        this.govBrRedirectHandoff.clear();
    }

    stopProfileRefresh(): void {
        this.cancelProfileRefresh?.();
    }

    /**
     * Reserva o InAppBrowser para uma operação interativa. O plugin Android mantém uma janela
     * ativa; abrir outra pode encerrar a anterior e o callback antigo fechar a nova.
     *
     * @returns Função idempotente que libera a reserva.
     */
    async acquireInAppBrowserLease(): Promise<() => void> {
        this.courseSsoBrowserLeaseCount++;
        this.cancelProfileRefresh?.();
        await this.profileRefresh?.catch(() => false);

        let released = false;

        return () => {
            if (released) {
                return;
            }
            released = true;
            this.courseSsoBrowserLeaseCount = Math.max(0, this.courseSsoBrowserLeaseCount - 1);
        };
    }

    /**
     * Mantém o contrato dos cursos usando a mesma reserva das páginas de Ajuda e perfil.
     *
     * @returns Função idempotente que libera a reserva compartilhada.
     */
    acquireCourseSsoBrowserLease(): Promise<() => void> {
        return this.acquireInAppBrowserLease();
    }

    /** Revalida apenas o perfil com cookies existentes, sem iniciar login ou consultar cursos. */
    refreshSavedProfile(): Promise<boolean> {
        if (this.courseSsoBrowserLeaseCount > 0) {
            return Promise.resolve(false);
        }

        const savedProfile = readOAuthProfile();
        if (!savedProfile) {
            clearFreshPanelProfile();

            return Promise.resolve(false);
        }

        if (consumeFreshPanelProfile(savedProfile.identity) || hasVerifiedSuapDisplayName(savedProfile.profile)) {
            return Promise.resolve(false);
        }

        this.profileRefresh ??= new Promise<boolean>(resolve => {
            const origin = PAINEL_AVA_CONFIG.baseUrl;
            const profilePath = PAINEL_AVA_CONFIG.usuarioInfoPath;
            const endpoint = `${origin}${profilePath}`;
            const isProfilePage = (candidate: string): boolean => {
                try {
                    const url = new URL(candidate);
                    const params = [...url.searchParams.keys()];

                    return url.origin === origin && url.pathname === profilePath && !url.username && !url.password && !url.hash
                        && (params.length === 0 || (params.length === 1 && params[0] === 'lang'));
                } catch {
                    return false;
                }
            };
            const browser = CoreOpener.openInApp(endpoint, {
                ...PAINEL_IAB_CHROME, clearcache: 'no', clearsessioncache: 'no',
            });
            const subscriptions: Array<{ unsubscribe: () => void }> = [];
            let finished = false;
            const finish = (updated: boolean): void => {
                if (finished) {
                    return;
                }
                finished = true;
                clearTimeout(timer);
                subscriptions.forEach(subscription => subscription.unsubscribe());
                try {
                    browser.close();
                } catch {
                    // Outra janela Cordova pode ter encerrado este InAppBrowser.
                }
                resolve(updated);
            };
            const timer = setTimeout(() => finish(false), REQUEST_TIMEOUT_MS);
            this.cancelProfileRefresh = () => finish(false);
            subscriptions.push(browser.on('loadstart').subscribe(event => {
                // O CoreOpener pode anexar o idioma atual do Moodle a esta URL.
                if (!isProfilePage(event.url)) {
                    finish(false);
                }
            }));
            subscriptions.push(browser.on('loadstop').subscribe(event => {
                if (!isProfilePage(event.url)) {
                    finish(false);
                    return;
                }
                browser.executeScript({ code: `(function () {
                    fetch(${JSON.stringify(profilePath)}, {
                      credentials:'same-origin', cache:'no-store', redirect:'error', headers:{Accept:'application/json'}
                    })
                      .then(function (response) {
                        if (!response.ok) throw new Error('profile');
                        return response.json().then(function (profile) {
                          window.webkit.messageHandlers.cordova_iab.postMessage(JSON.stringify({
                            type:'ifrn-profile-refresh', profile:profile, url:response.url
                          }));
                        });
                      }).catch(function () {
                        window.webkit.messageHandlers.cordova_iab.postMessage(JSON.stringify({type:'ifrn-profile-refresh'}));
                      });
                })();` }).catch(() => finish(false));
            }));
            subscriptions.push(browser.on('message').subscribe(event => {
                const data = event.data;
                if (data?.type !== 'ifrn-profile-refresh') {
                    return;
                }
                try {
                    finish(!!data.profile && refreshSavedProfileNames(data.profile, data.url, origin, true,
                        () => markFreshPanelProfile(savedProfile.identity)));
                } catch {
                    finish(false);
                }
            }));
            subscriptions.push(browser.on('exit').subscribe(() => finish(false)));
            subscriptions.push(browser.on('loaderror').subscribe(event => {
                if (classifyPainelLoadError(event).ignorable) {
                    return;
                }
                finish(false);
            }));
        }).catch(() => false).finally(() => {
            this.profileRefresh = undefined;
            this.cancelProfileRefresh = undefined;
        });
        return this.profileRefresh;
    }

    /**
     * Abre o Painel AVA no InAppBrowser e deixa o próprio Painel executar o OAuth do SUAP.
     * Depois que a sessão web existir, consulta /api/v1/diarios/ dentro da origem
     * https://ava.ifrn.edu.br, sem copiar cookie, código OAuth ou senha para o app.
     */
    authenticateWithBrowser(options: {
        reuseSession?: boolean;
        readOnly?: boolean;
        verifySuapDisplayName?: boolean;
        cancelRecoveryTimeoutMs?: number;
        isIos?: boolean;
        expectedIdentity?: string;
    } = {}): Observable<PainelAvaV1Result> {
        return new Observable<PainelAvaV1Result>((subscriber) => {
            this.govBrRedirectHandoff.clear();
            const attemptId = ++this.authBrowserAttemptSequence;
            const attemptNonce = createBrowserAttemptNonce();
            const expectedIdentity = String(options.expectedIdentity || readOAuthProfile()?.identity || '').trim();
            if (!expectedIdentity) {
                subscriber.error(new Error('Não foi possível confirmar a conta ativa antes de acessar o Painel AVA.'));

                return;
            }
            const browserFlowStartedAt = performance.now();
            const baseUrl = PAINEL_AVA_CONFIG.baseUrl.replace(/\/$/, '');
            const diariosPath = PAINEL_AVA_CONFIG.diariosPath;
            const query = PAINEL_AVA_CONFIG.diariosQuery ? `?${PAINEL_AVA_CONFIG.diariosQuery}` : '';
            const diariosUrl = `${baseUrl}${diariosPath}${query}`;
            const suapOrigin = SUAP_ORIGIN;
            let finished = false;
            const isCurrentAttempt = (): boolean => !finished && attemptId === this.authBrowserAttemptSequence;
            let probing = false;
            let panelIdentityVerified = false;
            let painelHidden = true;
            let hasEnteredSuapAuthentication = false;
            let trustedMessageOrigin: string | undefined;
            /** Após diários OK sem matrícula: consulta identidade no SUAP com a mesma sessão do IAB. */
            let awaitingSuapIdentity = false;
            let probingSuapIdentity = false;
            let displayNameTimeout: ReturnType<typeof setTimeout> | undefined;
            let cancelRecoveryTimeout: ReturnType<typeof setTimeout> | undefined;
            const clearCancelRecoveryTimeout = (): void => {
                if (cancelRecoveryTimeout) {
                    clearTimeout(cancelRecoveryTimeout);
                    cancelRecoveryTimeout = undefined;
                }
            };
            let pendingRaw: unknown = null;
            let pendingProfile: Record<string, unknown> | null = null;
            let pendingProbeLog: unknown[] = [];
            let suapVisibleStartedAt: number | undefined;
            const navigationStartedAt = new Map<string, number>();
            const onTiming = (stage: string, durationMs: number): void => {
                reportSuapDuration(stage, durationMs);
            };
            const stageForUrl = (url: string): 'suap' | 'painel' | 'other' => {
                try {
                    const origin = new URL(url).origin;
                    if (origin === suapOrigin) {
                        return 'suap';
                    }
                    if (origin === baseUrl || origin === 'https://painel.ead.ifrn.edu.br') {
                        return 'painel';
                    }
                } catch {
                    // Esquemas de callback e URLs inválidas não entram nos logs.
                }

                return 'other';
            };
            const reportProbeTimings = (probeLog: unknown[]): void => {
                for (const entry of probeLog) {
                    if (!isPlainObject(entry) || typeof entry['path'] !== 'string'
                        || typeof entry['elapsedMs'] !== 'number') {
                        continue;
                    }

                    const path = entry['path'];
                    const stage = path.includes('/api/v1/diarios/') ? 'courses-api-response'
                        : path.includes('/api/v2/usuario/info/') ? 'panel-profile-api-response'
                            : path.startsWith('suap:') ? 'suap-profile-api-response' : 'profile-api-response';
                    onTiming(stage, entry['elapsedMs']);
                    if (typeof entry['ttfbMs'] === 'number') {
                        onTiming(`${stage}-ttfb-approx`, entry['ttfbMs']);
                    }
                }
            };

            const hideBrowser = (): void => {
                if (painelHidden) {
                    return;
                }
                painelHidden = true;
                if (suapVisibleStartedAt !== undefined) {
                    onTiming('suap-visible-wait', performance.now() - suapVisibleStartedAt);
                    suapVisibleStartedAt = undefined;
                }
                try {
                    browser.hide();
                } catch {
                    // Plataforma sem hide(): o fluxo segue; o overlay Ionic cobre o retorno.
                }
            };

            const showBrowserForLogin = (): void => {
                if (!painelHidden) {
                    return;
                }
                clearCancelRecoveryTimeout();
                painelHidden = false;
                suapVisibleStartedAt ??= performance.now();
                try {
                    browser.show();
                } catch {
                    finishWithError('Não foi possível exibir a autenticação do SUAP.');
                }
            };

            // O InAppBrowser compartilha cookies globais entre contas e plataformas.
            // Não limpamos cookies indiscriminadamente: validamos a identidade antes
            // de qualquer consulta autenticada e bloqueamos divergências.
            const browser = CoreOpener.openInApp(`${baseUrl}/`, {
                ...PAINEL_IAB_CHROME,
                // Intercepta o redirecionamento Gov.br antes de a URL ser
                // carregada na WebView. As demais navegações continuam iguais.
                beforeload: 'get',
                clearcache: 'no',
                clearsessioncache: 'no',
            });
            onTiming('inappbrowser-open-call', performance.now() - browserFlowStartedAt);

            // eslint-disable-next-line no-console
            console.log('[IFRN-PANEL] recuperação web iniciada em segundo plano');

            const finishWithError = (message: string): void => {
                if (finished) {
                    return;
                }
                finished = true;
                awaitingSuapIdentity = false;
                clearTimeout(displayNameTimeout);
                clearCancelRecoveryTimeout();
                subscriber.error(new Error(message));
            };

            const armCancelRecoveryTimeout = (): void => {
                if (!painelHidden || !isCurrentAttempt() || cancelRecoveryTimeout) {
                    return;
                }
                const recoveryMs = options.cancelRecoveryTimeoutMs ?? CANCEL_RECOVERY_TIMEOUT_MS;
                cancelRecoveryTimeout = setTimeout(() => {
                    cancelRecoveryTimeout = undefined;
                    if (!isCurrentAttempt()) {
                        return;
                    }
                    if (displayNameTimeout) {
                        finishWithDashboard(pendingRaw, pendingProfile, pendingProbeLog);
                    } else {
                        finishWithError('Não foi possível carregar o login SUAP. Verifique sua conexão e tente novamente.');
                    }
                }, recoveryMs);
            };

            const beforeLoadSubscription = browser.on('beforeload').subscribe((event) => {
                const url = event.url || '';
                if (!url || !isCurrentAttempt()) {
                    return;
                }
                clearCancelRecoveryTimeout();
                if (hasEnteredSuapAuthentication && isGovBrAuthenticationUrl(url)) {
                    this.govBrRedirectHandoff.capture(url);
                    finishWithError(GOVBR_MOBILE_UNAVAILABLE_MESSAGE);

                    return;
                }

                if (!isPainelAvaBrowserUrl(url) && !isSuapBrowserUrl(url)) {
                    finishWithError('O login tentou abrir um endereço não autorizado. Volte ao aplicativo e tente novamente.');

                    return;
                }

                if (displayNameTimeout && !isSuapBrowserUrl(url)) {
                    finishWithDashboard(pendingRaw, pendingProfile, pendingProbeLog);

                    return;
                }

                if (isSuapBrowserUrl(url)) {
                    hasEnteredSuapAuthentication = true;
                }

                // O InAppBrowser pausa cada GET enquanto beforeload está ativo;
                // libera somente origens institucionais aprovadas acima.
                browser._loadAfterBeforeload(url);
            });

            const finishWithDashboard = (
                raw: unknown,
                profile: Record<string, unknown> | null,
                probeLog: unknown[],
            ): void => {
                if (finished) {
                    return;
                }
                const extracted = extractDiariosList(raw);
                const profileOwner = profileUsernameHint(profile, '');
                if (profileOwner && profileOwner.toLowerCase() !== expectedIdentity.toLowerCase()) {
                    finishWithError('A sessão do Painel AVA não corresponde à conta autenticada. Saia do navegador do Painel e tente novamente.');

                    return;
                }
                // O preflight confirmou a identidade do cookie do Painel antes da
                // consulta de diários; use-a quando o payload não repetir o username.
                const ownerUsername = profileOwner || expectedIdentity;
                const profileKeys = profile ? Object.keys(profile).filter((key) => !key.startsWith('_')) : [];
                const nameSource = typeof profile?.['_name_source'] === 'string'
                    ? profile['_name_source']
                    : '(ausente)';

                if (!options.readOnly) {
                    this.saveDashboard(raw, ownerUsername || undefined);
                    this.saveProfile(profile);
                }

                const propertyUnion = new Set<string>();
                extracted.diarios.forEach((diario) => Object.keys(diario).forEach((key) => propertyUnion.add(key)));
                const diariosResumo = extracted.diarios.map((diario, index) => ({
                    _index: index,
                    _keys: Object.keys(diario),
                    ...pickExistingInterest(diario),
                }));

                const result: PainelAvaV1Result = {
                    ...(options.readOnly ? {
                        diagnosticDashboard: raw,
                        diagnosticOwner: ownerUsername,
                        diagnosticProfile: profile,
                    } : {}),
                    baseUrl,
                    authenticatePath: 'OAuth web SUAP → /authenticate/?code=…',
                    diariosUrl,
                    usernameHint: '(sessão web Painel AVA)',
                    tokenStored: false,
                    profileKeys,
                    responseTopKeys: extracted.topKeys,
                    diariosCount: extracted.diarios.length,
                    diarioPropertyUnion: Array.from(propertyUnion).sort(),
                    diarios: extracted.diarios,
                    diariosResumo,
                };

                finished = true;
                awaitingSuapIdentity = false;
                clearTimeout(displayNameTimeout);
                clearCancelRecoveryTimeout();
                // eslint-disable-next-line no-console
                console.log('[IFRN-PANEL]', JSON.stringify({
                    diariosCount: result.diariosCount,
                    identidadeDisponivel: !!ownerUsername,
                    identitySource: nameSource,
                    profileKeyCount: profileKeys.length,
                }));
                if (probeLog.length) {
                    reportProbeTimings(probeLog);
                    // eslint-disable-next-line no-console
                    console.log('[IFRN-PANEL] profile probes:', JSON.stringify(probeLog.map(entry => {
                        if (!isPlainObject(entry)) {
                            return { status: 'unknown' };
                        }

                        return {
                            status: entry['status'], json: entry['json'],
                            elapsedMs: entry['elapsedMs'],
                        };
                    })));
                }
                onTiming('browser-to-panel-data', performance.now() - browserFlowStartedAt);
                subscriber.next(result);
                subscriber.complete();
            };

            const beginSuapIdentityProbe = (): void => {
                awaitingSuapIdentity = true;
                probing = true;
                if (options.verifySuapDisplayName && profileUsernameHint(pendingProfile, '')) {
                    displayNameTimeout = setTimeout(() => {
                        finishWithDashboard(pendingRaw, pendingProfile, pendingProbeLog);
                    }, SUAP_DISPLAY_NAME_TIMEOUT_MS);
                }
                hideBrowser();
                // Mesma sessão SUAP do OAuth do painel; em suap.ifrn.edu.br o fetch é same-origin.
                browser.executeScript({
                    code: `window.location.href = ${JSON.stringify(`${suapOrigin}/`)};`,
                }).catch(() => {
                    finishWithDashboard(pendingRaw, pendingProfile, pendingProbeLog);
                    probing = false;
                });
            };

            // Inicia oculto. Mantém a tela de carregamento do app durante loadstart
            // e mostra o SUAP apenas em loadstop, quando a página já pode ser pintada.
            // Páginas intermediárias ficam ocultas e recebem CSS antes do paint.
            const loadStartSubscription = browser.on('loadstart').subscribe((event) => {
                if (!isCurrentAttempt()) {
                    return;
                }
                trustedMessageOrigin = undefined;
                clearCancelRecoveryTimeout();
                const url = event.url || '';
                navigationStartedAt.set(stageForUrl(url), performance.now());

                if (hasEnteredSuapAuthentication && isGovBrAuthenticationUrl(url)) {
                    this.govBrRedirectHandoff.capture(url);
                    finishWithError(GOVBR_MOBILE_UNAVAILABLE_MESSAGE);

                    return;
                }

                if (url.startsWith(`${suapOrigin}/`)) {
                    hasEnteredSuapAuthentication = true;
                    hideBrowser();
                    // SUAP só aparece quando seu loadstop confirmar que está pronto.

                    return;
                }

                // Qualquer saída do SUAP (callback OAuth, AVA/Moodle, etc.): esconde antes do paint.
                hideBrowser();
                maskIntermediateWebPage(browser, url);
            });

            const loadStopSubscription = browser.on('loadstop').subscribe((event) => {
                if (!isCurrentAttempt()) {
                    return;
                }
                clearCancelRecoveryTimeout();
                const url = event.url || '';
                if (isPainelAvaBrowserUrl(url)) {
                    trustedMessageOrigin = new URL(url).origin;
                } else if (isSuapBrowserUrl(url)) {
                    trustedMessageOrigin = SUAP_ORIGIN;
                } else {
                    trustedMessageOrigin = undefined;
                }
                const navigationStage = stageForUrl(url);
                const navigationStart = navigationStartedAt.get(navigationStage);
                if (navigationStart !== undefined) {
                    onTiming(`browser-load-${navigationStage}`, performance.now() - navigationStart);
                    navigationStartedAt.delete(navigationStage);
                }

                // Coleta de identidade após diários: permanece oculta; não reabre o login.
                if (!finished && awaitingSuapIdentity && url.startsWith(`${suapOrigin}/`)) {
                    if (probingSuapIdentity) {
                        return;
                    }
                    probingSuapIdentity = true;
                    hideBrowser();
                    maskIntermediateWebPage(browser, url);
                    const identityScript = `
                        (function () {
                            var probeLog = ${JSON.stringify(pendingProbeLog)};
                            function post(profile) {
                                window.webkit.messageHandlers.cordova_iab.postMessage(JSON.stringify({
                                    type: 'ifrn-suap-identity',
                                    nonce: ${JSON.stringify(attemptNonce)},
                                    ok: true,
                                    profile: profile,
                                    profileProbeLog: probeLog
                                }));
                            }
                            function cleanName(value) {
                                return typeof value === 'string' ? value.replace(/\\s+/g, ' ').trim() : '';
                            }
                            function fromJson(data, source) {
                                if (!data || typeof data !== 'object') return null;
                                var id = (data.identificacao || data.matricula || data.username || '').toString().trim();
                                if (!id) return null;
                                var officialDisplayName = cleanName(data.nome_exibicao || data.show_name);
                                var displayName = officialDisplayName
                                    || cleanName(data.nome_usual || data.nome_social || data.nome_registro || data.nome);
                                return {
                                    matricula: id,
                                    identificacao: id,
                                    username: id,
                                    // Só marque como canônico um alias que a API enviou explicitamente.
                                    // O fallback pode estar abreviado; mergeProfiles compara com o cabeçalho
                                    // da mesma sessão autenticada antes de escolher o nome exibido.
                                    nome_exibicao: officialDisplayName || undefined,
                                    nome: displayName || undefined,
                                    nome_registro: cleanName(data.nome_registro || data.nome_completo) || undefined,
                                    nome_usual: data.nome_usual || undefined,
                                    nome_social: data.nome_social || undefined,
                                    foto: data.foto || data.url_foto_150x200 || undefined,
                                    url_foto_150x200: data.url_foto_150x200 || undefined,
                                    url_foto_75x100: data.url_foto_75x100 || undefined,
                                    _name_source: source
                                };
                            }
                            function fetchJson(path) {
                                var startedAt = performance.now();
                                function ttfb(response) {
                                    var entries = performance.getEntriesByName(response.url);
                                    var resource = entries.length ? entries[entries.length - 1] : null;
                                    return resource && resource.responseStart >= resource.requestStart
                                        ? Math.round(resource.responseStart - resource.requestStart) : null;
                                }
                                return fetch(path, {
                                    method: 'GET',
                                    headers: { 'Accept': 'application/json' },
                                    credentials: 'same-origin',
                                    cache: 'no-store',
                                    redirect: 'follow'
                                }).then(function (response) {
                                    var contentType = response.headers.get('content-type') || '';
                                    probeLog.push({ path: 'suap:' + path, status: response.status,
                                        json: contentType.indexOf('application/json') !== -1,
                                        elapsedMs: Math.round(performance.now() - startedAt), ttfbMs: ttfb(response) });
                                    if (!response.ok || new URL(response.url).origin !== location.origin
                                            || contentType.indexOf('application/json') === -1) return null;
                                    return response.json();
                                }).catch(function () {
                                    probeLog.push({ path: 'suap:' + path, status: 0, json: false,
                                        elapsedMs: Math.round(performance.now() - startedAt), ttfbMs: null });
                                    return null;
                                });
                            }
                            var paths = ['/api/rh/eu/', '/api/v2/minhas-informacoes/meus-dados/', '/api/minhas-informacoes/meus-dados/'];
                            function next(i) {
                                if (i >= paths.length) {
                                    post(null);
                                    return;
                                }
                                fetchJson(paths[i]).then(function (data) {
                                    var parsed = fromJson(data, 'GET suap' + paths[i]);
                                    if (parsed) post(parsed);
                                    else next(i + 1);
                                });
                            }
                            next(0);
                        })();
                    `;
                    browser.executeScript({ code: identityScript }).catch(() => {
                        finishWithDashboard(pendingRaw, pendingProfile, pendingProbeLog);
                        probing = false;
                    });
                    return;
                }

                // Mostrar só login/autorização; redirects intermediários ficam ocultos.
                // Com cookies válidos, o Painel permanece oculto desde a criação.
                // SUAP login: sem máscara de imagens — UI intacta para o usuário.
                if (!finished && !awaitingSuapIdentity && needsSuapUserInteraction(url)) {
                    showBrowserForLogin();
                    return;
                }

                if (!finished && url.startsWith(`${suapOrigin}/`)) {
                    hideBrowser();
                    maskIntermediateWebPage(browser, url);
                    return;
                }

                // AVA/Moodle/web intermediário: sem URL visível e sem logos antigos.
                if (!finished) {
                    hideBrowser();
                    maskIntermediateWebPage(browser, url);
                }

                if (!finished && isPainelAvaBrowserUrl(url) && !panelIdentityVerified) {
                    if (probing) {
                        return;
                    }
                    probing = true;
                    const identityScript = `
                        (function () {
                            var nonce = ${JSON.stringify(attemptNonce)};
                            function send(identity) {
                                window.webkit.messageHandlers.cordova_iab.postMessage(JSON.stringify({
                                    type: 'ifrn-panel-session-identity', nonce: nonce, identity: identity || ''
                                }));
                            }
                            function clean(value) {
                                return typeof value === 'string' ? value.trim() : '';
                            }
                            function readIdentity(profile) {
                                if (!profile || typeof profile !== 'object') return '';
                                return clean(profile.matricula || profile.identificacao || profile.username);
                            }
                            fetch(${JSON.stringify(PAINEL_AVA_CONFIG.usuarioInfoPath)}, {
                                method: 'GET', headers: { 'Accept': 'application/json' },
                                credentials: 'same-origin', cache: 'no-store', redirect: 'follow'
                            }).then(function (response) {
                                if (!response.ok || new URL(response.url).origin !== location.origin
                                        || (response.headers.get('content-type') || '').indexOf('application/json') === -1) {
                                    return null;
                                }
                                return response.json();
                            }).then(function (profile) {
                                var identity = readIdentity(profile);
                                if (!identity && document.querySelector) {
                                    var root = document.querySelector('#btn-toggle-profile, #header-user');
                                    if (root) {
                                        ['data-username', 'data-user', 'data-matricula', 'data-identificacao'].some(function (key) {
                                            identity = clean(root.getAttribute(key));
                                            return !!identity;
                                        });
                                    }
                                }
                                send(identity);
                            }).catch(function () { send(''); });
                        })();
                    `;
                    browser.executeScript({ code: identityScript }).catch(() => {
                        probing = false;
                        finishWithError('Não foi possível confirmar a identidade da sessão do Painel AVA.');
                    });

                    return;
                }

                if (finished || probing || awaitingSuapIdentity || !panelIdentityVerified || !isPainelAvaBrowserUrl(url)) {
                    return;
                }

                probing = true;

                const script = `
                    (function () {
                        var endpoint = ${JSON.stringify(diariosPath + query)};
                        var probeLog = [];
                        var attemptNonce = ${JSON.stringify(attemptNonce)};
                        function fetchJson(path) {
                            var startedAt = performance.now();
                            function ttfb(response) {
                                var entries = performance.getEntriesByName(response.url);
                                var resource = entries.length ? entries[entries.length - 1] : null;
                                return resource && resource.responseStart >= resource.requestStart
                                    ? Math.round(resource.responseStart - resource.requestStart) : null;
                            }
                            return fetch(path, {
                                method: 'GET',
                                headers: { 'Accept': 'application/json' },
                                credentials: 'same-origin',
                                cache: 'no-store',
                                redirect: 'follow'
                            }).then(function (response) {
                                var contentType = response.headers.get('content-type') || '';
                                probeLog.push({ path: path, status: response.status,
                                    json: contentType.indexOf('application/json') !== -1,
                                    elapsedMs: Math.round(performance.now() - startedAt), ttfbMs: ttfb(response) });
                                if (!response.ok || contentType.indexOf('application/json') === -1) {
                                    return null;
                                }
                                return response.json();
                            }).catch(function () {
                                probeLog.push({ path: path, status: 0, json: false,
                                    elapsedMs: Math.round(performance.now() - startedAt), ttfbMs: null });
                                return null;
                            });
                        }
                        ${PAINEL_COURSES_SCRIPT}(endpoint)
                        .then(function (payload) {
                            // O login já está válido porque /api/v1/diarios/ respondeu JSON.
                            // A identidade confiável vem de /api/v2/usuario/info/ (sessão web).
                            // O HTML só complementa nome/foto quando a API não estiver disponível.
                            function cleanName(value) {
                                value = (value || '').replace(/\\s+/g, ' ').trim();
                                if (!value || value.length < 2 || value.length > 120) return '';
                                if (/^(usuário|usuario|perfil|avatar|imagem de perfil|minha foto)$/i.test(value)) return '';
                                return value;
                            }

                            function absoluteUrl(src) {
                                if (!src || typeof src !== 'string') return '';
                                src = src.trim();
                                if (!src) return '';
                                try { return new URL(src, location.origin).href; } catch (error) { return src; }
                            }

                            function profileFromDocument(doc, source) {
                                if (!doc || !doc.querySelector) return null;
                                var nameEl = doc.querySelector('#btn-toggle-profile > span');
                                if (!nameEl) nameEl = doc.querySelector('#header-user .user_name');
                                var name = cleanName(nameEl && nameEl.textContent);
                                var avatar = doc.querySelector('#btn-toggle-profile img.profile-image, #header-user img');
                                var photo = absoluteUrl(avatar && avatar.getAttribute('src') ? avatar.getAttribute('src') : '');
                                var root = doc.querySelector('#btn-toggle-profile, #header-user');
                                var matricula = '';
                                if (root) {
                                    ['data-username', 'data-user', 'data-matricula', 'data-identificacao'].forEach(function (attr) {
                                        if (!matricula) {
                                            var value = (root.getAttribute(attr) || '').trim();
                                            if (value) matricula = value;
                                        }
                                    });
                                }
                                if (!matricula && photo) {
                                    var photoId = photo.match(/(?:alunos|servidores|funcionarios)\\/(\\d{6,14})/i)
                                        || photo.match(/\\/(\\d{11,14})(?:[_\\/.?]|$)/);
                                    if (photoId) matricula = photoId[1];
                                }
                                if (!name && !photo && !matricula) return null;
                                return {
                                    nome_exibicao: name || undefined,
                                    nome: name || undefined,
                                    nome_usual: name || undefined,
                                    foto: photo || undefined,
                                    matricula: matricula || undefined,
                                    identificacao: matricula || undefined,
                                    username: matricula || undefined,
                                    _name_source: source
                                };
                            }

                            function profileFromUserInfo(data, source) {
                                if (!data || typeof data !== 'object') return null;
                                var matricula = (data.matricula || data.identificacao || data.username || '').toString().trim();
                                if (!matricula) return null;
                                var foto = absoluteUrl(data.url_foto_150x200 || data.url_foto_75x100 || data.foto || '');
                                var officialDisplayName = cleanName(data.nome_exibicao || data.show_name);
                                var displayName = officialDisplayName
                                    || cleanName(data.nome_usual || data.nome_social || data.nome_registro || data.nome);
                                return {
                                    id: data.id,
                                    _profile_origin: location.origin,
                                    matricula: matricula,
                                    identificacao: matricula,
                                    username: matricula,
                                    // Não promova um fallback potencialmente abreviado a nome oficial.
                                    nome_exibicao: officialDisplayName || undefined,
                                    nome: displayName || undefined,
                                    nome_usual: cleanName(data.nome_usual) || undefined,
                                    nome_social: cleanName(data.nome_social) || undefined,
                                    nome_registro: cleanName(data.nome_registro) || undefined,
                                    foto: foto || undefined,
                                    url_foto_150x200: absoluteUrl(data.url_foto_150x200 || '') || undefined,
                                    url_foto_75x100: absoluteUrl(data.url_foto_75x100 || '') || undefined,
                                    email: typeof data.email === 'string' ? data.email : undefined,
                                    _name_source: source
                                };
                            }

                            function mergeProfiles(primary, secondary) {
                                if (!primary) return secondary || null;
                                if (!secondary) return primary;
                                var primaryIdentity = String(primary.matricula || primary.identificacao || primary.username || '').trim();
                                var secondaryIdentity = String(secondary.matricula || secondary.identificacao || secondary.username || '').trim();
                                if (primaryIdentity && secondaryIdentity
                                        && primaryIdentity.toLowerCase() !== secondaryIdentity.toLowerCase()) {
                                    return primary;
                                }
                                var merged = {};
                                Object.keys(secondary).forEach(function (key) {
                                    if (secondary[key] !== undefined && secondary[key] !== null && secondary[key] !== '') {
                                        merged[key] = secondary[key];
                                    }
                                });
                                // A API autenticada é a fonte principal e segue o mesmo nome de exibição
                                // usado pelo AVA web; o cabeçalho só completa campos ausentes.
                                var nameKeys = ['nome_exibicao', 'show_name', 'nome_usual', 'nome_social',
                                    'nome_registro', 'nome', 'nome_completo', 'display_name'];
                                var primaryHasName = nameKeys.some(function (key) {
                                    return typeof primary[key] === 'string' && primary[key].trim();
                                });
                                if (primaryHasName) {
                                    nameKeys.forEach(function (key) { delete merged[key]; });
                                }
                                Object.keys(primary).forEach(function (key) {
                                    if (primary[key] !== undefined && primary[key] !== null && primary[key] !== '') {
                                        merged[key] = primary[key];
                                    }
                                });

                                // Só use o cabeçalho da página como fallback se a API autenticada
                                // não tiver fornecido nenhum campo de nome.
                                var headerDisplayName = cleanName(
                                    secondary.nome_exibicao || secondary.nome || secondary.nome_usual,
                                );
                                if (!primaryHasName && headerDisplayName) {
                                    merged.nome_exibicao = headerDisplayName;
                                }

                                return merged;
                            }

                            function sendSuccess(profile) {
                                window.webkit.messageHandlers.cordova_iab.postMessage(JSON.stringify({
                                    type: 'ifrn-painel-diarios',
                                    nonce: attemptNonce,
                                    ok: true,
                                    payload: payload,
                                    profile: profile,
                                    profileProbeLog: probeLog
                                }));
                            }

                            function fetchUserInfo() {
                                var paths = ['/api/v2/usuario/info/', '/api/usuario/info/', '/usuario/info/'];
                                function next(index) {
                                    if (index >= paths.length) return Promise.resolve(null);
                                    return fetchJson(paths[index]).then(function (data) {
                                        var parsed = profileFromUserInfo(data, 'GET ' + paths[index]);
                                        return parsed || next(index + 1);
                                    });
                                }
                                return next(0);
                            }

                            var currentProfile = profileFromDocument(document, 'dom-atual:#btn-toggle-profile > span');

                            function parseRootProfile(html) {
                                if (!html || typeof html !== 'string') return null;
                                try {
                                    var parsed = new DOMParser().parseFromString(html, 'text/html');
                                    return profileFromDocument(parsed, 'GET / -> #btn-toggle-profile > span');
                                } catch (error) {
                                    return null;
                                }
                            }

                            var shortTimeout = function () {
                                return new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 800); });
                            };

                            function fetchRootProfile() {
                                return fetch('/', {
                                    method: 'GET',
                                    credentials: 'same-origin',
                                    redirect: 'follow',
                                    headers: { 'Accept': 'text/html,application/xhtml+xml' }
                                }).then(function (response) {
                                    var contentType = response.headers.get('content-type') || '';
                                    if (!response.ok || contentType.indexOf('text/html') === -1) return null;
                                    return response.text().then(parseRootProfile);
                                }).catch(function () { return null; });
                            }

                            // Aguarde o perfil autenticado antes de escolher o nome.
                            // O timeout curto descartava respostas válidas um pouco mais lentas,
                            // deixando o cabeçalho DOM antigo vencer apenas no primeiro login.
                            fetchUserInfo().then(function (apiProfile) {
                                if (apiProfile) {
                                    // A resposta autenticada da API é a fonte principal; o DOM só
                                    // complementa campos ausentes. Não deixe um nome antigo do
                                    // cabeçalho sobrescrever o perfil atual retornado pela API.
                                    sendSuccess(mergeProfiles(apiProfile, currentProfile));

                                    return Promise.resolve(null);
                                }

                                return Promise.race([fetchRootProfile(), shortTimeout()]).then(function (htmlProfile) {
                                    sendSuccess(mergeProfiles(htmlProfile || currentProfile, currentProfile));
                                    return null;
                                });
                            }).catch(function () {
                                sendSuccess(currentProfile || null);
                            });
                        })
                        .catch(function () {
                            window.webkit.messageHandlers.cordova_iab.postMessage(JSON.stringify({
                                type: 'ifrn-painel-probe',
                                nonce: attemptNonce,
                                ok: false
                            }));
                        });
                    })();
                `;

                browser.executeScript({ code: script }).then(() => {
                    // Resultado real chega pelo evento message.
                }).catch(() => {
                    probing = false;
                });
            });

            const messageSubscription = browser.on('message').subscribe((event) => {
                if (!isCurrentAttempt()) {
                    return;
                }

                let data: unknown = event.data;
                if (typeof data === 'string') {
                    try {
                        data = JSON.parse(data);
                    } catch {
                        return;
                    }
                }

                if (!isPlainObject(data)) {
                    return;
                }

                if (data['nonce'] !== attemptNonce) {
                    return;
                }

                if (data['type'] === 'ifrn-panel-session-identity') {
                    if (panelIdentityVerified || !trustedMessageOrigin || !isPainelAvaBrowserUrl(trustedMessageOrigin)) {
                        return;
                    }
                    const panelIdentity = typeof data['identity'] === 'string' ? data['identity'].trim() : '';
                    if (!panelIdentity || panelIdentity.toLowerCase() !== expectedIdentity.toLowerCase()) {
                        probing = false;
                        finishWithError('A sessão do Painel AVA não corresponde à conta autenticada. Saia do navegador do Painel e tente novamente.');

                        return;
                    }
                    panelIdentityVerified = true;
                    probing = false;
                    browser.executeScript({ code: 'window.location.reload();' }).catch(() => {
                        finishWithError('Não foi possível continuar após confirmar a identidade do Painel AVA.');
                    });

                    return;
                }

                if (data['type'] === 'ifrn-painel-probe') {
                    if (!trustedMessageOrigin || !isPainelAvaBrowserUrl(trustedMessageOrigin)) {
                        return;
                    }
                    probing = false;
                    return;
                }

                if (data['type'] === 'ifrn-suap-identity') {
                    if (trustedMessageOrigin !== SUAP_ORIGIN || !awaitingSuapIdentity || !probingSuapIdentity) {
                        return;
                    }
                    probing = false;
                    const suapProfile = isPlainObject(data['profile']) ? data['profile'] : null;
                    const probeLog = Array.isArray(data['profileProbeLog']) ? data['profileProbeLog'] : pendingProbeLog;
                    const merged = profileUsernameHint(pendingProfile, '')
                        ? preferVerifiedSuapDisplayName(pendingProfile, suapProfile)
                        : suapProfile ? { ...(pendingProfile || {}), ...suapProfile } : pendingProfile;
                    finishWithDashboard(pendingRaw, merged, probeLog);
                    return;
                }

                if (awaitingSuapIdentity || data['type'] !== 'ifrn-painel-diarios' || data['ok'] !== true) {
                    return;
                }
                if (!trustedMessageOrigin || !isPainelAvaBrowserUrl(trustedMessageOrigin)) {
                    return;
                }

                const raw = data['payload'];
                const profile = isPlainObject(data['profile']) ? data['profile'] : null;
                const ownerUsername = profileUsernameHint(profile, '');
                const probeLog = Array.isArray(data['profileProbeLog']) ? data['profileProbeLog'] : [];
                probing = false;

                // No primeiro acesso, confirme também o nome curto com a sessão SUAP do mesmo navegador.
                if (!ownerUsername || options.verifySuapDisplayName) {
                    pendingRaw = raw;
                    pendingProfile = profile;
                    pendingProbeLog = probeLog;
                    beginSuapIdentityProbe();
                    return;
                }

                finishWithDashboard(raw, profile, probeLog);
            });

            const exitSubscription = browser.on('exit').subscribe(() => {
                if (isCurrentAttempt()) {
                    finishWithError('Autenticação do Painel AVA cancelada.');
                }
            });

            const loadErrorSubscription = browser.on('loaderror').subscribe((event) => {
                if (!isCurrentAttempt()) {
                    return;
                }
                const classification = classifyPainelLoadError(event, options.isIos);
                const url = event?.url || '';
                const ios = options.isIos ?? (typeof isIosPlatform === 'function' && isIosPlatform());
                // eslint-disable-next-line no-console
                console.log('[IFRN-PANEL-IAB] loaderror', JSON.stringify({
                    attemptId,
                    platform: ios ? 'ios' : 'other',
                    stage: stageForUrl(url),
                    code: classification.code,
                    domain: classification.domain,
                    ignorable: classification.ignorable,
                    reason: classification.reason,
                    url: typeof sanitizeDiagnosticUrl === 'function' ? sanitizeDiagnosticUrl(url) : '',
                    awaitingSuapIdentity,
                }));
                if (classification.ignorable) {
                    armCancelRecoveryTimeout();

                    return;
                }
                if (displayNameTimeout) {
                    finishWithDashboard(pendingRaw, pendingProfile, pendingProbeLog);
                } else {
                    finishWithError('Não foi possível carregar o login SUAP. Verifique sua conexão e tente novamente.');
                }
            });

            return () => {
                finished = true;
                clearTimeout(displayNameTimeout);
                clearCancelRecoveryTimeout();
                beforeLoadSubscription.unsubscribe();
                loadStartSubscription.unsubscribe();
                loadStopSubscription.unsubscribe();
                messageSubscription.unsubscribe();
                exitSubscription.unsubscribe();
                loadErrorSubscription.unsubscribe();
                if (attemptId === this.authBrowserAttemptSequence) {
                    CoreOpener.closeInAppBrowser();
                }
            };
        }).pipe(timeout({
            each: 120000,
            with: () => throwError(() => new Error(
                'O tempo limite da autenticação esgotou. Verifique sua conexão e tente novamente.',
            )),
        }));
    }

    /**
     * Realiza a autoinscrição dentro da própria origem do Painel AVA.
     * Cookies e CSRF nunca saem do InAppBrowser; o app recebe somente o JSON
     * funcional (status/courseid/viewurl) e o dashboard atualizado.
     *
     * @param courseId Curso solicitado.
     * @param ambienteId Ambiente do curso no Painel.
     * @returns Operação local de uso único, vinculada à sessão que a iniciou.
     */
    prepareCourseEnrolment(courseId: number, ambienteId: number): {
        result: Observable<Record<string, unknown>>;
        isCurrent: () => boolean;
        cancel: () => void;
    } {
        if (!Number.isSafeInteger(courseId) || courseId <= 0 || !Number.isSafeInteger(ambienteId) || ambienteId <= 0) {
            throw new Error('Curso ou ambiente inválido para autoinscrição.');
        }
        const identity = this.getEnrolmentIdentity();
        if (!identity) {
            throw new Error('Não foi possível confirmar sua sessão do Painel. Entre novamente e tente outra vez.');
        }
        const epoch = sessionStorage.getItem(COURSE_SESSION_EPOCH_KEY);
        const controller = new AbortController();
        const previous = this.enrolmentController;
        const attempt = ++this.enrolmentSequence;
        this.enrolmentController = controller;
        previous?.abort();
        const isCurrent = (): boolean => {
            if (this.enrolmentController !== controller || controller.signal.aborted
                || sessionStorage.getItem(COURSE_SESSION_EPOCH_KEY) !== epoch) {
                return false;
            }
            const current = this.getEnrolmentIdentity();

            return current?.owner === identity.owner && current.expiresAt === identity.expiresAt;
        };
        let subscribed = false;
        const result = this.enrolCourse(courseId, ambienteId, {
            attempt, owner: identity.owner, signal: controller.signal,
            start: () => {
                if (subscribed || !isCurrent()) {
                    return false;
                }
                subscribed = true;

                return true;
            },
            isCurrent,
        });

        return { result, isCurrent, cancel: () => controller.abort() };
    }

    private getEnrolmentIdentity(): { owner: string; expiresAt?: number } | undefined {
        const read = (key: string): string => (sessionStorage.getItem(key) || '').trim().toLowerCase();
        const owner = read(PainelAvaService.OWNER_KEY);
        const oauthMode = hasOAuthProfileMode();
        const oauth = oauthMode ? readOAuthProfile() : undefined;
        const identity = oauthMode ? oauth?.identity.trim().toLowerCase() : read('ifrn_username');

        return identity && identity === owner ? { owner, expiresAt: oauth?.expiresAt } : undefined;
    }

    private enrolCourse(courseId: number, ambienteId: number, scope: {
        attempt: number;
        owner: string;
        signal: AbortSignal;
        start: () => boolean;
        isCurrent: () => boolean;
    }): Observable<Record<string, unknown>> {
        return new Observable<Record<string, unknown>>((subscriber) => {
            if (!scope.start()) {
                subscriber.complete();

                return;
            }

            const baseUrl = PAINEL_AVA_CONFIG.baseUrl.replace(/\/$/, '');
            const query = PAINEL_AVA_CONFIG.diariosQuery ? `?${PAINEL_AVA_CONFIG.diariosQuery}` : '';
            const diariosEndpoint = `${PAINEL_AVA_CONFIG.diariosPath}${query}`;
            const enrolEndpoint = `/curso/${encodeURIComponent(String(ambienteId))}/${encodeURIComponent(String(courseId))}/enrol/`;
            let finished = false;
            let started = false;
            let trustedPage = false;
            let browserExited = false;

            // Não limpa cache/sessão: precisamos reutilizar exatamente a sessão
            // web criada no login do Painel. hidden evita uma tela intermediária.
            const browser = CoreOpener.openInApp(`${baseUrl}/`, {
                ...PAINEL_IAB_CHROME,
            } as Parameters<typeof CoreOpener.openInApp>[1]);

            const fail = (message: string): void => {
                if (finished || subscriber.closed) {
                    return;
                }
                finished = true;
                if (!scope.isCurrent()) {
                    subscriber.complete();

                    return;
                }
                subscriber.error(new Error(message));
            };
            const cancel = (): void => subscriber.complete();
            scope.signal.addEventListener('abort', cancel, { once: true });

            const timeout = window.setTimeout(() => {
                fail('A autoinscrição demorou demais. Entre novamente no Painel AVA e tente de novo.');
            }, REQUEST_TIMEOUT_MS);

            const loadStartSubscription = browser.on('loadstart').subscribe((event) => {
                const url = event.url || '';
                trustedPage = false;
                try {
                    browser.hide();
                } catch {
                    // Overlay Ionic cobre se hide não existir.
                }
                maskIntermediateWebPage(browser, url);
            });

            const loadStopSubscription = browser.on('loadstop').subscribe((event) => {
                const url = event.url || '';
                trustedPage = isPainelAvaBrowserUrl(url);
                try {
                    browser.hide();
                } catch {
                    // Overlay Ionic cobre se hide não existir.
                }
                maskIntermediateWebPage(browser, url);

                if (!scope.isCurrent() || CoreOpener.getInAppBrowserInstance() !== browser) {
                    cancel();

                    return;
                }
                if (finished || started || !trustedPage) {
                    return;
                }
                started = true;

                const script = `
                    (function () {
                        function cookie(name) {
                            var parts = document.cookie ? document.cookie.split(';') : [];
                            for (var i = 0; i < parts.length; i++) {
                                var item = parts[i].trim();
                                if (item.indexOf(name + '=') === 0) {
                                    return decodeURIComponent(item.substring(name.length + 1));
                                }
                            }
                            return '';
                        }

                        var csrf = cookie('csrftoken');
                        if (!csrf) {
                            window.webkit.messageHandlers.cordova_iab.postMessage(JSON.stringify({
                                type: 'ifrn-painel-enrol', attempt: ${scope.attempt}, ok: false,
                                error: 'Sessão do Painel expirada (CSRF ausente).'
                            }));
                            return;
                        }

                        function fetchAuthenticatedIdentity() {
                            return fetch(${JSON.stringify(PAINEL_AVA_CONFIG.usuarioInfoPath)}, {
                                method: 'GET', headers: { 'Accept': 'application/json' },
                                credentials: 'same-origin', cache: 'no-store', redirect: 'error'
                            }).then(function (response) {
                                var contentType = response.headers.get('content-type') || '';
                                if (!response.ok || contentType.indexOf('application/json') === -1
                                        || new URL(response.url).origin !== location.origin) {
                                    throw new Error('Não foi possível confirmar a conta autenticada no Painel.');
                                }
                                return response.json();
                            }).then(function (profile) {
                                var identity = String(profile && (profile.matricula || profile.identificacao || profile.username) || '')
                                    .trim().toLowerCase();
                                if (!identity || identity !== ${JSON.stringify(scope.owner)}) {
                                    throw new Error('A sessão do Painel pertence a outra conta. Entre novamente antes de se inscrever.');
                                }
                            });
                        }

                        fetchAuthenticatedIdentity().then(function () {
                            return fetch(${JSON.stringify(enrolEndpoint)}, {
                            method: 'POST',
                            headers: {
                                'Accept': 'application/json',
                                'Content-Type': 'application/json',
                                'X-CSRFToken': csrf
                            },
                            credentials: 'same-origin',
                            body: '{}'
                        })
                        }).then(function (response) {
                            var contentType = response.headers.get('content-type') || '';
                            if (!response.ok || contentType.indexOf('application/json') === -1) {
                                throw new Error('Falha na autoinscrição (HTTP ' + response.status + ').');
                            }
                            return response.json();
                        })
                        .then(function (result) {
                            if (result.status !== 'enrolled' && result.status !== 'reactivated') {
                                throw new Error(result.message || 'O Painel não confirmou a inscrição.');
                            }
                            return fetch(${JSON.stringify(diariosEndpoint)}, {
                                method: 'GET', headers: { 'Accept': 'application/json' },
                                credentials: 'same-origin', redirect: 'follow'
                            }).then(function (response) {
                                if (!response.ok) { throw new Error('Inscrição concluída, mas não foi possível atualizar o Painel.'); }
                                return response.json();
                            }).then(function (dashboard) {
                                window.webkit.messageHandlers.cordova_iab.postMessage(JSON.stringify({
                                    type: 'ifrn-painel-enrol', attempt: ${scope.attempt}, ok: true,
                                    result: result, dashboard: dashboard
                                }));
                            });
                        })
                        .catch(function (error) {
                            window.webkit.messageHandlers.cordova_iab.postMessage(JSON.stringify({
                                type: 'ifrn-painel-enrol', attempt: ${scope.attempt}, ok: false,
                                error: error && error.message ? error.message : 'Falha na autoinscrição.'
                            }));
                        });
                    })();
                `;

                browser.executeScript({ code: script }).catch(() => {
                    fail('Não foi possível executar a autoinscrição no Painel AVA.');
                });
            });

            const messageSubscription = browser.on('message').subscribe((event) => {
                if (!scope.isCurrent() || CoreOpener.getInAppBrowserInstance() !== browser) {
                    cancel();

                    return;
                }
                if (finished || !started || !trustedPage) {
                    return;
                }

                let data: unknown = event.data;
                if (typeof data === 'string') {
                    try { data = JSON.parse(data); } catch { return; }
                }
                if (!isPlainObject(data) || data['type'] !== 'ifrn-painel-enrol' || data['attempt'] !== scope.attempt) {
                    return;
                }
                if (data['ok'] !== true) {
                    fail(typeof data['error'] === 'string' ? data['error'] : 'Falha na autoinscrição.');

                    return;
                }
                const result = data['result'];
                if (!isPlainObject(result) || (result['status'] !== 'enrolled' && result['status'] !== 'reactivated')
                    || (result['courseid'] !== undefined && result['courseid'] !== null && Number(result['courseid']) !== courseId)) {
                    fail('O Painel não confirmou a inscrição no curso solicitado.');

                    return;
                }

                if (data['dashboard'] !== undefined) {
                    this.saveDashboard(data['dashboard'], scope.owner);
                }

                finished = true;
                subscriber.next(result);
                subscriber.complete();
            });

            const exitSubscription = browser.on('exit').subscribe(() => {
                browserExited = true;
                if (!finished) {
                    fail('Autoinscrição cancelada.');
                }
            });
            const errorSubscription = browser.on('loaderror').subscribe((event) => {
                if (classifyPainelLoadError(event).ignorable) {
                    return;
                }
                fail('Não foi possível conectar ao Painel AVA.');
            });

            return () => {
                finished = true;
                scope.signal.removeEventListener('abort', cancel);
                window.clearTimeout(timeout);
                loadStartSubscription.unsubscribe();
                loadStopSubscription.unsubscribe();
                messageSubscription.unsubscribe();
                exitSubscription.unsubscribe();
                errorSubscription.unsubscribe();
                if (!browserExited && CoreOpener.getInAppBrowserInstance() === browser) {
                    try {
                        browser.close();
                    } catch {
                        // A janela nativa pode já ter fechado.
                    }
                }
            };
        });
    }

    /** Retorna os diários já obtidos pela sessão web do Painel. */
    getDiarios(): Observable<{ raw: unknown; topKeys: string[]; diarios: PainelAvaDiarioRaw[] }> {
        const raw = this.getDashboard();
        if (raw === null) {
            return throwError(() => new Error('Sessão/dados do Painel AVA ausentes.'));
        }
        const extracted = extractDiariosList(raw);
        return of({ raw, topKeys: extracted.topKeys, diarios: extracted.diarios });
    }

    inspectDiarios(): Observable<PainelAvaV1Result> {
        return this.getDiarios().pipe(map((payload) => {
            const propertyUnion = new Set<string>();
            payload.diarios.forEach((diario) => Object.keys(diario).forEach((key) => propertyUnion.add(key)));
            const diariosResumo = payload.diarios.map((diario, index) => ({
                _index: index,
                _keys: Object.keys(diario),
                ...pickExistingInterest(diario),
            }));
            return {
                baseUrl: PAINEL_AVA_CONFIG.baseUrl,
                authenticatePath: 'OAuth web SUAP',
                diariosUrl: `${PAINEL_AVA_CONFIG.baseUrl}${PAINEL_AVA_CONFIG.diariosPath}`,
                usernameHint: '(sessão web Painel AVA)',
                tokenStored: false,
                profileKeys: [],
                responseTopKeys: payload.topKeys,
                diariosCount: payload.diarios.length,
                diarioPropertyUnion: Array.from(propertyUnion).sort(),
                diarios: payload.diarios,
                diariosResumo,
            };
        }));
    }

    /** Guarda somente os dados de perfil necessários ao Painel/identidade. */
    private saveProfile(profile: Record<string, unknown> | null): void {
        // A captura resumida do HTML nao deve substituir o perfil completo do SUAP.
        const oauth = readOAuthProfile();
        if (oauth) {
            if (profile && typeof profile['_profile_origin'] === 'string') {
                refreshSavedProfileNames(profile, `${profile['_profile_origin']}/api/v2/usuario/info/`,
                    PAINEL_AVA_CONFIG.baseUrl, true);
            }
            profile = readOAuthProfile()?.profile || oauth.profile;
        }
        if (!profile) {
            // Evita reutilizar perfil antigo (ex.: scraping anterior com nome de disciplina).
            sessionStorage.removeItem(PAINEL_PROFILE_KEY);
            localStorage.removeItem(PAINEL_PROFILE_KEY);

            return;
        }

        try {
            const serialized = JSON.stringify(minimizePersistedProfile(profile));
            sessionStorage.setItem(PAINEL_PROFILE_KEY, serialized);
            localStorage.removeItem(PAINEL_PROFILE_KEY);

            const username = profileUsernameHint(profile, '').trim();
            if (username) {
                sessionStorage.setItem('ifrn_username', username);
                localStorage.removeItem('ifrn_username');
            } else {
                // Limpa somente um valor antigo que tenha sido salvo a partir do nome
                // de exibição do próprio perfil. Não apaga matrícula/CPF válido de
                // outros fluxos de autenticação.
                const current = (sessionStorage.getItem('ifrn_username') || '').trim().toLowerCase();
                const displayNames = [
                    profile['nome_usual'],
                    profile['nome_social'],
                    profile['nome_registro'],
                    profile['nome'],
                    profile['display_name'],
                ]
                    .filter((value): value is string => typeof value === 'string' && !!value.trim())
                    .map((value) => value.trim().toLowerCase());

                if (current && displayNames.includes(current)) {
                    sessionStorage.removeItem('ifrn_username');
                    localStorage.removeItem('ifrn_username');
                }
            }
        } catch {
            sessionStorage.removeItem(PAINEL_PROFILE_KEY);
            localStorage.removeItem(PAINEL_PROFILE_KEY);
        }
    }

    private saveDashboard(raw: unknown, ownerUsername?: string): void {
        try {
            const serialized = JSON.stringify(sanitizePersistedDashboard(raw));
            sessionStorage.setItem(PainelAvaService.DASHBOARD_KEY, serialized);
            // O painel contém dados acadêmicos pessoais; não o persistir entre sessões do WebView.
            localStorage.removeItem(PainelAvaService.DASHBOARD_KEY);
            const owner = (ownerUsername || sessionStorage.getItem('ifrn_username') || '').trim().toLowerCase();

            if (owner) {
                sessionStorage.setItem(PainelAvaService.OWNER_KEY, owner);
                localStorage.removeItem(PainelAvaService.OWNER_KEY);
            } else {
                sessionStorage.removeItem(PainelAvaService.OWNER_KEY);
                localStorage.removeItem(PainelAvaService.OWNER_KEY);
            }
        } catch {
            sessionStorage.removeItem(PainelAvaService.DASHBOARD_KEY);
            localStorage.removeItem(PainelAvaService.DASHBOARD_KEY);
            sessionStorage.removeItem(PainelAvaService.OWNER_KEY);
            localStorage.removeItem(PainelAvaService.OWNER_KEY);
        }
    }

    getDashboard(): unknown | null {
        if (hasOAuthProfileMode()) {
            return readOAuthDashboard();
        }
        let raw = sessionStorage.getItem(PainelAvaService.DASHBOARD_KEY);
        if (!raw) {
            localStorage.removeItem(PainelAvaService.DASHBOARD_KEY);
        }
        if (!raw) {
            return null;
        }

        // Descarta dashboard de outro IFRN-id (troca de conta sem logout limpo).
        const owner = (sessionStorage.getItem(PainelAvaService.OWNER_KEY) || '').trim().toLowerCase();
        const current = (sessionStorage.getItem('ifrn_username') || '').trim().toLowerCase();

        if (owner && current && owner !== current) {
            this.clearSession();

            return null;
        }

        if (owner && !sessionStorage.getItem(PainelAvaService.OWNER_KEY)) {
            sessionStorage.setItem(PainelAvaService.OWNER_KEY, owner);
        }
        if (current && !sessionStorage.getItem('ifrn_username')) {
            sessionStorage.setItem('ifrn_username', current);
        }

        try {
            return JSON.parse(raw) as unknown;
        } catch {
            sessionStorage.removeItem(PainelAvaService.DASHBOARD_KEY);
            localStorage.removeItem(PainelAvaService.DASHBOARD_KEY);

            return null;
        }
    }

    hasDashboard(): boolean {
        return this.getDashboard() !== null;
    }

    /** Reidrata dados acadêmicos apenas nesta sessão após confirmação da identidade na sessão web. */
    async restoreDashboardForCurrentIdentity(): Promise<boolean> {
        const expected = readOAuthProfile();
        if (!expected) {
            return false;
        }
        try {
            const result = await firstValueFrom(this.authenticateWithBrowser({ reuseSession: true, readOnly: true }));
            const owner = String(result.diagnosticOwner || profileUsernameHint(result.diagnosticProfile || null, '')).trim().toLowerCase();
            const current = readOAuthProfile();
            if (!result.diagnosticDashboard || owner !== expected.identity.trim().toLowerCase()
                    || current?.identity !== expected.identity || current.expiresAt !== expected.expiresAt) {
                return false;
            }
            this.saveDashboard(result.diagnosticDashboard, expected.identity);
            this.saveProfile(result.diagnosticProfile || expected.profile);

            return true;
        } catch {
            return false;
        }
    }

    clearSession(): void {
        this.stopProfileRefresh();
        this.enrolmentController?.abort();
        this.enrolmentController = undefined;
        sessionStorage.removeItem(PainelAvaService.DASHBOARD_KEY);
        localStorage.removeItem(PainelAvaService.DASHBOARD_KEY);
        sessionStorage.removeItem(PainelAvaService.OWNER_KEY);
        localStorage.removeItem(PainelAvaService.OWNER_KEY);
        sessionStorage.removeItem(PAINEL_TOKEN_KEY);
        localStorage.removeItem(PAINEL_TOKEN_KEY);
        sessionStorage.removeItem(PAINEL_PROFILE_KEY);
        localStorage.removeItem(PAINEL_PROFILE_KEY);
    }

    // Compatibilidade temporária com código antigo do mobilemoodle.
    getToken(): string | null {
        return null;
    }

    hasValidToken(): boolean {
        return false;
    }

    getProfile(): Record<string, unknown> | null {
        let raw = sessionStorage.getItem(PAINEL_PROFILE_KEY);
        if (!raw) {
            localStorage.removeItem(PAINEL_PROFILE_KEY);
        }

        if (!raw) {
            return null;
        }

        try {
            const parsed = JSON.parse(raw) as unknown;

            return isPlainObject(parsed) ? parsed : null;
        } catch {
            sessionStorage.removeItem(PAINEL_PROFILE_KEY);
            localStorage.removeItem(PAINEL_PROFILE_KEY);

            return null;
        }
    }

    static readonly TOKEN_KEY = PAINEL_TOKEN_KEY;
    static readonly PROFILE_KEY = PAINEL_PROFILE_KEY;
    static readonly DASHBOARD_KEY = 'ifrn_painel_dashboard';
    /** IFRN-id dono do dashboard em sessionStorage (evita reuso entre contas). */
    static readonly OWNER_KEY = 'ifrn_painel_owner';
}
