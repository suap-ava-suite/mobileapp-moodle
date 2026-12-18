# AVA Aberto no Moodle IFRN Mobile — diagnóstico e viabilidade

18/12/2026 · Fase 01 · Decisão proposta para revisão

**Viável com dependências de servidor.** O Moodle anuncia login móvel e os três provedores externos. Falta comprovar a volta ao aplicativo e o acesso aos cursos. A galeria web ainda não oferece um contrato público confirmado para o app. A escolha do ambiente deve preceder a autenticação e permanecer vinculada à navegação.

## Base de trabalho

- Checkout inicial em `test/ifrn-download-offline`, commit `0ce129adc62e0ad3619502278b580effcc0f9e28`, um worktree. Sem diferenças rastreadas. Preservados oito JSONs JVM e o diretório não rastreado `docs/qualidade-software/`.
- O fetch SSH para GitHub retornou `Host key verification failed.`. Agente sem identidades carregadas. A verificação do host permaneceu ativa. O fetch HTTPS pelo origin configurado confirmou `origin/release/2.0.1` em `a2704887d8b1598cd141699a9a99189aefbf4f1e`. Criada localmente `feature/ava-aberto` nesse commit, sem upstream. O commit de downloads não integra esta base. Para retomar SSH, conferir a chave do host com as digitais oficiais do GitHub e disponibilizar uma identidade autorizada no agente.
- Trabalho limitado à leitura do código, consultas públicas sem credenciais e este documento. Sem login, escrita no servidor, build, testes funcionais, commit ou publicação. Consultados os AGENTS da raiz e da personalização, README, ARQUITETURA, PROGRESSO, CONTINUIDADE e PROBLEMAS-CONHECIDOS.

## Evidências do servidor

A [página pública](https://aberto.ava.ifrn.edu.br/) mostra busca, carga horária, certificado, idioma, trilhas e paginação. A [página de acesso](https://aberto.ava.ifrn.edu.br/login/index.php) apresenta os quatro métodos solicitados, cadastro e recuperação de senha. Isto confirma a apresentação web.

A consulta anônima de `tool_mobile_get_public_config` em `/lib/ajax/service-nologin.php`, com argumentos vazios, retornou sucesso. O formato vem de `src/core/classes/sites/unauthenticated-site.ts` e `src/core/services/ws.ts`. Valores observados nessa data:

| Campo | Resultado e consequência |
|---|---|
| enablewebservices / enablemobilewebservice | 1 / 1. Serviços habilitados. Confirmar funções efetivamente concedidas ao usuário depois do login. |
| typeoflogin | 3, equivalente a EMBEDDED nesta base. O fluxo padrão de SSO pode abrir navegador incorporado. |
| identityproviders | SUAP do IFRN, Google e Microsoft. Os três anunciaram o host aberto, caminho /auth/oauth2/login.php e parâmetro id. Nenhum valor de autenticação foi registrado. |
| showloginform / authloginviaemail / registerauth | 1 / 0 / email. Há formulário e cadastro por e-mail. Não presumir que o e-mail substitui o nome de usuário. |
| guestlogin / tool_mobile_minimumversion | 0 / 3.8.0. Catálogo público precisa funcionar sem sessão de visitante. Versão mínima declarada não comprova funcionamento nos aparelhos. |
| tool_mobile_disabledfeatures | Vazio. As permissões do curso e do usuário ainda se aplicam. |

GET simples para `/blocks/course_gallery/api/get_courses.php`, sem credencial, Referer ou instância, devolveu HTTP 200, tipo text/html e corpo com `Access denied.`. Sem Access-Control-Allow-Origin nessa resposta. A consulta não identifica isoladamente a causa em produção, nem comprova o comportamento com uma origem autorizada. Não foram simulados cabeçalhos, enumeradas instâncias ou testados logins.

## Repositórios de referência

Leitura nas branches padrão pelo GitHub. A versão instalada no IFRN pode divergir.

| Projeto e arquivos | Evidência útil |
|---|---|
| [moodle-theme_suap](https://github.com/suap-moodletheme-suite/moodle-theme_suap) · layout/frontpage.php, templates/frontpage.mustache | Monta navegação, contador, blocos e rodapé. Lê id e nome de suap_learning_path. A lista de trilhas precisa de fonte pública própria no mobile. |
| [moodle-block_course_gallery](https://github.com/suap-moodletheme-suite/moodle-block_course_gallery) · block_course_gallery.php, templates/header.mustache, amd/src/main.js, api/get_courses.php, classes/course_repository.php | O bloco fornece instância e limite ao JavaScript. A consulta seleciona cursos visíveis, exceto o curso do site, com autoinscrição ativa, categorias configuradas e ancestrais visíveis. Ordena por ID decrescente. A listagem não autoriza a inscrição. |
| [moodle-block_course_rating](https://github.com/suap-moodletheme-suite/moodle-block_course_rating) · block_course_rating.php | Consulta avaliações por usuário e curso e renderiza o template rating. Sem contrato móvel de avaliações confirmado. Deixar fora da primeira implementação. |
| [moodle-block_site_info](https://github.com/suap-moodletheme-suite/moodle-block_site_info) · block_site_info.php | HTML configurado para o template site_info. Evitar incorporar HTML arbitrário na tela nativa. |
| [moodle-auth_suap](https://github.com/suap-ava-suite/moodle-auth_suap) · login.php, auth.php | Entrada própria do plugin e autenticação no servidor. O Aberto anunciou SUAP por OAuth2 Moodle. Não fixar a rota do plugin de referência nem reutilizar o token do Painel. |
| [djangoapp-painel_ava](https://github.com/suap-ava-suite/djangoapp-painel_ava) · README.md, src/painel/urls.py, src/painel/v1/services.py, docs/nova-api.rst | Agrega ambientes, diários, vínculos, favoritos e regras de autoinscrição por contexto institucional. Os caminhos de detalhes e inscrição recebem ambiente e curso. Não assumir que atendem a contas externas. |

### Contrato da galeria e necessidade de ajuste

- O PHP de referência verifica primeiro o host do Referer, aceita o host do site, localhost ou 127.0.0.1 e exige `blockinstanceid` válido. O navegador ainda pode aplicar CORS. Não forjar Referer, fixar ID de produção, usar scraping ou contornar o controle com HTTP nativo.
- `page` começa em zero. `limit` tem padrão 8 na API e o bloco pode passar outro limite. `search` pesquisa fullname. `learningpath` aceita IDs positivos separados por vírgula e consulta suap_learning_path_course. `workload` aceita intervalo e `certificate` seleciona valores. O JavaScript envia `lang`, mas o PHP lido devolve idioma sem aplicar esse filtro. Filtrar só a página carregada distorceria totais e paginação.
- O retorno contém total, courses e baseurl. Cada item inclui id, fullname, category_name, category_url, image_url, url, workload, has_certificate e lang. Os campos personalizados são carga_horaria, tem_certificado e linguagem_conteudo. Ausência de metadado não comprova ausência de certificado. Não usar category_url de gestão para navegação. Descrição completa, requisitos e autorização de ingresso não estão garantidos.
- Solicitar ao mantenedor uma interface pública de leitura explicitamente suportada para Android/iOS, com seleção da galeria pelo servidor ou descoberta da instância pública, parâmetros limitados, filtros completos antes da paginação, total estável, trilhas, imagens e detalhes públicos. Respeitar visibilidade, datas e permissões. Verificar origens reais dos dois builds, sem liberar CORS irrestrito. Se o contrato faltar, mostrar indisponibilidade recuperável. Não inventar rotas nem distribuir token de serviço.

## Aplicativo atual e proposta

| Ponto na base | Mudança proposta, após autorização |
|---|---|
| moodle.config.json, config.xml | O Aberto já consta na lista de sites. Esquema configurado moodlemobile. Confirmar registro real e colisões com o Moodle oficial em Android e iOS. |
| marketplace-ifrn/marketplace-ifrn.ts, services_mobile/suap-entry.service.ts | Separar AVA e AVA Aberto antes da retomada automática. Manter PKCE institucional e callback ifrn-auth exclusivos do AVA. Aberto inicia na galeria pública, com botão Acessar conta. |
| services_mobile/painel-ava.service.ts, painel/painel.ts | A fonte atual usa perfil, dashboard e dono institucional. Introduzir adaptadores por contexto e orquestrar carregamento, refresh e saída no mesmo painel. Nunca criar perfil SUAP fictício. |
| painel/painel-native.ts, painel-native-model.ts, painel-native.html e SCSS | Preservar PainelNativeComponent, entradas data/busy, cards, filtros, loader, tema e saídas openCourse, refresh e logout. Separar modelo visual de DashboardCourse. No Aberto usar Meus cursos e acesso ao Catálogo. Ocultar Perfil no SUAP, diários, coordenações e ações sem capacidade. Não inventar semestre, docentes ou vínculo. |
| mobilemoodle/core_mobile/course-target.ts, services_mobile/moodle-site.service.ts | resolveCourseSite reconhece origem explícita IFRN e infere Acadêmico ou Presencial pelo nome. resolveMoodleSiteUrl usa Presencial como fallback. isCurrentSiteIfrn reconhece também Aberto. Nenhuma dessas regras identifica a opção escolhida. No Aberto exigir a origem HTTPS exata, sem porta alternativa, credenciais ou fallback. |
| navigation/navigation.guard.ts, moodle-open-course/moodle-open-course.ts | As rotas de recuperação atuais usam login, painel e ponte institucionais. Guardar contexto e origem de retorno. Reusar a navegação nativa após validar matrícula exata e conta. Expiração no Aberto retorna ao login Moodle do Aberto. Voltar restaura a lista de origem. |

### Autenticação e dados

1. Usar CoreSites e CoreLoginHelper para descoberta, preparação de SSO, lançamento oficial em `/admin/tool/mobile/launch.php`, retorno e criação da sessão. Em `src/core/features/login/services/login-helper.ts`, openBrowserForOAuthLogin usa o id anunciado, prepara oauthsso e abre o navegador do sistema. Verificar em laboratório se esse caminho é aceito com typeoflogin 3. Não rebaixar a política de login.
2. SUAP, Google e Microsoft são candidatos a esse mesmo fluxo. SUAP dentro do Aberto mantém contexto aberto. O [Google restringe agentes incorporados](https://developers.google.com/identity/protocols/oauth2/policies). Para Microsoft validar também MFA, cancelamento e políticas da organização. Se o lançamento externo não for aceito, solicitar avaliação de SSO por navegador no servidor de laboratório antes de avançar.
3. Usuário e senha seguem o formulário oficial pelo fluxo permitido. A existência de `/login/token.php` em CoreSites não autoriza ignorar o SSO. Cadastro e recuperação usam os links oficiais do servidor, com retorno à entrada do Aberto. Não capturar senha ou cookies. Consultar o [guia Moodle para administradores](https://docs.moodle.org/en/Moodle_app_guide_for_admins).
4. Associar cada tentativa a contexto, site, geração e destino interno permitido. Validar o retorno com os mecanismos SSO do núcleo, consumi-lo uma vez e rejeitar retornos tardios, duplicados ou de outra origem. Cancelar invalida a tentativa. Separar falha ao abrir o navegador de tempo humano de autenticação. Revalidar site e usuário após cada espera.
5. Confirmar conta e funções com `core_webservice_get_site_info`. Para Meus cursos, usar `CoreCourses.getUserCourses(false, siteId)` e `core_enrol_get_users_courses`. Validar ID exato antes da abertura. Para detalhes autenticados avaliar `core_course_get_courses_by_field`. Para inscrição verificar `core_enrol_get_course_enrolment_methods`, `enrol_self_get_instance_info` e só após confirmação explícita `enrol_self_enrol_user`. Tratar chave, lotação, datas, recusa e duplicação. Reconsultar matrícula após sucesso. As funções existem no cliente em core/features/courses, core/features/enrol e addons/enrol/self. Permissões reais pendentes.
6. Contexto proposto `institucional | aberto`, independente do provedor. Separar estado IFRN por contexto, origem, siteId e userid Moodle, com courseId para dados de curso. CoreSites deriva o ID de URL e username. A mesma conta no mesmo site pode produzir o mesmo ID nos dois contextos. Não prometer separação física de cache nesse caso. Bloquear retomada automática ambígua e verificar em laboratório se o núcleo permite o isolamento necessário. Se insuficiente, apresentar proposta antes de tocar no núcleo.
7. Manter tokens no armazenamento nativo existente e somente identificadores mínimos de retomada. Ao trocar conta ou sair, cancelar operações, descartar respostas antigas, limpar estado visual e favoritos da sessão ativa, desassociar notificações conforme política e proteger filas offline. Não apagar pendências sem confirmação. Nunca sincronizar com outra identidade. Deep links, notificações, perfil, calendário e retorno de cursos devem validar a mesma chave. Sem sessão comprovada, voltar ao catálogo público. A validação de matrícula SUAP permanece no institucional, inclusive ao abrir um curso do Aberto por esse caminho.

## Plano de execução e critérios de aceite

**Fase 02, somente após autorização.** Obter instância de laboratório equivalente, contas permitidas por provedor e cursos com e sem inscrição. Registrar versões e capacidades sem segredos. Validar primeiro o SSO externo e o formulário, retorno frio e quente, cancelamento, erro, timeout, MFA, cadastro e recuperação. Confirmar site, userid, funções, lista e uma abertura por ID. Validar catálogo sem sessão em ambas as origens móveis. Se indisponível, encaminhar o contrato acima. Sem conta de laboratório, limitar a prova a simulações claramente identificadas.

**Fase 03.** Implementar escolha e contexto antes da restauração, galeria nativa paginada com debounce e descarte de respostas antigas, autenticação oficial, adaptador do painel compartilhado, detalhes, inscrição confirmada, navegação e retorno. Incluir estados vazio, erro e offline, controles acessíveis, safe areas e estilos DSGOV. Restringir a personalização a MoodleIFRN. Alterações de servidor, esquema nativo ou núcleo exigem decisão separada.

**Fase 04.** Executar Node, TypeScript, Angular Compiler, Sass e diff. Complementar com a matriz abaixo em Android e iOS, simulador e dispositivo quando possível.

| Cenário | Critério |
|---|---|
| AVA institucional | Login SUAP, Painel, cursos Acadêmico, Presencial e Aberto concedidos pelo Painel, progresso e Voltar continuam corretos. |
| Aberto público | Busca, filtros combinados, idioma, trilhas, imagens ausentes, páginas, totais e erros HTTP ou de corpo. Nenhum dado privado antes do login. |
| Quatro métodos | Cada método chega ao mesmo site. Conta externa sem matrícula SUAP funciona. Cancelar ou repetir callback não abre outra conta. |
| A → B → A e ambos os contextos | Testar IDs iguais em sites diferentes, mesma conta no mesmo site, respostas fora de ordem, logout, reinício, deep link e notificação. Nenhuma exposição cruzada. |
| Cursos e inscrição | Distinguir catálogo de matrícula. Testar chave inválida, restrição, toque duplo, confirmação, ID exato e retorno correto. |
| Sem rede e reconexão | Respeitar capacidades, cache autorizado e fila da conta original. Não enviar atividade real. Validar sincronização só em laboratório. |

**Decisão pendente:** autorização para a prova de conceito, identificação do laboratório e responsáveis pelo contrato da galeria. Nenhum método autenticado ou compatibilidade móvel foi validado nesta fase.
