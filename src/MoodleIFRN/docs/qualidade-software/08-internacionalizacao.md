# 08 — Auditoria de Internacionalização (i18n)

**Referência ISO/IEC 25010:** Adequação Funcional e Usabilidade (Localização PT-BR / EN)  
**Base verificada:** `release/2.0.1` (`c39deb2c5`) · `src/MoodleIFRN/services_mobile/ifrn-language.ts` · `src/assets/lang/en.json` · `moodle.config.json`

---

## 1. Avaliação do Mecanismo Atual de Idioma

### Como funciona hoje
- `src/MoodleIFRN/services_mobile/ifrn-language.ts:2904-3014` mantém:
  - Dicionário `IFRN_PT_BR` com **2.792 chaves** (paridade exata 2.792/2.792 com `src/assets/lang/en.json`, 0 chaves ausentes, 0 chaves extras).
  - Preferência por conta em `localStorage['ifrn_user_preferred_language:<identity>']`, restrita a `'pt-br' | 'en'`.
  - `useIfrnBrazilianPortuguese(force = false)` respeita a escolha `'en'` quando a identidade ativa coincide (`owner === identity`) e não sobrescreve a preferência salva.
- **Conteúdos acadêmicos dos professores:** preservados sem tradução automática (correto).

---

## 2. Achados Críticos e Altos (P0–P1)

### `AUD-P0-05` — 100% da interface `MoodleIFRN` ignora o idioma Inglês (`en`) + risco de perda do PT-BR em recarga de idioma do núcleo
- **Severidade:** P0 — Crítico
- **Arquivo e linha:**
  - Templates/componentes hardcoded em PT-BR (0 usos de `| translate` nos templates IFRN):
    - `src/MoodleIFRN/moodle-course/course-header.html:6-342` e `course-header.ts:81, 99-105, 299-760`
    - `src/MoodleIFRN/moodle-course/course-breadcrumb-bar.ts:32-40` (`TAB_LABELS` fixo em PT-BR: `Participantes`, `Notas`, `Competências`, `Atividades`, etc.)
    - `src/MoodleIFRN/moodle-course/course-menu.html:4-57`
    - `src/MoodleIFRN/painel/painel-native.html:11-377`, `painel-native.ts:96-133, 184, 392`, `painel-filters.ts:15-28`, `painel-help-links.ts:6-38`
    - `src/MoodleIFRN/marketplace-ifrn/marketplace-ifrn.html:1-125`, `marketplace-ifrn.ts:124-257`
    - `src/MoodleIFRN/moodle-open-course/moodle-open-course.html:14-120`
    - `src/MoodleIFRN/academic-calendar/course-calendar.component.html:4-203`, `course-calendar.component.ts:42-44, 91-100, 144, 238, 282-539`, **`calendar-model.ts:81-84, 124, 140, 336-348`** (`Intl.DateTimeFormat('pt-BR', ...)` fixo em escopo de módulo!)
    - `src/MoodleIFRN/academic-progress/progress.component.html:1-40`
    - `src/MoodleIFRN/services_mobile/ifrn-error-message.ts:15-21`, `auth.service.ts`, `course-sso-browser.ts`, `govbr-browser.service.ts`, `IfrnCustomTabs.java`, `IfrnSafariBrowser.m`, `src/index.html:64, 105`
  - Perda silenciosa do PT-BR em recarga de plugins/strings de site:
    - `src/assets/lang/` contém apenas `en.json` (sem `pt-br.json` nem `pt.json`).
    - `src/core/classes/lang-loader.ts:53-57, 166-196, 236-255`: quando o Moodle executa `reloadLanguage('pt-br')` (ex.: site plugins ou strings customizadas do AVA), `Translate.reloadLang('pt-br')` requisita `/assets/lang/pt-br.json` → **404** → retorna `{}` e **sobrescreve o dicionário `IFRN_PT_BR` em memória**, revertendo telas nativas do Moodle para inglês!
    - Além disso, `IFRN_PT_BR['core.parentlanguage'] = 'pt'` faz o loader buscar `/assets/lang/pt.json` → **404**.
- **Causa raiz:** (1) Textos da camada IFRN foram escritos diretamente em português sem chaves de tradução (`ifrn.*`) nem uso do pipe `translate` / `TranslateService`; (2) `www/assets/lang/pt-br.json` só é gerado por `src/MoodleIFRN/build-native.mjs:30-32`, que não é invocado pelos scripts padrão `npm run prod:android` / `npm run build:prod`.
- **Impacto:**
  1. Ao selecionar **English (USA)** nas preferências, o app vira uma interface híbrida ("Portuglish"): as abas do curso mostram `Participants / Grades / Competencies`, enquanto o breadcrumb logo acima exibe `Participantes / Notas / Competências`, o cabeçalho/gavetas/Calendário/Painel continuam 100% em português, e a própria tela `Preferências de idioma` permanece em português.
  2. Não existe seletor de idioma no Painel AVA nem no Marketplace (só é acessível entrando em um curso).
  3. Em builds padrão sem `build-native.mjs`, qualquer `reloadLanguage('pt-br')` do núcleo apaga a tradução PT-BR em memória e exibe inglês para usuários em português.
- **Procedimento de reprodução:**
  - *Caso EN:* Entrar em um curso → Perfil → Preferências do usuário → Preferências de idioma → selecionar `English (USA)` → observar cabeçalho, breadcrumb, gaveta de Acessibilidade, Calendário e Painel AVA.
  - *Caso PT-BR:* Compilar via `npm run build:prod` (sem `build-native.mjs`), confirmar ausência de `www/assets/lang/pt-br.json` e disparar `CoreLang.reloadLanguage('pt-br')`.
- **Correção recomendada:**
  1. Integrar a geração de `assets/lang/pt-br.json` (e remover/alinhar `core.parentlanguage`) no pipeline padrão de build (`ionic:build:before` / `gulp`) ou no loader IFRN para impedir 404/wipe em `reloadLanguage('pt-br')`.
  2. Externalizar strings da camada `src/MoodleIFRN/` para dicionários `ifrn.*` em `pt-br` e `en`, usando `| translate` / `Translate.instant` nos templates/TS e passando o locale ativo (`pt-BR` ou `en-US`) dinamicamente ao `Intl.DateTimeFormat` em `calendar-model.ts`.
  3. Expor o seletor de idioma também na gaveta de Perfil do Painel AVA.
- **Risco da correção:** Médio (volume de chaves de UI; requer revisão textual em inglês sem tocar em conteúdo acadêmico dos professores).
- **Teste necessário:** Testes automatizados alternando `pt-br` ↔ `en` em `PainelNativeComponent`, `IfrnCourseHeaderComponent`, `IfrnCourseBreadcrumbBarComponent`, `calendar-model.ts` e `MoodleTranslateLoader.reloadLanguage('pt-br')`.

### `AUD-P1-16` — Idioma de boot `<html lang="en">`, 57 idiomas fantasma em `moodle.config.json` e plist iOS misto
- **Severidade:** P1 — Alto
- **Arquivo e linha:** `src/index.html:2`; `moodle.config.json:10-69, 100`; `src/MoodleIFRN/services_mobile/ifrn-language.ts:2998`; `config.xml:63, 95-103, 110-115, 138-140`
- **Evidência:**
  1. `src/index.html:2` fixa `<html lang="en">` e `<title>Moodle App</title>`, violando WCAG 3.1.1 (Idioma da página) enquanto o usuário está na tela inicial em português (`MarketplaceIfrnPage`) — leitores de tela iOS/Android anunciam português com pronúncia inglesa até o usuário entrar no Painel.
  2. `moodle.config.json:10-69` define `default_lang: "en"` e anuncia 57 idiomas, embora apenas `en.json` exista em `src/assets/lang/`. No cold start, `CoreLang.detectLanguage()` tenta carregar `/assets/lang/<navigator.language>.json` (ex.: `en-us.json`) gerando 404 (sintoma já registrado em `compatibilidade-android.html:49`).
  3. `ifrn-language.ts:2998` chama `CoreLang.changeCurrentLanguage(target, false)` (`saveSetting = false`), não persistindo `current_language` no `CoreConfig` para o arranque seguinte.
  4. `config.xml:110-115` declara `CFBundleLocalizations = [pt-BR, en]`, mas mistura descrições de permissão iOS em PT-BR (Câmera, Fotos, Microfone, Face ID) com `NSCrossWebsiteTrackingUsageDescription` em inglês (`L138-140`), sem arquivos `InfoPlist.strings`.
- **Correção recomendada:** Atualizar `<html lang="pt-BR">` e sincronizar `document.documentElement.lang` com a troca dinâmica de idioma; restringir `moodle.config.json` aos idiomas efetivamente empacotados (`pt-br` e `en`, com `default_lang: "pt-br"`); localizar `InfoPlist.strings` (`pt-BR.lproj` / `en.lproj`) incluindo `NSCrossWebsiteTrackingUsageDescription`.
- **Risco da correção:** Baixo.
- **Teste necessário:** Verificação de `document.documentElement.lang` em boot, troca `pt-br` → `en` → `pt-br` e ausência de 404 de langpack na inicialização.

---

## 3. Achados Menores de Localização (`AUD-P3-04`)

- **Formato 12h AM/PM em PT-BR:** `IFRN_PT_BR['core.dffulldate']` em `ifrn-language.ts` utiliza `dddd, D MMMM YYYY h[:]mm A` em vez do padrão brasileiro 24h (`HH:mm`).
- **Divergência de rótulo/locale inglês:** `course-header.ts:215` exibe `'English (USA)'` para `'en'`, enquanto `ifrn-language.ts:2910` usa `'English'` e `CoreLang.loadDayJSLocale('en')` (`src/core/services/lang.ts:268`) mapeia `'en'` para `'en-gb'`.
- **Tarefa Gulp obsoleta:** `gulp/task-build-lang-custom.js:23` ainda aponta para `src/ifrn/<component>/lang.<code>.json` (caminho inexistente).
