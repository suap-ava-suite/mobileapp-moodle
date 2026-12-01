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

const MIN_SWIPE_DISTANCE_PX = 56;
const HORIZONTAL_RATIO = 1.5;
const MAX_SWIPE_DURATION_MS = 800;

const EXCLUDED_TAGS = new Set([
    'INPUT',
    'TEXTAREA',
    'SELECT',
    'ION-INPUT',
    'ION-TEXTAREA',
    'ION-RANGE',
    'ADDON-QTYPE-DDWTOS',
    'ADDON-QTYPE-DDIMAGEORTEXT',
    'ADDON-QTYPE-DDMARKER',
]);

const EXCLUDED_SELECTOR = '[draggable="true"], [contenteditable="true"], .drags, .draghome, .drag, .droparea, .dropzone';

interface QuizSwipeSession {
    mode: 'open' | 'close';
    startX: number;
    startY: number;
    startTime: number;
    cancelled: boolean;
}

function asElement(target: EventTarget | null): Element | null {
    if (!target || typeof target !== 'object') {
        return null;
    }
    const candidate = target as Partial<Node>;
    if (candidate.nodeType === 1) {
        return target as Element;
    }
    if (candidate.nodeType === 3 && candidate.parentElement) {
        return candidate.parentElement;
    }

    return null;
}

function findVisibleQuizPlayer(doc: Document): Element | null {
    const players = doc.querySelectorAll('page-addon-mod-quiz-player:not(.ion-page-hidden)');
    for (const player of Array.from(players)) {
        if (player.querySelector('form[name="addon-mod_quiz-player-form"]')
            && !player.querySelector('.core-loading-container')) {
            return player;
        }
    }

    return null;
}

function findQuizNavigationButton(player: Element): HTMLElement | null {
    const icons = player.querySelectorAll('ion-header ion-buttons[slot="end"] ion-button ion-icon[name="fas-list-ul"]');
    for (const icon of Array.from(icons)) {
        const button = icon.closest('ion-button') as (HTMLElement & { disabled?: boolean }) | null;
        if (button && !button.disabled && button.getAttribute('aria-disabled') !== 'true') {
            return button;
        }
    }

    return null;
}

function findOpenQuizNavigationModal(doc: Document): Element | null {
    const navModals = doc.querySelectorAll('addon-mod-quiz-navigation-modal');
    for (const content of Array.from(navModals)) {
        const modal = content.closest('ion-modal');
        if (!modal) {
            return content;
        }
        if (modal.getAttribute('aria-hidden') !== 'true' && !modal.classList.contains('overlay-hidden')) {
            return modal;
        }
    }

    return null;
}

function hasBlockingOverlay(doc: Document): boolean {
    const overlays = doc.querySelectorAll('ion-modal, ion-alert, ion-popover, ion-action-sheet');
    for (const overlay of Array.from(overlays)) {
        if (overlay.getAttribute('aria-hidden') === 'true' || overlay.classList.contains('overlay-hidden')) {
            continue;
        }
        if (overlay.tagName !== 'ION-MODAL' || overlay.classList.contains('show-modal')
            || !!overlay.querySelector('addon-mod-quiz-navigation-modal, page-addon-mod-quiz-preflight-modal')) {
            return true;
        }
    }

    return false;
}

function isSwipeExcludedTarget(start: Element | null, boundary: Element): boolean {
    const win = boundary.ownerDocument?.defaultView;
    let current: Element | null = start;
    while (current && current !== boundary) {
        if (EXCLUDED_TAGS.has(current.tagName) || current.matches?.(EXCLUDED_SELECTOR)) {
            return true;
        }
        const scrollableX = (current as HTMLElement).scrollWidth > (current as HTMLElement).clientWidth + 4;
        if (scrollableX && typeof win?.getComputedStyle === 'function') {
            const overflowX = win.getComputedStyle(current).overflowX;
            if (overflowX === 'auto' || overflowX === 'scroll') {
                return true;
            }
        }
        current = current.parentElement;
    }

    return false;
}

function closeQuizNavigationModal(modal: Element): boolean {
    const closeIcon = modal.querySelector('addon-mod-quiz-navigation-modal ion-header ion-button ion-icon[name="fas-xmark"]');
    const closeButton = (closeIcon?.closest('ion-button')
        ?? modal.querySelector('addon-mod-quiz-navigation-modal ion-header ion-button')) as HTMLElement | null;
    if (closeButton && typeof closeButton.click === 'function') {
        closeButton.click();

        return true;
    }
    const dismissable = modal as Element & { dismiss?: () => unknown };
    if (typeof dismissable.dismiss === 'function') {
        dismissable.dismiss();

        return true;
    }

    return false;
}

/**
 * Habilita gestos horizontais durante tentativa ativa da prova:
 * - Arrastar para a esquerda no player abre o mapa de questões.
 * - Arrastar para a direita no mapa aberto fecha o modal.
 *
 * @param doc Documento alvo (padrão: document global).
 * @returns Função de limpeza dos listeners.
 */
export function installQuizNavigationSwipe(
    doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): () => void {
    if (!doc || typeof doc.addEventListener !== 'function') {
        return () => undefined;
    }

    let session: QuizSwipeSession | null = null;

    const onTouchStart = (event: TouchEvent): void => {
        if (!event.touches || event.touches.length !== 1) {
            session = null;

            return;
        }

        const touch = event.touches[0];
        const target = asElement(event.target);

        const openModal = findOpenQuizNavigationModal(doc);
        if (openModal) {
            if (target && openModal.contains(target)) {
                session = {
                    mode: 'close',
                    startX: touch.clientX,
                    startY: touch.clientY,
                    startTime: Date.now(),
                    cancelled: false,
                };
            } else {
                session = null;
            }

            return;
        }

        if (hasBlockingOverlay(doc)) {
            session = null;

            return;
        }

        const player = findVisibleQuizPlayer(doc);
        if (!player || !target || !player.contains(target) || !findQuizNavigationButton(player)) {
            session = null;

            return;
        }
        if (isSwipeExcludedTarget(target, player)) {
            session = null;

            return;
        }

        session = {
            mode: 'open',
            startX: touch.clientX,
            startY: touch.clientY,
            startTime: Date.now(),
            cancelled: false,
        };
    };

    const onTouchMove = (event: TouchEvent): void => {
        if (!session) {
            return;
        }
        if (!event.touches || event.touches.length !== 1) {
            session.cancelled = true;
        }
    };

    const onTouchCancel = (): void => {
        session = null;
    };

    const onTouchEnd = (event: TouchEvent): void => {
        const current = session;
        session = null;
        if (!current || current.cancelled || !event.changedTouches || event.changedTouches.length !== 1) {
            return;
        }

        const elapsed = Date.now() - current.startTime;
        if (elapsed > MAX_SWIPE_DURATION_MS) {
            return;
        }

        const touch = event.changedTouches[0];
        const dx = touch.clientX - current.startX;
        const dy = touch.clientY - current.startY;
        if (Math.abs(dx) < MIN_SWIPE_DISTANCE_PX || Math.abs(dx) < Math.abs(dy) * HORIZONTAL_RATIO) {
            return;
        }

        const selectedText = doc.defaultView?.getSelection?.()?.toString().trim() ?? '';
        if (selectedText.length > 0) {
            return;
        }

        if (current.mode === 'open' && dx <= -MIN_SWIPE_DISTANCE_PX) {
            if (findOpenQuizNavigationModal(doc) || hasBlockingOverlay(doc)) {
                return;
            }
            const player = findVisibleQuizPlayer(doc);
            const button = player ? findQuizNavigationButton(player) : null;
            button?.click();

            return;
        }

        if (current.mode === 'close' && dx >= MIN_SWIPE_DISTANCE_PX) {
            const openModal = findOpenQuizNavigationModal(doc);
            if (openModal) {
                closeQuizNavigationModal(openModal);
            }
        }
    };

    doc.addEventListener('touchstart', onTouchStart, { passive: true });
    doc.addEventListener('touchmove', onTouchMove, { passive: true });
    doc.addEventListener('touchend', onTouchEnd, { passive: true });
    doc.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
        session = null;
        doc.removeEventListener('touchstart', onTouchStart);
        doc.removeEventListener('touchmove', onTouchMove);
        doc.removeEventListener('touchend', onTouchEnd);
        doc.removeEventListener('touchcancel', onTouchCancel);
    };
}
