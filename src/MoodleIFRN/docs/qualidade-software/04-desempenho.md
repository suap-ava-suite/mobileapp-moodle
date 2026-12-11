# 04 — Auditoria de Desempenho e Consumo de Recursos

**Referência ISO/IEC 25010:** Eficiência de Desempenho (Comportamento Temporal, Utilização de Recursos e Capacidade)  
**Base verificada:** `release/2.0.1` (`c39deb2c5`) · Node `v22.23.2` · Medições locais reproduzíveis (nenhuma estimativa apresentada como medição real; tempos de cold start em iPhone/Android físico não foram medidos nesta sessão).

---

## 1. Medições Reais de Build e Tamanho de Bundles (Produção)

Executado build de produção isolado (`NODE_OPTIONS=--max-old-space-size=8192 NODE_ENV=production npx ng build --configuration=production --output-path=<tmp>`) sem modificar a árvore de trabalho:

| Métrica medida | Valor real | Referência / Observação |
|---|---:|---|
| Tempo total do build de produção (`ng build`) | **78,94 s** (`78.935 ms`) | — |
| **Bundle inicial (`initial`)** | **5,42 MB** | **Excedeu o budget de `5,00 MB` em `+418,96 kB`** (`angular.json:84-89`) |
| `main.<hash>.js` | **4.312,0 kB** (`4,21 MB`) | Carregado antes da primeira tela útil |
| `styles.<hash>.css` | **904,8 kB** (`0,88 MB`) | Inclui `moodle-course.scss` (`79,6 KB` fonte) de forma ansiosa no boot |
| Total de chunks JS emitidos | **603 arquivos · 12,95 MB** | `angular.json:79` define `optimization.scripts: false` (herdado do upstream) |
| Pasta `assets/` copiada para `www/assets/` | **18 MB** | Inclui assets Moodle e idiomas |
| Pasta `mobilemoodle/` copiada para `www/mobilemoodle/` | **~14 MB em disco** (`3,68 MB` lógicos, `2.890` arquivos) | `2.816` arquivos (`2,53 MB`) são `static/vendor/ionic` + `ionicons` **100% não usados pelo app Angular** |
| Build dev pré-existente em `www/` (para comparação) | **130 MB** (`main.js` 11,6 MB + `vendor.js` 5,8 MB + sourcemaps) | Não entra em produção (`sourceMap: false` em prod) |

### Top Chunks JS/CSS no Build de Produção Medido

| Arquivo emitido | Tamanho (kB) |
|---|---:|
| `main.c6a28c0cf1089828.js` | 4.312,0 |
| `styles.b14c7fea801442f8.css` | 904,8 |
| `56421.3df28c08d0e0987a.js` | 850,6 |
| `25632.59950585d1a1d52b.js` | 569,2 |
| `60400.80f0db332388a569.js` | 406,2 |
| `22868.3c49ab44996fa954.js` | 397,0 |
| `14026.60d5fe7d9f6900cb.js` | 395,8 |
| `93230.455e121cbbd7f57a.js` | 395,5 |
| `61942.d054b1d559747aca.js` | 219,7 |
| `19527.cc6ad8b8421b3328.js` | 181,9 |
| `common.dd6ddbcf187e8596.js` | 146,0 |

---

## 2. Benchmark Reproduzível — Modelo e Filtros do Painel AVA

Medido em Node `v22.23.2` com dados sintéticos (50 execuções de `buildNativePainelModel` e 100 execuções de `listPainelFilterOptions` + `filterPainelCourses` com 2 AVAs e IDs repetidos):

| Cenário | `buildNativePainelModel` (média) | `listPainelFilterOptions` + `filterPainelCourses` (média) |
|---|---:|---:|
| **40 disciplinas** | `0,543 ms` | `0,158 ms` |
| **200 disciplinas** | `1,780 ms` | `0,020 ms` |
| **500 disciplinas** | `3,914 ms` | `0,019 ms` |

- **Conclusão do micro-benchmark:** O processamento puro do modelo Angular e dos filtros em memória é sub-milissegundo a poucos milissegundos mesmo com 500 disciplinas — os gargalos reais de desempenho **não** estão no algoritmo de filtro, e sim em **carregamento inicial do bundle, rede (N+1/duplicação), `JSON.parse()` repetido, Change Detection em componentes `Default` e observadores DOM em navegações repetidas**.

---

## 3. Gargalos de Desempenho Comprovados

### `AUD-P1-10` — Cascata HTTP N+1 sequencial para docentes + requisições WS duplicadas ao abrir cursos
- **Severidade:** P1 — Alto
- **Arquivo e linha:**
  - `src/MoodleIFRN/painel/painel-course-teachers.ts:52-97, 112-138, 195-206`
  - `src/MoodleIFRN/painel/painel.ts:231-240, 318, 341`
  - `src/MoodleIFRN/services_mobile/moodle-site.service.ts:2283-2285`
  - `src/MoodleIFRN/moodle-course/course-header.ts:236` e `course-menu.ts:171`
  - `src/MoodleIFRN/academic-progress/progress.service.ts:191, 203-205`
- **Evidência:**
  1. `painel.ts:318` (`ionViewWillLeave`) executa `clearMoodleTeacherNames()`, descartando `moodleTeacherNames` e `teacherRequest` toda vez que o estudante entra em um curso; ao voltar (`ionViewDidEnter`, L341) ou trocar de aba (`onNativeGroupChange`, L231), `loadMoodleTeacherNames()` refaz todas as consultas sem cache por conta/ambiente.
  2. Quando os contatos não vêm preenchidos, `painel-course-teachers.ts:195-206` percorre curso a curso em um `for` sequencial (`await readCourseTeachers`), que pagina `core_enrol_get_enrolled_users` sequencialmente até `MAX_PARTICIPANT_PAGES = 5` (100 usuários/página) — até **5 × N requisições sequenciais** (ex.: 75 requisições para 15 cursos) a cada retorno ao Painel.
  3. Na abertura do curso, `moodle-site.service.ts:2283` bloqueia a navegação aguardando `CoreCourses.getUserCourses(false, siteId)` (forçando rede sem preferir cache) e aloca `.map(this.toCourseSummary)` só para checar `.some(c => c.id === courseId)`.
  4. Logo ao montar o curso, `course-header.ts:236` e `course-menu.ts:171` chamam `CoreBlockHelper.getCourseBlocks(courseId)` em duplicidade, enquanto `progress.service.ts:191,203-205` dispara `CoreSitesReadingStrategy.ONLY_NETWORK` a cada `NavigationEnd`, `resume` e `visibilitychange`.
- **Causa raiz:** Ausência de cache em memória com TTL/escopo de conta+AVA para docentes, duplicação de sondagem de blocos entre header e menu e uso de estratégia somente-rede em eventos frequentes.
- **Impacto:** Aumento perceptível de latência na abertura do curso, tráfego móvel redundante e sobrecarga nos servidores Moodle em horários de pico (muitos alunos simultâneos).
- **Procedimento de reprodução:** Abrir o Painel com 10+ diários sem docentes no payload inicial, abrir um curso e voltar 3 vezes observando o tráfego de rede WS.
- **Correção recomendada:**
  1. Cachear `moodleTeacherNames` em memória com chave `(accountIdentity, siteUrl, courseId)` e TTL curto (ex.: 10–15 min), limpando explicitamente em logout/troca de conta e refresh manual; limitar concorrência com pool pequeno (ex.: 3) em vez de cascata sequencial.
  2. Centralizar `getCourseBlocks(courseId)` em um serviço/sinal compartilhado entre `course-header` e `course-menu`.
  3. Em `progress.service.ts`, aplicar cooldown/debounce entre `NavigationEnd` consecutivos (ex.: 15–30 s) sem perder atualização após conclusão de atividade.
- **Risco da correção:** Baixo a médio (obrigatório manter isolamento estrito por conta e ambiente).
- **Teste necessário:** Teste de contagem de requisições WS em 3 ciclos Painel ↔ Curso (antes vs. depois) e teste de invalidação por troca de conta/logout.

### `AUD-P1-11` — Inchaço do bundle inicial (`5,42 MB`) e `2.840` arquivos legados copiados para `www/mobilemoodle/`
- **Severidade:** P1 — Alto
- **Arquivo e linha:** `angular.json:43-47, 59, 78-81`; `src/core/features/mainmenu/mainmenu.module.ts:18, 90`; `src/MoodleIFRN/navigation/navigation.guard.ts:3`; `src/MoodleIFRN/services_mobile/ifrn-language.ts` (197,1 KB)
- **Evidência:**
  1. `mainmenu.module.ts` importa `navigation.guard.ts`, que importa estaticamente `MoodleSiteService` (129,7 KB), puxando `ifrn-language.ts` (197,1 KB), `painel-ava.service.ts` (83,5 KB) e `suap-entry.service.ts` (39,6 KB) para o chunk inicial `main.js` (`4,21 MB`).
  2. `angular.json:43-47` copia `src/MoodleIFRN/mobilemoodle/**/*` inteiro — empacotando `2.816` arquivos (`2,53 MB` lógicos) de `static/vendor/ionic` + `ionicons` e os bundles legados `mobilemoodle.js`/`css` nunca carregados no app Angular.
  3. `angular.json:79` mantém `optimization.scripts: false` (herdado do upstream), ampliando o peso de JS não minificado no boot.
  4. `moodle-course.scss` (`79,6 KB`) é carregado globalmente no boot (`angular.json:59`) e as fontes `Rawline` (`328 KB`) são empacotadas em duplicidade por caminhos `@font-face` divergentes.
- **Impacto:** Tempo de boot mais alto (parse/compilação de JS na WebView), maior consumo de RAM inicial e aumento desnecessário do tamanho da APK/IPA.
- **Procedimento de reprodução:** Executar `ng build --configuration=production` e conferir o aviso `Budget 5.00 MB was not met by 418.96 kB with a total of 5.42 MB` e o conteúdo de `www/mobilemoodle/static/vendor/`.
- **Correção recomendada:** Restringir o asset glob de `angular.json` estritamente a `static/theme/ifrn/{fonts,img}/**/*`; carregar `IFRN_PT_BR` dinamicamente via `import()` ou `assets/lang/pt-br.json`; desacoplar o guard leve do restante de `MoodleSiteService`; unificar `@font-face` da fonte `Rawline`.
- **Risco da correção:** Médio (exige validar testes de tema/assets e `build-native.mjs`).
- **Teste necessário:** Comparação antes/depois do `ng build --configuration=production` (tamanho de `main.js`, `initial` e `www/mobilemoodle/`).

### `AUD-P1-12` — Degradação em navegações repetidas (Change Detection `Default` + listeners cacheados + `JSON.parse()` repetido)
- **Severidade:** P1 — Alto
- **Arquivo e linha:**
  - `src/MoodleIFRN/moodle-course/course-header.ts:138-175`, `course-menu.ts:133`, `course-breadcrumb.ts:70, 83-105`, `course-breadcrumb-bar.ts:162, 181-186`
  - `src/MoodleIFRN/services_mobile/painel-ava.service.ts:1803-1847`; `src/MoodleIFRN/mobilemoodle/core_mobile/oauth-profile.ts:31, 76-107`
- **Evidência:**
  1. Os 4 componentes de chrome do curso usam `ChangeDetectionStrategy.Default` e avaliam `new URL(...)`, regex `/\/mod_quiz(?:\/|$)/i`, `hostElement.closest(...)` e 10 chamadas `a11y.isEnabled(...)` em todo ciclo de detecção de mudanças do Angular.
  2. `IfrnCourseBreadcrumbBarComponent` (`course-breadcrumb-bar.ts:181-186`) assina `this.router.events` sem filtrar pelo `effectiveCourseId`; como o Ionic mantém páginas de curso cacheadas na pilha, abrir N cursos acumula N handlers ativos disparando `refreshTrail()` em toda navegação subsequente (crescimento linear $O(N)$ de trabalho e retenção de memória por curso visitado).
  3. `PainelAvaService.hasDashboard()` (`L1845-1847`) chama `this.getDashboard() !== null`, que executa `JSON.parse()` do catálogo inteiro de cursos + `JSON.parse()` + `JSON.stringify()` do perfil OAuth em cada verificação de guard (`ifrnMainMenuGuard`) e em 6 pontos de `marketplace-ifrn.ts`.
- **Impacto:** Janks de rolagem/interação dentro de cursos, uso crescente de CPU e memória ao alternar repetidamente entre Painel e várias disciplinas.
- **Procedimento de reprodução:** Abrir 5 cursos distintos em sequência voltando ao Painel entre eles e instrumentar quantas chamadas `refreshTrail()` e `getDashboard()` disparam por navegação.
- **Correção recomendada:** Migrar os 4 componentes de curso para `ChangeDetectionStrategy.OnPush` com valores derivados em cache/signals; filtrar `NavigationEnd` em `course-breadcrumb-bar.ts` pelo `effectiveCourseId` (ou desconectar em `ionViewWillLeave`); memoizar `getDashboard()` por chave `(rawString, owner)` e implementar `hasDashboard()` sem `JSON.parse` completo repetido.
- **Risco da correção:** Baixo a médio (atenção à detecção de mudanças em eventos de serviço externo).
- **Teste necessário:** Benchmark automatizado de 20 ciclos Painel ↔ N cursos medindo invocações de `refreshTrail()`, `JSON.parse()` e contagem de listeners ativos.

---

## 4. Outros Achados de Desempenho (P2–P3)

- **`AUD-P2-07` (`MutationObserver` + forced layout na abertura do curso):** `moodle-site.service.ts:2487,2558-2563` e `course-content-readiness.ts:35-42,176-196` mantêm dois observadores `subtree: true` em `document.documentElement` durante a montagem do curso, chamando `getComputedStyle()`, `getAnimations()` e `getClientRects()` em rAF (forçando recálculo síncrono de layout durante o pico de criação de DOM).
- **`AUD-P3-03` (Imagens sem lazy loading):** Nenhuma das 9 tags `<img>` em `src/MoodleIFRN/` usa `loading="lazy"` ou `decoding="async"`, incluindo o ícone de favorito repetido por card em `painel-native.html:165`.

---

## 5. Limitações de Medição desta Rodada

Não foram executadas medições em aparelho físico Android ou iPhone físico (tempo de cold start nativo, FPS real de rolagem na WebView/WKWebView, consumo real de RAM RSS no Android Profiler / Xcode Instruments e bateria). Essas medições devem ser coletadas em dispositivo real após aplicação das correções da Onda 2.
