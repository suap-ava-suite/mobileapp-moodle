/* eslint-disable header/header */
import { inject, Injectable, NgZone } from '@angular/core';
import { CoreOpener } from '@static/opener';
import { AuthService } from './auth.service';
import { GovBrBrowserService, isGovBrAuthorizationUrl } from './govbr-browser.service';
import { classifyInAppBrowserLoadError, type InAppBrowserLoadErrorEvent } from './inappbrowser-load-error';
import { PainelAvaService } from './painel-ava.service';
import { readOAuthProfile } from '../mobilemoodle/core_mobile/oauth-profile';
import { PAINEL_AVA_CONFIG } from './painel-ava.config';

export const SUAP_PROFILE_URL = 'https://suap.ifrn.edu.br/comum/minha_conta/';

export interface InternalBrowserPage {
    title: string;
    url: string;
    allowedHosts: readonly string[];
    /** URLs exatas, usadas somente para redirecionadores conhecidos como links curtos. */
    allowedUrls?: readonly string[];
    /** Mantém a página oculta até confirmar a identidade da sessão web SUAP. */
    requireIdentity?: boolean;
}

export const SUAP_PROFILE_PAGE: InternalBrowserPage = {
    title: 'Perfil SUAP',
    url: SUAP_PROFILE_URL,
    allowedHosts: ['suap.ifrn.edu.br'],
    requireIdentity: true,
};

export interface SuapProfileBrowserHandlers {
    onReady: () => void;
    onError: (message: string) => void;
    onExit: () => void;
}

interface BrowserSubscription {
    unsubscribe: () => void;
}

type SuapProfileBrowser = ReturnType<typeof CoreOpener.openInApp>;

interface BrowserAttempt {
    id: number;
    page: InternalBrowserPage;
    expectedIdentity?: string;
    probeNonce?: string;
    trustedOrigin?: string;
    identityProbePending?: boolean;
    identityProbeTimer?: ReturnType<typeof setTimeout>;
    browser?: SuapProfileBrowser;
    handlers: SuapProfileBrowserHandlers;
    subscriptions: BrowserSubscription[];
    shown: boolean;
    terminal: boolean;
    govRedirect?: string;
    releaseBrowserLease?: () => void;
    cancelRecoveryTimer?: ReturnType<typeof setTimeout>;
}

const PROFILE_CANCEL_RECOVERY_TIMEOUT_MS = 10000;
const PROFILE_IDENTITY_TIMEOUT_MS = 10000;
const SUAP_ORIGIN = 'https://suap.ifrn.edu.br';

function createProbeNonce(): string {
    if (!window.crypto?.getRandomValues) {
        throw new Error('CSPRNG unavailable');
    }
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);

    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Aceita somente navegações HTTPS do host oficial do SUAP.
 *
 * @param candidate URL que será verificada antes da navegação.
 * @returns Se o destino pertence ao host oficial do SUAP.
 */
export function isAllowedSuapProfileNavigation(candidate: string): boolean {
    return isAllowedInternalBrowserNavigation(candidate, SUAP_PROFILE_PAGE);
}

/**
 * Valida HTTPS somente para hosts ou URLs exatas configuradas pelo aplicativo.
 *
 * @param candidate URL recebida do InAppBrowser.
 * @param page Configuração local da página aberta.
 * @returns Se o destino está autorizado pela configuração local.
 */
export function isAllowedInternalBrowserNavigation(candidate: string, page: InternalBrowserPage): boolean {
    if (typeof candidate !== 'string' || !candidate || candidate.length > 8192 || candidate !== candidate.trim()) {
        return false;
    }

    for (let index = 0; index < candidate.length; index++) {
        const code = candidate.charCodeAt(index);
        if (code <= 0x1f || code === 0x7f) {
            return false;
        }
    }

    try {
        const url = new URL(candidate);
        const secureWebUrl = url.protocol === 'https:'
            && !url.username
            && !url.password
            && (!url.port || url.port === '443');
        if (!secureWebUrl) {
            return false;
        }

        const host = url.hostname.toLowerCase();
        if (page.allowedHosts.some(allowedHost => host === allowedHost.toLowerCase())) {
            return true;
        }

        return page.allowedUrls?.some(allowedUrl => {
            try {
                return new URL(allowedUrl).href === url.href;
            } catch {
                return false;
            }
        }) ?? false;
    } catch {
        return false;
    }
}

/**
 * Gerencia as páginas autorizadas do Painel e do Perfil SUAP em um InAppBrowser interno.
 * Não copia cookies, não lê conteúdo remoto e não envia a navegação ao Chrome.
 */
@Injectable({ providedIn: 'root' })
export class SuapProfileBrowserService {

    private attempt?: BrowserAttempt;
    private nextAttemptId = 0;
    private secureGovBrowserOpening = false;

    private readonly zone = inject(NgZone);
    private readonly authService = inject(AuthService);
    private readonly govBrBrowser = inject(GovBrBrowserService);
    private readonly painelAva = inject(PainelAvaService);

    open(handlers: SuapProfileBrowserHandlers): void {
        this.openPage(SUAP_PROFILE_PAGE, handlers);
    }

    openPage(page: InternalBrowserPage, handlers: SuapProfileBrowserHandlers): void {
        if (!isAllowedInternalBrowserNavigation(page.url, page)) {
            this.run(() => handlers.onError('O endereço solicitado não está autorizado para abertura interna.'));

            return;
        }

        if (this.attempt || this.secureGovBrowserOpening) {
            this.run(() => handlers.onError('Já existe uma página aberta dentro do aplicativo.'));

            return;
        }

        let expectedIdentity: string | undefined;
        let probeNonce: string | undefined;
        if (page.requireIdentity) {
            expectedIdentity = this.currentIdentity();
            if (!expectedIdentity) {
                this.run(() => handlers.onError('Não foi possível confirmar a conta ativa. Entre novamente no SUAP e tente abrir o perfil.'));

                return;
            }
            try {
                probeNonce = createProbeNonce();
            } catch {
                this.run(() => handlers.onError('Não foi possível validar a sessão SUAP com segurança. Tente novamente.'));

                return;
            }
        }

        const attempt: BrowserAttempt = {
            id: ++this.nextAttemptId,
            page,
            expectedIdentity,
            probeNonce,
            handlers,
            subscriptions: [],
            shown: false,
            terminal: false,
        };
        this.attempt = attempt;
        void this.prepareBrowser(attempt);
    }

    /**
     * Aguarda a liberação do navegador nativo compartilhado antes de abrir a página solicitada.
     *
     * @param attempt Requisição interativa do navegador que detém a reserva.
     * @returns Resolve após abrir ou descartar uma requisição substituída.
     */
    private async prepareBrowser(attempt: BrowserAttempt): Promise<void> {
        const { page } = attempt;
        try {
            // A atualização de perfil usa o mesmo plugin nativo e pode substituir esta janela
            // sem disparar evento de saída. Drena-a primeiro e bloqueia novas atualizações até o fechamento.
            const release = await this.painelAva.acquireInAppBrowserLease();
            if (!this.isCurrent(attempt) || attempt.terminal) {
                release();

                return;
            }
            attempt.releaseBrowserLease = release;
            attempt.browser = CoreOpener.openInApp(page.url, {
                beforeload: 'get',
                clearcache: 'no',
                clearsessioncache: 'no',
                cleardata: 'no',
                hidden: 'yes',
                // Usa o layout Android IFRN de insets já aplicado ao login SUAP.
                ifrnlayoutfullscreen: 'yes',
                location: 'yes',
                footer: 'no',
                toolbarcolor: '#1351b4',
                navigationbuttoncolor: '#ffffff',
                hardwareback: 'yes',
            });

            this.subscribe(attempt, 'beforeload', event => {
                this.clearCancelRecoveryTimer(attempt);
                this.handleNavigation(attempt, event.url, true);
            });
            this.subscribe(attempt, 'loadstart', event => {
                this.clearCancelRecoveryTimer(attempt);
                this.clearIdentityProbeTimer(attempt);
                attempt.trustedOrigin = undefined;
                attempt.identityProbePending = false;
                this.handleNavigation(attempt, event.url, false);
            });
            this.subscribe(attempt, 'loadstop', event => {
                this.clearCancelRecoveryTimer(attempt);
                if (page.requireIdentity) {
                    this.verifyProfileIdentity(attempt, event.url);

                    return;
                }
                this.handleLoadStop(attempt, event.url);
            });
            this.subscribe(attempt, 'message', event => this.handleIdentityMessage(attempt, event));
            this.subscribe(attempt, 'loaderror', event => {
                if (typeof classifyInAppBrowserLoadError === 'function' && classifyInAppBrowserLoadError(event).ignorable) {
                    if (!attempt.shown && !attempt.cancelRecoveryTimer && !attempt.terminal) {
                        attempt.cancelRecoveryTimer = setTimeout(() => {
                            attempt.cancelRecoveryTimer = undefined;
                            this.fail(
                                attempt,
                                `Não foi possível carregar ${page.title}. Verifique a conexão e tente novamente.`,
                            );
                        }, PROFILE_CANCEL_RECOVERY_TIMEOUT_MS);
                    }

                    return;
                }
                this.fail(
                    attempt,
                    `Não foi possível carregar ${page.title}. Verifique a conexão e tente novamente.`,
                );
            });
            this.subscribe(attempt, 'exit', () => this.finish(attempt));
        } catch {
            this.fail(attempt, `Não foi possível abrir ${page.title} dentro do aplicativo.`);
        }
    }

    close(): void {
        const attempt = this.attempt;
        if (!attempt || attempt.terminal) {
            return;
        }

        attempt.terminal = true;
        if (!attempt.browser) {
            this.finish(attempt);

            return;
        }
        try {
            attempt.browser.close();
        } catch {
            this.finish(attempt);
        }
    }

    private subscribe(
        attempt: BrowserAttempt,
        eventName: string,
        callback: (event: InAppBrowserLoadErrorEvent & { url: string; data?: unknown; origin?: string }) => void,
    ): void {
        if (!attempt.browser) {
            return;
        }

        attempt.subscriptions.push(attempt.browser.on(eventName).subscribe(event => {
            if (this.isCurrent(attempt) && (!attempt.terminal || eventName === 'exit')) {
                callback(event);
            }
        }));
    }

    private handleNavigation(attempt: BrowserAttempt, url: string, paused: boolean): void {
        if (!url) {
            this.fail(attempt, 'A página solicitou um endereço inválido.');

            return;
        }

        if (isAllowedInternalBrowserNavigation(url, attempt.page)) {
            if (paused) {
                attempt.browser?._loadAfterBeforeload(url);
            }

            return;
        }

        if (isGovBrAuthorizationUrl(url)) {
            this.handoffToSecureGovBrowser(attempt, url);

            return;
        }

        this.fail(attempt, `${attempt.page.title} tentou abrir um endereço não autorizado.`);
    }

    private handleLoadStop(attempt: BrowserAttempt, url: string): void {
        if (!isAllowedInternalBrowserNavigation(url, attempt.page)) {
            this.handleNavigation(attempt, url, false);

            return;
        }

        if (attempt.shown) {
            return;
        }

        attempt.shown = true;
        try {
            attempt.browser?.show();
            this.run(() => attempt.handlers.onReady());
        } catch {
            this.fail(attempt, `Não foi possível exibir ${attempt.page.title} dentro do aplicativo.`);
        }
    }

    private currentIdentity(): string {
        const oauthIdentity = readOAuthProfile()?.identity;
        const username = oauthIdentity || this.authService.getUsername() || '';

        return username.trim().toLowerCase();
    }

    private verifyProfileIdentity(attempt: BrowserAttempt, url: string): void {
        if (!this.isCurrent(attempt) || attempt.terminal || attempt.shown) {
            return;
        }
        let origin = '';
        try {
            origin = new URL(url).origin;
        } catch {
            this.fail(attempt, 'Não foi possível confirmar a identidade da sessão do Perfil SUAP.');

            return;
        }
        if (!isAllowedSuapProfileNavigation(url) || origin !== SUAP_ORIGIN) {
            this.fail(attempt, 'Não foi possível confirmar a identidade da sessão do Perfil SUAP.');

            return;
        }
        attempt.trustedOrigin = SUAP_ORIGIN;
        if (attempt.identityProbePending) {
            return;
        }
        attempt.identityProbePending = true;
        const script = `(function(){var nonce=${JSON.stringify(attempt.probeNonce)};var endpoint=${JSON.stringify(PAINEL_AVA_CONFIG.suapEuPath)};function send(identity){window.webkit.messageHandlers.cordova_iab.postMessage(JSON.stringify({type:'ifrn-suap-profile-identity',nonce:nonce,identity:identity||''}));}fetch(endpoint,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'follow',headers:{'Accept':'application/json'}}).then(function(response){var contentType=response.headers.get('content-type')||'';if(!response.ok||new URL(response.url).origin!==location.origin||contentType.indexOf('application/json')===-1){return null;}return response.json();}).then(function(profile){if(!profile||typeof profile!=='object'){send('');return;}send(String(profile.identificacao||profile.matricula||profile.username||'').trim());}).catch(function(){send('');});})();`;
        attempt.identityProbeTimer = setTimeout(() => {
            attempt.identityProbeTimer = undefined;
            this.fail(attempt, 'Não foi possível confirmar a identidade da sessão do Perfil SUAP. Tente novamente.');
        }, PROFILE_IDENTITY_TIMEOUT_MS);
        void Promise.resolve(attempt.browser?.executeScript({ code: script })).catch(() => {
            this.fail(attempt, 'Não foi possível validar a sessão SUAP com segurança. Tente novamente.');
        });
    }

    private handleIdentityMessage(
        attempt: BrowserAttempt,
        event: InAppBrowserLoadErrorEvent & { url: string; data?: unknown; origin?: string },
    ): void {
        if (!this.isCurrent(attempt) || attempt.terminal || !attempt.page.requireIdentity || !attempt.identityProbePending
                || attempt.trustedOrigin !== SUAP_ORIGIN || (event.origin && event.origin !== SUAP_ORIGIN)) {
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
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            return;
        }
        const payload = data as Record<string, unknown>;
        if (payload['type'] !== 'ifrn-suap-profile-identity' || payload['nonce'] !== attempt.probeNonce) {
            return;
        }
        this.clearIdentityProbeTimer(attempt);
        attempt.identityProbePending = false;
        const expected = this.currentIdentity();
        const actual = typeof payload['identity'] === 'string' ? payload['identity'].trim().toLowerCase() : '';
        if (!expected || expected !== attempt.expectedIdentity || actual !== expected) {
            this.fail(attempt, 'A sessão aberta no SUAP pertence a uma conta diferente. O Perfil não foi exibido; autentique-se novamente.');

            return;
        }
        this.handleLoadStop(attempt, SUAP_PROFILE_URL);
    }

    private handoffToSecureGovBrowser(attempt: BrowserAttempt, url: string): void {
        if (attempt.govRedirect || !this.isCurrent(attempt)) {
            return;
        }

        attempt.govRedirect = url;
        attempt.terminal = true;
        try {
            attempt.browser?.close();
        } catch {
            this.finish(attempt);
        }
    }

    private finish(attempt: BrowserAttempt): void {
        if (!this.isCurrent(attempt)) {
            return;
        }

        const govRedirect = attempt.govRedirect;
        this.dispose(attempt);

        if (govRedirect) {
            this.openSecureGovBrowser(govRedirect, attempt.handlers, attempt.page.title);

            return;
        }

        this.run(() => attempt.handlers.onExit());
    }

    private openSecureGovBrowser(url: string, handlers: SuapProfileBrowserHandlers, pageTitle: string): void {
        this.secureGovBrowserOpening = true;
        const returned = (): void => {
            this.secureGovBrowserOpening = false;
            this.run(() => handlers.onError(
                `O SUAP solicitou autenticação Gov.br. Ao voltar, tente abrir ${pageTitle} novamente.`,
            ));
        };

        void this.govBrBrowser.open(url, returned)
            .catch(() => {
                this.secureGovBrowserOpening = false;
                this.run(() => handlers.onError(
                    'Não foi possível abrir a autenticação segura do Gov.br. Tente novamente pelo SUAP.',
                ));
            });
    }

    private fail(attempt: BrowserAttempt, message: string): void {
        if (!this.isCurrent(attempt) || attempt.terminal) {
            return;
        }

        attempt.terminal = true;
        this.run(() => attempt.handlers.onError(message));
        if (!attempt.browser) {
            this.finish(attempt);

            return;
        }

        try {
            attempt.browser.close();
        } catch {
            this.finish(attempt);
        }
    }

    private clearCancelRecoveryTimer(attempt: BrowserAttempt): void {
        if (attempt.cancelRecoveryTimer) {
            clearTimeout(attempt.cancelRecoveryTimer);
            attempt.cancelRecoveryTimer = undefined;
        }
    }

    private clearIdentityProbeTimer(attempt: BrowserAttempt): void {
        if (attempt.identityProbeTimer) {
            clearTimeout(attempt.identityProbeTimer);
            attempt.identityProbeTimer = undefined;
        }
    }

    private dispose(attempt: BrowserAttempt): void {
        this.clearCancelRecoveryTimer(attempt);
        this.clearIdentityProbeTimer(attempt);
        attempt.subscriptions.forEach(subscription => subscription.unsubscribe());
        attempt.subscriptions = [];
        attempt.releaseBrowserLease?.();
        attempt.releaseBrowserLease = undefined;
        if (this.attempt === attempt) {
            this.attempt = undefined;
        }
    }

    private isCurrent(attempt: BrowserAttempt): boolean {
        return this.attempt === attempt && attempt.id === this.nextAttemptId;
    }

    private run(callback: () => void): void {
        this.zone.run(callback);
    }

}
