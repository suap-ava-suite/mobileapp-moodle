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

import { ApplicationRef, EnvironmentInjector, Injectable, inject } from '@angular/core';
import type { BackButtonEvent } from '@ionic/core';
import { BackButtonPriority } from '@/core/constants';
import { NavigationEnd, NavigationError, NavigationSkipped, Router } from '@angular/router';
import { CoreSiteIdentityProvider } from '@classes/sites/unauthenticated-site';
import { LOGIN_SSO_LAUNCH_DATA, NO_SITE_ID } from '@features/login/constants';
import { MAIN_MENU_HOME_PAGE_NAME } from '@features/mainmenu/constants';
import { CoreNetwork } from '@services/network';
import { CoreCourses, CoreEnrolledCourseData } from '@features/courses/services/courses';
import { CoreLoginHelper } from '@features/login/services/login-helper';
import { CoreSitePlugins } from '@features/siteplugins/services/siteplugins';
import { AuthService } from '@/MoodleIFRN/services_mobile/auth.service';
import { PainelAvaService } from '@/MoodleIFRN/services_mobile/painel-ava.service';
import { SuapEntryService } from '@/MoodleIFRN/services_mobile/suap-entry.service';
import {
    showHandoffLoading,
    hideHandoffLoading,
    shouldShowCourseHandoffOnBoot,
} from '@/MoodleIFRN/navigation/handoff-loading';
import {
    clearLogoutTransition,
    showLogoutTransition,
} from '@/MoodleIFRN/navigation/logout-transition';
import { markNativeSuapEntryAuthenticated } from '@/MoodleIFRN/navigation/suap-entry-state';
import {
    isNativeMoodleLanding,
    resolveMessagesTabRelativeFallback,
} from '@/MoodleIFRN/navigation/navigation-policy';
import { CoreNavigator, CoreRedirectPayload } from '@services/navigator';
import { CoreSites, CoreSiteCheckResponse, CoreSitesSessionAttempt } from '@services/sites';
import { CoreSitesFactory } from '@services/sites-factory';
import { CoreConfig } from '@services/config';
import { CoreCustomURLSchemes } from '@services/urlschemes';
import { CoreOpener } from '@static/opener';
import { CoreUrl } from '@static/url';
import { CoreEvents } from '@static/events';
import { CoreLogger } from '@static/logger';
import { useIfrnBrazilianPortuguese } from './ifrn-language';
import { handleIfrnSessionSSOCallback } from './ifrn-session-sso-callback';
import { CourseOpeningAttempt } from '../navigation/course-opening-attempt';
import {
    isNativeCourseContentReady,
    nativeCourseShellWaitReason,
    observeNativeCourseProgression,
} from '../navigation/course-content-readiness';
import { openNativeCourse } from '../navigation/open-native-course';
import { NativeCourseLoginQueue } from '../navigation/native-course-login-queue';
import { installQuizNavigationSwipe } from '../navigation/quiz-navigation-swipe';
import { installModuleLoadingHeader } from '../moodle-course/module-loading-header';
import { selectSuapProvider } from './suap-provider';
import type { InAppBrowserObject } from '@awesome-cordova-plugins/in-app-browser/ngx';
import { InAppBrowser } from '@singletons';
import { startCourseSsoBrowser } from './course-sso-browser';
import { COURSE_SESSION_EPOCH_KEY } from '../mobilemoodle/core_mobile/course-session-flags';

export const IFRN_MOODLE_PRESENCIAL_URL = 'https://presencial.ava.ifrn.edu.br';

const OAUTH_PENDING_KEY = 'ifrn_moodle_oauth_pending';
const RESUME_OAUTH_KEY = 'ifrn_moodle_resume_oauth';
const PENDING_OPEN_COURSE_KEY = 'ifrn_moodle_pending_open_course';
/** Persiste mismatch Painel↔Moodle além do ciclo de logout/navegação. */
const IDENTITY_MISMATCH_KEY = 'ifrn_moodle_identity_mismatch';
/** Curso aberto pelo fluxo Painel AVA → Voltar deve retornar ao Painel. */
const COURSE_ORIGIN_KEY = 'ifrn_course_origin';
const COURSE_ORIGIN_ID_KEY = 'ifrn_course_id';
const LOG_PREFIX = '[IFRN Moodle]';
/** Diagnóstico temporário do Teste A (sessão Moodle). Sem tokens. */
const SITE_LOG = '[IFRN-SITE]';
/** Diagnóstico temporário do Teste B (abrir curso). Sem tokens. */
const COURSE_LOG = '[IFRN-COURSE]';
/** Diagnóstico temporário da pilha curso↔Painel. Sem tokens. */
const COURSE_NAV_LOG = '[IFRN-COURSE-NAV]';
/** Diagnóstico de correspondência Painel/SUAP ↔ Moodle. Sem username/tokens. */
const IDENTITY_LOG = '[IFRN-IDENTITY]';
const SUAP_ORIGIN = 'https://suap.ifrn.edu.br';

/**
 * Normaliza URL Angular/Ionic (sem query/hash; sem barra final).
 */
function normalizeAppPath(url: string): string {
    const pathOnly = (url || '').split(/[?#]/)[0] || '';

    if (!pathOnly || pathOnly === '/') {
        return pathOnly || '/';
    }

    return pathOnly.replace(/\/+$/, '') || '/';
}

/**
 * Página principal do curso (index + tabs contents/participants/…).
 * Exclui irmãos empilhados: summary, list-mod-type, {cmId}/module-preview.
 *
 * Exemplos true:
 *   /main/home/course/123
 *   /main/home/course/deep/123/contents
 * Exemplos false:
 *   /main/home/course/123/summary
 *   /main/home/course/123/456/module-preview
 *   /main/home/mod_forum/...
 */
export function isCourseIndexPath(path: string, courseId: number): boolean {
    const normalized = normalizeAppPath(path);
    const match = normalized.match(
        new RegExp(`^/main/[^/]+/course(?:/deep)*/${courseId}(?:/([^/]+))?$`),
    );

    if (!match) {
        return false;
    }

    const rest = match[1];

    if (!rest) {
        return true;
    }

    // Rotas irmãs do index (não são a página principal do curso).
    if (rest === 'summary' || rest === 'list-mod-type' || /^\d+$/.test(rest)) {
        return false;
    }

    // Tab do course index: contents, participants, grades, overview, etc.
    return true;
}

/**
 * Raiz / landing do Main Menu (Dashboard, Site home, My courses…).
 * Não inclui /course/… nem atividades (mod_*, caminhos profundos).
 */
function isMainMenuLandingPath(path: string): boolean {
    const normalized = normalizeAppPath(path);

    if (!normalized.startsWith('/main')) {
        return false;
    }

    // Qualquer rota de curso não é landing.
    if (/\/course(?:\/|$)/.test(normalized)) {
        return false;
    }

    const parts = normalized.split('/').filter(Boolean);

    // /main | /main/{tab} | /main/{tab}/{page}
    if (parts[0] !== 'main') {
        return false;
    }

    if (parts.length > 3) {
        return false;
    }

    if (parts.some((part) => part.startsWith('mod_'))) {
        return false;
    }

    // Não tratar qualquer plugin/página curta como Dashboard.
    return parts.length <= 2 || ['dashboard', 'sitehome'].includes(parts[2]);
}

/**
 * Origem do viewurl do diário NÃO é necessariamente um Moodle Mobile válido.
 * Mock local (127.0.0.1:8002) não tem tool_mobile_get_public_config / wstoken.
 * Para CoreSites usamos só hosts Moodle reais; localhost → Presencial.
 */
export function resolveMoodleSiteUrl(candidate?: string | null): string {
    if (!candidate) {
        return IFRN_MOODLE_PRESENCIAL_URL;
    }

    try {
        const url = new URL(candidate);
        const host = url.hostname.toLowerCase();

        if (
            host === 'localhost'
            || host === '127.0.0.1'
            || host === '10.0.2.2'
            || host.endsWith('.local')
            || host.endsWith('.localhost')
        ) {
            return IFRN_MOODLE_PRESENCIAL_URL;
        }

        if (url.protocol !== 'https:' && url.protocol !== 'http:') {
            return IFRN_MOODLE_PRESENCIAL_URL;
        }

        return url.origin;
    } catch {
        return IFRN_MOODLE_PRESENCIAL_URL;
    }
}

/** Diagnóstico por lista permitida: caminhos, hosts e schemes arbitrários também podem conter segredos. */
function sanitizeUrlForLog(raw: string | undefined | null): { scheme?: string; host?: string; path?: string } {
    if (!raw) {
        return {};
    }

    try {
        const callback = raw.replace(/^https?:\/\//i, '').replace(/^moodlemobile\/\//i, 'moodlemobile://');
        if (/^moodlemobile:\/\//i.test(callback)) {
            return { scheme: 'moodlemobile', path: '(callback)' };
        }
        const url = new URL(raw);
        const hosts = ['suap.ifrn.edu.br', 'ava.ifrn.edu.br', 'painel.ead.ifrn.edu.br',
            'academico.ava.ifrn.edu.br', 'presencial.ava.ifrn.edu.br'];
        const paths = ['/', '/auth/suap/login.php', '/auth/suap/logout.php', '/admin/tool/mobile/launch.php',
            '/o/authorize/', '/accounts/login/', '/login/index.php', '/login/moodle-open-course'];

        return {
            scheme: ['http:', 'https:'].includes(url.protocol) ? url.protocol.slice(0, -1) : '(other)',
            host: hosts.includes(url.hostname) ? url.hostname : '(other)',
            path: paths.includes(url.pathname) ? url.pathname : '(redacted)',
        };
    } catch {
        return { path: '(unparseable)' };
    }
}

/**
 * Só serializa campos e valores de diagnóstico conhecidos; nunca percorre objetos externos.
 *
 * @param payload Campos candidatos ao diagnóstico.
 * @returns JSON contendo somente campos permitidos.
 */
function safeLogPayload(payload: Record<string, unknown>): string {
    const safe: Record<string, unknown> = {};
    const booleans = ['critical', 'isCustomURL', 'isSSOToken', 'expectsNewSite', 'pendingOAuth', 'isLoggedIn',
        'siteIdPresent', 'courseOpenedFromPainel', 'opening', 'redirectingToPainel', 'hasExpected', 'corresponde',
        'moodleUsernameAvailable', 'moodleUserIdPresent', 'authAloneWouldMatch', 'matriculaWouldMatch',
        'cpfWouldMatchButIgnoredIfMatricula', 'hasSession', 'matches', 'hadSessionBefore', 'resumeAfterSwitch',
        'sessionMatchedBefore', 'hasNativeToken', 'loggedOut', 'storedMatchingLoggedOut', 'oauthFlowActive',
        'loadSiteReturned', 'hasMatchingAfterLoad', 'identityVerified', 'hasConfig', 'found', 'opened', 'identityOnly',
        'caseA_storedWrongAccount', 'caseB_needsBrowserOAuth', 'usernameAvailable'];
    const numbers = ['courseId', 'pendingCourseId', 'enrolledCount', 'candidateCount', 'preferredLength', 'moodleLength'];
    const urls = ['siteUrl', 'rawCandidate', 'targetSiteUrl', 'requested', 'resolved', 'url', 'launchurl'];
    const values: Record<string, string[]> = {
        errorName: ['Error', 'TypeError', 'HttpErrorResponse', 'CoreError', 'CoreWSError'],
        matchedVia: ['perfil.matricula', 'perfil.username', 'perfil.identificacao', 'perfil.cpf', 'suap-auth.ifrn_username'],
        identityResult: ['matched-current', 'loaded-stored', 'need-oauth', 'oauth-mismatch'],
        preferredShape: ['digits', 'mixed', 'empty'], moodleShape: ['digits', 'mixed', 'empty'],
        reason: ['identity-mismatch-current', 'stored-matching-logged-out', 'no-session'],
        scheme: ['http', 'https', 'moodlemobile', '(other)'],
        host: ['suap.ifrn.edu.br', 'ava.ifrn.edu.br', 'painel.ead.ifrn.edu.br',
            'academico.ava.ifrn.edu.br', 'presencial.ava.ifrn.edu.br', '(other)'],
        path: ['/', '/auth/suap/login.php', '/auth/suap/logout.php', '/admin/tool/mobile/launch.php',
            '/o/authorize/', '/accounts/login/', '/login/index.php', '/login/moodle-open-course',
            '(callback)', '(redacted)', '(unparseable)'],
    };
    for (const key of booleans) {
        if (typeof payload[key] === 'boolean') {
            safe[key] = payload[key];
        }
    }
    for (const key of numbers) {
        if (typeof payload[key] === 'number' && Number.isFinite(payload[key])) {
            safe[key] = payload[key];
        }
    }
    for (const key of urls) {
        if (typeof payload[key] === 'string') {
            safe[key] = sanitizeUrlForLog(payload[key]);
        }
    }
    for (const [key, allowed] of Object.entries(values)) {
        if (typeof payload[key] === 'string' && allowed.includes(payload[key])) {
            safe[key] = payload[key];
        }
    }
    if (Array.isArray(payload.errorFrames)) {
        safe.errorFrames = payload.errorFrames
            .filter((frame): frame is string => typeof frame === 'string'
                && /^[A-Za-z0-9_$.[\]<>-]{1,100}$/.test(frame))
            .slice(0, 8);
    }

    return JSON.stringify(safe);
}

/**
 * Extrai apenas nomes de funções; caminhos de stack, URLs, query strings e texto de erro são descartados.
 *
 * @param error Erro cuja stack deve ser reduzida a nomes de funções.
 * @returns Nomes de funções seguros de até oito frames da stack.
 */
function safeErrorFrames(error: unknown): string[] {
    const stack = (error as { stack?: unknown } | null)?.stack;
    if (typeof stack !== 'string') {
        return [];
    }

    return stack.split('\n').flatMap((line) => {
        const frame = line.match(/^\s*at\s+(?:async\s+)?([A-Za-z0-9_$.[\]<>-]{1,100})(?:\s|\(|$)/)?.[1];

        return frame ? [frame] : [];
    }).slice(0, 8);
}

/**
 * Loga diagnósticos de navegação somente com campos previamente permitidos.
 *
 * @param stage Nome estático do evento de diagnóstico.
 * @param context Dados candidatos, filtrados pela lista permitida.
 */
function logSiteDiagnostic(stage: string, context: Record<string, unknown>): void {
    // eslint-disable-next-line no-console
    console.log(SITE_LOG, stage, safeLogPayload(context));
}

/**
 * Log seguro de erro CoreSites / WS (nunca token ou texto externo do erro).
 *
 * @param stage Etapa interna que originou o erro.
 * @param error Erro original; somente nome conhecido e flag crítica são registrados.
 * @param context Contexto filtrado pela lista permitida.
 */
function logSiteError(stage: string, error: unknown, context?: Record<string, unknown>): void {
    const err = error as {
        message?: string;
        critical?: boolean;
        debug?: { code?: string; details?: string };
        name?: string;
    } | null;

    // eslint-disable-next-line no-console
    console.error(SITE_LOG, stage, safeLogPayload({
        ...context,
        errorName: err?.name || (error instanceof Error ? error.constructor.name : typeof error),
        critical: err?.critical,
        errorFrames: safeErrorFrames(error),
    }));
}

export { logSiteDiagnostic, logSiteError };

/** Normaliza username Moodle/SUAP para comparação (sem logar o valor). */
function normalizeIdentity(value: string | null | undefined): string | null {
    const trimmed = (value || '').trim().toLowerCase();

    return trimmed || null;
}

/**
 * Fingerprint opaco (len + hash) — correlacionar nos logs sem expor matrícula.
 */
function identityFingerprint(value: string | null | undefined): string | null {
    const n = normalizeIdentity(value);

    if (!n) {
        return null;
    }

    let h = 2166136261;

    for (let i = 0; i < n.length; i++) {
        h ^= n.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }

    return `L${n.length}:${(h >>> 0).toString(16)}`;
}

/**
 * Classificação estrutural segura — sem caracteres do identificador.
 */
function identityShape(value: string | null | undefined): {
    available: boolean;
    length: number | null;
    shape: string | null;
} {
    const n = normalizeIdentity(value);

    if (!n) {
        return { available: false, length: null, shape: null };
    }

    let shape: string;

    if (/^\d+$/.test(n)) {
        shape = 'digits-only';
    } else if (n.includes('@')) {
        shape = 'email-like';
    } else if (/^[\d.\-/]+$/.test(n)) {
        shape = 'digits-with-separators';
    } else if (/^[a-z]+$/.test(n)) {
        shape = 'letters-only';
    } else if (/^[a-z0-9]+$/.test(n)) {
        shape = 'alphanumeric';
    } else {
        shape = 'mixed-other';
    }

    return { available: true, length: n.length, shape };
}

function identitiesMatch(
    expected: string | null | undefined,
    actual: string | null | undefined,
): boolean {
    const a = normalizeIdentity(expected);
    const b = normalizeIdentity(actual);

    return !!a && !!b && a === b;
}

/**
 * Log Identity seguro: Android/WebView costuma imprimir objetos como [object Object].
 * Só aceita payloads já sanitizados (sem username/matrícula/token).
 */
function identityLog(message: string, safePayload?: Record<string, unknown>): void {
    if (safePayload === undefined) {
        // eslint-disable-next-line no-console
        console.log(IDENTITY_LOG, message);

        return;
    }

    // eslint-disable-next-line no-console
    console.log(IDENTITY_LOG, message, safeLogPayload(safePayload));
}

/**
 * Identificadores da MESMA sessão autenticada SUAP/Painel.
 *
 * Evidência de que pertencem à mesma pessoa: todos vêm do login atual
 * (ifrn_username e/ou perfil/username retornado pelo Painel AVA → SUAP meus-dados).
 *
 * NÃO inclui nome, e-mail nem tokens.
 * Ordem: matrícula primeiro (alinhada ao username Moodle IFRN típico).
 */
function collectAllIdentityCandidates(
    authUsername: string | null | undefined,
    profile: Record<string, unknown> | null,
): { key: string; value: string }[] {
    const out: { key: string; value: string }[] = [];
    const seen = new Set<string>();

    const add = (key: string, raw: unknown): void => {
        if (typeof raw !== 'string' && typeof raw !== 'number') {
            return;
        }

        const value = normalizeIdentity(String(raw));

        if (!value || seen.has(value)) {
            return;
        }

        seen.add(value);
        out.push({ key, value });
    };

    // Perfil SUAP (via Painel authenticate.data) — campos oficiais do meus-dados.
    add('perfil.matricula', profile?.['matricula']);
    add('perfil.username', profile?.['username']);
    add('perfil.identificacao', profile?.['identificacao']);
    // CPF: mesmo perfil autenticado; Moodle pode usar CPF para alguns vínculos.
    add('perfil.cpf', profile?.['cpf']);

    // Login IFRN: pode ser matrícula OU CPF digitado / ecoado pelo token/pair.
    add('suap-auth.ifrn_username', authUsername);

    return out;
}

export type MoodleIdentityMatchResult = {
    matches: boolean;
    matchedVia: string | null;
    candidateCount: number;
    hasExpected: boolean;
};

/** O perfil do Painel define a conta solicitada; outro vínculo/CPF não a substitui. */
function allowedIdentityCandidates(candidates: { key: string; value: string }[]): { key: string; value: string }[] {
    const profileAccount = candidates.find((candidate) => candidate.key === 'perfil.matricula')
        ?? candidates.find((candidate) => candidate.key === 'perfil.username')
        ?? candidates.find((candidate) => candidate.key === 'perfil.identificacao');

    if (profileAccount) {
        return [profileAccount];
    }

    const authAccount = candidates.find((candidate) => candidate.key === 'suap-auth.ifrn_username');

    return authAccount ? [authAccount] : candidates;
}

/**
 * True se o username Moodle coincide com a identidade da sessão Painel/SUAP.
 *
 * Preferência: matrícula / username / identificação / ifrn_username.
 * CPF só entra quando não há identificador de conta do perfil nem do login.
 */
function matchMoodleAgainstCandidates(
    moodleUsername: string | null | undefined,
    candidates: { key: string; value: string }[],
): MoodleIdentityMatchResult {
    if (!candidates.length) {
        return {
            matches: false,
            matchedVia: null,
            candidateCount: 0,
            hasExpected: false,
        };
    }

    for (const candidate of allowedIdentityCandidates(candidates)) {
        if (identitiesMatch(candidate.value, moodleUsername)) {
            return {
                matches: true,
                matchedVia: candidate.key,
                candidateCount: candidates.length,
                hasExpected: true,
            };
        }
    }

    return {
        matches: false,
        matchedVia: null,
        candidateCount: candidates.length,
        hasExpected: true,
    };
}

export type MoodleIdentityEnsureResult =
    | 'matched-current'
    | 'loaded-stored'
    | 'need-oauth'
    | 'oauth-mismatch';

export interface MoodlePendingOpenCourse {
    courseId: number;
    siteUrl?: string;
    courseName?: string;
}

export interface MoodleCourseSummary {
    id: number;
    name: string;
}

export interface MoodleSessionSummary {
    userFullName: string;
    username: string;
    siteUrl: string;
    siteName: string;
    courseCount: number;
    courses: MoodleCourseSummary[];
    openedCourseId?: number;
}

/**
 * Autentica no AVA via OAuth SUAP do próprio Moodle
 * e reutiliza CoreSites / CoreCourses / CoreCourseHelper do núcleo.
 *
 * Não usa o JWT do SUAP do AuthService.
 */
@Injectable({
    providedIn: 'root',
})
export class MoodleSiteService {

    private readonly applicationRef = inject(ApplicationRef);
    private readonly environmentInjector = inject(EnvironmentInjector);

    private readonly logger = CoreLogger.getInstance('MoodleSiteService');

    /** Prepara o idioma IFRN durante a tela do Painel, fora do caminho do clique no curso. */
    prepareCourseLanguage(): Promise<void> {
        return useIfrnBrazilianPortuguese();
    }
    private readonly authService = inject(AuthService);
    private readonly painelAva = inject(PainelAvaService);
    private readonly suapEntry = inject(SuapEntryService);
    private readonly router = inject(Router);

    /** Último resumo da sessão Moodle. */
    lastSummary: MoodleSessionSummary | null = null;

    /** Último erro amigável do fluxo Moodle. */
    lastError = '';

    /** Dados para a tela de recuperação; nunca contém senha ou token. */
    lastCourseAccessIssue: {
        kind: 'identity-mismatch' | 'not-enrolled';
        expectedLogin: string | null;
        actualLogin: string | null;
    } | null = null;

    private reportCourseAccessIssue(kind: 'identity-mismatch' | 'not-enrolled', courseId: number): string {
        const expectedLogin = this.describeExpectedIdentity().value;
        const actualLogin = this.getCurrentMoodleIdentity();
        this.oauthReturnNavigating = undefined;
        this.oauthCallbackReceived = false;
        this.oauthFlowActive = false;
        sessionStorage.removeItem(OAUTH_PENDING_KEY);
        this.hideNativeCourseHandoff();
        this.lastCourseAccessIssue = { kind, expectedLogin, actualLogin };
        this.clearCourseOriginFlags();

        if (kind === 'identity-mismatch') {
            this.setIdentityMismatchPending(true);
            this.lastError = 'O Moodle entrou com uma matrícula/login diferente da conta do Painel. '
                + 'O curso não foi aberto. Entre no SUAP com a matrícula utilizada no Painel.';
        } else {
            this.lastError = `A matrícula/login ${actualLogin || 'autenticada no Moodle'} não está vinculada ao curso ${courseId}`
                + ' na lista de cursos desta conta. Entre com a matrícula vinculada à disciplina '
                + 'ou verifique sua matrícula no curso.';
        }

        return this.lastError;
    }

    /** Refaz o login do Painel exigindo a identidade que já estava ativa nele. */
    async returnToIfrnLogin(): Promise<void> {
        const expectedLogin = this.describeExpectedIdentity().value;
        this.clearAccountSwitchState();
        await CoreNavigator.navigate('/login/ifrn-login', {
            reset: true,
            animated: false,
            params: { forceLogin: true, username: expectedLogin || undefined },
        });
    }

    /**
     * Troca explícita de conta. Não fixa a próxima tentativa à identidade antiga;
     * o SUAP e a verificação posterior do Moodle continuam sendo a autoridade.
     */
    async switchSuapAccount(): Promise<void> {
        this.clearAccountSwitchState();
        await CoreNavigator.navigate('/login/marketplace-ifrn', {
            reset: true,
            animated: false,
            params: { forceLogin: true },
        });
    }

    /** Informa se há um processo de logout institucional em andamento. */
    isLogoutInProgress(): boolean {
        return !!this.activeLogout;
    }

    /** Encerra a identidade do app e a sessão Moodle atualmente ativa ao tocar Sair. */
    logoutActiveAccount(): Promise<void> {
        if (this.activeLogout) {
            return this.activeLogout;
        }

        const logout = this.performLogoutActiveAccount().finally(() => {
            if (this.activeLogout === logout) {
                this.activeLogout = undefined;
            }
        });
        this.activeLogout = logout;

        return logout;
    }

    private async performLogoutActiveAccount(): Promise<void> {
        const currentSite = CoreSites.getCurrentSite();
        const expectsReload = !!currentSite && !!CoreSitePlugins?.hasSitePluginsLoaded;
        if (typeof showLogoutTransition === 'function') {
            showLogoutTransition('Saindo da conta…', { expectReload: expectsReload });
        }
        this.clearAccountSwitchState();

        // removeAccount=false mantém metadados e sessões de outras contas; o
        // logout forçado invalida somente o site Moodle que está ativo agora.
        // Quando há site plugins carregados, CoreLoginLogoutPage navega para /login
        // (que já redireciona ao Marketplace IFRN) e chama window.location.reload();
        // omitir redirectPath nesse ramo evita gravar um redirect redundante em
        // CoreRedirects. Sem site plugins, redirectPath leva direto ao Marketplace
        // sem passar por /login/sites.
        if (currentSite) {
            try {
                await CoreSites.logout({
                    forceLogout: true,
                    removeAccount: false,
                    ...(expectsReload
                        ? {}
                        : {
                            redirectPath: '/login/marketplace-ifrn',
                            redirectOptions: { animated: false },
                        }),
                });
            } catch (error) {
                if (typeof clearLogoutTransition === 'function') {
                    clearLogoutTransition();
                }
                throw error;
            }
        }
    }

    private clearAccountSwitchState(): void {
        this.suapEntry.cancel();
        this.dismissCourseRecovery();
        this.redirectingToPainel = false;
        sessionStorage.removeItem('ifrn_mobile_suap_error_v1');
        this.authService.logout();
        this.painelAva.clearSession();
    }

    /**
     * True após mismatch de identidade (Caso B): a página NÃO deve auto-iniciar OAuth.
     * A recuperação da identidade acontece pelo login principal.
     */
    identityMismatchPending = false;

    /** Impede duas preparações OAuth de curso em paralelo / reentrância. */
    private oauthFlowActive = false;
    private courseOAuthResumeArmed = false;

    private loginObserverRegistered = false;

    /**
     * Observer de NavigationEnd para Painel→curso→Painel.
     * Criado no máximo uma vez (serviço root).
     */
    private courseNavObserverRegistered = false;

    /**
     * True só depois que a URL do course index do courseId marcado foi vista.
     * Evita redirecionar no salto intermediário /login → /main antes do curso abrir.
     */
    private courseOpenedFromPainel = false;
    private courseOriginSiteId?: string;

    /** URL anterior (path) para detectar saída course → main. */
    private previousCourseNavUrl = '';

    /** Evita redirect duplicado se NavigationEnd disparar em sequência. */
    private redirectingToPainel = false;

    /** Uma única abertura IFRN por vez, inclusive durante o retorno do OAuth. */
    private courseOpening: {
        courseId: number;
        siteId: string;
        attempt: CourseOpeningAttempt;
        promise: Promise<number>;
    } | null = null;
    private openingAttempt?: CourseOpeningAttempt;
    private sessionOpening?: {
        courseId: number;
        siteUrl: string;
        attempt: CourseOpeningAttempt;
        promise: Promise<'opened' | 'need-connect' | 'cancelled'>;
        detachOrigin?: () => void;
    };
    private oauthPreparation?: Promise<'switched' | 'opened' | 'already-active'>;
    private courseOAuthBrowser?: InAppBrowserObject;
    private readonly nativeCourseLoginQueue = new NativeCourseLoginQueue();

    private cancelSilentCourseSso?: () => void;
    private courseSsoGeneration = 0;
    private durableCourseSessionAttempt?: CoreSitesSessionAttempt;
    private courseSsoCleanup?: Promise<void>;
    private courseOAuthBrowserSubscriptions: Array<{ unsubscribe: () => void }> = [];
    private cancelledCourseId?: number;
    private cancelledOpeningForPanelCourseId?: number;
    private disposeCourseProgression?: () => void;

    private navigationShellInitialized = false;
    private activeLogout?: Promise<void>;
    private oauthReturnNavigating?: { phase: 'landing' } | {
        phase: 'resuming';
        origin?: AbortSignal;
        isOwnerCurrent: () => boolean;
        nativeNavigationStarted: boolean;
    };
    private oauthCallbackReceived = false;

    /** Cobre a transição visual até o curso nativo estar pronto para aparecer. */
    showNativeCourseHandoff(courseName?: string, message = 'Preparando disciplina…'): void {
        document.documentElement.classList.add('ifrn-course-opening');
        showHandoffLoading(this.applicationRef, this.environmentInjector, {
            courseName: courseName || this.getPendingOpenCourse()?.courseName,
            message,
            onCancel: () => this.cancelNativeCourseHandoff(),
        });
    }

    /** Cancela somente a abertura/SOO em curso e preserva a sessão já autenticada. */
    private cancelNativeCourseHandoff(): void {
        if (this.cancelCourseOpeningForPanelExit()) {
            return;
        }

        this.dismissCourseRecovery();
        this.redirectToPainelAva();
    }

    hideNativeCourseHandoff(): void {
        hideHandoffLoading();
        if (!this.isNativeCourseHandoffActive()) {
            document.documentElement.classList.remove('ifrn-course-opening');
        }
    }

    isNativeCourseHandoffActive(): boolean {
        // Somente enquanto a abertura nativa está em andamento.
        // Não amarrar a pending_open_course / oauthFlowActive: isso reexibia o
        // overlay após o curso abrir (ou no OAuth) e o usuário ficava em loading eterno.
        return !!this.courseOpening || !!this.sessionOpening || !!this.oauthPreparation || !!this.oauthReturnNavigating;
    }

    /** Impede que uma seleção tardia da aba padrão desative a ponte durante a retomada. */
    blockLandingDuringCourseResume(): boolean {
        const resume = this.oauthReturnNavigating;
        if (resume?.phase !== 'resuming' || resume.origin?.aborted
            || !resume.isOwnerCurrent() || resume.nativeNavigationStarted) {
            return false;
        }

        this.sessionOpening?.attempt.record('competing-landing-blocked', 'ok');

        return true;
    }

    ensurePainelRouteRegistered(): void {
        const routes = this.router.config;
        const hasPainel = routes.some(r => r.path === 'login/painel')
            || routes.some(r => r.path === 'login' && r.children?.some(c => c.path === 'painel'));

        if (!hasPainel) {
            routes.unshift({
                path: 'login/painel',
                loadComponent: () =>
                    import('@/MoodleIFRN/painel/painel').then(m => m.PainelPage),
            });
            this.router.resetConfig(routes);
        }
    }

    initializeIfrnNavigationShell(): void {
        if (this.navigationShellInitialized) {
            return;
        }

        this.navigationShellInitialized = true;
        document.addEventListener('ionBackButton', this.onIfrnCourseBackButton);
        // O ion-back-button usa o histórico por aba do router outlet do Ionic e
        // pode revelar uma página de curso anterior após retornar ao Painel IFRN.
        // Trata o botão da barra do índice do curso antes que o Ionic desempilhe essa pilha.
        document.addEventListener('click', this.onIfrnCourseBackClick, true);
        if (typeof installQuizNavigationSwipe === 'function') {
            installQuizNavigationSwipe(document);
        }
        if (typeof installModuleLoadingHeader === 'function') {
            installModuleLoadingHeader({
                doc: document,
                router: this.router,
                applicationRef: this.applicationRef,
                environmentInjector: this.environmentInjector,
                isCurrentSiteIfrn: () => this.isCurrentSiteIfrn(),
            });
        }
        this.ensurePainelRouteRegistered();
        document.documentElement.classList.add('ifrn-shell');
        this.syncIfrnAvaSiteThemeClass();
        // Bootstrap após reload do Painel: cobre o WebView preto até a ponte/curso.
        if (shouldShowCourseHandoffOnBoot()) {
            this.showNativeCourseHandoff();
        }
        this.ensureLoginObserver();
        this.ensureCourseNavObserver();
        this.router.events.subscribe((event) => {
            if (event instanceof NavigationError) {
                if (typeof resolveMessagesTabRelativeFallback === 'function' && this.isCurrentSiteIfrn()) {
                    const messagesFallback = resolveMessagesTabRelativeFallback(this.router.url, event.url);
                    if (messagesFallback) {
                        setTimeout(() => {
                            void CoreNavigator.navigate(messagesFallback);
                        }, 0);
                    }
                }

                return;
            }
            if (!(event instanceof NavigationEnd)) {
                return;
            }
            const path = event.urlAfterRedirects || event.url;
            // A rota pode chegar antes dos dados e do tema da página nativa.
            // openCourseById libera a cobertura depois de confirmar o primeiro paint.
            if (/\/course(?:\/deep)*\/\d+/.test(path)) {
                return;
            }
            if (path.includes('/login/painel')) {
                this.redirectingToPainel = false;
                // O Router pode retornar aqui antes de as flags de origem do curso serem definidas,
                // enquanto a restauração da sessão ainda está pendente. O próprio
                // sessionOpening ativo identifica o handoff cancelável.
                const returnedToPanel = normalizeAppPath(path) === '/login/painel';
                if (returnedToPanel) {
                    // Keep the shared cover until the destination Panel has prepared its view.
                    const cancelledOpening = this.cancelCourseOpeningForPanelExit(false, true);
                    if (!cancelledOpening && this.cancelSilentCourseSso) {
                        // A validação no InAppBrowser pode estar pendente antes de existir uma abertura nativa.
                        this.dismissCourseRecovery();
                    }
                } else {
                    this.hideNativeCourseHandoff();
                }

                return;
            }
            // Não esconder durante a passagem /login → /main → curso.
            if (this.courseOpening || this.oauthReturnNavigating) {
                return;
            }
            if (path.includes('/login/moodle-open-course')) {
                return;
            }
            if (!isNativeMoodleLanding(path)) {
                this.hideNativeCourseHandoff();
            }
        });
    }

    /**
     * Identifica se o estudante está em uma tentativa de prova ativa (questões ou
     * resumo pendente de envio) para bloquear a saída pelo botão Voltar do Android.
     * Mantém o retorno liberado antes de iniciar, na revisão, em erro/aborte ou
     * quando o envio no aplicativo não estiver disponível.
     */
    private isActiveQuizAttemptVisible(): boolean {
        if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') {
            return false;
        }

        const players = document.querySelectorAll('page-addon-mod-quiz-player:not(.ion-page-hidden)');
        for (const player of Array.from(players)) {
            if (player.querySelector('form[name="addon-mod_quiz-player-form"]')
                || player.querySelector('.core-loading-container')) {
                return true;
            }
            if (player.querySelector('ion-card.addon-mod_quiz-table')
                && player.querySelector('[collapsible-footer] ion-button:not([core-link])')) {
                return true;
            }
        }

        return false;
    }

    private readonly onIfrnCourseBackButton = (event: BackButtonEvent): void => {
        // Overlays e abas internas mantêm prioridade. Durante tentativa ativa da prova,
        // impede sair pelo botão Voltar físico; no índice do curso IFRN, evita restaurar
        // uma página em cache pertencente a outro ambiente.
        event.detail.register(BackButtonPriority.CORE_TABS - 1, (next) => {
            if (this.isActiveQuizAttemptVisible()) {
                return;
            }
            if (this.cancelCourseOpeningForPanelExit()) {
                return;
            }
            if (!this.returnToPainelOnCourseExit()) {
                next();
            }
        });
    };

    private readonly onIfrnCourseBackClick = (event: MouseEvent): void => {
        const path = event.composedPath();
        const button = path.find((target): target is HTMLElement =>
            target instanceof HTMLElement && target.tagName === 'ION-BACK-BUTTON',
        );
        if (!button?.closest('.ifrn-course-back')) {
            return;
        }

        if (this.cancelCourseOpeningForPanelExit()) {
            event.preventDefault();
            event.stopImmediatePropagation();

            return;
        }

        if (!this.returnToPainelOnCourseExit(false)) {
            return;
        }

        event.preventDefault();
        event.stopImmediatePropagation();
        this.redirectToPainelAva();
    };

    /** Cancela o handoff iniciado no Painel, sem deixar o Voltar nativo cair no Dashboard Moodle. */
    private cancelCourseOpeningForPanelExit(navigate = true, preserveHandoff = false): boolean {
        if (this.cancelledOpeningForPanelCourseId && this.isNativeCourseHandoffActive()) {
            return true;
        }

        const operation = this.courseOpening || this.sessionOpening;
        // Durante a restauração da sessão, o marcador de origem do curso só é definido após
        // a verificação da matrícula. O próprio sessionOpening ativo comprova que
        // este handoff cancelável veio de um curso selecionado.
        if (!operation || (!this.sessionOpening && sessionStorage.getItem(COURSE_ORIGIN_KEY) !== 'painel')) {
            return false;
        }

        const courseId = operation?.courseId;
        if (!Number.isSafeInteger(courseId) || !courseId) {
            return false;
        }

        this.cancelledCourseId = courseId;
        this.cancelledOpeningForPanelCourseId = courseId;
        operation.attempt.cancel();
        this.clearPendingOpenCourse();
        this.clearCourseOriginFlags();
        if (!preserveHandoff) {
            this.hideNativeCourseHandoff();
        }
        if (navigate) {
            this.redirectToPainelAva();
        }

        return true;
    }

    /** Cancelamento explícito pelo usuário; nenhum redirecionamento automático. */
    dismissCourseRecovery(): void {
        this.cancelCourseOAuthBrowser();
        void this.deleteCourseLaunchIfAvailable().catch(() => undefined);
        this.cancelledCourseId = this.courseOpening?.courseId;
        this.courseOpening?.attempt.cancel();
        this.sessionOpening?.attempt.cancel();
        this.openingAttempt?.cancel();
        this.clearPendingOpenCourse();
        this.clearCourseOriginFlags();
        this.setIdentityMismatchPending(false);
        sessionStorage.removeItem(OAUTH_PENDING_KEY);
        sessionStorage.removeItem(RESUME_OAUTH_KEY);
        this.oauthFlowActive = false;
        this.oauthReturnNavigating = undefined;
        this.oauthCallbackReceived = false;
        this.lastCourseAccessIssue = null;
        this.lastError = '';
        this.hideNativeCourseHandoff();
    }

    /** Permite uma nova tentativa explícita após um navegador que nunca retornou; mantém o curso e todas as sessões. */
    releaseOAuthBrowserWait(): void {
        this.cancelCourseOAuthBrowser();
        void this.deleteCourseLaunchIfAvailable().catch(() => undefined);
        this.oauthFlowActive = false;
        this.oauthCallbackReceived = false;
        sessionStorage.removeItem(OAUTH_PENDING_KEY);
        sessionStorage.removeItem(RESUME_OAUTH_KEY);
        this.hideNativeCourseHandoff();
    }

    get courseSessionQuarantined(): boolean {
        return CoreSites?.isIfrnSessionQuarantined?.() === true;
    }

    /** Evita enfileirar escritas na fila SQLite compartilhada quando o resultado terminal é desconhecido. */
    private scheduleCourseLaunchCleanup(): void {
        if (!this.courseSessionQuarantined) {
            this.courseSsoCleanup = this.nativeCourseLoginQueue.idle()
                .then(() => this.deleteCourseLaunchIfAvailable()).catch(() => undefined);
        }
    }

    private async deleteCourseLaunchIfAvailable(): Promise<void> {
        if (!this.courseSessionQuarantined) {
            await CoreConfig.delete(LOGIN_SSO_LAUNCH_DATA);
        }
    }

    /** Fecha somente o InAppBrowser de OAuth dos cursos e descarta o launch pendente. */
    cancelCourseOAuthBrowser(): void {
        this.courseSsoGeneration = (this.courseSsoGeneration || 0) + 1;
        const durableAttempt = this.durableCourseSessionAttempt;
        if (durableAttempt) {
            this.durableCourseSessionAttempt = undefined;
            void CoreSites.cancelSessionAttempt(durableAttempt).catch(() => undefined);
        }
        const cancel = this.cancelSilentCourseSso;
        cancel?.();
        this.cancelSilentCourseSso = undefined;
        const browser = this.courseOAuthBrowser;
        this.courseOAuthBrowser = undefined;
        this.courseOAuthBrowserSubscriptions.forEach(subscription => subscription.unsubscribe());
        this.courseOAuthBrowserSubscriptions = [];
        if (browser || cancel) {
            this.oauthCallbackReceived = false;
            if (!cancel) {
                browser?.close();
            }
            this.scheduleCourseLaunchCleanup();
        }
    }

    /** Resultado da sessão do navegador usado pela ponte para distinguir cancelamento de callback. */
    hasCourseOAuthCallbackReceived(): boolean {
        return this.oauthCallbackReceived;
    }

    /** Abre a saída SUAP do Moodle no mesmo InAppBrowser, preservando o fluxo do app. */
    openCourseAccountLogout(siteUrl: string): void {
        this.cancelCourseOAuthBrowser();
        const origin = new URL(resolveMoodleSiteUrl(siteUrl)).origin;
        const browser = CoreOpener.openInApp(`${origin}/auth/suap/logout.php`, {
            hidden: 'yes',
            location: 'no',
            footer: 'no',
            hideurlbar: 'yes',
            hidenavigationbuttons: 'yes',
            toolbarcolor: '#ffffff',
            closebuttoncolor: '#1351b4',
            navigationbuttoncolor: '#1351b4',
            closebuttoncaption: 'Voltar ao app',
            clearcache: 'no',
            clearsessioncache: 'no',
        });
        this.courseOAuthBrowser = browser;

        const setVisibility = (url: string): void => {
            let show = false;
            try {
                show = new URL(url).origin === SUAP_ORIGIN;
            } catch {
                // Redirecionamentos não HTTP permanecem ocultos.
            }
            try {
                if (show) browser.show();
                else browser.hide();
            } catch {
                // Mantém o handoff nativo como fallback.
            }
        };
        this.courseOAuthBrowserSubscriptions = [
            browser.on('loadstart').subscribe(event => setVisibility(event.url || '')),
            browser.on('loadstop').subscribe(event => setVisibility(event.url || '')),
            browser.on('exit').subscribe(() => {
                if (this.courseOAuthBrowser !== browser) return;
                this.courseOAuthBrowser = undefined;
                this.courseOAuthBrowserSubscriptions = [];
            }),
        ];
    }

    isCurrentSiteIfrn(): boolean {
        try {
            const host = new URL(CoreSites.getCurrentSite()?.getURL() || '').hostname;
            return host === 'ava.ifrn.edu.br' || host.endsWith('.ava.ifrn.edu.br');
        } catch {
            return false;
        }
    }

    /**
     * Mantém a classe de tema DSGOV `ifrn-ava-site` ativa enquanto o site atual for um AVA IFRN,
     * independentemente da flag de retorno ao Painel (`ifrn-course-context`).
     */
    syncIfrnAvaSiteThemeClass(): void {
        if (typeof document === 'undefined' || !document.documentElement?.classList) {
            return;
        }
        const site = CoreSites.getCurrentSite();
        const activeIfrnSite = !!site && !site.isLoggedOut() && this.isCurrentSiteIfrn();
        document.documentElement.classList.toggle('ifrn-ava-site', activeIfrnSite);
    }

    /** Mantém a recuperação vinculada ao curso, mesmo após sua abertura. */
    getCourseRecoveryTarget(): MoodlePendingOpenCourse | null {
        const pending = this.getPendingOpenCourse();
        if (pending) {
            return pending;
        }
        const courseId = Number(sessionStorage.getItem(COURSE_ORIGIN_ID_KEY));
        if (!Number.isFinite(courseId) || courseId <= 0) {
            return null;
        }
        return { courseId, siteUrl: CoreSites.getCurrentSite()?.getURL() };
    }

    /** Entrada única IFRN após bloquear inicialização/retorno no Dashboard antigo. */
    async openIfrnEntry(): Promise<void> {
        const recovery = this.getCourseRecoveryTarget();
        if (this.isIdentityMismatchPending() && recovery) {
            this.hideNativeCourseHandoff();
            await CoreNavigator.navigate('/login/moodle-open-course', {
                animated: false,
                params: { courseId: recovery.courseId, courseName: recovery.courseName, identityOnly: true },
            });
            return;
        }
        this.clearCourseOriginFlags();
        this.clearPendingOpenCourse();
        this.setIdentityMismatchPending(false);
        sessionStorage.removeItem(OAUTH_PENDING_KEY);
        sessionStorage.removeItem(RESUME_OAUTH_KEY);
        this.oauthReturnNavigating = undefined;
        this.oauthCallbackReceived = false;
        this.oauthFlowActive = false;
        this.redirectingToPainel = false;
        this.hideNativeCourseHandoff();

        if (this.painelAva.hasDashboard()) {
            this.redirectToPainelAva();

            return;
        }

        // O login IFRN já verifica token/biometria; não usar a sessão Moodle
        // como prova de que há autenticação válida no Painel.
        await CoreNavigator.navigate('/login/ifrn-login', { reset: true, animated: false });
    }

    /** Lê flag persistida de mismatch (sobrevive a logout/navegação). */
    isIdentityMismatchPending(): boolean {
        return this.identityMismatchPending
            || sessionStorage.getItem(IDENTITY_MISMATCH_KEY) === '1';
    }

    /** Marca / limpa mismatch Painel↔Moodle (memória + sessionStorage). */
    setIdentityMismatchPending(pending: boolean): void {
        this.identityMismatchPending = pending;

        if (pending) {
            sessionStorage.setItem(IDENTITY_MISMATCH_KEY, '1');
        } else {
            sessionStorage.removeItem(IDENTITY_MISMATCH_KEY);
        }
    }

    /**
     * Garante o listener de LOGIN (retorno do OAuth) e diagnóstico do deep link.
     */
    ensureLoginObserver(): void {
        if (this.loginObserverRegistered) {
            return;
        }

        this.loginObserverRegistered = true;

        // Retorno oficial do Moodle: handleOpenURL → APP_LAUNCHED_URL →
        // validateBrowserSSOLogin → newSite. O IAB compartilha o mesmo handler.
        // SSO NÃO usa CoreSites.getUserToken(); o wstoken vem no callback validado.
        CoreEvents.on(CoreEvents.APP_LAUNCHED_URL, (data) => {
            const url = data?.url || '';
            const isSsoToken = CoreCustomURLSchemes.isCustomURLToken(url);
            if (isSsoToken && sessionStorage.getItem(OAUTH_PENDING_KEY) === '1') {
                this.oauthCallbackReceived = true;
            }
            // eslint-disable-next-line no-console
            console.log(SITE_LOG, 'callback deep link APP_LAUNCHED_URL', safeLogPayload({
                ...sanitizeUrlForLog(url),
                isCustomURL: CoreCustomURLSchemes.isCustomURL(url),
                isSSOToken: isSsoToken,
                // SSO: token embutido no scheme — não chama getUserToken
                expectsNewSite: isSsoToken,
            }));
            identityLog('callback recebido', {
                isSSOToken: isSsoToken,
                pendingOAuth: sessionStorage.getItem(OAUTH_PENDING_KEY) === '1',
            });
            if (isSsoToken
                && sessionStorage.getItem(OAUTH_PENDING_KEY) === '1'
                && this.getPendingOpenCourse()) {
                // Só o LOGIN nativo confirma que o token de retorno foi aceito.
                this.oauthCallbackReceived = true;
            }
        });

        // Se algo ainda abrir InAppBrowser, registrar eventos sem query.
        CoreEvents.on(CoreEvents.IAB_LOAD_START, (event) => {
            // eslint-disable-next-line no-console
            console.log(SITE_LOG, 'IAB loadstart', sanitizeUrlForLog(event?.url));
        });
        CoreEvents.on(CoreEvents.IAB_LOAD_STOP, (event) => {
            // eslint-disable-next-line no-console
            console.log(SITE_LOG, 'IAB loadstop', sanitizeUrlForLog(event?.url));
        });
        CoreEvents.on(CoreEvents.IAB_EXIT, () => {
            // eslint-disable-next-line no-console
            console.log(SITE_LOG, 'IAB exit');
        });

        CoreEvents.on(CoreEvents.SITE_UPDATED, () => {
            this.syncIfrnAvaSiteThemeClass();
        });
        CoreEvents.on(CoreEvents.LOGOUT, () => {
            this.syncIfrnAvaSiteThemeClass();
        });
        CoreEvents.on(CoreEvents.SESSION_EXPIRED, () => {
            this.syncIfrnAvaSiteThemeClass();
        });

        CoreEvents.on(CoreEvents.LOGIN, () => {
            this.syncIfrnAvaSiteThemeClass();
            if (this.courseSessionQuarantined) {
                return;
            }
            const site = CoreSites.getCurrentSite();
            if (site && !site.isLoggedOut() && CoreSites.isLoggedIn()
                && site.getURL().replace(/\/$/, '') === 'https://academico.ava.ifrn.edu.br') {
                markNativeSuapEntryAuthenticated(site.getId());
            }
            const match = this.matchCurrentMoodleIdentity();

            // eslint-disable-next-line no-console
            console.log(SITE_LOG, 'CoreEvents.LOGIN — sessão Moodle', safeLogPayload({
                isLoggedIn: CoreSites.isLoggedIn(),
                siteUrl: site?.getURL() || null,
                siteIdPresent: !!site?.getId(),
                pendingOAuth: sessionStorage.getItem(OAUTH_PENDING_KEY) === '1',
                note: 'SSO usa newSite(token do deep link), não getUserToken',
            }));
            identityLog('nova sessão Moodle criada', {
                siteIdPresent: !!site?.getId(),
                hasExpected: match.hasExpected,
                candidateCount: match.candidateCount,
                matchedVia: match.matchedVia,
            });
            identityLog(`nova sessão corresponde = ${match.matches}`);

            this.logIdentityDiagnostics('CoreEvents.LOGIN');

            if (sessionStorage.getItem(OAUTH_PENDING_KEY) !== '1') {
                this.oauthFlowActive = false;

                return;
            }

            // LOGIN ocorre antes de urlschemes concluir navigateToSiteHome.
            // O redirectPath oficial retorna à ponte IFRN; somente ela retoma
            // o curso. Um timer aqui concorria com ngOnInit da ponte e com /main.
            this.oauthReturnNavigating = this.oauthCallbackReceived || this.oauthFlowActive ? { phase: 'landing' } : undefined;
            this.oauthCallbackReceived = false;
            this.oauthFlowActive = false;
            if (this.oauthReturnNavigating) {
                this.showNativeCourseHandoff(
                    this.getPendingOpenCourse()?.courseName,
                    'Retomando disciplina…',
                );
            }
        });
    }

    /** Consome o retorno OAuth apenas quando a ponte oficial estiver ativa. */
    async resumePendingOAuthCourse(origin?: AbortSignal): Promise<boolean> {
        if (this.courseSessionQuarantined || (CoreSites?.canUseIfrnSessionProtocol?.() === true
                && this.oauthReturnNavigating?.phase !== 'landing')) {
            return false;
        }
        const pending = this.getPendingOpenCourse();
        if (origin?.aborted || sessionStorage.getItem(OAUTH_PENDING_KEY) !== '1' || !pending
            || !this.hasMatchingPresencialSession(pending.siteUrl)) {
            return false;
        }

        sessionStorage.removeItem(OAUTH_PENDING_KEY);
        const resume = {
            phase: 'resuming' as const,
            origin,
            isOwnerCurrent: this.captureCourseOpeningOwner(),
            nativeNavigationStarted: false,
        };
        this.oauthReturnNavigating = resume;
        this.showNativeCourseHandoff(pending.courseName, 'Retomando disciplina…');
        this.oauthCallbackReceived = false;
        try {
            await this.afterOAuthLogin(origin);
        } finally {
            if (this.oauthReturnNavigating === resume) {
                this.oauthReturnNavigating = undefined;
            }
        }

        return true;
    }

    /**
     * Agenda abertura de um courseid Moodle após OAuth (ou imediatamente se já houver sessão).
     */
    setPendingOpenCourse(pending: MoodlePendingOpenCourse): void {
        const normalized: MoodlePendingOpenCourse = {
            ...pending,
            siteUrl: resolveMoodleSiteUrl(pending.siteUrl),
        };

        sessionStorage.setItem(PENDING_OPEN_COURSE_KEY, JSON.stringify(normalized));
    }

    getPendingOpenCourse(): MoodlePendingOpenCourse | null {
        const raw = sessionStorage.getItem(PENDING_OPEN_COURSE_KEY);

        if (!raw) {
            return null;
        }

        try {
            const parsed = JSON.parse(raw) as MoodlePendingOpenCourse;

            if (!parsed || typeof parsed.courseId !== 'number' || parsed.courseId <= 0) {
                return null;
            }

            return {
                ...parsed,
                siteUrl: resolveMoodleSiteUrl(parsed.siteUrl),
            };
        } catch {
            return null;
        }
    }

    clearPendingOpenCourse(): void {
        sessionStorage.removeItem(PENDING_OPEN_COURSE_KEY);
    }

    /**
     * Marca que o curso foi aberto pelo Painel AVA (não pelo Dashboard Moodle).
     * O observer de NavigationEnd só redireciona quando essas flags existem.
     */
    private markCourseOriginFromPainel(courseId: number): void {
        document.documentElement.classList.add('ifrn-course-context');
        this.syncIfrnAvaSiteThemeClass();
        this.courseOriginSiteId = CoreSites.getCurrentSiteId();
        sessionStorage.setItem(COURSE_ORIGIN_KEY, 'painel');
        sessionStorage.setItem(COURSE_ORIGIN_ID_KEY, String(courseId));
        this.courseOpenedFromPainel = false;
        this.redirectingToPainel = false;
        this.previousCourseNavUrl = normalizeAppPath(CoreNavigator.getCurrentPath() || '');
        // eslint-disable-next-line no-console
        console.log(COURSE_NAV_LOG, 'origin=painel');
        this.ensureCourseNavObserver();
    }

    /** Remove flags de origem Painel↔curso (após redirect ou falha ao abrir). */
    private clearCourseOriginFlags(): void {
        this.stopNativeCourseProgression();
        this.courseOriginSiteId = undefined;
        sessionStorage.removeItem(COURSE_ORIGIN_KEY);
        sessionStorage.removeItem(COURSE_ORIGIN_ID_KEY);
        this.courseOpenedFromPainel = false;
        document.documentElement.classList.remove('ifrn-course-context');
    }

    /**
     * Observa seções e módulos renderizados do curso e libera o observador junto com a rota.
     *
     * @param courseId ID exato do curso Moodle selecionado no Painel.
     */
    private startNativeCourseProgression(courseId: number): void {
        this.stopNativeCourseProgression();
        this.disposeCourseProgression = observeNativeCourseProgression(document, courseId);
    }

    /** Desconecta os observadores de revelação e torna visíveis quaisquer nós pendentes fora da tela. */
    private stopNativeCourseProgression(): void {
        this.disposeCourseProgression?.();
        this.disposeCourseProgression = undefined;
    }

    /**
     * Observer único de NavigationEnd.
     * Só redireciona Painel quando: origin=painel + curso já aberto +
     * saída de course/{id} (index/tabs) para landing /main|dashboard.
     * Não intercepta Back global nem rotas filhas (mod/quiz/PDF/fórum…).
     */
    private ensureCourseNavObserver(): void {
        if (this.courseNavObserverRegistered) {
            return;
        }

        this.courseNavObserverRegistered = true;
        this.previousCourseNavUrl = normalizeAppPath(CoreNavigator.getCurrentPath() || '');

        this.router.events.subscribe((event) => {
            if (event instanceof NavigationError && this.courseOpening) {
                logSiteError('NavigationError durante abertura IFRN', event.error, {
                    courseId: this.courseOpening.courseId,
                    path: normalizeAppPath(event.url),
                });
            }

            if (event instanceof NavigationEnd) {
                this.handleCourseNavEnd(event.urlAfterRedirects || event.url);
            }
        });
    }

    /**
     * Reage a cada NavigationEnd. Sem flags → no-op (Dashboard Moodle intacto).
     */
    private handleCourseNavEnd(url: string): void {
        this.syncIfrnAvaSiteThemeClass();
        const path = normalizeAppPath(url);
        if (this.cancelledCourseId && isCourseIndexPath(path, this.cancelledCourseId)) {
            this.clearCourseOriginFlags();
            this.redirectToPainelAva();

            return;
        }
        const previousPath = this.previousCourseNavUrl;

        this.previousCourseNavUrl = path;

        if (this.redirectingToPainel) {
            return;
        }

        const origin = sessionStorage.getItem(COURSE_ORIGIN_KEY);
        const courseIdRaw = sessionStorage.getItem(COURSE_ORIGIN_ID_KEY);

        if (origin === 'painel') {
            // eslint-disable-next-line no-console
            console.log(COURSE_NAV_LOG, 'NavigationEnd', safeLogPayload({
                previousPath,
                path,
                courseId: Number(courseIdRaw),
                courseOpenedFromPainel: this.courseOpenedFromPainel,
                opening: !!this.courseOpening,
                redirectingToPainel: this.redirectingToPainel,
            }));
        }

        if (origin !== 'painel' || !courseIdRaw) {
            this.courseOpenedFromPainel = false;

            return;
        }

        const courseId = Number(courseIdRaw);

        if (!Number.isFinite(courseId) || courseId <= 0) {
            this.clearCourseOriginFlags();

            return;
        }

        // 1) Curso principal (index + tabs) ficou visível → liberar o retorno.
        if (isCourseIndexPath(path, courseId)) {
            if (!this.courseOpenedFromPainel) {
                this.courseOpenedFromPainel = true;
                // eslint-disable-next-line no-console
                console.log(COURSE_NAV_LOG, 'course opened');
            }

            return;
        }

        // Ainda não vimos o course index (ex.: /login → /main no deep link).
        if (!this.courseOpenedFromPainel) {
            return;
        }

        // Mesmo após reconhecer o index, não disputar transições de entrada.
        if (this.courseOpening) {
            return;
        }

        // 2) Só redireciona ao sair do index do curso marcado para a landing do Main Menu.
        //    course → mod_*/quiz/PDF/fórum: destino NÃO é landing → ignore.
        if (
            previousPath
            && isCourseIndexPath(previousPath, courseId)
            && isMainMenuLandingPath(path)
        ) {
            // eslint-disable-next-line no-console
            console.log(COURSE_NAV_LOG, 'leaving course to main');
            // eslint-disable-next-line no-console
            console.log(COURSE_NAV_LOG, 'redirecting to painel');

            // Limpa estado ANTES do assign (evita reentrância / segundo redirect).
            this.redirectingToPainel = true;
            this.clearCourseOriginFlags();
            this.redirectToPainelAva();
        } else if (isMainMenuLandingPath(path) || (
            /\/course(?:\/deep)*\/\d+/.test(path)
            && Number(path.match(/\/course(?:\/deep)*\/(\d+)/)?.[1]) !== courseId
        )) {
            // A origem vale apenas para este curso. Após sair para outra área,
            // uma abertura futura pelo Dashboard não deve herdar a flag antiga.
            this.clearCourseOriginFlags();
        }
    }

    /** Mesmo destino do goBack() da ponte moodle-open-course. */
    returnToPainelOnCourseExit(shouldNavigate = true): boolean {
        // Os guards executam antes de NavigationEnd. Tratar aqui a saída evita
        // que a landing nativa seja redirecionada primeiro para o marketplace.
        const courseId = Number(sessionStorage.getItem(COURSE_ORIGIN_ID_KEY));
        const currentPath = normalizeAppPath(this.router.url || CoreNavigator.getCurrentPath() || '');
        const site = CoreSites.getCurrentSite();

        if (this.redirectingToPainel || this.isNativeCourseHandoffActive() || this.oauthFlowActive
            || this.identityMismatchPending || !this.courseOpenedFromPainel
            || sessionStorage.getItem(COURSE_ORIGIN_KEY) !== 'painel'
            || !Number.isSafeInteger(courseId) || courseId <= 0
            || !isCourseIndexPath(currentPath, courseId)
            || !site || site.isLoggedOut() || !this.isCurrentSiteIfrn()
            || !this.authService.isAuthenticated() || !this.painelAva.hasDashboard()) {
            return false;
        }

        this.redirectingToPainel = true;
        this.clearCourseOriginFlags();
        if (shouldNavigate) {
            this.redirectToPainelAva();
        } else {
            // Os guards devolvem uma UrlTree; monta a mesma cobertura antes de trocar a rota.
            this.showNativeCourseHandoff(undefined, 'Voltando ao Painel AVA…');
        }

        return true;
    }

    /** Abre o painel via navegação interna Angular, preservando a sessão e o estado do app. */
    redirectToPainelAva(): void {
        this.ensurePainelRouteRegistered();
        this.redirectingToPainel = false;
        this.showNativeCourseHandoff(undefined, 'Voltando ao Painel AVA…');
        void CoreNavigator.navigate('/login/painel', { reset: true, animated: false });
    }

    /** Somente o curso cuja matrícula já foi validada neste ambiente e nesta conta. */
    canManageCourseDownloads(courseId: number): boolean {
        const site = CoreSites.getCurrentSite();

        return !!site && !site.isLoggedOut() && CoreSites.isLoggedIn() && this.isCurrentSiteIfrn()
            && !!this.courseOriginSiteId && this.courseOriginSiteId === site.getId()
            && Number.isSafeInteger(courseId) && courseId > 0 && this.courseOpenedFromPainel
            && sessionStorage.getItem(COURSE_ORIGIN_ID_KEY) === String(courseId)
            && sessionStorage.getItem(COURSE_ORIGIN_KEY) === 'painel'
            && !this.isLogoutInProgress() && !this.identityMismatchPending && !this.courseSessionQuarantined
            && !CoreCourses.isDownloadCourseDisabledInSite(site)
            && this.hasAuthenticatedPainel() && this.matchCurrentMoodleIdentity().matches;
    }

    async openCourseDownloads(courseId: number, title?: string): Promise<void> {
        if (!this.canManageCourseDownloads(courseId)
            || !await CoreNavigator.navigateToSitePath(`storage/${courseId}`, { params: { title, isGuest: false } })) {
            throw new Error('Downloads indisponíveis. Volte ao Painel e reabra a disciplina.');
        }
    }

    /** O token Moodle sozinho não autoriza recuperar o Painel. */
    hasAuthenticatedPainel(): boolean {
        return this.authService.isAuthenticated() && this.painelAva.hasDashboard();
    }

    /**
     * Fluxo de produção: diário.id → sessão Moodle correta → abrir courseid nativo.
     * Só reutiliza sessão se a identidade Painel ↔ Moodle coincidir.
     * Pending (courseId/siteUrl/courseName) sobrevive ao OAuth em sessionStorage.
     *
     * Quando não há sessão correspondente, retorna `need-connect` sem iniciar o
     * OAuth — a ponte inicia a conexão oculta usando os cookies do login principal,
     * sem apresentar um segundo formulário de credenciais.
     */
    ensureSessionAndOpenCourse(
        courseId: number,
        siteUrl?: string,
        courseName?: string,
        origin?: AbortSignal,
    ): Promise<'opened' | 'need-connect' | 'cancelled'> {
        if (this.courseSessionQuarantined) {
            return Promise.reject(new Error('Resultado da publicação Moodle desconhecido. Reinicie para recuperar a sessão.'));
        }
        if (origin?.aborted) {
            return Promise.resolve('cancelled');
        }
        const resolvedSiteUrl = resolveMoodleSiteUrl(siteUrl);
        const isOwnerCurrent = this.captureCourseOpeningOwner();
        const previous = this.sessionOpening;
        if (previous) {
            if (previous.attempt.active === false) {
                previous.attempt.cancel();
                // Uma nova tentativa pode chegar antes da execução do finally da tentativa cancelada.
                const restart = (): Promise<'opened' | 'need-connect' | 'cancelled'> => isOwnerCurrent()
                    ? this.ensureSessionAndOpenCourse(courseId, resolvedSiteUrl, courseName, origin)
                    : Promise.resolve('cancelled');

                return previous.promise.then(restart, restart);
            }
            if (previous.courseId === courseId && previous.siteUrl === resolvedSiteUrl) {
                return previous.promise;
            }

            previous.attempt.record?.('open-conflict', 'error');
            return Promise.reject(new Error('Uma abertura de curso já está em andamento. Aguarde ou cancele.'));
        }
        const attempt = new CourseOpeningAttempt(isOwnerCurrent);
        this.openingAttempt = attempt;
        this.cancelledOpeningForPanelCourseId = undefined;
        this.cancelledCourseId = undefined;
        this.setPendingOpenCourse({ courseId, siteUrl: resolvedSiteUrl, courseName });
        // Cobre também a restauração/validação de sessão: ativar um site Moodle armazenado pode
        // expor brevemente sua página inicial legada antes do roteamento para o curso selecionado.
        this.showNativeCourseHandoff(courseName, 'Verificando sessão…');
        const opening: NonNullable<MoodleSiteService['sessionOpening']> = {
            courseId,
            siteUrl: resolvedSiteUrl,
            attempt,
            promise: Promise.resolve('cancelled'),
        };
        attempt.record?.('open-request', 'start');
        const promise = this.performEnsureSessionAndOpenCourse(courseId, resolvedSiteUrl, courseName, attempt).catch((error) => {
            if (attempt.cancelled || !isOwnerCurrent()) {
                attempt.record?.('open-request', 'cancelled');

                return 'cancelled' as const;
            }

            throw error;
        })
            .finally(() => {
                opening.detachOrigin?.();
                if (this.sessionOpening === opening) {
                    this.sessionOpening = undefined;
                    this.cancelledOpeningForPanelCourseId = undefined;
                    if (this.openingAttempt === attempt && !this.courseOpening) {
                        document.documentElement.classList.remove('ifrn-course-opening');
                        if (!attempt.cancelled || !isOwnerCurrent()) {
                            this.hideNativeCourseHandoff();
                        }
                    }
                }
            });
        opening.promise = promise;
        this.sessionOpening = opening;
        if (origin) {
            const onOriginExit = (): void => {
                if (this.sessionOpening === opening) {
                    attempt.cancel();
                    if (this.openingAttempt === attempt && isOwnerCurrent()) {
                        this.clearPendingOpenCourse();
                        this.hideNativeCourseHandoff();
                    }
                }
            };
            opening.detachOrigin = () => origin.removeEventListener('abort', onOriginExit);
            origin.addEventListener('abort', onOriginExit, { once: true });
            if (origin.aborted) {
                onOriginExit();
            }
        }

        return promise;
    }

    /** Captura a conta e a geração de login sem reter nem registrar credenciais em log. */
    private captureCourseOpeningOwner(): () => boolean {
        const generation = this.courseSsoGeneration;
        const keys = ['ifrn_painel_owner', 'ifrn_username', COURSE_SESSION_EPOCH_KEY];
        const values = keys.map(key => sessionStorage.getItem(key));

        return () => this.courseSsoGeneration === generation
            && keys.every((key, index) => sessionStorage.getItem(key) === values[index]);
    }

    private async performEnsureSessionAndOpenCourse(
        courseId: number,
        siteUrl: string | undefined,
        courseName: string | undefined,
        attempt: CourseOpeningAttempt,
    ): Promise<'opened' | 'need-connect' | 'cancelled'> {
        this.ensureLoginObserver();
        this.lastError = '';
        this.lastCourseAccessIssue = null;

        // eslint-disable-next-line no-console
        console.log(COURSE_LOG, 'courseId recebido do Painel =', courseId);

        const identityResult = await attempt.stage(
            'session-and-identity',
            () => this.ensureMatchingMoodleSession(siteUrl, attempt),
            45000,
            true,
            'A verificação da sessão Moodle demorou para responder. Tente novamente.',
        );

        // eslint-disable-next-line no-console
        console.log(COURSE_LOG, 'sessão validada', safeLogPayload({ courseId, identityResult }));

        if (identityResult === 'oauth-mismatch') {
            throw new Error(this.lastError);
        }

        if (identityResult === 'matched-current' || identityResult === 'loaded-stored') {
            this.showNativeCourseHandoff(courseName, 'Abrindo curso…');
            await this.openCourseById(courseId, attempt);
            attempt.assertActive();
            this.clearPendingOpenCourse();

            return 'opened';
        }

        // eslint-disable-next-line no-console
        console.log(COURSE_LOG, 'sessão Moodle ausente — aguardando Entrar com SUAP');

        if (!CoreNetwork.isOnline()) {
            throw new Error('Conecte-se à internet para iniciar a sessão Moodle desta disciplina.');
        }

        return 'need-connect';
    }

    /**
     * Identidade canônica: conta do perfil do Painel antes do login digitado/CPF.
     */
    getExpectedPainelIdentity(): string | null {
        return this.describeExpectedIdentity().value;
    }

    /** Todos os identificadores confiáveis da sessão Painel/SUAP atual. */
    getExpectedIdentityCandidates(): { key: string; value: string }[] {
        return collectAllIdentityCandidates(
            this.authService.getUsername(),
            this.painelAva.getProfile(),
        );
    }

    /**
     * Compara username Moodle com a conta solicitada pelo perfil do Painel.
     */
    matchCurrentMoodleIdentity(): MoodleIdentityMatchResult {
        return matchMoodleAgainstCandidates(
            this.getCurrentMoodleIdentity(),
            this.getExpectedIdentityCandidates(),
        );
    }

    /**
     * Descreve identidade canônica preferida (sem logar o valor).
     * Preferência: perfil.matricula (username Moodle IFRN típico) → auth → resto.
     */
    describeExpectedIdentity(): {
        value: string | null;
        source: 'painel-profile' | 'suap-auth' | 'none';
        field: string | null;
    } {
        const candidates = this.getExpectedIdentityCandidates();
        const preferred = allowedIdentityCandidates(candidates)[0];

        if (!preferred) {
            return { value: null, source: 'none', field: null };
        }

        if (preferred.key.startsWith('perfil.')) {
            return {
                value: preferred.value,
                source: 'painel-profile',
                field: preferred.key.replace(/^perfil\./, ''),
            };
        }

        return {
            value: preferred.value,
            source: 'suap-auth',
            field: 'ifrn_username',
        };
    }

    /** Username da sessão Moodle current (sanitizado). */
    getCurrentMoodleIdentity(): string | null {
        const site = CoreSites.getCurrentSite();

        if (!site || !CoreSites.isLoggedIn() || site.isLoggedOut()) {
            return null;
        }

        return normalizeIdentity(site.getInfo()?.username);
    }

    /**
     * Diagnóstico estrutural Painel/SUAP ↔ Moodle (sem valores reais).
     */
    private logIdentityDiagnostics(stage: string): void {
        const described = this.describeExpectedIdentity();
        const moodleUsername = this.getCurrentMoodleIdentity();
        const site = CoreSites.getCurrentSite();
        const info = site?.getInfo();
        const candidates = this.getExpectedIdentityCandidates();
        const match = matchMoodleAgainstCandidates(moodleUsername, candidates);
        const moodle = identityShape(moodleUsername);
        const preferred = identityShape(described.value);

        const candidateVsMoodle = candidates.map((c) => {
            const cShape = identityShape(c.value);

            return {
                key: c.key,
                matchesMoodle: identitiesMatch(c.value, moodleUsername),
                sameLength: !!(cShape.length && moodle.length && cShape.length === moodle.length),
                sameShape: !!(cShape.shape && moodle.shape && cShape.shape === moodle.shape),
            };
        });

        identityLog('comparador', {
            stage,
            preferredSource: described.source,
            preferredField: described.field,
            preferredLength: preferred.length,
            preferredShape: preferred.shape,
            moodleUsernameAvailable: moodle.available,
            moodleLength: moodle.length,
            moodleShape: moodle.shape,
            moodleUserIdPresent: typeof info?.userid === 'number' && info.userid > 0,
            normalizacao: 'trim+toLowerCase',
            matchMode: 'strong-first-no-cpf-if-matricula',
            candidateKeys: candidates.map((c) => c.key),
            candidateCount: candidates.length,
            corresponde: match.matches,
            matchedVia: match.matchedVia,
            authAloneWouldMatch: candidateVsMoodle.find(
                (c) => c.key === 'suap-auth.ifrn_username',
            )?.matchesMoodle ?? null,
            matriculaWouldMatch: candidateVsMoodle.find(
                (c) => c.key === 'perfil.matricula',
            )?.matchesMoodle ?? null,
            cpfWouldMatchButIgnoredIfMatricula: candidateVsMoodle.find(
                (c) => c.key === 'perfil.cpf',
            )?.matchesMoodle ?? null,
            candidateVsMoodle,
        });
    }

    /**
     * True se há sessão no site E a identidade bate com algum id da sessão Painel/SUAP.
     */
    hasMatchingPresencialSession(siteUrl = IFRN_MOODLE_PRESENCIAL_URL): boolean {
        if (!this.hasPresencialSession(siteUrl)) {
            return false;
        }

        const match = this.matchCurrentMoodleIdentity();

        if (!match.hasExpected) {
            // O Marketplace/Painel pode autenticar só por cookie e não expor matrícula.
            // Nesse caso não inventamos uma identidade a partir do nome: reutilizamos
            // a sessão Moodle válida do MESMO site e a abertura do curso ainda exige
            // que o courseId esteja entre os cursos matriculados da sessão atual.
            identityLog('sem identificador forte do Painel — sessão Moodle do site será reutilizada');

            return false;
        }

        return match.matches;
    }

    /**
     * Decide se reutiliza current, carrega site armazenado da mesma conta, ou precisa OAuth.
     */
    async ensureMatchingMoodleSession(
        siteUrl = IFRN_MOODLE_PRESENCIAL_URL,
        attempt?: CourseOpeningAttempt,
    ): Promise<MoodleIdentityEnsureResult> {
        // O chamador pode cancelar sua espera. Uma ativação que já chegou ao Moodle
        // ainda precisa concluir antes que outro curso leia ou altere o site atual.
        await this.nativeCourseLoginQueue.idle();
        attempt?.assertActive();
        const resolved = resolveMoodleSiteUrl(siteUrl);
        const current = CoreSites.getCurrentSite();
        const hasSession = this.hasPresencialSession(resolved);
        const match = this.matchCurrentMoodleIdentity();
        if (!match.hasExpected) {
            throw new Error('Não foi possível confirmar sua conta do Painel. Reabra o Painel e tente novamente.');
        }

        identityLog('sessão Moodle existente', {
            hasSession,
            isLoggedIn: CoreSites.isLoggedIn(),
            siteUrl: current?.getURL() || null,
            siteIdPresent: !!current?.getId(),
            hasExpected: match.hasExpected,
            candidateCount: match.candidateCount,
        });
        identityLog(`sessão existente corresponde = ${hasSession && match.matches}`);

        // Caso A = CoreSites já logado com OUTRA conta no mesmo siteUrl.
        // Caso B = sem sessão útil; OAuth vai ao browser (cookies SUAP podem forçar outra conta).
        identityLog('diagnóstico origem', {
            caseA_storedWrongAccount: !!(hasSession && match.hasExpected && !match.matches),
            caseB_needsBrowserOAuth: !(hasSession && match.matches),
        });

        this.logIdentityDiagnostics('ensureMatchingMoodleSession');

        if (hasSession && match.matches) {
            identityLog('sessão correta definida como current', {
                source: match.matches ? 'reuse-current' : 'reuse-current-no-painel-identifier',
                matchedVia: match.matchedVia,
                identityVerified: match.matches,
            });

            return 'matched-current';
        }

        if (hasSession && match.hasExpected && !match.matches) {
            identityLog('sessão rejeitada por identidade diferente', {
                source: 'CoreSites-current',
                caseHint: match.hasExpected ? 'A-CoreSites-wrong-account' : 'sem-expected',
                hasExpected: match.hasExpected,
            });
        }

        // Conta correta pode estar armazenada (multi-account no mesmo siteUrl).
        let storedMatchingLoggedOut = false;

        if (match.hasExpected) {
            const storedId = await this.findStoredSiteIdForExpectedIdentities(resolved, attempt);
            attempt?.assertActive();

            if (storedId) {
                identityLog('site armazenado com identidade correspondente', {
                    siteIdPresent: true,
                });

                // Não chamar loadSite() em conta logged-out: o Core seta currentSite,
                // dispara SESSION_EXPIRED e pode redirecionar para /login/reconnect.
                const storedSite = await CoreSites.getSite(storedId);
                attempt?.assertActive();
                const storedIsLoggedOut = storedSite.isLoggedOut();
                const hasNativeToken = !!storedSite.token;

                identityLog('estado do site armazenado correspondente', {
                    siteIdPresent: true,
                    loggedOut: storedIsLoggedOut,
                    hasNativeToken,
                });

                if (storedIsLoggedOut || !hasNativeToken) {
                    storedMatchingLoggedOut = true;
                    identityLog(
                        'conta armazenada sem sessão utilizável — conexão necessária',
                        { siteIdPresent: true },
                    );
                } else {
                    // Serializa a mutação efetiva junto aos callbacks oficiais de SSO do Moodle.
                    const loaded = await this.nativeCourseLoginQueue.run(
                        () => CoreSites.loadSite(storedId),
                        () => attempt?.assertActive(),
                    );
                    attempt?.assertActive();

                    if (loaded && this.hasMatchingPresencialSession(resolved)) {
                        const loadedMatch = this.matchCurrentMoodleIdentity();
                        identityLog('sessão correta definida como current', {
                            source: 'loadSite-stored',
                            matchedVia: loadedMatch.matchedVia,
                        });

                        return 'loaded-stored';
                    }

                    identityLog('loadSite da conta correspondente falhou', {
                        loadSiteReturned: loaded,
                        hasMatchingAfterLoad: this.hasMatchingPresencialSession(resolved),
                    });
                    throw new Error('Não foi possível recuperar a sessão Moodle salva. Volte ao Painel e tente novamente.');
                }
            }
        }

        const oauthReason = hasSession
            ? 'identity-mismatch-current'
            : (storedMatchingLoggedOut ? 'stored-matching-logged-out' : 'no-session');

        identityLog('OAuth necessário', {
            reason: oauthReason,
            storedMatchingLoggedOut,
            oauthFlowActive: this.oauthFlowActive,
        });

        // Uma sessão de outra conta não deve ser reutilizada nem provocar um
        // ciclo de OAuth automático. A tela oferece a troca explícita de conta.
        if (hasSession && match.hasExpected && !match.matches) {
            this.reportCourseAccessIssue('identity-mismatch', this.getPendingOpenCourse()?.courseId || 0);

            return 'oauth-mismatch';
        }

        return 'need-oauth';
    }

    /**
     * Procura siteId Moodle já salvo cujo username bata com qualquer id da sessão Painel/SUAP.
     * CoreSites: siteId = md5(siteUrl + username) — multi-conta no mesmo host.
     */
    private async findStoredSiteIdForExpectedIdentities(
        siteUrl: string,
        attempt?: CourseOpeningAttempt,
    ): Promise<string | undefined> {
        const candidates = this.getExpectedIdentityCandidates();
        // getSiteIdsFromUrl carrega tokens de TODOS os sites e transforma qualquer
        // falha em []. Consultar metadados primeiro evita interpretar falha do
        // armazenamento seguro (inclusive de outro ambiente) como conta ausente.
        const ids = (await CoreSites.getSites())
            .filter(site => CoreUrl.sameDomainAndPath(site.siteUrl, siteUrl))
            .map(site => site.id);
        attempt?.assertActive();

        if (!candidates.length || !ids.length) {
            return undefined;
        }

        // Prioriza o ID canônico, mas sempre verifica URL, identidade e estado.
        // Uma entrada histórica desconectada não pode esconder outra sessão válida.
        const allowedCandidates = allowedIdentityCandidates(candidates);

        for (const candidate of allowedCandidates) {
            const candidateSiteId = CoreSites.createSiteID(siteUrl, candidate.value);

            if (ids.includes(candidateSiteId)) {
                identityLog('site armazenado localizado pelo siteId', {
                    matchedVia: candidate.key,
                    siteIdPresent: true,
                });

                ids.splice(ids.indexOf(candidateSiteId), 1);
                ids.unshift(candidateSiteId);
            }
        }

        // Compatibilidade: se o siteId não puder ser reproduzido (URL histórica
        // normalizada de forma diferente), tenta o username salvo no CoreSite.
        let inspectionError: unknown;
        let loggedOutId: string | undefined;
        for (const id of ids) {
            attempt?.assertActive();
            try {
                const site = await CoreSites.getSite(id);
                const username = normalizeIdentity(site.getInfo()?.username);
                const hit = matchMoodleAgainstCandidates(username, candidates);

                identityLog('candidato Moodle armazenado inspecionado', {
                    usernameAvailable: !!username,
                    loggedOut: site.isLoggedOut(),
                    matches: hit.matches,
                    matchedVia: hit.matchedVia,
                });

                if (CoreUrl.sameDomainAndPath(site.getURL(), siteUrl) && hit.matches) {
                    if (!site.isLoggedOut() && site.token) {
                        return id;
                    }
                    loggedOutId ??= id;
                }
            } catch (error) {
                inspectionError = error;
            }
        }

        // Falha ao ler uma sessão não comprova expiração e não deve abrir o navegador.
        if (inspectionError) {
            throw inspectionError;
        }

        return loggedOutId;
    }

    /**
     * Abre um courseid específico entregando ao Moodle Mobile nativo.
     *
     * Fora do main menu (ex.: /login/moodle-open-course), o núcleo entra em
     * /main via redirectPath e empilha o curso sobre o Dashboard — por isso
     * marcamos origem=painel e o observer devolve ao Painel no Voltar do index.
     *
     * Dentro do main menu: CoreCourseHelper.getAndOpenCourse (igual “Meus cursos”).
     * Só abre se course.id === courseId em getUserCourses(). Sem aproximação por nome.
     */
    openCourseById(courseId: number, attempt = new CourseOpeningAttempt(this.captureCourseOpeningOwner())): Promise<number> {
        const siteId = CoreSites.getCurrentSiteId();
        if (!siteId) {
            return Promise.reject(new Error('Não há um ambiente Moodle ativo para abrir o curso.'));
        }

        if (this.courseOpening) {
            if (this.courseOpening.courseId === courseId && this.courseOpening.siteId === siteId
                && this.courseOpening.attempt.active !== false) {
                return this.courseOpening.promise;
            }

            return Promise.reject(new Error('Já existe outro curso Moodle sendo aberto.'));
        }

        attempt.assertActive();
        this.openingAttempt = attempt;
        this.cancelledCourseId = undefined;
        document.documentElement.classList.add('ifrn-course-opening');
        attempt.record?.('open-request', 'start');
        // Tokens já disponíveis durante a passagem por /main; sem atraso artificial.
        this.showNativeCourseHandoff(undefined, 'Abrindo curso…');
        const opening: NonNullable<MoodleSiteService['courseOpening']> = {
            courseId,
            siteId,
            attempt,
            promise: Promise.resolve(courseId),
        };
        const promise = this.performOpenCourseById(courseId, attempt).catch((error) => {
            attempt.record?.('open-request', attempt.cancelled ? 'cancelled' : 'error');
            throw error;
        }).finally(() => {
            if (this.courseOpening === opening) {
                this.courseOpening = null;
                if (this.openingAttempt === attempt) {
                    document.documentElement.classList.remove('ifrn-course-opening');
                    this.hideNativeCourseHandoff();
                }
            }
        });
        opening.promise = promise;
        this.courseOpening = opening;

        return promise;
    }

    private async performOpenCourseById(courseId: number, attempt: CourseOpeningAttempt): Promise<number> {
        if (this.courseSessionQuarantined) {
            throw new Error('Resultado da publicação Moodle desconhecido. Reinicie para recuperar a sessão.');
        }
        try {
            await attempt.stage('language', () => useIfrnBrazilianPortuguese(), 5000, false);
        } catch (error) {
            // Falha de idioma não deve impedir a abertura do curso.
            logSiteError('ativar português brasileiro', error);
        }

        attempt.assertActive();
        this.lastError = '';
        this.lastCourseAccessIssue = null;
        const requestedSite = this.getPendingOpenCourse()?.siteUrl;
        if (requestedSite && !this.hasPresencialSession(requestedSite)) {
            throw new Error('A sessão Moodle não pertence ao ambiente deste curso. Volte ao Painel e tente novamente.');
        }

        const match = this.matchCurrentMoodleIdentity();

        if (!CoreSites.isLoggedIn()) {
            throw new Error('Não há sessão Moodle ativa.');
        }

        if (!match.hasExpected) {
            throw new Error('Não foi possível confirmar a conta do Painel antes de abrir o curso. Reabra o Painel.');
        }

        if (match.hasExpected && !match.matches) {
            throw new Error(this.reportCourseAccessIssue('identity-mismatch', courseId));
        }

        if (!match.hasExpected) {
            // O fluxo Marketplace → Painel não expõe necessariamente matrícula/username.
            // Sem identificador forte não fazemos comparação por nome. A sessão precisa
            // estar autenticada e o courseId exato ainda será validado em getUserCourses().
            identityLog('abertura sem identificador forte do Painel', {
                source: 'moodle-session+exact-enrolment-check',
                siteIdPresent: !!CoreSites.getCurrentSiteId(),
            });
        }

        if (!Number.isFinite(courseId) || courseId <= 0) {
            throw new Error('Identificador de curso Moodle inválido.');
        }

        const activeSite = CoreSites.getCurrentSite();
        const siteId = CoreSites.getCurrentSiteId();
        const siteUrl = requestedSite || activeSite?.getURL();
        const sessionUsername = this.getCurrentMoodleIdentity();
        const sessionUserId = activeSite?.getInfo()?.userid;
        if (!activeSite || !siteId || !siteUrl || !sessionUsername) {
            throw new Error('A sessão Moodle não está pronta para abrir esta disciplina. Volte ao Painel e tente novamente.');
        }

        const assertSessionStillCurrent = (): void => {
            attempt.assertActive();
            const currentSite = CoreSites.getCurrentSite();
            const currentInfo = currentSite?.getInfo();
            if (!currentSite || !CoreSites.isLoggedIn()
                || CoreSites.getCurrentSiteId() !== siteId
                || !this.hasPresencialSession(siteUrl)
                || !identitiesMatch(sessionUsername, this.getCurrentMoodleIdentity())
                || !this.matchCurrentMoodleIdentity().matches
                || (typeof sessionUserId === 'number' && currentInfo?.userid !== sessionUserId)) {
                throw new Error(
                    'A conta ou o ambiente Moodle mudou durante a abertura. Volte ao Painel e selecione a disciplina novamente.',
                );
            }
        };
        assertSessionStillCurrent();

        // eslint-disable-next-line no-console
        console.log(COURSE_LOG, 'courseId recebido do Painel =', courseId);
        // eslint-disable-next-line no-console
        console.log(COURSE_LOG, 'sessão/identidade OK', safeLogPayload({
            isLoggedIn: true,
            matchedVia: match.matchedVia,
            siteUrl: CoreSites.getCurrentSite()?.getURL() || null,
            siteIdPresent: !!CoreSites.getCurrentSiteId(),
        }));

        let enrolledCourses: CoreEnrolledCourseData[];
        let courses: MoodleCourseSummary[];

        try {
            // Sem rede, exigir a matrícula exata no cache do próprio site Moodle.
            const offline = !CoreNetwork.isOnline();
            if (offline && (activeSite.isOfflineDisabled() || !this.hasAuthenticatedPainel())) {
                throw new Error('Conecte-se à internet para confirmar o acesso a esta disciplina.');
            }
            enrolledCourses = await attempt.stage('enrolments-fresh', () => CoreCourses.getUserCourses(offline, siteId));
            assertSessionStillCurrent();
            courses = enrolledCourses.map((course) => this.toCourseSummary(course));
        } catch (error) {
            logSiteError('course-enrolments', error, {
                siteIdPresent: !!CoreSites.getCurrentSiteId(),
            });

            throw error instanceof Error
                ? error
                : new Error('Falha ao listar cursos matriculados no Moodle.');
        }

        // eslint-disable-next-line no-console
        console.log(COURSE_LOG, 'quantidade de cursos Moodle =', courses.length);

        const found = courses.some((course) => course.id === courseId);
        // eslint-disable-next-line no-console
        console.log(COURSE_LOG, 'courseId encontrado =', found);

        if (!found) {
            const message = this.reportCourseAccessIssue('not-enrolled', courseId);

            // eslint-disable-next-line no-console
            console.warn(COURSE_LOG, 'courseId não matriculado — abertura cancelada', safeLogPayload({
                requested: courseId,
                enrolledCount: courses.length,
            }));

            this.lastError = message;
            throw new Error(message);
        }

        assertSessionStillCurrent();

        // Reaproveita a rota, os componentes, handlers e toda a lógica
        // nativa do Moodle Mobile. MoodleIFRN altera apenas a camada visual.
        // eslint-disable-next-line no-console
        console.log(COURSE_LOG, 'abrindo curso nativo Moodle', safeLogPayload({
            courseId,
            siteIdPresent: !!siteId,
            frontend: 'moodle-native+ifrn-theme',
        }));

        // Origem Painel: Voltar na página principal do curso → Painel AVA
        // (não o Dashboard Moodle). Sem flag = comportamento nativo intacto.
        this.markCourseOriginFromPainel(courseId);
        this.startNativeCourseProgression(courseId);

        const navigationOwner = Symbol();
        const navigation = this.waitForCourseNavigation(courseId, attempt, navigationOwner);
        const previousLoadings = new Set(Array.from(document.querySelectorAll('ion-loading')));

        try {
            // eslint-disable-next-line no-console
            console.log(COURSE_LOG, 'chamando openNativeCourse', safeLogPayload({ courseId, siteIdPresent: !!siteId }));
            // Observa erros de rota imediatamente, mas mantém o bloqueio de abertura até a
            // navegação nativa estabilizar. Uma navegação rejeitada não ativa a rota
            // do curso, então reporta o erro sem aguardar o timeout de 45s da rota.
            const navigate = async (): Promise<void> => {
                if (this.courseSessionQuarantined) {
                    throw new Error('Resultado da publicação Moodle desconhecido. Reinicie para recuperar a sessão.');
                }
                const routeResult = navigation.promise.then(
                    () => ({ status: 'fulfilled' as const }),
                    (reason: unknown) => ({ status: 'rejected' as const, reason }),
                );
                try {
                    // A própria navegação pode destruir a página iniciadora. O Router
                    // controla o cancelamento do disparo até o curso ficar pronto.
                    if (this.sessionOpening?.attempt === attempt) {
                        this.sessionOpening.detachOrigin?.();
                        const resume = this.oauthReturnNavigating;
                        if (resume?.phase === 'resuming') {
                            resume.nativeNavigationStarted = true;
                        }
                    }
                    await openNativeCourse(courseId, navigationOwner);
                } catch (error) {
                    throw navigation.getFailure() ?? error;
                }
                const result = await routeResult;
                if (result.status === 'rejected') {
                    throw result.reason;
                }
            };
            if (typeof attempt.stageUntilSettled === 'function') {
                await attempt.stageUntilSettled('native-helper-and-navigation', navigate);
            } else {
                await navigate();
            }
            assertSessionStillCurrent();

            // Confirma que a estrutura nativa do curso solicitado está pronta antes de aguardar
            // o conteúdo real do Moodle. Mantém a mesma cobertura IFRN montada durante todo o processo.
            await attempt.stage(
                'course-shell-ready',
                () => this.waitForNativeCourseShell(courseId, attempt),
                30000,
                true,
                'O cabeçalho da disciplina não ficou pronto a tempo. Verifique sua conexão e tente novamente.',
            );
            assertSessionStillCurrent();

            // O core-loading nativo permanece atrás da cobertura. Liberá-la apenas depois que o Moodle
            // expõe conteúdo utilizável do curso evita alternar para um segundo skeleton visível.
            this.showNativeCourseHandoff(
                this.getPendingOpenCourse()?.courseName,
                'Carregando conteúdo…',
            );
            await attempt.stage(
                'course-content-ready',
                () => this.waitForNativeCourseContent(courseId, attempt),
                30000,
                true,
                'O conteúdo da disciplina não ficou pronto a tempo. Verifique sua conexão e tente novamente.',
            );
            assertSessionStillCurrent();
        } catch (error) {
            for (const loading of Array.from(document.querySelectorAll('ion-loading'))) {
                if (!previousLoadings.has(loading)) {
                    void (loading as HTMLElement & { dismiss?: () => Promise<boolean> }).dismiss?.();
                }
            }
            logSiteError('course-native-helper-navigation', error, {
                courseId,
                siteIdPresent: !!siteId,
                path: normalizeAppPath(CoreNavigator.getCurrentPath() || ''),
            });
            this.clearCourseOriginFlags();
            throw error;
        } finally {
            navigation.dispose();
            // hideNativeCourseHandoff fica no finally de openCourseById (com delay de paint).
        }

        // eslint-disable-next-line no-console
        console.log(COURSE_LOG, 'curso nativo aberto', safeLogPayload({ courseId }));

        if (this.lastSummary) {
            this.lastSummary.openedCourseId = courseId;
        } else {
            this.lastSummary = {
                userFullName: '',
                username: '',
                siteUrl: CoreSites.getCurrentSite()?.getURL() || '',
                siteName: '',
                courseCount: courses.length,
                courses,
                openedCourseId: courseId,
            };
        }

        return courseId;
    }

    /**
     * Aguarda o cabeçalho correspondente do curso e o tema IFRN antes de remover o handoff simples.
     *
     * @param courseId ID exato do curso Moodle selecionado pelo usuário.
     * @param attempt Tentativa de abertura ativa.
     * @returns Promise resolvida após a pintura do cabeçalho com o tema.
     */
    private waitForNativeCourseShell(courseId: number, attempt: CourseOpeningAttempt): Promise<void> {
        let previousReason = '';

        return this.waitForNativeCourseReadiness(courseId, attempt, (documentRef, id) => {
            const reason = nativeCourseShellWaitReason(documentRef, id);
            if (reason !== previousReason) {
                previousReason = reason;
                attempt.record(`shell-${reason}`, reason === 'ready' ? 'ok' : 'start');
            }

            return reason === 'ready';
        });
    }

    /**
     * Aguarda o conteúdo Moodle solicitado sem polling e sem editar o DOM.
     *
     * @param courseId ID exato do curso selecionado pelo usuário.
     * @param attempt Tentativa de abertura ativa, usada para interromper a observação em cancelamento explícito.
     * @returns Promise resolvida após o conteúdo real do curso ficar visível e pintado.
     */
    private waitForNativeCourseContent(courseId: number, attempt: CourseOpeningAttempt): Promise<void> {
        return this.waitForNativeCourseReadiness(courseId, attempt, isNativeCourseContentReady);
    }

    /**
     * Observa um predicado de prontidão sem fazer polling na thread principal.
     *
     * @param courseId ID exato do curso Moodle selecionado pelo usuário.
     * @param attempt Tentativa de abertura ativa.
     * @param isReady Predicado somente leitura de prontidão para este curso.
     * @returns Promise resolvida após a pintura do estado correspondente.
     */
    private waitForNativeCourseReadiness(
        courseId: number,
        attempt: CourseOpeningAttempt,
        isReady: (documentRef: Document, courseId: number) => boolean,
    ): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            let settled = false;
            let frame = 0;
            const observer = new MutationObserver(scheduleCheck);

            const cleanup = (): void => {
                observer.disconnect();
                document.removeEventListener('transitionend', scheduleCheck, true);
                document.removeEventListener('animationend', scheduleCheck, true);
                attempt.signal.removeEventListener('abort', onAbort);
                if (frame) {
                    cancelAnimationFrame(frame);
                    frame = 0;
                }
            };
            const finish = (error?: unknown): void => {
                if (settled) {
                    return;
                }
                settled = true;
                cleanup();
                if (error) {
                    reject(error);
                } else {
                    resolve();
                }
            };
            const onAbort = (): void => {
                try {
                    attempt.assertActive();
                    finish(new Error('A abertura do curso foi interrompida.'));
                } catch (error) {
                    finish(error);
                }
            };
            const inspect = (): void => {
                frame = 0;
                try {
                    attempt.assertActive();
                } catch (error) {
                    finish(error);

                    return;
                }
                if (!isReady(document, courseId)) {
                    return;
                }

                // Aguarda um frame pintado do Angular/Ionic após o marcador de prontidão estar presente.
                frame = requestAnimationFrame(() => {
                    frame = 0;
                    try {
                        attempt.assertActive();
                    } catch (error) {
                        finish(error);

                        return;
                    }
                    if (isReady(document, courseId)) {
                        finish();
                    } else {
                        scheduleCheck();
                    }
                });
            };

            /** Agenda uma única verificação de prontidão após a próxima pintura do DOM. */
            function scheduleCheck(): void {
                if (!settled && !frame) {
                    frame = requestAnimationFrame(inspect);
                }
            }

            attempt.signal.addEventListener('abort', onAbort, { once: true });
            observer.observe(document.documentElement, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['class', 'aria-busy', 'data-course-id', 'hidden'],
            });
            document.addEventListener('transitionend', scheduleCheck, true);
            document.addEventListener('animationend', scheduleCheck, true);
            scheduleCheck();
        });
    }

    /**
     * Aguarda a rota real, sem substituir handlers, componentes ou APIs nativos.
     *
     * @param courseId Exact course selected by the user.
     * @param attempt Active course-opening attempt for sanitized route timing.
     * @param navigationOwner Transient marker kept by Angular across redirects.
     * @returns Route completion, its failure if already observed, and listener cleanup.
     */
    private waitForCourseNavigation(
        courseId: number,
        attempt: CourseOpeningAttempt,
        navigationOwner: symbol,
    ): { promise: Promise<void>; dispose: () => void; getFailure: () => unknown } {
        let dispose = (): void => { /* Instalado abaixo antes de retornar. */ };
        let failure: unknown;
        const promise = new Promise<void>((resolve, reject) => {
            let disposed = false;
            const abortNavigation = (): void => {
                const current = this.router.currentNavigation();
                if (current?.extras.info === navigationOwner) {
                    current.abort();
                }
            };
            const fail = (error: unknown): void => {
                failure ??= error;
                reject(error);
            };
            const onAbort = (): void => {
                try {
                    attempt.assertActive();
                } catch (error) {
                    fail(error);
                    abortNavigation();
                }
            };
            const timeout = window.setTimeout(() => {
                fail(new Error(`A abertura do curso ${courseId} não confirmou a rota nativa em 45 segundos.`));
                abortNavigation();
            }, 45000);
            const subscription = this.router.events.subscribe((event) => {
                if (!(event instanceof NavigationEnd || event instanceof NavigationError || event instanceof NavigationSkipped)) {
                    return;
                }
                const current = this.router.currentNavigation();
                if (!current || current.id !== event.id || current.extras.info !== navigationOwner) {
                    return;
                }
                if (event instanceof NavigationError) {
                    fail(event.error);
                    return;
                }
                const path = event instanceof NavigationEnd
                    ? event.urlAfterRedirects || event.url
                    : CoreNavigator.getCurrentPath() || '';
                if (isCourseIndexPath(path, courseId)) {
                    attempt.record?.('course-route-active', 'ok');
                    resolve();
                } else {
                    fail(new Error('A navegação Moodle não chegou à disciplina solicitada. Tente novamente pelo Painel.'));
                    if (isMainMenuLandingPath(path)) {
                        // O Router pode concluir a rota pedida no Dashboard/Home do Moodle
                        // quando o núcleo não ativa o curso. Não deixar essa página tomar
                        // o lugar do Painel IFRN após um toque iniciado nele.
                        attempt.record?.('course-route-fallback', 'error');
                        this.redirectToPainelAva();
                    }
                }
            });

            dispose = () => {
                if (disposed) {
                    return;
                }
                disposed = true;
                window.clearTimeout(timeout);
                subscription.unsubscribe();
                attempt.signal.removeEventListener('abort', onAbort);
            };
            attempt.signal.addEventListener('abort', onAbort, { once: true });
            onAbort();
        });

        return { promise: promise.finally(() => dispose()), dispose: () => dispose(), getFailure: () => failure };
    }

    /**
     * Há sessão Moodle ativa no site presencial?
     * (sessão restaurada pelo CoreSites — não implica OAuth do bridge IFRN).
     */
    hasPresencialSession(siteUrl = IFRN_MOODLE_PRESENCIAL_URL): boolean {
        const site = CoreSites.getCurrentSite();

        if (!site || !CoreSites.isLoggedIn() || site.isLoggedOut()) {
            return false;
        }

        return CoreUrl.sameDomainAndPath(site.getURL(), siteUrl);
    }

    /**
     * True quando o bridge pediu switch-account e deve retomar o OAuth ao voltar.
     */
    consumeOAuthResume(courseId: number, siteUrl: string): boolean {
        const raw = sessionStorage.getItem(RESUME_OAUTH_KEY);
        sessionStorage.removeItem(RESUME_OAUTH_KEY);
        const armed = this.courseOAuthResumeArmed;
        this.courseOAuthResumeArmed = false;
        if (this.courseSessionQuarantined || (CoreSites?.canUseIfrnSessionProtocol?.() === true && !armed)) {
            return false;
        }
        try {
            const marker = JSON.parse(raw || 'null');

            return !!marker && marker.courseId === courseId && marker.siteUrl === resolveMoodleSiteUrl(siteUrl)
                && Number.isFinite(marker.until) && marker.until > Date.now();
        } catch {
            return false;
        }
    }

    /**
     * Autentica no Moodle pelo provedor SUAP e obtém o token móvel oficial.
     * O fluxo do Painel permanece independente; somente os cursos usam este IAB.
     *
     * @returns `switched` se pediu switch-account e vai retomar o OAuth;
     *          `opened` após o retorno SSO interno ser aceito pelo núcleo.
     */
    startSuapOAuthLogin(
        options: { resumeAfterSwitch?: boolean } = {},
    ): Promise<'switched' | 'opened' | 'already-active'> {
        if (this.courseSessionQuarantined) {
            return Promise.reject(new Error('Resultado da publicação Moodle desconhecido. Reinicie para recuperar a sessão.'));
        }
        if (this.oauthPreparation) {
            if (options.resumeAfterSwitch) {
                // A nova ponte pode entrar antes de logout/navegação resolver a preparação anterior.
                return this.oauthPreparation.then(() => this.startSuapOAuthLogin(options));
            }
            return this.oauthPreparation;
        }
        const attempt = new CourseOpeningAttempt();
        this.openingAttempt = attempt;
        const promise = this.performStartSuapOAuthLogin(options, attempt).catch((error) => {
            this.oauthFlowActive = false;
            sessionStorage.removeItem(OAUTH_PENDING_KEY);
            throw error;
        }).finally(() => {
            if (this.oauthPreparation === promise) {
                this.oauthPreparation = undefined;
            }
        });
        this.oauthPreparation = promise;

        return promise;
    }

    private async performStartSuapOAuthLogin(
        options: { resumeAfterSwitch?: boolean },
        attempt: CourseOpeningAttempt,
    ): Promise<'switched' | 'opened' | 'already-active'> {
        this.ensureLoginObserver();
        this.lastError = '';
        this.lastCourseAccessIssue = null;
        this.lastSummary = null;
        this.oauthCallbackReceived = false;

        if (this.oauthFlowActive && !options.resumeAfterSwitch) {
            identityLog('OAuth ignorado — já existe fluxo ativo');

            return 'already-active';
        }

        const beforeMatch = this.matchCurrentMoodleIdentity();
        const currentSite = CoreSites.getCurrentSite();
        // loadSite() pode deixar uma conta armazenada como current mesmo se ela
        // estiver logged-out. Isso não representa uma sessão Moodle reutilizável.
        const hadSession = Boolean(
            currentSite
            && CoreSites.isLoggedIn()
            && !currentSite.isLoggedOut()
        );

        identityLog('OAuth iniciado', {
            resumeAfterSwitch: !!options.resumeAfterSwitch,
            hadSessionBefore: hadSession,
            hasExpected: beforeMatch.hasExpected,
            candidateCount: beforeMatch.candidateCount,
            sessionMatchedBefore: beforeMatch.matches,
            matchedViaBefore: beforeMatch.matchedVia,
            caseHint: hadSession && !beforeMatch.matches
                ? 'mismatch→OAuth'
                : 'fresh-or-resume',
        });

        // Mesmo padrão do Add site oficial: sair da sessão atual antes de
        // autenticar outra conta. Não apaga o site antigo nem o login IFRN.
        if (!options.resumeAfterSwitch && hadSession) {
            this.logger.debug(
                `${LOG_PREFIX} Sessão Moodle ativa — switch-account antes do OAuth SUAP`,
            );

            const pending = this.getPendingOpenCourse();
            if (!pending) {
                throw new Error('Nenhum curso informado para conectar o ambiente Moodle. Volte ao Painel.');
            }
            this.courseOAuthResumeArmed = true;
            sessionStorage.setItem(RESUME_OAUTH_KEY, JSON.stringify({
                courseId: pending.courseId,
                siteUrl: resolveMoodleSiteUrl(pending.siteUrl),
                until: Date.now() + 120000,
            }));
            const redirectPath = pending?.courseId
                ? '/login/moodle-open-course'
                : '/login/moodle-open-course';
            const redirectOptions = pending?.courseId
                ? { params: {
                    startOAuth: true, courseId: pending.courseId, courseName: pending.courseName, siteUrl: pending.siteUrl,
                } }
                : { params: { startOAuth: true } };

            await attempt.stage('session-switch', () => CoreSites.logout({
                siteId: NO_SITE_ID,
                redirectPath,
                redirectOptions,
            }));

            return 'switched';
        }

        sessionStorage.removeItem(RESUME_OAUTH_KEY);

        const pending = this.getPendingOpenCourse();
        const rawCandidate = pending?.siteUrl;
        const targetSiteUrl = resolveMoodleSiteUrl(rawCandidate);

        // eslint-disable-next-line no-console
        console.log(SITE_LOG, 'startSuapOAuthLogin', safeLogPayload({
            rawCandidate: rawCandidate || null,
            targetSiteUrl,
            courseId: pending?.courseId ?? null,
        }));

        const siteCheck = await attempt.stage('oauth-public-config', () => this.checkPresencialSite(targetSiteUrl));

        // eslint-disable-next-line no-console
        console.log(SITE_LOG, 'checkSite OK — próxima etapa: identity providers', safeLogPayload({
            siteUrl: siteCheck.siteUrl,
            typeoflogin: siteCheck.code,
            hasConfig: !!siteCheck.config,
            enablemobilewebservice: siteCheck.config?.enablemobilewebservice,
        }));

        const provider = await attempt.stage('oauth-provider', () => this.findSuapProvider(siteCheck));

        // eslint-disable-next-line no-console
        console.log(SITE_LOG, 'findSuapProvider', safeLogPayload({
            found: !!provider,
            name: provider?.name || null,
            url: provider?.url ? sanitizeUrlForLog(provider.url) : null,
        }));

        if (!provider) {
            throw new Error(
                'Identity provider SUAP não encontrado em tool_mobile_get_public_config.',
            );
        }

        const oauthParams = CoreUrl.extractUrlParams(provider.url);

        if (!oauthParams.id) {
            throw new Error('Identity provider SUAP sem parâmetro id na URL OAuth.');
        }

        sessionStorage.setItem(OAUTH_PENDING_KEY, '1');
        this.oauthFlowActive = true;
        this.setIdentityMismatchPending(false);

        const redirectData: CoreRedirectPayload | undefined = pending?.courseId
            ? {
                // O deep-link manager trata redirectPath como rota DO SITE.
                // /login/... aqui virava /main/home/login/... (NG04002).
                // Primeiro conclui a landing nativa; nextNavigation usa navigate
                // absoluto para a ponte IFRN, mantendo a sessão recém-criada.
                redirectPath: MAIN_MENU_HOME_PAGE_NAME,
                redirectOptions: {
                    nextNavigation: {
                        path: '/login/moodle-open-course',
                        isSitePath: false,
                        options: {
                            animated: false,
                            params: {
                                courseId: pending.courseId,
                                courseName: pending.courseName,
                                siteUrl: pending.siteUrl,
                                startOAuth: false,
                                identityOnly: false,
                            },
                        },
                    },
                },
            }
            : undefined;

        // eslint-disable-next-line no-console
        console.log(SITE_LOG, 'OAuth de curso no InAppBrowser com sessão SUAP compartilhada', safeLogPayload({
            siteUrl: siteCheck.siteUrl,
            oauthsso: oauthParams.id,
            launchurl: siteCheck.config?.launchurl
                ? sanitizeUrlForLog(siteCheck.config.launchurl)
                : null,
            redirectPath: redirectData?.redirectPath || null,
            note: 'Login em tela interna; retorno pelo callback Moodle mobile validado pelo handler nativo',
        }));

        await this.openCourseOAuthInApp(siteCheck, redirectData);

        // eslint-disable-next-line no-console
        console.log(SITE_LOG, 'OAuth de curso no IAB iniciado', safeLogPayload({
            opened: true,
            pendingOAuth: sessionStorage.getItem(OAUTH_PENDING_KEY) === '1',
        }));

        return 'opened';
    }

    /** Cursos reutilizam os cookies do login principal, sem exibir outra tela de login. */
    private async openCourseOAuthInApp(
        siteCheck: CoreSiteCheckResponse,
        redirectData?: CoreRedirectPayload,
    ): Promise<void> {
        if (this.courseSessionQuarantined) {
            throw new Error('Resultado da publicação Moodle desconhecido. Reinicie para recuperar a sessão.');
        }
        this.cancelCourseOAuthBrowser();
        const generation = this.courseSsoGeneration;
        const owner = sessionStorage.getItem('ifrn_username');
        const panelOwner = sessionStorage.getItem('ifrn_painel_owner');
        let epoch = sessionStorage.getItem(COURSE_SESSION_EPOCH_KEY);
        if (!epoch && (panelOwner || owner) && CoreSites.canUseIfrnSessionProtocol?.() === true) {
            // Uma nova WebView não possui época; gera semente numérica compatível com rotação no logout.
            const random = crypto.getRandomValues(new Uint32Array(2));
            epoch = String(random[0] * 65536 + (random[1] & 0xffff));
            sessionStorage.setItem(COURSE_SESSION_EPOCH_KEY, epoch);
        }
        const isCurrent = (): boolean => this.courseSsoGeneration === generation
            && sessionStorage.getItem('ifrn_username') === owner
            && sessionStorage.getItem('ifrn_painel_owner') === panelOwner
            && sessionStorage.getItem(COURSE_SESSION_EPOCH_KEY) === epoch;
        await this.courseSsoCleanup;
        await this.nativeCourseLoginQueue.idle();
        if (!isCurrent()) {
            throw new Error('A tentativa de conexão foi cancelada.');
        }
        // auth_suap restaura `next`; misturar oauthsso do plugin OAuth2 com a URL
        // alternativa auth_suap gerou um ciclo real de login no Presencial.
        const launchUrl = await CoreLoginHelper.prepareForSSOLogin(siteCheck.siteUrl, undefined,
            siteCheck.config?.launchurl, redirectData);
        if (!isCurrent()) {
            throw new Error('A tentativa de conexão foi cancelada.');
        }
        const login = new URL('auth/suap/login.php', `${siteCheck.siteUrl.replace(/\/$/, '')}/`);
        login.searchParams.set('next', launchUrl);
        const attemptOwner = (panelOwner || sessionStorage.getItem('ifrn_username') || '').trim().toLowerCase();
        const identityCandidates = this.getExpectedIdentityCandidates();
        if (!attemptOwner || !identityCandidates.length) {
            throw new Error('Não foi possível confirmar a identidade SUAP para iniciar a sessão Moodle.');
        }
        // PainelAvaService usa o mesmo plugin InAppBrowser para revalidar o perfil.
        // No Android, uma segunda janela fecha a primeira; espere a revalidação
        // terminar e impeça outra de começar enquanto o SSO Moodle estiver ativo.
        const releaseProfileBrowser = await this.painelAva.acquireCourseSsoBrowserLease();
        let profileBrowserLeaseReleased = false;
        const releaseProfileBrowserLease = (): void => {
            if (profileBrowserLeaseReleased) {
                return;
            }
            profileBrowserLeaseReleased = true;
            releaseProfileBrowser();
        };

        if (!isCurrent()) {
            releaseProfileBrowserLease();
            throw new Error('A tentativa de conexão foi cancelada.');
        }
        let flow: ReturnType<typeof startCourseSsoBrowser>;
        try {
            flow = startCourseSsoBrowser({
                loginUrl: login.href,
                launchUrl,
                siteUrl: siteCheck.siteUrl,
                isCurrent,
                // Instância isolada: o dispatcher global do IAB pode encaminhar esquemas a apps externos.
                open: url => InAppBrowser.create(url, '_blank', {
                    hidden: 'yes', location: 'no', footer: 'no', toolbar: 'no',
                    clearcache: 'no', clearsessioncache: 'no', beforeload: 'get',
                    // Hook Android: mantém o UA normal do WebView só nesta janela.
                    // Evita sessões particionadas duplicadas no retorno OAuth do Moodle.
                    ...{ omitappuseragent: 'yes' },
                    usewkwebview: 'yes',
                }),
                isToken: url => CoreCustomURLSchemes.isCustomURLToken(url),
                acceptToken: async (url, attempt) => {
                    attempt.assertActive();
                    this.oauthCallbackReceived = true;
                    if (CoreSites.canUseIfrnSessionProtocol?.() === true) {
                        const ownerIsCurrent = (): boolean => {
                            try {
                                attempt.assertActive();

                                return isCurrent();
                            } catch {
                                return false;
                            }
                        };
                        if (!epoch) {
                            throw new Error('Reabra o Painel AVA para confirmar a sessão SUAP.');
                        }
                        const durableAttempt = await CoreSites.beginSessionAttempt(
                            attemptOwner,
                            epoch,
                            ownerIsCurrent,
                            username => matchMoodleAgainstCandidates(username, identityCandidates).matches,
                            siteCheck.siteUrl,
                        );
                        try {
                            attempt.assertActive();
                            this.durableCourseSessionAttempt = durableAttempt;
                            await handleIfrnSessionSSOCallback(url, durableAttempt);
                        } catch (error) {
                            if (!this.courseSessionQuarantined) {
                                await CoreSites.cancelSessionAttempt(durableAttempt).catch(() => undefined);
                            }
                            throw error;
                        } finally {
                            if (this.durableCourseSessionAttempt === durableAttempt) {
                                this.durableCourseSessionAttempt = undefined;
                            }
                        }
                    } else {
                        await this.nativeCourseLoginQueue.run(
                            () => CoreCustomURLSchemes.handleCustomURL(url),
                            () => {
                                attempt.assertActive();
                                if (!isCurrent()) {
                                    throw new Error('A tentativa de conexão foi cancelada.');
                                }
                            },
                        );
                    }
                    if (!this.hasMatchingPresencialSession(siteCheck.siteUrl)) {
                        throw new Error('A conta Moodle retornada não corresponde à conta SUAP ativa.');
                    }
                },
            });
        } catch (error) {
            releaseProfileBrowserLease();
            throw error;
        }
        this.courseOAuthBrowser = flow.browser;
        this.cancelSilentCourseSso = flow.cancel;
        try {
            await flow.completion;
        } catch (error) {
            if (this.courseSessionQuarantined) {
                this.oauthCallbackReceived = false;
                this.oauthFlowActive = false;
                sessionStorage.removeItem(OAUTH_PENDING_KEY);
                sessionStorage.removeItem(RESUME_OAUTH_KEY);
                this.hideNativeCourseHandoff();
                throw new Error('Resultado da publicação Moodle desconhecido. Reinicie para recuperar a sessão.');
            }
            if (isCurrent()) {
                this.oauthCallbackReceived = false;
                this.scheduleCourseLaunchCleanup();
                await this.courseSsoCleanup;
            }
            throw error;
        } finally {
            releaseProfileBrowserLease();
            if (this.courseSsoGeneration === generation && this.courseOAuthBrowser === flow.browser) {
                this.courseOAuthBrowser = undefined;
                this.cancelSilentCourseSso = undefined;
            }
        }
    }

    /**
     * checkSite no AVA-Presencial (public config + typeoflogin).
     * Esta é a etapa que dispara "We can't find the site you entered"
     * quando a URL não responde tool_mobile_get_public_config (ex.: mock :8002).
     */
    async checkPresencialSite(siteUrl = IFRN_MOODLE_PRESENCIAL_URL): Promise<CoreSiteCheckResponse> {
        const resolved = resolveMoodleSiteUrl(siteUrl);

        // eslint-disable-next-line no-console
        console.log(SITE_LOG, 'CoreSites.checkSite → getPublicConfig', safeLogPayload({
            requested: siteUrl,
            resolved,
        }));

        try {
            const result = await CoreSites.checkSite(
                resolved,
                'https://',
                'IFRN Moodle',
            );

            // eslint-disable-next-line no-console
            console.log(SITE_LOG, 'CoreSites.checkSite sucesso', safeLogPayload({
                siteUrl: result.siteUrl,
                code: result.code,
            }));

            return result;
        } catch (error) {
            logSiteError('CoreSites.checkSite FALHOU (origem tipica: getPublicConfig)', error, {
                resolved,
            });

            throw error;
        }
    }

    /**
     * Localiza o SUAP anunciado pelo ambiente (id=1 no Presencial, id=4 no Aberto).
     */
    async findSuapProvider(
        siteCheck: CoreSiteCheckResponse,
    ): Promise<CoreSiteIdentityProvider | undefined> {
        if (!siteCheck.config) {
            return undefined;
        }

        const tempSite = CoreSitesFactory.makeUnauthenticatedSite(
            siteCheck.siteUrl,
            siteCheck.config,
        );

        const providers = await CoreLoginHelper.getValidIdentityProvidersForSite(tempSite);

        return selectSuapProvider(providers);
    }

    /**
     * Após OAuth: valida identidade e abre automaticamente o courseId pendente.
     * O usuário NÃO precisa voltar ao Painel e clicar de novo.
     *
     * Conta diferente do Painel: NÃO abre o curso e NÃO aceita a identidade
     * retornada — mas NÃO destrói a sessão Moodle (sem forceLogout). A sessão
     * criada por newSite() permanece persistida para reutilização futura.
     */
    private async afterOAuthLogin(origin?: AbortSignal): Promise<void> {
        this.oauthFlowActive = false;

        const match = this.matchCurrentMoodleIdentity();
        const pending = this.getPendingOpenCourse();

        // eslint-disable-next-line no-console
        console.log(SITE_LOG, 'afterOAuthLogin — pós deep link / newSite', safeLogPayload({
            isLoggedIn: CoreSites.isLoggedIn(),
            siteUrl: CoreSites.getCurrentSite()?.getURL() || null,
            pendingCourseId: pending?.courseId ?? null,
        }));
        identityLog('afterOAuthLogin identidade', {
            corresponde: match.matches,
            matchedVia: match.matchedVia,
            hasExpected: match.hasExpected,
            candidateCount: match.candidateCount,
            caseHint: match.matches
                ? 'ok'
                : (match.hasExpected ? 'B-browser-SUAP-cookie-or-format' : 'sem-expected'),
        });

        this.logIdentityDiagnostics('afterOAuthLogin');

        // Tipicamente Caso B: cookie SUAP no Chrome ainda na conta errada.
        // Validação permanece; a sessão newSite() NÃO é destruída (sem forceLogout).
        if (match.hasExpected && !match.matches) {
            this.reportCourseAccessIssue('identity-mismatch', pending?.courseId || 0);

            identityLog('nova sessão corresponde = false', {
                caseHint: 'B-browser-SUAP-cookie-or-format',
                action: 'reject-no-logout-preserve-session',
            });

            await CoreNavigator.navigate('/login/moodle-open-course', {
                animated: false,
                params: {
                    courseId: pending?.courseId,
                    courseName: pending?.courseName,
                    identityOnly: true,
                },
            });

            return;
        }

        if (!match.hasExpected) {
            this.lastError = 'Não foi possível confirmar a identidade Moodle após o login.';

            await CoreNavigator.navigate('/login/moodle-open-course', {
                animated: false,
                params: {
                    courseId: pending?.courseId,
                    courseName: pending?.courseName,
                    identityOnly: true,
                },
            });

            return;
        }

        if (match.matches) {
            identityLog('nova sessão corresponde = true');
            identityLog('sessão correta definida como current', {
                source: 'oauth-newSite',
                matchedVia: match.matchedVia,
                identityVerified: true,
            });
        } else {
            // Sem matrícula/username forte vindo do Painel: não usar nome de exibição
            // como identidade. Aceita a sessão recém-criada pelo OAuth oficial e
            // valida o courseId exato contra os cursos matriculados antes de abrir.
            identityLog('OAuth concluído sem identificador forte do Painel', {
                source: 'oauth-newSite+exact-enrolment-check',
                identityVerified: false,
            });
        }
        this.setIdentityMismatchPending(false);
        this.lastError = '';

        if (!pending?.courseId) {
            this.lastError = 'Login Moodle OK, mas nenhum courseId pendente do Painel.';

            await CoreNavigator.navigate('/login/moodle-open-course', {
                animated: false,
                params: { identityOnly: true },
            });

            return;
        }

        const isOwnerCurrent = this.captureCourseOpeningOwner();
        try {
            const result = await this.ensureSessionAndOpenCourse(pending.courseId, pending.siteUrl, pending.courseName, origin);
            if (result === 'need-connect') {
                throw new Error('A sessão Moodle mudou após o login. Tente novamente.');
            }
        } catch (error) {
            if (!isOwnerCurrent()) {
                return;
            }
            // eslint-disable-next-line no-console
            logSiteError('course-after-oauth-open', error, {
                courseId: pending.courseId,
            });
            this.lastError = error instanceof Error
                ? error.message
                : 'Falha ao abrir o curso Moodle após autenticação.';

            await CoreNavigator.navigate('/login/moodle-open-course', {
                animated: false,
                params: {
                    courseId: pending.courseId,
                    courseName: pending.courseName,
                    siteUrl: pending.siteUrl,
                    identityOnly: true,
                },
            });
        }
    }

    private toCourseSummary(course: CoreEnrolledCourseData): MoodleCourseSummary {
        return {
            id: course.id,
            name: course.displayname || course.fullname || course.shortname || `Curso ${course.id}`,
        };
    }


}
