# Problemas Conhecidos e Pendências

Atualizado em **15/12/2026** na branch `release/2.0.1`.

## Pendências ativas

| Item | Situação | Próximo passo |
| --- | --- | --- |
| **Execução em iPhone físico** | Build, SUAP e acesso aos cursos validados no simulador iPhone 16e (iOS 26.3.1); dispositivo físico ainda não testado. | Compilar com assinatura no Xcode e validar fluxo completo em iPhone físico. |
| **Preferências de idioma (acabamento)** | Oculto temporariamente da UI em `course-header.{ts,html}` via `showLanguagePreferences = false` (`bfb09c6e9`) para demonstração. | Reativar a flag (`true`) após finalizar tradução completa dos rótulos próprios IFRN quando o usuário selecionar inglês. |
| **Gov.br dentro do fluxo SUAP** | Implementado e coberto por testes automatizados (`9f3bbb3ab`); ainda sem validação autenticada com conta real Gov.br em aparelho físico. | Validar login completo + MFA em Android e iOS físicos. |
| **Notificações push (Airnotifier / FCM / APNs)** | Tela `Configurar dispositivos` e preferências de notificação corrigidas no app (`065772f60`); entrega real de push depende da configuração do Airnotifier nos AVAs e tokens FCM/APNs no build final. | Conferir configuração Airnotifier nos ambientes `academico` e `presencial` e testar recebimento em aparelho físico. |
| **Links da Central de Ajuda** | Sequência principal validada no Android (AVA + Ouvidoria + 1 atendimento); cobertura manual dos 6 itens em iOS/Android recentes segue pendente. | Testar os 6 destinos da gaveta Ajuda em aparelho físico. |

## Corrigidos recentemente (referência)

- **Preferências de notificação (`065772f60`, 15/12/2026):** corrigidos o seletor de tipo de notificação (`(ngModelChange)` + `changeProcessor` aceitando `string | CustomEvent`) e a falta de `await` em `enableAll()`, registrados em `patch-moodle-ifrn.js --notification-settings-only`.
- **Erro `param-N` (`courseformatoptions`) e retorno ao laranja (`60b5ca1cc`, 08/12/2026):** corrigidos com cache `WeakMap` em `src/core/services/navigator.ts` (`patch-moodle-ifrn.js --navigator-params-only`) e classe persistente `html.ifrn-ava-site`.
- **Isolamento de sessão P0.4 + PRAGMA V5.6 (01/12/2026):** consolidado em 2 arquivos externos (`SecureStorage.java` e `src/core/services/sites.ts`) e validado no Android físico com 2 contas.
- **Cancelamentos transitórios iOS no InAppBrowser SUAP (`c39deb2c5`, 10/12/2026):** tratados em `inappbrowser-load-error.ts` (`NSURLErrorDomain -999` / `WebKitErrorDomain 102`) sem suprimir erros reais de rede.
