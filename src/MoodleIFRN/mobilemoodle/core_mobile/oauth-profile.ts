/** Copia temporaria do perfil OAuth. Nao e token SUAP nem sessao Moodle. */
export const OAUTH_PROFILE_KEY = 'ifrn_suap_oauth_profile_v1';
/** Prazo do cache local; não estende tokens nem cookies dos servidores. */
export const OAUTH_PROFILE_MAX_AGE_SECONDS = 30 * 24 * 3600;

const PERSISTED_PROFILE_FIELDS = [
    'nome_exibicao', 'show_name', 'nome_usual', 'nome_social', 'nome_registro', 'nome_completo',
    'nome', 'name', 'display_name', 'foto', 'url_foto_150x200', 'url_foto_75x100',
    '_profile_origin', '_name_source',
] as const;

/** Compara o JSON pelo conteúdo, sem reescrever snapshots apenas por ordem das chaves. */
function hasSameJsonValue(stored: string | null, expected: unknown): boolean {
    if (!stored) {
        return false;
    }
    const sortKeys = (value: unknown): unknown => {
        if (Array.isArray(value)) {
            return value.map(sortKeys);
        }
        if (value && typeof value === 'object') {
            return Object.fromEntries(Object.entries(value as Record<string, unknown>)
                .sort(([left], [right]) => left.localeCompare(right))
                .map(([key, nested]) => [key, sortKeys(nested)]));
        }

        return value;
    };
    try {
        return JSON.stringify(sortKeys(JSON.parse(stored))) === JSON.stringify(sortKeys(expected));
    } catch {
        return false;
    }
}

/** Rejeita avatar URLs que transportem credenciais ou apontem para host não institucional. */
export function sanitizePersistedProfilePhoto(value: unknown): string | undefined {
    if (typeof value !== 'string' || !value.trim() || value.length > 4096
            || /tokenpluginfile\.php/i.test(value)) {
        return undefined;
    }
    try {
        const url = new URL(value.trim(), 'https://suap.ifrn.edu.br');
        const trustedHosts = new Set([
            'suap.ifrn.edu.br', 'ava.ifrn.edu.br', 'academico.ava.ifrn.edu.br',
            'presencial.ava.ifrn.edu.br', 'painel.ead.ifrn.edu.br',
        ]);
        if (url.protocol !== 'https:' || url.username || url.password || !trustedHosts.has(url.hostname.toLowerCase())
                || [...url.searchParams.keys()].some(key => /^(?:token|wstoken|filesaccesskey|filetoken|access_token)$/i.test(key))) {
            return undefined;
        }
        url.hash = '';

        return url.href;
    } catch {
        return undefined;
    }
}

/** Perfil mínimo persistente: identidade, nomes exibidos e foto institucional sem credencial. */
export function minimizePersistedProfile(profile: Record<string, unknown>): Record<string, unknown> {
    const fallbackIdentity = profile['matricula'] ?? profile['username'];
    const identity = profileIdentity(profile) || (typeof fallbackIdentity === 'string' || typeof fallbackIdentity === 'number'
        ? String(fallbackIdentity).trim() : '');
    const minimal: Record<string, unknown> = {};
    if (identity && identity.length <= 150) {
        minimal['identificacao'] = identity;
    }
    for (const key of PERSISTED_PROFILE_FIELDS) {
        const value = profile[key];
        if (key === 'foto' || key === 'url_foto_150x200' || key === 'url_foto_75x100') {
            const photo = sanitizePersistedProfilePhoto(value);
            if (photo) {
                minimal[key] = photo;
            }
        } else if (key === '_profile_origin' && typeof value === 'string') {
            try {
                const origin = new URL(value).origin;
                if (['https://ava.ifrn.edu.br', 'https://painel.ead.ifrn.edu.br'].includes(origin)) {
                    minimal[key] = origin;
                }
            } catch {
                // Origem inválida não é necessária para a apresentação do perfil.
            }
        } else if (key === '_name_source' && typeof value === 'string' && value.length <= 80) {
            minimal[key] = value;
        } else if (typeof value === 'string' && value.trim() && value.length <= 250) {
            minimal[key] = value.trim();
        }
    }
    const campus = profile['campus'];
    if (typeof campus === 'string' && campus.trim() && campus.length <= 80) {
        minimal['campus'] = campus.trim();
    } else if (campus && typeof campus === 'object' && !Array.isArray(campus)) {
        const sigla = (campus as Record<string, unknown>)['sigla'];
        if (typeof sigla === 'string' && sigla.trim() && sigla.length <= 20) {
            minimal['campus'] = { sigla: sigla.trim() };
        }
    }

    return minimal;
}

/** Remove tokens and tokenized file URLs before a dashboard snapshot reaches Web Storage. */
export function sanitizePersistedDashboard(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(sanitizePersistedDashboard);
    }
    if (value && typeof value === 'object') {
        const safe: Record<string, unknown> = {};
        for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
            if (/(?:access|refresh|ws|private)?token|password|secret|filesaccesskey/i.test(key)) {
                continue;
            }
            safe[key] = sanitizePersistedDashboard(nested);
        }
        return safe;
    }
    if (typeof value !== 'string') {
        return value;
    }
    if (/tokenpluginfile\.php/i.test(value)) {
        return '';
    }
    const redacted = value.replace(/([?&](?:wstoken|token|access_token|filesAccessKey|filetoken)=)[^&#\s"']+/gi, '$1[redacted]');
    if (!/^https?:\/\//i.test(redacted)) {
        return redacted;
    }
    try {
        const url = new URL(redacted);
        for (const key of [...url.searchParams.keys()]) {
            if (/^(?:wstoken|token|access_token|refresh_token|filesaccesskey|filetoken)$/i.test(key)) {
                url.searchParams.set(key, '[redacted]');
            }
        }
        url.hash = '';
        return url.href;
    } catch {
        return redacted;
    }
}

export interface OAuthProfileSnapshot {
    profile: Record<string, unknown>;
    identity: string;
    expiresAt: number;
}

export function profileIdentity(profile: Record<string, unknown>): string {
    const value = profile['identificacao'];

    return typeof value === 'string' || (typeof value === 'number' && Number.isSafeInteger(value))
        ? String(value).trim() : '';
}

export function hasOAuthProfileMode(): boolean {
    return sessionStorage.getItem(OAUTH_PROFILE_KEY) !== null
        || localStorage.getItem(OAUTH_PROFILE_KEY) !== null;
}

export function readOAuthProfile(): OAuthProfileSnapshot | null {
    try {
        let raw = sessionStorage.getItem(OAUTH_PROFILE_KEY);
        if (!raw) {
            raw = localStorage.getItem(OAUTH_PROFILE_KEY);
        }

        const value = JSON.parse(raw || 'null') as OAuthProfileSnapshot | null;
        const currentUsername = sessionStorage.getItem('ifrn_username') || localStorage.getItem('ifrn_username');

        if (!value || !value.profile || typeof value.profile !== 'object' || Array.isArray(value.profile)
                || !value.identity || profileIdentity(value.profile) !== value.identity
                || !Number.isFinite(value.expiresAt) || value.expiresAt <= Date.now()
                || (currentUsername && currentUsername !== value.identity)) {
            clearOAuthProfile();
            sessionStorage.removeItem('ifrn_painel_profile');
            localStorage.removeItem('ifrn_painel_profile');

            return null;
        }

        if (!sessionStorage.getItem('ifrn_username')) {
            sessionStorage.setItem('ifrn_username', value.identity);
        }
        const minimalProfile = minimizePersistedProfile(value.profile);
        const sanitized = { ...value, profile: minimalProfile };
        if (!hasSameJsonValue(sessionStorage.getItem(OAUTH_PROFILE_KEY), sanitized)) {
            sessionStorage.setItem(OAUTH_PROFILE_KEY, JSON.stringify(sanitized));
        }
        if (!hasSameJsonValue(localStorage.getItem(OAUTH_PROFILE_KEY), sanitized)) {
            localStorage.setItem(OAUTH_PROFILE_KEY, JSON.stringify(sanitized));
        }
        // Snapshot legado duplicado também é migrado para o mesmo perfil minimizado.
        const serializedProfile = JSON.stringify(minimalProfile);
        for (const storage of [sessionStorage, localStorage]) {
            const existingProfile = storage.getItem('ifrn_painel_profile');
            if (existingProfile && !hasSameJsonValue(existingProfile, minimalProfile)) {
                storage.setItem('ifrn_painel_profile', serializedProfile);
            }
        }

        return { ...value, profile: minimalProfile };
    } catch {
        return null;
    }
}

export function saveOAuthProfile(profile: Record<string, unknown>, expiresIn: number): void {
    const identity = profileIdentity(profile);
    if (!identity || identity.length > 150 || !Number.isFinite(expiresIn) || expiresIn <= 0) {
        throw new Error('O SUAP não retornou uma identificação válida. Use o login atual.');
    }
    // Nunca alongar um prazo menor informado pelo chamador. Ler/reabrir não renova.
    const durationSeconds = Math.min(expiresIn, OAUTH_PROFILE_MAX_AGE_SECONDS);
    const data = JSON.stringify({
        profile: minimizePersistedProfile(profile),
        identity,
        expiresAt: Date.now() + durationSeconds * 1000,
    });
    sessionStorage.setItem(OAUTH_PROFILE_KEY, data);
    localStorage.setItem(OAUTH_PROFILE_KEY, data);
}

export function clearOAuthProfile(): void {
    sessionStorage.removeItem(OAUTH_PROFILE_KEY);
    localStorage.removeItem(OAUTH_PROFILE_KEY);
}

/** Restaura todas as listas do painel apenas quando pertencem ao perfil válido. */
export function readOAuthDashboard(): Record<string, unknown> | unknown[] | null {
    const snapshot = readOAuthProfile();
    if (!snapshot) {
        return null;
    }
    try {
        // Owner e dados vêm sempre do mesmo armazenamento, sem misturar contas.
        localStorage.removeItem('ifrn_painel_dashboard');
        localStorage.removeItem('ifrn_painel_owner');
        const raw = sessionStorage.getItem('ifrn_painel_dashboard');
        const owner = sessionStorage.getItem('ifrn_painel_owner');
        if (!raw || !owner || owner.trim().toLowerCase() !== snapshot.identity.trim().toLowerCase()) {
            return null;
        }
        const dashboard: unknown = sanitizePersistedDashboard(JSON.parse(raw));
        if (!dashboard || typeof dashboard !== 'object') {
            return null;
        }
        const restored = {
            ifrn_painel_dashboard: JSON.stringify(dashboard),
            ifrn_painel_owner: owner,
            ifrn_painel_profile: JSON.stringify(snapshot.profile),
        };
        for (const [key, value] of Object.entries(restored)) {
            if (sessionStorage.getItem(key) !== value) sessionStorage.setItem(key, value);
        }

        return dashboard as Record<string, unknown> | unknown[];
    } catch {
        return null;
    }
}

