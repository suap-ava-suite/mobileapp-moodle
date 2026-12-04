/* eslint-disable header/header */

import { createComponent, type ApplicationRef, type ComponentRef, type EnvironmentInjector } from '@angular/core';
import { IfrnCourseLoadingComponent } from '../moodle-course/ifrn-course-loading.component';

// Transição de curso IFRN renderizada pela aplicação Angular já inicializada.

const HANDOFF_PENDING_KEY = 'ifrn_course_handoff_pending';
const HANDOFF_ID = 'ifrn-handoff-loading';
const HANDOFF_LOGO_PATH = 'mobilemoodle/static/theme/ifrn/img/splash-logo.png';

interface HandoffOptions {
    courseName?: string;
    message?: string;
    onCancel: () => void;
}

let handoffComponent: ComponentRef<IfrnCourseLoadingComponent> | undefined;
let handoffApplication: ApplicationRef | undefined;

/**
 * O overlay de handoff intencionalmente não é restaurado na inicialização do app.
 *
 * @returns Se um handoff de curso pendente deve ser restaurado na inicialização.
 */
export function shouldShowCourseHandoffOnBoot(): boolean {
    return false;
}

/**
 * Monta um overlay Angular na aplicação existente; chamadas repetidas apenas o atualizam.
 *
 * @param applicationRef Referência da aplicação Angular existente.
 * @param environmentInjector Injector pertencente à aplicação Angular existente.
 * @param options Rótulo do curso e callback seguro de cancelamento.
 */
export function showHandoffLoading(
    applicationRef: ApplicationRef,
    environmentInjector: EnvironmentInjector,
    options: HandoffOptions,
): void {
    document.documentElement.classList.add('ifrn-native-handoff');

    if (handoffComponent) {
        handoffComponent.setInput('courseName', options.courseName || '');
        if (options.message) {
            handoffComponent.setInput('message', options.message);
        }
        handoffComponent.setInput('logoUrl', getHandoffLogoUrl());
        handoffComponent.setInput('showCancel', false);
        handoffComponent.setInput('onCancel', options.onCancel);
        handoffComponent.changeDetectorRef.detectChanges();

        return;
    }

    const host = document.createElement('ifrn-course-loading');
    host.id = HANDOFF_ID;

    let component: ComponentRef<IfrnCourseLoadingComponent> | undefined;
    try {
        component = createComponent(IfrnCourseLoadingComponent, {
            environmentInjector,
            hostElement: host,
        });
        component.setInput('courseName', options.courseName || '');
        if (options.message) {
            component.setInput('message', options.message);
        }
        component.setInput('logoUrl', getHandoffLogoUrl());
        component.setInput('showCancel', false);
        component.setInput('onCancel', options.onCancel);
        component.setInput('timingStartedAt', performance.now());
        applicationRef.attachView(component.hostView);
        (document.body || document.documentElement).appendChild(host);
        component.changeDetectorRef.detectChanges();
        handoffComponent = component;
        handoffApplication = applicationRef;
    } catch {
        if (component) {
            try {
                applicationRef.detachView(component.hostView);
            } catch {
                // A view pode não ter sido anexada se a criação falhou no início.
            }
            try {
                component.destroy();
            } catch {
                // Não impedir a navegação nativa do curso se o teardown do Angular falhar.
            }
        }
        host.remove?.();
        document.documentElement.classList.remove('ifrn-native-handoff');
        // Mantém este recurso visual em modo fail-open: ele nunca deve bloquear o próprio curso.
        // eslint-disable-next-line no-console
        console.warn('[IFRN-COURSE-LOADING] Angular cover unavailable; continuing course navigation.');
    }
}

/**
 * Resolve o logotipo de splash IFRN existente em relação ao documento Cordova ativo.
 *
 * @returns URL resolvida do logotipo, ou seu caminho relativo se o base URI estiver indisponível.
 */
function getHandoffLogoUrl(): string {
    try {
        return new URL(HANDOFF_LOGO_PATH, document.baseURI).toString();
    } catch {
        return HANDOFF_LOGO_PATH;
    }
}

/** Destrói a view Angular e libera seu host quando o curso fica pronto ou a tentativa termina. */
export function hideHandoffLoading(): void {
    const component = handoffComponent;
    const application = handoffApplication;
    handoffComponent = undefined;
    handoffApplication = undefined;

    if (component) {
        try {
            application?.detachView(component.hostView);
        } catch {
            // A view pode já ter sido desanexada pelo Angular durante o encerramento da aplicação.
        } finally {
            component.destroy();
        }
    }

    document.documentElement.classList.remove('ifrn-native-handoff');
    try {
        sessionStorage.removeItem(HANDOFF_PENDING_KEY);
    } catch {
        // O armazenamento pode estar indisponível em WebViews restritas.
    }
}
