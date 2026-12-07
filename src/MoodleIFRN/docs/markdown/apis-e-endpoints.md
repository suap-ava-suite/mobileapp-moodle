# APIs e endpoints — Painel AVA IFRN

Revisão do aplicativo em 07/12/2026: [`release/2.0.1` em `e1b78cbeb`](https://github.com/suap-ava-suite/mobileapp-moodle/commit/e1b78cbebc97bf37356169774f937fe3e4cb6016). A seção **Integrações usadas pelo app** foi conferida no código dessa revisão. O inventário das rotas do backend, levantado em 19/10/2026 na cópia local de `djangoapp-painel_ava`, foi preservado como referência histórica. Não foram feitas requisições aos serviços em produção.

## Integrações usadas pelo app

**SUAP** (`https://suap.ifrn.edu.br`) autentica a conta. **Painel AVA** (`https://ava.ifrn.edu.br`) fornece a sessão do Painel, perfil, diários e progresso. **Moodle** entrega o conteúdo do curso no [Acadêmico](https://academico.ava.ifrn.edu.br) ou no [Presencial](https://presencial.ava.ifrn.edu.br), conforme o ambiente do card. Os dois consultam o mesmo Painel, mas têm sessões Moodle próprias. O AVA Aberto aparece no inventário do backend; isso não confirma abertura nativa nesse ambiente.

### Entrada principal e alternativas do Painel

| Método e caminho no Painel | Papel no aplicativo |
|---|---|
| `GET /auth/mobile/capability/` | Verifica a disponibilidade do login mobile. Nem toda falha aciona o caminho alternativo; timeout e HTTP 5xx têm tratamento próprio. |
| `GET /auth/mobile/start/` | Abre o login SUAP no navegador do sistema com `state` e desafio PKCE (S256). É navegação, não consulta de dados. |
| `POST /api/v2/mobile-auth/exchange/` | Troca o código de retorno pela sessão mobile do Painel. Envia `code`, `state` e `verifier`; não envia a senha do SUAP. |
| `GET /api/v2/mobile-auth/bootstrap/` | Usa Bearer para obter os dados iniciais do Painel, incluindo perfil e diários. |
| `GET /api/v2/usuario/info/` | Consulta de perfil com Bearer no caminho mobile ou cookie no caminho web. |
| `GET /api/usuario/info/` e `GET /usuario/info/` | Alternativas de perfil no caminho web. |
| `GET /api/v1/diarios/` | No caminho web, lista salas com cookie de sessão. O cliente pede `situacao=inprogress` e pagina com `page_size=100`. |
| `GET /api/v1/progresso/` | Complemento opcional dos cards no caminho web. A falha nessa consulta não invalida a lista de diários. |
| `POST /curso/{id_ambiente}/{id_curso}/enrol/` | Autoinscrição com sessão web e proteção CSRF. Depois, o app consulta os diários novamente. |

O caminho web alternativo abre o Painel, passa pelo OAuth do SUAP e usa o retorno web `/authenticate/?code=…` antes da consulta autenticada por cookie. Também admite a origem `https://painel.ead.ifrn.edu.br`, sem presumir que as duas origens tenham os mesmos endpoints disponíveis. `POST /api/v1/authenticate/` está na configuração e em diagnóstico, mas **não é a rota usada pelo botão Entrar no AVA**. As rotas de JWT direto do SUAP e as consultas de ensino, listadas adiante, não substituem o OAuth nem a listagem do Painel.

Fontes: [entrada SUAP](../../services_mobile/suap-entry.service.ts), [configuração do Painel](../../services_mobile/painel-ava.config.ts), [sessão web e autoinscrição](../../services_mobile/painel-ava.service.ts) e [paginação e progresso](../../services_mobile/painel-courses.ts).

### Abertura do curso nos AVAs Moodle

O app usa o ambiente do card para selecionar a instância e valida ou reaproveita a sessão Moodle daquele host. Ao relacionar dados entre sistemas, use **ambiente + ID do curso**: o mesmo ID pode existir no Acadêmico e no Presencial.

| Tipo | Endpoint ou exemplo |
|---|---|
| Configuração pública do Moodle | `tool_mobile_get_public_config` em `/lib/ajax/service-nologin.php`, antes da sessão Moodle. |
| Navegação web de SSO | `/auth/suap/login.php` no Moodle de destino, com a URL de lançamento indicada pelo site. O padrão do núcleo é `/admin/tool/mobile/launch.php`. |
| API nativa do Moodle | `POST /webservice/rest/server.php?moodlewsrestformat=json` no host do curso. `wsfunction` seleciona a operação, como `core_enrol_get_users_courses`, `core_course_get_contents` ou `core_completion_get_activities_completion_status`. |
| Rotas internas do aplicativo | `/login/painel` e `/login/moodle-open-course`. Não são endpoints remotos. |

Exemplos adicionais: professores por `theme_ifrn_dsgov_get_teacher_data`, com alternativas como `core_enrol_get_enrolled_users`; calendário por `core_calendar_get_calendar_monthly_view`. Esta lista não é o catálogo completo do Moodle Mobile.

Fontes: [abertura de curso e sessão](../../services_mobile/moodle-site.service.ts), [professores](../../painel/painel-course-teachers.ts), [calendário](../../academic-calendar/calendar-data.service.ts), [transporte Moodle](../../../core/services/ws.ts) e [conteúdo e conclusão](../../../core/features/course/services/course.ts).

## Inventário histórico do backend do Painel

As próximas tabelas registram as rotas encontradas no backend em 19/10/2026. Uma rota aparecer aqui **não confirma que o app a chame nem que esteja implantada**. Isso vale, por exemplo, para preferências, favoritos, notificações, conversas, backup e consultas de tipo de sala.

### Cursos dos ambientes Presencial, Acadêmico e AVA Aberto

Base do Painel: `https://ava.ifrn.edu.br`.

Os ambientes usam a mesma rota de consulta: `GET /api/v1/diarios/`. O campo `ambiente` de cada curso identifica seu ambiente, e `viewurl`, quando fornecido, indica a URL do curso no Moodle.

O filtro `ambiente` recebe o **ID numérico cadastrado no backend**, e não o nome do ambiente. Sem esse filtro, o backend consulta os ambientes cadastrados. Os IDs reais devem ser obtidos da resposta; não foram presumidos neste documento.

### API v1

Acrescente as rotas abaixo à base `https://ava.ifrn.edu.br`.

| Método | Endpoint | Função |
|---|---|---|
| GET | `/api/v1/diarios/` | Lista cursos, diários e salas dos ambientes |
| GET | `/api/v1/progresso/` | Consulta progresso dos cursos |
| GET | `/api/v1/atualizacoes_counts/` | Retorna contadores de atualizações; a implementação consultada retorna valores vazios/zero |
| GET | `/api/v1/set_favourite/` | Altera favorito |
| GET | `/api/v1/set_visible/` | Altera visibilidade |
| GET | `/api/v1/set_user_preference/` | Salva preferência |
| POST | `/api/v1/authenticate/` | Autenticação |
| POST | `/api/v1/verify/` | Verifica token |
| GET | `/api/v1/backup/baixar/{arquivo_id}/` | Redireciona para download de backup do usuário |

Algumas rotas também declaram suporte a OPTIONS para negociação HTTP/CORS.

#### Parâmetros de GET /api/v1/diarios/

| Parâmetro | Uso |
|---|---|
| `ambiente` | ID numérico do ambiente; omitido ou vazio consulta todos |
| `situacao` | Situação, como `inprogress`, `future`, `past`, `favourites` ou `allincludinghidden` |
| `semestre` | Filtra semestre |
| `disciplina` | Filtra disciplina |
| `curso` | Filtra curso |
| `q` | Pesquisa por texto |
| `page` | Número da página; padrão da rota: 1 |
| `page_size` | Quantidade por página; padrão da rota: 9 |

A assinatura da rota também recebe `ordenacao`, mas a implementação consultada não encaminha esse parâmetro ao serviço de consulta.

Exemplo para cursos em andamento de todos os ambientes:

```text
https://ava.ifrn.edu.br/api/v1/diarios/?situacao=inprogress&page=1&page_size=100
```

A resposta contém listas como `diarios`, `coordenacoes`, `praticas`, `autoinscricoes` e `reutilizaveis`, além de opções de filtros. É necessário considerar a paginação para carregar a listagem completa. `autoinscricoes` é uma vitrine de cursos disponíveis para inscrição, não necessariamente cursos em que o usuário já está matriculado.

#### Parâmetros de GET /api/v1/progresso/

- `ambiente`: ID numérico do ambiente, opcional.
- `cursos`: IDs Moodle separados por vírgula, opcional.

Exemplo com valores ilustrativos:

```text
https://ava.ifrn.edu.br/api/v1/progresso/?ambiente={id_ambiente}&cursos=123,456
```

A resposta usa o envelope `progresso`. Cada item recebe `ambiente_id`. Para associar progresso a curso, deve-se considerar ambiente + ID do curso: o mesmo ID pode existir em Moodles diferentes.

#### Outras entradas da API v1

| Endpoint | Entradas |
|---|---|
| `/api/v1/set_favourite/` | Query: `ava`, `courseid`, `favourite` |
| `/api/v1/set_visible/` | Query: `ava`, `courseid`, `visible` |
| `/api/v1/set_user_preference/` | Query: `category`, `key`, `value`; `username` opcional |
| `/api/v1/authenticate/` | JSON: `username`, `password` |
| `/api/v1/verify/` | JSON: `token` |

### API v2 — presente no código

Base: `https://ava.ifrn.edu.br/api/v2`.

A presença destas rotas no código não garante que a versão implantada no servidor já as disponibilize.

| Método | Endpoint relativo à base v2 | Função |
|---|---|---|
| POST | `/token/pair/` | Obtém tokens |
| POST | `/token/refresh/` | Renova token |
| POST | `/token/verify/` | Verifica token |
| POST | `/token/revoke/` | Revoga token |
| GET | `/usuario/info/` | Dados do usuário |
| GET | `/usuario/preferencia/` | Consulta preferências |
| PATCH | `/usuario/preferencia/` | Atualiza preferências |
| GET | `/sala/tipo/` | Lista tipos de sala |
| GET | `/sala/tipo/quantidades/` | Quantidades por tipo |
| GET | `/sala/tipo/{ava_ou_tipo}/` | Consulta tipo ou ambiente |
| GET | `/sala/tipo/{tipo}/{ava}/` | Lista salas por tipo e ambiente |
| GET | `/sala/progresso/{ava}/{ids}/` | Progresso das salas |
| PATCH | `/sala/favorito/{ava}/{id_sala}/` | Altera favorito |
| PATCH | `/sala/visivel/{ava}/{id_sala}/` | Altera visibilidade |
| GET | `/notificacao/` | Resumo de notificações |
| GET | `/notificacao/{ava}/` | Notificações do ambiente |
| GET | `/notificacao/{ava}/{ids}/` | Consulta notificações específicas |
| PATCH | `/notificacao/{ava}/{ids}/` | Altera estado de leitura |
| GET | `/conversa/` | Resumo de conversas |
| GET | `/conversa/{ava}/` | Conversas do ambiente |
| GET | `/conversa/{ava}/{ids}/` | Consulta conversas específicas |
| PATCH | `/conversa/{ava}/{ids}/` | Altera estado de leitura |

#### Corpos JSON da API v2

| Operação | Campos |
|---|---|
| POST `/token/pair/` | `username`, `password` |
| POST `/token/refresh/` | `refresh` |
| POST `/token/verify/` | `token` |
| POST `/token/revoke/` | `token` |
| PATCH `/usuario/preferencia/` | `zoom`, `configuracao` |
| PATCH `/sala/favorito/{ava}/{id_sala}/` | `favorite` (booleano) |
| PATCH `/sala/visivel/{ava}/{id_sala}/` | `visible` (booleano) |
| PATCH `/notificacao/{ava}/{ids}/` | `is_read` (booleano) |
| PATCH `/conversa/{ava}/{ids}/` | `is_read` (booleano) |

Os tipos reconhecidos pela rota `/sala/tipo/{ava_ou_tipo}/` são `inicio`, `diario`, `coordenacao`, `laboratorio`, `autoinscricoes` e `backup`. Os parâmetros da v2 não devem ser confundidos automaticamente com os IDs numéricos do filtro `ambiente` da v1.

### Rotas web do Painel

Base: `https://ava.ifrn.edu.br`.

Estas são rotas web, não necessariamente APIs que retornam JSON.

| Método usado | Rota | Função |
|---|---|---|
| GET | `/` | Painel principal |
| GET | `/curso/{id_ambiente}/{id_curso}/` | Detalhes do curso |
| POST | `/curso/{id_ambiente}/{id_curso}/enrol/` | Autoinscrição |
| POST | `/curso/{id_ambiente}/{id_curso}/unenrol/` | Cancela inscrição |
| GET | `/diario/{id_ambiente}/{id_diario}/checkgrades/` | Conferência de notas |
| GET | `/change_theme/{theme}/` | Troca tema |
| POST | `/settings/menu-position/` | Altera posição do menu |
| GET | `/set_tour_completed/` | Marca apresentação como concluída |
| GET | `/get_tour_status/` | Consulta estado da apresentação |

As operações web dependem da sessão e, conforme a operação, de proteção CSRF. As rotas de inscrição, cancelamento de inscrição e posição do menu exigem POST no código consultado.

## API do SUAP referenciada pelo app

Base: `https://suap.ifrn.edu.br`.

Esta seção lista referências encontradas no aplicativo, incluindo tentativas de compatibilidade. Não representa toda a API do SUAP nem confirmação de que todas as rotas estão disponíveis.

| Método | Endpoint |
|---|---|
| POST | `/api/token/pair` |
| POST | `/api/token/refresh` |
| POST | `/api/token/verify` |
| GET | `/api/rh/eu/` |
| GET | `/api/v2/minhas-informacoes/meus-dados/` |
| GET | `/api/minhas-informacoes/meus-dados/` |
| GET | `/api/ensino/meus-periodos-letivos/` |
| GET | `/api/ensino/diarios/{semestre}/` |
| GET | `/api/ensino/meus-diarios/{ano_letivo}/{periodo_letivo}/` |
| GET | `/api/ensino/meus-diarios/` |
| GET | `/api/ensino/minha-turma-virtual/{id}/` |
| GET | `/api/ensino/diarios/{id}/aulas/` |
| GET | `/api/ensino/diarios/{id}/materiais/` |
| GET | `/api/ensino/diarios/{id}/topicos/` |
| GET | `/api/ensino/diarios/{id}/trabalhos/` |
| GET | `/api/ensino/diarios/{id}/professores/` |

Referência de documentação indicada no código do app: https://suap.ifrn.edu.br/api/docs/

## Fontes e limites do levantamento

Backend local consultado no levantamento de 19/10/2026 (não revalidado nesta revisão do cliente):

- `src/painel/v1/api.py`
- `src/painel/v1/services.py`
- `src/painel/v2/api.py`
- `src/painel/v2/schemas.py`
- `src/backup/api.py`
- `src/painel/urls.py`
- `src/painel/views.py`
- `src/urls.py`

Arquivos de referência do levantamento original (além das fontes da revisão acima):

- `src/MoodleIFRN/services_mobile/painel-ava.config.ts`
- `src/MoodleIFRN/services_mobile/auth.service.ts`
- `src/MoodleIFRN/mobilemoodle/core_mobile/api-suap.ts`

Repositório informado: https://github.com/suap-ava-suite/djangoapp-painel_ava

Escopo: integrações identificadas no aplicativo mais a referência histórica da API v1/v2 e das rotas web do Painel. Não é um catálogo completo dos servidores, do Moodle Mobile ou das dependências Django.
