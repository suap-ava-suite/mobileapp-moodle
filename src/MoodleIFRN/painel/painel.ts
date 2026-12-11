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

import { Component, OnInit, OnDestroy, inject, ViewChild, ElementRef, NgZone } from '@angular/core';
import { Router } from '@angular/router';
import { CoreSharedModule } from '@/core/shared.module';
import { CoreNavigator } from '@services/navigator';
import { CorePlatform } from '@services/platform';
import { CoreSites } from '@services/sites';
import { AuthService } from '@/MoodleIFRN/services_mobile/auth.service';
import { PainelAvaService } from '@/MoodleIFRN/services_mobile/painel-ava.service';
import { isCourseIndexPath, MoodleSiteService } from '@/MoodleIFRN/services_mobile/moodle-site.service';
import { resolveCourseSite } from '../mobilemoodle/core_mobile/course-target';
import { CoreAlerts } from '@services/overlays/alerts';
import { readPainelHostLayout } from '../navigation/painel-host-layout';
import { clearLogoutTransition, showLogoutTransition } from '../navigation/logout-transition';
import { reportSuapDuration } from '../services_mobile/suap-login-telemetry';
import {
    type InternalBrowserPage,
    SUAP_PROFILE_PAGE,
    SuapProfileBrowserService,
} from '../services_mobile/suap-profile-browser.service';
import { getPainelHelpLink } from '../services_mobile/painel-help-links';
import { PainelNativeComponent } from './painel-native';
import {
    buildNativePainelModel,
    type NativePainelCourse,
    type NativePainelGroup,
    type NativePainelModel,
} from './painel-native-model';
import { readOAuthProfile, type OAuthProfileSnapshot } from '../mobilemoodle/core_mobile/oauth-profile';
import { clearMoodleTeacherNameCache, loadMoodleTeacherNames } from './painel-course-teachers';
import { formatIfrnErrorMessage } from '../services_mobile/ifrn-error-message';
import { IfrnCalendarNavigationService } from '../academic-calendar/calendar-navigation.service';

export interface MoodleIfrnBridgeApi {
    openCourse: (courseId: number | string, courseName?: string, siteUrl?: string) => Promise<void>;
    openEnrol: (courseId: number | string, ambienteId?: number | string) => Promise<void>;
    goToMarketplace: () => Promise<void>;
    logout: () => Promise<void>;
}

interface MoodleTeacherRequest {
    key: string;
    dashboard: NativePainelModel;
    pending: boolean;
    result: Promise<ReadonlyMap<string, string>>;
}

interface PainelCourseOpeningAttempt {
    id: number;
    siteUrl: string;
    origin: AbortController;
}

@Component({
    selector: 'page-painel',
    templateUrl: './painel.html',
    styleUrls: ['./painel.scss'],
    imports: [CoreSharedModule, PainelNativeComponent],
    providers: [IfrnCalendarNavigationService],
})
export class PainelPage implements OnInit, OnDestroy {

    private readonly ngZone = inject(NgZone);
    private readonly router = inject(Router);
    private readonly authService = inject(AuthService);
    private readonly painelAva = inject(PainelAvaService);
    private readonly moodleSite = inject(MoodleSiteService);
    private readonly suapProfileBrowser = inject(SuapProfileBrowserService);
    private readonly calendar = inject(IfrnCalendarNavigationService, { optional: true });
    private openingCourse = false;
    private activeCourseOpening?: PainelCourseOpeningAttempt;
    private courseOpeningOrigin?: AbortController;
    private logoutInProgress = false;
    private bridgeApi?: MoodleIfrnBridgeApi;
    private painelStartedAt = 0;
    private painelFrameLoadReported = false;
    private destroyed = false;
    private initialProfilePending = true;
    private painelVisible = false;
    private nativeGroup: NativePainelGroup = 'diarios';
    private teacherRequest?: MoodleTeacherRequest;

    @ViewChild('painelFrame') painelFrame?: ElementRef<HTMLIFrameElement>;

    nativeDashboard: NativePainelModel | null = null;
    moodleTeacherNames: ReadonlyMap<string, string> | null = null;
    private hostAppearanceObserver?: MutationObserver;
    internalPageTitle = '';
    internalPageScreenOpen = false;
    internalPageLoading = false;
    internalPageError = '';
    private internalPageInBrowser = false;
    private currentInternalPage?: InternalBrowserPage;
    private hasEnteredPanel = false;

    ngOnInit(): void {
        this.painelStartedAt = performance.now();

        this.loadNativeDashboard();

        this.registerBridge();
        document.addEventListener('resume', this.onAppResume);
        void this.refreshProfileWhenPlatformIsReady().catch(() => undefined);
    }

    /** A revalidação usa o Cordova. O idioma do curso é preparado em paralelo. */
    private async refreshProfileWhenPlatformIsReady(): Promise<void> {
        await CorePlatform.ready();
        if (this.destroyed) {
            return;
        }

        await Promise.all([
            this.painelAva.refreshSavedProfile()
                .catch(() => false)
                .then(updated => this.applyProfileRefresh(updated)),
            this.moodleSite.preparePanelLanguage().catch(() => undefined),
        ]);
        const oauth = readOAuthProfile();
        if (oauth && !this.painelAva.hasDashboard()) {
            const restored = await this.painelAva.restoreDashboardForCurrentIdentity();
            if (restored && !this.destroyed && readOAuthProfile()?.identity === oauth.identity) {
                this.applyProfileRefresh(true);
            }
        }
    }

    /** Revalida o perfil ao voltar do segundo plano. */
    private onAppResume = (): void => {
        void this.painelAva.refreshSavedProfile()
            .catch(() => false)
            .then(updated => this.applyProfileRefresh(updated))
            .catch(() => undefined);
    };

    private applyProfileRefresh(updated: boolean): void {
        if (this.destroyed || this.logoutInProgress || (!this.initialProfilePending && !updated)) {
            return;
        }
        if (typeof this.authService?.isAuthenticated === 'function' && !this.authService.isAuthenticated()) {
            return;
        }
        this.ngZone.run(() => {
            this.initialProfilePending = false;
            this.reloadPainelFrame();
        });
    }

    private reloadPainelFrame(): void {
        // Nome mantido por compatibilidade com callbacks de retomada/perfil: a UI agora é Angular.
        this.loadNativeDashboard();
    }

    private loadNativeDashboard(): void {
        // getDashboard mantém as verificações de proprietário e expiração. Nenhum novo caminho de autenticação ou cache.
        const raw = this.painelAva.getDashboard();
        const oauth = readOAuthProfile();
        const dashboard = buildNativePainelModel(raw, oauth?.profile || this.painelAva.getProfile(), oauth?.identity);
        // Só o nome aguarda a primeira revalidação. A lista de disciplinas fica disponível.
        this.nativeDashboard = dashboard && this.initialProfilePending ? { ...dashboard, name: 'Estudante' } : dashboard;
        if (this.painelVisible && this.nativeDashboard && oauth) {
            this.fillMoodleTeacherNames(this.nativeDashboard, oauth);
        } else {
            this.clearMoodleTeacherNames();
        }
    }

    private clearMoodleTeacherNames(): void {
        this.teacherRequest = undefined;
        this.moodleTeacherNames = null;
    }

    /** Completa os nomes em segundo plano usando apenas a sessão Moodle da conta atual. */
    private fillMoodleTeacherNames(dashboard: NativePainelModel, oauth: OAuthProfileSnapshot): void {
        const courses = dashboard.groups[this.nativeGroup].filter(course => course.teacherNames === undefined && course.is_enrolled
            && course.moodle_course_id && course.moodle_site_url);
        if (!courses.length) {
            this.clearMoodleTeacherNames();

            return;
        }
        const key = JSON.stringify([oauth.identity, oauth.expiresAt, courses.map(course => course.key)]);
        const sameAccount = (): boolean => {
            if (!this.painelVisible || this.destroyed || this.logoutInProgress) {
                return false;
            }
            const current = readOAuthProfile();

            return current?.identity === oauth.identity && current.expiresAt === oauth.expiresAt;
        };
        const previousRequest = this.teacherRequest;
        if (previousRequest?.key === key) {
            // The pending result belongs to the latest dashboard built for this request.
            previousRequest.dashboard = dashboard;

            return;
        }

        this.clearMoodleTeacherNames();
        const request: MoodleTeacherRequest = {
            key,
            dashboard,
            pending: true,
            result: Promise.resolve().then(() => loadMoodleTeacherNames(
                courses,
                oauth.identity,
                () => this.teacherRequest === request && sameAccount(),
            )).catch(() => new Map<string, string>()),
        };
        this.teacherRequest = request;
        void request.result.then(names => {
            request.pending = false;
            if (!names.size || this.teacherRequest !== request || this.nativeDashboard !== request.dashboard || !sameAccount()) {
                return;
            }

            return this.ngZone.run(() => { this.moodleTeacherNames = names; });
        });
    }

    get nativeCourseOpening(): boolean {
        return this.openingCourse || this.logoutInProgress;
    }

    onNativeGroupChange(group: NativePainelGroup): void {
        this.nativeGroup = group;
        const dashboard = this.nativeDashboard;
        const oauth = readOAuthProfile();
        if (this.painelVisible && dashboard && oauth && dashboard.accountIdentity === oauth.identity) {
            this.fillMoodleTeacherNames(dashboard, oauth);
        } else {
            this.clearMoodleTeacherNames();
        }
    }

    async onNativeCourse(course: NativePainelCourse): Promise<void> {
        const id = course.moodle_course_id;
        if (!Number.isSafeInteger(id) || !id || id < 0 || !course.moodle_site_url || this.openingCourse) {
            return;
        }
        if (course.is_enrolled === false) {
            this.openingCourse = true;
            try {
                await this.handleOpenEnrol(id, course.ambiente?.id);
            } finally {
                this.openingCourse = false;
            }
        } else {
            await this.handleOpenCourse(id, course.name, course.moodle_site_url);
        }
    }

    onNativeHelp(id: string): void { this.openHelpLink(id); }

    async onNativeEnrolment(course: NativePainelCourse): Promise<void> {
        if (!course.moodle_course_id || !course.moodle_site_url || this.openingCourse) {
            return;
        }
        this.openingCourse = true;
        try {
            await this.handleOpenEnrol(course.moodle_course_id, course.ambiente?.id);
        } finally {
            this.openingCourse = false;
        }
    }

    onNativeProfile(): void { this.openSuapProfile(); }

    onNativeCalendar(): void {
        if (this.openingCourse || this.logoutInProgress || this.destroyed) {
            return;
        }
        void this.calendar?.openPanel(this.nativeDashboard, {
            openCourse: (courseId, courseName, siteUrl) => this.handleOpenCourse(courseId, courseName, siteUrl),
        });
    }

    onNativeMarketplace(): void { void this.handleGoToMarketplace(); }
    onNativeLogout(): void { void this.handleLogout(); }
    onNativeRefresh(): void {
        if (!this.teacherRequest?.pending) {
            this.clearMoodleTeacherNames();
        }
        this.loadNativeDashboard();
        void this.refreshProfileWhenPlatformIsReady().catch(() => undefined);
    }

    onPainelFrameLoad(): void {
        if (this.painelFrameLoadReported || !this.painelStartedAt) {
            return;
        }

        this.painelFrameLoadReported = true;
        reportSuapDuration('panel-iframe-document-load', performance.now() - this.painelStartedAt);
    }

    ngOnDestroy(): void {
        this.destroyed = true;
        this.clearMoodleTeacherNames();
        this.courseOpeningOrigin?.abort();
        this.activeCourseOpening?.origin.abort();
        this.clearCourseOpening();
        document.removeEventListener('resume', this.onAppResume);
        this.painelAva.stopProfileRefresh();
        this.suapProfileBrowser.close();
        this.hostAppearanceObserver?.disconnect();
        this.unregisterBridge();
    }

    ionViewWillLeave(): void {
        this.painelVisible = false;
        this.clearMoodleTeacherNames();
        this.courseOpeningOrigin?.abort();
    }

    ionViewDidEnter(): void {
        if (!this.logoutInProgress && typeof this.authService?.isAuthenticated === 'function'
            && !this.authService.isAuthenticated()) {
            this.courseOpeningOrigin?.abort();
            this.activeCourseOpening?.origin.abort();
            this.clearCourseOpening();
            this.moodleSite.hideNativeCourseHandoff();
            this.painelVisible = false;
            this.nativeDashboard = null;
            this.clearMoodleTeacherNames();
            void CoreNavigator.navigate('/login/marketplace-ifrn', { reset: true, animated: false });

            return;
        }
        if (this.activeCourseOpening?.origin.signal.aborted) {
            this.clearCourseOpening(this.activeCourseOpening);
        }
        this.painelVisible = true;
        this.registerBridge();
        this.loadNativeDashboard();
        // A inicialização já prepara o idioma; o Ionic pode reutilizar a tela para outra conta.
        if (this.hasEnteredPanel) {
            void CorePlatform.ready()
                .then(() => {
                    if (this.painelVisible && !this.destroyed) {
                        return this.moodleSite.preparePanelLanguage();
                    }

                    return undefined;
                })
                .catch(() => undefined);
        }
        this.hasEnteredPanel = true;
        // Keep the shared cover until the destination Panel has prepared its data.
        this.moodleSite.hideNativeCourseHandoff();
        // O menu nativo só perde o contexto azul quando a entrada do painel terminou.
        document.documentElement.classList.remove('ifrn-course-context');
    }

    private registerBridge(): void {
        this.bridgeApi ??= {
            openCourse: (courseId: number | string, courseName?: string, siteUrl?: string) =>
                this.ngZone.run(() => this.handleOpenCourse(courseId, courseName, siteUrl)),
            openEnrol: (courseId: number | string, ambienteId?: number | string) =>
                this.handleOpenEnrol(courseId, ambienteId),
            goToMarketplace: () => this.handleGoToMarketplace(),
            logout: () => this.handleLogout(),
        };
        (window as { MoodleIfrnBridge?: MoodleIfrnBridgeApi }).MoodleIfrnBridge = this.bridgeApi;

        window.addEventListener('message', this.onWindowMessage);
    }

    private unregisterBridge(): void {
        window.removeEventListener('message', this.onWindowMessage);
        const win = window as { MoodleIfrnBridge?: MoodleIfrnBridgeApi };
        if (win.MoodleIfrnBridge === this.bridgeApi) {
            delete win.MoodleIfrnBridge;
        }
    }

    private onWindowMessage = (event: MessageEvent): void => {
        if (event.source !== this.painelFrame?.nativeElement.contentWindow || event.origin !== window.location.origin) {
            return;
        }
        const data = event.data;
        if (!data || typeof data !== 'object') {
            return;
        }

        switch (data.type) {
            case 'MOODLE_IFRN_OPEN_COURSE':
                void this.handleOpenCourse(data.courseId, data.courseName, data.siteUrl);
                break;
            case 'MOODLE_IFRN_OPEN_ENROL':
                void this.handleOpenEnrol(data.courseId, data.ambienteId);
                break;
            case 'MOODLE_IFRN_LOGOUT':
                void this.handleLogout();
                break;
            case 'MOODLE_IFRN_MARKETPLACE':
                void this.handleGoToMarketplace();
                break;
            case 'MOODLE_IFRN_OPEN_SUAP_PROFILE':
                this.openSuapProfile();
                break;
            case 'MOODLE_IFRN_OPEN_HELP_LINK':
                this.openHelpLink(data.helpId);
                break;
        }
    };

    private openSuapProfile(): void {
        this.openInternalPage(SUAP_PROFILE_PAGE);
    }

    private openHelpLink(helpId: unknown): void {
        const page = getPainelHelpLink(helpId);
        if (!page) {
            return;
        }

        this.openInternalPage(page);
    }

    private openInternalPage(page: InternalBrowserPage, retry = false): void {
        if (this.openingCourse || this.internalPageLoading || this.internalPageInBrowser
            || (this.internalPageScreenOpen && !retry)) {
            return;
        }

        this.currentInternalPage = page;
        this.internalPageTitle = page.title;
        this.internalPageScreenOpen = true;
        this.internalPageLoading = true;
        this.internalPageError = '';
        this.suapProfileBrowser.openPage(page, {
            onReady: () => {
                if (this.destroyed) {
                    return;
                }
                this.internalPageLoading = false;
                this.internalPageInBrowser = true;
                this.internalPageScreenOpen = false;
            },
            onError: message => {
                if (this.destroyed) {
                    return;
                }
                this.internalPageLoading = false;
                this.internalPageInBrowser = false;
                this.internalPageError = message;
                this.internalPageScreenOpen = true;
            },
            onExit: () => {
                if (this.destroyed) {
                    return;
                }
                this.internalPageLoading = false;
                this.internalPageInBrowser = false;
                if (!this.internalPageError) {
                    this.internalPageScreenOpen = false;
                }
            },
        });
    }

    retryInternalPage(): void {
        if (this.currentInternalPage) {
            this.openInternalPage(this.currentInternalPage, true);
        }
    }

    closeInternalPageScreen(): void {
        this.suapProfileBrowser.close();
        this.internalPageScreenOpen = false;
        this.internalPageLoading = false;
        this.internalPageInBrowser = false;
        this.internalPageError = '';
    }

    onInternalPageScreenDismiss(): void {
        if (this.internalPageInBrowser) {
            return;
        }

        this.closeInternalPageScreen();
    }

    private isCurrentCourseOpening(attempt: PainelCourseOpeningAttempt): boolean {
        return !this.destroyed && this.activeCourseOpening === attempt;
    }

    private isActiveCourseSite(target: string): boolean {
        if (typeof this.moodleSite?.hasPresencialSession === 'function') {
            return this.moodleSite.hasPresencialSession(target);
        }
        if (typeof CoreSites?.getCurrentSite === 'function') {
            const currentSite = CoreSites.getCurrentSite();
            const loggedIn = typeof CoreSites.isLoggedIn === 'function' ? CoreSites.isLoggedIn() : true;
            if (!currentSite || !loggedIn || (typeof currentSite.isLoggedOut === 'function' && currentSite.isLoggedOut())) {
                return false;
            }

            return resolveCourseSite({ viewurl: currentSite.getURL?.() }) === target;
        }

        return false;
    }

    private clearCourseOpening(attempt?: PainelCourseOpeningAttempt): void {
        if (attempt && this.activeCourseOpening !== attempt) {
            return;
        }
        this.activeCourseOpening = undefined;
        this.courseOpeningOrigin = undefined;
        this.openingCourse = false;
    }

    private async handleOpenCourse(
        courseId: number | string,
        courseName?: string,
        siteUrl?: string,
    ): Promise<void> {
        const id = Number(courseId);
        if (!Number.isSafeInteger(id) || id <= 0 || this.openingCourse || this.destroyed) {
            return;
        }
        const target = resolveCourseSite({ viewurl: siteUrl });
        if (!target) {
            await CoreAlerts.showError('Não foi possível confirmar o ambiente deste curso. Atualize o Painel.');

            return;
        }

        const origin = new AbortController();
        const attempt: PainelCourseOpeningAttempt = { id, siteUrl: target, origin };
        this.activeCourseOpening = attempt;
        this.courseOpeningOrigin = origin;
        // Monta a cobertura compartilhada antes de o Painel marcar o cartão da disciplina como ocupado.
        // Evita um rótulo breve de carregamento somente no Painel antes de o handoff aparecer.
        this.moodleSite.showNativeCourseHandoff(courseName);
        this.openingCourse = true;
        this.painelAva.stopProfileRefresh();
        try {
            sessionStorage.setItem('ifrn_moodle_last_site_url', target);
        } catch {
            // A preferência de logout web não impede a abertura nativa.
        }
        try {
            let identityOnly = false;
            try {
                // Recupera também contas persistidas após reiniciar o app.
                const result = await this.moodleSite.ensureSessionAndOpenCourse(id, target, courseName, origin.signal);
                if (result !== 'need-connect') {
                    return;
                }
            } catch (error) {
                if (!this.isCurrentCourseOpening(attempt)) {
                    return;
                }

                // Um handoff com falha ainda pode estar visível no curso e AVA desejados enquanto o Painel está em cache.
                if (origin.signal.aborted && (!isCourseIndexPath(CoreNavigator.getCurrentPath() || '', id)
                    || !this.isActiveCourseSite(target))) {
                    return;
                }

                // Rede, permissão ou identidade não autorizam iniciar outra autenticação.
                this.moodleSite.lastError = typeof formatIfrnErrorMessage === 'function'
                    ? formatIfrnErrorMessage(error, 'Não foi possível abrir o curso.')
                    : error instanceof Error ? error.message : 'Não foi possível abrir o curso.';
                identityOnly = true;
            }
            if (!this.isCurrentCourseOpening(attempt) || (!identityOnly && origin.signal.aborted)) {
                return;
            }

            // A ponte é aberta diretamente pelo Router: o navigateRoot do
            // NavController pode ficar pendente quando a origem é o iframe
            // do Painel e impedir que o próprio fluxo OAuth comece.
            await this.router.navigate(['/login/moodle-open-course'], {
                replaceUrl: true,
                queryParams: {
                    courseId: id,
                    courseName: courseName || '',
                    siteUrl: target,
                    identityOnly,
                    startOAuth: false,
                },
            });
        } finally {
            this.clearCourseOpening(attempt);
        }
    }

    private async handleOpenEnrol(
        courseId: number | string,
        ambienteId?: number | string,
    ): Promise<void> {
        const id = Number(courseId);
        const envId = Number(ambienteId || 2);

        try {
            sessionStorage.setItem('ifrn_painel_pending_enrol', JSON.stringify({
                courseId: id,
                ambienteId: envId,
            }));
        } catch {
            // Ignora cota de armazenamento.
        }

        await CoreNavigator.navigate('/login/painel-enrol', {
            params: {
                courseId: id,
                ambienteId: envId,
            },
        });
    }

    private async handleGoToMarketplace(): Promise<void> {
        await CoreNavigator.navigate('/login/marketplace-ifrn');
    }

    private async handleLogout(): Promise<void> {
        if (this.logoutInProgress) {
            return;
        }

        this.logoutInProgress = true;
        clearMoodleTeacherNameCache();
        this.painelVisible = false;
        this.clearMoodleTeacherNames();
        this.courseOpeningOrigin?.abort();
        this.activeCourseOpening?.origin.abort();
        this.clearCourseOpening();
        this.painelAva.stopProfileRefresh?.();
        this.suapProfileBrowser?.close?.();
        this.internalPageScreenOpen = false;
        this.internalPageLoading = false;
        this.internalPageError = '';
        this.nativeDashboard = null;

        try {
            // Cobre imediatamente a transição (inclusive /logout e eventual reload do
            // núcleo Moodle quando há site plugins) com uma tela institucional opaca.
            if (typeof showLogoutTransition === 'function') {
                showLogoutTransition('Saindo da conta…');
            }
            await this.moodleSite.logoutActiveAccount();
            const alreadyAtMarketplace = typeof CoreNavigator.isCurrent === 'function'
                && CoreNavigator.isCurrent('/login/marketplace-ifrn');
            if (!alreadyAtMarketplace) {
                await CoreNavigator.navigate('/login/marketplace-ifrn', { reset: true, animated: false });
            }
        } catch (error) {
            if (typeof clearLogoutTransition === 'function') {
                clearLogoutTransition();
            }
            const rawMessage = typeof error === 'object' && error !== null && 'message' in error
                && typeof error.message === 'string' && error.message.trim()
                ? error.message.trim()
                : '';
            const message = typeof formatIfrnErrorMessage === 'function'
                ? formatIfrnErrorMessage(error, 'Não foi possível concluir a saída da conta. Tente novamente.')
                : rawMessage || 'Não foi possível concluir a saída da conta. Tente novamente.';
            if (typeof CoreAlerts?.showError === 'function') {
                await CoreAlerts.showError(message, { default: 'Não foi possível sair da conta.' });
            }
            const stillAuthenticated = typeof this.authService?.isAuthenticated === 'function'
                && this.authService.isAuthenticated();
            const alreadyAtMarketplace = typeof CoreNavigator.isCurrent === 'function'
                && CoreNavigator.isCurrent('/login/marketplace-ifrn');
            if (!stillAuthenticated && !alreadyAtMarketplace) {
                await CoreNavigator.navigate('/login/marketplace-ifrn', { reset: true, animated: false });
            }
        } finally {
            this.logoutInProgress = false;
        }
    }

    onIframeLoad(): void {
        this.onPainelFrameLoad();
        this.hostAppearanceObserver?.disconnect();
        this.syncFrameAppearance();
        this.hostAppearanceObserver = new MutationObserver(() => this.syncFrameAppearance());
        this.hostAppearanceObserver.observe(document.documentElement, {
            attributes: true, attributeFilter: ['style', 'class'],
        });
    }

    private syncFrameAppearance(): void {
        try {
            const frame = this.painelFrame?.nativeElement;
            const doc = frame?.contentDocument || frame?.contentWindow?.document;
            if (doc) {
                doc.documentElement.classList.toggle('dark', document.documentElement.classList.contains('dark'));
                const layout = readPainelHostLayout(window);
                if (layout) {
                    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
                        doc.documentElement.style.setProperty(`--ion-safe-area-${side}`, `${layout.insets[side]}px`);
                    }
                }
            }
        } catch {
            // Ignora restrições de cross-origin em ambientes específicos.
        }
    }

}
