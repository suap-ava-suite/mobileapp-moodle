# Moodle IFRN Mobile no Windows — Android

## 1. Preparar as ferramentas

Instale [Git for Windows](https://gitforwindows.org/) com Git Bash, [NVM for Windows](https://github.com/coreybutler/nvm-windows), JDK 17, [Gradle 8.14.2](https://gradle.org/releases/) e [Android Studio](https://developer.android.com/studio). No SDK Manager, instale **SDK Platform 36**, **Build Tools 36.0.0**, **Platform Tools**, **Command-line Tools (latest)** e **Android Emulator**. Use PowerShell nos passos abaixo.

```powershell
nvm install 22.17.0
nvm use 22.17.0
node --version
npm.cmd --version

# Ajuste os caminhos do JDK, SDK e Gradle conforme a instalação.
$env:JAVA_HOME = 'C:\Dev\jdk-17'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\cmdline-tools\latest\bin;C:\Dev\gradle-8.14.2\bin;$env:ProgramFiles\Git\bin;$env:Path"

git --version
bash --version
java -version
gradle --version
adb version
```

## 2. Baixar e preparar o projeto

Se já tiver um clone, entre na pasta existente e confirme que está em `release/2.0.1` antes de continuar.

```powershell
git clone --branch release/2.0.1 --single-branch https://github.com/suap-ava-suite/mobileapp-moodle.git
Set-Location mobileapp-moodle
git status -sb
git rev-parse HEAD

npm.cmd ci --include=dev
New-Item -ItemType Directory -Force www | Out-Null
npx.cmd --no-install cordova platform ls
# Execute a próxima linha apenas se Android estiver ausente.
npx.cmd --no-install cordova platform add android@15.1.0 --nosave
npx.cmd --no-install cordova requirements android
```

## 3. Gerar uma APK nova

Confirme que o Cordova mostra Android 15.1.0. Continue para a instalação somente após o build terminar com sucesso.

```powershell
$env:NODE_OPTIONS = '--max-old-space-size=8192'
npm.cmd run prod --prefix cordova-plugin-moodleapp
npx.cmd --no-install cross-env NODE_ENV=production ionic cordova build android --prod --debug

$apk = 'platforms\android\app\build\outputs\apk\debug\app-debug.apk'
Get-Item $apk
Get-FileHash -Algorithm SHA256 $apk
& "$env:ANDROID_HOME\build-tools\36.0.0\aapt.exe" dump badging $apk | Select-Object -First 1
& "$env:ANDROID_HOME\build-tools\36.0.0\apksigner.bat" verify --print-certs $apk
```

## 4. Rodar no Android Studio ou no emulador

No Android Studio, abra `platforms\android`, selecione **JDK 17** como Gradle JDK e aguarde a sincronização. No **Device Manager**, crie e inicie um emulador. Selecione o emulador e use **Run ▶** pelo Studio, ou instale a APK do passo 3 pelo PowerShell. [Criar um emulador Android](https://developer.android.com/studio/run/managing-avds).

```powershell
adb devices -l
# Troque emulator-5554 pelo serial mostrado para o seu emulador.
adb -s emulator-5554 install -r $apk
adb -s emulator-5554 shell am start -n com.moodle.moodlemobile/.MainActivity
```

## 5. Rodar no celular Android via USB

Desbloqueie o celular, ative a **Depuração USB** e aceite a autorização. Se o Windows não detectar o aparelho, confira o driver USB do fabricante. Com mais de um celular conectado, troque `-d` por `-s SERIAL`. [Conectar um Android físico](https://developer.android.com/studio/run/device).

```powershell
adb devices -l
# Continue quando o celular aparecer como device.
adb -d install -r $apk
# Abra somente depois do Success.
adb -d shell am start -n com.moodle.moodlemobile/.MainActivity
```

Se o Android rejeitar a atualização por assinatura ou versão, pare e use uma APK compatível para preservar os dados. No app, confira a abertura, faça login manualmente e teste o Painel, um curso e o retorno.

[Outros sistemas](Como_rodar_Moodle_IFRN_Mobile.md) · [Guia técnico Android e iOS](GUIA-MOODLE-IFRN-ANDROID-IOS.md)
