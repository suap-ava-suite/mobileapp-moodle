# 07 — Auditoria de Compatibilidade Android, iOS e Distribuição em Lojas

**Referência ISO/IEC 25010:** Compatibilidade (Coexistência e Interoperabilidade) e Portabilidade (Adaptabilidade e Instalabilidade)  
**Base verificada:** `release/2.0.1` (`c39deb2c5`) · `cordova-android 15.1.0` · `cordova-ios 7.1.1`  
**Aviso obrigatório de escopo:** Não é declarada compatibilidade com dispositivos ou versões de SO não testados fisicamente. A validação em **iPhone físico** permanece pendente, assim como Android 7–9 (WebView legado), Android 16 com páginas de memória de 16 KB, tablets e orientações horizontais.

---

## 1. Bloqueadores de Distribuição nas Lojas (Google Play & App Store)

### `AUD-P0-01` — Identidade do Moodle HQ e credenciais Firebase placeholder
- **Severidade:** P0 — Crítico
- **Arquivo e linha:**
  - `config.xml:2-5` (`id="com.moodle.moodlemobile"`, `<name>Moodle</name>`, `<description>Moodle official app</description>`, `<author email="mobile@moodle.com">Moodle Mobile team</author>`)
  - `moodle.config.json:2-5, 89, 101, 108-111` (`app_id: "com.moodle.moodlemobile"`, `appname: "Moodle Mobile"`, `customurlscheme: "moodlemobile"`, `privacypolicy: "https://moodle.net/moodle-app-privacy/"`, `appstores.android: "com.moodle.moodlemobile"`, `appstores.ios: "id633359593"`)
  - `package.json:2-7, 221` (`URL_SCHEME: "moodlemobile"`)
  - `google-services.json:2-28` (`project_id: ""`, `api_key: ""`, `mobilesdk_app_id: "1:111111111111:android:1111111111111111"`)
  - `GoogleService-Info.plist:9-38` (`API_KEY: ""`, `GCM_SENDER_ID: ""`, `GOOGLE_APP_ID: ""`, `IS_GCM_ENABLED: false`, `BUNDLE_ID: "com.moodle.moodlemobile"`)
- **Causa raiz:** Metadados de publicação e arquivos Firebase do upstream Moodle Mobile ainda não foram substituídos pela identidade institucional do IFRN.
- **Impacto:**
  1. **Rejeição automática na Google Play e App Store** (`com.moodle.moodlemobile` pertence à Moodle Pty Ltd.).
  2. **Colisão de instalação e deep link** em celulares que já possuem o app Moodle oficial instalado (o esquema `moodlemobile://` pode abrir o app errado durante o callback OAuth).
  3. **Notificações push nativas inoperantes** em Android (FCM) e iOS (APNs/FCM).
  4. **Violação de política de privacidade das lojas** (aponta para `moodle.net/moodle-app-privacy/` em vez da política LGPD do IFRN).
- **Correção recomendada:** Definir identificador institucional próprio (ex.: `br.edu.ifrn.moodle` / `br.edu.ifrn.ava`), nome de exibição institucional, política de privacidade do IFRN, esquema/App Links/Universal Links institucionais e configurar projetos Firebase reais de Android/iOS (sob autorização explícita de release).

---

## 2. Divergências Críticas Android WebView vs. iOS WKWebView

### `AUD-P1-04` — `AbortSignal.timeout(2500)` quebra iOS 16.0–16.3 e Android WebView < 103
- **Severidade:** P1 — Alto
- **Arquivo e linha:** `src/MoodleIFRN/services_mobile/painel-courses.ts:65`; `config.xml:48` (`deployment-target="16.0"`)
- **Evidência:** `config.xml:48` declara suporte a partir do **iOS 16.0**, mas `AbortSignal.timeout()` só existe a partir do Safari/WKWebView **16.4** (e Chromium **103**). No script injetado pelo `InAppBrowser`, a chamada lança `TypeError` síncrono e trava o login legado até o timeout de 120 s.
- **Correção recomendada:** Substituir por `new AbortController()` + `setTimeout()` com `clearTimeout()` em `finally` (padrão já adotado na linha 28 do mesmo arquivo).

### `AUD-P1-13` — Assimetrias nativas Android vs. iOS e CSS `:has()` vs. `minSdkVersion 24`
- **Severidade:** P1 — Alto
- **Evidência detalhada:**
  1. **Patches de `InAppBrowser` exclusivos para Android:**
     - `scripts/cordova-hooks/ifrn-course-sso.js:15-28` implementa `omitappuseragent` apenas em `InAppBrowser.java` (Android). `moodle-site.service.ts:2962-2969` envia `{ omitappuseragent: 'yes', usewkwebview: 'yes' }` nas duas plataformas, mas no iOS (`CDVWKInAppBrowser.m`) o `AppendUserAgent` continua sendo enviado.
     - `src/MoodleIFRN/scripts/patch-inappbrowser-layout.cjs:260-297` implementa `ifrnlayoutfullscreen` e aquecimento oculto via `postVisualStateCallback` apenas no Android — e usa flags `View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_STABLE` (L120–122, depreciadas desde Android API 30) sob `targetSdkVersion="36"`.
     - *(Ponto positivo: `inappbrowser-load-error.ts:129-164` foi adicionado em `c39deb2c5` tratando corretamente `-999` e `102` do WKWebView no iOS sem suprimir erros reais nem afetar o Android.)*
  2. **Plugin iOS `IfrnSafariBrowser.m` incompleto (`src/MoodleIFRN/plugins/cordova-plugin-ifrn-customtabs/src/ios/IfrnSafariBrowser.m:29-80`):**
     - Só limpa `self.browser` e `self.openCallbackId` em `safariViewControllerDidFinish:` (quando o usuário toca manualmente em "Done").
     - Não possui ação `close()` nem override de `onReset` (presente no Android em `IfrnCustomTabs.java:156-158`). Se o fluxo Gov.br retornar ao app por URL scheme sem "Done", `self.browser != nil` bloqueia novas tentativas com `"Já existe uma janela de autenticação aberta."`.
  3. **P0.4 inativo no iOS (`AUD-P2-01`):** `ifrn-session-isolation.ts:91-93` retorna `false` fora do Android, deixando o iOS sem isolamento durável de sessão nem verificação estrita de origem HTTPS no callback SSO.
  4. **Incompatibilidade de motor WebView no Android 7–9 (`minSdkVersion 24`):**
     - `config.xml:43` declara `android-minSdkVersion="24"` (Android 7.0), enquanto Angular 20 e `moodle-course.scss` (20+ regras usando CSS **`:has()`** nas linhas 106, 110, 118, 124, 256, 328, 356, 396, 634, 737, 1422, 1436, 2008–2009, 2140–2158, 2264–2268 e `painel-native.scss:843`) exigem Chromium WebView ≥ 105 (Safari ≥ 15.4). Além disso, o próprio `ng build` emitiu aviso de browserslist fora do suporte do Angular 20 (`chrome 93..106`). Em Android 7–9 com WebView não atualizado, toolbars duplicadas, ocultação de botões e layout de prova quebram silenciosamente.
     - Nota de documentação: `compatibilidade-android.html:28,45,51` confirma pendência de teste em API 24, kernels 16 KB, Gov.br/MFA, push e gesto preditivo.

---

## 3. Áreas Seguras, Teclado Virtual, Resoluções e Orientações (`AUD-P2-08`)

| Aspecto | Arquivos e linhas | Problema identificado |
|---|---|---|
| **Teclado virtual (Android vs iOS)** | `config.xml:38`, `src/index.html:11-12`, `initialize-edge-to-edge.ts:55-59` | `KeyboardResizeMode="none"` entra em conflito com `interactive-widget=resizes-content` (ignorado pelo WKWebView no iOS, aplicado em WebViews Android mais recentes). Nenhum SCSS IFRN (`painel-native.scss`, `course-calendar.component.scss`, `moodle-course.scss`) consome `--keyboard-height` para manter campos visíveis acima do IME. |
| **Safe-area vertical (`env()` sem `--ion-safe-area-*`)** | `ifrn-course-loading.component.scss:20,91,121`, `painel.scss:64`, `painel-native.scss:228`, `course-header.scss:304`, `course-menu.scss:290,438`, `moodle-open-course.scss:38,106` | Sob `AndroidEdgeToEdge="true"` (`config.xml:60`), `initialize-edge-to-edge.ts` popula `--ion-safe-area-*`, enquanto `env(safe-area-inset-*)` pode zerar. O botão Cancelar em `ifrn-course-loading.component.scss:91` usa apenas `env(safe-area-inset-bottom)` e pode colidir com a barra de navegação Android; a L121 perde o inset superior em `<= 767.98px`. |
| **Safe-area horizontal (landscape com notch/Dynamic Island)** | `marketplace-ifrn.scss:8-9,41-45,142-146,331-335`, `painel-native.scss:246-247,501-502`, `course-header.scss:406-407,571`, `navigation-shell.scss:9-15` | Não há aplicação de `--ion-safe-area-left` / `--ion-safe-area-right` no Marketplace, gavetas do Painel/Curso ou abas `.placement-side` (tablet/landscape). |
| **Telas pequenas (`320px`) e Tablets/iPad** | `painel-native.scss:242-243, 497-498, 898-910, 1216-1223`; `moodle-course.scss:1478-1486`; `config.xml:26` | Apesar de `target-device="universal"`, os cards do Painel travam em `max-width: 358px/359px` (coluna estreita única em iPad/tablets). Em `320px` ou tela dividida Android, as gavetas `min(calc(100vw - 110px), 360px)` encolhem para **210 px** (164 px úteis), espremendo rótulos de 18–21 px. |
| **Gesto Voltar preditivo Android 14–16** | `config.xml:83` | `android:enableOnBackInvokedCallback="false"` desabilita o gesto preditivo nativo do Android 14–16. |
| **Zoom CSS divergente** | `painel-native.html:44` | `[style.zoom]="fontScale() / 100"` tem comportamento divergente de scroll/hit-test em WKWebView iOS 16 comparado ao Chromium Android. |

---

## 4. Higiene de Plugins e Metadados Nativos (`AUD-P3-04`)

- `IfrnCustomTabs.java:88` utiliza `CustomTabsIntent.Builder.setToolbarColor(...)` (depreciado em `androidx.browser:browser:1.2.0`; substituir por `setDefaultColorSchemeParams`).
- `config.xml:157, 277, 279, 381, 383, 388, 453, 484` contém espaço à direita em `public.content ` e caracteres invisíveis (`\u200b`) em UTIs do iOS (herdados do upstream).
- `config.xml:138-140` mantém `NSCrossWebsiteTrackingUsageDescription` em inglês enquanto câmera/fotos/microfone/Face ID estão em português (`AUD-P1-16`).

---

## 5. Matriz de Validação Efetiva por Plataforma (Sem Declaração Indevida)

| Alvo | Estado comprovado | Pendências obrigatórias antes da publicação |
|---|---|---|
| **Android físico** | Compilado e executado em rodadas anteriores (ex.: Moto G20 Android 11 em 01/12/2026; AVD API 30). **Não executado nesta sessão de 11/12/2026.** | Validar APK com `c39deb2c5` + correções P0/P1 em Android 11 e Android 14–16 (16 KB page size), WebView atualizado vs. antigo, teclado virtual, landscape e push real. |
| **Simulador iOS (iPhone 16e · iOS 26.3.1)** | Compilado, executado e autenticação SUAP validada em sessão anterior do usuário. | Revalidar após correções de `IfrnSafariBrowser.m`, `AbortSignal.timeout`, P0.4 iOS e cookies do WKWebView. |
| **iPhone físico** | **Não validado (pendente).** | Obrigatório validar boot, SUAP/Gov.br, Face ID/Keychain, abertura de cursos (Acadêmico/Presencial), VoiceOver, safe-area em portrait/landscape, push APNs e logout multi-conta. |
| **iPad / Tablets Android** | **Não validado (pendente).** | Validar grade responsiva, split-screen, `.placement-side` e gavetas. |
