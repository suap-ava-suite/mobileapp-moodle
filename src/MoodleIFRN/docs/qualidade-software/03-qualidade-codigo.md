# 03 — Auditoria de Qualidade de Código e Arquitetura

**Referência ISO/IEC 25010:** Manutenibilidade (Modularidade, Reusabilidade, Analisabilidade, Modificabilidade e Testabilidade)  
**Base verificada:** `release/2.0.1` (`c39deb2c5`)

---

## 1. Métricas Estáticas Medidas (`src/MoodleIFRN/`)

| Categoria | Arquivos | LOC | Tamanho |
|---|---:|---:|---:|
| Código não-vendor (`src/MoodleIFRN/` excl. `tests/`, `docs/`, `diagnosticos/`, `static/vendor/`) | 151 | 50.552 | — |
| Código Angular ativo (excl. `mobilemoodle/`, `scripts/`, `.cjs/.mjs`) | 88 (59 `.ts`) | 32.337 | — |
| `mobilemoodle/` total (legado + compartilhados + vendor) | 2.890 (23 `.ts`) | 4.947 (`.ts`) | 3,68 MB (2,53 MB só em `static/vendor/`) |
| ESLint (`src/MoodleIFRN/**/*.{ts,js,mjs,cjs}`) | 209 | — | **454 erros / 455 avisos** |
| Tipagem estrita (`any` / `@ts-ignore` / `@ts-expect-error`) em todos os 82 `.ts` | 82 | — | **0 `any`, 0 `@ts-ignore`, 0 `@ts-expect-error`** |

### Diferenciação: Diagnósticos Estilísticos vs. Problemas Reais no ESLint

Dos **454 erros** de ESLint em `src/MoodleIFRN/`, **~93% são puramente estilísticos** (`@typescript-eslint/naming-convention`: 152, `@stylistic/max-len`: 101, `header/header`: 39, `curly`: 37, `padding-line-between-statements`: 26, `function-paren-newline`: 23, `spaced-comment`: 10, `padded-blocks`: 7, `function-call-argument-newline`: 5, `lines-between-class-members`: 4).  
Os **~28 diagnósticos com valor funcional/manutenção** concentram-se em:
- `no-unused-vars` / `@typescript-eslint/no-unused-vars`: **14 ocorrências** (código morto/parâmetros ignorados).
- `promise/always-return`: **4 ocorrências** (cadeias `.then()` sem retorno explícito).
- `no-console`: **3 erros** (e **91 chamadas `console.*`** em código de produção/scripts quando contados também os trechos com `eslint-disable-next-line no-console`).
- `@typescript-eslint/no-deprecated`: **2 ocorrências**.
- `no-useless-escape`: **5 ocorrências**.

---

## 2. Complexidade Ciclomática, God Classes e Acoplamento (`AUD-P2-07`)

| Arquivo | LOC | Imports | Métodos/Fns | Pontos de ramificação (`if/loop/case/catch/?:/&&/\|\|/??`) | `catch` | Responsabilidades acumuladas |
|---|---:|---:|---:|---:|---:|---|
| `services_mobile/moodle-site.service.ts` | **3.251** | **40** | **88** | **499** (`213 if`) | 31 | **9 responsabilidades:** sanitização/identidade, idioma, logout/troca de conta, overlay de handoff, shell global/hardware back, OAuth IAB/deep links, multi-conta `CoreSites`, abertura de curso + `MutationObserver`, descoberta de provedores. |
| `services_mobile/painel-ava.service.ts` | **1.903** | 12 | 50 | **453** (`154 if`) | 36 | Lease de IAB, refresh silencioso, método monolítico **`authenticateWithBrowser()` (~800 LOC)** com JS ES5 inline em string, scraping de autoinscrição, stubs JWT v1 mortos e persistência dupla. |
| `moodle-course/course-header.ts` | **890** | **23** | 49 | **202** (`78 if`) | 15 | Barra de curso, 4 gavetas/modais (Perfil + subviews, Acessibilidade, Ajuda, Outros), sondagem de blocos, calendário, notificações/mensagens/emblemas, navegador SUAP, logout e resolução de foto/nome. |
| `services_mobile/suap-entry.service.ts` | **867** | 20 | 20 | **217** (`95 if`) | 12 | PKCE mobile, fallback IAB legado, resolução de perfil nativo, detecção de divergência de conta e staging atômico. |
| `services_mobile/ifrn-session-isolation.ts` | **689** | 16 | 20 | **301** (`57 if`) | 8 | Protocolo P0.4 de quarentena, reconciliação de credenciais e callbacks SSO. |
| `painel/painel.ts` | **711** | 22 | 38 | **141** (`48 if`) | 13 | Host Angular + ponte iframe legada (`MoodleIfrnBridge`, `onWindowMessage`, `syncFrameAppearance`) + abertura de curso + navegador interno + logout. |

- **Acoplamento Hub-and-Spoke:** `MoodleSiteService` é importado diretamente por `navigation.guard.ts`, `painel.ts`, `marketplace-ifrn.ts`, `course-header.ts`, `course-breadcrumb-bar.ts`, `calendar-data.service.ts`, `progress.service.ts` e `moodle-open-course.ts`. Isso impede carregamento preguiçoso (lazy loading) e eleva o raio de impacto de qualquer edição no serviço.
- **Tipagem frágil em fronteiras dinâmicas:** Embora não exista `any`, há ~400 LOC de JavaScript embutido como strings literais (`painel-ava.service.ts:558-572, 920-1285, 1550-1615`; `painel-courses.ts:19-117`) que escapam totalmente da checagem de tipos do TypeScript — origem direta de bugs de compatibilidade como `AbortSignal.timeout` (`AUD-P1-04`).

---

## 3. Código Morto, Resíduos Legados e Artefatos Acidentais (`AUD-P1-11`, `AUD-P2-07`, `AUD-P3-03`)

| Severidade | Local | Evidência objetiva | Impacto |
|---|---|---|---|
| **P1** (`AUD-P1-11`) | `angular.json:43-47` + `src/MoodleIFRN/mobilemoodle/` | Copia `mobilemoodle/**/*` inteiro para `www/mobilemoodle/`: ~**2.840 arquivos (~3,0 MB lógicos / ~14 MB em disco)** sem uso no runtime Angular (`static/vendor/ionic` 1,80 MB, `static/vendor/ionicons` 0,73 MB duplicando `ionicons`, `mobilemoodle.js` 103,5 KB, `mobilemoodle.css` 48,1 KB, `.ts`/`.scss` brutos e `index.html`). | Incha APK/IPA, tempo de empacotamento e dispara **14+ avisos de arquivos TS não utilizados** no `ng build`. |
| **P2** (`AUD-P2-07`) | `src/MoodleIFRN/painel/painel.ts:47-52, 96, 100, 114, 294-301, 340, 361-412, 682-708` + `navigation/painel-host-layout.ts` | `painel.html` não contém `<iframe>`, mas `painel.ts` continua registrando `window.MoodleIfrnBridge` e `window.addEventListener('message', onWindowMessage)` em todo `ngOnInit`/`ionViewDidEnter` e nunca remove no `ionViewWillLeave()`. | Superfície global desnecessária (`window.MoodleIfrnBridge`), listener ocioso e módulo `painel-host-layout.ts` órfão. |
| **P3** (`AUD-P3-03`) | `academic-calendar/*.ts` (5 arquivos, linhas 14–24) | `export interface ActivityCompletion` copiada de forma idêntica nos 5 arquivos sem nenhum consumidor. | Ruído de manutenção. |
| **P3** (`AUD-P3-03`) | `services_mobile/painel-ava.service.ts:201-330, 1693-1725, 1864-1870` | `readJwtPayload`, `isValidPainelToken`, `describeHttpError`, `getSafeHttpErrorDiagnostic`, `getDiarios`, `inspectDiarios`, `getToken`, `hasValidToken` nunca chamados em produção. | ~170 LOC mortas em classe já crítica. |
| **P3** (`AUD-P3-03`) | `services_mobile/auth.service.ts:128, 138-228, 283-322, 347-354` + `biometric.service.ts` | Fluxos legados de login com senha/JWT (`login`, `refresh`, `verify`, `saveSession`, `restoreSession`, `HttpClient`) nunca invocados; `BiometricService` só tem `disable()` chamado em produção (`suap-entry.service.ts:558`). | ~260 LOC de superfície morta de autenticação/token. |
| **P3** (`AUD-P3-03`) | `services_mobile/moodle-site.service.ts:837-850, 1107-1148, 1252/1270, 2227-2235` | `openCourseAccountLogout()` nunca chamado (e com vazamento de subscription na L1145); bloco inalcançável em L2227–2235; `ensurePainelRouteRegistered()` redundante com `login.module.ts:44-48`. | Complexidade desnecessária no arquivo mais crítico. |
| **P3** (`AUD-P3-03`) | Raiz do repositório: `=22.17` (0 B), `m2.js` (1,3 KB), `npm` (442 B), `painel500.txt` (434 KB / 10.311 linhas), `shot.sh` (221 B), `graphify-out/` (544 KB), `src/graphify-out/` (600 KB) | Arquivos temporários/diagnósticos commitados acidentalmente na `release/2.0.1`. | Poluição de repositório e risco de confusão em build/empacotamento. |
| **P4** (`AUD-P4-01`) | `painel/painel-native.ts:89` | `readonly highContrast = signal(false)` nunca lido nem atualizado. | Código morto trivial. |

---

## 4. Duplicação de Lógica e Estilos

1. **Estado de acessibilidade triplicado e dessincronizado (`AUD-P0-06`):** `painel-native.ts` (acesso direto a `localStorage['ifrn_a11y_prefs']`), `course-accessibility.ts` (cache `this.ready` único em `IfrnCourseAccessibilityService`) e `mobilemoodle/core_mobile/app-accessibility.ts` competem pela mesma chave e sobrescrevem preferências um do outro.
2. **Animação e sondagem de blocos duplicadas (`AUD-P2-07`):** `drawerAnimation()` é idêntica em `course-menu.ts:105-131` e `course-header.ts:861-887`; `hasVisibleCourseBlocks()` / `refreshVisibleBlocks()` são duplicadas em `course-menu.ts:30-55,192-219` e `course-header.ts:618-664` (duplicando chamadas WS).
3. **Verificação de host AVA e resolução de identidade duplicadas (`AUD-P3-03`):** Checagem de `ava.ifrn.edu.br` repetida em 6 arquivos; leitura de proprietário `ifrn_username`/`ifrn_painel_owner` repetida em 4 arquivos (`progress.service.ts:75`, `calendar-data.service.ts:512`, `ifrn-language.ts:2921`, `painel-ava.service.ts:1819`); cadeia de prioridade de nome de exibição repetida em 4 arquivos.
4. **Duplicação de CSS e fontes (`AUD-P2-07`):** `painel-native-theme.css` (48,4 KB) + `painel-native.scss` (37,6 KB) injetam **86 KB** de CSS encapsulado em `PainelNativeComponent`; `@font-face` de `Rawline` (328 KB) é declarado com dois caminhos distintos (`moodle-course.scss:4-12` vs `painel-native-theme.css:1-30`), empacotando cópia duplicada das fontes.

---

## 5. Vazamentos de Memória, Listeners, Subscriptions e Timers

| ID | Severidade | Arquivo e linha | Mecanismo de retenção / vazamento |
|---|---|---|---|
| `AUD-P1-12` | **P1** | `src/MoodleIFRN/moodle-course/course-breadcrumb-bar.ts:181-186` | Instâncias de `page-core-course-index` cacheadas na pilha Ionic mantêm `this.router.events.subscribe(...)` ativo para **todos** os cursos visitados na sessão, executando `refreshTrail()` em cada `NavigationEnd` sem verificar se o destino pertence ao `effectiveCourseId`. |
| `AUD-P2-07` | **P2** | `src/MoodleIFRN/academic-calendar/calendar-data.service.ts:95, 187-192` | `panelSites: Map<string, CoreSite>` em singleton `root` nunca é limpo no `CoreEvents.LOGOUT`, retendo referências a `CoreSite` (e seus tokens/bancos) após sair da conta até o próximo `panelScope()`. |
| `AUD-P3-03` | **P3** | `src/MoodleIFRN/moodle-course/course-breadcrumb-bar.ts:42, 204-206` | `courseMetaCache` (Map em escopo de módulo) não tem teto nem TTL e só é limpo por observer ligado à instância; se o logout ocorrer no Painel após destruir as instâncias de curso, permanece em memória. |
| `AUD-P3-03` | **P3** | `src/MoodleIFRN/academic-progress/progress-store.ts:25` + `progress.service.ts:69` | `AcademicProgressStore.snapshots` só limpa quando `watches.size === 0`; como os cards do Painel ficam montados na pilha Ionic, o Map cresce sem teto/TTL durante a sessão. |
| `AUD-P3-03` | **P3** | `src/MoodleIFRN/painel/painel.ts:316-320, 340, 361-381` | `ionViewWillLeave()` não chama `unregisterBridge()`, mantendo `window.MoodleIfrnBridge` e listener `message` ativos enquanto o Painel está em cache. |
| `AUD-P3-03` | **P3** | `src/MoodleIFRN/services_mobile/moodle-site.service.ts:1139-1146` | `openCourseAccountLogout()` (atualmente morto) limpa o array `courseOAuthBrowserSubscriptions = []` no `exit` sem chamar `.unsubscribe()` nas 3 subscriptions. |
| `AUD-P4-01` | **P4** | `src/MoodleIFRN/services_mobile/suap-entry.service.ts:370` | `document.addEventListener('resume', () => ...)` anônimo em singleton `root` (não acumula em produção, mas não é removível em testes). |

*(Pontos positivos verificados: `course-sso-browser.ts`, `suap-profile-browser.service.ts`, `course-content-readiness.ts`, `calendar-navigation.service.ts`, `progress.service.ts` e `quiz-navigation-swipe.ts` descartam adequadamente seus timers, subscriptions e `MutationObserver`s no encerramento/destruição.)*
