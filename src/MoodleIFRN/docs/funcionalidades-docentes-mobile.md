# Funcionalidades Docentes Nativas — Moodle IFRN Mobile (`release/2.0.1`)

## 1. Identificação do ciclo

- **Repositório:** `https://github.com/suap-ava-suite/mobileapp-moodle`
- **Branch analisada:** `release/2.0.1`
- **Commit base inicial:** `7adcaba9a88f6cf886011956d718a6373a0a708e` (`feat(ifrn): atualiza Marketplace conforme Figma`)
- **Versão do Moodle Mobile:** `5.2.1` (`versioncode 52100`)
- **Stack confirmada:** Angular `20.3.18`, Ionic `8.8.1`, Cordova `13.0.0`, `cordova-android 15.1.0`, `cordova-ios 7.1.1`, TypeScript `5.9.3`, Jest `30.3.0`, Node `v22.17.0`
- **Auditoria detalhada (Fase 01):** [auditoria-funcionalidades-docentes-nativas.md](auditoria-funcionalidades-docentes-nativas.md)
- **Relatório de testes:** [testes-funcionalidades-docentes.md](testes-funcionalidades-docentes.md)

---

## 2. Arquitetura docente nativa identificada

O aplicativo institucional reutiliza integralmente os módulos nativos do Moodle Mobile 5.2.1 sem criar painel docente paralelo, formulário próprio de correção ou controle local de papéis:

1. **Autenticação e seleção de disciplina (fluxo preservado):**
   `Marketplace` → `Entrar no AVA` → `Autenticação SUAP (OAuth)` → `Painel AVA IFRN` (`/api/v1/diarios/`) → seleção da disciplina → validação via `core_enrol_get_users_courses` em `MoodleSiteService.performOpenCourseById` → `CoreCourseHelper.getAndOpenCourse(courseId)`.
2. **Isolamento multi-site:** `academico.ava.ifrn.edu.br` e `presencial.ava.ifrn.edu.br` mantêm sites, bancos SQLite, `CoreFilepool`, caches e registros offline independentes (`siteId`).
3. **Delegação de permissões 100% ao servidor Moodle:**
   - Abas do curso via `CoreCourseOptionsDelegate` (`CoreUserCourseOptionHandler`, `CoreGradesCourseParticipantsOptionHandler`, `AddonNotesCourseOptionHandler`).
   - Visão docente de tarefas via `mod_assign_get_submission_status` (`gradingsummary` + `canviewsubmission`), correção via `mod_assign_submit_grading_form` e offline via `AddonModAssignOffline` / `AddonModAssignSync`.
   - Edição de eventos de calendário via `AddonCalendarHelper.canEditEvents` + campo `event.canedit` retornado pelo Moodle.
   - Moderação e avaliação em fóruns via `mod_forum_get_forum_access_information`, `canpindiscussions`, `canlock` e `CoreRating`.
   - Nenhuma heurística `isProfessor` (por matrícula, cargo SUAP, e-mail ou ID de papel) existe ou foi introduzida.

---

## 3. Resumo por categoria das 18 funcionalidades

### 3.1 Disponíveis nativamente sem alterações funcionais (Classificação A / C / D já acessíveis)
- **F01 — Visualizar disciplinas (A):** Painel AVA exibe diários, coordenações e autoinscrições (incluindo disciplinas ocultas/não publicadas com selo próprio) e valida acesso real no Moodle via `core_enrol_get_users_courses`.
- **F02 — Visualizar conteúdos das disciplinas (A):** Seções, tópicos, arquivos, pastas, páginas, links, livros, vídeos, atividades e itens ocultos autorizados pelo servidor renderizam nos componentes nativos do curso (`CoreCourseContentsPage`).
- **F03 — Visualizar participantes da turma (D — acessível):** `CoreUserParticipantsPage` oferece listagem, pesquisa, paginação e abertura de perfil. Limitação nativa do Moodle Mobile 5.2.1: não possui filtro por grupo/papel nem exibe papéis diretamente na lista (somente no perfil).
- **F04 — Consultar perfil dos alunos (A):** `CoreUserProfilePage` e `CoreUserAboutPage` acessíveis a partir de Participantes, já estilizados em azul DSGOV (`#1351b4`).
- **F06 — Baixar trabalhos dos alunos (D — acessível):** Download e abertura individual via `<core-files [alwaysDownload]="true">`, `CoreFilepool` (`sites/<siteId>/filepool/`) e `CoreOpener`. Não há download em lote/ZIP nativo na versão 5.2.1.
- **F07 — Corrigir tarefas (D — acessível):** Fluxo nativo `submission-list` → `submission-review` → `edit-feedback-modal` suporta avaliação simples individual e em grupo (`applytoall`), comentários e feedback textual. Limitações nativas da 5.2.1: rubricas (`gradingform_rubric`), guias de avaliação (`gradingform_guide`) e múltiplos avaliadores só permitem edição abrindo no navegador (rubrica possui apenas visualização somente leitura); workflow de avaliação é somente leitura.
- **F08 — Atribuir notas às tarefas (D — acessível):** Salvamento nativo via `mod_assign_submit_grading_form` para notas numéricas e escalas. Limitações upstream da 5.2.1 (em `src/addons/mod/assign/`, fora do escopo de alteração): não envia `sendstudentnotifications`, não valida min/max no cliente antes do WS e `submitGrade()` não apresenta alerta se o WS retornar erro.
- **F10 — Consultar feedback das atividades (D — acessível):** Distingue comentários da entrega (`assignsubmission_comments` / `<core-comments>`, leitura/adição/exclusão/offline) de plugins de feedback (`comments` leitura/edição; `file` e `editpdf` somente leitura no app). `assignfeedback_offline` não existe na 5.2.1.
- **F12 — Adicionar anotações sobre estudantes (D — acessível):** Fluxo completo via `Participantes → Perfil → Anotações → +` (suporta tipos `personal`, `course`, `site`, exclusão e fila offline). Edição de anotação existente (`core_notes_update_notes`) não existe nativamente no Moodle Mobile 5.2.1.
- **F14 — Enviar mensagens aos alunos (D — acessível):** Acesso pelo ícone de mensagens no cabeçalho (`fas-comments`), pelo botão `Mensagem` no perfil do participante e pelas preferências no perfil. Limitações nativas: sem envio em massa nem criação ad-hoc de grupos.
- **F17 — Receber notificações de entregas (C — acessível no app, dependente de servidor/push):** Central de notificações (`fas-bell`) e preferências funcionam no código; push real depende de Airnotifier no Moodle, credenciais FCM/APNs e validação em dispositivo físico. Observação para homologação: `CoreSites.logout()` dispara `LOGOUT`, enquanto `CorePushNotificationsProvider` desregistra o token do dispositivo em `SITE_DELETED`.

### 3.2 Restauradas em `src/MoodleIFRN/` (Classificação B → restaurado acesso nativo)
- **F05 — Visualizar trabalhos entregues** e **F09 — Avaliar tarefas offline:** O cabeçalho institucional em contexto de atividade (`moodle-course.scss`) ocultava o `<ion-header>` nativo com o botão `openModuleSummary()`. Agora `IfrnCourseBreadcrumbComponent` repassa `[module]` para `IfrnCourseHeaderComponent`, que exibe **Informações da atividade** no menu `⋮ Outros` abrindo o `CoreCourseModuleSummaryComponent` nativo — restaurando **Sincronizar agora** (com detecção real de avaliações/entregas pendentes via `AddonModAssignOffline.hasAssignOfflineData`) e **Abrir no navegador** (essencial para rubricas/guias).
- **F11 — Consultar livro de notas (D + ajuste B no breadcrumb):** A aba nativa docente `grades-participants` (lista de participantes → notas individuais do aluno selecionado) já era acessível via `CoreGradesCourseParticipantsOptionHandlerService`, mas o breadcrumb exibia `Grades-participants`. Corrigido em `course-breadcrumb-bar.ts` para exibir **`Notas`**. *Limitação nativa mantida:* o relatório completo da turma em matriz (`gradereport_grader`) e a edição direta no livro de notas não existem no Moodle Mobile 5.2.1.
- **F15 — Participar de fóruns (D + restauração B da pesquisa):** Além de todas as ações nativas já acessíveis (listar/criar/responder/editar/excluir/anexos/avaliar posts/fixar/bloquear/favoritar/offline), foi restaurado **Pesquisar no fórum** no menu `⋮ Outros` dentro de atividades `mod_forum`, condicionado à disponibilidade real no servidor (`CoreSearchGlobalSearch.isEnabled()` + área `mod_forum-post`) e navegando para a rota nativa `forum/search`. Também detecta avaliações offline (`CoreRatingOffline.hasRatings`) no resumo da atividade. *Limitações nativas:* gerenciar assinaturas de discussões existentes, avaliação global do fórum (`grade_forum`), dividir/mover tópicos e modo encadeado não existem na 5.2.1.
- **F16 — Consultar calendário (B → restaurado):**
  1. `isCalendarCoursePath()` em `calendar-model.ts` passou a aceitar todas as abas legítimas do curso (`contents`, `participants`, `grades`, `grades-participants`, `notes`, `competencies`, `completion`, `overview`, `badges`), permitindo abrir o calendário sem erro de sessão a partir das abas docentes.
  2. `calendarEvent()` e `detail()` passaram a preservar `canEdit: event.canedit === true`, e o modal de detalhe (`course-calendar.component.{ts,html}`) + `IfrnCalendarNavigationService` passaram a exibir **Editar evento** quando autorizado pelo Moodle online, abrindo a rota nativa `calendar/edit/:eventId` e retomando a seleção ao voltar.
  3. *Contrato preservado:* o filtro `course.visible !== 0` em `calendar-data.service.ts` é exigido pelo teste preexistente `academic-calendar.test.cjs:226` e foi preservado sem enfraquecer testes.

### 3.3 Limitações institucionais preservadas por restrição de arquitetura ou contrato preexistente
- **F13 — Consultar anotações pessoais, institucionais e de curso (D / B parcial fora de escopo):** Visualização dos três níveis (`Anotações do site`, `Anotações do curso`, `Anotações pessoais`) e pull-to-refresh funcionam na aba `Anotações` do curso e no perfil do participante. Na aba do curso (`page-core-course-index`), a barra nativa com o ícone `fas-pen` (exclusão em lote) continua oculta por `moodle-course.scss:335`, pois expor `toggleDelete()` sem DOM patching exigiria alterar `src/addons/notes/` (proibido). O fluxo alternativo via `Participantes → Perfil → Anotações` mantém a barra nativa completa (adicionar, excluir e sincronizar).
- **F18 — Baixar materiais para acesso offline (D + bloqueio intencional IFRN preservado):** Downloads individuais de arquivos (`CoreFilepool`) e uso offline funcionam. As rotas `/storage` e botões de download em lote de curso/seção permanecem bloqueados intencionalmente pelo commit IFRN `8e3bd06d2` (`navigation.guard.ts:13-15`, `moodle-course.scss:106-120`) e protegidos por 2 testes em `course-navigation-races.test.cjs:70-89` (preservados conforme `AGENTS.md`).

### 3.4 Funcionalidades inexistentes nativamente / exclusivamente web no Moodle Mobile 5.2.1
- Correção por **Rubrica** e **Guia de avaliação** (edição somente via navegador web; visualização somente leitura de rubrica no app).
- **Relatório completo do Livro de Notas da turma** (`gradereport_grader`) e **edição direta de células do livro de notas**.
- **Edição de anotações** existentes (`core_notes_update_notes`).
- **Download em lote (ZIP)** de todas as entregas de uma tarefa.
- **Upload de arquivos de feedback** pelo docente (`assignfeedback_file`) e **anotação de PDF** (`assignfeedback_editpdf`).
- **Avaliação global de fórum** (`grade_forum`), divisão/movimentação de discussões e gerenciamento de assinatura em tópicos já criados.
- **Envio de mensagem em massa** para a turma e **filtro por grupo/papel** na lista de participantes.

---

## 4. Caminho de navegação, permissões e serviços nativos por funcionalidade

| ID | Caminho de navegação no app | Permissões / WS determinantes no Moodle | Serviços e componentes nativos |
|---|---|---|---|
| F01 | Painel AVA → aba Diários / Coordenações / Autoinscrições → card da disciplina | Matrícula real em `core_enrol_get_users_courses` | `MoodleSiteService`, `CoreCourseHelper.getAndOpenCourse`, `CoreCourses` |
| F02 | Disciplina → aba `Conteúdos` → seção → atividade/recurso | `core_course_get_contents`, `uservisible` | `CoreCourseContentsPage`, `CoreCourseModuleDelegate` |
| F03 | Disciplina → aba `Participantes` | `moodle/course:viewparticipants` (`core_enrol_get_enrolled_users`) | `CoreUserParticipantsPage`, `CoreUserCourseOptionHandler` |
| F04 | Disciplina → `Participantes` → tocar no aluno | `moodle/user:viewdetails` (`core_user_get_course_user_profiles`) | `CoreUserProfilePage`, `CoreUserAboutPage` |
| F05 | Disciplina → Tarefa → `Entregas` / lista por status (`Enviados`, `Precisa de avaliação`, etc.) | `mod/assign:grade` ou `mod/assign:viewgrades` (`mod_assign_get_submission_status`) | `AddonModAssignIndexComponent`, `AddonModAssignSubmissionListPage`, `AddonModAssign` |
| F06 | Tarefa → Entrega do aluno → anexo → baixar/abrir | Permissão de acesso ao `pluginfile.php` do contexto | `<core-files>`, `CoreFilepool`, `CoreOpener` |
| F07 | Tarefa → Entrega → aba `Nota` → `Editar` (ou `⋮ Outros → Informações da atividade → Abrir no navegador` para rubricas) | `mod/assign:grade` (`canviewsubmission`, `advancedgrading[0].method === 'simple'`) | `AddonModAssignSubmissionReviewPage`, `AddonModAssignEditFeedbackModalComponent` |
| F08 | Tarefa → Entrega → aba `Nota` → `Editar` → `Salvar` | `mod/assign:grade` (`mod_assign_submit_grading_form`) | `AddonModAssign.submitGradingForm`, `AddonModAssignOffline.submitGradingForm` |
| F09 | Sem conexão: salvar avaliação na Tarefa; reconectado: cron/pull-to-refresh ou `⋮ Outros → Informações da atividade → Sincronizar agora` | `mod/assign:grade` + sessão válida do site | `AddonModAssignOffline`, `AddonModAssignSync`, `CoreCourseModuleSummaryComponent` |
| F10 | Tarefa → Entrega → `Comentários da entrega` ou aba `Nota` (feedback textual/arquivos/PDF anotado) | `mod/assign:view`, `mod/assign:grade` | `AddonModAssignFeedbackCommentsComponent`, `AddonModAssignFeedbackFileComponent`, `AddonModAssignFeedbackEditPdfComponent`, `<core-comments>` |
| F11 | Disciplina → aba `Notas` (`grades-participants`) → tocar no aluno → notas do estudante | `moodle/grade:viewall` (`gradereport_user_get_access_information`) | `CoreGradesCourseParticipantsOptionHandlerService`, `CoreGradesCoursePage` |
| F12 | Disciplina → `Participantes` → perfil do aluno → `Anotações` → botão `+` | `moodle/notes:manage` (`core_notes_create_notes`) | `AddonNotesListPage`, `AddonNotesAddComponent`, `AddonNotesOffline` |
| F13 | Disciplina → aba `Anotações` (ou `Participantes` → perfil → `Anotações`) | `moodle/notes:view` (`core_notes_get_course_notes`) | `AddonNotesListPage`, `AddonNotes` |
| F14 | Cabeçalho (`fas-comments`) ou `Participantes` → perfil → `Mensagem` | Mensagens habilitadas + privacidade do destinatário (`core_message_*`) | `AddonMessages`, `AddonMessagesDiscussionPage` |
| F15 | Disciplina → Fórum → discussões / `+` / opções da discussão (`⋮`) / `⋮ Outros → Pesquisar no fórum` | `mod/forum:startdiscussion`, `replypost`, `pindiscussions`, `rate`, busca global | `AddonModForumIndexComponent`, `AddonModForumDiscussionPage`, `AddonModForumSearchPage`, `CoreRating` |
| F16 | Curso (qualquer aba) → `⋮ Outros → Calendário` (ou Painel → Perfil → Calendário) → evento → `Editar evento` | `core_calendar_get_allowed_event_types`, `event.canedit`, `core_calendar_submit_create_update_form` | `IfrnCourseCalendarComponent`, `IfrnCalendarNavigationService`, `AddonCalendarEditEventPage` |
| F17 | Cabeçalho (`fas-bell`) e Perfil → `Preferências do usuário → Preferências de notificação` | Airnotifier + FCM/APNs + preferências do usuário (`message_popup_*`) | `AddonNotifications`, `CorePushNotificationsProvider` |
| F18 | Dentro do recurso/atividade → baixar arquivo individual | Permissão de acesso ao recurso; `/storage` bloqueado por política IFRN | `CoreFilepool`, `CoreCourseModulePrefetchDelegate` |

---

## 5. Arquivos modificados e criados (100% em `src/MoodleIFRN/`)

| Arquivo | Natureza | Finalidade |
|---|---|---|
| `src/MoodleIFRN/moodle-course/course-breadcrumb-bar.ts` | Modificado | Mapeia rota docente `'grades-participants': 'Notas'` no breadcrumb (F11). |
| `src/MoodleIFRN/moodle-course/course-breadcrumb.html` | Modificado | Repassa `[module]="module"` para `<ifrn-course-header>` em atividades (F05/F09/F15). |
| `src/MoodleIFRN/moodle-course/course-header.html` | Modificado | Adiciona `Informações da atividade` e `Pesquisar no fórum` (condicionais ao contexto de atividade) no menu fallback `⋮ Outros`. |
| `src/MoodleIFRN/moodle-course/course-header.ts` | Modificado | Implementa `openModuleSummary()` (com detecção offline Assign/Forum e sync nativo) e `openForumSearch()` (com guarda multi-site e verificação de busca global). |
| `src/MoodleIFRN/academic-calendar/calendar-model.ts` | Modificado | Expande `isCalendarCoursePath()` para abas docentes (`participants`, `grades-participants`, `notes` etc.) e preserva `canEdit: event.canedit === true`. |
| `src/MoodleIFRN/academic-calendar/calendar-data.service.ts` | Modificado | Preserva `canEdit` no retorno de `detail()`. |
| `src/MoodleIFRN/academic-calendar/calendar-navigation.service.ts` | Modificado | Suporta saída `{ type: 'edit' }` navegando à rota nativa `calendar/edit/:eventId` nos modos curso e painel. |
| `src/MoodleIFRN/academic-calendar/course-calendar.component.ts` | Modificado | Adiciona `canEditEvent()` e `editEvent()` respeitando `canEdit`, `canCreate`, rede online e isolamento de site. |
| `src/MoodleIFRN/academic-calendar/course-calendar.component.html` | Modificado | Exibe botão `Editar evento` no modal de detalhe somente quando `canEditEvent(event)` é verdadeiro. |
| `src/MoodleIFRN/tests/teacher-native-features.test.cjs` | Criado | Suíte de regressão docente, estudante, vínculos mistos, multi-site e segurança (8 testes). |
| `src/MoodleIFRN/docs/auditoria-funcionalidades-docentes-nativas.md` | Criado | Relatório completo da Fase 01 (18 itens × 18 atributos). |
| `src/MoodleIFRN/docs/funcionalidades-docentes-mobile.md` | Criado | Documentação consolidada das funcionalidades docentes. |
| `src/MoodleIFRN/docs/testes-funcionalidades-docentes.md` | Criado | Relatório detalhado dos testes executados e pendências. |
| `src/MoodleIFRN/docs/progresso-projeto.html` | Atualizado | Registro cronológico do ciclo conforme `AGENTS.md`. |
| `src/MoodleIFRN/docs/continuidade-ia.html` | Atualizado | Registro de transferência da sessão conforme `AGENTS.md`. |

---

## 6. Matriz consolidada final (18 funcionalidades)

| ID | Funcionalidade | Suporte nativo | Acesso antes | Acesso depois | Permissão | Android | iOS | Offline | Evidência | Pendência |
|---|---|---|---|---|---|---|---|---|---|---|
| F01 | Visualizar disciplinas | Completo (A) | Acessível | Acessível (preservado) | `core_enrol_get_users_courses` | Compatível (estático) | Compatível (estático) | Parcial (cache Painel/Moodle) | Análise estática + teste automatizado (`teacher-native-features.test.cjs`) | Homologação em servidor real com perfil docente e misto |
| F02 | Visualizar conteúdos das disciplinas | Completo (A) | Acessível (sem resumo da atividade) | Acessível + resumo nativo restaurado | `core_course_get_contents` / `uservisible` | Compatível (estático) | Compatível (estático) | Sim (recursos baixados) | Análise estática + testes `course-breadcrumb`/`course-header` | Homologação física de itens ocultos docentes |
| F03 | Visualizar participantes da turma | Parcial (D: sem filtro grupo/papel nem papel na lista) | Acessível | Acessível (preservado) | `moodle/course:viewparticipants` | Compatível (estático) | Compatível (estático) | Cache leitura | Análise estática + guarda `ifrnMainMenuGuard` testada | Homologação física de pesquisa/paginação em turmas grandes |
| F04 | Consultar perfil dos alunos | Completo (A) | Acessível | Acessível (preservado) | `moodle/user:viewdetails` | Compatível (estático) | Compatível (estático) | Cache leitura | Análise estática + testes tema azul (`navigator-stored-params`) | Homologação física de campos públicos/privados no Moodle IFRN |
| F05 | Visualizar trabalhos entregues | Completo (A/B resumo) | Entregas acessíveis; `Informações da atividade` oculta | Entregas acessíveis + `Informações da atividade` restaurada | `mod/assign:grade` ou `mod/assign:viewgrades` | Compatível (estático) | Compatível (estático) | Sim (cache + pendências) | Análise estática + `teacher-native-features.test.cjs` | Homologação em laboratório/produção (leitura) com entregas reais e em grupo |
| F06 | Baixar trabalhos dos alunos | Parcial (D: individual; sem ZIP em lote) | Acessível | Acessível (preservado) | Acesso ao `pluginfile.php` do contexto | Compatível (`CoreFilepool`/`CoreOpener`) | Compatível (estático, `WKWebView`/QuickLook) | Sim (arquivos baixados) | Análise estática de `<core-files>` e `CoreFilepool` | Homologação física Android e iOS (PDF/DOCX/imagens) |
| F07 | Corrigir tarefas | Parcial (D: avaliação simples; rubrica/guia/múltiplos avaliadores só web) | Acessível (`submission-review`) | Acessível + `Abrir no navegador` restaurado no resumo | `mod/assign:grade` | Compatível (estático) | Compatível (estático) | Sim (avaliação simples) | Análise estática `src/addons/mod/assign/` + teste `openModuleSummary` | Homologação em laboratório (nunca alterar notas reais) |
| F08 | Atribuir notas às tarefas | Parcial (D: `mod_assign_submit_grading_form`; sem notificação ao aluno nem validação min/max no cliente) | Acessível | Acessível (preservado) | `mod/assign:grade` | Compatível (estático) | Compatível (estático) | Sim (fila `AddonModAssignOffline`) | Análise estática de `edit-feedback-modal.ts` e `assign.ts` | Homologação em laboratório com notas numéricas, zero, decimal, escala e erro WS |
| F09 | Avaliar tarefas offline | Parcial (D/B sync manual; PK `(assignid, userid)` sem `attemptnumber`) | Auto-sync/pull funcionavam; `Sincronizar agora` oculto | `Sincronizar agora` restaurado em `Informações da atividade` | `mod/assign:grade` | Compatível (SQLite por site) | Compatível (estático) | Sim (`AddonModAssignOffline`/`Sync`) | Análise estática + teste `teacher-native-features.test.cjs` (detecta pendência e chama `sync`) | Homologação física em modo avião, reinício do app, reconexão e logout |
| F10 | Consultar feedback das atividades | Parcial (D: `comments` editável; `file`/`editpdf` somente leitura; sem `assignfeedback_offline`) | Acessível | Acessível (preservado) | `mod/assign:view` / `mod/assign:grade` | Compatível (estático) | Compatível (estático) | Parcial (comentários e feedback textual) | Análise estática de plugins em `assign/feedback/` | Homologação em laboratório diferenciando comentário de entrega vs feedback |
| F11 | Consultar livro de notas | Parcial (D/B breadcrumb: lista de participantes → notas individuais; sem matriz da turma nem edição direta) | Acessível (breadcrumb `Grades-participants`) | Acessível com breadcrumb **`Notas`** | `moodle/grade:viewall` (`canviewallgrades`) | Compatível (estático) | Compatível (estático) | Cache leitura | Análise estática + teste `teacher-native-features.test.cjs` | Homologação física com professor e aluno misto |
| F12 | Adicionar anotações sobre estudantes | Parcial (D: criar/excluir; sem edição `core_notes_update_notes`) | Acessível via `Participantes → Perfil → Anotações → +` | Acessível (preservado) | `moodle/notes:manage` | Compatível (estático) | Compatível (estático) | Sim (`AddonNotesOffline`) | Análise estática de `src/addons/notes/` + `ifrnMainMenuGuard` | Homologação em laboratório nos 3 escopos (`personal`, `course`, `site`) |
| F13 | Consultar anotações pessoais, institucionais e de curso | Parcial (D/B parcial: visualização nos 3 níveis funciona; exclusão na aba do curso oculta por `moodle-course.scss`) | Leitura na aba e gestão completa via Perfil | Preservado (expor `toggleDelete` na aba exigiria alterar `src/addons/notes/`) | `moodle/notes:view` | Compatível (estático) | Compatível (estático) | Sim (cache + sync via perfil) | Análise estática de `notes/pages/list/` e `moodle-course.scss` | Decisão de produto se autoriza alteração fora de `src/MoodleIFRN/` para `toggleDelete` na aba do curso |
| F14 | Enviar mensagens aos alunos | Parcial (D: 1:1 e grupos existentes; sem envio em massa/criar grupo) | Acessível | Acessível (preservado) | Mensagens habilitadas no site + privacidade do destinatário | Compatível (estático) | Compatível (estático) | Sim (fila offline nativa) | Análise estática + `course-header.test.cjs` + `ifrnMainMenuGuard` | Homologação em laboratório (nunca enviar a usuários reais) |
| F15 | Participar de fóruns | Parcial (D/B pesquisa: sem gestão de assinatura existente, `grade_forum`, dividir/mover) | Discussões/moderação acessíveis; `Pesquisar no fórum` oculto | `Pesquisar no fórum` restaurado em `⋮ Outros` (se busca global ativa) + ratings offline no resumo | `mod/forum:*`, `CoreSearchGlobalSearch` | Compatível (estático) | Compatível (estático) | Sim (novos tópicos, respostas e ratings) | Análise estática + `teacher-native-features.test.cjs` | Homologação em laboratório (fixar, bloquear, avaliar, buscar e offline) |
| F16 | Consultar calendário | Completo (B corrigido; filtro `visible !== 0` mantido por contrato) | Bloqueado fora de `/contents`; sem `Editar evento` | Abre de todas as abas do curso + botão `Editar evento` respeitando `canedit` | `core_calendar_get_allowed_event_types` + `event.canedit` | Compatível (estático) | Compatível (estático) | Leitura em cache; criação/edição online | `academic-calendar.test.cjs` (23/23) + `teacher-native-features.test.cjs` | Homologação física + decisão de produto sobre cursos ocultos no seletor (`visible !== 0`) |
| F17 | Receber notificações de entregas | Dependente de servidor/push (C) | Central in-app e preferências acessíveis | Preservado | Airnotifier + FCM/APNs + preferências | Código compatível; push não validado fisicamente | Código compatível; APNs não validado | In-app em cache; push requer rede | Análise estática `src/addons/notifications/` e `pushnotifications.ts` | Homologação física push (foreground/background/logout/troca de conta) |
| F18 | Baixar materiais para acesso offline | Parcial (D + bloqueio intencional IFRN `/storage` preservado) | Download individual acessível; `/storage` bloqueado por `8e3bd06d2` | Preservado (2 contratos em `course-navigation-races.test.cjs`) | Acesso ao recurso; bloqueio IFRN em `navigation.guard.ts` | Individual compatível; lote bloqueado | Individual compatível; lote bloqueado | Sim (arquivos individuais baixados) | Análise estática + `course-navigation-races.test.cjs` | Decisão de produto se deseja reverter bloqueio `/storage` (alteraria testes existentes) |
