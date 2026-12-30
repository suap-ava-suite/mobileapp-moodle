# Progresso do Projeto — `release/2.0.1`

Atualizado em **16/12/2026**.

## Estado geral atual

| Funcionalidade | Android | iOS (Simulador iPhone 16e · iOS 26.3.1) | iPhone físico |
| --- | --- | --- | --- |
| Compilação Angular/Ionic | ✅ | ✅ | ⏳ |
| Compilação nativa (Gradle / Swift) | ✅ | ✅ | ⏳ |
| Autenticação SUAP (e Gov.br no fluxo SUAP) | ✅ (SUAP validado; Gov.br pendente teste físico) | ✅ (SUAP validado) | ⏳ |
| Painel AVA Angular + filtros + acessibilidade | ✅ | ✅ | ⏳ |
| Abertura nativa de cursos (Acadêmico / Presencial) | ✅ | ✅ | ⏳ |
| Preferências de notificação e mensagens | ✅ (testes automatizados) | ⏳ (validar no simulador) | ⏳ |
| Preferências de idioma | ⏸️ Oculto por flag (`showLanguagePreferences = false`) | ⏸️ Oculto por flag | ⏸️ |

## Entregas recentes na `release/2.0.1`

### 16/12/2026 — Rolagem GPU 1:1 no topo do curso, safe-area em H5P fullscreen e links da Central de Ajuda (SUAP)
- **Banner da disciplina e carrossel de abas ancorados no topo via GPU 1:1 (`990af34c2`):** substituída a transição de `max-height`/`height`/`padding` que reexibia banner + abas ao rolar para cima no meio da página (`moodle-course/course-header.ts` e `moodle-course/moodle-course.scss`). Implementado `computeCourseSubheadersScrollState()`, medição fora do scroll com `ResizeObserver` (`--ifrn-course-appbar-height`, `--ifrn-course-banner-height`, `--ifrn-course-subheaders-height`), listener nativo passivo `scroll` direto no `scrollEl` (incluindo `core-split-view > ion-content.menu` em `Participantes`) e deslocamento exclusivo via `translate3d` com zero escritas no DOM no meio da rolagem; banner e abas só reaparecem ao voltar ao topo da página. Coberto por `tests/course-grades-report.test.cjs` (`42/42` testes focados, `tsc`, `ngc`, `git diff --check` e ESLint sem novos erros). APK oficial (`cordova.js` + `pt-br.json`, SHA-256 `752bb7e9f1b5188f5f07d15a25bad6e9a128b312c3ddf09521593808e964386c`) instalada via `adb install -r` preservando sessão e **validada fisicamente pelo usuário no Moto G20 (`ZF523NR2XV`)**; validação iOS pendente.
- **Safe-area superior em tela cheia de H5P / Livros Interativos (`df2f6f874`, `5ffaf0c7e`):** adicionado `applyH5pFullscreenSafeArea()` em `moodle-course/module-loading-header.ts` (acionado em `fullscreenchange` / `webkitfullscreenchange` para injetar `padding-top: calc(max(--ion-safe-area-top, env(safe-area-inset-top, 0px)) + 20px)` em `.h5p-iframe-wrapper.h5p-fullscreen` nos iframes H5P offline same-origin) e fallback CSS `:fullscreen` / `body.core-iframe-fullscreen` em `moodle-course/moodle-course.scss` (cobrindo iframes online cross-origin e iOS). Coberto por `tests/module-loading-header.test.cjs` (`7/7` testes focados, `tsc`, `ngc` e ESLint sem erros). APK oficial (SHA-256 `3916c8bdc5caffefda935364c2667462b680a112303f4c7df6123e65028c08ba`) instalada via `adb install -r` preservando sessão e **validada fisicamente pelo usuário no Moto G20 (`ZF523NR2XV`)**; validação iOS pendente.
- **Abertura direta no SUAP e modal de carregamento estável (`afcd90879`, `aa0c71b66`):** adicionados `directUrl` autorizados em `allowedHosts` (`suap.ifrn.edu.br`) em `services_mobile/painel-help-links.ts` para *AVA (Moodle)*, *Secretaria Acadêmica* e *Central de serviço SUAP* (eliminando o salto externo em `bit.ly` e mantendo `url`/`allowedUrls` originais), corrigido `services_mobile/suap-profile-browser.service.ts` para ignorar `loadstop` intermediários em encurtadores/redirecionamentos `beforeload`, adicionado modal cancelável `<ifrn-course-loading>` em `moodle-course/course-header.{ts,html,scss}` e mantido `internalPageScreenOpen` (`[animated]="false"`) em `painel/painel.{ts,html}` e `moodle-course/course-header.{ts,html}` sob a janela nativa do `InAppBrowser` até `onExit`. Coberto por `tests/suap-profile-browser.test.cjs` e `tests/course-header.test.cjs` (`56/56` testes Node focados, `tsc`, `ngc` e ESLint sem erros). APK oficial (`cordova.js` + `pt-br.json`, SHA-256 `a1b0fc1c31b4b866d6754b6fd2500227b5a345c2136d6dc9796099824197c053`) instalada via `adb install -r` preservando sessão e **validada fisicamente pelo usuário no Moto G20 (`ZF523NR2XV`)**; validação iOS segue pendente.

### 15/12/2026 — Cabeçalho de carregamento nos conteúdos, Mensagens no curso, Ícone oficial IFRN AVA, Splash, Notificações, Play Store, Documentação 100% Markdown, Preferências e Cursos
- **Cabeçalho IFRN imediato durante carregamento de conteúdos/atividades:** criado `moodle-course/module-loading-header.ts` (conectado ao shell em `moodle-site.service.ts`) e adicionadas regras Frame 0 em `moodle-course.scss` para ocultar imediatamente a toolbar antiga do Moodle (`←` + `ⓘ`) nas 21 páginas de atividades/conteúdos (`page-addon-mod-*-index`, excluindo `mod_quiz`), montar o `<ifrn-course-header>` real enquanto `<core-loading>` carrega em azul DSGOV (`#1351b4`) e desmontá-lo sem piscar assim que `<core-course-module-info>` assume o cabeçalho definitivo. Coberto por `tests/module-loading-header.test.cjs`, com build web (`2792` strings `pt-br`) e APK Debug validados; validação visual no celular pendente reconexão USB.
- **Botões *Contatos*, *Configurações* e *Pesquisar* em Mensagens dentro do curso:** corrigido o roteamento relativo à aba em `navigation/navigation-policy.ts`, `navigation/navigation.guard.ts` e `services_mobile/moodle-site.service.ts` (100% em `src/MoodleIFRN/`, sem alterar `src/core/`, `src/addons/` nem `MAIN_MENU_TAB_ROUTES`). `initializeIfrnNavigationShell()` trata `NavigationError` de `/main/<aba>/contacts` e `/main/<aba>/message-settings` vindos de Mensagens redirecionando para `/main/<aba>/messages/...`, e `ifrnMainMenuGuard` redireciona `search` originado de Mensagens/Contatos para `messages/search`, preservando a pilha de retorno (*Voltar → Mensagens → Curso*) e a busca global. Coberto por `tests/messages-course-navigation.test.cjs` e instalado no Moto G20 (`ZF523NR2XV`).
- **Novo ícone oficial IFRN AVA (launcher, tela de abertura, notificações e Play Store):** substituídos o ícone antigo do app (`resources/icon.png`, `src/MoodleIFRN/resources/icon.png`), os ícones Android Adaptive (`foreground`, `background`, `monochrome` + fallback `drawable-*-icon.png` em `ldpi`..`xxxhdpi`), os ícones iOS (`20`..`1024`), a logo da tela de abertura Android (`src/MoodleIFRN/resources/logo-moodle-ifrn.png` `1024×1024` transparente com `Theme.SplashScreen` `192dp` no `config.xml` + mestres `resources/splash.png` e `src/MoodleIFRN/resources/splash.png` `2732×2732`, mantendo `splash-logo.png` da tela de carregamento DSGOV intacto), o ícone monocromático branco de notificação (`drawable-*-smallicon.png` em `ldpi`..`xxxhdpi` com `AVA` vazado e metadados FCM `@mipmap/smallicon` / `#1351B4` + `notificoncolor: #1351b4` em `moodle.config.json`) e gerada a logo oficial `512×512` para a Google Play Store em `src/MoodleIFRN/resources/play-store-icon-512.png`. Coberto por `tests/app-icons-and-notifications.test.cjs` e validado visualmente no Moto G20 (`ZF523NR2XV`).
- **Documentação migrada para 100% Markdown:** removidos o portal HTML offline duplicado, o inventário de 7,7 MB e os relatórios antigos de outubro/2026 (preservados no histórico Git). Pasta `docs/` reduzida de ~9,1 MB para ~200 KB com leitura direta no GitHub.
- **Ocultação temporária de *Preferências de idioma* (`bfb09c6e9`):** adicionada flag `readonly showLanguagePreferences = false` em `moodle-course/course-header.ts` com `@if (showLanguagePreferences)` em `course-header.html` — preserva toda a tela e lógica para retomada posterior (`course-header.test.cjs`: 4/4).
- **Auditoria de *Preferências de notificação* e *Preferências de mensagens* (`065772f60`):**
  - Todas as 4 funções de *Preferências de mensagens* confirmadas íntegras.
  - Corrigidos 2 bugs upstream em `src/addons/notifications/pages/settings/settings.{html,ts}`: troca de tipo de notificação (`(ngModelChange)` + `changeProcessor` defensivo para `string | CustomEvent`) e `await` ausente em `enableAll()`.
  - Automatizado em `patch-moodle-ifrn.js` (`--notification-settings-only`) com 3 testes em `tests/notification-settings-patch.test.cjs`.
- **Aba `Conteúdo` e transição fluida (`0e97ce35c`):** aba inicial renomeada de `Curso` para `Conteúdo` com transição direcional entre abas.
- **Splash, banner e menu `⋮` (`0e2ac7327`):** splash restrito ao Painel/Curso e correção no banner e abertura do menu de três pontos.
- **Calendário `calendario2` em gaveta lateral (`82c851bd1`):** calendário do Painel e do Curso em gaveta lateral parcial alinhada ao Figma.
- **Gov.br dentro do fluxo SUAP (`9f3bbb3ab`):** liberado redirecionamento `sso.acesso.gov.br` na mesma sessão web sem copiar cookies/tokens entre contextos, com timeout de 300s para MFA.
- **Telas de carregamento (`4cfc93ec1`):** padronizadas conforme `Tela de carregamento-2-Azul`.

### 14/12/2026 — Rolagem do curso, relatório de Notas, Login e CI
- **Rolagem e Notas (`1a5fa930d`, `f62d85862`):** estabilização de rolagem com cabeçalho/breadcrumb fixos, seletor *Relatório do usuário* / *Relatório geral* na aba Notas (`course-grades-report`), ajustes no Marketplace (`7adcaba9a`) e correção do CI (`.github/workflows/testing.yml`).

### 01–10/12/2026 — Fundações consolidadas
- **iOS SUAP `loaderror` (`c39deb2c5`):** classificador compartilhado em `inappbrowser-load-error.ts` para ignorar cancelamentos transitórios (`-999` / `102`) no WKWebView mantendo erros reais visíveis.
- **i18n e catálogo `pt-br` (`278082e81`, `6c599b306`):** catálogo com 2.792 chaves 100% traduzidas e sincronização por conta.
- **Patch `navigator.ts` `param-N` e tema azul persistente (`60b5ca1cc`):** cache `WeakMap` em `CoreNavigatorService.getStoredParam` e classe `html.ifrn-ava-site`.
- **Isolamento de sessão P0.4 + PRAGMA V5.6 (01/12/2026):** consolidado em apenas 2 arquivos externos (`SecureStorage.java` e `src/core/services/sites.ts`), validado fisicamente no Android com 2 contas.

## Integração docente em feat/ifrn-teacher-native-features — 16/12/2026

A branch docente em 14f2781a7 incorporou a release a2704887d. O cabeçalho usa a rolagem 1:1 da release e mantém o resumo da atividade e a pesquisa do fórum. A integração preserva o calendário com edição autorizada pelo Moodle, o breadcrumb de Notas, as salas de práticas e o cancelamento do registro de push no logout. O histórico docente está na [homologação da fase 02](homologacao-docente-fase-02.md) e na [matriz](matriz-homologacao-docente.md).

O teste teacher-native-features diferencia a tela de Participantes dos dois componentes ocultados pelo Relatório geral em grades-participants. Passaram 24/24 testes de cabeçalho, carregamento, notas e ferramentas docentes e a verificação TypeScript com os assets gerados da release. A validação visual desta integração em aparelho permanece pendente.

## Fase 03 — 17/12/2026

Em feat/ifrn-teacher-native-features, base e22ec967a, a [Fase 03](homologacao-docente-fase-03.md) corrigiu o isolamento do relatório geral e a rota participant-grades no cabeçalho, breadcrumb e calendário. Os 38 testes focados passaram. A suíte passou de 704/720 para 718/734 com os mesmos 16 nomes de falhas. Cinco ciclos de correção no Pixel_4_2 confirmaram nota e feedback no LMS usando a APK de laboratório anterior. O build Debug institucional passou e aguarda autorização para instalação e validação com SUAP. Próximo passo — validar troca de conta e de AVA durante consulta, rota de turma e sincronização offline. Mudanças locais sem commit ou publicação.

## 17/12/2026 — continuação docente em e22ec967a

Assign offline confirmado com sincronização manual na APK anterior de laboratório. Nota 87 e feedback relidos pela conta fictícia de estudante e nota conferida no livro pelo professor. Novo teste de montagem e desmontagem do seletor em teacher-native-features.test.cjs. Recorte de três arquivos com 30/30 e ESLint do teste aprovado. Sem mudança de produção, novo build ou commit nesta continuação. Próxima verificação com professor SUAP autorizado e seletor na APK candidata. Ver [evidências e limites](homologacao-docente-fase-03.md).

## 17/12/2026 — Fase 03, recuperação e sincronização automática

Na APK de laboratório atualizada, a avaliação offline sobreviveu ao force-stop. Assign sincronizou automaticamente 87 → 88 com feedback. Um novo evento no Moodle. Livro de notas e conta de aluno confirmaram 88. O seletor de turma ficou acessível após ajuste de moodle-course.scss. Cobertura adicional em teacher-native-features.test.cjs e teacher-assign-sync.test.cjs. Recorte 32/32, ESLint desses testes, Sass, Angular, Gradle, assinatura e git diff --check aprovados. Base e22ec967a, sem commit. [Evidências e limites](homologacao-docente-fase-03.md). Próximos testes exigem troca de conta com fila pendente em laboratório e validação institucional SUAP separada.

## 20/12/2026 — Fase 04, menu da foto e conflito offline

[Relatório e matriz](homologacao-docente-fase-04.md). Branch docente e22ec967a, sem commit. course-header.ts/html/scss e teste do perfil. Modo de edição controla atalhos para o Moodle Web somente com update confirmado. Não ativar edição por URL ou simular sessão. Pixel_4_2 confirmou prof-completo e ocultação para aluno-lab. Assign preservou a revisão 90 do servidor e descartou a pendência 89 com aviso após troca de conta. 37/37 focados, APK debug em D:/MoodleIFRN-ProfessorLab/builds/fase04/ifrn-lab-fase04.apk. Próximos passos incluem troca sem conflito, anexos, moderação e homologação SUAP autorizada.

## 20/12/2026 — diretriz vigente para professor e administrador

A referência de funcionalidades é a [main de suap-ava-suite/mobileapp-moodle](https://github.com/suap-ava-suite/mobileapp-moodle/tree/0f1057346b766224355f61bd4425d25b2646db33), SHA conferido com git ls-remote. A main declara 5.3.0, a branch feat/ifrn-teacher-native-features usa 5.2.1. A comparação foi feita por leitura, sem atualizar a base nem integrar branches.

A interface IFRN deve manter o Painel e a navegação dos estudantes. Expor apenas operações que tenham implementação no cliente de referência e autorização do Moodle no contexto ativo. A main não contém seletor de perfil administrador/professor nem interruptor de edição de curso na foto. A opção de administração update não comprova a presença desse editor móvel. O interruptor e os atalhos Web experimentais da Fase 04 foram retirados. Não restaurar a experiência antiga a partir das capturas ou da APK anterior. O teste do cabeçalho voltou ao contrato anterior. Mantidas as correções da aba de notas e isolamento de sessão da Fase 03.

Ver [comparação com a main](homologacao-docente-fase-04.md).

**Conferência no Pixel_4_2 em 20/12/2026.** APK de laboratório `D:/MoodleIFRN-ProfessorLab/builds/fase04-nativo/ifrn-lab-fase04.apk`, 44.109.891 bytes, SHA-256 `956ee91076e5d19e6c2ed8f538f888aaa91be0b0f4971ffc19dc8c7d1e55c23d`, assinatura v2 verificada, pacote `br.edu.ifrn.moodle.professorlab` 5.2.1 (52100). Atualização com dados preservados. Na WebView com prof-completo, LAB-A abriu, perfil sem chave de edição, aba Grades com Notas da turma e Minhas notas gerais. Retorno ao Painel com vínculo Ministrada. Capturas `ifrn-f04-nativo-{painel,perfil,notas}.png` junto à APK. Escopo desta verificação limitado à navegação e visibilidade no laboratório. Permanecem pendentes a homologação SUAP e os testes de conflito e troca de conta com avaliação offline pendente.

## 20/12/2026 — APK debug institucional instalada no Moto G20

APK D:/MoodleIFRN-ProfessorLab/builds/docente-suap-20261220/ifrn-docente-suap-motog20-debug.apk (com.moodle.moodlemobile 5.2.1/52100, SHA-256 00D237B2DA5EE1CF498933A5DC63485408C72D5FB4C732ADA1B8324DA4D62296, certificado debug a0e22064…), gerada da cópia de e22ec967a com as alterações locais da Fase 04. Como o certificado instalado (ec5af175…) era diferente, o usuário autorizou a desinstalação e o app foi instalado em ZF523NR2XV às 22:44:09. Os dados anteriores foram apagados e a APK anterior ficou guardada em instalada.apk. Login SUAP e validação visual no aparelho continuam pendentes. Sem commit.


## 21/12/2026 — Notas e recursos nativos

Em feat/ifrn-teacher-native-features, base e22ec967a, o relato docente indica lentidão e quebra em Notas. O observador de course-header.ts recalculava a rolagem em cada atualização de linha. Em teacher-native-features.test.cjs, 20 inserções assíncronas passaram de 20 a zero sincronizações do cabeçalho. A mudança de visibilidade da aba ainda dispara uma. A lista de participantes, o relatório individual e o Assign continuam nativos. O teste não comprova a causa da quebra no aparelho. Recorte de cabeçalho, recursos docentes, notas e Assign com 38/38. TypeScript aprovado.

O Gradle anterior concluiu com sucesso em gradle-retomada.log. A APK SUAP 00D237B2DA5EE1CF498933A5DC63485408C72D5FB4C732ADA1B8324DA4D62296 contém o seletor e mod_assign_submit_grading_form, mas antecede este ajuste. ADB sem dispositivos nesta rodada. Pendente reproduzir a sequência turma → pessoa → voltar, com lista extensa, e conferir arquivos no aparelho. Preservar a conta instalada pelo usuário. Sem commit ou publicação.

## 21/12/2026 - Conferencia DSGOV para o coordenador

APK debug SUAP D:/MoodleIFRN-ProfessorLab/builds/docente-suap-20261221/IFRN-docente-SUAP-notas.apk, 50.636.626 bytes, SHA-256 FB2A24EE59BF5448E7FEBDBE0E052F85DDB4EFC89457B587BF965C60B37D19EF. Gradle e assinatura v2 aprovados. Pacote com.moodle.moodlemobile 52100 com filtro de mutacoes, seletor de notas e cores #1351b4 e #0c326f. Pixel_4_2 abriu Marketplace e Continuar no AVA. Sem login institucional. Na APK anterior de laboratorio, prof-completo abriu turma e boletim, voltou ao Painel. Cor ativa #0c326f. Tabela 392 px em viewport de 392 px. Capturas dsgov-entrada, dsgov-notas e dsgov-individual junto ao pacote. Alguns textos em ingles no laboratorio. Recorte Node 54/58 antes e 58/58 depois de normalizar apenas a leitura CRLF nos testes course-menu-dsgov-colors e quiz-dsgov-colors. Moto G20 desconectado. Pendente instalar o build e validar as turmas reais e o desempenho do coordenador. Sem commit.

## Atualizacao do Moto G20 em 21/12/2026

Codigo em a43a42f81. Com autorizacao do responsavel, a instalacao com certificado diferente foi removida e substituida pelo pacote SUAP 52100. SHA-256 no aparelho igual ao arquivo FB2A24EE59BF5448E7FEBDBE0E052F85DDB4EFC89457B587BF965C60B37D19EF. Cordova ativo e rota /login/marketplace-ifrn confirmada na WebView. Login e desempenho de Notas com o coordenador ainda dependem de teste presencial.

## Regressão de credenciais, logout e patches após 8739caa9e

No worktree de integração, as falhas de maior risco eram de preparação dos testes. course-trusted-sites agora executa deleteSiteCredentials do controlador real com armazenamento simulado e verifica a chave por site, a chave de credencial e os tokens em memória. painel-logout-transition verifica o fechamento da cobertura de abertura do curso. Os testes de logout, P0.4 e tabs-outlet incluem navigator.ts e os dois arquivos de configurações de notificações nas cópias temporárias. Nenhum código de produção foi alterado.

Resultado local de 20/20 nas quatro suítes e 736/738 no conjunto Node, antes 726/738. Restam academic-progress (recorte SCSS incompleto) e android-experiment (node_modules vinculado fora do worktree). O teste isolado não comprova a remoção real no armazenamento seguro do celular. Relatório local em D:/MoodleIFRN-ProfessorLab/builds/regressao-credenciais-patches-8739caa9e.tap.

## Consolidação da suíte após 8739caa9e

Duas execuções consecutivas com 738/738 e nenhuma omissão. O teste de progresso verifica no CSS compilado a prioridade da barra nativa introduzida em 9bfabad5a, a ocultação do resumo duplicado e o retorno do resumo quando falta a barra. Também confere os caminhos dos arquivos do componente.

Para reproduzir o teste Cordova, usar worktree Git separado com node_modules local, cordova-android na versão do projeto e cordova-plugin-moodleapp apontando para a pasta desse mesmo worktree. Preparar www antes da detecção. Uma junção para dependências de outro checkout é recusada por segurança. A correção desse ambiente é local. O executor e o teste de PWD não foram alterados. Os relatórios de execução ficam fora do Git. A validação do acesso de professor no SUAP continua pendente.

## 29/12/2026 — Segurança npm, lote 01

Worktree fix/security-npm-lote-01 sobre b67f69e22, sem commit. Nos dois package.json e respectivos package-lock.json, concurrently passou de 9.2.1 a 9.2.5 e shell-quote de 1.8.3 a 1.12.0. A tentativa com 9.2.4 ainda trazia GHSA-pqg4-j6r4-53mv. O lock do plugin fixou cross-spawn 7.1.1 dentro da faixa de cross-env, mantendo 7.1.2 na raiz. Auditoria integral da raiz de 100 para 98 (6 para 4 críticas), plugin de 4 para 1 (3 para zero críticas). Sem dev, totais mantidos em 75 e zero. Nenhum novo aviso na comparação final. npm ci e quatro patches aprovados. Bundle inicial de 5,47 MB acima do orçamento de 5 MB.

Regressão IFRN 767/767, tsc e ngc sem emissão, git diff --check e build Android de produção web com APK debug aprovados. Sem instalação ou teste no aparelho. Build iOS pendente em macOS. A próxima ação é revisar o diff isolado.

## 29/12/2026 — Segurança npm, lote 02

Branch fix/security-npm-lote-02 sobre fa0b0f558 (lote 01 local), sem commit do lote 02. package.json e package-lock.json alinham dez pacotes de 20.3.18 a 20.3.36. O compiler-cli exige @babel/core 7.29.7. Os patches de compiler e router foram recriados sobre os arquivos publicados, preservando o modo Inline dos sete módulos JIT e snapshot opcional em ActivatedRoute. Os dois contratos foram exercitados nos dois lotes. npm ci aplicou os quatro patches sem mudar os locks. Auditoria da raiz de 98 para 89 (75 para 66 sem dev), 15 avisos distintos removidos, sem novos. Plugin com um alerta baixo e zero sem dev.

IFRN 767/767 e recorte de 30 suítes 349/349. TypeScript, ngc e build Android debug aprovados. Em cópias isoladas, test:ci falhou nos mesmos seis testes dos dois lotes (tema e cinco de idioma), com 231 aprovados e três pendentes. Gulp indicou ausência do pacote es. Sem instalação ou autenticação no aparelho. O build iOS depende de macOS.

## 29/12/2026 — Auditoria npm consolidada

Branch fix/security-npm-final sobre dc3ada28b, sem commit final. package.json e lockfiles da raiz e de cordova-plugin-moodleapp foram atualizados. O Jest transforma o Faker ESM em jest.config.js. CLI e Build diretos 20.3.43, build-angular 20.3.40 com Webpack 5.105.0 após falhas na reexportação de const enum com 5.112.0. Piscina 5.3.2. A auditoria da raiz passou de 89 a 71 (66 a 60 sem dev), sem novos identificadores. Plugin de um alerta baixo para zero. Harness SQLite sem alertas.

Instalação limpa, quatro patches, IFRN 767/767, recorte 349/349, tsc e ngc aprovados. Jest com as mesmas seis falhas da base (tema e idiomas), 231 aprovados e três todo. Build web de produção e APK Android debug aprovados. Bundle inicial de 5.477.535 bytes (−338). Sem instalação ou validação em aparelho.

## 29/12/2026 — Consulta do histórico no Painel

Alteração local sem commit sobre 5acda5a6b, no checkout ifrn-final. A release b67f69e22 permanece intacta.
Em Diários → Filtros → Diários em andamento, selecionar Todos os diários, Encerrados pelo professor ou
Diários a iniciar e aplicar. O semestre restringe a lista da situação escolhida. Limpar retorna à lista inicial.
A consulta usa a sessão do Painel, confere a conta antes e depois e mantém o histórico apenas em memória.
O backend pode entregar listas parciais se um AVA falhar. Falhas de consulta preservam a lista anterior.

Arquivos em painel/ (painel-filters.ts, painel-native.ts e .html, painel.ts e .html),
services_mobile/painel-ava.service.ts, tests/help-profile-browser-race.test.cjs e tests/painel-angular-native.test.cjs.
Regressão Node 768/768, tsc e ngc sem emissão, web de produção e Android debug aprovados.
APK instalada por USB no Moto G86 5G com a mesma assinatura e dados preservados.
SHA-256 3694badd37d37df260f3007b807d7786012924eb35d6a8a8aa3a6b6dedfbc3b9.
Primeira consulta falhou com tela bloqueada. Em primeiro plano, a consulta institucional recuperou
o histórico, confirmou a classificação de encerrados e voltou à lista completa.
Pendentes em aparelho: diários a iniciar, abertura de disciplina histórica, retorno ao Painel e iOS.
Próxima ação sugerida é validar esses fluxos antes da integração.

### Ajuste visual de 29/12/2026

Removidos o aviso de lista incompleta e o contador de filtros em painel-native.html, .ts e .scss.
O botão Filtros mantém as opções de histórico. Testes em painel-filters.test.cjs atualizados para verificar
o botão único, o foco, a contagem interna e a limpeza. Passaram 73/73 testes do Painel, ngc e build Android.
Atualização por USB no Moto G86 com assinatura preservada. Na tela inicial dos diários, a inspeção da interface
em segundo plano confirmou um botão e nenhum contador. Falta repetir a consulta histórica em primeiro plano nesta APK.
SHA-256 64e240576a0a1d17480d5c542b5dff8c3c2b2c4d4435412f654c40f4b741eea5. Sem commit.

### Simplificação dos filtros de Diários

O menu passou a exibir Diários em andamento, Todos os diários, Encerrados pelo professor e Favoritos.
O botão mantém “Aplicar filtros” durante a consulta e evita pedidos duplicados. O cartão conserva “Não publicado”.
Alterações em painel-filters.ts, painel-native.ts/html e painel.ts, com testes em painel-angular-native e painel-filters.
74/74 testes do Painel, ngc e build Android aprovados. Atualização por USB no Moto G86 com os dados preservados.
Conferidas as quatro opções e a lista completa em primeiro plano. A consulta retornou 10 cursos.
APK SHA-256 3f06ea4c9e2fb0a6770097ad1450357e72d916844e9efc616c41ca104d4748ea.
Sem commit. Pendentes a abertura de curso histórico, o retorno e a validação iOS.

### Retorno de disciplina com filtros — 29/12/2026

A rota nativa pode recriar o Painel. painel.ts, painel-native.ts e painel-ava.service.ts agora guardam
em memória a aba, os filtros aplicados e o histórico para consumo único na volta, validando conta e validade
da sessão. A revalidação do perfil da mesma conta preserva a lista. Rascunhos ficam de fora.
Teste em painel-angular-native.test.cjs cobre recriação, pesquisa, limpeza e isolamento entre contas e sessões.
770/770 testes IFRN, ngc e build Android debug aprovados. Atualização por USB sem limpar dados no Moto G86.
Em aparelho, Todos os diários → Metodologia → atalho do Painel manteve 10 cartões e a opção marcada.
APK SHA-256 85b46442f76b1e991ca5da97fa6e584c19d78a5877396f32670213b919841b7e.
Sem commit. Próxima verificação sugerida em iOS e no retorno pelo botão físico do Android.

## 30/12/2026 — Diários a iniciar

A aba Diários voltou a oferecer Diários a iniciar (future) por meio da consulta existente ao AVA.
Diários em andamento continua sendo o padrão. Alteração em painel-filters.ts, painel-native.ts e painel.ts,
com cobertura em painel-filters.test.cjs. Passaram 84 testes focados e ngc sem emissão com Angular 20.3.36.
Sem nova APK ou instalação. Pendente conferir no aparelho com uma conta que tenha disciplina futura.
