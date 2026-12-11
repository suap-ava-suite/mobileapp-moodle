# 10 — Auditoria de Estratégia e Cobertura de Testes

**Referência ISO/IEC 25010:** Manutenibilidade (Testabilidade) e Confiabilidade  
**Base verificada:** `release/2.0.1` (`c39deb2c5`) · Execução integral em 11/12/2026

---

## 1. Inventário e Resultado Real das Suítes Executadas

### A. Suítes Node IFRN (`src/MoodleIFRN/tests/*.test.{cjs,mjs,js}`)
- **Total de arquivos de teste executados:** **88 arquivos** (`113,5 s` acumulados)
- **Aprovados:** **79 arquivos**
- **Reprovados:** **9 arquivos**
- **Subtestes contados:** **691 subtestes** (**677 aprovados**, **14 reprovados**, **0 ignorados**; além disso, `help-profile-browser-race.test.cjs` falhou no 1º subteste e travou aguardando promise pendente)

#### Detalhamento dos 9 Arquivos Node Reprovados em `release/2.0.1` (`c39deb2c5`)

| # | Arquivo | Pass / Total | Causa raiz verificada | Origem |
|---|---|---:|---|---|
| 1 | `course-session-opening.test.cjs` | 0 / 1 (erro ao carregar) | `ReferenceError: require is not defined` na linha 34 ao compilar `course-sso-browser.ts`, após `c39deb2c5` adicionar `import ... from './inappbrowser-load-error'`. | **Regressão de teste em `c39deb2c5` (não pega pelo CI)** |
| 2 | `painel-login-after-course.test.cjs` | 0 / 1 | `AssertionError: './inappbrowser-load-error'` na linha 62 (mock estrito de `require` sem `./inappbrowser-load-error` adicionado em `painel-ava.service.ts`). | **Regressão de teste em `c39deb2c5` (não pega pelo CI)** |
| 3 | `help-profile-browser-race.test.cjs` | Falha L85 + hang | Falha em `assert.match(s.scripts[0], /suap\.ifrn\.edu\.br/)` (recebeu `undefined`) e promise não resolvida trava o processo. | **Regressão de teste/harness em `c39deb2c5` (não pega pelo CI)** |
| 4 | `p04-session-quarantine-patch.test.cjs` | 1 / 4 | Harness temporário não inclui `src/core/services/navigator.ts` exigido pelo passo `patchNavigatorStoredParams` adicionado em `patch-moodle-ifrn.js`. | Drift de fixture pós-08/12 |
| 5 | `tabs-outlet-patch.test.cjs` | 1 / 4 | Mesmo erro: `Arquivo não encontrado: .../src/core/services/navigator.ts` ao rodar `patch-moodle-ifrn.js` em diretório temporário. | Drift de fixture pós-08/12 |
| 6 | `painel-logout-transition.test.cjs` | 7 / 10 | Testes C e D: mock local omite `hideNativeCourseHandoff`; Teste G: mesmo `navigator.ts` ausente no sandbox de `patch-moodle-ifrn.js`. | Pré-existente (confirmado idêntico em `e517ab8ed`) |
| 7 | `academic-progress.test.cjs` | 47 / 48 | Linha 448: `source.indexOf('}', start)` corta bloco SCSS aninhado em `moodle-course.scss` (`Error: expected "}"`). | Pré-existente (confirmado idêntico em `87e259116`) |
| 8 | `course-trusted-sites.test.cjs` | 1 / 2 | `TypeError: Cannot read properties of undefined (reading 'deleteSiteCredentials')` no 2º teste (harness não fornece `ifrnSession` após P0.4 em `sites.ts`). | Pré-existente pós-P0.4 |
| 9 | `android-experiment.test.cjs` | 2 / 3 | Teste 3 falha intencionalmente quando rodado no checkout principal (`Este executor exige um worktree separado; o checkout principal não é permitido.`). | Dependência de ambiente (worktree) |

### B. Suíte Jest do Núcleo Moodle (`NODE_ENV=testing npx jest --ci --runInBand --coverage`)
- **Total de suítes:** **48 suítes** (`41` aprovadas, `7` reprovadas; tempo `132,19 s`)
- **Total de testes:** **240 testes** (`229` aprovados, `8` reprovados, `3` todo)
- **Testes Jest dentro de `src/MoodleIFRN/`:** **0**
- **Causa das 7 falhas no Jest do núcleo:** `src/assets/lang/` no checkout contém apenas `en.json` (os demais idiomas como `af.json` são gerados por `gulp lang` / `npm run lang:update-langpacks`, não executados antes do Jest isolado).

---

## 2. Cobertura Real Medida (Linhas, Statements, Funções e Branches) (`AUD-P2-10`)

### A. Cobertura Real via Jest / Istanbul (`--coverage`)
| Escopo | Arquivos | Linhas | Statements | Funções | Branches |
|---|---:|---:|---:|---:|---:|
| **Repositório `src/` inteiro** | Todos instrumentados | **6,92%** (`6.131 / 88.473`) | **6,98%** (`6.462 / 92.520`) | **4,79%** (`880 / 18.350`) | **3,88%** (`2.208 / 56.838`) |
| **`src/MoodleIFRN/` isolado** | **82 arquivos** | **0,35%** (`33 / 9.466`) | **0,34%** (`33 / 9.839`) | **0,13%** (`2 / 1.596`) | **0,04%** (`4 / 9.588`) |

### B. Limitação Estrutural da Cobertura nas 88 Suítes Node
- **Cobertura referencial de arquivos:** `79` dos `81` arquivos `.ts` de produção em `src/MoodleIFRN/` são referenciados por pelo menos uma suíte em `src/MoodleIFRN/tests/` (apenas `ifrn-login/ifrn-login.ts` e `mobilemoodle/core_mobile/app-views.ts` não possuem referência direta).
- **Cobertura real de linhas/branches/funções V8 nas suítes Node:** **Não mensurável (0% reportado sobre os `.ts`)**. Validado empiricamente com `node --test --experimental-test-coverage src/MoodleIFRN/tests/painel-filters.test.cjs`: como os testes carregam o código via `vm.runInNewContext(ts.transpileModule(fs.readFileSync(...)))`, o motor V8 só contabiliza cobertura do próprio arquivo `.test.cjs` (`100%`) e **ignora 100% das linhas dos `.ts` de produção**.
- **Consequência prática:** Apesar da existência de 691 subtestes Node, a equipe não possui métricas reais de cobertura de linhas, branches ou funções de `src/MoodleIFRN/`, e testes com `vm` + mocks excessivos podem deixar passar bugs reais de integração (como `AUD-P1-01`, que não foi detectado porque `course-back-during-opening.test.cjs:81` mockava `redirectToPainelAva`).

---

## 3. Lacuna Crítica de CI (`.github/workflows/testing.yml`) (`AUD-P1-14`)

O commit `22d9da4bd` adaptou `.github/workflows/testing.yml` para o Moodle IFRN, mas a etapa `Run IFRN regression tests` (linhas 37–52) executa apenas **13 de 88 suítes (`14,8%`)**:
- **Fora do CI atualmente:** `painel-native-course.test.cjs`, `course-opening-recovery.test.cjs`, `course-navigation-failure.test.cjs`, `course-session-opening.test.cjs`, `course-oauth-recovery.test.cjs`, `ios-suap-loaderror-regression.test.cjs`, `suap-mobile-auth-handoff.test.cjs`, `suap-account-switch.test.cjs`, `safe-logging.test.cjs`, `painel-login-after-course.test.cjs`, `help-profile-browser-race.test.cjs`, `p04-session-quarantine-patch.test.cjs` e `tabs-outlet-patch.test.cjs`.
- **Resultado direto:** O próprio commit seguinte (`c39deb2c5`) quebrou 3 suítes críticas de autenticação/sessão sem que o CI sinalizasse falha.
- **Testes E2E (Behat / Appium / WebdriverIO):** Não existem testes E2E automatizados para os fluxos IFRN em execução no CI.

---

## 4. Lacunas Prioritárias para Ampliação de Testes

1. **Corrigir e reativar os 9 arquivos Node quebrados** (sem enfraquecer asserções) e passar o CI a rodar **todas** as suítes IFRN elegíveis (separando explicitamente testes dependentes de worktree).
2. **Adotar compilação com sourcemaps/arquivos reais ou runner Jest/Vitest (ou `tsx`/TypeScript nativo do Node 22 com `--experimental-test-coverage`)** nos testes de `src/MoodleIFRN/` para obter cobertura real de linhas, branches e funções com gate mínimo em módulos críticos (`services_mobile/`, `navigation/`, `painel/`).
3. **Adicionar testes de regressão (falhando antes, passando depois)** para cada defeito P0/P1 desta auditoria:
   - Voltar durante preflight no Painel (`AUD-P1-01`).
   - Calendário do Painel abrindo `mod_*` passando por `ifrnMainMenuGuard` real (`AUD-P1-02`).
   - Falha em `commit()` após callback PKCE (`AUD-P1-03`).
   - `painel-courses.ts` sem `AbortSignal.timeout` (iOS 16.0–16.3, `AUD-P1-04`).
   - Limpeza de cookies IAB + validação de identidade em `enrolCourse()` (`AUD-P0-02`).
   - Ausência de `wstoken`/`tokenpluginfile.php` e PII sensível em `localStorage` (`AUD-P0-03`, `AUD-P0-04`).
   - Alternância `pt-br` ↔ `en` em UI IFRN + `reloadLanguage('pt-br')` (`AUD-P0-05`).
   - Sincronização de acessibilidade Painel ↔ Curso e preservação de `credentialKey` P0.4 (`AUD-P0-06`, `AUD-P2-01`).
   - Regressão de contagem de requisições WS em 3 ciclos Painel ↔ Curso (`AUD-P1-10`, `AUD-P1-12`).
