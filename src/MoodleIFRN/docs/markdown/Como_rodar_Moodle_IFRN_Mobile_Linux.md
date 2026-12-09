# Moodle IFRN Mobile no Linux (Ubuntu) — Android

## 1. Preparar as ferramentas

```bash
sudo apt update
sudo apt install git curl ca-certificates openjdk-17-jdk
```

Instale o [NVM](https://github.com/nvm-sh/nvm#installing-and-updating), o [Android Studio](https://developer.android.com/studio) e o [Gradle 8.14.2](https://gradle.org/releases/) em `~/opt/gradle-8.14.2`. No SDK Manager, instale **SDK Platform 36**, **Build Tools 36.0.0**, **Platform Tools**, **Command-line Tools (latest)** e **Android Emulator**. Abra um novo Bash depois de instalar o NVM.

```bash
nvm install 22.17.0
nvm use 22.17.0
node --version
npm --version

# Ajuste o caminho do JDK se seu Ubuntu não for amd64.
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
export ANDROID_HOME="$HOME/Android/Sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$HOME/opt/gradle-8.14.2/bin:$PATH"

java -version
gradle --version
adb version
```

## 2. Baixar e preparar o projeto

Se já tiver um clone, entre na pasta existente e confirme que está em `release/2.0.1` antes de continuar.

```bash
git clone --branch release/2.0.1 --single-branch https://github.com/suap-ava-suite/mobileapp-moodle.git
cd mobileapp-moodle
git status -sb
git rev-parse HEAD

npm ci --include=dev
mkdir -p www
npx --no-install cordova platform ls
# Execute a próxima linha apenas se Android estiver ausente.
npx --no-install cordova platform add android@15.1.0 --nosave
npx --no-install cordova requirements android
```

## 3. Gerar uma APK nova

Confirme que o Cordova mostra Android 15.1.0. Continue para a instalação somente após o build terminar com sucesso.

```bash
export NODE_OPTIONS=--max-old-space-size=8192
npm run prod --prefix cordova-plugin-moodleapp
npx --no-install cross-env NODE_ENV=production ionic cordova build android --prod --debug

APK=platforms/android/app/build/outputs/apk/debug/app-debug.apk
ls -lh "$APK"
sha256sum "$APK"
"$ANDROID_HOME/build-tools/36.0.0/aapt" dump badging "$APK" | head -n 1
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --print-certs "$APK"
```

## 4. Rodar no Android Studio ou no emulador

No Android Studio, abra `platforms/android`, selecione **JDK 17** como Gradle JDK e aguarde a sincronização. No **Device Manager**, crie e inicie um emulador. Selecione o emulador e use **Run ▶** para rodar pelo Studio, ou instale a APK do passo 3 pelo terminal. [Criar um emulador Android](https://developer.android.com/studio/run/managing-avds).

```bash
adb devices -l
# Troque emulator-5554 pelo serial mostrado para o seu emulador.
adb -s emulator-5554 install -r "$APK"
adb -s emulator-5554 shell am start -n com.moodle.moodlemobile/.MainActivity
```

Para recompilar e instalar em um ou mais emuladores já iniciados, há um script do projeto que pede confirmação antes de instalar.

```bash
bash src/MoodleIFRN/scripts/run-android-studio-emulator.sh
# Para todos os emuladores abertos: repita o comando com --all.
```

## 5. Rodar no celular Android via USB

Desbloqueie o celular, ative a **Depuração USB** e aceite a autorização. Com um único Android físico conectado, use `adb -d`. Se houver mais de um, use `adb -s SERIAL`. [Conectar um Android físico](https://developer.android.com/studio/run/device).

```bash
adb devices -l
# Continue quando o celular aparecer como device.
adb -d install -r "$APK"
# Abra somente depois do Success.
adb -d shell am start -n com.moodle.moodlemobile/.MainActivity
```

Se o Android rejeitar a atualização por assinatura ou versão, pare e use uma APK compatível para preservar os dados. No app, confira a abertura, faça login manualmente e teste o Painel, um curso e o retorno.

[Outros sistemas](Como_rodar_Moodle_IFRN_Mobile.md) · [Guia técnico Android e iOS](GUIA-MOODLE-IFRN-ANDROID-IOS.md)
