# 02 — Auditoria de Qualidade Funcional e Integridade do Núcleo

**Referência ISO/IEC 25010:** Adequação Funcional (Completude, Correção e Apropriação Funcional)  
**Base verificada:** `release/2.0.1` (`c39deb2c5`) vs upstream Moodle Mobile `5.2.1` (`66f26caf4`)

---

## 1. Matriz de Avaliação dos Fluxos Funcionais

| Fluxo | Arquivos principais | Estado atual | Principais defeitos / lacunas confirmadas |
|---|---|---|---|
| **Inicialização do app** | `src/index.html`, `navigation/navigation.guard.ts`, `moodle-site.service.ts` | **Parcial** | `<html lang="en">` e `default_lang: "en"` geram tentativa de carga de idioma ausente no boot (`AUD-P1-16`); `main.js` carrega serviços pesados no arranque (`AUD-P1-11`). |
| **Marketplace** | `marketplace-ifrn/marketplace-ifrn.ts`, `.html` | **Bom com ressalvas** | Transição visual, detecção offline e recuperação de matrícula bem estruturados; banner de erro `ifrn_mobile_suap_error_v1` ressurge após já exibido (`AUD-P2-06`). |
| **Autenticação SUAP & Redirects OAuth** | `suap-entry.service.ts`, `painel-ava.service.ts`, `govbr-browser.service.ts`, `inappbrowser-load-error.ts` | **Risco Alto** | PKCE S256 com CSPRNG bem implementado, mas erro em `commit()` congela o Marketplace (`AUD-P1-03`), `AbortSignal.timeout` quebra iOS 16.0–16.3 no fallback legado (`AUD-P1-04`), fallback silencioso para WebView (`AUD-P1-08`) e divergência de domínios Gov.br (`AUD-P2-06`). |
| **Persistência de sessão** | `auth.service.ts`, `oauth-profile.ts`, `ifrn-session-isolation.ts`, `src/core/services/sites.ts` | **Risco Alto** | Bug em `updateSiteTokenBySiteId()` zera `credentialKey` (`AUD-P2-01`), P0.4 inativo no iOS (`AUD-P2-01`) e tokens/PII em `localStorage` (`AUD-P0-03`, `AUD-P0-04`). |
| **Painel AVA & Disciplinas** | `painel/painel.ts`, `painel-native.ts`, `painel-filters.ts`, `painel-course-teachers.ts` | **Bom com gargalos** | UI Angular `OnPush`/signals responsiva, filtros coerentes, foco nas gavetas tratado; docentes sofrem cascata N+1 sem cache (`AUD-P1-10`); `photoFailed` não reseta ao trocar URL (`AUD-P3-03`). |
| **Abertura de cursos (Acadêmico / Presencial)** | `painel.ts`, `moodle-site.service.ts`, `moodle-open-course.ts`, `open-native-course.ts` | **Risco Alto** | Isolamento de tentativa/AVA recente (`55b02a325`) protege contra erro tardio de curso A sobre curso B, **mas** Voltar durante preflight no Painel prende o usuário no overlay infinito (`AUD-P1-01`); `siteUrl` omitido em 3 rotas de recuperação (`AUD-P2-06`); `openCourse` faz `getUserCourses(false)` bloqueante (`AUD-P1-10`). |
| **Participantes, Competências, Notas, Atividades** | `src/core/features/course/`, `moodle-course/course-header.ts`, `course-breadcrumb-bar.ts`, `moodle-course.scss` | **Parcial** | Correção `param-N` automatizada (`patchNavigatorStoredParams`), porém ainda pendente validação física; breadcrumb de módulo volta apenas 1 nível em telas aninhadas e `CORE_COURSE_SELECT_TAB` não filtra por `siteId`/`courseId` (`AUD-P3-02`); abas mudam para EN enquanto breadcrumb permanece em PT-BR (`AUD-P0-05`). |
| **Retorno ao Painel AVA** | `navigation.guard.ts`, `moodle-site.service.ts`, `course-header.ts` | **Risco Alto** | Retorno normal do curso ao Painel funciona, mas `redirectToPainelAva()` trava quando a rota já é `/login/painel` (`AUD-P1-01`). |
| **Calendário Acadêmico** | `academic-calendar/`, `src/addons/calendar/`, `src/core/features/reminders/` | **Quebrado em 1 fluxo** | Deduplicação de lembretes implementada (`becb8937f`), mas **abrir atividade direta do Moodle (`mod_*`) pelo Calendário do Painel é bloqueado por `ifrnMainMenuGuard`** (`AUD-P1-02`); datas/rótulos presos a `pt-BR` (`AUD-P0-05`). |
| **Autoinscrição** | `painel-enrol/painel-enrol.ts`, `painel-ava.service.ts:1494-1657` | **Risco Alto** | Sem lease do InAppBrowser, espera 20s em sessão expirada, trunca páginas 2+ do catálogo, assume `ambienteId = 2` quando ausente (`AUD-P2-06`) e não verifica identidade antes do `POST` (`AUD-P0-02`). |
| **Troca de conta & Logout** | `painel.ts`, `moodle-site.service.ts`, `course-header.ts`, `auth.service.ts` | **Crítico** | Cookies do `InAppBrowser` não são limpos no logout (`AUD-P0-02`); `COURSE_SESSION_EPOCH_KEY` não rotaciona (`AUD-P2-04`); `switchSuapAccount()` não desloga `CoreSites` (`AUD-P2-04`); erro de logout deixa Painel vazio (`AUD-P2-06`). |
| **Preferências do usuário & Idioma** | `course-header.ts`, `ifrn-language.ts`, `painel-native.ts` | **Crítico** | Seletor de idioma existe apenas dentro do curso (ausente no Painel/Marketplace), não traduz telas IFRN (`AUD-P0-05`) e preferências de acessibilidade dessincronizam entre Painel e Curso (`AUD-P0-06`). |
| **Notificações** | `course-header.ts:25`, `config.xml`, `google-services.json`, `GoogleService-Info.plist`, `reminders.ts` | **Bloqueado (Push)** | Push notifications nativas **não operam em produção** porque `google-services.json` e `GoogleService-Info.plist` contêm credenciais vazias/placeholder ligadas a `com.moodle.moodlemobile` (`AUD-P0-01`). |
| **Acessibilidade** | `painel-native.ts`, `course-accessibility.ts`, `moodle-course.scss` | **Não Conforme** | Controles existem no Painel e Curso, mas estado dessincroniza, `dyslexia_friendly` falha no Painel/offline, `filter` duplo quebra `position: fixed` e Alto Contraste não estiliza gavetas do curso (`AUD-P0-06`, `AUD-P1-15`). |
| **Navegação interna (Ajuda / Perfil SUAP)** | `suap-profile-browser.service.ts`, `painel-help-links.ts` | **Risco Alto** | 6 links configurados com allowlist, mas 3 passam por `bit.ly` em WebView com cookies SUAP (`AUD-P2-03`) e compartilham cookies da conta anterior após logout (`AUD-P0-02`). |

---

## 2. Achados Funcionais Detalhados

### `AUD-P1-01` — Travamento no overlay `"Voltando ao Painel AVA…"` ao cancelar abertura de curso durante preflight
- **Severidade:** P1 — Alto
- **Arquivo e linha:** `src/MoodleIFRN/services_mobile/moodle-site.service.ts:957, 992-1024, 1618-1623, 1701-1706`; `src/MoodleIFRN/navigation/handoff-loading.ts:50, 71`; `src/core/services/navigator.ts:173-181`
- **Evidência:** `cancelCourseOpeningForPanelExit()` chama `this.hideNativeCourseHandoff()` e logo depois `this.redirectToPainelAva()`. Esse método chama `this.showNativeCourseHandoff(undefined, 'Voltando ao Painel AVA…')` (com `showCancel: false`) e dispara `void CoreNavigator.navigate('/login/painel', { reset: true, animated: false })`. Enquanto o app ainda está em `/login/painel` (fase `"Verificando sessão…"`), a navegação para a mesma rota é no-op — nenhum `NavigationEnd` nem `PainelPage.ionViewDidEnter()` é disparado — e o `finally` de `ensureSessionAndOpenCourse()` (L1703) suprime `hideNativeCourseHandoff()` quando `attempt.cancelled` é verdadeiro.
- **Causa raiz:** Re-exibição incondicional do overlay de retorno sem verificar se a rota atual já é `/login/painel` e sem aguardar/tratar retorno `false` de `CoreNavigator.navigate()`.
- **Impacto:** Estudante fica preso indefinidamente atrás de uma tela opaca sem botão Cancelar; só recupera encerrando o aplicativo à força.
- **Procedimento de reprodução:** No Painel AVA, tocar em um curso e pressionar o botão Voltar físico do Android enquanto o handoff exibe `"Verificando sessão…"` (antes de `/main/home/course/{id}` ativar).
- **Correção recomendada:** Em `redirectToPainelAva()`, se a rota atual já for `/login/painel`, chamar apenas `this.hideNativeCourseHandoff()` e retornar; caso contrário, aguardar `CoreNavigator.navigate(...)` e ocultar o overlay em `false`/erro.
- **Risco da correção:** Baixo (isolado em `moodle-site.service.ts`).
- **Teste necessário:** Teste de regressão em `course-back-during-opening.test.cjs` sem mockar `redirectToPainelAva`, verificando `overlay.visible === false` quando o usuário cancela ainda em `/login/painel`.

### `AUD-P1-02` — Calendário do Painel AVA não abre atividades Moodle (`mod_*`)
- **Severidade:** P1 — Alto
- **Arquivo e linha:** `src/MoodleIFRN/academic-calendar/calendar-navigation.service.ts:249-269`; `src/MoodleIFRN/navigation/navigation.guard.ts:8-65`; `src/MoodleIFRN/navigation/navigation-policy.ts:2-18`; `src/core/services/navigator.ts:595-628`
- **Evidência:** Ao clicar em um evento com atividade a partir do Calendário aberto no Painel (`/login/painel`), `CoreCourseModuleDelegate.openActivityPage()` chama `navigateToSitePath('mod_<tipo>/<courseId>/<cmId>')`. Como a rota atual não pertence a uma aba `/main/*`, `CoreNavigator` redireciona para `/main` com `{ params: { redirectPath: 'mod_...' } }`. `ifrnMainMenuGuard` avalia `isNativeMoodleLanding('/main') === true`, vê `isNativeCourseHandoffActive() === false` e `hasAuthenticatedPainel() === true`, redirecionando de volta para `/login/painel`. Além disso, `calendar-navigation.service.ts:250` adiciona `html.ifrn-course-context` e não o remove quando a navegação falha.
- **Causa raiz:** Conflito entre a proteção de landing do Moodle (`ifrnMainMenuGuard`) e o roteamento indireto via `/main?redirectPath=...` usado pelo núcleo quando a origem está fora de `/main`.
- **Impacto:** Botão "Ir à atividade" no Calendário do Painel falha sistematicamente para atividades do AVA ativo e deixa a classe de tema azul `ifrn-course-context` vazada no Painel.
- **Procedimento de reprodução:** Abrir qualquer curso → voltar ao Painel → abrir Perfil → Calendário → tocar em um evento vinculado a atividade do mesmo AVA → tocar para abrir a atividade.
- **Correção recomendada:** Navegar diretamente para `/main/home/<caminho>` (ou sinalizar explicitamente um handoff válido de atividade/calendário para o guard) e garantir limpeza de `ifrn-course-context` em caso de falha/cancelamento.
- **Risco da correção:** Baixo a médio (requer regressão em `academic-calendar.test.cjs` e `navigation.guard`).
- **Teste necessário:** Teste de integração combinando `IfrnCalendarNavigationService` + `ifrnMainMenuGuard` saindo de `/login/painel` para `mod_assign/<courseId>/<cmId>` e `calendar/edit/0`.

### `AUD-P1-03` — Erro em `commit()` após callback PKCE é engolido e congela o Marketplace
- **Severidade:** P1 — Alto
- **Arquivo e linha:** `src/MoodleIFRN/services_mobile/suap-entry.service.ts:678, 796-816, 842-851`
- **Evidência:** Na linha 796, `this.removePendingMobileAuth(state)` apaga `ifrn_mobile_suap_pkce_pending_v1` **antes** de `await this.commit()` (L800). No bloco `catch` (L803), `isCurrentAttempt()` exige `this.readPendingMobileAuth()?.state === state`, que sempre retorna `false` após a linha 796 — descartando a exceção sem chamar `failMobileLogin()`, `CoreAlerts.showError()` ou `endNativeSuapEntry()`.
- **Causa raiz:** Limpeza prematura do marcador de tentativa antes da conclusão da gravação atômica de sessão/dashboard.
- **Impacto:** Qualquer falha em `commit()` (ex.: `QuotaExceededError` em `localStorage`/`sessionStorage` ou perda de dados no staging) trava o estudante na tela de transição de login sem feedback.
- **Procedimento de reprodução:** Simular `QuotaExceededError` em `localStorage.setItem` durante `SuapEntryService.commit()` após retorno válido do callback PKCE.
- **Correção recomendada:** Remover `MOBILE_SUAP_PENDING_KEY` apenas após `await this.commit()` concluir com sucesso (ou validar a tentativa ativa via `this.mobileAuthAttempts.isCurrent(attemptId, state)`).
- **Risco da correção:** Baixo.
- **Teste necessário:** Regressão em `suap-mobile-auth-handoff.test.cjs` simulando exceção em `commit()` e verificando emissão de `IFRN_SUAP_MOBILE_AUTH_FAILED` e desbloqueio do Marketplace.

### `AUD-P1-14` — Drift de 6 arquivos em `src/core/` e `src/addons/` fora de `patch-moodle-ifrn.js`
- **Severidade:** P1 — Alto
- **Arquivo e linha:**
  - `src/addons/calendar/pages/edit-event/edit-event.html` (commit `becb8937f`)
  - `src/addons/calendar/pages/edit-event/edit-event.ts` (commit `becb8937f`)
  - `src/addons/calendar/services/calendar.ts` (commit `becb8937f`)
  - `src/core/features/reminders/services/reminders.ts` (commit `becb8937f`)
  - `src/core/directives/collapsible-header.ts` (commit `becb8937f`)
  - `src/core/guards/redirect.ts` (58 linhas de whitespace/formatação vs `v5.2.x`)
  - Adicionalmente fora de `src/core`/`src/addons`: `gulpfile.js`, `src/main.ts`, `src/polyfills.ts`, `config.xml`, `moodle.config.json`.
- **Evidência:** `git diff --stat v5.2.x..HEAD -- src/core src/addons` lista **21 arquivos modificados**; a inspeção de `src/MoodleIFRN/patch-moodle-ifrn.js` confirma cobertura automatizada de apenas **15** deles.
- **Causa raiz:** Correções recentes (`becb8937f`) foram aplicadas diretamente em `src/core/` e `src/addons/` sem registro correspondente em `patch-moodle-ifrn.js` ou em manifesto versionado em `src/MoodleIFRN/patches/`.
- **Impacto:** Na próxima atualização do Moodle Mobile, a deduplicação de lembretes de calendário, o layout simplificado de edição de evento e a correção de salto do `collapsible-header` serão silenciosamente perdidos ou gerarão conflitos difíceis de rastrear.
- **Procedimento de reprodução:** Comparar `git diff --name-only v5.2.x..HEAD -- src/core src/addons` contra os arquivos manipulados em `src/MoodleIFRN/patch-moodle-ifrn.js`.
- **Correção recomendada:** Automatizar os 5 ajustes funcionais de `becb8937f` via patches versionados (com manifesto SHA-256 e teste idempotente) ou funções dedicadas em `patch-moodle-ifrn.js`, e reverter o diff somente-espaçamento de `src/core/guards/redirect.ts` na próxima oportunidade autorizada.
- **Risco da correção:** Baixo (somente automação de patch e testes).
- **Teste necessário:** Teste automatizado de idempotência verificando que todos os arquivos de `src/core/` e `src/addons/` divergentes de `v5.2.x` possuem cobertura declarada em `patch-moodle-ifrn.js` ou `src/MoodleIFRN/patches/`.

---

## 3. Resumo dos Demais Achados Funcionais (P2–P3)

- **`AUD-P2-06` (Estabilidade/Funcionalidade):** Banner obsoleto `ifrn_mobile_suap_error_v1` não removido ao receber evento (`marketplace-ifrn.ts:178-193`); `siteUrl` omitido em navegações de recuperação (`moodle-site.service.ts:1192,3158,3173`), caindo no padrão Presencial mesmo para cursos do Acadêmico; `enrolCourse()` sem lease, aguardando 20s em sessão expirada, truncando dashboards paginados e assumindo `ambienteId = 2` (`painel-ava.service.ts:1494-1605`, `painel.ts:603`); divergência Gov.br `*.gov.br` vs `sso.acesso.gov.br` (`painel-ava.config.ts:66-75` vs `govbr-browser.service.ts:50-73`).
- **`AUD-P3-02` (Breadcrumb / Atividades aninhadas):** Em `course-breadcrumb-bar.ts:190-202,247-301`, clique no título da disciplina dentro de atividade aninhada (ex.: Curso → Fórum → Discussão) chama `CoreNavigator.back()` uma única vez (parando no Fórum), dispara `CORE_COURSE_SELECT_TAB` sem `siteId`/`courseId` e não trata rejeição de `CoreCourseHelper.openCourse` em `onItemClick()`.
- **`AUD-P4-02` (Documentação defasada):** `arquitetura-e-arquivos-criticos.html:58` ainda afirma que `open-native-course.ts` envia `params: { course }`, mas o código atual já navega apenas pelo ID; `problemas-conhecidos.html:33` ainda cita `p0.4-session-isolation.patch` (12 arquivos), substituído por `p0.4-session-quarantine.patch` (2 arquivos).
