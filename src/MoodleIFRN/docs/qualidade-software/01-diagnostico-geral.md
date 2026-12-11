# 01 — Diagnóstico Geral da Auditoria de Qualidade de Software

**Projeto:** Moodle IFRN Mobile (`suap-ava-suite/mobileapp-moodle`)  
**Branch / Commit auditado:** `release/2.0.1` · `c39deb2c56f3f9285a95e895274bcd9154e3750f` (base upstream Moodle Mobile `5.2.1` / `66f26caf4`)  
**Data da auditoria:** 11/12/2026  
**Referências técnicas:** ISO/IEC 25010, OWASP MASVS v2 / MASTG, WCAG 2.2 Nível AA  
**Natureza da etapa:** Exclusivamente auditoria, medições, testes automatizados e documentação — **nenhum arquivo de código de produção foi alterado**.

---

## 1. Ambiente e Linha de Base Verificados

| Item | Contexto de referência do projeto | Ambiente efetivo desta auditoria |
|---|---|---|
| Repositório / Branch | `suap-ava-suite/mobileapp-moodle` · `release/2.0.1` | `release/2.0.1` sincronizada com `origin/release/2.0.1` (`c39deb2c5`) |
| Moodle Mobile / Angular / Ionic | `5.2.1` / `20.3.18` / `@ionic/angular 8.8.1` | Confirmado em `package.json` (`5.2.1`, Angular `20.3.18`, Ionic `8.8.1`) |
| Node.js / npm | `22.17.0` / `10.9.2` (`.nvmrc`: `lts/jod`) | `v22.23.2` / `10.9.8` (Linux) |
| Cordova Android / iOS | `cordova 13.0.0`, `cordova-android 15.1.0`, `cordova-ios 7.1.1` | Confirmado em `package.json` |
| Validação em dispositivos | Android compilado/executado; iPhone 16e simulador iOS 26.3.1 (com SUAP); iPhone físico pendente | **Sem aparelho físico Android ou iOS conectado nesta sessão** (auditoria estática + testes automatizados + build de produção local) |
| Arquivos locais preservados | Alterações/artefatos não rastreados preservados | `.analise/correcoes-p0/p08-jvm-*.json` e `src/MoodleIFRN/diagnosticos/artefatos-aab/` intactos |

---

## 2. Inventário de Arquivos Analisados

| Escopo | Quantidade de arquivos | Volume / LOC | Observações |
|---|---:|---:|---|
| `src/MoodleIFRN/` (total) | 3.225 | ~45 MB em disco | Inclui `mobilemoodle/static/vendor/` (2.816 arquivos), `tests/`, `docs/`, `diagnosticos/` |
| Código de produção Angular IFRN (excl. `mobilemoodle/`, `scripts/`, `tests/`, `docs/`) | 93 (59 `.ts`, 13 `.html`, 15 `.scss`, 1 `.css`, 2 `.xml`, 1 `.java`, 1 `.m`, 1 `.js`) | 32.650 LOC | Núcleo efetivo do app institucional |
| `src/MoodleIFRN/mobilemoodle/` (legado + tema/helpers compartilhados) | 2.890 (23 `.ts` = 4.947 LOC) | 3,68 MB lógicos (~14 MB em disco) | 2.816 arquivos (2,53 MB) são `static/vendor/ionic` + `ionicons` sem uso em runtime |
| `src/MoodleIFRN/scripts/` + `patches/` + `patch-moodle-ifrn.js` + `build-native.mjs` | 22 | 4.588 LOC | Automação de build, hooks Cordova e patches versionados |
| `src/MoodleIFRN/tests/` | 127 (88 suítes `*.test.*`) | 22.649 LOC | Regressões Node, fixtures e harnesses |
| `src/core/` + `src/addons/` + `src/index.html` + configs alterados vs `v5.2.x` | 26 (21 em `src/core`+`src/addons`) | +527 / -154 linhas | **6 arquivos de `src/core`/`src/addons` fora de `patch-moodle-ifrn.js`** |
| Documentação existente (`src/MoodleIFRN/docs/`) | 68 | 9,1 MB | Portal HTML offline, guias Android/iOS, arquitetura e histórico |

---

## 3. Resumo das Execuções Automatizadas

| Verificação | Comando executado | Resultado real |
|---|---|---|
| TypeScript (`tsconfig.app.json`) | `npx tsc -p tsconfig.app.json --noEmit` | **PASS** (0 erros) |
| Templates Angular (`ngc`) | `npx ngc -p tsconfig.app.json --noEmit` | **PASS** (0 erros) |
| Compilação SCSS de curso | `npx sass --no-source-map src/MoodleIFRN/moodle-course/moodle-course.scss` | **PASS** (0 erros) |
| Build de produção (isolado em `/tmp`) | `ng build --configuration=production` | **PASS com avisos** (`78,9 s`; bundle inicial **`5,42 MB`** excedeu budget de `5,00 MB` em `+418,96 kB`; 14+ arquivos `.ts` legados não usados) |
| Suítes Node IFRN (todas as 88) | `node --test` por arquivo em `src/MoodleIFRN/tests/` | **79/88 arquivos aprovados; 9 falharam** (`677/691` subtestes aprovados, `14` falhas + `help-profile-browser-race.test.cjs` falhou e travou em promise pendente) |
| Suíte Jest (núcleo Moodle) | `NODE_ENV=testing npx jest --ci --runInBand --coverage` | **41/48 suítes aprovadas; 7 falharam** (`229/240` testes aprovados, `8` falhas, `3` todo; `132,2 s` — falhas ligadas a langpacks ausentes sem `gulp lang`) |
| Cobertura real Jest/Istanbul (`src/` total) | `--coverage` (JSON summary) | Linhas **6,92%** · Statements **6,98%** · Funções **4,79%** · Branches **3,88%** |
| Cobertura real Jest/Istanbul (`src/MoodleIFRN/`) | Filtrado sobre os 82 arquivos de `src/MoodleIFRN/` | Linhas **0,35%** (`33/9.466`) · Statements **0,34%** · Funções **0,13%** · Branches **0,04%** |
| ESLint em `src/MoodleIFRN/` | `npx eslint "src/MoodleIFRN/**/*.{ts,js,mjs,cjs}"` | **209 arquivos**: `454` erros + `455` avisos (maioria estilística; ~28 ligados a código morto, promises ou depreciação) |
| Auditoria de dependências (`npm audit`) | `npm audit --json` / `npm audit --omit=dev --json` | Total: **100** (`5` críticas, `24` altas, `66` moderadas, `5` baixas). Produção (`--omit=dev`): **73** (`2` críticas, `15` altas — inclui XSS em `@angular/core`/`compiler` `20.3.18`) |

---

## 4. Mapa de Maturidade por Característica ISO/IEC 25010

| Característica ISO/IEC 25010 | Status | Principais evidências |
|---|---|---|
| **Adequação Funcional** | **Atenção Crítica** | Fluxo principal Marketplace → SUAP → Painel → Curso está maduro, mas há travamento ao voltar durante preflight (`AUD-P1-01`), falha ao abrir atividades pelo Calendário do Painel (`AUD-P1-02`), freeze em erro de `commit()` PKCE (`AUD-P1-03`) e i18n incompleta (`AUD-P0-05`). |
| **Eficiência de Desempenho** | **Risco Alto** | Modelo e filtros do Painel são rápidos (`0,54 ms` p/ 40 cursos), mas há cascata N+1 sequencial de docentes (`AUD-P1-10`), `main.js` inchado (`4,21 MB`, budget inicial estourado em `5,42 MB`), `3+ MB` / `2.840` arquivos mortos de `mobilemoodle` no pacote (`AUD-P1-11`) e 4 componentes de curso rodando `new URL()` em todo tick de CD (`AUD-P1-12`). |
| **Compatibilidade** | **Bloqueador de Loja / Risco Alto** | App ainda usa `com.moodle.moodlemobile`, `moodlemobile://` e Firebase placeholder (`AUD-P0-01`); `AbortSignal.timeout` quebra iOS 16.0–16.3 (`AUD-P1-04`); patches de InAppBrowser existem só no Android; `IfrnSafariBrowser.m` no iOS não fecha/reseta; `:has()` incompatível com Android 7–9 (`AUD-P1-13`). |
| **Usabilidade & Acessibilidade** | **Não Conforme WCAG 2.2 AA** | Gavetas do Painel têm bom foco/inert, mas `maximum-scale=1.0` bloqueia pinch-zoom (`AUD-P0-06`), há falhas matemáticas de contraste `1.07:1`–`4.35:1` (`AUD-P1-15`), modos de acessibilidade dessincronizados entre Painel e Curso com dupla filtragem CSS (`AUD-P0-06`) e alvos sub-24px no breadcrumb (`22,9 px`). |
| **Confiabilidade** | **Risco Alto** | Boa disciplina de cancelamento/corrida em `painel.ts` e `course-opening-attempt.ts`, porém falhas graves em back durante preflight (`AUD-P1-01`), `commit()` sem recuperação (`AUD-P1-03`), `COURSE_SESSION_EPOCH_KEY` estagnado (`AUD-P2-04`) e 9 suítes Node quebradas fora do CI (`AUD-P1-14`). |
| **Segurança** | **Bloqueador para Produção** | Cookies do `InAppBrowser` vazam sessão SUAP/Painel entre usuários após logout (`AUD-P0-02`), `wstoken`/`filesAccessKey` gravados em texto plano no `localStorage` (`AUD-P0-03`), JWTs e CPF/PII em `localStorage` (`AUD-P0-04`), HTTP cleartext global no Android (`AUD-P1-05`), `AndroidInsecureFileModeEnabled="true"` + allowlist `*` + CSP permissiva (`AUD-P1-06`), `beforeload`/`message` sem allowlist (`AUD-P1-07`) e XSS no Angular `20.3.18` (`AUD-P1-09`). |
| **Manutenibilidade** | **Risco Alto** | Tipagem TS exemplar (`0` `any` em 82 arquivos), mas 3 god classes (`moodle-site.service.ts` 3.251 LOC, `painel-ava.service.ts` 1.903 LOC, `course-header.ts` 890 LOC), **6 arquivos de `src/core`/`src/addons` sem patch automatizado** (`AUD-P1-14`), 0,35% de cobertura mensurável em `MoodleIFRN` (`AUD-P2-10`) e arquivos acidentais commitados na raiz (`=22.17`, `painel500.txt`, `m2.js`). |
| **Portabilidade / Distribuição** | **Bloqueador** | Impossível publicar em Google Play / App Store com `com.moodle.moodlemobile`, credenciais Firebase vazias, `privacypolicy` do Moodle HQ e sem validação em iPhone físico. |

---

## 5. Contagem Consolidada de Problemas por Severidade

| Severidade | Quantidade | Identificadores |
|---|---:|---|
| **P0 — Crítico** | **6** | `AUD-P0-01` a `AUD-P0-06` |
| **P1 — Alto** | **16** | `AUD-P1-01` a `AUD-P1-16` |
| **P2 — Médio** | **10** | `AUD-P2-01` a `AUD-P2-10` |
| **P3 — Baixo** | **4** | `AUD-P3-01` a `AUD-P3-04` |
| **P4 — Informativo** | **2** | `AUD-P4-01`, `AUD-P4-02` |
| **Total** | **38** | — |

---

## 6. Índice dos Relatórios desta Auditoria

1. `01-diagnostico-geral.md` — Visão geral, baseline, inventário e matriz ISO/IEC 25010.
2. `02-qualidade-funcional.md` — Auditoria ponta a ponta dos fluxos do estudante e inventário de drift do núcleo.
3. `03-qualidade-codigo.md` — Métricas, complexidade, código morto, duplicação, tipagem e vazamentos.
4. `04-desempenho.md` — Medições reais de build/bundles, benchmarks, rede, Change Detection e memória.
5. `05-seguranca.md` — Auditoria OWASP MASVS v2 / MASTG e vulnerabilidades `npm audit`.
6. `06-estabilidade.md` — Resiliência a falhas de rede, HTTP 4xx/5xx, concorrência, cancelamento e storage.
7. `07-compatibilidade-android-ios.md` — Divergências Android WebView vs WKWebView, Cordova, layout e lojas.
8. `08-internacionalizacao.md` — Cobertura PT-BR/EN, troca dinâmica, persistência e fallbacks.
9. `09-acessibilidade.md` — Auditoria WCAG 2.2 AA com cálculos exatos de contraste, alvos, semântica e foco.
10. `10-cobertura-testes.md` — Execução integral (88 Node + 48 Jest), cobertura real e lacunas de CI.
11. `11-plano-correcoes.md` — Roadmap priorizado por ondas, dependências, riscos e testes de regressão.
12. `12-relatorio-executivo.md` — Parecer executivo, veredito de prontidão e critérios de aceitação para produção.
