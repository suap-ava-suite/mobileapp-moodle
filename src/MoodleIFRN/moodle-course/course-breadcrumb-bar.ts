import { Component, Input, OnChanges, OnDestroy, OnInit, SimpleChanges, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import type { Subscription } from 'rxjs';
import { CoreSharedModule } from '@/core/shared.module';
import { CoreSites } from '@services/sites';
import { CoreNavigator } from '@services/navigator';
import { CoreCourses } from '@features/courses/services/courses';
import {
    CoreCourse,
    type CoreCourseModuleOrSection,
    type CoreCourseWSSection,
    sectionContentIsModule,
} from '@features/course/services/course';
import { CoreCourseHelper, type CoreCourseModuleData } from '@features/course/services/course-helper';
import { CORE_COURSE_ALL_SECTIONS_ID, CORE_COURSE_SELECT_TAB } from '@features/course/constants';
import { CoreEventObserver, CoreEvents } from '@static/events';
import { MoodleSiteService } from '../services_mobile/moodle-site.service';
import { getIfrnCurrentLanguage, translateIfrnUi } from '../services_mobile/ifrn-language';
import { getIfrnSiteHostname } from './course-site-url';

export interface IfrnBreadcrumbItem {
    id: string;
    label: string;
    kind: 'course' | 'tab' | 'section' | 'module';
    sectionId?: number;
    current: boolean;
}

interface CourseBreadcrumbMeta {
    shortname: string;
    fullname: string;
}

const TAB_LABELS: Record<string, string> = {
    participants: 'ifrn.course.tab.participants',
    grades: 'ifrn.course.tab.grades',
    competencies: 'ifrn.course.tab.competencies',
    completion: 'ifrn.course.tab.completion',
    notes: 'ifrn.course.tab.notes',
    overview: 'ifrn.course.tab.overview',
    badges: 'ifrn.course.tab.badges',
};

const courseMetaCache = new Map<string, CourseBreadcrumbMeta>();

export function cleanBreadcrumbLabel(value?: string | null): string {
    if (!value) {
        return '';
    }

    return String(value)
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, '\'')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Encontra a cadeia de seções (seção raiz e eventual subseção delegada) que contém um módulo ou seção alvo.
 */
export function findSectionTrail(
    sections: CoreCourseWSSection[],
    target: { moduleId?: number; sectionId?: number },
): CoreCourseWSSection[] {
    if (!Array.isArray(sections) || sections.length === 0) {
        return [];
    }

    const matchesModule = (items: CoreCourseModuleOrSection[] | undefined, moduleId: number): boolean =>
        Array.isArray(items) && items.some((entry) => sectionContentIsModule(entry) && entry.id === moduleId);

    const searchSection = (section: CoreCourseWSSection): CoreCourseWSSection[] | null => {
        if (target.moduleId !== undefined && matchesModule(section.contents, target.moduleId)) {
            return [section];
        }
        if (Array.isArray(section.contents)) {
            for (const entry of section.contents) {
                if (!sectionContentIsModule(entry)) {
                    const nested = searchSection(entry);
                    if (nested) {
                        return [section, ...nested];
                    }
                }
            }
        }

        // A árvore em contents tem prioridade sobre a lista legada, que não representa subseções.
        if (target.moduleId !== undefined && matchesModule(section.modules, target.moduleId)) {
            return [section];
        }

        if (target.sectionId !== undefined && section.id === target.sectionId) {
            return [section];
        }

        return null;
    };

    for (const section of sections) {
        const found = searchSection(section);
        if (found) {
            return found;
        }
    }

    return [];
}

/**
 * Extrai a aba ativa da URL do curso (`/course/:id/<aba>`).
 */
export function resolveCourseTabSegment(path: string, courseId: number): string {
    const cleanPath = (path || '').split(/[?#]/)[0];
    const match = cleanPath.match(new RegExp(`/course(?:/deep)*/${courseId}/([^/]+)`));

    return (match?.[1] || 'contents').toLowerCase();
}

export function clearIfrnBreadcrumbCache(): void {
    courseMetaCache.clear();
}

/**
 * Barra pura da trilha de navegação (breadcrumb) DSGOV fiel à camada Figma `breadcamps` (`17318:2597`),
 * com links reais para Painel AVA, raiz da disciplina e seções, igual ao AVA Web.
 */
@Component({
    selector: 'ifrn-course-breadcrumb-bar',
    standalone: true,
    imports: [CoreSharedModule],
    templateUrl: './course-breadcrumb-bar.html',
    styleUrls: ['./course-breadcrumb-bar.scss'],
    host: {
        '[attr.data-breadcrumb-ready]': 'visible ? "true" : null',
        '[attr.data-breadcrumb-mode]': 'mode',
    },
})
export class IfrnCourseBreadcrumbBarComponent implements OnInit, OnChanges, OnDestroy {

    @Input() courseId = 0;
    @Input() courseTitle = '';
    @Input() module?: CoreCourseModuleData;
    @Input() mode: 'course' | 'module' = 'course';
    @Input() language: 'pt-br' | 'en' = getIfrnCurrentLanguage();

    items: IfrnBreadcrumbItem[] = [];
    busy = false;

    t(key: string): string {
        return translateIfrnUi(key, this.language);
    }

    private courseShortname = '';
    private activeSectionId?: number;
    private activeTabSegment = 'contents';
    private loadGeneration = 0;
    private destroyed = false;
    private routerSub?: Subscription;
    private selectTabObserver?: CoreEventObserver;
    private logoutObserver?: CoreEventObserver;
    private readonly moodleSite = inject(MoodleSiteService);
    private readonly router = inject(Router, { optional: true });

    get visible(): boolean {
        try {
            const site = CoreSites.getCurrentSite();
            const host = getIfrnSiteHostname(site);

            return !!site && !!host && !site.isLoggedOut()
                && Number.isSafeInteger(this.effectiveCourseId) && this.effectiveCourseId > 0
                && (host === 'ava.ifrn.edu.br' || host.endsWith('.ava.ifrn.edu.br'));
        } catch {
            return false;
        }
    }

    get effectiveCourseId(): number {
        return this.courseId > 0 ? this.courseId : Number(this.module?.course || 0);
    }

    ngOnInit(): void {
        if (this.router?.events) {
            this.routerSub = this.router.events.subscribe((event) => {
                if (event instanceof NavigationEnd && !this.destroyed && this.mode === 'course') {
                    const path = event.urlAfterRedirects || event.url;
                    if (!this.navigationTargetsCurrentCourse(path)) {
                        return;
                    }
                    this.syncRouteContext();
                    void this.refreshTrail();
                }
            });
        }

        if (typeof CoreEvents?.on === 'function') {
            this.selectTabObserver = CoreEvents.on(CORE_COURSE_SELECT_TAB, (data) => {
                if (this.destroyed || this.mode !== 'course') {
                    return;
                }
                if (data.selectedTab === '' || data.selectedTab === undefined) {
                    const nextSectionId = typeof data.pageParams?.sectionId === 'number'
                        ? data.pageParams.sectionId
                        : undefined;
                    this.activeTabSegment = 'contents';
                    this.activeSectionId = nextSectionId === CORE_COURSE_ALL_SECTIONS_ID ? undefined : nextSectionId;
                    void this.refreshTrail();
                }
            });

            this.logoutObserver = CoreEvents.on(CoreEvents.LOGOUT, () => {
                clearIfrnBreadcrumbCache();
            });
        }

        this.syncRouteContext();
        void this.refreshTrail();
    }

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['language'] && !changes['courseId'] && !changes['courseTitle'] && !changes['module'] && !changes['mode']) {
            this.items = this.items.map((item) => item.kind === 'tab' && this.activeTabSegment in TAB_LABELS
                ? { ...item, label: this.t(TAB_LABELS[this.activeTabSegment]) }
                : item);
        }
        if (changes['courseId'] || changes['courseTitle'] || changes['module'] || changes['mode']) {
            if (changes['courseId']) {
                this.courseShortname = '';
                this.activeSectionId = undefined;
            }
            this.syncRouteContext();
            void this.refreshTrail();
        }
    }

    ngOnDestroy(): void {
        this.destroyed = true;
        this.loadGeneration++;
        this.routerSub?.unsubscribe();
        this.selectTabObserver?.off();
        this.logoutObserver?.off();
    }

    async goHome(event?: Event): Promise<void> {
        (event?.currentTarget as HTMLElement | null)?.blur?.();
        if (!this.visible || this.busy) {
            return;
        }
        this.busy = true;
        try {
            if (!this.moodleSite.returnToPainelOnCourseExit()) {
                this.moodleSite.redirectToPainelAva();
            }
        } finally {
            this.busy = false;
        }
    }

    async onItemClick(item: IfrnBreadcrumbItem, event?: Event): Promise<void> {
        (event?.currentTarget as HTMLElement | null)?.blur?.();
        if (!this.visible || this.busy || item.current) {
            return;
        }
        const courseId = this.effectiveCourseId;
        if (courseId <= 0) {
            return;
        }

        this.busy = true;
        try {
            if (item.kind === 'course') {
                await this.navigateToCourseSection(courseId, CORE_COURSE_ALL_SECTIONS_ID);
            } else if (item.kind === 'section' && item.sectionId !== undefined) {
                await this.navigateToCourseSection(courseId, item.sectionId);
            }
        } finally {
            this.busy = false;
        }
    }

    private async navigateToCourseSection(courseId: number, sectionId: number): Promise<void> {
        if (this.mode === 'course') {
            this.activeTabSegment = 'contents';
            this.activeSectionId = sectionId === CORE_COURSE_ALL_SECTIONS_ID ? undefined : sectionId;
            CoreEvents.trigger(CORE_COURSE_SELECT_TAB, {
                selectedTab: '',
                pageParams: { sectionId },
            });
            this.scrollCourseContentToTop();
            void this.refreshTrail();

            return;
        }

        const hasCourseInStack = typeof document !== 'undefined'
            && !!document.querySelector(`page-core-course-index[data-course-id="${courseId}"]`);

        if (hasCourseInStack) {
            await CoreNavigator.back();
            CoreEvents.trigger(CORE_COURSE_SELECT_TAB, {
                selectedTab: '',
                pageParams: { sectionId },
            });

            return;
        }

        const siteId = CoreSites.getCurrentSiteId() || undefined;
        await CoreCourseHelper.openCourse({ id: courseId }, {
            siteId,
            params: { sectionId },
        });
    }

    private scrollCourseContentToTop(): void {
        if (typeof document === 'undefined') {
            return;
        }
        const content = document.querySelector('page-core-course-contents:not(.ion-page-hidden) ion-content') as
            (HTMLElement & { scrollToTop?: (duration?: number) => Promise<void> }) | null;
        if (content && typeof content.scrollToTop === 'function') {
            void content.scrollToTop(220);
        }
    }

    private syncRouteContext(): void {
        if (this.mode !== 'course' || this.effectiveCourseId <= 0) {
            return;
        }
        try {
            const path = CoreNavigator.getCurrentPath();
            this.activeTabSegment = resolveCourseTabSegment(path, this.effectiveCourseId);
        } catch {
            this.activeTabSegment = 'contents';
        }
    }

    private navigationTargetsCurrentCourse(path: string): boolean {
        const courseId = this.effectiveCourseId;
        if (!Number.isSafeInteger(courseId) || courseId <= 0) {
            return false;
        }

        const route = (path || '').split(/[?#]/)[0];

        return new RegExp(`/course(?:/deep)*/${courseId}(?:/|$)`).test(route);
    }

    private async refreshTrail(): Promise<void> {
        if (!this.visible) {
            this.items = [];

            return;
        }

        const generation = ++this.loadGeneration;
        const siteId = CoreSites.getCurrentSiteId() || '';
        const courseId = this.effectiveCourseId;

        // Monta uma versão imediata com o que já temos em memória/cache para não piscar vazio.
        const cached = courseMetaCache.get(`${siteId}:${courseId}`);
        if (cached?.shortname) {
            this.courseShortname = cached.shortname;
        }
        this.items = this.buildItems([]);

        const [meta, sections] = await Promise.all([
            this.resolveCourseMeta(siteId, courseId),
            this.shouldLoadSections() ? this.resolveCourseSections(courseId) : Promise.resolve<CoreCourseWSSection[]>([]),
        ]);

        if (this.destroyed || generation !== this.loadGeneration || (CoreSites.getCurrentSiteId() || '') !== siteId) {
            return;
        }

        if (meta?.shortname) {
            this.courseShortname = meta.shortname;
        }
        this.items = this.buildItems(sections);
    }

    private shouldLoadSections(): boolean {
        return this.mode === 'module' || this.activeSectionId !== undefined;
    }

    private async resolveCourseMeta(siteId: string, courseId: number): Promise<CourseBreadcrumbMeta | null> {
        const key = `${siteId}:${courseId}`;
        const cached = courseMetaCache.get(key);
        if (cached?.shortname) {
            return cached;
        }

        try {
            const userCourse = await CoreCourses.getUserCourse(courseId, true);
            const shortname = cleanBreadcrumbLabel(userCourse?.shortname);
            const fullname = cleanBreadcrumbLabel(userCourse?.fullname);
            if (shortname || fullname) {
                const meta = { shortname: shortname || fullname, fullname: fullname || shortname };
                courseMetaCache.set(key, meta);

                return meta;
            }
        } catch {
            // Segue para fallback CoreCourseHelper.
        }

        try {
            const result = await CoreCourseHelper.getCourse(courseId, siteId);
            const shortname = cleanBreadcrumbLabel(result?.course?.shortname);
            const fullname = cleanBreadcrumbLabel(result?.course?.fullname);
            if (shortname || fullname) {
                const meta = { shortname: shortname || fullname, fullname: fullname || shortname };
                courseMetaCache.set(key, meta);

                return meta;
            }
        } catch {
            // Mantém fallback com courseTitle.
        }

        return null;
    }

    private async resolveCourseSections(courseId: number): Promise<CoreCourseWSSection[]> {
        try {
            const sections = await CoreCourse.getSections(courseId, false, true);

            return Array.isArray(sections) ? sections : [];
        } catch {
            return [];
        }
    }

    private resolveActiveTabLabel(): string {
        if (this.activeTabSegment in TAB_LABELS) {
            return this.t(TAB_LABELS[this.activeTabSegment]);
        }
        if (typeof document !== 'undefined') {
            const activeTab = document.querySelector(
                `page-core-course-index[data-course-id="${
                    this.effectiveCourseId
                }"] core-tabs-outlet .tab-slide[aria-selected="true"]`,
            );
            const domLabel = cleanBreadcrumbLabel(activeTab?.textContent);
            if (domLabel) {
                return domLabel;
            }
        }

        return this.activeTabSegment
            ? this.activeTabSegment.charAt(0).toUpperCase() + this.activeTabSegment.slice(1)
            : '';
    }

    private buildItems(sections: CoreCourseWSSection[]): IfrnBreadcrumbItem[] {
        const courseLabel = cleanBreadcrumbLabel(this.courseShortname)
            || cleanBreadcrumbLabel(this.courseTitle)
            || `Disciplina ${this.effectiveCourseId}`;

        const trail: IfrnBreadcrumbItem[] = [
            {
                id: `course-${this.effectiveCourseId}`,
                label: courseLabel,
                kind: 'course',
                current: false,
            },
        ];

        if (this.mode === 'module' && this.module) {
            const sectionTrail = findSectionTrail(sections, {
                moduleId: this.module.id,
                sectionId: this.module.section,
            });
            for (const section of sectionTrail) {
                const sectionName = cleanBreadcrumbLabel(section.name);
                if (!sectionName) {
                    continue;
                }
                trail.push({
                    id: `section-${section.id}`,
                    label: sectionName,
                    kind: 'section',
                    sectionId: section.id,
                    current: false,
                });
            }

            const moduleName = cleanBreadcrumbLabel(this.module.name);
            if (moduleName) {
                trail.push({
                    id: `module-${this.module.id}`,
                    label: moduleName,
                    kind: 'module',
                    current: true,
                });
            }

            return trail;
        }

        // Modo página do curso (`page-core-course-index`)
        if (this.activeTabSegment && this.activeTabSegment !== 'contents') {
            const tabLabel = this.resolveActiveTabLabel();
            if (tabLabel) {
                trail.push({
                    id: `tab-${this.activeTabSegment}`,
                    label: tabLabel,
                    kind: 'tab',
                    current: true,
                });
            }

            return trail;
        }

        if (this.activeSectionId !== undefined) {
            const sectionTrail = findSectionTrail(sections, { sectionId: this.activeSectionId });
            sectionTrail.forEach((section, index) => {
                const sectionName = cleanBreadcrumbLabel(section.name);
                if (!sectionName) {
                    return;
                }
                trail.push({
                    id: `section-${section.id}`,
                    label: sectionName,
                    kind: 'section',
                    sectionId: section.id,
                    current: index === sectionTrail.length - 1,
                });
            });
        }

        return trail;
    }

}
