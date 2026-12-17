import { inject, provideAppInitializer } from '@angular/core';
import { CanActivateChildFn, CanActivateFn, Router } from '@angular/router';
import { MoodleSiteService } from '@/MoodleIFRN/services_mobile/moodle-site.service';
import { readNativeSuapEntry } from './suap-entry-state';
import {
    isCourseStorageManagerRoute,
    isNativeMoodleLanding,
    resolveMessagesSearchRedirect,
} from './navigation-policy';

/** Executado antes de ativar a landing: não depende de o usuário ter aberto um curso. */
export const ifrnMainMenuGuard: CanActivateFn & CanActivateChildFn = (_route, state) => {
    const service = inject(MoodleSiteService);

    // Não liberar a gestão global nem downloads de outra disciplina por link direto.
    if (isCourseStorageManagerRoute(state.url) && service.isCurrentSiteIfrn()) {
        const match = state.url.split(/[?#]/)[0].match(/^\/main\/[^/]+\/storage\/([1-9]\d*)\/?$/);

        return !!match && service.canManageCourseDownloads(Number(match[1]));
    }

    if (typeof resolveMessagesSearchRedirect === 'function' && service.isCurrentSiteIfrn()) {
        const router = inject(Router);
        const messagesSearchUrl = resolveMessagesSearchRedirect(router?.url || '', state.url);
        if (messagesSearchUrl) {
            return router.createUrlTree([messagesSearchUrl]);
        }
    }

    if (!isNativeMoodleLanding(state.url)) {
        return true;
    }

    const recovery = service.getCourseRecoveryTarget();
    if (service.isLogoutInProgress?.()) {
        return inject(Router).createUrlTree(['/login/marketplace-ifrn']);
    }

    if (service.isIdentityMismatchPending() && recovery) {
        service.hideNativeCourseHandoff();

        return inject(Router).createUrlTree(['/login/moodle-open-course'], {
            queryParams: {
                courseId: recovery.courseId, courseName: recovery.courseName, siteUrl: recovery.siteUrl, identityOnly: true,
            },
        });
    }

    if (service.blockLandingDuringCourseResume()) {
        return false;
    }

    if (service.isNativeCourseHandoffActive()) {
        // O núcleo precisa passar pela landing para tratar course/{id}/OAuth.
        // Ela fica invisível e sem interação durante essa passagem interna.
        service.showNativeCourseHandoff();

        return true;
    }

    if (readNativeSuapEntry()) {
        return inject(Router).createUrlTree(['/login/marketplace-ifrn'], {
            queryParams: { nativeSuapReturn: true },
        });
    }

    if (service.returnToPainelOnCourseExit(false)) {
        return inject(Router).createUrlTree(['/login/painel']);
    }

    if (service.hasAuthenticatedPainel()) {
        return inject(Router).createUrlTree(['/login/painel']);
    }

    return inject(Router).createUrlTree(['/login/marketplace-ifrn'], {
        queryParams: { ifrnEntry: true },
    });
};

/** Cobre também pilhas antigas cujo Voltar aponta diretamente para a entrada. */
export const ifrnMarketplaceGuard: CanActivateFn = (route) => {
    // Login/troca de conta explícitos e retorno OAuth continuam no fluxo original.
    if (readNativeSuapEntry() || ['forceLogin', 'nativeSuapReturn', 'directSuap']
        .some(key => route.queryParamMap.get(key) === 'true')) {
        return true;
    }

    if (inject(MoodleSiteService).returnToPainelOnCourseExit(false)) {
        return inject(Router).createUrlTree(['/login/painel']);
    }

    return true;
};

/** Registro global, inclusive antes de uma sessão Moodle ser restaurada ao iniciar. */
export function provideIfrnNavigationShell(): ReturnType<typeof provideAppInitializer> {
    return provideAppInitializer(() => inject(MoodleSiteService).initializeIfrnNavigationShell());
}

/** Sessão expirada em um curso IFRN usa a ponte existente, sem a tela Reconnect. */
export const ifrnReconnectGuard: CanActivateFn = () => {
    const service = inject(MoodleSiteService);
    const recovery = service.getCourseRecoveryTarget();
    if (!recovery) {
        return service.isCurrentSiteIfrn()
            ? inject(Router).createUrlTree(['/login/marketplace-ifrn'], { queryParams: { ifrnEntry: true } })
            : true;
    }
    service.setPendingOpenCourse(recovery);
    service.hideNativeCourseHandoff();

    return inject(Router).createUrlTree(['/login/moodle-open-course'], {
        queryParams: {
            courseId: recovery.courseId,
            courseName: recovery.courseName,
            siteUrl: recovery.siteUrl,
            identityOnly: service.isIdentityMismatchPending(),
        },
    });
};
