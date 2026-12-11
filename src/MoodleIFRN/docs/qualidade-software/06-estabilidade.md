# 06 — Auditoria de Estabilidade, Confiabilidade e Resiliência

**Referência ISO/IEC 25010:** Confiabilidade (Maturidade, Disponibilidade, Tolerância a Falhas e Recuperabilidade)  
**Base verificada:** `release/2.0.1` (`c39deb2c5`)

---

## 1. Matriz de Simulação e Análise de Cenários de Falha

| Cenário de estresse / falha | Mecanismo atual no código | Veredito | Achado / Evidência |
|---|---|---|---|
| **Ausência de internet (offline)** | `isSuapOffline()` (`suap-entry.service.ts:42`) falha rápido; `formatIfrnErrorMessage()` traduz `Failed to fetch`/`net::ERR_*`; `academic-calendar` e `progress` degradam com aviso. | **Parcial** | `dyslexia_friendly` tenta baixar fonte de CDN externa (`ava-painel-statics.pages.dev`) e falha offline (`AUD-P1-15`); `getUserCourses(false)` bloqueia abertura de curso mesmo se curso estiver em cache (`AUD-P1-10`). |
| **Internet lenta & Timeouts** | `auth.service.ts` usa 15 s; `moodle-site.service.ts` usa 45 s (sessão/rota) e 30 s (shell/conteúdo); `painel-ava.service.ts` usa 20 s (enrol) e 120 s (auth IAB). | **Risco Alto** | Os 3 `fetch()` pós-callback PKCE (`exchange`, `bootstrap`, `usuario/info`) em `suap-entry.service.ts:688-786` **não têm timeout próprio** (`AUD-P2-06`); `enrolCourse()` com sessão expirada espera os 20 s inteiros em vez de falhar ao redirecionar para o SUAP (`AUD-P2-06`). |
| **Perda e retorno de conexão durante autenticação** | `SuapEntryService` trata `offline` e `resume`; `inappbrowser-load-error.ts` diferencia cancelamento iOS (`-999`/`102`) de falhas reais de rede/DNS/TLS. | **Bom com lacuna** | Se `commit()` falhar após retorno do callback PKCE, o erro é descartado silenciosamente e congela o Marketplace (`AUD-P1-03`). |
| **Respostas HTTP 401, 403, 404, 422, 429 e 5xx** | `suap-entry.service.ts` trata 404/non-2xx em `/auth/mobile/capability/` (mas faz downgrade silencioso para WebView, `AUD-P1-08`); `painel-courses.ts` detecta 401/403; `ifrn-error-message.ts` sanitiza `Http failure response`. | **Parcial** | Não há tratamento específico de backoff/mensagem clara para **429 (Too Many Requests)** ou **422** nos serviços de Painel/Docentes/Progresso; `enrolCourse()` não verifica `content-type: application/json` nem status detalhado antes de sobrescrever o dashboard (`AUD-P2-06`); `describeHttpError()` (que tratava 401/403/429/5xx em `painel-ava.service.ts:233-287`) está morto/não conectado. |
| **Respostas inválidas / JSON corrompido** | `ifrn-error-message.ts:85-89` traduz erros de JSON; `oauth-profile.ts` e `painel-native-model.ts` validam formato com `try/catch`. | **Bom** | `enrolCourse()` faz parse de resposta sem conferir `content-type` (`AUD-P2-06`); `suap-entry.service.ts:378` chama `new URL(site.getURL())` sem `try/catch` no listener `LOGIN` (`AUD-P3-02`). |
| **Cliques repetidos & navegações rápidas** | `painel.ts` bloqueia abertura concorrente (`openingCourse`); `painel-native.ts` desabilita ações com `[disabled]="busy()"`; `moodle-site.service.ts` deduplica mesma `(courseId, siteUrl)` em `sessionOpening`. | **Bom** | Protegido por `painel-native-course.test.cjs` e `painel-usability-perf.test.cjs`. |
| **Eventos atrasados & respostas antigas** | `painel.ts` (`55b02a325`) isola tentativa + AVA ativo + `finally` escopado; `progress.service.ts` isola conta A vs B; `stale-course-alert-guard.ts` suprime alertas tardios de curso cancelado. | **Bom com ressalva** | `StaleCourseAlertGuard` (`stale-course-alert-guard.ts:69`) indexa cancelamentos apenas por `courseId` numérico (sem `siteUrl`), podendo suprimir alerta legítimo do mesmo ID em outro AVA dentro da janela de 15 s (`AUD-P3-02`). |
| **Cancelamento de operações (Voltar / Fechar)** | `CourseOpeningAttempt` + `AbortController` cancelam lookups e esperas de rota/conteúdo. | **Quebrado (P1)** | Pressionar **Voltar** no Android enquanto ainda está em `/login/painel` durante `"Verificando sessão…"` **prende o usuário no overlay infinito `"Voltando ao Painel AVA…"`** sem botão Cancelar (`AUD-P1-01`). |
| **Fechamento inesperado do navegador interno** | `suap-profile-browser.service.ts`, `course-sso-browser.ts` e `painel-ava.service.ts` escutam evento `exit` e limpam timers/subscriptions. | **Parcial** | Em `IfrnSafariBrowser.m` (iOS), retorno via URL scheme sem tocar em "Done" não fecha `self.browser`, podendo bloquear tentativas seguintes com `"Já existe uma janela de autenticação aberta."` (`AUD-P1-13`); `enrolCourse()` e `authenticateWithBrowser()` não adquirem `acquireInAppBrowserLease()` (`AUD-P2-06`). |
| **Segundo plano e retomada (`resume`)** | `PainelPage` revalida perfil no `resume` e limpa listener em `ngOnDestroy`; `SuapEntryService` trata `resume` para callback PKCE; `progress.service.ts` refresca no `resume`. | **Bom** | Sem vazamento de listener em `PainelPage` (`painel-native-course.test.cjs`); `progress.service.ts` dispara rede sem cooldown no `resume` (`AUD-P1-10`). |
| **Troca de conta durante requisições** | `captureCourseOpeningOwner()` compara `ifrn_painel_owner`, `ifrn_username`, `courseSsoGeneration` e `COURSE_SESSION_EPOCH_KEY`. | **Risco Médio** | `COURSE_SESSION_EPOCH_KEY` **nunca é incrementado** em logout normal ou `clearAccountSwitchState()` porque os flags já foram removidos antes (`AUD-P2-04`); `startSuapOAuthLogin()` cria `CourseOpeningAttempt()` sem `captureCourseOpeningOwner()` (`AUD-P2-06`). |
| **Logout durante abertura de cursos** | `PainelPage.handleLogout()` aborta `activeCourseOpening` e `courseOpeningOrigin` (`55b02a325`), impedindo redirecionamento tardio. | **Parcial** | Se `logoutActiveAccount()` lançar exceção, `PainelPage` fica com `nativeDashboard = null` (tela vazia); `course-header.ts:747-764` não garante navegação ao Marketplace quando `currentSite` já está nulo (`AUD-P2-06`); cookies do IAB persistem (`AUD-P0-02`). |
| **Falhas de armazenamento (`QuotaExceededError`)** | `formatIfrnErrorMessage()` conhece `QuotaExceededError`, mas apenas alguns pontos envolvem storage em `try/catch`. | **Risco Médio** | Escritas sem `try/catch` em `suap-entry-state.ts`, `suap-entry.service.ts` (incluindo loop de rollback L574–582!), `auth.service.ts`, `painel-ava.service.ts`, `ifrn-language.ts` e `moodle-site.service.ts` (`AUD-P3-02`). |

---

## 2. Detalhamento dos Riscos de Travamento e Estados Inconsistentes

### Pontos com Risco Comprovado de Loader Infinito / Tela Presa
1. **`AUD-P1-01` (Painel → Curso → Voltar no preflight):** `redirectToPainelAva()` remonta overlay com `showCancel: false` quando a rota já é `/login/painel` (no-op de navegação). **Trava 100% reproduzível.**
2. **`AUD-P1-03` (Marketplace → SUAP PKCE → erro no `commit()`):** `removePendingMobileAuth(state)` roda antes de `await this.commit()`, fazendo `catch` retornar em silêncio e mantendo a transição travada no Marketplace.
3. **`AUD-P1-04` (iOS 16.0–16.3 / WebView <103 no login legado):** `AbortSignal.timeout(2500)` lança `TypeError` dentro do script injetado no InAppBrowser; erro vira apenas `ifrn-painel-probe ok: false`, travando o usuário até o timeout global de 120 segundos.
4. **`AUD-P1-13` (iOS Gov.br via `SFSafariViewController`):** Sem método `close()` nem `onReset` em `IfrnSafariBrowser.m`, `self.browser` pode permanecer retido após retorno via deep link e bloquear novas tentativas.

### Pontos com Risco de Estado Inconsistente entre Telas/Sessões
1. **`AUD-P2-01` (P0.4 renovação de token):** `updateSiteTokenBySiteId()` grava `credentialKey: null` no SQLite após renovar o token no `SecureStorage`, podendo invalidar a sessão durável no próximo reinício do app.
2. **`AUD-P2-06` (Autoinscrição e Logout com falha):** `enrolCourse()` trunca páginas 2+ do catálogo de disciplinas ao atualizar o cache com busca não paginada; falha em `handleLogout()` deixa `nativeDashboard = null` mesmo se o usuário continuar autenticado; `openIfrnEntry()` e `afterOAuthLogin()` omitem `siteUrl` ao redirecionar para `/login/moodle-open-course`, trocando cursos do Acadêmico para Presencial na tela de recuperação.
3. **`AUD-P2-04` (Epoch estagnada):** `clearCourseSessionFlags()` condiciona o incremento de `COURSE_SESSION_EPOCH_KEY` à presença de flags que `dismissCourseRecovery()` já apagou na linha anterior, enfraquecendo a barreira contra callbacks da mesma conta entre sessões consecutivas.

---

## 3. Recomendações Prioritárias de Confiabilidade

1. Corrigir imediatamente os 4 vetores de travamento (`AUD-P1-01`, `AUD-P1-03`, `AUD-P1-04`, `AUD-P1-13`).
2. Garantir timeouts explícitos em todas as chamadas `fetch()` do handshake PKCE (`AUD-P2-06`) e tratamento explícito de HTTP `429`/`5xx` com orientação de nova tentativa sem mascarar erros.
3. Corrigir a rotação incondicional de `COURSE_SESSION_EPOCH_KEY` (`AUD-P2-04`), a preservação de `credentialKey` em `updateSiteTokenBySiteId()` (`AUD-P2-01`) e o repasse de `siteUrl` em todas as rotas de recuperação (`AUD-P2-06`).
4. Centralizar um wrapper seguro de WebStorage com tratamento de `QuotaExceededError` (sem duplicar payloads grandes em `sessionStorage` e `localStorage` ao mesmo tempo, `AUD-P3-02`).
