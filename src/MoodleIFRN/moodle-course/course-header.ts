import { Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, inject } from '@angular/core';
import { createAnimation, type Animation } from '@ionic/core';

import { CoreSharedModule } from '@/core/shared.module';
import { ContextLevel } from '@/core/constants';
import { CoreSites } from '@services/sites';
import { CoreNavigator } from '@services/navigator';
import { CoreAlerts } from '@services/overlays/alerts';
import { CoreModals } from '@services/overlays/modals';
import { CoreBlockDelegate } from '@features/block/services/block-delegate';
import { AddonMessages } from '@addons/messages/services/messages';
import {
    ADDON_MESSAGES_PAGE_NAME,
    ADDON_MESSAGES_SETTINGS_PAGE_NAME,
    ADDONS_MESSAGES_MENU_FEATURE_NAME,
} from '@addons/messages/constants';
import {
    ADDONS_NOTIFICATIONS_MAIN_PAGE_NAME,
    ADDONS_NOTIFICATIONS_MENU_FEATURE_NAME,
    ADDONS_NOTIFICATIONS_SETTINGS_PAGE_NAME,
} from '@addons/notifications/constants';
import { ADDONS_BADGES_USER_MENU_FEATURE_NAME } from '@addons/badges/constants';
import { IfrnCalendarNavigationService } from '../academic-calendar/calendar-navigation.service';
import { MoodleSiteService } from '../services_mobile/moodle-site.service';
import { SuapProfileBrowserService } from '../services_mobile/suap-profile-browser.service';
import { getPainelHelpLink, PAINEL_HELP_LINKS, type PainelHelpLinkId } from '../services_mobile/painel-help-links';
import { readOAuthProfile } from '../mobilemoodle/core_mobile/oauth-profile';
import { formatIfrnErrorMessage } from '../services_mobile/ifrn-error-message';
import {
    getIfrnCurrentLanguage,
    IFRN_SUPPORTED_LANGUAGES,
    type IfrnSupportedLanguage,
    setIfrnUserLanguage,
    translateIfrnUi,
} from '../services_mobile/ifrn-language';
import { IfrnA11yBoolKey, IfrnCourseAccessibilityService } from './course-accessibility';
import { IfrnCourseBreadcrumbBarComponent } from './course-breadcrumb-bar';
import { IfrnCourseBlocksCache } from './course-block-cache';
import { getIfrnSiteHostname } from './course-site-url';

export const IFRN_OPEN_COURSE_MENU_EVENT = 'ifrn:course-menu-open';
export const IFRN_OPEN_COURSE_SUMMARY_EVENT = 'ifrn:course-open-summary';
export const IFRN_OPEN_COURSE_HELP_EVENT = 'ifrn:course-open-help';

interface A11yToggle {
    key: IfrnA11yBoolKey;
    label: string;
    icon: string;
}

/**
 * Cabeçalho padrão IFRN DSGOV exibido ao entrar em um curso (`page-core-course-index`),
 * alinhado à camada Figma `disciplina-conteudos` e ao cabeçalho do Painel AVA.
 */
@Component({
    selector: 'ifrn-course-header',
    standalone: true,
    imports: [CoreSharedModule, IfrnCourseBreadcrumbBarComponent],
    providers: [IfrnCalendarNavigationService],
    templateUrl: './course-header.html',
    styleUrls: ['./course-header.scss'],
    host: {
        '[attr.data-header-ready]': 'visible ? "true" : null',
        '[attr.data-module-context]': 'moduleContext ? "true" : null',
    },
})
export class IfrnCourseHeaderComponent implements OnChanges, OnDestroy {

    @Input() courseId = 0;
    @Input() courseTitle = '';
    @Input() showBreadcrumb = true;
    @Input() moduleContext = false;
    @Output() readonly openSummary = new EventEmitter<void>();

    profileOpen = false;
    profileView: 'main' | 'preferences' | 'language' = 'main';
    a11yOpen = false;
    helpOpen = false;
    fallbackMenuOpen = false;
    hasVisibleBlocks = false;
    busy = false;
    photoFailed = false;
    userName = 'Estudante';
    userPhoto = '';
    currentLanguage: IfrnSupportedLanguage = 'pt-br';

    readonly supportedLanguages = IFRN_SUPPORTED_LANGUAGES;

    readonly helpLinks = Object.entries(PAINEL_HELP_LINKS).map(([id, page]) => ({
        id: id as PainelHelpLinkId,
        title: page.title,
    }));

    readonly a11yEnterAnimation = (element: HTMLElement): Animation => this.drawerAnimation(element, true, 'left');
    readonly a11yLeaveAnimation = (element: HTMLElement): Animation => this.drawerAnimation(element, false, 'left');
    readonly profileEnterAnimation = (element: HTMLElement): Animation => this.drawerAnimation(element, true, 'right');
    readonly profileLeaveAnimation = (element: HTMLElement): Animation => this.drawerAnimation(element, false, 'right');
    readonly menuEnterAnimation = (element: HTMLElement): Animation => this.drawerAnimation(element, true, 'left');
    readonly menuLeaveAnimation = (element: HTMLElement): Animation => this.drawerAnimation(element, false, 'left');

    readonly a11yToggles: A11yToggle[] = [
        { key: 'highlight_links', label: 'Destacar links', icon: 'fas-square-up-right' },
        { key: 'dyslexia_friendly', label: 'Fonte amigável a disléxicos', icon: 'fas-font' },
        { key: 'high_line_height', label: 'Linhas mais distantes', icon: 'fas-equals' },
        { key: 'hidden_illustrative_image', label: 'Ocultar imagens ilustrativas', icon: 'fas-images' },
        { key: 'stop_animations', label: 'Parar animações', icon: 'fas-pause' },
    ];

    private destroyed = false;
    private blocksCheckSeq = 0;
    private readonly moodleSite = inject(MoodleSiteService);
    private readonly courseBlocks = inject(IfrnCourseBlocksCache);
    private readonly suapProfileBrowser = inject(SuapProfileBrowserService);
    private readonly calendar = inject(IfrnCalendarNavigationService);
    private readonly onSummaryRequest = (event: Event): void => {
        const detail = (event as CustomEvent<{ courseId?: number }>).detail;
        if (this.moduleContext || event.defaultPrevented || detail?.courseId !== this.courseId || !this.visible || this.destroyed) {
            return;
        }
        event.preventDefault();
        void this.triggerCourseSummary();
    };

    private readonly onHelpRequest = (event: Event): void => {
        const detail = (event as CustomEvent<{ courseId?: number }>).detail;
        if (this.moduleContext || event.defaultPrevented || detail?.courseId !== this.courseId || !this.visible || this.destroyed) {
            return;
        }
        event.preventDefault();
        this.openHelp();
    };

    constructor(readonly a11y: IfrnCourseAccessibilityService) {
        this.currentLanguage = getIfrnCurrentLanguage();
        this.refreshUserIdentity();
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener(IFRN_OPEN_COURSE_SUMMARY_EVENT, this.onSummaryRequest);
            window.addEventListener(IFRN_OPEN_COURSE_HELP_EVENT, this.onHelpRequest);
        }
    }

    get visible(): boolean {
        try {
            const site = CoreSites.getCurrentSite();
            const host = getIfrnSiteHostname(site);

            return !!site && !!host && !site.isLoggedOut()
                && (host === 'ava.ifrn.edu.br' || host.endsWith('.ava.ifrn.edu.br'));
        } catch {
            return false;
        }
    }

    get environmentLabel(): string {
        try {
            const host = getIfrnSiteHostname(CoreSites.getCurrentSite());
            if (host?.startsWith('presencial.')) {
                return 'AVA-Presencial';
            }
            if (host?.startsWith('academico.')) {
                return 'AVA-Acadêmico';
            }
        } catch {
            // Fallback institucional.
        }

        return 'AVA IFRN';
    }

    get userInitials(): string {
        const parts = (this.userName || '').trim().split(/\s+/).filter(Boolean);
        if (parts.length >= 2) {
            return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
        }
        if (parts.length === 1) {
            return parts[0].slice(0, 2).toUpperCase();
        }

        return 'IF';
    }

    get notificationsEnabled(): boolean {
        const site = CoreSites.getCurrentSite();

        return !!site && !site.isFeatureDisabled(ADDONS_NOTIFICATIONS_MENU_FEATURE_NAME);
    }

    get messagesAvailable(): boolean {
        const site = CoreSites.getCurrentSite();

        return !!site && !site.isFeatureDisabled(ADDONS_MESSAGES_MENU_FEATURE_NAME);
    }

    get calendarEnabled(): boolean {
        return this.calendar.available && Number.isSafeInteger(this.courseId) && this.courseId > 0;
    }

    get blocksEnabled(): boolean {
        return this.visible && Number.isSafeInteger(this.courseId) && this.courseId > 0 && this.hasVisibleBlocks;
    }

    get badgesAvailable(): boolean {
        const site = CoreSites.getCurrentSite();

        return !!site && !site.isFeatureDisabled(ADDONS_BADGES_USER_MENU_FEATURE_NAME);
    }

    get currentLanguageLabel(): string {
        const current = this.supportedLanguages.find((lang) => lang.code === this.currentLanguage);

        return this.formatLanguageOptionLabel(this.currentLanguage, current?.label ?? 'Português (Brasil)');
    }

    /** Translates custom course chrome while leaving the institution's Panel labels in Portuguese. */
    t(key: string, params: Record<string, string | number> = {}): string {
        return translateIfrnUi(key, this.currentLanguage, params);
    }

    helpLinkTitle(id: PainelHelpLinkId): string {
        const keys: Record<PainelHelpLinkId, string> = {
            'central-ajuda': 'ifrn.course.help.central',
            'ouvidoria': 'ifrn.course.help.ombudsman',
            'contatos': 'ifrn.course.help.contacts',
            'ava-moodle': 'ifrn.course.help.ava',
            'secretaria-academica': 'ifrn.course.help.secretariat',
            'central-servico-suap': 'ifrn.course.help.suap',
        };

        return this.t(keys[id]);
    }

    formatLanguageOptionLabel(code: IfrnSupportedLanguage, fallback: string): string {
        if (code === 'pt-br') {
            return 'Português (Brasil)';
        }
        if (code === 'en') {
            return 'English (USA)';
        }

        return fallback;
    }

    get zoomLabel(): string {
        return `${this.a11y.zoomLevel}%`;
    }

    get colorModeLabel(): string {
        return this.a11y.colorModeLabel;
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['courseId']) {
            this.hasVisibleBlocks = false;
            this.blocksCheckSeq++;
            this.refreshUserIdentity();
            if (this.visible) {
                this.a11y.init();
                void this.refreshVisibleBlocks();
            }
        }
    }

    ngOnDestroy(): void {
        this.destroyed = true;
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener(IFRN_OPEN_COURSE_SUMMARY_EVENT, this.onSummaryRequest);
            window.removeEventListener(IFRN_OPEN_COURSE_HELP_EVENT, this.onHelpRequest);
        }
        this.profileOpen = false;
        this.a11yOpen = false;
        this.helpOpen = false;
        this.fallbackMenuOpen = false;
    }

    returnToPanel(): void {
        if (this.busy) {
            return;
        }
        this.profileOpen = false;
        this.fallbackMenuOpen = false;
        if (!this.moodleSite.returnToPainelOnCourseExit()) {
            this.moodleSite.redirectToPainelAva();
        }
    }

    openCourseMenu(): void {
        if (!this.visible || this.busy) {
            return;
        }

        if (!this.moduleContext && typeof window !== 'undefined' && typeof CustomEvent === 'function' && this.courseId > 0) {
            const event = new CustomEvent(IFRN_OPEN_COURSE_MENU_EVENT, {
                detail: { courseId: this.courseId },
                cancelable: true,
            });
            window.dispatchEvent(event);
            if (event.defaultPrevented) {
                return;
            }
        }

        this.fallbackMenuOpen = true;
        void this.refreshVisibleBlocks();
    }

    openAccessibility(): void {
        if (!this.visible || this.busy) {
            return;
        }
        this.fallbackMenuOpen = false;
        this.a11y.init();
        this.a11yOpen = true;
    }

    async openNotifications(): Promise<void> {
        if (!this.visible || this.busy) {
            return;
        }
        const site = CoreSites.getCurrentSite();
        if (!site || site.isFeatureDisabled(ADDONS_NOTIFICATIONS_MENU_FEATURE_NAME)) {
            await CoreAlerts.showError(this.t('ifrn.course.error.notificationsDisabled'));

            return;
        }
        this.fallbackMenuOpen = false;
        this.busy = true;
        try {
            const navigated = await CoreNavigator.navigateToSitePath(ADDONS_NOTIFICATIONS_MAIN_PAGE_NAME, {
                siteId: site.getId(),
                preferCurrentTab: true,
            });
            if (!navigated) {
                throw new Error(this.t('ifrn.course.error.openNotifications'));
            }
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, this.t('ifrn.course.error.openNotifications')),
                );
            }
        } finally {
            this.busy = false;
        }
    }

    async openMessages(): Promise<void> {
        if (!this.visible || this.busy) {
            return;
        }
        const site = CoreSites.getCurrentSite();
        if (!site || site.isFeatureDisabled(ADDONS_MESSAGES_MENU_FEATURE_NAME)) {
            await CoreAlerts.showError(this.t('ifrn.course.error.messagesUnavailable'));

            return;
        }
        this.fallbackMenuOpen = false;
        this.busy = true;
        try {
            const enabled = await AddonMessages.isPluginEnabled(site.getId());
            if (!enabled) {
                await CoreAlerts.showError(this.t('ifrn.course.error.messagesDisabled'));

                return;
            }
            const navigated = await CoreNavigator.navigateToSitePath(ADDON_MESSAGES_PAGE_NAME, {
                siteId: site.getId(),
                preferCurrentTab: true,
            });
            if (!navigated) {
                throw new Error(this.t('ifrn.course.error.openMessages'));
            }
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, this.t('ifrn.course.error.openMessages')),
                );
            }
        } finally {
            this.busy = false;
        }
    }

    openProfile(): void {
        if (!this.visible || this.busy) {
            return;
        }
        this.refreshUserIdentity();
        this.currentLanguage = getIfrnCurrentLanguage();
        this.profileView = 'main';
        this.profileOpen = true;
    }

    closeProfile(): void {
        this.profileOpen = false;
        this.profileView = 'main';
    }

    openUserPreferences(): void {
        if (this.busy) {
            return;
        }
        this.currentLanguage = getIfrnCurrentLanguage();
        this.profileView = 'preferences';
    }

    backToProfileMain(): void {
        this.profileView = 'main';
    }

    openLanguagePreferences(): void {
        if (this.busy) {
            return;
        }
        this.currentLanguage = getIfrnCurrentLanguage();
        this.profileView = 'language';
    }

    backToPreferences(): void {
        this.profileView = 'preferences';
    }

    async selectLanguage(language: IfrnSupportedLanguage): Promise<void> {
        if (this.busy || this.destroyed) {
            return;
        }
        this.busy = true;
        try {
            await setIfrnUserLanguage(language);
            this.currentLanguage = language;
            this.profileView = 'preferences';
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, this.t('ifrn.course.error.changeLanguage')),
                );
            }
        } finally {
            this.busy = false;
        }
    }

    async openNotificationPreferences(): Promise<void> {
        if (!this.visible || this.busy) {
            return;
        }
        const site = CoreSites.getCurrentSite();
        if (!site || site.isFeatureDisabled(ADDONS_NOTIFICATIONS_MENU_FEATURE_NAME)) {
            await CoreAlerts.showError(this.t('ifrn.course.error.notificationPreferencesDisabled'));

            return;
        }
        this.closeProfile();
        this.busy = true;
        try {
            const navigated = await CoreNavigator.navigateToSitePath(
                `preferences/${ADDONS_NOTIFICATIONS_SETTINGS_PAGE_NAME}`,
                {
                    siteId: site.getId(),
                    preferCurrentTab: true,
                },
            );
            if (!navigated) {
                throw new Error(this.t('ifrn.course.error.openNotificationPreferences'));
            }
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, this.t('ifrn.course.error.openNotificationPreferences')),
                );
            }
        } finally {
            this.busy = false;
        }
    }

    async openMessagePreferences(): Promise<void> {
        if (!this.visible || this.busy) {
            return;
        }
        const site = CoreSites.getCurrentSite();
        if (!site || site.isFeatureDisabled(ADDONS_MESSAGES_MENU_FEATURE_NAME)) {
            await CoreAlerts.showError(this.t('ifrn.course.error.messagePreferencesUnavailable'));

            return;
        }
        this.closeProfile();
        this.busy = true;
        try {
            const enabled = await AddonMessages.isPluginEnabled(site.getId());
            if (!enabled) {
                await CoreAlerts.showError(this.t('ifrn.course.error.messagesDisabled'));

                return;
            }
            const navigated = await CoreNavigator.navigateToSitePath(
                `preferences/${ADDON_MESSAGES_SETTINGS_PAGE_NAME}`,
                {
                    siteId: site.getId(),
                    preferCurrentTab: true,
                },
            );
            if (!navigated) {
                throw new Error(this.t('ifrn.course.error.openMessagePreferences'));
            }
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, this.t('ifrn.course.error.openMessagePreferences')),
                );
            }
        } finally {
            this.busy = false;
        }
    }

    async openBadges(): Promise<void> {
        if (!this.visible || this.busy) {
            return;
        }
        const site = CoreSites.getCurrentSite();
        if (!site || site.isFeatureDisabled(ADDONS_BADGES_USER_MENU_FEATURE_NAME)) {
            await CoreAlerts.showError(this.t('ifrn.course.error.badgesUnavailable'));

            return;
        }
        this.closeProfile();
        this.busy = true;
        try {
            const navigated = await CoreNavigator.navigateToSitePath('/badges', {
                siteId: site.getId(),
                preferCurrentTab: true,
                params: {
                    courseId: 0,
                    userId: site.getUserId(),
                },
            });
            if (!navigated) {
                throw new Error(this.t('ifrn.course.error.openBadges'));
            }
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, this.t('ifrn.course.error.openBadges')),
                );
            }
        } finally {
            this.busy = false;
        }
    }

    closeA11y(): void {
        this.a11yOpen = false;
    }

    openHelp(): void {
        if (!this.visible || this.busy) {
            return;
        }
        this.fallbackMenuOpen = false;
        this.helpOpen = true;
    }

    closeHelp(): void {
        this.helpOpen = false;
    }

    openHelpLink(id: PainelHelpLinkId): void {
        if (this.busy) {
            return;
        }
        const page = getPainelHelpLink(id);
        if (!page) {
            return;
        }
        this.helpOpen = false;
        this.busy = true;
        this.suapProfileBrowser.openPage(page, {
            onReady: () => {
                this.busy = false;
            },
            onError: (message: string) => {
                this.busy = false;
                if (!this.destroyed) {
                    void CoreAlerts.showError(
                        formatIfrnErrorMessage(message, this.t('ifrn.course.error.openHelp')),
                    );
                }
            },
            onExit: () => {
                this.busy = false;
            },
        });
    }

    closeFallbackMenu(): void {
        this.fallbackMenuOpen = false;
    }

    toggleA11y(key: IfrnA11yBoolKey, checked: boolean): void {
        this.a11y.setBool(key, checked);
    }

    cycleZoom(): void {
        this.a11y.cycleZoom();
    }

    cycleColorMode(): void {
        this.a11y.cycleColorMode();
    }

    async openCourseBlocks(): Promise<void> {
        if (!this.blocksEnabled || this.busy || this.destroyed) {
            return;
        }
        const siteId = CoreSites.getCurrentSiteId();
        const courseId = this.courseId;
        this.fallbackMenuOpen = false;
        this.busy = true;
        try {
            const { CoreBlockSideBlocksComponent } = await import('@features/block/components/side-blocks/side-blocks');
            if (this.destroyed || !this.visible || CoreSites.getCurrentSiteId() !== siteId || this.courseId !== courseId) {
                return;
            }
            await CoreModals.openSideModal({
                component: CoreBlockSideBlocksComponent,
                componentProps: { contextLevel: ContextLevel.COURSE, instanceId: courseId },
                cssClass: 'core-modal-lateral ifrn-course-block-modal',
            });
        } catch (error) {
            if (!this.destroyed && CoreSites.getCurrentSiteId() === siteId) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, this.t('ifrn.course.error.openBlocks')),
                );
            }
        } finally {
            this.busy = false;
        }
    }

    private async refreshVisibleBlocks(): Promise<void> {
        const courseId = this.courseId;
        const site = CoreSites.getCurrentSite();
        const siteId = site?.getId() || '';
        if (!this.visible || !siteId || !Number.isSafeInteger(courseId) || courseId <= 0) {
            this.hasVisibleBlocks = false;

            return;
        }
        const seq = ++this.blocksCheckSeq;
        try {
            const blocks = await this.courseBlocks.getCourseBlocks(courseId);
            if (this.destroyed || seq !== this.blocksCheckSeq || this.courseId !== courseId
                || CoreSites.getCurrentSite()?.getId() !== siteId) {
                return;
            }
            const isSupported = typeof CoreBlockDelegate?.isBlockSupported === 'function'
                ? (name: string) => CoreBlockDelegate.isBlockSupported(name)
                : undefined;
            this.hasVisibleBlocks = Array.isArray(blocks) && blocks.some((block) => {
                if (!block || block.visible === false || typeof block.name !== 'string' || !block.name) {
                    return false;
                }
                if (isSupported && !isSupported(block.name)) {
                    return false;
                }
                if (block.name === 'html') {
                    const raw = block.contents?.content ?? '';
                    const text = raw.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim();
                    const hasMedia = /<(?:img|iframe|video|audio|object|embed|svg)\b/i.test(raw);

                    return text.length > 0 || hasMedia;
                }

                return true;
            });
        } catch {
            if (!this.destroyed && seq === this.blocksCheckSeq && this.courseId === courseId) {
                this.hasVisibleBlocks = false;
            }
        }
    }

    async openCourseCalendar(): Promise<void> {
        if (!this.calendarEnabled || this.busy) {
            return;
        }
        this.fallbackMenuOpen = false;
        this.closeProfile();
        this.busy = true;
        try {
            await this.calendar.open(this.courseId, this.courseTitle || undefined);
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, this.t('ifrn.course.error.openCalendar')),
                );
            }
        } finally {
            this.busy = false;
        }
    }

    async triggerCourseSummary(): Promise<void> {
        this.fallbackMenuOpen = false;
        this.profileOpen = false;
        if (!this.visible || this.busy || this.destroyed) {
            return;
        }
        if (!Number.isSafeInteger(this.courseId) || this.courseId <= 0) {
            this.openSummary.emit();

            return;
        }
        this.busy = true;
        try {
            const page = await import('@features/course/pages/course-summary/course-summary');
            if (this.destroyed || !this.visible) {
                return;
            }
            await CoreModals.openSideModal<void>({
                component: page.default,
                componentProps: {
                    courseId: this.courseId,
                },
                cssClass: 'ifrn-ava-side-modal ifrn-ava-side-modal--left ifrn-course-summary-modal',
                enterAnimation: this.menuEnterAnimation,
                leaveAnimation: this.menuLeaveAnimation,
            });
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, this.t('ifrn.course.error.openDetails')),
                );
            }
        } finally {
            this.busy = false;
        }
    }

    openSuapProfile(): void {
        if (this.busy) {
            return;
        }
        this.profileOpen = false;
        this.busy = true;
        this.suapProfileBrowser.open({
            onReady: () => {
                this.busy = false;
            },
            onError: (message: string) => {
                this.busy = false;
                if (!this.destroyed) {
                    void CoreAlerts.showError(
                        formatIfrnErrorMessage(message, this.t('ifrn.course.error.openSuapProfile')),
                    );
                }
            },
            onExit: () => {
                this.busy = false;
            },
        });
    }

    async logout(): Promise<void> {
        if (this.busy) {
            return;
        }
        this.profileOpen = false;
        this.busy = true;
        try {
            await this.moodleSite.logoutActiveAccount();
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, this.t('ifrn.course.error.logout')),
                );
            }
        } finally {
            this.busy = false;
        }
    }

    onPhotoError(): void {
        this.photoFailed = true;
    }

    /** Carrega nome e foto da conta ativa sem misturar sessões diferentes. */
    refreshUserIdentity(): void {
        const site = CoreSites.getCurrentSite();
        const info = site?.getInfo();
        const moodleUsername = (info?.username || '').trim().toLowerCase();
        const moodleName = (info?.fullname || '').trim();

        const cachedProfile = this.readMatchingSuapProfile(moodleUsername);
        const resolvedName = cachedProfile.name || moodleName || 'Estudante';
        const resolvedPhoto = cachedProfile.photo || this.sanitizeHttpsPhoto(info?.userpictureurl);

        this.userName = resolvedName;
        if (resolvedPhoto !== this.userPhoto) {
            this.userPhoto = resolvedPhoto;
            this.photoFailed = false;
        }
    }

    private readMatchingSuapProfile(moodleUsername: string): { name: string; photo: string } {
        const oauthSnapshot = readOAuthProfile();
        let source: Record<string, unknown> | null = oauthSnapshot?.profile ?? null;
        if (!source && typeof sessionStorage !== 'undefined') {
            try {
                const raw = sessionStorage.getItem('ifrn_painel_profile');
                const parsed = raw ? JSON.parse(raw) : null;
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                    source = parsed as Record<string, unknown>;
                }
            } catch {
                source = null;
            }
        }
        if (!source) {
            return { name: '', photo: '' };
        }

        const candidateIds = [
            oauthSnapshot?.identity,
            source['matricula'],
            source['identificacao'],
            source['username'],
        ]
            .map((value) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim().toLowerCase() : ''))
            .filter(Boolean);

        // Quando o Moodle informa username, exige correspondência para nunca mostrar foto de outra conta.
        if (moodleUsername && candidateIds.length > 0 && !candidateIds.includes(moodleUsername)) {
            return { name: '', photo: '' };
        }

        // Mesma ordem de prioridade do Painel AVA (painel-native-model.ts / profile-refresh.ts).
        const nameCandidates = [
            source['nome_exibicao'],
            source['show_name'],
            source['nome_usual'],
            source['nome_social'],
            source['nome_registro'],
            source['nome_completo'],
            source['nome'],
            source['name'],
            source['display_name'],
        ];
        const name = nameCandidates.find((value): value is string =>
            typeof value === 'string' && value.trim().length > 0)?.trim() || '';

        const photoCandidates = [source['url_foto_150x200'], source['url_foto_75x100'], source['foto']];
        const rawPhoto = photoCandidates.find((value): value is string =>
            typeof value === 'string' && value.trim().length > 0) || '';

        return {
            name,
            photo: this.sanitizeHttpsPhoto(rawPhoto, 'https://suap.ifrn.edu.br'),
        };
    }

    private sanitizeHttpsPhoto(raw: string | undefined, base?: string): string {
        if (!raw || !raw.trim()) {
            return '';
        }
        try {
            const parsed = base ? new URL(raw.trim(), base) : new URL(raw.trim());
            if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
                return parsed.href;
            }
        } catch {
            // Ignora URL inválida.
        }

        return '';
    }

    private drawerAnimation(element: HTMLElement, entering: boolean, side: 'left' | 'right'): Animation {
        const root = element.shadowRoot || element;
        const reducedMotion = this.a11y.isEnabled('stop_animations')
            || (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
        const outside = side === 'left' ? 'translateX(-100%)' : 'translateX(100%)';
        const animation = createAnimation().addElement(element)
            .duration(reducedMotion ? 0 : entering ? 280 : 220)
            .easing('cubic-bezier(0.0, 0.0, 0.2, 1)');
        const wrapper = root.querySelector('.modal-wrapper');
        const backdrop = root.querySelector('ion-backdrop');

        if (wrapper) {
            animation.addAnimation(createAnimation().addElement(wrapper)
                .beforeStyles({ opacity: '1' })
                .fromTo('transform', entering ? outside : 'translateX(0)', entering ? 'translateX(0)' : outside));
        }
        if (backdrop) {
            animation.addAnimation(createAnimation().addElement(backdrop)
                .fromTo(
                    'opacity',
                    entering ? '0' : 'var(--backdrop-opacity)',
                    entering ? 'var(--backdrop-opacity)' : '0',
                ));
        }

        return animation;
    }

}
