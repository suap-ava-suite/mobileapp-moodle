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

import { Injectable, inject, signal } from '@angular/core';
import { CoreSiteIdentityProvider, TypeOfLogin } from '@classes/sites/unauthenticated-site';
import { LOGIN_SSO_LAUNCH_DATA } from '@features/login/constants';
import { CoreLoginHelper } from '@features/login/services/login-helper';
import { CoreConfig } from '@services/config';
import { CoreSites } from '@services/sites';
import { CoreSitesFactory } from '@services/sites-factory';
import { CoreEvents } from '@static/events';
import { CoreConstants } from '@/core/constants';
import { CoreOpener } from '@static/opener';
import { openEntry } from '../navigation/navigation-policy';
import { NativePainelModel } from '../painel/painel-native-model';
import { AuthService } from '../services_mobile/auth.service';
import { AbertoLab } from './aberto-lab';

const origin = 'https://aberto.ava.ifrn.edu.br';

/**
 * Accept only providers advertised by the selected installation.
 *
 * @param provider Moodle provider.
 * @returns Whether Moodle can launch this provider.
 */
export function isOpenProvider(provider: CoreSiteIdentityProvider): boolean {
    try {
        const url = new URL(provider.url);

        return !!provider.name && url.origin === origin && !url.username && !url.password &&
            url.pathname === '/auth/oauth2/login.php' && url.searchParams.getAll('id').length === 1 &&
            /^[1-9]\d*$/.test(url.searchParams.get('id') ?? '');
    } catch {
        return false;
    }
}

/** One in-memory context across Ionic page recreation. The Moodle URL handler owns the callback. */
@Injectable({ providedIn: 'root' })
export class AbertoEntry {

    readonly panel = signal<NativePainelModel | null>(null);
    readonly busy = signal(false);
    readonly waiting = signal(false);
    readonly error = signal('');
    readonly providers = signal<CoreSiteIdentityProvider[]>([]);
    readonly form = signal<TypeOfLogin | undefined>(undefined);
    readonly signedIn = signal(false);
    private readonly adapter = new AbertoLab();
    private observers: { off(): void }[] = [];
    private generation = 0;
    private launch = '';
    private timeout?: ReturnType<typeof setTimeout>;
    private site?: ReturnType<typeof CoreSites.getCurrentSite>;

    private readonly auth = inject(AuthService);

    async catalog(): Promise<void> {
        try {
            await CoreOpener.openInBrowser(origin + '/', { showBrowserWarning: false });
        } catch {
            this.error.set('Não foi possível abrir o catálogo. Tente novamente.');
        }
    }

    async discover(): Promise<void> {
        if (this.busy() || this.waiting() || this.signedIn()) {
            return;
        }
        const generation = ++this.generation;
        this.busy.set(true);
        this.error.set('');
        this.form.set(undefined);
        this.providers.set([]);
        try {
            const config = await CoreSitesFactory.makeUnauthenticatedSite(origin).getPublicConfig();
            if (config.wwwroot.replace(/\/$/, '') !== origin || !config.enablemobilewebservice ||
                    !await CoreLoginHelper.isSiteUrlAllowed(origin)) {
                throw new Error();
            }
            await CoreSites.checkApplication(config);
            if (generation !== this.generation) {
                return;
            }
            const providers = (config.identityproviders ?? []).filter(isOpenProvider);
            this.providers.set(providers);
            if (config.showloginform && [TypeOfLogin.BROWSER, TypeOfLogin.EMBEDDED].includes(config.typeoflogin)) {
                this.form.set(config.typeoflogin);
            }
            if (!providers.length && !this.form()) {
                throw new Error();
            }
        } catch {
            if (generation === this.generation) {
                this.error.set('Acesso móvel indisponível. Confira a conexão e tente novamente.');
            }
        } finally {
            if (generation === this.generation) {
                this.busy.set(false);
            }
        }
    }

    /**
     * Start the official Moodle flow. Never collect credentials in this component.
     *
     * @param provider Selected provider, or the official login form.
     */
    async login(provider?: CoreSiteIdentityProvider): Promise<void> {
        const form = this.form();
        if (this.busy() || this.waiting() || this.signedIn() ||
                (provider ? !this.providers().includes(provider) || !isOpenProvider(provider) : !this.form())) {
            return;
        }
        if (this.auth.isAuthenticated() || CoreSites.isLoggedIn()) {
            this.error.set('Saia da conta ativa antes de entrar no AVA Aberto.');

            return;
        }

        const generation = ++this.generation;
        const attempt = this.adapter.select('aberto');
        if (!attempt) {
            return;
        }
        this.busy.set(true);
        this.error.set('');
        this.launch = crypto.randomUUID();
        const redirect = { redirectOptions: { params: { abertoAttempt: this.launch } } };
        let returned: Promise<boolean> | undefined;
        const observe = (url: string): void => {
            if (generation === this.generation && url.startsWith(CoreConstants.CONFIG.customurlscheme + '://token=')) {
                // Check ownership before the native handler consumes the one-use launch data.
                returned ??= this.ownsLaunch(this.launch);
            }
        };
        openEntry.active = true;
        this.observers.push(
            CoreEvents.on(CoreEvents.APP_LAUNCHED_URL, event => observe(event.url)),
            CoreEvents.on(CoreEvents.IAB_LOAD_START, event => observe(event.url)),
            CoreEvents.on(CoreEvents.LOGIN, event => {
                if (returned && this.generation === generation) {
                    void returned.then(owned => {
                        if (generation !== this.generation) {
                            return;
                        }
                        if (owned) {
                            void this.accept(attempt, event.siteId);
                        } else {
                            void this.cancel('O retorno não corresponde ao acesso iniciado.');
                        }
                    });
                }
            }),
        );
        try {
            if (provider) {
                if (!await CoreLoginHelper.openBrowserForOAuthLogin(origin, provider, undefined, redirect)) {
                    throw new Error();
                }
            } else if (form) {
                await CoreLoginHelper.openBrowserForSSOLogin(origin, form, undefined, undefined, redirect);
            }
            if (generation !== this.generation) {
                return;
            }
            if (!returned && !await this.ownsLaunch(this.launch)) {
                throw new Error();
            }
            if (generation !== this.generation) {
                return;
            }
            this.busy.set(false);
            this.waiting.set(true);
            this.timeout = setTimeout(() => {
                if (generation === this.generation) {
                    void this.cancel('Tempo de espera encerrado. Tente novamente.');
                }
            }, 300000);
        } catch {
            if (this.generation === generation) {
                await this.cancel('Não foi possível iniciar o acesso ao AVA Aberto.');
            }
        }
    }

    private async ownsLaunch(launch: string): Promise<boolean> {
        try {
            const data = JSON.parse(await CoreConfig.get<string>(LOGIN_SSO_LAUNCH_DATA, '{}'));

            return !!launch && data?.siteUrl === origin && data.redirectOptions?.params?.abertoAttempt === launch;
        } catch {
            return false;
        }
    }

    private clearObservers(): void {
        clearTimeout(this.timeout);
        this.observers.splice(0).forEach(observer => observer.off());
    }

    private async accept(attempt: symbol, id: string): Promise<void> {
        const site = CoreSites.getCurrentSite();
        if (!site || !id || site.getId() !== id || site.getURL().replace(/\/$/, '') !== origin ||
                this.auth.isAuthenticated() || site.isLoggedOut()) {
            await this.cancel('Não foi possível confirmar a conta do AVA Aberto.');

            return;
        }
        const generation = ++this.generation;
        this.clearObservers();
        this.launch = '';
        this.waiting.set(false);
        this.busy.set(true);
        this.site = site;
        this.signedIn.set(true);
        this.observers.push(
            CoreEvents.on(CoreEvents.LOGOUT, () => this.reset()),
            CoreEvents.on(CoreEvents.LOGIN, () => this.reset()),
            CoreEvents.on(CoreEvents.SESSION_EXPIRED, () => this.reset(), id),
        );
        try {
            const panel = await this.adapter.afterNativeLogin(attempt, id);
            if (generation === this.generation) {
                this.panel.set(panel);
            }
        } catch {
            if (generation === this.generation) {
                this.error.set('Não foi possível validar o perfil e as inscrições. Saia e entre novamente.');
            }
        } finally {
            if (generation === this.generation) {
                this.busy.set(false);
            }
        }
    }

    /**
     * Recheck the current account and enrolment before opening a course or refreshing.
     *
     * @param courseId Target course, omitted for a refresh.
     */
    async load(courseId?: number): Promise<void> {
        if (this.busy() || !this.panel()) {
            return;
        }
        const generation = this.generation;
        this.busy.set(true);
        this.error.set('');
        try {
            if (courseId !== undefined) {
                openEntry.courseId = courseId;
                await this.adapter.open(courseId);
            } else {
                openEntry.courseId = 0;
                const data = await this.adapter.refresh();
                if (generation === this.generation) {
                    this.panel.set(data);
                }
            }
        } catch {
            if (generation === this.generation) {
                openEntry.courseId = 0;
                this.panel.set(null);
                this.error.set('Não foi possível confirmar o acesso. Confira a conexão e entre novamente.');
            }
        } finally {
            if (generation === this.generation) {
                this.busy.set(false);
            }
        }
    }

    private reset(): void {
        this.generation++;
        this.clearObservers();
        this.adapter.select('institucional');
        this.panel.set(null);
        this.site = undefined;
        this.signedIn.set(false);
        this.waiting.set(false);
        this.busy.set(false);
        this.error.set('');
        this.launch = '';
        openEntry.courseId = 0;
        openEntry.active = false;
    }

    /**
     * Cancel only the Moodle launch owned by this instance.
     *
     * @param message Optional recovery message.
     */
    async cancel(message = ''): Promise<void> {
        if (this.signedIn()) {
            return;
        }
        const launch = this.launch;
        this.reset();
        this.error.set(message);
        if (launch) {
            this.busy.set(true);
            try {
                const data = JSON.parse(await CoreConfig.get<string>(LOGIN_SSO_LAUNCH_DATA, '{}'));
                if (data?.siteUrl === origin && data.redirectOptions?.params?.abertoAttempt === launch) {
                    await CoreConfig.delete(LOGIN_SSO_LAUNCH_DATA);
                }
            } catch {
                this.error.set('Não foi possível confirmar o cancelamento.');
            } finally {
                this.busy.set(false);
            }
        }
    }

    async logout(): Promise<void> {
        if (this.busy() || !this.signedIn()) {
            return;
        }
        if (!this.site || this.site !== CoreSites.getCurrentSite()) {
            this.reset();

            return;
        }
        this.busy.set(true);
        this.panel.set(null);
        try {
            await CoreSites.logout({ forceLogout: true, removeAccount: false, redirectPath: '/login/marketplace-ifrn' });
            if (CoreSites.getCurrentSite() === this.site && this.site) {
                throw new Error();
            }
            this.reset();
        } catch {
            this.error.set('Não foi possível sair. Tente novamente.');
            this.busy.set(false);
        }
    }

}
