import { ChangeDetectorRef, Component, ElementRef, Input, OnChanges, OnDestroy, SimpleChanges, inject } from '@angular/core';
import { createAnimation, type Animation } from '@ionic/core';

import { CoreSharedModule } from '@/core/shared.module';
import { ContextLevel } from '@/core/constants';
import { CoreSites } from '@services/sites';
import { CoreNavigator } from '@services/navigator';
import { CoreModals } from '@services/overlays/modals';
import { CoreAlerts } from '@services/overlays/alerts';
import { CoreBlockHelper } from '@features/block/services/block-helper';
import { CoreBlockDelegate } from '@features/block/services/block-delegate';
import type { CoreCourseFormatComponent } from '@features/course/components/course-format/course-format';
import { IfrnAcademicProgressComponent } from '../academic-progress/progress.component';
import { IfrnCalendarNavigationService } from '../academic-calendar/calendar-navigation.service';
import { IfrnCourseAccessibilityService } from './course-accessibility';
import { formatIfrnErrorMessage } from '../services_mobile/ifrn-error-message';
import { MoodleSiteService } from '../services_mobile/moodle-site.service';

type CourseMenuAction = 'readings' | 'downloads' | 'index' | 'blocks' | 'calendar' | 'summary';

export interface IfrnCourseBlockLike {
    name?: string;
    visible?: boolean;
    contents?: { content?: string };
}

/**
 * Confirma se há ao menos um bloco visível, suportado e não vazio na gaveta de blocos.
 * Evita ativar o botão em azul quando o Moodle retorna apenas blocos ocultos ou HTML em branco.
 */
export function hasVisibleCourseBlocks(
    blocks: readonly IfrnCourseBlockLike[] | undefined,
    isSupported?: (name: string) => boolean,
): boolean {
    if (!Array.isArray(blocks) || !blocks.length) {
        return false;
    }

    return blocks.some((block) => {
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
}

/** Atalhos da gaveta "Outros" (camada ellipses) no contexto da disciplina. */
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
    busy = false;
    environment = '';

    readonly menuEnterAnimation = (element: HTMLElement): Animation => this.drawerAnimation(element, true, 'left');
    readonly menuLeaveAnimation = (element: HTMLElement): Animation => this.drawerAnimation(element, false, 'left');

    private siteId = '';
    private openedCourseId = 0;
    private destroyed = false;
    private pendingAction?: CourseMenuAction;
    private verifiedHasBlocks?: boolean;
    private blocksCheckSeq = 0;
    private readonly moodleSite = inject(MoodleSiteService);
    private readonly calendar = inject(IfrnCalendarNavigationService);
    private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef, { optional: true });
    private readonly cdr = inject(ChangeDetectorRef, { optional: true });
    private readonly onHeaderMenuRequest = (event: Event): void => {
        const detail = (event as CustomEvent<{ courseId?: number }>).detail;
        if (detail?.courseId !== this.courseId || !this.visible || this.destroyed || this.busy
            || !this.isHostPageActive() || !CoreSites.getCurrentSite()) {
            return;
        }
        event.preventDefault();
        if (this.menuOpen) {
            // Se o usuário conseguiu tocar no botão ⋮ com menuOpen=true, o estado ficou dessincronizado:
            // força ciclo limpo false -> true para o ion-modal reabrir imediatamente.
            this.menuOpen = false;
            this.cdr?.detectChanges?.();
        }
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
                .fromTo(
                    'opacity',
                    entering ? '0' : 'var(--backdrop-opacity)',
                    entering ? 'var(--backdrop-opacity)' : '0',
                ));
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
        if (!this.format?.loaded || !this.format.displayBlocks || !this.format.hasBlocks) {
            return false;
        }

        return this.verifiedHasBlocks ?? true;
    }

    get downloadsEnabled(): boolean {
        return this.moodleSite.canManageCourseDownloads(this.courseId);
    }

    get calendarEnabled(): boolean {
        return this.calendar.available;
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['courseId']) {
            this.verifiedHasBlocks = undefined;
            this.blocksCheckSeq++;
            if (this.visible) {
                this.a11y.init();
                void this.refreshVisibleBlocks();
            }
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
        this.menuOpen = true;
        this.cdr?.markForCheck?.();
        void this.refreshVisibleBlocks();
    }

    /**
     * Confirma que a aba/página hospedeira deste menu está realmente ativa e visível.
     * Evita que um `ifrn-course-menu` em cache (`.ion-page-hidden`, ex.: aba Conteúdo oculta
     * enquanto o estudante está em Notas/Participantes/Competências) intercepte o clique em ⋮.
     *
     * @returns Verdadeiro quando o elemento hospedeiro está conectado e sem página ancestral oculta.
     */
    private isHostPageActive(): boolean {
        const el = this.hostRef?.nativeElement;
        if (!el) {
            return true;
        }
        if (el.isConnected === false) {
            return false;
        }
        if (typeof el.closest === 'function') {
            let page = el.closest<HTMLElement>('.ion-page');
            while (page) {
                if (page.classList.contains('ion-page-hidden') || page.getAttribute('aria-hidden') === 'true') {
                    return false;
                }
                page = page.parentElement?.closest<HTMLElement>('.ion-page') ?? null;
            }
        }

        return true;
    }

    private async refreshVisibleBlocks(): Promise<void> {
        const courseId = this.courseId;
        const siteId = CoreSites.getCurrentSiteId();
        if (!this.visible || !siteId || !Number.isSafeInteger(courseId) || courseId <= 0) {
            this.verifiedHasBlocks = false;

            return;
        }
        if (typeof CoreBlockHelper?.getCourseBlocks !== 'function') {
            return;
        }
        const seq = ++this.blocksCheckSeq;
        try {
            const blocks = await CoreBlockHelper.getCourseBlocks(courseId);
            if (this.destroyed || seq !== this.blocksCheckSeq || this.courseId !== courseId
                || CoreSites.getCurrentSiteId() !== siteId) {
                return;
            }
            const isSupported = typeof CoreBlockDelegate?.isBlockSupported === 'function'
                ? (name: string) => CoreBlockDelegate.isBlockSupported(name)
                : undefined;
            this.verifiedHasBlocks = hasVisibleCourseBlocks(blocks, isSupported);
        } catch {
            if (!this.destroyed && seq === this.blocksCheckSeq && this.courseId === courseId) {
                this.verifiedHasBlocks = false;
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

    /** Espera o modal fechar antes de abrir outro modal ou navegar. */
    async menuDismissed(): Promise<void> {
        this.menuOpen = false;
        const action = this.pendingAction;
        this.pendingAction = undefined;
        try {
            if (!action || !this.sameContext() || !this.enabled(action)) {
                return;
            }
            if (action === 'index') {
                await this.format?.openCourseIndex();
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
            } else if (action === 'calendar') {
                const course = this.format?.course;
                await this.calendar.open(this.courseId, course?.id === this.courseId ? course.fullname : undefined);
            } else if (action === 'readings') {
                const { downloadReadings } = await import('./download-readings');
                await downloadReadings(this.courseId, () => this.sameContext() && this.downloadsEnabled);
            } else if (action === 'downloads') {
                const course = this.format?.course;
                await this.moodleSite.openCourseDownloads(this.courseId, course?.id === this.courseId ? course.fullname : undefined);
            } else if (action === 'summary') {
                if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                    window.dispatchEvent(new CustomEvent('ifrn:course-open-summary', {
                        detail: { courseId: this.courseId },
                        cancelable: true,
                    }));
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

    ngOnDestroy(): void {
        this.destroyed = true;
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('ifrn:course-menu-open', this.onHeaderMenuRequest);
        }
        this.pendingAction = undefined;
        this.menuOpen = false;
    }

    private sameContext(): boolean {
        const path = CoreNavigator.getCurrentPath().split(/[?#]/)[0];
        const currentCourseId = Number(path.match(/\/course(?:\/deep)*\/(\d+)(?:\/|$)/)?.[1]);

        return !this.destroyed && this.visible && CoreSites.getCurrentSiteId() === this.siteId
            && this.courseId === this.openedCourseId && currentCourseId === this.courseId;
    }

    private enabled(action: CourseMenuAction): boolean {
        switch (action) {
            case 'index': return this.indexEnabled;
            case 'blocks': return this.blocksEnabled;
            case 'calendar': return this.calendarEnabled;
            case 'readings':
            case 'downloads': return this.downloadsEnabled;
            case 'summary': return true;
        }
    }

}
