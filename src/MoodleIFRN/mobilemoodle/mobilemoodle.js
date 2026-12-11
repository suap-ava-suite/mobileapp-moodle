"use strict";
(() => {
  // src/MoodleIFRN/mobilemoodle/core_mobile/namespace.ts
  /*!
   * namespace.ts
   * ----------------------------------------------------------------------------
   * Cria (ou reutiliza) o objeto global compartilhado entre todos os módulos:
   *
   *   window.MobileMoodle  →  MM   (funções de API + helpers)
   *   window.MobileMoodle.App → App (DOM, render, sidebar, rotas…)
   *
   * Cada arquivo .ts importa MM/App daqui e “pendura” suas funções nesses objetos.
   * Assim o bundle IIFE funciona sem classes/DI do Angular.
   */
  var MM = window.MobileMoodle = window.MobileMoodle || {};
  var App = MM.App = MM.App || {};
  function postIfrnHostMessage(message) {
    const parent = window.parent;
    if (!parent || parent === window) {
      return false;
    }
    parent.postMessage(message, window.location.origin);
    return true;
  }

  // src/MoodleIFRN/mobilemoodle/core_mobile/api-errors.ts
  function messageForStatus(status, detail) {
    void detail;
    switch (status) {
      case 0:
        return "Falha de rede. Confira a conex\xE3o e tente novamente.";
      case 401:
      case 403:
        return "Sess\xE3o expirada. Entre novamente.";
      case 404:
        return "O recurso solicitado n\xE3o foi encontrado.";
      case 408:
        return "A requisi\xE7\xE3o demorou demais. Tente novamente.";
      case 429:
        return "Muitas tentativas. Aguarde e tente de novo.";
      case 500:
        return "Ocorreu um erro interno no servidor. Tente novamente em instantes.";
      case 502:
        return "O servi\xE7o est\xE1 temporariamente indispon\xEDvel (gateway). Verifique a conex\xE3o e tente de novo.";
      case 503:
        return "O servi\xE7o est\xE1 em manuten\xE7\xE3o ou sobrecarregado. Tente novamente em breve.";
      case 504:
        return "Tempo esgotado no servidor. A conex\xE3o est\xE1 lenta ou o servi\xE7o n\xE3o respondeu.";
      default:
        if (status >= 500 && status <= 599) {
          return "N\xE3o foi poss\xEDvel carregar os dados do painel porque o servidor encontrou um erro. Tente novamente em instantes.";
        }
        return "N\xE3o foi poss\xEDvel carregar os dados do painel. Tente novamente.";
    }
  }
  function titleForStatus(status) {
    switch (status) {
      case 401:
      case 403:
        return "Acesso n\xE3o autorizado";
      case 404:
        return "N\xE3o encontrado";
      case 408:
      case 504:
        return "Tempo esgotado";
      case 429:
        return "Muitas tentativas";
      case 500:
        return "Erro interno do servidor";
      case 502:
        return "Servi\xE7o indispon\xEDvel";
      case 503:
        return "Servi\xE7o em manuten\xE7\xE3o";
      case 0:
        return "Falha de conex\xE3o";
      default:
        if (status >= 500 && status <= 599) {
          return "Erro no servidor";
        }
        return "Algo deu errado";
    }
  }
  function isRetryable(status) {
    return status === 0 || status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504 || status >= 500;
  }
  function ApiError(status, detail) {
    const code = Number(status) || 0;
    this.name = "ApiError";
    this.status = code;
    this.title = titleForStatus(code);
    this.message = messageForStatus(code, detail);
    this.retryable = isRetryable(code);
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;
  MM.messageForStatus = messageForStatus;
  MM.titleForStatus = titleForStatus;
  MM.isRetryable = isRetryable;
  MM.ApiError = ApiError;

  // src/MoodleIFRN/mobilemoodle/core_mobile/course-session-flags.ts
  var COURSE_SESSION_EPOCH_KEY = "ifrn_moodle_session_epoch";
  var COURSE_SESSION_FLAGS = [
    "ifrn_moodle_oauth_pending",
    "ifrn_moodle_resume_oauth",
    "ifrn_moodle_poc_oauth_pending",
    "ifrn_moodle_poc_resume_oauth",
    "ifrn_moodle_pending_open_course",
    "ifrn_moodle_identity_mismatch",
    "ifrn_course_origin",
    "ifrn_course_id"
  ];
  function clearCourseSessionFlags() {
    const epoch = Number(sessionStorage.getItem(COURSE_SESSION_EPOCH_KEY)) || 0;
    sessionStorage.setItem(COURSE_SESSION_EPOCH_KEY, String(epoch + 1));
    for (const key of COURSE_SESSION_FLAGS) {
      sessionStorage.removeItem(key);
    }
  }

  // src/MoodleIFRN/mobilemoodle/core_mobile/oauth-profile.ts
  var OAUTH_PROFILE_KEY = "ifrn_suap_oauth_profile_v1";
  var OAUTH_PROFILE_MAX_AGE_SECONDS = 30 * 24 * 3600;
  var PERSISTED_PROFILE_FIELDS = [
    "nome_exibicao",
    "show_name",
    "nome_usual",
    "nome_social",
    "nome_registro",
    "nome_completo",
    "nome",
    "name",
    "display_name",
    "foto",
    "url_foto_150x200",
    "url_foto_75x100",
    "_profile_origin",
    "_name_source"
  ];
  function hasSameJsonValue(stored, expected) {
    if (!stored) {
      return false;
    }
    const sortKeys = (value) => {
      if (Array.isArray(value)) {
        return value.map(sortKeys);
      }
      if (value && typeof value === "object") {
        return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, nested]) => [key, sortKeys(nested)]));
      }
      return value;
    };
    try {
      return JSON.stringify(sortKeys(JSON.parse(stored))) === JSON.stringify(sortKeys(expected));
    } catch {
      return false;
    }
  }
  function sanitizePersistedProfilePhoto(value) {
    if (typeof value !== "string" || !value.trim() || value.length > 4096 || /tokenpluginfile\.php/i.test(value)) {
      return void 0;
    }
    try {
      const url = new URL(value.trim(), "https://suap.ifrn.edu.br");
      const trustedHosts = /* @__PURE__ */ new Set([
        "suap.ifrn.edu.br",
        "ava.ifrn.edu.br",
        "academico.ava.ifrn.edu.br",
        "presencial.ava.ifrn.edu.br",
        "painel.ead.ifrn.edu.br"
      ]);
      if (url.protocol !== "https:" || url.username || url.password || !trustedHosts.has(url.hostname.toLowerCase()) || [...url.searchParams.keys()].some((key) => /^(?:token|wstoken|filesaccesskey|filetoken|access_token)$/i.test(key))) {
        return void 0;
      }
      url.hash = "";
      return url.href;
    } catch {
      return void 0;
    }
  }
  function minimizePersistedProfile(profile) {
    const fallbackIdentity = profile["matricula"] ?? profile["username"];
    const identity = profileIdentity(profile) || (typeof fallbackIdentity === "string" || typeof fallbackIdentity === "number" ? String(fallbackIdentity).trim() : "");
    const minimal = {};
    if (identity && identity.length <= 150) {
      minimal["identificacao"] = identity;
    }
    for (const key of PERSISTED_PROFILE_FIELDS) {
      const value = profile[key];
      if (key === "foto" || key === "url_foto_150x200" || key === "url_foto_75x100") {
        const photo = sanitizePersistedProfilePhoto(value);
        if (photo) {
          minimal[key] = photo;
        }
      } else if (key === "_profile_origin" && typeof value === "string") {
        try {
          const origin = new URL(value).origin;
          if (["https://ava.ifrn.edu.br", "https://painel.ead.ifrn.edu.br"].includes(origin)) {
            minimal[key] = origin;
          }
        } catch {
        }
      } else if (key === "_name_source" && typeof value === "string" && value.length <= 80) {
        minimal[key] = value;
      } else if (typeof value === "string" && value.trim() && value.length <= 250) {
        minimal[key] = value.trim();
      }
    }
    const campus = profile["campus"];
    if (typeof campus === "string" && campus.trim() && campus.length <= 80) {
      minimal["campus"] = campus.trim();
    } else if (campus && typeof campus === "object" && !Array.isArray(campus)) {
      const sigla = campus["sigla"];
      if (typeof sigla === "string" && sigla.trim() && sigla.length <= 20) {
        minimal["campus"] = { sigla: sigla.trim() };
      }
    }
    return minimal;
  }
  function sanitizePersistedDashboard(value) {
    if (Array.isArray(value)) {
      return value.map(sanitizePersistedDashboard);
    }
    if (value && typeof value === "object") {
      const safe = {};
      for (const [key, nested] of Object.entries(value)) {
        if (/(?:access|refresh|ws|private)?token|password|secret|filesaccesskey/i.test(key)) {
          continue;
        }
        safe[key] = sanitizePersistedDashboard(nested);
      }
      return safe;
    }
    if (typeof value !== "string") {
      return value;
    }
    if (/tokenpluginfile\.php/i.test(value)) {
      return "";
    }
    const redacted = value.replace(/([?&](?:wstoken|token|access_token|filesAccessKey|filetoken)=)[^&#\s"']+/gi, "$1[redacted]");
    if (!/^https?:\/\//i.test(redacted)) {
      return redacted;
    }
    try {
      const url = new URL(redacted);
      for (const key of [...url.searchParams.keys()]) {
        if (/^(?:wstoken|token|access_token|refresh_token|filesaccesskey|filetoken)$/i.test(key)) {
          url.searchParams.set(key, "[redacted]");
        }
      }
      url.hash = "";
      return url.href;
    } catch {
      return redacted;
    }
  }
  function profileIdentity(profile) {
    const value = profile["identificacao"];
    return typeof value === "string" || typeof value === "number" && Number.isSafeInteger(value) ? String(value).trim() : "";
  }
  function hasOAuthProfileMode() {
    return sessionStorage.getItem(OAUTH_PROFILE_KEY) !== null || localStorage.getItem(OAUTH_PROFILE_KEY) !== null;
  }
  function readOAuthProfile() {
    try {
      let raw = sessionStorage.getItem(OAUTH_PROFILE_KEY);
      if (!raw) {
        raw = localStorage.getItem(OAUTH_PROFILE_KEY);
      }
      const value = JSON.parse(raw || "null");
      const currentUsername = sessionStorage.getItem("ifrn_username") || localStorage.getItem("ifrn_username");
      if (!value || !value.profile || typeof value.profile !== "object" || Array.isArray(value.profile) || !value.identity || profileIdentity(value.profile) !== value.identity || !Number.isFinite(value.expiresAt) || value.expiresAt <= Date.now() || currentUsername && currentUsername !== value.identity) {
        clearOAuthProfile();
        sessionStorage.removeItem("ifrn_painel_profile");
        localStorage.removeItem("ifrn_painel_profile");
        return null;
      }
      if (!sessionStorage.getItem("ifrn_username")) {
        sessionStorage.setItem("ifrn_username", value.identity);
      }
      const minimalProfile = minimizePersistedProfile(value.profile);
      const sanitized = { ...value, profile: minimalProfile };
      if (!hasSameJsonValue(sessionStorage.getItem(OAUTH_PROFILE_KEY), sanitized)) {
        sessionStorage.setItem(OAUTH_PROFILE_KEY, JSON.stringify(sanitized));
      }
      if (!hasSameJsonValue(localStorage.getItem(OAUTH_PROFILE_KEY), sanitized)) {
        localStorage.setItem(OAUTH_PROFILE_KEY, JSON.stringify(sanitized));
      }
      const serializedProfile = JSON.stringify(minimalProfile);
      for (const storage of [sessionStorage, localStorage]) {
        const existingProfile = storage.getItem("ifrn_painel_profile");
        if (existingProfile && !hasSameJsonValue(existingProfile, minimalProfile)) {
          storage.setItem("ifrn_painel_profile", serializedProfile);
        }
      }
      return { ...value, profile: minimalProfile };
    } catch {
      return null;
    }
  }
  function clearOAuthProfile() {
    sessionStorage.removeItem(OAUTH_PROFILE_KEY);
    localStorage.removeItem(OAUTH_PROFILE_KEY);
  }
  function readOAuthDashboard() {
    const snapshot = readOAuthProfile();
    if (!snapshot) {
      return null;
    }
    try {
      localStorage.removeItem("ifrn_painel_dashboard");
      localStorage.removeItem("ifrn_painel_owner");
      const raw = sessionStorage.getItem("ifrn_painel_dashboard");
      const owner = sessionStorage.getItem("ifrn_painel_owner");
      if (!raw || !owner || owner.trim().toLowerCase() !== snapshot.identity.trim().toLowerCase()) {
        return null;
      }
      const dashboard = sanitizePersistedDashboard(JSON.parse(raw));
      if (!dashboard || typeof dashboard !== "object") {
        return null;
      }
      const restored = {
        ifrn_painel_dashboard: JSON.stringify(dashboard),
        ifrn_painel_owner: owner,
        ifrn_painel_profile: JSON.stringify(snapshot.profile)
      };
      for (const [key, value] of Object.entries(restored)) {
        if (sessionStorage.getItem(key) !== value) sessionStorage.setItem(key, value);
      }
      return dashboard;
    } catch {
      return null;
    }
  }

  // src/MoodleIFRN/mobilemoodle/core_mobile/api-auth.ts
  /*!
   * api-auth.ts
   * ----------------------------------------------------------------------------
   * Sessão JWT do painel.
   *
   * Fluxo típico após o login IFRN:
   *   1. App abre mobilemoodle/index.html (token pode vir em ?token= uma vez)
   *   2. getToken() valida, salva em sessionStorage e remove o token da URL
   *   3. Demais requests usam Authorization: Bearer …
   *
   * Segurança: formato JWT, tamanho máximo, exp se existir; token inválido é apagado.
   */
  var TOKEN_KEY = "ifrn_access_token";
  var JWT_SHAPE = /^[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/;
  function readJwtPayload(token) {
    try {
      const part = token.split(".")[1];
      const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
      const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
      const json = window.atob(padded);
      return JSON.parse(json);
    } catch {
      return null;
    }
  }
  function isValidToken(token) {
    if (typeof token !== "string" || !JWT_SHAPE.test(token) || token.length >= 4096) {
      return false;
    }
    const payload = readJwtPayload(token);
    if (!payload || typeof payload !== "object") {
      return false;
    }
    if (typeof payload.exp === "number" && payload.exp * 1e3 <= Date.now()) {
      return false;
    }
    return true;
  }
  function stripTokenFromUrl() {
    try {
      const url = new URL(window.location.href);
      if (!url.searchParams.has("token")) {
        return;
      }
      url.searchParams.delete("token");
      window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
    } catch {
    }
  }
  function getToken() {
    if (hasOAuthProfileMode()) {
      return null;
    }
    const params = new URLSearchParams(window.location.search);
    const queryToken = params.get("token");
    if (queryToken && isValidToken(queryToken)) {
      sessionStorage.setItem(TOKEN_KEY, queryToken);
      stripTokenFromUrl();
      return queryToken;
    }
    if (queryToken) {
      stripTokenFromUrl();
    }
    const stored = sessionStorage.getItem(TOKEN_KEY);
    if (stored && isValidToken(stored)) {
      return stored;
    }
    if (stored) {
      clearToken();
    }
    return null;
  }
  function setToken(token) {
    if (!isValidToken(token)) {
      clearToken();
      return false;
    }
    sessionStorage.setItem(TOKEN_KEY, token);
    return true;
  }
  function clearToken() {
    for (const storage of [sessionStorage, localStorage]) {
      for (const key of [
        OAUTH_PROFILE_KEY,
        TOKEN_KEY,
        "ifrn_refresh_token",
        "ifrn_username",
        "ifrn_painel_token",
        "ifrn_painel_profile",
        "ifrn_painel_dashboard",
        "ifrn_painel_owner"
      ]) {
        storage.removeItem(key);
      }
    }
    clearCourseSessionFlags();
    if (typeof MM.invalidateCache === "function") {
      MM.invalidateCache();
    }
  }
  MM.TOKEN_KEY = TOKEN_KEY;
  MM.isValidToken = isValidToken;
  MM.getToken = getToken;
  MM.setToken = setToken;
  MM.clearToken = clearToken;

  // src/MoodleIFRN/mobilemoodle/core_mobile/api-http.ts
  /*!
   * api-http.ts
   * ----------------------------------------------------------------------------
   * Cliente HTTP do painel.
   *
   * - Exige JWT (MM.getToken)
   * - Timeout 15s via AbortController
   * - 401/403 limpam a sessão
   * - Só aceita base URL da mesma origem (ou localhost em dev)
   * - Paths devem ser relativos seguros ("/dashboard/", não "//evil…")
   */
  var DEFAULT_BASE_URL = "";
  var REQUEST_TIMEOUT_MS = 15e3;
  var baseUrl = DEFAULT_BASE_URL;
  function isAllowedApiBase(url) {
    try {
      const parsed = new URL(url);
      const origin = window.location.origin;
      if (parsed.origin === origin) {
        return true;
      }
      if (parsed.origin === "https://suap.ifrn.edu.br") {
        return true;
      }
      if (parsed.origin === "https://ava.ifrn.edu.br") {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
  function isSafeApiPath(path) {
    return typeof path === "string" && path.charAt(0) === "/" && path.charAt(1) !== "/" && !/^[a-z][a-z0-9+.-]*:/i.test(path) && path.indexOf("\\") === -1;
  }
  function setApiBaseUrl(url) {
    if (typeof url !== "string") {
      baseUrl = DEFAULT_BASE_URL;
      return;
    }
    const cleaned = url.trim().replace(/\/+$/, "");
    if (!cleaned || !isAllowedApiBase(cleaned)) {
      baseUrl = DEFAULT_BASE_URL;
      return;
    }
    baseUrl = cleaned;
  }
  function joinUrl(path) {
    if (!isSafeApiPath(path)) {
      throw new MM.ApiError(400, "Caminho de API inv\xE1lido.");
    }
    if (!baseUrl) {
      return path;
    }
    return baseUrl + path;
  }
  async function readError(response) {
    try {
      const data = await response.json();
      const message = data && (data.detail || data.message);
      if (typeof message === "string") {
        return message.slice(0, 280);
      }
      return response.statusText;
    } catch {
      try {
        const text = await response.text();
        return (text || response.statusText).slice(0, 280);
      } catch {
        return response.statusText;
      }
    }
  }
  async function request(path, options) {
    const token = MM.getToken();
    if (!token) {
      throw new MM.ApiError(401);
    }
    if (!isSafeApiPath(path)) {
      throw new MM.ApiError(400, "Caminho de API inv\xE1lido.");
    }
    const softAuth = Boolean(options && options.softAuth);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
    const headers = {
      Accept: "application/json",
      Authorization: "Bearer " + token
    };
    let response;
    try {
      response = await fetch(joinUrl(path), {
        method: options && options.method || "GET",
        headers,
        credentials: "omit",
        cache: "no-store",
        signal: controller.signal,
        body: options && options.body
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new MM.ApiError(408);
      }
      throw new MM.ApiError(0, "Falha de rede. Confira a conex\xE3o e tente novamente.");
    } finally {
      window.clearTimeout(timeoutId);
    }
    if (response.status === 401 || response.status === 403) {
      if (!softAuth) {
        MM.clearToken();
      }
      throw new MM.ApiError(response.status);
    }
    if (!response.ok) {
      const detail = await readError(response);
      throw new MM.ApiError(response.status, detail);
    }
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      throw new MM.ApiError(502, "Resposta inv\xE1lida do servidor.");
    }
    return response.json();
  }
  MM.setApiBaseUrl = setApiBaseUrl;
  MM.joinUrl = joinUrl;
  MM.request = request;

  // src/MoodleIFRN/mobilemoodle/core_mobile/api-suap.ts
  /*!
   * api-suap.ts
   * ----------------------------------------------------------------------------
   * Adapta endpoints oficiais do SUAP para o formato interno do painel
   * (DashboardData / CourseData).
   *
   * Autenticação: Bearer JWT de POST /api/token/pair
   * Docs: https://suap.ifrn.edu.br/api/docs/
   */
  function asPagedResults(data) {
    if (Array.isArray(data)) {
      return data;
    }
    if (data && typeof data === "object" && Array.isArray(data.results)) {
      return data.results;
    }
    return [];
  }
  function absoluteSuapUrl(pathOrUrl) {
    if (!pathOrUrl) {
      return void 0;
    }
    if (/^https?:\/\//i.test(pathOrUrl) || pathOrUrl.startsWith("data:")) {
      return pathOrUrl;
    }
    if (pathOrUrl.startsWith("/")) {
      return "https://suap.ifrn.edu.br" + pathOrUrl;
    }
    return pathOrUrl;
  }
  function resolveExternalLink(value) {
    if (!value) {
      return void 0;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return void 0;
    }
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed;
    }
    if (trimmed.startsWith("/")) {
      return absoluteSuapUrl(trimmed);
    }
    return void 0;
  }
  function suapDiariosUrl() {
    return "https://suap.ifrn.edu.br/edu/meus_diarios/";
  }
  function activityFromMaterial(material) {
    return {
      id: material.id,
      name: material.descricao || "Material",
      modname: "resource",
      completion: false,
      url: absoluteSuapUrl(material.url)
    };
  }
  function activityFromTrabalho(trabalho) {
    return {
      id: trabalho.id,
      name: trabalho.titulo || trabalho.descricao || "Trabalho",
      modname: "assign",
      completion: Boolean(trabalho.expirado) ? false : void 0,
      url: absoluteSuapUrl(trabalho.url)
    };
  }
  function displayName(eu) {
    return eu.nome_exibicao || eu.show_name || eu.nome_usual || eu.nome_social || eu.nome_registro || eu.nome_completo || eu.nome || eu.identificacao || "Usu\xE1rio SUAP";
  }
  function roleFromTipo(tipo) {
    const value = (tipo || "").toLowerCase();
    if (value.includes("servidor") || value.includes("professor") || value.includes("docente")) {
      return "coordenador";
    }
    return "estudante";
  }
  function latestPeriod(periods) {
    if (!periods.length) {
      return null;
    }
    return periods.reduce((best, current) => {
      if (current.ano_letivo > best.ano_letivo || current.ano_letivo === best.ano_letivo && current.periodo_letivo > best.periodo_letivo) {
        return current;
      }
      return best;
    });
  }
  function progressFromDisciplina(disciplina) {
    if (!disciplina) {
      return null;
    }
    const total = Number(disciplina.ch_total_aula || 0);
    const done = Number(disciplina.ch_cumprida_aula || 0);
    if (total > 0) {
      return Math.max(0, Math.min(100, Math.round(done / total * 100)));
    }
    if (typeof disciplina.frequencia === "number") {
      return Math.max(0, Math.min(100, Math.round(disciplina.frequencia)));
    }
    return null;
  }
  function mapDiarioToCourse(diario) {
    const disciplina = diario.disciplina;
    const name = diario.componente_curricular || disciplina?.descricao || disciplina?.sigla || `Di\xE1rio ${diario.id}`;
    const progress = progressFromDisciplina(disciplina);
    return {
      id: diario.id,
      name,
      fullname: name,
      shortname: disciplina?.sigla || String(diario.id),
      progress,
      hasprogress: progress != null,
      moodle: diario.ambiente_virtual || "SUAP",
      details_url: resolveExternalLink(diario.ambiente_virtual),
      is_enrolled: true,
      enrolled: true
    };
  }
  function isApiError(error) {
    return Boolean(
      error && typeof error === "object" && typeof error.status === "number"
    );
  }
  async function softGet(path) {
    try {
      return await MM.request(path, { softAuth: true });
    } catch (error) {
      if (isApiError(error) && (error.status === 404 || error.status === 403 || error.status === 400)) {
        return null;
      }
      throw error;
    }
  }
  async function fetchStudentDiarios(period) {
    const semestre = `${period.ano_letivo}.${period.periodo_letivo}`;
    const bySemestre = await softGet(`/api/ensino/diarios/${encodeURIComponent(semestre)}/`);
    if (bySemestre) {
      return asPagedResults(bySemestre);
    }
    const byPeriod = await softGet(
      `/api/ensino/meus-diarios/${period.ano_letivo}/${period.periodo_letivo}/`
    );
    if (byPeriod) {
      return asPagedResults(byPeriod);
    }
    return [];
  }
  async function fetchOpenDiarios() {
    const open = await softGet("/api/ensino/meus-diarios/");
    return open ? asPagedResults(open) : [];
  }
  async function fetchSuapDashboard() {
    const eu = await MM.request("/api/rh/eu/");
    const periodsRaw = await softGet("/api/ensino/meus-periodos-letivos/");
    const periods = periodsRaw ? asPagedResults(periodsRaw) : [];
    const period = latestPeriod(periods);
    let diarios = [];
    if (period) {
      diarios = await fetchStudentDiarios(period);
    }
    if (!diarios.length) {
      diarios = await fetchOpenDiarios();
    }
    const courses = diarios.map(mapDiarioToCourse);
    const username = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("ifrn_username") || void 0 : void 0;
    return {
      nome: displayName(eu),
      username,
      foto_url: absoluteSuapUrl(eu.foto),
      foto: absoluteSuapUrl(eu.foto),
      avatar_url: absoluteSuapUrl(eu.foto),
      papel: roleFromTipo(eu.tipo_usuario),
      role: roleFromTipo(eu.tipo_usuario),
      courses,
      diarios: courses,
      autoinscricoes: [],
      self_enrolments: [],
      total_courses: courses.length,
      filtro_situacao: "inprogress",
      situacao: "inprogress"
    };
  }
  function teachersLabel(professores) {
    if (!professores || !professores.length) {
      return "Professor(a) n\xE3o informado";
    }
    return professores.map((item) => item.nome_usual || item.nome || "").filter(Boolean).join(", ") || "Professor(a) n\xE3o informado";
  }
  function sectionsFromTurma(turma) {
    const sections = [];
    const aulas = Array.isArray(turma.aulas) ? turma.aulas : [];
    const materiais = Array.isArray(turma.materiais_de_aula) ? turma.materiais_de_aula : [];
    if (aulas.length) {
      sections.push({
        name: "Aulas",
        activities: aulas.map((aula) => ({
          name: aula.conteudo || `Aula ${aula.data || ""}`.trim(),
          modname: "lesson",
          completion: false
        }))
      });
    }
    if (materiais.length) {
      sections.push({
        name: "Materiais",
        activities: materiais.map(activityFromMaterial)
      });
    }
    return sections;
  }
  async function sectionsFromDiarioEndpoints(diarioId) {
    const [aulasRaw, materiaisRaw, topicosRaw, trabalhosRaw] = await Promise.all([
      softGet(`/api/ensino/diarios/${encodeURIComponent(diarioId)}/aulas/`),
      softGet(`/api/ensino/diarios/${encodeURIComponent(diarioId)}/materiais/`),
      softGet(`/api/ensino/diarios/${encodeURIComponent(diarioId)}/topicos/`),
      softGet(`/api/ensino/diarios/${encodeURIComponent(diarioId)}/trabalhos/`)
    ]);
    const sections = [];
    const aulas = asPagedResults(aulasRaw);
    const materiais = asPagedResults(materiaisRaw);
    const topicos = asPagedResults(topicosRaw);
    const trabalhos = asPagedResults(trabalhosRaw);
    if (aulas.length) {
      sections.push({
        name: "Aulas",
        activities: aulas.map((aula) => ({
          name: aula.conteudo || `Aula ${aula.data || ""}`.trim(),
          modname: "lesson",
          completion: false
        }))
      });
    }
    if (materiais.length) {
      sections.push({
        name: "Materiais",
        activities: materiais.map(activityFromMaterial)
      });
    }
    if (trabalhos.length) {
      sections.push({
        name: "Trabalhos",
        activities: trabalhos.map(activityFromTrabalho)
      });
    }
    if (topicos.length) {
      sections.push({
        name: "T\xF3picos",
        activities: topicos.map((topico) => ({
          name: topico.titulo || topico.descricao || `T\xF3pico ${topico.id || ""}`,
          modname: "forum",
          completion: false
        }))
      });
    }
    return sections;
  }
  async function fetchSuapCourse(courseId) {
    const turma = await softGet(
      `/api/ensino/minha-turma-virtual/${encodeURIComponent(courseId)}/`
    );
    if (turma) {
      const name = turma.componente_curricular || `Di\xE1rio ${courseId}`;
      return {
        id: turma.id || Number(courseId),
        name,
        teacher: teachersLabel(turma.professores),
        workload: "",
        progress: 0,
        moodle: "SUAP",
        external_url: suapDiariosUrl(),
        summary: [
          turma.ano_letivo && turma.periodo_letivo ? `Per\xEDodo ${turma.ano_letivo}.${turma.periodo_letivo}` : ""
        ].filter(Boolean).join(" \xB7 "),
        sections: sectionsFromTurma(turma)
      };
    }
    const professoresRaw = await softGet(
      `/api/ensino/diarios/${encodeURIComponent(courseId)}/professores/`
    );
    const sections = await sectionsFromDiarioEndpoints(courseId);
    const professores = asPagedResults(professoresRaw);
    if (!sections.length && !professores.length) {
      throw new MM.ApiError(404, "Di\xE1rio n\xE3o encontrado no SUAP.");
    }
    return {
      id: Number(courseId),
      name: `Di\xE1rio ${courseId}`,
      teacher: teachersLabel(professores),
      workload: "",
      progress: 0,
      moodle: "SUAP",
      external_url: suapDiariosUrl(),
      summary: "",
      sections
    };
  }
  MM.fetchSuapDashboard = fetchSuapDashboard;
  MM.fetchSuapCourse = fetchSuapCourse;

  // src/MoodleIFRN/mobilemoodle/core_mobile/api-painel.ts
  /*!
   * api-painel.ts
   * ----------------------------------------------------------------------------
   * Consome o Painel AVA oficial (djangoapp-painel_ava):
   *   GET https://ava.ifrn.edu.br/api/v1/diarios/
   */
  var PAINEL_DASHBOARD_KEY = "ifrn_painel_dashboard";
  var PAINEL_PROFILE_KEY = "ifrn_painel_profile";
  var PAINEL_OWNER_KEY = "ifrn_painel_owner";
  var IFRN_USERNAME_KEY = "ifrn_username";
  function normalizeOwner(value) {
    return (value || "").trim().toLowerCase();
  }
  function readPainelDashboard() {
    if (hasOAuthProfileMode()) {
      return readOAuthDashboard();
    }
    const raw = sessionStorage.getItem(PAINEL_DASHBOARD_KEY);
    if (!raw) {
      return null;
    }
    const owner = normalizeOwner(sessionStorage.getItem(PAINEL_OWNER_KEY));
    const current = normalizeOwner(sessionStorage.getItem(IFRN_USERNAME_KEY));
    if (owner && current && owner !== current) {
      sessionStorage.removeItem(PAINEL_DASHBOARD_KEY);
      sessionStorage.removeItem(PAINEL_OWNER_KEY);
      sessionStorage.removeItem(PAINEL_PROFILE_KEY);
      return null;
    }
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
      if (parsed && typeof parsed === "object") {
        return parsed;
      }
      return null;
    } catch {
      sessionStorage.removeItem(PAINEL_DASHBOARD_KEY);
      return null;
    }
  }
  function readPainelProfile() {
    const raw = sessionStorage.getItem(PAINEL_PROFILE_KEY);
    if (!raw) {
      return null;
    }
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  }
  function extractSiteUrl(viewurl) {
    if (!viewurl || !/^https?:\/\//i.test(viewurl)) {
      return void 0;
    }
    try {
      const origin = new URL(viewurl).origin;
      const host = new URL(origin).hostname.toLowerCase();
      if (host === "localhost" || host === "127.0.0.1" || host === "10.0.2.2" || host.endsWith(".local") || host.endsWith(".localhost")) {
        return void 0;
      }
      return origin;
    } catch {
      return void 0;
    }
  }
  function diarioSuapId(diario) {
    if (typeof diario.id_diario_clean === "number") {
      return diario.id_diario_clean;
    }
    if (diario.diario?.id_clean != null) {
      return Number(diario.diario.id_clean);
    }
    const raw = diario.diario_id ?? diario.id_diario ?? diario.diario?.id;
    if (raw == null) {
      return void 0;
    }
    const asNum = Number(String(raw).replace(/^#/, ""));
    return Number.isFinite(asNum) ? asNum : void 0;
  }
  function mapPainelDiario(diario, showcase = false) {
    const courseId = Number(diario.id);
    const name = diario.fullname || diario.disciplina?.descricao || diario.shortname || `Curso ${diario.id}`;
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
      moodle: ambienteTitulo || "AVA",
      environment: ambienteTitulo,
      ambiente: diario.ambiente,
      isfavourite: Boolean(diario.isfavourite || diario.favourite),
      favourite: Boolean(diario.isfavourite || diario.favourite),
      is_enrolled: enrolled,
      enrolled,
      details_url: diario.autoinscricao?.details_url || diario.details_url || viewurl,
      viewurl,
      moodle_course_id: Number.isFinite(courseId) ? courseId : void 0,
      moodle_site_url: extractSiteUrl(viewurl),
      diario_id: diarioSuapId(diario),
      source: "painel"
    };
  }
  function usableProfilePhoto(value) {
    if (typeof value !== "string") {
      return void 0;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return void 0;
    }
    if (/^(usuário|usuario|perfil|avatar|imagem de perfil|minha foto)$/i.test(trimmed)) {
      return void 0;
    }
    if (/defaultuserpic|gravatar\.com\/avatar\//i.test(trimmed)) {
      return void 0;
    }
    if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("data:")) {
      return trimmed;
    }
    if (trimmed.startsWith("/media/") || trimmed.startsWith("/static/")) {
      return `https://suap.ifrn.edu.br${trimmed}`;
    }
    if (trimmed.startsWith("/")) {
      return `https://ava.ifrn.edu.br${trimmed}`;
    }
    return void 0;
  }
  function pickProfilePhoto(profile) {
    if (!profile) {
      return void 0;
    }
    for (const key of ["url_foto_150x200", "url_foto_75x100", "foto", "profileimageurl"]) {
      const url = usableProfilePhoto(profile[key]);
      if (url) {
        return url;
      }
    }
    return void 0;
  }
  function profileDisplayName(profile) {
    if (!profile) {
      return sessionStorage.getItem(IFRN_USERNAME_KEY) || "Usu\xE1rio";
    }
    const pick = (...keys) => {
      for (const key of keys) {
        const raw = profile[key];
        if (typeof raw !== "string") {
          continue;
        }
        let value = raw.replace(/\s+/g, " ").trim();
        if (!value || /\.\.\.$|…$/.test(value)) {
          continue;
        }
        if (/^(usuário|usuario|perfil|avatar|imagem de perfil|minha foto)$/i.test(value)) {
          continue;
        }
        if (/\b(educa[cç][aã]o|disciplina|di[aá]rio|turma|semestre|componente|curricular)\b/i.test(value)) {
          continue;
        }
        return value;
      }
      return "";
    };
    const nome = pick(
      "nome_exibicao",
      "show_name",
      "nome_usual",
      "nome_social",
      "nome_registro",
      "nome_completo",
      "nome",
      "identificacao",
      "primeiro_nome",
      "name",
      "display_name"
    );
    if (nome) {
      return nome;
    }
    return sessionStorage.getItem(IFRN_USERNAME_KEY) || "Usu\xE1rio";
  }
  async function fetchPainelDashboard() {
    const data = readPainelDashboard();
    if (!data) {
      throw new MM.ApiError(401, "Dados do Painel AVA ausentes.");
    }
    const oauth = readOAuthProfile();
    if (hasOAuthProfileMode() && !oauth) {
      throw new MM.ApiError(401, "Renove o acesso pelo SUAP. A sess\xE3o de teste expirou.");
    }
    let profile = oauth?.profile || readPainelProfile();
    const rawDiarios = Array.isArray(data) ? data : data.diarios || [];
    const rawCoordenacoes = Array.isArray(data) ? [] : data.coordenacoes || [];
    const rawAutoinscricoes = Array.isArray(data) ? [] : data.autoinscricoes || [];
    const diarios = rawDiarios.map((course) => mapPainelDiario(course));
    const coordenacoes = rawCoordenacoes.map((course) => mapPainelDiario(course));
    const autoinscricoes = rawAutoinscricoes.map((course) => mapPainelDiario(course, true));
    const courses = [...diarios, ...coordenacoes, ...autoinscricoes];
    console.log(`[IFRN-PANEL] dashboard local carregado; ${diarios.length} di\xE1rio(s)`);
    return {
      nome: profileDisplayName(profile),
      username: oauth?.identity || (typeof profile?.["matricula"] === "string" ? profile["matricula"] : typeof profile?.["username"] === "string" ? profile["username"] : void 0),
      foto_url: pickProfilePhoto(profile),
      papel: "estudante",
      total_courses: courses.length,
      courses,
      diarios,
      coordenacoes,
      autoinscricoes,
      source: "painel"
    };
  }
  function hasPainelSession() {
    return readPainelDashboard() !== null;
  }
  MM.fetchPainelDashboard = fetchPainelDashboard;
  MM.hasPainelSession = hasPainelSession;
  MM.getPainelToken = () => null;

  // src/MoodleIFRN/mobilemoodle/core_mobile/api.ts
  /*!
   * api.ts
   * ----------------------------------------------------------------------------
   * Fachada de dados do painel + cache em memória.
   *
   * Fonte do painel:
   *   Painel AVA (/api/v2/sala/tipo/diario/*/
  var CACHE_TTL_MS = 60 * 1e3;
  var MAX_COURSE_CACHE = 40;
  var DEMO_FORCE_500 = false;
  var dashboardCache = {
    value: null,
    fetchedAt: 0,
    inFlight: null
  };
  var courseCache = /* @__PURE__ */ new Map();
  var forcedCourseRequests = /* @__PURE__ */ new WeakSet();
  var cacheGeneration = 0;
  var dashboardRequestIsForced = false;
  function isCacheFresh(fetchedAt) {
    return Boolean(fetchedAt) && Date.now() - fetchedAt < CACHE_TTL_MS;
  }
  function invalidateCache() {
    cacheGeneration++;
    dashboardCache.value = null;
    dashboardCache.fetchedAt = 0;
    dashboardCache.inFlight = null;
    dashboardRequestIsForced = false;
    courseCache.clear();
  }
  async function fetchDashboardPreferPainel() {
    if (typeof MM.hasPainelSession !== "function" || !MM.hasPainelSession()) {
      console.error("[IFRN-PANEL] sess\xE3o Painel AVA ausente \u2014 fallback SUAP desativado");
      throw new MM.ApiError(401, "Sess\xE3o do Painel AVA ausente. Entre novamente para carregar os cursos reais do Moodle.");
    }
    console.log("[IFRN-PANEL] buscando diarios no Painel AVA");
    return MM.fetchPainelDashboard();
  }
  function getDashboard(force = false) {
    if (DEMO_FORCE_500) {
      return Promise.reject(new MM.ApiError(500));
    }
    if (!force && dashboardCache.value && isCacheFresh(dashboardCache.fetchedAt)) {
      return Promise.resolve(dashboardCache.value);
    }
    if (dashboardCache.inFlight && (!force || dashboardRequestIsForced)) {
      return dashboardCache.inFlight;
    }
    const generation = cacheGeneration;
    const request2 = fetchDashboardPreferPainel().then((dashboard) => {
      if (generation !== cacheGeneration) {
        throw new MM.ApiError(401, "A sess\xE3o mudou durante o carregamento. Atualize o Painel.");
      }
      if (dashboardCache.inFlight === request2) {
        dashboardCache.value = dashboard;
        dashboardCache.fetchedAt = Date.now();
      }
      return dashboard;
    }).finally(() => {
      if (dashboardCache.inFlight === request2) {
        dashboardCache.inFlight = null;
        dashboardRequestIsForced = false;
      }
    });
    dashboardCache.inFlight = request2;
    dashboardRequestIsForced = force;
    return request2;
  }
  function pruneCourseCache() {
    if (courseCache.size <= MAX_COURSE_CACHE) {
      return;
    }
    const oldest = courseCache.keys().next().value;
    if (oldest !== void 0) {
      courseCache.delete(oldest);
    }
  }
  function enrichCourseFromDashboard(course, id) {
    const dashboard = dashboardCache.value;
    const fromList = (dashboard?.diarios || dashboard?.courses || []).find((item) => String(item.id) === id);
    if (!fromList || fromList.source !== "painel") {
      return course;
    }
    return {
      ...course,
      id: fromList.id,
      name: fromList.name || course.name,
      moodle: fromList.moodle || course.moodle,
      external_url: fromList.viewurl || fromList.details_url || course.external_url,
      moodle_course_id: fromList.moodle_course_id,
      moodle_site_url: fromList.moodle_site_url,
      source: "painel"
    };
  }
  function getCourse(courseId, force = false) {
    const id = String(courseId);
    if (!/^\d+$/.test(id)) {
      return Promise.reject(new MM.ApiError(404, "Identificador de curso inv\xE1lido."));
    }
    let entry = courseCache.get(id);
    if (!entry) {
      entry = { value: null, fetchedAt: 0, inFlight: null };
      courseCache.set(id, entry);
      pruneCourseCache();
    }
    const currentEntry = entry;
    if (!force && currentEntry.value && isCacheFresh(currentEntry.fetchedAt)) {
      return Promise.resolve(currentEntry.value);
    }
    if (currentEntry.inFlight && (!force || forcedCourseRequests.has(currentEntry.inFlight))) {
      return currentEntry.inFlight;
    }
    const fromPainel = (dashboardCache.value?.diarios || dashboardCache.value?.courses || []).find((item) => String(item.id) === id && item.source === "painel");
    if (fromPainel) {
      const course = {
        id: fromPainel.id,
        name: fromPainel.name,
        moodle: fromPainel.moodle,
        progress: fromPainel.progress ?? void 0,
        external_url: fromPainel.viewurl || fromPainel.details_url,
        moodle_course_id: fromPainel.moodle_course_id,
        moodle_site_url: fromPainel.moodle_site_url,
        source: "painel",
        sections: [],
        summary: "Toque no card do curso para abrir o conte\xFAdo nativo do Moodle Mobile."
      };
      entry.value = course;
      entry.fetchedAt = Date.now();
      return Promise.resolve(course);
    }
    const generation = cacheGeneration;
    const request2 = MM.fetchSuapCourse(id).then((course) => {
      if (generation !== cacheGeneration) {
        throw new MM.ApiError(401, "A sess\xE3o mudou durante o carregamento do curso. Tente novamente.");
      }
      const enriched = enrichCourseFromDashboard(course, id);
      if (courseCache.get(id) === currentEntry && currentEntry.inFlight === request2) {
        currentEntry.value = enriched;
        currentEntry.fetchedAt = Date.now();
      }
      return enriched;
    }).finally(() => {
      if (currentEntry.inFlight === request2) {
        currentEntry.inFlight = null;
      }
    });
    if (force) {
      forcedCourseRequests.add(request2);
    }
    currentEntry.inFlight = request2;
    return request2;
  }
  async function getCoursesList() {
    const dashboard = await getDashboard(false);
    return dashboard && dashboard.courses || [];
  }
  MM.invalidateCache = invalidateCache;
  MM.getDashboard = getDashboard;
  MM.getCourse = getCourse;
  MM.getCoursesList = getCoursesList;
  window.MobileMoodleApi = {
    setApiBaseUrl: MM.setApiBaseUrl,
    getToken: MM.getToken,
    setToken: MM.setToken,
    clearToken: MM.clearToken,
    invalidateCache,
    getCoursesList,
    getDashboard,
    getCourse
  };

  // src/MoodleIFRN/mobilemoodle/core_mobile/app-utils.ts
  function resolveAssetBase() {
    const scripts = document.getElementsByTagName("script");
    for (let i = scripts.length - 1; i >= 0; i -= 1) {
      const src = scripts[i].src || "";
      if (src.indexOf("/mobilemoodle.js") !== -1) {
        return src.replace(/\/mobilemoodle\.js(?:\?.*)?$/i, "/");
      }
    }
    try {
      return new URL("./", window.location.href).href;
    } catch {
      return "/mobilemoodle/";
    }
  }
  function escapeHtml(value) {
    return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function initials(name) {
    const letters = String(name || "U").trim().charAt(0).toUpperCase();
    return letters || "U";
  }
  function cloneTemplate(id) {
    const tpl = document.getElementById(id);
    if (!tpl) {
      return null;
    }
    return tpl.content.cloneNode(true);
  }
  async function fetchText(url) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      controller.abort();
    }, 1e4);
    try {
      const response = await fetch(url, {
        credentials: "omit",
        cache: "no-cache",
        signal: controller.signal
      });
      if (!response.ok) {
        throw new Error("Falha ao carregar interface (" + response.status + ").");
      }
      return response.text();
    } finally {
      window.clearTimeout(timer);
    }
  }
  function resolveIonicAppUrl(routePath) {
    const path = routePath.startsWith("/") ? routePath : `/${routePath}`;
    try {
      const url = new URL(`..${path}`, App.ASSET_BASE || window.location.href);
      url.hash = "";
      url.search = "";
      return url.toString();
    } catch {
      return path;
    }
  }
  function resolveLoginUrl() {
    return resolveIonicAppUrl("/login/marketplace-ifrn");
  }
  function resolvePainelEnrolUrl(courseId, ambienteId = 2) {
    const id = Number(courseId);
    const envId = Number(ambienteId);
    if (Number.isFinite(id) && id > 0 && Number.isFinite(envId) && envId > 0) {
      sessionStorage.setItem(
        "ifrn_painel_pending_enrol",
        JSON.stringify({ courseId: id, ambienteId: envId })
      );
    }
    return resolveIonicAppUrl("/login/painel-enrol");
  }
  function resolveMoodleOpenUrl(courseId, courseName, siteUrl) {
    const id = Number(courseId);
    if (Number.isFinite(id) && id > 0) {
      try {
        console.log("[IFRN-COURSE] courseId recebido do Painel =", id);
        sessionStorage.setItem(
          "ifrn_moodle_pending_open_course",
          JSON.stringify({
            courseId: id,
            courseName: courseName || void 0,
            siteUrl: siteUrl || void 0
          })
        );
        if (siteUrl && /^https:\/\//i.test(siteUrl)) {
          sessionStorage.setItem("ifrn_moodle_last_site_url", new URL(siteUrl).origin);
        }
      } catch {
      }
    }
    return resolveIonicAppUrl("/login/moodle-open-course");
  }
  function openMoodleCourse(courseId, courseName, siteUrl) {
    const id = Number(courseId);
    if (!Number.isFinite(id) || id <= 0) {
      return;
    }
    const bridge = window.parent?.MoodleIfrnBridge;
    if (window.parent && window.parent !== window) {
      if (bridge?.openCourse) {
        bridge.openCourse(id, courseName, siteUrl);
      } else {
        postIfrnHostMessage({ type: "MOODLE_IFRN_OPEN_COURSE", courseId: id, courseName, siteUrl });
      }
      return;
    }
    try {
      console.log("[IFRN-COURSE] courseId recebido do Painel =", id);
      sessionStorage.setItem(
        "ifrn_moodle_pending_open_course",
        JSON.stringify({
          courseId: id,
          courseName: courseName || void 0,
          siteUrl: siteUrl || void 0
        })
      );
      if (siteUrl && /^https:\/\//i.test(siteUrl)) {
        sessionStorage.setItem("ifrn_moodle_last_site_url", new URL(siteUrl).origin);
      }
    } catch {
    }
    window.location.assign(resolveMoodleOpenUrl(id, courseName, siteUrl));
  }
  function openPainelEnrol(courseId, ambienteId = 2) {
    const id = Number(courseId);
    const envId = Number(ambienteId);
    if (Number.isFinite(id) && id > 0 && Number.isFinite(envId) && envId > 0) {
      try {
        sessionStorage.setItem(
          "ifrn_painel_pending_enrol",
          JSON.stringify({ courseId: id, ambienteId: envId })
        );
      } catch {
      }
    }
    const bridge = window.parent?.MoodleIfrnBridge;
    if (window.parent && window.parent !== window && bridge?.openEnrol) {
      bridge.openEnrol(id, envId);
      return;
    }
    if (window.parent && window.parent !== window) {
      postIfrnHostMessage({
        type: "MOODLE_IFRN_OPEN_ENROL",
        courseId: id,
        ambienteId: envId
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

  // src/MoodleIFRN/mobilemoodle/core_mobile/app-status.ts
  var GENERIC_ERROR_TITLE = "Algo deu errado";
  var GENERIC_ERROR_MESSAGE = "N\xE3o foi poss\xEDvel carregar os dados do painel. Tente novamente.";
  var SPLASH_GAUGE_SVG = '<div class="ava-splash__gauge" aria-hidden="true"><svg class="ava-splash__gauge-svg" viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="ava-splash-gauge-grad" gradientUnits="userSpaceOnUse" x1="60" y1="6" x2="60" y2="114"><stop offset="0%" stop-color="#61c924"></stop><stop offset="55%" stop-color="#098e95"></stop><stop offset="100%" stop-color="#0b6064"></stop></linearGradient></defs><circle class="ava-splash__gauge-track" cx="60" cy="60" r="54"></circle><circle class="ava-splash__gauge-arc" cx="60" cy="60" r="54"></circle></svg></div>';
  function buildSplashBrand(logoSrc) {
    return '<div class="ava-splash__brand">' + SPLASH_GAUGE_SVG + '<img class="ava-splash__logo" src="' + logoSrc + '" alt="Painel AVA"></div>';
  }
  function showLoading(message) {
    const logoSrc = (App.ASSET_BASE || "") + "static/theme/ifrn/img/splash-logo.png";
    if (!App.content) {
      return;
    }
    App.content.innerHTML = '<div class="ava-splash page-loading" role="status" aria-live="polite">' + buildSplashBrand(logoSrc) + '<p class="ava-splash__text">' + App.escapeHtml(message || "Carregando...") + "</p></div>";
  }
  function bindRetry(button) {
    if (!button) {
      return;
    }
    button.addEventListener("click", () => {
      App.loadRoute?.(true);
    });
  }
  function showErrorFallback(message, canRetry, title = "N\xE3o foi poss\xEDvel abrir o painel") {
    if (!App.content) {
      return;
    }
    App.content.innerHTML = '<div class="page-error"><h3>' + App.escapeHtml(title) + "</h3><p>" + App.escapeHtml(message) + "</p>" + (canRetry ? '<ion-button id="retry-load" color="primary">Tentar novamente</ion-button>' : "") + "</div>";
    bindRetry(document.getElementById("retry-load"));
  }
  function showNotFound() {
    if (App.title) {
      App.title.textContent = "N\xE3o encontrada";
    }
    if (App.subtitle) {
      App.subtitle.textContent = "Painel AVA";
      App.subtitle.hidden = false;
    }
    const page = App.cloneTemplate?.("tpl-not-found");
    if (!page || !App.content) {
      showErrorFallback("O endere\xE7o que voc\xEA tentou abrir n\xE3o existe ou foi removido.", false, "N\xE3o encontrada");
      return;
    }
    App.content.innerHTML = "";
    App.content.appendChild(page);
  }
  function showStatusError(error) {
    const isApiError2 = error instanceof MM.ApiError;
    const status = isApiError2 ? error.status : 0;
    const message = isApiError2 ? MM.messageForStatus(status) : GENERIC_ERROR_MESSAGE;
    const errorTitle = isApiError2 ? MM.titleForStatus(status) : GENERIC_ERROR_TITLE;
    const canRetry = isApiError2 && MM.isRetryable(status);
    if (status === 404) {
      showNotFound();
      return;
    }
    const page = App.cloneTemplate?.("tpl-error-page");
    if (!page || !App.content) {
      showErrorFallback(message, canRetry, errorTitle);
      return;
    }
    if (App.title) {
      App.title.textContent = errorTitle;
    }
    if (App.subtitle) {
      App.subtitle.textContent = "Painel AVA";
      App.subtitle.hidden = false;
    }
    App.content.innerHTML = "";
    App.content.appendChild(page);
    const codeEl = document.getElementById("status-code");
    const titleEl = document.getElementById("status-title");
    const messageEl = document.getElementById("status-message");
    const actionsEl = document.getElementById("status-actions");
    if (codeEl) {
      codeEl.textContent = status > 0 ? String(status) : "!";
    }
    if (titleEl) {
      titleEl.textContent = errorTitle;
    }
    if (messageEl) {
      messageEl.textContent = message;
    }
    if (actionsEl) {
      actionsEl.innerHTML = "";
      if (canRetry) {
        const retry = document.createElement("ion-button");
        retry.id = "retry-load";
        retry.setAttribute("color", "primary");
        retry.textContent = "Tentar novamente";
        actionsEl.appendChild(retry);
        bindRetry(retry);
      }
      if (status === 401 || status === 403) {
        const login = document.createElement("ion-button");
        login.setAttribute("color", "primary");
        login.textContent = "Ir para o login";
        login.addEventListener("click", () => {
          if (typeof App.logout === "function") {
            App.logout();
          } else {
            window.location.replace("/login/marketplace-ifrn");
          }
        });
        actionsEl.appendChild(login);
      } else {
        const home = document.createElement("ion-button");
        home.setAttribute("fill", "clear");
        home.setAttribute("color", "primary");
        home.setAttribute("href", "#/painel");
        home.textContent = "Voltar ao painel";
        actionsEl.appendChild(home);
      }
    }
  }
  App.showLoading = showLoading;
  App.showNotFound = showNotFound;
  App.showStatusError = showStatusError;

  // src/MoodleIFRN/mobilemoodle/core_mobile/course-favourites.ts
  var PREFIX = "ifrn_course_favourites_v1:";
  function currentOwner() {
    return (sessionStorage.getItem("ifrn_username") || "").trim().toLowerCase();
  }
  function favouriteCourseKey(course) {
    const id = Number(course.moodle_course_id ?? (course.source === "painel" ? course.id : NaN));
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    for (const candidate of [course.moodle_site_url, course.viewurl, course.details_url]) {
      if (!candidate) continue;
      try {
        const url = new URL(candidate);
        if (url.protocol !== "https:" && url.protocol !== "http:") continue;
        const sitePath = url.pathname.split("/course/")[0].replace(/\/+$/, "");
        return JSON.stringify([url.origin + sitePath, id]);
      } catch {
      }
    }
    if (course.ambiente?.id != null) {
      return JSON.stringify(["painel-ambiente:" + course.ambiente.id, id]);
    }
    return null;
  }
  function createCourseFavourites() {
    const owner = currentOwner();
    const storageKey = PREFIX + encodeURIComponent(owner);
    let values = /* @__PURE__ */ Object.create(null);
    if (owner) {
      try {
        const parsed = JSON.parse(localStorage.getItem(storageKey) || "{}");
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          for (const [key, value] of Object.entries(parsed)) {
            if (typeof value === "boolean") values[key] = value;
          }
        }
      } catch {
      }
    }
    const canEdit = (course) => !!owner && currentOwner() === owner && favouriteCourseKey(course) !== null;
    const isFavourite = (course) => {
      if (!owner || currentOwner() !== owner) return false;
      const key = favouriteCourseKey(course);
      if (key && typeof values[key] === "boolean") return values[key];
      return course.isfavourite === true || course.favourite === true;
    };
    const toggle = (course) => {
      const key = favouriteCourseKey(course);
      if (!key || !canEdit(course)) throw new Error("N\xE3o foi poss\xEDvel identificar a conta ou o ambiente deste curso.");
      const next = !isFavourite(course);
      const updated = { ...values, [key]: next };
      localStorage.setItem(storageKey, JSON.stringify(updated));
      values = updated;
      return next;
    };
    return { canEdit, isFavourite, toggle };
  }

  // src/MoodleIFRN/mobilemoodle/core_mobile/course-target.ts
  function resolveCourseSite(course) {
    const environment = [course.environment, course.moodle, course.ambiente?.titulo].filter(Boolean).join(" ");
    const expected = /presencial/i.test(environment) ? "https://presencial.ava.ifrn.edu.br" : /acad[eê]mico/i.test(environment) ? "https://academico.ava.ifrn.edu.br" : void 0;
    const raw = course.moodle_site_url || course.viewurl || course.details_url;
    if (raw) {
      try {
        const url = new URL(raw);
        if (url.protocol !== "https:" || url.username || url.password || !url.hostname.endsWith(".ava.ifrn.edu.br")) {
          return void 0;
        }
        if (expected && url.origin !== expected) {
          return void 0;
        }
        return url.origin;
      } catch {
        return void 0;
      }
    }
    return expected;
  }

  // src/MoodleIFRN/mobilemoodle/core_mobile/app-views.ts
  /*!
   * app-views.ts
   * ----------------------------------------------------------------------------
   * Monta o HTML das telas principais a partir dos <template>:
   *
   *   renderPainel(dashboard) → abas Diários / Autoinscrição + cards
   *   renderCurso(course, dashboard) → cabeçalho + seções expansíveis + atividades
   *
   * Também atualiza header (título/subtítulo) e dados do usuário na sidebar.
   */
  var favourites;
  var currentLists;
  var ACTIVITY_ICONS = {
    assign: "create-outline",
    forum: "chatbubbles-outline",
    quiz: "help-circle-outline",
    resource: "document-text-outline",
    url: "link-outline",
    page: "document-outline",
    folder: "folder-outline",
    book: "book-outline",
    label: "pricetag-outline",
    lesson: "school-outline",
    scorm: "cube-outline",
    h5pactivity: "game-controller-outline",
    workshop: "people-outline",
    choice: "list-outline",
    feedback: "chatbox-ellipses-outline",
    glossary: "library-outline",
    wiki: "globe-outline",
    data: "server-outline",
    chat: "chatbubble-outline",
    bigbluebuttonbn: "videocam-outline",
    attendance: "checkmark-done-outline"
  };
  var TAB_META = {
    diarios: {
      title: "Meus Di\xE1rios",
      empty: "\xC9 poss\xEDvel que a Secretaria Acad\xEAmica ainda n\xE3o tenha lhe inserido em di\xE1rio algum; neste caso, aguarde."
    },
    coordenacoes: {
      title: "Salas de Coordena\xE7\xE3o",
      empty: "N\xE3o h\xE1 salas de coordena\xE7\xE3o dispon\xEDveis para este usu\xE1rio."
    },
    autoinscricoes: {
      title: "Cursos com Autoinscri\xE7\xE3o",
      empty: "N\xE3o h\xE1 cursos com autoinscri\xE7\xE3o dispon\xEDveis no momento. Ajuste os filtros ou volte mais tarde."
    }
  };
  function setUser(dashboard) {
    const nome = dashboard.nome || "Estudante";
    const letter = App.initials(nome);
    const foto = dashboard.foto_url || dashboard.foto || dashboard.avatar_url || "";
    App.sidebarUserName = nome;
    if (App.toolbarAvatar) {
      App.toolbarAvatar.textContent = letter;
      App.toolbarAvatar.setAttribute("aria-label", "Abrir perfil de " + nome);
    }
    const nameEl = document.getElementById("sidebar-user-name");
    if (nameEl) {
      nameEl.textContent = nome;
    }
    if (App.menuUserInfo && App.menuUserInfo !== nameEl) {
      App.menuUserInfo.textContent = nome;
    }
    const profileBtn = document.getElementById("btn-toggle-profile");
    if (profileBtn) {
      let avatar = document.getElementById("menu-user-avatar");
      if (foto) {
        if (!avatar || avatar.tagName !== "IMG") {
          const img = document.createElement("img");
          img.id = "menu-user-avatar";
          img.className = "profile-image";
          img.alt = "Imagem de perfil";
          if (avatar) {
            avatar.replaceWith(img);
          } else {
            profileBtn.insertBefore(img, profileBtn.firstChild);
          }
          avatar = img;
        }
        avatar.src = foto;
      } else {
        if (!avatar || avatar.tagName === "IMG") {
          const div = document.createElement("div");
          div.id = "menu-user-avatar";
          div.className = "profile-image profile-image--initials";
          div.setAttribute("aria-hidden", "true");
          if (avatar) {
            avatar.replaceWith(div);
          } else {
            profileBtn.insertBefore(div, profileBtn.firstChild);
          }
          avatar = div;
        }
        avatar.className = "profile-image profile-image--initials";
        avatar.textContent = letter;
      }
    }
    if (typeof App.applyUserFilter === "function") {
      App.applyUserFilter(dashboard);
    }
  }
  function getPainelLists(dashboard) {
    const diarios = dashboard.diarios || dashboard.courses || [];
    const coordenacoes = dashboard.coordenacoes || [];
    const autoinscricoes = dashboard.autoinscricoes || dashboard.self_enrolments || [];
    return {
      diarios: Array.isArray(diarios) ? diarios : [],
      coordenacoes: Array.isArray(coordenacoes) ? coordenacoes : [],
      autoinscricoes: Array.isArray(autoinscricoes) ? autoinscricoes : []
    };
  }
  function nonBlankName(value) {
    return typeof value === "string" ? value.trim() : "";
  }
  function itemName(item) {
    const name = nonBlankName(item.name) || nonBlankName(item.fullname);
    return name || (item.id ? "Curso " + item.id : "Curso");
  }
  function itemEnv(item) {
    return item.moodle || item.environment || item.ambiente && item.ambiente.titulo || "AVA Acad\xEAmico";
  }
  function buildCourseCard(course) {
    const fragment = App.cloneTemplate("tpl-painel-card");
    if (!fragment) {
      return document.createTextNode("");
    }
    const link = fragment.querySelector(".painel-card-link");
    const cardTitle = fragment.querySelector(".painel-card-title");
    const shortname = fragment.querySelector(".painel-card-header-shortname");
    const env = fragment.querySelector(".painel-card-header-env");
    const favBtn = fragment.querySelector(".painel-card-details-info-favourite");
    if (link) {
      wireCourseCardOpen(link, course);
    }
    if (cardTitle) {
      cardTitle.textContent = itemName(course);
    }
    if (shortname) {
      shortname.textContent = course.shortname || itemName(course);
    }
    if (env) {
      env.textContent = itemEnv(course);
    }
    if (favBtn) bindFavourite(favBtn, course);
    return fragment;
  }
  function bindFavourite(button, course) {
    const key = favouriteCourseKey(course);
    const update = (target, active) => {
      target.classList.toggle("painel-card-details-info-favourite", !active);
      target.classList.toggle("painel-card-details-info-unfavourite", active);
      target.setAttribute("aria-pressed", String(active));
      target.setAttribute(
        "aria-label",
        (active ? "Remover dos favoritos: " : "Adicionar aos favoritos: ") + itemName(course)
      );
      target.querySelector("ion-icon")?.setAttribute("name", active ? "star" : "star-outline");
    };
    button.dataset.favouriteKey = key || "";
    button.disabled = !favourites.canEdit(course);
    button.title = button.disabled ? "Conta ou ambiente do curso n\xE3o identificado" : "Favorito salvo neste aparelho";
    update(button, favourites.isFavourite(course));
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      try {
        const active = favourites.toggle(course);
        if (App.activeFilter?.situacao === "favourites") {
          const host = document.getElementById("painel-cards");
          if (host) renderTabCards(host, App.activePainelTab || "diarios", currentLists);
        } else {
          document.querySelectorAll("[data-favourite-key]").forEach((target) => {
            if (target.dataset.favouriteKey === key) update(target, active);
          });
        }
      } catch {
        window.alert("N\xE3o foi poss\xEDvel salvar o favorito neste aparelho. Tente novamente.");
      }
    });
  }
  function siteUrlFromCourse(course) {
    return resolveCourseSite(course);
  }
  function wireCourseCardOpen(link, course) {
    const moodleCourseId = course.moodle_course_id ?? (course.source === "painel" ? Number(course.id) : NaN);
    const moodleSiteUrl = siteUrlFromCourse(course);
    link.href = "#";
    link.setAttribute("role", "button");
    link.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!moodleSiteUrl) {
        window.alert("N\xE3o foi poss\xEDvel confirmar o ambiente deste curso. Atualize o Painel e tente novamente.");
        return;
      }
      console.log("[IFRN-COURSE] card-click");
      if (!Number.isFinite(moodleCourseId) || moodleCourseId <= 0) {
        console.warn(
          "[IFRN-COURSE] card sem moodle_course_id \u2014 n\xE3o abre detalhe SPA",
          { id: course.id, source: course.source }
        );
        return;
      }
      if (typeof App.openMoodleCourse === "function") {
        App.openMoodleCourse(
          moodleCourseId,
          course.name || course.fullname,
          moodleSiteUrl
        );
        return;
      }
      if (typeof App.resolveMoodleOpenUrl !== "function") {
        console.warn("[IFRN-COURSE] resolveMoodleOpenUrl ausente no bundle");
        return;
      }
      console.log("[IFRN-COURSE] courseId recebido do Painel =", moodleCourseId);
      console.log("[IFRN-COURSE] leaving-mobilemoodle");
      window.location.assign(
        App.resolveMoodleOpenUrl(
          moodleCourseId,
          course.name || course.fullname,
          moodleSiteUrl
        )
      );
    });
  }
  function buildAutoinscricaoCard(course) {
    const fragment = App.cloneTemplate("tpl-painel-card-autoinscricao");
    if (!fragment) {
      return document.createTextNode("");
    }
    const enrolled = Boolean(course.is_enrolled || course.enrolled);
    const link = fragment.querySelector(".painel-card-link");
    const cardTitle = fragment.querySelector(".painel-card-title");
    const shortname = fragment.querySelector(".painel-card-header-shortname");
    const env = fragment.querySelector(".painel-card-header-env");
    const enrolledBadge = fragment.querySelector(".painel-card-info-enrolled");
    const btnEnroll = fragment.querySelector(".btn-enroll");
    const btnAccess = fragment.querySelector(".btn-access");
    const btnUnenroll = fragment.querySelector(".btn-unenroll");
    const favouriteButton = fragment.querySelector("[data-course-favourite]");
    if (favouriteButton) bindFavourite(favouriteButton, course);
    if (link) {
      wireCourseCardOpen(link, course);
    }
    if (cardTitle) {
      cardTitle.textContent = itemName(course);
    }
    if (shortname) {
      shortname.textContent = course.shortname || itemName(course);
    }
    if (env) {
      env.textContent = itemEnv(course);
    }
    if (enrolledBadge) {
      enrolledBadge.hidden = !enrolled;
    }
    if (btnEnroll) {
      btnEnroll.hidden = enrolled;
      btnEnroll.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const courseId = course.moodle_course_id ?? (course.source === "painel" ? Number(course.id) : NaN);
        const ambienteId = Number(course.ambiente?.id || 2);
        if (!Number.isFinite(courseId) || courseId <= 0 || typeof App.resolvePainelEnrolUrl !== "function") {
          window.alert("N\xE3o foi poss\xEDvel identificar este curso para autoinscri\xE7\xE3o.");
          return;
        }
        if (typeof App.openPainelEnrol === "function") {
          App.openPainelEnrol(courseId, ambienteId);
          return;
        }
        window.location.assign(App.resolvePainelEnrolUrl(courseId, ambienteId));
      });
    }
    if (btnAccess) {
      btnAccess.hidden = !enrolled;
      btnAccess.removeAttribute("href");
      btnAccess.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        console.log("[IFRN-COURSE] card-click");
        const moodleCourseId = course.moodle_course_id ?? (course.source === "painel" ? Number(course.id) : NaN);
        const moodleSiteUrl = siteUrlFromCourse(course);
        if (!moodleSiteUrl) {
          window.alert("N\xE3o foi poss\xEDvel confirmar o ambiente deste curso. Atualize o Painel e tente novamente.");
          return;
        }
        if (!Number.isFinite(moodleCourseId) || moodleCourseId <= 0) {
          return;
        }
        if (typeof App.openMoodleCourse === "function") {
          App.openMoodleCourse(
            moodleCourseId,
            course.name || course.fullname,
            moodleSiteUrl
          );
          return;
        }
        if (typeof App.resolveMoodleOpenUrl !== "function") {
          return;
        }
        console.log("[IFRN-COURSE] leaving-mobilemoodle");
        window.location.assign(
          App.resolveMoodleOpenUrl(
            moodleCourseId,
            course.name || course.fullname,
            moodleSiteUrl
          )
        );
      });
    }
    if (btnUnenroll) {
      btnUnenroll.hidden = !enrolled;
      btnUnenroll.addEventListener("click", () => {
        window.alert(
          "O cancelamento de inscri\xE7\xE3o ser\xE1 liberado com a API de autoinscri\xE7\xE3o."
        );
      });
    }
    return fragment;
  }
  function renderEmpty(host, tabKey) {
    const empty = App.cloneTemplate("tpl-empty-cursos");
    if (!empty) {
      return;
    }
    const hint = empty.querySelector(".no-data__hint");
    const meta = TAB_META[tabKey] || TAB_META.diarios;
    if (hint) {
      hint.textContent = App.activeFilter?.situacao === "favourites" ? "Nenhum favorito nesta aba. Marque a estrela de um curso para encontr\xE1-lo aqui." : meta.empty;
    }
    host.appendChild(empty);
  }
  function renderTabCards(host, tabKey, lists) {
    const allItems = tabKey === "autoinscricoes" ? lists.autoinscricoes : tabKey === "coordenacoes" ? lists.coordenacoes : lists.diarios;
    const items = App.activeFilter?.situacao === "favourites" ? allItems.filter((course) => favourites.isFavourite(course)) : allItems;
    host.innerHTML = "";
    host.setAttribute("data-active-tab", tabKey);
    if (!items.length) {
      renderEmpty(host, tabKey);
      return;
    }
    const batch = document.createDocumentFragment();
    items.forEach((item) => {
      if (tabKey === "autoinscricoes") {
        batch.appendChild(buildAutoinscricaoCard(item));
      } else {
        batch.appendChild(buildCourseCard(item));
      }
    });
    host.appendChild(batch);
  }
  function updateIntro(tabKey) {
    const titleEl = document.getElementById("painel-intro-title");
    const staleIntro = document.getElementById("painel-intro-text");
    const meta = TAB_META[tabKey] || TAB_META.diarios;
    staleIntro?.remove();
    if (titleEl) {
      titleEl.textContent = meta.title;
    }
  }
  function setActiveTab(tabKey, lists) {
    const tabs = document.querySelectorAll("#painel-tabs .ava-tab");
    const cardsHost = document.getElementById("painel-cards");
    tabs.forEach((tab) => {
      const active = tab.getAttribute("data-tab") === tabKey;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
    });
    updateIntro(tabKey);
    if (cardsHost) {
      renderTabCards(cardsHost, tabKey, lists);
    }
    App.activePainelTab = tabKey;
  }
  function bindTabs(lists) {
    const tabsHost = document.getElementById("painel-tabs");
    if (!tabsHost || tabsHost.dataset.bound === "1") {
      return;
    }
    tabsHost.dataset.bound = "1";
    tabsHost.addEventListener("click", (event) => {
      const target = event.target;
      const tab = target?.closest(".ava-tab");
      if (!tab || tab.disabled) {
        return;
      }
      const key = tab.getAttribute("data-tab");
      if (!key || key === App.activePainelTab) {
        return;
      }
      setActiveTab(key, lists);
    });
  }
  function renderPainel(dashboard) {
    if (App.title) {
      App.title.textContent = "Painel AVA";
    }
    if (App.subtitle) {
      App.subtitle.textContent = "Ambiente Virtual de Aprendizagem";
      App.subtitle.hidden = false;
    }
    setUser(dashboard);
    const lists = getPainelLists(dashboard);
    currentLists = lists;
    favourites = createCourseFavourites();
    App.onFilterChange = () => {
      const host = document.getElementById("painel-cards");
      if (host) renderTabCards(host, App.activePainelTab || "diarios", lists);
    };
    const page = App.cloneTemplate("tpl-painel");
    const initialTab = App.activePainelTab === "autoinscricoes" || App.activePainelTab === "coordenacoes" ? App.activePainelTab : "diarios";
    App.dashboardPapel = dashboard.papel || dashboard.role || "estudante";
    if (!page || !App.content) {
      return;
    }
    App.content.innerHTML = "";
    App.content.appendChild(page);
    App.updateFilterChip?.();
    bindTabs(lists);
    setActiveTab(initialTab, lists);
    const refresher = document.getElementById("painel-refresher");
    if (refresher) {
      refresher.addEventListener("ionRefresh", (event) => {
        App.loadRoute?.(true).finally(() => {
          const target = event.target;
          target.complete?.();
        });
      });
    }
  }
  function activityIcon(modname) {
    const key = String(modname || "").toLowerCase();
    return ACTIVITY_ICONS[key] || "document-text-outline";
  }
  function activityLabel(modname) {
    const key = String(modname || "").toLowerCase();
    if (!key) {
      return "Atividade";
    }
    const map = {
      assign: "Tarefa",
      forum: "F\xF3rum",
      quiz: "Question\xE1rio",
      resource: "Arquivo",
      url: "URL",
      page: "P\xE1gina",
      folder: "Pasta",
      book: "Livro",
      label: "R\xF3tulo",
      lesson: "Li\xE7\xE3o",
      scorm: "SCORM",
      h5pactivity: "H5P",
      workshop: "Workshop",
      choice: "Escolha",
      feedback: "Pesquisa",
      glossary: "Gloss\xE1rio",
      wiki: "Wiki",
      data: "Banco de dados",
      chat: "Chat",
      bigbluebuttonbn: "BigBlueButton",
      attendance: "Frequ\xEAncia"
    };
    return map[key] || key;
  }
  function buildActivity(activity) {
    const fragment = App.cloneTemplate("tpl-curso-activity");
    if (!fragment) {
      return document.createTextNode("");
    }
    const item = fragment.querySelector(".activity-item");
    const icon = fragment.querySelector(".activity-item__icon ion-icon");
    const name = fragment.querySelector(".activity-item__name");
    const mod = fragment.querySelector(".activity-item__mod");
    const status = fragment.querySelector(".activity-item__status");
    const chevron = fragment.querySelector(".activity-item__chevron");
    const modname = activity.modname || activity.module || activity.type || "";
    const url = typeof activity.url === "string" ? activity.url.trim() : "";
    if (icon) {
      icon.setAttribute("name", activityIcon(modname));
    }
    if (name) {
      name.textContent = activity.name || activity.title || "Atividade";
    }
    if (mod) {
      mod.textContent = activityLabel(modname);
    }
    if (status && typeof activity.completion === "boolean") {
      status.hidden = false;
      status.textContent = activity.completion ? "Conclu\xEDda" : "Pendente";
      status.classList.toggle("activity-item__status--pending", !activity.completion);
    }
    if (item) {
      if (url) {
        item.href = url;
        item.target = "_blank";
        item.rel = "noopener noreferrer";
        item.classList.add("activity-item--link");
        item.setAttribute(
          "aria-label",
          (activity.name || activity.title || "Atividade") + " (abrir)"
        );
        if (chevron) {
          chevron.hidden = false;
        }
      } else {
        item.removeAttribute("href");
        item.setAttribute("role", "listitem");
        item.classList.add("activity-item--static");
        item.addEventListener("click", (event) => {
          event.preventDefault();
        });
      }
    }
    return fragment;
  }
  function bindSectionToggle(article) {
    if (!article) {
      return;
    }
    const header = article.querySelector(".topic-card__header");
    if (!header) {
      return;
    }
    header.addEventListener("click", () => {
      const open = article.classList.toggle("is-open");
      header.setAttribute("aria-expanded", open ? "true" : "false");
    });
  }
  function renderCurso(course, dashboard) {
    const courseTitle = nonBlankName(course.name) || "Curso";
    if (App.title) {
      App.title.textContent = courseTitle;
    }
    if (App.subtitle) {
      App.subtitle.textContent = "Painel AVA";
      App.subtitle.hidden = false;
    }
    setUser(dashboard);
    const progress = Math.max(0, Math.min(100, Number(course.progress || 0)));
    const page = App.cloneTemplate("tpl-curso");
    if (!page || !App.content) {
      return;
    }
    App.content.innerHTML = "";
    App.content.appendChild(page);
    const breadcrumb = document.getElementById("curso-breadcrumb-name");
    const title = document.getElementById("curso-title");
    const teacher = document.getElementById("curso-teacher");
    const workload = document.getElementById("curso-workload");
    const progressText = document.getElementById("curso-progress-text");
    const progressLabel = document.getElementById("curso-progress-label");
    if (breadcrumb) {
      breadcrumb.textContent = courseTitle;
    }
    if (title) {
      title.textContent = courseTitle;
    }
    if (teacher) {
      teacher.textContent = course.teacher || "\u2014";
    }
    if (workload) {
      workload.textContent = course.workload || "\u2014";
    }
    if (progressText) {
      progressText.textContent = progress + "%";
    }
    if (progressLabel) {
      progressLabel.textContent = progress + "% conclu\xEDdo";
    }
    const envTag = document.getElementById("curso-env-tag");
    if (envTag && course.moodle) {
      envTag.textContent = course.moodle;
    }
    const courseId = course.id != null ? String(course.id) : "";
    const dashboardCourse = (dashboard.courses || dashboard.diarios || []).find(
      (item) => String(item.id) === courseId
    );
    const externalUrl = course.external_url || dashboardCourse?.viewurl || dashboardCourse?.details_url || "https://suap.ifrn.edu.br/edu/meus_diarios/";
    const openExternal = document.getElementById("curso-open-external");
    if (openExternal && externalUrl) {
      openExternal.hidden = false;
      openExternal.setAttribute("href", externalUrl);
      openExternal.setAttribute("target", "_blank");
      openExternal.setAttribute("rel", "noopener noreferrer");
    }
    const summary = course.summary || course.description || "";
    const summaryBlock = document.getElementById("curso-summary-block");
    const summaryEl = document.getElementById("curso-summary");
    if (summary && summaryBlock && summaryEl) {
      summaryEl.textContent = String(summary).replace(/<[^>]+>/g, " ").trim();
      summaryBlock.hidden = !summaryEl.textContent;
    }
    const progressBar = document.getElementById("curso-progress-bar");
    if (progressBar) {
      progressBar.value = progress / 100;
    }
    const sectionsHost = document.getElementById("curso-sections");
    const sections = course.sections || [];
    if (!sectionsHost) {
      return;
    }
    if (!sections.length) {
      sectionsHost.innerHTML = '<div class="empty-state"><p>Nenhuma se\xE7\xE3o dispon\xEDvel.</p></div>';
      return;
    }
    const batch = document.createDocumentFragment();
    sections.forEach((section, index) => {
      const item = App.cloneTemplate("tpl-curso-section");
      if (!item) {
        return;
      }
      const activities = section.activities || section.modules || section.cms || [];
      const countEl = item.querySelector(".topic-card__count");
      const list = item.querySelector(".activity-list");
      const article = item.querySelector(".topic-card");
      const topicIndex = item.querySelector(".topic-index");
      const topicName = item.querySelector(".topic-name");
      const header = item.querySelector(".topic-card__header");
      if (topicIndex) {
        topicIndex.textContent = String(index + 1);
      }
      if (topicName) {
        topicName.textContent = nonBlankName(section.name) || "T\xF3pico " + (index + 1);
      }
      const count = activities.length;
      if (countEl) {
        countEl.textContent = count === 1 ? "1 atividade" : count > 0 ? count + " atividades" : "T\xF3pico da sala virtual";
      }
      if (list) {
        if (!count) {
          const empty = document.createElement("p");
          empty.className = "activity-empty";
          empty.textContent = "Nenhuma atividade nesta se\xE7\xE3o.";
          list.appendChild(empty);
        } else {
          activities.forEach((activity) => {
            list.appendChild(buildActivity(activity));
          });
        }
      }
      if (index === 0 && article && header) {
        article.classList.add("is-open");
        header.setAttribute("aria-expanded", "true");
      }
      bindSectionToggle(article);
      batch.appendChild(item);
    });
    sectionsHost.appendChild(batch);
  }
  App.setUser = setUser;
  App.renderPainel = renderPainel;
  App.renderCurso = renderCurso;

  // src/MoodleIFRN/mobilemoodle/core_mobile/suap-timing.ts
  function reportSuapDuration(stage, durationMs) {
    if (true) {
      return;
    }
    console.info(`[IFRN-SUAP-TIMING] ${JSON.stringify({ stage, durationMs: Math.round(durationMs) })}`);
  }

  // src/MoodleIFRN/mobilemoodle/core_mobile/app-router.ts
  /*!
   * app-router.ts
   * ----------------------------------------------------------------------------
   * Roteamento por hash (SPA leve, sem Angular Router).
   *
   * Rotas:
   *   #/painel          → lista de diários / autoinscrição
   *   #/curso/123       → detalhe do curso
   *   qualquer outra    → not found
   *
   * loadRoute():
   *   1. Garante templates HTML carregados
   *   2. Verifica a sessão do Painel AVA
   *   3. Mostra splash → busca API → renderPainel / renderCurso
   *
   * routeSeq evita race: se o usuário mudar o hash no meio do await,
   * a resposta antiga é ignorada.
   */
  var templatesReady = null;
  var routeSeq = 0;
  function parseRoute() {
    const hash = window.location.hash.replace(/^#/, "") || "/painel";
    const courseMatch = hash.match(/^\/curso\/(\d{1,10})$/);
    if (courseMatch) {
      return {
        name: "curso",
        courseId: Number(courseMatch[1])
      };
    }
    if (hash === "/painel" || hash === "/" || hash === "") {
      return { name: "painel" };
    }
    return { name: "notfound" };
  }
  async function loadTemplates() {
    if (templatesReady) {
      return templatesReady;
    }
    if (document.getElementById("tpl-painel") && document.getElementById("tpl-curso") && document.getElementById("tpl-error-page")) {
      templatesReady = Promise.resolve();
      return templatesReady;
    }
    const assetBase = App.ASSET_BASE || "";
    const base = assetBase.indexOf("static/theme/ifrn/") !== -1 ? assetBase.replace(/static\/theme\/ifrn\/$/, "") : assetBase;
    templatesReady = Promise.all([
      App.fetchText(base + "pages/painel.html"),
      App.fetchText(base + "pages/curso.html"),
      App.fetchText(base + "pages/erros.html")
    ]).then((parts) => {
      if (App.templatesRoot) {
        App.templatesRoot.innerHTML = parts.join("\n");
      }
    }).catch((error) => {
      templatesReady = null;
      throw error;
    });
    return templatesReady;
  }
  async function loadDashboard(force, seq) {
    if (!force && App.dashboardCache) {
      return App.dashboardCache;
    }
    const dashboard = await window.MobileMoodleApi.getDashboard(force);
    if (seq === routeSeq) {
      App.dashboardCache = dashboard;
    }
    return dashboard;
  }
  function safeRouteErrorSummary(error) {
    const safeNames = /* @__PURE__ */ new Set(["ApiError", "Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError", "AbortError"]);
    const name = error instanceof Error && safeNames.has(error.name) ? error.name : "UnknownError";
    const statusValue = error && typeof error === "object" ? error.status : void 0;
    const status = typeof statusValue === "number" && Number.isInteger(statusValue) && statusValue >= 0 && statusValue <= 599 ? statusValue : void 0;
    return status === void 0 ? { name } : { name, status };
  }
  async function loadRoute(force) {
    const routeStartedAt = performance.now();
    const seq = ++routeSeq;
    const route = parseRoute();
    App.showLoading?.(route.name === "curso" ? "Preparando o curso\u2026" : "Preparando o Painel AVA\u2026");
    try {
      await loadTemplates();
      if (route.name === "painel") {
        reportSuapDuration("panel-templates-ready", performance.now() - routeStartedAt);
      }
      if (seq !== routeSeq) {
        return;
      }
      if (route.name === "notfound") {
        App.showNotFound?.();
        return;
      }
      const hasPainelSession2 = typeof MM.hasPainelSession === "function" && MM.hasPainelSession();
      if (!hasPainelSession2 || hasOAuthProfileMode() && !readOAuthProfile()) {
        console.warn(
          "[IFRN-ROUTER] Sess\xE3o do Painel AVA n\xE3o encontrada."
        );
        App.showStatusError?.(new MM.ApiError(401));
        return;
      }
      console.debug(
        "[IFRN-ROUTER] Sess\xE3o do Painel AVA v\xE1lida.",
        { route: route.name }
      );
      if (route.name === "curso") {
        App.showLoading?.("Localizando a disciplina\u2026");
        const dashboard2 = await loadDashboard(force, seq);
        if (seq !== routeSeq) {
          return;
        }
        App.showLoading?.("Abrindo o conte\xFAdo do curso\u2026");
        const course = await window.MobileMoodleApi.getCourse(route.courseId, force);
        if (seq !== routeSeq) {
          return;
        }
        App.renderCurso?.(course, dashboard2);
        return;
      }
      if (force) {
        App.dashboardCache = null;
        window.MobileMoodleApi.invalidateCache();
      }
      const dashboardStartedAt = performance.now();
      App.showLoading?.("Carregando seus cursos do Painel AVA\u2026");
      const dashboard = await loadDashboard(force, seq);
      reportSuapDuration("panel-dashboard-ready", performance.now() - dashboardStartedAt);
      if (seq !== routeSeq) {
        return;
      }
      App.renderPainel?.(dashboard);
      requestAnimationFrame(() => {
        reportSuapDuration("panel-render-to-frame", performance.now() - routeStartedAt);
      });
    } catch (error) {
      if (seq !== routeSeq) {
        return;
      }
      console.error("[IFRN-ROUTER] Erro ao carregar rota.", safeRouteErrorSummary(error));
      App.showStatusError?.(error);
    }
  }
  App.parseRoute = parseRoute;
  App.loadRoute = loadRoute;

  // src/MoodleIFRN/mobilemoodle/core_mobile/app-accessibility.ts
  var STORAGE_KEY = "ifrn_a11y_prefs";
  var BOOL_KEYS = [
    "dyslexia_friendly",
    "highlight_links",
    "stop_animations",
    "hidden_illustrative_image",
    "high_line_height"
  ];
  var ZOOM_OPTIONS = [100, 120, 130, 150, 160];
  var COLOR_MODE_OPTIONS = ["default", "high_contrast", "low_contrast", "colorblind", "grayscale"];
  var COLOR_MODE_LABELS = {
    default: "Padr\xE3o",
    high_contrast: "Alto contraste",
    low_contrast: "Contraste reduzido",
    colorblind: "Amig\xE1vel a dalt\xF4nicos",
    grayscale: "Escala de cinza"
  };
  var state = {
    dyslexia_friendly: false,
    remove_justify: false,
    highlight_links: false,
    stop_animations: false,
    hidden_illustrative_image: false,
    high_line_height: false,
    zoom_level: 100,
    color_mode: "default"
  };
  function getEl(id) {
    return document.getElementById(id);
  }
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return;
      }
      const saved = JSON.parse(raw);
      BOOL_KEYS.forEach((key) => {
        if (typeof saved[key] === "boolean") {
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
    }
  }
  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
    }
  }
  function applyToBody() {
    const body = document.body;
    BOOL_KEYS.forEach((key) => {
      body.classList.toggle(key, !!state[key]);
    });
    body.classList.remove("remove_justify");
    COLOR_MODE_OPTIONS.forEach((mode) => {
      body.classList.remove("color_mode_" + mode);
    });
    if (state.color_mode && state.color_mode !== "default") {
      body.classList.add("color_mode_" + state.color_mode);
    } else {
      body.classList.add("color_mode_default");
    }
    if (state.zoom_level && state.zoom_level !== 100) {
      body.setAttribute("data-zoom", String(state.zoom_level));
    } else {
      body.removeAttribute("data-zoom");
    }
  }
  function setBool(key, value) {
    if (BOOL_KEYS.indexOf(key) === -1) {
      return;
    }
    state[key] = !!value;
    saveState();
    applyToBody();
  }
  function cycleZoom() {
    const idx = ZOOM_OPTIONS.indexOf(state.zoom_level);
    const next = ZOOM_OPTIONS[(idx + 1) % ZOOM_OPTIONS.length];
    state.zoom_level = next;
    saveState();
    applyToBody();
    syncPanelControls();
  }
  function cycleColorMode() {
    const idx = COLOR_MODE_OPTIONS.indexOf(state.color_mode);
    const next = COLOR_MODE_OPTIONS[(idx + 1) % COLOR_MODE_OPTIONS.length];
    state.color_mode = next;
    saveState();
    applyToBody();
    syncPanelControls();
  }
  function renderIndicators(container, mode) {
    if (!container) {
      return;
    }
    container.innerHTML = "";
    if (mode === "zoom") {
      ZOOM_OPTIONS.filter((level) => level > 100).forEach((level) => {
        const span = document.createElement("span");
        span.className = "cycle-indicator" + (level <= state.zoom_level ? " active" : "");
        container.appendChild(span);
      });
      return;
    }
    COLOR_MODE_OPTIONS.filter((m) => m !== "default").forEach((m) => {
      const span = document.createElement("span");
      span.className = "cycle-indicator" + (m === state.color_mode ? " active" : "");
      container.appendChild(span);
    });
  }
  function syncPanelControls() {
    BOOL_KEYS.forEach((key) => {
      const el = document.getElementById(key);
      if (el && el.type === "checkbox") {
        el.checked = !!state[key];
      }
    });
    const zoomWrap = getEl("selector-cycle-access");
    const zoomValue = getEl("zoom-value");
    const zoomIndicators = getEl("cycle-indicators");
    const colorWrap = getEl("selector-cycle-color");
    const colorLabel = getEl("color-mode-label");
    const colorIndicators = getEl("color-indicators");
    if (zoomWrap) {
      zoomWrap.classList.toggle("active", state.zoom_level > 100);
    }
    if (zoomValue) {
      zoomValue.textContent = state.zoom_level + "%";
    }
    renderIndicators(zoomIndicators, "zoom");
    if (colorWrap) {
      colorWrap.classList.toggle("active", state.color_mode !== "default");
    }
    if (colorLabel) {
      colorLabel.textContent = COLOR_MODE_LABELS[state.color_mode] || "Padr\xE3o";
    }
    renderIndicators(colorIndicators, "color");
  }
  function bindPanelControls() {
    BOOL_KEYS.forEach((key) => {
      const el = document.getElementById(key);
      if (!el) {
        return;
      }
      el.checked = !!state[key];
      el.addEventListener("change", () => {
        setBool(key, el.checked);
      });
    });
    const zoomBtn = getEl("cycle-toggle");
    const colorBtn = getEl("color-mode-toggle");
    if (zoomBtn) {
      zoomBtn.addEventListener("click", (event) => {
        event.preventDefault();
        cycleZoom();
      });
    }
    if (colorBtn) {
      colorBtn.addEventListener("click", (event) => {
        event.preventDefault();
        cycleColorMode();
      });
    }
    syncPanelControls();
  }
  function init() {
    loadState();
    applyToBody();
  }
  App.A11y = {
    init,
    bindPanel: bindPanelControls,
    syncPanel: syncPanelControls,
    getState: () => Object.assign({}, state),
    COLOR_MODE_LABELS
  };

  // src/MoodleIFRN/mobilemoodle/core_mobile/app-sidebar.ts
  var FILTER_LABELS = {
    inprogress: "Em andamento",
    allincludinghidden: "Todos os di\xE1rios",
    favourites: "Favoritos",
    hidden: "Ocultos"
  };
  var MODAL_META = {
    profile: { title: "Perfil", icon: "person-circle-outline", tpl: "tpl-modal-profile" },
    help: { title: "Ajuda", icon: "help-circle-outline", tpl: "tpl-modal-help" },
    accessibility: { title: "Acessibilidade", icon: "accessibility-outline", tpl: "tpl-modal-accessibility" },
    filter: { title: "Filtros", icon: "filter-outline", tpl: "tpl-modal-filter" }
  };
  var BUTTON_IDS = {
    profile: "btn-toggle-profile",
    help: "btn-toggle-help",
    accessibility: "btn-toggle-accessibility",
    filter: "btn-toggle-filter"
  };
  var userSelectedFilter = false;
  var bound = false;
  var modalTrigger = null;
  var actionSelector = '[aria-controls="sidebar-modal"]';
  App.activeFilter = {
    situacao: "allincludinghidden",
    label: FILTER_LABELS.allincludinghidden
  };
  function getEl2(id) {
    return document.getElementById(id);
  }
  function setActiveButton(type) {
    document.querySelectorAll(actionSelector).forEach((el) => {
      el.classList.remove("active");
      el.setAttribute("aria-expanded", "false");
    });
    const btn = getEl2(BUTTON_IDS[type]);
    if (btn) {
      btn.classList.add("active");
      btn.setAttribute("aria-expanded", "true");
    }
  }
  function clearActiveButtons() {
    document.querySelectorAll(actionSelector).forEach((el) => {
      el.classList.remove("active");
      el.setAttribute("aria-expanded", "false");
    });
  }
  function closeModal() {
    const modal = getEl2("sidebar-modal");
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    getEl2("main-content")?.removeAttribute("inert");
    clearActiveButtons();
    if (modalTrigger?.isConnected) modalTrigger.focus();
    modalTrigger = null;
  }
  function bindAccessibilityControls() {
    if (App.A11y?.bindPanel) {
      App.A11y.bindPanel();
    }
  }
  function updateFilterChip() {
    const chip = getEl2("sidebar-filter-situacao");
    if (chip && App.activeFilter) {
      chip.textContent = App.activeFilter.label;
    }
  }
  function bindFilterControls() {
    const select = getEl2("filter-situacao");
    const apply = getEl2("filter-apply");
    const clear = getEl2("filter-clear");
    const activeFilter = App.activeFilter;
    if (select && activeFilter) {
      select.value = String(activeFilter.situacao);
    }
    if (apply) {
      apply.addEventListener("click", () => {
        const value = select ? select.value : "allincludinghidden";
        userSelectedFilter = true;
        App.activeFilter = {
          situacao: value,
          label: FILTER_LABELS[value] || FILTER_LABELS.allincludinghidden
        };
        updateFilterChip();
        closeModal();
        if (typeof App.onFilterChange === "function" && App.activeFilter) {
          App.onFilterChange(App.activeFilter);
        }
      });
    }
    if (clear) {
      clear.addEventListener("click", () => {
        userSelectedFilter = true;
        App.activeFilter = {
          situacao: "allincludinghidden",
          label: FILTER_LABELS.allincludinghidden
        };
        updateFilterChip();
        if (select) {
          select.value = "allincludinghidden";
        }
        App.onFilterChange?.(App.activeFilter);
      });
    }
  }
  function openModal(type) {
    const meta = MODAL_META[type];
    const modal = getEl2("sidebar-modal");
    const body = getEl2("sidebar-modal-body");
    const title = getEl2("sidebar-modal-title");
    const icon = getEl2("sidebar-modal-icon");
    if (!meta || !modal || !body) {
      return;
    }
    const fragment = App.cloneTemplate?.(meta.tpl);
    if (!fragment) {
      return;
    }
    if (title) {
      title.textContent = meta.title;
    }
    if (icon) {
      icon.setAttribute("name", meta.icon);
    }
    if (modal.hidden) modalTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    body.innerHTML = "";
    body.appendChild(fragment);
    setActiveButton(type);
    modal.hidden = false;
    getEl2("main-content")?.setAttribute("inert", "");
    getEl2("sidebar-modal-close")?.focus();
    if (type === "profile") {
      const nameEl = getEl2("modal-profile-name");
      if (nameEl) {
        nameEl.textContent = App.sidebarUserName || "Estudante";
      }
      const logoutBtn = getEl2("modal-logout");
      if (logoutBtn && typeof App.logout === "function") {
        logoutBtn.addEventListener("click", () => {
          closeModal();
          App.logout();
        });
      }
    }
    if (type === "accessibility") {
      bindAccessibilityControls();
    }
    if (type === "filter") {
      bindFilterControls();
    }
  }
  function applyUserFilter(dashboard) {
    if (userSelectedFilter) {
      updateFilterChip();
      return;
    }
    const situacao = dashboard && (dashboard.filtro_situacao || dashboard.situacao || dashboard.filter_situacao) || "allincludinghidden";
    const label = dashboard && (dashboard.filtro_label || dashboard.situacao_label) || FILTER_LABELS[situacao] || FILTER_LABELS.allincludinghidden;
    App.activeFilter = { situacao, label };
    updateFilterChip();
  }
  function bindSidebar() {
    if (bound) return;
    bound = true;
    const triggers = {
      "btn-toggle-profile": "profile",
      "btn-toggle-help": "help",
      "btn-toggle-accessibility": "accessibility",
      "btn-toggle-filter": "filter",
      "sidebar-active-filters": "filter"
    };
    document.addEventListener("click", (event) => {
      const helpLink = event.target instanceof Element ? event.target.closest("[data-ifrn-help-id]") : null;
      if (helpLink) {
        event.preventDefault();
        const helpId = helpLink.dataset.ifrnHelpId;
        if (!helpId || !postIfrnHostMessage({ type: "MOODLE_IFRN_OPEN_HELP_LINK", helpId })) {
          window.alert(
            "N\xE3o foi poss\xEDvel abrir este item de ajuda dentro do aplicativo. Volte ao Painel e tente novamente."
          );
        }
        return;
      }
      const profileLink = event.target instanceof Element ? event.target.closest("#profile-suap-link") : null;
      if (profileLink) {
        event.preventDefault();
        closeModal();
        if (!postIfrnHostMessage({ type: "MOODLE_IFRN_OPEN_SUAP_PROFILE" })) {
          window.alert("N\xE3o foi poss\xEDvel abrir o Perfil SUAP dentro do aplicativo. Volte ao Painel e tente novamente.");
        }
        return;
      }
      const button = event.target instanceof Element ? event.target.closest(actionSelector) : null;
      if (button && triggers[button.id]) {
        openModal(triggers[button.id]);
        button.setAttribute("aria-expanded", "true");
      }
    });
    const closeBtn = getEl2("sidebar-modal-close");
    const backdrop = getEl2("sidebar-modal-backdrop");
    if (closeBtn) {
      closeBtn.addEventListener("click", closeModal);
    }
    if (backdrop) {
      backdrop.addEventListener("click", closeModal);
    }
    document.addEventListener("keydown", (event) => {
      const modal = getEl2("sidebar-modal");
      if (!modal || modal.hidden) return;
      if (event.key === "Escape") {
        closeModal();
      } else if (event.key === "Tab") {
        const controls = Array.from(modal.querySelectorAll(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex="0"]'
        )).filter((el) => !el.closest("[hidden]") && el.getClientRects().length > 0);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    });
  }
  App.closeSidebarModal = closeModal;
  App.openSidebarModal = openModal;
  App.applyUserFilter = applyUserFilter;
  App.updateFilterChip = updateFilterChip;
  App.bindSidebar = bindSidebar;
  App.FILTER_LABELS = FILTER_LABELS;

  // src/MoodleIFRN/navigation/painel-host-layout.ts
  function readPainelHostLayout(host) {
    let probe;
    try {
      probe = host.document.createElement("div");
      probe.style.cssText = [
        "position:fixed",
        "visibility:hidden",
        "pointer-events:none",
        "height:var(--keyboard-height, 0px)",
        "padding-top:var(--ion-safe-area-top, env(safe-area-inset-top, 0px))",
        "padding-right:var(--ion-safe-area-right, env(safe-area-inset-right, 0px))",
        "padding-bottom:var(--ion-safe-area-bottom, env(safe-area-inset-bottom, 0px))",
        "padding-left:var(--ion-safe-area-left, env(safe-area-inset-left, 0px))"
      ].join(";");
      host.document.documentElement.appendChild(probe);
      const style = host.getComputedStyle(probe);
      const pixels = (value) => Math.max(0, Number.parseFloat(value) || 0);
      return {
        insets: {
          top: pixels(style.paddingTop),
          right: pixels(style.paddingRight),
          bottom: pixels(style.paddingBottom),
          left: pixels(style.paddingLeft)
        },
        keyboardHeight: pixels(style.height)
      };
    } catch {
      return null;
    } finally {
      probe?.remove();
    }
  }

  // src/MoodleIFRN/mobilemoodle/core_mobile/app-keyboard.ts
  var KEYBOARD_THRESHOLD = 80;
  var ANDROID_STATUS_BAR_FALLBACK_PX = 24;
  var INSET_MASK_SYSTEM_AND_CUTOUT = 64 | 2;
  function isAndroidWebView() {
    return /Android/i.test(navigator.userAgent);
  }
  function isCordovaRuntime() {
    return !!window.cordova;
  }
  function getCordovaInsetApi() {
    const api = window.totalpave?.Inset;
    if (api && typeof api.create === "function") {
      return api;
    }
    return null;
  }
  function waitForCordova(timeoutMs = 1500) {
    return new Promise((resolve) => {
      if (!isCordovaRuntime()) {
        resolve();
        return;
      }
      let settled = false;
      const done = () => {
        if (settled) {
          return;
        }
        settled = true;
        resolve();
      };
      document.addEventListener("deviceready", done, { once: true });
      window.setTimeout(done, timeoutMs);
    });
  }
  function readCssEnvInsets() {
    const probe = document.createElement("div");
    probe.style.cssText = [
      "position:fixed",
      "top:0",
      "left:0",
      "padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)",
      "visibility:hidden",
      "pointer-events:none"
    ].join(";");
    document.documentElement.appendChild(probe);
    const style = getComputedStyle(probe);
    const insets = {
      top: parseFloat(style.paddingTop) || 0,
      right: parseFloat(style.paddingRight) || 0,
      bottom: parseFloat(style.paddingBottom) || 0,
      left: parseFloat(style.paddingLeft) || 0
    };
    probe.remove();
    return insets;
  }
  function setSafeAreaVars(insets) {
    const root = document.documentElement.style;
    root.setProperty("--ion-safe-area-top", `${Math.max(0, insets.top)}px`);
    root.setProperty("--ion-safe-area-right", `${Math.max(0, insets.right)}px`);
    root.setProperty("--ion-safe-area-bottom", `${Math.max(0, insets.bottom)}px`);
    root.setProperty("--ion-safe-area-left", `${Math.max(0, insets.left)}px`);
  }
  function resolveFallbackInsets() {
    const hostInsets = readHostInsets();
    if (hostInsets) {
      return hostInsets;
    }
    if (!isCordovaRuntime()) {
      return { top: 0, right: 0, bottom: 0, left: 0 };
    }
    const insets = readCssEnvInsets();
    if (insets.top <= 0 && isAndroidWebView()) {
      insets.top = ANDROID_STATUS_BAR_FALLBACK_PX;
    }
    return insets;
  }
  function readHostInsets() {
    return readEmbeddedHostLayout()?.insets ?? null;
  }
  function readEmbeddedHostLayout() {
    try {
      if (window.parent === window) {
        return null;
      }
      return readPainelHostLayout(window.parent);
    } catch {
      return null;
    }
  }
  function hasIOSHost() {
    try {
      return window.parent.cordova?.platformId === "ios";
    } catch {
      return false;
    }
  }
  function applySafeAreaVariables() {
    setSafeAreaVars(resolveFallbackInsets());
  }
  async function initNativeSafeAreaInsets() {
    if (readHostInsets()) {
      return false;
    }
    await waitForCordova();
    const Inset = getCordovaInsetApi();
    if (!Inset) {
      return false;
    }
    try {
      const listener = await Inset.create({
        mask: INSET_MASK_SYSTEM_AND_CUTOUT,
        includeRoundedCorners: false
      });
      const apply = () => {
        setSafeAreaVars(listener.getInset());
      };
      listener.addListener(apply);
      apply();
      return true;
    } catch {
      return false;
    }
  }
  function syncKeyboardHeight() {
    const host = readEmbeddedHostLayout();
    if (host && hasIOSHost()) {
      setSafeAreaVars(host.insets);
      document.documentElement.style.setProperty("--keyboard-height", "0px");
      document.body.classList.toggle("keyboard-is-open", host.keyboardHeight >= KEYBOARD_THRESHOLD);
      if (host.keyboardHeight >= KEYBOARD_THRESHOLD) {
        document.documentElement.style.setProperty("--ion-safe-area-bottom", "0px");
      }
      return;
    }
    const viewport = window.visualViewport;
    let keyboardHeight = 0;
    if (viewport) {
      keyboardHeight = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
    }
    const isOpen = keyboardHeight >= KEYBOARD_THRESHOLD;
    const appliedHeight = isOpen ? keyboardHeight : 0;
    document.documentElement.style.setProperty("--keyboard-height", `${appliedHeight}px`);
    document.body.classList.toggle("keyboard-is-open", isOpen);
    if (isOpen) {
      document.documentElement.style.setProperty("--ion-safe-area-bottom", "0px");
    } else if (!getCordovaInsetApi()) {
      applySafeAreaVariables();
    }
  }
  function scrollFocusedFieldIntoView() {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) {
      return;
    }
    if (!active.matches("input, textarea, select")) {
      return;
    }
    window.setTimeout(() => {
      active.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 320);
  }
  function initKeyboardInsets() {
    if (readHostInsets()) {
      const observer = new MutationObserver(() => {
        const insets = readHostInsets();
        if (insets) {
          setSafeAreaVars(insets);
        }
        if (hasIOSHost()) {
          syncKeyboardHeight();
        }
      });
      observer.observe(window.parent.document.documentElement, { attributes: true, attributeFilter: ["style"] });
      window.addEventListener("pagehide", () => observer.disconnect(), { once: true });
    }
    setSafeAreaVars({ top: 0, right: 0, bottom: 0, left: 0 });
    applySafeAreaVariables();
    void initNativeSafeAreaInsets().then((nativeOk) => {
      if (!nativeOk) {
        applySafeAreaVariables();
      }
      syncKeyboardHeight();
      return;
    });
    syncKeyboardHeight();
    window.visualViewport?.addEventListener("resize", syncKeyboardHeight);
    window.visualViewport?.addEventListener("scroll", syncKeyboardHeight);
    window.addEventListener("resize", () => {
      if (!getCordovaInsetApi()) {
        applySafeAreaVariables();
      }
      syncKeyboardHeight();
    });
    window.addEventListener("orientationchange", () => {
      window.setTimeout(() => {
        if (!getCordovaInsetApi()) {
          applySafeAreaVariables();
        }
        syncKeyboardHeight();
      }, 250);
    });
    document.addEventListener("focusin", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.matches("input, textarea, select")) {
        return;
      }
      window.setTimeout(syncKeyboardHeight, 280);
      scrollFocusedFieldIntoView();
    });
    document.addEventListener("focusout", () => {
      window.setTimeout(syncKeyboardHeight, 280);
    });
  }

  // src/MoodleIFRN/mobilemoodle/core_mobile/app.ts
  /*!
   * app.ts
   * ----------------------------------------------------------------------------
   * Bootstrap do painel (roda por último na ordem de imports).
   *
   * No DOMContentLoaded:
   *   1. Safe-area / teclado (app-keyboard)
   *   2. Base URL da API
   *   3. Preferências de acessibilidade
   *   4. Sidebar
   *   5. loadRoute() conforme o hash (#/painel, #/curso/…)
   *
   * hashchange → navega sem recarregar a página.
   */
  App.content = document.getElementById("page-content");
  App.title = document.getElementById("page-title");
  App.subtitle = document.getElementById("page-subtitle");
  App.menuUserInfo = document.getElementById("sidebar-user-name");
  App.toolbarAvatar = document.getElementById("toolbar-avatar");
  App.templatesRoot = document.getElementById("page-templates");
  App.dashboardCache = null;
  function logout() {
    if (window.MobileMoodleApi?.clearToken) {
      window.MobileMoodleApi.clearToken();
    }
    ["ifrn_access_token", "ifrn_refresh_token", "ifrn_username", "ifrn_biometric_login_enabled"].forEach((key) => localStorage.removeItem(key));
    sessionStorage.removeItem("ifrn_username");
    sessionStorage.removeItem("ifrn_moodle_last_site_url");
    App.dashboardCache = null;
    const bridge = window.parent?.MoodleIfrnBridge;
    if (window.parent && window.parent !== window && bridge?.logout) {
      bridge.logout();
      return;
    }
    if (window.parent && window.parent !== window) {
      postIfrnHostMessage({ type: "MOODLE_IFRN_LOGOUT" });
      return;
    }
    const loginUrl = typeof App.resolveLoginUrl === "function" ? App.resolveLoginUrl() : "/login/marketplace-ifrn";
    window.location.replace(loginUrl);
  }
  App.logout = logout;
  function bindMenu() {
    if (typeof App.bindSidebar === "function") {
      App.bindSidebar();
    }
  }
  function resolveApiBase() {
    return "https://suap.ifrn.edu.br";
  }
  window.addEventListener("hashchange", () => {
    App.loadRoute?.(false);
  });
  window.addEventListener("DOMContentLoaded", () => {
    initKeyboardInsets();
    if (window.MobileMoodleApi?.setApiBaseUrl) {
      window.MobileMoodleApi.setApiBaseUrl(resolveApiBase());
    }
    if (App.A11y?.init) {
      App.A11y.init();
    }
    bindMenu();
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash || hash === "/") {
      window.location.hash = "/painel";
      return;
    }
    App.loadRoute?.(false);
  });

  // src/MoodleIFRN/mobilemoodle/mobilemoodle.ts
  /*!
   * Ponto de entrada do painel mobilemoodle.
   * Ordem de inicialização dos módulos (namespace window.MobileMoodle).
   */
})();
