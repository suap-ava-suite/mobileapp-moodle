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

import { CoreCourses } from '@features/courses/services/courses';
import { CoreSites, CoreSitesReadingStrategy } from '@services/sites';
import { openNativeCourse } from '../navigation/open-native-course';
import { buildNativePainelModel, type NativePainelModel } from '../painel/painel-native-model';

const origin = 'https://aberto.ava.ifrn.edu.br';

type OpenPanel = NativePainelModel & { images: ReadonlyMap<number, string> };

type Binding = {
    site: NonNullable<ReturnType<typeof CoreSites.getCurrentSite>>;
    siteId: string;
    userId: number;
};

/** Adapter for enrolled courses. No listener, credential or persistent storage. */
export class AbertoLab {

    private pending?: symbol;
    private ready = false;
    private binding?: Binding;

    /**
     * Invalidate pending work on cancellation, logout, or a change of environment.
     *
     * @param context Entry selected by the user.
     * @returns One-use handle for an open-site login.
     */
    select(context: 'institucional' | 'aberto'): symbol | undefined {
        this.binding = undefined;
        this.ready = false;
        this.pending = context === 'aberto' ? Symbol('aberto') : undefined;

        return this.pending;
    }

    /**
     * Only the completion of the corresponding native SSO flow may supply this site ID.
     *
     * @param attempt Current login handle.
     * @param siteId Site activated by Moodle.
     * @returns Enrolled courses and profile.
     */
    async afterNativeLogin(attempt: symbol, siteId: string): Promise<OpenPanel> {
        if (this.pending !== attempt) {
            throw new Error('Tentativa encerrada.');
        }
        this.pending = undefined;
        const site = CoreSites.getCurrentSite();
        if (!site || !siteId || site.getId() !== siteId) {
            throw new Error('Sessão indisponível.');
        }

        const binding = { site, siteId, userId: site.getUserId() };
        this.binding = binding;
        try {
            const panel = await this.read(binding);
            this.check(binding);
            this.ready = true;

            return panel;
        } catch (error) {
            this.invalidate(binding);
            throw error;
        }
    }

    /**
     * Resolve the exact enrolled course again before entering the native route.
     *
     * @param courseId Exact Moodle course identifier.
     */
    async open(courseId: number): Promise<void> {
        const binding = this.requireBinding();
        const panel = await this.read(binding);
        this.check(binding);
        if (!panel.groups.diarios.some(course => course.moodle_course_id === courseId && course.is_enrolled)) {
            throw new Error('Disciplina indisponível.');
        }
        await openNativeCourse(courseId);
        this.check(binding);
    }

    /**
     * Reload after returning from a course.
     *
     * @returns Updated panel for the same session.
     */
    refresh(): Promise<OpenPanel> {
        return this.read(this.requireBinding());
    }

    private requireBinding(): Binding {
        if (!this.ready || !this.binding) {
            throw new Error('Entre no AVA Aberto.');
        }

        return this.binding;
    }

    private invalidate(binding: Binding): void {
        if (this.binding === binding) {
            this.ready = false;
            this.binding = undefined;
        }
    }

    private check(binding: Binding): void {
        const { site, siteId, userId } = binding;
        if (this.binding !== binding || !CoreSites.isLoggedIn() || site !== CoreSites.getCurrentSite() ||
                site.isLoggedOut() || site.getId() !== siteId || !Number.isSafeInteger(userId) || userId <= 0 ||
                site.getUserId() !== userId || site.getURL().replace(/\/$/, '') !== origin) {
            this.invalidate(binding);
            throw new Error('Sessão do AVA Aberto inválida.');
        }
    }

    private async read(binding: Binding): Promise<OpenPanel> {
        this.check(binding);
        const info = await binding.site.fetchSiteInfo();
        this.check(binding);
        if (info.userid !== binding.userId || info.siteurl.replace(/\/$/, '') !== origin || !info.fullname?.trim()) {
            this.invalidate(binding);
            throw new Error('Perfil do AVA Aberto inválido.');
        }

        const courses = await CoreCourses.getUserCourses(false, binding.siteId, CoreSitesReadingStrategy.ONLY_NETWORK);
        this.check(binding);
        const images = new Map<number, string>();
        const seen = new Set<number>();
        const rows = courses.flatMap(course => {
            if (!Number.isSafeInteger(course.id) || course.id <= 0 || seen.has(course.id) || !course.fullname?.trim()) {
                return [];
            }
            seen.add(course.id);
            for (const file of course.overviewfiles ?? []) {
                if (!file.mimetype?.startsWith('image/') || !file.fileurl) {
                    continue;
                }
                try {
                    const url = new URL(file.fileurl);
                    if (url.origin === origin && !url.username && !url.password && url.pathname.startsWith('/pluginfile.php/')) {
                        images.set(course.id, origin + url.pathname);
                        break;
                    }
                } catch {
                    // An invalid optional image must not block enrolments.
                }
            }

            return [{
                id: course.id,
                fullname: course.fullname,
                shortname: course.shortname,
                ambiente: { titulo: 'Aberto' },
                viewurl: `${origin}/course/view.php?id=${course.id}`,
                visible: course.visible,
                progress: course.progress,
                hasprogress: typeof course.progress === 'number' && course.progress >= 0 && course.progress <= 100,
                isfavourite: course.isfavourite,
            }];
        });
        const account = `aberto:${binding.siteId}:${binding.userId}`;
        const panel = buildNativePainelModel({ diarios: rows }, { name: info.fullname }, account);
        if (!panel) {
            throw new Error('Painel indisponível.');
        }

        return { ...panel, images };
    }

}
