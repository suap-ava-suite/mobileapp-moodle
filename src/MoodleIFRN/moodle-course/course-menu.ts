import { Component, Input, OnChanges, OnDestroy, SimpleChanges, inject } from '@angular/core';
import { createAnimation } from '@ionic/core';
import type { Animation } from '@ionic/core';
import { CoreSharedModule } from '@/core/shared.module';
import { ContextLevel } from '@/core/constants';
import { CoreSites } from '@services/sites';
import { CoreNavigator } from '@services/navigator';
import { CoreModals } from '@services/overlays/modals';
import { CoreAlerts } from '@services/overlays/alerts';
import { AddonMessages } from '@addons/messages/services/messages';
import { ADDON_MESSAGES_PAGE_NAME, ADDONS_MESSAGES_MENU_FEATURE_NAME } from '@addons/messages/constants';
import { ADDONS_NOTIFICATIONS_MAIN_PAGE_NAME, ADDONS_NOTIFICATIONS_MENU_FEATURE_NAME } from '@addons/notifications/constants';
import type { CoreCourseFormatComponent } from '@features/course/components/course-format/course-format';
import { IfrnAcademicProgressComponent } from '../academic-progress/progress.component';
import { IfrnCalendarNavigationService } from '../academic-calendar/calendar-navigation.service';
import {
    IfrnCourseAccessibilityService,
    IfrnA11yBoolKey,
} from './course-accessibility';
import { formatIfrnErrorMessage } from '../services_mobile/ifrn-error-message';

type CourseMenuAction = 'index' | 'blocks' | 'summary' | 'help' | 'notifications' | 'messages' | 'calendar' | 'accessibility';

interface A11yToggle {
    key: IfrnA11yBoolKey;
    label: string;
    icon: string;
    hint: string;
}

/** Atalhos do ambiente atual; conteúdos e permissões continuam sob controle do Moodle. */
@Component({
    selector: 'ifrn-course-menu',
    standalone: true,
    imports: [CoreSharedModule, IfrnAcademicProgressComponent],
    providers: [IfrnCalendarNavigationService],
    templateUrl: './course-menu.html',
    styleUrls: ['./course-menu.scss'],
    host: {
        '[attr.data-menu-ready]': 'visible ? "true" : null',
        '[attr.data-index-ready]': 'visible && indexEnabled ? "true" : null',
    },
})
export class IfrnCourseMenuComponent implements OnChanges, OnDestroy {

    @Input() courseId = 0;
    @Input() format?: CoreCourseFormatComponent;

    menuOpen = false;
    a11yOpen = false;
    busy = false;
    checkingMessages = false;
    messagesEnabled = false;
    notificationsEnabled = false;
    environment = '';

    readonly menuEnterAnimation = (element: HTMLElement): Animation => this.drawerAnimation(element, true, 'left');
    readonly menuLeaveAnimation = (element: HTMLElement): Animation => this.drawerAnimation(element, false, 'left');
    readonly a11yEnterAnimation = (element: HTMLElement): Animation => this.drawerAnimation(element, true, 'right');
    readonly a11yLeaveAnimation = (element: HTMLElement): Animation => this.drawerAnimation(element, false, 'right');

    readonly a11yToggles: A11yToggle[] = [
        {
            key: 'dyslexia_friendly',
            label: 'Fonte amigável a disléxicos',
            icon: 'fas-font',
            hint: 'Usa OpenDyslexic para leitura mais clara.',
        },
        {
            key: 'highlight_links',
            label: 'Destacar links',
            icon: 'fas-link',
            hint: 'Deixa os links mais evidentes na página.',
        },
        {
            key: 'stop_animations',
            label: 'Parar animações',
            icon: 'fas-pause',
            hint: 'Reduz movimento e transições.',
        },
        {
            key: 'hidden_illustrative_image',
            label: 'Ocultar imagens ilustrativas',
            icon: 'fas-image',
            hint: 'Esconde imagens decorativas sem texto alternativo.',
        },
        {
            key: 'high_line_height',
            label: 'Linhas mais distantes',
            icon: 'fas-align-left',
            hint: 'Aumenta o espaçamento entre linhas.',
        },
    ];

    private siteId = '';
    private openedCourseId = 0;
    private generation = 0;
    private destroyed = false;
    private pendingAction?: CourseMenuAction;
    private readonly calendar = inject(IfrnCalendarNavigationService);
    private readonly onHeaderMenuRequest = (event: Event): void => {
        const detail = (event as CustomEvent<{ courseId?: number }>).detail;
        if (detail?.courseId !== this.courseId || !this.visible || this.destroyed) {
            return;
        }
        event.preventDefault();
        void this.openMenu();
    };

    constructor(readonly a11y: IfrnCourseAccessibilityService) {
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener('ifrn:course-menu-open', this.onHeaderMenuRequest);
        }
    }

    /** Desliza o próprio modal: mantém foco, backdrop e botão Voltar do Ionic. */
    private drawerAnimation(element: HTMLElement, entering: boolean, side: 'left' | 'right'): Animation {
        const root = element.shadowRoot || element;
        const reducedMotion = this.a11y.isEnabled('stop_animations')
            || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
                .fromTo('opacity', entering ? '0' : 'var(--backdrop-opacity)',
                    entering ? 'var(--backdrop-opacity)' : '0'));
        }

        return animation;
    }

    get visible(): boolean {
        try {
            const site = CoreSites.getCurrentSite();
            const host = new URL(site?.getURL() || '').hostname;

            return !!site && !site.isLoggedOut() && Number.isSafeInteger(this.courseId) && this.courseId > 0
                && (host === 'ava.ifrn.edu.br' || host.endsWith('.ava.ifrn.edu.br'));
        } catch {
            return false;
        }
    }

    get courseSiteUrl(): string {
        return CoreSites.getCurrentSite()?.getURL() || '';
    }

    get indexEnabled(): boolean {
        return !!this.format?.loaded && !!this.format.displayCourseIndex;
    }

    get blocksEnabled(): boolean {
        return !!this.format?.loaded && !!this.format.displayBlocks && !!this.format.hasBlocks;
    }

    get calendarEnabled(): boolean {
        return this.calendar.available;
    }

    get zoomLabel(): string {
        return `${this.a11y.zoomLevel}%`;
    }

    get colorModeLabel(): string {
        return this.a11y.colorModeLabel;
    }

    get environmentLabel(): string {
        if (this.environment.startsWith('presencial.')) {
            return 'AVA-Presencial';
        }
        if (this.environment.startsWith('academico.')) {
            return 'AVA-Acadêmico';
        }

        return 'AVA IFRN';
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['courseId'] && this.visible) {
            this.a11y.init();
        }
    }

    async openMenu(): Promise<void> {
        if (!this.visible || this.busy || this.menuOpen || this.destroyed) {
            return;
        }
        const site = CoreSites.getCurrentSite();
        if (!site) {
            return;
        }
        this.siteId = site.getId();
        this.openedCourseId = this.courseId;
        this.environment = new URL(site.getURL()).hostname;
        this.pendingAction = undefined;
        this.messagesEnabled = false;
        this.notificationsEnabled = !site.isFeatureDisabled(ADDONS_NOTIFICATIONS_MENU_FEATURE_NAME);
        this.checkingMessages = true;
        this.menuOpen = true;
        const generation = ++this.generation;
        try {
            const enabled = !site.isFeatureDisabled(ADDONS_MESSAGES_MENU_FEATURE_NAME)
                && await AddonMessages.isPluginEnabled(this.siteId);
            if (generation === this.generation && this.sameContext()) {
                this.messagesEnabled = enabled;
            }
        } catch {
            // Sem suporte ou falha na consulta: não oferece um atalho inválido.
            if (generation === this.generation) {
                this.messagesEnabled = false;
            }
        } finally {
            if (generation === this.generation) {
                this.checkingMessages = false;
            }
        }
    }

    choose(action: CourseMenuAction): void {
        if (this.busy || !this.menuOpen || !this.sameContext() || !this.enabled(action)) {
            return;
        }
        this.busy = true;
        this.pendingAction = action;
        this.menuOpen = false;
    }

    closeMenu(): void {
        this.pendingAction = undefined;
        this.menuOpen = false;
    }

    closeA11y(): void {
        this.a11yOpen = false;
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

    /** Espera o modal fechar antes de abrir outro modal ou navegar. */
    async menuDismissed(): Promise<void> {
        this.menuOpen = false;
        ++this.generation;
        const action = this.pendingAction;
        this.pendingAction = undefined;
        try {
            if (!action || !this.sameContext() || !this.enabled(action)) {
                return;
            }
            if (action === 'accessibility') {
                this.a11y.init();
                this.a11yOpen = true;

                return;
            }
            if (action === 'index') {
                await this.format?.openCourseIndex();
            } else if (action === 'summary') {
                if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                    window.dispatchEvent(new CustomEvent('ifrn:course-open-summary', {
                        detail: { courseId: this.courseId },
                        cancelable: true,
                    }));
                }
            } else if (action === 'help') {
                if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                    window.dispatchEvent(new CustomEvent('ifrn:course-open-help', {
                        detail: { courseId: this.courseId },
                        cancelable: true,
                    }));
                }
            } else if (action === 'calendar') {
                const course = this.format?.course;
                await this.calendar.open(this.courseId, course?.id === this.courseId ? course.fullname : undefined);
            } else if (action === 'blocks') {
                const { CoreBlockSideBlocksComponent } = await import('@features/block/components/side-blocks/side-blocks');
                if (!this.sameContext() || !this.blocksEnabled) {
                    return;
                }
                await CoreModals.openSideModal({
                    component: CoreBlockSideBlocksComponent,
                    componentProps: { contextLevel: ContextLevel.COURSE, instanceId: this.courseId },
                    cssClass: 'core-modal-lateral ifrn-course-block-modal',
                });
            } else {
                const path = action === 'messages' ? ADDON_MESSAGES_PAGE_NAME
                    : ADDONS_NOTIFICATIONS_MAIN_PAGE_NAME;
                // Mantém a pilha do curso e o site atual, para o botão Voltar funcionar.
                const navigated = await CoreNavigator.navigateToSitePath(path, {
                    siteId: this.siteId, preferCurrentTab: true,
                });
                if (!navigated) {
                    throw new Error('Não foi possível abrir esta opção. Tente novamente.');
                }
            }
        } catch (error) {
            if (!this.destroyed && CoreSites.getCurrentSiteId() === this.siteId) {
                const message = typeof formatIfrnErrorMessage === 'function'
                    ? formatIfrnErrorMessage(error, 'Não foi possível abrir esta opção. Tente novamente.')
                    : error;
                await CoreAlerts.showError(message);
            }
        } finally {
            this.busy = false;
        }
    }

    a11yDismissed(): void {
        this.a11yOpen = false;
        this.busy = false;
    }

    ngOnDestroy(): void {
        this.destroyed = true;
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('ifrn:course-menu-open', this.onHeaderMenuRequest);
        }
        ++this.generation;
        this.pendingAction = undefined;
        this.menuOpen = false;
        this.a11yOpen = false;
    }

    private sameContext(): boolean {
        const path = CoreNavigator.getCurrentPath().split(/[?#]/)[0];
        const currentCourseId = Number(path.match(/\/course(?:\/deep)*\/(\d+)(?:\/|$)/)?.[1]);

        return !this.destroyed && this.visible && CoreSites.getCurrentSiteId() === this.siteId
            && this.courseId === this.openedCourseId && currentCourseId === this.courseId;
    }

    private enabled(action: CourseMenuAction): boolean {
        const site = CoreSites.getCurrentSite();
        switch (action) {
            case 'index': return this.indexEnabled;
            case 'blocks': return this.blocksEnabled;
            case 'messages': return this.messagesEnabled && !this.checkingMessages
                && !!site && !site.isFeatureDisabled(ADDONS_MESSAGES_MENU_FEATURE_NAME);
            case 'notifications': return this.notificationsEnabled
                && !!site && !site.isFeatureDisabled(ADDONS_NOTIFICATIONS_MENU_FEATURE_NAME);
            case 'calendar': return this.calendarEnabled;
            case 'summary': return true;
            case 'help': return true;
            case 'accessibility': return true;
        }
    }

}
