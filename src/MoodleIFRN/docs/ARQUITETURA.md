# Arquitetura e Arquivos Críticos — Moodle IFRN Mobile

Revisão em **15/12/2026** na branch `release/2.0.1`.

## Fluxo principal

```text
Marketplace (/login/marketplace-ifrn)
  → Autenticação SUAP (incluindo Gov.br dentro do fluxo SUAP)
  → Painel AVA Angular (/login/painel)
  → Validação de identidade + ambiente Moodle + matrícula exata
  → SSO Moodle (Acadêmico / Presencial)
  → Curso nativo Angular/Ionic (/main/home/course/:id)
  → Retorno seguro ao Painel AVA
```

> **Regra de ouro de isolamento:** sessão SUAP, dados/perfil do Painel, sessão salva de cada AVA Moodle e estado de WebViews são contextos distintos. Nunca copie cookies ou tokens entre eles.

## Mapa de `src/MoodleIFRN/`

| Pasta / arquivo | Responsabilidade | Cuidados |
| --- | --- | --- |
| `marketplace-ifrn/` | Tela inicial institucional DSGOV e entrada para autenticação SUAP. | Não recriar formulário de senha nem contornar SUAP. |
| `ifrn-login/` | Rota legada de compatibilidade que redireciona para o Marketplace. | Não confundir com tela paralela de credenciais. |
| `painel/` | Painel AVA em componentes Angular (`OnPush`/signals), filtros, cartões e handlers de curso/perfil/Ajuda. | Manter outputs Angular e teardown; não editar `painel-native-theme.css` (gerado por `npm run build:mobilemoodle`). |
| `painel-enrol/` | Rota de autoinscrição encaminhada ao host do Painel. | Não confundir vitrine de autoinscrição com matrícula Moodle. |
| `moodle-open-course/` | Ponte de preparação, autenticação, recuperação e cancelamento antes de abrir um curso nativo. | Nunca ocultar falhas reais nem pular validação de conta/curso. |
| `moodle-course/` | Cabeçalho DSGOV dos cursos (`course-header`), trilha (`course-breadcrumb`), menu `⋮ Outros` (`course-menu`), relatório de notas (`course-grades-report`), tema (`moodle-course.scss`) e patches de curso. | `Preferências de idioma` está oculto por flag (`showLanguagePreferences = false` em `course-header.ts`). |
| `academic-calendar/` | Calendário acadêmico em gaveta lateral (`calendario2`) no Painel e nos cursos, com lembrete único. | Preservar isolamento por conta ativa. |
| `academic-progress/` | Progresso acadêmico dos cartões e disciplinas. | Preservar observadores da conta ativa. |
| `navigation/` | Guards de rota, estado de entrada SUAP, tentativas de abertura, handoff, swipe do quiz e rota nativa de curso. | Concorrência e pilha Ionic afetam retorno ao Painel. |
| `services_mobile/` | Serviços SUAP, Painel, sessão/isolamento P0.4 (`ifrn-session-*.ts`), `moodle-site.service.ts`, idioma (`ifrn-language.ts`), perfil e classificador iOS de `loaderror` (`inappbrowser-load-error.ts`). | Área mais crítica do app (identidade, OAuth/PKCE, sessão Moodle). |
| `mobilemoodle/` | Fontes compartilhadas de tema/SCSS, utilitários (`core_mobile/`) e painel web legado. | Edite fontes TS/SCSS e rode `npm run build:mobilemoodle`. |
| `plugins/cordova-plugin-ifrn-customtabs/` | Plugin Cordova local para Custom Tabs (Android/iOS). | Alteração exige build nativo e validação em dispositivo. |
| `scripts/` e `patches/` | Build web (`build-native.mjs`), hooks Cordova, inventário (`inventory-moodleifrn.cjs`) e patches versionados (P0.4 e `tabs-outlet`). | Conferir `git status` e diff antes/depois de executar. |
| `tests/` | Regressões Node/Jest, fixtures sintéticas (37 arquivos rastreados) e harnesses. | Nunca apagar ou enfraquecer testes/fixtures para obter aprovação. |

## Alterações mínimas no núcleo Moodle (`src/core/` e `src/addons/`)

Todas as alterações fora de `src/MoodleIFRN/` são registradas e reaplicáveis via `node src/MoodleIFRN/patch-moodle-ifrn.js` (consulte [PATCH-AO-ATUALIZAR.md](PATCH-AO-ATUALIZAR.md)):

- **Isolamento P0.4 (2 arquivos externos):** `cordova-plugin-moodleapp/src/android/SecureStorage.java` e ganchos em `src/core/services/sites.ts`.
- **Guarda `tabs-outlet`:** `src/core/components/tabs-outlet/tabs-outlet.ts`.
- **Parâmetros `param-N`:** `src/core/services/navigator.ts` e `src/core/features/course/pages/contents/contents.ts`.
- **Preferências de notificação:** `src/addons/notifications/pages/settings/settings.{html,ts}` (`ngModelChange`/defensivo em `changeProcessor` e `await` em `enableAll`).
- **Integração de rotas/cabeçalho/loading:** `login.module.ts`, `mainmenu.module.ts`, `urlschemes.ts`, `course/pages/index/index.{ts,html}`, `course-format.ts`, `course-index.html`, `module-info`, `core-loading.html`.
