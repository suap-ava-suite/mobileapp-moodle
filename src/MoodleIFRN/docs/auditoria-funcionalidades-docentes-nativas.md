# Auditoria Técnica — Funcionalidades Docentes Nativas do Moodle Mobile (`release/2.0.1`)

## 1. Metadados da auditoria e linha de base

- **Data da auditoria:** 14/12/2026
- **Branch de referência analisada:** `release/2.0.1` (alinhada a `origin/release/2.0.1`)
- **Commit inicial (`HEAD`):** `7adcaba9a88f6cf886011956d718a6373a0a708e` (`feat(ifrn): atualiza Marketplace conforme Figma`)
- **Worktree da release:** `C:\Users\T-GAMER\mobileapp-moodle-release-2.0.1` (preservados 2 arquivos locais pré-existentes de documentação Markdown: `Como_rodar_Moodle_IFRN_Mobile.md` e `TESTAR-COMPATIBILIDADE-IOS.md`). O checkout principal (`c:\Users\T-GAMER\mobileapp-moodle`) encontra-se na branch `test/ifrn-unit-regression` (`ff5eef640`) com 257 caminhos locais modificados/não rastreados e foi preservado integralmente sem troca de branch.
- **Remoto:** `origin https://github.com/suap-ava-suite/mobileapp-moodle.git`
- **Versões efetivas confirmadas em `package.json` e `moodle.config.json`:**
  - Moodle Mobile: `5.2.1` (`versioncode: 52100`, `app_id: com.moodle.moodlemobile`)
  - Angular: `20.3.18` (CLI/Build `20.3.22`)
  - Ionic: `@ionic/angular 8.8.1`, `@ionic/cli 7.2.1`, `@ionic/cordova-builders 12.3.0`
  - Cordova: `13.0.0`, `cordova-android 15.1.0`, `cordova-ios 7.1.1`
  - TypeScript: `5.9.3`, Jest: `30.3.0`, Node.js em execução: `v22.17.0`
- **Ambiente de laboratório (Seção 15):**
  - `docker`: não instalado/indisponível no PATH do host.
  - Porta `127.0.0.1:8084`: inacessível (`TcpTestSucceeded: False`).
  - Conta `prof-completo` e configurações de laboratório na branch `release/2.0.1`: inexistentes (0 ocorrências em arquivos da branch).
  - Testes automatizados serão executados sobre a infraestrutura Node existente em `src/MoodleIFRN/tests/` com dados fictícios; homologação em servidor Moodle real permanece pendente.
- **Linha de base antes das alterações (em `release/2.0.1`, `7adcaba9a`):**
  - Suíte Node (`src/MoodleIFRN/tests/*.test.*js`, 84 arquivos): **712 testes** — **695 aprovados**, **17 reprovados pré-existentes**, 0 cancelados, 0 ignorados.
    - Falhas pré-existentes registradas: `academic-progress` (1), `course-menu-dsgov-colors` (2), `course-trusted-sites` (1), `p04-session-quarantine-patch` (3), `painel-login-after-course` (1), `painel-logout-transition` (3: testes C, D, G), `quiz-dsgov-colors` (2), `suap-govbr-routing` (1), `tabs-outlet-patch` (3).
  - TypeScript (`tsc -p tsconfig.app.json --noEmit`): **0 erros** (código de saída 0).

---

## 2. Legenda de classificações e níveis de validação

### Classificação de suporte
- **A** — Já existe nativamente e está acessível.
- **B** — Existe nativamente, mas está oculto ou inacessível pela personalização IFRN.
- **C** — Existe nativamente, mas depende de permissões, configuração do servidor ou plugin.
- **D** — Existe parcialmente no Moodle Mobile.
- **E** — Disponível somente por redirecionamento web.
- **F** — Não existe suporte nativo nesta versão.
- **G** — Não foi possível confirmar com as evidências disponíveis.

### Nível de validação nesta fase (Fase 01 — somente leitura)
- Todas as evidências de código desta auditoria possuem nível **Confirmado por análise estática** (e **Pendente de homologação** em dispositivo físico e servidor Moodle real com conta docente).

---

## 3. Matriz consolidada das 18 funcionalidades

| ID | Funcionalidade | Classificação (antes) | Nível de validação | Resumo objetivo da interferência IFRN / suporte nativo |
|---|---|---|---|---|
| F01 | Visualizar disciplinas | **A** *(com dependência C do backend do Painel)* | Confirmado por análise estática · Pendente de homologação | Painel AVA consome `/api/v1/diarios/` e valida matrícula via `core_enrol_get_users_courses`, sem filtro exclusivo de estudantes. `praticas` e `reutilizaveis` são baixadas no script mas não têm aba própria no Painel. |
| F02 | Visualizar conteúdos das disciplinas | **A** *(com impacto parcial B na info da atividade)* | Confirmado por análise estática · Pendente de homologação | Seções, tópicos, subseções, recursos, atividades e conteúdos ocultos (`visible=0, uservisible=true`) funcionam nativamente. `moodle-course.scss:356` oculta `> ion-header` das atividades, escondendo `openModuleSummary()`. |
| F03 | Visualizar participantes da turma | **D** | Confirmado por análise estática · Pendente de homologação | Aba `Participantes` acessível com listagem, busca, paginação e abertura de perfil. Moodle Mobile 5.2.1 não possui filtro por grupo/papel nem exibe papéis na listagem (somente no perfil). |
| F04 | Consultar perfil dos alunos | **A** | Confirmado por análise estática · Pendente de homologação | `CoreUserProfilePage` e `CoreUserAboutPage` acessíveis pelos participantes/atividades, com tema azul DSGOV preservado. |
| F05 | Visualizar trabalhos entregues | **A** *(com impacto parcial B na info da atividade)* | Confirmado por análise estática · Pendente de homologação | `AddonModAssignIndexComponent`, `SubmissionListPage` e `SubmissionReviewPage` acessíveis nativamente. Em `addon-mod-assign-index`, `openModuleSummary()` fica oculto por `moodle-course.scss:356`. |
| F06 | Baixar trabalhos dos alunos | **A** | Confirmado por análise estática · Pendente de homologação | Download e abertura individual via `<core-files>` + `CoreFilepool` + `CoreOpener` acessíveis e isolados por `siteId`. Não há download em lote ZIP nativo. |
| F07 | Corrigir tarefas | **D** | Confirmado por análise estática · Pendente de homologação | Avaliação direta simples, comentários de feedback, metas, grupos e avaliação anônima existem e estão acessíveis. Rubricas, guias de avaliação, múltiplos avaliadores e mudança de workflow não são editáveis no app (somente leitura/abrir no navegador). |
| F08 | Atribuir notas às tarefas | **D** | Confirmado por análise estática · Pendente de homologação | Usa `mod_assign_submit_grading_form` (`mod_assign_save_grade` não existe na 5.2.1). Notas numéricas/escalas/tentativas/grupos existem; sem controle de `sendstudentnotifications`, sem validação cliente de intervalo min/max e bug upstream sem `catch` de alerta em `submitGrade()`. |
| F09 | Avaliar tarefas offline | **B** *(com limitação parcial D)* | Confirmado por análise estática · Pendente de homologação | Persistência offline SQLite (`addon_mod_assign_submissions_grading`) e sincronização automática existem, mas o botão nativo `Sincronizar agora` (em `CoreCourseModuleSummaryComponent`) está oculto em `mod_assign` pelo `> ion-header { display: none !important }` de `moodle-course.scss:356`. |
| F10 | Consultar feedback das atividades | **D** | Confirmado por análise estática · Pendente de homologação | Comentários de entrega e comentários de feedback permitem leitura e edição; `assignfeedback_file` e `assignfeedback_editpdf` são somente leitura; `assignfeedback_offline` não existe. |
| F11 | Consultar livro de notas | **D** *(com impacto B no breadcrumb docente)* | Confirmado por análise estática · Pendente de homologação | Aba `Notas` docente (`grades-participants`) e perfil → `Notas` funcionam para consulta individual por aluno. Não existe planilha/matriz da turma nem edição direta do livro de notas. `course-breadcrumb-bar.ts` não mapeava `grades-participants` em `TAB_LABELS`. |
| F12 | Adicionar anotações sobre estudantes | **A** | Confirmado por análise estática · Pendente de homologação | Acessível via `Participantes → Perfil do aluno → Anotações → botão +`. Não existe adição direta pela aba geral do curso nem em lote. |
| F13 | Consultar anotações pessoais, institucionais e de curso | **B** *(com limitação D: sem edição nativa)* | Confirmado por análise estática · Pendente de homologação | Aba `Anotações` visível com os 3 níveis (`site`, `course`, `personal`). Porém na aba do curso `moodle-course.scss:335` oculta o `<ion-toolbar>` nativo onde ficam o botão excluir (`fas-pen`) e `Sincronizar agora` (acessíveis quando aberto via perfil do aluno). Edição (`core_notes_update_notes`) não existe nativamente. |
| F14 | Enviar mensagens aos alunos | **A** | Confirmado por análise estática · Pendente de homologação | Acessível pelo cabeçalho do curso (`fas-comments`), perfil do participante (`Mensagem`) e preferências de mensagens. Sem envio em massa nem criação ad-hoc de grupos. |
| F15 | Participar de fóruns | **B** *(com limitação D)* | Confirmado por análise estática · Pendente de homologação | Discussões, respostas, edição/exclusão, anexos, avaliação por notas/ratings, fixar/trancar/favoritar e offline existem e funcionam. Porém `moodle-course.scss:356` oculta `> ion-header` em `page-addon-mod-forum-index`, escondendo **Pesquisar no fórum** (`fas-magnifying-glass`) e **Informações/Sincronizar** (`openModuleSummary()`). Sem avaliação do fórum inteiro nem gestão de assinaturas. |
| F16 | Consultar calendário | **B** | Confirmado por análise estática · Pendente de homologação | Calendário institucional funciona no Painel e na aba Conteúdo do curso com `Novo evento`, mas: (1) `isCalendarCoursePath` bloqueia abertura a partir das abas `Participantes`, `Notas` (`grades`/`grades-participants`) e `Anotações`; (2) não expõe edição de eventos existentes quando o Moodle retorna `canedit: true`; (3) `calendar-data.service.ts` filtra `course.visible !== 0` (contrato testado em `academic-calendar.test.cjs:226`). |
| F17 | Receber notificações de entregas | **C** | Confirmado por análise estática · Pendente de homologação | Notificações internas (`fas-bell`) e preferências estão acessíveis no cabeçalho do curso; `AddonModAssignPushClickHandlerService` existe no código. Entrega push depende de Airnotifier/FCM/APNs no servidor e build assinado, pendente de validação física. |
| F18 | Baixar materiais para acesso offline | **B** *(bloqueio intencional IFRN `8e3bd06d2`)* | Confirmado por análise estática · Pendente de homologação | Download individual de arquivos (`CoreFilepool`) funciona normalmente. Interface de download de curso/seção/armazenamento (`/storage`, `fas-cloud-arrow-down`, `addon-storagemanager-settings-handler`) está bloqueada intencionalmente por `navigation.guard.ts:13-15`, `moodle-course.scss:106-120` e travada pelos testes `course-navigation-races.test.cjs:70-89`. Sem cancelamento nativo de download em andamento. |

---

## 4. Auditoria detalhada por funcionalidade (F01 a F18)

### F01 — Visualizar disciplinas

1. **Nome:** Visualizar disciplinas
2. **Status:** **A** (com dependência **C** do contrato de `/api/v1/diarios/` do Painel AVA para tipos de sala e cursos encerrados) · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:**
   - Nativos: `src/core/features/courses/courses.module.ts`, `src/core/features/courses/services/courses.ts`, `src/core/features/courses/services/courses-helper.ts`, `src/core/features/courses/pages/my/my.ts`, `src/core/features/courses/pages/list/list.ts`, `src/addons/block/myoverview/components/myoverview/myoverview.ts`.
   - IFRN: `src/MoodleIFRN/services_mobile/painel-ava.config.ts`, `src/MoodleIFRN/services_mobile/painel-ava.service.ts`, `src/MoodleIFRN/services_mobile/painel-courses.ts`, `src/MoodleIFRN/painel/painel-native-model.ts`, `src/MoodleIFRN/painel/painel-filters.ts`, `src/MoodleIFRN/painel/painel-native.ts`, `src/MoodleIFRN/painel/painel.ts`, `src/MoodleIFRN/services_mobile/moodle-site.service.ts`.
4. **Classes responsáveis:** `CoreCoursesProvider`, `CoreCoursesHelperProvider`, `PainelAvaService`, `PainelPage`, `PainelNativeComponent`, `MoodleSiteService`.
5. **Métodos responsáveis:** `CoreCoursesProvider.getUserCourses()`, `CoreCoursesProvider.getCoursesAdminAndNavOptions()`, `PainelAvaService.authenticateWithBrowser()`, `buildNativePainelModel()`, `filterPainelCourses()`, `MoodleSiteService.ensureSessionAndOpenCourse()`, `MoodleSiteService.performOpenCourseById()`.
6. **Componentes responsáveis:** `PainelPage` (`page-painel`), `PainelNativeComponent` (`ifrn-painel-native`), `CoreCoursesMyPage` (substituído pelo guard na navegação IFRN).
7. **Rotas existentes:** `/login/painel` (Painel AVA IFRN), `/login/moodle-open-course` (ponte), `/main/home/course/:courseId` (curso nativo). Rotas nativas `/main/home/dashboard`, `/main/home/mycourses`, `/main/courses/list` redirecionam para `/login/painel` via `ifrnMainMenuGuard`.
8. **Serviços utilizados:** `PainelAvaService`, `MoodleSiteService`, `CoreCourses`, `CoreSites`.
9. **Web Services utilizados:** Painel AVA `GET https://ava.ifrn.edu.br/api/v1/diarios/?q=&situacao=inprogress&...` + `GET /api/v1/progresso/`; Moodle `core_enrol_get_users_courses`, `core_course_get_user_navigation_options`, `core_course_get_user_administration_options`, `core_course_get_courses_by_field`.
10. **Requisitos de permissão:** Autorização final validada pelo Moodle em `core_enrol_get_users_courses` dentro de `MoodleSiteService.performOpenCourseById()` (`moodle-site.service.ts:2269-2300`), que rejeita qualquer `courseId` ausente nas matrículas do usuário no ambiente correto (`academico.ava.ifrn.edu.br` ou `presencial.ava.ifrn.edu.br`). Cursos ocultos (`visible === 0`) só são retornados pelo Moodle a usuários com `moodle/course:viewhiddencourses`.
11. **Disponibilidade offline:** Painel lê snapshot autenticado da sessão (`PainelAvaService.getDashboard()`); cursos Moodle usam cache WS `mmCourses:usercourses` (`CoreCacheUpdateFrequency.RARELY`).
12. **Caminho de acesso na interface atual:** `Marketplace → Entrar no AVA → Login SUAP → Painel AVA (abas Diários / Salas de coordenação / Cursos com autoinscrição) → toque no cartão → Curso nativo Moodle`.
13. **Caminho de acesso no Moodle original:** Aba inferior `Meus cursos` (`CoreCoursesMyPage`) ou `Painel` (`CoreCoursesDashboardPage`).
14. **Interferências da personalização IFRN:**
    - Nenhum filtro exclusivo de estudantes exclui docentes em `buildNativePainelModel()` nem em `performOpenCourseById()`. O filtro de situação inclui `unpublished` (`Não publicados`) e os cartões exibem o selo `Não publicado` (`publicationStatus === 'unpublished'`).
    - `PAINEL_COURSES_SCRIPT` coleta cinco categorias (`diarios`, `coordenacoes`, `praticas`, `autoinscricoes`, `reutilizaveis`), mas `buildNativePainelModel()` mapeia apenas as três abas do layout Figma (`diarios`, `coordenacoes`, `autoinscricoes`).
    - `PAINEL_AVA_CONFIG.diariosQuery` envia `situacao=inprogress` por padrão.
    - Fallback textual `'Estudante'` quando o nome do perfil ainda não foi resolvido (`painel-native-model.ts:371`, `course-header.ts:81`).
15. **Alteração mínima necessária:** Nenhuma alteração funcional obrigatória na arquitetura do Painel para F01 (não criar aba/dashboard docente paralelo). Garantir cobertura de testes com cursos docentes publicados e não publicados em AVA Acadêmico e Presencial e vínculos mistos.
16. **Testes existentes:** `painel-courses.test.mjs`, `painel-course-mapping.test.mjs`, `painel-filters.test.cjs`, `painel-angular-native.test.cjs`, `course-session-opening.test.cjs`, `course-saved-session.test.cjs`.
17. **Testes necessários:** Professor com cursos publicados e `visible: 0` nos dois AVAs; usuário com vínculos mistos (docente no curso A, estudante no curso B); isolamento de IDs numéricos idênticos entre Acadêmico e Presencial; rejeição de curso não autorizado pelo Moodle.
18. **Limitações encontradas:** Salas retornadas em `praticas`/`reutilizaveis` ou diários fora de `situacao=inprogress` dependem do contrato do backend `/api/v1/diarios/` e do escopo visual de 3 abas do Painel. O app Moodle Mobile também não permite criar/editar configurações de cursos.

---

### F02 — Visualizar conteúdos das disciplinas

1. **Nome:** Visualizar conteúdos das disciplinas
2. **Status:** **A** (com impacto parcial **B** no acesso ao resumo/informações da atividade em `> ion-header`) · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:**
   - Nativos: `src/core/features/course/pages/index/index.{ts,html}`, `src/core/features/course/pages/contents/contents.{ts,html}`, `src/core/features/course/components/course-format/course-format.{ts,html}`, `src/core/features/course/components/course-section/course-section.{ts,html}`, `src/core/features/course/components/module/module.{ts,html}`, `src/core/features/course/components/module-info/core-course-module-info.html`, `src/core/features/course/components/module-summary/module-summary.{ts,html}`, `src/core/features/course/services/course.ts`, `src/core/features/course/services/course-helper.ts`.
   - IFRN: `src/MoodleIFRN/moodle-course/course-header.{ts,html}`, `src/MoodleIFRN/moodle-course/course-menu.{ts,html}`, `src/MoodleIFRN/moodle-course/course-breadcrumb.{ts,html}`, `src/MoodleIFRN/moodle-course/moodle-course.scss`.
4. **Classes responsáveis:** `CoreCourseIndexPage`, `CoreCourseContentsPage`, `CoreCourseFormatComponent`, `CoreCourseSectionComponent`, `CoreCourseModuleComponent`, `CoreCourseModuleSummaryComponent`, `CoreCourseProvider`, `CoreCourseHelperProvider`.
5. **Métodos responsáveis:** `CoreCourseProvider.getSections()`, `getModule()`, `getModuleContents()`, `CoreCourseHelperProvider.canUserViewModule()`, `canUserViewSection()`, `isModuleStealth()`, `CoreCourseModuleDelegate.openActivityPage()`.
6. **Componentes responsáveis:** `CoreCourseFormatComponent`, `CoreCourseSectionComponent`, `CoreCourseModuleComponent`, `CoreCourseModuleInfoComponent`, `IfrnCourseHeaderComponent`, `IfrnCourseMenuComponent`, `IfrnCourseBreadcrumbComponent`.
7. **Rotas existentes:** `/main/:tab/course/:courseId/contents`, `/main/:tab/course/:courseId/summary`, `/main/:tab/mod_<tipo>/:courseId/:cmId`.
8. **Serviços utilizados:** `CoreCourse`, `CoreCourseHelper`, `CoreCourseFormatDelegate`, `CoreCourseModuleDelegate`, `CoreCourseOptionsDelegate`.
9. **Web Services utilizados:** `core_course_get_contents` (com `includestealthmodules: true`), `core_course_get_course_module`, `core_completion_get_activities_completion_status`, `core_block_get_course_blocks`, `core_course_view_course`.
10. **Requisitos de permissão:** Controlado pelo servidor via `visible`, `uservisible`, `visibleoncoursepage` e `availabilityinfo` retornados por `core_course_get_contents`. Docentes com `moodle/course:viewhiddenactivities` recebem `visible: 0, uservisible: true` e visualizam selo `Oculto para estudantes` podendo abrir o conteúdo.
11. **Disponibilidade offline:** Cache WS + tabelas SQLite `course_status`, `course_viewed_modules`, `course_manual_completion`, `course_activity_log` (`CoreCourseOfflineProvider`, `CoreCourseSyncProvider`).
12. **Caminho de acesso na interface atual:** `Painel AVA → Disciplina → Aba Curso/Conteúdo → Seções/Tópicos/Subseções → Recursos e Atividades`. Índice lateral e Gaveta de blocos disponíveis em `⋮ Outros`.
13. **Caminho de acesso no Moodle original:** Mesma estrutura (`CoreCourseIndexPage` → `contents`), com FAB de índice, botão lateral de blocos e `fas-circle-info` no cabeçalho de cada atividade.
14. **Interferências da personalização IFRN:**
    - Visualização de seções, tópicos, arquivos, pastas, páginas, links, livros, vídeos, atividades e itens ocultos **não é bloqueada** pela personalização IFRN.
    - **Interferência identificada:** `moodle-course.scss:356-359` aplica `> ion-header { display: none !important; }` em páginas de atividades que exibem `<ifrn-course-header [moduleContext]="true">`, ocultando o botão `fas-circle-info` (`openModuleSummary()`) onde o docente acessa `Abrir no navegador` (`[class.hidden]="!isTeacher"`), `Atualizar` e `Sincronizar agora`.
15. **Alteração mínima necessária:** Disponibilizar acesso ao `CoreCourseModuleSummaryComponent` nativo a partir do menu `⋮ Outros` de `IfrnCourseHeaderComponent` quando `moduleContext === true` e `module` estiver presente (sem alterar `src/core/` ou `src/addons/` e sem DOM hacking).
16. **Testes existentes:** `course-header.test.cjs`, `course-breadcrumb.test.cjs`, `course-banner-controls.test.cjs`, `navigator-stored-params.test.cjs`.
17. **Testes necessários:** Validar exibição do item `Informações da atividade` no menu `Outros` em contexto de atividade (`moduleContext=true`), abertura do `CoreCourseModuleSummaryComponent` nativo com `courseId`/`module` corretos e ausência desse item fora do contexto de atividade.
18. **Limitações encontradas:** Moodle Mobile 5.2.1 é estritamente somente leitura para estrutura do curso (não há modo de edição, criação/reordenação/ocultação de recursos ou atividades no app).

---

### F03 — Visualizar participantes da turma

1. **Nome:** Visualizar participantes da turma
2. **Status:** **D** (Existe parcialmente no Moodle Mobile e está acessível sem bloqueio IFRN) · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:** `src/core/features/user/services/handlers/course-option.ts`, `src/core/features/user/pages/participants/participants.{ts,html}`, `src/core/features/user/classes/participants-source.ts`, `src/core/features/user/services/user.ts`.
4. **Classes responsáveis:** `CoreUserCourseOptionHandlerService`, `CoreUserParticipantsPage`, `CoreUserParticipantsSource`, `CoreUserParticipantsManager`, `CoreUserProvider`.
5. **Métodos responsáveis:** `CoreUserCourseOptionHandlerService.isEnabledForCourse()`, `CoreUserProvider.getParticipants()`, `searchParticipants()`, `isPluginEnabledForCourse()`, `logParticipantsView()`.
6. **Componentes responsáveis:** `CoreUserParticipantsPage` (`page-core-user-participants`).
7. **Rotas existentes:** `/main/:tab/course/:courseId/participants`, `/main/:tab/course/:courseId/participants/:userId`.
8. **Serviços utilizados:** `CoreUser`, `CoreCourseOptionsDelegate`, `CoreNavigator`.
9. **Web Services utilizados:** `core_enrol_get_enrolled_users`, `core_enrol_search_users`, `core_user_view_user_list`, `core_course_get_user_navigation_options`.
10. **Requisitos de permissão:** Rejeita acesso convidado (`ACCESS_GUEST`); respeita `navOptions.participants` ou fallback `CoreUser.isPluginEnabledForCourse(courseId)` (que exige `moodle/course:viewparticipants` no servidor).
11. **Disponibilidade offline:** Cache WS `mmUser:list:${courseId}` + tabela SQLite `users`; busca (`core_enrol_search_users`) exige conexão (`getFromCache: false`).
12. **Caminho de acesso na interface atual:** `Disciplina → Aba Participantes` (barra de abas mantida visível pelo ajuste `d2b127108` em `moodle-course.scss:902`).
13. **Caminho de acesso no Moodle original:** Idêntico (`Disciplina → Aba Participantes`).
14. **Interferências da personalização IFRN:** Nenhuma interferência bloqueante na listagem, busca, paginação, abertura de perfil ou retorno. (Observação relacionada a F16: a partir da aba `Participantes`, `isCalendarCoursePath` bloqueava abrir `Calendário` — tratado em F16.)
15. **Alteração mínima necessária:** Nenhuma alteração funcional em F03; preservar acesso nativo e cobrir em testes de regressão.
16. **Testes existentes:** `course-banner-controls.test.cjs` (visibilidade da barra de abas em Participantes), `course-breadcrumb.test.cjs`.
17. **Testes necessários:** Verificar preservação do rótulo `Participantes` no breadcrumb e ausência de regras CSS IFRN que ocultem a aba ou o campo de busca.
18. **Limitações encontradas:** Moodle Mobile 5.2.1 **não possui** filtros por grupo, papel ou status de matrícula na lista de participantes, **não exibe papéis ou grupos na listagem** (somente no perfil individual) e não possui ações em lote.

---

### F04 — Consultar perfil dos alunos

1. **Nome:** Consultar perfil dos alunos
2. **Status:** **A** · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:** `src/core/features/user/pages/profile/profile.{ts,html}`, `src/core/features/user/pages/about/about.{ts,html}`, `src/core/features/user/services/user.ts`, `src/core/features/user/services/user-delegate.ts`, `src/core/features/user/services/handlers/profile-details.ts`, `src/core/features/user/services/handlers/profile-mail.ts`.
4. **Classes responsáveis:** `CoreUserProfilePage`, `CoreUserAboutPage`, `CoreUserProvider`, `CoreUserDelegateService`, `CoreUserProfileDetailsHandlerService`, `CoreUserProfileMailHandlerService`.
5. **Métodos responsáveis:** `CoreUserProvider.getProfile()`, `getUserFromWS()`, `logView()`, `CoreUserDelegateService.getProfileHandlersFor()`.
6. **Componentes responsáveis:** `CoreUserProfilePage` (`page-core-user-profile`), `CoreUserAboutPage` (`page-core-user-about`), `CoreUserProfileFieldComponent`.
7. **Rotas existentes:** `/main/:tab/course/:courseId/participants/:userId`, `/main/:tab/user/profile`, `/main/:tab/user/about`.
8. **Serviços utilizados:** `CoreUser`, `CoreUserDelegate`, `CoreCourses`.
9. **Web Services utilizados:** `core_user_get_course_user_profiles`, `core_user_get_users_by_field`, `core_user_view_user_profile`.
10. **Requisitos de permissão:** Enforçado pelo Moodle (`moodle/user:viewdetails` / visibilidade do perfil); retorna `cannotviewprofile` quando não autorizado, exibindo tela de perfil limitado. Ações (`Mensagem`, `E-mail`, `Notas`, `Anotações`, `Detalhes`) são filtradas por `CoreUserDelegateService` segundo capacidades reais do curso.
11. **Disponibilidade offline:** Cache WS `mmUser:data:${userId}` + fallback básico (`id`, `fullname`, `profileimageurl`) em SQLite `users`.
12. **Caminho de acesso na interface atual:** `Disciplina → Participantes → Toque no aluno` (ou toque no avatar em Tarefas/Fóruns/Anotações) → `Detalhes` abre `CoreUserAboutPage`.
13. **Caminho de acesso no Moodle original:** Idêntico.
14. **Interferências da personalização IFRN:** Nenhuma interferência bloqueante. `moodle-course.scss:1957-1981` aplica tokens azuis DSGOV mantendo visíveis todos os botões e itens de perfil.
15. **Alteração mínima necessária:** Nenhuma alteração funcional necessária.
16. **Testes existentes:** `navigator-stored-params.test.cjs` (validação de tema azul em `page-core-user-profile`).
17. **Testes necessários:** Confirmar preservação do tema DSGOV sem ocultar botões/ações de perfil (`Mensagem`, `Notas`, `Anotações`).
18. **Limitações encontradas:** Somente leitura para perfis de terceiros; `profile.html`/`about.html` não exibem lista de grupos nem cursos matriculados do aluno (exibem nome, foto, papéis no curso, último acesso, e-mail/telefone/cidade/instituição/departamento/idnumber/campos personalizados quando autorizados pelo servidor).

---

### F05 — Visualizar trabalhos entregues

1. **Nome:** Visualizar trabalhos entregues
2. **Status:** **A** (com impacto parcial **B** no botão `fas-circle-info` / `openModuleSummary()` em `page-addon-mod-assign-index`) · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:** `src/addons/mod/assign/assign.module.ts`, `src/addons/mod/assign/components/index/index.ts`, `addon-mod-assign-index.html`, `src/addons/mod/assign/pages/submission-list/submission-list.{ts,html}`, `src/addons/mod/assign/pages/submission-review/submission-review.{ts,html}`, `src/addons/mod/assign/classes/submissions-source.ts`, `src/addons/mod/assign/components/submission/submission.{ts,html}`, `src/addons/mod/assign/services/assign.ts`, `assign-helper.ts`, `src/addons/mod/assign/submission/{onlinetext,file,comments}/`.
4. **Classes responsáveis:** `AddonModAssignIndexComponent`, `AddonModAssignSubmissionListPage`, `AddonModAssignSubmissionsSource`, `AddonModAssignSubmissionReviewPage`, `AddonModAssignSubmissionComponent`, `AddonModAssignProvider`, `AddonModAssignHelperProvider`.
5. **Métodos responsáveis:** `AddonModAssignProvider.getSubmissions()`, `getSubmissionStatus()`, `listParticipants()`, `getAssignmentGrades()`, `getAssignmentUserMappings()`, `needsSubmissionToBeGraded()`, `AddonModAssignIndexComponent.goToSubmissionList()`.
6. **Componentes responsáveis:** `AddonModAssignIndexComponent`, `AddonModAssignSubmissionListPage`, `AddonModAssignSubmissionReviewPage`, `AddonModAssignSubmissionComponent`, `AddonModAssignSubmissionOnlineTextComponent`, `AddonModAssignSubmissionFileComponent`, `AddonModAssignSubmissionCommentsComponent`.
7. **Rotas existentes:** `mod_assign/:courseId/:cmId`, `mod_assign/:courseId/:cmId/submission`, `mod_assign/:courseId/:cmId/submission/:submitId`.
8. **Serviços utilizados:** `AddonModAssign`, `AddonModAssignHelper`, `CoreGroups`, `CoreUser`, `CoreCourse`.
9. **Web Services utilizados:** `mod_assign_get_assignments`, `mod_assign_get_submissions`, `mod_assign_get_submission_status`, `mod_assign_list_participants`, `mod_assign_get_grades`, `mod_assign_get_user_mappings`, `mod_assign_view_assign`, `mod_assign_view_grading_table`, `mod_assign_view_submission_status`.
10. **Requisitos de permissão:** Diferenciação 100% pelo servidor: `AddonModAssign.getSubmissions()` retorna `{ canviewsubmissions: false }` quando o WS devolve warningcode `'1'` (estudante) e `canviewsubmissions: true` para docentes (`mod/assign:viewgrades` / `mod/assign:grade`). Apenas quando `canViewAllSubmissions === true` o app exibe o resumo docente e a lista de entregas.
11. **Disponibilidade offline:** Prefetch via `AddonModAssignPrefetchHandlerService` armazena entregas, status, notas, perfis e anexos no banco/filepool do `siteId`.
12. **Caminho de acesso na interface atual:** `Disciplina → Conteúdo → Tarefa (Assign) → Resumo de entregas (Participantes / Rascunhos / Enviados / Precisa de avaliação) → Lista de entregas → Entrega do aluno`.
13. **Caminho de acesso no Moodle original:** Idêntico, mais o ícone `fas-circle-info` no topo da tela da tarefa.
14. **Interferências da personalização IFRN:**
    - Todo o fluxo docente (`addon-mod-assign-index` resumo, `submission-list`, `submission-review`) permanece **100% acessível** (as páginas `submission-list` e `submission-review` não renderizam `core-course-module-info`, preservando `<ion-header>` e `<ion-back-button>` nativos).
    - Em `page-addon-mod-assign-index`, `moodle-course.scss:356` oculta `> ion-header`, escondendo `openModuleSummary()` (informações, sincronização manual e link docente `Abrir no navegador`).
15. **Alteração mínima necessária:** Restaurar acesso ao `CoreCourseModuleSummaryComponent` no menu `⋮ Outros` de `IfrnCourseHeaderComponent` quando `moduleContext === true` (atende F02, F05, F07, F09 e F15 de forma unificada).
16. **Testes existentes:** Nenhum teste IFRN cobria o fluxo docente de `mod_assign`.
17. **Testes necessários:** Garantir que o cabeçalho/CSS IFRN não oculta `submission-list`, `submission-review` ou o resumo docente; validar abertura de `Informações da atividade` no menu `Outros` em `mod_assign`.
18. **Limitações encontradas:** Em tarefas em grupo (`teamsubmission`), o Moodle Mobile não exibe o filtro `Precisa de avaliação` (`addon-mod-assign-index.html:124`); a lista de entregas não possui busca por nome nem mostra nota/atraso inline (apenas ao abrir a entrega); `extensionduedate` não aparece no modo de revisão docente (`submission.html:140`).

---

### F06 — Baixar trabalhos dos alunos

1. **Nome:** Baixar trabalhos dos alunos
2. **Status:** **A** · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:** `src/addons/mod/assign/submission/file/component/file.{ts,html}`, `src/addons/mod/assign/services/assign.ts`, `src/core/components/files/files.ts`, `src/core/components/file/file.ts`, `src/core/services/file-helper.ts`, `src/core/services/filepool.ts`, `src/core/services/file.ts`, `src/core/static/opener.ts`.
4. **Classes responsáveis:** `AddonModAssignSubmissionFileComponent`, `CoreFilesComponent`, `CoreFileComponent`, `CoreFileHelperProvider`, `CoreFilepoolProvider`, `CoreFileProvider`, `CoreOpener`.
5. **Métodos responsáveis:** `AddonModAssignProvider.getSubmissionPluginAttachments()`, `CoreFileComponent.download()`, `CoreFileHelperProvider.downloadAndOpenFile()`, `CoreFilepoolProvider.downloadUrl()`, `CoreOpener.openFile()`.
6. **Componentes responsáveis:** `AddonModAssignSubmissionFileComponent`, `CoreFilesComponent`, `CoreFileComponent`.
7. **Rotas existentes:** Sem rota própria (inline em `mod_assign/:courseId/:cmId/submission/:submitId`).
8. **Serviços utilizados:** `CoreFilepool`, `CoreFileHelper`, `CoreFile`, `CoreOpener`, `CoreSites`.
9. **Web Services utilizados:** `mod_assign_get_submission_status` (metadados dos arquivos em `plugin.fileareas[].files`) + download autenticado via `pluginfile.php` / `tokenpluginfile.php` (`site.checkAndFixPluginfileURL`).
10. **Requisitos de permissão:** Depende de acesso à entrega no Moodle e de `site.canDownloadFiles()`.
11. **Disponibilidade offline:** Arquivos baixados ficam armazenados no diretório privado do app sob `sites/<siteId>/filepool/` e vinculados ao banco SQLite isolado do `siteId`, abrindo offline após download.
12. **Caminho de acesso na interface atual:** `Tarefa → Lista de entregas → Entrega do aluno → Arquivos enviados → Toque no anexo`.
13. **Caminho de acesso no Moodle original:** Idêntico.
14. **Interferências da personalização IFRN:** Nenhuma. As regras de `moodle-course.scss:106-120` visam exclusivamente `fas-cloud-arrow-down` no índice do curso/gerenciador de armazenamento, não afetando `<core-file>` em entregas.
15. **Alteração mínima necessária:** Nenhuma alteração funcional necessária.
16. **Testes existentes:** Nenhum teste IFRN específico de download de entregas.
17. **Testes necessários:** Verificar via teste de regressão que seletores CSS IFRN não atingem `addon-mod-assign-submission-file`, `core-files` ou `core-file`.
18. **Limitações encontradas:** Apenas download individual por arquivo (sem "Baixar todas as entregas em ZIP"). Abertura depende de apps externos no Android (`FileOpener`) e QuickLook/compartilhamento no iOS; sem visualizador PDF/Office embutido.

---

### F07 — Corrigir tarefas

1. **Nome:** Corrigir tarefas
2. **Status:** **D** (Correção simples nativa acessível; avaliação avançada somente web) · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:** `src/addons/mod/assign/pages/submission-review/submission-review.{ts,html}`, `src/addons/mod/assign/components/submission/submission.{ts,html}`, `src/addons/mod/assign/components/edit-feedback-modal/edit-feedback-modal.{ts,html}`, `src/theme/components/rubrics.scss`.
4. **Classes responsáveis:** `AddonModAssignSubmissionReviewPage`, `AddonModAssignSubmissionSwipeItemsManager`, `AddonModAssignSubmissionComponent`, `AddonModAssignEditFeedbackModalComponent`.
5. **Métodos responsáveis:** `AddonModAssignSubmissionComponent.openGrade()`, `showAdvancedGrade()`, `AddonModAssignEditFeedbackModalComponent.loadData()`, `submitGrade()`, `canLeave()`.
6. **Componentes responsáveis:** `AddonModAssignSubmissionComponent`, `AddonModAssignEditFeedbackModalComponent`.
7. **Rotas existentes:** `mod_assign/:courseId/:cmId/submission/:submitId` + modal `AddonModAssignEditFeedbackModalComponent`.
8. **Serviços utilizados:** `AddonModAssign`, `CoreCourse`, `CoreGradesHelper`, `CoreModals`, `CoreViewer`.
9. **Web Services utilizados:** `core_course_get_course_module` (`getModuleBasicGradeInfo`), `mod_assign_get_submission_status`, `mod_assign_get_grades`, `mod_assign_submit_grading_form`.
10. **Requisitos de permissão:** `canGrade` ativado exclusivamente quando `CoreCourse.getModuleBasicGradeInfo(cmId)` retorna metadados de nota (o Moodle omite esses campos para quem não possui `mod/assign:grade`). `canSaveGrades` exige `advancedgrading[0].method === 'simple'`.
11. **Disponibilidade offline:** Sim para correção direta simples + comentários de feedback + metas quando os dados da tarefa e da entrega estiverem em cache (detalhado em F09).
12. **Caminho de acesso na interface atual:** `Tarefa → Lista de entregas → Entrega do aluno (com swipe entre entregas) → Botão Avaliar`.
13. **Caminho de acesso no Moodle original:** Idêntico.
14. **Interferências da personalização IFRN:** Nenhuma interferência bloqueante no modal de correção ou no swipe entre entregas. Em `addon-mod-assign-index`, o atalho `Abrir no navegador` em `CoreCourseModuleSummaryComponent` estava oculto pelo header (restaurado via `Informações da atividade` na Fase 02). Quando `!canSaveGrades` (rubrica/guia/múltiplos avaliadores), o próprio `addon-mod-assign-submission.html:453-458` já exibe o botão `Abrir no navegador`.
15. **Alteração mínima necessária:** Nenhuma alteração no formulário de correção (não recriar rubricas/guias). Restaurar `Informações da atividade` no menu `Outros` da tarefa.
16. **Testes existentes:** Nenhum teste IFRN específico de correção.
17. **Testes necessários:** Contrato garantindo que `moodle-course.scss` não oculta botões/modais de `addon-mod-assign-submission` nem o rodapé fixo (`[collapsible-footer]`) de avaliação.
18. **Limitações encontradas:** **Rubricas (`gradingform_rubric`)**, **guias de avaliação (`gradingform_guide`)** e **múltiplos avaliadores** não são editáveis no app (redirecionamento web obrigatório; rubricas já avaliadas possuem visualização somente leitura via `showAdvancedGrade`). **Estado de fluxo de avaliação (marking workflow)** é somente leitura (não pode ser alterado no app). Não há alocação de avaliadores, revelação de identidade anônima, concessão de prorrogação, bloqueio de entrega ou retorno a rascunho.

---

### F08 — Atribuir notas às tarefas

1. **Nome:** Atribuir notas às tarefas
2. **Status:** **D** (Atribuição simples numérica/escala nativa acessível; sem notificação opcional e limitações upstream) · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:** `src/addons/mod/assign/components/edit-feedback-modal/edit-feedback-modal.{ts,html}`, `src/addons/mod/assign/services/assign.ts`, `src/core/static/utils.ts`, `src/core/features/grades/services/grades-helper.ts`.
4. **Classes responsáveis:** `AddonModAssignEditFeedbackModalComponent`, `AddonModAssignProvider`.
5. **Métodos responsáveis:** `AddonModAssignEditFeedbackModalComponent.submitGrade()`, `AddonModAssignProvider.submitGradingForm()`, `submitGradingFormOnline()`, `CoreUtils.formatFloat()`, `CoreUtils.unformatFloat()`.
6. **Componentes responsáveis:** `AddonModAssignEditFeedbackModalComponent`.
7. **Rotas existentes:** Modal sobre `mod_assign/:courseId/:cmId/submission/:submitId`.
8. **Serviços utilizados:** `AddonModAssign`, `AddonModAssignOffline`, `CoreGradesHelper`, `CoreEvents`.
9. **Web Services utilizados:** **`mod_assign_submit_grading_form`** (confirmado em código: `mod_assign_save_grade` não existe no Moodle Mobile 5.2.1), `gradereport_user_get_grade_items`.
10. **Requisitos de permissão:** `canGrade && canSaveGrades && !hasMultipleMarkers()`; respeita trava/sobrescrita do livro de notas (`gradeislocked || gradeisoverridden`) e autoridade final do servidor Moodle.
11. **Disponibilidade offline:** Sim — `submitGradingForm()` persiste em `AddonModAssignOffline` se offline ou em erro de rede (F09).
12. **Caminho de acesso na interface atual:** `Tarefa → Lista de entregas → Entrega do aluno → Botão Avaliar → Preencher nota/escala/metas/feedback → Salvar`.
13. **Caminho de acesso no Moodle original:** Idêntico.
14. **Interferências da personalização IFRN:** Nenhuma.
15. **Alteração mínima necessária:** Nenhuma alteração no núcleo (`src/addons/mod/assign/` é protegido pela Seção 3). Documentar limitações upstream para homologação em laboratório.
16. **Testes existentes:** Nenhum teste IFRN específico de atribuição de nota.
17. **Testes necessários:** Testes de homologação em laboratório Moodle real com notas válidas, zero, máxima, decimal, fora do limite, edição de nota existente, clique duplo e reconsulta ao servidor (pendentes de servidor de laboratório).
18. **Limitações encontradas (confirmadas no código upstream `edit-feedback-modal.ts`):**
    - `sendstudentnotifications` não existe na UI nem no payload enviado.
    - Não há validação cliente de faixa min/max em `<ion-input type="text">`.
    - `submitGrade()` não possui `catch` exibindo `CoreAlerts.showError()` caso `grade === false` ou o WS retorne erro, e dispara `ADDON_MOD_ASSIGN_GRADED_EVENT` no `finally`.
    - Limpar campo numérico envia `0` (`grade || 0`) em vez de sem nota (`-1`).
    - Quando `grade.disabled` é verdadeiro em nota numérica, o `@if (!grade.disabled)` oculta o campo junto com o `helperText` de nota bloqueada.

---

### F09 — Avaliar tarefas offline

1. **Nome:** Avaliar tarefas offline
2. **Status:** **B** (com limitação parcial **D** do núcleo) · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:** `src/addons/mod/assign/services/database/assign.ts`, `src/addons/mod/assign/services/assign-offline.ts`, `src/addons/mod/assign/services/assign-sync.ts`, `src/addons/mod/assign/services/handlers/sync-cron.ts`, `src/core/classes/base-sync.ts`, `src/core/services/cron.ts`.
4. **Classes responsáveis:** `AddonModAssignOfflineProvider`, `AddonModAssignSyncProvider`, `AddonModAssignSyncCronHandlerService`, `CoreSyncBaseProvider`.
5. **Métodos responsáveis:** `AddonModAssignOfflineProvider.submitGradingForm()`, `getSubmissionGrade()`, `deleteSubmissionGrade()`, `AddonModAssignSyncProvider.syncAllAssignments()`, `syncAssign()`, `syncSubmissionGrade()`.
6. **Componentes responsáveis:** `AddonModAssignIndexComponent` (`[hasDataToSync]="hasOffline"`), `AddonModAssignSubmissionListPage` (selo `Nota não sincronizada`), `AddonModAssignSubmissionComponent`, `CoreCourseModuleSummaryComponent` (botão `Sincronizar agora`).
7. **Rotas existentes:** Mesmas rotas de `mod_assign`.
8. **Serviços utilizados:** `AddonModAssignOffline`, `AddonModAssignSync`, `CoreSync`, `CoreNetwork`, `CoreCronDelegate`, `CoreSites`.
9. **Web Services utilizados:** Na sincronização: `mod_assign_get_submission_status` (`ONLY_NETWORK`), `gradereport_user_get_grade_items` (verificação de conflito), `mod_assign_submit_grading_form`.
10. **Requisitos de permissão:** Mesmas de F08; sincronização exige sessão ativa (`CoreSites.getLoggedInSitesIds()` ignora sites deslogados/expirados preservando os registros SQLite até nova autenticação).
11. **Disponibilidade offline:** Persistência durável em SQLite isolado por `siteId`, tabela `addon_mod_assign_submissions_grading` (PK `(assignid, userid)`). Sobrevive à reinicialização. Bloqueia sincronização enquanto o modal de edição está aberto. Conflito: se nota online ou no livro de notas for mais recente, o servidor prevalece com aviso (`warningsubmissiongrademodified`). Erro de rede mantém registro para retry; erro de WS (`CoreWSError`) descarta e exibe `warningofflinedatadeleted`.
12. **Caminho de acesso na interface atual:** Avaliação salva offline no mesmo modal `Avaliar`; indicador `Nota não sincronizada` visível na lista/entrega e banner de dados a sincronizar no topo da tarefa; sincronização ocorre por cron (5 min), reconexão ou pull-to-refresh.
13. **Caminho de acesso no Moodle original:** Igual, acrescido do botão manual `Sincronizar agora` no modal `CoreCourseModuleSummaryComponent` (`fas-circle-info`) e tela `Configurações → Sincronização`.
14. **Interferências da personalização IFRN:**
    - `moodle-course.scss:356` oculta `> ion-header` em `page-addon-mod-assign-index`, escondendo o botão `fas-circle-info` que abre `CoreCourseModuleSummaryComponent` (onde reside o botão explícito `Sincronizar agora`).
    - Além disso, o bloqueio do gerenciador de downloads (F18) impede o pré-carregamento em lote da tarefa pela UI de armazenamento antes de ficar offline (exigindo visita prévia online às entregas).
15. **Alteração mínima necessária:** Expor `Informações da atividade` (`CoreCourseModuleSummaryComponent`) no menu `⋮ Outros` de `IfrnCourseHeaderComponent` quando `moduleContext === true`, devolvendo acesso direto ao botão `Sincronizar agora` e ao status offline da atividade sem alterar `src/core/` nem `src/addons/`.
16. **Testes existentes:** Nenhum teste IFRN específico para avaliação offline.
17. **Testes necessários:** Testes de contrato de isolamento de sessão/site ao sincronizar, acesso ao resumo da atividade para sincronização manual e testes manuais de laboratório (salvar offline, reiniciar app, reconectar, expirar sessão, trocar conta).
18. **Limitações encontradas:** PK `(assignid, userid)` não diferencia `attemptnumber` (limitação documentada no próprio núcleo `assign-offline.ts:244`); exige cache prévio da tarefa/participantes/gradeInfo; apenas avaliação simples + comentários + metas; sem validação min/max offline (nota inválida só falha ao sincronizar e é descartada pelo servidor).

---

### F10 — Consultar feedback das atividades

1. **Nome:** Consultar feedback das atividades
2. **Status:** **D** · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:** `src/addons/mod/assign/feedback/feedback.module.ts`, `src/addons/mod/assign/feedback/comments/`, `src/addons/mod/assign/feedback/file/`, `src/addons/mod/assign/feedback/editpdf/`, `src/addons/mod/assign/submission/comments/`, `src/addons/mod/assign/components/feedback-plugin/feedback-plugin.{ts,html}`.
4. **Classes responsáveis:** `AddonModAssignFeedbackCommentsComponent`, `AddonModAssignFeedbackFileComponent`, `AddonModAssignFeedbackEditPdfComponent`, `AddonModAssignSubmissionCommentsComponent`, `AddonModAssignFeedbackPluginComponent`, `AddonModAssignDefaultFeedbackHandler`.
5. **Métodos responsáveis:** `AddonModAssignFeedbackDelegate.prepareFeedbackData()`, `AddonModAssignSubmissionComponent.loadFeedback()`.
6. **Componentes responsáveis:** `AddonModAssignFeedbackPluginComponent`, `AddonModAssignFeedbackCommentsComponent`, `AddonModAssignFeedbackFileComponent`, `AddonModAssignFeedbackEditPdfComponent`, `CoreCommentsComponent`.
7. **Rotas existentes:** Inline em `mod_assign/:courseId/:cmId/submission/:submitId` (e modal `AddonModAssignEditFeedbackModalComponent` para edição de comentários de feedback; `comments/viewer` para comentários de entrega).
8. **Serviços utilizados:** `AddonModAssignFeedbackDelegate`, `CoreComments`, `CoreFilepool`, `CoreViewer`.
9. **Web Services utilizados:** `mod_assign_get_submission_status`, `mod_assign_submit_grading_form` (`assignfeedbackcomments_editor`), `core_comment_get_comments`, `core_comment_add_comments`, `core_comment_delete_comments`.
10. **Requisitos de permissão:** Controlado pelo servidor nos plugins retornados em `feedback.plugins` e em `core_comment_*`.
11. **Disponibilidade offline:** Comentários de entrega (`core_comments_offline_comments`) e comentários de feedback (`addon_mod_assign_submissions_grading`) suportam edição offline; arquivos de feedback e PDFs anotados abrem offline após download.
12. **Caminho de acesso na interface atual:** `Tarefa → Lista de entregas → Entrega do aluno → Cartão Feedback` (e `Comentários da entrega` no cartão da entrega; tentativas anteriores no acordeão `Histórico de tentativas`).
13. **Caminho de acesso no Moodle original:** Idêntico.
14. **Interferências da personalização IFRN:** Nenhuma.
15. **Alteração mínima necessária:** Nenhuma alteração funcional necessária.
16. **Testes existentes:** Nenhum teste IFRN específico.
17. **Testes necessários:** Validação em laboratório distinguindo comentários da entrega (`assignsubmission_comments`), comentários de feedback (`assignfeedback_comments`), arquivos de feedback (`assignfeedback_file`) e PDF anotado (`assignfeedback_editpdf`).
18. **Limitações encontradas:** Exatamente 3 plugins de feedback implementados: `comments` (leitura + edição), `file` (**somente leitura** — docente não consegue enviar arquivo de feedback pelo app) e `editpdf` (**somente leitura** — baixa PDF já anotado na web; sem editor de anotação PDF). `assignfeedback_offline` (planilha offline) **não existe**. Plugins desconhecidos caem no fallback somente leitura com aviso `feedbacknotsupported`.

---

### F11 — Consultar livro de notas

1. **Nome:** Consultar livro de notas
2. **Status:** **D** (com impacto **B** no breadcrumb da aba docente `grades-participants`) · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:**
   - Nativos: `src/core/features/grades/grades.module.ts`, `src/core/features/grades/services/grades.ts`, `grades-helper.ts`, `src/core/features/grades/services/handlers/course-option.ts`, `course-participants-option.ts`, `user.ts`, `src/core/features/grades/pages/course/course.{ts,html}`, `src/core/features/grades/pages/courses/courses.{ts,html}`.
   - IFRN: `src/MoodleIFRN/moodle-course/course-breadcrumb-bar.ts`, `src/MoodleIFRN/moodle-course/moodle-course.scss`.
4. **Classes responsáveis:** `CoreGradesProvider`, `CoreGradesHelperProvider`, `CoreGradesCourseOptionHandlerService` (estudante), `CoreGradesCourseParticipantsOptionHandlerService` (docente), `CoreGradesUserHandlerService`, `CoreGradesCoursePage`, `CoreGradesCoursesPage`.
5. **Métodos responsáveis:** `CoreGradesProvider.canViewAllGrades()`, `getCourseGradesTable()`, `getCourseGradesItems()`, `CoreGradesHelperProvider.showGradebook()`, `formatGradesTable()`.
6. **Componentes responsáveis:** `CoreGradesCoursePage` (`page-core-grades-course`), `CoreUserParticipantsPage` (reutilizado na aba docente `grades-participants`), `IfrnCourseBreadcrumbBarComponent`.
7. **Rotas existentes:** `/main/:tab/course/:courseId/grades` (próprias notas), `/main/:tab/course/:courseId/grades-participants` e `:userId` (notas de cada participante para docentes), `/main/:tab/course/:courseId/participants/:userId/grades`, `/main/:tab/grades`.
8. **Serviços utilizados:** `CoreGrades`, `CoreGradesHelper`, `CoreUser`.
9. **Web Services utilizados:** `gradereport_user_get_access_information`, `gradereport_user_get_grades_table`, `gradereport_user_get_grade_items`, `gradereport_overview_get_course_grades`, `gradereport_user_view_grade_report`. (Nenhum WS de escrita no livro de notas.)
10. **Requisitos de permissão:** `showGradebook` (exclui convidados; usa `navOptions.grades` / `course.showgrades`); `canViewAllGrades` consulta `gradereport_user_get_access_information` (`canviewallgrades`, correspondente a `moodle/grade:viewall`).
11. **Disponibilidade offline:** Cache WS para notas já consultadas; apenas a aba do estudante implementa `prefetch()` (`CoreGradesCourseParticipantsOptionHandlerService` não pré-carrega notas de todos os alunos).
12. **Caminho de acesso na interface atual:** `Disciplina → Aba Notas` (para docente abre lista de participantes → toque no aluno → relatório individual de notas com swipe entre alunos) ou `Participantes → Perfil do aluno → Notas`.
13. **Caminho de acesso no Moodle original:** Idêntico (mais `Menu do usuário → Notas` para visão geral das próprias notas).
14. **Interferências da personalização IFRN:**
    - A aba `Notas` e o acesso às notas individuais por participante funcionam sem bloqueio.
    - **Interferência identificada:** `src/MoodleIFRN/moodle-course/course-breadcrumb-bar.ts:32-40` mapeava apenas `grades: 'Notas'` em `TAB_LABELS`, omitindo o segmento docente **`grades-participants`**, fazendo o breadcrumb docente falhar ao resolver o rótulo sem consultar o DOM.
15. **Alteração mínima necessária:** Adicionar `'grades-participants': 'Notas'` em `TAB_LABELS` de `src/MoodleIFRN/moodle-course/course-breadcrumb-bar.ts`.
16. **Testes existentes:** `course-breadcrumb.test.cjs`, `course-banner-controls.test.cjs`.
17. **Testes necessários:** Validar `course-breadcrumb-bar.ts` na rota `/main/home/course/:id/grades-participants` exibindo o item `Notas` e mantendo o retorno para a raiz da disciplina.
18. **Limitações encontradas (diferenciação rigorosa):**
    1. Consulta das próprias notas: **Suportada**.
    2. Consulta das notas de outro participante (1 por vez, com categorias, pesos, intervalo, porcentagem, letra, média, total e feedback): **Suportada**.
    3. Consulta do livro de notas da turma (planilha/matriz completa `gradereport_grader`): **Não suportada nativamente**.
    4. Alteração de nota de tarefa pelo Assign: **Suportada** (F07/F08).
    5. Edição direta do livro de notas (sobrescritas, itens manuais, categorias, pesos, exportação): **Não suportada nativamente**.

---

### F12 — Adicionar anotações sobre estudantes

1. **Nome:** Adicionar anotações sobre estudantes
2. **Status:** **A** · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:** `src/addons/notes/notes.module.ts`, `src/addons/notes/pages/list/list.{ts,html}`, `src/addons/notes/components/add/add-modal.{ts,html}`, `src/addons/notes/services/notes.ts`, `notes-offline.ts`, `notes-sync.ts`, `src/addons/notes/services/handlers/user.ts`.
4. **Classes responsáveis:** `AddonNotesUserHandlerService`, `AddonNotesListPage`, `AddonNotesAddComponent`, `AddonNotesProvider`, `AddonNotesOfflineProvider`, `AddonNotesSyncProvider`.
5. **Métodos responsáveis:** `AddonNotesListPage.addNote()`, `AddonNotesAddComponent.addNote()`, `AddonNotesProvider.addNote()`, `addNoteOnline()`, `AddonNotesOfflineProvider.saveNote()`.
6. **Componentes responsáveis:** `AddonNotesListPage`, `AddonNotesAddComponent`.
7. **Rotas existentes:** `/main/:tab/notes` (com `courseId` e `userId`, aberto como página empilhada a partir do perfil do aluno).
8. **Serviços utilizados:** `AddonNotes`, `AddonNotesOffline`, `AddonNotesSync`, `CoreModals`.
9. **Web Services utilizados:** `core_notes_create_notes`, `core_notes_get_course_notes`.
10. **Requisitos de permissão:** Site com recurso `enablenotes` ativo; `AddonNotesUserHandlerService` valida `context === COURSE`, `user.id != currentUserId` e `isPluginViewNotesEnabledForCourse(courseId)`. O servidor valida `moodle/notes:manage` ao criar cada anotação (pessoal/curso/site).
11. **Disponibilidade offline:** Sim — SQLite `addon_notes_offline_notes` isolado por `siteId` + `AddonNotesSyncProvider` + `AddonNotesSyncCronHandler`.
12. **Caminho de acesso na interface atual:** `Disciplina → Participantes → Toque no aluno → Anotações → Botão flutuante (+) → Escolher tipo (Anotações individuais / Anotações do Curso / Anotações do site) e texto (mín. 2 caracteres) → Salvar`.
13. **Caminho de acesso no Moodle original:** Idêntico.
14. **Interferências da personalização IFRN:** Nenhuma. Como `AddonNotesListPage` abre fora de `page-core-course-index` e sem `core-course-module-info`, seu `<ion-header>`, `<ion-back-button>`, botão excluir (`fas-pen`), menu `Sincronizar agora` e FAB `+` ficam 100% visíveis.
15. **Alteração mínima necessária:** Nenhuma alteração funcional necessária.
16. **Testes existentes:** Nenhum teste IFRN específico.
17. **Testes necessários:** Verificar ausência de bloqueio em `ifrnMainMenuGuard` para `/main/home/notes` e preservação das traduções pt-BR oficiais (`addon.notes.*`).
18. **Limitações encontradas:** O FAB `+` só é renderizado quando `userId` está presente (`list.html:111`), não sendo possível criar anotação diretamente na aba geral `Anotações` do curso nem em lote para vários alunos. O modal exibe os 3 estados (`personal`, `course`, `site`) sem pré-filtrar por `canmanagesystemnotes`/`canmanagecoursenotes` (erro devolvido pelo servidor ao salvar).

---

### F13 — Consultar anotações pessoais, institucionais e de curso

1. **Nome:** Consultar anotações pessoais, institucionais e de curso
2. **Status:** **B** (com limitação **D**: sem edição nativa) · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:**
   - Nativos: `src/addons/notes/pages/list/list.{ts,html}`, `src/addons/notes/services/notes.ts`, `src/addons/notes/services/handlers/course-option.ts`, `src/addons/notes/services/database/notes.ts`.
   - IFRN: `src/MoodleIFRN/moodle-course/moodle-course.scss`, `src/MoodleIFRN/services_mobile/ifrn-language.ts`.
4. **Classes responsáveis:** `AddonNotesCourseOptionHandlerService`, `AddonNotesListPage`, `AddonNotesProvider`, `AddonNotesOfflineProvider`, `AddonNotesSyncProvider`.
5. **Métodos responsáveis:** `AddonNotesProvider.getNotes()`, `deleteNote()`, `deleteNotesOnline()`, `AddonNotesListPage.typeChanged()`, `toggleDelete()`, `deleteNote()`, `undoDeleteNote()`, `refreshNotes()`.
6. **Componentes responsáveis:** `AddonNotesListPage` (`page-addon-notes-list-page`).
7. **Rotas existentes:** `/main/:tab/course/:courseId/notes` (aba do curso) e `/main/:tab/notes` (perfil do aluno).
8. **Serviços utilizados:** `AddonNotes`, `AddonNotesOffline`, `AddonNotesSync`.
9. **Web Services utilizados:** `core_notes_get_course_notes`, `core_notes_delete_notes`, `core_notes_view_notes`. (Não existe `core_notes_update_notes`.)
10. **Requisitos de permissão:** `enablenotes` no site + `navOptions.notes` (ou `core_notes_get_course_notes` / `moodle/notes:view`). Exclusão exige `moodle/notes:manage` no servidor (para anotações pessoais, a UI ainda restringe ao próprio `usermodified === currentUserId`).
11. **Disponibilidade offline:** Cache WS + exclusão offline com restauração (`addon_notes_deleted_offline_notes`) + sincronização automática ao abrir/cron.
12. **Caminho de acesso na interface atual:**
    - Por disciplina: `Disciplina → Aba Anotações → Seletor (Anotações do site / Anotações do Curso / Anotações individuais)`.
    - Por aluno: `Disciplina → Participantes → Perfil do aluno → Anotações`.
13. **Caminho de acesso no Moodle original:** Idêntico, com barra de topo contendo `fas-pen` (ativar exclusão) e menu `Atualizar` / `Sincronizar agora` visíveis também na aba do curso.
14. **Interferências da personalização IFRN:**
    - Consulta dos 3 níveis (com traduções pt-BR já presentes em `ifrn-language.ts:1195-1206`) e pull-to-refresh funcionam na aba do curso.
    - **Interferência identificada:** na aba do curso (`page-core-course-index`), `moodle-course.scss:335` aplica `display: none !important` no `<ion-toolbar>` nativo onde `<core-navbar-buttons slot="end">` da `AddonNotesListPage` projeta o botão excluir (`fas-pen` / `toggleDelete()`) e `Sincronizar agora`. Esses botões permanecem 100% visíveis ao abrir `Anotações` pelo perfil do aluno (`Participantes → Perfil → Anotações`).
    - **Impedimento de escopo documentado (Seção 3):** restaurar `toggleDelete()` dentro da aba do curso sem duplicar a barra nativa nem usar manipulação direta do DOM exigiria alterar `src/addons/notes/pages/list/list.html` ou `src/core/features/course/pages/index/index.html` (fora de `src/MoodleIFRN/`).
15. **Alteração mínima necessária:** Documentar a limitação de escopo na aba do curso (exclusão e sincronização manual permanecem acessíveis via `Participantes → Perfil → Anotações`; na aba do curso há pull-to-refresh). Preservar `notes: 'Anotações'` no breadcrumb e liberar abertura de `Calendário` a partir da aba `notes`.
16. **Testes existentes:** `course-breadcrumb.test.cjs`, `ifrn-language-catalog.test.cjs`.
17. **Testes necessários:** Validar traduções pt-BR oficiais dos 3 níveis (`Anotações individuais`, `Anotações do Curso`, `Anotações do site`) e ausência de bloqueio da rota `notes`.
18. **Limitações encontradas:** **Edição de anotações existentes não existe nativamente** no Moodle Mobile 5.2.1 (apenas visualização, criação e exclusão).

---

### F14 — Enviar mensagens aos alunos

1. **Nome:** Enviar mensagens aos alunos
2. **Status:** **A** · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:**
   - Nativos: `src/addons/messages/messages.module.ts`, `src/addons/messages/services/messages.ts`, `messages-offline.ts`, `messages-sync.ts`, `src/addons/messages/services/handlers/user-send-message.ts`, `src/addons/messages/pages/{group-conversations,discussion,contacts,search,settings}/`.
   - IFRN: `src/MoodleIFRN/moodle-course/course-header.{ts,html}`, `src/MoodleIFRN/moodle-course/moodle-course.scss`.
4. **Classes responsáveis:** `AddonMessagesProvider`, `AddonMessagesOfflineProvider`, `AddonMessagesSyncProvider`, `AddonMessagesSendMessageUserHandlerService`, `AddonMessagesGroupConversationsPage`, `AddonMessagesDiscussionPage`, `AddonMessagesSettingsPage`.
5. **Métodos responsáveis:** `AddonMessagesProvider.sendMessage()`, `sendMessageToConversation()`, `getConversations()`, `getConversationMessages()`, `getMemberInfo()`, `markAllConversationMessagesAsRead()`, `IfrnCourseHeaderComponent.openMessages()`, `openMessagePreferences()`.
6. **Componentes responsáveis:** `AddonMessagesGroupConversationsPage`, `AddonMessagesDiscussionPage`, `AddonMessagesContactsPage`, `AddonMessagesSearchPage`, `AddonMessagesSettingsPage`.
7. **Rotas existentes:** `messages/group-conversations`, `messages/discussion/:conversationId`, `messages/discussion/user/:userId`, `messages/contacts`, `messages/search`, `preferences/message-settings`.
8. **Serviços utilizados:** `AddonMessages`, `AddonMessagesOffline`, `AddonMessagesSync`, `CoreNavigator`.
9. **Web Services utilizados:** `core_message_get_conversations`, `core_message_get_conversation_between_users`, `core_message_get_conversation_messages`, `core_message_get_member_info`, `core_message_send_messages_to_conversation`, `core_message_send_instant_messages`, `core_message_mark_all_conversation_messages_as_read`, `core_message_block_user`, `core_message_unblock_user`, `core_message_message_search_users`.
10. **Requisitos de permissão:** `site.canUseAdvancedFeature('messaging')` e regras de privacidade/bloqueio retornadas em `core_message_get_member_info` (`canmessage`, `isblocked`, `requirescontact`, `canmessageevenifblocked`).
11. **Disponibilidade offline:** Envio em fila offline via SQLite `addon_messages_offline_messages` e `addon_messages_offline_conversation_messages` + `AddonMessagesSyncProvider` (reconexão e cron).
12. **Caminho de acesso na interface atual:**
    - Cabeçalho da disciplina → ícone `Mensagens` (`fas-comments`) → conversas individuais/grupos/favoritas/busca.
    - `Participantes → Perfil do aluno → Botão Mensagem`.
    - Cabeçalho → Perfil → `Preferências do usuário → Preferência de mensagens`.
13. **Caminho de acesso no Moodle original:** Aba inferior `Mensagens` e perfil do participante.
14. **Interferências da personalização IFRN:** Nenhuma interferência bloqueante (atalho de mensagens e preferências já restaurados em `course-header.html` e estilizados em azul DSGOV em `moodle-course.scss:1643-1853`).
15. **Alteração mínima necessária:** Nenhuma alteração funcional necessária.
16. **Testes existentes:** `course-header.test.cjs`, `course-menu-dsgov-colors.test.cjs`.
17. **Testes necessários:** Garantir que `ifrnMainMenuGuard` permite todas as rotas de `/main/home/messages/...` e que `openMessages()` respeita `isFeatureDisabled` e `AddonMessages.isPluginEnabled`.
18. **Limitações encontradas:** Sem envio em massa na tela de participantes, sem criação ad-hoc de novos grupos de chat no app (usa apenas grupos de curso já habilitados para mensagens no Moodle web), sem anexos de arquivo e atualização por polling.

---

### F15 — Participar de fóruns

1. **Nome:** Participar de fóruns
2. **Status:** **B** (com limitação parcial **D**) · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:**
   - Nativos: `src/addons/mod/forum/forum.module.ts`, `src/addons/mod/forum/components/index/index.{ts,html}`, `src/addons/mod/forum/pages/{index,discussion,new-discussion,search}/`, `src/addons/mod/forum/components/{post,post-options-menu,discussion-options-menu}/`, `src/addons/mod/forum/services/{forum,forum-helper,forum-offline,forum-sync}.ts`, `src/core/features/rating/`.
   - IFRN: `src/MoodleIFRN/moodle-course/moodle-course.scss`, `course-header.{ts,html}`, `course-breadcrumb.{ts,html}`.
4. **Classes responsáveis:** `AddonModForumIndexComponent`, `AddonModForumDiscussionPage`, `AddonModForumNewDiscussionPage`, `AddonModForumSearchPage`, `AddonModForumPostComponent`, `AddonModForumProvider`, `AddonModForumOfflineProvider`, `AddonModForumSyncProvider`, `CoreRatingRateComponent`.
5. **Métodos responsáveis:** `AddonModForumProvider.getDiscussions()`, `getDiscussionPosts()`, `addNewDiscussion()`, `replyPost()`, `updatePost()`, `deletePost()`, `setPinState()`, `setLockState()`, `toggleFavouriteState()`, `CoreRatingProvider.addRating()`.
6. **Componentes responsáveis:** `AddonModForumIndexComponent`, `AddonModForumDiscussionPage`, `AddonModForumNewDiscussionPage`, `AddonModForumPostComponent`, `CoreRatingRateComponent`.
7. **Rotas existentes:** `mod_forum/:courseId/:cmId`, `mod_forum/:courseId/:cmId/new/:timeCreated`, `mod_forum/:courseId/:cmId/:discussionId`, `forum/search`.
8. **Serviços utilizados:** `AddonModForum`, `AddonModForumOffline`, `AddonModForumSync`, `CoreRating`, `CoreSearchGlobalSearch`.
9. **Web Services utilizados:** `mod_forum_get_forums_by_courses`, `mod_forum_get_forum_access_information`, `mod_forum_can_add_discussion`, `mod_forum_get_forum_discussions`, `mod_forum_get_discussion_posts`, `mod_forum_add_discussion`, `mod_forum_add_discussion_post`, `mod_forum_prepare_draft_area_for_post`, `mod_forum_update_discussion_post`, `mod_forum_delete_post`, `mod_forum_set_lock_state`, `mod_forum_set_pin_state`, `mod_forum_toggle_favourite_state`, `core_rating_add_rating`, `core_rating_get_item_ratings`.
10. **Requisitos de permissão:** `forum.cancreatediscussions`, `accessInfo.cancanoverridecutoff`, `accessInfo.cancanposttomygroups`, `accessInfo.canpostprivatereply`, `post.capabilities.reply/edit/delete`, `canpindiscussions`, `discussion.canlock`, `discussion.canfavourite`, `ratingInfo`.
11. **Disponibilidade offline:** Novas discussões (`addon_mod_forum_discussions`), respostas (`addon_mod_forum_replies` — 1 resposta offline por post pai), anexos offline e avaliações (`rating_ratings`) suportam criação offline + sincronização (`AddonModForumSyncProvider`). Edição e exclusão de posts online exigem conexão.
12. **Caminho de acesso na interface atual:** `Disciplina → Conteúdo → Fórum` (FAB `+` criar discussão; toque na discussão → `discussion.html` com `<ion-header>` preservado para fixar/trancar/favoritar/ordenar/sincronizar; menu `⋮` em cada post para responder/editar/excluir; `<core-rating-rate>` para avaliar).
13. **Caminho de acesso no Moodle original:** Idêntico, mais barra de topo da lista de discussões (`page-addon-mod-forum-index`) contendo **Pesquisar no fórum** (`fas-magnifying-glass`) e **Informações/Sincronizar** (`openModuleSummary()`).
14. **Interferências da personalização IFRN:**
    - `moodle-course.scss:356` oculta `> ion-header` em `page-addon-mod-forum-index`, escondendo **Pesquisar no fórum** (`openSearch()`) e **Informações da atividade / Sincronizar / Abrir no navegador** (`openModuleSummary()`).
    - Dentro de cada discussão (`page-addon-mod-forum-discussion`), não há `core-course-module-info`, então o `<ion-header>` nativo com fixar/trancar/favoritar/ordenar/sincronizar permanece 100% visível.
15. **Alteração mínima necessária:** Em `IfrnCourseHeaderComponent` (`moduleContext === true`), restaurar no menu `⋮ Outros`: (a) `Informações da atividade` (`CoreCourseModuleSummaryComponent`) e (b) `Pesquisar no fórum` (somente quando `module.modname === 'forum'` e `CoreSearchGlobalSearch.isEnabled()` retornar `true`, navegando para `forum/search` com `{ courseId, forumId: module.instance }`).
16. **Testes existentes:** `course-breadcrumb.test.cjs` (módulo `forum` na trilha).
17. **Testes necessários:** Validar exibição condicional de `Pesquisar no fórum` somente em `mod_forum` com busca global habilitada, navegação com `courseId`/`forumId` e ausência da opção quando desabilitada ou em outros módulos.
18. **Limitações encontradas:** Assinatura de discussão só existe na criação da discussão (sem `mod_forum_set_subscription_state`, sem alterar assinatura de fóruns/discussões existentes nem listar assinantes); sem **avaliação do fórum inteiro (`grade_forum`)**; sem dividir/mover discussões, sem posts agendados, sem modo `threaded` e sem checkbox de resposta privada ao responder diretamente ao post inicial (`post.html:145` exige `post.parentid` truthy).

---

### F16 — Consultar calendário

1. **Nome:** Consultar calendário
2. **Status:** **B** · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:**
   - IFRN: `src/MoodleIFRN/academic-calendar/{calendar-model,calendar-data.service,calendar-navigation.service,calendar-read,course-calendar.component}.ts`, `course-calendar.component.{html,scss}`.
   - Nativos: `src/addons/calendar/services/{calendar,calendar-helper,calendar-offline,calendar-sync}.ts`, `src/addons/calendar/pages/{index,day,event,edit-event,settings}/`.
4. **Classes responsáveis:** `IfrnCourseCalendarComponent`, `IfrnCalendarDataService`, `IfrnCalendarNavigationService`, `AddonCalendarProvider`, `AddonCalendarHelperProvider`, `AddonCalendarEditEventPage`.
5. **Métodos responsáveis:** `IfrnCalendarDataService.loadMonthView()`, `courses()`, `canCreate()`, `detail()`, `prepareActivity()`, `IfrnCalendarNavigationService.open()`, `openPanel()`, `openDestination()`, `AddonCalendarProvider.getMonthlyEvents()`, `AddonCalendarHelperProvider.canEditEvents()`.
6. **Componentes responsáveis:** `IfrnCourseCalendarComponent` (`ifrn-course-calendar`), `AddonCalendarEditEventPage` (`page-addon-calendar-edit-event`).
7. **Rotas existentes:** Modal IFRN sobre `/login/painel` ou `/main/:tab/course/:courseId/*`; rotas nativas `calendar/edit/:eventId`, `calendar/event/:id`.
8. **Serviços utilizados:** `IfrnCalendarDataService`, `IfrnCalendarNavigationService`, `AddonCalendar`, `AddonCalendarHelper`, `CoreCourses`, `CoreCourse`, `CoreCourseModuleDelegate`.
9. **Web Services utilizados:** `core_calendar_get_calendar_monthly_view`, `core_calendar_get_calendar_event_by_id`, `core_calendar_get_allowed_event_types`, `core_calendar_get_calendar_access_information`, `core_calendar_submit_create_update_form`, `core_calendar_delete_calendar_events`.
10. **Requisitos de permissão:** `ADDONS_CALENDAR_MENU_FEATURE_NAME` não desabilitado, WS disponíveis, `AddonCalendarHelper.canEditEvents()` para criar e `event.canedit === true` (retornado pelo Moodle) para editar evento existente.
11. **Disponibilidade offline:** Leitura em cache de `AddonCalendar.getMonthlyEvents()` com aviso offline; criação/edição online (edição exige conexão tanto no Moodle nativo quanto no IFRN).
12. **Caminho de acesso na interface atual:** `Painel AVA → Perfil → Calendário` (multi-AVA) e `Disciplina → ⋮ Outros → Calendário` (restrito à disciplina atual).
13. **Caminho de acesso no Moodle original:** Aba inferior `Calendário` (`AddonCalendarIndexPage`) com criação, edição e exclusão de eventos autorizados.
14. **Interferências da personalização IFRN:**
    - **Interferência 1 (`calendar-model.ts:106-109`):** `isCalendarCoursePath(url, courseId)` aceita somente `/course/:id` ou `/course/:id/contents`, **bloqueando a abertura do calendário** quando o docente/estudante está nas abas `Participantes`, `Notas` (`grades` / `grades-participants`), `Anotações` (`notes`), `Competências` ou `Atividades`!
    - **Interferência 2 (`calendar-model.ts:57-72`, `course-calendar.component.html:166-205`, `calendar-navigation.service.ts:237-288`):** O campo nativo `canedit` de `AddonCalendarEventBase` era descartado no mapeamento `calendarEvent()`, impedindo docentes de abrir o editor nativo `calendar/edit/:eventId` para editar eventos existentes de disciplina/grupo/usuário autorizados pelo servidor.
    - **Observação preservada por contrato de teste (`calendar-data.service.ts:329,344`):** `course.visible !== 0` exclui cursos ocultos do seletor de cursos do calendário do Painel — comportamento explicitamente travado pelo teste existente `academic-calendar.test.cjs:226` (não alterado sem revisão de produto; documentado como pendência).
15. **Alteração mínima necessária:**
    1. Ampliar `isCalendarCoursePath()` em `calendar-model.ts` para aceitar todas as abas legítimas do índice do curso (`contents`, `participants`, `grades`, `grades-participants`, `notes`, `competencies`, `completion`, `overview`, `badges`), mantendo bloqueio de rotas irmãs e de outros cursos.
    2. Preservar `canEdit?: boolean` (`event.canedit === true`) em `CalendarEvent` e adicionar botão `Editar evento` no modal de detalhe de `IfrnCourseCalendarComponent` (exibido exclusivamente quando `event.canEdit && canCreate() && isOnline()`, com verificação de `siteId` no modo Painel) navegando para a rota nativa `calendar/edit/${event.id}` via `IfrnCalendarNavigationService`.
16. **Testes existentes:** `academic-calendar.test.cjs` (extensa cobertura de escopo, fuso, criação, multi-AVA e encerramento de sessão).
17. **Testes necessários:** Abertura do calendário nas abas `participants`, `grades-participants` e `notes`; preservação de `canEdit` somente quando `canedit === true`; abertura da rota nativa `calendar/edit/:eventId` apenas para usuário autorizado/online e bloqueio quando `canedit` for falso/ausente ou offline.
18. **Limitações encontradas:** Cursos ocultos (`visible === 0`) não aparecem no filtro do modo Painel (contrato existente); exportação `.ics`, assinaturas externas e arrastar-e-soltar não existem no Moodle Mobile 5.2.1; exclusão direta no modal IFRN não é necessária pois pode ser avaliada em etapa futura ou via detalhe nativo caso solicitado.

---

### F17 — Receber notificações de entregas

1. **Nome:** Receber notificações de entregas
2. **Status:** **C** (Notificações internas e preferências já acessíveis; push depende de servidor Airnotifier/FCM/APNs e validação física) · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:**
   - Nativos: `src/addons/notifications/`, `src/core/features/pushnotifications/`, `src/addons/mod/assign/services/handlers/push-click.ts`, `src/addons/mod/forum/services/handlers/push-click.ts`, `src/addons/messages/services/handlers/push-click.ts`.
   - IFRN: `src/MoodleIFRN/moodle-course/course-header.{ts,html}`, `src/MoodleIFRN/moodle-course/moodle-course.scss`, `src/MoodleIFRN/services_mobile/moodle-site.service.ts`.
4. **Classes responsáveis:** `AddonNotificationsProvider`, `AddonNotificationsListPage`, `AddonNotificationsNotificationPage`, `AddonNotificationsSettingsPage`, `CorePushNotificationsProvider`, `AddonModAssignPushClickHandlerService`, `IfrnCourseHeaderComponent`.
5. **Métodos responsáveis:** `AddonNotificationsProvider.getNotifications()`, `markNotificationRead()`, `markAllNotificationsAsRead()`, `CorePushNotificationsProvider.registerDeviceOnMoodle()`, `unregisterDeviceOnMoodle()`, `notificationClicked()`, `IfrnCourseHeaderComponent.openNotifications()`, `openNotificationPreferences()`.
6. **Componentes responsáveis:** `AddonNotificationsListPage`, `AddonNotificationsNotificationPage`, `AddonNotificationsSettingsPage`, `IfrnCourseHeaderComponent`.
7. **Rotas existentes:** `notifications/list`, `notifications/list/:id`, `notifications/notification`, `preferences/notification-settings`.
8. **Serviços utilizados:** `AddonNotifications`, `CorePushNotifications`, `CoreLocalNotifications`, `CoreUserPreferences`, `CoreSites`.
9. **Web Services utilizados:** `core_message_get_messages` (`type: 'notifications'`), `core_message_get_unread_notification_count`, `core_message_mark_notification_read`, `core_message_mark_all_notifications_as_read`, `core_message_get_user_notification_preferences`, `core_user_update_user_preferences`, `core_user_add_user_device`, `core_user_update_user_device_public_key`, `core_user_remove_user_device`.
10. **Requisitos de permissão:** Permissão do SO para notificações (`CoreLocalNotifications.hasNotificationsPermission()`), `ADDONS_NOTIFICATIONS_MENU_FEATURE_NAME` ativo, plugin `message_airnotifier` configurado no Moodle e preferência docente de receber notificações de entregas habilitada no Moodle.
11. **Disponibilidade offline:** Lista de notificações internas em cache WS (`mmaNotifications:list`); marcação de leitura exige conexão; desregistro pendente de push usa tabela `addon_pushnotifications_pending_unregister`.
12. **Caminho de acesso na interface atual:** Cabeçalho da disciplina → ícone sino (`fas-bell`) para lista de notificações; `Perfil → Preferências do usuário → Preferências de notificação`.
13. **Caminho de acesso no Moodle original:** Aba inferior `Notificações` + `Preferências do site → Preferências de notificação`.
14. **Interferências da personalização IFRN:**
    - Notificações internas e preferências **já estão acessíveis** no cabeçalho da disciplina e estilizadas em azul DSGOV.
    - Atenção operacional em logout/troca de conta: `moodle-site.service.ts` usa `CoreSites.logout()` (que mantém o site salvo com `loggedOut: true`, disparando `CoreEvents.LOGOUT`, não `SITE_DELETED`); no Moodle Mobile nativo, `CorePushNotificationsProvider` só chama `unregisterDeviceOnMoodle()` em `SITE_DELETED`, não em `LOGOUT` — comportamento que exige verificação explícita em homologação física com duas contas.
    - No Painel AVA (`/login/painel`), não há ícone de sino no topo (o Painel autentica apenas no SUAP; notificações do Moodle exigem sessão ativa no ambiente AVA escolhido).
15. **Alteração mínima necessária:** Nenhuma alteração de código ou credenciais; documentar os requisitos externos de servidor (Airnotifier), aplicativo (`google-services.json`/APNs) e homologação física.
16. **Testes existentes:** `course-header.test.cjs`, `course-menu-dsgov-colors.test.cjs`.
17. **Testes necessários:** Garantir que `ifrnMainMenuGuard` não bloqueia `notifications/*` nem `preferences/notification-settings`; homologação física de push (Android/iOS), clique na notificação de entrega e comportamento pós-logout/troca de conta.
18. **Limitações encontradas:** Sem entrega push comprovada sem Airnotifier + FCM/APNs configurados no servidor e build; `AddonModAssignPushClickHandlerService` abre a raiz da tarefa (`navigateToModule`), não diretamente a entrega específica do aluno; sem filtros na lista de notificações.

---

### F18 — Baixar materiais para acesso offline

1. **Nome:** Baixar materiais para acesso offline
2. **Status:** **B** *(bloqueio intencional IFRN na UI de download de curso/gerenciador de armazenamento pelo commit `8e3bd06d2`, com download individual funcional via `CoreFilepool`)* · *Validação:* Confirmado por análise estática · Pendente de homologação.
3. **Arquivos encontrados:**
   - Nativos: `src/core/features/course/services/course-prefetch.ts`, `course-helper.ts`, `module-prefetch-delegate.ts`, `src/core/services/filepool.ts`, `src/addons/storagemanager/storagemanager.module.ts`, `pages/course-storage/course-storage.{ts,html}`, `pages/courses-storage/courses-storage.{ts,html}`, `src/core/features/settings/pages/space-usage/space-usage.ts`.
   - IFRN: `src/MoodleIFRN/navigation/navigation.guard.ts`, `src/MoodleIFRN/navigation/navigation-policy.ts`, `src/MoodleIFRN/moodle-course/moodle-course.scss`, `src/MoodleIFRN/tests/course-navigation-races.test.cjs`.
4. **Classes responsáveis:** `CoreCoursePrefetchService`, `CoreCourseModulePrefetchDelegateService`, `CoreFilepoolProvider`, `AddonStorageManagerCourseStoragePage`, `AddonStorageManagerCoursesStoragePage`.
5. **Métodos responsáveis:** `CoreCoursePrefetchService.confirmAndPrefetchCourse()`, `prefetchSections()`, `prefetchModule()`, `downloadModuleAndOpenFile()`, `deleteCourseFiles()`, `removeModuleStoredData()`, `CoreFilepoolProvider.downloadUrl()`.
6. **Componentes responsáveis:** `AddonStorageManagerCourseStoragePage`, `AddonStorageManagerCoursesStoragePage`, `CoreFileComponent`, `CoreCourseModuleSummaryComponent`.
7. **Rotas existentes:** `/main/:tab/storage`, `/main/:tab/storage/:courseId` (**bloqueadas** para sites IFRN por `ifrnMainMenuGuard`).
8. **Serviços utilizados:** `CoreCoursePrefetch`, `CoreCourseModulePrefetchDelegate`, `CoreFilepool`, `CoreStorageManager`, `CoreNetwork`.
9. **Web Services utilizados:** `core_course_check_updates`, `core_course_get_contents`, `core_filters_get_available_in_context`, downloads via `pluginfile.php` / `tokenpluginfile.php`.
10. **Requisitos de permissão:** `CoreCourses.isDownloadCourseDisabledInSite()` (`!site.isOfflineDisabled() && !site.isFeatureDisabled('NoDelegate_CoreCourseDownload')`), `site.canDownloadFiles()`.
11. **Disponibilidade offline:** Infraestrutura completa intacta (`filepool_files_queue`, `filepool_files`, `filepool_files_links`, `filepool_packages`, `course_status`, `check_updates_times`), isolada por `siteId`. Arquivos abertos individualmente ficam em cache e abrem sem conexão.
12. **Caminho de acesso na interface atual:** Apenas download individual ao abrir arquivos/recursos/anexos (`mod_resource`, `mod_folder`, anexos de `mod_assign`/`mod_forum`). Telas de download da disciplina, de seções e de gerenciamento de armazenamento estão bloqueadas.
13. **Caminho de acesso no Moodle original:** Botão nuvem (`fas-cloud-arrow-down`) no topo do curso → `storage/:courseId` (download do curso, seções, atividades e exclusão de dados); `Resumo da atividade → Downloads`; `Preferências do site → Gerenciar downloads`.
14. **Interferências da personalização IFRN (intencionais, commit `8e3bd06d2`):**
    - `navigation.guard.ts:13-15` + `navigation-policy.ts:26-32`: `isCourseStorageManagerRoute()` bloqueia `/storage` e `/storage/:courseId` em sites IFRN.
    - `moodle-course.scss:106-120`: oculta os 4 seletores de entrada do gerenciador de downloads (`fas-cloud-arrow-down` e `addon-storagemanager-settings-handler`).
    - `tests/course-navigation-races.test.cjs:70-89`: 2 testes de regressão exigem que essas rotas e seletores permaneçam bloqueados.
15. **Alteração mínima necessária:** **Impedimento de contrato/produto preservado:** como `AGENTS.md` proíbe enfraquecer ou remover testes existentes e o bloqueio de `8e3bd06d2` é decisão deliberada na `release/2.0.1`, a interface de download em lote (`/storage`) **não foi revertida unilateralmente**. Caso a equipe decida reabilitar F18 em lote para estudantes e professores, os pontos exatos em `src/MoodleIFRN/` estão mapeados (`navigation.guard.ts`, `moodle-course.scss:106-120` e atualização autorizada de `course-navigation-races.test.cjs`). O download individual via `CoreFilepool` permanece preservado e funcional.
16. **Testes existentes:** `course-navigation-races.test.cjs:70-89`.
17. **Testes necessários:** Garantir que arquivos individuais e rotas de conteúdo/atividades continuam acessíveis sem interferência do bloqueio de `/storage`.
18. **Limitações encontradas:** Mesmo no Moodle Mobile 5.2.1 nativo, **não existe cancelamento de download em andamento** (apenas confirmação prévia de tamanho); recursos externos (URLs, LTI, vídeos incorporados) não são baixáveis; cálculo de tamanho retorna `0` para módulos sem arquivos baixáveis.

---

## 5. Plano objetivo para a Fase 02 (integrações mínimas em `src/MoodleIFRN/`)

Com base nas evidências acima, sem tocar em `src/core/`, `src/addons/`, configurações globais ou contratos protegidos:

1. **Lote 02/03/04/06 — `IfrnCourseHeaderComponent` e `IfrnCourseBreadcrumbComponent` (`moodle-course/`):**
   - Passar `[module]="module"` do `IfrnCourseBreadcrumbComponent` para `IfrnCourseHeaderComponent` em contexto de atividade (`moduleContext === true`).
   - No menu `⋮ Outros` em contexto de atividade (preservando intactos os 4 itens Figma no topo), restaurar:
     - **`Informações da atividade`** (`fas-circle-info`) → abre o modal nativo `CoreCourseModuleSummaryComponent` (restaurando acesso docente a `Sincronizar agora` para F09/F15, `Atualizar` e `Abrir no navegador` para F02/F05/F07).
     - **`Pesquisar no fórum`** (`fas-magnifying-glass`, somente quando `module.modname === 'forum'` e `CoreSearchGlobalSearch.isEnabled()` = `true`) → navega para a rota nativa `forum/search` com `{ courseId, forumId: module.instance }` (restaurando F15).
2. **Lote 05 — `IfrnCourseBreadcrumbBarComponent` (`moodle-course/course-breadcrumb-bar.ts`):**
   - Mapear `'grades-participants': 'Notas'` em `TAB_LABELS` (corrigindo o breadcrumb da aba docente de Notas em F11).
3. **Lote 06 — Calendário institucional (`academic-calendar/`):**
   - Ampliar `isCalendarCoursePath()` em `calendar-model.ts` para aceitar todas as abas legítimas do curso (`contents`, `participants`, `grades`, `grades-participants`, `notes`, `competencies`, `completion`, `overview`, `badges`), permitindo abrir `Calendário` em F16 de qualquer aba da disciplina.
   - Preservar `canEdit` (`event.canedit === true`) em `CalendarEvent` e adicionar ação `Editar evento` no detalhe de evento de `IfrnCourseCalendarComponent` → `IfrnCalendarNavigationService` → rota nativa `calendar/edit/:eventId`, respeitando estritamente `canedit`, conectividade online e `siteId` (sem criar formulário paralelo).
4. **Lote 01–07 — Testes de regressão dedicados em `src/MoodleIFRN/tests/`:**
   - Criar `src/MoodleIFRN/tests/teacher-native-features.test.cjs` cobrindo: perfis de estudante, professor com/sem edição, usuário com vínculos mistos, múltiplos sites (Acadêmico e Presencial com mesmos IDs numéricos de curso/atividade), troca de site/respostas atrasadas, avaliação/permissões, offline/sincronização, calendário docente, fórum e preservação do fluxo estudantil.
