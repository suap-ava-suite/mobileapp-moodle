// MoodleIFRN — Tratamento autenticado do retorno SSO Moodle (moodlemobile://token=...) vinculado a CoreSitesSessionAttempt.
// Mantém src/core/services/urlschemes.ts livre de modificações P0.4 usando apenas APIs públicas do núcleo Moodle.

import { CoreError } from '@classes/errors/error';
import { CoreLoginHelper, CoreLoginSSOData } from '@features/login/services/login-helper';
import { CoreErrorHelper } from '@services/error-helper';
import { CoreNavigator, CoreRedirectPayload } from '@services/navigator';
import { CoreLoadings } from '@services/overlays/loadings';
import { CoreSites } from '@services/sites';
import { CoreCustomURLSchemes, CoreCustomURLSchemesHandleError } from '@services/urlschemes';
import { ApplicationInit, Translate } from '@singletons';
import { CoreSSO } from '@static/sso';
import { CoreUrl } from '@static/url';
import { CoreSitesSessionAttempt } from './ifrn-session-isolation';

let activeSsoAttemptId: string | undefined;

/**
 * Processa um callback moodlemobile://token=... sob o lease de tentativa P0.4,
 * garantindo assertSessionAttemptCurrent em cada fronteira assíncrona antes de publicar ou navegar.
 */
export async function handleIfrnSessionSSOCallback(
    url: string,
    sessionAttempt: CoreSitesSessionAttempt,
): Promise<void> {
    const assertAttempt = (): void => {
        CoreSites.assertSessionAttemptCurrent(sessionAttempt);
    };

    assertAttempt();
    if (!CoreCustomURLSchemes.isCustomURL(url)) {
        throw new CoreCustomURLSchemesHandleError(new CoreError(Translate.instant('core.login.invalidsite')));
    }
    if (!CoreCustomURLSchemes.isCustomURLToken(url)) {
        throw new CoreError('A tentativa de sessão requer um retorno de autenticação Moodle.');
    }

    const urlWithoutScheme = CoreCustomURLSchemes.removeCustomURLScheme(url).trim();
    if (!urlWithoutScheme || /^\/?(#.*)?\/?$/.test(urlWithoutScheme)) {
        throw new CoreCustomURLSchemesHandleError(new CoreError(Translate.instant('core.login.invalidsite')));
    }

    url = CoreUrl.decodeURIComponent(url);
    await ApplicationInit.donePromise;
    assertAttempt();

    url = url.replace(/\/?(#.*)?\/?$/, '');

    const modal = await CoreLoadings.show();
    try {
        assertAttempt();
    } catch (error) {
        await modal.dismiss();
        throw error;
    }

    let data: (CoreLoginSSOData & { isSSOToken?: boolean }) | undefined;
    let ssoStarted = false;
    try {
        if (activeSsoAttemptId === sessionAttempt.attemptId) {
            throw new CoreCustomURLSchemesHandleError('Duplicated');
        }
        activeSsoAttemptId = sessionAttempt.attemptId;
        CoreSSO.startSSOAuthentication();
        ssoStarted = true;

        const encodedToken = CoreCustomURLSchemes.removeCustomURLTokenScheme(url).replace(/\/?#?\/?$/, '');
        let decoded: string;
        try {
            decoded = atob(encodedToken);
        } catch (err) {
            throw new CoreCustomURLSchemesHandleError(new CoreError(Translate.instant('core.login.invalidsite'), {
                debug: {
                    code: 'errordecodingparameter',
                    details: `Error decoding SSO parameter: ${CoreErrorHelper.getErrorMessageFromError(err)}`,
                },
            }));
        }

        const validated = await CoreLoginHelper.validateBrowserSSOLogin(decoded);
        data = { ...validated, isSSOToken: true };
        assertAttempt();
        if (!data.isSSOToken || !data.token) {
            throw new CoreError('O retorno informado não pertence ao SSO Moodle.');
        }
    } catch (error) {
        await modal.dismiss();
        if (ssoStarted && activeSsoAttemptId === sessionAttempt.attemptId) {
            activeSsoAttemptId = undefined;
            if (CoreSites.isSessionAttemptCurrent(sessionAttempt)) {
                CoreSSO.finishSSOAuthentication();
            }
        }
        throw error;
    }

    try {
        const isValid = await CoreLoginHelper.isSiteUrlAllowed(data.siteUrl);
        assertAttempt();
        if (!isValid) {
            throw Translate.instant('core.errorurlschemeinvalidsite');
        }

        if (!/^https?:\/\//.test(data.siteUrl)) {
            const result = await CoreSites.checkSite(data.siteUrl, undefined, 'URL scheme create site');
            assertAttempt();
            data.siteUrl = result.siteUrl;
            await CoreSites.checkApplication(result.config);
            assertAttempt();
        }

        await CoreSites.newSite(
            data.siteUrl,
            data.token,
            data.privateToken,
            true,
            CoreLoginHelper.getOAuthIdFromParams(data.ssoUrlParams),
            sessionAttempt,
        );
        assertAttempt();

        void CoreNavigator.navigateToSiteHome({
            params: <CoreRedirectPayload> {
                redirectPath: data.redirectPath,
                redirectOptions: data.redirectOptions,
                urlToOpen: data.urlToOpen,
            },
        });
    } catch (error) {
        if (CoreErrorHelper.isCanceledError(error)) {
            return;
        }
        if (!error || !CoreErrorHelper.getErrorMessageFromError(error)) {
            throw new CoreCustomURLSchemesHandleError(new CoreError(Translate.instant('core.login.invalidsite')));
        }
        throw new CoreCustomURLSchemesHandleError(error, data);
    } finally {
        await modal.dismiss();
        if (ssoStarted && activeSsoAttemptId === sessionAttempt.attemptId) {
            activeSsoAttemptId = undefined;
            if (data?.isSSOToken && CoreSites.isSessionAttemptCurrent(sessionAttempt)) {
                CoreSSO.finishSSOAuthentication();
            }
        }
    }
}
