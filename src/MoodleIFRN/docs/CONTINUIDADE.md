# Continuidade entre Sessões — `release/2.0.1`

Atualizado em **17/12/2026**.

## Atualização de downloads pelo menu ⋮

Em `test/ifrn-download-offline`, **Baixar disciplina ou atualizar downloads** abre o gerenciador do Moodle. Com internet, selecione **Atualizar curso** quando disponível. O menu alternativo aguarda o fechamento e revalida curso, site e permissão antes de navegar. As oito suítes Node focadas passaram (102 testes). A APK instalada anteriormente ainda usa o rótulo antigo. Esta revisão não foi compilada nem validada no aparelho.

## Baixar leituras • 17/12/2026

Em `test/ifrn-download-offline`, os menus `course-menu` e `course-header` chamam `moodle-course/download-readings.ts`. **⋮ → Baixar leituras** consulta livros, páginas, pastas e arquivos visíveis. Confirma o tamanho com o Moodle e conta somente pacotes com estado DOWNLOADED. Sem rede, consulta o que estiver em cache. Conteúdo incorporado externo pode exigir conexão. Provas e vídeos interativos seguem o fluxo nativo separado, conforme disponibilidade e permissão.

Passaram 102 testes em oito suítes, incluindo `offline-media-quiz` e `course-header`, TypeScript e Angular Compiler. APK debug com Baixar leituras instalada no Moto G20 com adb install -r. Certificado compatível e SHA-256 conferido no aparelho `0cbd29da6e617e134b0911763d828002f1bd9b872a74944a7319af28837df90d`. Tela apagada ao verificar a abertura. Pendente validar o menu, baixar leituras online, abrir páginas, capítulos e PDFs sem rede e conferir o resumo após interromper um download. Sem commit.

## Vídeos e questionários offline • 17/12/2026

Moto G20 offline confirmado em 17/12. A Videoaula da Unidade 1 usa `mod_interactivevideo` sem funções offline nem handler de download registrado. Com rede, a página do AVA carregou um player incorporado de www.youtube.com/embed/. Nenhum MP4 Moodle foi identificado nesse fluxo. Verificar com a equipe da disciplina se há arquivo autorizado e suporte offline para as interações. Um MP4 separado não garante conclusão das interações. Não houve tentativa de prova nem alteração de progresso durante o diagnóstico.

Em `test/ifrn-download-offline`, removida de `moodle-course.scss` a ocultação do download no resumo da atividade. O Moodle decide a disponibilidade. O aviso em `ifrn-language.ts` alerta sobre vídeos externos, início de tentativa e prazo. Só essa entrada mudou entre as 2.792 do catálogo. Referências atualizadas em `ifrn-language-catalog.test.cjs`.

Passaram 96 testes em oito suítes, incluindo `course-navigation-races.test.cjs` e `offline-media-quiz.test.cjs`, TypeScript, Angular Compiler, Sass e diff. Os testes simulam a fila de MP4 e H5P, restrições e envio de respostas. Após o limite de memória do build de produção, o script build-android-web.cjs e Cordova debug geraram a APK com o aviso em português. Atualização pelo USB com adb install -r no Moto G20 e abertura confirmadas. SHA-256 local e instalado `fa1d80a39fbfb20137fe9b709d5c88492e59981f258daf8f634f2fa43dafb9f7`. Reprodução e envio offline ainda pendentes. Sem commit.

No curso observado, a prova exige concluir a videoaula. Confirmar o módulo de vídeo interativo e se o pacote inclui a mídia. Links externos não são arquivos baixados. Em disciplina de teste autorizada, baixar MP4 e pacote compatível, reproduzir sem rede e verificar uma prova liberada para uso offline. O download pode iniciar tentativa. Reconectar antes do prazo, conferir sincronização e recebimento no AVA.

## Downloads de disciplina e entrada offline em teste

Branch local `test/ifrn-download-offline`, base `a2704887d`. Em `marketplace-ifrn.ts`, a entrada offline reaproveita a sessão válida e o Painel salvo, sem ignorar troca de conta, erro ou retorno de autenticação pendente. No curso, abra **⋮ → Baixar disciplina**. A tela nativa do Moodle permite confirmar o download e acompanhar os recursos disponíveis. O acesso depende da política do site, da sessão Moodle e da matrícula no cache da mesma conta e ambiente.

O menu e seu fallback (`course-menu.{ts,html}`, `course-header.{ts,html}`, comentário em `moodle-course.scss`) usam `MoodleSiteService` e `navigation.guard.ts` para limitar a rota de armazenamento ao curso aberto pelo Painel. A reconexão usa o observador do núcleo e os sincronizadores das atividades compatíveis. O agendamento pode depender de Wi-Fi, do aplicativo ativo e dos prazos da atividade.

Validação local em 15 suítes Node com 223 aprovações e 1 falha. O teste 47 de `academic-progress.test.cjs` recorta SCSS incompleto também na base. Passaram TypeScript, Angular Compiler sem emissão, Sass dos três arquivos do curso e verificação de espaços do Git. Na revisão de 17/12/2026, **Baixar disciplina** ficou entre **Índice da disciplina** e **Gaveta de blocos** nos dois templates. O teste de cabeçalho verifica ordem e unicidade. Passaram as cinco suítes focadas e o build debug com Cordova Android local 14.0.1. O Gradle precisou consultar o repositório AndroidX. O Cordova avisou sobre a ausência de cdv_themes.xml.

Moto G20 (Android 11) atualizado com `adb install -r`, sem limpeza, com mesmo pacote e certificado. SHA-256 confirmado no aparelho `c11cb72d6759d77fc67d27c490b51707e9316a0474bfb566299d429a042328b5`. Inicialização a frio abriu Marketplace com Entrar. Após entrada manual, o teste via ADB confirmou o retorno ao curso, a ordem Índice → Baixar disciplina → Gaveta de blocos e a reabertura do gerenciador pelo botão. O Moodle já indicava 27,74 MB, quatro itens visíveis como Baixado e a ação Atualizar curso. Não foram testados download do zero, leitura sem rede nem envio na reconexão. Sem commit ou push.

Próxima validação em Android e iOS com conta de teste autorizada

1. Online, entrar pelo SUAP, abrir um curso de cada ambiente, baixar e aguardar a confirmação do Moodle.
2. Fechar o app, ativar modo avião e reabrir. Conferir Painel, PDF local, retorno ao curso, indisponibilidade de recursos externos e ausência de novo OAuth.
3. Em atividade de teste autorizada com suporte offline, salvar uma alteração. Reconectar com o app aberto, aguardar sincronização e conferir o registro uma única vez no AVA e o progresso atualizado.
4. Verificar que outra conta não acessa os dados anteriores. A simulação de reconexão local verificou a retomada dos handlers, sem envio ao servidor.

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
