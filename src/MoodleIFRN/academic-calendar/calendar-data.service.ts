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
export interface ActivityCompletion {
    cmid: number;
    tracking: number;
    state: number;
    hascompletion?: boolean;
    istrackeduser?: boolean;
    uservisible?: boolean;
    isoverallcomplete?: boolean;
    offline?: boolean;
    details?: { rulename: string; rulevalue: { status: number; description: string } }[];
}

import { Injectable, inject } from '@angular/core';
import type { CoreSite } from '@classes/sites/site';
import { AddonCalendar, type AddonCalendarMonth } from '@addons/calendar/services/calendar';
import { AddonCalendarHelper } from '@addons/calendar/services/calendar-helper';
import { ADDONS_CALENDAR_MENU_FEATURE_NAME } from '@addons/calendar/constants';
import { CoreCourses } from '@features/courses/services/courses';
import { CoreCourse } from '@features/course/services/course';
import { CoreCourseModuleDelegate } from '@features/course/services/module-delegate';
import { CoreUser } from '@features/user/services/user';
import { CoreSites } from '@services/sites';
import { CoreText } from '@static/text';
import { getIfrnCurrentLanguage } from '../services_mobile/ifrn-language';
import { MoodleSiteService } from '../services_mobile/moodle-site.service';
import type { NativePainelModel } from '../painel/painel-native-model';
import {
    calendarEvent, calendarMonthView, calendarTimeZone, mergeCalendarMonthViews, positiveId, sameCalendarScope,
    type CalendarActivity, type CalendarCourse, type CalendarCourseScope, type CalendarDate, type CalendarEvent,
    type CalendarMonth, type CalendarMonthView, type CalendarPanelScope, type CalendarScope, type CalendarSiteScope,
} from './calendar-model';

const MONTH_WS = 'core_calendar_get_calendar_monthly_view';
const DETAIL_WS = 'core_calendar_get_calendar_event_by_id';
const TYPES_WS = 'core_calendar_get_allowed_event_types';
const CREATE_WS = 'core_calendar_submit_create_update_form';

export type OpenCalendarActivity = () => Promise<void> | void;
export type CalendarMonthLoadResult = { view: CalendarMonthView; partialFailure: boolean };

function normalizeSiteUrl(url?: string): string {
    return typeof url === 'string' ? url.trim().replace(/\/+$/, '') : '';
}

function isIfrnAvaUrl(siteUrl: string): boolean {
    try {
        const parsed = new URL(siteUrl);

        return parsed.protocol === 'https:'
            && (parsed.hostname === 'ava.ifrn.edu.br' || parsed.hostname.endsWith('.ava.ifrn.edu.br'));
    } catch {
        return false;
    }
}

function environmentLabelFromUrl(siteUrl: string): string {
    try {
        const host = new URL(siteUrl).hostname.toLowerCase();
        if (host.startsWith('presencial.')) {
            return 'Presencial';
        }
        if (host.startsWith('academico.')) {
            return 'Acadêmico';
        }
        if (host.startsWith('ead.')) {
            return 'EAD';
        }
        if (host.startsWith('aberto.')) {
            return 'Aberto';
        }

        return host.split('.')[0] || host;
    } catch {
        return 'AVA';
    }
}

/** Usa os serviços e o cache do Moodle sem ativar sites ou iniciar autenticação. */
@Injectable({ providedIn: 'root' })
export class IfrnCalendarDataService {

    private readonly moodle = inject(MoodleSiteService);
    private readonly panelSites = new Map<string, CoreSite>();

    isAvailable(): boolean {
        const site = CoreSites.getCurrentSite();

        return !!site && !site.isLoggedOut() && !site.isFeatureDisabled(ADDONS_CALENDAR_MENU_FEATURE_NAME)
            && site.wsAvailable(MONTH_WS);
    }

    scope(courseId: number): CalendarCourseScope | undefined {
        const site = CoreSites.getCurrentSite();
        const owner = this.panelOwner();
        if (!site || !owner || !this.isAvailable() || !positiveId(courseId) || !positiveId(site.getUserId())) {
            return;
        }
        const siteUrl = normalizeSiteUrl(site.getURL());
        if (!this.moodle.hasMatchingPresencialSession(siteUrl)) {
            return;
        }

        return { owner, siteId: site.getId(), siteUrl, userId: site.getUserId(), courseId };
    }

    async panelScope(dashboard?: NativePainelModel | null): Promise<CalendarPanelScope | undefined> {
        const owner = this.panelOwner() || dashboard?.accountIdentity?.trim().toLowerCase() || '';
        if (!owner) {
            return;
        }

        const expectedEnvs = this.collectDashboardEnvironments(dashboard);
        const candidates = new Map<string, { site: CoreSite; scope: CalendarSiteScope }>();
        const register = (site?: CoreSite | null): void => {
            if (!site || site.isLoggedOut() || site.isFeatureDisabled(ADDONS_CALENDAR_MENU_FEATURE_NAME)
                || !site.wsAvailable(MONTH_WS) || !positiveId(site.getUserId())) {
                return;
            }
            const siteId = site.getId();
            const siteUrl = normalizeSiteUrl(site.getURL());
            if (!siteId || !siteUrl || candidates.has(siteId)) {
                return;
            }
            if (expectedEnvs.size > 0 && !expectedEnvs.has(siteUrl) && !isIfrnAvaUrl(siteUrl)) {
                return;
            }
            if (expectedEnvs.size === 0 && !isIfrnAvaUrl(siteUrl)) {
                return;
            }
            const username = site.getInfo?.()?.username?.trim().toLowerCase();
            const isCurrent = CoreSites.getCurrentSite?.()?.getId() === siteId;
            const identityOk = username === owner || (isCurrent && this.moodle.hasMatchingPresencialSession(siteUrl));
            if (!identityOk) {
                return;
            }
            candidates.set(siteId, {
                site,
                scope: {
                    siteId,
                    siteUrl,
                    userId: site.getUserId(),
                    label: expectedEnvs.get(siteUrl) || environmentLabelFromUrl(siteUrl),
                },
            });
        };

        register(CoreSites.getCurrentSite?.());

        if (typeof CoreSites.getSites === 'function' && typeof CoreSites.getSite === 'function') {
            const savedSites = await CoreSites.getSites().catch(() => []);
            await Promise.all(savedSites.map(async saved => {
                if (!saved?.id || saved.loggedOut || candidates.has(saved.id)) {
                    return;
                }
                const savedUrl = normalizeSiteUrl(saved.siteUrl);
                if (!savedUrl || (expectedEnvs.size > 0 && !expectedEnvs.has(savedUrl) && !isIfrnAvaUrl(savedUrl))) {
                    return;
                }
                const savedUser = saved.info?.username?.trim().toLowerCase();
                if (savedUser && savedUser !== owner) {
                    return;
                }
                const loaded = await CoreSites.getSite(saved.id).catch(() => undefined);
                if (loaded && (typeof loaded.getToken !== 'function' || !!loaded.getToken())) {
                    register(loaded);
                }
            }));
        }

        const currentOwner = this.panelOwner() || dashboard?.accountIdentity?.trim().toLowerCase() || '';
        if (!currentOwner || currentOwner !== owner) {
            return;
        }

        this.panelSites.clear();
        const sites: CalendarSiteScope[] = [];
        for (const { site, scope } of candidates.values()) {
            this.panelSites.set(scope.siteId, site);
            sites.push(scope);
        }
        const connectedUrls = new Set(sites.map(site => site.siteUrl));
        const missingEnvironments = [...expectedEnvs.entries()]
            .filter(([url]) => !connectedUrls.has(url))
            .map(([, label]) => label);

        return {
            mode: 'panel',
            owner,
            siteId: sites[0]?.siteId ?? '',
            siteUrl: sites[0]?.siteUrl ?? '',
            userId: sites[0]?.userId ?? 0,
            courseId: null,
            sites,
            missingEnvironments: [...new Set(missingEnvironments)],
        };
    }

    isActive(scope: CalendarScope): boolean {
        if (scope.mode === 'panel') {
            const storedOwner = this.panelOwner();
            if (storedOwner && storedOwner !== scope.owner) {
                return false;
            }
            const currentSite = CoreSites.getCurrentSite?.();
            for (const target of scope.sites) {
                const site = this.panelSites.get(target.siteId)
                    ?? (currentSite?.getId() === target.siteId ? currentSite : undefined);
                if (site && (site.isLoggedOut() || site.getUserId() !== target.userId
                    || normalizeSiteUrl(site.getURL()) !== target.siteUrl)) {
                    return false;
                }
            }

            return true;
        }

        return sameCalendarScope(scope, this.scope(scope.courseId));
    }

    isCurrentMoodleSite(siteId?: string): boolean {
        const current = CoreSites.getCurrentSite?.();

        return !!siteId && !!current && !current.isLoggedOut() && current.getId() === siteId;
    }

    preferredPanelCreateSiteId(scope: CalendarPanelScope, selectedSiteId?: string | null): string | undefined {
        const current = CoreSites.getCurrentSite?.();
        const loggedIn = !!current && !current.isLoggedOut();
        const targetId = selectedSiteId || (loggedIn && scope.sites.some(site => site.siteId === current.getId())
            ? current.getId()
            : scope.sites[0]?.siteId);
        if (!targetId) {
            return;
        }
        if (loggedIn && current.getId() !== targetId) {
            return;
        }

        return scope.sites.some(site => site.siteId === targetId) ? targetId : undefined;
    }

    loadMonth(
        scope: CalendarScope,
        month: CalendarMonth,
        courseId: number | null,
        refresh: boolean,
        siteId?: string,
    ): Promise<AddonCalendarMonth> {
        const targetSite = this.resolveSiteScope(scope, siteId);
        this.requireSite(scope, targetSite.siteId);

        const targetId = targetSite.siteId;

        return AddonCalendar.getMonthlyEvents(month.year, month.month, courseId ?? undefined, undefined, refresh, targetId);
    }

    async loadMonthView(
        scope: CalendarScope,
        month: CalendarMonth,
        today: CalendarDate,
        courseId: number | null,
        refresh: boolean,
        siteId?: string | null,
    ): Promise<CalendarMonthLoadResult> {
        const locale = scope.mode !== 'panel' && getIfrnCurrentLanguage() === 'en' ? 'en-US' : 'pt-BR';
        if (scope.mode !== 'panel') {
            const response = await this.loadMonth(scope, month, scope.courseId, refresh);

            return {
                view: calendarMonthView(response, month, today, scope, scope.courseId, this.plainText, locale),
                partialFailure: false,
            };
        }

        const targets = siteId
            ? scope.sites.filter(site => site.siteId === siteId)
            : scope.sites;
        if (!targets.length) {
            return { view: mergeCalendarMonthViews([], month, today, locale), partialFailure: false };
        }

        const settled = await Promise.allSettled(targets.map(async target => {
            const response = await this.loadMonth(scope, month, courseId, refresh, target.siteId);

            return calendarMonthView(response, month, today, target, courseId, this.plainText, locale);
        }));

        const views: CalendarMonthView[] = [];
        let firstError: unknown;
        for (const item of settled) {
            if (item.status === 'fulfilled') {
                views.push(item.value);
            } else if (firstError === undefined) {
                firstError = item.reason;
            }
        }
        if (!views.length && firstError !== undefined) {
            throw firstError;
        }

        return {
            view: mergeCalendarMonthViews(views, month, today, locale),
            partialFailure: firstError !== undefined,
        };
    }

    async courses(scope: CalendarScope): Promise<CalendarCourse[]> {
        if (scope.mode !== 'panel') {
            const site = this.requireSite(scope, scope.siteId);
            if (!site.wsAvailable('core_enrol_get_users_courses')) {
                return [];
            }
            const courses = await CoreCourses.getUserCourses(true, scope.siteId);

            this.requireSite(scope, scope.siteId);

            return [...new Map(courses
                .filter(course => positiveId(course.id) && course.visible !== 0 && course.id !== site.getSiteHomeId())
                .map(course => [course.id, {
                    id: course.id, name: this.plainText(course.fullname), siteId: scope.siteId,
                }])).values()];
        }

        const results = await Promise.allSettled(scope.sites.map(async target => {
            const site = this.requireSite(scope, target.siteId);
            if (!site.wsAvailable('core_enrol_get_users_courses')) {
                return [] as CalendarCourse[];
            }
            const courses = await CoreCourses.getUserCourses(true, target.siteId);
            this.requireSite(scope, target.siteId);

            return courses
                .filter(course => positiveId(course.id) && course.visible !== 0 && course.id !== site.getSiteHomeId())
                .map(course => ({
                    id: course.id,
                    key: `${target.siteId}:${course.id}`,
                    siteId: target.siteId,
                    environment: scope.sites.length > 1 ? target.label : undefined,
                    name: this.plainText(course.fullname),
                }));
        }));

        const deduped = new Map<string, CalendarCourse>();
        for (const result of results) {
            if (result.status !== 'fulfilled') {
                continue;
            }
            for (const course of result.value) {
                const key = course.key ?? `${course.siteId ?? ''}:${course.id}`;
                if (course.name && !deduped.has(key)) {
                    deduped.set(key, course);
                }
            }
        }

        return [...deduped.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    }

    async timeZone(scope: CalendarScope): Promise<string | undefined> {
        const target = scope.mode === 'panel' ? scope.sites[0] : scope;
        if (!target) {
            return;
        }
        const site = this.requireSite(scope, target.siteId);
        const fallback = calendarTimeZone(site.getStoredConfig('timezone'));
        if (!site.wsAvailable('core_user_get_users_by_field')) {
            return fallback;
        }
        const profile = await CoreUser.getProfile(target.userId, undefined, false, target.siteId).catch(() => undefined);
        this.requireSite(scope, target.siteId);

        return (profile && 'timezone' in profile ? calendarTimeZone(profile.timezone) : undefined) ?? fallback;
    }

    async canCreate(scope: CalendarScope, courseId: number | null, siteId?: string | null): Promise<boolean> {
        const targetId = scope.mode === 'panel'
            ? this.preferredPanelCreateSiteId(scope, siteId)
            : scope.siteId;
        if (!targetId) {
            return false;
        }
        const site = this.requireSite(scope, targetId);
        if (!site.wsAvailable(TYPES_WS) || !site.wsAvailable(CREATE_WS)) {
            return false;
        }
        const allowed = await AddonCalendarHelper.canEditEvents(courseId ?? undefined, targetId);

        return this.isActive(scope) && allowed;
    }

    async detail(scope: CalendarScope, event: CalendarEvent): Promise<CalendarEvent> {
        const targetSite = this.resolveSiteScope(scope, event.siteId);
        const site = this.requireSite(scope, targetSite.siteId);
        if (!site.wsAvailable(DETAIL_WS)) {
            return event;
        }
        // Com filter:false o serviço nativo não recorre à BD do site corrente se o WS falhar.
        const raw = await AddonCalendar.getEventById(event.id, { siteId: targetSite.siteId, filter: false });
        this.requireSite(scope, targetSite.siteId);
        const result = calendarEvent(raw, targetSite, event.courseId ?? null, this.plainText);
        if (result?.id !== event.id || result.courseId !== event.courseId) {
            throw new Error('Evento fora do contexto do calendário');
        }

        return {
            ...result,
            environment: result.environment ?? event.environment,
            description: result.description ?? event.description,
            activity: result.activity ?? event.activity,
        };
    }

    async prepareActivity(scope: CalendarScope, target: CalendarActivity): Promise<OpenCalendarActivity> {
        const targetSiteId = target.siteId ?? scope.siteId;
        this.requireSite(scope, targetSiteId);
        const module = await CoreCourse.getModule(target.moduleId, target.courseId, undefined, false, false, targetSiteId);
        this.requireSite(scope, targetSiteId);
        if (module.id !== target.moduleId || module.course !== target.courseId || module.modname !== target.moduleName
            || module.uservisible === false) {
            throw new Error('Atividade indisponível');
        }
        const { modname, section } = module;
        const handler = await CoreCourseModuleDelegate.getModuleDataFor(modname, module, target.courseId, section, false);
        if (!handler?.action) {
            throw new Error('Atividade indisponível');
        }
        this.requireSite(scope, targetSiteId);

        return () => {
            this.requireSite(scope, targetSiteId);

            return CoreCourseModuleDelegate.openActivityPage(modname, module, target.courseId, {
                siteId: targetSiteId, preferCurrentTab: true,
            });
        };
    }

    readonly plainText = (value?: string): string => typeof value === 'string'
        ? CoreText.cleanTags(value, { singleLine: true, trim: true })
        : '';

    private resolveSiteScope(scope: CalendarScope, siteId?: string | null): CalendarSiteScope {
        if (scope.mode === 'panel') {
            const match = (siteId ? scope.sites.find(site => site.siteId === siteId) : scope.sites[0]);
            if (!match) {
                throw new Error('Sessão do calendário encerrada');
            }

            return match;
        }

        return scope;
    }

    private requireSite(scope: CalendarScope, siteId: string): CoreSite {
        if (!this.isActive(scope)) {
            throw new Error('Sessão do calendário encerrada');
        }
        if (scope.mode === 'panel') {
            const current = CoreSites.getCurrentSite?.();
            const site = this.panelSites.get(siteId) ?? (current?.getId() === siteId ? current : undefined);
            if (!site || site.isLoggedOut()) {
                throw new Error('Sessão do calendário encerrada');
            }

            return site;
        }
        const site = CoreSites.getCurrentSite();
        if (!site || site.getId() !== siteId) {
            throw new Error('Sessão do calendário encerrada');
        }

        return site;
    }

    private collectDashboardEnvironments(dashboard?: NativePainelModel | null): Map<string, string> {
        const environments = new Map<string, string>();
        if (!dashboard?.groups) {
            return environments;
        }
        const allCourses = [
            ...(dashboard.groups.diarios ?? []),
            ...(dashboard.groups.coordenacoes ?? []),
            ...(dashboard.groups.autoinscricoes ?? []),
        ];
        for (const course of allCourses) {
            if (course.is_enrolled === false) {
                continue;
            }
            const url = normalizeSiteUrl(course.moodle_site_url);
            if (!url || environments.has(url)) {
                continue;
            }
            const label = (course.environmentLabel || course.environment || '').trim();
            environments.set(url, label && label !== 'AVA' ? label : environmentLabelFromUrl(url));
        }

        return environments;
    }

    private panelOwner(): string {
        try {
            const read = (key: string): string =>
                (sessionStorage.getItem(key) || localStorage.getItem(key) || '').trim().toLowerCase();
            const username = read('ifrn_username');

            return username && username === read('ifrn_painel_owner') ? username : '';
        } catch {
            return '';
        }
    }

}
