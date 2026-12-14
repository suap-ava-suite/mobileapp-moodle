# Homologação Funcional Docente — Fase 02 (`release/2.0.1`)

## 1. Identificação da execução

- **Repositório:** `https://github.com/suap-ava-suite/mobileapp-moodle`
- **Branch analisada:** `release/2.0.1`
- **Worktree:** `C:/Users/T-GAMER/mobileapp-moodle-release-2.0.1`
- **Commit base:** `7adcaba9a88f6cf886011956d718a6373a0a708e` (`feat(ifrn): atualiza Marketplace conforme Figma`)
- **Data da homologação:** 14/12/2026
- **Documentos complementares:**
  - [matriz-homologacao-docente.md](matriz-homologacao-docente.md)
  - [defeitos-homologacao-docente.md](defeitos-homologacao-docente.md)
  - [auditoria-funcionalidades-docentes-nativas.md](auditoria-funcionalidades-docentes-nativas.md)
  - [funcionalidades-docentes-mobile.md](funcionalidades-docentes-mobile.md)
  - [testes-funcionalidades-docentes.md](testes-funcionalidades-docentes.md)

---

## 2. Ambiente de máquina, laboratório e dispositivos

### 2.1 Estação de trabalho
- **SO:** Microsoft Windows 11 Pro (`10.0.26300`)
- **CPU / RAM / Disco:** AMD Ryzen 5 5600GT (6 cores / 12 threads), 16 GB RAM (~6,8 GB livres no início), 19,26 GB livres em `C:`
- **Ferramentas:** Node `v22.17.0`, npm (NVM), Eclipse Adoptium JDK `17.0.20`, Gradle `8.13` / Wrapper `8.14.2`, Android SDK API `35`/`36`/`37.0`, Build Tools `35.0.0`/`36.0.0`, Cordova `13.0.0`, `cordova-android 15.1.0`, ADB ativo; Docker e WSL2 não instalados.

### 2.2 Laboratório Moodle isolado reutilizado
- **Localização (fora do repositório):** `C:/Users/T-GAMER/MoodleIFRN-ProfessorLab`
- **Moodle Server:** **`5.2.6+ (Build: 20261208)`** (`version 2026042006.01`, branch `502`, sitename `IFRN Professor Lab`)
- **Banco de dados:** MariaDB `10.11.14` (`127.0.0.1:33317`, base `ifrn_lab`, `db-data-502`)
- **HTTP:** PHP `8.4.22` (`http://localhost:8084` e `http://10.0.2.2:8084` para o emulador — conectividade do emulador confirmada com `HTTP/1.0 200 OK`)
- **Credenciais de laboratório:** armazenadas localmente fora do Git em `C:/Users/T-GAMER/MoodleIFRN-ProfessorLab/contas-laboratorio.local.json` (nenhuma senha registrada em logs, docs ou repositório).
- **Contas fictícias ativas:** `prof-completo` (professor editor), `prof-editor` (vínculo misto: editor em `LAB-A`, estudante em `LAB-B`, sem vínculo em `LAB-C`), `prof-tutor` (professor sem edição), `prof-gerente`, `prof-coordenador`, `aluno-lab` (estudante).
- **Disciplinas fictícias:** `LAB-A` (id 2 — 13 seções, 38 módulos incluindo 8 tarefas, 7 fóruns, 3 arquivos, 2 pastas, 7 páginas, 4 URLs, 4 subseções, 4 questionários e 1 `qbank` oculto), `LAB-B` (id 3), `LAB-C` (id 4), `LAB-REPORT-07` (id 5).

### 2.3 Dispositivos Android
1. **Celular físico USB — Motorola Moto G20 (`ZF523NR2XV`, Android 11 / API 30, `arm64-v8a`, 17 GB livres):**
   - Diagnóstico ADB somente leitura realizado.
   - `com.moodle.moodlemobile` (`5.2.1` / `52100`, última atualização `2026-12-11 16:44:13`) está assinado com certificado SHA-256 `bd390ec254a416f28b67f6edc52e840f76450217e59a9ea6feefe351ecefad2d`, distinto da keystore debug local Windows (`a0e22064dcf5ff7eb40eba84f3c21a7324869eb59a1f34839687b32d1efdbf62`).
   - **Preservação obrigatória:** conforme `AGENTS.md` e Seção 13, a instalação e a sessão do Moto G20 foram 100% preservadas (nenhum `uninstall` ou `pm clear` foi executado).
2. **Emulador isolado — `Pixel_4_2` (`emulator-5554`, Android 16 / API 36, `4,5 GB` livres):**
   - Utilizado para instalação limpa, testes de inicialização, ciclo de vida, captura de tela real e inspeção de Logcat da nova APK.

---

## 3. Artefato APK de homologação gerado

- **Procedimento utilizado:** Método A oficial de `como-executar-android-ios.html` (`npm run prod --prefix cordova-plugin-moodleapp` + `NODE_OPTIONS=--max-old-space-size=8192 NODE_ENV=production ionic cordova build android --prod --debug`).
- **Tempo total de build (APK final com DEF-01/02/03):** **`240,4 s`** (Gradle `assembleDebug`: `1 min`).
- **Caminho principal:** `C:/Users/T-GAMER/mobileapp-moodle-release-2.0.1/platforms/android/app/build/outputs/apk/debug/app-debug.apk`
- **Cópia de homologação (fora do Git):** `C:/Users/T-GAMER/.gemini/antigravity/brain/56f35fce-d03b-4dae-8516-031bb4b48e6a/scratch/evidencias-fase02/moodle-ifrn-release-2.0.1-homologacao-docente-debug.apk`
- **Tamanho:** `31.634.681` bytes (`30,17 MiB`)
- **SHA-256 da APK:** `0D6E1BC71CC4C037C63B08877A44778D32D651130A06AD822178492A4525852B`
- **Certificado (debug local):** SHA-256 `a0e22064dcf5ff7eb40eba84f3c21a7324869eb59a1f34839687b32d1efdbf62`
- **Identificação no manifesto (`aapt dump badging`):** `com.moodle.moodlemobile`, `versionCode=52100`, `versionName=5.2.1`, `minSdk=24`, `targetSdk=36`, Activity `com.moodle.moodlemobile.MainActivity`, ABIs `arm64-v8a`, `armeabi`, `armeabi-v7a`, `mips`, `mips64`, `x86`, `x86_64`.
- **Verificação de inclusão nos assets (`assets/www/*.js`):**
  - `unregisterDeviceOnMoodle` → `assets/www/main.500640b8cd47cff5.js`
  - `praticas` (DEF-03) → `assets/www/19527.e3b61a5ce85ffe6c.js`, `assets/www/main.500640b8cd47cff5.js`, `assets/www/mobilemoodle/mobilemoodle.js`
  - `Informações da atividade`, `Pesquisar no fórum`, `grades-participants` → `assets/www/32034.eed10625348e694d.js`
  - `Editar evento` → `assets/www/53866.670dd4fefb4365a9.js`

---

## 4. Separação dos níveis de validação (fluxo SUAP vs laboratório Moodle)

Conforme a Seção 11, nenhum bypass de autenticação SUAP ou atalho de login foi adicionado à APK institucional:

1. **Validação da APK institucional no Android (`Pixel_4_2`, Android 16):** instalação (`Performing Streamed Install: Success`), inicialização fria (PID `2491`, `TOTAL PSS 112.174 kB ≈ 109,5 MiB`), superação de Splash → Cordova → SQLite (`MoodleMobile - OK`) → Angular → Marketplace IFRN (captura real `01-pixel4-marketplace-real.png`), segundo plano → retomada (`LaunchState: HOT`, `TotalTime: 796 ms`, mesmo PID `2491`), `force-stop` → reinício frio (PID `2491` → encerrado → `3990`, `TotalTime: 11.521 ms`), abertura offline sem Wi-Fi/dados (PID `4312`, `TotalTime: 5.647 ms`), reinicialização completa do emulador com a APK final DEF-01/02/03 instalada (`POST_REBOOT_BOOT_COMPLETED=1`, PID `2002`, `04-pixel4-updated-apk-post-reboot.png`), e Logcat com **0 `FATAL EXCEPTION`**, **0 `NG0100`**, **0 `Outlet is not activated`** e **0 `Uncaught`**.
2. **Validação real contra o Moodle Server `5.2.6+` (`http://localhost:8084`):** executada via os mesmos Web Services oficiais utilizados pelo Moodle Mobile 5.2.1 (`moodle-lab-homologation.json`), incluindo os 5 salvamentos consecutivos de notas (`70`, `75`, `82.5`, `90`, `95`) via `mod_assign_submit_grading_form`, 5 ciclos de vínculo misto (`prof-editor` em `LAB-A`/`LAB-B`/`LAB-C`), negação de estudante (`nopermissions`), rejeição de nota fora do limite (`150` → `couldnotsavegrade`), anotações nos 3 escopos, mensagens, fóruns, edição de calendário e desregistro de dispositivo push (`core_user_remove_user_device` → `removed: true`).
3. **Validação do contrato `/api/v1/diarios/` (Painel AVA) e correção DEF-03 (`praticas`):** confirmado em `djangoapp-painel_ava-govbr/src/painel/v1/services.py` que `/api/v1/diarios/` consulta todos os ambientes Moodle pelo `username` sem filtro exclusivo de estudantes; `reutilizaveis` contém apenas arquivos de backup `.mbz` (`ArquivoBackup`, corretamente omitido), enquanto `praticas` contém cursos Moodle reais (`CODIGO_PRATICA_REGEX`) que estavam sendo descartados por `buildNativePainelModel()` e `api-painel.ts` — corrigido em **DEF-03** (mesclados em `groups.diarios` com deduplicação por `${site}:${id}`).
4. **Bloqueio legítimo de domínio na APK institucional (`IMP-02`):** testado no emulador `Pixel_4_2` o deep link oficial `moodlemobile://link=http://10.0.2.2:8084/course/view.php?id=2`, resultando em `"Error — This site URL cannot be opened in this app."` (`02-pixel4-deeplink-login.png`), confirmando que `moodle.config.json:90-96` + `CoreLoginHelper.isSiteUrlAllowed()` restringem legitimamente a APK aos 5 domínios HTTPS do IFRN sem bypass.
5. **Homologação institucional final (pendente):** login OAuth SUAP real com conta docente institucional em `academico.ava.ifrn.edu.br` e `presencial.ava.ifrn.edu.br` (manual) e homologação física no Moto G20 + iOS.

---

## 5. Resultados dos roteiros obrigatórios em laboratório

### 5.1 Cinco salvamentos consecutivos de notas (`mod_assign_submit_grading_form`, Tarefa id 1, `aluno-lab`)

| # | Nota enviada | Persistida (visão docente) | Persistida (visão estudante) | Feedback persistido | Tempo WS (ms) |
|---:|---:|---:|---:|:---:|---:|
| 1 | `70` | `70.0` | `70.0` | Sim | `2502,9` |
| 2 | `75` | `75.0` | `75.0` | Sim | `2426,6` |
| 3 | `82.5` | `82.5` | `82.5` | Sim | `2373,8` |
| 4 | `90` | `90.0` | `90.0` | Sim | `2357,6` |
| 5 | `95` | `95.0` | `95.0` | Sim | `2373,3` |

- **Casos de borda verificados no servidor:** nota `0` (`0.0`), nota máxima `100` (`100.0`), feedback vazio (`88.5`), professor sem edição `prof-tutor` (`91.5`), **estudante bloqueado** (`nopermissions`) e **nota fora do limite `150` rejeitada** (`warningcode: couldnotsavegrade`, `"Form validation failed."`, nota mantida em `91.5`). Nota final consolidada em `95` confirmada também em `gradereport_user_get_grade_items` (`graderaw: 95`).

### 5.2 Cinco ciclos de vínculos mistos (`prof-editor`)
- `LAB-A` (professor editor): `canviewallgrades: true` nos 5 ciclos.
- `LAB-B` (estudante): `canviewallgrades: false` e `core_notes_get_course_notes` bloqueado (`nopermissions`) nos 5 ciclos.
- `LAB-C` (sem vínculo): acesso bloqueado (`requireloginerror`) nos 5 ciclos.

### 5.3 Notificações após logout (F17)
- Identificado e corrigido **DEF-01** em `src/MoodleIFRN/services_mobile/moodle-site.service.ts`: `performLogoutActiveAccount()` agora desregistra o dispositivo (`CorePushNotifications.unregisterDeviceOnMoodle(site)` → WS `core_user_remove_user_device`) e limpa os contadores (`cleanSiteCounters`) antes de `CoreSites.logout({ forceLogout: true, removeAccount: false })`, com timeout seguro de 2.500 ms.
- Validado por teste comportamental (`teacher-native-features.test.cjs` #10) e confirmado no Moodle 5.2.6+ (`core_user_add_user_device` → `true`, `core_user_remove_user_device` → `removed: true`). Push real FCM/APNs permanece pendente de infraestrutura Airnotifier + aparelho físico.

---

## 6. Regressão automatizada final (Fase 02)

- **Suíte Node completa (85 arquivos):** **`723` testes — `706` aprovados, `17` falhas pré-existentes (`0` novas regressões)** (linha de base `7adcaba9a`: `712` / `695` / `17`; ganho líquido: **`+11` testes comportamentais docentes/logout/Painel, `11/11` aprovados**).
- **`tsc -p tsconfig.app.json --noEmit`:** `0` erros.
- **`ngc -p tsconfig.app.json --noEmit`:** `0` erros.
- **ESLint nos 12 arquivos de código/template modificados:** `0` novos diagnósticos nas linhas adicionadas/alteradas (`painel-native-model.ts` com 0 erros e 0 avisos).
- **Build Web + Android Debug APK (`ionic cordova build android --prod --debug`):** aprovado (`BUILD SUCCESSFUL`).
- **`git diff --check`:** `0` problemas nos arquivos modificados pela tarefa.
