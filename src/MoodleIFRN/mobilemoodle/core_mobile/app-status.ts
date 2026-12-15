/* !
 * app-status.ts
 * ----------------------------------------------------------------------------
 * Estados visuais enquanto a rota carrega ou falha:
 * - splash / loading enquanto os dados são carregados
 * - not found (hash inválido)
 * - erro HTTP / rede (template tpl-error-page ou fallback simples)
 */
import { App, MM } from './namespace';

    const GENERIC_ERROR_TITLE = 'Algo deu errado';
    const GENERIC_ERROR_MESSAGE = 'Não foi possível carregar os dados do painel. Tente novamente.';

    /** SVG do anel animado do splash AVA (padrão Tela de carregamento-2-Azul). */
    const SPLASH_GAUGE_SVG =
        '<div class="ava-splash__gauge" aria-hidden="true">' +
            '<svg class="ava-splash__gauge-svg" viewBox="0 0 120 120" aria-hidden="true">' +
                '<defs>' +
                    '<linearGradient id="ava-splash-gauge-grad" gradientUnits="userSpaceOnUse" x1="60" y1="6" x2="60" y2="114">' +
                        '<stop offset="0%" stop-color="#1351b4"></stop>' +
                        '<stop offset="55%" stop-color="#1351b4"></stop>' +
                        '<stop offset="100%" stop-color="#1351b4"></stop>' +
                    '</linearGradient>' +
                '</defs>' +
                '<circle class="ava-splash__gauge-track" cx="60" cy="60" r="54"></circle>' +
                '<circle class="ava-splash__gauge-arc" cx="60" cy="60" r="54"></circle>' +
            '</svg>' +
        '</div>';

    /**
     * Monta a marca do splash com o anel animado e a imagem institucional.
     *
     * @param logoSrc Caminho da imagem construído a partir dos assets do Painel.
     * @returns Fragmento HTML com a marca e o texto alternativo da imagem.
     */
    function buildSplashBrand(logoSrc: string): string {
        return (
            '<div class="ava-splash__brand">' +
                SPLASH_GAUGE_SVG +
                '<img class="ava-splash__logo" src="' + logoSrc + '" alt="Painel AVA">' +
            '</div>'
        );
    }

    /**
     * Substitui o conteúdo do Painel pelo indicador de carregamento quando o contêiner existe.
     *
     * @param [message] Mensagem exibida como texto. Quando ausente ou vazia, usa "Carregando...".
     */
    function showLoading(message?: string): void {
        const logoSrc = (App.ASSET_BASE || '') + 'static/theme/ifrn/img/splash-logo.png';

        if (!App.content) {
            return;
        }

        App.content.innerHTML =
            '<div class="ava-splash page-loading" role="status" aria-live="polite">' +
                buildSplashBrand(logoSrc) +
                '<p class="ava-splash__text">' + App.escapeHtml!(message || 'Carregando...') + '</p>' +
            '</div>';
    }

    /**
     * Solicita a recarga forçada da rota ao clicar em "Tentar novamente".
     *
     * @param button Botão de nova tentativa, se estiver presente.
     */
    function bindRetry(button: HTMLElement | null): void {
        if (!button) {
            return;
        }

        button.addEventListener('click', () => {
            App.loadRoute?.(true);
        });
    }

    /**
     * Exibe uma tela de erro mínima quando o template de erro não está disponível.
     *
     * @param message Texto que explica a falha.
     * @param canRetry Indica se a tela deve oferecer uma nova tentativa.
     * @param [title] Título alternativo. Por padrão, informa que não foi possível abrir o Painel.
     */
    function showErrorFallback(message: string, canRetry: boolean, title = 'Não foi possível abrir o painel'): void {
        if (!App.content) {
            return;
        }

        App.content.innerHTML =
            '<div class="page-error">' +
                '<h3>' + App.escapeHtml!(title) + '</h3>' +
                '<p>' + App.escapeHtml!(message) + '</p>' +
                (canRetry
                    ? '<ion-button id="retry-load" color="primary">Tentar novamente</ion-button>'
                    : '') +
            '</div>';

        bindRetry(document.getElementById('retry-load'));
    }

    /** Atualiza o cabeçalho e exibe a página de endereço não encontrado ou sua versão mínima. */
    function showNotFound(): void {
        if (App.title) {
            App.title.textContent = 'Não encontrada';
        }

        if (App.subtitle) {
            App.subtitle.textContent = 'Painel AVA';
            App.subtitle.hidden = false;
        }

        const page = App.cloneTemplate?.('tpl-not-found');

        if (!page || !App.content) {
            showErrorFallback('O endereço que você tentou abrir não existe ou foi removido.', false, 'Não encontrada');

            return;
        }

        App.content.innerHTML = '';
        App.content.appendChild(page);
    }

    /**
     * Exibe a tela de erro completa ou, se o template faltar, a versão em HTML mínimo.
     *
     * @param error Falha recebida pela rota. Erros da API usam mensagens locais por status.
     */
    function showStatusError(error: unknown): void {
        const isApiError = error instanceof MM.ApiError;
        const status = isApiError ? error.status : 0;
        const message = isApiError ? MM.messageForStatus(status) : GENERIC_ERROR_MESSAGE;
        const errorTitle = isApiError ? MM.titleForStatus(status) : GENERIC_ERROR_TITLE;
        const canRetry = isApiError && MM.isRetryable(status);

        if (status === 404) {
            showNotFound();

            return;
        }

        const page = App.cloneTemplate?.('tpl-error-page');

        if (!page || !App.content) {
            showErrorFallback(message, canRetry, errorTitle);

            return;
        }

        if (App.title) {
            App.title.textContent = errorTitle;
        }

        if (App.subtitle) {
            App.subtitle.textContent = 'Painel AVA';
            App.subtitle.hidden = false;
        }

        App.content.innerHTML = '';
        App.content.appendChild(page);

        const codeEl = document.getElementById('status-code');
        const titleEl = document.getElementById('status-title');
        const messageEl = document.getElementById('status-message');
        const actionsEl = document.getElementById('status-actions');

        if (codeEl) {
            codeEl.textContent = status > 0 ? String(status) : '!';
        }

        if (titleEl) {
            titleEl.textContent = errorTitle;
        }

        if (messageEl) {
            messageEl.textContent = message;
        }

        if (actionsEl) {
            actionsEl.innerHTML = '';

            if (canRetry) {
                const retry = document.createElement('ion-button');

                retry.id = 'retry-load';
                retry.setAttribute('color', 'primary');
                retry.textContent = 'Tentar novamente';
                actionsEl.appendChild(retry);
                bindRetry(retry);
            }

            if (status === 401 || status === 403) {
                const login = document.createElement('ion-button');

                login.setAttribute('color', 'primary');
                login.textContent = 'Ir para o login';
                login.addEventListener('click', () => {
                    if (typeof App.logout === 'function') {
                        App.logout();
                    } else {
                        window.location.replace('/login/marketplace-ifrn');
                    }
                });
                actionsEl.appendChild(login);
            } else {
                const home = document.createElement('ion-button');

                home.setAttribute('fill', 'clear');
                home.setAttribute('color', 'primary');
                home.setAttribute('href', '#/painel');
                home.textContent = 'Voltar ao painel';
                actionsEl.appendChild(home);
            }
        }
    }

    App.showLoading = showLoading;
    App.showNotFound = showNotFound;
    App.showStatusError = showStatusError;
