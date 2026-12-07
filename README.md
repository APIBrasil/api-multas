# 💵 API de Multas Brasil 
A ideia desse repositório é centralizar e obter dados de Multas de todos os Detrans, através da técnica de Web Scraping e retornar os dados das multas em JSON

## Status do Scrap
Você pode acompanhar o status de cada scrap no link abaixo

<a href="https://status.apibrasil.com.br/status/whatsapp"> https://status.apibrasil.com.br </a>

## Consumindo com Javascript
```ts
(async () => {
    const host = 'http://localhost:2222'; // seu localhost
    const token = '1234567890'; // você deve criar qualquer token
    const response = await fetch(host + '/multas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', token },
        body: JSON.stringify({ placa: 'ABC1D23', renavam: '00000000000' }),
    });
    console.log(await response.json());
})();
```

## Consulta genérica

`POST /multas` reúne as fontes públicas integradas, sem exigir uma UF na URL ou no corpo. Envie placa e Renavam como texto para preservar os zeros à esquerda. O header `token` usa o valor de `TOKEN` do próprio servidor local. O agregador não usa login Gov.br, CPF/CNPJ, serviços pagos ou credenciais dos controllers legados. Este cURL pode ser importado no Postman.

```bash
curl --request POST 'http://localhost:2222/multas' \
  --header 'Content-Type: application/json' \
  --header 'token: 1234567890' \
  --data-raw '{"placa":"ABC1D23","renavam":"00000000000"}'
```

A resposta contém `homolog`, `data` e `consulta`. Em `consulta`, `status` indica `parcial` ou `inconclusiva`, `fontesConsultadas` lista somente fontes efetivamente acionadas e `fontesIndisponiveis` lista seus códigos de falha. `codigo` e `mensagem` explicam o resultado; `situacaoMultas` distingue `ocorrencias_encontradas`, `sem_ocorrencias_nas_fontes` e `nao_apuradas`. Dados fiscais disponíveis com multas desconhecidas retornam `MULTAS_NAO_APURADAS`, mesmo com HTTP 200. `coberturaNacionalCompleta` permanece `false`: a cobertura integral das 27 UFs ainda não foi validada. Uma fonte municipal, fiscal ou federal não substitui o extrato de todos os órgãos de uma UF.

As rotas anteriores permanecem para compatibilidade. `/multas/mg` conserva o envelope `homolog`/`data`, os cabeçalhos `X-MG-*`, as consultas só por placa e a seleção legada de `fonte`. Os exemplos antigos que usam o pacote `api-multas` e uma UF referem-se a essas rotas legadas.

O campo `data.debitosMultas.ocorrencia` reúne as infrações encontradas. Cada ocorrência tem `dataHoraMulta`, `dataVencimento`, `descricao`, `fonte`, `identificador`, `linhaDigitavel`, `local`, `uf` e `valor`. Quando informados pela fonte, `orgaoAutuador` contém o código oficial de seis dígitos e `valorAPagar` contém o saldo exibido para aquele auto. `valor` conserva o valor nominal/publicado, que pode continuar visível depois do pagamento. A deduplicação usa órgão autuador e AIT; valores a pagar divergentes para o mesmo auto ficam desconhecidos. O retorno também inclui `dadosDoVeiculo`, `debitosDPVAT`, `debitosIPVA`, `debitosLicenciamento`, `outrosDebitos`, `pdf` e `restricoes`. Os saldos e os campos que a fonte não informa ficam `null`.

## Replay da consulta por 24 horas

`POST /multas` salva em disco a resposta HTTP 200 completa, inclusive resultados parciais e o link do PDF. Repetir a mesma consulta durante **24 horas** devolve o mesmo JSON, sem abrir os coletores nem gerar outro relatório. A validade começa no início da coleta original e não é renovada pelos acessos. Depois do vencimento, a próxima chamada realiza uma nova coleta. Os dados fiscais também permanecem como estavam na consulta original durante esse replay.

A chave usa placa e RENAVAM normalizados, período e opção `incluirPagas`. Placa com hífen ou em minúsculas e RENAVAM abreviado com nove dígitos reutilizam o mesmo resultado após normalização. Quando as datas são omitidas, a virada do dia não interrompe um replay ainda válido; o ano de fabricação continua distinguindo consultas. Autenticação e validação permanecem obrigatórias em cada chamada. Erros, inclusive HTTP 502 inconclusivo, não ficam armazenados por 24 horas.

O corpo permanece igual. Os headers informam se houve replay:

| Header | Significado |
| --- | --- |
| `X-Consulta-Cache: MISS` | Consulta nova concluída e salva. |
| `X-Consulta-Cache: HIT` | Resposta recuperada do cache. |
| `X-Consulta-Cache: COALESCED` | Chamada compartilhou uma consulta já em andamento. |
| `X-Consulta-Cache: BYPASS` | Resposta não armazenada, por falha da consulta ou indisponibilidade do cache. |
| `X-Consulta-Cache-Criado-Em` | Início da validade, em ISO 8601. |
| `X-Consulta-Cache-Expira-Em` | Vencimento fixo do resultado, em ISO 8601. |

O diretório padrão é `.cache/consultas`, ignorado pelo Git; configure `CONSULTA_CACHE_DIR` para alterá-lo. O replay sobrevive a reinícios quando esse diretório e `PDF_STORAGE_DIR` são preservados. Um PDF removido ou vencido exige nova consulta. Em múltiplas instâncias, compartilhe os dois diretórios e a mesma configuração pública; a deduplicação de chamadas em andamento vale dentro de cada processo. Registros expirados são removidos ao salvar novas consultas. As rotas legadas mantêm seu comportamento anterior.

## Consultas simultâneas da lista de veículos

O script inclui os 100 veículos da tabela de referência em `scripts/dados/veiculos-multas.json`. Com a API iniciada em outro terminal (`npm start`), execute:

```powershell
npm run consultar:multas -- --simular
npm run consultar:multas
```

O script lê `TOKEN` e `PORT` do `.env` local. O padrão é três requisições simultâneas para `http://localhost:PORT/multas` (porta 3000 quando não configurada), com timeout de quinze minutos por requisição. Para testar outro servidor, use `--url` e configure `MULTAS_API_TOKEN` no ambiente. `MULTAS_API_URL` também define a URL base.

```powershell
# Dez consultas em andamento; os demais veículos entram conforme as anteriores terminam.
npm run consultar:multas -- --concorrencia 10

# Disparar os 100 veículos simultaneamente.
npm run consultar:multas -- --concorrencia 100

# Selecionar parte da lista e salvar as respostas completas.
npm run consultar:multas -- --uf MG,SP --limite 5 --salvar-respostas
npm run consultar:multas -- --placa QTT1E18 --timeout-ms 1200000
npm run consultar:multas -- --help
```

Cada execução cria uma pasta em `resultados/`, ignorada pelo Git, com `resumo.json`, `resumo.csv` e `resultados.ndjson`. Os relatórios mostram HTTP, tempo por veículo, quantidades encontradas e de referência, diferença, situação da consulta e fontes indisponíveis. O resumo inclui tempos médio, p50 e p95. O NDJSON grava cada resultado concluído para permitir inspeção mesmo se o processo for interrompido. `--salvar-respostas` acrescenta um JSON por veículo, incluindo a URL do PDF devolvida pela API. Use `--saida` para escolher outra pasta e `--arquivo` para fornecer outra lista no mesmo formato. Ao importar o CSV em uma planilha, defina RENAVAM como texto para manter os zeros iniciais; o JSON já preserva esse tipo.

A UF só filtra e identifica os veículos no relatório: todas as consultas usam a rota genérica `/multas`. As quantidades e datas originais são referências históricas, não critérios automáticos de aprovação. A anotação `radar` é preservada, e o registro de AP não tem quantidade numérica. Uma quantidade `null` permanece desconhecida, mesmo com HTTP 200.

O lote classifica o conteúdo da resposta:

- `parcial_com_ocorrencias`: autos encontrados nas fontes consultadas.
- `parcial_sem_ocorrencias`: quantidade zero confirmada nessas fontes; não comprova ausência nacional.
- `parcial_sem_multas_apuradas`: quantidade desconhecida, mesmo com HTTP 200 e dados fiscais disponíveis.
- `inconclusiva`: consulta sem conclusão, incluindo HTTP 502 com diagnóstico válido.
- `erro_http`, `resposta_invalida`, `timeout` e `erro_rede`: falhas técnicas distintas.

O terminal explica as falhas das fontes, e CSV/NDJSON preservam seus códigos. `resumo.porResultado` conta cada classificação; `sucessos` conta quantidades apuradas nas fontes, inclusive zero. A saída é 0 quando todas as quantidades foram apuradas, 1 quando há quantidade desconhecida, consulta inconclusiva ou falha técnica, e 2 para configuração/execução inválida. Divergências em relação às referências históricas não alteram o código de saída. Nenhuma dessas classificações comprova cobertura nacional completa.

Os coletores de navegador integrados compartilham uma fila FIFO com no máximo dois navegadores por processo da API; a SEF-MG permite uma consulta por vez, com contexto isolado por veículo. Coletores HTTP, como DETRAN-CE e Santos, não consomem vagas dessa fila. O timeout interrompe a espera do script, mas não cancela o trabalho já iniciado no servidor. O script não repete requisições automaticamente.

## PDF da consulta

As consultas agregadas em `/multas` e `/multas/mg` retornam em `data.pdf` uma URL HTTP(S) para abrir ou baixar o relatório. Exemplo local: `http://localhost:2222/relatorios/<identificador-aleatorio>.pdf`. O arquivo usa o mesmo modelo A4 em todas as consultas: capa com placa e Renavam, resumo financeiro, IPVA, licenciamento, multas, restrições e fontes. As páginas têm cabeçalhos e numeração; listas longas continuam nas páginas seguintes.

O PDF é gerado localmente com [PDFKit](https://pdfkit.org/) e salvo em disco, sem serviço pago ou nova consulta aos portais. Ele retrata os dados da própria resposta. Campos ausentes aparecem como “Não informado” e saldos não apurados como “Desconhecido”; o subtotal conhecido não é apresentado como saldo completo. `restricoes: null` permanece desconhecido também no relatório. A data de geração do documento é distinta da emissão do extrato fiscal. O período solicitado se aplica à pesquisa nos acervos, não a todos os débitos ou registros das demais fontes.

O link vale por **24 horas** e funciona sem enviar o token da API. Quem possuir a URL poderá acessar o PDF durante esse período. O identificador contém 192 bits aleatórios e não inclui placa, Renavam ou credenciais. O arquivo permanece disponível após reiniciar a API, desde que o diretório de armazenamento seja preservado. Links expirados ou inexistentes retornam HTTP 404; arquivos vencidos são removidos ao publicar novos relatórios.

Configure `PUBLIC_BASE_URL` com o endereço acessível aos clientes (por exemplo, `https://api.exemplo.com`); sem essa variável, a URL usa `http://localhost:<PORT>`. Em proxy com prefixo de caminho, inclua-o nessa variável. `PDF_STORAGE_DIR` define o diretório local dos arquivos; o padrão é `.cache/relatorios-pdf`, ignorado pelo Git. Em contêiner ou múltiplas instâncias, mantenha esse diretório em volume persistente compartilhado para que qualquer instância sirva o mesmo link.

Para salvar o arquivo recebido em Node.js:

```js
import { writeFileSync } from 'node:fs';

const resposta = await response.json();
if (resposta.data?.pdf) {
    const arquivo = await fetch(resposta.data.pdf);
    if (!arquivo.ok) throw new Error(`Download do PDF: HTTP ${arquivo.status}`);
    writeFileSync('consulta-veicular.pdf', Buffer.from(await arquivo.arrayBuffer()));
}
```

Uma consulta inconclusiva mantém HTTP 502 e inclui a URL de um PDF que informa a ausência de dados e as falhas das fontes. Erros de entrada ou autenticação não geram relatório. Uma falha na geração ou gravação do arquivo retorna HTTP 500 com `code: "PDF_GENERATION_FAILED"`; uma falha ao ler o arquivo no download retorna HTTP 500 com `code: "PDF_DOWNLOAD_FAILED"`. As rotas legadas que selecionam uma fonte individual conservam seu formato original.

## Fontes públicas integradas

- **Detran-CE** consulta placa e Renavam no formulário público, mantém uma sessão por veículo e lê a lista oficial de multas por HTTP. Confere a placa, a quantidade declarada e os identificadores dos autos. Preserva órgão autuador, valor nominal e valor a pagar; não emite boletos. `consulta.resultadosPorFonte` registra sua quantidade e subtotal no escopo da fonte. Uma ausência explícita no CE, sozinha, não transforma a consulta agregada em sucesso nem seus valores desconhecidos em zero. Veículo não reconhecido, desafio humano, autenticação ou resposta incompleta produzem diagnóstico de falha. [Consulta oficial](https://sistemas.detran.ce.gov.br/central/veiculos/detalhamento_servico?codigo=0)
- **DER-MG** pesquisa por placa e Renavam os autos do órgão 113200. A rota também busca editais públicos por placa quando a consulta de autos fica indisponível ou vazia. Apenas um auto identificado pode aparecer na lista de multas. [Consulta oficial](https://portal.der.mg.gov.br/obras-multas-frontend/#/consulta-autos) · [Editais desde junho de 2021](https://der.mg.gov.br/multas/editais-de-autuacao-penalidade-apos-15-de-junho-de-2021)
- **Detran-MG** tenta o extrato estadual com placa e Renavam. Quando o portal exige Gov.br, a rota reúne as ocorrências disponíveis nas demais fontes. [Serviço oficial](https://www.mg.gov.br/servico/consultar-situacao-do-veiculo)
- **Fazenda de MG** consulta o Renavam e confere a placa no extrato. Os saldos de IPVA e licenciamento cobrem os exercícios exibidos pela Fazenda. Uma categoria com todos os pagamentos confirmados traz `totalDebito: 0`. Quando há cobrança confirmada, `ocorrencia` informa o exercício, a descrição e o valor. Se outro exercício tiver saldo desconhecido, a categoria conserva as cobranças confirmadas e traz `totalDebito: null`. [Consulta oficial de IPVA e taxa de licenciamento](https://veiculosmg.fazenda.mg.gov.br/buscar-renavam/)
- **Diário Oficial de MG** busca todas as páginas com as grafias da placa com e sem hífen. A janela padrão cobre dez anos. Envie `anoFabricacao` para limitar o início ao ano do veículo, ou `dataInicial` e `dataFinal` no formato `YYYY-MM-DD` para escolher o período. Só os autos associados no mesmo registro à placa e ao órgão 113100 entram nas ocorrências. Quando uma ficha de edital publica a placa e o chassi completo juntos, a rota preenche `dadosDoVeiculo.chassi`. Se as fichas lidas trouxerem chassis diferentes para o veículo, o campo fica `null`. [Acervo do Jornal Minas Gerais](https://www.mg.gov.br/servico/consultar-o-acervo-do-jornal-minas-gerais)
- **Diário Oficial de Uberlândia** combina a busca no portal municipal, disponível desde outubro de 2026, com as edições históricas distribuídas pelo projeto aberto Querido Diário. A consulta histórica usa as datas de publicação e extrai a linha que contém a placa e o AIT. A autuação e a penalidade do mesmo órgão e AIT entram uma única vez. O valor vem da publicação. A cobertura depende das edições disponíveis em cada acervo. [Diário municipal](https://diario.uberlandia.mg.gov.br/) · [Catálogo de Uberlândia](https://api.queridodiario.org.br/aggregates/MG?territory_id=3170206)
- **Diário Oficial dos Municípios Mineiros (AMM-MG)** pesquisa a placa com e sem hífen no mesmo período do Diário estadual. A busca abrange as prefeituras que publicam no acervo e depende do texto indexado pelo portal. Uma ocorrência entra no JSON quando o edital permite associar a placa ao número do auto. [Busca pública da AMM-MG](https://www.diariomunicipal.com.br/amm-mg/pesquisar)
- **CET-Santos (editais)** consulta por placa as publicações disponíveis no portal municipal VTX, com cobertura declarada de 01/01/2020 a 14/08/2023. Filtra pela data da publicação e reúne uma única ocorrência por AIT, mesmo quando há editais de autuação e de penalidade para o mesmo auto. Retorna a data da infração e o enquadramento publicados. Valores e situação atual de pagamento permanecem desconhecidos. [Consulta pública em editais](https://www.vtx2.com.br/infracoes/index.php?p=pesqMultas)

Os editais de Santos são consultados por `POST /multas`, inclusive para veículos registrados em outros estados. Também estão disponíveis na rota de compatibilidade `/multas/mg`. A API não possui a rota `/multas/sp`. A quantidade de autos encontrados em editais históricos não confirma o total atual do RENAINF.

Na rota legada `/multas/mg`, apenas `{"placa":"ABC1D23"}` permite pesquisar os diários e editais públicos. Nessa rota, `"fonte":"der"`, `"fonte":"detran"` ou `"fonte":"diario"` seleciona uma fonte no formato original. A rota genérica `/multas` exige também o Renavam e reúne as fontes integradas.

`quantidade` conta as ocorrências recuperadas. Se o extrato do Detran-MG estiver indisponível e nenhuma fonte identificar um auto, a lista e a quantidade ficam `null`. Se esse extrato confirmar uma lista vazia e as outras fontes também não encontrarem autos, o retorno traz `[]` e quantidade `0`, restritos às fontes consultadas. Uma lista vazia do Detran-CE é registrada somente em `consulta.resultadosPorFonte` e não transforma os campos agregados desconhecidos em zero. Sem outros dados recuperados ou extrato confirmado do Detran-MG, a API retorna HTTP 502. Nenhuma dessas ausências comprova ausência nacional de multas.

Na rota legada `/multas/mg`, o header `X-MG-Consulta-Status` indica `inconclusiva` quando nenhum dado foi recuperado, ou `parcial` quando há informações disponíveis. O cabeçalho `X-MG-Fontes-Indisponiveis` lista os códigos das fontes que falharam, quando houver. Por exemplo, `DER_MG_PORTAL_TIMEOUT` indica que o DER não concluiu a consulta no prazo. A rota genérica traz esses diagnósticos no objeto `consulta`. Campos `null` indicam informação desconhecida, não ausência de débito.

Na rota legada, os headers também mostram o resultado da consulta fiscal. `X-MG-SEF-Status` indica `ok`, `parcial` ou `cache` quando há extrato. `X-MG-SEF-Exercicios` lista os anos e `X-MG-SEF-Consultado-Em` informa a data e hora de emissão, quando disponível. A consulta tenta a Fazenda a cada pedido. Se o portal exigir verificação ou estiver indisponível, o servidor pode usar o último extrato completo da mesma placa e Renavam por até uma hora após sua emissão. O cache fica na memória do processo. Sem extrato válido, os saldos ficam `null` e o diagnóstico indica o motivo, por exemplo `MG_SEF_VERIFICACAO`. Consultas legadas só pela placa trazem `renavam_necessario`.

A consulta da SEF-MG usa o [Camoufox local](https://github.com/CamouBrowser/camoucore/blob/main/typescript/camoufox/docs/README.md), navegador de código aberto baseado no Firefox, controlado pelo Playwright no Node.js. Instale o navegador com `npm run browser:install` após `npm install`. A coleta usa a conexão do servidor e não requer conta, token de serviço, proxy ou serviço de resolução de CAPTCHA. O portal ainda pode exigir verificação, informada pelo código `MG_SEF_VERIFICACAO`.

Para reutilizar uma instalação do Camoufox, informe o caminho absoluto do executável em `CAMOUFOX_EXECUTABLE_PATH`. Mantenha os demais arquivos do navegador no diretório original. Deixe essa variável vazia para usar o navegador instalado no cache pelo comando `npm run browser:install`.

O extrato fiscal cobre IPVA e taxa de licenciamento. O saldo histórico de DPVAT fica `null` com `X-MG-DPVAT-Status: historico_indisponivel`. O saldo total do veículo também fica `null` enquanto houver categorias desconhecidas.

`totalDebitoConhecido`, disponível em `dadosDoVeiculo`, `debitosIPVA`, `debitosLicenciamento` e `debitosMultas`, informa a soma dos débitos confirmados mesmo quando o saldo completo não está disponível. O subtotal de multas soma somente `valorAPagar` válido dos autos já deduplicados; valores nominais não entram. O subtotal do veículo reúne esses valores e os saldos fiscais conhecidos. Por exemplo, IPVA de R$ 5.305,08 e licenciamento de R$ 447,71, sem saldo de multas conhecido, produzem `dadosDoVeiculo.totalDebitoConhecido: 5752.79`. `totalDebito` permanece `null` quando o saldo completo não pode ser apurado. Se nenhum valor for conhecido, o subtotal também será `null`; uma lista vazia confirmada por uma fonte informa subtotal zero nesse escopo, sem comprovar quitação nacional.

Quando o DER-MG confirma a grafia antiga da placa para o mesmo Renavam, a consulta conjunta também pesquisa essa grafia nos diários. O valor publicado de cada auto aparece em `debitosMultas.ocorrencia[].valor`. O saldo de multas permanece desconhecido quando as fontes só confirmam autuações.

Com o Renavam, a rota usa os AITs encontrados nos editais de Uberlândia para consultar a situação de cada um na Settran. O retorno padrão exclui os que a Prefeitura marcou como pagos. Envie `"incluirPagas": true` para incluir esses autos. Quando o órgão só publica o edital, a ocorrência aparece com o valor disponível e a situação de pagamento continua desconhecida. [Serviço municipal de multas](https://www.uberlandia.mg.gov.br/prefeitura/secretarias/transito-e-transportes/multas-de-transito-2/)

O índice histórico de Uberlândia requer Python 3.10 ou superior com a biblioteca padrão. A primeira consulta baixa os arquivos públicos dos anos solicitados e monta um banco SQLite. As seguintes reutilizam esse banco. A atualização consulta o catálogo pelo código do município, e a busca da placa ocorre no servidor local. Para escolher o interpretador ou o caminho do banco, configure `MG_ACERVO_PYTHON` ou `MG_UBERLANDIA_ACERVO_DB`. Por padrão, o banco fica em `api-multas/uberlandia.sqlite3` no diretório de cache do usuário.

Na janela padrão de dez anos testada em dezembro de 2026, o banco ocupou cerca de 514 MiB. O complemento lê as edições individuais disponíveis após o último arquivo anual. Há lacunas entre essas edições e o início do portal municipal atual.

## Cobertura dos estados

Cobertura integral das 27 UFs é um requisito ainda pendente. Consulte o [levantamento por UF](docs/cobertura-nacional.md) para distinguir fontes integradas, formulários candidatos e exigências de autenticação. Um controller existente ou um portal acessível não comprova cobertura.

A rota `/multas` usa os coletores públicos descritos acima. Os demais controllers por UF são legados e não participam dessa agregação. Alguns dependem de credenciais, serviços pagos ou fluxos desatualizados; sua operação não foi validada nesta versão. O pacote [api-multas no npm](https://www.npmjs.com/package/api-multas) também utiliza as rotas legadas.

## Dependencias (Linux)
```bash
apt update -y && apt upgrade -y && apt install git curl -y 
```

## Instalando Node.js 24 LTS (Linux)

Use Node.js 24 LTS para executar o projeto. O Camoufox requer Node.js 22.15 ou superior. Com o [nvm instalado](https://github.com/nvm-sh/nvm#installing-and-updating), selecione a versão 24:

```bash
nvm install 24
nvm use 24
```

## Instalando Yarn (Linux, opcional)

As instruções de instalação da API abaixo usam npm, incluído no Node.js. Para usar Yarn:

```bash
curl -sS https://dl.yarnpkg.com/debian/pubkey.gpg | sudo apt-key add - && echo "deb https://dl.yarnpkg.com/debian/ stable main" | sudo tee /etc/apt/sources.list.d/yarn.list && sudo apt update -y && sudo apt install yarn -y && yarn global add pm2
```

## Instalando Node.js 24 LTS (Windows)

Instale o [Node.js 24 LTS](https://nodejs.org/pt-br/download), que inclui npm. O Camoufox requer Node.js 22.15 ou superior.

O [Yarn para Windows](https://classic.yarnpkg.com/lang/en/docs/install/#windows-stable) é opcional.

## Instalação API (Linux)

Clone o projeto em `/opt`:

```bash 
cd /opt/
git clone https://github.com/APIBrasil/api-multas.git
cd api-multas
```

Em uma instalação nova, copie a configuração de exemplo, instale as dependências e baixe o Camoufox:

```bash
cp .env-exemplo .env
npm install
npm run browser:install
```

Revise a configuração em `.env` e inicie a API:

```bash
npm start
```

## Instalação API (Windows)

No PowerShell, dentro de uma cópia nova do repositório, instale as dependências e o navegador:

```powershell
Copy-Item .env-exemplo .env
npm install
npm run browser:install
```

Revise a configuração em `.env` e execute `npm start`. O comando compila o TypeScript e inicia o servidor.

O navegador é baixado para o cache do usuário que executa o comando. Use esse mesmo usuário para executar a API ou configure `CAMOUFOX_EXECUTABLE_PATH`.

`npm test` compila o projeto e executa a suíte com dois arquivos por vez, para limitar a disputa de recursos entre os navegadores dos testes. Ao usar um executável fora do cache padrão, exporte `CAMOUFOX_EXECUTABLE_PATH` também no terminal dos testes.

```powershell
npm start
```

## Rodando em Background
```bash
yarn add pm2 --global
```

```bash
pm2 start dist/index.js --name=API-MULTAS
```

## Exemplos legados por UF

Os exemplos abaixo pertencem às rotas anteriores. Para a consulta genérica, use `POST /multas` conforme o início deste documento.

```text
POST http://localhost:2222/multas/al
```

### Requisição legada

O corpo pode variar de acordo com o controller legado.
```json
{ 
    "placa":"ABC1234",
    "renavam":"00000000000"
}
```

### Resposta legada

O formato abaixo é ilustrativo e varia conforme o controller. Ele não representa a resposta de `/multas`.
```json
{
    "placa": "ABC1234",
    "renavam": "00000000000",
    "multas": [
        {
            "sequencia": "1",
            "processo": "00000000",
            "descricao": "TRANSITAR EM VELOCIDADE SUPERIOR A MAXIMA PERMITIDA EM ATE 2",
            "local": "AV. RISOLETA NEVES  A 138M DA RUA RAIMUNDA FERREIR",
            "valor": 152.11
        },
        {
            "sequencia": "2",
            "processo": "00000000",
            "descricao": "DIRIGIR VEICULO SEGURANDO TELEFONE CELULAR",
            "local": "AVE AFONSO SILVA ESQUINA RUA ESPIRITO DE LUZ",
            "valor": 299.54
        }
    ]
}
```

## Observações importantes
⚠️ Essa API é apenas parte de um estudo pessoal, use em produção por sua conta e risco, lembre-se essa API se basea em técnicas de web scrap para obter os dados em transformar em JSON, se o DETRAN do seu estado alterar algo nos avise para que possamos corrgir. 

## License

MIT © [APIBrasil](http://jhowbhz.com)

O navegador Camoufox usa a licença [MPL-2.0](https://github.com/daijro/camoufox/blob/main/LICENSE). Seu pacote Node.js e o launcher Camoucore usam a licença MIT: [Camoufox](https://github.com/daijro/camoufox/blob/main/npm/LICENSE) e [Camoucore](https://github.com/CamouBrowser/camoucore/blob/main/typescript/LICENSE).
