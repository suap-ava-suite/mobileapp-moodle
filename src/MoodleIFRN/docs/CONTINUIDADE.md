# Continuidade entre Sessões — `release/2.0.1`

Atualizado em **16/12/2026**.

## Ordem de leitura ao iniciar uma tarefa

1. Leia `AGENTS.md` (raiz) e `src/MoodleIFRN/AGENTS.md`.
2. Confira o estado Git (`git status --short --branch`, `git branch -vv`, `git worktree list`, `git log -10 --oneline`).
3. Leia [PROGRESSO.md](PROGRESSO.md), [PROBLEMAS-CONHECIDOS.md](PROBLEMAS-CONHECIDOS.md) e [ARQUITETURA.md](ARQUITETURA.md).

## Resumo do estado atual (`release/2.0.1`)

- **Rolagem 1:1 via GPU no banner da disciplina e abas do curso (`990af34c2`):** removida a transição de `max-height`/`height` que reexibia banner + carrossel de abas ao rolar para cima no meio da página (`moodle-course/course-header.ts`, `moodle-course/moodle-course.scss`). Agora `<ion-header>` permanece fixo no topo (`z-index: 30`), enquanto banner + abas acompanham o topo da rolagem 1:1 via `translate3d` em listener nativo passivo (`scrollEl`, incluindo `core-split-view > ion-content.menu` em `Participantes`) com medição via `ResizeObserver` e zero escritas no DOM no meio da página (`tests/course-grades-report.test.cjs`, `42/42` testes focados). Validado fisicamente pelo usuário no Moto G20 (`ZF523NR2XV`); validação iOS pendente.

- **Safe-area superior no fullscreen de H5P / Livros Interativos (`df2f6f874`, `5ffaf0c7e`):** `applyH5pFullscreenSafeArea()` em `moodle-course/module-loading-header.ts` (em `fullscreenchange`/`webkitfullscreenchange`) injeta `safe-area-top + 20px` dentro do iframe H5P same-origin (`.h5p-iframe-wrapper.h5p-fullscreen`), complementado pelo fallback CSS `:fullscreen` e `body.core-iframe-fullscreen` em `moodle-course/moodle-course.scss` (`tests/module-loading-header.test.cjs`). Validado fisicamente pelo usuário no Moto G20 (`ZF523NR2XV`); validação iOS pendente.
- **Links da Central de Ajuda no SUAP (`afcd90879`, `aa0c71b66`):** *AVA (Moodle)*, *Secretaria Acadêmica* e *Central de serviço SUAP* agora abrem diretamente suas URLs autorizadas em `suap.ifrn.edu.br` (`directUrl` em `services_mobile/painel-help-links.ts`), `suap-profile-browser.service.ts` ignora `loadstop` intermediários de encurtadores/redirecionamentos e o modal `<ifrn-course-loading>` (`[animated]="false"`, tanto em `painel/painel.{ts,html}` quanto em `moodle-course/course-header.{ts,html,scss}`) permanece ativo sob o `InAppBrowser` até `onExit` ou cancelamento pelo botão Voltar. Validado fisicamente pelo usuário no Moto G20 (`ZF523NR2XV`); validação iOS pendente.
- **Cabeçalho IFRN durante carregamento de conteúdos/atividades:** implementado em `src/MoodleIFRN/moodle-course/module-loading-header.ts`, `moodle-course.scss` e `moodle-site.service.ts` (oculta toolbar legada `←` + `ⓘ` desde o Frame 0 nas 21 telas `page-addon-mod-*-index`, exceto `mod_quiz`, exibindo o `<ifrn-course-header>` real com spinner azul DSGOV abaixo e remoção automática sem duplicação quando `<core-course-module-info>` termina; `tests/module-loading-header.test.cjs`). Build web + APK Debug prontos; pendente instalar e validar visualmente no celular quando reconectar o USB.
- **Botões *Contatos*, *Configurações* e *Pesquisar* em Mensagens dentro do curso:** corrigidos em `src/MoodleIFRN/navigation/navigation-policy.ts`, `navigation.guard.ts` e `services_mobile/moodle-site.service.ts` (fallback de `NavigationError` para Contatos/Configurações + redirecionamento da lupa de Mensagens sem alterar `MAIN_MENU_TAB_ROUTES`; `tests/messages-course-navigation.test.cjs`). Validado no Moto G20 (`ZF523NR2XV`).
- **Ícone oficial IFRN AVA + tela de abertura + notificações + Play Store:** substituídos os ícones Android (Adaptive + legado + monocromático), iOS (`20`..`1024`), splash nativo (`src/MoodleIFRN/resources/logo-moodle-ifrn.png`, `resources/splash.png`, `src/MoodleIFRN/resources/splash.png` com `Theme.SplashScreen` `192dp` no `config.xml`), notificação (`smallicon.png` `ldpi`..`xxxhdpi` + FCM `default_notification_icon`/`default_notification_color` `#1351B4` + `notificoncolor` em `moodle.config.json`) e gerada a logo `512×512` da Play Store em `src/MoodleIFRN/resources/play-store-icon-512.png`. Validado visualmente pelo usuário no Moto G20 (`ZF523NR2XV`).
- **Preferências de notificação e mensagens (`065772f60`):** bugs de troca de tipo de notificação (`changeProcessor`) e `await` em `enableAll()` corrigidos e automatizados em `patch-moodle-ifrn.js --notification-settings-only`.
- **Preferências de idioma (`bfb09c6e9`):** oculto temporariamente na UI via `readonly showLanguagePreferences = false` em `src/MoodleIFRN/moodle-course/course-header.ts`. Todo o código da tela e de `ifrn-language.ts` está preservado; basta trocar para `true` ao retomar o acabamento de idioma.
- **Documentação:** migrada para 100% Markdown em `src/MoodleIFRN/docs/` (consulte [README.md](README.md)).
- **Branch paralela de trabalho:** existe `feat/professor-nativo` (e remota `origin/feat/ifrn-teacher-native-features`) com funcionalidades docentes nativas; não misturar com `release/2.0.1` sem autorização explícita.

## Próximas ações pendentes

1. **Validação no simulador iOS / iPhone físico:** testar *Preferências de notificação* (trocar entre Mobile/E-mail/Web e alternar *Permitir notificações*), *Preferências de mensagens*, Gov.br no fluxo SUAP, calendário em gaveta lateral e aba `Conteúdo`.
2. **Validação em Android físico:** gerar APK da `release/2.0.1` atualizada e conferir visualmente as entregas de 14–15/12/2026.
3. **Retomar internacionalização (quando priorizado):** reativar `showLanguagePreferences = true` em `course-header.ts` e concluir a revisão de idioma nas telas IFRN (além das nativas Moodle).

## Continuidade da branch feat/ifrn-teacher-native-features — 16/12/2026

A integração de a2704887d sobre 14f2781a7 preserva a rolagem da release e os acessos docentes do cabeçalho. Consulte [o registro de integração](PROGRESSO.md) e [as funções docentes](funcionalidades-docentes-mobile.md). TypeScript e 24 testes focados passaram. Próxima validação em aparelho com conta autorizada após gerar a APK desta integração — alternar entre Participantes e Notas, voltar do Relatório geral, rolar o curso, consultar o resumo da atividade e pesquisar no fórum. A homologação da fase 02 corresponde ao código anterior.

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

Worktree fix/security-npm-lote-01 sobre b67f69e22, sem commit. Revisar os dois manifests e lockfiles antes de qualquer integração. A correção limita-se a concurrently, shell-quote e cross-spawn. Durante a preparação Android, npm ls deixou de localizar as dependências dev do plugin. npm ci --include=dev em cordova-plugin-moodleapp recompôs a árvore e npm run prod passou novamente. Conferidos npm ls, npm explain e versões instaladas nos dois projetos. Restam 98 alertas na raiz e um baixo no plugin. Aguardar autorização para qualquer outro lote.

Regressão IFRN 767/767, tsc e ngc sem emissão, git diff --check e build Android de produção web com APK debug aprovados. Sem instalação ou teste no aparelho. Build iOS pendente em macOS. A próxima ação é revisar o diff isolado.

## 29/12/2026 — Segurança npm, lote 02

Branch fix/security-npm-lote-02 sobre fa0b0f558 (lote 01 local), sem commit do lote 02. Preservar os patches @angular+compiler+20.3.36.patch e @angular+router+20.3.36.patch em substituição às versões 20.3.18. O build inicial aumentou de 5.471.736 para 5.477.873 bytes. Após preparar Android, foi preciso repor as dependências dev do plugin com npm ci --include=dev. Os lockfiles permaneceram estáveis. Revisar o diff e as falhas Jest antes da integração. Não houve autorização de commit do lote 02.

IFRN 767/767 e recorte de 30 suítes 349/349. TypeScript, ngc e build Android debug aprovados. Em cópias isoladas, test:ci falhou nos mesmos seis testes dos dois lotes (tema e cinco de idioma), com 231 aprovados e três pendentes. Gulp indicou ausência do pacote es. Sem instalação ou autenticação no aparelho. O build iOS depende de macOS.

## 29/12/2026 — Auditoria npm consolidada

Branch fix/security-npm-final sobre dc3ada28b, sem commit final. Manter o lockfile testado com build-angular 20.3.40 e Webpack 5.105.0. Não houve mudança em SUAP nem nos patches. A auditoria ainda inclui tar, Vite e websocket-driver via SockJS, além de @angular/build por herança. O npm ls marcou 24 entradas extraneous da árvore local do plugin, presentes no lockfile. Revisar a resolução e o relatório antes da integração. O próximo passo é homologar os fluxos em aparelho e verificar iOS em macOS.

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
