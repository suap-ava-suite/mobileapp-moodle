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

/** Chave transitória em sessionStorage para manter a cobertura visual durante o reload do logout. */
export const LOGOUT_TRANSITION_STORAGE_KEY = 'ifrn_logout_transition_v1';

/** ID do elemento de cobertura institucional usado na transição de saída. */
export const LOGOUT_TRANSITION_OVERLAY_ID = 'ifrn-logout-transition';

/** ID da folha de estilo inline da cobertura de saída. */
export const LOGOUT_TRANSITION_STYLE_ID = 'ifrn-logout-transition-style';

/** Tempo máximo de validade da marcação visual de reload após o logout. */
export const LOGOUT_TRANSITION_TTL_MS = 15000;

const LOGOUT_LOGO_PATH = 'mobilemoodle/static/theme/ifrn/img/splash-logo.png';

export type LogoutTransitionOptions = {
    /**
     * Indica que o núcleo Moodle executará window.location.reload() logo após
     * sair de /logout. Enquanto verdadeiro neste documento, o destino montado
     * transitoriamente antes do reload não deve apagar o overlay nem a chave
     * em sessionStorage; o documento pós-reload é quem encerra a cobertura.
     */
    expectReload?: boolean;
};

let clearFrameId = 0;
let awaitingReload = false;
let awaitingReloadTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Informa se o documento atual ainda aguarda o window.location.reload() do logout.
 *
 * @returns Se a limpeza da cobertura deve aguardar o novo documento pós-reload.
 */
export function isAwaitingLogoutReload(): boolean {
    return awaitingReload;
}

/**
 * Resolve o logotipo institucional em relação ao documento ativo.
 *
 * @returns URL do logotipo ou caminho relativo se o baseURI não estiver disponível.
 */
function resolveLogoutLogoUrl(): string {
    try {
        return new URL(LOGOUT_LOGO_PATH, document.baseURI).toString();
    } catch {
        return LOGOUT_LOGO_PATH;
    }
}

/**
 * Verifica se há uma transição de logout ainda dentro da janela de validade.
 *
 * @param now Instante atual em milissegundos.
 * @returns Se o reload atual pertence a um logout recente.
 */
export function isLogoutTransitionPending(now = Date.now()): boolean {
    try {
        const raw = sessionStorage.getItem(LOGOUT_TRANSITION_STORAGE_KEY);
        if (!raw) {
            return false;
        }
        const parsed = JSON.parse(raw) as { at?: unknown };
        const timestamp = Number(parsed?.at);
        if (!Number.isFinite(timestamp) || timestamp > now + 1000 || now - timestamp > LOGOUT_TRANSITION_TTL_MS) {
            sessionStorage.removeItem(LOGOUT_TRANSITION_STORAGE_KEY);

            return false;
        }

        return true;
    } catch {
        try {
            sessionStorage.removeItem(LOGOUT_TRANSITION_STORAGE_KEY);
        } catch {
            // Ignora indisponibilidade de storage em WebViews restritas.
        }

        return false;
    }
}

/**
 * Garante que o estilo mínimo do overlay de logout exista no documento.
 */
function ensureLogoutTransitionStyle(): void {
    if (typeof document === 'undefined' || document.getElementById(LOGOUT_TRANSITION_STYLE_ID)) {
        return;
    }
    const style = document.createElement('style');
    style.id = LOGOUT_TRANSITION_STYLE_ID;
    style.textContent = '@keyframes ifrn-logout-spin{to{transform:rotate(360deg)}}';
    (document.head || document.documentElement).appendChild(style);
}

/**
 * Monta ou atualiza uma cobertura visual institucional opaca durante o encerramento da sessão.
 * Também grava uma marcação visual sem dados sensíveis para cobrir o reload da WebView quando há site plugins.
 *
 * @param message Mensagem acessível exibida durante a saída.
 * @param options Opções da transição visual.
 */
export function showLogoutTransition(
    message = 'Saindo da conta…',
    options: LogoutTransitionOptions = {},
): void {
    if (clearFrameId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(clearFrameId);
        clearFrameId = 0;
    }

    if (options.expectReload === true) {
        awaitingReload = true;
        if (awaitingReloadTimer !== undefined) {
            clearTimeout(awaitingReloadTimer);
        }
        awaitingReloadTimer = setTimeout(() => {
            awaitingReload = false;
            awaitingReloadTimer = undefined;
        }, LOGOUT_TRANSITION_TTL_MS);
    } else if (options.expectReload === false) {
        awaitingReload = false;
        if (awaitingReloadTimer !== undefined) {
            clearTimeout(awaitingReloadTimer);
            awaitingReloadTimer = undefined;
        }
    }

    const isDark = (typeof document !== 'undefined' && document.documentElement.classList.contains('dark'))
        || (typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches);

    try {
        sessionStorage.setItem(LOGOUT_TRANSITION_STORAGE_KEY, JSON.stringify({ at: Date.now(), dark: isDark }));
    } catch {
        // Ignora cota ou indisponibilidade de storage; o logout continua normalmente.
    }

    if (typeof document === 'undefined') {
        return;
    }

    try {
        ensureLogoutTransitionStyle();
        const existing = document.getElementById(LOGOUT_TRANSITION_OVERLAY_ID);
        if (existing) {
            const caption = existing.querySelector('[data-ifrn-logout-caption="true"]');
            if (caption) {
                caption.textContent = message;
            }
            existing.setAttribute('aria-label', message);

            return;
        }

        const overlay = document.createElement('div');
        overlay.id = LOGOUT_TRANSITION_OVERLAY_ID;
        overlay.setAttribute('role', 'status');
        overlay.setAttribute('aria-live', 'polite');
        overlay.setAttribute('aria-busy', 'true');
        overlay.setAttribute('aria-label', message);
        overlay.style.cssText = [
            'position:fixed',
            'inset:0',
            'z-index:2147483001',
            'display:flex',
            'flex-direction:column',
            'align-items:center',
            'justify-content:center',
            'gap:16px',
            `background:${isDark ? '#121212' : '#ffffff'}`,
            `color:${isDark ? '#f5f7fa' : '#17324d'}`,
            'font-family:var(--ion-font-family,"Rawline",Roboto,sans-serif)',
        ].join(';');

        const brand = document.createElement('div');
        brand.setAttribute('aria-hidden', 'true');
        brand.style.cssText = 'position:relative;width:72px;height:72px;display:grid;place-items:center';

        const spinner = document.createElement('div');
        spinner.style.cssText = [
            'position:absolute',
            'inset:0',
            'border-radius:50%',
            `border:3px solid ${isDark ? 'rgba(255,255,255,0.16)' : 'rgba(19,81,180,0.16)'}`,
            'border-top-color:#1351b4',
            'animation:ifrn-logout-spin 0.9s linear infinite',
        ].join(';');
        brand.appendChild(spinner);

        const logo = document.createElement('img');
        logo.src = resolveLogoutLogoUrl();
        logo.alt = '';
        logo.style.cssText = 'width:40px;height:40px;object-fit:contain';
        logo.onerror = () => {
            logo.style.display = 'none';
        };
        brand.appendChild(logo);

        const caption = document.createElement('p');
        caption.setAttribute('data-ifrn-logout-caption', 'true');
        caption.textContent = message;
        caption.style.cssText = 'margin:0;font-size:0.95rem;font-weight:600;letter-spacing:0.1px';

        overlay.appendChild(brand);
        overlay.appendChild(caption);
        (document.body || document.documentElement).appendChild(overlay);
    } catch {
        // Mantém a cobertura visual em modo fail-open para nunca impedir o logout.
    }
}

/**
 * Remove imediatamente a cobertura visual e a marcação transitória de logout.
 */
export function clearLogoutTransition(): void {
    awaitingReload = false;
    if (awaitingReloadTimer !== undefined) {
        clearTimeout(awaitingReloadTimer);
        awaitingReloadTimer = undefined;
    }
    if (clearFrameId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(clearFrameId);
        clearFrameId = 0;
    }

    try {
        sessionStorage.removeItem(LOGOUT_TRANSITION_STORAGE_KEY);
    } catch {
        // Ignora indisponibilidade de storage em WebViews restritas.
    }

    if (typeof document === 'undefined') {
        return;
    }

    try {
        document.getElementById(LOGOUT_TRANSITION_OVERLAY_ID)?.remove();
    } catch {
        // Ignora falhas de teardown do DOM.
    }
}

/**
 * Aguarda dois frames pintados da tela de destino antes de liberar a cobertura de logout.
 * Quando o documento atual ainda aguarda window.location.reload() do núcleo Moodle
 * (caso com site plugins carregados), mantém a cobertura e a chave em sessionStorage
 * intactas para que o documento pós-reload cubra toda a recarga sem tela branca.
 */
export function clearLogoutTransitionOnNextFrame(): void {
    if (awaitingReload) {
        return;
    }

    if (typeof requestAnimationFrame !== 'function') {
        clearLogoutTransition();

        return;
    }

    if (clearFrameId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(clearFrameId);
    }

    clearFrameId = requestAnimationFrame(() => {
        clearFrameId = requestAnimationFrame(() => {
            clearFrameId = 0;
            if (!awaitingReload) {
                clearLogoutTransition();
            }
        });
    });
}
