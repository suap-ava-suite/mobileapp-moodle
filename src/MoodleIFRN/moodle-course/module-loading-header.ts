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

import { ApplicationRef, ComponentRef, EnvironmentInjector, Type, createComponent } from '@angular/core';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';

/**
 * Seletores das 21 telas nativas de índice de conteúdos/atividades que usam `core-course-module-info`
 * (excluindo explicitamente todas as telas de `mod_quiz`, que mantêm seu cabeçalho próprio).
 */
export const NON_QUIZ_MODULE_INDEX_TAGS = [
    'page-addon-mod-assign-index',
    'page-addon-mod-bbb-index',
    'page-addon-mod-book-index',
    'page-addon-mod-chat-index',
    'page-addon-mod-choice-index',
    'page-addon-mod-data-index',
    'page-addon-mod-feedback-index',
    'page-addon-mod-folder-index',
    'page-addon-mod-forum-index',
    'page-addon-mod-glossary-index',
    'page-addon-mod-h5pactivity-index',
    'page-addon-mod-imscp-index',
    'page-addon-mod-lesson-index',
    'page-addon-mod-lti-index',
    'page-addon-mod-page-index',
    'page-addon-mod-resource-index',
    'page-addon-mod-scorm-index',
    'page-addon-mod-survey-index',
    'page-addon-mod-url-index',
    'page-addon-mod-wiki-index',
    'page-addon-mod-workshop-index',
] as const;

export const NON_QUIZ_MODULE_INDEX_SELECTOR = NON_QUIZ_MODULE_INDEX_TAGS
    .map((tag) => `${tag}:not(.ion-page-hidden)`)
    .join(', ');

const READY_MODULE_HEADER_SELECTOR =
    'core-course-module-info ifrn-course-header[data-header-ready="true"][data-module-context="true"]';
const LOADING_HEADER_HOST_CLASS = 'ifrn-module-loading-header';

export interface IfrnHeaderComponentInputs {
    courseId: number;
    courseTitle: string;
    showBreadcrumb: boolean;
    moduleContext: boolean;
}

export interface ModuleLoadingHeaderDeps {
    doc: Document;
    router: Pick<Router, 'url' | 'events'>;
    applicationRef: Pick<ApplicationRef, 'attachView' | 'detachView'>;
    environmentInjector: EnvironmentInjector;
    isCurrentSiteIfrn: () => boolean;
    loadHeaderComponent?: () => Promise<Type<IfrnHeaderComponentInputs>>;
}

/**
 * Extrai o `courseId` da URL de um curso (`/course/:id`) ou módulo (`/mod_<tipo>/:courseId/:cmId`),
 * aceitando também o parâmetro de query `courseId`.
 *
 * @param url URL atual do roteador Angular.
 * @returns ID numérico positivo do curso ou `0`.
 */
export function extractCourseIdFromUrl(url: string): number {
    if (!url) {
        return 0;
    }

    const [cleanPath, query = ''] = url.split(/[?#]/);
    const modMatch = cleanPath.match(/\/mod_[a-z0-9_]+\/(\d+)(?:\/|$)/i);
    if (modMatch) {
        const parsed = Number(modMatch[1]);
        if (Number.isSafeInteger(parsed) && parsed > 0) {
            return parsed;
        }
    }

    const courseMatch = cleanPath.match(/\/course(?:\/deep)*\/(\d+)(?:\/|$)/i);
    if (courseMatch) {
        const parsed = Number(courseMatch[1]);
        if (Number.isSafeInteger(parsed) && parsed > 0) {
            return parsed;
        }
    }

    if (query) {
        const paramMatch = query.match(/(?:^|&)courseId=(\d+)(?:&|$)/i);
        if (paramMatch) {
            const parsed = Number(paramMatch[1]);
            if (Number.isSafeInteger(parsed) && parsed > 0) {
                return parsed;
            }
        }
    }

    return 0;
}

/**
 * Verifica se a URL pertence a um módulo/atividade fora de `mod_quiz`.
 *
 * @param url URL a avaliar.
 * @returns `true` quando é uma rota de atividade não-quiz.
 */
export function isNonQuizModuleUrl(url: string): boolean {
    const cleanPath = (url || '').split(/[?#]/)[0];

    return /\/mod_(?!quiz(?:\/|$))[a-z0-9_]+\/\d+/i.test(cleanPath);
}

const IFRN_H5P_FS_STYLE_ID = 'ifrn-h5p-fullscreen-safe-area';
const IFRN_H5P_FS_INNER_CLASS = 'ifrn-fs-inner-padded';
const IFRN_H5P_FS_CSS = [
    '.h5p-iframe-wrapper.h5p-fullscreen,',
    '.h5p-iframe-wrapper.h5p-semi-fullscreen,',
    '.h5p-container.h5p-fullscreen,',
    '.h5p-container.h5p-semi-fullscreen {',
    '    box-sizing: border-box !important;',
    '    padding-top: var(--ifrn-h5p-fs-top, 20px) !important;',
    '    padding-bottom: var(--ifrn-h5p-fs-bottom, 0px) !important;',
    '    padding-left: var(--ifrn-h5p-fs-left, 0px) !important;',
    '    padding-right: var(--ifrn-h5p-fs-right, 0px) !important;',
    '    background-color: var(--ifrn-h5p-fs-bg, #ffffff) !important;',
    '}',
].join('\n');

/**
 * Injeta o espaçamento seguro superior (barra de status/recorte + 20px de respiro)
 * dentro do iframe H5P same-origin quando entra em tela cheia nativa (`requestFullscreen`),
 * evitando que a barra do Livro Interativo fique colada no topo da tela.
 *
 * @param doc Documento principal do aplicativo.
 * @param iframe Elemento iframe que entrou em tela cheia.
 * @returns Verdadeiro se o estilo foi aplicado diretamente ao documento interno do iframe.
 */
export function applyH5pFullscreenSafeArea(doc: Document, iframe: Element | null): boolean {
    if (!iframe || iframe.tagName?.toUpperCase() !== 'IFRAME') {
        return false;
    }

    try {
        const innerDoc = (iframe as HTMLIFrameElement).contentDocument;
        if (!innerDoc?.head || !innerDoc.documentElement) {
            return false;
        }

        const win = doc.defaultView;
        const rootStyle = win && typeof win.getComputedStyle === 'function'
            ? win.getComputedStyle(doc.documentElement)
            : null;
        const readInset = (name: string): string => {
            const raw = rootStyle?.getPropertyValue(name)?.trim();

            return raw || '0px';
        };

        const isDark = doc.documentElement.classList.contains('dark')
            || doc.body?.classList.contains('dark')
            || doc.documentElement.classList.contains('ion-palette-dark');

        const innerRoot = innerDoc.documentElement.style;
        const topInset = readInset('--ion-safe-area-top');
        const bottomInset = readInset('--ion-safe-area-bottom');
        const leftInset = readInset('--ion-safe-area-left');
        const rightInset = readInset('--ion-safe-area-right');

        innerRoot.setProperty('--ifrn-h5p-fs-top', `calc(max(${topInset}, env(safe-area-inset-top, 0px)) + 20px)`);
        innerRoot.setProperty('--ifrn-h5p-fs-bottom', `max(${bottomInset}, env(safe-area-inset-bottom, 0px))`);
        innerRoot.setProperty('--ifrn-h5p-fs-left', `max(${leftInset}, env(safe-area-inset-left, 0px))`);
        innerRoot.setProperty('--ifrn-h5p-fs-right', `max(${rightInset}, env(safe-area-inset-right, 0px))`);
        innerRoot.setProperty('--ifrn-h5p-fs-bg', isDark ? '#121212' : '#ffffff');

        let styleEl = innerDoc.getElementById(IFRN_H5P_FS_STYLE_ID);
        if (!styleEl) {
            styleEl = innerDoc.createElement('style');
            styleEl.id = IFRN_H5P_FS_STYLE_ID;
            styleEl.textContent = IFRN_H5P_FS_CSS;
            innerDoc.head.appendChild(styleEl);
        }

        iframe.classList.add(IFRN_H5P_FS_INNER_CLASS);
        try {
            innerDoc.defaultView?.dispatchEvent(new Event('resize'));
        } catch {
            // Ambiente de teste sem Event/defaultView completo.
        }

        return true;
    } catch {
        // Iframe cross-origin: o fallback CSS em moodle-course.scss atua no próprio iframe:fullscreen.
        return false;
    }
}

/**
 * Mantém o cabeçalho padrão IFRN DSGOV visível imediatamente desde o primeiro frame ao abrir
 * qualquer conteúdo/atividade da disciplina (enquanto `<core-loading>` ainda não montou
 * `<core-course-module-info>`), removendo-o sem piscar assim que o cabeçalho definitivo assume.
 *
 * @param deps Dependências do shell de navegação IFRN.
 * @returns Função de limpeza para encerrar observadores e destruir componente temporário.
 */
export function installModuleLoadingHeader(deps: ModuleLoadingHeaderDeps): () => void {
    const loadHeader = deps.loadHeaderComponent
        ?? (() => import('./course-header').then((mod) => mod.IfrnCourseHeaderComponent as Type<IfrnHeaderComponentInputs>));

    let cachedHeaderComponent: Type<IfrnHeaderComponentInputs> | null = null;
    let loadingHeaderPromise: Promise<Type<IfrnHeaderComponentInputs> | null> | null = null;
    let lastKnownCourseId = extractCourseIdFromUrl(deps.router.url);
    let activePageEl: HTMLElement | null = null;
    let activeHostEl: HTMLElement | null = null;
    let activeRef: ComponentRef<IfrnHeaderComponentInputs> | null = null;
    let pageObserver: MutationObserver | null = null;
    let bodyObserver: MutationObserver | null = null;
    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    let mountGeneration = 0;
    let disposed = false;

    const cleanupMountedHeader = (): void => {
        mountGeneration++;
        if (pageObserver) {
            pageObserver.disconnect();
            pageObserver = null;
        }
        if (activePageEl) {
            activePageEl.classList.remove('ifrn-module-loading-active');
            activePageEl = null;
        }
        if (activeRef) {
            try {
                deps.applicationRef.detachView(activeRef.hostView);
                activeRef.destroy();
            } catch {
                // Ignora falhas durante destruição de página já removida.
            }
            activeRef = null;
        }
        if (activeHostEl) {
            activeHostEl.remove();
            activeHostEl = null;
        }
    };

    const resolveHeaderComponent = (): Promise<Type<IfrnHeaderComponentInputs> | null> => {
        if (cachedHeaderComponent) {
            return Promise.resolve(cachedHeaderComponent);
        }
        if (!loadingHeaderPromise) {
            loadingHeaderPromise = loadHeader()
                .then((component) => {
                    cachedHeaderComponent = component;

                    return component;
                })
                .catch(() => null)
                .finally(() => {
                    loadingHeaderPromise = null;
                });
        }

        return loadingHeaderPromise;
    };

    const findVisibleModulePage = (): HTMLElement | null => {
        const candidates = deps.doc.querySelectorAll<HTMLElement>(NON_QUIZ_MODULE_INDEX_SELECTOR);
        if (!candidates.length) {
            return null;
        }

        return candidates[candidates.length - 1];
    };

    const attachHeaderToPage = (pageEl: HTMLElement, courseId: number, HeaderComponent: Type<IfrnHeaderComponentInputs>): void => {
        if (disposed || !pageEl.isConnected || pageEl.classList.contains('ion-page-hidden')) {
            return;
        }
        if (pageEl.querySelector(READY_MODULE_HEADER_SELECTOR)) {
            cleanupMountedHeader();

            return;
        }
        if (activePageEl === pageEl && activeRef) {
            if (activeRef.instance.courseId !== courseId && courseId > 0) {
                activeRef.setInput('courseId', courseId);
                activeRef.changeDetectorRef.detectChanges();
            }

            return;
        }

        cleanupMountedHeader();

        const hostEl = deps.doc.createElement('ifrn-course-header');
        hostEl.className = LOADING_HEADER_HOST_CLASS;
        pageEl.insertBefore(hostEl, pageEl.firstChild);
        pageEl.classList.add('ifrn-module-loading-active');

        const ref = createComponent(HeaderComponent, {
            environmentInjector: deps.environmentInjector,
            hostElement: hostEl,
        });
        ref.setInput('courseId', courseId);
        ref.setInput('courseTitle', '');
        ref.setInput('showBreadcrumb', false);
        ref.setInput('moduleContext', true);
        deps.applicationRef.attachView(ref.hostView);
        ref.changeDetectorRef.detectChanges();

        activePageEl = pageEl;
        activeHostEl = hostEl;
        activeRef = ref;

        if (typeof MutationObserver === 'function') {
            pageObserver = new MutationObserver(() => {
                if (!activePageEl || !activePageEl.isConnected || activePageEl.classList.contains('ion-page-hidden')) {
                    cleanupMountedHeader();

                    return;
                }
                if (activePageEl.querySelector(READY_MODULE_HEADER_SELECTOR)) {
                    cleanupMountedHeader();
                }
            });
            pageObserver.observe(pageEl, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['class', 'data-header-ready'],
            });
        }
    };

    const sync = (urlHint?: string): void => {
        if (disposed) {
            return;
        }

        const currentUrl = urlHint || deps.router.url || '';
        const extractedCourseId = extractCourseIdFromUrl(currentUrl);
        if (extractedCourseId > 0) {
            lastKnownCourseId = extractedCourseId;
        }

        if (!deps.isCurrentSiteIfrn()) {
            cleanupMountedHeader();

            return;
        }

        // Pré-aquece o componente de cabeçalho ao entrar no curso para montagem instantânea nas atividades.
        if (extractedCourseId > 0 && !cachedHeaderComponent) {
            void resolveHeaderComponent();
        }

        const pageEl = findVisibleModulePage();
        if (!pageEl) {
            cleanupMountedHeader();

            return;
        }

        if (pageEl.querySelector(READY_MODULE_HEADER_SELECTOR)) {
            cleanupMountedHeader();

            return;
        }

        const courseId = extractedCourseId || lastKnownCourseId;
        if (courseId <= 0) {
            return;
        }

        if (cachedHeaderComponent) {
            attachHeaderToPage(pageEl, courseId, cachedHeaderComponent);

            return;
        }

        const generation = ++mountGeneration;
        void resolveHeaderComponent().then((HeaderComponent) => {
            if (disposed || generation !== mountGeneration || !HeaderComponent) {
                return null;
            }
            attachHeaderToPage(pageEl, courseId, HeaderComponent);

            return HeaderComponent;
        });
    };

    const scheduleSync = (urlHint?: string): void => {
        if (disposed) {
            return;
        }
        sync(urlHint);
        if (syncTimer) {
            clearTimeout(syncTimer);
        }
        syncTimer = setTimeout(() => {
            syncTimer = null;
            sync(urlHint);
        }, 40);
    };

    const routerSub = deps.router.events.subscribe((event) => {
        if (event instanceof NavigationStart) {
            const nextCourseId = extractCourseIdFromUrl(event.url);
            if (nextCourseId > 0) {
                lastKnownCourseId = nextCourseId;
            }
            if (isNonQuizModuleUrl(event.url) && deps.isCurrentSiteIfrn()) {
                void resolveHeaderComponent();
                scheduleSync(event.url);
            } else if (activePageEl) {
                scheduleSync(event.url);
            }

            return;
        }

        if (event instanceof NavigationEnd) {
            scheduleSync(event.urlAfterRedirects || event.url);
        }
    });

    if (typeof MutationObserver === 'function' && deps.doc.body) {
        bodyObserver = new MutationObserver((mutations) => {
            if (disposed || !deps.isCurrentSiteIfrn()) {
                return;
            }
            for (const mutation of mutations) {
                for (const node of Array.from(mutation.addedNodes)) {
                    if (node.nodeType !== 1) {
                        continue;
                    }
                    const el = node as Element;
                    const tag = el.tagName?.toLowerCase() || '';
                    if ((NON_QUIZ_MODULE_INDEX_TAGS as readonly string[]).includes(tag)
                        || el.querySelector<HTMLElement>(NON_QUIZ_MODULE_INDEX_SELECTOR) !== null) {
                        sync();

                        return;
                    }
                }
            }
        });
        bodyObserver.observe(deps.doc.body, { childList: true, subtree: true });
    }

    let trackedFullscreenIframe: Element | null = null;
    const onFullscreenChange = (): void => {
        if (trackedFullscreenIframe) {
            trackedFullscreenIframe.classList.remove(IFRN_H5P_FS_INNER_CLASS);
            trackedFullscreenIframe = null;
        }
        if (disposed || !deps.isCurrentSiteIfrn()) {
            return;
        }
        const fsEl = deps.doc.fullscreenElement
            ?? (deps.doc as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement
            ?? null;
        if (fsEl && applyH5pFullscreenSafeArea(deps.doc, fsEl)) {
            trackedFullscreenIframe = fsEl;
        }
    };
    if (typeof deps.doc.addEventListener === 'function') {
        deps.doc.addEventListener('fullscreenchange', onFullscreenChange);
        deps.doc.addEventListener('webkitfullscreenchange', onFullscreenChange);
    }

    sync();

    return () => {
        disposed = true;
        if (syncTimer) {
            clearTimeout(syncTimer);
            syncTimer = null;
        }
        if (typeof deps.doc.removeEventListener === 'function') {
            deps.doc.removeEventListener('fullscreenchange', onFullscreenChange);
            deps.doc.removeEventListener('webkitfullscreenchange', onFullscreenChange);
        }
        if (trackedFullscreenIframe) {
            trackedFullscreenIframe.classList.remove(IFRN_H5P_FS_INNER_CLASS);
            trackedFullscreenIframe = null;
        }
        routerSub.unsubscribe();
        bodyObserver?.disconnect();
        bodyObserver = null;
        cleanupMountedHeader();
    };
}
