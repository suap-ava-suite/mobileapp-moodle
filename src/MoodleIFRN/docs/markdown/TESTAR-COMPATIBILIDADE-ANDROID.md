# Testar a compatibilidade Android do Moodle IFRN Mobile

Use **a mesma APK em todos os alvos** da rodada. Os exemplos usam Bash e o `adb` do Android SDK. Se precisar preparar as ferramentas ou gerar a APK, comece pelo [guia do seu sistema](Como_rodar_Moodle_IFRN_Mobile.md).

## 1. Escolher as versões

A referência da `release/2.0.1` em `b89fc22e0` declara `minSdkVersion 24`, `targetSdkVersion 36` e Cordova Android `15.1.0`. A API 24 (Android 7.0) é o mínimo para instalar. A API 36 (Android 16) é o alvo declarado no manifesto. A faixa de testes abaixo segue a plataforma Cordova e precisa ser verificada com a APK de cada rodada. Em Android 7–9, confira especialmente a versão efetiva da WebView, que pode variar mesmo entre aparelhos da mesma API. [Matriz oficial do Cordova](https://cordova.apache.org/docs/en/latest/guide/platforms/android/#android-api-level-support)

| Android | API | Ordem e foco do teste |
|---|---:|---|
| 11 | 30 | Primeiro. Use como referência, de preferência com um aparelho físico como o Moto G20. |
| 7.0 e 7.1 | 24 e 25 | Teste a API 24 cedo para verificar o mínimo. Repita na API 25 quando houver imagem ou aparelho. Confira splash, WebView e SUAP. |
| 16 | 36 | Teste cedo por ser o alvo da release. Confira teclado, barras do sistema, rotação e gesto Voltar. |
| 15 | 35 | Repita as verificações de interface. Faça uma rodada em ambiente de páginas de memória de **16 KB**. |
| 8.0, 8.1 e 9 | 26, 27 e 28 | Complete a cobertura dos sistemas mais antigos. Anote o provedor WebView e verifique login e abertura de cursos. |
| 10, 12, 12L, 13 e 14 | 29, 31, 32, 33 e 34 | Complete a matriz. Verifique também permissões e notificações quando o ambiente oferecer esses recursos. |

No Android Studio, vá a **Tools → Device Manager → Create Virtual Device** e crie um AVD por API. Escolha uma imagem cuja ABI seja compatível com o computador e com a APK. Imagens **Google Play**, quando disponíveis, ajudam a manter o provedor WebView atualizado pelos canais oficiais. Se não houver imagem adequada, use um aparelho físico ou marque a combinação como **não testada**. [Criar e gerenciar emuladores](https://developer.android.com/studio/run/managing-avds)

Para o cenário de 16 KB, use uma imagem indicada para esse tamanho ou um aparelho com suporte ao modo. O comando `getconf PAGE_SIZE` do passo 3 precisa retornar `16384`. A checagem de alinhamento da APK complementa o teste de execução. [Guia Android de páginas de 16 KB](https://developer.android.com/guide/practices/page-sizes)

## 2. Registrar a APK uma vez

Na máquina que compilou a APK, anote o SHA da revisão e guarde o diff local incluído na compilação, se houver. Para APK recebida de outra pessoa, peça essas informações a quem compilou.

```bash
APK='/caminho/para/app-debug.apk'
TOOLS="$ANDROID_HOME/build-tools/36.0.0"

sha256sum "$APK"  # No macOS, use shasum -a 256 "$APK".
"$TOOLS/aapt" dump badging "$APK" |
    sed -n '/^package:/p; /^sdkVersion:/p; /^targetSdkVersion:/p; /^native-code:/p'
"$TOOLS/apksigner" verify --print-certs "$APK"

# Para a rodada de 16 KB:
"$TOOLS/zipalign" -c -P 16 -v 4 "$APK"
```

Confira o pacote `com.moodle.moodlemobile` e o SDK mínimo da APK entregue. Use os valores extraídos da APK na ficha de teste.

## 3. Identificar o alvo, instalar e abrir

Inicie o AVD no **Device Manager** ou conecte o celular por USB e aceite a depuração. Troque o serial de exemplo pelo alvo autorizado mostrado como `device`. Execute em um alvo por vez.

```bash
adb devices -l
SERIAL='emulator-5554'
PKG='com.moodle.moodlemobile'

adb -s "$SERIAL" shell getprop ro.build.version.release
adb -s "$SERIAL" shell getprop ro.build.version.sdk
adb -s "$SERIAL" shell getprop ro.product.cpu.abilist
adb -s "$SERIAL" shell getconf PAGE_SIZE
adb -s "$SERIAL" shell dumpsys webviewupdate
adb -s "$SERIAL" shell pm path "$PKG"
```

Para uma primeira instalação, prefira um AVD dedicado. Para atualizar um alvo que já tem o app, confirme que o certificado da instalação corresponde ao da APK e que o `versionCode` da candidata é igual ou maior. O [guia técnico](GUIA-MOODLE-IFRN-ANDROID-IOS.md) detalha essa comparação. Se houver incompatibilidade, registre o bloqueio e preserve a instalação e seus dados.

```bash
# Rode somente no alvo autorizado.
adb -s "$SERIAL" install -r "$APK" &&
    adb -s "$SERIAL" shell am start -W -n "$PKG/.MainActivity"
```

## 4. Repetir o roteiro em cada API

1. **Abertura:** confirme que a tela inicial dá lugar ao Marketplace ou ao Painel, conforme a sessão. Registre travamentos no splash, telas em branco ou erros visíveis.
2. **SUAP:** em um alvo novo, entre manualmente com uma conta de teste autorizada e confira o retorno ao app. Em um aparelho já autenticado, confira se a atualização preservou a sessão.
3. **Painel:** verifique disciplinas, abas, filtros, atualização dos nomes de docentes e nome do perfil. Se houver teclado físico, teste Tab e as setas nas abas. Se houver TalkBack, confira a leitura dos controles e do título do curso.
4. **Cursos:** abra uma disciplina, confirme que é a selecionada e volte ao Painel. Repita nos AVAs Acadêmico e Presencial quando a conta tiver acesso. Durante uma conexão pendente, volte ao Painel e abra outro curso. Confira se o curso anterior fica fechado e se o carregamento do novo curso conclui.
5. **Interface:** confira teclado, rotação, áreas do sistema e o botão ou gesto Voltar. Na rodada de 16 KB, repita a abertura do app e o fluxo de curso nesse ambiente.

## 5. Registrar o resultado

Use uma linha por combinação de Android, ABI e WebView. Classifique cada cenário como **passou**, **falhou**, **bloqueado** ou **não testado**. Uma instalação bem-sucedida cobre apenas a instalação. Registre as etapas que realmente executou.

| APK (SHA-256) | Android / API | Alvo / ABI | WebView / página de memória | Cenário | Resultado e evidência |
|---|---|---|---|---|---|
| Preencher | 11 / 30 | Moto G20 / preencher | Preencher | Abertura, Painel e retorno de curso | Preencher |
| Preencher | 7.0 / 24 | AVD / preencher | Preencher | Instalação, splash e SUAP | Preencher |
| Preencher | 15 / 35 | AVD / preencher | Preencher / 16 KB | Abertura e curso | Preencher |

Registre passos, resultado esperado e mensagem observada em caso de falha. Remova nomes, matrículas, tokens e URLs de autenticação de logs ou capturas antes de compartilhar.

Para consultar o histórico de testes e os limites já encontrados, veja [Compatibilidade Android](../compatibilidade-android.html).
