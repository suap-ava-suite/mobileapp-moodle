import {
    AfterViewInit,
    ApplicationRef,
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
import { SuapProfileBrowserService } from '../services_mobile/suap-profile-browser.service';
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

export const IFRN_OPEN_COURSE_MENU_EVENT = 'ifrn:course-menu-open';
export const IFRN_OPEN_COURSE_SUMMARY_EVENT = 'ifrn:course-open-summary';
export const IFRN_OPEN_COURSE_HELP_EVENT = 'ifrn:course-open-help';

export interface CourseSubheadersScrollState {
    hidden: boolean;
    lastScrollTop: number;
    accumulatedDelta: number;
    lockUntil: number;
}

/**
 * Máquina de estados pura para ocultar o banner da disciplina e a barra de abas ao rolar para baixo
 * e restaurá-los ao rolar para cima, mantendo apenas cabeçalho + breadcrumb fixos no topo e sem
 * jamais chamar `scrollToPoint` (zero puxão automático).
 */
export function computeNextCourseSubheadersState(
    state: CourseSubheadersScrollState,
    params: {
        scrollTop: number;
        maxScrollTop: number;
        collapsibleHeight: number;
        now: number;
    },
): { nextState: CourseSubheadersScrollState; changed: boolean } {
    const scrollTop = Math.max(0, Number.isFinite(params.scrollTop) ? params.scrollTop : 0);
    const maxScrollTop = Math.max(0, Number.isFinite(params.maxScrollTop) ? params.maxScrollTop : 0);
    const collapsibleHeight = Math.max(0, Number.isFinite(params.collapsibleHeight) ? params.collapsibleHeight : 0);

    if (params.now < state.lockUntil) {
        return {
            nextState: {
                ...state,
                lastScrollTop: scrollTop,
                accumulatedDelta: 0,
            },
            changed: false,
        };
    }

    if (scrollTop <= 10) {
        const changed = state.hidden;

        return {
            nextState: {
                hidden: false,
                lastScrollTop: scrollTop,
                accumulatedDelta: 0,
                lockUntil: changed ? params.now + 260 : state.lockUntil,
            },
            changed,
        };
    }

    const delta = scrollTop - state.lastScrollTop;
    if (Math.abs(delta) < 1) {
        return { nextState: state, changed: false };
    }

    const sameDirection = (delta > 0 && state.accumulatedDelta >= 0) || (delta < 0 && state.accumulatedDelta <= 0);
    const accumulatedDelta = sameDirection ? state.accumulatedDelta + delta : delta;

    const minScrollableRoom = Math.max(180, collapsibleHeight + 72);
    if (!state.hidden && scrollTop >= 56 && accumulatedDelta >= 24 && maxScrollTop >= minScrollableRoom) {
        return {
            nextState: {
                hidden: true,
                lastScrollTop: scrollTop,
                accumulatedDelta: 0,
                lockUntil: params.now + 260,
            },
            changed: true,
        };
    }

    if (state.hidden && accumulatedDelta <= -20) {
        return {
            nextState: {
                hidden: false,
                lastScrollTop: scrollTop,
                accumulatedDelta: 0,
                lockUntil: params.now + 260,
            },
            changed: true,
        };
    }

    return {
        nextState: {
            ...state,
            lastScrollTop: scrollTop,
            accumulatedDelta,
        },
        changed: false,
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
    imports: [CoreSharedModule, IfrnCourseBreadcrumbBarComponent],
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
    hasVisibleBlocks = false;
    forumSearchEnabled = false;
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
    private forumSearchCheckSeq = 0;
    private routerEventsSub?: Subscription;
    private tabsMutationObserver?: MutationObserver;
    private collapsibleStabilityRafId: number | null = null;
    private gradesReportRef?: ComponentRef<IfrnCourseGradesReportComponent>;
    private gradesReportHostEl?: HTMLElement;
    private gradesReportPageEl?: HTMLElement;
    private trackedScrollContent?: HTMLIonContentElement;
    private trackedScrollEl?: HTMLElement;
    private trackedScrollListener?: EventListener;
    private subheadersScrollState: CourseSubheadersScrollState = {
        hidden: false,
        lastScrollTop: 0,
        accumulatedDelta: 0,
        lockUntil: 0,
    };
    private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef, { optional: true });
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
                    this.syncGradesReportSwitcher();
                    this.syncActiveTabScrollTracking();
                }
            });
        }
        if (!this.moduleContext) {
            this.setupGradesReportObserver();
            this.syncGradesReportSwitcher();
            this.syncActiveTabScrollTracking();
        }
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['courseId']) {
            this.hasVisibleBlocks = false;
            this.blocksCheckSeq++;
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
        this.routerEventsSub?.unsubscribe();
        this.routerEventsSub = undefined;
        this.tabsMutationObserver?.disconnect();
        this.tabsMutationObserver = undefined;
        this.detachActiveTabScrollTracking();
        this.destroyGradesReportSwitcher();
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener(IFRN_OPEN_COURSE_SUMMARY_EVENT, this.onSummaryRequest);
            window.removeEventListener(IFRN_OPEN_COURSE_HELP_EVENT, this.onHelpRequest);
        }
        this.profileOpen = false;
        this.a11yOpen = false;
        this.helpOpen = false;
        this.fallbackMenuOpen = false;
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
                    this.disableNativeCollapsibleScroll();
                    this.syncGradesReportSwitcher();
                    this.syncActiveTabScrollTracking();
                }
            });
        }

        const hostEl = this.hostRef?.nativeElement;
        const pageEl = hostEl?.closest<HTMLElement>('page-core-course-index');
        const outletEl = pageEl?.querySelector<HTMLElement>('core-tabs-outlet ion-router-outlet');
        if (!this.tabsMutationObserver && outletEl && typeof MutationObserver === 'function') {
            this.tabsMutationObserver = new MutationObserver(() => {
                if (!this.destroyed) {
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
    }

    /**
     * Observa passivamente `ionScroll` da aba ativa do curso para recolher banner + abas
     * ao rolar para baixo e restaurá-los ao rolar para cima, deixando fixos apenas cabeçalho e breadcrumb.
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

        const activeTabPage = coursePage.querySelector<HTMLElement>(
            'core-tabs-outlet ion-router-outlet > .ion-page:not(.ion-page-hidden)',
        );
        const contentEl = activeTabPage?.querySelector<HTMLIonContentElement>(':scope > ion-content') ?? null;

        if (!contentEl) {
            return;
        }

        if (this.trackedScrollContent === contentEl) {
            return;
        }

        this.detachActiveTabScrollTracking();
        this.subheadersScrollState = {
            hidden: false,
            lastScrollTop: 0,
            accumulatedDelta: 0,
            lockUntil: 0,
        };
        coursePage.classList.remove('ifrn-course-subheaders-hidden');

        contentEl.scrollEvents = true;
        this.trackedScrollContent = contentEl;
        this.trackedScrollEl = undefined;

        if (typeof contentEl.getScrollElement === 'function') {
            void contentEl.getScrollElement().then((scrollEl) => {
                if (!this.destroyed && this.trackedScrollContent === contentEl) {
                    this.trackedScrollEl = scrollEl;
                    this.subheadersScrollState.lastScrollTop = Math.max(0, scrollEl?.scrollTop ?? 0);
                }
            }).catch(() => undefined);
        }

        const listener: EventListener = (event: Event) => {
            if (this.destroyed || this.trackedScrollContent !== contentEl) {
                return;
            }
            const detail = (event as CustomEvent<{ scrollTop?: number }>).detail;
            const scrollEl = this.trackedScrollEl;
            const scrollTop = typeof detail?.scrollTop === 'number'
                ? detail.scrollTop
                : (scrollEl?.scrollTop ?? 0);
            const maxScrollTop = scrollEl
                ? Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight)
                : 0;
            const bannerEl = coursePage.querySelector<HTMLElement>(':scope > .core-course-header');
            const tabsBarEl = coursePage.querySelector<HTMLElement>('.core-tabs-bar');
            const collapsibleHeight = (bannerEl?.offsetHeight || 100) + (tabsBarEl?.offsetHeight || 48);

            const { nextState, changed } = computeNextCourseSubheadersState(this.subheadersScrollState, {
                scrollTop,
                maxScrollTop,
                collapsibleHeight,
                now: typeof performance !== 'undefined' && typeof performance.now === 'function'
                    ? performance.now()
                    : Date.now(),
            });
            this.subheadersScrollState = nextState;
            if (changed) {
                coursePage.classList.toggle('ifrn-course-subheaders-hidden', nextState.hidden);
            }
        };

        this.trackedScrollListener = listener;
        contentEl.addEventListener('ionScroll', listener);
    }

    private detachActiveTabScrollTracking(): void {
        if (this.trackedScrollContent && this.trackedScrollListener) {
            this.trackedScrollContent.removeEventListener('ionScroll', this.trackedScrollListener);
        }
        this.trackedScrollContent = undefined;
        this.trackedScrollEl = undefined;
        this.trackedScrollListener = undefined;

        const hostEl = this.hostRef?.nativeElement;
        const coursePage = hostEl?.closest<HTMLElement>('page-core-course-index');
        coursePage?.classList.remove('ifrn-course-subheaders-hidden');
    }

    /**
     * Monta `IfrnCourseGradesReportComponent` (`Relatório do usuário` / `Relatório geral`)
     * no topo da aba Notas ativa (estudante em `page-core-grades-course` ou docente em `grades-participants`).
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
            && /(?:^|\/)grades-participants(?:\/|$|\?)/.test(currentUrl);

        if (!isStudentGradesTab && !isTeacherGradesTab) {
            if (this.gradesReportPageEl && this.gradesReportPageEl === activeTabPage) {
                this.destroyGradesReportSwitcher();
            }

            return;
        }

        if (this.gradesReportRef && this.gradesReportPageEl === activeTabPage
            && this.gradesReportHostEl?.isConnected) {
            this.gradesReportRef.instance.courseId = this.courseId;
            this.gradesReportRef.changeDetectorRef.markForCheck();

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
                        formatIfrnErrorMessage(message, 'Não foi possível abrir o link de ajuda.'),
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
                        formatIfrnErrorMessage(message, 'Não foi possível abrir o perfil no SUAP.'),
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
