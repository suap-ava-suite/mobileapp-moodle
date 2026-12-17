# Testes e Validação — Moodle IFRN Mobile

Atualizado em **15/12/2026** na branch `release/2.0.1`.

> **Regra:** testes automatizados não substituem validação manual autenticada em celular físico Android/iOS. Nunca desabilite ou enfraqueça testes/fixtures para obter aprovação.

## 1. Checagens rápidas de compilação e estilo

```bash
# TypeScript e templates Angular (sem gerar arquivos)
npx tsc -p tsconfig.app.json --noEmit
npx ngc -p tsconfig.app.json --noEmit

# Compilação SCSS dos estilos IFRN
npx sass --no-source-map src/MoodleIFRN/moodle-course/moodle-course.scss >/dev/null
npx sass --no-source-map src/MoodleIFRN/moodle-course/course-grades-report.scss >/dev/null
npx sass --no-source-map src/MoodleIFRN/marketplace-ifrn/marketplace-ifrn.scss >/dev/null

# ESLint em arquivos específicos modificados
NODE_OPTIONS=--max-old-space-size=8192 npx eslint <caminho-do-arquivo>

# Verificação de espaço em branco e conflitos no diff
git diff --check
```

## 2. Suíte de regressão Node do CI (`.github/workflows/testing.yml`)

```bash
node --test \
  src/MoodleIFRN/tests/academic-calendar.test.cjs \
  src/MoodleIFRN/tests/calendar-reminder-dedup.test.cjs \
  src/MoodleIFRN/tests/course-banner-controls.test.cjs \
  src/MoodleIFRN/tests/course-breadcrumb.test.cjs \
  src/MoodleIFRN/tests/course-grades-report.test.cjs \
  src/MoodleIFRN/tests/course-header.test.cjs \
  src/MoodleIFRN/tests/marketplace-angular-signals.test.cjs \
  src/MoodleIFRN/tests/navigator-stored-params.test.cjs \
  src/MoodleIFRN/tests/painel-angular-native.test.cjs \
  src/MoodleIFRN/tests/painel-course-mapping.test.mjs \
  src/MoodleIFRN/tests/painel-courses.test.mjs \
  src/MoodleIFRN/tests/painel-filters.test.cjs \
  src/MoodleIFRN/tests/painel-usability-perf.test.cjs \
  src/MoodleIFRN/tests/stale-course-alert-guard.test.cjs
```

### Suítes complementares importantes

```bash
# Preferências de notificação, idioma, inventário e regressão iOS SUAP
node --test \
  src/MoodleIFRN/tests/notification-settings-patch.test.cjs \
  src/MoodleIFRN/tests/course-language-prewarm.test.cjs \
  src/MoodleIFRN/tests/ifrn-language-catalog.test.cjs \
  src/MoodleIFRN/tests/ios-suap-loaderror-regression.test.cjs \
  src/MoodleIFRN/tests/inventory-audit.test.cjs

# Conferência do dicionário pt-br (sem gerar artefatos)
node src/MoodleIFRN/build-native.mjs --platform=android --check
node src/MoodleIFRN/build-native.mjs --platform=ios --check
```

## 3. Validação manual em dispositivo / simulador

- **Android:** siga [TESTAR-COMPATIBILIDADE-ANDROID.md](TESTAR-COMPATIBILIDADE-ANDROID.md) e [GUIA-MOODLE-IFRN-ANDROID-IOS.md](GUIA-MOODLE-IFRN-ANDROID-IOS.md). Preserve sempre a sessão instalada; só use `adb install -r` ou limpeza de dados com autorização explícita.
- **iOS (macOS + Xcode):**
  ```bash
  node src/MoodleIFRN/build-native.mjs --platform=ios
  npx cordova prepare ios
  npx cordova build ios --emulator
  npx cordova emulate ios --target="iPhone-16e"
  ```
