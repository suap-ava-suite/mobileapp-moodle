const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const {
    patchNotificationSettingsTemplateSource,
    patchNotificationSettingsSource,
} = require('../patch-moodle-ifrn.js');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const SETTINGS_HTML_PATH = path.join(ROOT, 'src/addons/notifications/pages/settings/settings.html');
const SETTINGS_TS_PATH = path.join(ROOT, 'src/addons/notifications/pages/settings/settings.ts');

function loadNotificationSettingsPage({ setPreferencesOnline } = {}) {
    const source = fs.readFileSync(SETTINGS_TS_PATH, 'utf8');
    const output = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            experimentalDecorators: true,
        },
    }).outputText;

    const alerts = [];
    let dismissedCount = 0;
    const modal = { dismiss: () => { dismissedCount++; } };
    const module = { exports: {} };

    vm.runInNewContext(output, {
        module,
        exports: module.exports,
        window: { setTimeout: () => 1 },
        clearTimeout: () => {},
        require: id => {
            if (id === '@angular/core') {
                return {
                    Component: () => target => target,
                    signal: initial => {
                        let value = initial;
                        const fn = () => value;
                        fn.set = next => { value = next; };

                        return fn;
                    },
                };
            }
            if (id === '@services/config') return { CoreConfig: { get: async () => true, set: async () => {} } };
            if (id === '@services/local-notifications') {
                return { CoreLocalNotifications: { canDisableSound: () => false, rescheduleAll: () => {} } };
            }
            if (id === '@services/sites') {
                return {
                    CoreSites: {
                        getRequiredCurrentSite: () => ({ isVersionGreaterEqualThan: () => true }),
                        getCurrentSiteId: () => 'site-1',
                    },
                };
            }
            if (id === '@static/promise-utils') return { CorePromiseUtils: { ignoreErrors: p => p.catch(() => undefined) } };
            if (id === '@features/user/services/user-preferences') {
                return {
                    CoreUserPreferences: {
                        setPreferenceOnline: async () => {},
                        setPreferencesOnline: setPreferencesOnline ?? (async () => {}),
                    },
                };
            }
            if (id === '@addons/messageoutput/services/messageoutput-delegate') {
                return {
                    AddonMessageOutputDelegate: {
                        getDisplayData: processor => processor.name === 'airnotifier'
                            ? { label: 'Configurar dispositivos', page: 'messageoutput-airnotifier', priority: 1 }
                            : undefined,
                    },
                };
            }
            if (id === '@/core/constants') return { CoreConfigSettingKey: { NOTIFICATION_SOUND: 'sound' } };
            if (id === '@classes/errors/error') return { CoreError: Error };
            if (id === '@static/events') return { CoreEvents: { trigger: () => {}, NOTIFICATION_SOUND_CHANGED: 'sound' } };
            if (id === '../../services/notifications') {
                return {
                    AddonNotifications: {
                        getNotificationPreferences: async () => ({}),
                        invalidateNotificationPreferences: async () => {},
                    },
                };
            }
            if (id === '@addons/notifications/services/notifications-helper') {
                return {
                    AddonNotificationsHelper: {
                        getProcessorComponents: (processorName, components) => components
                            .map(c => ({
                                ...c,
                                notifications: c.notifications.filter(n => !!n.processorsByName?.[processorName]),
                            }))
                            .filter(c => c.notifications.length > 0),
                    },
                };
            }
            if (id === '@services/navigator') return { CoreNavigator: { navigateToSitePath: () => {} } };
            if (id === '@static/time') return { CoreTime: { once: fn => fn } };
            if (id === '@services/analytics') return { CoreAnalytics: { logEvent: () => {} }, CoreAnalyticsEventType: {} };
            if (id === '@singletons') return { Translate: { instant: k => k } };
            if (id === '@services/error-helper') return { CoreErrorHelper: { getErrorMessageFromError: e => String(e) } };
            if (id === '@services/overlays/loadings') return { CoreLoadings: { show: async () => modal } };
            if (id === '@services/overlays/alerts') return { CoreAlerts: { showError: err => alerts.push(err) } };
            if (id === '@/core/shared.module') return { CoreSharedModule: {} };
            throw new Error(`Unexpected import: ${id}`);
        },
    }, { filename: SETTINGS_TS_PATH });

    return {
        PageClass: module.exports.default,
        alerts,
        get dismissedCount() { return dismissedCount; },
    };
}

test('settings.html uses ngModelChange for processor selector and changeProcessor handles string and CustomEvent', () => {
    const html = fs.readFileSync(SETTINGS_HTML_PATH, 'utf8');
    assert.match(html, /<ion-select \[\(ngModel\)]="currentProcessorName" \(ngModelChange\)="changeProcessor\(\$event\)"/);
    assert.doesNotMatch(html, /\(ionChange\)="changeProcessor\(\$event\)"/);

    const { PageClass } = loadNotificationSettingsPage();
    const page = new PageClass();
    page.preferences = {
        enableall: true,
        processors: [
            { name: 'airnotifier', displayname: 'Mobile', hassettings: true, supported: true },
            { name: 'email', displayname: 'E-mail', hassettings: false, supported: false },
        ],
        components: [
            {
                displayname: 'Fórum',
                notifications: [
                    { displayname: 'Postagens', processorsByName: { airnotifier: { enabled: true } } },
                    { displayname: 'Resumo', processorsByName: { email: { enabled: true } } },
                ],
            },
        ],
    };

    page.changeProcessor('airnotifier');
    assert.equal(page.currentProcessorName, 'airnotifier');
    assert.equal(page.components[0].notifications.length, 1);
    assert.equal(page.components[0].notifications[0].displayname, 'Postagens');
    assert.equal(page.processorHandlers.length, 1);

    page.changeProcessor({ detail: { value: 'email' } });
    assert.equal(page.currentProcessorName, 'email');
    assert.equal(page.components[0].notifications.length, 1);
    assert.equal(page.components[0].notifications[0].displayname, 'Resumo');
    assert.equal(page.processorHandlers.length, 0);
});

test('enableAll awaits setPreferencesOnline, reverts toggle and shows alert on server/offline failure', async () => {
    const serverError = new Error('Offline');
    let settled = false;
    const harness = loadNotificationSettingsPage({
        setPreferencesOnline: async () => {
            await new Promise(resolve => setImmediate(resolve));
            settled = true;
            throw serverError;
        },
    });
    const page = new harness.PageClass();
    page.preferences = { enableall: false, processors: [], components: [] };

    await page.enableAll(false);

    assert.equal(settled, true);
    assert.equal(harness.dismissedCount, 1);
    assert.equal(harness.alerts.length, 1);
    assert.equal(harness.alerts[0], serverError);
    assert.equal(page.preferences.enableall, true);
});

test('patchNotificationSettings transforms upstream LF/CRLF sources and is idempotent', () => {
    const upstreamHtml = [
        '<ion-item>',
        '    <ion-select [(ngModel)]="currentProcessorName" (ionChange)="changeProcessor($event)" interface="popover">',
        '    </ion-select>',
        '</ion-item>',
    ].join('\r\n');
    const patchedHtmlOnce = patchNotificationSettingsTemplateSource(upstreamHtml);
    assert.ok(patchedHtmlOnce.includes('(ngModelChange)="changeProcessor($event)"'));
    assert.ok(patchedHtmlOnce.includes('\r\n'));
    assert.equal(patchNotificationSettingsTemplateSource(patchedHtmlOnce), patchedHtmlOnce);

    const upstreamTs = [
        '    /**',
        '     * The selected processor was changed.',
        '     *',
        '     * @param name Name of the selected processor.',
        '     */',
        '    changeProcessor(name: string): void {',
        '        const processor = this.preferences?.processors.find((processor) => processor.name == name);',
        '    }',
        '    async enableAll(enable?: boolean): Promise<void> {',
        '        try {',
        '            CoreUserPreferences.setPreferencesOnline([], !enable);',
        '        } catch {}',
        '    }',
    ].join('\r\n');
    const patchedTsOnce = patchNotificationSettingsSource(upstreamTs);
    assert.ok(patchedTsOnce.includes('changeProcessor(nameOrEvent: string | CustomEvent<{ value?: string }>): void {'));
    assert.ok(patchedTsOnce.includes('await CoreUserPreferences.setPreferencesOnline([], !enable);'));
    assert.ok(patchedTsOnce.includes('\r\n'));
    assert.equal(patchNotificationSettingsSource(patchedTsOnce), patchedTsOnce);
});
