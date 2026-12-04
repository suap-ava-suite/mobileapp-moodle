# Como rodar o Moodle IFRN Mobile

[Guia completo Android e iOS](GUIA-MOODLE-IFRN-ANDROID-IOS.md) · [índice](../README.md).

## Baixar o projeto

```bash
# Pule o clone se já tiver o repositório.
git clone --branch release/2.0.1 --single-branch https://github.com/suap-ava-suite/mobileapp-moodle.git
cd mobileapp-moodle
git status -sb
```

## Android no Windows

```powershell
# PowerShell. Pré-requisitos: NVM, Git Bash, JDK 17, Gradle 8.14.2 e Android SDK 36 com Build Tools 36.0.0 e Platform Tools.
nvm install 22.17.0
nvm use 22.17.0

# Ajuste os caminhos para sua máquina.
$env:JAVA_HOME = 'C:\Dev\jdk-17'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;C:\Dev\gradle-8.14.2\bin;$env:Path"

# Rode na raiz do repositório.
npm.cmd ci --include=dev
New-Item -ItemType Directory -Force www | Out-Null
npx.cmd --no-install cordova platform ls

# Rode o próximo comando só se Android não aparecer na lista.
npx.cmd --no-install cordova platform add android@15.1.0 --nosave

# Celular via USB com depuração autorizada.
adb devices -l
npm.cmd run prod:android -- --device
```

```powershell
# Alternativa ao comando --device: abra um emulador no Android Studio.
npm.cmd run prod:android -- --emulator
```

### Gerar apenas o APK

```powershell
# Build web e nativo, sem instalar.
npm.cmd run prod --prefix cordova-plugin-moodleapp
npx.cmd --no-install cross-env NODE_ENV=production ionic cordova build android --prod --debug

# Opcional: instalar a APK pronta no único celular USB.
adb -d install -r "platforms/android/app/build/outputs/apk/debug/app-debug.apk"
```

### Preparação web seguida de Cordova e Gradle

```powershell
# Alternativa para quem já preparou a plataforma Android.
npm.cmd run prod --prefix cordova-plugin-moodleapp
node src/MoodleIFRN/scripts/build-android-web.cjs
npx.cmd --no-install cordova prepare android
Push-Location platforms/android
.\gradlew.bat assembleDebug
Pop-Location
```

## Android no Linux

### Preparar o ambiente no Ubuntu

```bash
# Na raiz do repositório. Se já estiver na release/2.0.1, não troque de branch.
git status -sb

# Se o JDK 17 ainda não estiver instalado:
sudo apt install openjdk-17-jdk

# Com NVM instalado. Pule nvm install se já tiver essa versão.
nvm install 22.17.0
nvm use 22.17.0
node -v
npm -v

# Ajuste os caminhos se a sua instalação for diferente.
# No Android Studio, instale SDK Platform 36, Build Tools 36.0.0 e Platform Tools.
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
export ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$HOME/opt/gradle-8.14.2/bin:$PATH"
java -version
gradle --version
adb version
```

### Instalar dependências e preparar o Cordova

```bash
# Primeira execução ou quando o lockfile mudar.
npm ci --include=dev
mkdir -p www
npx --no-install cordova platform ls

# Rode só se Android não aparecer na lista.
npx --no-install cordova platform add android@15.1.0 --nosave
```

### Compilar, instalar e abrir

```bash
# Celular USB: ative a depuração e autorize o computador.
adb devices -l
npm run prod:android -- --device
```

```bash
# Alternativa: inicie o emulador no Android Studio e rode:
adb devices -l
npm run prod:android -- --emulator
```

### Gerar APK sem instalar

```bash
# Build web e Android na mesma etapa.
npm run prod --prefix cordova-plugin-moodleapp
npx --no-install cross-env NODE_ENV=production ionic cordova build android --prod --debug

# Caminho da APK gerada.
ls -lh platforms/android/app/build/outputs/apk/debug/app-debug.apk

# Opcional: instalar no único celular USB conectado.
adb -d install -r platforms/android/app/build/outputs/apk/debug/app-debug.apk
```

### Alternativa com preparação web e Gradle

```bash
# Com a plataforma Android já adicionada.
npm run prod --prefix cordova-plugin-moodleapp
node src/MoodleIFRN/scripts/build-android-web.cjs
npx --no-install cordova prepare android
(cd platforms/android && ./gradlew assembleDebug)
```

### Alternativa automatizada

```bash
# Em um clone separado e com JDK 17 disponível, rode na raiz.
# Prepara as ferramentas e gera a APK; não instala no celular.
bash src/MoodleIFRN/scripts/preparar-moodle-ifrn-android.sh "$PWD" "$(git rev-parse HEAD)"
```

## iOS no macOS

```bash
# Na raiz do clone, com Xcode, runtime iOS e CocoaPods instalados.
nvm install 22.17.0
nvm use 22.17.0
npm ci --include=dev
mkdir -p www
npm run prod --prefix cordova-plugin-moodleapp
npx --no-install cordova platform ls

# Rode o próximo comando só se iOS não aparecer na lista.
npx --no-install cordova platform add ios@7.1.1 --nosave

# Prepare os arquivos web e rode no simulador.
npx --no-install cross-env NODE_ENV=production ionic cordova prepare ios --prod
npx --no-install cordova run ios --emulator
```

## Se faltar plugin no Windows

```bash
# Git Bash, na raiz do projeto. Reinstale as dependências do lockfile.
# Use só se o build acusar plugin ausente ou se a instalação anterior falhou.
npm ci --include=dev

# Confira se o Node consegue localizar os três pacotes esperados.
node -e "for (const p of ['cordova-plugin-moodleapp','es6-promise-plugin','cordova-plugin-fingerprint-aio']) console.log(require.resolve(p+'/package.json'))"

# Opcional para diagnosticar a restauração, com a plataforma Android já adicionada.
npx --no-install cordova prepare android
```

No PowerShell, troque `npm` e `npx` por `npm.cmd` e `npx.cmd`. O `prepare` separado não é exigido pelo Git Bash nem pelo fluxo normal de `npm run prod:android`.
