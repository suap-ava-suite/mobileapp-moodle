# Relatório — Gov.br no Moodle IFRN e Painel AVA

**Atualizado em:** 04/12/2026  
**Status geral: NÃO CONCLUÍDO** — a camada nativa de apresentação foi alterada no código; a autenticação oficial do Gov.br ainda não está integrada ao Painel AVA.

## O que foi solicitado

- Apresentar a autenticação Gov.br com aparência integrada ao app em Android e iOS.
- Fazer o login Gov.br chegar a uma sessão válida no Painel AVA.
- Não esconder a origem da autenticação de forma que viole as regras do Login Único.
- Registrar neste arquivo as alterações e pendências das próximas etapas.

## Resultado da investigação

### Requisito da barra de endereço

A documentação do Login Único orienta que o login móvel use navegador nativo, sem WebView. Para a homologação, exige que a barra de endereços do navegador fique visível durante todo o fluxo. Portanto, o app **não deve ocultar a barra de endereço do Gov.br**; isso pode reprovar a homologação. O Android continuará mostrando a origem Gov.br na Custom Tab. É possível remover controles secundários, mas não ocultar a identificação do domínio.

Fonte oficial: [Passo a passo de integração e homologação](https://acesso.gov.br/roteiro-tecnico/iniciarintegracao.html), seções “Autenticação” e “Orientações para homologação do serviço integrado”.

### Situação do fluxo existente

- `SuapEntryService.loginWithSuap()` inicia o login móvel do SUAP pelo endpoint externo `https://ava.ifrn.edu.br/auth/mobile/start/`, com `state`, PKCE e callback `moodlemobile://ifrn-auth/callback`.
- O repositório contém o cliente mobile, mas não contém a implementação server-side desses endpoints: `/auth/mobile/capability/`, `/auth/mobile/start/`, `/api/v2/mobile-auth/exchange/` e `/api/v2/mobile-auth/bootstrap/`.
- No fluxo legado do Painel, `PainelAvaService` detecta o redirecionamento para Gov.br e o guarda temporariamente. O Marketplace então abre essa URL no navegador seguro. O próprio código informa que esse caminho não cria uma sessão no app e orienta tentar o login SUAP.
- Não encontrei no checkout um `client_id` Gov.br, callback Gov.br registrado, validação de `id_token`, endpoint de troca de código Gov.br, nem código server-side para associar a identidade autenticada à conta/matrícula do AVA.

### É possível integrar?

**Sim, tecnicamente é possível**, mas não apenas com alterações no Angular ou no plugin Cordova. A integração exige um backend institucional e credenciais aprovadas do Login Único. O `client_secret` e a troca do código por tokens devem permanecer no servidor, nunca no APK/IPA.

O processo oficial requer solicitação de permissão, credenciais de homologação, demonstração do fluxo, aprovação e credenciais de produção. A URI de retorno precisa estar registrada na credencial. Fontes: [solicitar credenciais](https://acesso.gov.br/roteiro-tecnico/solicitacaocredencial.html) e [passo a passo técnico](https://acesso.gov.br/roteiro-tecnico/iniciarintegracao.html).

## Opções de interface e recomendação

| Opção | Experiência | Compatibilidade com as regras do Gov.br | Avaliação |
|---|---|---|---|
| WebView/iframe dentro do Angular | Formulário parece parte da tela do app; barra de origem pode sumir. | O roteiro oficial proíbe WebView em autenticação móvel e exige barra de endereço visível na homologação. | **Descartada.** Risco de reprovação e a WebView do app poderia observar as credenciais. |
| Tela Angular institucional + navegador nativo | Angular apresenta o botão, identidade visual, preparação, cancelamento e retorno. A página de login abre numa superfície segura do sistema. | É a opção alinhada ao roteiro: navegador nativo e domínio visível. | **Recomendada.** Melhor equilíbrio entre identidade IFRN, segurança e homologação. |
| Navegador externo completo | Abre Chrome/Safari como aplicativo separado, com URL e controles completos. | Atende ao requisito de navegador e origem visível. | Compatível, mas a transição tira o usuário do contexto do app. Usar como fallback. |
| Android Auth Tab | Janela de autenticação do navegador com menos controles. | Requer callback registrado que corresponda ao fluxo; não se deve ocultar o endereço requerido para homologação. | Não escolher até o backend/callback estarem definidos e o Gov.br confirmar que a apresentação atende à homologação. |

### Recomendação por plataforma

- **Angular:** manter o Marketplace IFRN, com o botão oficial “Entrar com GOV.BR”, estados de carregamento/erro/cancelamento e retorno ao Painel. Angular não deve desenhar ou receber CPF/senha do Gov.br nem incorporar o formulário.
- **Android:** Custom Tab do navegador, mantendo a barra de endereço/origem visível. A cor/título do app podem ser personalizados e controles secundários reduzidos. Não ativar ocultação da barra.
- **iOS:** usar uma superfície de autenticação do sistema. A alteração atual usa `ASWebAuthenticationSession`, que mostra o domínio em uma interface de autenticação própria do iOS; confirmar na homologação se isso satisfaz a exigência de barra visível. Se o avaliador exigir a barra de URL explícita, usar `SFSafariViewController`/Safari com controles visíveis.
- **Integração de sessão:** não transportar tokens do Gov.br para o Angular nem manter `client_secret` no app. Um backend IFRN deve concluir o protocolo e emitir ao app uma conclusão curta, de uso único e vinculada ao PKCE.

Fontes: [autenticação móvel, redirect, PKCE e barra exigida na homologação](https://acesso.gov.br/roteiro-tecnico/iniciarintegracao.html); [Custom Tabs e Auth Tab para Android](https://developer.chrome.com/docs/android/custom-tabs/guide-auth-tab); [ASWebAuthenticationSession da Apple](https://developer.apple.com/documentation/authenticationservices/aswebauthenticationsession/).

## O que pedir ao IFRN

Encaminhar ao responsável pelo AVA/SUAP, à equipe de infraestrutura/desenvolvimento responsável por `ava.ifrn.edu.br` e ao responsável institucional pelo Login Único Gov.br:

1. **Responsável e autorização:** quem é o dono técnico e o responsável institucional pelo serviço a cadastrar? O IFRN já solicitou permissão para integrar Login Único e possui protocolo aprovado?
2. **Credenciais de homologação:** existe `client_id` de teste aprovado? Solicitar a entrega pelo canal oficial seguro junto com a URI de autorização, token, userinfo/JWKS, escopos autorizados e URI exata de retorno/logout. Não pedir que enviem `client_secret` em chat, e-mail aberto, APK ou Git.
3. **Produção:** confirmar o processo e os critérios de aprovação para credenciais de produção. A documentação do Gov.br prevê solicitação, homologação, vídeo do fluxo e aprovação antes da credencial produtiva. O domínio `edu.br` aparece entre os domínios oficiais elegíveis no processo de credenciamento.
4. **Backend:** solicitar o repositório e responsável pelos endpoints em `ava.ifrn.edu.br` usados pelo app (`/auth/mobile/start/`, `/auth/mobile/capability/`, `/api/v2/mobile-auth/exchange/` e `/api/v2/mobile-auth/bootstrap/`) ou o contrato OpenAPI equivalente. Confirmar se o backend aceita Gov.br como provedor ou se hoje só implementa SUAP.
5. **Callback mobile:** aprovar uma URI HTTPS de callback registrada no Gov.br e definir como o servidor retorna ao app (`moodlemobile://ifrn-auth/callback` ou outro mecanismo permitido), com `state`, PKCE e código curto de uso único. A URI de callback não pode ser inventada no cliente: tem que coincidir com a configuração oficial e com o backend.
6. **Vínculo de identidade:** obter decisão formal sobre como associar o identificador `sub`/CPF retornado pelo Gov.br à matrícula/conta SUAP/AVA. Definir regra para CPF não cadastrado, divergente, duplicado e conta sem matrícula. Não presumir que CPF seja matrícula ou criar vínculo automático sem aprovação.
7. **Dados e escopos:** aprovar quais dados e escopos são realmente necessários (por exemplo, `openid`, `profile`, `email`) e a política de privacidade/uso. Não solicitar dados adicionais sem finalidade institucional.
8. **Ambientes e homologação:** solicitar endpoint de staging HTTPS, URIs registradas de teste, contas de teste autorizadas, instruções de MFA/cancelamento/logout e responsável por enviar o vídeo de homologação.
9. **Segredos e operação:** confirmar onde credenciais de servidor ficarão guardadas (secret manager/cofre institucional), quem rotaciona/revoga e quais logs/alertas são permitidos sem registrar tokens, códigos ou dados pessoais.

## Que autorização é essa? Não é uma licença de software

Para Login Único Gov.br, o IFRN precisa formalizar uma **solicitação de integração institucional** e obter as credenciais emitidas para o serviço e para cada ambiente. Não é uma licença de software comprada ou escolhida pelo desenvolvedor. É a autorização técnica/administrativa do Gov.br para que o serviço cadastrado use o Login Único, sujeita à análise e homologação.

O serviço oficial diz que a solicitação deve ser feita por agente público ou gestor do serviço, com conta Gov.br prata/ouro, dados do órgão, dados técnicos e finalidade. A análise libera credencial de homologação; depois do desenvolvimento, o órgão envia a evidência solicitada (incluindo vídeo) para homologação; apenas após aprovação é liberada credencial de produção. A Portaria SGD/MGI nº 7.076/2024 e o processo oficial definem credenciais e ambientes de teste/produção. O domínio `edu.br` é listado entre os domínios oficiais aceitos para produção, sujeito aos demais requisitos e à aprovação. Consulte o [serviço oficial de integração](https://www.gov.br/governodigital/pt-br/estrategias-e-governanca-digital/transformacao-digital/servico-de-integracao-aos-produtos-de-identidade-digital-gov.br/servico-de-integracao-aos-produtos-de-identidade-digital-gov.br), a [solicitação de credenciais](https://acesso.gov.br/roteiro-tecnico/solicitacaocredencial.html) e a [Portaria SGD/MGI nº 7.076/2024](https://www.gov.br/gestao/pt-br/acesso-a-informacao/institucional/atos-normativos/2024/copy_of_2023-portarias).

**Por que é necessária:** sem `client_id` emitido e callback cadastrado, o endpoint `/authorize` não reconhece o serviço/redirect e não há código de autorização válido. Sem a credencial e o backend aprovados, não existe troca segura desse código por tokens ou sessão AVA. Inserir uma URL Gov.br manualmente não transforma a página num login integrado.

**Por que não colocar credenciais no app:** APK/IPA e JavaScript são distribuídos ao usuário e podem ser inspecionados. Um `client_secret` dentro deles deixaria de ser secreto. A troca server-side e a guarda em cofre institucional reduzem exposição e permitem rotação, auditoria e revogação. O app deve receber apenas um resultado de uso único vinculado à tentativa atual, não o segredo do cliente Gov.br.

O formulário oficial pode exigir informações adicionais do órgão, do responsável técnico, serviço, URLs de callback/logout, escopos e ambiente. O responsável institucional deve seguir o protocolo vigente no portal, não preencher dados presumidos por este relatório.

## Paliativos enquanto as credenciais não chegam

| Alternativa provisória | Ganho | Limite e risco |
|---|---|---|
| Manter o login SUAP atual como caminho funcional e informar que Gov.br está pendente | Evita bloquear o acesso ao AVA; não coleta credenciais Gov.br nem promete uma integração inexistente. | Não oferece login Gov.br dentro do Painel. |
| Abrir, quando o próprio fluxo institucional chegar ao Gov.br, a página oficial no navegador seguro | Permite completar uma operação web oficial que exija Gov.br, com origem identificável. | O caminho atual apenas abre essa página; ao retornar, não cria sessão mobile do Painel e pode exigir tentar novamente no SUAP. Não chamar isso de “login Gov.br do app”. |
| Preparar tela Angular, estados, botão e contrato de callback com um provedor falso em desenvolvimento | Permite adiantar layout, acessibilidade e tratamento sintético de sucesso/cancelamento sem tocar em credenciais reais. | É apenas protótipo/teste; não autentica cidadão, não valida Gov.br e não serve como evidência de homologação. |

Não é paliativo aceitável receber CPF/senha em campos Angular/`WebView`, copiar cookies, reutilizar sessão de outro navegador, forjar `client_id`/redirect, pular validação de token ou embutir `client_secret`. Esses caminhos expõem credenciais ou não produzem uma sessão confiável e podem impedir a homologação. A orientação oficial exclui WebView móvel e exige navegador nativo; a RFC 8252 classifica WebViews embutidas como user-agent embutido para OAuth.

## Leis e regras que afetam a decisão

Este resumo identifica requisitos para encaminhar à equipe técnica/jurídica do IFRN; não substitui análise da Procuradoria, encarregado de dados ou responsável institucional pelo serviço.

### Requisitos oficiais específicos do Login Único

- **Portaria SGD/MGI nº 7.076/2024:** estabelece diretrizes para integrar serviços públicos digitais à Conta Gov.br no âmbito federal direto, autárquico e fundacional. O [Estatuto do IFRN](https://portal.ifrn.edu.br/acesso-a-informacao/estatutos-e-regimentos/estatuto/) informa sua natureza de autarquia. O processo institucional exige solicitação formal por agente público/gestor e homologação; para produção, domínio oficial elegível, entre outros requisitos.
- **Roteiro técnico do Gov.br:** exige HTTPS; em aplicativo móvel, navegador nativo em vez de WebView; `client_id` e `redirect_uri` previamente cadastrados; uso e validação de `state`, `nonce` e PKCE; troca do code conforme credenciais; validação de tokens/chaves; logout; botão com texto “Entrar com GOV.BR”; e vídeo de homologação com barra de endereços visível. Esses requisitos técnicos e de homologação são condições do serviço, ainda que não sejam todos leis em sentido formal. [Roteiro oficial](https://acesso.gov.br/roteiro-tecnico/iniciarintegracao.html).

### Proteção de dados pessoais

- **LGPD, Lei nº 13.709/2018:** CPF, identificadores e dados retornados do perfil são dados pessoais. Os princípios do art. 6º exigem finalidade, adequação, necessidade, transparência, segurança e prevenção. Os arts. 23 e 26 restringem o tratamento/compartilhamento pelo Poder Público à finalidade pública, competência legal e propósitos específicos. O art. 46 exige medidas técnicas e administrativas desde o desenho até a operação. [Texto compilado no Planalto](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm).
- Consequência para o projeto: o IFRN precisa aprovar a finalidade e os dados mínimos; documentar a base legal e o aviso de privacidade; decidir a regra de associação Gov.br ↔ matrícula; definir retenção e controle de acesso; e não usar CPF como matrícula sem validação institucional. A equipe jurídica/encarregado deve decidir a base legal adequada para o serviço público; não presumir que consentimento seja sempre a base correta.

### Regras de segurança para OAuth nativo

- **RFC 8252 (IETF BCP 212):** não é lei brasileira; é uma prática recomendada de segurança para OAuth em apps nativos. Define como user-agent externo a superfície separada em que o app não pode inspecionar/alterar a página nem acessar os cookies. Recomenda navegador externo ou abas seguras do navegador. O próprio roteiro Gov.br também proíbe WebView móvel, então aqui a exigência vem diretamente do provedor além da boa prática técnica.
- **Lei nº 11.892/2008 e Estatuto do IFRN:** identificam os Institutos Federais como autarquias. Isso explica por que as regras da Portaria dirigidas a autarquias federais devem ser analisadas para o serviço do IFRN. [Estatuto institucional](https://portal.ifrn.edu.br/acesso-a-informacao/estatutos-e-regimentos/estatuto/).
- **Decreto nº 9.756/2019:** institui o portal único Gov.br para canais digitais federais, inclusive aplicativos móveis. É contexto de governo digital; não substitui a credencial específica do Login Único nem autoriza o app a chamar o serviço sem cadastro. [Texto no Planalto](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2019/decreto/d9756.htm).
- **RFC 8252 / BCP 212:** prática recomendada internacional para OAuth em apps nativos; não é lei brasileira. Define o navegador externo/sessão do sistema como uma fronteira de segurança separada da WebView controlada pelo app. [Texto oficial da IETF](https://www.rfc-editor.org/rfc/rfc8252.html).

## Efeitos de tentar concluir sem autorização/credenciais

1. O login pode ser recusado como `invalid_client` ou redirect não cadastrado; não há autorização válida para trocar por token.
2. Mesmo uma página de login aberta não atesta identidade para o Painel. Sem callback processado e sessão emitida pelo backend, o AVA não sabe qual conta deve carregar.
3. Se o cliente/segredo for copiado para o aplicativo, qualquer pessoa pode extraí-lo; isso pode expor credenciais do serviço e exigir revogação/rotação.
4. Capturar senha/cookies numa WebView contraria a orientação móvel do Gov.br e as salvaguardas de segurança esperadas pela LGPD; aumenta risco de acesso indevido e de tratamento irregular.
5. O vídeo de homologação deve demonstrar o fluxo real, incluindo botão e barra de endereço visível. Um mock ou paliativo não serve para provar integração; o órgão pode não obter aprovação/credenciais produtivas até corrigir as pendências.

Os itens 1–5 são consequências técnicas e de conformidade prováveis, não uma decisão jurídica sobre sanção específica. A aplicação de medidas legais depende dos fatos e da autoridade competente.

### Mensagem pronta para solicitar internamente

> Precisamos integrar o Login Único Gov.br ao acesso mobile do Painel AVA do IFRN. Quem é responsável pelo cadastro institucional no Login Único e pelo backend de `ava.ifrn.edu.br`? O IFRN já tem permissão e credencial de homologação (`client_id` e redirect/logout URIs aprovadas)? Precisamos também do repositório/contrato dos endpoints de autenticação mobile e de uma decisão institucional sobre como vincular `sub`/CPF do Gov.br à matrícula SUAP. Por favor, compartilhem credenciais somente pelo canal seguro oficial; não enviaremos `client_secret` ao app, chat ou Git.

## Alterações feitas nesta tarefa

### iOS — sessão de autenticação do sistema

- `plugins/cordova-plugin-ifrn-customtabs/src/ios/IfrnSafariBrowser.m`: substituído `SFSafariViewController` por `ASWebAuthenticationSession`, com apresentação do sistema, domínio identificado, retorno/cancelamento encaminhado ao bridge Cordova e validação preservada para `https://sso.acesso.gov.br`.
- `plugins/cordova-plugin-ifrn-customtabs/plugin.xml`: substituída a dependência `SafariServices.framework` por `AuthenticationServices.framework`.
- A sessão usa o callback atual do bridge apenas para sinalizar o retorno/fechamento. Ela **não implementa a troca do código Gov.br nem autentica uma sessão AVA**.
- A apresentação iOS ainda precisa ser compilada e homologada. A regra oficial sobre barra de endereço deve ser confirmada na homologação do fluxo antes de considerar esta apresentação aprovada.

### Android — Custom Tab

- `plugins/cordova-plugin-ifrn-customtabs/src/android/IfrnCustomTabs.java`: mantém título e cor institucional e desativa o compartilhamento da página.
- Foi experimentado ocultar a barra ao rolar, mas a alteração foi retirada depois de confirmar o requisito de homologação que exige barra visível durante todo o fluxo.
- A Custom Tab continua exibindo endereço/origem. Não foi implementado Auth Tab porque ele exige um callback de retorno correspondente ao fluxo configurado; o callback oficial Gov.br e a configuração server-side não estão disponíveis neste checkout.

### Arquivos preexistentes preservados

No início desta tarefa já havia alterações fora do escopo nos arquivos `.vscode/extensions.json`, `.vscode/launch.json`, `.vscode/settings.json`, `src/MoodleIFRN/mobilemoodle/mobilemoodle.js` e o não rastreado `.vscode/tasks.json`. Eles não foram editados nesta tarefa.

## O que falta para concluir a integração

1. O responsável institucional deve confirmar que o IFRN tem permissão e `client_id` aprovado para homologação no Login Único. **Não enviar `client_secret` por chat ou gravá-lo no app/Git.**
2. Disponibilizar o repositório/serviço backend que controla o endpoint `/auth/mobile/start/` e a troca atual `/api/v2/mobile-auth/exchange/`, ou especificar um endpoint institucional equivalente para Gov.br.
3. Registrar no Gov.br uma URI HTTPS de callback administrada pelo IFRN e informar ao backend a configuração aprovada (ambiente, client_id, redirect URI e scopes).
4. Implementar no backend `state`/`nonce`, PKCE conforme o fluxo aprovado, troca server-side do authorization code, validação de assinatura/issuer/audience/expiração/nonce do ID token e obtenção apenas dos dados autorizados.
5. Definir o vínculo entre a identidade Gov.br devolvida e a matrícula/conta IFRN, inclusive o tratamento de CPF ausente, duplicado, não cadastrado ou divergente. Não presumir equivalência automática entre CPF e matrícula.
6. Emitir uma conclusão de login de uso único para o app, vinculada à tentativa PKCE atual; o app deve trocar esse código pelo bootstrap autorizado do Painel sem receber `client_secret` ou tokens Gov.br de longa duração.
7. Adicionar a opção visual “Entrar com GOV.BR” no Marketplace somente quando o endpoint backend estiver pronto; manter o botão e a barra de endereço conforme o Design System e a homologação oficial.
8. Homologar primeiro no ambiente de teste, gravar o vídeo exigido desde o botão até a entrada e solicitar aprovação para produção.
9. Compilar e testar a apresentação nativa em Android e iOS; testar cancelamento, MFA, callback, retorno ao Painel e identidade/matrícula correta. Nenhum build ou teste físico foi executado nesta tarefa.

## Estado de validação

- Build Android: **não executado**.
- Build iOS/Xcode: **não executado** (ambiente atual sem Xcode).
- Suíte automatizada: **não executada**.
- Login real Gov.br, MFA, callback e criação de sessão AVA: **não executados**.
- Homologação no portal Gov.br: **não executada**; não houve acesso ao portal institucional nem submissão externa.

## Histórico de modificações

| Data | Arquivo | Modificação | Estado |
|---|---|---|---|
| 04/12/2026 | `plugins/cordova-plugin-ifrn-customtabs/src/ios/IfrnSafariBrowser.m` | Apresentação por `ASWebAuthenticationSession`; retorno preservado no bridge. | Implementado no código; build/homologação pendentes. |
| 04/12/2026 | `plugins/cordova-plugin-ifrn-customtabs/plugin.xml` | Framework iOS alterado para `AuthenticationServices.framework`. | Implementado no código; build iOS pendente. |
| 04/12/2026 | `plugins/cordova-plugin-ifrn-customtabs/src/android/IfrnCustomTabs.java` | Título e cor institucional mantidos; compartilhamento desativado. Ocultação de endereço ao rolar foi retirada por conflito com requisito de homologação. | Implementado no código; build Android pendente. |
| 04/12/2026 | Este relatório | Registrado diagnóstico, mudanças, limitações e roteiro para concluir. | Atual. |
| 04/12/2026 | Este relatório | Incluídas opções de interface, recomendação técnica, checklist do que solicitar ao IFRN e mensagem pronta para encaminhar. | Atual; integração não concluída. |
| 04/12/2026 | Este relatório | Movido para `docs/markdown/`; adicionadas explicação da autorização/credencial, paliativos, benefícios/limites e regras legais/técnicas pertinentes com fontes oficiais. | Atual; integração não concluída. |

## Critério para marcar como concluído

O problema de integração só deve receber o destaque **CONCLUÍDO** quando o login Gov.br aprovado retornar ao app, o backend validar a resposta e criar a sessão autorizada do Painel, a identidade corresponder à matrícula IFRN correta, e os fluxos Android/iOS forem compilados e homologados sem ocultar a barra exigida.
