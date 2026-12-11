# 09 — Auditoria de Acessibilidade (WCAG 2.2 Nível AA)

**Referência ISO/IEC 25010:** Usabilidade (Acessibilidade e Estética de Interface)  
**Referência normativa:** W3C WCAG 2.2 Nível AA  
**Base verificada:** `release/2.0.1` (`c39deb2c5`) — auditoria estática de templates, SCSS, TS, cálculo exato de contraste sRGB e testes DOM/JSDOM.  
**Limite obrigatório:** **Não houve validação com TalkBack (Android) nem VoiceOver (iOS) em aparelho físico nesta sessão.**

---

## 1. Pontos Positivos Confirmados

- **Gavetas do Painel AVA (`painel-native.ts:253-298`, `painel-native.html:4-5`):** Aplicam `inert` + `aria-hidden="true"` sobre `#main-content`, prendem `Tab`/`Shift+Tab`, fecham por `Escape`/clique no fundo e devolvem o foco ao botão disparador (`e517ab8ed`).
- **Suporte a `@media (forced-colors: active)` e `prefers-reduced-motion`:** Presente em `course-calendar.component.scss:320-334` e `progress.component.scss:80`.
- **VLibras:** Remoção solicitada pelo usuário em 18/11/2026 (`src/MoodleIFRN/AGENTS.md:49`) confirmada limpa em 100% do código de produção, `config.xml` e `package.json` (restam apenas 2 menções residuais em checklists manuais de `compatibilidade-android.html:100,145,180` e `android-celular-fisico.html:58`). Nota: sem VLibras, o atendimento a requisitos institucionais de Libras (LBI/eMAG) depende de decisão institucional externa ao widget.

---

## 2. Achados Críticos e Altos (P0–P1)

### `AUD-P0-06` — Bloqueio de pinch-to-zoom (`maximum-scale=1.0`) e modos de acessibilidade quebrados / dessincronizados
- **Severidade:** P0 — Crítico · **Critério WCAG 2.2 AA:** 1.4.4 (Redimensionar texto — 200%) e 1.4.10 (Reflow)
- **Arquivo e linha:**
  - `src/index.html:11-12` (`maximum-scale=1.0`)
  - `src/MoodleIFRN/painel/painel-native.ts:210-227, 362-393`; `src/MoodleIFRN/moodle-course/course-accessibility.ts:33, 60-69, 145-170`
  - `src/MoodleIFRN/moodle-course/moodle-course.scss:1388-1400, 1554-1584, 1635-1652`
  - `src/MoodleIFRN/painel/painel-native-theme.css:852-975`; `src/MoodleIFRN/painel/painel-native.scss:12, 71, 1125, 1268`
- **Evidência:**
  1. **`maximum-scale=1.0` bloqueia zoom de pinça nativo** em Android/iOS, enquanto o controle interno de Zoom (`[100, 120, 130, 150, 160]`) para em **160%** — abaixo do mínimo obrigatório de **200%** da WCAG 1.4.4.
  2. **Dessincronização Painel ↔ Curso:** `IfrnCourseAccessibilityService.init()` só lê `localStorage` uma vez (`if (!this.ready)`), ignorando e sobrescrevendo ajustes feitos posteriormente no Painel; `PainelNativeComponent` só lê no `constructor()` (ignora ajustes feitos no curso enquanto em cache no Ionic) e nunca aplica `stop_animations` no arranque; sair do curso deixa classes `body.color_mode_*` e `body[data-zoom]` ativas no `document.body`, acumulando com o `:host` do Painel.
  3. **Dupla/tripla aplicação de CSS `filter` e quebra de `position: fixed`:** `moodle-course.scss:1574-1584` aplica `filter: saturate(0.5)` / `grayscale(100%)` simultaneamente em `ion-app`, `page-core-course-index` e `page-core-course-contents` ($0{,}5^3 = 0{,}125$ e cria *containing block* em `ion-app`, quebrando `position: fixed` do cabeçalho de módulo e overlays Ionic). O mesmo ocorre em `painel-native-theme.css:936,975` (`:host` + `ion-content`).
  4. **Dupla ampliação de `font-size`:** `moodle-course.scss:1554-1572` aplica `font-size: 160%` em `page-core-course-index` **e** no descendente `page-core-course-contents` ($1{,}6 \times 1{,}6 = 256\%$ para texto em `em`/`%`, sem escalar texto em `px`/`rem`).
  5. **Alto Contraste ausente nas gavetas do curso:** `moodle-course.scss:1635-1652` estiliza seletores antigos (`.ifrn-ava-sidebar`/`.ifrn-ava-a11y`) e ignora `.ifrn-course-a11y-drawer`, `.ifrn-course-profile-drawer` e `.ifrn-ava-side-modal--right`, deixando as gavetas brancas `#ffffff` em modo Alto Contraste.
  6. **`dyslexia_friendly`, `high_line_height` e `highlight_links` ineficazes no Painel e offline:** `painel-native.scss` usa `--dsgov-font-family` / `'IFRN Open Sans'` ignorando `--font-family: "opendyslexic"`; a fonte OpenDyslexic é carregada de CDN externa (`https://ava-painel-statics.pages.dev/...`, falhando offline) com `.woff2` declarado como `format("opentype")` (`_accessibility.scss:12`); `high_line_height` só atinge `p, li, td, th, blockquote` (não os `<span>` dos cards); `highlight_links` só atinge `a[href]`.
- **Correção recomendada:** Remover `maximum-scale=1.0` do viewport (ou permitir escala >= 5.0) e ampliar opção de Zoom até 200%; unificar estado reativo em `IfrnCourseAccessibilityService` (com limpeza de classes de curso ao sair); aplicar `filter` em um único ancestral sem quebrar `position: fixed`; empacotar OpenDyslexic localmente; estilizar as gavetas atuais do curso no modo Alto Contraste.
- **Risco da correção:** Médio (exige revisão visual em Painel, Curso e modais).

### `AUD-P1-15` — Violações matemáticas de contraste (WCAG 1.4.3 e 1.4.11) e alvo clicável sub-24px (WCAG 2.5.8)
- **Severidade:** P1 — Alto

#### A. Falhas de Contraste de Texto — WCAG 2.2 AA 1.4.3 (mínimo `4.5:1` para texto normal)
| Elemento | Cores (Texto / Fundo) | Razão calculada | Exigido | Arquivo e linha |
|---|---|---:|---:|---|
| Selo `"Publicado"` / `"Inscrito"` (12 px) | `#168821` / `#e3f5e1` | **4,02:1** (FAIL) | 4,5:1 | `painel/painel-native.scss:1324-1327` *(L1089 tinha `#1b5e20` = 6,90:1, mas L1326 sobrescreveu!)* |
| Iniciais do avatar na gaveta de Perfil (15 px bold) | `#1351b4` / `#c4c4c4` | **4,20:1** (FAIL) | 4,5:1 | `moodle-course/course-header.scss:602-603` |
| Banner de erro no Marketplace (`.welcome__error`) | `#d93514` / `#fff0f2` | **4,25:1** (FAIL) | 4,5:1 | `marketplace-ifrn/marketplace-ifrn.scss:405-407` |
| Token `--ifrn-success` | `#2d8a45` / `#ffffff` | **4,35:1** (FAIL) | 4,5:1 | `theme/ifrn-dsgov-tokens.scss:49` |
| Token `--ifrn-warning` | `#ddaa01` / `#ffffff` | **2,14:1** (FAIL) | 4,5:1 | `theme/ifrn-dsgov-tokens.scss:51` |
| Modo daltônico `--info` | `#ffffff` / `#17becf` | **2,26:1** (FAIL) | 4,5:1 | `mobilemoodle/static/theme/ifrn/scss/_accessibility.scss:285` |

#### B. Falhas de Contraste Não-Textual — WCAG 2.2 AA 1.4.11 (mínimo `3.0:1`)
| Componente UI | Cores | Razão calculada | Exigido | Arquivo e linha |
|---|---|---:|---:|---|
| Barra de progresso em andamento (preenchimento vs. trilha) | `#ffcd07` / `#cccccc` | **1,07:1** (FAIL) | 3,0:1 | `painel-native.scss:1279-1284`, `moodle-course.scss:675-715`, `course-menu.scss:494-495` |
| Barra de progresso em andamento vs. fundo `#e6e6e6` / `#ffffff` | `#ffcd07` / `#e6e6e6` · `#ffffff` | **1,20:1** / **1,50:1** (FAIL) | 3,0:1 | Idem |
| Barra de progresso concluída vs. trilha `#cccccc` | `#168821` / `#cccccc` | **2,86:1** (FAIL) | 3,0:1 | Idem |
| Bordas de campos e controles do Calendário (`--calendar-line`) | `#b6bdc4` / `#ffffff` | **1,90:1** (FAIL) | 3,0:1 | `academic-calendar/course-calendar.component.scss:14, 90, 114, 156, 266` |
| Bordas do campo de busca e gatilhos de filtro do Painel | `#cccccc` / `#ffffff` | **1,61:1** (FAIL) | 3,0:1 | `painel/painel-native.scss:765, 793` |

*(Referências aprovadas confirmadas: `#ffffff`/`#1351b4` = `7,33:1`; `#155bcb`/`#d4e5ff` = `4,85:1`; `#666666`/`#ffffff` = `5,74:1`; `#82b1ff`/`#282828` = `6,80:1`; `#ff6b6b`/`#2c1517` = `6,17:1`.)*

#### C. Alvo Clicável Abaixo do Mínimo WCAG 2.2 AA 2.5.8 (`24×24px`)
- **`course-breadcrumb-bar.scss:127-142` (`.ifrn-breadcrumb__link`):** `font-size: 14px; line-height: 1.35; padding: 2px 3px` resulta em altura de **~22,9 px** (falha no mínimo obrigatório de `24×24 px` da WCAG 2.2 AA 2.5.8).

---

## 3. Semântica, Foco, Teclado e Alvos Táteis Mobile (`AUD-P2-09`)

| Critério WCAG | Arquivo e linha | Achado |
|---|---|---|
| **1.3.1 / 2.4.6** (Landmarks e Títulos) | `painel-native.html:4, 11, 150, 175`; `course-calendar.component.html:56, 100`; `course-header.html:68-71, 112-115, 194-197`; `marketplace-ifrn.html:61` | `painel-native.html` não possui `<h1>` nem `<main>`; `course-calendar.component.html` não possui `<h1>`; cabeçalhos das gavetas do curso usam `<span>` em vez de `<h2>`; `marketplace-ifrn.html:61` coloca `aria-label` em `<div class="brand">` sem `role` (ignorado por tecnologias assistivas). |
| **2.4.3 / 2.1.1** (Foco e Teclado) | `course-header.html:14-15, 223-339`; `painel-native.html:52-69, 303-338`; `course-breadcrumb-bar.ts:233, 248`; `course-calendar.component.html:153` | Alternar subviews na gaveta de Perfil do curso (`main` → `preferences` → `language`) destrói o botão acionador via `@if/@else` sem mover foco (foco cai para `<body>`); `radiogroup` de idioma não implementa setas `ArrowUp`/`ArrowDown` nem roving `tabindex`; botão `openCourseMenu()` omite `aria-expanded`; abas do Painel omitem `aria-controls`/`role="tabpanel"` e teclas `Home`/`End`; ciclar Zoom e Modo de cor não anuncia alteração via `aria-live`; `course-breadcrumb-bar.ts` chama `.blur()` ao clicar; modal aninhado (`#detailModal`) no Calendário pode prejudicar retorno de foco no iOS WKWebView. |
| **2.5.8 / Mobile Touch Targets** (`< 44×44 px`) | `course-breadcrumb-bar.scss:46-50` (`30×30`), `course-menu.scss:266-267` (`32×32`), `course-header.scss:282-283` (`34×34`), `painel-native.scss:1143` (`33px`), `moodle-course.scss:2165` (`36×36`), `moodle-course.scss:833` (`38px`), `painel-native.scss:97,266,527` (`40×40`) | Diversos controles interativos em telas móveis ficam entre `30 px` e `40 px`, abaixo da diretriz mobile de `44×44 px` (Apple HIG / Material `48 dp`). |
| **3.1.1** (Idioma da página) | `src/index.html:2` | `<html lang="en">` em páginas em português (`AUD-P1-16`). |

---

## 4. Roteiro Obrigatório de Validação Física (TalkBack & VoiceOver)

Após corrigir `AUD-P0-06`, `AUD-P1-15`, `AUD-P1-16` e `AUD-P2-09`, executar validação manual em aparelho físico com **TalkBack (Android)** e **VoiceOver (iOS)** cobrindo:
1. Marketplace (pronúncia em português com `<html lang="pt-BR">`, botão "Entrar no AVA").
2. Painel AVA (navegação por marcos `<main>`/`<h1>`, abas, filtros, abertura/fechamento das 3 gavetas e retorno exato do foco).
3. Dentro de curso (alternância de subviews do Perfil, anúncio `aria-live` de Zoom/Modo de cor, Alto Contraste nas gavetas, breadcrumb e modais do Calendário).
4. Zoom de pinça + texto ampliado do sistema a 200% sem sobreposição ou corte de controles.
