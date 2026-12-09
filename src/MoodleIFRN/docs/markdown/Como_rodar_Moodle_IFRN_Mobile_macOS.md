# Moodle IFRN Mobile no MacBook — iOS

## 1. Preparar as ferramentas

Instale o [Xcode completo](https://developer.apple.com/xcode/), o [NVM](https://github.com/nvm-sh/nvm#installing-and-updating) e o [CocoaPods](https://guides.cocoapods.org/using/getting-started.html). Abra o Xcode uma vez e instale um runtime de simulador iOS compatível em **Xcode → Settings → Components**. O projeto exige iOS 16 ou superior.

```bash
# Use este caminho se o Xcode estiver em /Applications/Xcode.app.
sudo xcode-select --switch /Applications/Xcode.app/Contents/Developer
sudo xcodebuild -runFirstLaunch

xcodebuild -version
xcrun simctl list devices available
pod --version
git --version

nvm install 22.17.0
nvm use 22.17.0
node --version
npm --version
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
npm run prod --prefix cordova-plugin-moodleapp
npx --no-install cordova platform ls
# Execute a próxima linha apenas se iOS estiver ausente.
npx --no-install cordova platform add ios@7.1.1 --nosave
npx --no-install cordova requirements ios
```

## 3. Gerar a versão web e abrir o workspace no Xcode

Confirme que o Cordova mostra iOS 7.1.1.

```bash
export NODE_OPTIONS=--max-old-space-size=8192
npx --no-install cross-env NODE_ENV=production ionic cordova prepare ios --prod
find platforms/ios -maxdepth 1 -name '*.xcworkspace'
open platforms/ios/Moodle.xcworkspace
```

Se o workspace tiver outro nome, abra o arquivo listado pelo `find`. Depois de mudar código web, repita o passo 3 para atualizar os arquivos que o Xcode usa.

## 4. Rodar no simulador

No Xcode, selecione o scheme **Moodle**, escolha um iPhone simulado e use **Product → Run**. Pelo terminal, com a plataforma preparada, use um dos comandos abaixo. [Rodar no simulador ou dispositivo pelo Xcode](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices).

```bash
# Compilar o .app do simulador.
npx --no-install cordova build ios --debug --emulator
find platforms/ios/build -type d -name '*.app'

# Compilar, instalar e abrir no simulador pelo terminal.
npx --no-install cordova run ios --emulator
```

## 5. Rodar no iPhone físico

Conecte o iPhone por USB, desbloqueie e toque em **Confiar**. Ative o **Modo de Desenvolvedor** quando solicitado. No Xcode, abra **Signing & Capabilities** do target **Moodle**, selecione o time Apple autorizado para o identificador do app e configure o perfil. Selecione o iPhone e use **Product → Run** para compilar, instalar e abrir. [Ativar o Modo de Desenvolvedor](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device).

```bash
# Conferir os dispositivos que o Xcode detecta.
xcrun xctrace list devices
```

No iPhone, confira a abertura, faça login manualmente e teste o Painel, um curso e o retorno.

## 6. Gerar o arquivo de distribuição iOS

O pacote de dispositivo no iOS é uma **IPA assinada**. Para distribuir, use o time e perfil aprovados pela equipe. No Xcode, selecione o scheme **Moodle** e um destino genérico iOS. Use **Product → Archive** e, no **Organizer**, escolha **Distribute App**. Selecione **TestFlight/App Store Connect** para beta ou a opção de exportação compatível com o perfil para gerar a IPA. [Distribuição pelo Xcode](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases).

```bash
# Alternativa ao Product → Archive, após configurar a assinatura no Xcode.
xcodebuild -workspace platforms/ios/Moodle.xcworkspace -scheme Moodle \
  -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "$PWD/platforms/ios/build/MoodleIFRN.xcarchive" archive

open platforms/ios/build/MoodleIFRN.xcarchive
```

[Outros sistemas](Como_rodar_Moodle_IFRN_Mobile.md) · [Guia técnico Android e iOS](GUIA-MOODLE-IFRN-ANDROID-IOS.md)
