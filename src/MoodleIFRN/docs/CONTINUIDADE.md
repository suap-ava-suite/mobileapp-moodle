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
