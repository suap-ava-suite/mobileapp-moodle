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

type CourseOpeningTerminalState = 'cancelled' | 'timed-out';
type CourseOpeningLogOutcome = 'start' | 'ok' | 'error' | 'cancelled' | 'timeout';

let attemptSequence = 0;

/**
 * Identifica uma operação IFRN de abertura de curso e mantém o cancelamento do usuário distinto de falha/timeout.
 * Trata-se de um guard cooperativo de UI/navegação; não afirma cancelar trabalho nativo ou do Moodle já enviado.
 */
export class CourseOpeningAttempt {

    readonly id = `course-open-${Date.now().toString(36)}-${(++attemptSequence).toString(36)}`;

    private readonly controller = new AbortController();
    private terminalState?: CourseOpeningTerminalState;
    private terminalError?: Error;

    constructor(private readonly isOwnerCurrent: () => boolean = () => true) {}

    get signal(): AbortSignal {
        return this.controller.signal;
    }

    get cancelled(): boolean {
        return this.terminalState === 'cancelled';
    }

    get active(): boolean {
        return !this.terminalState && this.isOwnerCurrent();
    }

    /** Uma ação do usuário ou do botão Voltar é a única origem do estado cancelado. */
    cancel(): void {
        this.stop('cancelled', new Error('A abertura foi cancelada. Você pode tentar novamente pelo Painel.'));
    }

    assertActive(): void {
        if (this.terminalError) {
            throw this.terminalError;
        }
        if (!this.isOwnerCurrent()) {
            throw new Error('A conta do Painel mudou durante a abertura da disciplina.');
        }
    }

    /**
     * Emite apenas um ID seguro de operação, um nome estático de etapa e uma duração finita.
     *
     * @param stage Nome estático e não sensível da etapa.
     * @param outcome Categoria do resultado.
     * @param ms Duração decorrida opcional.
     */
    record(stage: string, outcome: CourseOpeningLogOutcome, ms?: number): void {
        if (!/^[a-z0-9-]{1,48}$/.test(stage)) {
            return;
        }

        const entry: { operationId: string; stage: string; outcome: CourseOpeningLogOutcome; ms?: number } = {
            operationId: this.id,
            stage,
            outcome,
        };
        if (typeof ms === 'number' && Number.isFinite(ms) && ms >= 0) {
            entry.ms = Math.round(ms);
        }

        // eslint-disable-next-line no-console
        console.info('[IFRN-COURSE-OPEN]', JSON.stringify(entry));
    }

    /**
     * Executa uma etapa com espera limitada. O timeout interrompe etapas posteriores, mas é reportado como timeout,
     * nunca como cancelamento do usuário. Uma ação em disputa ainda pode terminar; os chamadores devem proteger seus efeitos.
     *
     * @param stage Nome estático e não sensível da etapa.
     * @param action Operação assíncrona a executar.
     * @param timeoutMs Espera máxima antes de reportar timeout.
     * @param stopAttemptOnTimeout Se o timeout impede etapas posteriores.
     * @param timeoutMessage Mensagem segura de timeout exibida ao usuário.
     * @returns O resultado da operação se ela concluir enquanto a tentativa estiver ativa.
     */
    async stage<T>(
        stage: string,
        action: () => Promise<T>,
        timeoutMs = 45000,
        stopAttemptOnTimeout = true,
        timeoutMessage = 'O ambiente Moodle demorou para responder. Verifique sua conexão e tente novamente.',
    ): Promise<T> {
        this.assertActive();
        const start = performance.now();
        let timer: ReturnType<typeof setTimeout> | undefined;
        let onAbort = (): void => { /* registrado antes da ação */ };
        let outcome: CourseOpeningLogOutcome = 'error';
        this.record(stage, 'start');

        const interrupted = new Promise<never>((_resolve, reject) => {
            onAbort = () => reject(this.terminalError || new Error('A abertura foi cancelada. Tente novamente pelo Painel.'));
            this.signal.addEventListener('abort', onAbort, { once: true });
            timer = setTimeout(() => {
                const error = new Error(timeoutMessage);
                if (stopAttemptOnTimeout) {
                    this.stop('timed-out', error);
                }
                reject(error);
            }, timeoutMs);
        });

        try {
            const value = await Promise.race([interrupted, Promise.resolve().then(() => {
                this.assertActive();

                return action();
            })]);
            this.assertActive();
            outcome = 'ok';

            return value;
        } catch (error) {
            outcome = this.terminalState === 'cancelled' ? 'cancelled'
                : this.terminalState === 'timed-out' ? 'timeout' : 'error';
            throw error;
        } finally {
            clearTimeout(timer);
            this.signal.removeEventListener('abort', onAbort);
            this.record(stage, outcome, performance.now() - start);
        }
    }

    /**
     * Aguarda uma operação que não pode ser cancelada fisicamente e pode alterar o estado nativo/do router.
     * O chamador mantém o bloqueio de execução única até essa operação concluir e, depois, a verificação ativa
     * impede que qualquer etapa posterior publique ou navegue com uma tentativa obsoleta.
     *
     * @param stage Nome estático e não sensível da etapa.
     * @param action Operação assíncrona que precisa concluir antes de liberar o bloqueio da tentativa.
     * @returns O resultado da operação se a tentativa permanecer ativa.
     */
    async stageUntilSettled<T>(stage: string, action: () => Promise<T>): Promise<T> {
        this.assertActive();
        const start = performance.now();
        let outcome: CourseOpeningLogOutcome = 'error';
        this.record(stage, 'start');

        try {
            const value = await action();
            this.assertActive();
            outcome = 'ok';

            return value;
        } catch (error) {
            outcome = this.terminalState === 'cancelled' ? 'cancelled'
                : this.terminalState === 'timed-out' ? 'timeout' : 'error';
            throw error;
        } finally {
            this.record(stage, outcome, performance.now() - start);
        }
    }

    private stop(state: CourseOpeningTerminalState, error: Error): void {
        if (this.terminalState) {
            return;
        }

        this.terminalState = state;
        this.terminalError = error;
        this.controller.abort();

    }

}
