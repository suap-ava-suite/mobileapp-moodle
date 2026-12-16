# Progresso do Projeto — `release/2.0.1`

Atualizado em **15/12/2026**.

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
