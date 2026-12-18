# Lote 01 — estabilização dos testes e validação do runner

**Base:** `release/2.0.1`, commit `1d1e5ba7c485786fdd7093d4883cf522b4f2b8cc`  
**Execução:** 11/12/2026 · Node 22.23.2 · npm 10.9.8  
**Escopo:** validação e documentação; sem alteração de código de produção ou workflow.

## Estado do checkout

O worktree era o checkout principal, em `release/2.0.1`, HEAD `1d1e5ba7c`; único worktree listado. As alterações preexistentes em `scripts/run-ifrn-tests.cjs` e `tests/ifrn-test-runner.test.cjs` foram preservadas e incluídas nas execuções. Os testes JVM também geraram dois JSONs novos em `.analise/correcoes-p0/`; foram preservados.

## Runner integral

Comando executado fora do sandbox para permitir subprocessos:

```sh
node src/MoodleIFRN/scripts/run-ifrn-tests.cjs --exclude-worktree-only --json=/tmp/ifrn-release-1d1e5ba-tests-escalated.json
```

Resultado real: 88/89 suítes executadas, 86 aprovadas, 2 reprovadas, 0 timeouts; 729/731 testes aprovados. `android-experiment.test.cjs` foi explicitamente separado pelo runner porque exige worktree Git com `node_modules` local; não foi contado como aprovado. Não houve execução em um worktree válido nesta rodada.

Falhas remanescentes:

| Suíte | Resultado | Causa/evidência |
|---|---:|---|
| `academic-progress.test.cjs` | 47/48 | Teste de regressão extrai regra SCSS aninhada usando o primeiro `}` (`:451`) e passa um fragmento incompleto ao Sass. A regra principal reside em `moodle-course.scss`; o teste de extração não acompanha a estrutura aninhada. |
| `ifrn-test-runner.test.cjs` | 0/1 | Espera uma suíte falha e outra timeout, mas observa duas falhas normais. O caso “travado” retorna `new Promise(() => {})`, sem manter o event loop vivo; Node encerra o processo antes do timeout externo. |

As sete suítes previamente falhas de mocks/fixtures foram recuperadas: `course-session-opening`, `course-trusted-sites`, `help-profile-browser-race`, `p04-session-quarantine-patch`, `painel-login-after-course`, `painel-logout-transition` e `tabs-outlet-patch` passaram nesta execução. Isso não significa aprovação dos contratos de segurança em dispositivo.

## Timeout, processos descendentes e agregação

O runner limpa `NODE_TEST_CONTEXT` e variáveis de cobertura herdadas no filho; a rodada fora do sandbox executou subprocessos corretamente. Porém, o teste de timeout atual é inválido para provar timeout: uma Promise pendente sozinha não mantém Node vivo. O teste precisa criar um handle ativo controlado (por exemplo, intervalo) e encerrar esse handle no teardown.

Ao expirar, o runner chama `child.kill('SIGTERM')` e, após 2 s, `child.kill('SIGKILL')` apenas no PID direto. Não cria grupo de processos nem rastreia filhos. Descendentes podem sobreviver; CI em Linux deve encerrar o process group e validar um fixture que crie um filho persistente. A implementação atual ainda não satisfaz essa garantia.

Há também lacuna na agregação: TAP não reconhecido pode virar contagem `0/0` sem invalidar a suíte. A execução cobriu isso parcialmente após limpar ambiente, mas deve haver teste com mais de um formato TAP e erro explícito para contagem ausente em suíte não vazia.

## Cobertura VM e source maps

Comando:

```sh
node src/MoodleIFRN/scripts/run-ifrn-tests.cjs --exclude-worktree-only --coverage --coverage-json=/tmp/ifrn-release-1d1e5ba-coverage.json --json=/tmp/ifrn-release-1d1e5ba-coverage-run.json
```

Resultado: 88/89 suítes, 86 aprovadas, 2 falhas, 0 timeout, 729/731 testes; cobertura das fontes TypeScript mapeadas:

| Métrica | Cobertos / total | Percentual |
|---|---:|---:|
| Linhas | 5.582 / 7.671 | 72,76% |
| Statements | 6.473 / 8.779 | 73,73% |
| Funções | 1.023 / 1.436 | 71,23% |
| Branches | 3.455 / 6.175 | 55,95% |

O preload retornou 59 arquivos mapeados, todos em caminhos `.ts` sob MoodleIFRN; nenhum caminho JS/externo apareceu. Contagem estática: 81 arquivos `.ts` não declarativos elegíveis; 22 sem relatório de cobertura nesta execução (lista abaixo). A distinção entre “nunca executado” e “instrumentação falhou” **não pode ser comprovada** pelo relatório atual: o catch do instrumentador retorna o TypeScript transpilado silenciosamente e não registra o erro; ausência de arquivo também pode significar que nenhuma suíte executou aquele módulo. Portanto, as 22 fontes são “sem cobertura reportada”, não necessariamente todas não executadas.

Arquivos sem cobertura reportada:

```text
academic-calendar/calendar-data.service.ts
academic-calendar/calendar-model.ts
academic-calendar/calendar-navigation.service.ts
academic-calendar/calendar-read.ts
academic-calendar/course-calendar.component.ts
ifrn-login/ifrn-login.ts
mobilemoodle/core_mobile/api-painel.ts
mobilemoodle/core_mobile/api-suap.ts
mobilemoodle/core_mobile/api.ts
mobilemoodle/core_mobile/app-accessibility.ts
mobilemoodle/core_mobile/app-keyboard.ts
mobilemoodle/core_mobile/app-sidebar.ts
mobilemoodle/core_mobile/app-views.ts
mobilemoodle/core_mobile/app.ts
mobilemoodle/core_mobile/namespace.ts
mobilemoodle/core_mobile/suap-timing.ts
mobilemoodle/mobilemoodle.ts
moodle-course/course-accessibility.ts
navigation/painel-host-layout.ts
navigation/suap-entry-state.ts
services_mobile/biometric.service.ts
services_mobile/suap-browser.service.ts
```

Os percentuais são cobertura dos módulos que passaram pelo caminho `fs.readFileSync` → `transpileModule` → `vm`, não cobertura de aplicação Angular inteira nem Jest. A remarcação produziu apenas fontes `.ts` válidas e contagens plausíveis; ainda faltam testes de source maps para arquivo com mesmo conteúdo, múltiplos contexts e falha induzida do instrumentador. A agregação soma contadores Istanbul por chave e mescla source maps registrados por caminho; colisões/arquivos ausentes não são diagnosticados.

## Suíte dependente de worktree

`android-experiment.test.cjs` não foi descartada silenciosamente: foi reportada como `SKIP_ENV (1)`. Deve rodar em job separado que crie um worktree em `$RUNNER_TEMP`, instale nele as dependências necessárias e confirme `node_modules/cordova-android` e `node_modules/cordova-plugin-moodleapp` como caminhos físicos internos. O teste usa `git show` por hash-base e valida comportamento do Git; um checkout raso pode não conter esse commit.

## Proposta para `.github/workflows/testing.yml` — não aplicada

1. Alterar checkout para `fetch-depth: 0`, necessário aos testes de patches que consultam `git show <baseCommit>:<arquivo>`.
2. Manter instalação/build/TypeScript atuais e trocar a allowlist de 13 testes pelo runner integral:

   ```yaml
   - name: Run all eligible IFRN regression tests
     run: node src/MoodleIFRN/scripts/run-ifrn-tests.cjs --exclude-worktree-only --coverage --json=${{ runner.temp }}/ifrn-tests.json --coverage-json=${{ runner.temp }}/ifrn-coverage.json
   ```

3. Executar `android-experiment.test.cjs` num job separado em worktree isolado; não marcá-lo como skip permanente.
4. Em `if: always()`, carregar os dois JSONs e logs como artefato com `actions/upload-artifact@v4`, retenção limitada (por exemplo 14 dias). O workflow atual já usa essa action em outros workflows. Não subir AAB a cada CI de testes.
5. Produzir AAB apenas num workflow manual/de release e publicar como artefato temporário de Actions. Arquivos de cobertura/relatórios são diagnósticos e cabem em artifacts; não devem crescer no histórico Git.

Bloqueios antes de ativar: corrigir timeout/process tree e diagnóstico TAP; resolver o teste Sass sem enfraquecer a asserção; definir custo/tempo do job isolado e confirmar que o histórico completo está disponível. O workflow não foi alterado nesta tarefa.

## JVM e AAB versionados

Os três `p08-jvm-*.json` têm o mesmo resultado de 12 cenários `JVM-with-mocks`, `android:false`; diferem principalmente pelos diretórios temporários/pids. São evidências redundantes e não substituem Android/SQLite real. Recomendação: manter os testes e fixtures Java; em mudança futura autorizada, consolidar a evidência num único resumo documental e remover duplicatas geradas, sem apagá-las agora. A suíte também gera JSON com PID sob `.analise/` em cada execução, deixando arquivos não rastreados.

O AAB versionado ocupa 16.737.344 bytes, não tem assinatura (`assinaturasJAR: []`), não foi publicado nem instalado; package `com.moodle.moodlemobile`, version code `52100`, version name `5.2.1`, base web `f0e7b32d…`, de 16/11/2026. É um artefato histórico de validação, não publicável. Recomendação: preservar até autorização de remoção; para futuras validações, guardar o binário e relatórios em GitHub Actions artifacts com prazo de retenção. O JSON de verificação pode ficar versionado se desejado como proveniência textual, mas deve indicar claramente que descreve um artefato histórico.

## `pt-br.json` em builds Android/iOS

`src/MoodleIFRN/build-native.mjs` cria `www/assets/lang/pt-br.json` depois do `ng run app:ionic-cordova-build` e aceita `--platform=android|ios`. O script `scripts/build-android-web.cjs` também gera o arquivo para Android. Porém, `npm run prod:android` chama o build do plugin e `ionic cordova run android --prod`; `npm run prod:ios` chama `ionic cordova run ios --prod`. Nenhum deles chama explicitamente `build-native.mjs` ou o helper Android. Logo, a geração não está confirmada no caminho padrão destes scripts; além disso, `build-native.mjs` pede `cordova prepare` posterior para copiar o asset gerado à plataforma. Esta validação não executou builds Android/iOS. A integração deve ser tratada numa tarefa própria, sem alterar agora código de produção.

## Validações e limitações

- `git diff --check`: aprovado antes da redação deste relatório.
- Testes do runner integral e cobertura executados; ambos terminam com status 1 pelas duas falhas descritas.
- Nenhum build Android/iOS ou teste físico executado.
- Workflow, dependências, produção, patches P0.4 e artefatos versionados não foram alterados.
- A única alteração desta tarefa é este relatório. Alterações preexistentes no runner/teste e JSONs gerados pelos testes foram preservados.
