# Relatório de Testes — Funcionalidades Docentes Nativas (`release/2.0.1`)

## 1. Ambiente e linha de base

- **Branch:** `release/2.0.1`
- **Commit base:** `7adcaba9a88f6cf886011956d718a6373a0a708e` (`feat(ifrn): atualiza Marketplace conforme Figma`)
- **Worktree utilizado:** `C:\Users\T-GAMER\mobileapp-moodle-release-2.0.1`
- **Versões verificadas:** Node `v22.17.0`, Angular `20.3.18`, Ionic `8.8.1`, Cordova `13.0.0`, Moodle Mobile `5.2.1` (`52100`), TypeScript `5.9.3`, Jest `30.3.0`
- **Laboratório local (Seção 15):**
  - `docker`: **não instalado** na estação de trabalho.
  - Porta `127.0.0.1:8084`: **inativa** (`TcpTestSucceeded: False`).
  - Conta `prof-completo` / `docker-compose`: **0 referências** na branch `release/2.0.1`.
  - Consequência: testes que exigem servidor Moodle real em laboratório (escrita de notas, criação/edição real de eventos, envio de mensagens, anotações em servidor e notificações push em dispositivo físico) foram registrados como **pendentes de homologação**, sem resultados inventados e sem escrita em produção.

---

## 2. Comparação: linha de base vs pós-alterações

| Verificação | Linha de base (`7adcaba9a`) | Pós-alterações | Delta / Avaliação |
|---|---:|---:|---|
| Suíte Node `src/MoodleIFRN/tests/*.test.*js` | **712** testes (695 aprovados, **17 falhas pré-existentes**) em 84 arquivos | **720** testes (**703 aprovados**, **17 falhas pré-existentes**) em 85 arquivos | **+8 novos testes, +8 aprovados, 0 novas falhas** |
| Suíte focada afetada (`course-header`, `course-breadcrumb`, `course-banner-controls`, `academic-calendar`, `course-navigation-races`) | 39/39 aprovados | **39/39 aprovados** | **0 regressões** |
| Nova suíte docente (`teacher-native-features.test.cjs`) | — | **8/8 aprovados** | **100% aprovado** |
| TypeScript (`tsc -p tsconfig.app.json --noEmit`) | 0 erros (exit 0) | **0 erros (exit 0)** | **Aprovado** |
| Angular Template Compiler (`ngc -p tsconfig.app.json --noEmit`) | 0 erros (exit 0) | **0 erros (exit 0)** | **Aprovado** |
| Build Web (`ng build --configuration=development --no-progress`) | — | **0 erros (exit 0)** | **Aprovado** (sem alterar `src/assets/`) |
| ESLint nos 9 arquivos modificados | 5 erros + 50 avisos pré-existentes | **5 erros + 50 avisos pré-existentes, 0 novos erros** | **0 novos diagnósticos** |
| `git diff --check` nos arquivos da tarefa | — | **0 problemas** (único aviso em arquivo pré-existente não tocado) | **Aprovado** |

---

## 3. Detalhamento da nova suíte (`src/MoodleIFRN/tests/teacher-native-features.test.cjs`)

Todos os 8 testes utilizam exclusivamente dados fictícios (`docente_ficticio_01`, `usuario-misto`, `site-academico`, `site-presencial`) e executam os módulos TypeScript reais via `ts.transpileModule` + `vm`:

1. **F11 — Breadcrumb docente (`grades-participants`):** instancia `IfrnCourseBreadcrumbBarComponent` e comprova que `grades-participants` e `grades` resolvem para `Notas`, `participants` para `Participantes` e `notes` para `Anotações`.
2. **F05/F09 — Resumo nativo da atividade e sincronização offline:** comprova que fora de atividade (`moduleContext = false`) os itens extras não aparecem (preservando os 4 itens Figma `ellipses` no curso); dentro de `mod_assign`, `openModuleSummary()` abre `CoreCourseModuleSummaryComponent` com `hasOffline: true` detectado via `AddonModAssignOffline.hasAssignOfflineData`, dispara `prefetchHandler.sync(module, courseId)` ao receber `{ action: 'sync' }` e preserva `returnToPanel()`.
3. **F15 — Pesquisa nativa no fórum e ratings offline:** comprova que `forumSearchAvailable` só habilita quando `CoreSearchGlobalSearch.isEnabled()` e área `mod_forum-post` estão ativas; `openForumSearch()` navega para `forum/search` com `{ courseId, forumId }` no `siteId` ativo; `openModuleSummary()` sinaliza `hasOffline: true` com `CoreRatingOffline.hasRatings`; e desabilita automaticamente se a busca global estiver desligada no servidor.
4. **Multi-site (AVA Acadêmico ↔ AVA Presencial com mesmo `courseId`/`moduleId`):** comprova que trocar de site com promessa em andamento em `refreshForumSearchAvailability()` ou `openModuleSummary()` descarta respostas assíncronas obsoletas sem abrir modal nem vazar estado para o novo site, e que `loggedOut` oculta as ações imediatamente.
5. **F16 e vínculos mistos (mesmo usuário professor no curso 7 e estudante no curso 8):** comprova que `isCalendarCoursePath()` aceita todas as abas do curso (`contents`, `participants`, `grades`, `grades-participants`, `notes`, etc.) e rejeita outros cursos/rotas; que `calendarEvent()` deriva `canEdit` exclusivamente de `event.canedit === true`; que no curso 7 (docente) `canEditEvent` permite editar online, bloqueia offline e emite `{ type: 'edit', eventId: 50, courseId: 7 }`; e que no curso 8 (estudante) `canEditEvent` retorna `false` e `editEvent()` não navega.
6. **F16 — Navegação para editor nativo a partir da aba `Participantes`:** comprova que `IfrnCalendarNavigationService.open(7, 'Algoritmos')` em `/main/home/course/7/participants` abre o calendário, navega para `/main/home/calendar/edit/901` com `{ params: { courseId: 7 } }` e reabre o calendário com refresh ao voltar à aba de origem.
7. **F01 — Modelo do Painel AVA:** comprova preservação de cursos publicados/ocultos (`visible`/`published`) sem filtros exclusivos de estudantes ou heurística `isProfessor`.
8. **Segurança, arquitetura e templates Angular:** valida compilação de templates com `@angular/compiler` (`course-header.html`, `course-breadcrumb.html`, `course-calendar.component.html`), executa `ifrnMainMenuGuard` contra 12 rotas docentes nativas confirmando liberação (`true`), verifica que `moodle-course.scss` não oculta `submission-list`, `submission-review`, `forum/discussion` nem `participants`, e confirma ausência de `isProfessor`, `roleid ===`, `@ts-ignore` ou `@ts-nocheck` nos arquivos alterados.

---

## 4. Classificação das 17 falhas pré-existentes (inalteradas)

Comparação direta entre `baseline-release-201-node-tests.log` e `post-edit-release-201-node-tests.log` confirmou conjunto **100% idêntico** de 17 falhas pré-existentes na linha de base `7adcaba9a`:
- `not ok 70` — indicador nativo na aba ativa (`academic-progress`)
- `not ok 130`, `not ok 131` — tokens DSGOV acessibilidade/mensagens/notificações
- `not ok 279` — teste de reprodução de remoção de token sem sites confiáveis
- `not ok 356`, `358`, `359` — contratos P0.4 de patch em 2 arquivos (pré-existentes conforme `AGENTS.md`)
- `not ok 465`, `469`, `470`, `473` — mocks/testes de logout C, D e G e política de cookies
- `not ok 520`, `521` — paleta DSGOV em `mod_quiz`
- `not ok 661` — redirecionamento Gov.br
- `not ok 701`, `702`, `703` — patch `tabs-outlet.ts` em cópia limpa

Nenhuma dessas 17 falhas foi introduzida, modificada ou ocultada nesta tarefa.

---

## 5. Diagnósticos ESLint nos arquivos modificados

Comando executado:
`.\node_modules\.bin\eslint.cmd src/MoodleIFRN/moodle-course/course-breadcrumb-bar.ts src/MoodleIFRN/moodle-course/course-breadcrumb.html src/MoodleIFRN/moodle-course/course-header.ts src/MoodleIFRN/moodle-course/course-header.html src/MoodleIFRN/academic-calendar/calendar-model.ts src/MoodleIFRN/academic-calendar/calendar-data.service.ts src/MoodleIFRN/academic-calendar/calendar-navigation.service.ts src/MoodleIFRN/academic-calendar/course-calendar.component.ts src/MoodleIFRN/academic-calendar/course-calendar.component.html`

- **0 novos erros** após ajuste de consistência de aspas (`@stylistic/quote-props`) em `TAB_LABELS` de `course-breadcrumb-bar.ts`.
- Arquivos com **0 erros e 0 avisos:** `course-breadcrumb.html`, `calendar-navigation.service.ts`, `course-calendar.component.ts`, `course-calendar.component.html`.
- Erros pré-existentes mantidos fora das linhas alteradas: `header/header` e `@typescript-eslint/no-deprecated` em `course-breadcrumb-bar.ts`; `header/header` e `@angular-eslint/prefer-inject` em `course-header.ts`; `max-len` na linha 348 de `course-header.html`; avisos `jsdoc/*` pré-existentes em `calendar-data.service.ts`, `calendar-model.ts` e `course-breadcrumb-bar.ts`.

---

## 6. Testes pendentes (homologação em laboratório e dispositivo físico)

Os testes abaixo **não foram executados** por ausência de servidor Moodle de laboratório (porta 8084 / Docker ausentes) e ausência de validação física em Android/iOS nesta etapa:

1. **Laboratório Moodle (contas fictícias: estudante, professor com edição, professor sem edição, tutor, vínculo misto, sem autorização, sessão expirada, dois sites):**
   - F05/F06: abertura de entregas reais, entregas atrasadas, entregas em grupo e download/abertura de PDF/DOCX no Android e iOS.
   - F07/F08: atribuição e reconsulta no servidor de nota válida, zero, máxima, decimal, escala, fora dos limites, alteração de nota existente, feedback vazio/preenchido, clique duplo em salvar e falha WS.
   - F09: avaliação em modo avião, encerramento e reabertura do app, sincronização manual via `Informações da atividade → Sincronizar agora`, reconexão, falha de sincronização, logout e troca de conta com avaliação pendente.
   - F10: verificação visual de comentário de entrega vs feedback textual, arquivo de feedback e PDF anotado (`editpdf`).
   - F11: validação de `grades-participants` para professor e `grades` para estudante na mesma conta mista.
   - F12/F13: criação, visualização nos 3 níveis (`personal`, `course`, `site`) e exclusão de anotações.
   - F14: conversa 1:1 e em grupo em conta de laboratório, privacidade e bloqueios.
   - F15: criar/responder/editar/excluir tópico, anexos, fixar/bloquear, avaliar publicações, `Pesquisar no fórum` e fila offline.
   - F16: abrir calendário a partir de `Participantes`, `Notas` e `Anotações`, criar evento e editar evento existente (`Editar evento`) no modo curso e modo painel.
2. **Dispositivo físico Android e iOS:**
   - F17: notificações push (Airnotifier + FCM/APNs) em primeiro plano, segundo plano, após logout e após troca de conta.
   - F18: abertura sem conexão de arquivos previamente baixados e comportamento em recurso não baixado.
   - Compatibilidade iOS (`WKWebView`, safe areas, `CoreOpener`/QuickLook e navegação de retorno) — **validada apenas por análise estática neste ciclo**.
