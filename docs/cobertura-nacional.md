# Quais UFs a consulta cobre?

Verificação de **07/12/2026**, horário de Brasília. Este documento reúne a auditoria inicial do commit `312b780` e a pesquisa posterior que acrescentou `POST /multas/nacional`. A tabela antiga de “DISPONÍVEL / Operacional” não representa o funcionamento comprovado da aplicação. O levantamento distingue implementação, consulta real e requisitos do portal.

A [análise aprofundada](analise-consulta-nacional.md) acrescenta dois positivos reais no DER-PE, valida acervos federais, mede a latência por fonte e documenta três defeitos de concorrência ainda pendentes. Fontes pesquisadas não foram automaticamente integradas à rota.

A [pesquisa de alternativas gratuitas](fontes-gratuitas.md) reúne 62 entradas, com evidências por UF, catálogo JSON e inspeção local. O [pente fino posterior](pente-fino-nacional.md) acrescenta três fontes integradas: SIE-SC, editais do DER-PE e autuações municipais no Diário de Boa Vista/RR. Seus resultados históricos não comprovam saldo atual nem tornam funcionais os handlers legados dos respectivos Detrans.

O coletor do **DETRAN-CE retornou 10 autos** na amostra inicial. A nova rota nacional confirmou **um auto histórico da Goinfra** e integrou fontes limitadas do DER-ES e da SIT-BA. Em MG, DER e Diário Oficial responderam dentro de seus recortes; o extrato estadual exigiu Gov.br. Nenhuma UF recebeu validação de cobertura integral de todos os órgãos autuadores.

A API registra **15 rotas por UF**. As outras 12 retornaram HTTP 404 no servidor da auditoria inicial. CE e Santos/SP têm coletores na rota genérica `POST /multas`, sem rotas `/multas/ce` e `/multas/sp`. A rota `POST /multas/nacional` acrescenta fontes de AM, BA, ES, GO, PE, RR e SC sem criar novas rotas por UF. O Amapá, ausente da tabela de status enviada, está incluído abaixo.

## Situação das 27 UFs

“Validado na amostra” descreve uma execução concreta, sem garantir disponibilidade contínua ou integralidade. “Não validado” significa que a evidência obtida não permite declarar operação. “Sem implementação” se refere a esta aplicação; não afirma indisponibilidade do serviço oficial.

| UF | Situação na aplicação | Evidência de 07/12/2026 e requisitos atuais | Fonte oficial |
| --- | --- | --- | --- |
| AC | Sem implementação | Rota ausente. A entrada de débitos exige Gov.br; consulta posterior não executada. | [Débitos e login](https://www.ac.getran.com.br/site/login.jsp) |
| AL | Legado não validado | GET do endpoint legado `guia_infracoes` falhou com `socket hang up`. O formulário atual abriu com placa/Renavam e reCAPTCHA; nenhuma consulta concluída. | [Consultar veículo](https://www.detran.al.gov.br/veiculos/consulta-veiculo/menu_lateral) |
| AM | Parcial municipal, IMMU Manaus | `/multas/nacional` integra notificações do IMMU, com duas consultas positivas de 5 e 7 autos e saldo desconhecido. O handler legado do Detran continua com falha de domínio; seu formulário atual tem reCAPTCHA. Não há extrato estadual validado. | [IMMU Manaus](https://portalmobilidade.prodam.am.gov.br/), [Detran](https://digital.detran.am.gov.br/site/apps/veiculo/filtroplacarenavam-consultaveiculo.jsp) |
| AP | Sem implementação | Formulário inicial pede placa/Renavam. No pente fino, POST real chegou ao hCaptcha; consulta não concluída. | [Consulta do veículo](https://sisget.detran.ap.gov.br/site/apps/veiculo/consulta/filtro-consulta-veiculo.jsp) |
| BA | Parcial, somente negativo SIT | `/multas/ba` continua ausente. `/multas/nacional` consulta a SIT-BA: cinco amostras tiveram Nada Consta identificado, restrito ao órgão. Formatos positivos ainda não reconhecidos geram erro. O Detran continua autenticado. | [Condutor Online / SIT](https://www.ba.gov.br/infraestrutura/iniciativa/condutor-online), [Detran](https://servicos.detran.ba.gov.br/) |
| CE | Validado na amostra | Coletor integrado ao `/multas`: consulta nova por placa/Renavam retornou 10 autos, com órgão e valores. Não comprova cobertura completa estadual ou nacional. | [Consulta oficial](https://sistemas.detran.ce.gov.br/central/veiculos/detalhamento_servico?codigo=0) |
| DF | Sem implementação | Rota ausente, HTTP 404. A Carta de Serviços orienta área logada; terceiros exigem placa/Renavam. O antigo rótulo “Operacional” estava incorreto para este projeto. | [Carta, página 247](https://sisman.maestro.detran.df.gov.br/visualizar-carta/pdf/?area=28&layout=true#page=247) |
| ES | Parcial histórico, positivo pendente | `/multas/es` continua ausente. `/multas/nacional` consulta editais DER-ES publicados desde 11/05/2015. Cinco consultas reais retornaram vazio explícito; positivo validado somente com fixture. Detran exige Acesso Cidadão/Gov.br. | [Editais DER-ES](https://servicos.der.es.gov.br/notificacoesTransito.aspx), [Detran](https://publicodetran.es.gov.br/ConsultaVeiculo/NovoConsultaVeiculoES.asp) |
| GO | Parcial histórico Goinfra | `/multas/nacional` retornou um AIT confirmado no PDF oficial; outra amostra confirmou ausência de edital. Não informa saldo atual. O handler legado `/multas/go` continua não validado e dependente de credenciais externas, não reutilizadas. | [Multas Goinfra](https://goias.gov.br/goinfra/multas/), [orientação do Detran](https://agencia.go.gov.br/ipva-2026-parcela-de-maio-vence-na-sexta-feira-para-todos-finais-de-placa/) |
| MA | Legado falhou | O coletor lançou `TypeError` ao interpretar a resposta. Pelo diretório oficial, o formulário abre com sessão, placa/Renavam e reCAPTCHA. A falha do coletor não demonstra indisponibilidade geral do portal. | [Diretório oficial](https://www.detran.ma.gov.br/Portal/consulta/Veiculo.xhtml) |
| MG | Parcial, por fonte | DER retornou HTTP 200 com zero autos na amostra; Diário retornou HTTP 200 com zero publicações no período testado. Detran estadual retornou `MG_LOGIN_REQUIRED`. Outros órgãos e períodos não estão cobertos por essas ausências. | [Situação do veículo](https://www.mg.gov.br/servico/consultar-situacao-do-veiculo), [Diário Oficial](https://www.jornalminasgerais.mg.gov.br/) |
| MS | Legado não validado | O controller usa token embarcado, não reutilizado na auditoria. O Detran exige Gov.br ou CPF/senha para débitos e dados do veículo. | [Requisito oficial de login](https://www.detran.ms.gov.br/consulta-sem-login-desconfie-site-oficial-do-detran-termina-em-gov-br-e-pagamentos-so-para-detran-ms/) |
| MT | Sem implementação | Rota ausente. Formulário inicial pede placa/Renavam e carrega reCAPTCHA. A carta também exige CPF/CNPJ pelo site; a etapa posterior não foi executada. | [Formulário](https://www.detran.mt.gov.br/consulte-seu-veiculo), [carta do serviço](https://www.detran.mt.gov.br/servicos?c=10061451&e=82590901) |
| PA | Legado não validado | Rota retorna 400 sem chave 2Captcha. O código espera CAPTCHA de imagem; o formulário atual apresenta Turnstile. Informar uma chave não comprova compatibilidade nem operação. | [Consulta atual](https://www.detran.pa.gov.br/sistransito/detran-web/servicos/veiculos/indexRenavam.jsf) |
| PB | Consulta bloqueada na amostra | POST público com `opcao=C` retornou “Verificação de Segurança”, sem resultado. O coletor legado usa endereço antigo e `opcao=I`, que emite boleto; ele não foi executado. | [Consulta e emissão, opções distintas](https://detran.pb.gov.br/servi%C3%A7os/infra%C3%A7%C3%B5es/consultar-ou-emitir-boleto-de-multas/) |
| PE | Parcial histórico DER-PE | `/multas/nacional` integra autuação e penalidade por período de publicação, até três PDFs. Duas consultas reais identificaram autos em 37,9 s e 13,1 s; uma tentativa expirou em 45 s. Dois positivos foram também reproduzidos em PDFs oficiais salvos. Saldo atual desconhecido; handler legado continua sem validação. | [Editais de autuação](https://www.der.pe.gov.br/transito-menu/notificacao-de-autuacao/1472-2026), [penalidade](https://www.der.pe.gov.br/transito-menu/notificacao-de-penalidade/1375-2026) |
| PI | Legado não validado | Rota retorna 400 sem chave 2Captcha. Código usa CAPTCHA de imagem; formulário atual tem reCAPTCHA e consulta somente multas ativas aplicadas pelo DETRAN-PI. Webhook/resultado não testados. | [Consulta de multas](https://getran.detran.pi.gov.br/site/apps/multa/consultar-multas/) |
| PR | Acesso legado negado | Origem respondeu HTTP 401. A rota corrigida retorna HTTP 502 com `PR_UPSTREAM_AUTH_REQUIRED`, sem simular consulta concluída. Extrato completo e GIT exigem identificação; extrato público tem CAPTCHA e só indica existência de débitos. [Contrato e diagnóstico](detran-pr.md). | [Formulário](https://www.extratodebito.detran.pr.gov.br/detranextratos/geraExtrato.do?action=iniciarProcesso), [limites oficiais](https://www.detran.pr.gov.br/Noticia/Detran-PR-realiza-mudancas-na-consulta-de-extrato-de-veiculos) |
| RJ | Sem implementação | Rota ausente. Formulário atual pede Renavam e CPF/CNPJ. CAPTCHA não apareceu no HTML inicial; etapa posterior não testada. A URL antiga `www2` falhou no DNS local. | [Formulário atual](https://apps-portal.detran.rj.gov.br/multas/nadaConsta) |
| RN | Sem implementação | Rota ausente. Orientação oficial usa Gov.br para “Meus Veículos” e placa/Renavam para terceiros. Consulta atual não foi submetida; acesso anônimo de terceiros não comprovado. | [Orientação oficial de 2026](https://www.detran.rn.gov.br/materia/detran-rn-encerra-calendario-de-licenciamento-2026-com-vencimento-para-placas-finais-9-e-0/) |
| RO | Sem implementação | Rota ausente. Formulário inicial pede placa e apresenta hCaptcha. Dados e resultado posteriores não verificados. | [Consulta de veículo](https://centralservicos.detran.ro.gov.br/consulta/veiculo) |
| RR | Parcial histórico municipal | `/multas/nacional` integra editais de autuação de Boa Vista. Três AITs identificados em duas publicações de 2018. O handler legado do Detran continua incompleto. | [Diário Oficial de Boa Vista](https://publicacoes.boavista.rr.gov.br/) |
| RS | Sem implementação | Rota ausente. Consulta oficial exige Gov.br, inclusive antes de consultar terceiros por placa/Renavam. | [Consultar infrações por veículo](https://www.detran.rs.gov.br/infracoes-multas/servicos/163) |
| SC | Parcial SIE/CPMR | `/multas/nacional` consulta a SIE por placa/Renavam e retornou um auto identificado. Rodovias estaduais, sem valor ou saldo. O handler legado `/multas/sc` continua não validado. | [SIE/CPMR](https://www.sie.sc.gov.br/gem/consultaAutos.do?method=consulta), [Detran](https://www.detran.sc.gov.br/consulta-veiculos/) |
| SE | Legado falhou | HTTP 200 contém `vExxErro=1` e aviso de aplicativo desatualizado. Nenhuma identidade veicular foi confirmada. Listas vazias desse erro não significam ausência de multas. | [Portal oficial](https://detran.se.gov.br/) |
| SP | Parcial histórico | Não há coletor estadual. Santos está integrado como acervo municipal, com cobertura declarada de 01/01/2020 a 14/08/2023. O extrato estadual exige Gov.br. | [Infrações do Detran-SP](https://servicos.sp.gov.br/fcarta/162FE8B3-C30A-46D6-8C9F-E3E9811FA85B), [acervo CET-Santos](https://www.vtx2.com.br/infracoes/index.php?p=pesqMultas) |
| TO | Coletor incompleto | A rota existe, mas retorna somente placa/Renavam, sem extrair multas; `TO_URL` está ausente no ambiente. O app oficial usa Gov.br. Instruções de licenciamento não validam consulta de multas. | [Serviços digitais](https://www.to.gov.br/detran/servicos-digitais/b3y8fsrzuid) |

## O que foi efetivamente testado

As consultas usaram Node 24.23.0, código compilado do projeto e veículos fornecidos para a validação. As rotas rodaram em servidor temporário restrito ao localhost. Na auditoria inicial, um tratamento de exceções exclusivo desse servidor registrou falhas dos handlers legados. Esse tratamento não foi incorporado à produção.

Na auditoria inicial, as consultas de CE e Santos chamaram diretamente os coletores, sem replay. As rotas por UF também não usam o cache de 24 horas. Foram inspecionados os corpos das respostas, inclusive erros internos em HTTP 200.

| Execução | Evidência e limite |
| --- | --- |
| CE: `RMU9H73` | 10 autos retornados. O coletor conferiu placa, quantidade declarada, identificadores e órgão. Uma amostra positiva não comprova todos os veículos/órgãos, ausência de multas ou disponibilidade permanente. |
| MG/DER: `OWP8097` | HTTP 200, zero autos no recorte do DER. Não valida a referência histórica de 221 multas nem o extrato estadual. |
| MG/Diário: `OWP8097` | HTTP 200, zero publicações entre 01/11/2026 e 07/12/2026. Não foram pesquisados os dez anos nessa auditoria. |
| MG/Detran: `OWP8097` | HTTP 503, `MG_LOGIN_REQUIRED`. A carta oficial confirma Gov.br. |
| PB: `OEX3058` | Consulta pública `opcao=C`: HTTP 200, título “Verificação de Segurança”, nenhuma tabela nem confirmação de veículo. Não houve avanço no desafio nem emissão de boleto. |
| SP/Santos: `FQY8539` | O coletor devolveu `[]` antes de pesquisar ocorrências, porque o período de 2026 estava fora da cobertura 2020–2023. Isso não valida ausência de multas nem o fluxo completo. O formulário também carrega elementos reCAPTCHA. |
| AM, MA, PE, PR e SE | Requisições de consulta real aos handlers legados. Falhas descritas na tabela. Em MA, a exceção de interpretação virou HTTP 500 somente no servidor de auditoria; não se atribui esse tratamento ao servidor de produção. |
| PA, PI e SC | HTTP 400 por ausência da chave 2Captcha, antes de consultar fontes externas. Houve inspeção dos portais atuais; nenhuma solução de CAPTCHA ou webhook foi acionado. |
| AC, AP, BA, CE, DF, ES, MT, RJ, RN, RO, RS e SP | POST em `/multas/<uf>` retornou HTTP 404. Isso não exclui CE/Santos na rota genérica nem BA/ES acrescentados à rota nacional. |
| AL, GO, MS, RR e TO | Código/configuração e portais oficiais inspecionados. Não houve consulta de multas concluída por seus handlers. GO/MS dependem de credenciais externas embarcadas; RR/TO não implementam extração. |
| GO/Goinfra: `SDK0A10` | Consulta pública por placa retornou o edital 174/2023. O PDF confirmou o AIT `R023732421`, infração em 13/05/2023 e publicação em 16/06/2023. Outra amostra, `TFE6J04`, retornou mensagem explícita de nenhum edital. Ambos os resultados são históricos. |
| ES/DER: cinco placas fornecidas | GET e POST públicos concluídos, HTTP 200 com `status: ok` e `infracoes: []`. Isso confirma o fluxo negativo do acervo; o positivo foi exercitado somente com fixture contratual. |
| BA/SIT: cinco placas BA fornecidas | Consulta pública concluída com identificação de placa/Renavam e Nada Consta de notificações da SIT. Nenhuma amostra positiva obtida; o adaptador rejeita formatos desconhecidos. |
| `/multas/nacional`: `SDK0A10` | Período de publicação de 16/06/2023 a 16/06/2023: HTTP 200, um AIT histórico `R023732421`, saldo desconhecido. Primeira coleta: aproximadamente 82,5 segundos, `MISS`; repetição: 14 ms, `HIT`, mesmo corpo e PDF. CE, DER-ES e SIT-BA retornaram zero apenas em seus escopos. Falha fiscal registrada: `MG_SEF_VERIFICACAO`. |

A pesquisa dos portais cobriu as 27 UFs, com leitura de instruções oficiais, formulários e redirecionamentos. Um GET acessível comprova somente aquela etapa. Erros locais de DNS, conexão ou extração não demonstram indisponibilidade nacional de um Detran. Não foram realizados login pessoal, resolução de CAPTCHA, contratação de serviços ou emissão de documentos de cobrança.

## Correções necessárias nos status antigos

A tabela deve refletir a evidência da execução:

- Incluir AP e retirar “Operacional” de DF, cuja rota não existe.
- Trocar CE de “Em desenvolvimento” para “Validado na amostra, integrado à rota genérica”.
- Manter MG como cobertura por fonte, com login para o extrato estadual.
- Marcar AM, MA, PE, PR e SE com falhas observadas dos coletores legados.
- Marcar RR/TO como implementações incompletas e SP como acervo histórico municipal.
- Manter os handlers legados de AL, GO, MS, PA, PI e SC sem validação operacional. A alternativa Goinfra usa outro coletor na rota nacional.
- Distinguir as integrações limitadas de BA/ES da validação positiva e negativa real da Goinfra. Nenhuma delas representa cobertura estadual completa.

Os testes automatizados verificam contratos, respostas simuladas e limites de execução. A execução final de `npm test`, no Node 24.23.0, compilou o TypeScript e passou nos **717 testes**, sem falhas, após a ampliação de SC, RR e PE. Esses testes não comprovam disponibilidade atual de um portal externo; as consultas reais acima constituem evidência separada.

## Alternativas aos portais com login

A tabela abaixo preserva a primeira rodada de pesquisa. Para as integrações e revalidações posteriores de SC, RR e PE, consulte a situação atual acima e o [pente fino nacional](pente-fino-nacional.md).

A pesquisa procurou órgãos rodoviários, municipais e acervos oficiais para as 15 UFs com fluxo autenticado ou detalhamento restrito. MT e RJ aparecem como complemento. Uma alternativa por órgão pode encontrar uma infração de veículo registrado em qualquer UF; ela não substitui o extrato estadual.

| UF | Alternativa e URL primária | Encontrado e limite | Integração |
| --- | --- | --- | --- |
| AC | [Edital RBTRANS/Rio Branco 1/2026](https://www.riobranco.ac.gov.br/wp-content/uploads/2026/02/PMRB-RBTRANS-EDITAL-DE-NOTIFICACAO-DE-AUTUACAO-POR-INFRACAO-DE-TRANSITO-01.2026.pdf) | Nove páginas extraídas, 465 registros candidatos; sem saldo. Portal antigo de transportes expirou por timeout; índice completo recente não confirmado. | Não integrado; extração de amostra validada, catálogo pendente |
| BA | [SIT / Condutor Online](https://www.ba.gov.br/infraestrutura/iniciativa/condutor-online), [consulta SMT.net](http://smt.derba.ba.gov.br:8180/smt/home.action) | Cinco negativos identificados por placa/Renavam, sem login/CAPTCHA. Abrange notificações da SIT em rodovias estaduais e federais delegadas. Transporte oficial é HTTP. Transalvador exige login. | `/multas/nacional`, somente formato Nada Consta; positivo desconhecido falha |
| DF | [Editais DER-DF](https://www.der.df.gov.br/w/notificacao-por-edital) | Páginas de autuação/penalidade abriram, mas sem arquivo ou formulário utilizável no HTML. Consulta veicular aponta Radar; DODF é candidato histórico. | Não integrado; índice e coleta pendentes |
| ES | [Editais DER-ES](https://servicos.der.es.gov.br/notificacoesTransito.aspx) | Placa, publicações desde 11/05/2015; cinco negativos reais explícitos. Positivo validado com fixture, sem amostra real. Edital não informa pagamento atual. | `/multas/nacional`, histórico com limite de validação positiva |
| GO | [Editais Goinfra](https://multas.goinfra.go.gov.br/) | Busca por placa, PDF positivo e ausência explícita reais. Parser validou o layout de autuação examinado; layouts desconhecidos falham. | `/multas/nacional`, filtro por publicação, valores desconhecidos |
| MG | [Consulta AIT TRANSCON/Contagem](https://protocolo.transcon.contagem.mg.gov.br/transito/aits/consultar) | Placa/Renavam; AIT opcional; formulário oferece até dez anos. As cinco placas MG fornecidas retornaram “Registro não encontrado.”, sem identificação confirmada do veículo nem lista positiva. | Contagem não integrado; fontes MG existentes permanecem com seus limites |
| MS | [Agetran Campo Grande](https://www.campogrande.ms.gov.br/agetran/), [decisões de recursos](https://cdn.campogrande.ms.gov.br/portal/prod/uploads/sites/18/2026/09/Documentos-Finais-464a-Sessao-Ordinaria-19.08.2026.pdf) | Publicações oficiais com placa/AIT e decisões. Não foi validado buscador por veículo; decisão administrativa não comprova dívida. | Não integrado; candidato documental |
| PE | [Editais DER-PE 2026](https://www.der.pe.gov.br/transito-menu/notificacao-de-autuacao/1472-2026) | Dois PDFs integralmente extraídos: UJM9C16/MA em autuação e QTT1E18/AL em penalidade; saldo atual desconhecido. Índices de 2026: 13 autuações e 12 penalidades. CTTU: 156 PDFs únicos, uma amostra extraída. | Não integrado; positivos documentais confirmados, parser de produção pendente |
| PR | [Editais publicados no DER-PR](https://www.der.pr.gov.br/webservices/der/notificacoes), [GIT](https://gitcidadao.paas.pr.gov.br/), [SIDER](https://sider.der.pr.gov.br/cnd/) | Busca pública de editais retornou ausência explícita para uma placa; PDF do catálogo contém placa/AIT. Histórico sem saldo atual; resposta positiva da busca ainda não validada. GIT exige identificação e SIDER tem reCAPTCHA Enterprise. | Editais não integrados; não substituem extrato estadual |
| RN | [STTU Natal](https://natal.rn.gov.br/sttu), [Diário de 14/11/2026](https://www2.natal.rn.gov.br/_anexos/publicacao/dom/dom_20261114_especial_cd6eea171505e049285b86173159b16c.pdf) | Consulta municipal remete ao Detran. Conteúdo localizado pela leitura web apresenta placa/AIT e valor nominal; aprofundamento por HTTP direto retornou 403 no índice/busca e timeout no PDF. | Não integrado; ingestão não validada neste ambiente |
| RR | [Serviços SEMOB/Boa Vista](https://boavista.rr.gov.br/prefeitura/secretarias-e-orgaos-municipais/secretaria-municipal-de-mobilidade-urbana/servicos-semob), [Diário Oficial](https://publicacoes.boavista.rr.gov.br/) | Consulta de multas aponta Radar. Decisões JARI com placa/AIT apareceram no índice oficial; download/parse da edição não foi validado. | Não integrado |
| RS | [Julgamentos EPTC](https://julgamentos.eptc.com.br/julgamentos/controlador.php?acao=consulta), [infrações DAER](https://www.daer.rs.gov.br/infracoes-de-transito) | EPTC exige AIT/protocolo e CAPTCHA de imagem; cobre recursos. DAER não forneceu nova consulta anônima comprovada. | Não integrado |
| SC | [Consulta SIE/CPMR](https://www.sie.sc.gov.br/gem/consultaMultas.jsp) | Placa/Renavam ou AIT, sem login/CAPTCHA visível. POST real com AUM4I51 retornou HTTP 200 e alerta de registros não encontrados, capturado no navegador; não houve positivo nem confirmação inequívoca do veículo. | Não integrado; fluxo negativo observado, quitação não comprovada |
| SP | [EMDEC Campinas](https://portal.emdec.com.br/multas/), [multas Barueri](https://portal.barueri.sp.gov.br/secretarias/mobilidade-urbana/multas), [DER-SP](https://www.der.sp.gov.br/der) | EMDEC tem hCaptcha; fornecedor vinculado por Barueri tem reCAPTCHA. Destino atual de multas DER-SP retornou HTTP 400. | Nenhuma nova fonte; Santos permanece histórico de 2020–2023 |
| TO | [Consulta de multas de Palmas](https://palmas.to.gov.br/core/servicos/consultar-multas-emitidas-a-partir-de-18-06-2024/), [DOE-TO](https://doe.to.gov.br/diario/5828/download#page=82) | Palmas aponta Radar; host Perkons antigo falhou em DNS. Editais recentes apareceram em resultados oficiais indexados, mas coleta dos PDFs não foi validada. | Não integrado; candidato documental |
| MT, complementar | [Resultados de defesa Sinfra](https://www.sinfra.mt.gov.br/pt/servicos?c=18505599&e=34084121) | PDF de fevereiro/2026 acessível com processo/AIT/situação, sem coluna placa no layout examinado. Permite investigar AIT conhecido, sem demonstrar descoberta por placa. | Não integrado |
| RJ, complementar | [Infrações DER-RJ](https://www.der.rj.gov.br/infracoes.asp), [consulta legada do Rio](https://www2.rio.rj.gov.br/multas/), [catálogo SMTR](https://carioca.rio/pdf/?_sft_gestores=secretaria-municipal-de-transportes-smtr) | Destino SGITP do DER falhou em TLS. Rio legado exige CAPTCHA de imagem. Aprofundamento do Radar renderizou formulário placa/Renavam com hCaptcha ativo, sem consulta concluída. | Não integrado |

Um shell ou GET de formulário não demonstra consulta funcional. No Radar, o aprofundamento confirmou hCaptcha no formulário renderizado. Não houve login, solução de CAPTCHA ou emissão de boleto.

## Fontes federais

Os acessos federais foram reavaliados em 07/12/2026. Nenhum forneceu uma consulta veicular anônima concluída para integração.

Na pesquisa documental, o DNIT forneceu catálogo público com 184 documentos de 2026 e dois PDFs baixados; a PRF forneceu quatro PDFs extraídos, incluindo registros explicitamente pagos. Esses acervos ampliam as candidatas históricas, sem confirmar saldo atual. Veja [evidências, recortes e prioridades](analise-consulta-nacional.md#dnit-e-prf-ganho-federal-com-limites-verificáveis).

| Fonte | Resultado observado | Fonte primária |
| --- | --- | --- |
| PRF | A carta documenta CPAG por placa/Renavam sem login Gov.br, restrito à PRF. HTTP e navegador expiraram por timeout. Nenhum dado veicular enviado; ausência de CAPTCHA e funcionamento não comprovados. | [Consultar multas da PRF](https://www.gov.br/pt-br/servicos/consultar-e-pagar-multas-de-transito-da-prf) |
| DNIT | A carta distingue Consulta Simples por placa/Renavam e Consulta Completa autenticada. Na navegação real, “Veículo” terminou na página de acesso Gov.br, sem formulário público. A consulta simples não foi comprovada; isso não elimina a divergência com a carta. | [Carta de serviço](https://www.gov.br/pt-br/servicos/consultar-multas-aplicadas-pelo-departamento-nacional-de-infraestrutura-de-transportes), [portal DNIT](https://servicos.dnit.gov.br/multas/) |
| Senatran | Consulta de infrações exige autenticação. Não foi comprovado um extrato nacional anônimo apenas por placa/Renavam. | [Consultar suas infrações](https://www.gov.br/pt-br/servicos/consultar-online-suas-infracoes-de-transito) |

O [Detran-PR explica a limitação da consulta pública](https://www.detran.pr.gov.br/Noticia/Detran-PR-realiza-mudancas-na-consulta-de-extrato-de-veiculos): existência de débitos não inclui valores ou detalhes. Essa distinção impede tratar uma página pública como cobertura integral.

## Como validar uma nova fonte

Para declarar uma fonte plenamente validada no escopo proposto, confirme estes critérios:

1. Fluxo oficial atual, automático e compatível com placa/Renavam, sem identificação pessoal ou serviço pago.
2. Correspondência do veículo e associação de cada ocorrência ao órgão e número do auto.
3. Paginação completa, datas de cobertura e estado atual do pagamento quando fornecido.
4. Um retorno positivo e uma ausência explícita, ambos no fluxo real, antes de declarar validação operacional dos dois resultados.
5. Distinção entre saldo atual, valor histórico de autuação e campo desconhecido.
6. Escopo documentado: municipal, rodoviário, fiscal, estadual ou nacional.

HTTP 200, testes com respostas simuladas, um controller legado ou uma lista vazia sem confirmação não atendem esses critérios. Falhas locais de rede também não demonstram indisponibilidade nacional do portal.

Uma integração limitada pode preceder a validação real dos dois resultados, desde que exponha seu escopo e rejeite formatos desconhecidos. Neste levantamento, Goinfra confirmou positivo e vazio reais; DER-ES confirmou vazio real e testou positivo somente com fixture; SIT-BA reconhece apenas o Nada Consta real, rejeitando respostas positivas ainda desconhecidas. Esses três estados não devem receber o mesmo rótulo de validação operacional. O histórico nunca autoriza preencher saldo atual desconhecido.

## Comportamento da API

A resposta lista as fontes realmente acionadas e seus códigos de falha. `coberturaNacionalCompleta` permanece `false`; `status` informa `parcial` quando há dados ou um extrato confirmado do Detran-MG, inclusive uma lista vazia. `inconclusiva` significa que nenhuma dessas condições foi atendida. A ausência declarada pelo Detran-CE fica somente em `consulta.resultadosPorFonte`; sozinha, não torna a consulta agregada conclusiva nem converte seus campos desconhecidos em zero. Nenhuma ausência restrita a uma fonte comprova ausência de multas no Brasil. Campos desconhecidos ficam `null`. Os autos históricos de Santos não comprovam o número atual de multas no Registro Nacional de Infrações de Trânsito (RENAINF).

Os coletores por UF legados não são acionados automaticamente pela rota genérica. Alguns requerem credenciais ou serviços pagos e precisam ser substituídos antes de atender este escopo. Veja a [execução e as fontes integradas](../README.md).

`POST /multas/nacional` acrescenta DER-ES, Goinfra, SIT-BA, IMMU Manaus, SIE-SC, Diário de Boa Vista e DER-PE às fontes públicas existentes e não abre o Detran-MG autenticado. A resposta informa essa exclusão em `fontesNaoConsultadas`. Ela exige o token da API, mantém cache de 24 horas separado de `/multas` e valida a disponibilidade do PDF antes do replay. Esse token protege a aplicação; não concede acesso aos portais externos.

Nos editais DER-ES e Goinfra, `dataInicial`/`dataFinal` filtram publicação, enquanto `dataHoraMulta` conserva a data da infração. `valorAPagar` e totais conhecidos permanecem `null` quando o histórico não confirma saldo. Zeros de CE, SIT-BA ou acervos ficam restritos à fonte/período e não comprovam quitação. A nova rota conserva `coberturaNacionalCompleta: false`.
