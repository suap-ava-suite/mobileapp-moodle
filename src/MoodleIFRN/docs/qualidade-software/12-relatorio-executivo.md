# 12 — Relatório Executivo da Auditoria de Qualidade de Software

**Aplicativo:** Moodle IFRN Mobile (`suap-ava-suite/mobileapp-moodle`)  
**Branch / Revisão:** `release/2.0.1` · `c39deb2c5` (base Moodle Mobile `5.2.1`, Angular `20.3.18`, Ionic `8.8.1`, Cordova)  
**Data:** 11/12/2026

---

## 1. Parecer Executivo (Veredito de Prontidão para Produção)

**Veredito atual: NÃO PRONTO PARA PUBLICAÇÃO EM PRODUÇÃO (NO-GO).**

O aplicativo apresenta avanços sólidos de engenharia na `release/2.0.1` — Painel Angular nativo rápido e com tipagem TypeScript estrita (`0` `any` em 82 arquivos), PKCE S256 com CSPRNG, proteção recente contra corrida de cursos com mesmo ID em AVAs distintos (`55b02a325`), tratamento de cancelamentos WKWebView no iOS (`c39deb2c5`) e foco acessível nas gavetas do Painel (`e517ab8ed`).

Contudo, a auditoria comprovou **6 problemas P0 (Críticos)** e **16 problemas P1 (Altos)** que impedem a publicação segura nas lojas e para uso massivo pelos estudantes do IFRN:

1. **Bloqueador absoluto de lojas (`AUD-P0-01`):** O aplicativo ainda utiliza o identificador oficial da Moodle HQ (`com.moodle.moodlemobile`, `moodlemobile://`, política de privacidade `moodle.net`) e credenciais Firebase vazias/placeholder — resultando em rejeição nas lojas, colisão com o app Moodle oficial e push notifications inoperantes.
2. **Bloqueadores críticos de segurança e privacidade (`AUD-P0-02`, `AUD-P0-03`, `AUD-P0-04`, `AUD-P1-05` a `AUD-P1-09`):**
   - Cookies do `InAppBrowser` persistem após o logout, permitindo que um segundo usuário abra "Perfil no SUAP" ou execute autoinscrição autenticado na sessão do usuário anterior.
   - `wstoken`/`filesAccessKey` do Moodle (via `fixPluginfileURL`) e JWTs/CPF/PII (LGPD) são gravados em texto plano no `localStorage`.
   - Android permite tráfego HTTP cleartext global (`cleartextTrafficPermitted="true"`), `AndroidInsecureFileModeEnabled="true"`, allowlist `*` e CSP permissiva; `npm audit --omit=dev` aponta **73 vulnerabilidades em produção** (incluindo bypasses de sanitização XSS no Angular `20.3.18`).
3. **Travamentos funcionais e quebra de compatibilidade (`AUD-P1-01` a `AUD-P1-04`, `AUD-P1-13`):**
   - Pressionar Voltar no Android durante a verificação de sessão de um curso prende o usuário em um overlay infinito sem botão Cancelar.
   - O Calendário do Painel AVA não consegue abrir atividades diretas do Moodle (`mod_*`).
   - Erro em `commit()` após callback PKCE congela o Marketplace em silêncio.
   - `AbortSignal.timeout(2500)` quebra o fallback de login em iOS `16.0–16.3` (versões oficialmente declaradas como suportadas).
4. **Não conformidade severa em i18n e Acessibilidade WCAG 2.2 AA (`AUD-P0-05`, `AUD-P0-06`, `AUD-P1-15`, `AUD-P1-16`):**
   - 100% das telas IFRN ignoram o idioma Inglês (`en`), gerando interface híbrida ("Portuglish"), e builds padrão sem `assets/lang/pt-br.json` podem reverter telas do Moodle para inglês ao recarregar plugins de site.
   - `maximum-scale=1.0` bloqueia pinch-to-zoom, modos de acessibilidade dessincronizam entre Painel e Curso com dupla filtragem CSS quebrando `position: fixed`, e há múltiplas falhas matemáticas de contraste (`1,07:1`–`4,35:1`) e alvo clicável sub-24px (`22,9 px`).
5. **Gargalos de desempenho em escala e risco de manutenção (`AUD-P1-10` a `AUD-P1-12`, `AUD-P1-14`):**
   - Cascata HTTP N+1 sequencial sem cache para docentes a cada retorno ao Painel, bundle inicial de `5,42 MB` acima do budget (`5,00 MB`) com `2.840` arquivos mortos de `mobilemoodle` no pacote, 4 componentes de curso rodando `new URL()` em todo tick de Change Detection, 6 arquivos de `src/core`/`src/addons` sem automação de patch e CI cobrindo apenas 13 de 88 suítes (deixando 9 suítes falhando sem alerta).

---

## 2. Quadro de Indicadores Medidos

| Indicador | Medição real | Meta recomendada para produção |
|---|---:|---:|
| Problemas **P0 / P1 / P2 / P3 / P4** | **6 / 16 / 10 / 4 / 2** (38 totais) | **0 P0 / 0 P1** |
| Suítes Node IFRN (`src/MoodleIFRN/tests/`) | **79/88** arquivos OK (`677/691` subtestes, 9 arquivos falhando) | **100% aprovados e executados no CI** |
| Suíte Jest (núcleo Moodle) | **41/48** suítes OK (`229/240` testes; 0 testes IFRN) | **100% aprovados** com `gulp lang` |
| Cobertura Jest real em `src/MoodleIFRN/` | **0,35%** linhas · **0,04%** branches | **>= 70%** linhas/branches em `services_mobile/`, `navigation/` e `painel/` |
| `tsc --noEmit` / `ngc --noEmit` / `sass` | **0 erros** | **0 erros** |
| ESLint em `src/MoodleIFRN/` | `454` erros / `455` avisos (209 arquivos) | **0 erros funcionais** (promises, unused, console em prod) |
| Bundle inicial de produção (`ng build`) | **5,42 MB** (`main.js` 4,21 MB; `styles.css` 0,88 MB) | **<= 5,00 MB** (sem `mobilemoodle/static/vendor/` morto) |
| `npm audit` (total / `--omit=dev`) | **100** (5C/24H) / **73** (2C/15H) | **0 críticas / 0 altas de runtime** (`@angular/* >= 20.3.36`) |
| Validação em **iPhone físico** | **Pendente** (apenas simulador iOS 26.3.1) | **Obrigatória** antes da App Store |

---

## 3. Limitações Desta Auditoria

- Nenhuma execução foi realizada em **iPhone físico** ou **Android físico** nesta sessão (11/12/2026); portanto, tempos reais de cold start, consumo real de RAM/CPU em WebView/WKWebView, comportamento efetivo de **TalkBack** e **VoiceOver**, notificações push reais, Android 16 (páginas de 16 KB) e comportamento em rede móvel real permanecem como validações obrigatórias em aparelho.
- Não foram executados testes invasivos contra os servidores de produção do SUAP ou AVA IFRN.
- A infraestrutura atual de testes Node (`vm.runInNewContext`) impede a coleta automática de cobertura V8 sobre os arquivos `.ts` de `src/MoodleIFRN/`.

---

## 4. Critérios Objetivos de Aceitação para Publicação (Go / No-Go)

O Moodle IFRN Mobile só deve ser aprovado para publicação em Google Play e App Store quando **todos** os critérios abaixo forem comprovadamente atendidos:

1. **Zero achados P0 e P1 abertos**, com testes de regressão automatizados comprovando falha antes e aprovação depois para cada correção.
2. **Identidade institucional e push configurados:** Package ID / Bundle ID próprios do IFRN, política de privacidade institucional, deep link sem colisão com `com.moodle.moodlemobile` e Firebase Android/iOS reais validados com notificação push entregue em aparelho físico.
3. **Segurança e LGPD validadas:** Isolamento completo de cookies/sessão do InAppBrowser em troca de conta no Android e iOS; zero `wstoken`, JWT ou CPF em texto plano no `localStorage`; `cleartextTrafficPermitted="false"`; `AndroidInsecureFileModeEnabled="false"`; Angular atualizado (`>= 20.3.36`) sem CVEs críticas/altas de runtime; logs de produção silenciados.
4. **CI confiável e integridade de patches:** 100% das suítes Node IFRN (88/88) verdes no CI, cobertura automatizada mensurável habilitada para `src/MoodleIFRN/`, e 100% das alterações em `src/core/` e `src/addons/` cobertas por `patch-moodle-ifrn.js` / manifestos versionados.
5. **Desempenho validado:** Bundle inicial `<= 5,00 MB`, remoção dos ~2.840 arquivos mortos de `mobilemoodle`, eliminação da cascata N+1 de docentes e confirmação em aparelho físico sem crescimento anômalo de memória após 20 ciclos Painel ↔ Cursos.
6. **Acessibilidade WCAG 2.2 AA e i18n confirmados:** Pinch-to-zoom liberado, contraste `>= 4,5:1` (texto) e `>= 3,0:1` (UI), alvos `>= 24 px` (ideal `44 px`), alternância completa PT-BR ↔ EN sem textos misturados e validação física com **TalkBack (Android)** e **VoiceOver (iOS)**.
7. **Validação física completa nas duas plataformas:** Execução do checklist ponta a ponta (Marketplace → SUAP → Gov.br → Painel → Filtros → Cursos Acadêmico & Presencial → Participantes/Notas/Competências/Atividades → Calendário → Retorno → Troca de conta → Logout) em **Android físico** (incluindo Android 14–16) e **iPhone físico**.
