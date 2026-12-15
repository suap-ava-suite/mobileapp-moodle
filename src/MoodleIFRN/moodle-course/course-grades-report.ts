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

import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnDestroy, inject } from '@angular/core';
import { CoreGrades } from '@features/grades/services/grades';
import { CoreGradesGradeOverviewWithCourseData, CoreGradesHelper } from '@features/grades/services/grades-helper';
import { CoreCourseHelper } from '@features/course/services/course-helper';
import { CoreSites } from '@services/sites';
import { CoreAlerts } from '@services/overlays/alerts';
import { formatIfrnErrorMessage } from '../services_mobile/ifrn-error-message';
import { IfrnCourseLoadingComponent } from './ifrn-course-loading.component';

export type IfrnGradesReportMode = 'user' | 'overview';

export interface IfrnOverviewGradeRow {
    courseId: number;
    courseName: string;
    grade: string;
}

/**
 * Normaliza os dados nativos retornados por `CoreGradesHelper.getGradesCourseData`
 * para a tabela do Relatório geral (`Nome` | `Nota`).
 */
export function normalizeOverviewGradeRows(
    courses: readonly CoreGradesGradeOverviewWithCourseData[] | null | undefined,
): IfrnOverviewGradeRow[] {
    if (!Array.isArray(courses)) {
        return [];
    }

    const seen = new Set<number>();
    const rows: IfrnOverviewGradeRow[] = [];
    for (const item of courses) {
        const courseId = Number(item?.courseid);
        if (!Number.isSafeInteger(courseId) || courseId <= 0 || seen.has(courseId)) {
            continue;
        }
        seen.add(courseId);
        const courseName = (item.courseFullName || '').trim() || `Disciplina ${courseId}`;
        const rawGrade = typeof item.grade === 'string' ? item.grade.trim() : '';
        rows.push({
            courseId,
            courseName,
            grade: rawGrade || '-',
        });
    }

    return rows;
}

/**
 * Seletor institucional DSGOV dentro da aba Notas do curso (`Relatório do usuário` / `Relatório geral`),
 * reutilizando exclusivamente os serviços nativos `CoreGrades` e `CoreGradesHelper`.
 */
@Component({
    selector: 'ifrn-course-grades-report',
    standalone: true,
    imports: [CommonModule, IfrnCourseLoadingComponent],
    templateUrl: './course-grades-report.html',
    styleUrls: ['./course-grades-report.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IfrnCourseGradesReportComponent implements OnDestroy {

    @Input() courseId = 0;
    @Input() onModeChange?: (mode: IfrnGradesReportMode) => void;

    selectedMode: IfrnGradesReportMode = 'user';
    loading = false;
    loaded = false;
    openingCourseId = 0;
    errorMessage = '';
    overviewRows: IfrnOverviewGradeRow[] = [];

    private destroyed = false;
    private loadSeq = 0;
    private loadedSiteId = '';
    private readonly cdr = inject(ChangeDetectorRef, { optional: true });

    ngOnDestroy(): void {
        this.destroyed = true;
        this.loadSeq++;
        this.onModeChange?.('user');
    }

    /** Altera o filtro entre Relatório do usuário e Relatório geral. */
    onReportSelect(event: Event): void {
        const value = (event.target as HTMLSelectElement | null)?.value;
        const mode: IfrnGradesReportMode = value === 'overview' ? 'overview' : 'user';
        this.setMode(mode);
    }

    /** Aplica o modo selecionado e carrega o relatório geral sob demanda. */
    setMode(mode: IfrnGradesReportMode): void {
        if (this.destroyed) {
            return;
        }

        const changed = this.selectedMode !== mode;
        this.selectedMode = mode;
        this.onModeChange?.(mode);

        if (mode === 'overview') {
            const currentSiteId = CoreSites.getCurrentSiteId() || '';
            if (!this.loaded || this.loadedSiteId !== currentSiteId || this.errorMessage) {
                void this.loadOverviewGrades();
            }
        }

        if (changed) {
            this.cdr?.markForCheck();
        }
    }

    /** Recarrega o Relatório geral invalidando o cache nativo do Moodle. */
    async retryLoadOverview(): Promise<void> {
        if (this.destroyed || this.loading) {
            return;
        }
        const siteId = CoreSites.getCurrentSiteId() || undefined;
        try {
            await CoreGrades.invalidateCoursesGradesData(siteId);
        } catch {
            // Segue com nova consulta mesmo se a invalidação falhar offline.
        }
        await this.loadOverviewGrades();
    }

    /** Carrega todas as notas gerais do usuário no site ativo via serviços nativos do Moodle. */
    async loadOverviewGrades(): Promise<void> {
        const site = CoreSites.getCurrentSite();
        const siteId = site?.getId() || '';
        if (!site || site.isLoggedOut() || !siteId) {
            this.overviewRows = [];
            this.loaded = false;
            this.loading = false;
            this.errorMessage = 'Sessão indisponível para carregar o relatório geral.';
            this.cdr?.markForCheck();

            return;
        }

        const seq = ++this.loadSeq;
        this.loading = true;
        this.errorMessage = '';
        this.cdr?.markForCheck();

        try {
            const grades = await CoreGrades.getCoursesGrades(siteId);
            if (this.destroyed || seq !== this.loadSeq || CoreSites.getCurrentSiteId() !== siteId) {
                return;
            }
            const courses = await CoreGradesHelper.getGradesCourseData(grades);
            if (this.destroyed || seq !== this.loadSeq || CoreSites.getCurrentSiteId() !== siteId) {
                return;
            }
            this.overviewRows = normalizeOverviewGradeRows(courses);
            this.loaded = true;
            this.loadedSiteId = siteId;
        } catch (error) {
            if (this.destroyed || seq !== this.loadSeq || CoreSites.getCurrentSiteId() !== siteId) {
                return;
            }
            this.overviewRows = [];
            this.loaded = false;
            this.errorMessage = formatIfrnErrorMessage(error, 'Não foi possível carregar o relatório geral de notas.');
        } finally {
            if (!this.destroyed && seq === this.loadSeq) {
                this.loading = false;
                this.cdr?.markForCheck();
            }
        }
    }

    /** Abre a disciplina selecionada no Relatório geral diretamente na aba Notas. */
    async openOverviewCourse(row: IfrnOverviewGradeRow): Promise<void> {
        if (this.destroyed || this.openingCourseId > 0) {
            return;
        }
        if (row.courseId === this.courseId) {
            this.setMode('user');

            return;
        }

        const siteId = CoreSites.getCurrentSiteId() || undefined;
        this.openingCourseId = row.courseId;
        this.cdr?.markForCheck();

        try {
            await CoreCourseHelper.getAndOpenCourse(row.courseId, { selectedTab: 'grades' }, siteId);
        } catch (error) {
            await CoreAlerts.showError(error, { default: 'Não foi possível abrir as notas desta disciplina.' });
        } finally {
            if (!this.destroyed) {
                this.openingCourseId = 0;
                this.cdr?.markForCheck();
            }
        }
    }

}
