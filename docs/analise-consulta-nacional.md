# Análise aprofundada da consulta nacional

Verificação: **07/12/2026**, horário de Brasília. Base: commit `312b780` e alterações locais da rota nacional. Este relatório complementa a [matriz das 27 UFs](cobertura-nacional.md), com novas consultas públicas, leitura de documentos e auditoria de concorrência. Este relatório preserva o diagnóstico daquela etapa. O [pente fino posterior](pente-fino-nacional.md) registra as integrações novas de SC, RR e PE; os defeitos de concorrência descritos abaixo não foram corrigidos por essa ampliação.

## Conclusão e alcance

Há um caminho comprovado para ampliar a **descoberta nacional de ocorrências publicadas**, inclusive de veículos registrados em outros estados. A pesquisa não demonstrou uma consulta pública única que substitua todos os extratos autenticados e confirme o saldo atual de todas as multas do Brasil.

O resultado novo mais relevante são **duas placas da lista encontradas no DER-PE**: uma do Maranhão e outra de Alagoas. O catálogo público do DNIT também oferece uma base federal aproveitável. Isso sustenta organizar a coleta por órgão autuador e consultar os índices de todos os órgãos, sem restringir a busca à UF da placa.

O nome `/multas/nacional` representa agregação de fontes. Não significa 27 coletores estaduais operacionais, integração integral ao RENAINF ou garantia de quitação. O contrato continua com `coberturaNacionalCompleta: false`.

## Achados reais nas placas fornecidas

| Placa/UF | Órgão e fase | AIT | Infração | Evidência | Valor |
| --- | --- | --- | --- | --- | --- |
| UJM9C16/MA | DER-PE, autuação | QD4448813 | 30/08/2026 | Edital de autuação 191, publicação 19/11/2026, página 175 | Não informado |
| QTT1E18/AL | DER-PE, penalidade | AD33542376 | 06/04/2026 | Arquivo de penalidade 142, publicação 19/11/2026, página 51 | R$ 130,16 nominais; saldo atual desconhecido |

Os dois vínculos foram confirmados pelo agente principal em **novos downloads dos PDFs originais**, conferindo página, placa, AIT e SHA-256. O [PDF de autuação](https://www.der.pe.gov.br/images/transito/notificacao_de_autuacao/2026/191_-_Edital_Notifica%C3%A7%C3%B5es_-_DER_-_PE_19.11.2026.pdf#page=175) tem 175 páginas; o [PDF de penalidade](https://www.der.pe.gov.br/images/transito/notificacao_de_penalidade/2026/142_-_Edital_Notifica%C3%A7%C3%B5es_-_Publica%C3%A7%C3%B5es_-_Di%C3%A1rio_Oficial_-_NOTIFICA%C3%87%C3%83O_DE_PENALIDADE_19.11.2026.pdf#page=51), 95 páginas. São associações documentais por placa/UF; os PDFs não confirmam RENAVAM, proprietário ou pagamento atual.

Esses eventos não podem ser identificados como as mesmas multas da tabela original: faltam AITs e ano da consulta de referência. Os editais descrevem notificações após tentativas postais/pessoais; não contêm necessariamente todas as autuações do órgão. Ausência nesse conjunto não comprova ausência de multas.

Hashes SHA-256: autuação `5c9ae0de8829c831b1aa6689e964b87f8b5f440b3df28da4a302008965bbf1d8`; penalidade `a40f16600f9b81da93250b2fea5c4c3c1049c0d0b7396f6d922e6dff846c617a`.

## Alternativas: o que avançou na validação

| Fonte | Evidência nova | Uso sustentado e pendência |
| --- | --- | --- |
| DER-PE | Índices de 2026 com 13 PDFs de autuação e 12 de penalidade; dois documentos integralmente extraídos, com os positivos acima | Prioridade de implementação documental; falta parser de produção validado em outros layouts/períodos |
| DNIT | Catálogo JSON público com 184 documentos de 2026, até 27/11; dois PDFs baixados | Ingestão federal viável; consulta individual anônima não comprovada |
| PRF | Quatro PDFs integralmente extraídos, incluindo autuações e penalidades explicitamente pagas | Ingestão histórica viável; CPAG e pesquisa por veículo continuam sem consulta concluída neste ambiente |
| CTTU/Recife | 156 URLs PDF únicas no índice de 2026; uma amostra de cinco páginas extraída e inspecionada | Fonte municipal candidata; não integrada nem integralmente ingerida |
| RBTRANS/Rio Branco | PDF de nove páginas extraído e inspecionado, 465 registros candidatos | Parser documental viável; catálogo completo e descoberta incremental ainda não confirmados |
| SIT-BA, publicações | Índice com 52 URLs; última lista NAI ultrapassou 20 MiB | Download integral e extração pendentes; esse acervo é diferente do formulário SIT já integrado |
| STTU/Natal | Índice/busca retornaram 403 no acesso direto; PDF expirou por timeout | Conteúdo localizado na web não equivale a coletor operacional |
| SIE/SC | POST real com placa/Renavam retornou alerta de registros não encontrados | Fluxo público confirmado até a resposta negativa; positivo e identificação inequívoca do veículo pendentes |
| TRANSCON/Contagem | Cinco placas MG fornecidas consultadas, todas com “Registro não encontrado.” | Sem positivo; não confirma quitação nem identificação do veículo |
| Radar/Serpro | Formulário placa/Renavam renderizado com hCaptcha ativo | Candidato público com desafio; nenhuma consulta completa validada nesta rodada |

Fontes oficiais: [DER-PE/autuação](https://www.der.pe.gov.br/transito-menu/notificacao-de-autuacao/1472-2026), [DER-PE/penalidade](https://www.der.pe.gov.br/transito-menu/notificacao-de-penalidade/1375-2026), [CTTU/2026](https://cttu.recife.pe.gov.br/2026-0), [RBTRANS](https://www.riobranco.ac.gov.br/wp-content/uploads/2026/02/PMRB-RBTRANS-EDITAL-DE-NOTIFICACAO-DE-AUTUACAO-POR-INFRACAO-DE-TRANSITO-01.2026.pdf), [SIT/publicações](http://sit.infraestrutura.ba.gov.br/multasdo/listapublicacoes.asp), [DOM Natal](https://natal.rn.gov.br/dom), [SIE](https://www.sie.sc.gov.br/gem/consultaMultas.jsp), [Contagem](https://protocolo.transcon.contagem.mg.gov.br/transito/aits/consultar), [Radar cidadão](https://radar.serpro.gov.br/main.html#/cidadao).

### DNIT e PRF: ganho federal com limites verificáveis

O [catálogo DNIT observado na interface pública](https://servicos.dnit.gov.br/services-sior/portal-multas/editais-notificacao?ano=2026) contém 47 documentos de autuação, 40 de penalidade, 28 de advertência, 44 de decisões e 25 de dívida. São **documentos, não multas**. O edital de autuação 156/2026 teve todas as 256 páginas extraídas; o de dívida 025/2026 tem 1.254 páginas, das quais apenas três foram examinadas. Nenhuma das 100 placas apareceu no único edital DNIT integralmente pesquisado. Isso não mede ausência no restante do acervo.

Os links de PDF do DNIT responderam **404 a HEAD e PDF válido a GET**. A triagem baseada só em HEAD produziria falso diagnóstico de indisponibilidade. Dois itens do catálogo também divergiram da data presente no link DOU; as datas precisam ser preservadas separadamente. A [orientação DNIT de 19/01/2026](https://www.gov.br/dnit/pt-br/assuntos/noticias/regularizacao-de-multas-evita-transtornos-e-garante-circulacao-segura) exige Gov.br para acessar as consultas, coerente com a interface observada, embora a carta genérica ainda descreva Consulta Simples.

Na PRF, a última publicação encontrada no catálogo de [autuações](https://www.gov.br/prf/pt-br/assuntos/notificacao-por-edital/notificacao-edital-na) foi 18/02/2026; no de [penalidades](https://www.gov.br/prf/pt-br/assuntos/notificacao-por-edital/notificacao-de-penalidade-np), 13/10/2026. Os quatro PDFs examinados somam nove páginas e não contêm as placas fornecidas. Os documentos [NA 527](https://www.gov.br/prf/pt-br/assuntos/notificacao-por-edital/arquivos/NA_5272026PGsite.pdf/@@display-file/file) e [NP 653](https://www.gov.br/prf/pt-br/assuntos/notificacao-por-edital/notificacao-de-penalidade-np/np_6532026-pgsite.pdf/@@display-file/file) declaram registros pagos. Publicação não significa dívida em aberto.

CPAG continua candidata relevante: a [carta oficial](https://www.gov.br/pt-br/servicos/consultar-e-pagar-multas-de-transito-da-prf) descreve placa/Renavam sem Gov.br. DNS resolveu, mas HTTP e navegador expiraram. Isso comprova falha de acesso neste ambiente, não indisponibilidade nacional nem exigência de Gov.br.

### O que limita saldo e atualização

Autuação, penalidade, decisão e dívida podem ser fases do **mesmo AIT**. Devem ser eventos associados ao órgão/auto, não quatro multas somadas. Advertência não deve virar débito monetário. Valor nominal, prazo de defesa e prazo de pagamento também são campos distintos.

O [manual Serpro atualizado em 06/07/2026](https://centraldeajuda.serpro.gov.br/radar/modulos/sincronizacao-bases-radar-renainf-detran/) documenta divergências de pagamento entre Radar, RENAINF e Detran. Portanto, até uma resposta de base operacional precisa preservar fonte e horário observado. O replay de 24 horas reproduz essa observação; não representa nova confirmação na origem.

Há ainda erros de metadados nos acervos: o link DER-PE rotulado “141” aponta ao arquivo “142”; o índice CTTU informa outubro para um PDF hospedado em pasta de dezembro. O coletor deve seguir links reais, identificar conteúdo e manter proveniência, sem construir URLs incrementando números ou usar mês da pasta como publicação.

## Auditoria da implementação e do replay

Foram reproduzidos **três defeitos condicionais de prioridade média**, sem evidência de corrupção de valores financeiros. Dois dependem de instâncias independentes compartilharem o diretório de cache; o terceiro pode ocorrer em um único processo.

| Achado | Reprodução e impacto | Causa e direção de correção |
| --- | --- | --- |
| C1 — Snapshot válido sobrescrito | A e B coletam a mesma chave ausente. A publica; B publica outro resultado. O próximo HIT de A devolve B, quebrando a promessa de JSON idêntico por 24 h | `rename` substitui o arquivo; mapas de coordenação são locais. Publicação e escolha do snapshot vencedor precisam de coordenação compartilhada e atômica |
| C2 — Limpeza apaga renovação | B lê um registro expirado; A renova; B exclui o mesmo caminho usando a decisão antiga. A próxima chamada faz nova coleta | Leitura e exclusão não são uma operação condicional à versão. A fila local protege somente a mesma instância |
| G1 — Cancelamento compartilhado na Goinfra | A chega ao prazo original de 45 s. B, que entrou depois e compartilhou o PDF, falha após 1,947 s; B isolada conclui em 3,270 s | O trabalho compartilhado usa o sinal do primeiro consumidor. Precisa de prazo próprio ou recuperação para consumidores cujo prazo ainda não acabou |

Referências: [cache: publicação e limpeza](../src/utils/cacheConsultas.ts), [Goinfra: leitura compartilhada](../src/utils/editaisGoinfra.ts). C1/C2 foram demonstrados com dois objetos de cache independentes, mapas separados e o mesmo disco; não foi um teste de implantação com múltiplos processos reais. O agente principal repetiu os probes do cache. G1 usou servidor HTTP local controlado e o código compilado intacto, com o timeout original de 45 segundos.

Duas coletas concorrentes entre processos, por si só, não são o defeito C1: a documentação já limita a deduplicação ao processo. O defeito é mudar o replay ainda válido. Uma leitura extra antes de escrever/apagar, sem atomicidade, não elimina essas corridas.

### Contrato financeiro: o que resistiu à auditoria

Probes com o orquestrador real e fontes controladas confirmaram:

- Fontes parciais vazias mantêm quantidade e totais desconhecidos em `null`.
- Três saldos divergentes para o mesmo órgão/AIT continuam sem saldo consolidado, mesmo após o terceiro valor.
- Valor nominal de R$ 1.000 não entra na soma de dívida; outro auto com saldo conhecido de R$ 20 contribui apenas com esses R$ 20 ao subtotal.
- AITs iguais em órgãos diferentes permanecem separados.

Isso valida cenários do contrato, não a correção de todos os parsers externos. Quando falta código do órgão e a chave recorre ao nome da fonte, a reconciliação entre fontes continua limitada; não houve um par real que demonstrasse duplicação indevida nessa condição.

### Acervo antigo sem diagnóstico suficiente

O [wrapper de Uberlândia](../src/utils/acervoUberlandia.ts) registra falha de sincronização no console e continua consultando o SQLite anterior. Esse fallback é deliberado, mas o cliente não recebe a falha de atualização nem o período efetivamente indexado. Um probe do Python real aceitou consulta de 2023–2026 quando o índice cobria apenas 01–02/01/2023, devolvendo lista vazia.

Isso não cria automaticamente “zero multas” nacional. A limitação é de transparência: a resposta não distingue índice atualizado de índice antigo ou incompleto. Preservar o fallback exige expor versão, atualização, intervalos cobertos e falha da tentativa de refresh.

## Desempenho: onde os 83 segundos foram gastos

Uma nova execução real do agregador, sem cache de resposta, usou SDK0A10 e publicação de 16/06/2023. Ela retornou uma ocorrência histórica após **83,070 segundos**. As durações abaixo se sobrepõem porque as fontes iniciais rodam em paralelo.

| Etapa | Duração | Resultado |
| --- | ---: | --- |
| Goinfra | 17,074 s | Retornou |
| Acervo Uberlândia | 20,646 s | Retornou índice local após falha de atualização |
| SEF-MG | 77,139 s | Falhou com `MG_SEF_VERIFICACAO` |
| Fallback DER-MG/editais | 5,091 s | Começou somente aos 77,948 s |
| Agregador completo | 83,070 s | Uma ocorrência, resposta parcial |

A causa do tempo observado está no [orquestrador](../src/utils/consultaMultasPublicas.ts): ele aguarda todas as fontes do `Promise.all` e só então executa o fallback DER. O fluxo nacional ainda consulta fontes fiscais MG mesmo para essa placa GO. Acrescentar mais tarefas ao mesmo bloqueio não resolve a latência da primeira resposta.

Na etapa anterior, uma consulta HTTP teve coleta de 82,493 s e HIT de 14 ms, com JSON idêntico. Essa medição comprova um replay específico; não é benchmark de 100 veículos, nem percentil de latência. O perfil atual de 83,070 s foi medido diretamente no agregador, não como latência HTTP do cliente.

Outros limites medidos ou demonstrados:

- Uma gravação do cache leu **300 JSONs para 300 registros existentes**; levou 84 ms na repetição local. A limpeza é O(N) por publicação. Com N registros iniciais e 100 novos, são aproximadamente `100N + 4.950` leituras de limpeza, além das leituras normais.
- Um probe com `execFile` controlado mostrou uma sincronização compartilhada seguida de **100 chamadas simultâneas** de consulta ao wrapper Python. Não criou 100 processos reais nem mediu RAM; demonstrou ausência de limitador nessa camada.
- O limitador de navegadores manteve pico 2 em 100 tarefas sintéticas. Sua fila não tem capacidade ou prazo de espera; o timeout de navegação não limita o tempo total de fila.
- HTTP 200 parcial permanece em replay por 24 h, mesmo que uma fonte se recupere. HTTP 502 inconclusivo não é cacheado e repete a coleta. São comportamentos do contrato, não novos defeitos.

## Arquitetura e prioridades recomendadas

1. **Corrigir G1 antes de depender do compartilhamento em lotes; corrigir C1/C2 antes de múltiplas instâncias compartilharem o cache.** Transformar as reproduções em regressões e validar a solução sob os mesmos intercalamentos. Enquanto isso, o replay idêntico não está garantido entre instâncias.
2. **Separar ingestão documental da consulta do usuário.** Jobs listam catálogos, baixam versões novas, extraem e indexam cada documento uma vez. A rota consulta esse índice. Ordem por evidência: DER-PE, DNIT, PRF e CTTU. RBTRANS depende de catálogo; SIT documental e Natal ainda dependem de validação de acesso/volume.
3. **Modelar órgão/auto e seus eventos.** Guardar URL, hash, página, publicação, coleta, placa/UF publicada, AIT, fase e valor nominal separado de saldo atual. Reconciliação de fontes precisa de identificação oficial do órgão; versões/republicações não são novas multas.
4. **Dar orçamento à consulta completa.** Limitar filas e subprocessos, retirar sincronização integral e limpeza de todo o cache do caminho de cada resposta e oferecer processamento assíncrono quando a coleta não couber no prazo. Isso é proposta de evolução, ainda não implementada.
5. **Preservar o replay solicitado.** Novas publicações podem atualizar o índice sem mudar silenciosamente um snapshot válido de 24 h. Uma futura atualização forçada deve ser explícita. Expor horário original, expiração, versão do índice e cobertura permite interpretar a resposta.
6. **Investigar acesso institucional quando o requisito for saldo atual abrangente.** A [orientação Senatran publicada em 30/11/2026](https://www.gov.br/transportes/pt-br/assuntos/transito/senatran/como-funciona-o-acesso-aos-dados-da-senatran) descreve solicitação por pessoa jurídica via Credencia, aprovação, contratação e autorização de acesso. Isso não garante elegibilidade, permissão para qualquer dado nem cobertura contratual específica de multas; exige avaliação do produto e da autorização aplicável.

O benefício da indexação é mensurável no corpus observado: os dois PDFs DER-PE somam 5,73 MB. Baixá-los novamente para cada uma de 100 placas representaria aproximadamente 572,5 MB de documentos, contra uma ingestão compartilhada de 5,73 MB. Essa comparação não prevê o tamanho anual de todos os acervos nem o custo total da infraestrutura.

## Critérios de aceitação e limites da conclusão

A lista de teste tem **100 veículos, 26 UFs e nenhum veículo AC**. Há 99 contagens numéricas, somando 586, e um “débito de multa” sem quantidade. Todas as datas estão sem ano. Portanto, esses números servem como referências históricas; não permitem calcular acurácia ou recuperação atual da API. Dois positivos encontrados não significam 2% de cobertura nacional.

Para promover uma fonte, verificar identificação e associação de cada AIT, positivo/negativo no escopo real, paginação/arquivos processados, fases, datas, falhas explícitas e cobertura temporal. Para o lote, medir separadamente MISS/HIT, fila, duração por órgão, taxa de erro e idade do índice. Antes disso, “100 chamadas simultâneas” é configuração do cliente, não capacidade demonstrada do serviço.

Nesta etapa foram executados probes de contrato, cache, concorrência, atualização do acervo, navegação pública, extração documental e uma consulta real instrumentada. Os dois positivos DER-PE tiveram confirmação independente. `tsc --noEmit` e `git diff --check` passaram; os links locais do relatório foram conferidos. Revisores independentes conferiram os achados técnicos e as fontes federais. A suíte completa de 517 testes é da etapa anterior; não foi reexecutada nesta análise. Nenhum novo coletor ou correção dos três defeitos foi aplicado nesta etapa. As evidências brutas e scripts de reprodução estão no diretório local ignorado `.planning/2026-12-07-scraping-nacional`, com prefixos `aprofundamento-`, `profundo-audit-`, `federal-profundo-` e `acervos-profundo-`; não acompanham um checkout limpo.

Permanecem sem demonstração: consulta completa nas 27 UFs, saldo nacional integral, ingestão de todos os catálogos, todos os layouts históricos e carga real de 100 veículos contra os portais. Nenhum login ou CAPTCHA foi contornado, nem houve emissão de boleto ou uso de serviço pago nesta pesquisa.
