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
import { CoreEvents } from '@static/events';
import { CoreAlerts } from '@services/overlays/alerts';
import { formatIfrnErrorMessage } from '../services_mobile/ifrn-error-message';

/**
 * @returns Identidade da sessão ativa para validar as respostas.
 */
function activeSession() {
    const site = CoreSites.getCurrentSite();
    const siteId = site?.getId();
    const userId = site?.getUserId();

    if (site && siteId && userId && userId > 0 && CoreSites.isLoggedIn() && !site.isLoggedOut()) {
        return { site, siteId, userId };
    }
}

type GradesSession = NonNullable<ReturnType<typeof activeSession>>;

export type IfrnGradesReportMode = 'user' | 'overview';

export interface IfrnOverviewGradeRow {
    courseId: number;
    courseName: string;
    grade: string;
}

/**
 * Normaliza os dados nativos retornados por `CoreGradesHelper.getGradesCourseData`
 * para a tabela do Relatório geral (`Nome` | `Nota`).
 *
 * @param courses Cursos retornados pelo Moodle.
 * @returns Linhas do relatório pessoal.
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
    imports: [CommonModule],
    templateUrl: './course-grades-report.html',
    styleUrls: ['./course-grades-report.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IfrnCourseGradesReportComponent implements OnDestroy {

    @Input() courseId = 0;
    @Input() onModeChange?: (mode: IfrnGradesReportMode) => void;

    showParticipants = false;
    selectedMode: IfrnGradesReportMode = 'user';
    loading = false;
    loaded = false;
    openingCourseId = 0;
    errorMessage = '';
    overviewRows: IfrnOverviewGradeRow[] = [];

    private destroyed = false;
    private session?: GradesSession;
    private readonly observers = [
        CoreEvents.on(CoreEvents.LOGOUT, () => this.clearSession()),
        CoreEvents.on(CoreEvents.LOGIN, () => this.clearSession()),
        CoreEvents.on(CoreEvents.SESSION_EXPIRED, ({ siteId }) => {
            if (siteId === this.session?.siteId) {
                this.clearSession();
            }
        }),
    ];

    private readonly cdr = inject(ChangeDetectorRef, { optional: true });

    ngOnDestroy(): void {
        this.destroyed = true;
        this.observers.forEach(observer => observer.off());
        this.clearSession();
        this.onModeChange?.('user');
    }

    private clearSession(): void {
        this.session = undefined;
        this.overviewRows = [];
        this.loaded = false;
        this.loading = false;
        this.errorMessage = '';
        this.openingCourseId = 0;
        if (!this.destroyed) {
            this.cdr?.markForCheck();
        }
    }

    private isCurrent(session: GradesSession | undefined): boolean {
        if (this.destroyed || !session || session !== this.session) {
            return false;
        }

        const current = activeSession();
        if (current?.site !== session.site || current.siteId !== session.siteId || current.userId !== session.userId) {
            this.clearSession();

            return false;
        }

        return true;
    }

    /**
     * Altera o filtro entre Relatório do usuário e Relatório geral.
     *
     * @param event Seleção do usuário.
     */
    onReportSelect(event: Event): void {
        const value = (event.target as HTMLSelectElement | null)?.value;
        const mode: IfrnGradesReportMode = value === 'overview' ? 'overview' : 'user';
        this.setMode(mode);
    }

    /**
     * Aplica o modo selecionado e carrega o relatório geral sob demanda.
     *
     * @param mode Relatório solicitado.
     */
    setMode(mode: IfrnGradesReportMode): void {
        if (this.destroyed) {
            return;
        }

        const changed = this.selectedMode !== mode;
        this.selectedMode = mode;
        this.onModeChange?.(mode);

        if (mode === 'overview') {
            if (!this.isCurrent(this.session) || (!this.loaded && !this.loading)) {
                void this.loadOverviewGrades();
            }
        }

        if (changed) {
            this.cdr?.markForCheck();
        }
    }

    /** Recarrega o Relatório geral invalidando o cache nativo do Moodle. */
    async retryLoadOverview(): Promise<void> {
        if (!this.destroyed && !this.loading && (!this.session || this.isCurrent(this.session))) {
            await this.loadOverviewGrades(true);
        }
    }

    /**
     * Vincula a consulta e a eventual invalidação à mesma sessão Moodle.
     *
     * @param refresh Invalida o cache antes de consultar.
     */
    async loadOverviewGrades(refresh = false): Promise<void> {
        if (this.destroyed || (this.isCurrent(this.session) && this.loading)) {
            return;
        }

        this.clearSession();
        const session = activeSession();
        if (!session) {
            this.errorMessage = 'Sessão indisponível para carregar o relatório geral.';

            return;
        }

        this.session = session;
        this.loading = true;
        const { siteId } = session;
        try {
            if (refresh) {
                try {
                    await CoreGrades.invalidateCoursesGradesData(siteId);
                } catch {
                    // O serviço nativo ainda pode responder com dados offline.
                }
                if (!this.isCurrent(session)) {
                    return;
                }
            }
            const grades = await CoreGrades.getCoursesGrades(siteId);
            if (!this.isCurrent(session)) {
                return;
            }
            const courses = await CoreGradesHelper.getGradesCourseData(grades);
            if (!this.isCurrent(session)) {
                return;
            }
            this.overviewRows = normalizeOverviewGradeRows(courses);
            this.loaded = true;
        } catch (error) {
            if (!this.isCurrent(session)) {
                return;
            }
            this.overviewRows = [];
            this.loaded = false;
            this.errorMessage = formatIfrnErrorMessage(error, 'Não foi possível carregar o relatório geral de notas.');
        } finally {
            if (this.isCurrent(session)) {
                this.loading = false;
                this.cdr?.markForCheck();
            }
        }
    }

    /**
     * Abre a disciplina selecionada no Relatório geral diretamente na aba Notas.
     *
     * @param row Linha da consulta ativa.
     */
    async openOverviewCourse(row: IfrnOverviewGradeRow): Promise<void> {
        const session = this.session;
        if (!session || !this.isCurrent(session) || !this.overviewRows.includes(row) || this.openingCourseId > 0) {
            return;
        }
        if (row.courseId === this.courseId) {
            this.setMode('user');

            return;
        }

        const { siteId } = session;
        this.openingCourseId = row.courseId;
        this.cdr?.markForCheck();

        try {
            await CoreCourseHelper.getAndOpenCourse(row.courseId, { selectedTab: 'grades' }, siteId);
        } catch (error) {
            if (!this.isCurrent(session)) {
                return;
            }
            await CoreAlerts.showError(error, { default: 'Não foi possível abrir as notas desta disciplina.' });
        } finally {
            if (this.isCurrent(session)) {
                this.openingCourseId = 0;
                this.cdr?.markForCheck();
            }
        }
    }

}
