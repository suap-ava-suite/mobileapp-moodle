/*!
 * api-painel.ts
 * ----------------------------------------------------------------------------
 * Consome o Painel AVA oficial (djangoapp-painel_ava):
 *   GET https://ava.ifrn.edu.br/api/v1/diarios/
 */

import { MM } from './namespace';
import { hasOAuthProfileMode, readOAuthDashboard, readOAuthProfile } from './oauth-profile';

const PAINEL_DASHBOARD_KEY = 'ifrn_painel_dashboard';
const PAINEL_PROFILE_KEY = 'ifrn_painel_profile';
const PAINEL_OWNER_KEY = 'ifrn_painel_owner';
const IFRN_USERNAME_KEY = 'ifrn_username';

interface PainelAmbiente {
    id?: number;
    titulo?: string;
    label?: string;
    cor_mestra?: string;
}

interface PainelDiario {
    id?: number | string;
    fullname?: string;
    shortname?: string;
    progress?: number | null;
    hasprogress?: boolean;
    isfavourite?: boolean;
    favourite?: boolean;
    visible?: number | boolean | string;
    viewurl?: string;
    url?: string;
    details_url?: string;
    is_enrolled?: boolean;
    autoinscricao?: { is_enrolled?: boolean; details_url?: string };
    diario_id?: string | number;
    id_diario?: string;
    id_diario_clean?: number;
    diario?: { id?: string; id_clean?: number };
    ambiente?: PainelAmbiente;
    disciplina?: { sigla?: string; descricao?: string };
}

interface PainelDiariosResponse {
    diarios?: PainelDiario[];
    autoinscricoes?: PainelDiario[];
    coordenacoes?: PainelDiario[];
    praticas?: PainelDiario[];
    reutilizaveis?: PainelDiario[];
}

function normalizeOwner(value: string | null | undefined): string {
    return (value || '').trim().toLowerCase();
}

function readPainelDashboard(): PainelDiariosResponse | PainelDiario[] | null {
    if (hasOAuthProfileMode()) {
        return readOAuthDashboard() as PainelDiariosResponse | PainelDiario[] | null;
    }
    const raw = sessionStorage.getItem(PAINEL_DASHBOARD_KEY);

    if (!raw) {
        return null;
    }

    const owner = normalizeOwner(sessionStorage.getItem(PAINEL_OWNER_KEY));
    const current = normalizeOwner(sessionStorage.getItem(IFRN_USERNAME_KEY));

    // Dashboard de outra conta → descarta (troca de login).
    if (owner && current && owner !== current) {
        sessionStorage.removeItem(PAINEL_DASHBOARD_KEY);
        sessionStorage.removeItem(PAINEL_OWNER_KEY);
        sessionStorage.removeItem(PAINEL_PROFILE_KEY);

        return null;
    }

    try {
        const parsed: unknown = JSON.parse(raw);

        if (Array.isArray(parsed)) {
            return parsed as PainelDiario[];
        }

        if (parsed && typeof parsed === 'object') {
            return parsed as PainelDiariosResponse;
        }

        return null;
    } catch {
        sessionStorage.removeItem(PAINEL_DASHBOARD_KEY);

        return null;
    }
}

function readPainelProfile(): Record<string, unknown> | null {
    const raw = sessionStorage.getItem(PAINEL_PROFILE_KEY);

    if (!raw) {
        return null;
    }

    try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;

        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
        return null;
    }
}

function extractSiteUrl(viewurl: string | undefined): string | undefined {
    if (!viewurl || !/^https?:\/\//i.test(viewurl)) {
        return undefined;
    }

    try {
        const origin = new URL(viewurl).origin;
        const host = new URL(origin).hostname.toLowerCase();

        // Mock / ambiente local NÃO é Moodle Mobile (sem public config / wstoken).
        if (
            host === 'localhost'
            || host === '127.0.0.1'
            || host === '10.0.2.2'
            || host.endsWith('.local')
            || host.endsWith('.localhost')
        ) {
            return undefined;
        }

        return origin;
    } catch {
        return undefined;
    }
}

function diarioSuapId(diario: PainelDiario): number | undefined {
    if (typeof diario.id_diario_clean === 'number') {
        return diario.id_diario_clean;
    }

    if (diario.diario?.id_clean != null) {
        return Number(diario.diario.id_clean);
    }

    const raw = diario.diario_id ?? diario.id_diario ?? diario.diario?.id;

    if (raw == null) {
        return undefined;
    }

    const asNum = Number(String(raw).replace(/^#/, ''));

    return Number.isFinite(asNum) ? asNum : undefined;
}

function mapPainelDiario(diario: PainelDiario, showcase = false): DashboardCourse {
    const courseId = Number(diario.id);
    const name =
        diario.fullname ||
        diario.disciplina?.descricao ||
        diario.shortname ||
        `Curso ${diario.id}`;
    const viewurl = diario.viewurl || diario.url;
    const ambienteTitulo = diario.ambiente?.titulo || diario.ambiente?.label;
    const enrolled = diario.is_enrolled ?? diario.autoinscricao?.is_enrolled ?? !showcase;

    return {
        id: Number.isFinite(courseId) ? courseId : diario.id || 0,
        name,
        fullname: name,
        shortname: diario.shortname || diario.disciplina?.sigla || String(diario.id),
        progress: diario.progress ?? null,
        hasprogress: Boolean(diario.hasprogress),
        moodle: ambienteTitulo || 'AVA',
        environment: ambienteTitulo,
        ambiente: diario.ambiente,
        isfavourite: Boolean(diario.isfavourite || diario.favourite),
        favourite: Boolean(diario.isfavourite || diario.favourite),
        is_enrolled: enrolled,
        enrolled,
        details_url: diario.autoinscricao?.details_url || diario.details_url || viewurl,
        viewurl,
        moodle_course_id: Number.isFinite(courseId) ? courseId : undefined,
        moodle_site_url: extractSiteUrl(viewurl),
        diario_id: diarioSuapId(diario),
        source: 'painel',
    };
}

/** Aceita apenas URL utilizável; string vazia não pode sombrear foto Moodle. */
function usableProfilePhoto(value: unknown): string | undefined {
    if (typeof value !== 'string') {
        return undefined;
    }
    const trimmed = value.trim();
    if (!trimmed) {
        return undefined;
    }
    if (/^(usuário|usuario|perfil|avatar|imagem de perfil|minha foto)$/i.test(trimmed)) {
        return undefined;
    }
    if (/defaultuserpic|gravatar\.com\/avatar\//i.test(trimmed)) {
        return undefined;
    }
    if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('data:')) {
        return trimmed;
    }
    if (trimmed.startsWith('/media/') || trimmed.startsWith('/static/')) {
        return `https://suap.ifrn.edu.br${trimmed}`;
    }
    if (trimmed.startsWith('/')) {
        return `https://ava.ifrn.edu.br${trimmed}`;
    }

    return undefined;
}

function pickProfilePhoto(profile: Record<string, unknown> | null): string | undefined {
    if (!profile) {
        return undefined;
    }
    for (const key of ['url_foto_150x200', 'url_foto_75x100', 'foto', 'profileimageurl']) {
        const url = usableProfilePhoto(profile[key]);
        if (url) {
            return url;
        }
    }

    return undefined;
}

function profileDisplayName(profile: Record<string, unknown> | null): string {
    if (!profile) {
        return sessionStorage.getItem(IFRN_USERNAME_KEY) || 'Usuário';
    }

    const pick = (...keys: string[]): string => {
        for (const key of keys) {
            const raw = profile[key];
            if (typeof raw !== 'string') {
                continue;
            }
            let value = raw.replace(/\s+/g, ' ').trim();
            if (!value || /\.\.\.$|…$/.test(value)) {
                continue;
            }
            if (/^(usuário|usuario|perfil|avatar|imagem de perfil|minha foto)$/i.test(value)) {
                continue;
            }
            // Evita título de disciplina que tenha vazado para o profile.
            if (/\b(educa[cç][aã]o|disciplina|di[aá]rio|turma|semestre|componente|curricular)\b/i.test(value)) {
                continue;
            }

            return value;
        }

        return '';
    };

    // Mantém o nome de exibição web do AVA (usual/social) quando disponível. O
    // nome de registro funciona como fallback quando não há nome de apresentação.
    const nome = pick(
        'nome_exibicao',
        'show_name',
        'nome_usual',
        'nome_social',
        'nome_registro',
        'nome_completo',
        'nome',
        'identificacao',
        'primeiro_nome',
        'name',
        'display_name',
    );

    if (nome) {
        return nome;
    }

    return sessionStorage.getItem(IFRN_USERNAME_KEY) || 'Usuário';
}

/**
 * Dashboard a partir do Painel AVA (courseids Moodle reais).
 */
async function fetchPainelDashboard(): Promise<DashboardData> {
    const data = readPainelDashboard();

    if (!data) {
        throw new MM.ApiError(401, 'Dados do Painel AVA ausentes.');
    }

    const oauth = readOAuthProfile();
    if (hasOAuthProfileMode() && !oauth) {
        throw new MM.ApiError(401, 'Renove o acesso pelo SUAP. A sessão de teste expirou.');
    }
    let profile = oauth?.profile || readPainelProfile();

    // O painel já tem perfil salvo e validado no login. Não bloqueie o desenho
    // da lista de cursos aguardando /api/rh/eu/: essa consulta é apenas de perfil
    // e podia segurar o conteúdo até o timeout da API do SUAP.

    // O Angular obtém este JSON dentro de ava.ifrn.edu.br via OAuth/cookie e o
    // salva em sessionStorage. O mobilemoodle apenas consome a cópia local.
    const rawDiarios = Array.isArray(data) ? data : (data.diarios || []);
    const rawPraticas = Array.isArray(data) ? [] : (data.praticas || []);
    const rawCoordenacoes = Array.isArray(data) ? [] : (data.coordenacoes || []);
    const rawAutoinscricoes = Array.isArray(data) ? [] : (data.autoinscricoes || []);

    const seenDiarioKeys = new Set<string>();
    const diarios = [...rawDiarios, ...rawPraticas].map(course => mapPainelDiario(course)).filter(course => {
        if (!rawPraticas.length || !course.moodle_course_id) {
            return true;
        }
        const key = `${course.moodle_site_url || 'unknown'}:${course.moodle_course_id}`;
        if (seenDiarioKeys.has(key)) {
            return false;
        }
        seenDiarioKeys.add(key);

        return true;
    });
    const coordenacoes = rawCoordenacoes.map(course => mapPainelDiario(course));
    const autoinscricoes = rawAutoinscricoes.map(course => mapPainelDiario(course, true));
    const courses = [...diarios, ...coordenacoes, ...autoinscricoes];

    // eslint-disable-next-line no-console
    console.log(`[IFRN-PANEL] dashboard local carregado; ${diarios.length} diário(s)`);

    return {
        nome: profileDisplayName(profile),
        username: oauth?.identity || (typeof profile?.['matricula'] === 'string'
            ? profile['matricula']
            : (typeof profile?.['username'] === 'string' ? profile['username'] : undefined)),
        foto_url: pickProfilePhoto(profile),
        papel: 'estudante',
        total_courses: courses.length,
        courses,
        diarios,
        coordenacoes,
        autoinscricoes,
        source: 'painel',
    };
}

function hasPainelSession(): boolean {
    return readPainelDashboard() !== null;
}

MM.fetchPainelDashboard = fetchPainelDashboard;
MM.hasPainelSession = hasPainelSession;
MM.getPainelToken = (): string | null => null;
