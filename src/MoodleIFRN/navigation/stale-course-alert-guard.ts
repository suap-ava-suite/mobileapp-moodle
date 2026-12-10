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

const CANCELLED_COURSE_TTL_MS = 15_000;
const COURSE_CONTEXT_ERROR_PATTERN =
    /contexto do curso|course context|requireloginerror|cannotviewcourse|não acessível|not accessible|invalidrecord/i;
const COURSE_ID_IN_ERROR_PATTERN = /(?:id do curso|course\s*id|courseid)\s*[:=]\s*(\d+)/i;

export interface StaleCourseAlertContext {
    currentPath: string;
    activeOpeningCourseId?: number;
}

interface AlertsServiceLike {
    showError?: (error: unknown, options?: unknown) => Promise<unknown>;
}

interface AlertsSingletonLike {
    instance?: AlertsServiceLike;
}

function extractErrorDetails(error: unknown): { text: string; errorcode: string } {
    if (typeof error === 'string') {
        return { text: error, errorcode: '' };
    }
    if (!error || typeof error !== 'object') {
        return { text: '', errorcode: '' };
    }
    const candidate = error as {
        message?: unknown;
        error?: unknown;
        debuginfo?: unknown;
        errorcode?: unknown;
    };
    const parts = [candidate.message, candidate.error, candidate.debuginfo]
        .filter((part): part is string => typeof part === 'string' && part.trim().length > 0);
    const errorcode = typeof candidate.errorcode === 'string' ? candidate.errorcode.trim() : '';

    return { text: parts.join(' '), errorcode };
}

function isViewingCoursePath(path: string, courseId: number): boolean {
    if (!path) {
        return false;
    }
    const match = path.match(/\/course(?:\/deep)*\/(\d+)(?:[/?#]|$)/);

    return match ? Number(match[1]) === courseId : false;
}

/**
 * Rastreia cursos cuja abertura foi cancelada recentemente pelo estudante para evitar
 * alertas fantasmas do Moodle Core quando uma requisição em voo falha após troca de AVA
 * ou retorno ao Painel AVA.
 */
export class StaleCourseAlertGuard {

    private readonly cancelled = new Map<number, number>();

    markCancelled(courseId?: number, now = Date.now()): void {
        if (!Number.isSafeInteger(courseId) || !courseId || courseId <= 0) {
            return;
        }
        this.prune(now);
        this.cancelled.set(courseId, now + CANCELLED_COURSE_TTL_MS);
    }

    clearCancelled(courseId?: number): void {
        if (!Number.isSafeInteger(courseId) || !courseId || courseId <= 0) {
            return;
        }
        this.cancelled.delete(courseId);
    }

    getSuppressedCourseId(
        error: unknown,
        context: StaleCourseAlertContext,
        now = Date.now(),
    ): number | null {
        this.prune(now);
        if (this.cancelled.size === 0) {
            return null;
        }

        const { text, errorcode } = extractErrorDetails(error);
        const combined = errorcode ? `${errorcode} ${text}` : text;
        if (!combined || !COURSE_CONTEXT_ERROR_PATTERN.test(combined)) {
            return null;
        }

        const match = combined.match(COURSE_ID_IN_ERROR_PATTERN);
        if (!match) {
            return null;
        }

        const courseId = Number(match[1]);
        const expiresAt = this.cancelled.get(courseId);
        if (expiresAt === undefined || now >= expiresAt) {
            return null;
        }

        // Nunca suprime erros do curso atualmente ativo ou em abertura.
        if (context.activeOpeningCourseId === courseId || isViewingCoursePath(context.currentPath, courseId)) {
            return null;
        }

        return courseId;
    }

    private prune(now: number): void {
        for (const [id, expiresAt] of this.cancelled.entries()) {
            if (now >= expiresAt) {
                this.cancelled.delete(id);
            }
        }
    }

}

const installedInstances = new WeakSet<object>();

/**
 * Envolve `CoreAlerts.instance.showError` uma única vez para ignorar exclusivamente
 * alertas tardios de contexto de um curso que o próprio usuário já cancelou.
 *
 * @param alertsSingleton Singleton `CoreAlerts`.
 * @param guard Instância do rastreador de cancelamentos.
 * @param getContext Fornecedor do caminho atual e do curso em abertura.
 */
export function installStaleCourseAlertGuard(
    alertsSingleton: AlertsSingletonLike | undefined,
    guard: StaleCourseAlertGuard,
    getContext: () => StaleCourseAlertContext,
): void {
    const instance = alertsSingleton?.instance;
    if (!instance || typeof instance.showError !== 'function' || installedInstances.has(instance)) {
        return;
    }

    const originalShowError = instance.showError.bind(instance);
    instance.showError = async (error: unknown, options?: unknown): Promise<unknown> => {
        const suppressedCourseId = guard.getSuppressedCourseId(error, getContext());
        if (suppressedCourseId !== null) {
            // eslint-disable-next-line no-console
            console.info('[IFRN-COURSE-OPEN]', JSON.stringify({
                stage: 'stale-cancelled-course-alert-suppressed',
                outcome: 'ok',
                courseId: suppressedCourseId,
            }));

            return null;
        }

        return originalShowError(error, options);
    };
    installedInstances.add(instance);
}
