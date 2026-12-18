# AVA Aberto — prova de conceito parcial

18/12/2026 · feature/ava-aberto · base a2704887d · sem integração à release

**Ocorrência registrada, sem investigação adicional a pedido do usuário.** Após entrar pelo SUAP no AVA Aberto, o usuário relatou que cursos nos quais se inscreveu por Autoinscrição no AVA institucional não apareceram no celular nem no PC. Causa indeterminada. Sem alteração de conta, matrícula ou servidor.

## Autenticação

| Método | Teste local do helper Moodle com navegador e retorno simulados | Web | Sessão nativa real |
|---|---|---|---|
| SUAP | Aprovado, navegador externo | Acesso confirmado pelo usuário no Brave | Bloqueada |
| Google | Aprovado, navegador externo solicitado | Não executado | Bloqueada |
| Microsoft | Aprovado, navegador externo solicitado | Não executado | Bloqueada |
| Usuário e senha | Aprovado, abertura incorporada conforme tipo 3 | Não executado | Bloqueada |

O Moto G20 resolveu o esquema moodlemobile para a APK anterior. A abertura da página web por USB não executou o lançamento móvel. Sem nova instalação. Retorno ao app, consentimento Google, perfil, persistência e cancelamento reais ainda dependem de uma versão experimental com roteamento isolado. Nenhuma validação iOS nesta fase.

## Evidências locais

- `ava-aberto/aberto-lab.ts` recebe uma sessão já ativada pelo Moodle. Confere tentativa, site HTTPS, perfil e usuário. Usa fetchSiteInfo e CoreCourses.getUserCourses com ONLY_NETWORK (core_enrol_get_users_courses). Adapta inscrições, progresso e imagens do próprio site sem query ao modelo do painel. Revalida antes de openNativeCourse. Sem rota de entrada, persistência própria ou API de diários.
- `tests/ava-aberto-lab.test.cjs` passou em 10/10 casos. Métodos do helper extraídos do núcleo, assinatura sintética, retorno inválido ou repetido, perfis simulados A/B/A, troca de contexto, falha de rede, cancelamento, rota por ID e recarga. O teste da rota simula o navegador Ionic. Voltar físico, isolamento de cache persistente e recuperação após reinício real não executados.
- Regressões Node aprovadas em 100/100 casos nas suítes course-opening-recovery, painel-native-course, course-sso-browser, course-oauth-recovery, course-saved-session, session-cleanup e suap-mobile-auth-handoff. TypeScript e Angular Compiler com --noEmit em tsconfig.app.json e ESLint dos dois arquivos aprovados.
- SSH reconhece a chave ED25519 conferida com a publicação do GitHub. Acesso ao repositório bloqueado por Permission denied (publickey). Catálogo público permanece com Access denied conforme a Fase 01.

Antes da Fase 03, validar em ambiente isolado o retorno autenticado, cursos e navegação para o mesmo painel. Proposta futura sujeita a autorização — associar o contexto à tentativa antes do lançamento, validar a origem HTTPS antes de ativar o site e ligar o modelo ao painel compartilhado com retorno explícito. Sem build, commit, merge ou push.

## Continuação em 18/12

O laboratório passou a exercitar a decodificação de deep links de teste com os métodos reais de CoreCustomURLSchemes e CoreLoginHelper nos quatro caminhos. A ativação de CoreSites permanece simulada. Não foi registrado outro consumidor de APP_LAUNCHED_URL. O inicializador initialize-urlscheme.ts já envia o retorno ao núcleo. Um segundo consumidor poderia disputar a mesma tentativa.

Dois testes falharam antes da correção em aberto-lab.ts. Após observar logout ou perfil divergente, o adaptador podia voltar a aceitar o vínculo anterior se os dados voltassem a coincidir. Agora invalida apenas o vínculo atingido e exige nova conclusão de login.

Rodada final de 10 suítes, 215 casos distintos aprovados. São 16 do laboratório, 100 das sete regressões acima, 53 de session-attempt-contract e 46 de session-persistence-adapter. Na primeira execução, o caso 37 da última suíte recebeu saída vazia do processo SQLite no sandbox. A repetição da suíte fora dele passou sem alteração de código. TypeScript, Angular Compiler, ESLint e git diff --check aprovados.

USB disponível. Nenhum login móvel real nesta rodada. Para validar o retorno no aparelho, preparar uma versão de laboratório isolada com pacote e esquema de retorno exclusivos, verificar aceitação pelo servidor e obter autorização antes da instalação. Manter a APK atual e sua sessão. Não iniciar Fase 03.
