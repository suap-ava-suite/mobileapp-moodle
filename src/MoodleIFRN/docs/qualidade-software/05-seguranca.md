# 05 — Auditoria de Segurança (OWASP MASVS v2 / MASTG)

**Referência ISO/IEC 25010:** Segurança (Confidencialidade, Integridade, Não Repúdio, Responsabilização e Autenticidade)  
**Referências OWASP:** MASVS v2 (STORAGE, CRYPTO, AUTH, NETWORK, PLATFORM, CODE) e MASTG  
**Base verificada:** `release/2.0.1` (`c39deb2c5`) — auditoria estática, configuração e dependências (`npm audit`), sem testes invasivos contra servidores institucionais.

---

## 1. Controles Positivos Confirmados

- **PKCE S256 com CSPRNG** em `suap-entry.service.ts:56-67` (`window.crypto.getRandomValues(new Uint8Array(32))`, `SHA-256`, comparação exata de `state` e TTL de 5 minutos).
- **Zero `[innerHTML]`, `bypassSecurityTrust*`, `eval()` ou `new Function()`** nos templates e componentes Angular de `src/MoodleIFRN/`.
- **Validação estrita de origem e `event.source`** no receptor `postMessage` (`painel.ts:383-412`) e envio com `window.location.origin` (`namespace.ts:21-30`).
- **Allowlist nativa rígida para Gov.br** (`https://sso.acesso.gov.br`, porta 443, sem userinfo/caracteres de controle) em `IfrnCustomTabs.java:54-75` e `IfrnSafariBrowser.m:48-68`.
- **Backup de nuvem bloqueado:** `android:allowBackup="false"` (`config.xml:80`), `BackupWebStorage="none"` (`config.xml:34`) e `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` em `SecureStorage.m:111,123`.
- **Telemetria de timing desativada em produção:** `suap-login-telemetry.ts:35` bloqueia logs quando `CoreConstants.BUILD.isProduction || CoreConstants.BUILD.isTesting`.
- **Patch P0.4 (`p0.4-session-quarantine.manifest.json`) aplicado** em `SecureStorage.java` e `src/core/services/sites.ts` (SHA-256 conferido; porém contém bug na renovação de token e não roda no iOS — ver `AUD-P2-01`).

---

## 2. Achados Críticos e Altos (P0–P1)

### `AUD-P0-02` — Vazamento de cookies e sessão web do `InAppBrowser` entre contas após logout
- **Severidade:** P0 — Crítico · **MASVS / MASTG:** MASVS-AUTH-1, MASVS-STORAGE-1 / MASTG-TEST-0016
- **Arquivo e linha:** `src/MoodleIFRN/services_mobile/moodle-site.service.ts:659-717, 2962-2969`; `src/MoodleIFRN/services_mobile/suap-profile-browser.service.ts:169-174`; `src/MoodleIFRN/services_mobile/painel-ava.service.ts:1496-1498, 1550-1657`
- **Evidência:** `performLogoutActiveAccount()` limpa `localStorage`/`sessionStorage` e chama `CoreSites.logout({ forceLogout: true, removeAccount: false })`, mas **nunca purga cookies nem WebStorage do Cordova `InAppBrowser`** (`CookieManager` Android / `WKWebsiteDataStore` iOS). O login PKCE padrão (`_system`) usa o navegador do sistema (cookie jar separado), enquanto `SuapProfileBrowserService` (`clearcache: 'no', clearsessioncache: 'no', cleardata: 'no'`), `enrolCourse()` e `openCourseOAuthInApp()` reutilizam o cookie jar do `InAppBrowser`. Em `enrolCourse()` (L1550–1657), o `POST /curso/<env>/<courseId>/enrol/` é disparado sem verificar a identidade do usuário logado na WebView e o dashboard retornado sobrescreve `ifrn_painel_dashboard`.
- **Causa raiz:** Ausência de limpeza do armazenamento de cookies do InAppBrowser no logout/troca de conta e ausência de conferência de identidade em `enrolCourse()`.
- **Impacto:** Em dispositivo compartilhado (ou troca de conta), o Usuário B que faz login via PKCE e toca em **"Perfil no SUAP"** abre a conta SUAP autenticada do **Usuário A**; ao acionar autoinscrição, executa a ação na sessão do Usuário A e contamina o dashboard do Usuário B.
- **Procedimento de reprodução:** Logar com Usuário A (gerando cookie SUAP/Painel no IAB via Perfil/Ajuda/fallback) → Sair da conta → Logar com Usuário B via PKCE no browser do sistema → Abrir "Perfil no SUAP" ou autoinscrição.
- **Correção recomendada:** Purgar cookies/WebStorage do InAppBrowser no logout e troca de conta (nativo em Android/iOS ou `cleardata: 'yes'` controlado) e validar `/api/v2/usuario/info/` contra `scope.owner` em `enrolCourse()` antes do `POST` e antes de salvar dashboard.
- **Risco da correção:** Médio (exige teste real de re-autenticação no Android e iOS).
- **Teste necessário:** Teste automatizado de isolamento em `enrolCourse()` (rejeitar resposta quando identidade da WebView ≠ `scope.owner`) + teste manual multi-conta em Android e iOS físicos.

### `AUD-P0-03` — `wstoken` / `filesAccessKey` do Moodle persistido em texto plano no `localStorage`
- **Severidade:** P0 — Crítico · **MASVS / MASTG:** MASVS-STORAGE-1, MASVS-STORAGE-2 / MASTG-TEST-0001, MASTG-TEST-0052
- **Arquivo e linha:** `src/MoodleIFRN/services_mobile/suap-entry.service.ts:475-484, 514-519, 549`; `src/MoodleIFRN/services_mobile/auth.service.ts:332-342`; `src/core/classes/sites/site.ts:384-389`
- **Evidência:** `suap-entry.service.ts:479` executa `photoUrl = site.fixPluginfileURL(rawPhoto) || rawPhoto`, que embute `?token=<MOODLE_WSTOKEN>` ou `tokenpluginfile.php/<filesAccessKey>/...` na URL; o perfil contendo `foto: photoUrl` é então salvo em texto plano em `localStorage['ifrn_painel_profile']` e `localStorage['ifrn_suap_oauth_profile_v1']` (validade 30 dias).
- **Causa raiz:** Tokenização da URL de avatar Moodle antes da serialização do perfil no armazenamento do Painel, violando a separação de contextos entre sessão Moodle (`SecureStorage`) e dados do Painel (`localStorage`).
- **Impacto:** Extração do LevelDB do WebView ou qualquer XSS expõe credencial Moodle válida (`wstoken`/`filesAccessKey`) em texto plano.
- **Procedimento de reprodução:** Concluir login nativo com foto vinda do Moodle (`pluginfile.php`) e inspecionar `localStorage.getItem('ifrn_painel_profile')`.
- **Correção recomendada:** Nunca persistir URLs tokenizadas em `localStorage`/`sessionStorage`; sanitizar parâmetros `token` e caminhos `tokenpluginfile.php/<key>/` antes de serializar o perfil, resolvendo a URL autenticada apenas em memória no momento da renderização.
- **Risco da correção:** Baixo.
- **Teste necessário:** Regressão garantindo que nenhuma chave de `localStorage`/`sessionStorage` após `saveOAuthSession()` contém `token=` ou `tokenpluginfile.php/`.

### `AUD-P0-04` — Armazenamento em texto plano de JWTs SUAP e PII sensível (LGPD) em `localStorage`
- **Severidade:** P0 — Crítico · **MASVS / MASTG:** MASVS-STORAGE-1, MASVS-STORAGE-2 / MASTG-TEST-0001, MASTG-TEST-0052
- **Arquivo e linha:** `src/MoodleIFRN/services_mobile/auth.service.ts:51-53, 226-227, 286-287, 339-341`; `src/MoodleIFRN/mobilemoodle/core_mobile/oauth-profile.ts:2-4, 61-67`; `src/MoodleIFRN/services_mobile/suap-entry.service.ts:148-159, 550-555`; `src/MoodleIFRN/services_mobile/painel-ava.service.ts:1747-1791`
- **Evidência:** `AuthService` grava `ifrn_access_token` e `ifrn_refresh_token` em `localStorage` sem criptografia; `mapNativeProfile()` persiste `cpf`, `data_de_nascimento`, `sexo`, e-mails pessoais/acadêmicos, `nome_registro`, `nome_social` e `identificacao` (matrícula) em texto plano sob `ifrn_painel_profile` e `ifrn_suap_oauth_profile_v1` com TTL de **30 dias**, além do catálogo completo `ifrn_painel_dashboard`.
- **Causa raiz:** Uso do WebStorage (`localStorage`/`sessionStorage`) sem criptografia nem minimização de dados no lugar do `SecureStorage` nativo (Android Keystore + Sodium / iOS Keychain).
- **Impacto:** Exposição de tokens de longa duração e dados pessoais sensíveis (CPF, nascimento, vínculo acadêmico) em aparelhos com root/jailbreak, transferência D2D Android 12+ (`AUD-P3-01`) ou XSS.
- **Procedimento de reprodução:** Inspecionar `localStorage` do WebView após login.
- **Correção recomendada:** Remover persistência de `ifrn_access_token`/`ifrn_refresh_token` em `localStorage` (usar exclusivamente `SecureStorage` nativo ou remover fluxo JWT morto); aplicar minimização LGPD descartando `cpf`, `data_de_nascimento`, `sexo` e e-mails não exibidos na UI antes de persistir o perfil; avaliar redução do TTL de 30 dias.
- **Risco da correção:** Médio (exige migração limpa sem quebrar retomada de sessão).
- **Teste necessário:** Contrato verificando ausência de `cpf`, `data_de_nascimento`, `access_token` e `refresh_token` no WebStorage.

### `AUD-P1-05` — Tráfego HTTP em texto claro permitido globalmente no Android
- **Severidade:** P1 — Alto · **MASVS / MASTG:** MASVS-NETWORK-1 / MASTG-TEST-0020
- **Arquivo e linha:** `resources/android/xml/network_security_config.xml:1-4`; `config.xml:78-81`
- **Evidência:** `<base-config cleartextTrafficPermitted="true" />` habilita HTTP sem TLS para qualquer domínio no Android.
- **Causa raiz:** Herança da configuração genérica do Moodle Mobile (que suporta servidores Moodle HTTP de terceiros), desnecessária no IFRN (`*.ifrn.edu.br` é exclusivamente HTTPS).
- **Impacto:** Permite downgrade HTTP e interceptação MITM em redes Wi-Fi públicas/acadêmicas.
- **Correção recomendada:** Alterar para `<base-config cleartextTrafficPermitted="false">` confiando apenas em `<certificates src="system" />` em produção.
- **Risco da correção:** Baixo (validar se algum recurso de curso incorporado ainda usa HTTP legado).
- **Teste necessário:** Verificação em XML/APK e teste de bloqueio de requisição `http://` no Android.

### `AUD-P1-06` — `AndroidInsecureFileModeEnabled="true"`, allowlist curinga Cordova e CSP permissiva
- **Severidade:** P1 — Alto · **MASVS / MASTG:** MASVS-PLATFORM-2, MASVS-CODE-4 / MASTG-TEST-0031, MASTG-TEST-0032
- **Arquivo e linha:** `config.xml:7, 15, 16, 46`; `src/index.html:13-14, 29-117`
- **Evidência:** `config.xml` declara `AndroidInsecureFileModeEnabled="true"` (habilita `setAllowUniversalAccessFromFileURLs`), `<access origin="*" />`, `<allow-navigation href="*" />` e `<allow-intent href="*" />`. `src/index.html:13-14` define `default-src * ... 'unsafe-inline' 'unsafe-eval'` e embute script inline de 88 linhas (L29–117).
- **Causa raiz:** Defaults permissivos do Moodle Mobile mantidos sem endurecimento para o escopo fechado do IFRN.
- **Impacto:** Anula CSP como defesa em profundidade e amplia a superfície de ataque da WebView principal (que possui acesso direto à ponte nativa `cordova.exec`).
- **Correção recomendada:** Desativar `AndroidInsecureFileModeEnabled` (`false`), restringir `<allow-navigation>` e `<allow-intent>` aos esquemas/origens institucionais, extrair o script inline de logout para arquivo JS externo e endurecer a CSP (`object-src 'none'; base-uri 'self'`, sem `*` em `script-src`).
- **Risco da correção:** Médio (exige testar carregamento de mídia offline, SCORM/H5P e plugins Moodle).
- **Teste necessário:** Teste de build/execução em Android e iOS verificando abertura de cursos, PDFs, vídeos, imagens e cobertura de logout sem violações de CSP.

### `AUD-P1-07` — `PainelAvaService.authenticateWithBrowser()` sem allowlist no `beforeload` e sem checagem de origem no `message`
- **Severidade:** P1 — Alto · **MASVS / MASTG:** MASVS-PLATFORM-2, MASVS-AUTH-2
- **Arquivo e linha:** `src/MoodleIFRN/services_mobile/painel-ava.service.ts:754-780, 1290-1347`
- **Evidência:** Em `authenticateWithBrowser()`, o listener `beforeload` (L754–780) permite incondicionalmente `_loadAfterBeforeload(url)` para qualquer URL que não seja Gov.br; o listener `browser.on('message')` (L1290–1347) ingere payloads `'ifrn-painel-diarios'` e `'ifrn-suap-identity'` sem conferir se a página ativa pertence a uma origem confiável (`isPainelAvaBrowserUrl` / `SUAP_ORIGIN`) — diferentemente de `enrolCourse()` (L1532, L1626).
- **Impacto:** Se o navegador interno navegar para uma página externa/não confiável durante o login legado, essa página pode injetar `postMessage` falsificando o catálogo de cursos (`viewurl`) ou o perfil do estudante.
- **Correção recomendada:** Aplicar allowlist HTTPS estrita (`ava.ifrn.edu.br`, `painel.ead.ifrn.edu.br`, `suap.ifrn.edu.br`, Gov.br) em `beforeload`/`loadstart`, rastrear `trustedOrigin` zerado em `loadstart` e exigir nonce criptográfico por tentativa nos scripts injetados.
- **Risco da correção:** Baixo a médio (validar fluxos de redirect SUAP/Painel).
- **Teste necessário:** Teste unitário enviando `message` `'ifrn-painel-diarios'` a partir de origem não autorizada e verificando rejeição.

### `AUD-P1-08` — Callback OAuth via esquema customizado `moodlemobile://` + downgrade silencioso para WebView
- **Severidade:** P1 — Alto · **MASVS / MASTG:** MASVS-AUTH-2, MASVS-PLATFORM-1 / MASTG-TEST-0028
- **Arquivo e linha:** `src/MoodleIFRN/services_mobile/suap-entry.service.ts:69-77, 266-319`; `platforms/android/app/src/main/AndroidManifest.xml:15-26`; `moodle.config.json:89`
- **Evidência:** (1) O retorno OAuth usa `moodlemobile://ifrn-auth/callback` (e SSO Moodle usa `moodlemobile://token=...` transportando `wstoken` e `privateToken` na URI), registrável por qualquer app malicioso co-instalado por não usar Android App Links / iOS Universal Links verificados; (2) se `GET /auth/mobile/capability/` retornar não-2xx ou erro de rede/CORS (`suap-entry.service.ts:285, 297`), o app faz downgrade silencioso para `loginWithLegacySuap()` em WebView embutida (violando RFC 8252 §8.12); (3) usa `window.open(..., '_system')` em vez de `ASWebAuthenticationSession`/Custom Tabs.
- **Correção recomendada:** Migrar callbacks para App Links (`assetlinks.json`, `autoVerify="true"`) e Universal Links (`apple-app-site-association`) com esquema institucional próprio, usar `ASWebAuthenticationSession`/Custom Tabs e eliminar o downgrade silencioso para WebView quando o endpoint mobile for obrigatório.
- **Risco da correção:** Alto (depende de coordenação com o backend SUAP/AVA para `assetlinks.json`/`AASA` e redirect URI).

### `AUD-P1-09` — Dependências vulneráveis (`npm audit`: 100 totais / 73 em produção, com XSS no Angular `20.3.18`)
- **Severidade:** P1 — Alto · **MASVS / MASTG:** MASVS-CODE-4
- **Arquivo e linha:** `package.json:48-56` (`@angular/*: "20.3.18"`), `package-lock.json`
- **Evidência (medição real em 11/12/2026):**
  - `npm audit --json` (completo): **100 vulnerabilidades** (`5` críticas: `concurrently`, `piscina`, `shell-quote`, `tar`, `websocket-driver`; `24` altas; `66` moderadas; `5` baixas).
  - `npm audit --omit=dev --json` (árvore de produção): **73 vulnerabilidades** (`2` críticas transitivas: `piscina`, `websocket-driver`; `15` altas; `54` moderadas; `2` baixas), destacando-se **4 pacotes diretos de runtime Angular `20.3.18`** com correção patch disponível (`20.3.36`, sem quebra major):
    - `@angular/compiler` e `@angular/core`: *Two-Way Property Binding Sanitization Bypass (XSS)* e *Template and Attribute Namespace Sanitization Bypass (XSS)*.
    - `@angular/common`: *DoS via OOM in `formatDate`*.
    - `@angular/router`: transitiva via `@angular/core`/`@angular/common`.
- **Correção recomendada:** Planejar atualização controlada (somente com autorização explícita) da família `@angular/*` de `20.3.18` → `20.3.36` (patch minor dentro do Angular 20) e `concurrently` → `9.2.5`, validando build Android/iOS e todas as suítes após o update.
- **Risco da correção:** Médio (altera `package.json`/`package-lock.json` — exige autorização explícita e regressão completa).

---

## 3. Achados Médios, Baixos e Informativos (P2–P4)

| ID | Sev | MASVS | Local | Síntese e correção recomendada |
|---|---|---|---|---|
| `AUD-P2-01` | **P2** | MASVS-AUTH-1, STORAGE-1 | `src/core/services/sites.ts:1968-1976`; `ifrn-session-isolation.ts:91-93` | `updateSiteTokenBySiteId()` zera `credentialKey: null` após renovar token de site durável P0.4 (corrompendo reconciliação no próximo boot); protocolo P0.4 é totalmente desativado no iOS (`if (!CorePlatform.isAndroid()) return false`). Corrigir preservação de `credentialKey` via patch versionado e implementar paridade iOS em `SecureStorage.m`. |
| `AUD-P2-02` | **P2** | MASVS-PLATFORM-1, NETWORK-1 | `moodle-site.service.ts:178-205`; `moodle-open-course.ts:211-214` | `resolveMoodleSiteUrl()` aceita qualquer host externo e `http://` vindo de query/route params. Restringir a `https:` e à allowlist exata de origens `*.ava.ifrn.edu.br` / `moodle.ead.ifrn.edu.br`. |
| `AUD-P2-03` | **P2** | MASVS-CODE-4, PLATFORM-2 | `app-views.ts:112,718,843`; `api-suap.ts:106-120`; `api-auth.ts:86-94`; `painel-help-links.ts:21-38` | `mobilemoodle` atribui `href`/`src` sem bloquear `javascript:`/`data:`; `api-auth.ts` ainda ingere `?token=` da URL; 3 links de Ajuda usam `bit.ly` dentro do InAppBrowser com cookies SUAP. Validar `https:` estrito, remover leitura de `?token=` e substituir `bit.ly` pelos destinos canônicos `https://suap.ifrn.edu.br/...`. |
| `AUD-P2-04` | **P2** | MASVS-AUTH-1, STORAGE-1 | `moodle-site.service.ts:644-717`; `auth.service.ts:359-379`; `course-favourites.ts:2,59`; `ifrn-language.ts:2904`; `course-session-flags.ts:30-35` | Logout usa `removeAccount: false` (deixa tokens/DBs Moodle de outros AVAs ativos), `switchSuapAccount()` não chama `CoreSites.logout()`, `ifrn_biometric_login_enabled` permanece, matrículas ficam em texto claro nas chaves `localStorage` e `COURSE_SESSION_EPOCH_KEY` nunca incrementa. Encerrar sessões de todos os AVAs da conta, limpar biometria/chaves residuais, usar hash nas chaves de preferência e incrementar época incondicionalmente. |
| `AUD-P2-05` | **P2** | MASVS-STORAGE-2 | `moodle-site.service.ts` (33 `console.*`), `painel-ava.service.ts`, `SecureStorage.java:134-266`, `SecureStorage.m:13-197` | Logs de diagnóstico e IDs de coleção do `SecureStorage` executam incondicionalmente em builds de produção. Condicionar todos os logs `[IFRN-*]` a `!CoreConstants.BUILD.isProduction` e silenciar `Log.d`/`NSLog` em release. |
| `AUD-P3-01` | **P3** | MASVS-STORAGE-2, NETWORK-1, PLATFORM-1 | `config.xml:44,80`; `package.json:195,222-223`; `mobilemoodle/index.html:12-13`; `moodle.config.json:71-82,99`; `IfrnCustomTabs.java:110-121` | Ausência de `android:dataExtractionRules` (D2D Android 12+); `TLSv1.1` fora da blacklist em `ANDROIDBLACKLISTSECURESOCKETPROTOCOLS`; CSP dev (`localhost:8000` + `cdn.jsdelivr.net` sem SRI) em `mobilemoodle/index.html`; `demo_sites` hardcoded (`moodle26`) e `onlyallowlistedsites: false`; fallback alfabético em `IfrnCustomTabs.java` e `<data android:host=" " android:scheme=" " />` malformado no `AndroidManifest.xml`. |
| `AUD-P4-01` / `P4-02` | **P4** | MASVS-STORAGE-2 | `painel-ava.service.ts:322-324` | `getSafeHttpErrorDiagnostic` (código morto) omite `cpf`, `matricula`, `email`, `cookie`, `code`, `access`, `refresh` na regex de redação. |
