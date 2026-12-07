# Quais UFs a consulta cobre?

Levantamento atualizado em 05/12/2026, horário de Brasília. A rota `POST /multas` aceita placa e Renavam, mas a cobertura integral das 27 UFs permanece pendente. Nenhuma UF foi validada como integral: os coletores integrados retornam dados fiscais e ocorrências de fontes parciais. O formulário público do DETRAN-CE foi integrado após retornar autos e valores a pagar em consulta real, sem login pessoal ou serviço pago.

O objetivo é obter as infrações e os saldos atuais sem CPF/CNPJ, login pessoal ou serviço pago. Esta referência registra os fluxos oficiais observados para orientar a implementação e evitar declarar cobertura apenas pela existência de um formulário.

## Situação por UF

As observações abaixo distinguem consulta pública, requisitos adicionais e falhas de acesso. Elas não demonstram que todas as alternativas de uma UF foram esgotadas.

| UF | Resultado observado | Fonte primária |
| --- | --- | --- |
| AC | Débitos exigem Gov.br; editais separados têm CAPTCHA. | [Portal consultado](https://www.ac.getran.com.br/site/login.jsp) |
| AL | Formulário de placa/Renavam com reCAPTCHA; consulta não validada. | [Portal consultado](https://www.detran.al.gov.br/veiculos/consulta-veiculo/menu_lateral) |
| AM | Formulário de placa/Renavam com reCAPTCHA; consulta não validada. | [Portal consultado](https://digital.detran.am.gov.br/site/apps/veiculo/filtroplacarenavam-consultaveiculo.jsp) |
| AP | Formulário inicial público; uma consulta real levou ao hCaptcha, sem dados do veículo. | [Portal consultado](https://sisget.detran.ap.gov.br/site/apps/veiculo/consulta/filtro-consulta-veiculo.jsp) |
| BA | Serviços atuais de situação e infrações exigem conta Bronze. | [Portal consultado](https://servicos.detran.ba.gov.br/) |
| CE | Coletor HTTP integrado: placa/Renavam, sessão isolada, AITs, órgão e valores a pagar. Consulta real de RMU9H73 retornou 10 autos; não comprova integralidade nacional nem de todos os órgãos de CE. | [Portal consultado](https://sistemas.detran.ce.gov.br/central/veiculos/detalhamento_servico?codigo=0) |
| DF | Consulta de débitos na área autenticada. | [Portal consultado](https://portal.detran.df.gov.br/) |
| ES | Links de consulta redirecionam ao Acesso Cidadão/Gov.br. | [Portal consultado](https://publicodetran.es.gov.br/ConsultaVeiculo/NovoConsultaVeiculoES.asp) |
| GO | Fluxo oficial de veículo/IPVA/multas exige Gov.br. | [Portal consultado](https://www.go.gov.br/servicos/servico/consultar-veiculo--ipva-multas-e-crlv) |
| MA | Acesso direto recusado; requisitos do fluxo efetivo não determinados. | [Portal consultado](https://www.detran.ma.gov.br/Portal/consulta/Veiculo.xhtml) |
| MG | SEF fiscal e acervos parciais integrados; extrato estadual exige Gov.br. DER indisponível na conexão local. | [Portal consultado](https://www.mg.gov.br/servico/consultar-situacao-do-veiculo) |
| MS | Portal de débitos exige login; IPVA público separado não valida multas. | [Portal consultado](https://www.meudetran.ms.gov.br/) |
| MT | Formulário inicial com reCAPTCHA; carta do serviço orienta CPF/CNPJ posteriormente. | [Portal consultado](https://www.detran.mt.gov.br/consulte-seu-veiculo) |
| PA | Formulário com Turnstile; informa consulta à base Detran-PA. Retorno não validado. | [Portal consultado](https://www.detran.pa.gov.br/sistransito/detran-web/servicos/veiculos/indexRenavam.jsf) |
| PB | Formulário público observado; reteste recebeu CAPTCHA antes do formulário. Nenhuma consulta enviada. | [Portal consultado](https://detran.pb.gov.br/servi%C3%A7os/infra%C3%A7%C3%B5es/consultar-ou-emitir-boleto-de-multas/) |
| PE | Extrato direciona ao Gov.br; outros fluxos anônimos não confirmados. | [Portal consultado](https://www.detran.pe.gov.br/extrato-de-debitos-nada-consta/) |
| PI | Consulta pública de placa/Renavam com reCAPTCHA; retorno não validado. | [Portal consultado](https://getran.detran.pi.gov.br/site/apps/multa/consultar-multas/) |
| PR | Consulta pública com CAPTCHA informa existência de débito; detalhes e valores exigem login. | [Portal consultado](https://www.extratodebito.detran.pr.gov.br/detranextratos/geraExtrato.do?action=iniciarProcesso) |
| RJ | Nada Consta exige Renavam, CPF/CNPJ e CAPTCHA. | [Portal consultado](https://www2.detran.rj.gov.br/portal/multas/nadaConsta) |
| RN | Orientação atual exige Gov.br antes da consulta de veículos. | [Portal consultado](https://portal.detran.rn.gov.br/) |
| RO | Consulta inicial por placa com hCaptcha; retorno não validado. | [Portal consultado](https://centralservicos.detran.ro.gov.br/consulta/veiculo) |
| RR | Serviços de veículos/infrações no portal autenticado; editais são separados. | [Portal consultado](https://www.detran.rr.gov.br/cidadao/login) |
| RS | Consulta de infrações exige acesso à Central de Serviços/Gov.br. | [Portal consultado](https://pcsdetran.rs.gov.br/consulta-infracoes-veiculo) |
| SC | Detran encerrou a consulta pública; extrato atual exige Gov.br. | [Portal consultado](https://servicos.detran.sc.gov.br/) |
| SE | Fluxo sem Gov.br tem CAPTCHA/condições adicionais; GET local retornou 403. | [Portal consultado](https://www.detran.se.gov.br/portal/?menu=3) |
| SP | Detran exige Gov.br. Editais históricos da CET-Santos integrados, com cobertura apenas municipal. | [Portal consultado](https://www.detran.sp.gov.br/detransp/pb/servico/pilar/consultar_multas?id=carta_de_servico_consultar_multas&idServicoCarta=162FE8B3-C30A-46D6-8C9F-E3E9811FA85B) |
| TO | Placa/Renavam constam da orientação; formulário e retorno atuais não validados. | [Portal consultado](https://www.to.gov.br/detran) |

Na PB, a opção `C` do formulário consulta multas; a opção `I` emite boleto. A presença inicial do formulário não garantiu acesso em uma sessão posterior. Em CE, o caminho chamado `login` identifica o veículo por placa/Renavam; seu nome não significa exigência de conta pessoal.

## Fontes federais

| Fonte | Resultado observado | Fonte primária |
| --- | --- | --- |
| PRF | Documenta consulta por placa/Renavam, apenas multas da PRF. A conexão local não completou; coletor não integrado. | [Consultar multas da PRF](https://www.gov.br/pt-br/servicos/consultar-e-pagar-multas-de-transito-da-prf) |
| DNIT | O fluxo atual de consulta por veículo exige Gov.br; editais públicos são históricos e parciais. | [Portal de multas do DNIT](https://servicos.dnit.gov.br/multas/) |
| Senatran | Consulta de infrações exige autenticação. Não foi comprovado um extrato nacional anônimo apenas por placa/Renavam. | [Consultar suas infrações](https://www.gov.br/pt-br/servicos/consultar-online-suas-infracoes-de-transito) |

O [Detran-PR explica a limitação da consulta pública](https://www.detran.pr.gov.br/Noticia/Detran-PR-realiza-mudancas-na-consulta-de-extrato-de-veiculos): existência de débitos não inclui valores ou detalhes. Essa distinção impede tratar uma página pública como cobertura integral.

## Como validar uma nova fonte

Antes de integrar um coletor, confirme estes critérios:

1. Fluxo oficial atual, automático e compatível com placa/Renavam, sem identificação pessoal ou serviço pago.
2. Correspondência do veículo e associação de cada ocorrência ao órgão e número do auto.
3. Paginação completa, datas de cobertura e estado atual do pagamento quando fornecido.
4. Um retorno positivo e uma ausência explícita de ocorrências, ambos verificados no fluxo real.
5. Distinção entre saldo atual, valor histórico de autuação e campo desconhecido.
6. Escopo documentado: municipal, rodoviário, fiscal, estadual ou nacional.

HTTP 200, testes com respostas simuladas, um controller legado ou uma lista vazia sem confirmação não atendem esses critérios. Falhas locais de rede também não demonstram indisponibilidade nacional do portal.

## Comportamento da API

A resposta lista as fontes realmente acionadas e seus códigos de falha. `coberturaNacionalCompleta` permanece `false`; `status` informa `parcial` quando há dados ou um extrato confirmado do Detran-MG, inclusive uma lista vazia. `inconclusiva` significa que nenhuma dessas condições foi atendida. A ausência declarada pelo Detran-CE fica somente em `consulta.resultadosPorFonte`; sozinha, não torna a consulta agregada conclusiva nem converte seus campos desconhecidos em zero. Nenhuma ausência restrita a uma fonte comprova ausência de multas no Brasil. Campos desconhecidos ficam `null`. Os autos históricos de Santos não comprovam o número atual de multas no Registro Nacional de Infrações de Trânsito (RENAINF).

Os coletores por UF legados não são acionados automaticamente pela rota genérica. Alguns requerem credenciais ou serviços pagos e precisam ser substituídos antes de atender este escopo. Veja a [execução e as fontes integradas](../README.md).
