# Registro de Defeitos e Limitações — Homologação Docente Fase 02 (`release/2.0.1`)

- **Branch:** `release/2.0.1` (commit base `7adcaba9a88f6cf886011956d718a6373a0a708e`)
- **Worktree:** `C:/Users/T-GAMER/mobileapp-moodle-release-2.0.1`
- **Escopo de correção permitido:** exclusivamente `src/MoodleIFRN/`

---

## 1. Defeitos identificados e corrigidos na Fase 02 (dentro de `src/MoodleIFRN/`)

### DEF-01 — Notificações push não eram desregistradas no Moodle ao fazer logout explícito (`Sair da conta`)
- **Funcionalidade:** F17 (Notificações após logout / troca de conta)
- **Severidade:** **ALTO** (risco de privacidade entre contas no mesmo aparelho)
- **Origem:** Código institucional (`src/MoodleIFRN/services_mobile/moodle-site.service.ts`) em interação com `CorePushNotificationsProvider` (`src/core/features/pushnotifications/services/pushnotifications.ts:146-155`).
- **Causa raiz:** `MoodleSiteService.performLogoutActiveAccount()` invocava `CoreSites.logout({ forceLogout: true, removeAccount: false })`, que dispara apenas `CoreEvents.LOGOUT` (sem disparar `CoreEvents.SITE_DELETED`). Como `CorePushNotificationsProvider` escuta exclusivamente `CoreEvents.SITE_DELETED` para chamar `unregisterDeviceOnMoodle(site)` e `cleanSiteCounters(siteId)`, o dispositivo permanecia registrado em `user_devices` no servidor Moodle após o logout.
- **Correção aplicada:** adicionado `unregisterPushForSiteOnLogout(site)` em `src/MoodleIFRN/services_mobile/moodle-site.service.ts` (linhas 687–745), executado **antes** de `CoreSites.logout(...)`, invocando dinamicamente `CorePushNotifications.unregisterDeviceOnMoodle(site)` (WS `core_user_remove_user_device`, com fila nativa `pendingUnregistersTable` em caso offline) e `CorePushNotifications.cleanSiteCounters(site.getId())`, protegido por timeout de 2.500 ms com `clearTimeout` no `finally` para nunca travar o logout.
- **Teste de regressão criado:** `teacher-native-features.test.cjs` — teste #10 (`F17: logoutActiveAccount desregistra push e limpa contadores antes de CoreSites.logout sem travar se falhar`) + validação real dos WS `core_user_add_user_device` e `core_user_remove_user_device` (`removed: true`) no Moodle 5.2.6+ de laboratório.
- **Status:** **Corrigido e verificado por teste automatizado e laboratório WS; validação física com FCM/APNs pendente.**

### DEF-02 — Ação `Atualizar` (`action: 'refresh'`) do modal nativo `Informações da atividade` era ignorada
- **Funcionalidade:** F02 / F05 / F09 (`CoreCourseModuleSummaryComponent`)
- **Severidade:** **MÉDIO** (estado desatualizado ao acionar atualização manual no resumo da atividade)
- **Origem:** Alteração da Fase 01 em `src/MoodleIFRN/moodle-course/course-header.ts` (`openModuleSummary()`).
- **Causa raiz:** `openModuleSummary()` tratava `result?.action === 'sync'`, mas não tratava `result?.action === 'refresh'` emitido pelo botão nativo `Atualizar` de `CoreCourseModuleSummaryComponent`.
- **Correção aplicada:** `openModuleSummary()` passou a invalidar o cache do módulo via `prefetchHandler.invalidateModule(module, courseId)` ou `CoreCourseModulePrefetchDelegate.invalidateModules([module], courseId)` quando `result?.action === 'refresh'` e o site ativo permanece inalterado.
- **Teste de regressão criado:** `teacher-native-features.test.cjs` — teste #9 (`F05/F09: ação refresh do modal de resumo nativo invalida cache do módulo no site ativo`).
- **Status:** **Corrigido e aprovado.**

### DEF-03 — Salas reais de `praticas` (Prática Profissional/Estágio) retornadas por `/api/v1/diarios/` eram silenciosamente descartadas no Painel AVA
- **Funcionalidade:** F01 (Visualizar disciplinas docentes no Painel AVA)
- **Severidade:** **ALTO** (disciplinas reais de orientação/prática profissional ficavam invisíveis para docentes e estudantes)
- **Evidência concreta no backend (`djangoapp-painel_ava-govbr/src/painel/v1/services.py`):**
  - `praticas` (linhas 49, 374–375, 485) contém cursos Moodle reais (`CODIGO_PRATICA_REGEX`) com `id`, `fullname`, `viewurl`, `ambiente`, `visible` e `professores`, processados pelo mesmo `_merge_course` dos `diarios` e já buscados pelo `PAINEL_COURSES_SCRIPT` (`painel-courses.test.mjs`).
  - `reutilizaveis` (linhas 568–585) **não são cursos Moodle** — são objetos `ArquivoBackup` (arquivos `.mbz` de backup), sem `courseId` Moodle, devendo permanecer omitidos do modelo de cursos.
- **Causa raiz:** `buildNativePainelModel()` (`src/MoodleIFRN/painel/painel-native-model.ts:269`) e `fetchPainelDashboard()` (`src/MoodleIFRN/mobilemoodle/core_mobile/api-painel.ts:310`) liam apenas `diarios`, `coordenacoes` e `autoinscricoes`, ignorando `praticas`.
- **Correção aplicada:** incluídas as entradas de `praticas` junto a `groups.diarios` em `painel-native-model.ts` e `api-painel.ts` com deduplicação por `${site}:${id}`, preservando o layout Figma de 3 abas e mantendo `reutilizaveis` omitido.
- **Teste de regressão criado:** `teacher-native-features.test.cjs` — teste #11 (`F01 Painel AVA: buildNativePainelModel inclui salas de praticas deduplicadas sem expor reutilizaveis (.mbz)`).
- **Status:** **Corrigido e aprovado.**

### IMP-02 — Impedimento legítimo de autenticação contra `http://10.0.2.2:8084` diretamente na APK institucional `release/2.0.1`
- **Severidade:** **BLOQUEIO ARQUITETURAL LEGÍTIMO (política de segurança da release)**
- **Evidência real no emulador `Pixel_4_2` (`02-pixel4-deeplink-login.png`):** ao disparar o deep link oficial `moodlemobile://link=http://10.0.2.2:8084/course/view.php?id=2` na APK `com.moodle.moodlemobile`, o aplicativo exibiu `"Error — This site URL cannot be opened in this app."`.
- **Causa raiz:** `moodle.config.json:90-96` declara 5 sites fixos HTTPS do IFRN (`academico`, `presencial`, `projetos`, `aberto`, `moodle.ead`) e `CoreLoginHelper.isSiteUrlAllowed()` (`src/core/features/login/services/login-helper.ts:374-381`) rejeita qualquer URL fora dessa lista, enquanto `MarketplaceIfrnPage` aceita apenas o fluxo OAuth SUAP. Como é proibido alterar `moodle.config.json`/`src/core/` ou criar bypass de login, a homologação de interface autenticada na APK institucional requer login OAuth SUAP com conta docente institucional autorizada.

---

## 2. Impedimento de assinatura encontrado no celular físico USB (Moto G20)

### IMP-01 — Divergência de certificado de assinatura entre a APK instalada no Moto G20 e a keystore debug local
- **Severidade:** **BLOQUEIO DE INSTALAÇÃO SEM PERDA DE DADOS (preservação obrigatória de sessão)**
- **Evidência verificada via `apksigner verify --print-certs`:**
  - `com.moodle.moodlemobile` instalado no Moto G20 (`ZF523NR2XV`, `lastUpdateTime=2026-12-11 16:44:13`): SHA-256 do certificado **`bd390ec254a416f28b67f6edc52e840f76450217e59a9ea6feefe351ecefad2d`**.
  - APK Debug gerada nesta estação Windows (`~/.android/debug.keystore`): SHA-256 do certificado **`a0e22064dcf5ff7eb40eba84f3c21a7324869eb59a1f34839687b32d1efdbf62`**.
- **Ação tomada conforme `AGENTS.md` e Seção 13:** preservada integralmente a instalação e sessão atual do Moto G20 (não foi executado `adb uninstall` nem `pm clear`). A instalação e os testes de ciclo de vida Android da nova APK foram executados no emulador isolado recomendado **`Pixel_4_2` (`emulator-5554`, Android 16 / API 36)**.
- **Resolução operacional:** para instalar no Moto G20, é necessário ou compilar/assinar com a mesma keystore que gerou `bd390ec2…`, ou autorização explícita do usuário para desinstalar a versão atual do aparelho antes de instalar a nova APK debug.

---

## 3. Limitações upstream do Moodle Mobile 5.2.1 (fora de `src/MoodleIFRN/` — não alteradas)

| Código | Funcionalidade | Arquivo upstream | Limitação confirmada | Classificação |
|---|---|---|---|---|
| LIM-UP-01 | F08 (Atribuir notas) | `src/addons/mod/assign/components/edit-feedback-modal/edit-feedback-modal.ts` | Não valida min/max no cliente antes de chamar `mod_assign_submit_grading_form`, não envia `sendstudentnotifications` e `submitGrade()` não apresenta alerta se o WS retornar erro. | MÉDIO (upstream, fora de escopo) |
| LIM-UP-02 | F07 (Rubricas/Guias) | `src/addons/mod/assign/components/submission/submission.ts` | Apenas `advancedgrading[0].method === 'simple'` é editável no app; rubricas, guias de avaliação e múltiplos avaliadores exigem navegador web (agora acessível via `Informações da atividade → Abrir no navegador`). | PARCIALMENTE SUPORTADA (upstream) |
| LIM-UP-03 | F09 (Avaliação offline) | `src/addons/mod/assign/services/database/assign.ts` | Chave primária de `addon_mod_assign_submissions_grading` é `(assignid, userid)` sem `attemptnumber`. | BAIXO (upstream) |
| LIM-UP-04 | F10 (Feedback) | `src/addons/mod/assign/feedback/` | `assignfeedback_file` e `assignfeedback_editpdf` são somente leitura no app; `assignfeedback_offline` inexiste na 5.2.1. | PARCIALMENTE SUPORTADA (upstream) |
| LIM-UP-05 | F11 (Livro de notas) | `src/core/features/grades/` | Não existe matriz da turma (`gradereport_grader`) nem edição direta no livro de notas na 5.2.1; acesso docente ocorre por `grades-participants` → notas individuais por aluno. | PARCIALMENTE SUPORTADA (upstream) |
| LIM-UP-06 | F12/F13 (Anotações) | `src/addons/notes/` | Não existe edição de anotações existentes (`core_notes_update_notes`) na 5.2.1. | PARCIALMENTE SUPORTADA (upstream) |
| LIM-UP-07 | F03 / F06 / F14 / F15 | `src/core/features/user/`, `src/addons/mod/assign/`, `messages/`, `forum/` | Ausentes na 5.2.1: filtro por grupo/papel na lista de participantes, download em ZIP de entregas, envio de mensagem em massa, `grade_forum`, dividir/mover discussões e gerenciar assinatura em tópicos existentes. | PARCIALMENTE SUPORTADA (upstream) |

---

## 4. Contratos e observações institucionais preservados

1. **F01 (`praticas` incluído e `reutilizaveis` corretamente omitido no Painel AVA):** confirmado em `djangoapp-painel_ava-govbr/src/painel/v1/services.py` que `/api/v1/diarios/` consulta todos os ambientes Moodle pelo `username` sem filtro exclusivo de estudante; `praticas` (cursos Moodle reais) agora é mesclado em `groups.diarios` (DEF-03), enquanto `reutilizaveis` (arquivos `.mbz` de `ArquivoBackup`) permanece corretamente omitido.
2. **F13 (`toggleDelete` na aba `Anotações` do curso):** preservada a restrição de não modificar `src/addons/notes/`; exclusão e adição completas permanecem funcionais via `Participantes → Perfil → Anotações`.
3. **F16 (`course.visible !== 0` no seletor do calendário):** contrato protegido por `academic-calendar.test.cjs:226` mantido inalterado.
4. **F18 (bloqueio `/storage`):** bloqueio intencional IFRN (`8e3bd06d2`) protegido por 2 testes em `course-navigation-races.test.cjs:70-89` mantido inalterado.
5. **17 falhas pré-existentes na suíte Node (linha de base `7adcaba9a`):** todas reconfirmadas idênticas linha a linha (`705/722`, 0 novas falhas) — não pertencem às alterações docentes.

## Fase 03 — isolamento e rota docente

- DEF-04. A consulta de notas conservava apenas o ID do site. Uma linha antiga podia abrir outro curso no AVA atual, uma invalidação pendente podia consultar outra conta e erros antigos podiam ser exibidos depois de sair. Seis casos reproduziram falhas antes da correção. O componente agora associa cada resultado à instância do site, usuário e consulta, exige login ativo, verifica a origem da linha, deduplica o retry e encerra observadores ao destruir a tela. Respostas vencidas são descartadas. O helper nativo continua responsável pela navegação já iniciada.
- DEF-05. No Pixel e em GRADES_PARTICIPANTS_PAGE_NAME a rota é participant-grades. Os testes antigos só usavam grades-participants. A rota real reproduziu breadcrumb incorreto e recusa do calendário. As duas grafias agora funcionam. Na rota docente o seletor distingue a turma das notas pessoais.
- Pendência. O card na reconexão ficou temporariamente sem confirmação de vínculo no laboratório. A causa segue em aberto. Não transferir conclusões de autenticação do pacote de laboratório para SUAP.

## Seletor encoberto na aba de notas

Confirmado e corrigido no laboratório. core-split-view absoluto recebia os toques sobre o relatório. A regra de flex restrita ao host do seletor preserva a lista e deixa o controle acessível. Reprodução no Pixel_4_2 e teste do CSS compilado em teacher-native-features.test.cjs. Ver [Fase 03](homologacao-docente-fase-03.md).
