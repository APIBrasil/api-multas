# Fontes gratuitas de multas nas 27 UFs

Verificação em **07/12/2026**, com pesquisa em portais oficiais, código público do GitHub e consultas limitadas a veículos fornecidos para validação. O levantamento distingue fonte descoberta, documento extraído, adaptador implementado e resultado real confirmado.

**Há seis UFs com pelo menos uma fonte integrada e positivo de rede confirmado: AM, CE, GO, PE, RR e SC.** O DER-PE confirmou dois autos em consultas reais, uma autuação e uma penalidade; outra tentativa expirou em 45 segundos. Nenhuma evidência permite marcar as 27 UFs como operacionais ou garantir cobertura estadual integral.

As UFs abaixo identificam a localização do órgão ou acervo. Uma fonte pode registrar infração de veículo emplacado em outra UF. Edital, autuação, penalidade e decisão de recurso são eventos distintos; nenhum deles comprova sozinho dívida em aberto. Valores nominais permanecem separados de `valorAPagar`, e saldo desconhecido permanece `null`.

## Situação por UF

✅ significa uma fonte limitada com positivo identificado em execução real. 🟡 significa implementação parcial, evidência documental ou etapa ainda não validada. “Barreira” descreve o acesso observado; falha local não demonstra indisponibilidade geral do portal.

| UF | Estado | Evidência nova ou consolidada | Limitação | Próxima ação |
| --- | --- | --- | --- | --- |
| AC | Barreira; candidato documental | [Editais Detran](https://www.ac.getran.com.br/site/apps/multa/filtroplacarenavam-consultaedital.jsp) abriram com reCAPTCHA. PDF RBTRANS 01/2026 já havia sido extraído; nova entrada expirou em 18s. | Nenhuma consulta veicular concluída; documento histórico não informa saldo. | Estabelecer catálogo público da RBTRANS e índice de documentos. |
| AL | 🟡 Documentos públicos | [Detran](https://www.detran.al.gov.br/infracoes/notificacoes-nao-entregues/) e [Arapiraca](https://transparencia.arapiraca.al.gov.br/relatorio_gerencial?orgao=19): PDFs de penalidade e autuação de 2026 extraídos, com placa/AIT. | Sem positivo dos veículos amostrados; consulta estadual tem reCAPTCHA. | Parser por fase e paginação controlada; não reaproveitar como operacional o handler legado que falhou. |
| AM | ✅ IMMU Manaus | [IMMU](https://portalmobilidade.prodam.am.gov.br/) já integrado, com amostras de cinco e sete autos. [Índice estadual](https://www.detran.am.gov.br/acesso-informacao/publicacoes/editais/) respondeu com links de 2026. | Cobertura municipal do IMMU; extrato estadual não validado. Valor exibido não confirma saldo. | Manter a integração e tratar o acervo estadual como fonte documental separada. |
| AP | Barreira; catálogo público | POST real no Detran retornou hCaptcha e verificação, sem dados veiculares. [DOE](https://diofe.portal.ap.gov.br/) tem catálogo até 04/12/2026. | Busca textual do DOE ainda não concluída; páginas iniciais não comprovam consulta. | Validar busca e documentos do DOE sem atravessar o desafio estadual. |
| BA | 🟡 SIT, negativo identificado | [SIT](http://smt.derba.ba.gov.br:8180/smt/home.action) já integrada: cinco Nada Consta por placa/Renavam. [Cruz das Almas](https://cruzdasalmas.ba.gov.br/publicacoes-smt) oferece editais de 2026. | Formato positivo da SIT ainda desconhecido; cobertura restrita ao órgão e transporte HTTP. | Manter falha explícita para formato positivo não reconhecido; ampliar o acervo municipal separadamente. |
| CE | ✅ Detran, amostra positiva | [Central do Detran](https://sistemas.detran.ce.gov.br/central/) retornou dez autos no coletor existente. | Uma amostra não comprova todos os veículos ou órgãos autuadores. | Preservar o contrato validado; não confundir recibos municipais com consulta de multas. |
| DF | 🟡 Novo acervo concreto | [DER-DF](https://arquivos.der.df.gov.br/NOT?tipo=1): 48 publicações de autuação nas duas páginas de 2026. Lista do edital 93/2026 teve 131 páginas integralmente extraídas. | Nenhuma placa da amostra apareceu nesse documento. Autuação não é saldo; PDF de penalidade ainda não amostrado. | Implantar catálogo e índice local incremental, distinguindo a lista de veículos do recorte do DODF. |
| ES | 🟡 DER histórico; documentos adicionais | [DER-ES](https://servicos.der.es.gov.br/notificacoesTransito.aspx) integrado com cinco negativos explícitos. [Detran-ES](https://detran.es.gov.br/GrupodeArquivos/editais-de-notificacao-de-multa) e [Serra](https://www.serra.es.gov.br/pagina/edital-de-notificacao-de-penalidade) têm PDFs de 2026 extraídos. | Positivo real do DER pendente; extrato estadual exige identificação. | Conservar o escopo histórico e validar uma amostra positiva antes de ampliar o status. |
| GO | ✅ Goinfra histórica | [Goinfra](https://multas.goinfra.go.gov.br/) já integrada, com um AIT confirmado no PDF de 2023 e ausência explícita em outra amostra. [Goiânia](https://www.goiania.go.gov.br/sing_servicos/consulta-edital-de-notificacao/) aponta formulário por ano/placa. | Formulário Goiânia expirou localmente; mensagem vazia inicial não é consulta. Goinfra não informa saldo. | Preservar Goinfra; validar o transporte e um resultado do formulário municipal antes de integrá-lo. |
| MA | 🟡 Nova busca documental | [Notificacao.xhtml](https://www.detran.ma.gov.br/inicio/paginas/Notificacao.xhtml): dois POSTs JSF públicos concluídos com `rowCount:0`; PDF de fevereiro/2026 teve placa/AIT extraídos. | Respostas vazias não ecoam a identidade. Catálogo paginado anuncia 29 autuações e 18 penalidades, mas não foi todo percorrido. | Validar resultado positivo e paginação JSF; não anunciar Nada Consta financeiro. |
| MG | 🟡 Fontes por órgão e período | DER e Diário responderam dentro dos recortes existentes. [Contagem](https://protocolo.transcon.contagem.mg.gov.br/transito/aits/consultar) teve buscas sem registro; [Pará de Minas](https://diario.parademinas.mg.gov.br/20255) oferece tabela HTML de 2026. | Contagem não confirmou identidade; extrato estadual exige Gov.br. Repositório novo encontrado trata de leilões. | Ampliar parsers municipais com proveniência, preservando os limites de cada fonte. |
| MS | 🟡 Catálogos públicos | [DOE](https://www.diariooficial.ms.gov.br/) e API do [DIOGRANDE](https://diogrande.campogrande.ms.gov.br/) responderam; a API retornou dez de onze itens do recorte. PDF anterior de novembro/2026 contém placa/AIT/valor nominal. | Catálogo não equivale a ingestão completa ou consulta veicular. Detran exige login. | Completar paginação e validar parsers documentais; token legado não foi usado. |
| MT | Barreira; pista comunitária inválida | Detran abriu com reCAPTCHA. Endpoint de gazetas de Cuiabá indicado por código comunitário retornou 404. | SINFRA/JARI documenta decisões, inclusive cancelamentos, sem extrato por placa confirmado. | Localizar catálogo oficial vigente antes de reaproveitar o raspador. |
| PA | 🟡 API de diário confirmada | [Catálogo de Belém](https://sistemas.belem.pa.gov.br/diario-consulta-api/diarios) respondeu com quatro documentos no período, dois na página limitada. | Página de apresentação retornou 500; API funcionou. Detran falhou em TLS local; documento recente não foi extraído. | Paginar a API e validar PDF atual; não atribuir a falha da página à API inteira. |
| PB | 🟡 Editais municipais | [Itaporanga](https://itaporanga.pb.gov.br/cidadao/editais_de_notificacao) tem PDF de autuação com placa/UF/AIT/data/código. | Consulta estadual retornou verificação de segurança. Arquivos anunciados não são corpus ingerido. | Parser e paginação limitada dos editais; não acionar opção de emissão de boleto. |
| PE | ✅ DER, editais públicos | [DER-PE](https://www.der.pe.gov.br/transito-menu/notificacao-de-autuacao/1472-2026): autuação e penalidade confirmadas no adaptador contra a origem, em 13,1s e 37,9s. PDFs reais também passaram na reprodução local. | Outra tentativa expirou em 45s. Cobertura documental por período, sem confirmação de saldo. | Manter diagnóstico de timeout e priorizar índice local incremental para reduzir dependência de downloads por consulta. |
| PI | Lacuna operacional | [STRANS](https://antigo-strans.pmt.pi.gov.br/notificacao-por-edital-2026/) expirou; documento anterior do DOE tinha AIT sem placa no recorte. URL antiga de outro diário devolveu HTML, não PDF. | Nenhuma descoberta automática por placa confirmada. Detran apresenta reCAPTCHA. | Encontrar publicação oficial funcional e verificar o conteúdo recebido. |
| PR | Barreira no extrato; alternativa histórica | Endpoint legado respondeu 401; GIT exige autenticação e extrato público tem CAPTCHA. [Editais hospedados no DER](https://www.der.pr.gov.br/webservices/der/notificacoes) tiveram negativo explícito e PDF de 43 páginas. | PDF identifica Detran/PR; hospedagem DER não define órgão. Catálogo inteiro permanece na página de busca vazia. | Validar positivo por placa e associar somente os documentos efetivamente retornados pela busca. |
| RJ | Barreira de dados; acervo municipal | [Nada Consta atual](https://apps-portal.detran.rj.gov.br/multas/nadaConsta) abriu e exige Renavam/CPF ou CNPJ. [D.O.Rio](https://doweb.rio.rj.gov.br/portal/edicoes/download/14712) contém edital SMTR de 2026 extraído. | CPF/CNPJ não foi fornecido; nenhum envio. Consulta municipal antiga tem CAPTCHA e recorte até abril/2023; DER apresentou falha TLS anterior. | Priorizar o índice documental SMTR; formulário inicial não comprova extrato estadual. |
| RN | Barreira no fluxo simples; acervo municipal | Frontend oficial tem consulta simples separada do login, por placa/Renavam, com reCAPTCHA v3. [Caicó](https://www.caico.rn.gov.br/secretaria.php?sec=155) tem edital de 2026 com placa/AIT. | Nenhum POST estadual sem a etapa CAPTCHA. Scraper GitHub antigo usa área logada e outro frontend. | Parser municipal; não generalizar o login para todos os fluxos nem ignorar o CAPTCHA do fluxo simples. |
| RO | Barreira local; documento histórico | Central e legado Detran falharam na cadeia TLS local; SEMTRAN remete ao legado. Diário AROM de novembro/2026 já havia sido extraído. | TLS não foi desabilitado; hCaptcha observado anteriormente. Sem novo resultado veicular. | Desenvolver o catálogo documental municipal mantendo o diagnóstico de transporte separado. |
| RR | ✅ Diário de Boa Vista | [Busca pública](https://publicacoes.boavista.rr.gov.br/) e PDFs retornaram três autos municipais de 2018 no adaptador real; outra consulta retornou zero publicações. | É busca histórica por publicação. Zero não comprova ausência de multas; outras fases/layouts falham explicitamente. | Manter o parser de autuação, validar os demais layouts e evoluir para índice incremental. |
| RS | 🟡 Acervo amplo confirmado | [Autuações](http://stdetranrs.rs.gov.br/editais-notificacao-autuacoes-infracoes-transito) e [penalidades](http://stdetranrs.rs.gov.br/editais-notificacao-imposicao-penalidades) têm PDFs de 2026 com múltiplos órgãos. | Ainda sem adaptador; documentos são acessados por página intermediária e HTTP. Extrato estadual exige Gov.br. | Coletar catálogo → detalhe → PDF, conciliar órgão+AIT e declarar cobertura temporal. |
| SC | ✅ SIE/CPMR | [Consulta SIE](https://www.sie.sc.gov.br/gem/consultaAutos.do?method=consulta) retornou auto identificado por placa, AIT, data, local e enquadramento. Adaptador registrado na rota nacional. | Restrito às rodovias estaduais SIE/CPMR; não informa valor nem saldo. Vazio sem identidade é erro. | Manter o contrato observado; Detran estadual autenticado permanece fora desta cobertura. |
| SE | Lacuna operacional | Aracaju tem reCAPTCHA; diário de São Cristóvão retornou 403. Handler legado Detran havia retornado erro de aplicativo. | Snippet de parecer com AIT/placa não substitui documento recebido nem comprova saldo. | Encontrar publicação oficial alternativa, sem insistir em desafios ou bloqueios. |
| SP | 🟡 Santos histórico | Santos já existe para 2020–2023. DER da carta antiga retornou 404; domínio alternativo trouxe página básica sem consulta. Prudente/2024 e Piracicaba/2020 são documentos extraídos. | Sem novo extrato estadual validado; Detran exige Gov.br. Documentos antigos não provam atualização em 2026. | Atualizar descoberta municipal e validar período antes de interpretar vazio. |
| TO | Barreira; acervo estadual | Consulta municipal Palmas abriu com reCAPTCHA. DOE de 03/12/2026 já havia sido extraído. | Nenhuma submissão ao formulário; handler legado não extrai multas. | Catálogo e parser do DOE, preservando fase e órgão publicador. |

## Três fontes acrescentadas à rota nacional

`SIE-SC`, `DOM-BOA-VISTA` e `DER-PE-EDITAIS` estão registradas em `POST /multas/nacional`. Registro de código e disponibilidade real são verificações distintas. Uma falha de fonte deve aparecer no diagnóstico, com quantidade desconhecida; não pode ser transformada em lista vazia de sucesso.

| Fonte | Entrada e contrato observado | Resultado e proteção |
| --- | --- | --- |
| SIE-SC | Placa/Renavam. GET inicial e um POST no formulário público `gemautoForm`, com `entity.cdPlaca`, `nuRenavam`, `nuAuto=''`; sessão isolada e action no mesmo host/caminho. HTML ISO-8859-1. | Confere placa na seção de resultado e AIT/data/local/enquadramento nas tabelas. Identificadores dos links auxiliares presentes devem concordar com o título; links não são acessados. Nome do infrator não sai do adaptador. 20s totais e 2 MiB por página. |
| DOM-BOA-VISTA | Placa e período de **publicação**. GET `/api/v1/diarios?page=N&q=PLACA`; reconstrói `q`, ausente nos links da API. Baixa somente PDFs oficiais selecionados no recorte. | Highlights não geram autos. Confere edição/data do PDF, autoria e colunas; rejeita menções fora do layout de autuação reconhecido. Até 20 páginas de busca, três PDFs, 2 MiB por JSON, 20 MiB por PDF e 40 MiB de PDFs. Prazo de 45s inclui espera na fila; as duas vagas de processamento só são liberadas após encerrar os workers. |
| DER-PE-EDITAIS | Placa e período de **publicação**. Descobre anos nos índices oficiais de autuação/penalidade, valida catálogo e seleciona PDFs pelas datas publicadas. | Lê registros completos e concilia o mesmo AIT entre fases. Ano ausente do catálogo gera fora de cobertura; excesso de três PDFs exige reduzir período. 45s totais, 1 MiB por página HTML, 20 MiB por PDF e 40 MiB por consulta. Dois positivos de rede e um timeout observados. |

SIE e Boa Vista retornam `valor:null`, `valorAPagar:null` e `totalAPagarConhecido:null`: valor nominal e saldo são desconhecidos. DER-PE pode informar o valor nominal de penalidade, como R$ 130,16 no documento amostrado, mantendo `valorAPagar:null` e `totalAPagarConhecido:null`. Nenhuma das três fontes emite guia ou efetua pagamento.

Para consultar pela API, substitua os placeholders pelos dados autorizados e pelo token configurado na aplicação:

```http
POST /multas/nacional HTTP/1.1
Host: SUA_API
Content-Type: application/json
token: SEU_TOKEN

{
  "placa": "SUA_PLACA",
  "renavam": "SEU_RENAVAM",
  "dataInicial": "2026-11-19",
  "dataFinal": "2026-11-19"
}
```

As datas filtram publicação nas fontes documentais. A resposta mantém `coberturaNacionalCompleta:false` e diagnósticos por fonte. O cache de 24 horas pode reproduzir um resultado armazenado antes da entrada dos novos adaptadores.

Para reproduzir os contratos localmente com Node 24 e dependências já instaladas:

```sh
npx tsc
node --test test/multas-sie-sc.test.cjs test/diario-boa-vista.test.cjs test/editais-der-pe.test.cjs
```

Para uma verificação da fonte real, use os métodos abaixo no JavaScript compilado, com placa/Renavam de veículo autorizado em variáveis de ambiente. Em fontes documentais, comece com um intervalo pequeno de publicação; um período longo pode exceder o limite de PDFs.

```js
const { multasSieSC } = require('./dist/utils/multasSieSC');
const { diarioBoaVista } = require('./dist/utils/diarioBoaVista');
const { editaisDerPE } = require('./dist/utils/editaisDerPE');

(async () => {
  console.log(await multasSieSC.consultar(process.env.PLACA_AMOSTRA, process.env.RENAVAM_AMOSTRA));
  console.log(await diarioBoaVista.consultar(process.env.PLACA_AMOSTRA, '2018-05-04', '2018-06-11'));
  console.log(await editaisDerPE.consultar(process.env.PLACA_AMOSTRA, '2026-11-19', '2026-11-19'));
})().catch(console.error);
```

Execute apenas a chamada da fonte que pretende validar. Os períodos são os das amostras documentais validadas, não uma promessa de resultado para qualquer placa. Remova overrides locais de origem ao verificar a fonte oficial.

## Acervos com melhor próxima implementação

**DER-DF:** o catálogo `NOT?tipo=1&ano=2026&page=2` tem paginação verificável. Na mesma linha, a âncora do edital aponta a um recorte do DODF (`type=1`), e a faixa de placas aponta à lista (`type=3`). O identificador opaco do arquivo muda entre leituras; use fase, edital, data e hash de conteúdo para deduplicar. A lista de autuação examinada tem placa, AIT, data, código e prazo da notificação, sem valor nominal. O ano do edital pode diferir do ano de publicação.

**Detran-RS, DNIT e PRF:** possuem documentos concretos de alcance amplo por órgão. O [catálogo DNIT](https://servicos.dnit.gov.br/services-sior/portal-multas/editais-notificacao?ano=2026) retornou 184 documentos de 2026 na pesquisa anterior. A PRF publica [autuações](https://www.gov.br/prf/pt-br/assuntos/notificacao-por-edital/notificacao-edital-na) e [penalidades](https://www.gov.br/prf/pt-br/assuntos/notificacao-por-edital/notificacao-de-penalidade-np), inclusive publicações de pagamento. Consulta completa autenticada, falha do CPAG e CAPTCHA do Radar continuam separados dos acervos públicos.

A expansão recomendada é um catálogo incremental com documentos identificados por hash, extração limitada e índice local por placa/AIT. A API consulta esse índice e informa período coberto, atualização e falhas. Baixar todos os anos em cada requisição não é necessário para atender uma busca, e uma atualização incompleta não deve produzir declaração de cobertura completa.

## O que o GitHub acrescentou

Código público foi tratado como pista e comparado com o endpoint atual. Resultados do próprio repositório não constituem confirmação independente. Não foram usados segredos, tokens de apps, credenciais publicadas, solvers ou serviços pagos.

| Repositório e revisão examinada | Licença / uso possível | Decisão |
| --- | --- | --- |
| [okfn-brasil/querido-diario](https://github.com/okfn-brasil/querido-diario/tree/c865658114970927df95ce3baa7ae99e833a2ab4) — `c865658114970927df95ce3baa7ae99e833a2ab4` | MIT. Raspadores forneceram pistas de Boa Vista, Belém e Campo Grande. | Catálogos foram verificados independentemente. O endpoint de Cuiabá retornou 404; caminhos dependentes de serviços comerciais não atendem ao objetivo gratuito. |
| [jeffinish/scraping-detranmg](https://github.com/jeffinish/scraping-detranmg/tree/99ed89022f6338f112686746bd861abc77b98adc) — `99ed89022f6338f112686746bd861abc77b98adc` | MIT, confirmada no arquivo LICENSE. | Trata de leilões e lotes, não consulta multas; código não utilizado. |
| [domingosjm/SC](https://github.com/domingosjm/SC/tree/1124aa48a14e55de71ce44f45f625ddd87de7306) — `1124aa48a14e55de71ce44f45f625ddd87de7306` | Sem licença declarada na API consultada. | Código do Detran estadual inclui CAPTCHA; não demonstra alternativa livre. A SIE usa contrato oficial diferente. |
| [gideaofigueiredo/detran-rn-debitos-scraper](https://github.com/gideaofigueiredo/detran-rn-debitos-scraper/tree/ed8213a2d1b3990c7ade2c2102e616707a2819b9) — `ed8213a2d1b3990c7ade2c2102e616707a2819b9` | Arquivado, sem licença declarada. | Login CNPJ/senha e frontend antigo; não reutilizado. |
| [LuisTapia08/BOT-CONSULTOR-DE-MULTAS-AM-](https://github.com/LuisTapia08/BOT-CONSULTOR-DE-MULTAS-AM-) — árvore `0d3640908ab1744630e0471f5e983f53b2b6ae70` | Sem licença declarada. | Aponta ao IMMU já integrado; não comprova nova cobertura e não foi incorporado. |
| [GOM001/crawler_dinit](https://github.com/GOM001/crawler_dinit) — árvore `4cf007d7490dd407001fd2f6cfbe06b23ad06730` | Sem LICENSE na árvore examinada. | Usa Selenium e extensão anticaptcha; não executado nem considerado solução gratuita validada. |
| [mcp-dir/multas-mcp](https://github.com/mcp-dir/multas-mcp) — árvore `a27272e61879cba1df9b1bc8ba548b38f19d34d5` | MIT dos manifestos/documentação; backend proprietário. | Declara pagamento por consulta; descartado para este objetivo. |
| [mcp-dir/detran_pi_multas-mcp](https://github.com/mcp-dir/detran_pi_multas-mcp/tree/9eb45d9d9131f47aa979c1fb6109d0bbb22abe91) — `9eb45d9d9131f47aa979c1fb6109d0bbb22abe91` | MIT. | Metadados declaram cobrança por consulta/créditos; nenhuma chamada comercial realizada. |
| [rpsjr/fleet_vehicle_traffic_infractions](https://github.com/rpsjr/fleet_vehicle_traffic_infractions/tree/952455ab448d967394785571fcb27865a593954a) — `952455ab448d967394785571fcb27865a593954a` | AGPL-3.0. | Endpoint baiano em `models/multas_ba.py` foi verificado e retornou 404, com mensagem de rota não mapeada; código não copiado. |
| [naiconmartins/debtfleet-fullstack](https://github.com/naiconmartins/debtfleet-fullstack) — árvore `0f63204cd22a5af5f6ed821cf4877e1ea8d89bcd` | Sem LICENSE na árvore examinada. | Classe chamada DetranSP aponta à consulta de IPVA da Sefaz. Abertura foi rejeitada pelo WAF, sem enviar veículo; não confirma consulta de multas. |

## Verificação e limites da conclusão

SIE-SC: compilação e 44 testes focais passaram, incluindo identidade, conflito de AIT entre título/links, cookies concorrentes, bloqueios e prazo total. O adaptador também retornou o auto real na origem. Boa Vista: 40 testes focais passaram e a execução real confirmou três autos nos dois PDFs de 2018. DER-PE: os PDFs reais foram reproduzidos em servidor local; depois, duas consultas na origem confirmaram os autos de autuação e penalidade, em 13.149ms e 37.904ms. Uma tentativa anterior expirou em 45.011ms.

A revisão cruzada de Boa Vista cobriu falsos positivos, paginação e limites declarados. Uma verificação adicional encontrou espera na fila além do prazo; a correção foi revisada e testada com quatro consultas, deadline controlado e workers simulados na fronteira externa. O teste confirmou timeout na fila, ausência de download após expiração e retenção da vaga até encerrar o worker. Após a integração final, `npm test` no Node 24.23.0 compilou TypeScript e passou **717 testes**, sem falhas, em 182,3 segundos. Também passaram a estrutura do catálogo de 62 entradas, as 27 UFs únicas e ordenadas no README, os links locais da documentação e `git diff --check`. Não há script de lint configurado no projeto. Estes testes não garantem disponibilidade permanente de portais externos.

Os detalhes anteriores permanecem em [cobertura nacional](cobertura-nacional.md), [fontes gratuitas](fontes-gratuitas.md) e [diagnóstico do Paraná](detran-pr.md). Falhas de TLS, timeout, CAPTCHA, login, HTML inesperado e resposta sem identidade são diagnósticos, não ausência de multas.
