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

import { ChangeDetectionStrategy, Component, Input, OnDestroy, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import type { IonModal } from '@ionic/angular';
import type { Subscription } from 'rxjs';
import { CoreSharedModule } from '@/core/shared.module';
import { CoreNetwork } from '@services/network';
import { ModalController, Translate } from '@singletons';
import { getIfrnCurrentLanguage, translateIfrnUi } from '../services_mobile/ifrn-language';
import { IfrnCalendarDataService, type CalendarMonthLoadResult } from './calendar-data.service';
import {
    calendarCourseKey, calendarDayLabel, calendarEventKey, calendarEventKind, calendarListDays, calendarMonthLabel,
    calendarToday, sameCalendarMonth, shiftCalendarMonth,
    type CalendarActivity, type CalendarCourse, type CalendarDay, type CalendarEvent, type CalendarMonthView,
    type CalendarScope, type CalendarSelection,
} from './calendar-model';
import type { CalendarExit, CalendarModalResult } from './calendar-navigation.service';
import { CalendarPendingReads, CalendarReadTimeout, calendarAccessDenied, calendarRead } from './calendar-read';

const TIME_ZONE_WAIT = 2_500;
const CHECK_SESSION = 'ifrn.calendar.checkAccess';
const CHECK_PANEL_SESSION = 'ifrn.calendar.checkPanelSession';
const NO_CONNECTED_AVA = 'ifrn.calendar.noConnectedAva';

@Component({
    selector: 'ifrn-course-calendar',
    standalone: true,
    imports: [CoreSharedModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './course-calendar.component.html',
    styleUrls: ['./course-calendar.component.scss'],
})
export class IfrnCourseCalendarComponent implements OnInit, OnDestroy {

    @Input({ required: true }) modalId!: string;
    @Input({ required: true }) scope!: CalendarScope;
    @Input({ required: true }) journeySignal!: AbortSignal;
    @Input() courseName = '';
    @Input() initialSelection?: CalendarSelection;
    @Input() refreshOnEnter = false;

    readonly selection = signal<CalendarSelection>({ ...calendarToday(), courseId: null, siteId: null, view: 'month' });
    readonly locale = signal('pt-BR');
    readonly monthView = signal<CalendarMonthView | undefined>(undefined);
    readonly today = signal(calendarToday());
    readonly courses = signal<CalendarCourse[]>([]);
    readonly initialized = signal(false);
    readonly loading = signal(true);
    readonly error = signal('');
    readonly partialNotice = signal('');
    readonly canCreate = signal(false);
    readonly detail = signal<CalendarEvent | undefined>(undefined);
    readonly detailLoading = signal(false);
    readonly detailNotice = signal('');
    readonly actionPending = signal(false);
    readonly isOnline = CoreNetwork.onlineSignal;

    readonly monthLabel = computed(() => calendarMonthLabel(this.selection(), this.locale()));
    readonly dayLabel = computed(() => calendarDayLabel(this.selection(), this.locale()));
    readonly selectedCourseKey = computed(() => {
        const { courseId, siteId } = this.selection();
        if (courseId === null) {
            return '';
        }

        return siteId ? `${siteId}:${courseId}` : String(courseId);
    });

    readonly selectedCourseName = computed(() => {
        if (!this.isPanelMode) {
            return this.courseName || this.courses()[0]?.name || this.translate('ifrn.calendar.currentCourse');
        }
        const { courseId, siteId } = this.selection();
        if (courseId === null) {
            return this.translate('ifrn.calendar.allCourses');
        }
        const matched = this.courses().find(course =>
            course.id === courseId && (!siteId || !course.siteId || course.siteId === siteId));

        return matched?.name || this.translate('ifrn.calendar.selectedCourse');
    });

    readonly displayedDays = computed(() => {
        const days = this.monthView()?.days ?? [];

        return this.selection().view === 'list' ? calendarListDays(days) : days.filter(day => day.day === this.selection().day);
    });

    readonly hasMonthEvents = computed(() => this.monthView()?.days.some(day => day.events.length > 0) ?? false);
    readonly eventTrackKey = calendarEventKey;
    readonly courseOptionValue = calendarCourseKey;

    private readonly data = inject(IfrnCalendarDataService);
    private readonly detailModal = viewChild<IonModal>('detailModal');
    private readonly life = new AbortController();
    private readonly pendingMonths = new CalendarPendingReads<CalendarMonthLoadResult>();
    private timeZone?: string;
    private languageSubscription?: Subscription;
    private monthRevision = 0;
    private detailRevision = 0;
    private permissionRevision = 0;
    private accessDenied = false;
    private readonly sessionEnded = (): void => { void this.close(); };

    get isPanelMode(): boolean {
        return this.scope?.mode === 'panel';
    }

    private get uiLanguage(): 'pt-br' | 'en' {
        // O Painel permanece em português; a preferência bilíngue vale dentro dos cursos.
        return !this.isPanelMode && getIfrnCurrentLanguage() === 'en' ? 'en' : 'pt-br';
    }

    get hasConnectedSites(): boolean {
        return this.scope?.mode !== 'panel' || this.scope.sites.length > 0;
    }

    get showEnvironmentLabel(): boolean {
        return this.scope?.mode === 'panel' && this.scope.sites.length > 1;
    }

    get missingEnvironmentsNotice(): string {
        if (this.scope?.mode !== 'panel' || !this.scope.missingEnvironments.length || !this.scope.sites.length) {
            return '';
        }

        return this.translate('ifrn.calendar.missingEnvironments', { environments: this.scope.missingEnvironments.join(', ') });
    }

    isDirectActivity(activity?: CalendarActivity): boolean {
        if (!activity) {
            return false;
        }
        if (!this.isPanelMode) {
            return true;
        }

        return typeof this.data.isCurrentMoodleSite === 'function'
            && this.data.isCurrentMoodleSite(activity.siteId);
    }

    ngOnInit(): void {
        this.locale.set(this.uiLanguage === 'en' ? 'en-US' : 'pt-BR');
        this.languageSubscription = Translate.onLangChange.subscribe(() => {
            if (!this.isPanelMode) {
                this.locale.set(this.uiLanguage === 'en' ? 'en-US' : 'pt-BR');
            }
            if (!this.isPanelMode && this.initialized()) {
                void this.loadMonth(true);
            }
        });
        if (!this.active()) {
            void this.close();

            return;
        }
        this.journeySignal.addEventListener('abort', this.sessionEnded, { once: true });
        void this.initialize();
    }

    ngOnDestroy(): void {
        this.languageSubscription?.unsubscribe();
        this.journeySignal?.removeEventListener('abort', this.sessionEnded);
        this.life.abort();
    }

    async close(): Promise<void> {
        this.life.abort();
        this.monthView.set(undefined);
        this.courses.set([]);
        this.canCreate.set(false);
        this.partialNotice.set('');
        this.closeDetail();
        this.loading.set(false);
        await this.detailModal()?.dismiss().catch(() => false);
        await ModalController.dismiss(undefined, undefined, this.modalId).catch(() => false);
    }

    moveMonth(step: -1 | 1): void {
        if (!this.initialized() || !this.hasConnectedSites || !this.active()) {
            return;
        }
        const month = shiftCalendarMonth(this.selection(), step);
        const today = this.today();
        this.selection.update(selection => ({ ...selection, ...month, day: sameCalendarMonth(month, today) ? today.day : 1 }));
        void this.loadMonth();
    }

    selectDay(day: number): void {
        if (this.monthView()?.days.some(date => date.day === day) && this.active()) {
            this.selection.update(selection => ({ ...selection, day }));
        }
    }

    chooseCourse(value: string): void {
        if (!this.isPanelMode || !this.initialized() || !this.hasConnectedSites || !this.active()) {
            return;
        }
        if (value === '') {
            if (this.selection().courseId === null && !this.selection().siteId) {
                return;
            }
            this.selection.update(selection => ({ ...selection, courseId: null, siteId: null }));
            void this.loadMonth();
            void this.loadPermission();

            return;
        }
        const matched = this.courses().find(course =>
            calendarCourseKey(course) === value || (!value.includes(':') && String(course.id) === value));
        if (!matched) {
            return;
        }
        const nextSiteId = matched.siteId ?? null;
        if (this.selection().courseId === matched.id && (this.selection().siteId ?? null) === nextSiteId) {
            return;
        }
        this.selection.update(selection => ({ ...selection, courseId: matched.id, siteId: nextSiteId }));
        void this.loadMonth();
        void this.loadPermission();
    }

    chooseView(view: CalendarSelection['view']): void {
        this.selection.update(selection => ({ ...selection, view }));
    }

    dayDescription(day: CalendarDay): string {
        const count = day.events.length;
        const date = calendarDayLabel({ ...this.selection(), day: day.day }, this.locale());

        const key = count === 1 ? 'ifrn.calendar.eventCount' : 'ifrn.calendar.eventsCount';

        return this.translate(key, { date, count });
    }

    dateLabel(day: number): string {
        return calendarDayLabel({ ...this.selection(), day }, this.locale());
    }

    eventKind(event: CalendarEvent): { label: string; icon: string } {
        const kind = calendarEventKind(event);
        const key = event.activity ? 'ifrn.calendar.eventActivity' : ({
            course: 'ifrn.calendar.eventCourse',
            group: 'ifrn.calendar.eventGroup',
            user: 'ifrn.calendar.eventUser',
            site: 'ifrn.calendar.eventSite',
            category: 'ifrn.calendar.eventCategory',
        }[event.type || ''] || 'ifrn.calendar.eventDefault');

        return { ...kind, label: this.translate(key) };
    }

    translate(key: string, params?: Record<string, string | number>): string {
        return translateIfrnUi(key, this.uiLanguage, params);
    }

    async loadMonth(refresh = false): Promise<void> {
        const revision = ++this.monthRevision;
        if (!this.active() || (this.accessDenied && !this.isOnline())) {
            this.denyAccess();

            return;
        }
        if (!this.hasConnectedSites) {
            this.monthView.set(undefined);
            this.loading.set(false);
            this.error.set(this.translate(NO_CONNECTED_AVA));

            return;
        }
        const selection = this.selection();
        const effectiveCourseId = this.scope.mode === 'panel' ? selection.courseId : this.scope.courseId;
        const effectiveSiteId = this.scope.mode === 'panel' ? (selection.siteId ?? null) : this.scope.siteId;
        const fromServer = refresh || this.accessDenied;
        const key = JSON.stringify([selection.year, selection.month, effectiveSiteId, effectiveCourseId, fromServer]);
        this.monthView.set(undefined);
        this.error.set('');
        this.partialNotice.set('');
        this.loading.set(true);
        try {
            const today = this.today();
            const load = () => this.data.loadMonthView(
                this.scope,
                selection,
                today,
                effectiveCourseId,
                fromServer,
                effectiveSiteId,
            );
            const result = await this.pendingMonths.get(key, () => calendarRead(load, this.life.signal));
            if (revision === this.monthRevision && this.active()) {
                this.monthView.set(result.view);
                this.partialNotice.set(result.partialFailure
                    ? this.translate('ifrn.calendar.partial')
                    : '');
                if (this.accessDenied) {
                    this.accessDenied = false;
                    void this.loadPermission();
                }
            }
        } catch (error) {
            if (revision === this.monthRevision && this.active()) {
                if (calendarAccessDenied(error)) {
                    this.denyAccess();
                } else {
                    this.error.set(error instanceof CalendarReadTimeout
                        ? this.translate('ifrn.calendar.loadTimeout')
                        : this.translate('ifrn.calendar.loadError'));
                }
            }
        } finally {
            if (revision === this.monthRevision && !this.life.signal.aborted) {
                this.loading.set(false);
                if (!this.active()) {
                    this.denyAccess();
                }
            }
        }
    }

    async refresh(refresher?: HTMLIonRefresherElement): Promise<void> {
        try {
            await this.loadMonth(this.isOnline());
        } finally {
            await refresher?.complete();
        }
    }

    async openEvent(event: CalendarEvent, day: number): Promise<void> {
        const match = this.monthView()?.days.find(date => date.day === day)?.events.includes(event);
        if (!match || !this.active() || this.detail()) {
            return;
        }
        const revision = ++this.detailRevision;
        this.selectDay(day);
        this.detail.set(event);
        this.detailNotice.set('');
        this.detailLoading.set(true);
        try {
            const detail = await calendarRead(() => this.data.detail(this.scope, event), this.life.signal);
            if (revision === this.detailRevision && this.active()) {
                this.detail.set(detail);
            }
        } catch (error) {
            if (revision === this.detailRevision && this.active()) {
                if (calendarAccessDenied(error)) {
                    this.denyAccess();
                } else {
                    this.detailNotice.set(this.translate('ifrn.calendar.eventSnapshot'));
                }
            }
        } finally {
            if (revision === this.detailRevision && !this.life.signal.aborted) {
                this.detailLoading.set(false);
            }
        }
    }

    closeDetail(): void {
        ++this.detailRevision;
        this.detail.set(undefined);
        this.detailLoading.set(false);
        this.detailNotice.set('');
    }

    async newEvent(): Promise<void> {
        if (!this.canCreate() || !this.isOnline() || !this.active() || this.actionPending()) {
            return;
        }
        const selection = this.selection();
        const timestamp = this.monthView()?.days.find(day => day.day === selection.day)?.newEventAt;
        const siteId = this.scope.mode === 'panel'
            ? this.data.preferredPanelCreateSiteId(this.scope, selection.siteId)
            : this.scope.siteId;
        await this.leave({ type: 'create', selection, timestamp, siteId });
    }

    async openActivity(): Promise<void> {
        const currentDetail = this.detail();
        const activity = currentDetail?.activity;
        if (!activity || this.detailLoading() || !this.active() || this.actionPending()) {
            return;
        }
        this.actionPending.set(true);
        const revision = this.detailRevision;
        const selection = this.selection();
        try {
            if (this.scope.mode === 'panel' && !this.isDirectActivity(activity)) {
                const modal = this.detailModal();
                if (modal && !await modal.dismiss()) {
                    return;
                }
                if (this.active()) {
                    await this.leave({
                        type: 'course',
                        courseId: activity.courseId,
                        courseName: currentDetail?.courseName,
                        siteUrl: activity.siteUrl || currentDetail?.siteUrl,
                        selection,
                    });
                }

                return;
            }
            const open = await calendarRead(() => this.data.prepareActivity(this.scope, activity), this.life.signal);
            if (revision === this.detailRevision && this.active()) {
                const modal = this.detailModal();
                if (modal && !await modal.dismiss()) {
                    return;
                }
                if (this.active()) {
                    await this.leave({
                        type: 'activity',
                        moduleName: activity.moduleName,
                        siteId: activity.siteId,
                        open,
                        selection,
                    });
                }
            }
        } catch (error) {
            if (revision === this.detailRevision && this.active()) {
                if (calendarAccessDenied(error)) {
                    this.denyAccess();
                } else {
                    this.detailNotice.set(this.translate('ifrn.calendar.unavailableActivity'));
                }
            }
        } finally {
            if (!this.life.signal.aborted) {
                this.actionPending.set(false);
            }
        }
    }

    private async initialize(): Promise<void> {
        if (this.scope.mode === 'panel') {
            if (!this.scope.sites.length) {
                const today = calendarToday();
                this.today.set(today);
                this.selection.set({ ...today, courseId: null, siteId: null, view: this.initialSelection?.view ?? 'month' });
                this.initialized.set(true);
                this.loading.set(false);
                this.error.set(this.translate(NO_CONNECTED_AVA));

                return;
            }
            const options = this.loadCourses();
            this.timeZone = await calendarRead(() => this.data.timeZone(this.scope), this.life.signal, TIME_ZONE_WAIT)
                .catch(() => undefined);
            const preserved = this.initialSelection;
            if (preserved?.courseId) {
                await options;
            }
            if (!this.active()) {
                this.denyAccess();

                return;
            }
            const today = calendarToday(new Date(), this.timeZone);
            this.today.set(today);
            const matchedCourse = preserved?.courseId
                ? this.courses().find(course =>
                    course.id === preserved.courseId && (!preserved.siteId || !course.siteId || course.siteId === preserved.siteId))
                : undefined;
            this.selection.set({
                ...(preserved ?? today),
                view: preserved?.view ?? 'month',
                courseId: matchedCourse ? matchedCourse.id : null,
                siteId: matchedCourse ? (matchedCourse.siteId ?? null) : null,
            });
            this.initialized.set(true);
            void this.loadMonth(this.refreshOnEnter && this.isOnline());
            void this.loadPermission();

            return;
        }

        this.courses.set([{ id: this.scope.courseId,
            name: this.courseName || this.translate('ifrn.calendar.currentCourse'), siteId: this.scope.siteId }]);
        this.timeZone = await calendarRead(() => this.data.timeZone(this.scope), this.life.signal, TIME_ZONE_WAIT)
            .catch(() => undefined);
        const preserved = this.initialSelection;
        if (!this.active()) {
            this.denyAccess();

            return;
        }
        const today = calendarToday(new Date(), this.timeZone);
        this.today.set(today);
        this.selection.set({
            ...(preserved ?? today),
            view: preserved?.view ?? 'month',
            courseId: this.scope.courseId,
            siteId: this.scope.siteId,
        });
        this.initialized.set(true);
        void this.loadMonth(this.refreshOnEnter && this.isOnline());
        void this.loadPermission();
    }

    private async loadCourses(): Promise<void> {
        const choices = await calendarRead(() => this.data.courses(this.scope), this.life.signal).catch((): CalendarCourse[] => []);
        if (this.active()) {
            this.courses.set(choices);
        }
    }

    private async loadPermission(): Promise<void> {
        const revision = ++this.permissionRevision;
        if (!this.hasConnectedSites) {
            this.canCreate.set(false);

            return;
        }
        const { courseId, siteId } = this.selection();
        const effectiveCourseId = this.scope.mode === 'panel' ? courseId : this.scope.courseId;
        this.canCreate.set(false);
        const allowed = await calendarRead(() => this.data.canCreate(this.scope, effectiveCourseId, siteId), this.life.signal)
            .catch(() => false);
        if (revision === this.permissionRevision && this.active() && !this.accessDenied) {
            this.canCreate.set(allowed);
        }
    }

    private denyAccess(): void {
        if (this.life.signal.aborted) {
            return;
        }
        this.accessDenied = true;
        ++this.monthRevision;
        ++this.permissionRevision;
        this.closeDetail();
        this.monthView.set(undefined);
        this.canCreate.set(false);
        this.loading.set(false);
        this.error.set(this.translate(this.isPanelMode ? CHECK_PANEL_SESSION : CHECK_SESSION));
    }

    private active(): boolean {
        return !this.life.signal.aborted && !this.journeySignal.aborted && this.data.isActive(this.scope);
    }

    private async leave(exit: CalendarExit): Promise<void> {
        this.actionPending.set(true);
        const result: CalendarModalResult = { modalId: this.modalId, exit };
        const dismissed = await ModalController.dismiss(result, undefined, this.modalId).catch(() => false);
        if (dismissed) {
            this.life.abort();
        } else if (this.active()) {
            this.actionPending.set(false);
            this.error.set(this.translate('ifrn.calendar.openOptionError'));
        }
    }

}
