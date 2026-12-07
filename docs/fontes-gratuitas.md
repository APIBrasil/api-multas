# Alternativas gratuitas nas 27 UFs

Pesquisa verificada em **07/12/2026**, horário de Brasília. O [catálogo JSON](../scripts/dados/fontes-gratuitas.json) reúne **62 entradas**, incluindo fontes federais, municipais, rodoviárias e estaduais. Há evidência de documentos ou consultas com placa e auto de infração em **25 UFs**. Em **PI e SE**, a descoberta automática por placa continua sem comprovação. Isso mede a abrangência da pesquisa, não a cobertura integral da API.

O caminho gratuito usa páginas oficiais, documentos públicos e processamento local. As integrações de Manaus, SIE-SC, Boa Vista/RR, DER-PE e o script de inspeção não exigem assinatura, chave comercial, solver de CAPTCHA ou proxy pago. O projeto ainda contém handlers legados com dependências de serviços pagos; eles não são acionados pela rota nacional. Executar localmente consome rede, armazenamento e processamento do próprio computador, sem exigir contratação de infraestrutura.

## Resultado já integrado: IMMU Manaus

O [Portal de Mobilidade do IMMU](https://portalmobilidade.prodam.am.gov.br/) oferece um fluxo público de consulta de notificações. A chamada usada pelo portal respondeu sem login, cookies ou CAPTCHA em duas amostras da lista fornecida: **5 e 7 autos**, com placa e Renavam conferidos em cada item. O segundo resultado incluiu notificações NIP e NA. As quantidades antigas da lista não são uma referência atual de acurácia: as datas fornecidas não têm ano e o escopo do órgão pode ser diferente.

O adaptador `IMMU-MANAUS` participa de `POST /multas/nacional`, em paralelo com DER-ES, Goinfra, SIT-BA, SIE-SC, Boa Vista/RR e DER-PE e com as fontes públicas existentes. Ele confere identidade, quantidade declarada, duplicidades e formato dos autos antes de publicar o resultado. A cobertura é do **IMMU de Manaus**, não de todos os órgãos do Amazonas. O valor informado pelo portal fica separado do saldo: `valorAPagar` e `totalAPagarConhecido` permanecem `null`.

A amostra sem notificações retornou código `0137`, lista vazia e mensagem sem identificação do veículo. Esse formato não comprova “nada consta”; o adaptador retorna diagnóstico de resposta não validada. Falha de uma fonte não elimina ocorrências obtidas nas demais.

O replay de 24 horas continua igual. Um resultado já armazenado pode não conter a nova fonte até vencer. Os limites conhecidos do cache compartilhado entre processos continuam descritos na [auditoria técnica](analise-consulta-nacional.md#auditoria-da-implementação-e-do-replay).

## Novas integrações do pente fino nacional

Três agentes pesquisaram portais oficiais, endpoints e código aberto nas 27 UFs. A [síntese com contratos e exemplos](pente-fino-nacional.md) separa integração, pesquisa documental e bloqueios encontrados.

| Fonte integrada em POST /multas/nacional | Verificação real | Limites |
| --- | --- | --- |
| SIE-SC | Um auto com placa identificada; consulta direta pelo adaptador em 248 ms. | Rodovias estaduais SIE/CPMR. Valor e saldo desconhecidos. Alerta vazio sem identidade gera erro. |
| DOM-BOA-VISTA | Três autos em duas edições de 2018; nova consulta pelo adaptador em 4,5 s. | Autuações municipais no formato reconhecido. Busca por placa, até três PDFs no período; sem saldo atual. |
| DER-PE-EDITAIS | Duas consultas novas confirmaram os autos em 37,9 s e 13,1 s. Uma tentativa anterior expirou em 45 s. Dois positivos também reproduzidos com PDFs oficiais salvos. | Autuação e penalidade, período de publicação explícito, até três PDFs. O portal oscilou; erro não vira resultado vazio. |

Os coletores de RR e PE limitam cada PDF a 20 MiB e o conjunto a 40 MiB. Período fora do catálogo, excesso de documentos ou formato desconhecido produz diagnóstico por fonte, sem afirmar ausência de multas. As consultas históricas conservam saldo desconhecido e não alteram o replay já armazenado por 24 horas.

## Evidências por UF

“Documento” abaixo significa que uma amostra foi aberta e teve campos de multas extraídos. Não significa que o acervo inteiro foi ingerido. Publicação de autuação, penalidade, decisão ou cancelamento não comprova dívida atual. Datas antigas são mantidas explícitas para não confundir uma fonte encontrada com uma fonte atualizada.

| UF | Alternativa gratuita comprovada ou candidata | Evidência e limite principal |
| --- | --- | --- |
| AC | [RBTRANS / Rio Branco](https://www.riobranco.ac.gov.br/wp-content/uploads/2026/02/PMRB-RBTRANS-EDITAL-DE-NOTIFICACAO-DE-AUTUACAO-POR-INFRACAO-DE-TRANSITO-01.2026.pdf) | Edital 01/2026, 9 páginas com placa/AIT. O formulário separado do Detran tem reCAPTCHA. |
| AL | [Detran: notificações não entregues](https://www.detran.al.gov.br/infracoes/notificacoes-nao-entregues/) e [SMTT Arapiraca](https://transparencia.arapiraca.al.gov.br/relatorio_gerencial?orgao=19) | NIP 8/2026 do Detran: 80 páginas; NA 8/2026 de Arapiraca: 23 páginas. Só notificações publicadas; catálogo municipal paginado. |
| AM | [IMMU Manaus](https://portalmobilidade.prodam.am.gov.br/) e [editais Detran](https://www.detran.am.gov.br/acesso-informacao/publicacoes/editais/) | IMMU integrado, duas consultas positivas com 5/7 autos. Detran: PDF 001/2026; distinguir placa de RENACH nas colunas. |
| AP | [Diário Oficial, edição 8418](https://diofe.portal.ap.gov.br/portal/edicoes/download/2539#page=132) | Placa/AIT nas páginas examinadas do PDF de 168 páginas, publicado em **28/05/2025**. Não comprova atualização em 2026. |
| BA | [SMT Cruz das Almas](https://cruzdasalmas.ba.gov.br/publicacoes-smt) e [SIT](http://smt.derba.ba.gov.br:8180/smt/home.action) | Autuação 0011/2026: 34 páginas. SIT integrada apenas para o formato negativo identificado; positivo ainda não interpretado. |
| CE | [Central do Detran](https://sistemas.detran.ce.gov.br/central/) | Coletor existente confirmou 10 autos em consulta real. A tela de recibos da AMC foi descartada por não demonstrar consulta de multas. |
| DF | [DER/JARI no DODF 108](https://www.sinj.df.gov.br/sinj/BaixarArquivoDiario.aspx?id_file=161414ea-c303-3e2f-b031-bba9679235be#page=13) | Documento de 16/06/2026 com placa/AIT e decisões. Decisão de recurso não é extrato estadual. |
| ES | [Serra](https://www.serra.es.gov.br/pagina/edital-de-notificacao-de-penalidade) e [editais Detran](https://detran.es.gov.br/GrupodeArquivos/editais-de-notificacao-de-multa) | Serra: 135 páginas; Detran: penalidade 33/2026, 2 páginas. Fontes distintas do DER-ES já integrado. |
| GO | [Goinfra](https://multas.goinfra.go.gov.br/) | Integrada: positivo confirmado em PDF e ausência explícita em outra amostra. Histórico, sem saldo atual. |
| MA | [Editais do Detran](https://www.detran.ma.gov.br/inicio/paginas/Pagina.xhtml?id=23643) | PDFs de notificações e suplemento do DOE de 30/01/2026 com placa/AIT. Índice e documento têm recortes diferentes. |
| MG | [Pará de Minas](https://diario.parademinas.mg.gov.br/20255) e [São Sebastião do Paraíso](https://www.ssparaiso.mg.gov.br/storage/jornal/files/2026/02/jornal-oficial-edicao-511-1-marco-pdf.pdf) | HTML com 11 registros em 18/09/2026; PDF de 28 páginas em 01/03/2026. Novas candidatas municipais além das fontes MG existentes. |
| MS | [Detran no DOE 12341, suplemento](https://assets.imprensaoficial.ms.gov.br/public/prd/Diario%20Oficial/2026/11/27/DO12341_27_11_2026_SUP_1.pdf#page=59) | Documento de 27/11/2026, 146 páginas; páginas amostradas contêm placa/AIT/valor. Não foi extraído o acervo inteiro. |
| MT | [Resultado JARI/Sinfra](https://www5.sefaz.mt.gov.br/documents/d/sinfra/publicacao_resultado_outubro-4_jari-1_sinfra_doe_29367_30-11-2026_fl-20-a-22) | Documento de 30/11/2026, 3 páginas, com placa/AIT e cancelamentos. Não somar autos cancelados como dívida. |
| PA | [DOM de Belém hospedado pelo TCM-PA](https://www.tcmpa.tc.br/mural-de-licitacoes/licitacoes/arquivo-s3/gZkBnLyIjM0ETMfRjM5AjMx8FNy0SOw0CNw8VbvR2LxUDN4QDM08iMzYDNx8CNx8CNyAjM/0ITL5ATL0AzXN9ER#page=59) | Placa/AIT em edição de **04/09/2024**, 65 páginas. Evidência histórica. Novo índice JSON oficial de Belém respondeu com publicações de dezembro/2026, ainda sem ingestão de multas. |
| PB | [SITTRANS Itaporanga](https://itaporanga.pb.gov.br/cidadao/editais_de_notificacao) | NA 061/2026, 3 páginas; catálogo com publicações em 30/11/2026. Total anunciado pelo site não equivale a arquivos ingeridos. |
| PE | [DER](https://www.der.pe.gov.br/transito-menu/notificacao-de-autuacao/1472-2026), [CTTU Recife](https://cttu.recife.pe.gov.br/2026-0) e [Caruaru](https://amc.caruaru.pe.gov.br/site/notificacaoinf.php) | DER integrado: dois positivos pela rede e reproduzidos em PDFs oficiais salvos; houve timeout em outra tentativa. Caruaru NA 0011/2026 tem 24 páginas e permanece candidata. |
| PI | [SETRANS no DOE 12/2026](https://www.diario.pi.gov.br/doe/files/diarios/anexo/783dfaa1-98bc-4407-8e27-bbaf2a181cc6/DOEPI_12_2026.pdf#page=132) e [STRANS](https://antigo-strans.pmt.pi.gov.br/notificacao-por-edital-2026/) | **Lacuna:** DOE tem AIT, mas não placa nas tabelas examinadas; pode ajudar somente quando o auto já é conhecido. STRANS expirou no acesso. |
| PR | [CMTU/Londrina, JO 5791](https://portal.londrina.pr.gov.br/images/stories/jornalOficial/Jornal-5791-Assinado.pdf#page=10) e [editais no DER](https://www.der.pr.gov.br/webservices/der/notificacoes) | Londrina: 39 páginas em 09/06/2026, placa/AIT. DER: busca pública com negativo explícito; PDF do catálogo de 03/12/2026 tem 43 páginas e autos Detran/PR. Histórico, sem saldo atual e ainda não integrado. [Limites e contrato](detran-pr.md). |
| RJ | [SMTR/Rio no Diário Oficial](https://doweb.rio.rj.gov.br/portal/edicoes/download/14712#page=2) | Suplemento de 04/03/2026, 139 páginas; edital 28/2026 com placa/AIT. Consulta legada exige CAPTCHA; DER apresentou falha TLS. |
| RN | [SEMUTRAN Caicó](https://www.caico.rn.gov.br/secretaria.php?sec=155) | NA 61/2026, 7 páginas; publicações de 16/11/2026. Mossoró/Natal não tiveram documentos extraídos nesta etapa. |
| RO | [SEMTRAN Porto Velho / AROM](https://semtran.portovelho.ro.gov.br/artigo/19489) | Edição 4368 de 26/11/2026, PDF de 408 páginas, com placa/AIT nas páginas examinadas. Recorte municipal. |
| RR | [Detran no DOE](https://api.transparencia.rr.gov.br/storage/legislacoes/5c3762f4-8d4e-467c-87f2-bcfec25465ef.pdf#page=74) e [JARI Boa Vista](https://publicacoes.boavista.rr.gov.br/ler/diario/6602) | DOM integrado para autuações municipais reconhecidas: três AITs em publicações de 2018. DOE de 19/11/2026 e JARI de 26/05/2026 permanecem outras candidatas, sem saldo. |
| RS | [Autuações](http://stdetranrs.rs.gov.br/editais-notificacao-autuacoes-infracoes-transito) e [penalidades](http://stdetranrs.rs.gov.br/editais-notificacao-imposicao-penalidades) | PDFs de 124 e 146 páginas, itens de dezembro/novembro de 2026, com diversos órgãos autuadores. Duas fases do mesmo acervo, não duas coberturas independentes. |
| SC | [Detran/Blumenau no CIGA](https://www.diariomunicipal.sc.gov.br/?q=id:6739665) | Edital 741/2024, 28 páginas com placa/AIT. SIE/CPMR integrada com um auto confirmado pela rede; valor e saldo desconhecidos. Extratos de Joinville examinados não contêm placas. |
| SE | [Editais SMTT Aracaju](https://smtt.aracaju.se.gov.br/consultar-editais/) | **Lacuna:** formulário com placa/AIT/data e reCAPTCHA ativo. Detran apresentou bloqueio; não foi extraído um anexo alternativo com placas. |
| SP | [Presidente Prudente](https://diario.presidenteprudente.sp.gov.br/documento/view/6261/edital-de-autuacao-de-multa-19312024) e [Piracicaba](https://diariooficial.piracicaba.sp.gov.br/download/2020/03/30/) | HTML de **2024** e PDF de **2020** confirmados. Santos já existe na API; estas amostras não comprovam atualização estadual. |
| TO | [DOE 7195](https://doe.to.gov.br/diario/5839/download#page=77) | Documento de 03/12/2026, 87 páginas, com placa/UF/órgão/AIT. Distinguir as fases conforme os cabeçalhos. |

## Fontes federais e reaproveitamento comunitário

O [catálogo público do DNIT](https://servicos.dnit.gov.br/services-sior/portal-multas/editais-notificacao?ano=2026) retornou **184 documentos de 2026**. Um PDF de autuação teve 256 páginas extraídas; o documento de dívida de 1.254 páginas teve somente três páginas examinadas. A consulta completa do portal exige autenticação, mas esse acervo documental foi acessado sem credenciais. O acervo ainda não está integrado à rota.

As páginas da PRF de [autuação](https://www.gov.br/prf/pt-br/assuntos/notificacao-por-edital/notificacao-edital-na) e [penalidade](https://www.gov.br/prf/pt-br/assuntos/notificacao-por-edital/notificacao-de-penalidade-np) disponibilizam PDFs públicos. Quatro arquivos foram extraídos, incluindo publicações marcadas como pagas. Logo, “encontrado em edital” não pode significar “em aberto”. O CPAG expirou neste ambiente; o Radar apresentou hCaptcha. Nenhum dos dois foi declarado integração automática pronta.

O [Querido Diário](https://docs.queridodiario.ok.org.br/pt-br/latest/utilizando/api-publica.html) é uma opção comunitária para localizar diários. Sua documentação orienta baixa taxa de requisições e dá 60/min como referência. A API usada pelo frontend atual é `https://api.queridodiario.org.br`; neste levantamento houve timeout e HTTP 503, portanto ela não foi adotada como dependência operacional.

O [repositório de raspadores](https://github.com/okfn-brasil/querido-diario/tree/6e1011ebef11f8c3ef75685648c9b2f63d5480df/querido_diario_raspadores) tem [licença MIT](https://github.com/okfn-brasil/querido-diario/blob/main/LICENSE.md). Na revisão examinada, foram contados 449 arquivos de spiders específicos de UF, distribuídos por 26 UFs, sem AC nessa classificação. **Arquivos não equivalem a municípios ativos nem a coletores de multas.** Alguns habilitam Zyte, um serviço comercial; reutilizar esses caminhos não atende ao requisito gratuito. O aproveitamento possível é de parsers e mecanismos de descoberta que funcionem diretamente contra fontes públicas, com licença preservada e validação independente.

## Inspecionar o catálogo localmente

Com as dependências do projeto instaladas e Node 22 ou 24, execute:

```bash
# Lista o catálogo inteiro, sem acessar a rede.
node scripts/inspecionar-fontes-gratuitas.cjs

# Filtra a pesquisa por UF, também sem rede.
node scripts/inspecionar-fontes-gratuitas.cjs --uf AM,PI,SE

# Revalida as páginas e descobre links, sem consultar veículos.
node scripts/inspecionar-fontes-gratuitas.cjs --uf AL,PE,BR --verificar

# Produz um relatório JSON para comparar com uma execução futura.
node scripts/inspecionar-fontes-gratuitas.cjs --id al-arapiraca-smtt --verificar > fontes-verificadas.json
```

O modo de rede faz inspeção sequencial, com intervalo de um segundo, prazo de 15 segundos e limite de 2 MiB por resposta. Respeita o acesso registrado: fontes com login, CAPTCHA ou acesso inconclusivo são puladas. Não envia formulário, placa, Renavam ou credencial. Não percorre os documentos encontrados; um retorno identificado como PDF é encerrado sem interpretar ou salvar seu conteúdo. Bytes de transporte podem chegar antes do encerramento.

`linksPdf` contém URLs terminadas em `.pdf`; isso não comprova o conteúdo do arquivo. `linksDocumentosCandidatos` contém outros links de download ou visualização, como os de Arapiraca. `consultaVeicularValidada` permanece `false`: este script descobre e inspeciona fontes; os adaptadores da API fazem a consulta veicular. O relatório não reescreve o catálogo. Código de saída `0` indica relatório produzido, mesmo com falhas por fonte; `2` indica configuração inválida.

O JSON registra `url`, `urlEvidencia`, campos observados, `acesso`, `validacao`, `descobertaPorPlaca`, `integrada`, evidência e limites. `integrada: true` identifica um adaptador existente; `false` não significa portal indisponível. O catálogo é o recorte desta pesquisa, não o inventário de todos os coletores antigos. Fases separadas, páginas de índice e documentos podem ter entradas próprias e não devem ser somados como órgãos independentes.

### Inspeção real do comando

Quatro páginas do catálogo foram verificadas pelo script em 07/12/2026:

| Entrada | Resultado observado |
| --- | --- |
| SMTT Arapiraca | HTTP 200; 15 links candidatos a documentos sem extensão PDF. |
| Editais Detran-AL | HTTP 200; 88 links terminados em PDF e um candidato. A contagem inclui anos diferentes. |
| Catálogo DNIT | HTTP 200 com JSON válido; nenhum documento baixado pelo script. |
| Autuações Detran-RS | HTTP 200, mas nenhum link de documento encontrado no HTML recebido. Descoberta desse catálogo ainda exige tratamento próprio. |

Esses resultados verificam o modo de inspeção. A extração de documentos e a confirmação de autos descritas nas seções anteriores foram feitas separadamente. A chamada real pelo adaptador IMMU retornou cinco autos em 421 ms nesta amostra; essa duração não mede o endpoint nacional completo.

Após a integração de SC, RR e PE, `npm test` no Node 24.23.0 compilou TypeScript e passou **717 testes**, sem falhas. Também passaram a conferência estrutural do catálogo de 62 entradas, seu CLI offline, os links locais da documentação e `git diff --check`. As consultas reais das fontes foram verificadas separadamente dos testes automatizados.

## Como ampliar sem contratar serviços

O maior ganho vem de **ingerir cada documento uma vez e consultar um índice local por placa**. Baixar diários inteiros a cada consulta aumentaria a latência e repetiria tráfego. O replay da resposta de 24 horas e o índice dos documentos devem ter ciclos separados: um edital novo não deve alterar silenciosamente uma resposta ainda válida no cache.

Prioridades apoiadas nas evidências:

1. **DNIT, PRF e RS:** catálogos e PDFs concretos com alcance por órgão, sem depender da UF de registro do veículo. Percorrer catálogos e fases com limites, registrar cobertura temporal e falhas de atualização.
2. **AL, CTTU, Serra e Rio:** documentos recentes com identificação de auto/placa. Validar múltiplos layouts e fases antes de integrar os parsers. No DER-PE já integrado, ampliar para ingestão incremental sem repetir downloads por veículo.
3. **Municípios e diários estaduais:** incorporar Itaporanga, Caicó, Caruaru, Pará de Minas e os demais exemplos comprovados. Ampliar fontes municipais progressivamente, sem confundir uma cidade com toda a UF.
4. **PI e SE:** procurar anexos completos, catálogos públicos alternativos e contribuições locais. Um formulário protegido ou edital sem placa permanece candidato, sem pagar por solver e sem declarar resultado vazio.

Cada contribuição precisa guardar órgão oficial, AIT, placa, fase, data da infração, data da publicação, URL, hash e página de origem quando aplicável. Relacionar fases pelo órgão/AIT evita somar autuação e penalidade como duas multas. Decisão, cancelamento e pagamento são eventos próprios. Prazos de defesa e valores publicados não viram saldo atual.

Para aceitar um adaptador, exigir amostra positiva com identidade confirmada, comportamento explícito para vazio, testes de formato desconhecido/truncado e comprovação de funcionamento sem serviço pago. As amostras usadas em testes devem remover dados pessoais desnecessários. A evidência bruta desta pesquisa ficou na pasta local ignorada `.planning/2026-12-07-scraping-nacional`; as URLs, os recortes e os limites necessários para repetir a investigação acompanham o catálogo versionável.
