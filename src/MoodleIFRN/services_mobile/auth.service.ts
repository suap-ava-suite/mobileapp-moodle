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

import { HttpBackend, HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { CoreNavigator } from '@services/navigator';
import { CorePlatform } from '@services/platform';
import { CoreNative } from '@features/native/services/native';
import { Observable, firstValueFrom, map, throwError, timeout } from 'rxjs';
import { clearCourseSessionFlags } from '../mobilemoodle/core_mobile/course-session-flags';
import { clearOAuthProfile, hasOAuthProfileMode, OAUTH_PROFILE_KEY, readOAuthProfile, saveOAuthProfile, profileIdentity }
    from '../mobilemoodle/core_mobile/oauth-profile';
import { FRESH_PROFILE_SKIP_KEY } from './suap-login-telemetry';

/* eslint-disable @typescript-eslint/naming-convention */
export interface AuthResponse {
    access_token: string;
    refresh_token: string;
    token_type: string;
    username?: string;
}

/**
 * Resposta do SimpleJWT do SUAP (`POST /api/token/pair`).
 * Schema oficial: TokenObtainPairOutputSchema em
 * https://suap.ifrn.edu.br/api/openapi.json
 */
interface SuapTokenPairResponse {
    access: string;
    refresh: string;
    username: string;
}

/** Resposta do SimpleJWT do SUAP (`POST /api/token/refresh`). */
interface SuapTokenRefreshResponse {
    access: string | null;
    refresh: string;
}
/* eslint-enable @typescript-eslint/naming-convention */

const REQUEST_TIMEOUT_MS = 15000;
const TOKEN_KEY = 'ifrn_access_token';
const REFRESH_KEY = 'ifrn_refresh_token';
const USERNAME_KEY = 'ifrn_username';
const JWT_SHAPE = /^[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/;
const MAX_TOKEN_LENGTH = 4096;
const SECURE_AUTH_COLLECTION = 'ifrn-suap-auth-v1';
const SECURE_REFRESH_KEY = 'refreshToken';

/**
 * API oficial do SUAP (IFRN).
 * Docs: https://suap.ifrn.edu.br/api/docs/
 * OpenAPI: https://suap.ifrn.edu.br/api/openapi.json
 *
 * O repositório público antigo `IFRN/suap` não está disponível;
 * a fonte de verdade é a API em produção acima.
 */
const SUAP_API_URL = 'https://suap.ifrn.edu.br';

function jsonHeaders(): HttpHeaders {
    return new HttpHeaders()
        .set('Content-Type', 'application/json')
        .set('Accept', 'application/json');
}

function readJwtPayload(token: string): Record<string, unknown> | null {
    try {
        const part = token.split('.')[1];
        const normalized = part.replace(/-/g, '+').replace(/_/g, '/');
        const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
        const json = atob(padded);

        return JSON.parse(json) as Record<string, unknown>;
    } catch {
        return null;
    }
}

function isValidAccessToken(token: string): boolean {
    if (!JWT_SHAPE.test(token) || token.length >= MAX_TOKEN_LENGTH) {
        return false;
    }

    const payload = readJwtPayload(token);

    if (!payload) {
        return false;
    }

    const exp = payload['exp'];

    if (typeof exp === 'number' && exp * 1000 <= Date.now()) {
        return false;
    }

    return true;
}

function toAuthResponse(pair: SuapTokenPairResponse): AuthResponse {
    if (!pair?.access || !pair?.refresh) {
        throw new Error('Resposta inválida do SUAP: tokens ausentes.');
    }

    if (!isValidAccessToken(pair.access)) {
        throw new Error('Resposta inválida do SUAP: access token inválido.');
    }

    return {
        access_token: pair.access,
        refresh_token: pair.refresh,
        token_type: 'bearer',
        username: pair.username,
    };
}

@Injectable({
    providedIn: 'root',
})
export class AuthService {

    private readonly http = new HttpClient(inject(HttpBackend));

    private readonly apiUrl = SUAP_API_URL;
    private accessToken: string | null = null;
    private authGeneration = 0;
    private secureStorageQueue: Promise<void> = Promise.resolve();

    /** Serializa mutações do cofre para uma limpeza antiga não apagar uma sessão nova. */
    private enqueueSecureStorage<T>(operation: () => Promise<T>): Promise<T> {
        const result = this.secureStorageQueue.then(operation, operation);
        this.secureStorageQueue = result.then(() => undefined, () => undefined);

        return result;
    }

    private deleteSecureAuthCollection(): void {
        if (!CorePlatform.isMobile()) {
            return;
        }
        void this.enqueueSecureStorage(async () => {
            await CoreNative.plugin('secureStorage')?.deleteCollection(SECURE_AUTH_COLLECTION);
        }).catch(() => undefined);
    }

    /**
     * Autentica com matrícula/CPF (IFRN-id) e senha do SUAP.
     * Endpoint oficial: POST /api/token/pair
     * Body: { username, password }
     */
    login(credentials: {
        username: string;
        password: string;
    }): Observable<AuthResponse> {
        return this.http.post<SuapTokenPairResponse>(
            `${this.apiUrl}/api/token/pair`,
            {
                username: credentials.username.trim(),
                password: credentials.password,
            },
            { headers: jsonHeaders() },
        ).pipe(
            map((response) => toAuthResponse(response)),
            timeout({
                first: REQUEST_TIMEOUT_MS,
                with: () => throwError(() => new Error(
                    'O SUAP demorou para responder. Verifique sua conexão e tente novamente.',
                )),
            }),
        );
    }

    /**
     * Renova a sessão com o refresh token do SUAP (ex.: após biometria).
     * Endpoint oficial: POST /api/token/refresh
     * Body: { refresh }
     */
    refresh(refreshToken: string): Observable<AuthResponse> {
        return this.http.post<SuapTokenRefreshResponse>(
            `${this.apiUrl}/api/token/refresh`,
            { refresh: refreshToken },
            { headers: jsonHeaders() },
        ).pipe(
            map((response) => {
                if (!response?.access) {
                    throw new Error('Refresh do SUAP não retornou access token.');
                }

                if (!isValidAccessToken(response.access)) {
                    throw new Error('Refresh do SUAP retornou access token inválido.');
                }

                return {
                    access_token: response.access,
                    refresh_token: response.refresh || refreshToken,
                    token_type: 'bearer',
                };
            }),
            timeout({
                first: REQUEST_TIMEOUT_MS,
                with: () => throwError(() => new Error(
                    'O SUAP demorou para responder. Verifique sua conexão e tente novamente.',
                )),
            }),
        );
    }

    /**
     * Confere se o access token ainda é aceito pelo SUAP.
     * Endpoint oficial: POST /api/token/verify
     */
    verify(accessToken: string): Observable<boolean> {
        return this.http.post(
            `${this.apiUrl}/api/token/verify`,
            { token: accessToken },
            { headers: jsonHeaders() },
        ).pipe(
            map(() => true),
            timeout({
                first: REQUEST_TIMEOUT_MS,
                with: () => throwError(() => new Error(
                    'O SUAP demorou para responder. Verifique sua conexão e tente novamente.',
                )),
            }),
        );
    }

    /**
     * Mantém o access token somente na sessão atual do WebView.
     */
    saveToken(token: string): void {
        if (!isValidAccessToken(token)) {
            this.logout();

            return;
        }

        this.accessToken = token;
        sessionStorage.setItem(TOKEN_KEY, token);
        localStorage.removeItem(TOKEN_KEY);
    }

    /**
     * Guarda o usuário autenticado (matrícula/CPF) para o painel.
     */
    saveUsername(username: string | undefined): void {
        const value = (username || '').trim();

        if (!value) {
            sessionStorage.removeItem(USERNAME_KEY);
            localStorage.removeItem(USERNAME_KEY);

            return;
        }

        sessionStorage.setItem(USERNAME_KEY, value);
        localStorage.removeItem(USERNAME_KEY);
    }

    getUsername(): string | null {
        return sessionStorage.getItem(USERNAME_KEY);
    }

    /**
     * Retorna o Access Token.
     */
    getToken(): string | null {
        if (hasOAuthProfileMode()) {
            return null; // Perfil OAuth nao e JWT; nunca misturar as duas contas.
        }
        if (this.accessToken && isValidAccessToken(this.accessToken)) {
            return this.accessToken;
        }

        const stored = sessionStorage.getItem(TOKEN_KEY);

        if (stored && isValidAccessToken(stored)) {
            this.accessToken = stored;
            sessionStorage.setItem(TOKEN_KEY, stored);
            const username = this.getUsername();
            if (username) {
                sessionStorage.setItem(USERNAME_KEY, username);
            }

            return stored;
        }

        this.accessToken = null;
        sessionStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(TOKEN_KEY);

        return null;
    }

    /** Access token fica na sessão do WebView; refresh token usa o SecureStorage nativo. */
    async saveSession(response: AuthResponse): Promise<void> {
        clearOAuthProfile();
        this.saveToken(response.access_token);
        if (!this.getToken()) {
            return;
        }
        const generation = ++this.authGeneration;
        localStorage.removeItem(REFRESH_KEY);
        if (!this.isValidRefreshToken(response.refresh_token) || !CorePlatform.isMobile()) {
            return;
        }
        const secureStorage = CoreNative.plugin('secureStorage');
        if (!secureStorage) {
            return;
        }
        try {
            await this.enqueueSecureStorage(async () => {
                if (generation === this.authGeneration) {
                    await secureStorage.store({ [SECURE_REFRESH_KEY]: response.refresh_token }, SECURE_AUTH_COLLECTION);
                }
            });
        } catch {
            // Não persistir um refresh token em armazenamento web como fallback.
            localStorage.removeItem(REFRESH_KEY);
        }
    }

    private isValidRefreshToken(token: string): boolean {
        return typeof token === 'string' && JWT_SHAPE.test(token) && token.length < MAX_TOKEN_LENGTH;
    }

    private async readRefreshToken(): Promise<string | null> {
        return this.readSecureRefreshToken();
    }

    /** Migra somente um refresh legado cuja identidade já foi comparada à sessão atual. */
    private async migrateLegacyRefreshToken(legacy: string, generation: number): Promise<string | null> {
        if (!this.isValidRefreshToken(legacy)) {
            return this.readSecureRefreshToken();
        }

        const secureStorage = CorePlatform.isMobile() ? CoreNative.plugin('secureStorage') : null;
        if (!secureStorage) {
            return null;
        }

        try {
            return await this.enqueueSecureStorage(async () => {
                if (generation !== this.authGeneration) {
                    return null;
                }
                await secureStorage.store({ [SECURE_REFRESH_KEY]: legacy }, SECURE_AUTH_COLLECTION);
                const stored = await secureStorage.get(SECURE_REFRESH_KEY, SECURE_AUTH_COLLECTION);

                return generation === this.authGeneration ? stored?.[SECURE_REFRESH_KEY] ?? null : null;
            });
        } catch {
            return null;
        }
    }

    private async readSecureRefreshToken(): Promise<string | null> {
        const generation = this.authGeneration;
        const secureStorage = CorePlatform.isMobile() ? CoreNative.plugin('secureStorage') : null;
        if (!secureStorage) {
            return null;
        }
        try {
            const token = await this.enqueueSecureStorage(async () => {
                if (generation !== this.authGeneration) {
                    return null;
                }
                const stored = await secureStorage.get(SECURE_REFRESH_KEY, SECURE_AUTH_COLLECTION);

                return generation === this.authGeneration ? stored?.[SECURE_REFRESH_KEY] : null;
            });

            return token && this.isValidRefreshToken(token) ? token : null;
        } catch {
            return null;
        }
    }

    /** Retoma a sessão, renovando access expirado e refresh rotacionado. */
    async restoreSession(): Promise<boolean> {
        const generation = this.authGeneration;
        if (hasOAuthProfileMode()) {
            const oauthProfile = readOAuthProfile();
            if (oauthProfile) {
                this.accessToken = null;
                sessionStorage.removeItem(TOKEN_KEY);
                localStorage.removeItem(TOKEN_KEY);
                localStorage.removeItem(REFRESH_KEY);
                localStorage.removeItem(USERNAME_KEY);
                this.deleteSecureAuthCollection();

                return true;
            }

            return false;
        }
        const legacyUsername = localStorage.getItem(USERNAME_KEY);
        let currentUsername = sessionStorage.getItem(USERNAME_KEY);
        if (!currentUsername && legacyUsername) {
            sessionStorage.setItem(USERNAME_KEY, legacyUsername);
            currentUsername = legacyUsername;
        }
        const sameLegacyOwner = !!legacyUsername && !!currentUsername
            && legacyUsername.trim().toLowerCase() === currentUsername.trim().toLowerCase();
        const legacyAccessToken = localStorage.getItem(TOKEN_KEY);
        const legacyRefreshToken = localStorage.getItem(REFRESH_KEY);
        localStorage.removeItem(USERNAME_KEY);
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(REFRESH_KEY);

        // Tokens legados sem dono correspondente não são adotados por uma conta já ativa.
        if (!this.getToken() && sameLegacyOwner && legacyAccessToken && isValidAccessToken(legacyAccessToken)) {
            this.accessToken = legacyAccessToken;
            sessionStorage.setItem(TOKEN_KEY, legacyAccessToken);
        }

        if (this.getToken()) {
            if (sameLegacyOwner && legacyRefreshToken) {
                await this.migrateLegacyRefreshToken(legacyRefreshToken, generation);
            }

            return generation === this.authGeneration && !!this.getToken();
        }

        const refreshToken = sameLegacyOwner && legacyRefreshToken
            ? await this.migrateLegacyRefreshToken(legacyRefreshToken, generation)
            : await this.readRefreshToken();
        if (!refreshToken) {
            return false;
        }

        try {
            const response = await firstValueFrom(this.refresh(refreshToken));
            if (generation !== this.authGeneration) {
                return false;
            }
            await this.saveSession(response);
            if (generation + 1 !== this.authGeneration || !this.getToken()) {
                return false;
            }
            const username = this.getUsername();
            if (username) {
                this.saveUsername(username);
            }
            return true;
        } catch (error) {
            if (generation === this.authGeneration && error instanceof HttpErrorResponse && (error.status === 400 || error.status === 401)) {
                this.logout();
            }
            // Falha de rede não elimina a credencial: permite tentar novamente.
            return false;
        }
    }

    /**
     * Verifica se existe um usuário autenticado.
     */
    isAuthenticated(): boolean {
        return readOAuthProfile() !== null || this.getToken() !== null;
    }

    /** Somente apos carregar o Painel. Nao grava senha, OAuth token nem Client Secret. */
    saveOAuthSession(profile: Record<string, unknown>, expiresIn: number): void {
        saveOAuthProfile(profile, expiresIn);
        this.accessToken = null;
        this.authGeneration++;
        sessionStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(REFRESH_KEY);
        this.deleteSecureAuthCollection();
        this.saveUsername(profileIdentity(profile));
        const serialized = JSON.stringify(readOAuthProfile()?.profile || {});
        sessionStorage.setItem('ifrn_painel_profile', serialized);
        localStorage.setItem('ifrn_painel_profile', serialized);
    }

    /**
     * Retorna os headers de autenticação.
     */
    getAuthHeaders(): HttpHeaders {
        const token = this.getToken();

        return jsonHeaders().set(
            'Authorization',
            token ? `Bearer ${token}` : '',
        );
    }

    /**
     * Remove os tokens salvos.
     */
    logout(): void {
        sessionStorage.removeItem(FRESH_PROFILE_SKIP_KEY);
        sessionStorage.removeItem(OAUTH_PROFILE_KEY);
        localStorage.removeItem(OAUTH_PROFILE_KEY);
        this.accessToken = null;
        this.authGeneration++;
        localStorage.removeItem(REFRESH_KEY);
        sessionStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(TOKEN_KEY);
        sessionStorage.removeItem(USERNAME_KEY);
        localStorage.removeItem(USERNAME_KEY);
        sessionStorage.removeItem('ifrn_biometric_login_enabled');
        localStorage.removeItem('ifrn_biometric_login_enabled');
        // JWT / perfil / dashboard do Painel AVA (não é wstoken Moodle).
        sessionStorage.removeItem('ifrn_painel_token');
        localStorage.removeItem('ifrn_painel_token');
        sessionStorage.removeItem('ifrn_painel_profile');
        localStorage.removeItem('ifrn_painel_profile');
        sessionStorage.removeItem('ifrn_painel_dashboard');
        localStorage.removeItem('ifrn_painel_dashboard');
        sessionStorage.removeItem('ifrn_painel_owner');
        localStorage.removeItem('ifrn_painel_owner');
        clearCourseSessionFlags();
        this.deleteSecureAuthCollection();
    }

    /**
     * Abre o painel Mobile Moodle.
     * Token segue no storage da mesma origem — não vai na URL.
     */
    openMobileMoodle(hash = '/painel'): void {
        const token = this.getToken();

        if (!token && !readOAuthProfile()) {
            return;
        }

        if (token) {
            sessionStorage.setItem(TOKEN_KEY, token);
            localStorage.removeItem(TOKEN_KEY);
        }

        void CoreNavigator.navigate('/login/painel');
    }

}
