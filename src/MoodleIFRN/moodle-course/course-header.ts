import {
    AfterViewInit,
    ApplicationRef,
    ChangeDetectorRef,
    Component,
    ComponentRef,
    ElementRef,
    EnvironmentInjector,
    EventEmitter,
    Input,
    OnChanges,
    OnDestroy,
    Output,
    SimpleChanges,
    createComponent,
    inject,
} from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { createAnimation, type Animation } from '@ionic/core';

import { CoreSharedModule } from '@/core/shared.module';
import { ContextLevel } from '@/core/constants';
import { CoreCollapsibleHeaderDirective } from '@directives/collapsible-header';
import { CoreDirectivesRegistry } from '@static/directives-registry';
import { CoreSites } from '@services/sites';
import { CoreNavigator } from '@services/navigator';
import { CoreAlerts } from '@services/overlays/alerts';
import { CoreModals } from '@services/overlays/modals';
import { CoreBlockHelper } from '@features/block/services/block-helper';
import { CoreBlockDelegate } from '@features/block/services/block-delegate';
import type { CoreCourseModuleData } from '@features/course/services/course-helper';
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
import {
    type InternalBrowserPage,
    SUAP_PROFILE_PAGE,
    SuapProfileBrowserService,
} from '../services_mobile/suap-profile-browser.service';
import { getPainelHelpLink, PAINEL_HELP_LINKS, type PainelHelpLinkId } from '../services_mobile/painel-help-links';
import { readOAuthProfile } from '../mobilemoodle/core_mobile/oauth-profile';
import { formatIfrnErrorMessage } from '../services_mobile/ifrn-error-message';
import {
    getIfrnCurrentLanguage,
    IFRN_SUPPORTED_LANGUAGES,
    type IfrnSupportedLanguage,
    setIfrnUserLanguage,
} from '../services_mobile/ifrn-language';
import { IfrnA11yBoolKey, IfrnCourseAccessibilityService } from './course-accessibility';
import { IfrnCourseBreadcrumbBarComponent } from './course-breadcrumb-bar';
import { IfrnCourseGradesReportComponent, type IfrnGradesReportMode } from './course-grades-report';
import { IfrnCourseLoadingComponent } from './ifrn-course-loading.component';

export const IFRN_OPEN_COURSE_MENU_EVENT = 'ifrn:course-menu-open';
export const IFRN_OPEN_COURSE_SUMMARY_EVENT = 'ifrn:course-open-summary';
export const IFRN_OPEN_COURSE_HELP_EVENT = 'ifrn:course-open-help';

export interface CourseSubheadersScrollState {
    offset: number;
    hidden: boolean;
}

/**
 * Calcula o deslocamento 1:1 do banner da disciplina + barra de abas em relação ao `scrollTop`.
 * Banner e abas ficam ancorados no topo da página: acompanham a rolagem para cima ao descer,
 * não reaparecem ao rolar para cima no meio da página (zero transição / zero reflow) e só
 * voltam a aparecer quando a rolagem retorna ao topo.
 *
 * @param params Parâmetros atuais de rolagem e altura total do bloco superior.
 * @param params.scrollTop Posição vertical atual da rolagem em pixels.
 * @param params.subheadersHeight Soma das alturas do banner da disciplina e da barra de abas.
 * @returns Estado calculado contendo deslocamento em pixels e se o bloco saiu totalmente da tela.
 */
export function computeCourseSubheadersScrollState(params: {
    scrollTop: number;
    subheadersHeight: number;
}): CourseSubheadersScrollState {
    const scrollTop = Math.max(0, Number.isFinite(params.scrollTop) ? params.scrollTop : 0);
    const subheadersHeight = Math.max(0, Number.isFinite(params.subheadersHeight) ? params.subheadersHeight : 0);
    if (subheadersHeight <= 0) {
        return { offset: 0, hidden: false };
    }

    const offset = Math.min(scrollTop, subheadersHeight);

    return {
        offset,
        hidden: offset >= subheadersHeight,
    };
}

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
    imports: [CoreSharedModule, IfrnCourseBreadcrumbBarComponent, IfrnCourseLoadingComponent],
    providers: [IfrnCalendarNavigationService],
    templateUrl: './course-header.html',
    styleUrls: ['./course-header.scss'],
    host: {
        '[attr.data-header-ready]': 'visible ? "true" : null',
        '[attr.data-module-context]': 'moduleContext ? "true" : null',
    },
})
export class IfrnCourseHeaderComponent implements AfterViewInit, OnChanges, OnDestroy {

    @Input() courseId = 0;
    @Input() courseTitle = '';
    @Input() showBreadcrumb = true;
    @Input() moduleContext = false;
    @Input() module?: CoreCourseModuleData;
    @Output() readonly openSummary = new EventEmitter<void>();

    profileOpen = false;
    profileView: 'main' | 'preferences' | 'language' = 'main';
    a11yOpen = false;
    helpOpen = false;
    fallbackMenuOpen = false;
    internalPageScreenOpen = false;
    internalPageTitle = '';
    hasVisibleBlocks = false;
    forumSearchEnabled = false;
    busy = false;
    photoFailed = false;
    userName = 'Estudante';
    userPhoto = '';
    currentLanguage: IfrnSupportedLanguage = 'pt-br';

    readonly showLanguagePreferences = false;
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
    private internalPageInBrowser = false;
    private blocksCheckSeq = 0;
    private forumSearchCheckSeq = 0;
    private routerEventsSub?: Subscription;
    private tabsMutationObserver?: MutationObserver;
    private tabsBarMutationObserver?: MutationObserver;
    private collapsibleStabilityRafId: number | null = null;
    private gradesReportRef?: ComponentRef<IfrnCourseGradesReportComponent>;
    private gradesReportHostEl?: HTMLElement;
    private gradesReportPageEl?: HTMLElement;
    private trackedScrollContent?: HTMLIonContentElement;
    private trackedScrollEl?: HTMLElement;
    private trackedNativeScrollListener?: EventListener;
    private trackedIonScrollListener?: EventListener;
    private trackedCoursePage?: HTMLElement;
    private trackedBannerEl?: HTMLElement;
    private trackedTabsBarEl?: HTMLElement;
    private subheadersResizeObserver?: ResizeObserver;
    private observedResizeEls = new Set<Element>();
    private cachedAppbarHeight = 0;
    private cachedBannerHeight = 0;
    private cachedSubheadersHeight = 0;
    private lastSubheadersOffset = -1;
    private lastSubheadersHidden = false;
    private lastActiveTabPage?: HTMLElement;
    private lastActiveTabIndex = -1;
    private tabTransitionTimer?: ReturnType<typeof setTimeout>;
    private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef, { optional: true });
    private readonly cdr = inject(ChangeDetectorRef, { optional: true });
    private readonly router = inject(Router, { optional: true });
    private readonly appRef = inject(ApplicationRef, { optional: true });
    private readonly environmentInjector = inject(EnvironmentInjector, { optional: true });
    private readonly moodleSite = inject(MoodleSiteService);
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
        this.refreshUserIdentity();
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener(IFRN_OPEN_COURSE_SUMMARY_EVENT, this.onSummaryRequest);
            window.addEventListener(IFRN_OPEN_COURSE_HELP_EVENT, this.onHelpRequest);
        }
    }

    get visible(): boolean {
        try {
            const site = CoreSites.getCurrentSite();
            const host = new URL(site?.getURL() || '').hostname;

            return !!site && !site.isLoggedOut()
                && (host === 'ava.ifrn.edu.br' || host.endsWith('.ava.ifrn.edu.br'));
        } catch {
            return false;
        }
    }

    get environmentLabel(): string {
        try {
            const host = new URL(CoreSites.getCurrentSite()?.getURL() || '').hostname;
            if (host.startsWith('presencial.')) {
                return 'AVA-Presencial';
            }
            if (host.startsWith('academico.')) {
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

    get moduleSummaryAvailable(): boolean {
        return this.visible && this.moduleContext && !!this.module
            && Number.isSafeInteger(this.module.id) && this.module.id > 0
            && Number.isSafeInteger(this.courseId) && this.courseId > 0;
    }

    get forumSearchAvailable(): boolean {
        const instance = this.module?.instance ?? 0;

        return this.moduleSummaryAvailable && this.module?.modname === 'forum'
            && Number.isSafeInteger(instance) && instance > 0 && this.forumSearchEnabled;
    }

    get badgesAvailable(): boolean {
        const site = CoreSites.getCurrentSite();

        return !!site && !site.isFeatureDisabled(ADDONS_BADGES_USER_MENU_FEATURE_NAME);
    }

    get currentLanguageLabel(): string {
        const current = this.supportedLanguages.find((lang) => lang.code === this.currentLanguage);

        return this.formatLanguageOptionLabel(this.currentLanguage, current?.label ?? 'Português (Brasil)');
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

    ngAfterViewInit(): void {
        if (this.destroyed || !this.visible) {
            return;
        }
        this.disableNativeCollapsibleScroll();
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
            this.collapsibleStabilityRafId = window.requestAnimationFrame(() => {
                this.collapsibleStabilityRafId = null;
                if (!this.destroyed && this.visible) {
                    this.disableNativeCollapsibleScroll();
                    this.syncContentsTabLabel();
                    this.syncGradesReportSwitcher();
                    this.syncActiveTabScrollTracking();
                }
            });
        }
        if (!this.moduleContext) {
            this.setupGradesReportObserver();
            this.syncContentsTabLabel();
            this.syncGradesReportSwitcher();
            this.syncActiveTabScrollTracking();
        }
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['courseId']) {
            this.hasVisibleBlocks = false;
            this.blocksCheckSeq++;
            this.lastActiveTabPage = undefined;
            this.lastActiveTabIndex = -1;
            this.refreshUserIdentity();
            if (this.gradesReportRef) {
                this.gradesReportRef.instance.courseId = this.courseId;
                this.gradesReportRef.changeDetectorRef.markForCheck();
            }
            if (this.visible) {
                this.a11y.init();
                void this.refreshVisibleBlocks();
                this.disableNativeCollapsibleScroll();
                if (!this.moduleContext) {
                    this.syncContentsTabLabel();
                    this.syncGradesReportSwitcher();
                    this.syncActiveTabScrollTracking();
                }
            }
        }
        if (changes['courseId'] || changes['module'] || changes['moduleContext']) {
            this.forumSearchEnabled = false;
            this.forumSearchCheckSeq++;
            if (this.visible && this.moduleContext && this.module?.modname === 'forum') {
                void this.refreshForumSearchAvailability();
            }
        }
    }

    ngOnDestroy(): void {
        this.destroyed = true;
        if (this.collapsibleStabilityRafId !== null && typeof window !== 'undefined'
            && typeof window.cancelAnimationFrame === 'function') {
            window.cancelAnimationFrame(this.collapsibleStabilityRafId);
            this.collapsibleStabilityRafId = null;
        }
        if (this.tabTransitionTimer !== undefined) {
            clearTimeout(this.tabTransitionTimer);
            this.tabTransitionTimer = undefined;
        }
        this.routerEventsSub?.unsubscribe();
        this.routerEventsSub = undefined;
        this.tabsMutationObserver?.disconnect();
        this.tabsMutationObserver = undefined;
        this.tabsBarMutationObserver?.disconnect();
        this.tabsBarMutationObserver = undefined;
        this.subheadersResizeObserver?.disconnect();
        this.subheadersResizeObserver = undefined;
        this.observedResizeEls.clear();
        this.lastActiveTabPage = undefined;
        this.lastActiveTabIndex = -1;
        this.detachActiveTabScrollTracking();
        this.destroyGradesReportSwitcher();
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener(IFRN_OPEN_COURSE_SUMMARY_EVENT, this.onSummaryRequest);
            window.removeEventListener(IFRN_OPEN_COURSE_HELP_EVENT, this.onHelpRequest);
        }
        if (this.internalPageScreenOpen || this.internalPageInBrowser) {
            this.suapProfileBrowser.close?.();
        }
        this.profileOpen = false;
        this.a11yOpen = false;
        this.helpOpen = false;
        this.fallbackMenuOpen = false;
        this.internalPageScreenOpen = false;
        this.internalPageInBrowser = false;
        this.internalPageTitle = '';
    }

    /**
     * Desativa o comportamento de snap/recolhimento automático do `CoreCollapsibleHeaderDirective`
     * quando o cabeçalho DSGOV substitui a toolbar nativa. Sem a toolbar nativa visível,
     * `collapsedHeaderTitle.getBoundingClientRect().top` vira `0`, inflando `titleCollapseScrollDistance`
     * e fazendo o `ionScrollEnd` chamar `content.scrollToPoint(...)` automaticamente perto do topo.
     */
    disableNativeCollapsibleScroll(): void {
        const hostEl = this.hostRef?.nativeElement;
        if (!hostEl || typeof hostEl.closest !== 'function') {
            return;
        }

        const pageEl = hostEl.closest<HTMLElement>('.ion-page');
        const headerEl = pageEl?.querySelector<HTMLElement>(':scope > ion-header')
            ?? hostEl.closest<HTMLElement>('ion-header');

        if (headerEl && typeof CoreDirectivesRegistry?.resolve === 'function') {
            const collapsible = CoreDirectivesRegistry.resolve(headerEl, CoreCollapsibleHeaderDirective);
            if (collapsible && typeof collapsible.setEnabled === 'function') {
                void collapsible.setEnabled(false);
            }
        }

        if (pageEl) {
            pageEl.classList.add('ifrn-course-scroll-stable');
        }
    }

    /** Observa trocas de aba na disciplina para montar o seletor de relatórios na aba Notas. */
    private setupGradesReportObserver(): void {
        if (!this.routerEventsSub && this.router?.events) {
            this.routerEventsSub = this.router.events.subscribe(event => {
                if (!this.destroyed && event instanceof NavigationEnd) {
                    this.fallbackMenuOpen = false;
                    this.disableNativeCollapsibleScroll();
                    this.syncContentsTabLabel();
                    this.syncGradesReportSwitcher();
                    this.syncActiveTabScrollTracking();
                }
            });
        }

        const hostEl = this.hostRef?.nativeElement;
        const pageEl = hostEl?.closest<HTMLElement>('page-core-course-index');
        const outletEl = pageEl?.querySelector<HTMLElement>('core-tabs-outlet ion-router-outlet');
        if (!this.tabsMutationObserver && outletEl && typeof MutationObserver === 'function') {
            this.tabsMutationObserver = new MutationObserver(records => {
                // Ignore list items, avatars and loading indicators inside the native tab.
                const tabChanged = records.some(({ target, type }) =>
                    target === outletEl || target.parentNode === outletEl ||
                    (type === 'childList' && (target as Element).matches('ion-content, core-split-view')));
                if (!tabChanged) {
                    return;
                }

                if (!this.destroyed) {
                    this.syncContentsTabLabel();
                    this.syncGradesReportSwitcher();
                    this.syncActiveTabScrollTracking();
                }
            });
            this.tabsMutationObserver.observe(outletEl, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['class'],
            });
        }

        const tabsBarEl = pageEl?.querySelector<HTMLElement>('core-tabs-outlet .core-tabs-bar');
        if (!this.tabsBarMutationObserver && tabsBarEl && typeof MutationObserver === 'function') {
            this.tabsBarMutationObserver = new MutationObserver(() => {
                if (!this.destroyed) {
                    this.syncContentsTabLabel();
                    if (pageEl) {
                        this.measureCourseSubheaders(pageEl);
                    }
                }
            });
            this.tabsBarMutationObserver.observe(tabsBarEl, {
                childList: true,
                subtree: true,
                characterData: true,
                attributes: true,
                attributeFilter: ['hidden'],
            });
        }
    }

    /**
     * Mantém o rótulo da primeira aba do curso (ao lado de Participantes) como "Conteúdo"
     * em português ("Content" em inglês), sem alterar globalmente a chave `core.course`
     * usada em outras telas nativas (como Calendário).
     */
    syncContentsTabLabel(): void {
        if (this.destroyed || this.moduleContext || !this.visible) {
            return;
        }
        const hostEl = this.hostRef?.nativeElement;
        const coursePage = hostEl?.closest<HTMLElement>('page-core-course-index');
        if (!coursePage || typeof coursePage.querySelectorAll !== 'function') {
            return;
        }

        const targetLabel = getIfrnCurrentLanguage() === 'en' ? 'Content' : 'Conteúdo';
        const buttons = Array.from(coursePage.querySelectorAll('.core-tabs-bar ion-tab-button'));
        for (const button of buttons) {
            const tabAttr = (button.getAttribute('tab') || '').trim().toLowerCase();
            const heading = button.querySelector<HTMLElement>('ion-label h2, h2');
            if (!heading) {
                continue;
            }
            const currentText = (heading.textContent || '').trim();
            const isContentsTab = tabAttr === 'contents' || tabAttr.endsWith('/contents')
                || currentText.toLowerCase() === 'curso' || currentText.toLowerCase() === 'course';
            if (!isContentsTab) {
                continue;
            }
            if (currentText !== targetLabel) {
                heading.textContent = targetLabel;
            }
            break;
        }
    }

    /**
     * Aplica transição direcional suave (slide + fade) ao alternar entre abas do curso.
     *
     * @param coursePage Elemento raiz da página do curso.
     * @param activeTabPage Elemento da aba recém-ativada.
     */
    private animateCourseTabEntrance(coursePage: HTMLElement, activeTabPage: HTMLElement): void {
        const slides = typeof coursePage.querySelectorAll === 'function'
            ? Array.from(coursePage.querySelectorAll('.core-tabs-bar swiper-slide:not(.hidden)'))
            : [];
        const nextIndex = slides.findIndex(slide =>
            slide.classList.contains('selected') || slide.getAttribute('aria-selected') === 'true');

        const previousPage = this.lastActiveTabPage;
        const previousIndex = this.lastActiveTabIndex;
        this.lastActiveTabPage = activeTabPage;
        if (nextIndex >= 0) {
            this.lastActiveTabIndex = nextIndex;
        }

        if (!previousPage || previousPage === activeTabPage) {
            return;
        }

        const reducedMotion = this.a11y.isEnabled('stop_animations')
            || (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
                && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        if (reducedMotion) {
            return;
        }

        const enterClass = nextIndex >= 0 && previousIndex >= 0 && nextIndex !== previousIndex
            ? (nextIndex > previousIndex ? 'ifrn-tab-enter-from-right' : 'ifrn-tab-enter-from-left')
            : 'ifrn-tab-enter-fade';

        activeTabPage.classList.remove('ifrn-tab-enter-from-right', 'ifrn-tab-enter-from-left', 'ifrn-tab-enter-fade');
        activeTabPage.classList.add(enterClass);

        const clearClasses = (): void => {
            activeTabPage.classList.remove('ifrn-tab-enter-from-right', 'ifrn-tab-enter-from-left', 'ifrn-tab-enter-fade');
        };
        if (typeof activeTabPage.addEventListener === 'function') {
            activeTabPage.addEventListener('animationend', clearClasses, { once: true });
        }
        if (this.tabTransitionTimer !== undefined) {
            clearTimeout(this.tabTransitionTimer);
        }
        this.tabTransitionTimer = setTimeout(() => {
            this.tabTransitionTimer = undefined;
            clearClasses();
        }, 280);
    }

    /**
     * Mede as alturas do cabeçalho fixo, do banner da disciplina e da barra de abas para
     * posicionar banner + abas ancorados no topo da rolagem sem jamais alterar layout durante o scroll.
     *
     * @param coursePage Elemento raiz `page-core-course-index`.
     */
    private measureCourseSubheaders(coursePage: HTMLElement): void {
        const headerEl = coursePage.querySelector<HTMLElement>(':scope > ion-header');
        const bannerEl = coursePage.querySelector<HTMLElement>(':scope > .core-course-header');
        const tabsBarEl = coursePage.querySelector<HTMLElement>('.core-tabs-bar');

        this.trackedCoursePage = coursePage;
        this.trackedBannerEl = bannerEl ?? undefined;
        this.trackedTabsBarEl = tabsBarEl ?? undefined;

        if (typeof ResizeObserver === 'function') {
            if (!this.subheadersResizeObserver) {
                this.subheadersResizeObserver = new ResizeObserver(() => {
                    if (!this.destroyed && this.trackedCoursePage) {
                        this.measureCourseSubheaders(this.trackedCoursePage);
                    }
                });
            }
            for (const el of [headerEl, bannerEl, tabsBarEl]) {
                if (el && !this.observedResizeEls.has(el)) {
                    this.subheadersResizeObserver.observe(el);
                    this.observedResizeEls.add(el);
                }
            }
        }

        const appbarHeight = Math.round(headerEl?.offsetHeight || 0);
        const bannerHeight = Math.round(bannerEl?.offsetHeight || 0);
        const tabsVisible = !!tabsBarEl && !tabsBarEl.hidden;
        const tabsHeight = tabsVisible ? Math.round(tabsBarEl.offsetHeight || 0) : 0;
        const subheadersHeight = bannerHeight + tabsHeight;

        const ready = appbarHeight > 0 && bannerHeight > 0;
        const dimensionsChanged = appbarHeight !== this.cachedAppbarHeight
            || bannerHeight !== this.cachedBannerHeight
            || subheadersHeight !== this.cachedSubheadersHeight;

        this.cachedAppbarHeight = appbarHeight;
        this.cachedBannerHeight = bannerHeight;
        this.cachedSubheadersHeight = subheadersHeight;

        if (ready) {
            if (dimensionsChanged && coursePage.style && typeof coursePage.style.setProperty === 'function') {
                coursePage.style.setProperty('--ifrn-course-appbar-height', `${appbarHeight}px`);
                coursePage.style.setProperty('--ifrn-course-banner-height', `${bannerHeight}px`);
                coursePage.style.setProperty('--ifrn-course-subheaders-height', `${subheadersHeight}px`);
            }
            coursePage.classList.add('ifrn-course-subheaders-scroll-linked');
            const currentScrollTop = Math.max(0, this.trackedScrollEl?.scrollTop ?? 0);
            this.applyCourseSubheadersScrollTop(coursePage, currentScrollTop, dimensionsChanged);
        } else {
            coursePage.classList.remove('ifrn-course-subheaders-scroll-linked', 'ifrn-course-subheaders-hidden');
            this.resetSubheadersTransform();
        }
    }

    /**
     * Aplica o deslocamento GPU (`translate3d`) 1:1 sem tocar em propriedades de layout.
     * Quando a rolagem está abaixo de `subheadersHeight` (descendo ou subindo no meio da página),
     * não executa nenhuma escrita no DOM.
     *
     * @param coursePage Elemento raiz `page-core-course-index`.
     * @param scrollTop Posição vertical atual da rolagem em pixels.
     * @param force Força atualização mesmo se o valor calculado coincidir com o anterior.
     */
    private applyCourseSubheadersScrollTop(coursePage: HTMLElement, scrollTop: number, force = false): void {
        const state = computeCourseSubheadersScrollState({
            scrollTop,
            subheadersHeight: this.cachedSubheadersHeight,
        });
        const offset = Math.round(state.offset * 2) / 2;

        if (!force && offset === this.lastSubheadersOffset && state.hidden === this.lastSubheadersHidden) {
            return;
        }

        if (force || offset !== this.lastSubheadersOffset) {
            const transformValue = offset > 0 ? `translate3d(0, ${-offset}px, 0)` : 'translate3d(0, 0, 0)';
            if (this.trackedBannerEl?.style) {
                this.trackedBannerEl.style.transform = transformValue;
            }
            if (this.trackedTabsBarEl?.style) {
                this.trackedTabsBarEl.style.transform = transformValue;
            }
            this.lastSubheadersOffset = offset;
        }

        if (force || state.hidden !== this.lastSubheadersHidden) {
            coursePage.classList.toggle('ifrn-course-subheaders-hidden', state.hidden);
            this.lastSubheadersHidden = state.hidden;
        }
    }

    private resetSubheadersTransform(): void {
        if (this.trackedBannerEl?.style) {
            this.trackedBannerEl.style.transform = '';
        }
        if (this.trackedTabsBarEl?.style) {
            this.trackedTabsBarEl.style.transform = '';
        }
        this.lastSubheadersOffset = -1;
        this.lastSubheadersHidden = false;
    }

    /**
     * Observa passivamente a rolagem nativa da aba ativa do curso para deslizar banner + abas
     * 1:1 com o topo da página (sem reaparecer no meio da rolagem e sem transição de altura/reflow).
     */
    syncActiveTabScrollTracking(): void {
        if (this.destroyed || this.moduleContext || !this.visible) {
            return;
        }

        const hostEl = this.hostRef?.nativeElement;
        const coursePage = hostEl?.closest<HTMLElement>('page-core-course-index');
        if (!coursePage) {
            return;
        }

        this.measureCourseSubheaders(coursePage);

        const activeTabPage = coursePage.querySelector<HTMLElement>(
            'core-tabs-outlet ion-router-outlet > .ion-page:not(.ion-page-hidden)',
        );
        if (activeTabPage) {
            this.animateCourseTabEntrance(coursePage, activeTabPage);
        }

        const contentEl = activeTabPage?.querySelector<HTMLIonContentElement>('core-split-view > ion-content.menu')
            ?? activeTabPage?.querySelector<HTMLIonContentElement>(':scope > ion-content')
            ?? null;

        if (!contentEl) {
            return;
        }

        if (this.trackedScrollContent === contentEl) {
            if (this.trackedScrollEl) {
                this.applyCourseSubheadersScrollTop(coursePage, this.trackedScrollEl.scrollTop);
            }

            return;
        }

        this.detachActiveTabScrollTracking();
        this.trackedScrollContent = contentEl;
        this.trackedScrollEl = undefined;
        this.applyCourseSubheadersScrollTop(coursePage, 0, true);

        const attachIonScrollFallback = (): void => {
            if (this.destroyed || this.trackedScrollContent !== contentEl || this.trackedIonScrollListener) {
                return;
            }
            contentEl.scrollEvents = true;
            const ionListener: EventListener = (event: Event) => {
                if (this.destroyed || this.trackedScrollContent !== contentEl) {
                    return;
                }
                const detail = (event as CustomEvent<{ scrollTop?: number }>).detail;
                const scrollTop = typeof detail?.scrollTop === 'number'
                    ? detail.scrollTop
                    : (this.trackedScrollEl?.scrollTop ?? 0);
                this.applyCourseSubheadersScrollTop(coursePage, scrollTop);
            };
            this.trackedIonScrollListener = ionListener;
            contentEl.addEventListener('ionScroll', ionListener);
        };

        if (typeof contentEl.getScrollElement === 'function') {
            void contentEl.getScrollElement().then((scrollEl) => {
                if (this.destroyed || this.trackedScrollContent !== contentEl) {
                    return undefined;
                }
                if (!scrollEl || typeof scrollEl.addEventListener !== 'function') {
                    attachIonScrollFallback();

                    return undefined;
                }
                this.trackedScrollEl = scrollEl;
                const nativeListener: EventListener = () => {
                    if (this.destroyed || this.trackedScrollEl !== scrollEl) {
                        return;
                    }
                    this.applyCourseSubheadersScrollTop(coursePage, scrollEl.scrollTop);
                };
                this.trackedNativeScrollListener = nativeListener;
                scrollEl.addEventListener('scroll', nativeListener, { passive: true });
                this.applyCourseSubheadersScrollTop(coursePage, scrollEl.scrollTop, true);

                return undefined;
            }).catch(() => {
                attachIonScrollFallback();
            });
        } else {
            attachIonScrollFallback();
        }
    }

    private detachActiveTabScrollTracking(): void {
        if (this.trackedScrollEl && this.trackedNativeScrollListener) {
            this.trackedScrollEl.removeEventListener('scroll', this.trackedNativeScrollListener);
        }
        if (this.trackedScrollContent && this.trackedIonScrollListener) {
            this.trackedScrollContent.removeEventListener('ionScroll', this.trackedIonScrollListener);
        }
        this.trackedScrollContent = undefined;
        this.trackedScrollEl = undefined;
        this.trackedNativeScrollListener = undefined;
        this.trackedIonScrollListener = undefined;

        const coursePage = this.trackedCoursePage ?? this.hostRef?.nativeElement?.closest<HTMLElement>('page-core-course-index');
        coursePage?.classList.remove('ifrn-course-subheaders-hidden');
        this.resetSubheadersTransform();
    }

    /**
     * Monta `IfrnCourseGradesReportComponent` (`Relatório do usuário` / `Relatório geral`)
     * no topo da aba Notas ativa (estudante em `page-core-grades-course` ou docente em `participant-grades`).
     */
    syncGradesReportSwitcher(): void {
        if (this.destroyed || this.moduleContext || !this.visible) {
            return;
        }

        const hostEl = this.hostRef?.nativeElement;
        const coursePage = hostEl?.closest<HTMLElement>('page-core-course-index');
        if (!coursePage) {
            return;
        }

        const activeTabPage = coursePage.querySelector<HTMLElement>(
            'core-tabs-outlet ion-router-outlet > .ion-page:not(.ion-page-hidden)',
        );
        if (!activeTabPage) {
            return;
        }

        const tagName = activeTabPage.tagName.toLowerCase();
        const currentUrl = this.router?.url || CoreNavigator.getCurrentPath() || '';
        const isStudentGradesTab = tagName === 'page-core-grades-course';
        const isTeacherGradesTab = tagName === 'page-core-user-participants'
            && /(?:^|\/)(?:participant-grades|grades-participants)(?:\/|$|\?)/.test(currentUrl);

        if (!isStudentGradesTab && !isTeacherGradesTab) {
            if (this.gradesReportPageEl && this.gradesReportPageEl === activeTabPage) {
                this.destroyGradesReportSwitcher();
            }

            return;
        }

        if (this.gradesReportRef && this.gradesReportPageEl === activeTabPage
            && this.gradesReportHostEl?.isConnected) {
            if (this.gradesReportRef.instance.courseId !== this.courseId) {
                this.gradesReportRef.instance.courseId = this.courseId;
                this.gradesReportRef.changeDetectorRef.markForCheck();
            }

            return;
        }

        this.destroyGradesReportSwitcher();

        const contentEl = activeTabPage.querySelector<HTMLElement>(':scope > ion-content');
        if (!contentEl || !this.appRef || !this.environmentInjector) {
            return;
        }

        const container = contentEl.ownerDocument.createElement('div');
        container.className = 'ifrn-grades-report-host';
        const loadingEl = contentEl.querySelector(':scope > core-loading');
        if (loadingEl) {
            contentEl.insertBefore(container, loadingEl);
        } else {
            contentEl.prepend(container);
        }

        const ref = createComponent(IfrnCourseGradesReportComponent, {
            environmentInjector: this.environmentInjector,
            hostElement: container,
        });
        ref.instance.courseId = this.courseId;
        ref.instance.showParticipants = isTeacherGradesTab;
        ref.instance.onModeChange = (mode: IfrnGradesReportMode): void => {
            activeTabPage.classList.toggle('ifrn-grades-overview-active', mode === 'overview');
        };
        this.appRef.attachView(ref.hostView);
        ref.changeDetectorRef.detectChanges();

        this.gradesReportRef = ref;
        this.gradesReportHostEl = container;
        this.gradesReportPageEl = activeTabPage;
    }

    private destroyGradesReportSwitcher(): void {
        if (this.gradesReportPageEl) {
            this.gradesReportPageEl.classList.remove('ifrn-grades-overview-active');
            this.gradesReportPageEl = undefined;
        }
        if (this.gradesReportRef) {
            this.appRef?.detachView(this.gradesReportRef.hostView);
            this.gradesReportRef.destroy();
            this.gradesReportRef = undefined;
        }
        if (this.gradesReportHostEl) {
            this.gradesReportHostEl.remove();
            this.gradesReportHostEl = undefined;
        }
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
        this.a11yOpen = false;
        this.profileOpen = false;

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

        if (this.fallbackMenuOpen) {
            this.fallbackMenuOpen = false;
            this.cdr?.detectChanges?.();
        }
        this.fallbackMenuOpen = true;
        this.cdr?.markForCheck?.();
        void this.refreshVisibleBlocks();
        if (this.moduleContext && this.module?.modname === 'forum') {
            void this.refreshForumSearchAvailability();
        }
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
            await CoreAlerts.showError('As notificações estão desativadas neste ambiente.');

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
                throw new Error('Não foi possível abrir as notificações. Tente novamente.');
            }
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, 'Não foi possível abrir as notificações. Tente novamente.'),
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
            await CoreAlerts.showError('As mensagens não estão disponíveis neste ambiente.');

            return;
        }
        this.fallbackMenuOpen = false;
        this.busy = true;
        try {
            const enabled = await AddonMessages.isPluginEnabled(site.getId());
            if (!enabled) {
                await CoreAlerts.showError('As mensagens não estão habilitadas neste ambiente.');

                return;
            }
            const navigated = await CoreNavigator.navigateToSitePath(ADDON_MESSAGES_PAGE_NAME, {
                siteId: site.getId(),
                preferCurrentTab: true,
            });
            if (!navigated) {
                throw new Error('Não foi possível abrir as mensagens. Tente novamente.');
            }
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, 'Não foi possível abrir as mensagens. Tente novamente.'),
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
            this.syncContentsTabLabel();
            this.profileView = 'preferences';
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, 'Não foi possível alterar o idioma. Tente novamente.'),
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
            await CoreAlerts.showError('As preferências de notificação estão desativadas neste ambiente.');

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
                throw new Error('Não foi possível abrir as preferências de notificação. Tente novamente.');
            }
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, 'Não foi possível abrir as preferências de notificação. Tente novamente.'),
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
            await CoreAlerts.showError('As preferências de mensagens não estão disponíveis neste ambiente.');

            return;
        }
        this.closeProfile();
        this.busy = true;
        try {
            const enabled = await AddonMessages.isPluginEnabled(site.getId());
            if (!enabled) {
                await CoreAlerts.showError('As mensagens não estão habilitadas neste ambiente.');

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
                throw new Error('Não foi possível abrir as preferências de mensagens. Tente novamente.');
            }
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, 'Não foi possível abrir as preferências de mensagens. Tente novamente.'),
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
            await CoreAlerts.showError('Os emblemas não estão disponíveis neste ambiente.');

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
                throw new Error('Não foi possível abrir os emblemas. Tente novamente.');
            }
        } catch (error) {
            if (!this.destroyed) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, 'Não foi possível abrir os emblemas. Tente novamente.'),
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
        if (this.busy || this.internalPageScreenOpen || this.internalPageInBrowser) {
            return;
        }
        const page = getPainelHelpLink(id);
        if (!page) {
            return;
        }
        this.helpOpen = false;
        this.openInternalBrowserPage(page, 'Não foi possível abrir o link de ajuda.');
    }

    closeInternalPageScreen(): void {
        this.suapProfileBrowser.close?.();
        this.internalPageScreenOpen = false;
        this.internalPageInBrowser = false;
        this.internalPageTitle = '';
        this.busy = false;
    }

    onInternalPageScreenDismiss(): void {
        if (this.internalPageInBrowser) {
            return;
        }
        this.closeInternalPageScreen();
    }

    /**
     * Abre páginas internas autorizadas (Ajuda e Perfil SUAP) com tela de carregamento
     * institucional cancelável até o destino real concluir o carregamento no InAppBrowser.
     *
     * @param page Configuração local da página autorizada.
     * @param fallbackError Mensagem padrão em caso de erro de carregamento.
     */
    private openInternalBrowserPage(page: InternalBrowserPage, fallbackError: string): void {
        this.internalPageTitle = page.title;
        this.internalPageScreenOpen = true;
        this.internalPageInBrowser = false;
        this.busy = true;
        this.cdr?.markForCheck?.();

        const handlers = {
            onReady: () => {
                if (this.destroyed) {
                    return;
                }
                // Mantém o modal de carregamento sob a janela nativa do InAppBrowser até onExit.
                this.internalPageInBrowser = true;
                this.cdr?.markForCheck?.();
            },
            onError: (message: string) => {
                this.busy = false;
                this.internalPageInBrowser = false;
                this.internalPageScreenOpen = false;
                this.cdr?.markForCheck?.();
                if (!this.destroyed) {
                    void CoreAlerts.showError(formatIfrnErrorMessage(message, fallbackError));
                }
            },
            onExit: () => {
                this.busy = false;
                this.internalPageInBrowser = false;
                this.internalPageScreenOpen = false;
                this.cdr?.markForCheck?.();
            },
        };

        if (page === SUAP_PROFILE_PAGE && typeof this.suapProfileBrowser.open === 'function') {
            this.suapProfileBrowser.open(handlers);
        } else {
            this.suapProfileBrowser.openPage(page, handlers);
        }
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
                    formatIfrnErrorMessage(error, 'Não foi possível abrir a gaveta de blocos. Tente novamente.'),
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
        if (typeof CoreBlockHelper?.getCourseBlocks !== 'function') {
            this.hasVisibleBlocks = false;

            return;
        }
        const seq = ++this.blocksCheckSeq;
        try {
            const blocks = await CoreBlockHelper.getCourseBlocks(courseId);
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
                    formatIfrnErrorMessage(error, 'Não foi possível abrir o calendário. Tente novamente.'),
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
                    formatIfrnErrorMessage(error, 'Não foi possível abrir os detalhes da disciplina. Tente novamente.'),
                );
            }
        } finally {
            this.busy = false;
        }
    }

    /** Abre o resumo nativo da atividade (inclui sincronização offline e abertura no navegador conforme permissões). */
    async openModuleSummary(): Promise<void> {
        const module = this.module;
        if (!this.moduleSummaryAvailable || !module || this.busy || this.destroyed) {
            return;
        }
        const siteId = CoreSites.getCurrentSite()?.getId() || '';
        const courseId = this.courseId;
        if (!siteId) {
            return;
        }
        this.fallbackMenuOpen = false;
        this.busy = true;
        try {
            const [
                { CoreCourseModuleSummaryComponent },
                { CoreCourseModulePrefetchDelegate },
            ] = await Promise.all([
                import('@features/course/components/module-summary/module-summary'),
                import('@features/course/services/module-prefetch-delegate'),
            ]);
            if (this.destroyed || !this.visible || CoreSites.getCurrentSite()?.getId() !== siteId
                || this.courseId !== courseId || this.module?.id !== module.id) {
                return;
            }
            const prefetchHandler = typeof CoreCourseModulePrefetchDelegate?.getPrefetchHandlerFor === 'function'
                ? CoreCourseModulePrefetchDelegate.getPrefetchHandlerFor(module.modname)
                : undefined;
            const component = prefetchHandler?.component || '';
            const hasOffline = await this.checkModuleOfflineData(module, siteId);
            if (this.destroyed || !this.visible || CoreSites.getCurrentSite()?.getId() !== siteId
                || this.courseId !== courseId || this.module?.id !== module.id) {
                return;
            }
            const result = await CoreModals.openSideModal<{ action?: 'sync' | 'refresh' }>({
                component: CoreCourseModuleSummaryComponent,
                componentProps: {
                    moduleId: module.id,
                    module,
                    description: module.description || '',
                    component,
                    courseId,
                    hasOffline,
                },
            });
            if (result?.action === 'sync' && !this.destroyed && CoreSites.getCurrentSite()?.getId() === siteId
                && typeof prefetchHandler?.sync === 'function') {
                await prefetchHandler.sync(module, courseId);
            } else if (result?.action === 'refresh' && !this.destroyed && CoreSites.getCurrentSite()?.getId() === siteId) {
                if (typeof prefetchHandler?.invalidateModule === 'function') {
                    await prefetchHandler.invalidateModule(module, courseId);
                } else if (typeof CoreCourseModulePrefetchDelegate?.invalidateModules === 'function') {
                    await CoreCourseModulePrefetchDelegate.invalidateModules([module], courseId);
                }
            }
        } catch (error) {
            if (!this.destroyed && CoreSites.getCurrentSite()?.getId() === siteId) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, 'Não foi possível abrir as informações da atividade. Tente novamente.'),
                );
            }
        } finally {
            this.busy = false;
        }
    }

    /** Abre a pesquisa nativa de publicações do fórum quando a busca global do Moodle está habilitada. */
    async openForumSearch(): Promise<void> {
        const module = this.module;
        if (!this.forumSearchAvailable || !module || this.busy || this.destroyed) {
            return;
        }
        const siteId = CoreSites.getCurrentSite()?.getId() || '';
        const courseId = this.courseId;
        const forumId = module.instance;
        if (!siteId || !Number.isSafeInteger(forumId) || (forumId ?? 0) <= 0) {
            return;
        }
        this.fallbackMenuOpen = false;
        this.busy = true;
        try {
            const { ADDON_MOD_FORUM_SEARCH_PAGE_NAME } = await import('@addons/mod/forum/constants');
            if (this.destroyed || !this.visible || CoreSites.getCurrentSite()?.getId() !== siteId
                || this.courseId !== courseId || this.module?.id !== module.id) {
                return;
            }
            const navigated = await CoreNavigator.navigateToSitePath(ADDON_MOD_FORUM_SEARCH_PAGE_NAME, {
                siteId,
                preferCurrentTab: true,
                params: {
                    courseId,
                    forumId,
                },
            });
            if (!navigated) {
                throw new Error('Não foi possível abrir a pesquisa do fórum. Tente novamente.');
            }
        } catch (error) {
            if (!this.destroyed && CoreSites.getCurrentSite()?.getId() === siteId) {
                await CoreAlerts.showError(
                    formatIfrnErrorMessage(error, 'Não foi possível abrir a pesquisa do fórum. Tente novamente.'),
                );
            }
        } finally {
            this.busy = false;
        }
    }

    private async checkModuleOfflineData(module: CoreCourseModuleData, siteId: string): Promise<boolean> {
        const instance = module.instance ?? 0;
        if (!Number.isSafeInteger(instance) || instance <= 0) {
            return false;
        }
        try {
            if (module.modname === 'assign') {
                const { AddonModAssignOffline } = await import('@addons/mod/assign/services/assign-offline');

                return typeof AddonModAssignOffline?.hasAssignOfflineData === 'function'
                    ? await AddonModAssignOffline.hasAssignOfflineData(instance, siteId)
                    : false;
            }
            if (module.modname === 'forum') {
                const [
                    { AddonModForumOffline },
                    { CoreRatingOffline },
                ] = await Promise.all([
                    import('@addons/mod/forum/services/forum-offline'),
                    import('@features/rating/services/rating-offline'),
                ]);
                const [hasDiscussions, hasReplies, hasRatings] = await Promise.all([
                    typeof AddonModForumOffline?.hasNewDiscussions === 'function'
                        ? AddonModForumOffline.hasNewDiscussions(instance, siteId)
                        : Promise.resolve(false),
                    typeof AddonModForumOffline?.hasForumReplies === 'function'
                        ? AddonModForumOffline.hasForumReplies(instance, siteId)
                        : Promise.resolve(false),
                    typeof CoreRatingOffline?.hasRatings === 'function'
                        ? CoreRatingOffline.hasRatings('mod_forum', 'post', ContextLevel.MODULE, module.id, undefined, siteId)
                        : Promise.resolve(false),
                ]);

                return hasDiscussions || hasReplies || hasRatings;
            }
        } catch {
            return false;
        }

        return false;
    }

    private async refreshForumSearchAvailability(): Promise<void> {
        const module = this.module;
        const courseId = this.courseId;
        const siteId = CoreSites.getCurrentSite()?.getId() || '';
        const instance = module?.instance ?? 0;
        if (!this.visible || !this.moduleContext || !siteId || module?.modname !== 'forum'
            || !Number.isSafeInteger(courseId) || courseId <= 0
            || !Number.isSafeInteger(instance) || instance <= 0) {
            this.forumSearchEnabled = false;

            return;
        }
        const seq = ++this.forumSearchCheckSeq;
        try {
            const { CoreSearchGlobalSearch } = await import('@features/search/services/global-search');
            if (this.destroyed || seq !== this.forumSearchCheckSeq || this.courseId !== courseId
                || this.module?.id !== module.id || CoreSites.getCurrentSite()?.getId() !== siteId) {
                return;
            }
            if (typeof CoreSearchGlobalSearch?.isEnabled !== 'function' || !CoreSearchGlobalSearch.isEnabled()) {
                this.forumSearchEnabled = false;

                return;
            }
            const areas = typeof CoreSearchGlobalSearch.getSearchAreas === 'function'
                ? await CoreSearchGlobalSearch.getSearchAreas()
                : [];
            if (this.destroyed || seq !== this.forumSearchCheckSeq || this.courseId !== courseId
                || this.module?.id !== module.id || CoreSites.getCurrentSite()?.getId() !== siteId) {
                return;
            }
            this.forumSearchEnabled = Array.isArray(areas) && areas.some((area) => area?.id === 'mod_forum-post');
        } catch {
            if (!this.destroyed && seq === this.forumSearchCheckSeq && this.courseId === courseId
                && this.module?.id === module.id) {
                this.forumSearchEnabled = false;
            }
        }
    }

    openSuapProfile(): void {
        if (this.busy || this.internalPageScreenOpen || this.internalPageInBrowser) {
            return;
        }
        this.profileOpen = false;
        this.openInternalBrowserPage(SUAP_PROFILE_PAGE, 'Não foi possível abrir o perfil no SUAP.');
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
                    formatIfrnErrorMessage(error, 'Não foi possível encerrar a sessão. Tente novamente.'),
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
