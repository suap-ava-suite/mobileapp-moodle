/* !
 * app-utils.ts
 * ----------------------------------------------------------------------------
 * Utilitários de UI compartilhados pelo App:
 * - descobrir pasta dos assets (logo, pages/*.html)
 * - escapeHtml / iniciais do nome
 * - clonar <template id="tpl-…">
 * - fetchText de partials HTML
 * - URL de volta ao login IFRN
 */
import { App, postIfrnHostMessage } from './namespace';

    /**
     * Base onde estão pages/, static/, etc.
     * Usa a pasta do script mobilemoodle.js quando o encontra.
     *
     * @returns URL base do script ou da página. Se a URL não puder ser resolvida, retorna /mobilemoodle/.
     */
    function resolveAssetBase(): string {
        const scripts = document.getElementsByTagName('script');

        for (let i = scripts.length - 1; i >= 0; i -= 1) {
            const src = scripts[i].src || '';

            if (src.indexOf('/mobilemoodle.js') !== -1) {
                return src.replace(/\/mobilemoodle\.js(?:\?.*)?$/i, '/');
            }
        }

        try {
            return new URL('./', window.location.href).href;
        } catch {
            return '/mobilemoodle/';
        }
    }

    /**
     * Converte o valor em texto e escapa &, <, > e aspas duplas para inserção de texto em HTML.
     *
     * @param value Valor a converter. null e undefined produzem uma string vazia.
     * @returns Texto com os caracteres escapados.
     */
    function escapeHtml(value: unknown): string {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    /**
     * Gera a inicial exibida no avatar quando não há foto.
     *
     * @param name Nome a converter em texto e aparar.
     * @returns Primeiro caractere em maiúscula ou U se o valor for falso ou o texto estiver vazio.
     */
    function initials(name: unknown): string {
        const letters = String(name || 'U').trim().charAt(0).toUpperCase();

        return letters || 'U';
    }

    /**
     * Clona o conteúdo de um <template> da página ou de um parcial.
     *
     * @param id Identificador do template no DOM.
     * @returns Cópia do fragmento, ou null se o elemento não for encontrado.
     */
    function cloneTemplate(id: string): DocumentFragment | null {
        const tpl = document.getElementById(id) as HTMLTemplateElement | null;

        if (!tpl) {
            return null;
        }

        return tpl.content.cloneNode(true) as DocumentFragment;
    }

    /**
     * Busca o HTML de um parcial sem enviar credenciais, com abortamento da requisição após 10 segundos.
     * A promessa rejeita em caso de falha da requisição, status HTTP sem sucesso ou falha na leitura do corpo.
     *
     * @param url Endereço do parcial a carregar.
     * @returns Promessa com o corpo da resposta em texto.
     */
    async function fetchText(url: string): Promise<string> {
        const controller = new AbortController();
        const timer = window.setTimeout(() => {
            controller.abort();
        }, 10000);

        try {
            const response = await fetch(url, {
                credentials: 'omit',
                cache: 'no-cache',
                signal: controller.signal,
            });

            if (!response.ok) {
                throw new Error('Falha ao carregar interface (' + response.status + ').');
            }

            return response.text();
        } finally {
            window.clearTimeout(timer);
        }
    }

    /**
     * URL do app Ionic (PathLocationStrategy).
     * O painel mobilemoodle usa hash (#/painel); o Moodle Mobile/Ionic NÃO —
     * rotas Ionic são path reais: /login/..., não /#/login/...
     */
    function resolveIonicAppUrl(routePath: string): string {
        const path = routePath.startsWith('/') ? routePath : `/${routePath}`;

        try {
            const url = new URL(`..${path}`, App.ASSET_BASE || window.location.href);

            url.hash = '';
            url.search = '';

            return url.toString();
        } catch {
            return path;
        }
    }

    /** Volta um nível (www/) e abre o Marketplace, a única porta de autenticação. */
    function resolveLoginUrl(): string {
        return resolveIonicAppUrl('/login/marketplace-ifrn');
    }

    /** Agenda uma autoinscrição no Painel AVA usando a sessão web já autenticada. */
    function resolvePainelEnrolUrl(courseId: number | string, ambienteId: number | string = 2): string {
        const id = Number(courseId);
        const envId = Number(ambienteId);

        if (Number.isFinite(id) && id > 0 && Number.isFinite(envId) && envId > 0) {
            sessionStorage.setItem(
                'ifrn_painel_pending_enrol',
                JSON.stringify({ courseId: id, ambienteId: envId }),
            );
        }

        return resolveIonicAppUrl('/login/painel-enrol');
    }

    /**
     * Abre a rota Ionic que estabelece sessão Moodle e abre o courseid nativo.
     * courseId/siteUrl/courseName ficam em sessionStorage (mesma origem) para
     * sobreviver ao OAuth / reload — o usuário não precisa clicar de novo.
     *
     * siteUrl deve ser a origem real do viewurl (nunca mock 127.0.0.1:8002).
     */
    function resolveMoodleOpenUrl(courseId: number | string, courseName?: string, siteUrl?: string): string {
        const id = Number(courseId);

        if (Number.isFinite(id) && id > 0) {
            try {
                // eslint-disable-next-line no-console
                console.log('[IFRN-COURSE] courseId recebido do Painel =', id);

                sessionStorage.setItem(
                    'ifrn_moodle_pending_open_course',
                    JSON.stringify({
                        courseId: id,
                        courseName: courseName || undefined,
                        siteUrl: siteUrl || undefined,
                    }),
                );

                // Mantém a última origem Moodle real para o logout web completo.
                // Essa chave não contém token/cookie/PII; somente a origem HTTPS.
                if (siteUrl && /^https:\/\//i.test(siteUrl)) {
                    sessionStorage.setItem('ifrn_moodle_last_site_url', new URL(siteUrl).origin);
                }
            } catch {
                // Ignora cota de armazenamento.
            }
        }

        return resolveIonicAppUrl('/login/moodle-open-course');
    }

    function openMoodleCourse(courseId: number | string, courseName?: string, siteUrl?: string): void {
        const id = Number(courseId);

        if (!Number.isFinite(id) || id <= 0) {
            return;
        }

        // A shell decide qual tentativa aceita. O iframe não pode sobrescrever
        // o pendente de uma abertura em andamento antes do bloqueio de cliques.
        const bridge = (window.parent as unknown as {
            MoodleIfrnBridge?: { openCourse?: (id: number, name?: string, url?: string) => void };
        })?.MoodleIfrnBridge;
        if (window.parent && window.parent !== window) {
            if (bridge?.openCourse) {
                bridge.openCourse(id, courseName, siteUrl);
            } else {
                postIfrnHostMessage({ type: 'MOODLE_IFRN_OPEN_COURSE', courseId: id, courseName, siteUrl });
            }

            return;
        }

        try {
            // eslint-disable-next-line no-console
            console.log('[IFRN-COURSE] courseId recebido do Painel =', id);

            sessionStorage.setItem(
                'ifrn_moodle_pending_open_course',
                JSON.stringify({
                    courseId: id,
                    courseName: courseName || undefined,
                    siteUrl: siteUrl || undefined,
                }),
            );

            if (siteUrl && /^https:\/\//i.test(siteUrl)) {
                sessionStorage.setItem('ifrn_moodle_last_site_url', new URL(siteUrl).origin);
            }
        } catch {
            // Ignora cota de armazenamento.
        }

        window.location.assign(resolveMoodleOpenUrl(id, courseName, siteUrl));
    }

    function openPainelEnrol(courseId: number | string, ambienteId: number | string = 2): void {
        const id = Number(courseId);
        const envId = Number(ambienteId);

        if (Number.isFinite(id) && id > 0 && Number.isFinite(envId) && envId > 0) {
            try {
                sessionStorage.setItem(
                    'ifrn_painel_pending_enrol',
                    JSON.stringify({ courseId: id, ambienteId: envId }),
                );
            } catch {
                // Ignora cota de armazenamento.
            }
        }

        const bridge = (window.parent as unknown as {
            MoodleIfrnBridge?: { openEnrol?: (id: number, env: number) => void };
        })?.MoodleIfrnBridge;
        if (window.parent && window.parent !== window && bridge?.openEnrol) {
            bridge.openEnrol(id, envId);

            return;
        }

        if (window.parent && window.parent !== window) {
            postIfrnHostMessage({
                type: 'MOODLE_IFRN_OPEN_ENROL',
                courseId: id,
                ambienteId: envId,
            });

            return;
        }

        window.location.assign(resolvePainelEnrolUrl(id, envId));
    }

    App.ASSET_BASE = resolveAssetBase();
    App.resolveLoginUrl = resolveLoginUrl;
    App.resolvePainelEnrolUrl = resolvePainelEnrolUrl;
    App.resolveMoodleOpenUrl = resolveMoodleOpenUrl;
    App.openMoodleCourse = openMoodleCourse;
    App.openPainelEnrol = openPainelEnrol;
    App.escapeHtml = escapeHtml;
    App.initials = initials;
    App.cloneTemplate = cloneTemplate;
    App.fetchText = fetchText;
