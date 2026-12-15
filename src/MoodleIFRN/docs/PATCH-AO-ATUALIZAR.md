# Reaplicar integrações MoodleIFRN após atualizar Moodle Mobile

Revisado em 15/12/2026. Este procedimento altera arquivos do projeto e pode modificar o núcleo Moodle. Faça-o numa branch de atualização, com o repositório limpo ou com alterações conhecidas, e revise cada diff antes de aceitar.

## Scripts envolvidos

O comando npm run patch:ifrn executa src/MoodleIFRN/patch-moodle-ifrn.js. O script é idempotente para os marcadores e transformações que reconhece, mas idempotência não significa que seja seguro para qualquer versão do Moodle: ele interrompe quando não encontra as estruturas esperadas. Ele também chama:

- moodle-course/patch-course-menu.cjs;
- moodle-course/patch-loading-animation.cjs;
- scripts/apply-versioned-core-patch.cjs, usando:
  - `patches/tabs-outlet-activated-guard.manifest.json` e `patches/tabs-outlet-activated-guard.patch` (guarda de ativação do outlet);
  - `patches/p0.4-session-quarantine.manifest.json` e `patches/p0.4-session-quarantine.patch` (isolamento de sessão P0.4, quarentena visível e correção SQLite `PRAGMA synchronous`/`journal_mode` via `getRecordsSql`).
- O manifesto histórico anterior (`patches/p0.4-session-isolation.manifest.json`) permanece arquivado como referência histórica.

## O que pode ser alterado

A implementação atual integra rotas e guards IFRN no módulo de login e inicialização/guard de navegação no menu principal. Também pode atualizar:

- src/core/features/login/login.module.ts;
- src/core/features/mainmenu/mainmenu.module.ts;
- src/core/features/course/pages/index/index.ts;
- src/core/features/course/components/course-format/course-format.ts;
- src/core/features/course/components/course-index/course-index.html;
- src/core/features/course/pages/contents/contents.ts e contents.html;
- src/core/components/loading/core-loading.html;
- src/core/components/tabs-outlet/tabs-outlet.ts (guarda de ativação do outlet para evitar `Outlet is not activated` e callbacks atrasados em `lastActiveComponent`);
- src/core/services/urlschemes.ts (apenas reserva do callback SUAP);
- src/core/services/navigator.ts e src/core/features/course/pages/contents/contents.ts (`patchNavigatorStoredParams`: cache `WeakMap` para `param-N` e guarda defensiva de curso);
- src/addons/notifications/pages/settings/settings.html e settings.ts (`patchNotificationSettings`: `ngModelChange`/defensivo em `changeProcessor` e `await` em `enableAll`);
- src/core/services/sites.ts (ganchos mínimos delegando a `src/MoodleIFRN/services_mobile/ifrn-session-isolation.ts`) e cordova-plugin-moodleapp/src/android/SecureStorage.java (escrita durável Android `commit` + aposentadoria segura);
- angular.json, gulpfile.js, package.json e src/index.html.

O script registra assets do painel e folhas de estilo IFRN, a tarefa Gulp mobilemoodle-ts e os comandos npm patch:ifrn/build:mobilemoodle. Os scripts auxiliares integram o menu e o botão Voltar do curso e ajustam a animação do componente de loading.

O patch versionado `tabs-outlet-activated-guard` usa `scripts/apply-versioned-core-patch.cjs` (`schema: ifrn-core-patch/v1`) sobre `src/core/components/tabs-outlet/tabs-outlet.ts`: protege o subscriber de `activateEvents` contra acesso a `outlet.component` quando `!outlet.isActivated` ou `this.isDestroyed` e descarta eventos atrasados cujo componente não corresponde ao componente ativo atual. O manifesto valida `patchSha256`, `baseSha256` e `postSha256`; é idempotente na segunda execução e interrompe sem gravar se uma futura versão do Moodle alterar `tabs-outlet.ts`. Para reaplicar após atualizar o Moodle Mobile, execute `node src/MoodleIFRN/patch-moodle-ifrn.js` (ou `npm run patch:ifrn`).

O patch versionado `p0.4-session-quarantine` (`schema: ifrn-core-patch/v1`) aplica apenas os **2 arquivos externos** necessários para o isolamento de sessão P0.4 (`cordova-plugin-moodleapp/src/android/SecureStorage.java` e ganchos delegados em `src/core/services/sites.ts`); toda a máquina de estados, esquema v5, correção V5.6 de `PRAGMA synchronous`/`journal_mode` via `getRecordsSql`, cliente `cordova.exec` e tratamento do retorno SSO ficam em `src/MoodleIFRN/services_mobile/ifrn-session-*.ts`. O build nativo (`src/MoodleIFRN/build-native.mjs`) valida esse estado via `assertP04SessionQuarantineCore`. O manifesto histórico anterior (`p0.4-session-isolation`) permanece preservado em `patches/`. Não edite hashes de manifestos manualmente para forçar a aplicação.

## Fluxo recomendado após atualizar Moodle Mobile

1. Crie uma branch a partir da atualização upstream aprovada e registre o commit-base.
2. Preserve a pasta src/MoodleIFRN e instale dependências segundo o lockfile.
3. Antes de executar o patch, confirme que as alterações locais são conhecidas:

~~~sh
git status --short --branch
git diff --check
~~~

4. Execute o patch somente depois de revisar o escopo:

~~~sh
npm run patch:ifrn
~~~

5. Leia o diff completo. O patch toca src/core, plugin Cordova, angular.json, gulpfile.js, package.json e src/index.html; aceite somente as mudanças esperadas e compatíveis com a versão upstream.
6. Gere novamente o painel e a aplicação, depois execute os testes de navegação, persistência, autenticação e cursos. Registre falhas preexistentes separadamente.
7. Confirme que o manifesto P0.4 está íntegro e que a regressão de concorrência continua sendo executada. Não descreva P0.4 como resolvida sem validação da persistência real Android/iOS.

## Build do painel após o patch

~~~sh
npm run build:mobilemoodle
~~~

Esse comando compila o painel local TypeScript/SCSS e sincroniza assets. Ele não compila uma APK/AAB nem um binário iOS.

## Modos restritos

O script também reconhece `--course-menus-only`, `--mobile-auth-callback-only`, `--navigator-params-only`, `--notification-settings-only`, `--tabs-outlet-only` e `--p04-session-only`. Esses modos mexem em trechos do núcleo e devem ser utilizados apenas em uma atualização em que o mantenedor confirmou que esse patch isolado é desejado.

## Reversão e manutenção

Não reverta arquivos inteiros cegamente: cada destino pode ter mudanças legítimas posteriores. Para desfazer uma integração, reverta seletivamente o commit que a introduziu, após revisar o diff e os testes. Nunca use git reset --hard ou git clean como estratégia de atualização.

A pasta patches não é descartável: o manifesto P0.4 usa o patch versionado para reproduzir alterações sensíveis ao núcleo e verificar integridade. Atualizar Moodle Mobile pode exigir rebase/recriação deliberada do patch, revisão de todos os destinos e execução da suíte específica.