/* !
 * app-accessibility.ts
 * ----------------------------------------------------------------------------
 * Preferências de acessibilidade espelhando o Painel AVA / theme_ifrn25.
 *
 * Estado em localStorage (chave ifrn_a11y_prefs).
 * applyToBody() aplica classes CSS no <body> (ex.: color_mode_high_contrast).
 */
import { App } from './namespace';

    const STORAGE_KEY = 'ifrn_a11y_prefs';

    /** Toggles booleanos ↔ classes CSS no body. */
    const BOOL_KEYS: A11yBoolKey[] = [
        'dyslexia_friendly',
        'highlight_links',
        'stop_animations',
        'hidden_illustrative_image',
        'high_line_height',
    ];

    const ZOOM_OPTIONS = [100, 120, 130, 150, 160];
    const COLOR_MODE_OPTIONS: ColorMode[] = ['default', 'high_contrast', 'low_contrast', 'colorblind', 'grayscale'];

    const COLOR_MODE_LABELS: Record<ColorMode, string> = {
        default: 'Padrão',
        high_contrast: 'Alto contraste',
        low_contrast: 'Contraste reduzido',
        colorblind: 'Amigável a daltônicos',
        grayscale: 'Escala de cinza',
    };

    const state: A11yState = {
        dyslexia_friendly: false,
        remove_justify: false,
        highlight_links: false,
        stop_animations: false,
        hidden_illustrative_image: false,
        high_line_height: false,
        zoom_level: 100,
        color_mode: 'default',
    };

    /**
     * Procura um controle de acessibilidade no documento.
     *
     * @param id ID do controle.
     * @returns Elemento encontrado ou nulo se ainda estiver fora do DOM.
     */
    function getEl(id: string): HTMLElement | null {
        return document.getElementById(id);
    }

    /** Restaura as preferências válidas do armazenamento local e tolera falhas de leitura. */
    function loadState(): void {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);

            if (!raw) {
                return;
            }

            const saved = JSON.parse(raw) as Partial<A11yState>;

            BOOL_KEYS.forEach((key) => {
                if (typeof saved[key] === 'boolean') {
                    state[key] = saved[key];
                }
            });

            if (ZOOM_OPTIONS.indexOf(Number(saved.zoom_level)) !== -1) {
                state.zoom_level = Number(saved.zoom_level);
            }

            if (saved.color_mode && COLOR_MODE_OPTIONS.indexOf(saved.color_mode) !== -1) {
                state.color_mode = saved.color_mode;
            }
        } catch {
            // Ignora armazenamento corrompido.
        }
    }

    /** Persiste as preferências atuais quando o armazenamento local está disponível. */
    function saveState(): void {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch {
            // Ignora erro de cota ou modo privado.
        }
    }

    /** Reflete o state atual em classes/atributos do document.body. */
    function applyToBody(): void {
        const body = document.body;

        BOOL_KEYS.forEach((key) => {
            body.classList.toggle(key, !!state[key]);
        });

        body.classList.remove('remove_justify');

        COLOR_MODE_OPTIONS.forEach((mode) => {
            body.classList.remove('color_mode_' + mode);
        });

        if (state.color_mode && state.color_mode !== 'default') {
            body.classList.add('color_mode_' + state.color_mode);
        } else {
            body.classList.add('color_mode_default');
        }

        if (state.zoom_level && state.zoom_level !== 100) {
            body.setAttribute('data-zoom', String(state.zoom_level));
        } else {
            body.removeAttribute('data-zoom');
        }

    }

    /**
     * Atualiza uma preferência booleana reconhecida, salva a escolha e aplica as classes do Painel.
     *
     * @param key Chave da preferência a alterar.
     * @param value Novo estado do controle.
     */
    function setBool(key: A11yBoolKey, value: boolean): void {
        if (BOOL_KEYS.indexOf(key) === -1) {
            return;
        }

        state[key] = !!value;
        saveState();
        applyToBody();
    }

    /** Cicla zoom: 100 → 120 → 130 → 150 → 160 → 100… */
    function cycleZoom(): void {
        const idx = ZOOM_OPTIONS.indexOf(state.zoom_level);
        const next = ZOOM_OPTIONS[(idx + 1) % ZOOM_OPTIONS.length];

        state.zoom_level = next;
        saveState();
        applyToBody();
        syncPanelControls();
    }

    /** Avança para o próximo modo de cores, salva a escolha e sincroniza o Painel e seus controles. */
    function cycleColorMode(): void {
        const idx = COLOR_MODE_OPTIONS.indexOf(state.color_mode);
        const next = COLOR_MODE_OPTIONS[(idx + 1) % COLOR_MODE_OPTIONS.length];

        state.color_mode = next;
        saveState();
        applyToBody();
        syncPanelControls();
    }

    /**
     * Recria os indicadores de zoom ou de modo de cores e marca as opções ativas.
     *
     * @param container Elemento que recebe os indicadores. Pode ser nulo.
     * @param mode Define o conjunto de opções exibido.
     */
    function renderIndicators(container: HTMLElement | null, mode: 'zoom' | 'color'): void {
        if (!container) {
            return;
        }

        container.innerHTML = '';

        if (mode === 'zoom') {
            ZOOM_OPTIONS.filter((level) => level > 100).forEach((level) => {
                const span = document.createElement('span');

                span.className = 'cycle-indicator' + (level <= state.zoom_level ? ' active' : '');
                container.appendChild(span);
            });

            return;
        }

        COLOR_MODE_OPTIONS.filter((m) => m !== 'default').forEach((m) => {
            const span = document.createElement('span');

            span.className = 'cycle-indicator' + (m === state.color_mode ? ' active' : '');
            container.appendChild(span);
        });
    }

    /** Atualiza checkboxes/indicadores do modal de acessibilidade. */
    function syncPanelControls(): void {
        BOOL_KEYS.forEach((key) => {
            const el = document.getElementById(key) as HTMLInputElement | null;

            if (el && el.type === 'checkbox') {
                el.checked = !!state[key];
            }
        });

        const zoomWrap = getEl('selector-cycle-access');
        const zoomValue = getEl('zoom-value');
        const zoomIndicators = getEl('cycle-indicators');
        const colorWrap = getEl('selector-cycle-color');
        const colorLabel = getEl('color-mode-label');
        const colorIndicators = getEl('color-indicators');

        if (zoomWrap) {
            zoomWrap.classList.toggle('active', state.zoom_level > 100);
        }

        if (zoomValue) {
            zoomValue.textContent = state.zoom_level + '%';
        }

        renderIndicators(zoomIndicators, 'zoom');

        if (colorWrap) {
            colorWrap.classList.toggle('active', state.color_mode !== 'default');
        }

        if (colorLabel) {
            colorLabel.textContent = COLOR_MODE_LABELS[state.color_mode] || 'Padrão';
        }

        renderIndicators(colorIndicators, 'color');
    }

    /** Chamado quando o modal de a11y abre (liga listeners nos controles). */
    function bindPanelControls(): void {
        BOOL_KEYS.forEach((key) => {
            const el = document.getElementById(key) as HTMLInputElement | null;

            if (!el) {
                return;
            }

            el.checked = !!state[key];
            el.addEventListener('change', () => {
                setBool(key, el.checked);
            });
        });

        const zoomBtn = getEl('cycle-toggle');
        const colorBtn = getEl('color-mode-toggle');

        if (zoomBtn) {
            zoomBtn.addEventListener('click', (event) => {
                event.preventDefault();
                cycleZoom();
            });
        }

        if (colorBtn) {
            colorBtn.addEventListener('click', (event) => {
                event.preventDefault();
                cycleColorMode();
            });
        }

        syncPanelControls();
    }

    /** Boot: lê localStorage e aplica classes (antes mesmo do modal existir). */
    function init(): void {
        loadState();
        applyToBody();
    }

    App.A11y = {
        init,
        bindPanel: bindPanelControls,
        syncPanel: syncPanelControls,
        getState: () => Object.assign({}, state),
        COLOR_MODE_LABELS,
    };
