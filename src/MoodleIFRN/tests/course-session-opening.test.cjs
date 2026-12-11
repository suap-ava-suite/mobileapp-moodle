const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const test = require('node:test');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const desktopFixtures = new Map();

test.after(() => {
    for (const [folder, closeHandles] of desktopFixtures) {
        closeHandles.forEach(close => close());
        assert.equal(path.dirname(fs.realpathSync(folder)), fs.realpathSync(os.tmpdir()));
        assert.match(path.basename(folder), /^ifrn-p04-sqlite-/);
        fs.rmSync(folder, { recursive: true });
    }
});

function loadCommonJS(file, globals = {}) {
    const exports = {};
    const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    vm.runInNewContext(output, { exports, ...globals });

    return exports;
}
const ssoModule = { exports: {} };
const queueModule = { exports: {} };
const loadErrorModule = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/MoodleIFRN/navigation/native-course-login-queue.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: queueModule.exports });
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/MoodleIFRN/services_mobile/inappbrowser-load-error.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: loadErrorModule.exports, URL });
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/MoodleIFRN/services_mobile/course-sso-browser.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, {
    exports: ssoModule.exports,
    require: id => (id === './inappbrowser-load-error' ? loadErrorModule.exports : {}),
    URL,
    setTimeout,
    clearTimeout,
});

class FakeCourseOpeningAttempt {
    cancel() {}
}

function loadService(overrides = {}) {
    const file = 'src/MoodleIFRN/services_mobile/moodle-site.service.ts';
    const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const injectable = () => target => target;
    const subscriptions = new Map();
    let browserOptions;
    let browserUrl;
    let browserClosed = false;
    let browserShown = false;
    let browserHidden = false;
    let callbackUrl;
    let callbackArgumentCount;
    let browserScriptResult = false;
    let externalFallbackCalls = 0;
    let lastTriggeredEvent;
    const panelAva = overrides.panelAva || {
        acquireCourseSsoBrowserLease: async () => () => {},
    };
    const session = new Map([
        ['ifrn_moodle_oauth_pending', '1'],
        ['ifrn_username', 'synthetic-owner'],
        ['ifrn_painel_owner', 'synthetic-owner'],
        ['ifrn_moodle_session_epoch', 'synthetic-epoch'],
    ]);
    if (overrides.coreSites?.writeSessionAuthority) {
        session.set('ifrn_experiment_p04', '1');
    }
    let coreGeneration = 0;
    let activeCoreAttempt;
    const defaultCoreSites = {
        isLoggedIn: () => true,
        getCurrentSite: () => ({ getId: () => 'synthetic-site', getURL: () => 'https://academico.ava.ifrn.edu.br',
            getInfo: () => ({ username: 'synthetic-owner' }), isLoggedOut: () => false }),
        beginSessionAttempt: async (owner, epoch, isOwnerCurrent, validateIdentity) => {
            const attempt = { attemptId: `test-${++coreGeneration}`, generation: coreGeneration, owner, epoch,
                state: 'pending', isOwnerCurrent, validateIdentity };
            activeCoreAttempt = attempt;
            return attempt;
        },
        cancelSessionAttempt: attempt => {
            if (attempt.state === 'committed' || attempt.state === 'unknown') return;
            attempt.state = 'cancelled';
            if (activeCoreAttempt === attempt) activeCoreAttempt = undefined;
        },
        isSessionAttemptCurrent: attempt => activeCoreAttempt === attempt && attempt.generation === coreGeneration
            && attempt.state !== 'cancelled' && attempt.state !== 'unknown' && attempt.isOwnerCurrent(),
    };
    const coreSites = overrides.coreSites || defaultCoreSites;
    const browser = {
        close: () => browserClosed = true,
        show: () => browserShown = true,
        hide: () => browserHidden = true,
        _loadAfterBeforeload() {},
        executeScript: async () => browserScriptResult,
        on: event => ({ subscribe: callback => {
            subscriptions.set(event, callback);
            return { unsubscribe() {} };
        } }),
    };
    const mocks = {
        '../mobilemoodle/core_mobile/course-session-flags': {COURSE_SESSION_EPOCH_KEY:'ifrn_moodle_session_epoch'},
        './course-sso-browser': ssoModule.exports,
        '@singletons': { InAppBrowser: { create: (url, target, options) => {
            assert.equal(target, '_blank'); browserUrl = url; browserOptions = options; return browser;
        } } },
        '@angular/core': { Injectable: injectable, inject: () => ({}) },
        '@angular/router': { NavigationEnd: class {}, NavigationError: class {}, Router: class {} },
        '../navigation/course-opening-attempt': { CourseOpeningAttempt: FakeCourseOpeningAttempt },
        '../navigation/native-course-login-queue': queueModule.exports,
        '@/MoodleIFRN/navigation/handoff-loading': {
            hideHandoffLoading() {},
            showHandoffLoading() {},
            shouldShowCourseHandoffOnBoot: () => false,
        },
        '@features/login/services/login-helper': { CoreLoginHelper: {
            prepareForSSOLogin: async (...args) => {
                assert.equal(args[0], 'https://academico.ava.ifrn.edu.br');
                assert.equal(args[4], undefined);
                await overrides.prepare?.();
                return 'https://academico.ava.ifrn.edu.br/admin/tool/mobile/launch.php';
            },
            openBrowserForOAuthLogin: async () => { externalFallbackCalls++; return true; },
        } },
        '@services/config': { CoreConfig: { delete: overrides.deleteConfig || (async () => {}), get: async () => { throw new Error('No records found'); } } },
        '@static/url': { CoreUrl: { sameDomainAndPath: (a, b) => {
            const left = new URL(a); const right = new URL(b);
            return left.origin === right.origin && left.pathname.replace(/\/$/, '') === right.pathname.replace(/\/$/, '');
        } } },
        '@services/sites': { CoreSites: coreSites },
        './ifrn-session-sso-callback': {
            handleIfrnSessionSSOCallback: async (...args) => {
                const [url, attempt] = args;
                callbackArgumentCount = args.length;
                callbackUrl = url;
                if (overrides.coreHandler) return overrides.coreHandler(url, attempt);
                await overrides.acceptToken?.(url, attempt);
                if (attempt && !coreSites.isSessionAttemptCurrent(attempt)) {
                    throw new Error('Synthetic session attempt was superseded.');
                }
                if (attempt) attempt.state = 'committed';
            },
        },
        '@services/urlschemes': { CoreCustomURLSchemes: {
            isCustomURLToken: url => url.startsWith('moodlemobile://token='),
            handleCustomURL: async (...args) => {
                const [url, attempt] = args;
                callbackArgumentCount = args.length;
                callbackUrl = url;
                if (overrides.coreHandler) return overrides.coreHandler(url, attempt);
                await overrides.acceptToken?.(url, attempt);
                if (attempt && !coreSites.isSessionAttemptCurrent(attempt)) {
                    throw new Error('Synthetic session attempt was superseded.');
                }
                if (attempt) attempt.state = 'committed';
            },
            isCustomURL: () => true,
        } },
        '@static/opener': { CoreOpener: { openInApp: (url, options) => {
            browserUrl = url;
            browserOptions = options;
            return browser;
        } } },
        '@static/events': { CoreEvents: { trigger: (event, data) => lastTriggeredEvent = { event, data } } },
    };
    const context = { exports: {}, require: id => mocks[id] || {}, console, URL, setTimeout, clearTimeout,
        crypto: require('node:crypto').webcrypto,
        document: { documentElement: { classList: { add() {}, remove() {} } } },
        sessionStorage: {
            getItem: key => session.get(key) || null,
            setItem: (key, value) => session.set(key, value),
            removeItem: key => session.delete(key),
        },
        window: { handleOpenURL: url => callbackUrl = url } };
    vm.runInNewContext(output, context);
    context.exports.MoodleSiteService.prototype.getExpectedIdentityCandidates = () => [{
        key: 'perfil.matricula',
        value: session.get('ifrn_painel_owner') || session.get('ifrn_username') || '',
    }];
    context.exports.MoodleSiteService.prototype.painelAva = panelAva;
    // Object.create bypasses field initializers; supply the actual production coordinator.
    context.exports.MoodleSiteService.prototype.nativeCourseLoginQueue = new queueModule.exports.NativeCourseLoginQueue();

    return {
        MoodleSiteService: context.exports.MoodleSiteService,
        state: () => ({ subscriptions, browserOptions, browserUrl, browserClosed, browserShown, browserHidden,
            callbackUrl, callbackArgumentCount, session, externalFallbackCalls, lastTriggeredEvent,
            panelAva,
            setBrowserScriptResult: value => browserScriptResult = value,
            markExternalFallbackCall: () => externalFallbackCalls++ }),
    };
}

test('course callback retains cancellation while native validation is pending', async () => {
    const validation=deferred();
    const {MoodleSiteService,state}=loadService({acceptToken:()=>validation.promise});
    const service=Object.create(MoodleSiteService.prototype);
    service.courseOAuthBrowserSubscriptions=[];
    const pending=service.openCourseOAuthInApp({siteUrl:'https://academico.ava.ifrn.edu.br',config:{}});
    const outcome=pending.then(()=> 'resolved',e=>e.message);
    await new Promise(r=>setImmediate(r));
    state().subscriptions.get('beforeload')({url:'moodlemobile://token=synthetic-a'});
    await new Promise(r=>setImmediate(r));
    const canCancel=typeof service.cancelSilentCourseSso==='function';
    service.cancelCourseOAuthBrowser();
    validation.resolve();
    const result=await outcome;
    assert.equal(canCancel,true,'Cancellation handle must survive receipt of the callback');
    assert.match(result,/cancelada/);
    assert.equal(service.oauthCallbackReceived,false);
});

test('late failure from attempt A cannot delete launch state or browser of attempt B', async () => {
    let reject;
    const validation=new Promise((_ok,no)=>reject=no);
    const {MoodleSiteService,state}=loadService({acceptToken:()=>validation});
    const service=Object.create(MoodleSiteService.prototype);
    service.courseOAuthBrowserSubscriptions=[];
    const pending=service.openCourseOAuthInApp({siteUrl:'https://academico.ava.ifrn.edu.br',config:{}});
    const outcome=pending.catch(e=>e.message);
    await new Promise(r=>setImmediate(r));
    state().subscriptions.get('beforeload')({url:'moodlemobile://token=synthetic-a'});
    await new Promise(r=>setImmediate(r));
    service.cancelCourseOAuthBrowser();
    await new Promise(r=>setImmediate(r));
    const newerBrowser={close:()=>assert.fail('New browser must remain open')};
    service.courseOAuthBrowser=newerBrowser;
    state().session.set('ifrn_moodle_oauth_pending','1');
    service.oauthCallbackReceived=false;
    reject(new Error('synthetic late failure'));
    await outcome;
    assert.equal(service.courseOAuthBrowser,newerBrowser);
    assert.equal(state().session.get('ifrn_moodle_oauth_pending'),'1');
    assert.equal(service.oauthCallbackReceived,false);
});

test('cancel during launch preparation prevents opening the browser or accepting any callback', async () => {
    const preparation=deferred();
    const {MoodleSiteService,state}=loadService({prepare:()=>preparation.promise});
    const service=Object.create(MoodleSiteService.prototype);
    service.courseOAuthBrowserSubscriptions=[];
    const pending=service.openCourseOAuthInApp({siteUrl:'https://academico.ava.ifrn.edu.br',config:{}});
    const outcome=pending.catch(e=>e.message);
    await new Promise(r=>setImmediate(r));
    service.cancelCourseOAuthBrowser();preparation.resolve();
    assert.match(await outcome,/cancelada/);
    assert.equal(state().browserUrl,undefined);assert.equal(state().callbackUrl,undefined);
});

test('a stale OAuth callback cannot reach the native handler after another account starts', async () => {
    const forwarded = [];
    let nativeOwner = 'synthetic-account-a';
    const siteUrl = 'https://academico.ava.ifrn.edu.br';
    const { MoodleSiteService, state } = loadService({
        coreSites: {
            isLoggedIn: () => true,
            getCurrentSite: () => ({
                getURL: () => siteUrl,
                getInfo: () => ({ username: nativeOwner }),
                isLoggedOut: () => false,
            }),
        },
        async coreHandler(url) {
            forwarded.push(url);
            nativeOwner = 'synthetic-account-b';
        },
    });
    const service = Object.create(MoodleSiteService.prototype);
    service.courseOAuthBrowserSubscriptions = [];
    const writeOwner = (owner, epoch) => {
        state().session.set('ifrn_painel_owner', owner);
        state().session.set('ifrn_username', owner);
        state().session.set('ifrn_moodle_session_epoch', epoch);
    };
    writeOwner('synthetic-account-a', 'synthetic-epoch-a');
    const first = service.openCourseOAuthInApp({ siteUrl, config: {} }).catch(error => error);
    await new Promise(resolve => setImmediate(resolve));
    const staleCallback = state().subscriptions.get('customscheme');
    assert.equal(typeof staleCallback, 'function');
    service.cancelCourseOAuthBrowser();
    writeOwner('synthetic-account-b', 'synthetic-epoch-b');

    const second = service.openCourseOAuthInApp({ siteUrl, config: {} });
    await new Promise(resolve => setImmediate(resolve));
    const currentCallback = state().subscriptions.get('customscheme');
    assert.notEqual(currentCallback, staleCallback);
    staleCallback({ url: 'moodlemobile://token=synthetic-obsolete' });
    currentCallback({ url: 'moodlemobile://token=synthetic-current' });
    await second;
    assert.match((await first).message, /cancelada/);
    assert.deepEqual(forwarded, ['moodlemobile://token=synthetic-current']);
    assert.equal(nativeOwner, 'synthetic-account-b');
    assert.equal(service.hasMatchingPresencialSession(siteUrl), true);
});

test('course SSO waits for the profile InAppBrowser lease and releases it after callback', async () => {
    const refresh = deferred();
    let released = 0;
    const panelAva = {
        acquireCourseSsoBrowserLease: async () => {
            await refresh.promise;
            return () => released++;
        },
    };
    const { MoodleSiteService, state } = loadService({ panelAva });
    const service = Object.create(MoodleSiteService.prototype);
    service.courseOAuthBrowserSubscriptions = [];
    const pending = service.openCourseOAuthInApp({ siteUrl: 'https://academico.ava.ifrn.edu.br', config: {} });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(state().browserUrl, undefined, 'course OAuth must not replace an active profile browser');

    refresh.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(state().browserUrl, /auth\/suap\/login\.php/);
    state().subscriptions.get('customscheme')({ url: 'moodlemobile://token=synthetic-course' });
    await pending;

    assert.equal(released, 1, 'the profile browser lease must be released exactly once');
});

test('course SSO releases the profile browser lease when Moodle rejects the callback', async () => {
    let released = 0;
    const panelAva = { acquireCourseSsoBrowserLease: async () => () => released++ };
    const { MoodleSiteService, state } = loadService({
        panelAva,
        coreHandler: async () => { throw new Error('synthetic Moodle callback failure'); },
    });
    const service = Object.create(MoodleSiteService.prototype);
    service.courseOAuthBrowserSubscriptions = [];
    const pending = service.openCourseOAuthInApp({ siteUrl: 'https://academico.ava.ifrn.edu.br', config: {} });
    const result = pending.then(() => null, error => error.message);
    await new Promise(resolve => setImmediate(resolve));
    state().subscriptions.get('customscheme')({ url: 'moodlemobile://token=synthetic-course' });

    assert.match(await result, /validar/);
    assert.equal(released, 1, 'an error must not leave profile refresh permanently blocked');
});

test('account change or logout epoch rejects a late validation result', async () => {
    for(const key of ['ifrn_username','ifrn_painel_owner','ifrn_moodle_session_epoch']) {
        const validation=deferred();
        const {MoodleSiteService,state}=loadService({acceptToken:()=>validation.promise});
        const service=Object.create(MoodleSiteService.prototype);
        service.courseOAuthBrowserSubscriptions=[];
        const pending=service.openCourseOAuthInApp({siteUrl:'https://academico.ava.ifrn.edu.br',config:{}});
        const outcome=pending.then(()=> 'resolved',e=>e.message);
        await new Promise(r=>setImmediate(r));
        state().subscriptions.get('beforeload')({url:'moodlemobile://token=synthetic-a'});
        await new Promise(r=>setImmediate(r));
        state().session.set(key,'synthetic-account-b');validation.resolve();
        assert.match(await outcome,/validar/);
    }
});

module.exports={loadService,deferred};

test('first Moodle session opens official SSO without reading a missing current-site record or the P0.4 ledger', async () => {
    let authenticated = false;
    const { MoodleSiteService, state } = loadService({
        coreSites: {
            beginSessionAttempt: () => { throw new Error('Retired P0.4 must not run'); },
            isLoggedIn: () => authenticated,
            getCurrentSite: () => authenticated ? {
                getInfo: () => ({ username: 'synthetic-owner' }), isLoggedOut: () => false,
                getURL: () => 'https://academico.ava.ifrn.edu.br', getId: () => 'synthetic-site',
            } : null,
        },
        coreHandler: async () => { authenticated = true; },
    });
    const service = Object.create(MoodleSiteService.prototype);
    service.courseOAuthBrowserSubscriptions = [];
    const pending = service.openCourseOAuthInApp({ siteUrl: 'https://academico.ava.ifrn.edu.br', config: {} });
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(state().browserUrl, 'no saved Moodle session must not block browser creation');
    state().subscriptions.get('beforeload')({ url: 'moodlemobile://token=SYNTHETIC_FIRST_LOGIN' });
    await pending;
    assert.equal(state().callbackArgumentCount, 1, 'use the official Moodle handler signature');
    assert.equal(service.hasMatchingPresencialSession('https://academico.ava.ifrn.edu.br'), true);
});

function deferred() {
    let resolve;
    const promise = new Promise(done => resolve = done);

    return { promise, resolve };
}

test('same course and Moodle site join one in-progress native opening', async () => {
    const { MoodleSiteService } = loadService();
    const service = Object.create(MoodleSiteService.prototype);
    const result = deferred();
    let calls = 0;
    service.performEnsureSessionAndOpenCourse = () => { calls++; return result.promise; };
    service.isNativeCourseHandoffActive = () => true;

    const first = service.ensureSessionAndOpenCourse(4022, 'https://academico.ava.ifrn.edu.br', 'Curso');
    const duplicate = service.ensureSessionAndOpenCourse(4022, 'https://academico.ava.ifrn.edu.br', 'Curso');

    assert.strictEqual(duplicate, first);
    assert.equal(calls, 1);
    result.resolve('opened');
    assert.equal(await first, 'opened');
});
test('a different course or Moodle site cannot join the active opening', async () => {
    const { MoodleSiteService } = loadService();
    const service = Object.create(MoodleSiteService.prototype);
    const result = deferred();
    let calls = 0;
    service.performEnsureSessionAndOpenCourse = () => { calls++; return result.promise; };
    service.isNativeCourseHandoffActive = () => true;

    const first = service.ensureSessionAndOpenCourse(4022, 'https://academico.ava.ifrn.edu.br');

    await assert.rejects(
        service.ensureSessionAndOpenCourse(2836, 'https://presencial.ava.ifrn.edu.br'),
        /Uma abertura de curso já está em andamento/,
    );
    await assert.rejects(
        service.ensureSessionAndOpenCourse(4022, 'https://presencial.ava.ifrn.edu.br'),
        /Uma abertura de curso já está em andamento/,
    );
    assert.equal(calls, 1);

    result.resolve('opened');
    assert.equal(await first, 'opened');
});

test('course tabs use the activated course route, not the previous bridge URL', () => {
    const source = fs.readFileSync('src/core/features/course/pages/index/index.ts', 'utf8');

    assert.match(source, /const path\s*=\s*CoreNavigator\.getRouteFullPath\(this\.route\)/);
    assert.match(source, /this\.currentPagePath\s*=\s*path/);
    assert.doesNotMatch(source, /this\.currentPagePath\s*=\s*CoreNavigator\.getCurrentPath\(\)/);
});

test('course OAuth stays hidden inside the app and resumes the selected course natively', () => {
    const page = fs.readFileSync('src/MoodleIFRN/moodle-open-course/moodle-open-course.ts', 'utf8');
    const service = fs.readFileSync('src/MoodleIFRN/services_mobile/moodle-site.service.ts', 'utf8');

    assert.match(page, /await this\.tryOpenOrPromptConnect\(true\)/);
    assert.match(service, /CoreLoginHelper\.prepareForSSOLogin\(/);
    assert.match(service, /isSitePath:\s*false/);
    assert.match(service, /path:\s*'\/login\/moodle-open-course'/);
    assert.match(service, /openCourseOAuthInApp/);
    assert.doesNotMatch(service, /CoreLoginHelper\.openBrowserForOAuthLogin\(/);
    assert.match(service, /hidden:\s*'yes'/);
});

test('native course SSO preserves cookies, stays hidden and delegates token validation to Moodle', async () => {
    const { MoodleSiteService, state } = loadService();
    const service = Object.create(MoodleSiteService.prototype);
    service.courseOAuthBrowserSubscriptions=[];
    const pending = service.openCourseOAuthInApp({siteUrl:'https://academico.ava.ifrn.edu.br',config:{}});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(state().browserOptions.hidden,'yes');
    assert.equal(state().browserOptions.clearcache,'no');
    assert.equal(state().browserOptions.clearsessioncache,'no');
    assert.equal(state().browserOptions.beforeload,'get');
    assert.equal(state().browserOptions.omitappuseragent,'yes');
    assert.match(state().browserUrl,/auth\/suap\/login\.php\?next=/);
    state().subscriptions.get('beforeload')({url:'moodlemobile://token=official-callback'});
    await pending;
    assert.equal(state().callbackUrl,'moodlemobile://token=official-callback');
    assert.equal(state().externalFallbackCalls,0);
    assert.equal(state().browserShown,false);
    assert.equal(state().browserClosed,true);
    assert.equal(service.oauthCallbackReceived,true);
});

test('course tap resets the Ionic login route before entering the OAuth bridge', () => {
    const panel = fs.readFileSync('src/MoodleIFRN/painel/painel.ts', 'utf8');
    const navigation = panel.match(/this\.router\.navigate\(\['\/login\/moodle-open-course'\],[\s\S]*?\n            \}\);/);

    assert.ok(navigation, 'Panel must navigate directly to the course bridge');
    assert.match(navigation[0], /replaceUrl:\s*true/);
    assert.match(navigation[0], /queryParams:/);
});

function nativeHandler(gate) {
    // Executa corpos reais do núcleo, somente lidos: as dependências externas usam dados sintéticos.
    const extract=(file,names)=>{
        const ast=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
        const methods=[];
        for(const node of ast.statements)if(ts.isClassDeclaration(node))for(const member of node.members)
            if(ts.isMethodDeclaration(member)&&names.includes(member.name.getText(ast)))methods.push(member.getText(ast));
        assert.equal(methods.length,names.length);return methods.join('\n');
    };
    const state={persisted:0,logins:0,navigations:0};
    const siteFactory={
        makeAuthenticatedSite:()=>({fetchSiteInfo:()=>gate.promise}),
        makeSite:(id,url,token,{info})=>({id,token,info,setOAuthId(){},setConfig(){}}),
    };
    const context={URL,console,CoreSitesFactory:siteFactory,CorePromiseUtils:{ignoreErrors:p=>p.catch(()=>undefined)},
        CORE_SITE_CURRENT_SITE_ID_CONFIG:'synthetic-current-id',
        CoreConfig:{set:async()=>{}},CoreEvents:{LOGIN:'login',SITE_ADDED:'added',SITE_UPDATED:'updated',
            trigger:event=>{if(event==='login')state.logins++;}},
        CoreLoginHelper:{isSiteUrlAllowed:async()=>true,getOAuthIdFromParams:()=>undefined},
        CoreUrl:{decodeURIComponent:x=>x},ApplicationInit:{donePromise:Promise.resolve()},
        CoreLoadings:{show:async()=>({dismiss:async()=>{}})},
        CoreNavigator:{navigateToSiteHome:()=>state.navigations++},CoreSSO:{finishSSOAuthentication(){}},
        CoreErrorHelper:{isCanceledError:()=>false,getErrorMessageFromError:e=>e.message},
    };
    const source=`class CoreSitesProvider { static VALID_VERSION=1;
        ${extract('src/core/services/sites.ts',['newSite','login'])}
    }
    class NativeCallback {
        ${extract('src/core/services/urlschemes.ts',['handleCustomURL','createSiteIfNeeded'])}
    }
    this.types={CoreSitesProvider,NativeCallback};`;
    vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,context);
    const sites=new context.types.CoreSitesProvider();
    Object.assign(sites,{
        sites:{},sitesDB:{migrateSiteSchemas:async()=>{}},isValidMoodleVersion:()=>1,
        createSiteID:()=> 'synthetic-site-a',getSite:async()=>undefined,getSiteConfig:async()=>({}),
        getContentAllowedScriptUrlsFromConfig:()=>[],
        addSite:async()=>state.persisted++,getCurrentSite:()=>sites.currentSite,
    });
    context.CoreSites=sites;
    const handler=new context.types.NativeCallback();
    Object.assign(handler,{lastUrls:{},isCustomURL:()=>true,isCustomURLToken:()=>true,
        removeCustomURLScheme:url=>url.replace('moodlemobile://',''),
        getCustomURLTokenData:async()=>({siteUrl:'https://academico.ava.ifrn.edu.br',token:'SYNTHETIC_A',isSSOToken:true})});
    return {accept:async url=>{
        try { return await handler.handleCustomURL(url); }
        catch(e) { state.unexpectedError=e.message; throw e; }
    },state,sites};
}
function realNativeHandler(gateForToken, options = {}) {
    const extract = (file, names) => {
        const ast = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
        const methods = [];
        for (const node of ast.statements) if (ts.isClassDeclaration(node)) for (const member of node.members) {
            if (ts.isMethodDeclaration(member) && names.includes(member.name.getText(ast))) methods.push(member.getText(ast));
        }
        assert.equal(methods.length, names.length);
        return methods.join('\n');
    };
    // Use the actual Core SQLite wrapper over desktop SQLite with the extracted IFRN session modules.
    const baseDbSites = loadCommonJS('src/core/services/database/sites.ts');
    const schemaMod = loadCommonJS('src/MoodleIFRN/services_mobile/ifrn-session-schema.ts', {
        require: id => ({
            '@classes/database/database-table-proxy': { CoreDatabaseCachingStrategy: {}, CoreDatabaseTableProxy: class {} },
            '@classes/database/debug-database-table': { CoreDebugDatabaseTable: class {} },
            '@classes/database/eager-database-table': { CoreEagerDatabaseTable: class {} },
            '@classes/database/lazy-database-table': { CoreLazyDatabaseTable: class {} },
            '@services/database/sites': baseDbSites,
        }[id] ?? {}),
    });
    const APP_SCHEMA = schemaMod.IFRN_SITES_APP_SCHEMA;
    const folder = options.folder ?? fs.mkdtempSync(path.join(os.tmpdir(), 'ifrn-p04-sqlite-'));
    const { DesktopSQLitePort } = require('./fixtures/session-persistence-adapter.cjs');
    const sqlite = new DesktopSQLitePort(path.join(folder, 'session.sqlite'));
    let closed = false;
    const close = () => {
        if (!closed) {
            sqlite.close();
            closed = true;
        }
    };
    if (!desktopFixtures.has(folder)) desktopFixtures.set(folder, []);
    desktopFixtures.get(folder).push(close);
    for (const table of APP_SCHEMA.tables) {
        const columns = table.columns.map(column =>
            column.name + ' ' + column.type + (column.primaryKey ? ' PRIMARY KEY' : ''));
        sqlite.db.exec('CREATE TABLE IF NOT EXISTS ' + table.name + ' (' + columns.join(', ') + ')');
    }
    const getRows = (table, conditions = {}) => {
        const keys = Object.keys(conditions);
        const where = keys.length ? ' WHERE ' + keys.map(key => key + ' = ?').join(' AND ') : '';
        return sqlite.db.prepare('SELECT * FROM ' + table + where).all(...Object.values(conditions));
    };
    const state = {
        logins: 0, navigations: 0, secureWrites: 0, tableWrites: 0, cacheRecords: new Map(),
        executedSql: [],
        secureCollections: options.secureCollections ?? new Map(),
        get attemptRecord() { return getRows('ifrn_session_attempts', { id: 'active' })[0]; },
        get siteRecords() { return new Map(getRows('sites_2').map(row => [row.id, row])); },
        get persisted() { return this.siteRecords.size; },
        get inventory() { return getRows('ifrn_session_credentials'); },
    };
    class SyntheticCoreError extends Error {}
    const sqliteReaderContext = { CoreError: SyntheticCoreError };
    vm.runInNewContext(ts.transpileModule(
        `class SQLiteQueryMethods {${extract('src/core/classes/sqlitedb.ts', ['normaliseLimitFromNum', 'getRecordsSql', 'getRecordSql'])}}; this.Type = SQLiteQueryMethods;`,
        { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
    ).outputText, sqliteReaderContext);
    const sqlReader = new sqliteReaderContext.Type();
    sqlReader.execute = async (sql, params = []) => {
        state.executedSql.push(sql);
        if (options.overrideQuery) {
            const overridden = await options.overrideQuery(sql, params);
            if (overridden !== undefined) {
                return overridden;
            }
        }
        return sqlite.core.execute(sql, params);
    };
    if (options.setupPragmas) {
        for (const pragmaSql of options.setupPragmas) {
            sqlite.db.exec(pragmaSql);
        }
    }
    const db = {
        getAllRecords: async table => getRows(table),
        getRecords: async (table, conditions) => getRows(table, conditions),
        getRecordSql: (sql, params) => sqlReader.getRecordSql(sql, params),
        getRecordsSql: (sql, params, limitFrom, limitNum) => sqlReader.getRecordsSql(sql, params, limitFrom, limitNum),
        executeBatch: async statements => {
            const staging = statements.some(([sql]) => sql.includes('SET state = ?, siteId = ?, credentialKey = ?'));
            const activation = statements.some(([sql]) => sql.includes('SET activated = 1'));
            const kind = staging ? 'staging' : activation ? 'activation' : 'other';
            const fault = options.sqliteFault?.(kind);
            if (fault === 'reject-before-commit') {
                // A statement failure inside the transaction rolls back even the preceding writes.
                await sqlite.batch(kind, [...statements, ['INSERT INTO synthetic_missing_table VALUES (1)', []]]);
            }
            await sqlite.batch(kind, statements);
            if (staging) await options.afterPublicationCommit?.();
            if (activation) await options.afterActivationCommit?.();
            if (fault === 'lost-ack') throw new Error('Synthetic lost SQLite ACK');
        },
    };
    const siteFactory = {
        makeAuthenticatedSite: (_siteUrl, token) => ({ fetchSiteInfo: () => gateForToken(token).promise }),
        makeSite: (id, url, token, { info, privateToken }) => ({
            id, url, token, privateToken, info,
            getId() { return id; }, getURL() { return url; }, getToken() { return token; }, getInfo() { return info; },
            isLoggedOut() { return false; }, setOAuthId() {}, setConfig() {}, getStoredConfig() { return {}; },
            getContentAllowedScriptUrls() { return []; },
        }),
    };
    const secureStorage = {
        storeDurable: async (data, key) => {
            state.secureWrites++;
            await options.durableGateForToken?.(data.token)?.promise;
            if (options.partialSecureWrite) {
                state.secureCollections.set(key, { token: data.token });
                throw new Error('Synthetic incomplete secure write');
            }
            state.secureCollections.set(key, { ...data });
        },
        get: async (_names, key) => {
            await options.beforeSecureRead?.();

            return state.secureCollections.get(key) ?? {};
        },
        deleteCollection: async key => {
            await options.beforeDeleteCollection?.(key);
            state.secureCollections.delete(key);
        },
    };
    class SyntheticURLSchemeError extends Error {}
    const ownerStorage = new Map([['ifrn_painel_owner', options.owner ?? 'synthetic-owner']]);
    ownerStorage.set('ifrn_moodle_session_epoch', 'synthetic-epoch');
    const webStorage = {
        getItem: key => ownerStorage.get(key) ?? null,
        setItem: (key, value) => ownerStorage.set(key, String(value)),
        removeItem: key => ownerStorage.delete(key),
    };
    const ssoState = { ongoing: false };
    const isolationMod = loadCommonJS('src/MoodleIFRN/services_mobile/ifrn-session-isolation.ts', {
        URL, crypto, console, sessionStorage: webStorage, localStorage: webStorage,
        require: id => ({
            '@classes/errors/error': { CoreError: SyntheticCoreError },
            '@features/native/services/native': { CoreNative: { plugin: name => name === 'secureStorage' ? secureStorage : undefined } },
            '@services/app-db': { CoreAppDB: { getDB: () => db } },
            '@services/config': { CoreConfig: { has: async () => true, get: async () => '', set: async () => {}, delete: async () => {} } },
            '@services/database/sites': baseDbSites,
            '@services/platform': { CorePlatform: {} },
            '@services/sites-factory': { CoreSitesFactory: siteFactory },
            '@static/promise-utils': { CorePromiseUtils: {
                ignoreErrors: promise => Promise.resolve(promise).catch(() => undefined),
                allPromisesIgnoringErrors: promises => Promise.all(promises.map(p => Promise.resolve(p).catch(() => undefined))),
                timeoutPromise: promise => promise,
            } },
            '@static/events': { CoreEvents: { LOGIN: 'login', SITE_ADDED: 'added', SITE_UPDATED: 'updated', trigger: event => {
                if (event === 'login') state.logins++;
            } } },
            '@static/url': { CoreUrl: {
                decodeURIComponent: value => value,
                sameDomainAndPath: (left, right) => new URL(left).href.replace(/\/$/, '') === new URL(right).href.replace(/\/$/, ''),
            } },
            './ifrn-session-schema': schemaMod,
            './ifrn-session-storage': {
                storeIfrnSessionDurable: secureStorage.storeDurable,
                retireIfrnSessionCollection: secureStorage.deleteCollection,
                supportsIfrnSessionProtocol: async () => true,
            },
        }[id] ?? {}),
    });
    const ifrnSession = new isolationMod.IfrnSessionIsolationController();
    ifrnSession.sessionAttemptsReady = true;
    ifrnSession.sessionAttemptGeneration = state.attemptRecord?.generation ?? 0;

    const context = {
        URL, crypto, console, CoreSitesFactory: siteFactory, CorePromiseUtils: {
            ignoreErrors: promise => Promise.resolve(promise).catch(() => undefined),
            timeoutPromise: promise => promise,
        },
        CoreAppDB: { getDB: () => db }, CoreNative: { plugin: name => name === 'secureStorage' ? secureStorage : undefined },
        CORE_SITE_CURRENT_SITE_ID_CONFIG: 'current_site_id', CoreError: SyntheticCoreError,
        CoreConfig: { has: async () => true, get: async () => '', set: async () => {}, delete: async () => {} },
        CoreEvents: { LOGIN: 'login', SITE_ADDED: 'added', SITE_UPDATED: 'updated', trigger: event => {
            if (event === 'login') state.logins++;
        } },
        CoreLoginHelper: { isSiteUrlAllowed: async () => true, getOAuthIdFromParams: () => undefined },
        CoreUrl: {
            decodeURIComponent: value => value,
            sameDomainAndPath: (left, right) => new URL(left).href.replace(/\/$/, '') === new URL(right).href.replace(/\/$/, ''),
        },
        sessionStorage: webStorage, localStorage: webStorage,
    };
    const source = `class CoreSitesProvider { static VALID_VERSION = 1;
        ${extract('src/core/services/sites.ts', ['beginSessionAttempt', 'cancelSessionAttempt', 'isSessionAttemptCurrent',
            'assertSessionAttemptCurrent', 'newSite', 'login', 'migrateCurrentSiteLegacyTable',
            'getStoredCurrentSiteId', 'removeStoredCurrentSite',
            'canUseIfrnSessionProtocol', 'isIfrnSessionQuarantined', 'isLoggedIn', 'restoreSession', 'loadSite'])}
    }
    this.types = { CoreSitesProvider };`;
    vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
    const sites = new context.types.CoreSitesProvider();
    Object.assign(sites, {
        ifrnSession,
        reconcileSessionCredentials: () => ifrnSession.reconcileSessionCredentials(),
        writeSessionAuthority: record => ifrnSession.writeSessionAuthority(record),
        readSessionAuthority: () => ifrnSession.readSessionAuthority(),
        sites: {}, sitesDB: { migrateSiteSchemas: async () => {} }, isValidMoodleVersion: () => 1,
        createSiteID: (url, username) => `synthetic-${url.includes('presencial') ? 'p' : 'a'}-${username}`,
        getSite: async id => {
            await options.beforeLoadSite?.();
            const record = state.siteRecords.get(id);
            return record ? siteFactory.makeSite(id, record.siteUrl, 'STORED', { info: JSON.parse(record.info) }) : undefined;
        },
        getSiteConfig: async () => ({}), getContentAllowedScriptUrlsFromConfig: () => [], sitesTable: {
            getOneByPrimaryKey: async ({ id }) => state.siteRecords.has(id)
                ? structuredClone(state.siteRecords.get(id)) : undefined,
            insert: async () => { state.tableWrites++; },
            update: async () => { state.tableWrites++; },
            syncCacheRecord: record => state.cacheRecords.set(record.id, structuredClone(record)),
        },
        getCurrentSite: () => sites.currentSite, getCurrentSiteId: () => sites.currentSite?.id || '',
        logger: { debug() {} }, handleAutoLogout: async () => {},
        getPublicConfigAndCheckApplication: async () => {}, updateSiteInfo: async () => {},
    });
    context.CoreSites = sites;

    const ssoCallbackMod = loadCommonJS('src/MoodleIFRN/services_mobile/ifrn-session-sso-callback.ts', {
        URL, console, atob: value => value,
        require: id => ({
            '@classes/errors/error': { CoreError: SyntheticCoreError },
            '@features/login/services/login-helper': { CoreLoginHelper: {
                isSiteUrlAllowed: async () => true,
                getOAuthIdFromParams: () => undefined,
                validateBrowserSSOLogin: async raw => {
                    const token = raw.replace(/^synthetic-([ab])$/i,
                        (_match, suffix) => `SYNTHETIC_${suffix.toUpperCase()}`);
                    return {
                        siteUrl: 'https://academico.ava.ifrn.edu.br',
                        token,
                        privateToken: `PRIVATE_${token}`,
                        redirectPath: '/login/moodle-open-course',
                        redirectOptions: { params: { courseId: 4022 } },
                        urlToOpen: 'https://academico.ava.ifrn.edu.br/course/view.php?id=4022',
                    };
                },
            } },
            '@services/error-helper': { CoreErrorHelper: { isCanceledError: () => false, getErrorMessageFromError: error => error?.message || '' } },
            '@services/navigator': { CoreNavigator: { navigateToSiteHome: options => { state.navigations++; state.lastNavigation = options; return Promise.resolve(); } } },
            '@services/overlays/loadings': { CoreLoadings: { show: async () => ({ dismiss: async () => {} }) } },
            '@services/sites': { CoreSites: sites },
            '@services/urlschemes': {
                CoreCustomURLSchemes: {
                    isCustomURL: () => true,
                    isCustomURLToken: () => true,
                    removeCustomURLScheme: value => value.replace('moodlemobile://', ''),
                    removeCustomURLTokenScheme: value => value.replace(/^moodlemobile:\/\/token=/, ''),
                },
                CoreCustomURLSchemesHandleError: SyntheticURLSchemeError,
            },
            '@singletons': { ApplicationInit: { donePromise: Promise.resolve() }, Translate: { instant: key => key } },
            '@static/sso': { CoreSSO: {
                isSSOAuthenticationOngoing: () => ssoState.ongoing,
                startSSOAuthentication: () => { ssoState.ongoing = true; },
                finishSSOAuthentication: () => { ssoState.ongoing = false; },
            } },
            '@static/url': { CoreUrl: { decodeURIComponent: value => value } },
        }[id] ?? {}),
    });

    return {
        accept: async (url, attempt) => {
            try { return await ssoCallbackMod.handleIfrnSessionSSOCallback(url, attempt); }
            catch (error) { state.unexpectedError = error.message; throw error; }
        },
        state, sites, db, close, folder,
    };
}

test('P0 PENDENTE: core handler in flight must not activate A or navigate after cancellation and account B',async()=>{
    const gateA=deferred(),gateB=deferred();
    gateB.resolve({siteurl:'https://academico.ava.ifrn.edu.br',username:'synthetic-B'});
    const native=realNativeHandler(token => token === 'SYNTHETIC_A' ? gateA : gateB);
    const {MoodleSiteService,state}=loadService({coreHandler:native.accept,coreSites:native.sites});
    const service=Object.create(MoodleSiteService.prototype);
    service.courseOAuthBrowserSubscriptions=[];
    state().session.set('ifrn_username','synthetic-A');
    state().session.set('ifrn_painel_owner','synthetic-A');
    state().session.set('ifrn_moodle_session_epoch','synthetic-epoch-A');
    service.getExpectedIdentityCandidates=()=>[{key:'perfil.matricula',value:state().session.get('ifrn_painel_owner')}];
    const flow=service.openCourseOAuthInApp({siteUrl:'https://academico.ava.ifrn.edu.br',config:{}});
    const outcome=flow.catch(e=>e.message);
    await new Promise(r=>setImmediate(r));
    state().subscriptions.get('beforeload')({url:'moodlemobile://token=synthetic-a'});
    await new Promise(r=>setImmediate(r));
    service.cancelCourseOAuthBrowser();
    state().session.set('ifrn_username','synthetic-B');
    state().session.set('ifrn_painel_owner','synthetic-B');
    state().session.set('ifrn_moodle_session_epoch','synthetic-epoch-B');
    native.sites.currentSite={id:'synthetic-site-b',info:{username:'synthetic-B'},getId(){return this.id;},getToken:()=> 'SYNTHETIC_B',
        getInfo(){return this.info;},isLoggedOut:()=>false};
    const flowB=service.openCourseOAuthInApp({siteUrl:'https://academico.ava.ifrn.edu.br',config:{}});
    const flowBOutcome=flowB.catch(error=>error.message);
    await new Promise(r=>setImmediate(r));
    state().subscriptions.get('beforeload')({url:'moodlemobile://token=synthetic-b'});
    const flowBResult=await flowBOutcome;
    assert.equal(flowBResult,undefined,String(flowBResult));
    assert.equal(native.state.attemptRecord?.owner,'synthetic-b');
    assert.equal(native.state.attemptRecord?.state,'committed');
    gateA.resolve({siteurl:'https://academico.ava.ifrn.edu.br',username:'synthetic-A'});
    await outcome;await new Promise(r=>setImmediate(r));
    assert.deepEqual({current:native.sites.currentSite.id,persisted:native.state.persisted,
        cache:native.state.cacheRecords.get('synthetic-a-synthetic-B')?.credentialKey,
        tableWrites:native.state.tableWrites,owner:native.state.attemptRecord.owner,
        logins:native.state.logins,navigations:native.state.navigations},
        {current:'synthetic-a-synthetic-B',persisted:1,cache:`ifrn-session-${native.state.attemptRecord.attemptId}`,
            tableWrites:0,owner:'synthetic-b',logins:1,navigations:1});
    service.cancelCourseOAuthBrowser();
    await flowBOutcome;
});

test('a cancelled attempt cannot publish after its secure credential write returns',async()=>{
    const durableA=deferred();
    const handlerA=deferred();
    const gateForToken=token=>({promise:Promise.resolve({
        siteurl:'https://academico.ava.ifrn.edu.br',username:token==='SYNTHETIC_A'?'synthetic-A':'synthetic-B',
    })});
    const native=realNativeHandler(gateForToken,{durableGateForToken:token=>token==='SYNTHETIC_A'?durableA:undefined});
    const coreHandler = (url, attempt) => {
        const result = native.accept(url, attempt);
        if (url.endsWith('token=synthetic-a')) result.then(handlerA.resolve, handlerA.resolve);
        return result;
    };
    const {MoodleSiteService,state}=loadService({coreHandler,coreSites:native.sites});
    const service=Object.create(MoodleSiteService.prototype);
    service.courseOAuthBrowserSubscriptions=[];
    state().session.set('ifrn_username','synthetic-A');
    state().session.set('ifrn_painel_owner','synthetic-A');
    state().session.set('ifrn_moodle_session_epoch','synthetic-epoch-A');
    service.getExpectedIdentityCandidates=()=>[{key:'perfil.matricula',value:state().session.get('ifrn_painel_owner')}];

    const flowA=service.openCourseOAuthInApp({siteUrl:'https://academico.ava.ifrn.edu.br',config:{}});
    const outcomeA=flowA.catch(error=>error.message);
    await new Promise(r=>setImmediate(r));
    state().subscriptions.get('beforeload')({url:'moodlemobile://token=synthetic-a'});
    for (let i=0;i<20 && native.state.secureWrites===0;i++) await new Promise(r=>setImmediate(r));
    assert.equal(native.state.secureWrites,1,'A must be suspended inside the durable secure write');

    service.cancelCourseOAuthBrowser();
    state().session.set('ifrn_username','synthetic-B');
    state().session.set('ifrn_painel_owner','synthetic-B');
    state().session.set('ifrn_moodle_session_epoch','synthetic-epoch-B');
    const flowB=service.openCourseOAuthInApp({siteUrl:'https://academico.ava.ifrn.edu.br',config:{}});
    const outcomeB=flowB.catch(error=>error.message);
    await new Promise(r=>setImmediate(r));
    state().subscriptions.get('beforeload')({url:'moodlemobile://token=synthetic-b'});
    assert.equal(await outcomeB,undefined);

    durableA.resolve();
    await handlerA.promise;
    await outcomeA;
    assert.equal(native.state.attemptRecord.owner,'synthetic-b');
    assert.equal(native.state.attemptRecord.state,'committed');
    assert.deepEqual([...native.state.secureCollections.keys()], [`ifrn-session-${native.state.attemptRecord.attemptId}`]);
    assert.deepEqual([...native.state.siteRecords.values()].map(record=>JSON.parse(record.info).username),['synthetic-B']);
    assert.equal(native.state.logins,1);
    assert.equal(native.state.navigations,1);
});

test('a cancellation during a committed SQLite write revokes only its candidate before account B completes',async()=>{
    const publicationAck=deferred();
    let publicationReached;
    let holdFirstPublication=true;
    const publicationStarted=new Promise(resolve=>publicationReached=resolve);
    const gateForToken=token=>({promise:Promise.resolve({
        siteurl:'https://academico.ava.ifrn.edu.br',username:token==='SYNTHETIC_A'?'synthetic-owner':'synthetic-owner',
    })});
    const native=realNativeHandler(gateForToken,{afterPublicationCommit:async()=>{
        if (!holdFirstPublication) return;
        holdFirstPublication=false;
        publicationReached();
        await publicationAck.promise;
    }});
    const {MoodleSiteService,state}=loadService({coreHandler:native.accept,coreSites:native.sites});
    const service=Object.create(MoodleSiteService.prototype);
    service.courseOAuthBrowserSubscriptions=[];
    service.getExpectedIdentityCandidates=()=>[{key:'perfil.matricula',value:state().session.get('ifrn_painel_owner')}];

    const flowA=service.openCourseOAuthInApp({siteUrl:'https://academico.ava.ifrn.edu.br',config:{}});
    const outcomeA=flowA.catch(error=>error.message);
    await new Promise(r=>setImmediate(r));
    state().subscriptions.get('beforeload')({url:'moodlemobile://token=synthetic-a'});
    await Promise.race([
        publicationStarted,
        outcomeA.then(error=>{throw new Error(`Attempt A failed before the publication commit: ${error}`);}),
        new Promise((_,reject)=>setTimeout(()=>reject(new Error('Timed out waiting for the synthetic publication commit.')),3000)),
    ]);
    assert.equal(native.state.attemptRecord.state,'committed','the synthetic SQLite transaction has committed while its ACK is held');

    service.cancelCourseOAuthBrowser();
    const flowB=service.openCourseOAuthInApp({siteUrl:'https://academico.ava.ifrn.edu.br',config:{}});
    const outcomeB=flowB.catch(error=>error.message);
    await new Promise(r=>setImmediate(r));
    state().subscriptions.get('beforeload')({url:'moodlemobile://token=synthetic-b'});
    assert.equal(await outcomeB,undefined);
    const attemptB=native.state.attemptRecord.attemptId;

    publicationAck.resolve();
    await outcomeA;
    await new Promise(r=>setImmediate(r));
    assert.equal(native.state.attemptRecord.attemptId,attemptB);
    assert.equal(native.state.attemptRecord.state,'committed');
    assert.deepEqual([...native.state.secureCollections.keys()],[`ifrn-session-${attemptB}`]);
    assert.deepEqual([...native.state.siteRecords.values()].map(record=>JSON.parse(record.info).username),['synthetic-owner']);
    assert.equal(native.state.siteRecords.values().next().value.credentialKey,`ifrn-session-${attemptB}`);
    assert.equal(native.state.logins,1);
    assert.equal(native.state.navigations,1);
});

test('logout tombstone cannot be undone by a delayed cancel and same-account re-entry gets a newer generation',async()=>{
    const native=realNativeHandler(() => deferred());
    const {sites}=native;
    const first=await sites.beginSessionAttempt('synthetic-owner','epoch-1',()=>true,()=>true);
    assert.equal(first.generation,1);

    await sites.removeStoredCurrentSite();
    assert.equal(native.state.attemptRecord.state,'logged-out');
    assert.equal(await sites.getStoredCurrentSiteId(),'');

    sites.cancelSessionAttempt(first);
    await new Promise(r=>setImmediate(r));
    assert.equal(native.state.attemptRecord.state,'logged-out','late cancellation must not clear the durable logout marker');

    const reentry=await sites.beginSessionAttempt('synthetic-owner','epoch-2',()=>true,()=>true);
    assert.ok(reentry.generation>first.generation);
    assert.equal(reentry.previousSiteId,undefined);
    assert.equal(await sites.getStoredCurrentSiteId(),'','an incomplete re-entry cannot restore a prior candidate');
});

test('native contract fixture accepts a valid synthetic token and creates one session without cancellation',async()=>{
    const gate=deferred(),native=realNativeHandler(() => gate);
    const {MoodleSiteService,state}=loadService({coreHandler:native.accept,coreSites:native.sites});
    const service=Object.create(MoodleSiteService.prototype);
    service.courseOAuthBrowserSubscriptions=[];
    service.getExpectedIdentityCandidates=()=>[{key:'perfil.matricula',value:state().session.get('ifrn_painel_owner')}];
    const pending=service.openCourseOAuthInApp({siteUrl:'https://academico.ava.ifrn.edu.br',config:{}});
    await new Promise(r=>setImmediate(r));
    state().subscriptions.get('beforeload')({url:'moodlemobile://token=synthetic-a'});
    await new Promise(r=>setImmediate(r));
    gate.resolve({siteurl:'https://academico.ava.ifrn.edu.br',username:'synthetic-owner'});
    await pending;
    assert.deepEqual({current:native.sites.currentSite.id,persisted:native.state.persisted,
        logins:native.state.logins,navigations:native.state.navigations},
        {current:'synthetic-a-synthetic-owner',persisted:1,logins:1,navigations:1});
});

// P0.4 durable session isolation and activation ACK tests (always active)
{
    const syntheticSite = 'https://academico.ava.ifrn.edu.br';
    const syntheticOwner = 'synthetic-owner';
    const syntheticInfo = { siteurl: syntheticSite, username: syntheticOwner };
    const syntheticCallback = 'moodlemobile://token=synthetic-a';

    function startSyntheticAttempt(sites, owner = syntheticOwner, epoch = 'synthetic-epoch') {
        return sites.beginSessionAttempt(owner, epoch, () => true, username => username === owner, syntheticSite);
    }

    function syntheticInfoGate() {
        return { promise: Promise.resolve(syntheticInfo) };
    }

    test('P0.4 durable activation waits for the final SQLite ACK and a stale rollback leaves the newer session intact', async () => {
        const ack = deferred();
        const committing = deferred();
        let firstCommit = true;
        const native = realNativeHandler(syntheticInfoGate, {
            afterActivationCommit: async () => {
                if (!firstCommit) return;
                firstCommit = false;
                committing.resolve();
                await ack.promise;
            },
        });
        const first = await startSyntheticAttempt(native.sites);
        const firstResult = assert.rejects(native.accept(syntheticCallback, first), /substituída|cancelada/);
        await committing.promise;
        assert.equal(native.state.attemptRecord.activated, 1, 'SQLite has committed while the JS ACK is held');
        assert.equal(native.state.logins, 0);
        assert.equal(native.state.navigations, 0);
        assert.equal(native.sites.getCurrentSite(), undefined);

        await native.sites.cancelSessionAttempt(first);
        const second = await startSyntheticAttempt(native.sites);
        await native.accept('moodlemobile://token=synthetic-b', second);
        ack.resolve();
        await firstResult;
        assert.equal(native.state.attemptRecord.attemptId, second.attemptId);
        assert.deepEqual([...native.state.secureCollections.keys()], [`ifrn-session-${second.attemptId}`]);
        assert.equal(native.state.logins, 1);
        assert.equal(native.state.navigations, 1);
    });

    test('P0.4 partial SecureStorage write is discarded and a new attempt can publish', async () => {
        const options = { partialSecureWrite: true };
        const native = realNativeHandler(syntheticInfoGate, options);
        const first = await startSyntheticAttempt(native.sites);
        await assert.rejects(native.accept(syntheticCallback, first), /incomplete secure write/);
        assert.equal(native.state.persisted, 0);
        assert.equal(native.state.secureCollections.size, 0);
        assert.equal(native.state.logins, 0);
        options.partialSecureWrite = false;
        const retry = await startSyntheticAttempt(native.sites);
        await native.accept('moodlemobile://token=synthetic-b', retry);
        assert.equal(native.state.attemptRecord.attemptId, retry.attemptId);
        assert.equal(native.state.logins, 1);
    });

    test('P0.4 partial SQLite activation rolls back the sites row and never activates the candidate', async () => {
        const native = realNativeHandler(syntheticInfoGate, {
            sqliteFault: kind => kind === 'activation' ? 'reject-before-commit' : undefined,
        });
        const attempt = await startSyntheticAttempt(native.sites);
        await assert.rejects(native.accept(syntheticCallback, attempt), /resultado da publicação Moodle desconhecido/i);
        assert.equal(native.state.attemptRecord.activated, 0);
        assert.equal(native.state.persisted, 0);
        assert.equal(native.state.logins, 0);
        assert.equal(native.state.navigations, 0);
        assert.equal(await native.sites.getStoredCurrentSiteId(), '');

        native.close();
        const reopened = realNativeHandler(syntheticInfoGate, {
            folder: native.folder, secureCollections: native.state.secureCollections,
        });
        assert.equal(await reopened.sites.getStoredCurrentSiteId(), '', 'restart cannot publish the staged candidate');
    });

    test('P0.4 interrupted recovery reopens SQLite and requires the same owner and complete credentials', async () => {
        const native = realNativeHandler(syntheticInfoGate, {
            sqliteFault: kind => kind === 'activation' ? 'lost-ack' : undefined,
        });
        const attempt = await startSyntheticAttempt(native.sites);
        await assert.rejects(native.accept(syntheticCallback, attempt), /resultado da publicação Moodle desconhecido/i);
        assert.equal(native.state.attemptRecord.activated, 1);
        assert.equal(await native.sites.getStoredCurrentSiteId(), '', 'a lost ACK is quarantined in the same runtime');
        assert.equal(native.state.logins, 0);
        const siteId = native.state.attemptRecord.siteId;
        const secureCollections = native.state.secureCollections;
        native.close();

        const secureRead = deferred();
        const resumeRead = deferred();
        const interrupted = realNativeHandler(syntheticInfoGate, {
            folder: native.folder, secureCollections,
            beforeSecureRead: async () => {
                secureRead.resolve();
                await resumeRead.promise;
            },
        });
        const recovery = assert.rejects(interrupted.sites.getStoredCurrentSiteId(), /closed|not open/i);
        await secureRead.promise;
        interrupted.close();
        resumeRead.resolve();
        await recovery;

        const otherAccount = realNativeHandler(syntheticInfoGate, {
            folder: native.folder, secureCollections, owner: 'synthetic-other',
        });
        assert.equal(await otherAccount.sites.getStoredCurrentSiteId(), '');
        otherAccount.close();

        const restored = realNativeHandler(syntheticInfoGate, { folder: native.folder, secureCollections });
        assert.equal(await restored.sites.getStoredCurrentSiteId(), siteId);
        assert.equal(restored.state.logins, 0, 'recovery must not replay the old callback event');
        assert.equal(restored.state.navigations, 0);
        secureCollections.set(`ifrn-session-${attempt.attemptId}`, { token: 'SYNTHETIC_A' });
        assert.equal(await restored.sites.getStoredCurrentSiteId(), '', 'a partial credential is never restored');
    });

    test('P0.4 logout survives reopening SQLite and re-entry reserves a newer generation', async () => {
        const native = realNativeHandler(syntheticInfoGate);
        const first = await startSyntheticAttempt(native.sites);
        await native.accept(syntheticCallback, first);
        await native.sites.removeStoredCurrentSite();
        const tombstone = native.state.attemptRecord;
        assert.equal(tombstone.state, 'logged-out');
        native.close();
        const reopened = realNativeHandler(syntheticInfoGate, {
            folder: native.folder, secureCollections: native.state.secureCollections,
        });
        assert.equal(await reopened.sites.getStoredCurrentSiteId(), '');
        const retry = await startSyntheticAttempt(reopened.sites, syntheticOwner, 'next-epoch');
        assert.ok(retry.generation > tombstone.generation);
        assert.equal(retry.previousSiteId, undefined);
        await reopened.accept('moodlemobile://token=synthetic-b', retry);
        assert.equal(reopened.state.logins, 1);
    });

    test('P0.4 another attempt invalidates a restored site before it becomes current', async () => {
        const native = realNativeHandler(syntheticInfoGate);
        const first = await startSyntheticAttempt(native.sites);
        await native.accept(syntheticCallback, first);
        native.close();

        const loadingSite = deferred();
        const resolveSite = deferred();
        const reopened = realNativeHandler(syntheticInfoGate, {
            folder: native.folder,
            secureCollections: native.state.secureCollections,
            beforeLoadSite: async () => {
                loadingSite.resolve();
                await resolveSite.promise;
            },
        });
        const restoration = reopened.sites.restoreSession();
        await Promise.race([loadingSite.promise, restoration.then(() => {
            throw new Error('The recovery ended before reaching the site load.');
        })]);
        await startSyntheticAttempt(reopened.sites, 'synthetic-other', 'next-epoch');
        resolveSite.resolve();
        await restoration;
        assert.equal(reopened.sites.getCurrentSite(), undefined);
        assert.equal(reopened.state.logins, 0);
    });

    test('P0.4 one attempt has one publication, one LOGIN and one route dispatch', async () => {
        const native = realNativeHandler(syntheticInfoGate);
        const attempt = await startSyntheticAttempt(native.sites);
        await native.accept(syntheticCallback, attempt);
        await assert.rejects(native.accept(syntheticCallback, attempt), /não aceita outro retorno/);
        await assert.rejects(native.accept('moodlemobile://token=synthetic-b', attempt), /não aceita outro retorno/);
        await native.sites.login(native.state.attemptRecord.siteId, attempt);
        assert.equal(native.state.secureWrites, 1);
        assert.equal(native.state.persisted, 1);
        assert.equal(native.state.logins, 1);
        assert.equal(native.state.navigations, 1);
    });



    test('P0.4 recovery and two new attempts allow only the newest generation to publish', async () => {
        const origin = realNativeHandler(syntheticInfoGate);
        const first = await startSyntheticAttempt(origin.sites);
        await origin.accept(syntheticCallback, first);
        origin.close();

        const entered = deferred();
        const resume = deferred();
        const reopened = realNativeHandler(syntheticInfoGate, {
            folder: origin.folder, secureCollections: origin.state.secureCollections,
            beforeLoadSite: async () => { entered.resolve(); await resume.promise; },
        });
        const restore = reopened.sites.restoreSession();
        await Promise.race([entered.promise, restore.then(() => { throw Error('Recovery did not reach its read barrier'); })]);
        const second = await startSyntheticAttempt(reopened.sites);
        const third = await startSyntheticAttempt(reopened.sites);
        resume.resolve();
        await restore;
        await assert.rejects(reopened.accept(syntheticCallback, second));
        await reopened.accept('moodlemobile://token=synthetic-b', third);
        assert.equal(reopened.state.attemptRecord.attemptId, third.attemptId);
        assert.ok(third.generation > second.generation);
        assert.equal(reopened.state.logins, 1);
        assert.equal(reopened.state.navigations, 1);
    });

    test('P0.4 startup retires only inventoried cancelled versions and retries a failed deletion', async () => {
        const origin = realNativeHandler(syntheticInfoGate, {
            sqliteFault: kind => kind === 'activation' ? 'reject-before-commit' : undefined,
        });
        const attempt = await startSyntheticAttempt(origin.sites);
        const key = 'ifrn-session-' + attempt.attemptId;
        const unknown = 'ifrn-session-00000000-0000-0000-0000-000000000000';
        await assert.rejects(origin.accept(syntheticCallback, attempt), /desconhecido/i);
        await assert.rejects(startSyntheticAttempt(origin.sites), /desconhecido/i);
        origin.state.secureCollections.set(unknown, { token: 'LEGACY_UNINVENTORIED' });
        assert.ok(origin.state.secureCollections.has(key));
        assert.equal(origin.state.inventory.length, 1);
        origin.close();

        const failures = realNativeHandler(syntheticInfoGate, {
            folder: origin.folder, secureCollections: origin.state.secureCollections,
            beforeDeleteCollection: async () => { throw Error('synthetic delete failure'); },
        });
        await failures.sites.reconcileSessionCredentials();
        assert.equal(failures.state.inventory.length, 1);
        assert.ok(failures.state.secureCollections.has(key));
        assert.equal(failures.state.attemptRecord.activated, 0);
        failures.close();

        const restarted = realNativeHandler(syntheticInfoGate, {
            folder: origin.folder, secureCollections: origin.state.secureCollections,
        });
        await restarted.sites.reconcileSessionCredentials();
        assert.equal(restarted.state.inventory.length, 0);
        assert.ok(!restarted.state.secureCollections.has(key));
        assert.ok(restarted.state.secureCollections.has(unknown));
        assert.equal(await restarted.sites.getStoredCurrentSiteId(), '');
        assert.equal(restarted.state.logins, 0);
    });

    test('P0.4 startup retries retirement when the process loses the deletion ACK', async () => {
        const origin = realNativeHandler(syntheticInfoGate, {
            sqliteFault: kind => kind === 'activation' ? 'reject-before-commit' : undefined,
        });
        const attempt = await startSyntheticAttempt(origin.sites);
        await assert.rejects(origin.accept(syntheticCallback, attempt), /desconhecido/i);
        origin.close();
        const interrupted = realNativeHandler(syntheticInfoGate, {
            folder: origin.folder, secureCollections: origin.state.secureCollections,
            beforeDeleteCollection: async key => {
                origin.state.secureCollections.delete(key);
                throw Error('synthetic deletion applied, ACK lost');
            },
        });
        await interrupted.sites.reconcileSessionCredentials();
        assert.equal(interrupted.state.secureCollections.size, 0);
        assert.equal(interrupted.state.inventory.length, 1);
        interrupted.close();
        const restarted = realNativeHandler(syntheticInfoGate, {
            folder: origin.folder, secureCollections: origin.state.secureCollections,
        });
        await restarted.sites.reconcileSessionCredentials();
        assert.equal(restarted.state.inventory.length, 0);
        assert.equal(restarted.state.secureCollections.size, 0);
    });

    test('P0.4 logout retains saved account and same-account replacement retires only the old generation', async () => {
        const origin = realNativeHandler(syntheticInfoGate);
        const first = await startSyntheticAttempt(origin.sites);
        await origin.accept(syntheticCallback, first);
        await origin.sites.removeStoredCurrentSite();
        const generation = origin.state.attemptRecord.generation;
        origin.close();
        const reopened = realNativeHandler(syntheticInfoGate, {
            folder: origin.folder, secureCollections: origin.state.secureCollections,
        });
        await reopened.sites.reconcileSessionCredentials();
        assert.equal(await reopened.sites.getStoredCurrentSiteId(), '');
        assert.ok(reopened.state.secureCollections.has('ifrn-session-' + first.attemptId));
        const next = await startSyntheticAttempt(reopened.sites, syntheticOwner, 'next-epoch');
        assert.ok(next.generation > generation);
        await reopened.accept(syntheticCallback, next);
        reopened.close();
        const final = realNativeHandler(syntheticInfoGate, {
            folder: origin.folder, secureCollections: origin.state.secureCollections,
        });
        await final.sites.reconcileSessionCredentials();
        assert.deepEqual([...final.state.secureCollections.keys()], ['ifrn-session-' + next.attemptId]);
        assert.equal(final.state.attemptRecord.attemptId, next.attemptId);
    });

    test('P0.4 real SecureStorage bridge requires the native receipt and complete readback', async () => {
        const storagePath = 'src/MoodleIFRN/services_mobile/ifrn-session-storage.ts';
        const data = { token: 'SYNTHETIC_A', privateToken: '' };
        let receipt;
        let stored = {};
        const calls = [];
        const { storeIfrnSessionDurable } = loadCommonJS(storagePath, {
            require: () => ({ CoreNative: { plugin: () => undefined } }),
            globalThis: {
                cordova: { exec(success, _reject, _service, action) {
                    calls.push(action);
                    success(action === 'storeDurable' ? receipt : stored);
                } },
            },
        });
        await assert.rejects(storeIfrnSessionDurable(data, 'synthetic'), /did not acknowledge/);
        assert.deepEqual(calls, ['storeDurable'], 'a legacy ACK must not be upgraded by in-memory readback');
        receipt = 'ifrn-secure-commit-v1';
        stored = { token: data.token };
        await assert.rejects(storeIfrnSessionDurable(data, 'synthetic'), /incomplete credential/);
        stored = data;
        await storeIfrnSessionDurable(data, 'synthetic');
        assert.deepEqual(calls, ['storeDurable', 'storeDurable', 'get', 'storeDurable', 'get']);
    });
}

// P0.4 V4 visible quarantine and V5.6 SQLite PRAGMA tests (always active)
{
    test('P0.4 V4 can complete the first course SSO without an existing WebView epoch', async () => {
        const native = realNativeHandler(() => ({ promise: Promise.resolve({
            siteurl: 'https://academico.ava.ifrn.edu.br', username: 'synthetic-owner',
        }) }));
        const { MoodleSiteService, state } = loadService({ coreHandler: native.accept, coreSites: native.sites });
        const service = Object.create(MoodleSiteService.prototype);
        service.courseOAuthBrowserSubscriptions = [];
        const session = state().session;
        session.delete('ifrn_moodle_session_epoch');
        const flow = service.openCourseOAuthInApp({ siteUrl: 'https://academico.ava.ifrn.edu.br', config: {} });
        await new Promise(resolve => setImmediate(resolve));
        state().subscriptions.get('beforeload')({ url: 'moodlemobile://token=synthetic-a' });
        await flow;
        const epoch = session.get('ifrn_moodle_session_epoch');
        assert.match(epoch, /^\d+$/);
        assert.equal(native.state.attemptRecord.epoch, epoch);
        assert.equal(native.state.attemptRecord.activated, 1);
        assert.equal(native.state.logins, 1);
        assert.equal(native.state.lastNavigation?.params?.redirectPath, '/login/moodle-open-course');
        assert.equal(native.state.lastNavigation?.params?.redirectOptions?.params?.courseId, 4022);
        assert.equal(native.state.lastNavigation?.params?.urlToOpen, 'https://academico.ava.ifrn.edu.br/course/view.php?id=4022');
    });

    test('P0.4 V4 lost COMMIT ACK escapes the actual SSO handler even when CoreConfig never settles', async () => {
        const native = realNativeHandler(() => ({ promise: Promise.resolve({
            siteurl: 'https://academico.ava.ifrn.edu.br', username: 'synthetic-owner',
        }) }), { sqliteFault: kind => kind === 'activation' ? 'lost-ack' : undefined });
        let cleanupCalls = 0;
        const { MoodleSiteService, state } = loadService({
            coreHandler: native.accept, coreSites: native.sites,
            deleteConfig: () => { cleanupCalls++; return new Promise(() => {}); },
        });
        const service = Object.create(MoodleSiteService.prototype);
        service.courseOAuthBrowserSubscriptions = [];
        const flow = assert.rejects(service.openCourseOAuthInApp({
            siteUrl: 'https://academico.ava.ifrn.edu.br', config: {},
        }), /resultado da publicação Moodle desconhecido/i);
        await new Promise(resolve => setImmediate(resolve));
        state().subscriptions.get('beforeload')({ url: 'moodlemobile://token=synthetic-a' });
        let timeout;
        try {
            await Promise.race([flow, new Promise((_, reject) => {
                timeout = setTimeout(() => reject(Error('SSO remained blocked behind CoreConfig')), 1200);
            })]);
        } finally {
            clearTimeout(timeout);
        }
        assert.equal(service.courseSessionQuarantined, true);
        assert.equal(cleanupCalls, 0);
        assert.equal(native.state.logins, 0);
        assert.equal(native.state.navigations, 0);
        assert.equal(native.state.attemptRecord.activated, 1, 'COMMIT was applied before the synthetic ACK loss');
        assert.equal(state().browserClosed, true);
        await assert.rejects(service.startSuapOAuthLogin(), /desconhecido/);
        assert.equal(await service.resumePendingOAuthCourse(), false);
    });

    test('P0.4 V4 handles a rejected CoreConfig cleanup and preserves an ordinary SSO failure', async () => {
        let cleanupCalls = 0;
        const { MoodleSiteService, state } = loadService({
            acceptToken: async () => { throw Error('Synthetic rejected token'); },
            deleteConfig: async () => { cleanupCalls++; throw Error('Synthetic CoreConfig error'); },
        });
        const service = Object.create(MoodleSiteService.prototype);
        service.courseOAuthBrowserSubscriptions = [];
        const flow = assert.rejects(service.openCourseOAuthInApp({
            siteUrl: 'https://academico.ava.ifrn.edu.br', config: {},
        }), /validar a conexão automática deste curso/);
        await new Promise(resolve => setImmediate(resolve));
        state().subscriptions.get('beforeload')({ url: 'moodlemobile://token=synthetic-a' });
        await flow;
        assert.equal(cleanupCalls, 1);
        assert.equal(service.courseSessionQuarantined, false);
        assert.equal(state().browserClosed, true);
    });

    test('P0.4 V5.6 SQLiteDB test double reproduces getRecordSql LIMIT 0, 1 rejection on PRAGMA', async () => {
        const native = realNativeHandler(() => ({ promise: Promise.resolve({
            siteurl: 'https://academico.ava.ifrn.edu.br', username: 'synthetic-owner',
        }) }));
        await assert.rejects(
            () => native.db.getRecordSql('PRAGMA synchronous'),
            /near "LIMIT": syntax error/i,
        );
        assert.ok(native.state.executedSql.includes('PRAGMA synchronous LIMIT 0, 1'));

        await assert.rejects(
            () => native.db.getRecordSql('PRAGMA journal_mode'),
            /near "LIMIT": syntax error/i,
        );
        assert.ok(native.state.executedSql.includes('PRAGMA journal_mode LIMIT 0, 1'));
    });

    test('P0.4 V5.6 beginSessionAttempt queries PRAGMA without LIMIT and fails closed on non-durable SQLite settings', async () => {
        const durable = realNativeHandler(() => ({ promise: Promise.resolve({
            siteurl: 'https://academico.ava.ifrn.edu.br', username: 'synthetic-owner',
        }) }));
        const attempt = await durable.sites.beginSessionAttempt(
            'synthetic-owner',
            'synthetic-epoch',
            () => true,
            username => username === 'synthetic-owner',
            'https://academico.ava.ifrn.edu.br',
        );
        assert.equal(attempt.state, 'pending');
        assert.ok(durable.state.executedSql.includes('PRAGMA synchronous'));
        assert.ok(durable.state.executedSql.includes('PRAGMA journal_mode'));
        assert.equal(
            durable.state.executedSql.some(sql => /^PRAGMA\b/i.test(sql) && /\bLIMIT\b/i.test(sql)),
            false,
        );

        const nonDurableSync = realNativeHandler(() => ({ promise: Promise.resolve({
            siteurl: 'https://academico.ava.ifrn.edu.br', username: 'synthetic-owner',
        }) }), { setupPragmas: ['PRAGMA synchronous=NORMAL;'] });
        await assert.rejects(
            () => nonDurableSync.sites.beginSessionAttempt(
                'synthetic-owner',
                'synthetic-epoch',
                () => true,
                username => username === 'synthetic-owner',
                'https://academico.ava.ifrn.edu.br',
            ),
            /não confirmou uma configuração durável/i,
        );
        assert.equal(nonDurableSync.state.attemptRecord, undefined);

        const nonDurableJournal = realNativeHandler(() => ({ promise: Promise.resolve({
            siteurl: 'https://academico.ava.ifrn.edu.br', username: 'synthetic-owner',
        }) }), { setupPragmas: ['PRAGMA journal_mode=MEMORY;'] });
        await assert.rejects(
            () => nonDurableJournal.sites.beginSessionAttempt(
                'synthetic-owner',
                'synthetic-epoch',
                () => true,
                username => username === 'synthetic-owner',
                'https://academico.ava.ifrn.edu.br',
            ),
            /não confirmou uma configuração durável/i,
        );
        assert.equal(nonDurableJournal.state.attemptRecord, undefined);
    });
}
