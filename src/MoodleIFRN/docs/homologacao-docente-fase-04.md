# Fase 04 — perfil, edição e uso dos recursos nativos

20/12/2026, feat/ifrn-teacher-native-features em e22ec967a, alterações locais da Fase 03 preservadas. Release a2704887d intacta.

## Perfil da disciplina

Em LAB-A → foto → Modo de edição, o interruptor exibe Conteúdos e Configurações. O estado fica no cabeçalho do curso. O servidor continua decidindo o acesso. CoreCourses.getUserAdministrationOptions usa ONLY_NETWORK ao abrir o perfil e antes de abrir cada destino. A opção update controla a exibição. Troca de site, usuário ou curso, fechamento do modal e destruição invalidam consultas anteriores. Sem autorização confirmada, o menu normal permanece. Não inferir acesso a partir da matrícula ou do nome do papel.

O site de laboratório não oferece core_course_edit_module, core_course_edit_section, core_courseformat_update_course nem core_course_update_courses no catálogo móvel consultado. Moodle Web exige confirm_sesskey() em course/view.php para mudar o modo real. O interruptor controla os atalhos. CoreOpener abre /course/view.php?id ou /course/edit.php?id no site ativo. Conferir a identidade no navegador antes de editar, ativar a edição no Moodle Web e respeitar as permissões da página. A confirmação nativa de Configurações mostrou o destino correto para o curso 2 e foi cancelada. Nenhuma alteração acadêmica por esse caminho.

## LAB-A e contas de teste

| Conta | update | Notas da turma | Relatório / gestão de quiz | Listagem de grupos | Gestão de anotações do curso |
|---|---|---|---|---|---|
| prof-completo | sim | sim | sim / sim | 2 | sim |
| prof-editor | sim | sim | sim / sim | 2 | sim |
| prof-gerente | sim | sim | sim / sim | 2 | sim |
| prof-tutor | não | sim | sim / não | recusada | sim |
| prof-coordenador | não | sim | sim / não | 2 | sim |
| aluno-lab | não | não | não / não | recusada | recusada |

Respostas oficiais de core_course_get_user_administration_options, gradereport_user_get_access_information, mod_quiz_get_quiz_access_information, core_group_get_course_groups e core_notes_get_course_notes. Consultas de contexto no laboratório. Não extrapolar para outras disciplinas. Todos listaram seis participantes. Fórum 6 autorizou iniciar e responder para as seis contas, mas fixar e editar/excluir publicações alheias somente para as cinco docentes conforme mod_forum_get_forum_access_information.

## Operações e evidências

| Recurso | Validação | Limite |
|---|---|---|
| Perfil e seletor | APK final, controle visível em prof-completo, ligado com dois links e desligado sem links. Ausente em aluno-lab. Retorno à conta cumulativa | SUAP e edição no navegador pendentes |
| Assign e troca de conta | APK da Fase 03 durante a Fase 04. prof-completo deixou 89 offline em LAB-A, tarefa 9. Após sair offline, prof-tutor gravou 90 via mod_assign_save_grade. aluno-lab entrou no Android e viu 90 e o feedback do tutor, sem o formulário docente. Ao voltar para prof-completo, o Assign avisou que descartou a alteração local em conflito. Releitura no aparelho e mod_assign_get_submission_status confirmaram 90 | Não há mesclagem dos comentários. A revisão offline antiga é perdida por decisão nativa. Troca sem conflito e múltiplos AVAs reais pendentes |
| Participantes, perfil, notas pessoais | Perfil de aluno aberto, aluno somente com relatório próprio e geral | Sem gestão de matrícula |
| Anotações e mensagens | Tela de notas vazia, opção de inclusão e conversa individual com campo de texto | Sem envio ou publicação |
| Anexo | Fase 04 Assign, fase04-entrega.txt de 50 bytes, toque encaminhou ao seletor Android | Sem validação de hash ou leitura externa |
| Fórum e questionário | Abertura do fórum de grupos separados vazio, questionário com prévia | Sem moderação, tentativa ou correção manual nesta rodada |
| Competências e conclusão | Aba de competências abriu vazia. Serviços de competências e status de conclusão sem itens | Sem validação de lançamento de competência ou conclusão |
| Calendário e notificações | Rotas nativas abertas no Pixel, inclusive notificações pelo cabeçalho | Sem edição de evento ou entrega push |

## Reprodução

APK debug de laboratório em D:/MoodleIFRN-ProfessorLab/builds/fase04/ifrn-lab-fase04.apk, SHA-256 C8812E2BB768020A333C0612D7311DEA8CDC32D4ABDE1A751491D304D450DBDC, 44.110.529 bytes. Assinatura v2 conferida. Pacote br.edu.ifrn.moodle.professorlab 5.2.1 (52100). Capturas na subpasta evidencias. Interações de anexo, fórum e quiz ocorreram na primeira compilação antes do ajuste de espaçamento. O seletor, a conta estudante, notificações, calendário e competências foram conferidos na final. A cópia isolada fase03-visual mantém isLabSite, retorno /ifrn-lab e endereço http://10.0.2.2:8084 exclusivamente para o emulador. Não distribuir como build institucional.

Arquivos de aplicação em moodle-course/course-header.ts, .html e .scss. Testes em tests/course-header.test.cjs. Recorte course-header, teacher-native-features, teacher-assign-sync e course-grades-report com 37/37. TypeScript, Angular, Gradle e git diff --check aprovados. ESLint com cinco erros anteriores (licença, injeção, duas depreciações e linha longa no idioma). Sem alterações em core, addons, SUAP ou backend. Não houve commit, merge nem push.

## 20/12/2026 — diretriz vigente para professor e administrador

A referência de funcionalidades é a [main de suap-ava-suite/mobileapp-moodle](https://github.com/suap-ava-suite/mobileapp-moodle/tree/0f1057346b766224355f61bd4425d25b2646db33), SHA conferido com git ls-remote. A main declara 5.3.0, a branch feat/ifrn-teacher-native-features usa 5.2.1. A comparação foi feita por leitura, sem atualizar a base nem integrar branches.

A interface IFRN deve manter o Painel e a navegação dos estudantes. Expor apenas operações que tenham implementação no cliente de referência e autorização do Moodle no contexto ativo. A main não contém seletor de perfil administrador/professor nem interruptor de edição de curso na foto. A opção de administração update não comprova a presença desse editor móvel. O interruptor e os atalhos Web experimentais da Fase 04 foram retirados. Não restaurar a experiência antiga a partir das capturas ou da APK anterior. O teste do cabeçalho voltou ao contrato anterior. Mantidas as correções da aba de notas e isolamento de sessão da Fase 03.

- src/core/features/course/services/course-options-delegate.ts resolve os handlers do curso. O serviço de opções administrativas fornece dados de contexto. Não criar um perfil global a partir dele.
- Em src/core/features/grades/services/handlers, course-participants-option.ts e course-option.ts diferenciam a lista da turma do relatório próprio via canViewAllGrades. src/core/features/user/services/handlers/course-option.ts trata participantes.
- Assign e sua fila offline, fórum, questionário, notas, competências e conclusão devem seguir os módulos e handlers do aplicativo. A versão instalada do LMS e os serviços autorizados limitam as ações. O painel diagnóstico de professor-lab é exclusivo do ambiente de testes e seus controles extras foram retirados da tela da nova cópia de build.
- 37/37 testes focados de cabeçalho, recursos docentes, sincronização e relatórios. TypeScript sem emissão aprovado. Sem SUAP docente homologado, sem alterações em core, addons ou release. Sem commit, merge ou push.

**Conferência no Pixel_4_2 em 20/12/2026.** APK de laboratório `D:/MoodleIFRN-ProfessorLab/builds/fase04-nativo/ifrn-lab-fase04.apk`, 44.109.891 bytes, SHA-256 `956ee91076e5d19e6c2ed8f538f888aaa91be0b0f4971ffc19dc8c7d1e55c23d`, assinatura v2 verificada, pacote `br.edu.ifrn.moodle.professorlab` 5.2.1 (52100). Atualização com dados preservados. Na WebView com prof-completo, LAB-A abriu, perfil sem chave de edição, aba Grades com Notas da turma e Minhas notas gerais. Retorno ao Painel com vínculo Ministrada. Capturas `ifrn-f04-nativo-{painel,perfil,notas}.png` junto à APK. Escopo desta verificação limitado à navegação e visibilidade no laboratório. Permanecem pendentes a homologação SUAP e os testes de conflito e troca de conta com avaliação offline pendente.

## 21/12/2026 — Notas e recursos nativos

Em feat/ifrn-teacher-native-features, base e22ec967a, o relato docente indica lentidão e quebra em Notas. O observador de course-header.ts recalculava a rolagem em cada atualização de linha. Em teacher-native-features.test.cjs, 20 inserções assíncronas passaram de 20 a zero sincronizações do cabeçalho. A mudança de visibilidade da aba ainda dispara uma. A lista de participantes, o relatório individual e o Assign continuam nativos. O teste não comprova a causa da quebra no aparelho. Recorte de cabeçalho, recursos docentes, notas e Assign com 38/38. TypeScript aprovado.

O Gradle anterior concluiu com sucesso em gradle-retomada.log. A APK SUAP 00D237B2DA5EE1CF498933A5DC63485408C72D5FB4C732ADA1B8324DA4D62296 contém o seletor e mod_assign_submit_grading_form, mas antecede este ajuste. ADB sem dispositivos nesta rodada. Pendente reproduzir a sequência turma → pessoa → voltar, com lista extensa, e conferir arquivos no aparelho. Preservar a conta instalada pelo usuário. Sem commit ou publicação.

## 21/12/2026 - Conferencia DSGOV para o coordenador

APK debug SUAP D:/MoodleIFRN-ProfessorLab/builds/docente-suap-20261221/IFRN-docente-SUAP-notas.apk, 50.636.626 bytes, SHA-256 FB2A24EE59BF5448E7FEBDBE0E052F85DDB4EFC89457B587BF965C60B37D19EF. Gradle e assinatura v2 aprovados. Pacote com.moodle.moodlemobile 52100 com filtro de mutacoes, seletor de notas e cores #1351b4 e #0c326f. Pixel_4_2 abriu Marketplace e Continuar no AVA. Sem login institucional. Na APK anterior de laboratorio, prof-completo abriu turma e boletim, voltou ao Painel. Cor ativa #0c326f. Tabela 392 px em viewport de 392 px. Capturas dsgov-entrada, dsgov-notas e dsgov-individual junto ao pacote. Alguns textos em ingles no laboratorio. Recorte Node 54/58 antes e 58/58 depois de normalizar apenas a leitura CRLF nos testes course-menu-dsgov-colors e quiz-dsgov-colors. Moto G20 desconectado. Pendente instalar o build e validar as turmas reais e o desempenho do coordenador. Sem commit.

## Atualizacao do Moto G20 em 21/12/2026

Codigo em a43a42f81. Com autorizacao do responsavel, a instalacao com certificado diferente foi removida e substituida pelo pacote SUAP 52100. SHA-256 no aparelho igual ao arquivo FB2A24EE59BF5448E7FEBDBE0E052F85DDB4EFC89457B587BF965C60B37D19EF. Cordova ativo e rota /login/marketplace-ifrn confirmada na WebView. Login e desempenho de Notas com o coordenador ainda dependem de teste presencial.
