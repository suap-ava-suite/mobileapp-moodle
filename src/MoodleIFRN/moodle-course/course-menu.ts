import { Component, Input, OnChanges, OnDestroy, SimpleChanges, inject } from '@angular/core';
import { createAnimation, type Animation } from '@ionic/core';

import { CoreSharedModule } from '@/core/shared.module';
import { ContextLevel } from '@/core/constants';
import { CoreSites } from '@services/sites';
import { CoreNavigator } from '@services/navigator';
import { CoreModals } from '@services/overlays/modals';
import { CoreAlerts } from '@services/overlays/alerts';
import type { CoreCourseFormatComponent } from '@features/course/components/course-format/course-format';
import { IfrnAcademicProgressComponent } from '../academic-progress/progress.component';
import { IfrnCalendarNavigationService } from '../academic-calendar/calendar-navigation.service';
import { IfrnCourseAccessibilityService } from './course-accessibility';
import { formatIfrnErrorMessage } from '../services_mobile/ifrn-error-message';

type CourseMenuAction = 'index' | 'blocks' | 'calendar' | 'summary';

export interface IfrnCourseSectionLike {
    id: number;
    name?: string;
    hiddenbynumsections?: boolean;
    expanded?: boolean;
    contents?: unknown[];
}

export interface IfrnCourseFormatLike {
    loaded?: boolean;
    sections?: IfrnCourseSectionLike[];
    selectedSection?: IfrnCourseSectionLike;
    allSectionsId?: number;
    stealthModulesSectionId?: number;
    lastShownSectionIndex?: number;
    canLoadMore?: boolean;
    accordionMultipleValue?: string[] | string;
    sectionChanged?: (section: IfrnCourseSectionLike) => void;
    accordionMultipleChange?: (ev: { value?: string[] | string }) => void;
    changeDetectorRef?: { markForCheck?: () => void };
}

export interface IfrnCourseFilterOption {
    id: number;
    name: string;
}

/**
 * Coleta os IDs das seções (e subseções) expansíveis do curso, excluindo entradas
 * sintéticas ("Todas as seções", módulos furtivos e seções ocultas pelo limite).
 *
 * @param sections Lista de seções carregadas pelo formato do curso.
 * @param allSectionsId ID reservado para "Todas as seções".
 * @param stealthSectionId ID reservado para módulos furtivos.
 * @returns Lista de IDs em string compatível com `ion-accordion-group`.
 */
export function collectCourseCollapsibleSectionIds(
    sections: readonly IfrnCourseSectionLike[] | undefined,
    allSectionsId = -2,
    stealthSectionId = -1,
): string[] {
    if (!Array.isArray(sections) || !sections.length) {
        return [];
    }

    const ids: string[] = [];
    const seen = new Set<number>();

    const visit = (section: IfrnCourseSectionLike): void => {
        if (!section || typeof section.id !== 'number' || section.hiddenbynumsections) {
            return;
        }
        if (section.id > 0 && section.id !== allSectionsId && section.id !== stealthSectionId && !seen.has(section.id)) {
            seen.add(section.id);
            ids.push(String(section.id));
        }

        if (!Array.isArray(section.contents)) {
            return;
        }

        for (const item of section.contents) {
            if (!item || typeof item !== 'object') {
                continue;
            }
            const candidate = item as IfrnCourseSectionLike & { type?: string };
            if (Array.isArray(candidate.contents) && typeof candidate.id === 'number'
                && (candidate.type === 'section' || !('modname' in candidate))) {
                visit(candidate);
            }
        }
    };

    for (const section of sections) {
        visit(section);
    }

    return ids;
}

/**
 * Coleta as seções de nível superior elegíveis para seleção no painel de filtros.
 *
 * @param sections Lista de seções do curso.
 * @param allSectionsId ID reservado para "Todas as seções".
 * @param stealthSectionId ID reservado para módulos furtivos.
 * @returns Opções ordenadas para o filtro de seções.
 */
export function collectFilterableCourseSections(
    sections: readonly IfrnCourseSectionLike[] | undefined,
    allSectionsId = -2,
    stealthSectionId = -1,
): IfrnCourseFilterOption[] {
    if (!Array.isArray(sections) || !sections.length) {
        return [];
    }

    const options: IfrnCourseFilterOption[] = [];
    for (const section of sections) {
        if (!section || typeof section.id !== 'number' || section.hiddenbynumsections) {
            continue;
        }
        if (section.id <= 0 || section.id === allSectionsId || section.id === stealthSectionId) {
            continue;
        }
        const rawName = typeof section.name === 'string' ? section.name.replace(/<[^>]+>/g, '').trim() : '';
        options.push({
            id: section.id,
            name: rawName || `Seção ${options.length + 1}`,
        });
    }

    return options;
}

/**
 * Informa se todas as seções expansíveis do curso estão abertas no modo "Todas as seções".
 *
 * @param format Instância atual de `CoreCourseFormatComponent`.
 * @returns `true` quando todas as seções visíveis estão expandidas.
 */
export function areAllCourseSectionsExpanded(format: IfrnCourseFormatLike | undefined): boolean {
    if (!format?.loaded || !Array.isArray(format.sections)) {
        return false;
    }

    const allSectionsId = typeof format.allSectionsId === 'number' ? format.allSectionsId : -2;
    const stealthSectionId = typeof format.stealthModulesSectionId === 'number' ? format.stealthModulesSectionId : -1;

    if (format.selectedSection && format.selectedSection.id !== allSectionsId) {
        return false;
    }

    const ids = collectCourseCollapsibleSectionIds(format.sections, allSectionsId, stealthSectionId);
    if (!ids.length) {
        return false;
    }

    const currentValue = Array.isArray(format.accordionMultipleValue)
        ? format.accordionMultipleValue.map(String)
        : typeof format.accordionMultipleValue === 'string' && format.accordionMultipleValue
            ? [format.accordionMultipleValue]
            : [];
    const expandedSet = new Set(currentValue);

    return ids.every((id) => expandedSet.has(id));
}

/** Atalhos da gaveta "Outros" (camada ellipses) e controles DSGOV de filtros/expansão no contexto da disciplina. */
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
    filtersOpen = false;
    filterSearch = '';
    draftSectionId: number | null = null;

    readonly menuEnterAnimation = (element: HTMLElement): Animation => this.drawerAnimation(element, true, 'left');
    readonly menuLeaveAnimation = (element: HTMLElement): Animation => this.drawerAnimation(element, false, 'left');

    private siteId = '';
    private openedCourseId = 0;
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
        return !!this.format?.loaded && !!this.format.displayBlocks && !!this.format.hasBlocks;
    }

    get calendarEnabled(): boolean {
        return this.calendar.available;
    }

    /** Exibe a barra DSGOV (Filtros + Expandir tudo) na aba de conteúdos de cursos IFRN. */
    get controlsVisible(): boolean {
        return this.visible;
    }

    get allSectionsId(): number {
        const format = this.format as IfrnCourseFormatLike | undefined;

        return typeof format?.allSectionsId === 'number' ? format.allSectionsId : -2;
    }

    get canToggleExpandAll(): boolean {
        const format = this.format as IfrnCourseFormatLike | undefined;
        if (!format?.loaded) {
            return false;
        }
        const allId = typeof format.allSectionsId === 'number' ? format.allSectionsId : -2;
        const stealthId = typeof format.stealthModulesSectionId === 'number' ? format.stealthModulesSectionId : -1;

        return collectCourseCollapsibleSectionIds(format.sections, allId, stealthId).length > 0;
    }

    get allSectionsExpanded(): boolean {
        return areAllCourseSectionsExpanded(this.format as IfrnCourseFormatLike | undefined);
    }

    get activeFilterLabel(): string {
        const format = this.format as IfrnCourseFormatLike | undefined;
        if (!format?.loaded || !format.selectedSection) {
            return '';
        }
        const allId = typeof format.allSectionsId === 'number' ? format.allSectionsId : -2;
        if (format.selectedSection.id === allId) {
            return '';
        }
        const name = typeof format.selectedSection.name === 'string'
            ? format.selectedSection.name.replace(/<[^>]+>/g, '').trim()
            : '';

        return name || 'Seção selecionada';
    }

    get filteredSections(): IfrnCourseFilterOption[] {
        const format = this.format as IfrnCourseFormatLike | undefined;
        if (!this.filtersOpen || !format?.loaded) {
            return [];
        }
        const allId = typeof format.allSectionsId === 'number' ? format.allSectionsId : -2;
        const stealthId = typeof format.stealthModulesSectionId === 'number' ? format.stealthModulesSectionId : -1;
        const options = collectFilterableCourseSections(format.sections, allId, stealthId);
        const query = this.filterSearch.trim().toLowerCase();
        if (!query) {
            return options;
        }

        return options.filter((option) => option.name.toLowerCase().includes(query));
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['courseId'] && this.visible) {
            this.a11y.init();
            this.filtersOpen = false;
            this.filterSearch = '';
            this.draftSectionId = null;
        }
    }

    toggleFilters(event?: Event): void {
        (event?.currentTarget as HTMLElement | null)?.blur?.();
        if (!this.visible || this.busy) {
            return;
        }
        this.filtersOpen = !this.filtersOpen;
        if (this.filtersOpen) {
            const format = this.format as IfrnCourseFormatLike | undefined;
            const allId = typeof format?.allSectionsId === 'number' ? format.allSectionsId : -2;
            const currentId = format?.selectedSection?.id;
            this.draftSectionId = typeof currentId === 'number' && currentId !== allId ? currentId : allId;
        }
    }

    closeFilters(): void {
        this.filtersOpen = false;
    }

    onFilterSearch(value: string): void {
        this.filterSearch = value || '';
    }

    chooseFilterSection(sectionId: number): void {
        this.draftSectionId = sectionId;
    }

    applyFilters(): void {
        const format = this.format as IfrnCourseFormatLike | undefined;
        if (!format?.loaded || !Array.isArray(format.sections)) {
            this.filtersOpen = false;

            return;
        }
        const allId = typeof format.allSectionsId === 'number' ? format.allSectionsId : -2;
        const targetId = this.draftSectionId ?? allId;
        const targetSection = format.sections.find((section) => section.id === targetId)
            ?? format.sections.find((section) => section.id === allId);
        if (targetSection && typeof format.sectionChanged === 'function') {
            format.sectionChanged(targetSection);
        }
        this.filtersOpen = false;
    }

    clearFilters(): void {
        const format = this.format as IfrnCourseFormatLike | undefined;
        const allId = typeof format?.allSectionsId === 'number' ? format.allSectionsId : -2;
        this.filterSearch = '';
        this.draftSectionId = allId;
        const allSection = format?.sections?.find((section) => section.id === allId);
        if (allSection && typeof format?.sectionChanged === 'function') {
            format.sectionChanged(allSection);
        }
        this.filtersOpen = false;
    }

    /** Expande ou recolhe todas as seções (acordeões) do curso usando a API nativa do formato. */
    toggleExpandAllSections(event?: Event): void {
        (event?.currentTarget as HTMLElement | null)?.blur?.();
        const format = this.format as IfrnCourseFormatLike | undefined;
        if (!this.visible || this.busy || !format?.loaded || !Array.isArray(format.sections)) {
            return;
        }
        const allId = typeof format.allSectionsId === 'number' ? format.allSectionsId : -2;
        const stealthId = typeof format.stealthModulesSectionId === 'number' ? format.stealthModulesSectionId : -1;
        const allIds = collectCourseCollapsibleSectionIds(format.sections, allId, stealthId);
        if (!allIds.length) {
            return;
        }

        const shouldCollapse = areAllCourseSectionsExpanded(format);
        if (!shouldCollapse && format.selectedSection && format.selectedSection.id !== allId) {
            const allSection = format.sections.find((section) => section.id === allId);
            if (allSection && typeof format.sectionChanged === 'function') {
                format.sectionChanged(allSection);
            }
        }

        if (!shouldCollapse && typeof format.lastShownSectionIndex === 'number'
            && format.lastShownSectionIndex < format.sections.length - 1) {
            format.lastShownSectionIndex = format.sections.length - 1;
            format.canLoadMore = false;
        }

        const nextValue = shouldCollapse ? [] : allIds;
        if (typeof format.accordionMultipleChange === 'function') {
            format.accordionMultipleChange({ value: nextValue });
        } else {
            format.accordionMultipleValue = nextValue;
        }
        format.changeDetectorRef?.markForCheck?.();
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
        this.filtersOpen = false;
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
        this.filtersOpen = false;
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
            case 'summary': return true;
        }
    }

}
