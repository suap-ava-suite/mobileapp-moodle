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

import type { CoreSite } from '@classes/sites/site';
import type { CoreCourseGetCoursesByFieldWSResponse } from '@features/courses/services/courses';
import type { CoreUserParticipant } from '@features/user/services/user';
import { CoreSites } from '@services/sites';
import { CoreWS } from '@services/ws';
import { resolveCourseSite } from '../mobilemoodle/core_mobile/course-target';
import type { NativePainelCourse } from './painel-native-model';

const THEME_TEACHERS_WS = 'theme_ifrn_dsgov_get_teacher_data';
const COURSE_CONTACTS_WS = 'core_course_get_courses_by_field';
const COURSES_PER_CONTACT_REQUEST = 30;
const PARTICIPANTS_WS = 'core_enrol_get_enrolled_users';
const PARTICIPANTS_PER_PAGE = 100;
const MAX_PARTICIPANT_PAGES = 5;
const MAX_CONCURRENT_TEACHER_LOOKUPS = 3;
const MOODLE_TEACHER_ROLES = new Set(['editingteacher', 'teacher']);
const TEACHER_CACHE_TTL = 10 * 60_000;
const MAX_TEACHER_CACHE_ENTRIES = 500;
const teacherCache = new Map<string, { name: string; expiresAt: number }>();

function teacherCacheKey(owner: string, siteId: string, siteUrl: string, userId: number, courseId: number): string {
    return JSON.stringify([owner, siteId, siteUrl, userId, courseId]);
}

function readCachedTeacher(key: string): string | undefined {
    const entry = teacherCache.get(key);
    if (!entry) {
        return;
    }
    if (entry.expiresAt <= Date.now()) {
        teacherCache.delete(key);

        return;
    }
    // Refresh LRU order while retaining the original expiry.
    teacherCache.delete(key);
    teacherCache.set(key, entry);

    return entry.name;
}

function saveCachedTeacher(key: string, name: string): void {
    if (!name) {
        return;
    }
    teacherCache.delete(key);
    teacherCache.set(key, { name, expiresAt: Date.now() + TEACHER_CACHE_TTL });
    while (teacherCache.size > MAX_TEACHER_CACHE_ENTRIES) {
        const oldest = teacherCache.keys().next().value;
        if (oldest === undefined) {
            break;
        }
        teacherCache.delete(oldest);
    }
}

/** Clears transient teacher metadata after logout or when an explicit refresh is required. */
export function clearMoodleTeacherNameCache(): void {
    teacherCache.clear();
}

type ThemeTeacherResponse = {
    courses?: { id: number; has_teachers: boolean; teacherfullname?: string }[];
};

/**
 * Lê os contatos dos cursos em lotes, seguindo a fonte preferencial do tema web do IFRN.
 *
 * @param site Site Moodle autorizado para estes cursos.
 * @param courseIds IDs exatos do Moodle já autorizados no Painel.
 * @param isCurrent Se a sessão e o Painel ainda aceitam os resultados.
 * @returns Nomes por ID de curso.
 */
async function readCourseContacts(site: CoreSite, courseIds: number[], isCurrent: () => boolean): Promise<Map<number, string>> {
    const names = new Map<number, string>();
    const themeAvailable = site.wsAvailable(THEME_TEACHERS_WS);
    const contactsAvailable = site.wsAvailable(COURSE_CONTACTS_WS);
    if (!themeAvailable && !contactsAvailable) {
        return names;
    }

    const siteUrl = site.getURL().replace(/\/$/, '');
    for (let offset = 0; offset < courseIds.length && isCurrent(); offset += COURSES_PER_CONTACT_REQUEST) {
        const batch = courseIds.slice(offset, offset + COURSES_PER_CONTACT_REQUEST);
        if (themeAvailable) {
            // O tema web declara uma função AJAX. Usa-a somente se o serviço mobile do Moodle também a anunciar.
            const theme = await CoreWS.call<ThemeTeacherResponse>(
                THEME_TEACHERS_WS,
                { courseids: batch, courseid: 0 },
                { siteUrl, wsToken: site.getToken() },
            ).catch(() => undefined);
            if (!isCurrent()) {
                break;
            }
            for (const course of Array.isArray(theme?.courses) ? theme.courses : []) {
                if (batch.includes(course?.id) && course.has_teachers === true && typeof course.teacherfullname === 'string') {
                    const name = course.teacherfullname.trim();
                    if (name) {
                        names.set(course.id, name);
                    }
                }
            }
        }

        const missing = batch.filter(id => !names.has(id));
        if (!contactsAvailable || !missing.length || !isCurrent()) {
            continue;
        }

        const response = await CoreWS.call<CoreCourseGetCoursesByFieldWSResponse>(
            COURSE_CONTACTS_WS,
            { field: 'ids', value: missing.join(',') },
            { siteUrl, wsToken: site.getToken() },
        ).catch(() => undefined);
        if (!isCurrent()) {
            break;
        }
        for (const course of Array.isArray(response?.courses) ? response.courses : []) {
            if (!missing.includes(course?.id) || !Array.isArray(course.contacts)) {
                continue;
            }
            const contacts = new Set(course.contacts.map(contact =>
                typeof contact?.fullname === 'string' ? contact.fullname.trim() : '').filter(Boolean));
            if (contacts.size) {
                names.set(course.id, [...contacts].join(', '));
            }
        }
    }

    return names;
}

/**
 * Consulta os papéis docentes na lista de participantes de um único curso Moodle.
 *
 * @param site Site Moodle autorizado para o curso.
 * @param courseId ID do curso no Moodle.
 * @param isCurrent Se a sessão e o cartão ainda aceitam os resultados.
 * @returns Nomes de exibição dos docentes disponíveis para o estudante.
 */
async function readCourseTeachers(site: CoreSite, courseId: number, isCurrent: () => boolean): Promise<string> {
    const names = new Set<string>();
    for (let page = 0; page < MAX_PARTICIPANT_PAGES && isCurrent(); page++) {
        // Metadados opcionais não devem iniciar login nem alterar a sessão Moodle ativa.
        // Este token Moodle é usado apenas pelo transporte WS oficial do seu próprio site.
        const participants = await CoreWS.call<CoreUserParticipant[]>(PARTICIPANTS_WS, {
            courseid: courseId,
            options: [
                { name: 'userfields', value: 'id,fullname,roles' },
                { name: 'limitfrom', value: String(page * PARTICIPANTS_PER_PAGE) },
                { name: 'limitnumber', value: String(PARTICIPANTS_PER_PAGE) },
            ],
        }, { siteUrl: site.getURL().replace(/\/$/, ''), wsToken: site.getToken() });
        if (!Array.isArray(participants)) {
            return '';
        }
        for (const person of participants) {
            if (typeof person?.fullname === 'string' && Array.isArray(person.roles)
                && person.roles.some(role => MOODLE_TEACHER_ROLES.has(role?.shortname))) {
                const name = person.fullname.trim();
                if (name) {
                    names.add(name);
                }
            }
        }
        if (participants.length < PARTICIPANTS_PER_PAGE) {
            break;
        }
    }

    return isCurrent() ? [...names].join(', ') : '';
}

/**
 * Resolve docentes ausentes usando sessões Moodle existentes da mesma conta do Painel.
 *
 * @param courses Cursos já autorizados pelo Painel para a aba ativa.
 * @param panelIdentity Identidade da conta atual do Painel.
 * @param isCurrent Se o Painel ainda exibe essa conta e esse conjunto de cursos.
 * @returns Nomes dos docentes por chave de cartão.
 */
export async function loadMoodleTeacherNames(
    courses: readonly NativePainelCourse[],
    panelIdentity: string,
    isCurrent: () => boolean,
): Promise<ReadonlyMap<string, string>> {
    const owner = panelIdentity.trim().toLowerCase();
    const targets = new Map<string, Map<number, string[]>>();
    const names = new Map<string, string>();
    for (const course of courses) {
        const siteUrl = resolveCourseSite(course);
        const courseId = course.moodle_course_id;
        if (course.teacherNames !== undefined || !course.is_enrolled || !siteUrl || siteUrl !== course.moodle_site_url
            || !courseId || !Number.isSafeInteger(courseId) || courseId <= 1) {
            continue;
        }
        const byId = targets.get(siteUrl) ?? new Map<number, string[]>();
        const keys = byId.get(courseId) ?? [];
        keys.push(course.key);
        byId.set(courseId, keys);
        targets.set(siteUrl, byId);
    }
    if (!owner || !targets.size || !isCurrent()) {
        return names;
    }

    const savedSites = await CoreSites.getSites();
    await Promise.all([...targets].map(async ([siteUrl, byId]) => {
        const saved = savedSites.find(candidate => !candidate.loggedOut
            && candidate.siteUrl.replace(/\/$/, '') === siteUrl
            && candidate.info?.username?.trim().toLowerCase() === owner);
        if (!saved || !isCurrent()) {
            return;
        }
        // getSite recupera a sessão salva sem ativá-la.
        const site = await CoreSites.getSite(saved.id).catch(() => undefined);
        if (!site) {
            return;
        }
        const userId = site.getUserId();
        const savedSiteId = saved.id;
        const canRead = (): boolean => isCurrent() && !site.isLoggedOut() && !!site.getToken()
            && Number.isSafeInteger(userId) && userId > 0 && site.getUserId() === userId
            && site.getURL().replace(/\/$/, '') === siteUrl && site.getInfo()?.username?.trim().toLowerCase() === owner;
        const cacheKeys = new Map<number, string>();
        const cachedCourseIds = new Set<number>();
        const missingIds: number[] = [];
        for (const [courseId, keys] of byId) {
            const cacheKey = teacherCacheKey(owner, savedSiteId, siteUrl, userId, courseId);
            cacheKeys.set(courseId, cacheKey);
            const cached = readCachedTeacher(cacheKey);
            if (cached) {
                cachedCourseIds.add(courseId);
                keys.forEach(key => names.set(key, cached));
            } else {
                missingIds.push(courseId);
            }
        }
        const contacts = await readCourseContacts(site, missingIds, canRead);
        const canListParticipants = site.wsAvailable(PARTICIPANTS_WS);
        for (const [courseId, keys] of byId) {
            const teachers = contacts.get(courseId);
            if (teachers && canRead()) {
                saveCachedTeacher(cacheKeys.get(courseId)!, teachers);
                keys.forEach(key => names.set(key, teachers));
            }
        }
        const missingCourses = [...byId].filter(([courseId]) => !contacts.has(courseId) && !cachedCourseIds.has(courseId));
        let nextCourseIndex = 0;
        const readNextCourse = async (): Promise<void> => {
            while (canRead()) {
                const nextCourse = missingCourses[nextCourseIndex++];
                if (!nextCourse) {
                    return;
                }

                const [courseId, keys] = nextCourse;
                const teachers = canListParticipants
                    ? await readCourseTeachers(site, courseId, canRead).catch(() => '')
                    : '';
                if (teachers && canRead()) {
                    saveCachedTeacher(cacheKeys.get(courseId)!, teachers);
                    keys.forEach(key => names.set(key, teachers));
                }
            }
        };

        await Promise.all(Array.from(
            { length: Math.min(MAX_CONCURRENT_TEACHER_LOOKUPS, missingCourses.length) },
            () => readNextCourse(),
        ));
    }));

    return isCurrent() ? names : new Map();
}
