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

## Fase 03 — 17/12/2026

Execução com Node 22.17.0 e node --test --test-reporter=tap "src/MoodleIFRN/tests/*.test.cjs". A linha de base teve 704/720 e as duas execuções ampliadas 718/734, com os mesmos 16 nomes de falhas. O recorte de teacher-native-features, course-grades-report, teacher-assign-sync, course-header e module-loading-header passou 38/38.

Oito testes de Notas cobrem troca de AVA, usuário no mesmo site, logout, retry concorrente, erros tardios, expiração, reentrada e resposta atrasada. Os seis testes de Assign exercitam métodos originais extraídos pela AST, com serviços controlados para online, offline, timeout, recusa, sincronização e conflito. Esta cobertura não comprova a fila SQLite no aparelho.

| Falhas anteriores | Evidência |
|---|---|
| academic-progress (1), course-menu-dsgov-colors (2), quiz-dsgov-colors (2) | Recorte Sass incompleto e verificações de blocos e seletores. Conferir fixtures e CRLF. |
| android-experiment (1) | Detector recusa node_modules vinculado a outro worktree. |
| course-trusted-sites (1), painel-logout-transition (2) | deleteSiteCredentials e hideNativeCourseHandoff ausentes no contexto dos testes. Revisar harness antes de concluir sobre o logout. |
| p04-session-quarantine-patch (3), tabs-outlet-patch (3), painel-logout-transition (1) | Reaplicação em cópias parciais. Conferir pré-requisitos do patch, incluindo navigator.ts. |

TypeScript, compilação Angular e Gradle passaram. ESLint dos arquivos afetados passou de 7 erros e 52 avisos para 6 e 47. Restam dois cabeçalhos de licença, três usos depreciados e um prefer-inject em course-header e course-breadcrumb-bar. Sem erro nos testes ou relatório de notas. git diff --check passou. Resultados de Android e API no [relatório](homologacao-docente-fase-03.md).

## 17/12/2026 — continuação docente em e22ec967a

Assign offline confirmado com sincronização manual na APK anterior de laboratório. Nota 87 e feedback relidos pela conta fictícia de estudante e nota conferida no livro pelo professor. Novo teste de montagem e desmontagem do seletor em teacher-native-features.test.cjs. Recorte de três arquivos com 30/30 e ESLint do teste aprovado. Sem mudança de produção, novo build ou commit nesta continuação. Próxima verificação com professor SUAP autorizado e seletor na APK candidata. Ver [evidências e limites](homologacao-docente-fase-03.md).

Executar na raiz `node --test src/MoodleIFRN/tests/teacher-native-features.test.cjs src/MoodleIFRN/tests/course-grades-report.test.cjs src/MoodleIFRN/tests/teacher-assign-sync.test.cjs`. O teste novo cobre sessão encerrada, rota de participantes, montagem única na rota docente, retorno à lista original e aba de notas do estudante.

## 17/12/2026 — Fase 03, recuperação e sincronização automática

Na APK de laboratório atualizada, a avaliação offline sobreviveu ao force-stop. Assign sincronizou automaticamente 87 → 88 com feedback. Um novo evento no Moodle. Livro de notas e conta de aluno confirmaram 88. O seletor de turma ficou acessível após ajuste de moodle-course.scss. Cobertura adicional em teacher-native-features.test.cjs e teacher-assign-sync.test.cjs. Recorte 32/32, ESLint desses testes, Sass, Angular, Gradle, assinatura e git diff --check aprovados. Base e22ec967a, sem commit. [Evidências e limites](homologacao-docente-fase-03.md). Próximos testes exigem troca de conta com fila pendente em laboratório e validação institucional SUAP separada.

## 20/12/2026 — Fase 04, menu da foto e conflito offline

[Relatório e matriz](homologacao-docente-fase-04.md). Branch docente e22ec967a, sem commit. course-header.ts/html/scss e teste do perfil. Modo de edição controla atalhos para o Moodle Web somente com update confirmado. Não ativar edição por URL ou simular sessão. Pixel_4_2 confirmou prof-completo e ocultação para aluno-lab. Assign preservou a revisão 90 do servidor e descartou a pendência 89 com aviso após troca de conta. 37/37 focados, APK debug em D:/MoodleIFRN-ProfessorLab/builds/fase04/ifrn-lab-fase04.apk. Próximos passos incluem troca sem conflito, anexos, moderação e homologação SUAP autorizada.

## 20/12/2026 — diretriz vigente para professor e administrador

A referência de funcionalidades é a [main de suap-ava-suite/mobileapp-moodle](https://github.com/suap-ava-suite/mobileapp-moodle/tree/0f1057346b766224355f61bd4425d25b2646db33), SHA conferido com git ls-remote. A main declara 5.3.0, a branch feat/ifrn-teacher-native-features usa 5.2.1. A comparação foi feita por leitura, sem atualizar a base nem integrar branches.

A interface IFRN deve manter o Painel e a navegação dos estudantes. Expor apenas operações que tenham implementação no cliente de referência e autorização do Moodle no contexto ativo. A main não contém seletor de perfil administrador/professor nem interruptor de edição de curso na foto. A opção de administração update não comprova a presença desse editor móvel. O interruptor e os atalhos Web experimentais da Fase 04 foram retirados. Não restaurar a experiência antiga a partir das capturas ou da APK anterior. O teste do cabeçalho voltou ao contrato anterior. Mantidas as correções da aba de notas e isolamento de sessão da Fase 03.

Ver [comparação com a main](homologacao-docente-fase-04.md).
