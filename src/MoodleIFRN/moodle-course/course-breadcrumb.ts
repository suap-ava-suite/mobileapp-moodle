import { Component, ElementRef, Input, inject } from '@angular/core';
import { CoreSites } from '@services/sites';
import { CoreNavigator } from '@services/navigator';
import { type CoreCourseModuleData } from '@features/course/services/course-helper';
import { IfrnCourseHeaderComponent } from './course-header';
import { IfrnCourseBreadcrumbBarComponent } from './course-breadcrumb-bar';
import { getIfrnSiteHostname } from './course-site-url';

export {
    cleanBreadcrumbLabel,
    clearIfrnBreadcrumbCache,
    findSectionTrail,
    resolveCourseTabSegment,
    type IfrnBreadcrumbItem,
} from './course-breadcrumb-bar';

const EXCLUDED_HEADER_HOST_SELECTORS = [
    'page-core-course-index',
    'page-addon-mod-quiz-index',
    'page-addon-mod-quiz-player',
    'page-addon-mod-quiz-review',
].join(', ');

/**
 * Identifica de forma fail-closed se o contexto atual pertence a uma prova/questionário (`mod_quiz`).
 */
export function isQuizModuleOrPath(
    module?: Pick<CoreCourseModuleData, 'modname'> | null,
    path?: string,
): boolean {
    const modname = (module?.modname || '').trim().toLowerCase();
    if (modname === 'quiz') {
        return true;
    }

    const cleanPath = (path || '').split(/[?#]/)[0];

    return /\/mod_quiz(?:\/|$)/i.test(cleanPath);
}

/**
 * Container de cabeçalho + trilha de navegação (breadcrumb) DSGOV para os conteúdos da disciplina.
 * Em atividades/recursos (`mode="module"`), exibe o cabeçalho padrão IFRN acima da trilha,
 * exceto em provas/questionários (`mod_quiz`) e na própria página do curso (`page-core-course-index`).
 */
@Component({
    selector: 'ifrn-course-breadcrumb',
    standalone: true,
    imports: [IfrnCourseHeaderComponent, IfrnCourseBreadcrumbBarComponent],
    templateUrl: './course-breadcrumb.html',
    styleUrls: ['./course-breadcrumb.scss'],
    host: {
        '[attr.data-breadcrumb-ready]': 'visible ? "true" : null',
        '[attr.data-breadcrumb-mode]': 'mode',
        '[attr.data-module-header]': 'showModuleHeader ? "true" : null',
    },
})
export class IfrnCourseBreadcrumbComponent {

    @Input() courseId = 0;
    @Input() courseTitle = '';
    @Input() module?: CoreCourseModuleData;
    @Input() mode: 'course' | 'module' = 'course';

    private readonly elementRef = inject(ElementRef, { optional: true });

    get effectiveCourseId(): number {
        return this.courseId > 0 ? this.courseId : Number(this.module?.course || 0);
    }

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

    get showModuleHeader(): boolean {
        if (this.mode !== 'module' || !this.visible || !this.module) {
            return false;
        }

        let currentPath = '';
        try {
            currentPath = CoreNavigator.getCurrentPath() || '';
        } catch {
            currentPath = '';
        }

        if (isQuizModuleOrPath(this.module, currentPath)) {
            return false;
        }

        const hostElement = this.elementRef?.nativeElement as HTMLElement | undefined;
        if (hostElement && typeof hostElement.closest === 'function' && hostElement.closest(EXCLUDED_HEADER_HOST_SELECTORS)) {
            return false;
        }

        return true;
    }

}
